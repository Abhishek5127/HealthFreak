import { SupabaseDb } from '../db/supabaseClient.js';
import { db } from '../db/index.js';
import { config } from '../config/index.js';

export interface CallRecordParams {
  callId: string;
  userId: string;
  channel?: 'app';
  purpose?: string;
  callMode?: string;
  scheduledCallId?: string | null;
}

export interface TurnRecordParams {
  callId: string;
  userId: string;
  role: 'user' | 'agent';
  text: string;
  turnIndex?: number;
}

export interface EndCallParams {
  callId: string;
  userId?: string;
  reason?: 'client_ended' | 'hard_limit' | 'idle_timeout' | 'reconciled';
}

let missingRecordingTablesCounter = 0;

export function getMissingRecordingTablesCount(): number {
  return missingRecordingTablesCounter;
}

export function resetMissingRecordingTablesCountForTesting(): void {
  missingRecordingTablesCounter = 0;
}

export class CallService {
  private static recordQueues = new Map<string, Promise<void>>();
  private static nextTurnIndexByCall = new Map<string, number>();

  /**
   * Ensures profile exists and creates/updates a calls record.
   * Can be used by both WebRTC/LiveKit and HTTP audio-turn pipelines.
   */
  public static async createOrGetCall(params: CallRecordParams): Promise<{ success: boolean; error?: string }> {
    const { callId, userId, channel = 'app', purpose = 'checkin', callMode = 'normal', scheduledCallId = null } = params;

    // 1. Sync in-memory session in DB
    const existingMem = db.getCallSession(callId);
    if (!existingMem) {
      db.createCallSession({
        id: callId,
        roomName: `room_${userId}_${Date.now()}`,
        userId,
        type: 'in_app',
        status: 'initiating',
        provider: 'gemini',
        startedAt: new Date().toISOString(),
        transcript: [],
        attemptNumber: 1,
      });
    }

    // 2. Sync to PostgreSQL calls table if not synthetic
    const isSynthetic = !SupabaseDb.isTestPool() && (userId.startsWith('usr_syn') || config.privacy.syntheticDataMode);
    const pool = isSynthetic ? null : SupabaseDb.getPool();

    if (pool) {
      try {
        // Idempotently ensure profile exists without fabricating body data (Rule H2)
        await pool.query(
          `INSERT INTO profiles (id, height_cm)
           VALUES ($1, NULL)
           ON CONFLICT (id) DO NOTHING;`,
          [userId]
        );

        // Idempotently insert call record with started_at
        await pool.query(
          `INSERT INTO calls (id, user_id, channel, purpose, scheduled_call_id, status, started_at)
           VALUES ($1, $2, $3, $4, $5, 'initiating', NOW())
           ON CONFLICT (id) DO UPDATE SET 
             status = CASE WHEN calls.status = 'completed' THEN 'completed' ELSE 'initiating' END,
             updated_at = NOW();`,
          [callId, userId, channel, purpose, scheduledCallId]
        );
        // Additive migration 012 column (non-fatal if pre-012 test DB)
        if (callMode) {
          await pool
            .query(`UPDATE calls SET call_mode = COALESCE(call_mode, $2) WHERE id = $1`, [callId, callMode])
            .catch(() => {});
        }
      } catch (err: any) {
        missingRecordingTablesCounter++;
        console.error(`[CRITICAL CallService] Failed to record call in database (missing tables or pending migration? count=${missingRecordingTablesCounter}):`, err.message);
        // SAFETY NET (Rule X5): return success: true so in-flight call proceeds without crashing or 500
        return { success: true, error: err.message };
      }
    }

    return { success: true };
  }

  /**
   * Persists a conversational turn to call_transcript_turns and in-memory session.
   * Serialized per callId so fire-and-forget voice turns never collide or block audio responses.
   */
  public static recordTurn(params: TurnRecordParams): Promise<void> {
    const { callId, userId, role, text } = params;

    // In-memory transcript immediately
    db.appendTranscript(callId, role === 'agent' ? 'coach' : 'user', text);

    const isSynthetic = !SupabaseDb.isTestPool() && (userId.startsWith('usr_syn') || config.privacy.syntheticDataMode);
    const pool = isSynthetic ? null : SupabaseDb.getPool();

    if (!pool) {
      return Promise.resolve();
    }

    const prev = this.recordQueues.get(callId) || Promise.resolve();
    const task = prev
      .catch(() => {})
      .then(async () => {
        try {
          let idx: number;
          if (params.turnIndex !== undefined) {
            idx = params.turnIndex;
          } else {
            let cachedNext = this.nextTurnIndexByCall.get(callId);
            if (cachedNext === undefined) {
              const countRes = await pool.query(
                `SELECT COALESCE(MAX(turn_index), 0)::int AS max_idx FROM call_transcript_turns WHERE call_id = $1`,
                [callId]
              );
              cachedNext = Number(countRes.rows[0]?.max_idx || 0) + 1;
            }
            idx = cachedNext;
            this.nextTurnIndexByCall.set(callId, idx + 1);
          }

          await pool.query(
            `INSERT INTO call_transcript_turns (call_id, user_id, turn_index, role, text, created_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (call_id, turn_index) DO UPDATE SET text = EXCLUDED.text;`,
            [callId, userId, idx, role, text]
          );
        } catch (err: any) {
          missingRecordingTablesCounter++;
          console.error(`[CRITICAL CallService] Failed to persist transcript turn for call ${callId} (missing tables? count=${missingRecordingTablesCounter}):`, err.message);
        }
      });
    this.recordQueues.set(callId, task);
    return task;
  }

  /**
   * Concludes a call session, marks status='completed', and triggers post-call extraction job.
   */
  public static async endCall(params: EndCallParams): Promise<{ success: boolean; status: string }> {
    const { callId, reason = 'client_ended' } = params;
    const memSession = db.getCallSession(callId);
    const userId = params.userId || memSession?.userId;
    const isSynthetic = !SupabaseDb.isTestPool() && (Boolean(userId && userId.startsWith('usr_syn')) || config.privacy.syntheticDataMode);
    const pool = isSynthetic ? null : SupabaseDb.getPool();

    let hasUserTurns = false;

    // Check in-memory transcript turns
    if (memSession?.transcript) {
      hasUserTurns = memSession.transcript.some(
        (t: any) => t.speaker === 'user' || t.role === 'user'
      );
    }

    // Check DB transcript turns
    if (pool && !hasUserTurns) {
      try {
        const turnRes = await pool.query(
          `SELECT COUNT(*)::int AS count FROM call_transcript_turns WHERE call_id = $1 AND role = 'user'`,
          [callId]
        );
        if ((turnRes.rows[0]?.count || 0) > 0) {
          hasUserTurns = true;
        }
      } catch {}
    }

    const finalStatus = hasUserTurns ? 'completed' : 'abandoned';

    // Update in-memory session
    if (memSession) {
      db.updateCallSession(callId, {
        status: finalStatus as any,
        endedAt: new Date().toISOString(),
      });
    }

    if (pool && userId) {
      try {
        // 1. Mark calls row status with ended_at
        await pool.query(
          `UPDATE calls 
           SET status = $1, ended_at = NOW(), updated_at = NOW() 
           WHERE id = $2;`,
          [finalStatus, callId]
        );

        // 2. Enqueue call extraction job ONLY if call actually completed with user turns
        if (finalStatus === 'completed') {
          await pool.query(
            `INSERT INTO call_extraction_jobs (call_id, user_id, status, created_at)
             VALUES ($1, $2, 'pending', NOW())
             ON CONFLICT (call_id) DO NOTHING;`,
            [callId, userId]
          );
        }

        console.log(`[CallService] Call ${callId} ended (${reason}), status=${finalStatus}`);
      } catch (err: any) {
        missingRecordingTablesCounter++;
        console.error(`[CRITICAL CallService] Error finalizing call ${callId} (missing tables? count=${missingRecordingTablesCounter}):`, err.message);
      }
    }

    return { success: true, status: finalStatus };
  }

  /**
   * Defines completed calls count:
   * A call ONLY counts as completed if status='completed' AND has at least one user turn.
   * Stale 'initiating' rows or calls dropped without user turns NEVER count as completed.
   */
  public static async getCompletedCallsCount(userId: string): Promise<number> {
    const isSynthetic = !SupabaseDb.isTestPool() && (userId.startsWith('usr_syn') || config.privacy.syntheticDataMode);
    const pool = isSynthetic ? null : SupabaseDb.getPool();

    if (pool) {
      try {
        const res = await pool.query(
          `SELECT COUNT(DISTINCT c.id)::int AS count
           FROM calls c
           JOIN call_transcript_turns t ON t.call_id = c.id
           WHERE c.user_id = $1
             AND c.status = 'completed'
             AND t.role = 'user';`,
          [userId]
        );
        return res.rows[0]?.count || 0;
      } catch (err: any) {
        console.warn(`[CallService] DB completed count query warning:`, err.message);
      }
    }

    // In-memory fallback
    let count = 0;
    for (const session of (db as any).callSessions.values()) {
      if (session.userId === userId && session.status === 'completed') {
        const hasUserTurn = session.transcript?.some(
          (t: any) => t.speaker === 'user' || t.role === 'user'
        );
        if (hasUserTurn) {
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Reconciles stale un-ended calls (e.g. app killed, network severed).
   * Calls older than olderThanMinutes:
   * - If user turns exist: sets status='completed' and enqueues extraction job.
   * - If zero user turns: sets status='abandoned'.
   */
  public static async reconcileStaleCalls(olderThanMinutes: number = 15): Promise<number> {
    const pool = SupabaseDb.getPool();
    if (!pool) return 0;

    try {
      const staleRes = await pool.query(
        `SELECT c.id, c.user_id, COUNT(t.turn_index)::int AS user_turn_count
         FROM calls c
         LEFT JOIN call_transcript_turns t ON t.call_id = c.id AND t.role = 'user'
         WHERE c.status IN ('initiating', 'in_progress')
           AND c.started_at < NOW() - ($1 || ' minutes')::interval
         GROUP BY c.id, c.user_id;`,
        [olderThanMinutes]
      );

      let reconciled = 0;
      for (const row of staleRes.rows) {
        if (row.user_turn_count > 0) {
          await this.endCall({ callId: row.id, userId: row.user_id, reason: 'reconciled' });
        } else {
          await pool.query(
            `UPDATE calls SET status = 'abandoned', ended_at = NOW(), updated_at = NOW() WHERE id = $1;`,
            [row.id]
          );
        }
        reconciled++;
      }
      return reconciled;
    } catch (err: any) {
      console.warn(`[CallService] Reconcile stale calls warning:`, err.message);
      return 0;
    }
  }
}

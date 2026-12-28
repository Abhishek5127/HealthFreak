import { randomUUID } from 'crypto';
import { SupabaseDb } from '../db/supabaseClient.js';
import { WorkoutPlanService } from '../exercises/workoutPlanService.js';
import { SubscriptionService } from './subscriptionService.js';

export type ChatSpeaker = 'user' | 'coach';

export interface ChatMessageMetadata {
  workoutActivity?: any;
  mealChart?: any;
  mealRecommendation?: any;
  mealClarification?: any;
  loggedMeal?: any;
  loggedSleep?: any;
  waterPrompt?: any;
  profileUpdatePrompt?: any;
  loggedWater?: any;
  removedMeal?: any;
  routineSyncNeeded?: boolean;
  actionLink?: {
    type: string;
    label: string;
    workoutId?: string;
    targetDateIso?: string;
    cardKind?: string;
  };
  suggestions?: string[];
}

export interface SaveChatMessageParams {
  userId: string;
  speaker: ChatSpeaker;
  text: string;
  messageId?: string;
  sessionId?: string;
  provider?: string;
  timestamp?: string | Date;
  metadata?: ChatMessageMetadata | null;
}

export interface PersistedChatMessage {
  id: string;
  sessionId: string;
  sender: ChatSpeaker;
  text: string;
  timestamp: string;
  workoutActivity?: any;
  mealChart?: any;
  mealRecommendation?: any;
  mealClarification?: any;
  loggedMeal?: any;
  loggedSleep?: any;
  waterPrompt?: any;
  profileUpdatePrompt?: any;
  loggedWater?: any;
  removedMeal?: any;
  routineSyncNeeded?: boolean;
  actionLink?: ChatMessageMetadata['actionLink'];
  suggestions?: string[];
}

function isWorkoutCompatibleWithCoachText(text: string, workout: any): boolean {
  const m = String(text || '').toLowerCase();
  const title = String(workout?.title || '').toLowerCase();
  const bodyParts = new Set<string>(
    (workout?.exercises || []).flatMap((e: any) => [
      String(e?.targetMuscle || '').toLowerCase(),
      String(e?.bodyPart || '').toLowerCase(),
    ])
  );
  const specificChecks: Array<{ regex: RegExp; expect: string[] }> = [
    { regex: /\b(fore[- ]?arms?|forarms?|wrist curls?)\b/i, expect: ['forearm', 'lower arms'] },
    { regex: /\bbiceps?\b/i, expect: ['bicep', 'upper arms'] },
    { regex: /\btriceps?\b/i, expect: ['tricep', 'upper arms'] },
    { regex: /\bchest|pectorals?\b/i, expect: ['chest', 'pectorals', 'push'] },
    { regex: /\b(?:legs?|quads?|hamstrings?|glutes?|calves)\b/i, expect: ['leg', 'quad', 'hamstring', 'glute', 'calf'] },
    { regex: /\bshoulders?|delts?\b/i, expect: ['shoulder', 'delt'] },
  ];
  for (const chk of specificChecks) {
    if (chk.regex.test(m)) {
      const matchesTitle = chk.expect.some((k) => title.includes(k));
      const matchesMuscle = chk.expect.some((k) => [...bodyParts].some((bp) => bp.includes(k)));
      if (!matchesTitle && !matchesMuscle) return false;
    }
  }
  return true;
}

export class ChatPersistenceService {
  private static metadataChecked = false;

  private static async ensureMetadataColumn(pool: any): Promise<void> {
    if (this.metadataChecked) return;
    try {
      await pool.query(
        `ALTER TABLE conversation_messages ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;`
      );
      this.metadataChecked = true;
    } catch {
      this.metadataChecked = true;
    }
  }
  /**
   * Canonical persistent chat session ID for a user unless an explicit chat session is passed.
   */
  public static resolveSessionId(userId: string, providedSessionId?: string): string {
    const trimmed = providedSessionId?.trim();
    if (trimmed && trimmed !== 'default') {
      return trimmed;
    }
    return `chat_${userId}`;
  }

  /**
   * Resolves canonical Supabase user ID from Bearer token in Authorization header if present,
   * falling back to explicit body userId only when no auth header contradicts it.
   */
  public static async resolveUserId(req: any, bodyUserId?: string): Promise<string> {
    if (req?.userId) {
      return req.userId;
    }

    const authHeader = req?.headers?.authorization;
    if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      if (token && SupabaseDb.isConfigured()) {
        try {
          const { data } = await SupabaseDb.getClient().auth.getUser(token);
          if (data?.user?.id) {
            if (data.user.email) {
              SubscriptionService.cacheVerifiedUserEmail(data.user.id, data.user.email);
            }
            return data.user.id;
          }
        } catch {}
      }
    }

    return bodyUserId?.trim() || '';
  }

  /**
   * Ensures profile and chat session rows exist, then idempotently persists a single chat message.
   */
  public static async saveMessage(params: SaveChatMessageParams): Promise<PersistedChatMessage | null> {
    const {
      userId,
      speaker,
      text,
      messageId,
      sessionId: rawSessionId,
      provider = 'sarvam',
      timestamp,
      metadata,
    } = params;
    const cleanText = (text || '').trim();
    if (!userId || !cleanText) {
      return null;
    }

    const pool = SupabaseDb.getPool();
    if (!pool) {
      return null;
    }

    const sessionId = this.resolveSessionId(userId, rawSessionId);
    const id = messageId?.trim() || `msg_${speaker}_${Date.now()}_${randomUUID().slice(0, 8)}`;
    const tsDate = timestamp ? new Date(timestamp) : new Date();
    const validTs = isNaN(tsDate.getTime()) ? new Date() : tsDate;
    const cleanMeta = metadata && typeof metadata === 'object' ? metadata : {};

    try {
      await this.ensureMetadataColumn(pool);

      await pool.query(
        `INSERT INTO profiles (id, name, created_at, updated_at)
         VALUES ($1, $2, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`,
        [userId, 'Member']
      );

      await pool.query(
        `INSERT INTO conversation_sessions (id, user_id, type, status, started_at, provider)
         VALUES ($1, $2, 'chat', 'active', NOW(), $3)
         ON CONFLICT (id) DO NOTHING;`,
        [sessionId, userId, provider]
      );

      const insertRes = await pool.query(
        `INSERT INTO conversation_messages (id, session_id, user_id, speaker, text, timestamp, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           text = CASE WHEN LENGTH(conversation_messages.text) = 0 THEN EXCLUDED.text ELSE conversation_messages.text END,
           metadata = CASE
             WHEN EXCLUDED.metadata IS NOT NULL AND EXCLUDED.metadata <> '{}'::jsonb
             THEN COALESCE(conversation_messages.metadata, '{}'::jsonb) || EXCLUDED.metadata
             ELSE COALESCE(conversation_messages.metadata, '{}'::jsonb)
           END
         RETURNING id, session_id, speaker, text, timestamp, metadata;`,
        [id, sessionId, userId, speaker, cleanText, validTs, JSON.stringify(cleanMeta)]
      );

      const row = insertRes.rows[0];
      if (!row) return null;
      const rowMeta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};

      return {
        id: row.id,
        sessionId: row.session_id,
        sender: row.speaker === 'user' ? 'user' : 'coach',
        text: row.text,
        timestamp: row.timestamp instanceof Date ? row.timestamp.toISOString() : String(row.timestamp),
        ...(rowMeta.workoutActivity ? { workoutActivity: rowMeta.workoutActivity } : {}),
        ...(rowMeta.mealChart ? { mealChart: rowMeta.mealChart } : {}),
        ...(rowMeta.mealRecommendation ? { mealRecommendation: rowMeta.mealRecommendation } : {}),
        ...(rowMeta.mealClarification ? { mealClarification: rowMeta.mealClarification } : {}),
        ...(rowMeta.loggedMeal ? { loggedMeal: rowMeta.loggedMeal } : {}),
        ...(rowMeta.loggedSleep ? { loggedSleep: rowMeta.loggedSleep } : {}),
        ...(rowMeta.waterPrompt ? { waterPrompt: rowMeta.waterPrompt } : {}),
        ...(rowMeta.profileUpdatePrompt ? { profileUpdatePrompt: rowMeta.profileUpdatePrompt } : {}),
        ...(rowMeta.loggedWater ? { loggedWater: rowMeta.loggedWater } : {}),
        ...(rowMeta.removedMeal ? { removedMeal: rowMeta.removedMeal } : {}),
        ...(rowMeta.routineSyncNeeded ? { routineSyncNeeded: true } : {}),
        ...(rowMeta.actionLink ? { actionLink: rowMeta.actionLink } : {}),
        ...(Array.isArray(rowMeta.suggestions) && rowMeta.suggestions.length > 0
          ? { suggestions: rowMeta.suggestions }
          : {}),
      };
    } catch (err: any) {
      console.warn('[ChatPersistenceService] Failed saving chat message:', err?.message || err);
      return null;
    }
  }

  /**
   * Fetches chronological chat history for a user across their text chat sessions,
   * hydrating persisted workout cards (and matching recent unlinked workouts by timestamp).
   */
  public static async getChatHistory(userId: string, limit: number = 100): Promise<PersistedChatMessage[]> {
    const pool = SupabaseDb.getPool();
    if (!pool || !userId) {
      return [];
    }

    const safeLimit = Math.max(1, Math.min(200, limit));

    try {
      await this.ensureMetadataColumn(pool);

      const [res, recentWorkouts] = await Promise.all([
        pool.query(
          `SELECT cm.id, cm.session_id, cm.speaker, cm.text, cm.timestamp, cm.metadata
           FROM conversation_messages cm
           JOIN conversation_sessions cs ON cs.id = cm.session_id
           WHERE cm.user_id = $1 AND cs.type = 'chat'
           ORDER BY cm.timestamp DESC
           LIMIT $2;`,
          [userId, safeLimit]
        ),
        WorkoutPlanService.getUserWorkoutActivities(userId, 30).catch(() => []),
      ]);

      const workoutsById = new Map(recentWorkouts.map((w) => [w.id, w]));
      const usedWorkoutIds = new Set<string>();
      const orderedRows = [...res.rows].reverse();

      // First pass: mark any workouts already explicitly linked in metadata
      for (const row of orderedRows) {
        const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
        const linkedId = meta.workoutActivity?.id || meta.actionLink?.workoutId;
        if (linkedId) usedWorkoutIds.add(String(linkedId));
      }

      return orderedRows.map((row: any) => {
        const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
        const speaker: ChatSpeaker = row.speaker === 'user' ? 'user' : 'coach';
        const tsIso = row.timestamp instanceof Date ? row.timestamp.toISOString() : String(row.timestamp);

        let workoutActivity = meta.workoutActivity;
        let actionLink = meta.actionLink;
        const suggestions = Array.isArray(meta.suggestions) && meta.suggestions.length > 0
          ? meta.suggestions
          : undefined;

        // Refresh attached workout snapshot with live DB version (freshly signed thumbUrls & swapped exercises)
        const linkedId = workoutActivity?.id || actionLink?.workoutId;
        if (linkedId && workoutsById.has(String(linkedId))) {
          workoutActivity = workoutsById.get(String(linkedId));
        }

        // Historical backfill: recover any coach-generated workout created right alongside an older coach reply
        if (speaker === 'coach' && !workoutActivity && recentWorkouts.length > 0) {
          const msgMs = new Date(tsIso).getTime();
          if (!isNaN(msgMs)) {
            let bestWorkout: (typeof recentWorkouts)[number] | null = null;
            let bestDiff = Infinity;
            for (const w of recentWorkouts) {
              if (usedWorkoutIds.has(w.id) || w.source !== 'ai_coach' || !w.createdAt) continue;
              if (!isWorkoutCompatibleWithCoachText(row.text, w)) continue;
              const wMs = new Date(w.createdAt).getTime();
              if (isNaN(wMs)) continue;
              const diff = msgMs - wMs;
              // Workout row is typically inserted 0.5s–30s before the finished coach text message
              if (diff >= -15000 && diff <= 60000 && Math.abs(diff) < bestDiff) {
                bestDiff = Math.abs(diff);
                bestWorkout = w;
              }
            }
            if (bestWorkout) {
              usedWorkoutIds.add(bestWorkout.id);
              workoutActivity = bestWorkout;
              if (!actionLink) {
                actionLink = {
                  type: 'open_workout',
                  label: 'Start Guided Workout',
                  workoutId: bestWorkout.id,
                };
              }
            }
          }
        }

        return {
          id: row.id,
          sessionId: row.session_id,
          sender: speaker,
          text: row.text,
          timestamp: tsIso,
          ...(workoutActivity ? { workoutActivity } : {}),
          ...(meta.mealChart ? { mealChart: meta.mealChart } : {}),
          ...(meta.mealRecommendation ? { mealRecommendation: meta.mealRecommendation } : {}),
          ...(meta.mealClarification ? { mealClarification: meta.mealClarification } : {}),
          ...(meta.loggedMeal ? { loggedMeal: meta.loggedMeal } : {}),
          ...(meta.loggedSleep ? { loggedSleep: meta.loggedSleep } : {}),
          ...(meta.waterPrompt ? { waterPrompt: meta.waterPrompt } : {}),
          ...(meta.profileUpdatePrompt ? { profileUpdatePrompt: meta.profileUpdatePrompt } : {}),
          ...(meta.loggedWater ? { loggedWater: meta.loggedWater } : {}),
          ...(meta.removedMeal ? { removedMeal: meta.removedMeal } : {}),
          ...(meta.routineSyncNeeded ? { routineSyncNeeded: true } : {}),
          ...(actionLink ? { actionLink } : {}),
          ...(suggestions ? { suggestions } : {}),
        };
      });
    } catch (err: any) {
      console.warn('[ChatPersistenceService] Failed fetching chat history:', err?.message || err);
      return [];
    }
  }
}

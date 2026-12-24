import { Router, Request, Response } from 'express';
import { HealthSnapshotService, DailySyncPayloadSchema } from '../services/healthSnapshotService.js';
import { CoachContextService } from '../services/coachContextService.js';
import { BulkSyncService } from '../services/bulkSyncService.js';
import { SupabaseDb } from '../db/supabaseClient.js';
import { authenticateSupabaseToken, AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { verifyCoachSignature, AuthenticatedCoachRequest } from '../middleware/coachAuthMiddleware.js';

export const healthRouter = Router();

/**
 * POST /api/health/sync
 * Bulk sync outbox endpoint: accepts up to 100 events and optional client_state.
 * Validates local_date against user timezone and 35-day retention window.
 * Applies GREATEST semantics for steps and cumulative metrics.
 */
healthRouter.post('/sync', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const result = await BulkSyncService.processBulkSync(userId, req.body || {});

    if (result.stale_events > 0 && result.processed_events === 0) {
      res.status(409).json({
        success: false,
        error: 'stale_date',
        message: 'Event is older than daily retention window (35 days)',
        result,
      });
      return;
    }

    if (result.rejected_future_events > 0 && result.processed_events === 0) {
      res.status(400).json({
        success: false,
        error: 'future_date',
        message: 'Event date is in the future relative to user timezone',
        result,
      });
      return;
    }

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Error processing bulk sync' });
  }
});

/**
 * POST /api/health/daily-sync
 * Authenticated & idempotent daily snapshot sync from mobile/web app (legacy wrapper).
 */
healthRouter.post('/daily-sync', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const parsed = DailySyncPayloadSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid snapshot payload', details: parsed.error.issues });
      return;
    }

    // Delegate to BulkSyncService for canonical GREATEST upsert and snapshot storage
    const bulkResult = await BulkSyncService.processBulkSync(userId, {
      events: [
        {
          event_type: 'daily_snapshot',
          local_date: parsed.data.local_date,
          payload: parsed.data,
        },
      ],
      client_state: {
        local_date: parsed.data.local_date,
        steps: parsed.data.steps,
        water_ml: parsed.data.water_ml,
      },
    });

    if (bulkResult.stale_events > 0) {
      res.status(409).json({ error: 'stale_date', message: 'Snapshot date is older than retention window' });
      return;
    }

    const snapshot = await HealthSnapshotService.syncDailySnapshot(userId, parsed.data);
    res.json({ success: true, snapshot, bulkResult });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error syncing snapshot' });
  }
});

/**
 * GET /api/health/sync-status
 * Authenticated observability endpoint returning last synced timestamps and retention config.
 */
healthRouter.get('/sync-status', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const pool = SupabaseDb.getPool();

    let lastSyncedAt: string | null = null;
    let latestSnapshotDate: string | null = null;
    let totalSnapshotsCount = 0;

    if (pool) {
      const snapRes = await pool.query(
        `SELECT local_date, synced_at, updated_at
         FROM daily_health_snapshots
         WHERE user_id = $1
         ORDER BY local_date DESC LIMIT 1;`,
        [userId]
      );
      if (snapRes.rows[0]) {
        lastSyncedAt = snapRes.rows[0].synced_at || snapRes.rows[0].updated_at || null;
        latestSnapshotDate = snapRes.rows[0].local_date;
      }

      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS count FROM daily_health_snapshots WHERE user_id = $1;`,
        [userId]
      );
      totalSnapshotsCount = countRes.rows[0]?.count || 0;
    }

    res.json({
      success: true,
      user_id: userId,
      last_synced_at: lastSyncedAt,
      latest_snapshot_date: latestSnapshotDate,
      total_snapshots_count: totalSnapshotsCount,
      retention: {
        retention_days: BulkSyncService.getRetentionDays(),
        delete_enabled: process.env.RETENTION_DELETE_ENABLED === 'true',
        rollup_job_enabled: process.env.ROLLUP_JOB_ENABLED === 'true',
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Error fetching sync status' });
  }
});

/**
 * GET /api/health/hydrate
 * Single-call state hydration for fresh app installs / rebuilds / re-logins:
 * returns profile, today's + 7-day snapshots, today's meals, sleep logs, streak, and completed habits.
 */
healthRouter.get('/hydrate', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const localDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : BulkSyncService.getTodayInTimezone('Asia/Kolkata');

    const bundle = await SupabaseDb.getHydrationBundle(userId, localDate);
    res.json({
      success: true,
      local_date: localDate,
      bundle: bundle || {
        profile: null,
        todaySnapshot: null,
        weeklySnapshots: [],
        todayMeals: [],
        sleepLogs: [],
        streakState: null,
        habitLogs: [],
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Error hydrating health state' });
  }
});

/**
 * POST /api/health/streak
 * Direct persistence for streak counter across rebuilds/logins.
 */
healthRouter.post('/streak', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const { streakDays, lastCompletedDate, lastActiveDate } = req.body || {};
    await SupabaseDb.upsertStreakState(
      userId,
      Math.max(0, parseInt(String(streakDays || 0), 10) || 0),
      lastCompletedDate || null,
      lastActiveDate || BulkSyncService.getTodayInTimezone('Asia/Kolkata')
    );
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Error persisting streak' });
  }
});

/**
 * POST /api/health/habit
 * Direct persistence for daily activity / habit completion.
 * Enforces today-only editing when tzOffsetMinutes is provided.
 */
healthRouter.post('/habit', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const { localDate, habitKey, completed, tzOffsetMinutes } = req.body || {};
    if (!habitKey) {
      res.status(400).json({ success: false, error: 'habitKey is required' });
      return;
    }
    const effectiveDate =
      typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
        ? localDate
        : BulkSyncService.getTodayInTimezone('Asia/Kolkata');

    // Enforce today-only editing using the user's local timezone offset
    if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
      const userLocalNow = new Date(Date.now() - tzOffsetMinutes * 60000);
      const actualToday = userLocalNow.toISOString().slice(0, 10);
      if (effectiveDate !== actualToday) {
        res.status(403).json({
          success: false,
          error: 'Only today’s workout completion can be modified. Past and future dates are read-only.',
        });
        return;
      }
    }

    await SupabaseDb.upsertHabitCompletion(userId, effectiveDate, String(habitKey), Boolean(completed));
    res.json({ success: true, localDate: effectiveDate, habitKey: String(habitKey), completed: Boolean(completed) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Error persisting habit' });
  }
});

/**
 * GET /api/health/habit-history
 * Fetches date-wise workout/habit completion records for a year or date range.
 */
healthRouter.get('/habit-history', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const yearParam = typeof req.query.year === 'string' && /^\d{4}$/.test(req.query.year)
      ? req.query.year
      : String(new Date().getFullYear());
    const startDate =
      typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
        ? req.query.startDate
        : `${yearParam}-01-01`;
    const endDate =
      typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
        ? req.query.endDate
        : `${yearParam}-12-31`;

    const logs = await SupabaseDb.getHabitLogsForRange(userId, startDate, endDate);
    res.json({ success: true, startDate, endDate, logs });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Error fetching habit history' });
  }
});

/**
 * GET /api/health/daily-snapshots
 * Fetch recent snapshots for a user.
 */
healthRouter.get('/daily-snapshots', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const days = parseInt(req.query.days as string, 10) || 7;
    const snapshots = await HealthSnapshotService.getRecentSnapshots(userId, days);
    res.json({ success: true, snapshots });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error fetching snapshots' });
  }
});

/**
 * GET /api/health/context-pack
 * Generates the compact context pack for the voice coach (under ~1,000 tokens).
 * Strictly requires verified server-to-server coach HMAC signature.
 */
healthRouter.get('/context-pack', verifyCoachSignature as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedCoachRequest).coachUserId!;
    const now = req.query.now ? new Date(req.query.now as string) : new Date();
    const contextPack = await CoachContextService.buildContextPack(userId, now);
    res.json({ success: true, contextPack });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error building context pack' });
  }
});


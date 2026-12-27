import { Router, Response } from 'express';
import { authenticateSupabaseToken, AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { RoutinePlanStoreService, PastPlanImmutableError } from '../services/routinePlanStoreService.js';
import { BulkSyncService } from '../services/bulkSyncService.js';

export const routineRouter = Router();
routineRouter.use(authenticateSupabaseToken as any);

/**
 * GET /api/routine/state
 * Returns per-date daily routine overrides, card states, weight logs, caffeine logs, steps & meals across Android/Web.
 */
routineRouter.get('/state', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.userId!;
    const tz = await RoutinePlanStoreService.resolveUserTimezone(
      userId,
      typeof req.query.timezone === 'string' ? req.query.timezone : undefined
    );
    const todayIso =
      typeof req.query.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.today)
        ? req.query.today
        : BulkSyncService.getTodayInTimezone(tz);

    const state = await RoutinePlanStoreService.getRoutineSyncState(userId, todayIso, 32, 7, tz);
    res.json({ success: true, ...state });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to load routine state' });
  }
});

/**
 * PUT /api/routine/card-state
 * Bidirectional sync of routine card ordering, PCOS cycle meta, microbiome swaps, daily toggles, reminders.
 */
routineRouter.put('/card-state', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.userId!;
    const updated = await RoutinePlanStoreService.mergeCardState(userId, req.body || {});
    res.json({ success: true, cardState: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to save routine card state' });
  }
});

/**
 * POST /api/routine/weight
 * Logs or updates body weight for any current or past date (never blocked by past-plan immutability).
 */
routineRouter.post('/weight', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.userId!;
    const weightKg = Number(req.body?.weightKg ?? req.body?.weight_kg);
    if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 300) {
      res.status(400).json({ success: false, error: 'Valid weightKg (25-300) required' });
      return;
    }
    const tz = await RoutinePlanStoreService.resolveUserTimezone(userId);
    const todayIso = BulkSyncService.getTodayInTimezone(tz);
    const localDate =
      typeof req.body?.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.localDate)
        ? req.body.localDate
        : todayIso;

    if (localDate > RoutinePlanStoreService.addDaysToIso(todayIso, 1)) {
      res.status(400).json({ success: false, error: 'Cannot log weight for future date' });
      return;
    }

    const result = await RoutinePlanStoreService.logWeightForDate(userId, localDate, weightKg, 'routine');
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to log weight' });
  }
});

/**
 * POST /api/routine/caffeine
 * Logs a caffeine entry into Postgres for Android & Web parity.
 */
routineRouter.post('/caffeine', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.userId!;
    const tz = await RoutinePlanStoreService.resolveUserTimezone(userId);
    const todayIso = BulkSyncService.getTodayInTimezone(tz);
    const localDate =
      typeof req.body?.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.localDate)
        ? req.body.localDate
        : todayIso;

    const entry = await RoutinePlanStoreService.logCaffeineForDate({
      userId,
      localDate,
      label: String(req.body?.label || 'Coffee'),
      mg: Number(req.body?.mg || 120),
      calories: Number(req.body?.calories || 60),
      source: 'routine',
      loggedAtIso: typeof req.body?.loggedAtIso === 'string' ? req.body.loggedAtIso : undefined,
    });
    res.json({ success: true, entry });
  } catch (err: any) {
    if (err instanceof PastPlanImmutableError) {
      res.status(409).json({ success: false, error: err.code, message: err.message });
      return;
    }
    res.status(500).json({ success: false, error: err?.message || 'Failed to log caffeine' });
  }
});

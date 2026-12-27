"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.routineRouter = void 0;
const express_1 = require("express");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const routinePlanStoreService_js_1 = require("../services/routinePlanStoreService.js");
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
exports.routineRouter = (0, express_1.Router)();
exports.routineRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
/**
 * GET /api/routine/state
 * Returns per-date daily routine overrides, card states, weight logs, caffeine logs, steps & meals across Android/Web.
 */
exports.routineRouter.get('/state', async (req, res) => {
    try {
        const userId = req.userId;
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId, typeof req.query.timezone === 'string' ? req.query.timezone : undefined);
        const todayIso = typeof req.query.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.today)
            ? req.query.today
            : bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const state = await routinePlanStoreService_js_1.RoutinePlanStoreService.getRoutineSyncState(userId, todayIso, 32, 7, tz);
        res.json({ success: true, ...state });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to load routine state' });
    }
});
/**
 * PUT /api/routine/card-state
 * Bidirectional sync of routine card ordering, PCOS cycle meta, microbiome swaps, daily toggles, reminders.
 */
exports.routineRouter.put('/card-state', async (req, res) => {
    try {
        const userId = req.userId;
        const updated = await routinePlanStoreService_js_1.RoutinePlanStoreService.mergeCardState(userId, req.body || {});
        res.json({ success: true, cardState: updated });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to save routine card state' });
    }
});
/**
 * POST /api/routine/weight
 * Logs or updates body weight for any current or past date (never blocked by past-plan immutability).
 */
exports.routineRouter.post('/weight', async (req, res) => {
    try {
        const userId = req.userId;
        const weightKg = Number(req.body?.weightKg ?? req.body?.weight_kg);
        if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 300) {
            res.status(400).json({ success: false, error: 'Valid weightKg (25-300) required' });
            return;
        }
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const localDate = typeof req.body?.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.localDate)
            ? req.body.localDate
            : todayIso;
        if (localDate > routinePlanStoreService_js_1.RoutinePlanStoreService.addDaysToIso(todayIso, 1)) {
            res.status(400).json({ success: false, error: 'Cannot log weight for future date' });
            return;
        }
        const result = await routinePlanStoreService_js_1.RoutinePlanStoreService.logWeightForDate(userId, localDate, weightKg, 'routine');
        res.json({ success: true, ...result });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log weight' });
    }
});
/**
 * POST /api/routine/caffeine
 * Logs a caffeine entry into Postgres for Android & Web parity.
 */
exports.routineRouter.post('/caffeine', async (req, res) => {
    try {
        const userId = req.userId;
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const localDate = typeof req.body?.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.localDate)
            ? req.body.localDate
            : todayIso;
        const entry = await routinePlanStoreService_js_1.RoutinePlanStoreService.logCaffeineForDate({
            userId,
            localDate,
            label: String(req.body?.label || 'Coffee'),
            mg: Number(req.body?.mg || 120),
            calories: Number(req.body?.calories || 60),
            source: 'routine',
            loggedAtIso: typeof req.body?.loggedAtIso === 'string' ? req.body.loggedAtIso : undefined,
        });
        res.json({ success: true, entry });
    }
    catch (err) {
        if (err instanceof routinePlanStoreService_js_1.PastPlanImmutableError) {
            res.status(409).json({ success: false, error: err.code, message: err.message });
            return;
        }
        res.status(500).json({ success: false, error: err?.message || 'Failed to log caffeine' });
    }
});

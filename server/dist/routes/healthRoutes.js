"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.healthRouter = void 0;
const express_1 = require("express");
const healthSnapshotService_js_1 = require("../services/healthSnapshotService.js");
const coachContextService_js_1 = require("../services/coachContextService.js");
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const coachAuthMiddleware_js_1 = require("../middleware/coachAuthMiddleware.js");
const masterPlanService_js_1 = require("../plans/masterPlanService.js");
exports.healthRouter = (0, express_1.Router)();
/**
 * POST /api/health/sync
 * Bulk sync outbox endpoint: accepts up to 100 events and optional client_state.
 * Validates local_date against user timezone and 35-day retention window.
 * Applies GREATEST semantics for steps and cumulative metrics.
 */
exports.healthRouter.post('/sync', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const result = await bulkSyncService_js_1.BulkSyncService.processBulkSync(userId, req.body || {});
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
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message || 'Error processing bulk sync' });
    }
});
/**
 * POST /api/health/daily-sync
 * Authenticated & idempotent daily snapshot sync from mobile/web app (legacy wrapper).
 */
exports.healthRouter.post('/daily-sync', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const parsed = healthSnapshotService_js_1.DailySyncPayloadSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Invalid snapshot payload', details: parsed.error.issues });
            return;
        }
        // Delegate to BulkSyncService for canonical GREATEST upsert and snapshot storage
        const bulkResult = await bulkSyncService_js_1.BulkSyncService.processBulkSync(userId, {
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
        const snapshot = await healthSnapshotService_js_1.HealthSnapshotService.syncDailySnapshot(userId, parsed.data);
        res.json({ success: true, snapshot, bulkResult });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Error syncing snapshot' });
    }
});
/**
 * GET /api/health/sync-status
 * Authenticated observability endpoint returning last synced timestamps and retention config.
 */
exports.healthRouter.get('/sync-status', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let lastSyncedAt = null;
        let latestSnapshotDate = null;
        let totalSnapshotsCount = 0;
        if (pool) {
            const snapRes = await pool.query(`SELECT local_date, synced_at, updated_at
         FROM daily_health_snapshots
         WHERE user_id = $1
         ORDER BY local_date DESC LIMIT 1;`, [userId]);
            if (snapRes.rows[0]) {
                lastSyncedAt = snapRes.rows[0].synced_at || snapRes.rows[0].updated_at || null;
                latestSnapshotDate = snapRes.rows[0].local_date;
            }
            const countRes = await pool.query(`SELECT COUNT(*)::int AS count FROM daily_health_snapshots WHERE user_id = $1;`, [userId]);
            totalSnapshotsCount = countRes.rows[0]?.count || 0;
        }
        res.json({
            success: true,
            user_id: userId,
            last_synced_at: lastSyncedAt,
            latest_snapshot_date: latestSnapshotDate,
            total_snapshots_count: totalSnapshotsCount,
            retention: {
                retention_days: bulkSyncService_js_1.BulkSyncService.getRetentionDays(),
                delete_enabled: process.env.RETENTION_DELETE_ENABLED === 'true',
                rollup_job_enabled: process.env.ROLLUP_JOB_ENABLED === 'true',
            },
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message || 'Error fetching sync status' });
    }
});
/**
 * GET /api/health/hydrate
 * Single-call state hydration for fresh app installs / rebuilds / re-logins:
 * returns profile, today's + 7-day snapshots, today's meals, sleep logs, streak, and completed habits.
 */
exports.healthRouter.get('/hydrate', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const localDate = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
            ? req.query.date
            : bulkSyncService_js_1.BulkSyncService.getTodayInTimezone('Asia/Kolkata');
        const bundle = await supabaseClient_js_1.SupabaseDb.getHydrationBundle(userId, localDate);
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
                sleepSchedule: null,
                habitLogs: [],
            },
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message || 'Error hydrating health state' });
    }
});
/**
 * POST /api/health/streak
 * Direct persistence for streak counter across rebuilds/logins.
 */
exports.healthRouter.post('/streak', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { streakDays, lastCompletedDate, lastActiveDate } = req.body || {};
        await supabaseClient_js_1.SupabaseDb.upsertStreakState(userId, Math.max(0, parseInt(String(streakDays || 0), 10) || 0), lastCompletedDate || null, lastActiveDate || bulkSyncService_js_1.BulkSyncService.getTodayInTimezone('Asia/Kolkata'));
        res.json({ success: true });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message || 'Error persisting streak' });
    }
});
/**
 * POST /api/health/habit
 * Direct persistence for daily activity / habit completion.
 * Enforces today-only editing when tzOffsetMinutes is provided.
 */
exports.healthRouter.post('/habit', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { localDate, habitKey, completed, tzOffsetMinutes } = req.body || {};
        if (!habitKey) {
            res.status(400).json({ success: false, error: 'habitKey is required' });
            return;
        }
        const effectiveDate = typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
            ? localDate
            : bulkSyncService_js_1.BulkSyncService.getTodayInTimezone('Asia/Kolkata');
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
        await supabaseClient_js_1.SupabaseDb.upsertHabitCompletion(userId, effectiveDate, String(habitKey), Boolean(completed));
        res.json({ success: true, localDate: effectiveDate, habitKey: String(habitKey), completed: Boolean(completed) });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message || 'Error persisting habit' });
    }
});
/**
 * GET /api/health/habit-history
 * Fetches date-wise workout/habit completion records for the last 1 month up to today,
 * and prunes any older records from `habit_logs`.
 */
exports.healthRouter.get('/habit-history', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const todayDate = typeof req.query.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.today)
            ? req.query.today
            : bulkSyncService_js_1.BulkSyncService.getTodayInTimezone('Asia/Kolkata');
        const cutoffDate = supabaseClient_js_1.SupabaseDb.getOneMonthAgoDate(todayDate);
        await supabaseClient_js_1.SupabaseDb.pruneHabitLogsBefore(userId, cutoffDate);
        const logs = await supabaseClient_js_1.SupabaseDb.getHabitLogsForRange(userId, cutoffDate, todayDate);
        res.json({ success: true, startDate: cutoffDate, endDate: todayDate, logs });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message || 'Error fetching habit history' });
    }
});
/**
 * GET /api/health/daily-snapshots
 * Fetch recent snapshots for a user.
 */
exports.healthRouter.get('/daily-snapshots', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const days = parseInt(req.query.days, 10) || 7;
        const snapshots = await healthSnapshotService_js_1.HealthSnapshotService.getRecentSnapshots(userId, days);
        res.json({ success: true, snapshots });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Error fetching snapshots' });
    }
});
/**
 * GET /api/health/context-pack
 * Generates the compact context pack for the voice coach (under ~1,000 tokens).
 * Strictly requires verified server-to-server coach HMAC signature.
 */
exports.healthRouter.get('/context-pack', coachAuthMiddleware_js_1.verifyCoachSignature, async (req, res) => {
    try {
        const userId = req.coachUserId;
        const now = req.query.now ? new Date(req.query.now) : new Date();
        const contextPack = await coachContextService_js_1.CoachContextService.buildContextPack(userId, now);
        res.json({ success: true, contextPack });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Error building context pack' });
    }
});
const VALID_PLAN_MODES = [
    'MEAL_GENERATION',
    'WORKOUT_GENERATION',
    'MEAL_AND_WORKOUT',
    'MEAL_ADAPTATION',
    'WORKOUT_ADAPTATION',
];
/**
 * POST /api/health/generate-plan
 * Centralized endpoint for generating and adapting personalized meal + 3D workout plans
 * with server-side IFCT/USDA macro verification and active 3D exercise catalog guards.
 */
exports.healthRouter.post('/generate-plan', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const rawMode = String(req.body?.mode || 'MEAL_AND_WORKOUT').toUpperCase();
        const mode = VALID_PLAN_MODES.includes(rawMode) ? rawMode : 'MEAL_AND_WORKOUT';
        const requestNotes = typeof req.body?.promptNotes === 'string'
            ? req.body.promptNotes
            : typeof req.body?.reason === 'string'
                ? req.body.reason
                : typeof req.body?.requestNotes === 'string'
                    ? req.body.requestNotes
                    : undefined;
        const rawLevel = Number(req.body?.requestedLevel);
        const requestedLevel = rawLevel === 1 || rawLevel === 3 ? rawLevel : 2;
        const activate = req.body?.activate !== false;
        const result = await masterPlanService_js_1.MasterPlanService.generatePlan({
            userId,
            mode,
            requestNotes,
            requestedLevel,
            activate,
        });
        res.json({
            success: true,
            plan: result.draftPlan,
            masterPlan: result.masterPlan,
            workoutActivity: result.workoutActivity,
            exercise_clearance_required: result.exerciseClearanceRequired,
            requiresUserApproval: result.requiresUserApproval,
            reasons: result.reasons,
            safetyReview: result.safetyReview,
        });
    }
    catch (err) {
        console.error('[HealthRoutes/generate-plan] Error:', err?.message);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to generate personalized plan',
        });
    }
});

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.activityRouter = void 0;
const express_1 = require("express");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
exports.activityRouter = (0, express_1.Router)();
exports.activityRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
const memoryStore = healthMemoryStore_js_1.HealthMemoryStore.getInstance();
function getTodayDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
/**
 * GET /api/activity/today
 * Returns the current day's activity summary for a user.
 */
exports.activityRouter.get('/today', async (req, res) => {
    try {
        const userId = req.userId;
        const date = req.query.date || getTodayDateString();
        // 1. Try PostgreSQL canonical daily_health_snapshots
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                const snapRes = await pool.query(`SELECT * FROM daily_health_snapshots WHERE user_id = $1 AND local_date = $2 LIMIT 1;`, [userId, date]);
                if (snapRes.rows[0]) {
                    const row = snapRes.rows[0];
                    const steps = row.steps || 0;
                    return res.json({
                        record: {
                            id: row.id,
                            user_id: row.user_id,
                            activity_date: row.local_date,
                            steps: steps,
                            step_goal: row.step_goal || 10000,
                            distance_meters: Math.round(steps * 0.74),
                            active_minutes: row.active_minutes || 0,
                            idle_minutes: row.idle_minutes || 0,
                            longest_idle_minutes: row.longest_idle_minutes || 0,
                            calories_burned: Math.round(steps * 70 * 0.0005),
                            calories_in: row.calories_in || 0,
                            water_intake_ml: row.water_ml || 0,
                            water_target_ml: 3000,
                            source: row.source || 'device',
                            updated_at: row.updated_at,
                        },
                    });
                }
            }
            catch (dbErr) {
                // Fallback if query error
            }
        }
        // 2. Fallback to in-memory store
        const key = `${userId}_${date}`;
        const memRecord = memoryStore.dailyActivities.get(key);
        if (memRecord) {
            return res.json({
                record: {
                    id: memRecord.id,
                    user_id: memRecord.userId,
                    activity_date: memRecord.activityDate,
                    steps: memRecord.steps,
                    step_goal: memRecord.stepGoal,
                    distance_meters: memRecord.distanceMeters,
                    active_minutes: memRecord.activeMinutes,
                    calories_burned: memRecord.caloriesBurned,
                    water_intake_ml: memRecord.waterIntakeMl ?? 0,
                    water_target_ml: memRecord.waterTargetMl ?? 3000,
                    source: memRecord.source,
                    updated_at: memRecord.updatedAt,
                },
            });
        }
        return res.json({
            record: {
                user_id: userId,
                activity_date: date,
                steps: 0,
                step_goal: 10000,
                distance_meters: 0,
                active_minutes: 0,
                calories_burned: 0,
                water_intake_ml: 0,
                water_target_ml: 3000,
                source: 'device',
                updated_at: new Date().toISOString(),
            },
        });
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Failed to fetch activity' });
    }
});
/**
 * POST /api/activity/sync
 * Upserts a batch of activity records from device offline cache.
 * Wraps and delegates to canonical BulkSyncService.
 */
exports.activityRouter.post('/sync', async (req, res) => {
    try {
        const userId = req.userId;
        const { records } = req.body;
        if (!Array.isArray(records)) {
            return res.status(400).json({ error: 'records array is required' });
        }
        const effectiveUserId = userId;
        const events = records.map((rec) => ({
            event_type: rec.reset_water ? 'water_reset' : 'daily_snapshot',
            local_date: rec.activity_date,
            payload: {
                steps: rec.steps,
                step_goal: rec.step_goal,
                water_ml: rec.water_intake_ml,
                active_minutes: rec.active_minutes,
                idle_minutes: rec.idle_minutes,
                longest_idle_minutes: rec.longest_idle_minutes,
                source: rec.source || 'device',
                ...(rec.force_authoritative ? { force_authoritative: true } : {}),
                ...(rec.reset_water ? { reset_water: true } : {}),
            },
        }));
        // 1. Process via canonical BulkSyncService
        const bulkResult = await bulkSyncService_js_1.BulkSyncService.processBulkSync(effectiveUserId, { events });
        // 2. Also update in-memory store for instant sync cache
        for (const rec of records) {
            if (!rec.activity_date)
                continue;
            const dateStr = rec.activity_date;
            const steps = Math.max(0, parseInt(rec.steps, 10) || 0);
            const stepGoal = Math.max(1000, parseInt(rec.step_goal, 10) || 10000);
            const distance = Math.max(0, Number(rec.distance_meters) || Math.round(steps * 0.74));
            const calories = Math.max(0, Number(rec.calories_burned) || Math.round(steps * 70 * 0.0005));
            const activeMinutes = Math.max(0, parseInt(rec.active_minutes, 10) || Math.round(steps / 105));
            const source = rec.source || 'device';
            const forceAuthoritative = Boolean(rec.force_authoritative);
            const key = `${effectiveUserId}_${dateStr}`;
            const existingMem = memoryStore.dailyActivities.get(key);
            const safeSteps = forceAuthoritative
                ? steps
                : existingMem
                    ? Math.max(existingMem.steps, steps)
                    : steps;
            const waterIntakeMl = rec.water_intake_ml !== undefined
                ? Math.max(0, parseInt(rec.water_intake_ml, 10))
                : (existingMem?.waterIntakeMl ?? 0);
            const waterTargetMl = rec.water_target_ml !== undefined
                ? Math.max(500, parseInt(rec.water_target_ml, 10))
                : (existingMem?.waterTargetMl ?? 3000);
            const memEntity = {
                id: existingMem?.id || `act_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
                userId: effectiveUserId,
                activityDate: dateStr,
                steps: safeSteps,
                stepGoal,
                distanceMeters: distance,
                activeMinutes,
                caloriesBurned: calories,
                waterIntakeMl,
                waterTargetMl,
                source,
                createdAt: existingMem?.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            memoryStore.dailyActivities.set(key, memEntity);
        }
        return res.json({ success: true, syncedCount: bulkResult.processed_events, bulkResult });
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Sync failed' });
    }
});
/**
 * GET /api/activity/history
 * Returns the last N days of activity records.
 */
exports.activityRouter.get('/history', async (req, res) => {
    try {
        const userId = req.userId;
        const daysCount = parseInt(req.query.days, 10) || 7;
        // 1. Try PostgreSQL canonical daily_health_snapshots
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                const snapRes = await pool.query(`SELECT * FROM daily_health_snapshots
           WHERE user_id = $1
           ORDER BY local_date DESC
           LIMIT $2;`, [userId, daysCount]);
                if (snapRes.rows.length > 0) {
                    const records = snapRes.rows
                        .map((row) => {
                        const steps = row.steps || 0;
                        return {
                            id: row.id,
                            user_id: row.user_id,
                            activity_date: row.local_date,
                            steps,
                            step_goal: row.step_goal || 10000,
                            distance_meters: Math.round(steps * 0.74),
                            active_minutes: row.active_minutes || 0,
                            idle_minutes: row.idle_minutes || 0,
                            longest_idle_minutes: row.longest_idle_minutes || 0,
                            calories_burned: Math.round(steps * 70 * 0.0005),
                            calories_in: row.calories_in || 0,
                            water_intake_ml: row.water_ml || 0,
                            source: row.source || 'device',
                            updated_at: row.updated_at,
                        };
                    })
                        .reverse();
                    return res.json({ records });
                }
            }
            catch { }
        }
        // 2. Fallback to in-memory store
        const memRecords = [];
        for (const [key, val] of memoryStore.dailyActivities.entries()) {
            if (val.userId === userId) {
                memRecords.push({
                    id: val.id,
                    user_id: val.userId,
                    activity_date: val.activityDate,
                    steps: val.steps,
                    step_goal: val.stepGoal,
                    distance_meters: val.distanceMeters,
                    active_minutes: val.activeMinutes,
                    calories_burned: val.caloriesBurned,
                    source: val.source,
                    updated_at: val.updatedAt,
                });
            }
        }
        memRecords.sort((a, b) => a.activity_date.localeCompare(b.activity_date));
        return res.json({ records: memRecords.slice(-daysCount) });
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Failed to fetch history' });
    }
});
/**
 * PUT /api/activity/goal
 * Updates step goal for the user.
 */
exports.activityRouter.put('/goal', async (req, res) => {
    try {
        const userId = req.userId;
        const { stepGoal } = req.body;
        if (!stepGoal || stepGoal <= 0) {
            return res.status(400).json({ error: 'Valid stepGoal is required' });
        }
        const effectiveUserId = userId;
        const today = getTodayDateString();
        const key = `${effectiveUserId}_${today}`;
        const existingMem = memoryStore.dailyActivities.get(key);
        if (existingMem) {
            existingMem.stepGoal = stepGoal;
            existingMem.updatedAt = new Date().toISOString();
            memoryStore.dailyActivities.set(key, existingMem);
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await pool.query(`UPDATE profiles SET step_goal = $1, updated_at = NOW() WHERE id = $2;`, [stepGoal, effectiveUserId]).catch(() => { });
            await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, step_goal, synced_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           step_goal = EXCLUDED.step_goal,
           synced_at = NOW(),
           updated_at = NOW();`, [effectiveUserId, today, stepGoal]).catch(() => { });
        }
        return res.json({ success: true, stepGoal });
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Failed to update goal' });
    }
});

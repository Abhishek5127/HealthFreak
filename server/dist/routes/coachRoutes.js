"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.coachRouter = void 0;
const express_1 = require("express");
const coachAuthMiddleware_js_1 = require("../middleware/coachAuthMiddleware.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const healthMemoryEngine_js_1 = require("../services/healthMemoryEngine.js");
const coachContextService_js_1 = require("../services/coachContextService.js");
const postCallExtraction_js_1 = require("../coach/postCallExtraction.js");
const exerciseCatalog_js_1 = require("../coach/exerciseCatalog.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
const masterPlanService_js_1 = require("../plans/masterPlanService.js");
const purgeService_js_1 = require("../coach/memory/purgeService.js");
const pendingOpsManager_js_1 = require("../coach/memory/pendingOpsManager.js");
const onboardingCoach_js_1 = require("../onboarding/onboardingCoach.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const conversationalLoggingService_js_1 = require("../services/conversationalLoggingService.js");
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
const coachActionService_js_1 = require("../services/coachActionService.js");
const routinePlanStoreService_js_1 = require("../services/routinePlanStoreService.js");
const callService_js_1 = require("../services/callService.js");
exports.coachRouter = (0, express_1.Router)();
exports.coachRouter.use(coachAuthMiddleware_js_1.verifyCoachSignature);
function parseWaterMlInput(amountMlRaw, amountTextRaw) {
    if (typeof amountMlRaw === 'number' && !isNaN(amountMlRaw) && amountMlRaw > 0) {
        return Math.min(5000, Math.round(amountMlRaw));
    }
    const numDirect = parseFloat(String(amountMlRaw ?? ''));
    if (!isNaN(numDirect) && numDirect > 0 && !amountTextRaw) {
        return Math.min(5000, Math.round(numDirect));
    }
    const txt = String(amountTextRaw || amountMlRaw || '').toLowerCase().trim();
    if (!txt)
        return 250;
    const wordNumMap = {
        a: 1, an: 1, one: 1, ek: 1, एक: 1,
        two: 2, do: 2, दो: 2,
        three: 3, teen: 3, तीन: 3,
        four: 4, char: 4, chaar: 4, चार: 4,
        half: 0.5, aadha: 0.5, आधा: 0.5,
    };
    const m = txt.match(/(\d+(?:\.\d+)?|a|an|one|ek|एक|two|do|दो|three|teen|तीन|four|char|chaar|चार|half|aadha|आधा)/iu);
    const qty = m ? (/^\d/.test(m[1]) ? parseFloat(m[1]) : wordNumMap[m[1].toLowerCase()] ?? 1) : 1;
    if (/(liter|litre|ltr|\bl\b|लीटर)/iu.test(txt))
        return Math.min(5000, Math.round(qty * 1000));
    if (/(bottle|बोतल)/iu.test(txt))
        return Math.min(5000, Math.round(qty * 1000));
    if (/(glass|गिलास|cup|कप)/iu.test(txt))
        return Math.min(5000, Math.round(qty * 250));
    return Math.min(5000, Math.max(50, Math.round(qty >= 30 ? qty : qty * 250)));
}
/**
 * POST /api/coach/log-meal
 * Multi-dish IFCT/USDA conversational meal logging for voice calls (with staple clarification & Postgres rollup)
 */
exports.coachRouter.post('/log-meal', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { food_text, food_name, quantity, meal_type } = req.body;
        const combinedText = String(food_text ||
            [quantity, food_name]
                .filter((v) => typeof v === 'string' && v.trim().length > 0)
                .join(' ')).trim();
        if (!combinedText) {
            res.status(400).json({ success: false, error: 'food_text or food_name is required' });
            return;
        }
        const result = await conversationalLoggingService_js_1.ConversationalLoggingService.logMealFromVoiceTool({
            userId,
            foodText: combinedText,
            mealCategory: typeof meal_type === 'string' ? meal_type : undefined,
            notes: `Logged by Coach during call ${coachReq.coachCallId || 'live'}`,
        });
        if (result.rejectedReason) {
            res.status(400).json({
                success: false,
                rejected: true,
                error: result.rejectedReason,
                message: result.rejectedReason,
            });
            return;
        }
        if (result.needsClarification) {
            res.json({
                success: true,
                needsClarification: true,
                clarificationQuestion: result.clarificationQuestion,
                mealClarification: result.mealClarification,
                message: result.clarificationQuestion,
            });
            return;
        }
        res.json({
            success: true,
            needsClarification: false,
            message: `Saved ${result.loggedMeal?.mealName || combinedText}`,
            meal: result.loggedMeal,
            dailyTotals: result.dailyTotals || null,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log meal' });
    }
});
/**
 * POST /api/coach/log-sleep
 * Logs user's sleep times or duration into PostgreSQL `sleep_logs`
 */
exports.coachRouter.post('/log-sleep', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { raw_text, bed_time, wake_time, duration_hours, duration_minutes, quality_rating } = req.body;
        const loggedSleep = await conversationalLoggingService_js_1.ConversationalLoggingService.logSleepFromVoiceTool({
            userId,
            rawText: typeof raw_text === 'string' ? raw_text : undefined,
            bedTimeStr: typeof bed_time === 'string' ? bed_time : undefined,
            wakeTimeStr: typeof wake_time === 'string' ? wake_time : undefined,
            durationHours: typeof duration_hours === 'number' ? duration_hours : Number(duration_hours) || undefined,
            durationMinutes: typeof duration_minutes === 'number' ? duration_minutes : Number(duration_minutes) || undefined,
            qualityRating: typeof quality_rating === 'number' ? quality_rating : undefined,
        });
        if (!loggedSleep) {
            res.status(400).json({
                success: false,
                error: 'Could not extract sleep duration or bedtime/wake time. Ask user what time they slept and woke up.',
            });
            return;
        }
        res.json({
            success: true,
            message: `Logged sleep ${loggedSleep.bedtimeFormatted} to ${loggedSleep.wakeTimeFormatted}`,
            loggedSleep,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log sleep' });
    }
});
/**
 * POST /api/coach/log-water
 * Logs water intake into PostgreSQL `water_intake_logs` and additively updates `daily_health_snapshots.water_ml`
 */
exports.coachRouter.post('/log-water', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { amount_ml, amount_text } = req.body;
        const textStr = String(amount_text || '').toLowerCase();
        const hasAmbiguousBottle = (!amount_ml || Number(amount_ml) <= 0) &&
            /\b(bottle|bottles|botal)\b/i.test(textStr) &&
            !/\b(\d+\s*ml|\d+(?:\.\d+)?\s*(?:l|liter|litres?))\b/i.test(textStr);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let tz = 'Asia/Kolkata';
        if (pool) {
            try {
                const tzRes = await pool.query(`SELECT timezone FROM profiles WHERE id = $1 LIMIT 1;`, [userId]);
                if (tzRes.rows[0]?.timezone)
                    tz = tzRes.rows[0].timezone;
            }
            catch { }
        }
        const localDate = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        if (hasAmbiguousBottle) {
            const wordMap = { a: 1, an: 1, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4 };
            const numMatch = textStr.match(/\b(\d+|a|an|one|ek|two|do|three|teen|four)\b/i);
            const count = numMatch ? (wordMap[numMatch[1].toLowerCase()] || parseInt(numMatch[1], 10) || 1) : 1;
            const waterPrompt = {
                id: `wat_call_${Date.now()}`,
                count,
                unit: 'bottle',
                localDate,
                title: `Log ${count} ${count === 1 ? 'bottle' : 'bottles'} of water`,
                options: [
                    { label: `${count} × 500 ml (${Math.round(count * 500)} ml)`, amountMl: Math.round(count * 500) },
                    { label: `${count} × 750 ml (${Math.round(count * 750)} ml)`, amountMl: Math.round(count * 750) },
                    { label: `${count} × 1 L (${Math.round(count * 1000)} ml)`, amountMl: Math.round(count * 1000) },
                ],
                status: 'pending',
            };
            res.json({
                success: true,
                needsWaterClarification: true,
                waterPrompt,
                message: `Ask user what size those ${count} bottle(s) were (500ml, 750ml, or 1L) so they can tap Log in the app.`,
            });
            return;
        }
        const addedMl = parseWaterMlInput(amount_ml, amount_text);
        const key = `${userId}_${localDate}`;
        const memoryStore = healthMemoryStore_js_1.HealthMemoryStore.getInstance();
        const existing = memoryStore.dailyActivities.get(key);
        let totalWaterMl = (existing?.waterIntakeMl || 0) + addedMl;
        const eventId = `water_coach_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        if (pool) {
            await pool.query(`INSERT INTO profiles (id, height_cm, created_at, updated_at)
         VALUES ($1, NULL, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`, [userId]);
            await pool.query(`INSERT INTO water_intake_logs (id, user_id, local_date, amount_ml, logged_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (id) DO NOTHING;`, [eventId, userId, localDate, addedMl]);
            const snapRes = await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, water_ml, synced_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           water_ml = COALESCE(daily_health_snapshots.water_ml, 0) + EXCLUDED.water_ml,
           synced_at = NOW(),
           updated_at = NOW()
         RETURNING water_ml;`, [userId, localDate, addedMl]);
            if (snapRes.rows[0]?.water_ml !== undefined) {
                totalWaterMl = Number(snapRes.rows[0].water_ml);
            }
        }
        if (existing) {
            existing.waterIntakeMl = totalWaterMl;
            existing.updatedAt = new Date().toISOString();
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({
            success: true,
            addedMl,
            totalWaterMl,
            localDate,
            message: `Added ${addedMl} ml water (total ${totalWaterMl} ml today).`,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log water' });
    }
});
/**
 * POST /api/coach/log-workout
 * Real DB write into activity_logs + additive snapshot update (never clobbering daily macros)
 */
exports.coachRouter.post('/log-workout', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { exercise_name, duration_minutes } = req.body;
        const duration = parseInt(duration_minutes, 10);
        if (!exercise_name || isNaN(duration) || duration <= 0) {
            res.status(400).json({ success: false, error: 'exercise_name and positive duration_minutes are required' });
            return;
        }
        const nameLower = String(exercise_name).toLowerCase();
        if (/\b(sleep|sleeping|soya|neend|restorative\s+sleep)\b/i.test(nameLower) && !/(stretch|yoga|mobility|walk)/i.test(nameLower)) {
            res.status(400).json({
                success: false,
                error: 'Sleep sessions cannot be logged as workouts. Call log_sleep instead.',
            });
            return;
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let tz = 'Asia/Kolkata';
        if (pool) {
            try {
                const tzRes = await pool.query(`SELECT timezone FROM profiles WHERE id = $1 LIMIT 1;`, [userId]);
                if (tzRes.rows[0]?.timezone)
                    tz = tzRes.rows[0].timezone;
            }
            catch { }
        }
        const today = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const key = `${userId}_${today}`;
        const memoryStore = healthMemoryStore_js_1.HealthMemoryStore.getInstance();
        const existing = memoryStore.dailyActivities.get(key);
        const safeSteps = existing?.steps || 0;
        const stepGoal = existing?.stepGoal || 10000;
        const addedMinutes = duration;
        const activeMinutes = (existing?.activeMinutes || 0) + addedMinutes;
        const addedCalories = Math.round(duration * 7);
        const caloriesBurned = (existing?.caloriesBurned || 0) + addedCalories;
        const activityEntity = {
            id: existing?.id || `act_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            userId,
            activityDate: today,
            steps: safeSteps,
            stepGoal,
            distanceMeters: existing?.distanceMeters || Math.round(safeSteps * 0.74),
            activeMinutes,
            caloriesBurned,
            waterIntakeMl: existing?.waterIntakeMl || 0,
            waterTargetMl: existing?.waterTargetMl || 3000,
            source: 'coach_call',
            createdAt: existing?.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        };
        memoryStore.dailyActivities.set(key, activityEntity);
        if (pool) {
            const logId = `act_coach_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            await pool.query(`INSERT INTO profiles (id, height_cm, created_at, updated_at)
         VALUES ($1, NULL, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`, [userId]);
            await pool.query(`INSERT INTO activity_logs (id, user_id, local_date, activity_type, duration_minutes, intensity, calories_burned, notes, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW());`, [
                logId,
                userId,
                today,
                String(exercise_name).slice(0, 120),
                addedMinutes,
                'moderate',
                addedCalories,
                `Logged via Coach Mack call ${coachReq.coachCallId || ''}`.trim(),
            ]);
            await pool.query(`INSERT INTO daily_health_snapshots (
           user_id, local_date, active_minutes, workouts_done, plan_day_completed, source, synced_at, updated_at
         ) VALUES ($1, $2, $3, 1, TRUE, 'coach_call', NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           active_minutes = COALESCE(daily_health_snapshots.active_minutes, 0) + EXCLUDED.active_minutes,
           workouts_done = COALESCE(daily_health_snapshots.workouts_done, 0) + 1,
           plan_day_completed = TRUE,
           synced_at = NOW(),
           updated_at = NOW();`, [userId, today, addedMinutes]);
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({
            success: true,
            message: `Logged ${duration} mins of ${exercise_name}`,
            workout: {
                exerciseName: exercise_name,
                durationMinutes: duration,
                caloriesBurned: addedCalories,
                localDate: today,
            },
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log workout' });
    }
});
/**
 * POST /api/coach/log-weight
 * Logs body weight from live voice calls or coach tools cleanly across profile & Weight Tracker graph.
 */
exports.coachRouter.post('/log-weight', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const rawWeight = Number(req.body?.weight_kg ?? req.body?.weightKg);
        if (!Number.isFinite(rawWeight) || rawWeight < 25 || rawWeight > 300) {
            res.status(400).json({ success: false, error: 'Valid weight_kg (25-300) is required' });
            return;
        }
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const targetIso = req.body?.date
            ? routinePlanStoreService_js_1.RoutinePlanStoreService.resolveTargetDateIso(String(req.body.date), todayIso, true)
            : todayIso;
        const saved = await routinePlanStoreService_js_1.RoutinePlanStoreService.logWeightForDate(userId, targetIso, rawWeight, 'voice_coach');
        res.json({ success: true, weight: saved });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log weight' });
    }
});
/**
 * POST /api/coach/log-caffeine
 * Logs a caffeine entry from live voice calls into Caffeine Clock.
 */
exports.coachRouter.post('/log-caffeine', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const label = String(req.body?.label || 'Coffee').trim();
        const mg = Math.max(15, Math.min(450, Math.round(Number(req.body?.mg || 110))));
        const calories = Math.max(0, Math.min(400, Math.round(Number(req.body?.calories ?? 15))));
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const entry = await routinePlanStoreService_js_1.RoutinePlanStoreService.logCaffeineForDate({
            userId,
            localDate: todayIso,
            label,
            mg,
            calories,
            source: 'voice_coach',
            loggedAtIso: new Date().toISOString(),
        });
        res.json({ success: true, entry });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log caffeine' });
    }
});
/**
 * POST /api/coach/resolve-issue
 * Permanently purges a resolved issue only after explicit user confirmation.
 */
exports.coachRouter.post('/resolve-issue', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { issue_id, confirmed_by_user, user_response } = req.body;
        if (!issue_id) {
            res.status(400).json({ success: false, error: 'issue_id is required' });
            return;
        }
        if (confirmed_by_user !== true) {
            res.status(400).json({
                success: false,
                error: 'Explicit user confirmation required (confirmed_by_user must be true)',
            });
            return;
        }
        // Code verification (Rule E2): Check actual user response
        if (user_response) {
            const classification = pendingOpsManager_js_1.PendingOpsManager.classifyConfirmation(String(user_response), 'resolve_issue');
            if (classification !== 'yes') {
                res.status(400).json({
                    success: false,
                    error: `User confirmation verification failed: supplied user response classified as '${classification}'`,
                });
                return;
            }
        }
        else if (coachReq.coachCallId) {
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (pool) {
                try {
                    const turnsRes = await pool.query(`SELECT role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index DESC LIMIT 5`, [coachReq.coachCallId]);
                    const userTurn = turnsRes.rows.find((r) => r.role === 'user');
                    if (userTurn) {
                        const classification = pendingOpsManager_js_1.PendingOpsManager.classifyConfirmation(userTurn.text, 'resolve_issue');
                        if (classification !== 'yes') {
                            res.status(400).json({
                                success: false,
                                error: `User confirmation verification failed: session history user turn classified as '${classification}'`,
                            });
                            return;
                        }
                    }
                }
                catch { }
            }
        }
        const cleanId = String(issue_id).replace(/^\[id:/i, '').replace(/\]$/, '').trim();
        const purgeResult = await purgeService_js_1.MemoryPurgeService.purgeResolvedIssue(userId, cleanId);
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({ success: true, purged: purgeResult });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to resolve issue' });
    }
});
/**
 * POST /api/coach/record-issue
 * Records a new temporary issue after explicit 1-sentence confirmation.
 */
exports.coachRouter.post('/record-issue', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { title, category = 'pain', severity = 'mild', confirmed_by_user, user_response } = req.body;
        if (!title) {
            res.status(400).json({ success: false, error: 'title is required' });
            return;
        }
        if (confirmed_by_user !== true) {
            res.status(400).json({
                success: false,
                error: 'Explicit user confirmation required (confirmed_by_user must be true)',
            });
            return;
        }
        // Code verification (Rule E2): Check actual user response
        if (user_response) {
            const classification = pendingOpsManager_js_1.PendingOpsManager.classifyConfirmation(String(user_response), 'add_issue');
            if (classification !== 'yes') {
                res.status(400).json({
                    success: false,
                    error: `User confirmation verification failed: supplied user response classified as '${classification}'`,
                });
                return;
            }
        }
        else if (coachReq.coachCallId) {
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (pool) {
                try {
                    const turnsRes = await pool.query(`SELECT role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index DESC LIMIT 5`, [coachReq.coachCallId]);
                    const userTurn = turnsRes.rows.find((r) => r.role === 'user');
                    if (userTurn) {
                        const classification = pendingOpsManager_js_1.PendingOpsManager.classifyConfirmation(userTurn.text, 'add_issue');
                        if (classification !== 'yes') {
                            res.status(400).json({
                                success: false,
                                error: `User confirmation verification failed: session history user turn classified as '${classification}'`,
                            });
                            return;
                        }
                    }
                }
                catch { }
            }
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            // Dedupe against open issues
            const existing = await pool.query(`SELECT id, mention_count FROM user_issues
         WHERE user_id = $1 AND title ILIKE $2 AND status IN ('open', 'improving')`, [userId, title]);
            if (existing.rows.length > 0) {
                await pool.query(`UPDATE user_issues
           SET mention_count = mention_count + 1, last_mentioned_at = NOW()
           WHERE id = $1`, [existing.rows[0].id]);
                res.json({ success: true, action: 'incremented_existing', issueId: existing.rows[0].id });
                return;
            }
            const insertRes = await pool.query(`INSERT INTO user_issues (user_id, title, category, severity, status, first_reported_at, last_mentioned_at, mention_count)
         VALUES ($1, $2, $3, $4, 'open', NOW(), NOW(), 1)
         RETURNING *;`, [userId, title, category, severity]);
            res.json({ success: true, action: 'inserted_new', issue: insertRes.rows[0] });
            return;
        }
        res.json({ success: true, action: 'mock_saved' });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to record issue' });
    }
});
/**
 * POST /api/coach/update-issue
 * Updates issue status (open, improving, resolved)
 */
exports.coachRouter.post('/update-issue', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { issue_ref, status, note } = req.body;
        if (!issue_ref || !status) {
            res.status(400).json({ success: false, error: 'issue_ref and status are required' });
            return;
        }
        if (!['open', 'improving', 'resolved'].includes(status)) {
            res.status(400).json({ success: false, error: 'status must be open, improving, or resolved' });
            return;
        }
        const updated = await healthMemoryEngine_js_1.HealthMemoryEngine.updateIssueStatus(userId, issue_ref, status, note);
        if (!updated) {
            res.status(404).json({ success: false, error: `Issue "${issue_ref}" not found for user` });
            return;
        }
        res.json({ success: true, issue: updated });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to update issue' });
    }
});
/**
 * POST /api/coach/suggest-workout
 * Returns filtered exercises from the catalog safe for user's open issues & conditions
 */
exports.coachRouter.post('/suggest-workout', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { body_part = 'full_body', user_request = '', duration_minutes = 20, level = 'beginner', mood } = req.body;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let openIssues = [];
        let conditions = [];
        if (pool) {
            try {
                const issuesRes = await pool.query(`SELECT title, category FROM user_issues WHERE user_id = $1 AND status IN ('open', 'improving');`, [userId]);
                openIssues = issuesRes.rows;
                const condRes = await pool.query(`SELECT condition_name FROM health_conditions WHERE user_id = $1 AND active = TRUE;`, [userId]);
                if (condRes.rows.length > 0) {
                    conditions = condRes.rows.map((r) => r.condition_name).filter(Boolean);
                }
            }
            catch (err) {
                console.warn('[CoachRoutes/suggest-workout] DB query warning:', err.message);
            }
        }
        const healthProfile = await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId);
        if ((0, sessionService_js_1.isExerciseClearancePending)(healthProfile)) {
            res.json({
                success: true,
                body_part,
                duration_minutes,
                level,
                exercises: [],
                exercise_clearance_required: true,
                message: 'Workouts are paused until doctor clearance is confirmed.',
                filtered_against_issues: [],
            });
            return;
        }
        if (healthProfile) {
            if (Array.isArray(healthProfile.medical_conditions)) {
                conditions = [...conditions, ...healthProfile.medical_conditions];
            }
        }
        let workoutActivity = null;
        let exercises = [];
        const promptRequest = [String(body_part || ''), String(user_request || '')]
            .filter((s) => s && s !== 'undefined')
            .join(' ')
            .trim() || 'full_body';
        if (pool) {
            try {
                workoutActivity = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                    userId,
                    userMessage: promptRequest,
                    mood: typeof mood === 'string' ? mood : undefined,
                    source: 'voice_coach',
                    exerciseCount: typeof req.body.exerciseCount === 'number' ? req.body.exerciseCount : undefined,
                });
                exercises = workoutActivity.exercises.map((ex) => ({
                    id: ex.sourceId,
                    name: ex.name,
                    body_part: ex.bodyPart,
                    sets: ex.sets,
                    reps_or_seconds: ex.reps ? `${ex.reps} reps` : `${ex.durationSeconds} seconds`,
                    rest_seconds: ex.restSeconds,
                    cues: ex.stepsEn?.slice(0, 2) || [],
                    avoid_if: ex.cautionAreas || [],
                }));
                if (workoutActivity && workoutActivity.exercises?.length > 0 && !workoutActivity.safetyFlags?.noSafeExercises) {
                    const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId);
                    const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
                    await workoutPlanService_js_1.WorkoutPlanService.syncGeneratedWorkoutToTodayRoutine(userId, workoutActivity, todayIso, promptRequest).catch(() => { });
                }
            }
            catch (err) {
                console.warn('[CoachRoutes/suggest-workout] Library plan error:', err?.message);
            }
        }
        if (exercises.length === 0 && !workoutActivity?.safetyFlags?.noSafeExercises) {
            exercises = (0, exerciseCatalog_js_1.getSuggestedExercises)({
                body_part: String(body_part),
                userIssues: openIssues,
                conditions,
                limit: 4,
            });
        }
        res.json({
            success: true,
            body_part,
            duration_minutes,
            level,
            exercises,
            workoutActivity,
            routineSyncNeeded: Boolean(workoutActivity && workoutActivity.exercises?.length > 0),
            exercise_clearance_required: false,
            filtered_against_issues: openIssues.map(i => i.title),
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to suggest workout' });
    }
});
/**
 * POST /api/coach/create-plan-draft
 * Generates a persisted plan draft AND playable workout activity right away via MasterPlanService.
 */
exports.coachRouter.post('/create-plan-draft', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const { requestedLevel = 2, reason = 'Voice coach generated draft routine', mode: rawMode = 'MEAL_AND_WORKOUT', } = req.body;
        const allowedModes = [
            'MEAL_GENERATION',
            'WORKOUT_GENERATION',
            'MEAL_AND_WORKOUT',
            'MEAL_ADAPTATION',
            'WORKOUT_ADAPTATION',
        ];
        const upperMode = String(rawMode || 'MEAL_AND_WORKOUT').toUpperCase();
        const mode = allowedModes.includes(upperMode) ? upperMode : 'MEAL_AND_WORKOUT';
        const result = await masterPlanService_js_1.MasterPlanService.generatePlan({
            userId,
            mode,
            requestNotes: reason,
            requestedLevel,
            activate: false,
        });
        res.json({
            success: true,
            message: result.exerciseClearanceRequired
                ? 'Meal plan draft saved; workouts withheld pending doctor clearance.'
                : 'draft saved, approve it in the app',
            exercise_clearance_required: result.exerciseClearanceRequired,
            draft: result,
            masterPlan: result.masterPlan,
            workoutActivity: result.workoutActivity,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to generate plan draft' });
    }
});
/**
 * POST /api/coach/transcript-turn
 * Persist an individual dialogue turn idempotently
 */
exports.coachRouter.post('/transcript-turn', async (req, res) => {
    try {
        const coachReq = req;
        const callId = coachReq.coachCallId;
        const userId = coachReq.coachUserId;
        const { turn_index, role, text } = req.body;
        if (typeof turn_index !== 'number' || !role || !text) {
            res.status(400).json({
                success: false,
                error: 'turn_index (number), role (user|agent), and text (string) are required',
            });
            return;
        }
        if (role !== 'user' && role !== 'agent') {
            res.status(400).json({
                success: false,
                error: "role must be 'user' or 'agent'",
            });
            return;
        }
        const turn = await (0, postCallExtraction_js_1.saveTranscriptTurn)(callId, userId, turn_index, role, String(text));
        res.json({
            success: true,
            call_id: callId,
            turn_index: turn.turnIndex,
            turn,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to save transcript turn' });
    }
});
/**
 * POST /api/coach/call-ended
 * Finalize call and trigger post-call extraction pipeline
 */
exports.coachRouter.post('/call-ended', async (req, res) => {
    try {
        const coachReq = req;
        const callId = coachReq.coachCallId;
        const userId = coachReq.coachUserId;
        const { duration_s, reason } = req.body;
        const parsedDuration = typeof duration_s === 'number' && !isNaN(duration_s) && duration_s >= 0
            ? Math.min(480, Math.round(duration_s))
            : undefined;
        await callService_js_1.CallService.endCall({
            callId,
            userId,
            reason: reason === 'time_limit' ? 'hard_limit' : 'client_ended',
            durationSecondsOverride: parsedDuration,
        });
        // Run post-call extraction
        const { job, result } = await (0, postCallExtraction_js_1.processCallExtraction)(callId, userId);
        res.json({
            success: true,
            call_id: callId,
            status: job.status,
            job,
            extracted: result,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to process post-call extraction' });
    }
});
/**
 * GET /api/coach/transcript-turns
 * Read all dialogue turns for a call in order
 */
exports.coachRouter.get('/transcript-turns', async (req, res) => {
    try {
        const coachReq = req;
        const callId = coachReq.coachCallId;
        const turns = await (0, postCallExtraction_js_1.getCallTranscriptTurns)(callId);
        res.json({ success: true, call_id: callId, turns });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to get turns' });
    }
});
/**
 * GET /api/coach/extraction-job
 * Read extraction job state for a call
 */
exports.coachRouter.get('/extraction-job', async (req, res) => {
    try {
        const coachReq = req;
        const callId = coachReq.coachCallId;
        const job = await (0, postCallExtraction_js_1.getCallExtractionJob)(callId);
        res.json({ success: true, call_id: callId, job });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to get extraction job' });
    }
});
// ==============================================================================
// HMAC-AUTHENTICATED ONBOARDING CALL AGENT TOOLS (LiveKit worker / server tools)
// userId and callId are derived strictly from verifyCoachSignature session binding.
// ==============================================================================
exports.coachRouter.get('/onboarding/state', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const callId = coachReq.coachCallId;
        const resolution = await sessionService_js_1.OnboardingSessionService.resolveCallMode(userId);
        if (resolution.mode === 'onboarding_new' || resolution.mode === 'onboarding_resume') {
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(userId, callId);
        }
        const result = await onboardingCoach_js_1.OnboardingAgentTools.getOnboardingState(userId);
        res.json({ success: true, call_id: callId, ...result });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to load onboarding state' });
    }
});
exports.coachRouter.post('/onboarding/submit', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const callId = coachReq.coachCallId;
        const { question_id, value, verdict, raw_utterance, reason, confidence, turn_id } = req.body;
        const result = await onboardingCoach_js_1.OnboardingAgentTools.submitAnswer({
            userId,
            callId,
            question_id,
            value,
            verdict,
            raw_utterance: String(raw_utterance ?? ''),
            reason,
            confidence,
            turn_id,
        });
        if (result.staleCall) {
            res.status(409).json({ success: false, ...result });
            return;
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({ success: result.ok, ...result });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to submit onboarding answer' });
    }
});
exports.coachRouter.post('/onboarding/confirm', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const callId = coachReq.coachCallId;
        const { question_id, confirmed, turn_id } = req.body;
        const result = await onboardingCoach_js_1.OnboardingAgentTools.confirmAnswer({
            userId,
            callId,
            question_id,
            confirmed: Boolean(confirmed),
            turn_id,
        });
        if (result.staleCall) {
            res.status(409).json({ success: false, ...result });
            return;
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({ success: result.ok, ...result });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to confirm onboarding answer' });
    }
});
exports.coachRouter.post('/onboarding/defer', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const callId = coachReq.coachCallId;
        const { question_id, reason } = req.body;
        const result = await onboardingCoach_js_1.OnboardingAgentTools.deferQuestion({
            userId,
            callId,
            question_id,
            reason: String(reason || 'Deferred after retries'),
        });
        if (result.staleCall) {
            res.status(409).json({ success: false, ...result });
            return;
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({ success: result.ok, ...result });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to defer question' });
    }
});
exports.coachRouter.post('/onboarding/meta', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const callId = coachReq.coachCallId;
        const { partial_question_id, partial_value, preferred_language } = req.body || {};
        const result = await sessionService_js_1.OnboardingSessionService.saveDraftMeta({
            userId,
            callId,
            partialQuestionId: partial_question_id ? String(partial_question_id) : undefined,
            partialValue: partial_value && typeof partial_value === 'object' ? partial_value : undefined,
            preferredLanguage: preferred_language ? String(preferred_language) : undefined,
        });
        if (result.staleCall) {
            res.status(409).json({ success: false, ...result });
            return;
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({ success: result.ok, ...result });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to save onboarding draft metadata' });
    }
});
/**
 * POST /api/coach/routine-action
 * Executes structured routine/nutrition/habit/swap/period/skin mutations from LiveKit voice calls.
 */
exports.coachRouter.post('/routine-action', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const body = req.body || {};
        const result = await coachActionService_js_1.CoachActionService.executeRoutineMutation({
            userId,
            actionType: body.action_type || body.actionType || 'update_workout',
            targetDateHint: body.target_date || body.targetDateHint,
            slot: body.slot,
            mergeItems: Boolean(body.merge_items ?? body.mergeItems),
            mealsOnly: Boolean(body.meals_only ?? body.mealsOnly),
            workoutsOnly: Boolean(body.workouts_only ?? body.workoutsOnly),
            details: body.details,
            dietOverride: body.diet_override || body.dietOverride,
            overrideRestrictions: body.override_restrictions !== undefined
                ? Boolean(body.override_restrictions)
                : body.overrideRestrictions !== undefined
                    ? Boolean(body.overrideRestrictions)
                    : true,
            dietTypeUpdate: body.diet_type || body.dietTypeUpdate,
            removeAllergiesOrIntolerances: Array.isArray(body.remove_allergies_or_intolerances)
                ? body.remove_allergies_or_intolerances
                : Array.isArray(body.removeAllergiesOrIntolerances)
                    ? body.removeAllergiesOrIntolerances
                    : undefined,
            addAllergiesOrIntolerances: Array.isArray(body.add_allergies_or_intolerances)
                ? body.add_allergies_or_intolerances
                : Array.isArray(body.addAllergiesOrIntolerances)
                    ? body.addAllergiesOrIntolerances
                    : undefined,
            clearAllergies: Boolean(body.clear_allergies ?? body.clearAllergies),
            clearIntolerances: Boolean(body.clear_intolerances ?? body.clearIntolerances),
            distanceKm: body.distance_km !== undefined ? Number(body.distance_km) : body.distanceKm,
            isRunning: Boolean(body.is_running ?? body.isRunning),
            originalFood: body.original_food || body.originalFood,
            replacementFood: body.replacement_food || body.replacementFood,
            skinType: body.skin_type || body.skinType,
        });
        res.json({ success: true, ...result });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to execute routine action' });
    }
});
/**
 * POST /api/coach/query-progress
 * On-demand scoped progress/weight/monthly analytics query for LiveKit voice calls (#12, #16).
 */
exports.coachRouter.post('/query-progress', async (req, res) => {
    try {
        const coachReq = req;
        const userId = coachReq.coachUserId;
        const body = req.body || {};
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const targetDateIso = body.target_date
            ? routinePlanStoreService_js_1.RoutinePlanStoreService.resolveTargetDateIso(String(body.target_date), todayIso, true)
            : todayIso;
        const summary = await coachActionService_js_1.CoachActionService.queryScopedSummary({
            userId,
            period: body.period || 'week',
            targetDateIso,
            focus: body.focus,
        });
        res.json({ success: true, summary });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to query progress summary' });
    }
});

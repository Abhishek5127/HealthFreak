"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BulkSyncService = void 0;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const crypto_1 = require("crypto");
class BulkSyncService {
    static DEFAULT_RETENTION_DAYS = 35;
    static getRetentionDays() {
        const envVal = parseInt(process.env.DAILY_RETENTION_DAYS || '', 10);
        return isNaN(envVal) || envVal <= 0 ? this.DEFAULT_RETENTION_DAYS : envVal;
    }
    /**
     * Returns current calendar date (YYYY-MM-DD) in user's timezone.
     */
    static getTodayInTimezone(tz = 'Asia/Kolkata') {
        try {
            const formatter = new Intl.DateTimeFormat('en-CA', {
                timeZone: tz,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            });
            return formatter.format(new Date());
        }
        catch {
            return new Date().toISOString().slice(0, 10);
        }
    }
    /**
     * Computes difference in calendar days between eventDate and todayDate.
     * Positive means future; negative means past.
     */
    static getDaysDifference(eventDate, referenceDate) {
        const eParts = eventDate.split('-').map(Number);
        const rParts = referenceDate.split('-').map(Number);
        const eUtc = Date.UTC(eParts[0], eParts[1] - 1, eParts[2]);
        const rUtc = Date.UTC(rParts[0], rParts[1] - 1, rParts[2]);
        return Math.round((eUtc - rUtc) / (24 * 60 * 60 * 1000));
    }
    /**
     * Main bulk sync processor for array of events and optional client_state.
     */
    static async processBulkSync(userId, body) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const result = {
            success: true,
            processed_events: 0,
            stale_events: 0,
            rejected_future_events: 0,
            errors: [],
        };
        if (!pool) {
            result.errors.push('Database pool not available');
            return result;
        }
        await supabaseClient_js_1.SupabaseDb.ensureIdleColumns();
        // 1. Ensure user profile exists
        try {
            await pool.query(`INSERT INTO profiles (id, name, created_at, updated_at)
         VALUES ($1, $2, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`, [userId, userId.replace('usr_', '')]);
        }
        catch (err) {
            result.errors.push(`Profile ensure error: ${err.message}`);
        }
        // 2. Fetch user's configured timezone
        let userTz = 'Asia/Kolkata';
        try {
            const tzRes = await pool.query('SELECT timezone FROM profiles WHERE id = $1 LIMIT 1;', [userId]);
            if (tzRes.rows[0]?.timezone) {
                userTz = tzRes.rows[0].timezone;
            }
        }
        catch {
            // Fallback to default
        }
        const todayInTz = this.getTodayInTimezone(userTz);
        const retentionDays = this.getRetentionDays();
        // 3. Process events array (up to 100 events)
        const rawEvents = Array.isArray(body.events) ? body.events.slice(0, 100) : [];
        for (const rawEvt of rawEvents) {
            const date = rawEvt.local_date;
            if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                result.errors.push(`Invalid event date: ${date}`);
                continue;
            }
            const diff = this.getDaysDifference(date, todayInTz);
            // Future date check (> +1 day allowance for timezone shifts)
            if (diff > 1) {
                result.rejected_future_events++;
                result.errors.push(`Event date ${date} is in the future relative to user timezone ${userTz}`);
                continue;
            }
            // Stale date check (> DAILY_RETENTION_DAYS ago)
            if (diff < -retentionDays) {
                result.stale_events++;
                continue;
            }
            const eventType = rawEvt.event_type;
            const eventId = rawEvt.event_id || rawEvt.id || (0, crypto_1.randomUUID)();
            const p = rawEvt.payload || rawEvt;
            try {
                switch (eventType) {
                    case 'daily_snapshot': {
                        await this.upsertSnapshotEvent(pool, userId, date, p);
                        result.processed_events++;
                        break;
                    }
                    case 'water_delta': {
                        await this.upsertWaterDelta(pool, userId, date, eventId, p);
                        result.processed_events++;
                        break;
                    }
                    case 'water_reset': {
                        await this.resetWaterForDate(pool, userId, date);
                        result.processed_events++;
                        break;
                    }
                    case 'exercise_completed': {
                        await this.upsertExerciseEvent(pool, userId, date, eventId, p);
                        result.processed_events++;
                        break;
                    }
                    case 'mood_checkin': {
                        await this.upsertMoodEvent(pool, userId, date, eventId, p);
                        result.processed_events++;
                        break;
                    }
                    case 'sleep_session': {
                        await this.upsertSleepEvent(pool, userId, date, eventId, p);
                        result.processed_events++;
                        break;
                    }
                    case 'weight_entry': {
                        await this.upsertWeightEvent(pool, userId, date, eventId, p);
                        result.processed_events++;
                        break;
                    }
                    case 'habit_toggle': {
                        const habitKey = String(p.habit_key || p.habitKey || '').trim();
                        if (habitKey) {
                            await supabaseClient_js_1.SupabaseDb.upsertHabitCompletion(userId, date, habitKey, Boolean(p.completed));
                            result.processed_events++;
                        }
                        break;
                    }
                    case 'streak_update': {
                        const streakDays = Math.max(0, parseInt(String(p.streak_days ?? p.streakDays ?? 0), 10) || 0);
                        const lastCompletedDate = p.last_completed_date ?? p.lastCompletedDate ?? null;
                        const lastActiveDate = p.last_active_date ?? p.lastActiveDate ?? date;
                        await supabaseClient_js_1.SupabaseDb.upsertStreakState(userId, streakDays, lastCompletedDate, lastActiveDate);
                        result.processed_events++;
                        break;
                    }
                    case 'sleep_schedule': {
                        const bedtimeHour = Math.max(0, Math.min(23, parseInt(String(p.bedtime_hour ?? p.bedtimeHour ?? 23), 10) || 0));
                        const bedtimeMinute = Math.max(0, Math.min(59, parseInt(String(p.bedtime_minute ?? p.bedtimeMinute ?? 0), 10) || 0));
                        const targetDurationMinutes = Math.max(240, Math.min(720, parseInt(String(p.target_duration_minutes ?? p.targetDurationMinutes ?? 480), 10) || 480));
                        await supabaseClient_js_1.SupabaseDb.upsertSleepSchedule(userId, bedtimeHour, bedtimeMinute, targetDurationMinutes);
                        result.processed_events++;
                        break;
                    }
                    case 'water_goal': {
                        const waterGoalMl = Math.max(500, Math.min(15000, parseInt(String(p.water_goal_ml ?? p.waterGoalMl ?? 0), 10) || 0));
                        if (waterGoalMl >= 500) {
                            await pool.query(`UPDATE profiles SET water_goal_ml = $1, updated_at = NOW() WHERE id = $2;`, [waterGoalMl, userId]);
                            result.processed_events++;
                        }
                        break;
                    }
                    default:
                        // Unknown event type, attempt generic snapshot fallback if metrics present
                        if (p.steps !== undefined || p.water_ml !== undefined) {
                            await this.upsertSnapshotEvent(pool, userId, date, p);
                            result.processed_events++;
                        }
                        break;
                }
            }
            catch (err) {
                result.errors.push(`Error processing ${eventType} on ${date}: ${err.message}`);
            }
        }
        // 4. Process client_state if supplied
        if (body.client_state) {
            const cs = body.client_state;
            const csDate = cs.local_date || todayInTz;
            const diff = this.getDaysDifference(csDate, todayInTz);
            if (diff >= -retentionDays && diff <= 1) {
                try {
                    await this.upsertClientState(userId, csDate, cs);
                }
                catch (err) {
                    result.errors.push(`Client state update error: ${err.message}`);
                }
            }
        }
        return result;
    }
    /**
     * Upsert a daily snapshot record with GREATEST semantics on steps and cumulative metrics.
     */
    static async upsertSnapshotEvent(pool, userId, localDate, data) {
        const steps = Math.max(0, parseInt(data.steps, 10) || 0);
        const stepGoal = Math.max(1, parseInt(data.step_goal, 10) || 10000);
        const caloriesIn = Math.max(0, parseFloat(data.calories_in) || 0);
        const calorieTarget = Math.max(0, parseFloat(data.calorie_target) || 2000);
        const proteinG = Math.max(0, parseFloat(data.protein_g) || 0);
        const carbsG = Math.max(0, parseFloat(data.carbs_g) || 0);
        const fatG = Math.max(0, parseFloat(data.fat_g) || 0);
        const fiberG = Math.max(0, parseFloat(data.fiber_g) || 0);
        const waterMl = Math.max(0, parseInt(data.water_ml, 10) || 0);
        const workoutsDone = Math.max(0, parseInt(data.workouts_done, 10) || 0);
        const activeMinutes = Math.max(0, parseInt(data.active_minutes, 10) || 0);
        const idleMinutes = Math.max(0, parseInt(data.idle_minutes, 10) || 0);
        const longestIdleMinutes = Math.max(0, parseInt(data.longest_idle_minutes, 10) || 0);
        const weightKg = data.weight_kg ? parseFloat(data.weight_kg) : null;
        const mood = data.mood || null;
        const planDayCompleted = Boolean(data.plan_day_completed);
        const source = data.source || 'device';
        const forceAuthoritative = Boolean(data.force_authoritative);
        const resetWater = Boolean(data.reset_water);
        await pool.query(`INSERT INTO daily_health_snapshots (
         user_id, local_date, steps, step_goal,
         calories_in, calorie_target, protein_g, carbs_g, fat_g, fiber_g,
         water_ml, workouts_done, active_minutes, idle_minutes, longest_idle_minutes,
         weight_kg, mood, plan_day_completed, source, synced_at, updated_at
       ) VALUES (
         $1, $2, $3, $4,
         $5, $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15,
         $16, $17, $18, $19, NOW(), NOW()
       )
       ON CONFLICT (user_id, local_date) DO UPDATE SET
         steps = CASE WHEN $20 THEN EXCLUDED.steps ELSE GREATEST(daily_health_snapshots.steps, EXCLUDED.steps) END,
         step_goal = CASE WHEN EXCLUDED.step_goal > 0 THEN EXCLUDED.step_goal ELSE daily_health_snapshots.step_goal END,
         calories_in = CASE WHEN EXCLUDED.calories_in > 0 THEN EXCLUDED.calories_in ELSE daily_health_snapshots.calories_in END,
         calorie_target = CASE WHEN EXCLUDED.calorie_target > 0 THEN EXCLUDED.calorie_target ELSE daily_health_snapshots.calorie_target END,
         protein_g = CASE WHEN EXCLUDED.protein_g > 0 THEN EXCLUDED.protein_g ELSE daily_health_snapshots.protein_g END,
         carbs_g = CASE WHEN EXCLUDED.carbs_g > 0 THEN EXCLUDED.carbs_g ELSE daily_health_snapshots.carbs_g END,
         fat_g = CASE WHEN EXCLUDED.fat_g > 0 THEN EXCLUDED.fat_g ELSE daily_health_snapshots.fat_g END,
         fiber_g = CASE WHEN EXCLUDED.fiber_g > 0 THEN EXCLUDED.fiber_g ELSE daily_health_snapshots.fiber_g END,
         water_ml = CASE WHEN $21 THEN EXCLUDED.water_ml ELSE GREATEST(daily_health_snapshots.water_ml, EXCLUDED.water_ml) END,
         workouts_done = GREATEST(daily_health_snapshots.workouts_done, EXCLUDED.workouts_done),
         active_minutes = CASE WHEN $20 THEN EXCLUDED.active_minutes ELSE GREATEST(daily_health_snapshots.active_minutes, EXCLUDED.active_minutes) END,
         idle_minutes = GREATEST(daily_health_snapshots.idle_minutes, EXCLUDED.idle_minutes),
         longest_idle_minutes = GREATEST(daily_health_snapshots.longest_idle_minutes, EXCLUDED.longest_idle_minutes),
         weight_kg = COALESCE(EXCLUDED.weight_kg, daily_health_snapshots.weight_kg),
         mood = COALESCE(EXCLUDED.mood, daily_health_snapshots.mood),
         plan_day_completed = daily_health_snapshots.plan_day_completed OR EXCLUDED.plan_day_completed,
         source = EXCLUDED.source,
         synced_at = NOW(),
         updated_at = NOW();`, [
            userId,
            localDate,
            steps,
            stepGoal,
            caloriesIn,
            calorieTarget,
            proteinG,
            carbsG,
            fatG,
            fiberG,
            waterMl,
            workoutsDone,
            activeMinutes,
            idleMinutes,
            longestIdleMinutes,
            weightKg,
            mood,
            planDayCompleted,
            source,
            forceAuthoritative,
            resetWater,
        ]);
    }
    /**
     * Upserts client immediate state (e.g. before a voice call or prompt generation).
     */
    static async upsertClientState(userId, localDate, cs) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return;
        const steps = cs.steps !== undefined ? Math.max(0, parseInt(String(cs.steps), 10) || 0) : null;
        const waterMl = cs.water_ml !== undefined ? Math.max(0, parseInt(String(cs.water_ml), 10) || 0) : null;
        const mood = cs.mood || null;
        const weightKg = cs.weight_kg ? parseFloat(String(cs.weight_kg)) : null;
        const activeMinutes = cs.active_minutes !== undefined ? Math.max(0, parseInt(String(cs.active_minutes), 10) || 0) : null;
        const workoutsDone = cs.workouts_done !== undefined ? Math.max(0, parseInt(String(cs.workouts_done), 10) || 0) : null;
        const idleMinutes = cs.idle_minutes !== undefined ? Math.max(0, parseInt(String(cs.idle_minutes), 10) || 0) : null;
        const longestIdleMinutes = cs.longest_idle_minutes !== undefined ? Math.max(0, parseInt(String(cs.longest_idle_minutes), 10) || 0) : null;
        const forceAuthoritative = Boolean(cs.force_authoritative);
        const waterReset = Boolean(cs.water_reset);
        await pool.query(`INSERT INTO daily_health_snapshots (
         user_id, local_date, steps, water_ml, mood, weight_kg, active_minutes, workouts_done, idle_minutes, longest_idle_minutes, synced_at, updated_at
       ) VALUES (
         $1, $2, COALESCE($3, 0), COALESCE($4, 0), $5, $6, COALESCE($7, 0), COALESCE($8, 0), COALESCE($9, 0), COALESCE($10, 0), NOW(), NOW()
       )
       ON CONFLICT (user_id, local_date) DO UPDATE SET
         steps = CASE WHEN $3 IS NOT NULL THEN (CASE WHEN $11 THEN $3 ELSE GREATEST(daily_health_snapshots.steps, $3) END) ELSE daily_health_snapshots.steps END,
         water_ml = CASE WHEN $4 IS NOT NULL THEN (CASE WHEN $12 THEN $4 ELSE GREATEST(daily_health_snapshots.water_ml, $4) END) ELSE daily_health_snapshots.water_ml END,
         mood = COALESCE($5, daily_health_snapshots.mood),
         weight_kg = COALESCE($6, daily_health_snapshots.weight_kg),
         active_minutes = CASE WHEN $7 IS NOT NULL THEN (CASE WHEN $11 THEN $7 ELSE GREATEST(daily_health_snapshots.active_minutes, $7) END) ELSE daily_health_snapshots.active_minutes END,
         workouts_done = CASE WHEN $8 IS NOT NULL THEN GREATEST(daily_health_snapshots.workouts_done, $8) ELSE daily_health_snapshots.workouts_done END,
         idle_minutes = CASE WHEN $9 IS NOT NULL THEN GREATEST(daily_health_snapshots.idle_minutes, $9) ELSE daily_health_snapshots.idle_minutes END,
         longest_idle_minutes = CASE WHEN $10 IS NOT NULL THEN GREATEST(daily_health_snapshots.longest_idle_minutes, $10) ELSE daily_health_snapshots.longest_idle_minutes END,
         synced_at = NOW(),
         updated_at = NOW();`, [
            userId,
            localDate,
            steps,
            waterMl,
            mood,
            weightKg,
            activeMinutes,
            workoutsDone,
            idleMinutes,
            longestIdleMinutes,
            forceAuthoritative,
            waterReset,
        ]);
        // If weight, water_goal_ml, or step_goal provided in client state, update profiles table too
        if (weightKg !== null) {
            await pool.query(`UPDATE profiles SET weight_kg = $1, updated_at = NOW() WHERE id = $2;`, [weightKg, userId]);
        }
        const waterGoalMl = cs.water_goal_ml ? parseInt(String(cs.water_goal_ml), 10) : NaN;
        if (!isNaN(waterGoalMl) && waterGoalMl >= 500 && waterGoalMl <= 15000) {
            await pool.query(`UPDATE profiles SET water_goal_ml = $1, updated_at = NOW() WHERE id = $2;`, [waterGoalMl, userId]);
        }
        const csStepGoal = cs.step_goal ? parseInt(String(cs.step_goal), 10) : NaN;
        if (!isNaN(csStepGoal) && csStepGoal >= 1000 && csStepGoal <= 100000) {
            await pool.query(`UPDATE profiles SET step_goal = $1, updated_at = NOW() WHERE id = $2;`, [csStepGoal, userId]);
        }
    }
    /**
     * Resets all logged water entries for a specific user/date back to 0 ml.
     */
    static async resetWaterForDate(pool, userId, localDate) {
        await pool.query(`DELETE FROM water_intake_logs WHERE user_id = $1 AND local_date = $2;`, [userId, localDate]);
        await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, water_ml, synced_at, updated_at)
       VALUES ($1, $2, 0, NOW(), NOW())
       ON CONFLICT (user_id, local_date) DO UPDATE SET
         water_ml = 0,
         synced_at = NOW(),
         updated_at = NOW();`, [userId, localDate]);
    }
    /**
     * Idempotent water intake delta with client event_id.
     */
    static async upsertWaterDelta(pool, userId, localDate, eventId, p) {
        const amountMl = parseInt(p.amount_ml, 10) || 0;
        const loggedAt = p.logged_at ? new Date(p.logged_at) : new Date();
        if (amountMl !== 0) {
            // 1. Insert idempotent water log
            await pool.query(`INSERT INTO water_intake_logs (id, user_id, local_date, amount_ml, logged_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING;`, [eventId, userId, localDate, amountMl, loggedAt]);
            // 2. Recalculate total water for day from logs
            const sumRes = await pool.query(`SELECT COALESCE(SUM(amount_ml), 0)::int AS total_ml FROM water_intake_logs WHERE user_id = $1 AND local_date = $2;`, [userId, localDate]);
            const computedTotal = sumRes.rows[0]?.total_ml || 0;
            // 3. Update snapshot with GREATEST(existing, computedTotal)
            await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, water_ml, synced_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           water_ml = GREATEST(daily_health_snapshots.water_ml, $3),
           synced_at = NOW(),
           updated_at = NOW();`, [userId, localDate, computedTotal]);
        }
    }
    /**
     * Idempotent exercise log insert and snapshot workout increment.
     */
    static async upsertExerciseEvent(pool, userId, localDate, eventId, p) {
        const activityType = p.activity_type || 'workout';
        const durationMin = Math.max(1, parseInt(p.duration_minutes, 10) || 30);
        const intensity = p.intensity || 'moderate';
        const caloriesBurned = p.calories_burned ? parseInt(p.calories_burned, 10) : null;
        const notes = p.notes || null;
        await pool.query(`INSERT INTO activity_logs (id, user_id, local_date, activity_type, duration_minutes, intensity, calories_burned, notes, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (id) DO NOTHING;`, [eventId, userId, localDate, activityType, durationMin, intensity, caloriesBurned, notes]);
        // Increment workouts_done & active_minutes in daily snapshot
        await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, workouts_done, active_minutes, synced_at, updated_at)
       VALUES ($1, $2, 1, $3, NOW(), NOW())
       ON CONFLICT (user_id, local_date) DO UPDATE SET
         workouts_done = daily_health_snapshots.workouts_done + 1,
         active_minutes = daily_health_snapshots.active_minutes + $3,
         synced_at = NOW(),
         updated_at = NOW();`, [userId, localDate, durationMin]);
    }
    /**
     * Mood checkin event.
     */
    static async upsertMoodEvent(pool, userId, localDate, eventId, p) {
        const mood = p.mood || 'balanced';
        const energyScore = p.energy_score ? parseInt(p.energy_score, 10) : null;
        const notes = p.notes || null;
        await pool.query(`INSERT INTO daily_checkins (id, user_id, local_date, mood, energy_score, notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (user_id, local_date) DO UPDATE SET
         mood = EXCLUDED.mood,
         energy_score = COALESCE(EXCLUDED.energy_score, daily_checkins.energy_score),
         notes = COALESCE(EXCLUDED.notes, daily_checkins.notes);`, [eventId, userId, localDate, mood, energyScore, notes]);
        await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, mood, synced_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (user_id, local_date) DO UPDATE SET
         mood = EXCLUDED.mood,
         synced_at = NOW(),
         updated_at = NOW();`, [userId, localDate, mood]);
    }
    /**
     * Sleep session event.
     */
    static async upsertSleepEvent(pool, userId, localDate, eventId, p) {
        const rawBed = p.bed_time ?? p.bedTime;
        const rawWake = p.wake_time ?? p.wakeTime;
        const bedTime = rawBed ? new Date(rawBed) : new Date();
        const wakeTime = rawWake ? new Date(rawWake) : new Date();
        const parsedDur = parseFloat(p.duration_hours ?? p.durationHours);
        const durationHours = !isNaN(parsedDur) && parsedDur >= 0 ? parsedDur : 7.0;
        const rawQuality = p.quality_rating ?? p.qualityRating;
        const parsedQuality = rawQuality !== undefined && rawQuality !== null ? parseInt(String(rawQuality), 10) : NaN;
        const quality = !isNaN(parsedQuality) ? parsedQuality : null;
        await pool.query(`INSERT INTO sleep_logs (id, user_id, local_date, bed_time, wake_time, duration_hours, quality_rating)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING;`, [eventId, userId, localDate, bedTime, wakeTime, durationHours, quality]);
    }
    /**
     * Weight entry event: logs measurement, updates profile weight, updates snapshot weight.
     */
    static async upsertWeightEvent(pool, userId, localDate, eventId, p) {
        const weightKg = parseFloat(p.weight_kg);
        if (!isNaN(weightKg) && weightKg > 20 && weightKg < 350) {
            await pool.query(`INSERT INTO health_measurements (id, user_id, measurement_type, value, unit, measured_date)
         VALUES ($1, $2, 'weight', $3, 'kg', NOW())
         ON CONFLICT (id) DO NOTHING;`, [eventId, userId, weightKg]);
            await supabaseClient_js_1.SupabaseDb.ensureRoutineSyncTables();
            await pool.query(`INSERT INTO weight_logs (id, user_id, local_date, weight_kg, source, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'sync', NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           weight_kg = EXCLUDED.weight_kg,
           source = EXCLUDED.source,
           updated_at = NOW();`, [`wlog_${userId}_${localDate}`, userId, localDate, weightKg]);
            await pool.query(`UPDATE profiles SET weight_kg = $1, updated_at = NOW() WHERE id = $2;`, [weightKg, userId]);
            await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, weight_kg, synced_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           weight_kg = EXCLUDED.weight_kg,
           synced_at = NOW(),
           updated_at = NOW();`, [userId, localDate, weightKg]);
        }
    }
}
exports.BulkSyncService = BulkSyncService;

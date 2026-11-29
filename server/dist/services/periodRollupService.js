"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PeriodRollupService = void 0;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
class PeriodRollupService {
    /**
     * Helper to format a Date into YYYY-MM-DD
     */
    static formatDateString(d) {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
    /**
     * Calculates Monday-Sunday calendar week boundaries for a given date.
     */
    static getWeekBoundaries(referenceDate = new Date()) {
        const d = new Date(referenceDate);
        const day = d.getDay();
        // Monday is day 1, Sunday is day 0
        const diffToMonday = day === 0 ? -6 : 1 - day;
        const monday = new Date(d);
        monday.setDate(d.getDate() + diffToMonday);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        const todayStr = this.formatDateString(new Date());
        const sundayStr = this.formatDateString(sunday);
        return {
            period_start: this.formatDateString(monday),
            period_end: sundayStr,
            days_in_period: 7,
            is_current: todayStr <= sundayStr && todayStr >= this.formatDateString(monday),
        };
    }
    /**
     * Calculates 1st to last day of month boundaries.
     */
    static getMonthBoundaries(referenceDate = new Date()) {
        const d = new Date(referenceDate);
        const firstDay = new Date(d.getFullYear(), d.getMonth(), 1);
        const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0);
        const todayStr = this.formatDateString(new Date());
        const lastDayStr = this.formatDateString(lastDay);
        return {
            period_start: this.formatDateString(firstDay),
            period_end: lastDayStr,
            days_in_period: lastDay.getDate(),
            is_current: todayStr <= lastDayStr && todayStr >= this.formatDateString(firstDay),
        };
    }
    /**
     * Rolls up snapshots into health_period_summaries for a specific user and date range.
     */
    static async rollupPeriod(userId, periodType, period) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return null;
        try {
            // 1. Fetch user goal & water target for baseline comparison
            const profRes = await pool.query(`SELECT step_goal, water_goal_ml FROM profiles WHERE id = $1 LIMIT 1;`, [userId]);
            const userStepGoal = profRes.rows[0]?.step_goal || 10000;
            const userWaterGoal = profRes.rows[0]?.water_goal_ml || 2500;
            // 2. Fetch all daily_health_snapshots in the period
            const snapsRes = await pool.query(`SELECT * FROM daily_health_snapshots
         WHERE user_id = $1 AND local_date >= $2 AND local_date <= $3
         ORDER BY local_date ASC;`, [userId, period.period_start, period.period_end]);
            const rows = snapsRes.rows;
            const daysWithData = rows.length;
            let stepsTotal = 0;
            let stepGoalDaysHit = 0;
            let bestDayDate = null;
            let bestDaySteps = 0;
            let waterTotalMl = 0;
            let waterGoalDaysHit = 0;
            let caloriesTotal = 0;
            let proteinTotal = 0;
            let carbsTotal = 0;
            let fatTotal = 0;
            let fiberTotal = 0;
            let workoutsCount = 0;
            let activeMinutesTotal = 0;
            let weightStartKg = null;
            let weightEndKg = null;
            let weightMinKg = null;
            let weightMaxKg = null;
            const moodCounts = {};
            for (const r of rows) {
                const steps = r.steps || 0;
                stepsTotal += steps;
                if (steps >= (r.step_goal || userStepGoal)) {
                    stepGoalDaysHit++;
                }
                if (steps > bestDaySteps) {
                    bestDaySteps = steps;
                    bestDayDate = r.local_date;
                }
                const water = r.water_ml || 0;
                waterTotalMl += water;
                if (water >= userWaterGoal) {
                    waterGoalDaysHit++;
                }
                caloriesTotal += parseFloat(r.calories_in) || 0;
                proteinTotal += parseFloat(r.protein_g) || 0;
                carbsTotal += parseFloat(r.carbs_g) || 0;
                fatTotal += parseFloat(r.fat_g) || 0;
                fiberTotal += parseFloat(r.fiber_g) || 0;
                workoutsCount += r.workouts_done || 0;
                activeMinutesTotal += r.active_minutes || 0;
                if (r.mood) {
                    moodCounts[r.mood] = (moodCounts[r.mood] || 0) + 1;
                }
                if (r.weight_kg) {
                    const w = parseFloat(r.weight_kg);
                    if (weightStartKg === null)
                        weightStartKg = w;
                    weightEndKg = w;
                    if (weightMinKg === null || w < weightMinKg)
                        weightMinKg = w;
                    if (weightMaxKg === null || w > weightMaxKg)
                        weightMaxKg = w;
                }
            }
            const activeDays = Math.max(1, daysWithData);
            const stepsAvg = Math.round(stepsTotal / activeDays);
            const waterAvg = Math.round(waterTotalMl / activeDays);
            const caloriesAvg = Math.round(caloriesTotal / activeDays);
            const proteinAvg = Math.round(proteinTotal / activeDays);
            const weightChangeKg = weightStartKg !== null && weightEndKg !== null ? parseFloat((weightEndKg - weightStartKg).toFixed(2)) : null;
            const isFinalized = !period.is_current;
            const finalizedAt = isFinalized ? new Date() : null;
            const sourceRowCounts = {
                snapshots_count: daysWithData,
                steps_total: stepsTotal,
            };
            const upsertRes = await pool.query(`INSERT INTO health_period_summaries (
           user_id, period_type, period_start, period_end, days_in_period,
           days_with_data, steps_total, steps_avg_per_active_day, step_goal_days_hit,
           best_day_date, best_day_steps, water_total_ml, water_avg_ml, water_goal_days_hit,
           calories_total, calories_avg, protein_total, protein_avg, carbs_total, fat_total, fiber_total,
           workouts_count, active_minutes_total,
           weight_start_kg, weight_end_kg, weight_min_kg, weight_max_kg, weight_change_kg,
           mood_counts, finalized_at, source_row_counts, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9,
           $10, $11, $12, $13, $14,
           $15, $16, $17, $18, $19, $20, $21,
           $22, $23,
           $24, $25, $26, $27, $28,
           $29, $30, $31, NOW()
         )
         ON CONFLICT (user_id, period_type, period_start) DO UPDATE SET
           period_end = EXCLUDED.period_end,
           days_in_period = EXCLUDED.days_in_period,
           days_with_data = EXCLUDED.days_with_data,
           steps_total = EXCLUDED.steps_total,
           steps_avg_per_active_day = EXCLUDED.steps_avg_per_active_day,
           step_goal_days_hit = EXCLUDED.step_goal_days_hit,
           best_day_date = EXCLUDED.best_day_date,
           best_day_steps = EXCLUDED.best_day_steps,
           water_total_ml = EXCLUDED.water_total_ml,
           water_avg_ml = EXCLUDED.water_avg_ml,
           water_goal_days_hit = EXCLUDED.water_goal_days_hit,
           calories_total = EXCLUDED.calories_total,
           calories_avg = EXCLUDED.calories_avg,
           protein_total = EXCLUDED.protein_total,
           protein_avg = EXCLUDED.protein_avg,
           carbs_total = EXCLUDED.carbs_total,
           fat_total = EXCLUDED.fat_total,
           fiber_total = EXCLUDED.fiber_total,
           workouts_count = EXCLUDED.workouts_count,
           active_minutes_total = EXCLUDED.active_minutes_total,
           weight_start_kg = EXCLUDED.weight_start_kg,
           weight_end_kg = EXCLUDED.weight_end_kg,
           weight_min_kg = EXCLUDED.weight_min_kg,
           weight_max_kg = EXCLUDED.weight_max_kg,
           weight_change_kg = EXCLUDED.weight_change_kg,
           mood_counts = EXCLUDED.mood_counts,
           finalized_at = EXCLUDED.finalized_at,
           source_row_counts = EXCLUDED.source_row_counts,
           updated_at = NOW()
         RETURNING *;`, [
                userId,
                periodType,
                period.period_start,
                period.period_end,
                period.days_in_period,
                daysWithData,
                stepsTotal,
                stepsAvg,
                stepGoalDaysHit,
                bestDayDate,
                bestDaySteps,
                waterTotalMl,
                waterAvg,
                waterGoalDaysHit,
                caloriesTotal,
                caloriesAvg,
                proteinTotal,
                proteinAvg,
                carbsTotal,
                fatTotal,
                fiberTotal,
                workoutsCount,
                activeMinutesTotal,
                weightStartKg,
                weightEndKg,
                weightMinKg,
                weightMaxKg,
                weightChangeKg,
                JSON.stringify(moodCounts),
                finalizedAt,
                JSON.stringify(sourceRowCounts),
            ]);
            return upsertRes.rows[0];
        }
        catch (err) {
            console.warn(`[PeriodRollupService] Error rolling up ${periodType} for user ${userId}:`, err?.message);
            return null;
        }
    }
    /**
     * Computes/updates current week, previous week, current month, and previous month summaries.
     */
    static async ensureSummaries(userId, asOfDate = new Date()) {
        const curWeek = this.getWeekBoundaries(asOfDate);
        const prevWeekRef = new Date(asOfDate);
        prevWeekRef.setDate(prevWeekRef.getDate() - 7);
        const prevWeek = this.getWeekBoundaries(prevWeekRef);
        const curMonth = this.getMonthBoundaries(asOfDate);
        const prevMonthRef = new Date(asOfDate);
        prevMonthRef.setMonth(prevMonthRef.getMonth() - 1);
        const prevMonth = this.getMonthBoundaries(prevMonthRef);
        await this.rollupPeriod(userId, 'week', curWeek);
        await this.rollupPeriod(userId, 'week', prevWeek);
        await this.rollupPeriod(userId, 'month', curMonth);
        await this.rollupPeriod(userId, 'month', prevMonth);
    }
    /**
     * Fetches recent weekly or monthly summaries for user.
     */
    static async getSummaries(userId, periodType, limit = 4) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return [];
        try {
            const res = await pool.query(`SELECT * FROM health_period_summaries
         WHERE user_id = $1 AND period_type = $2
         ORDER BY period_start DESC
         LIMIT $3;`, [userId, periodType, limit]);
            return res.rows;
        }
        catch (err) {
            console.warn('[PeriodRollupService] getSummaries error:', err?.message);
            return [];
        }
    }
    /**
     * Background job executor: flag-gated by ROLLUP_JOB_ENABLED (default false).
     */
    static async runRollupSweep() {
        const isEnabled = process.env.ROLLUP_JOB_ENABLED === 'true';
        if (!isEnabled) {
            console.log('[PeriodRollupService] (DRY-RUN) ROLLUP_JOB_ENABLED=false; automatic period sweep skipped.');
            return;
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return;
        try {
            const usersRes = await pool.query(`SELECT id FROM profiles;`);
            for (const row of usersRes.rows) {
                await this.ensureSummaries(row.id);
            }
            console.log(`[PeriodRollupService] Sweep completed for ${usersRes.rows.length} users.`);
        }
        catch (err) {
            console.error('[PeriodRollupService] Sweep error:', err?.message);
        }
    }
}
exports.PeriodRollupService = PeriodRollupService;

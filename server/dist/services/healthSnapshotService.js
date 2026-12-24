"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthSnapshotService = exports.DailySyncPayloadSchema = void 0;
const zod_1 = require("zod");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
exports.DailySyncPayloadSchema = zod_1.z.object({
    local_date: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
    steps: zod_1.z.number().int().nonnegative().default(0),
    step_goal: zod_1.z.number().int().positive().default(10000),
    calories_in: zod_1.z.number().nonnegative().default(0),
    calorie_target: zod_1.z.number().nonnegative().default(2000),
    protein_g: zod_1.z.number().nonnegative().default(0),
    carbs_g: zod_1.z.number().nonnegative().default(0),
    fat_g: zod_1.z.number().nonnegative().default(0),
    fiber_g: zod_1.z.number().nonnegative().default(0),
    water_ml: zod_1.z.number().int().nonnegative().default(0),
    workouts_done: zod_1.z.number().int().nonnegative().default(0),
    plan_day_completed: zod_1.z.boolean().default(false),
    source: zod_1.z.string().default('device'),
});
class HealthSnapshotService {
    // In-memory fallback cache when PostgreSQL is in mock/offline mode
    static mockSnapshots = new Map();
    /**
     * Idempotent sync of daily health snapshot
     */
    static async syncDailySnapshot(userId, payload) {
        const validated = exports.DailySyncPayloadSchema.parse(payload);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                // Ensure user profile exists to avoid FK error (never invent height or body data)
                await pool.query(`INSERT INTO profiles (id, name, height_cm, created_at, updated_at)
           VALUES ($1, $2, NULL, NOW(), NOW())
           ON CONFLICT (id) DO NOTHING;`, [userId, userId.replace('usr_', '')]);
                const res = await pool.query(`INSERT INTO daily_health_snapshots (
             user_id, local_date, steps, step_goal,
             calories_in, calorie_target, protein_g, carbs_g, fat_g, fiber_g,
             water_ml, workouts_done, plan_day_completed, source, synced_at, updated_at
           ) VALUES (
             $1, $2, $3, $4,
             $5, $6, $7, $8, $9, $10,
             $11, $12, $13, $14, NOW(), NOW()
           )
           ON CONFLICT (user_id, local_date) DO UPDATE SET
             steps = GREATEST(daily_health_snapshots.steps, EXCLUDED.steps),
             step_goal = EXCLUDED.step_goal,
             calories_in = CASE WHEN EXCLUDED.calories_in > 0 THEN EXCLUDED.calories_in ELSE daily_health_snapshots.calories_in END,
             calorie_target = COALESCE(NULLIF(EXCLUDED.calorie_target, 0), daily_health_snapshots.calorie_target),
             protein_g = CASE WHEN EXCLUDED.protein_g > 0 THEN EXCLUDED.protein_g ELSE daily_health_snapshots.protein_g END,
             carbs_g = CASE WHEN EXCLUDED.carbs_g > 0 THEN EXCLUDED.carbs_g ELSE daily_health_snapshots.carbs_g END,
             fat_g = CASE WHEN EXCLUDED.fat_g > 0 THEN EXCLUDED.fat_g ELSE daily_health_snapshots.fat_g END,
             fiber_g = CASE WHEN EXCLUDED.fiber_g > 0 THEN EXCLUDED.fiber_g ELSE daily_health_snapshots.fiber_g END,
             water_ml = GREATEST(COALESCE(daily_health_snapshots.water_ml, 0), EXCLUDED.water_ml),
             workouts_done = GREATEST(COALESCE(daily_health_snapshots.workouts_done, 0), EXCLUDED.workouts_done),
             plan_day_completed = COALESCE(daily_health_snapshots.plan_day_completed, FALSE) OR EXCLUDED.plan_day_completed,
             source = EXCLUDED.source,
             synced_at = NOW(),
             updated_at = NOW()
           RETURNING *;`, [
                    userId,
                    validated.local_date,
                    validated.steps,
                    validated.step_goal,
                    validated.calories_in,
                    validated.calorie_target,
                    validated.protein_g,
                    validated.carbs_g,
                    validated.fat_g,
                    validated.fiber_g,
                    validated.water_ml,
                    validated.workouts_done,
                    validated.plan_day_completed,
                    validated.source,
                ]);
                if (res.rows[0]) {
                    return res.rows[0];
                }
            }
            catch (err) {
                console.warn('[HealthSnapshotService] Postgres sync error, saving to fallback cache:', err.message);
            }
        }
        // Fallback in-memory
        if (!this.mockSnapshots.has(userId)) {
            this.mockSnapshots.set(userId, new Map());
        }
        const userMap = this.mockSnapshots.get(userId);
        const record = {
            ...validated,
            user_id: userId,
            synced_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };
        userMap.set(validated.local_date, record);
        return record;
    }
    /**
     * Fetches snapshots for the last N days
     */
    static async getRecentSnapshots(userId, days = 7) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                const res = await pool.query(`SELECT * FROM daily_health_snapshots
           WHERE user_id = $1
           ORDER BY local_date DESC
           LIMIT $2;`, [userId, days]);
                return res.rows;
            }
            catch (err) {
                console.warn('[HealthSnapshotService] Postgres read error, falling back:', err.message);
            }
        }
        const userMap = this.mockSnapshots.get(userId);
        if (!userMap) {
            return [];
        }
        return Array.from(userMap.values())
            .sort((a, b) => b.local_date.localeCompare(a.local_date))
            .slice(0, days);
    }
    static seedSnapshotsForUser(userId, records) {
        if (!this.mockSnapshots.has(userId)) {
            this.mockSnapshots.set(userId, new Map());
        }
        const map = this.mockSnapshots.get(userId);
        for (const r of records) {
            map.set(r.local_date, r);
        }
    }
}
exports.HealthSnapshotService = HealthSnapshotService;

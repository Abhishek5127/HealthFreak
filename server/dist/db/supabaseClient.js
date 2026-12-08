"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SupabaseDb = void 0;
const pg_1 = require("pg");
const supabase_js_1 = require("@supabase/supabase-js");
const index_js_1 = require("../config/index.js");
// Configure PostgreSQL DATE parser (OID 1082) to strictly return 'YYYY-MM-DD' strings
// to avoid local/UTC timezone distortion across date boundaries
pg_1.types.setTypeParser(1082, (val) => val);
let pool = null;
let supabaseClient = null;
class SupabaseDb {
    static isConfigured() {
        return Boolean(index_js_1.config.supabase.url && (index_js_1.config.supabase.serviceRoleKey || index_js_1.config.supabase.anonKey));
    }
    static getClient() {
        if (!supabaseClient) {
            supabaseClient = (0, supabase_js_1.createClient)(index_js_1.config.supabase.url || 'https://placeholder.supabase.co', index_js_1.config.supabase.serviceRoleKey || index_js_1.config.supabase.anonKey || 'placeholder');
        }
        return supabaseClient;
    }
    static testPoolActive = false;
    static idleColumnsEnsured = false;
    static async ensureIdleColumns() {
        if (this.idleColumnsEnsured)
            return;
        const p = this.getPool();
        if (!p)
            return;
        try {
            await p.query(`ALTER TABLE daily_health_snapshots
           ADD COLUMN IF NOT EXISTS idle_minutes INTEGER NOT NULL DEFAULT 0,
           ADD COLUMN IF NOT EXISTS longest_idle_minutes INTEGER NOT NULL DEFAULT 0;`);
            this.idleColumnsEnsured = true;
        }
        catch (err) {
            console.warn('[SupabaseDb.ensureIdleColumns] warning:', err.message);
        }
    }
    static setPoolForTesting(testPool) {
        pool = testPool;
        this.testPoolActive = Boolean(testPool);
    }
    static isTestPool() {
        return this.testPoolActive;
    }
    static getPool() {
        if (!index_js_1.config.supabase.databaseUrl) {
            return null;
        }
        if (!pool) {
            pool = new pg_1.Pool({
                connectionString: index_js_1.config.supabase.databaseUrl,
                ssl: { rejectUnauthorized: false },
                max: 10,
                idleTimeoutMillis: 30000,
                connectionTimeoutMillis: 15000,
            });
            pool.on('error', (err) => {
                console.warn('[Supabase Pool Warning]:', err.message);
            });
        }
        return pool;
    }
    /**
     * Tests active connectivity to Supabase
     */
    static async testConnection() {
        const p = this.getPool();
        if (!p) {
            return { connected: false, error: 'DATABASE_URL not configured in environment.' };
        }
        try {
            const res = await p.query('SELECT current_database(), current_user, version();');
            return {
                connected: true,
                version: res.rows[0]?.version || 'PostgreSQL',
            };
        }
        catch (err) {
            return { connected: false, error: err.message };
        }
    }
    /**
     * Health and startup migration audit (Rule E7).
     * Verifies that schema tables and columns from migrations 001-006 exist.
     */
    static async checkMigrations() {
        const p = this.getPool();
        if (!p) {
            // In-memory dev mode or no Postgres configured
            return { migrations_ok: true, missing: [] };
        }
        const missing = [];
        try {
            // Check tables
            const requiredTables = [
                'profiles',
                'user_issues',
                'health_conditions',
                'exercise_plans',
                'scheduled_followups',
                'call_transcript_turns', // 005
                'call_extraction_jobs', // 005
                'issue_history', // 006
                'user_commitments', // 008
            ];
            const tableRes = await p.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1)`, [requiredTables]);
            const existingTables = new Set(tableRes.rows.map((r) => r.table_name));
            for (const t of requiredTables) {
                if (!existingTables.has(t)) {
                    missing.push(`table:${t}`);
                }
            }
            // Non-fatal schema check for Migration 013 onboarding tables
            const optionalRes = await p.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1)`, [['onboarding_sessions', 'health_profiles']]);
            const existingOptional = new Set(optionalRes.rows.map((r) => r.table_name));
            for (const optTable of ['onboarding_sessions', 'health_profiles']) {
                if (!existingOptional.has(optTable)) {
                    console.warn(`[SupabaseDb/checkMigrations] Optional onboarding table missing (apply migration 013): ${optTable}`);
                }
            }
            // Check migration 005 and 006 specific columns
            const requiredColumns = [
                { table: 'calls', column: 'summary' },
                { table: 'calls', column: 'key_takeaways' },
                { table: 'scheduled_followups', column: 'issue_id' },
                { table: 'health_conditions', column: 'source_issue_id' },
                { table: 'exercise_plans', column: 'constraint_issue_ids' },
                { table: 'exercise_plans', column: 'is_stale' },
            ];
            const colRes = await p.query(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND (table_name, column_name) IN (
          ('calls', 'summary'),
          ('calls', 'key_takeaways'),
          ('scheduled_followups', 'issue_id'),
          ('health_conditions', 'source_issue_id'),
          ('exercise_plans', 'constraint_issue_ids'),
          ('exercise_plans', 'is_stale')
        )`);
            const existingCols = new Set(colRes.rows.map((r) => `${r.table_name}.${r.column_name}`));
            for (const req of requiredColumns) {
                if (!existingCols.has(`${req.table}.${req.column}`)) {
                    missing.push(`column:${req.table}.${req.column}`);
                }
            }
            // Check migration 009 profile column state (Rule H2: name nullable, height_cm default removed)
            const profColRes = await p.query(`SELECT column_name, is_nullable, column_default FROM information_schema.columns 
         WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name IN ('name', 'height_cm')`);
            for (const row of profColRes.rows) {
                if (row.column_name === 'name' && row.is_nullable !== 'YES') {
                    missing.push('constraint:profiles.name_is_not_nullable');
                }
                if (row.column_name === 'height_cm' && row.column_default !== null) {
                    missing.push('constraint:profiles.height_cm_has_default');
                }
            }
            // Check migration 007 security policies (zero synthetic alex backdoor policies)
            const backdoorPattern = `%${['usr', 'synthetic', 'alex'].join('_')}%`;
            const polRes = await p.query(`SELECT count(*)::int as count FROM pg_policies WHERE qual LIKE $1 OR with_check LIKE $1`, [backdoorPattern]);
            if (polRes.rows[0]?.count > 0) {
                missing.push(`security:backdoor_policies_detected(${polRes.rows[0].count})`);
            }
            return {
                migrations_ok: missing.length === 0,
                missing,
            };
        }
        catch (err) {
            return {
                migrations_ok: false,
                missing: [`error:${err?.message || 'Failed to inspect schema'}`],
            };
        }
    }
    /**
     * Synchronizes a meal record and its items to Supabase PostgreSQL
     */
    static async syncMeal(meal) {
        const p = this.getPool();
        if (!p)
            return;
        try {
            // 1. Ensure user profile exists to satisfy foreign key
            await p.query(`INSERT INTO profiles (id, name, height_cm, created_at, updated_at)
         VALUES ($1, $2, NULL, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`, [meal.userId, meal.userId.replace('usr_', '')]);
            // 2. Upsert Meal (persist nutrients, insights, benefits, considerations)
            await p.query(`
        INSERT INTO meals (
          id, user_id, consumption_date, consumption_timestamp, local_timezone,
          meal_category, meal_source, meal_status, meal_description, overall_analysis_confidence,
          user_confirmation_status, notes, total_nutrients, coach_insight,
          health_benefits, considerations, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
        ON CONFLICT (id) DO UPDATE SET
          meal_category = EXCLUDED.meal_category,
          meal_status = EXCLUDED.meal_status,
          meal_description = EXCLUDED.meal_description,
          total_nutrients = EXCLUDED.total_nutrients,
          coach_insight = EXCLUDED.coach_insight,
          health_benefits = EXCLUDED.health_benefits,
          considerations = EXCLUDED.considerations,
          updated_at = NOW();
      `, [
                meal.id,
                meal.userId,
                meal.consumptionDate,
                meal.consumptionTimestamp,
                meal.localTimezone || 'Asia/Kolkata',
                meal.mealCategory || 'lunch',
                meal.mealSource || 'camera_scan',
                meal.mealStatus || 'confirmed',
                meal.mealDescription || 'Logged Meal',
                meal.overallAnalysisConfidence || 0.95,
                meal.userConfirmationStatus || 'user_confirmed',
                meal.notes || null,
                JSON.stringify({
                    ...(meal.totalNutrients || {}),
                    ...(Array.isArray(meal.micronutrients) ? { micronutrients: meal.micronutrients } : {}),
                }),
                meal.coachInsight || null,
                JSON.stringify(Array.isArray(meal.healthBenefits) ? meal.healthBenefits : []),
                JSON.stringify(Array.isArray(meal.considerations) ? meal.considerations : []),
                meal.createdAt || new Date().toISOString(),
                meal.updatedAt || new Date().toISOString(),
            ]);
            // 3. Upsert Meal Items if present (remove stale items first on update)
            if (Array.isArray(meal.items)) {
                const keepIds = meal.items.map((it) => it.id).filter(Boolean);
                if (keepIds.length > 0) {
                    await p.query(`DELETE FROM meal_items WHERE meal_id = $1 AND NOT (id = ANY($2::text[]));`, [
                        meal.id,
                        keepIds,
                    ]);
                }
                for (const item of meal.items) {
                    await p.query(`
            INSERT INTO meal_items (
              id, meal_id, user_id, standard_food_name, localized_food_name,
              original_user_provided_name, food_category, food_reference_id,
              regional_dish_name, recognition_confidence, estimated_quantity,
              serving_unit, serving_count, estimated_weight_grams,
              min_estimated_weight_grams, most_likely_estimated_weight_grams,
              max_estimated_weight_grams, confirmed_weight_grams, portion_source,
              portion_confidence, ingredients, cooking_method, cooking_oil_info,
              recipe_profile_ref, nutrients, source
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26
            )
            ON CONFLICT (id) DO UPDATE SET
              standard_food_name = EXCLUDED.standard_food_name,
              localized_food_name = EXCLUDED.localized_food_name,
              serving_unit = EXCLUDED.serving_unit,
              estimated_weight_grams = EXCLUDED.estimated_weight_grams,
              confirmed_weight_grams = EXCLUDED.confirmed_weight_grams,
              nutrients = EXCLUDED.nutrients;
          `, [
                        item.id,
                        meal.id,
                        meal.userId,
                        item.standardFoodName || item.name || 'Food Item',
                        item.localizedFoodName || item.localizedName || null,
                        item.originalUserProvidedName || null,
                        item.foodCategory || 'mixed',
                        item.foodReferenceId || null,
                        item.regionalDishName || null,
                        item.recognitionConfidence || 0.95,
                        item.estimatedQuantity || 1,
                        item.servingUnit || item.servingDescription || 'portion',
                        item.servingCount || 1,
                        item.estimatedWeightGrams || 100,
                        item.minEstimatedWeightGrams || null,
                        item.mostLikelyEstimatedWeightGrams || null,
                        item.maxEstimatedWeightGrams || null,
                        item.confirmedWeightGrams || null,
                        item.portionSource || 'model_estimate',
                        item.portionConfidence || 0.9,
                        JSON.stringify(item.ingredients || []),
                        item.cookingMethod || null,
                        item.cookingOilInfo || null,
                        item.recipeProfileRef || null,
                        JSON.stringify(item.nutrients || item.nutrition || {}),
                        item.source || meal.mealSource || 'ai_camera',
                    ]);
                }
            }
        }
        catch (err) {
            console.warn('[Supabase Sync Warning] Could not sync meal to remote DB:', err.message);
        }
    }
    /**
     * Queries persisted meals + meal_items from PostgreSQL and maps them to client MealAnalysisResult format.
     */
    static async getMealsByUser(userId, targetDate, daysLimit = 30) {
        const p = this.getPool();
        if (!p)
            return [];
        try {
            let mealsRes;
            if (targetDate) {
                mealsRes = await p.query(`SELECT * FROM meals
           WHERE user_id = $1 AND consumption_date = $2 AND meal_status != 'explicitly_skipped'
           ORDER BY consumption_timestamp DESC;`, [userId, targetDate]);
            }
            else {
                mealsRes = await p.query(`SELECT * FROM meals
           WHERE user_id = $1
             AND consumption_date >= (CURRENT_DATE - ($2::int || ' days')::interval)::date
             AND meal_status != 'explicitly_skipped'
           ORDER BY consumption_timestamp DESC;`, [userId, Math.max(1, daysLimit)]);
            }
            if (mealsRes.rows.length === 0)
                return [];
            const mealIds = mealsRes.rows.map((r) => r.id);
            const itemsRes = await p.query(`SELECT * FROM meal_items WHERE meal_id = ANY($1::text[]) ORDER BY id ASC;`, [mealIds]);
            const itemsByMeal = new Map();
            for (const row of itemsRes.rows) {
                const nutr = row.nutrients || {};
                const ing = Array.isArray(row.ingredients) ? row.ingredients : [];
                const mappedItem = {
                    id: row.id,
                    name: row.standard_food_name || 'Food Item',
                    localizedName: row.localized_food_name || undefined,
                    estimatedWeightGrams: Number(row.confirmed_weight_grams || row.estimated_weight_grams || 100),
                    servingDescription: row.serving_unit || '1 portion',
                    confidence: Number(row.recognition_confidence || 0.95),
                    visibleIngredients: ing.filter((i) => !i?.isInferred).map((i) => (typeof i === 'string' ? i : i.name)).filter(Boolean),
                    inferredIngredients: ing.filter((i) => i?.isInferred).map((i) => (typeof i === 'string' ? i : i.name)).filter(Boolean),
                    cookingMethod: row.cooking_method || undefined,
                    nutrition: {
                        calories: Math.round(Number(nutr.calories || 0)),
                        protein: Math.round(Number(nutr.protein ?? nutr.proteinGrams ?? 0)),
                        carbs: Math.round(Number(nutr.carbohydrates ?? nutr.carbs ?? nutr.carbsGrams ?? 0)),
                        fat: Math.round(Number(nutr.totalFat ?? nutr.fat ?? nutr.fatGrams ?? 0)),
                        fiber: Math.round(Number(nutr.dietaryFiber ?? nutr.fiber ?? nutr.fiberGrams ?? 0)),
                        sugar: Math.round(Number(nutr.sugar ?? nutr.sugarGrams ?? 0)),
                        sodium: Math.round(Number(nutr.sodiumMg ?? nutr.sodium ?? 0)),
                        potassium: Math.round(Number(nutr.potassiumMg ?? nutr.potassium ?? 0)),
                    },
                };
                const arr = itemsByMeal.get(row.meal_id) || [];
                arr.push(mappedItem);
                itemsByMeal.set(row.meal_id, arr);
            }
            return mealsRes.rows.map((m) => {
                const tn = m.total_nutrients || {};
                const cal = Math.round(Number(tn.calories || 0));
                const prot = Math.round(Number(tn.protein ?? tn.proteinGrams ?? 0));
                const carbs = Math.round(Number(tn.carbohydrates ?? tn.carbs ?? tn.carbsGrams ?? 0));
                const fat = Math.round(Number(tn.totalFat ?? tn.fat ?? tn.fatGrams ?? 0));
                const fiber = Math.round(Number(tn.dietaryFiber ?? tn.fiber ?? tn.fiberGrams ?? 0));
                const macroCal = prot * 4 + carbs * 4 + fat * 9;
                const protPct = tn.proteinPercent ?? (macroCal > 0 ? Math.round(((prot * 4) / macroCal) * 100) : 25);
                const carbsPct = tn.carbsPercent ?? (macroCal > 0 ? Math.round(((carbs * 4) / macroCal) * 100) : 50);
                const fatPct = tn.fatPercent ?? (macroCal > 0 ? Math.max(0, 100 - protPct - carbsPct) : 25);
                return {
                    id: m.id,
                    userId: m.user_id,
                    mealName: m.meal_description || 'Logged Meal',
                    mealType: m.meal_category || 'lunch',
                    consumptionDate: m.consumption_date,
                    timestamp: m.consumption_timestamp ? new Date(m.consumption_timestamp).toISOString() : new Date().toISOString(),
                    recognitionConfidence: Number(m.overall_analysis_confidence || 0.95),
                    foods: itemsByMeal.get(m.id) || [],
                    totalNutrition: {
                        calories: cal,
                        proteinGrams: prot,
                        carbsGrams: carbs,
                        fatGrams: fat,
                        fiberGrams: fiber,
                        sugarGrams: Math.round(Number(tn.sugar ?? tn.sugarGrams ?? 0)),
                        sodiumMg: Math.round(Number(tn.sodiumMg ?? tn.sodium ?? 0)),
                        potassiumMg: Math.round(Number(tn.potassiumMg ?? tn.potassium ?? 0)),
                        proteinPercent: protPct,
                        carbsPercent: carbsPct,
                        fatPercent: fatPct,
                    },
                    micronutrients: Array.isArray(tn.micronutrients) ? tn.micronutrients : [],
                    healthBenefits: Array.isArray(m.health_benefits) ? m.health_benefits : [],
                    considerations: Array.isArray(m.considerations) ? m.considerations : [],
                    coachInsight: m.coach_insight || '',
                    status: 'saved',
                };
            });
        }
        catch (err) {
            console.warn('[SupabaseDb.getMealsByUser] Query warning:', err.message);
            return [];
        }
    }
    /**
     * Deletes a meal owned by userId from PostgreSQL (meal_items cascade).
     */
    static async deleteMeal(userId, mealId) {
        const p = this.getPool();
        if (!p)
            return { deleted: false };
        try {
            const res = await p.query(`DELETE FROM meals WHERE id = $1 AND user_id = $2 RETURNING consumption_date;`, [mealId, userId]);
            if (res.rows.length > 0) {
                return { deleted: true, consumptionDate: res.rows[0].consumption_date };
            }
        }
        catch (err) {
            console.warn('[SupabaseDb.deleteMeal] Error:', err.message);
        }
        return { deleted: false };
    }
    /**
     * Recomputes day nutrition totals from Postgres `meals` and persists them to `daily_health_snapshots`.
     */
    static async syncDailyMacroRollup(userId, localDate) {
        const p = this.getPool();
        if (!p)
            return null;
        await this.ensureIdleColumns();
        try {
            const meals = await this.getMealsByUser(userId, localDate);
            let calories = 0;
            let protein = 0;
            let carbs = 0;
            let fat = 0;
            let fiber = 0;
            for (const m of meals) {
                calories += Number(m.totalNutrition?.calories || 0);
                protein += Number(m.totalNutrition?.proteinGrams || 0);
                carbs += Number(m.totalNutrition?.carbsGrams || 0);
                fat += Number(m.totalNutrition?.fatGrams || 0);
                fiber += Number(m.totalNutrition?.fiberGrams || 0);
            }
            const totals = {
                calories: Math.round(calories),
                protein: Math.round(protein),
                carbs: Math.round(carbs),
                fat: Math.round(fat),
                fiber: Math.round(fiber),
                mealsCount: meals.length,
            };
            await p.query(`INSERT INTO daily_health_snapshots (
           user_id, local_date, calories_in, protein_g, carbs_g, fat_g, fiber_g, synced_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           calories_in = EXCLUDED.calories_in,
           protein_g = EXCLUDED.protein_g,
           carbs_g = EXCLUDED.carbs_g,
           fat_g = EXCLUDED.fat_g,
           fiber_g = EXCLUDED.fiber_g,
           synced_at = NOW(),
           updated_at = NOW();`, [userId, localDate, totals.calories, totals.protein, totals.carbs, totals.fat, totals.fiber]);
            return totals;
        }
        catch (err) {
            console.warn('[SupabaseDb.syncDailyMacroRollup] Error:', err.message);
            return null;
        }
    }
    /**
     * Persists a daily habit completion state into PostgreSQL `habit_logs`.
     */
    static async upsertHabitCompletion(userId, localDate, habitKey, completed) {
        const p = this.getPool();
        if (!p)
            return;
        try {
            await p.query(`INSERT INTO profiles (id, name, height_cm, created_at, updated_at)
         VALUES ($1, $2, NULL, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`, [userId, userId.replace('usr_', '')]);
            const id = `habit_${userId}_${localDate}_${habitKey}`.slice(0, 180);
            await p.query(`INSERT INTO habit_logs (id, user_id, local_date, habit_key, completed)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET completed = EXCLUDED.completed;`, [id, userId, localDate, habitKey, completed]);
        }
        catch (err) {
            console.warn('[SupabaseDb.upsertHabitCompletion] Error:', err.message);
        }
    }
    /**
     * Persists user's streak state into PostgreSQL `profile_facts`.
     */
    static async upsertStreakState(userId, streakDays, lastCompletedDate, lastActiveDate) {
        const p = this.getPool();
        if (!p)
            return;
        try {
            await p.query(`INSERT INTO profiles (id, name, height_cm, created_at, updated_at)
         VALUES ($1, $2, NULL, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`, [userId, userId.replace('usr_', '')]);
            const id = `fact_${userId}_streak_state`;
            await p.query(`INSERT INTO profile_facts (
           id, user_id, category, key, value, confidence, verification_status, created_at, updated_at
         ) VALUES ($1, $2, 'streak', 'streak_state', $3, 1.0, 'system_derived', NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET
           value = EXCLUDED.value,
           updated_at = NOW();`, [id, userId, JSON.stringify({ streakDays, lastCompletedDate, lastActiveDate })]);
        }
        catch (err) {
            console.warn('[SupabaseDb.upsertStreakState] Error:', err.message);
        }
    }
    /**
     * Hydrates complete persistent user state for a given local date.
     */
    static async getHydrationBundle(userId, localDate) {
        const p = this.getPool();
        if (!p)
            return null;
        await this.ensureIdleColumns();
        try {
            const [profileRes, todaySnapRes, historySnapRes, todayMeals, sleepRes, streakRes, habitsRes,] = await Promise.all([
                p.query(`SELECT * FROM profiles WHERE id = $1 LIMIT 1;`, [userId]).catch(() => ({ rows: [] })),
                p.query(`SELECT * FROM daily_health_snapshots WHERE user_id = $1 AND local_date = $2 LIMIT 1;`, [userId, localDate]).catch(() => ({ rows: [] })),
                p.query(`SELECT * FROM daily_health_snapshots WHERE user_id = $1 ORDER BY local_date DESC LIMIT 7;`, [userId]).catch(() => ({ rows: [] })),
                this.getMealsByUser(userId, localDate),
                p.query(`SELECT * FROM sleep_logs WHERE user_id = $1 ORDER BY wake_time DESC LIMIT 14;`, [userId]).catch(() => ({ rows: [] })),
                p.query(`SELECT value FROM profile_facts WHERE id = $1 LIMIT 1;`, [`fact_${userId}_streak_state`]).catch(() => ({ rows: [] })),
                p.query(`SELECT habit_key, completed FROM habit_logs WHERE user_id = $1 AND local_date = $2;`, [userId, localDate]).catch(() => ({ rows: [] })),
            ]);
            return {
                profile: profileRes.rows[0] || null,
                todaySnapshot: todaySnapRes.rows[0] || null,
                weeklySnapshots: historySnapRes.rows || [],
                todayMeals,
                sleepLogs: sleepRes.rows || [],
                streakState: streakRes.rows[0]?.value || null,
                habitLogs: habitsRes.rows || [],
            };
        }
        catch (err) {
            console.warn('[SupabaseDb.getHydrationBundle] Error:', err.message);
            return null;
        }
    }
}
exports.SupabaseDb = SupabaseDb;

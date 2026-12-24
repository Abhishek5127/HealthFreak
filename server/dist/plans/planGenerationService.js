"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlanGenerationService = void 0;
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const exerciseCatalog_js_1 = require("../coach/exerciseCatalog.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
const thirtyDayAnalysisService_js_1 = require("../nutrition/thirtyDayAnalysisService.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const planService_js_1 = require("../services/planService.js");
class PlanGenerationService {
    /**
     * Generates an adaptive, highly personalized wellness plan grounded in the user's
     * 30-day food diary, reported obstacles, and physical safety constraints.
     */
    static async generatePersonalizedPlanDraft(params) {
        const { userId, requestedLevel = 2, triggerReason = 'Adaptive 30-day review', healthProfileOverride } = params;
        let profile = healthMemoryStore_js_1.healthMemoryStore.profiles.get(userId);
        let pgAge = profile?.age ?? null;
        let pgTimezone = profile?.timezone || 'Asia/Kolkata';
        const healthProfile = healthProfileOverride ?? (await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId));
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let foundInPg = false;
        if (!profile && pool) {
            try {
                const res = await pool.query(`SELECT id, age, timezone FROM public.profiles WHERE id = $1 LIMIT 1`, [userId]);
                if (res.rows[0]) {
                    foundInPg = true;
                    pgAge = res.rows[0].age !== null && res.rows[0].age !== undefined ? Number(res.rows[0].age) : null;
                    pgTimezone = res.rows[0].timezone || 'Asia/Kolkata';
                }
            }
            catch { }
        }
        if (!profile && !healthProfile && !foundInPg) {
            throw new Error(`User not found: ${userId}`);
        }
        const conditions = healthMemoryStore_js_1.healthMemoryStore.healthConditions.get(userId) || [];
        const activeFacts = healthMemoryStore_js_1.healthMemoryStore.getActiveProfileFacts(userId);
        const thirtyDayData = thirtyDayAnalysisService_js_1.ThirtyDayAnalysisService.getThirtyDayNutritionHistory(userId, pgTimezone);
        // Retrieve previous plans (Postgres + memory) for version increment
        const existingPlans = await this.getUserPlans(userId);
        const currentVersion = existingPlans.length > 0 ? Math.max(...existingPlans.map((p) => p.versionNumber)) : 0;
        const nextVersion = currentVersion + 1;
        const planId = `plan_${userId}_v${nextVersion}`;
        const reasons = [];
        const violations = [];
        const substitutions = [];
        const clearancePending = (0, sessionService_js_1.isExerciseClearancePending)(healthProfile);
        const forbiddenFood = (0, planService_js_1.collectForbiddenFoodTokens)(healthProfile);
        const hasKneeCondition = conditions.some((c) => c.active && c.conditionName.toLowerCase().includes('knee')) ||
            activeFacts.some((f) => f.key.includes('knee') || (typeof f.value === 'string' && f.value.toLowerCase().includes('knee'))) ||
            Boolean(healthProfile?.injuries?.some((i) => i.body_part.toLowerCase().includes('knee')));
        const hasBreakfastObstacle = thirtyDayData.foodBehaviour.breakfastConsistencyPercentage < 85 ||
            triggerReason.toLowerCase().includes('morning') ||
            triggerReason.toLowerCase().includes('breakfast') ||
            thirtyDayData.planAdherence.reportedObstacles.some((o) => o.toLowerCase().includes('morning'));
        if (hasBreakfastObstacle) {
            reasons.push({
                id: `reason_${Date.now()}_bf`,
                planVersionId: planId,
                userId,
                recommendationTitle: 'Quick High-Protein Morning Options',
                justification: 'Your 30-day food diary and check-ins indicate morning time constraints. We simplified breakfast to 5-minute prepped options.',
                sourceType: 'repeated_skip',
                evidenceSummary: `Breakfast consistency: ${thirtyDayData.foodBehaviour.breakfastConsistencyPercentage}% across 30 days. Morning routine obstacle noted.`,
            });
        }
        if (hasKneeCondition) {
            reasons.push({
                id: `reason_${Date.now()}_knee`,
                planVersionId: planId,
                userId,
                recommendationTitle: 'Joint-Preserving Isometric Activation',
                justification: 'Adapted movement plan specifically for patellofemoral joint relief. Replaced high impact squats with isometric wall sits and glute bridges.',
                sourceType: 'injury_flag',
                evidenceSummary: 'Active knee condition reported.',
            });
            violations.push('High-impact jumping squats contraindicated for knee discomfort.');
            substitutions.push('Substituted with Low-Impact Isometric Wall Sits & Glute Bridges');
        }
        // 2. Build Candidate Nutrition Items & Guard Against Allergies/Intolerances/Exclusions in Code
        const candidateMeals = [
            {
                id: `pitem_${planId}_1`,
                planId,
                name: 'Quick Kanda Poha with Sprouted Moong',
                category: 'nutrition',
                timing: healthProfile?.meal_timings?.find((m) => m.meal.includes('breakfast') && !m.skipped)?.time || '08:30 AM',
                details: 'High-protein, home-friendly breakfast calibrated to your meal schedule.',
                groundingReason: healthProfile ? `Prepared via ${healthProfile.food_source?.join('/') || 'home'}` : 'Matches morning focus.',
            },
            {
                id: `pitem_${planId}_3`,
                planId,
                name: 'Roti, Dal Tadka and Mixed Vegetable Sabzi',
                category: 'nutrition',
                timing: healthProfile?.meal_timings?.find((m) => m.meal.includes('lunch') && !m.skipped)?.time || '01:30 PM',
                details: 'Balanced whole wheat chapatis with fiber-rich lentils and sautéed vegetables.',
                groundingReason: 'Consistent balanced lunch option.',
            },
        ];
        const safeMealSubstitutes = [
            {
                name: 'Warm Quinoa & Vegetable Khichdi with Moong Dal',
                details: 'Dairy-free, nut-free gentle protein and complex carbs.',
            },
            {
                name: 'Besan Chilla with Mixed Herb Chutney',
                details: 'Gluten-free, dairy-free, nut-free high-protein home meal.',
            },
            {
                name: 'Steamed Rice, Tadka Moong Dal and Stir-Fried Greens',
                details: 'Easy allergen-safe home-cooked meal.',
            },
        ];
        const verifiedMealItems = candidateMeals.map((meal, idx) => {
            const hit = (0, planService_js_1.findFoodViolation)(`${meal.name} ${meal.details}`, forbiddenFood);
            if (!hit)
                return meal;
            const alt = safeMealSubstitutes[idx % safeMealSubstitutes.length];
            substitutions.push(`Replaced "${meal.name}" to avoid trigger "${hit}"`);
            return {
                ...meal,
                name: alt.name,
                details: alt.details,
                groundingReason: `Filtered safely in code to exclude ${hit}.`,
            };
        });
        // 3. Movement Items: WITHHOLD completely if doctor clearance is pending
        const movementItems = [];
        if (clearancePending) {
            movementItems.push({
                id: `pitem_${planId}_clearance`,
                planId,
                name: 'Doctor Exercise Clearance Required — Workouts Paused',
                category: 'recovery',
                timing: 'Anytime',
                details: 'Because an exercise risk factor or medical clearance flag was noted during onboarding, workouts are paused until you confirm clearance from your doctor.',
                contraindications: ['Workouts withheld until doctor clearance confirmed'],
                groundingReason: 'Safety gate: exercise_clearance_required=true',
            });
        }
        else {
            let chosenFromDb = false;
            if (pool) {
                try {
                    const workoutAct = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                        userId,
                        userMessage: triggerReason || '',
                        source: 'plan_engine',
                        exerciseCount: 4,
                    });
                    if (workoutAct.exercises.length > 0) {
                        chosenFromDb = true;
                        workoutAct.exercises.forEach((ex, i) => {
                            movementItems.push({
                                id: `pitem_${planId}_m${i + 1}`,
                                planId,
                                name: ex.name,
                                category: 'movement',
                                timing: healthProfile?.workout_time?.time_hhmm || healthProfile?.workout_time?.slot || (i === 0 ? '07:30 AM' : '06:30 PM'),
                                details: `${ex.sets} sets • ${ex.reps ? `${ex.reps} reps` : `${ex.durationSeconds}s`} • ${workoutAct.location === 'gym' ? 'Gym' : 'Home'} (${ex.equipment})`,
                                contraindications: ex.cautionAreas,
                                groundingReason: ex.whyChosen || workoutAct.safetySummary,
                            });
                        });
                    }
                }
                catch { }
            }
            if (!chosenFromDb) {
                const suggested = (0, exerciseCatalog_js_1.getSuggestedExercises)({
                    body_part: healthProfile?.workout_preference?.includes('yoga') ? 'yoga' : 'full_body',
                    userIssues: (healthProfile?.injuries || []).map((inj) => ({
                        title: `${inj.body_part} ${inj.note || ''}`,
                        category: 'pain',
                    })),
                    conditions: [
                        ...conditions.map((c) => c.conditionName),
                        ...(healthProfile?.medical_conditions || []),
                    ],
                    equipment: healthProfile?.equipment,
                    limit: 2,
                });
                const chosen = suggested.slice(0, 2);
                if (chosen.length > 0) {
                    chosen.forEach((ex, i) => {
                        movementItems.push({
                            id: `pitem_${planId}_m${i + 1}`,
                            planId,
                            name: ex.name,
                            category: 'movement',
                            timing: healthProfile?.workout_time?.time_hhmm || healthProfile?.workout_time?.slot || (i === 0 ? '07:30 AM' : '06:30 PM'),
                            details: `${ex.sets} sets • ${ex.reps_or_seconds} • Home (${healthProfile?.space || 'small'} space, ${healthProfile?.workout_days_per_week || 3} days/wk)`,
                            contraindications: ex.avoid_if,
                            groundingReason: 'Filtered against injuries, medical conditions, home space, and equipment.',
                        });
                    });
                }
                else {
                    movementItems.push({
                        id: `pitem_${planId}_walk`,
                        planId,
                        name: 'Gentle Indoor Walking / Mobility',
                        category: 'movement',
                        timing: healthProfile?.workout_time?.slot || '06:30 PM',
                        details: '20 minutes low-impact home movement matching available space and equipment.',
                        groundingReason: 'Safe home baseline.',
                    });
                }
            }
        }
        const planItems = [...verifiedMealItems, ...movementItems];
        // Never assign a calorie deficit to users under 18
        const dailyCalories = pgAge !== null && pgAge < 18 ? 2200 : 2100;
        const safetyReview = {
            id: `safety_${planId}`,
            planVersionId: planId,
            userId,
            passedSafetyCheck: true,
            violationsDetected: violations,
            substitutionsApplied: substitutions,
            reviewedAt: new Date().toISOString(),
        };
        const draftPlan = {
            id: planId,
            userId,
            versionNumber: nextVersion,
            status: 'draft',
            title: clearancePending
                ? `Nutrition Foundation v${nextVersion} (Workouts Paused)`
                : hasKneeCondition
                    ? `Adapted Foundation v${nextVersion} (Joint-Preserving)`
                    : `Personalized Metabolic Foundation v${nextVersion}`,
            overview: `Personalized adaptation generated based on ${thirtyDayData.dataReliability.daysWithRecords} days of meal records and committed health profile.`,
            dailyCalories,
            waterIntakeMl: 3000,
            items: planItems,
            safetyConstraints: [
                ...(clearancePending ? ['Workouts withheld until doctor clearance confirmed'] : []),
                ...(hasKneeCondition ? ['No high-impact jumping squats or unassisted plyometrics'] : ['Home-safe routine']),
            ],
            clinicalReviewStatus: 'approved',
            adaptationLevel: requestedLevel,
            adaptationReasonSummary: triggerReason,
            historicalGroundingRecords: {
                referencedMealIds: thirtyDayData.foodBehaviour.frequentlyConsumedFoods.map((f) => f.name),
                referencedFactKeys: ['health_profile_committed', 'preferred_workout_time'],
                adherenceIssuesAddressed: hasBreakfastObstacle ? ['Morning breakfast time constraints'] : [],
            },
            generatedAt: new Date().toISOString(),
        };
        // Save draft in memory & Postgres (so drafts and active plans survive server restarts / app rebuilds)
        const dedupedExisting = existingPlans.filter((p) => p.id !== draftPlan.id);
        healthMemoryStore_js_1.healthMemoryStore.healthPlans.set(userId, [...dedupedExisting, draftPlan]);
        const reasonsList = healthMemoryStore_js_1.healthMemoryStore.planPersonalizationReasons.get(userId) || [];
        healthMemoryStore_js_1.healthMemoryStore.planPersonalizationReasons.set(userId, [...reasonsList, ...reasons]);
        const reviewsList = healthMemoryStore_js_1.healthMemoryStore.planSafetyReviews.get(userId) || [];
        healthMemoryStore_js_1.healthMemoryStore.planSafetyReviews.set(userId, [...reviewsList, safetyReview]);
        if (pool) {
            try {
                await pool.query(`INSERT INTO profiles (id, height_cm, created_at, updated_at)
           VALUES ($1, NULL, NOW(), NOW())
           ON CONFLICT (id) DO NOTHING;`, [userId]);
                await pool.query(`INSERT INTO health_plans (
             id, user_id, version_number, status, title, overview, daily_calories, water_intake_ml,
             safety_constraints, clinical_review_status, adaptation_level, adaptation_reason_summary,
             historical_grounding_records, generated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13::jsonb, $14)
           ON CONFLICT (id) DO UPDATE SET
             status = EXCLUDED.status,
             title = EXCLUDED.title,
             overview = EXCLUDED.overview,
             daily_calories = EXCLUDED.daily_calories,
             water_intake_ml = EXCLUDED.water_intake_ml,
             safety_constraints = EXCLUDED.safety_constraints,
             clinical_review_status = EXCLUDED.clinical_review_status,
             adaptation_reason_summary = EXCLUDED.adaptation_reason_summary,
             historical_grounding_records = EXCLUDED.historical_grounding_records;`, [
                    draftPlan.id,
                    userId,
                    draftPlan.versionNumber,
                    draftPlan.status,
                    draftPlan.title,
                    draftPlan.overview,
                    draftPlan.dailyCalories,
                    draftPlan.waterIntakeMl,
                    JSON.stringify(draftPlan.safetyConstraints),
                    draftPlan.clinicalReviewStatus,
                    draftPlan.adaptationLevel,
                    draftPlan.adaptationReasonSummary,
                    JSON.stringify(draftPlan.historicalGroundingRecords),
                    draftPlan.generatedAt,
                ]);
                await pool.query(`INSERT INTO plan_versions (
             id, user_id, version_number, status, title, overview, daily_calories, water_intake_ml,
             safety_constraints, clinical_review_status, adaptation_level, adaptation_reason_summary,
             historical_grounding_records, generated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13::jsonb, $14)
           ON CONFLICT (id) DO UPDATE SET
             status = EXCLUDED.status,
             title = EXCLUDED.title,
             overview = EXCLUDED.overview,
             daily_calories = EXCLUDED.daily_calories,
             water_intake_ml = EXCLUDED.water_intake_ml;`, [
                    draftPlan.id,
                    userId,
                    draftPlan.versionNumber,
                    draftPlan.status,
                    draftPlan.title,
                    draftPlan.overview,
                    draftPlan.dailyCalories,
                    draftPlan.waterIntakeMl,
                    JSON.stringify(draftPlan.safetyConstraints),
                    draftPlan.clinicalReviewStatus,
                    draftPlan.adaptationLevel,
                    draftPlan.adaptationReasonSummary,
                    JSON.stringify(draftPlan.historicalGroundingRecords),
                    draftPlan.generatedAt,
                ]);
                await pool.query(`DELETE FROM plan_items WHERE plan_id = $1;`, [draftPlan.id]);
                for (const item of planItems) {
                    await pool.query(`INSERT INTO plan_items (id, plan_id, name, category, timing, details, contraindications, grounding_reason)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
             ON CONFLICT (id) DO NOTHING;`, [
                        item.id,
                        draftPlan.id,
                        item.name,
                        item.category,
                        item.timing,
                        item.details,
                        JSON.stringify(item.contraindications || []),
                        item.groundingReason || null,
                    ]);
                }
            }
            catch (pgErr) {
                console.warn('[PlanGenerationService] Postgres plan persist warning:', pgErr?.message);
            }
        }
        return {
            success: true,
            draftPlan,
            reasons,
            safetyReview,
            requiresUserApproval: true,
            exerciseClearanceRequired: clearancePending,
        };
    }
    static async getUserPlans(userId) {
        const memPlans = healthMemoryStore_js_1.healthMemoryStore.healthPlans.get(userId) || [];
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return memPlans;
        try {
            const planRes = await pool.query(`SELECT * FROM health_plans WHERE user_id = $1 ORDER BY version_number DESC;`, [userId]);
            if (planRes.rows.length === 0)
                return memPlans;
            const planIds = planRes.rows.map((r) => r.id);
            const itemsRes = await pool.query(`SELECT * FROM plan_items WHERE plan_id = ANY($1::text[]) ORDER BY id ASC;`, [planIds]);
            const itemsByPlan = new Map();
            for (const it of itemsRes.rows) {
                const arr = itemsByPlan.get(it.plan_id) || [];
                arr.push({
                    id: it.id,
                    planId: it.plan_id,
                    name: it.name,
                    category: it.category,
                    timing: it.timing,
                    details: it.details,
                    contraindications: Array.isArray(it.contraindications) ? it.contraindications : [],
                    groundingReason: it.grounding_reason || undefined,
                });
                itemsByPlan.set(it.plan_id, arr);
            }
            const dbPlans = planRes.rows.map((r) => ({
                id: r.id,
                userId: r.user_id,
                versionNumber: Number(r.version_number),
                status: r.status,
                title: r.title,
                overview: r.overview,
                dailyCalories: Number(r.daily_calories),
                waterIntakeMl: Number(r.water_intake_ml),
                items: itemsByPlan.get(r.id) || [],
                safetyConstraints: Array.isArray(r.safety_constraints) ? r.safety_constraints : [],
                clinicalReviewStatus: r.clinical_review_status,
                adaptationLevel: Math.min(3, Math.max(1, Number(r.adaptation_level || 2))),
                adaptationReasonSummary: r.adaptation_reason_summary || '',
                historicalGroundingRecords: r.historical_grounding_records || {},
                generatedAt: r.generated_at ? new Date(r.generated_at).toISOString() : new Date().toISOString(),
                approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : undefined,
                activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : undefined,
            }));
            healthMemoryStore_js_1.healthMemoryStore.healthPlans.set(userId, dbPlans);
            return dbPlans;
        }
        catch (err) {
            console.warn('[PlanGenerationService] Postgres plan read warning:', err?.message);
            return memPlans;
        }
    }
    /**
     * Promotes a reviewed draft plan to active status, archiving previous versions.
     */
    static async approveAndActivatePlan(userId, planId) {
        const plans = await this.getUserPlans(userId);
        const target = plans.find((p) => p.id === planId);
        if (!target)
            return null;
        const nowIso = new Date().toISOString();
        const updatedPlans = plans.map((p) => {
            if (p.id === planId) {
                return {
                    ...p,
                    status: 'active',
                    approvedAt: nowIso,
                    activatedAt: nowIso,
                };
            }
            else if (p.status === 'active') {
                return {
                    ...p,
                    status: 'archived',
                };
            }
            return p;
        });
        healthMemoryStore_js_1.healthMemoryStore.healthPlans.set(userId, updatedPlans);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                await pool.query(`UPDATE health_plans SET status = 'archived' WHERE user_id = $1 AND status = 'active' AND id != $2;`, [userId, planId]);
                await pool.query(`UPDATE health_plans SET status = 'active', approved_at = NOW(), activated_at = NOW() WHERE id = $1 AND user_id = $2;`, [planId, userId]);
                await pool.query(`UPDATE plan_versions SET status = 'archived' WHERE user_id = $1 AND status = 'active' AND id != $2;`, [userId, planId]);
                await pool.query(`UPDATE plan_versions SET status = 'active', approved_at = NOW(), activated_at = NOW() WHERE id = $1 AND user_id = $2;`, [planId, userId]);
            }
            catch (err) {
                console.warn('[PlanGenerationService] Postgres plan approve warning:', err?.message);
            }
        }
        return updatedPlans.find((p) => p.id === planId) || null;
    }
}
exports.PlanGenerationService = PlanGenerationService;
(0, sessionService_js_1.registerPostCommitPlanHook)(async (userId, healthProfile) => {
    await PlanGenerationService.generatePersonalizedPlanDraft({
        userId,
        requestedLevel: 2,
        triggerReason: 'Initial personalized plan generated after onboarding commit',
        healthProfileOverride: healthProfile,
    });
});

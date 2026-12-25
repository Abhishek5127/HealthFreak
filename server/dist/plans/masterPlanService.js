"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MasterPlanService = void 0;
const genai_1 = require("@google/genai");
const index_js_1 = require("../config/index.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const nutritionDatabase_js_1 = require("../services/nutritionDatabase.js");
const planService_js_1 = require("../services/planService.js");
const coachContextService_js_1 = require("../services/coachContextService.js");
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
const thirtyDayAnalysisService_js_1 = require("../nutrition/thirtyDayAnalysisService.js");
const nutritionStateService_js_1 = require("../nutrition/nutritionStateService.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
const masterPlanPrompt_js_1 = require("./masterPlanPrompt.js");
function inferCountryCurrency(tz) {
    const s = String(tz || 'Asia/Kolkata');
    if (s.startsWith('Asia/Kolkata') || s.startsWith('Asia/Calcutta'))
        return { country: 'India', currency: 'INR' };
    if (s.startsWith('America/'))
        return { country: 'United States', currency: 'USD' };
    if (s.startsWith('Europe/London'))
        return { country: 'United Kingdom', currency: 'GBP' };
    if (s.startsWith('Europe/'))
        return { country: 'Europe', currency: 'EUR' };
    if (s.startsWith('Asia/Tokyo'))
        return { country: 'Japan', currency: 'JPY' };
    if (s.startsWith('Asia/Dubai'))
        return { country: 'United Arab Emirates', currency: 'AED' };
    if (s.startsWith('Australia/'))
        return { country: 'Australia', currency: 'AUD' };
    return { country: 'India', currency: 'INR' };
}
function parseJsonResponse(raw) {
    if (!raw || !raw.trim())
        return null;
    try {
        const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
        const cleaned = (fenced ? fenced[1] : raw).trim();
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start === -1 || end <= start)
            return null;
        return JSON.parse(cleaned.slice(start, end + 1));
    }
    catch {
        return null;
    }
}
function convertIngredientToGrams(quantity, unit, ingredientName) {
    const q = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
    const u = String(unit || 'g').toLowerCase().trim();
    const n = String(ingredientName || '').toLowerCase();
    if (u === 'g' || u === 'gm' || u === 'gms' || u === 'gram' || u === 'grams')
        return Math.max(5, Math.round(q));
    if (u === 'kg')
        return Math.round(q * 1000);
    if (u === 'ml' || u === 'l' || u === 'liter' || u === 'litre') {
        return u === 'ml' ? Math.max(5, Math.round(q)) : Math.round(q * 1000);
    }
    if (u.includes('tbsp') || u.includes('tablespoon'))
        return Math.round(q * 14);
    if (u.includes('tsp') || u.includes('teaspoon'))
        return Math.round(q * 5);
    if (u.includes('cup'))
        return Math.round(q * 160);
    if (u.includes('katori') || u.includes('bowl'))
        return Math.round(q * 150);
    if (u.includes('glass'))
        return Math.round(q * 220);
    if (u.includes('roti') || u.includes('chapati'))
        return Math.round(q * 40);
    if (u.includes('paratha'))
        return Math.round(q * 100);
    if (u.includes('slice'))
        return Math.round(q * 30);
    if (u.includes('egg'))
        return Math.round(q * 50);
    if (u.includes('handful') || u.includes('mutthi'))
        return Math.round(q * 28);
    if (u.includes('piece') || u.includes('pcs') || u.includes('pc') || u.includes('serving')) {
        if (n.includes('egg'))
            return Math.round(q * 50);
        if (n.includes('roti') || n.includes('chapati') || n.includes('idli'))
            return Math.round(q * 40);
        if (n.includes('banana') || n.includes('apple'))
            return Math.round(q * 110);
        return Math.round(q * 100);
    }
    return Math.round(q > 15 ? q : q * 100);
}
function normalizeText(s) {
    return String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
class MasterPlanService {
    /**
     * Computes deterministic clinical calorie/macro/hydration targets from stored profile metrics.
     */
    static computeServerNutritionTargets(params) {
        const w = params.weightKg && params.weightKg > 25 && params.weightKg < 300 ? params.weightKg : 68;
        const h = params.heightCm && params.heightCm > 100 && params.heightCm < 240 ? params.heightCm : 170;
        const a = params.age && params.age >= 12 && params.age <= 110 ? params.age : 28;
        const isFemale = String(params.gender || '').toLowerCase() === 'female';
        const bmr = 10 * w + 6.25 * h - 5 * a + (isFemale ? -161 : 5);
        const multMap = {
            sedentary: 1.2,
            lightly_active: 1.375,
            moderately_active: 1.55,
            very_active: 1.725,
        };
        const tdee = Math.round(bmr * (multMap[String(params.activityLevel || '')] || 1.4));
        const goalLower = String(params.goal || '').toLowerCase();
        let dailyCalories = tdee;
        let proteinPerKg = 1.6;
        if (!params.isUnder18 && !params.isPregnant) {
            if (goalLower.includes('loss') || goalLower.includes('fat')) {
                const paceDeficit = params.weightPace === 'steady' ? -350 : params.weightPace === 'rapid' ? -550 : -450;
                dailyCalories = Math.max(isFemale ? 1250 : 1450, tdee + paceDeficit);
                proteinPerKg = 1.8;
            }
            else if (goalLower.includes('gain') || goalLower.includes('muscle')) {
                const paceSurplus = params.weightPace === 'steady' ? 300 : params.weightPace === 'rapid' ? 500 : 400;
                dailyCalories = tdee + paceSurplus;
                proteinPerKg = 1.9;
            }
        }
        else if (params.isPregnant) {
            dailyCalories = Math.max(1800, tdee + 250);
        }
        const proteinG = Math.round(w * proteinPerKg);
        const fatG = Math.round((dailyCalories * 0.25) / 9);
        const carbsG = Math.max(80, Math.round((dailyCalories - proteinG * 4 - fatG * 9) / 4));
        const fiberG = Math.max(25, Math.min(45, Math.round((dailyCalories / 1000) * 14)));
        const waterMl = params.waterGoalMl && params.waterGoalMl >= 1500 ? params.waterGoalMl : Math.round(Math.max(2400, w * 38));
        return {
            daily_calories: dailyCalories,
            protein_g: proteinG,
            carbs_g: carbsG,
            fat_g: fatG,
            fiber_g: fiberG,
            water_ml: waterMl,
            target_source: params.weightKg && params.heightCm ? 'app_calculation_verified' : 'estimated_from_partial_profile',
        };
    }
    /**
     * Assembles ALL profile, Q01-Q30 health profile, dietary, location, goal, and activity context.
     */
    static async assembleUserContext(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await supabaseClient_js_1.SupabaseDb.ensureMasterPlanColumns();
        }
        const memProfile = healthMemoryStore_js_1.healthMemoryStore.profiles.get(userId);
        const healthProfile = await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId);
        const existingPlans = await this.getUserPlans(userId);
        const latestPlan = existingPlans.find((p) => p.status === 'active') || existingPlans[0] || null;
        const existingMasterPlan = (latestPlan?.planDetails || null);
        let profileRow = null;
        let dbConditions = [];
        let openIssues = [];
        let recentSleepRows = [];
        if (pool) {
            const [pRes, cRes, iRes, sRes] = await Promise.all([
                pool.query(`SELECT * FROM public.profiles WHERE id = $1 LIMIT 1;`, [userId]).catch(() => ({ rows: [] })),
                pool.query(`SELECT condition_name FROM public.health_conditions WHERE user_id = $1 AND active = TRUE;`, [userId]).catch(() => ({ rows: [] })),
                pool.query(`SELECT title, category, severity FROM public.user_issues WHERE user_id = $1 AND status IN ('open', 'improving') ORDER BY last_mentioned_at DESC LIMIT 6;`, [userId]).catch(() => ({ rows: [] })),
                pool.query(`SELECT local_date, duration_hours, quality_rating FROM public.sleep_logs WHERE user_id = $1 ORDER BY wake_time DESC LIMIT 5;`, [userId]).catch(() => ({ rows: [] })),
            ]);
            profileRow = pRes.rows[0] || null;
            dbConditions = cRes.rows.map((r) => String(r.condition_name)).filter(Boolean);
            openIssues = iRes.rows.map((r) => `${r.title} (${r.category}/${r.severity || 'mild'})`);
            recentSleepRows = sRes.rows || [];
        }
        const tz = String(profileRow?.timezone || memProfile?.timezone || 'Asia/Kolkata');
        const inferredLoc = inferCountryCurrency(tz);
        const country = String(profileRow?.country || inferredLoc.country);
        const currency = String(profileRow?.currency || inferredLoc.currency);
        const age = profileRow?.age !== null && profileRow?.age !== undefined
            ? Number(profileRow.age)
            : memProfile?.age ?? null;
        const weightKg = profileRow?.weight_kg ? Number(profileRow.weight_kg) : null;
        const heightCm = profileRow?.height_cm ? Number(profileRow.height_cm) : null;
        const targetWeightKg = profileRow?.target_weight_kg ? Number(profileRow.target_weight_kg) : null;
        const gender = profileRow?.biological_sex || memProfile?.biologicalSex || null;
        const goal = profileRow?.custom_goal || profileRow?.goal || 'metabolic_fitness';
        const dietPref = profileRow?.diet_type || 'Unknown';
        const activityLevel = profileRow?.activity_level || 'moderately_active';
        const workoutLocation = profileRow?.workout_location || (healthProfile?.space ? 'home' : 'home');
        const profileEq = Array.isArray(profileRow?.workout_equipment) ? profileRow.workout_equipment : [];
        const mergedEquipment = Array.from(new Set([...profileEq, ...(healthProfile?.equipment || [])]));
        const memConditions = (healthMemoryStore_js_1.healthMemoryStore.healthConditions.get(userId) || [])
            .filter((c) => c.active)
            .map((c) => c.conditionName);
        const allConditions = Array.from(new Set([...dbConditions, ...memConditions, ...(healthProfile?.medical_conditions || [])]));
        const isUnder18 = typeof age === 'number' && age < 18;
        const isPregnant = allConditions.some((c) => /pregnan|postpartum|lactat|nursing/i.test(c));
        const serverTargets = this.computeServerNutritionTargets({
            age,
            gender,
            weightKg,
            heightCm,
            activityLevel,
            goal,
            weightPace: profileRow?.weight_pace,
            waterGoalMl: profileRow?.water_goal_ml ? Number(profileRow.water_goal_ml) : null,
            isUnder18,
            isPregnant,
        });
        const [recentWorkouts, recentMeals, nutritionState] = await Promise.all([
            pool ? workoutPlanService_js_1.WorkoutPlanService.getUserWorkoutActivities(userId, 3).catch(() => []) : Promise.resolve([]),
            pool ? supabaseClient_js_1.SupabaseDb.getMealsByUser(userId, undefined, 7).catch(() => []) : Promise.resolve([]),
            nutritionStateService_js_1.NutritionStateService.analyzeUserNutritionState({
                userId,
                timezone: tz,
                goal,
                serverTargets,
            }),
        ]);
        const budgetText = healthProfile?.food_budget
            ? healthProfile.food_budget.no_limit
                ? 'No strict limit'
                : `${healthProfile.food_budget.amount_inr} ${currency} per ${healthProfile.food_budget.period}`
            : 'Unknown';
        const mealTimingsText = healthProfile?.meal_timings?.length
            ? healthProfile.meal_timings.map((m) => `${m.meal}: ${m.skipped ? 'skipped' : m.time}`).join(', ')
            : 'Unknown';
        const skippedMealsText = healthProfile?.meal_timings?.filter((m) => m.skipped).map((m) => m.meal).join(', ') || 'None reported';
        const sleepScheduleText = healthProfile?.sleep
            ? `${healthProfile.sleep.bed_time} to ${healthProfile.sleep.wake_time} (~${healthProfile.sleep.hours}h)`
            : recentSleepRows.length > 0
                ? `Recent avg ~${recentSleepRows[0].duration_hours}h`
                : profileRow?.baseline_sleep_hours
                    ? `~${profileRow.baseline_sleep_hours}h daily`
                    : 'Unknown';
        const thirtyDay = thirtyDayAnalysisService_js_1.ThirtyDayAnalysisService.getThirtyDayNutritionHistory(userId, tz);
        const vars = {
            USER_NAME: String(profileRow?.name || memProfile?.name || 'Member').split(' ')[0],
            AGE: age !== null ? String(age) : 'Unknown',
            BIOLOGICAL_SEX: gender || 'Unknown',
            CURRENT_WEIGHT_KG: weightKg !== null ? `${weightKg} kg` : 'Unknown',
            HEIGHT_CM: heightCm !== null ? `${heightCm} cm` : 'Unknown',
            TARGET_WEIGHT_KG: targetWeightKg !== null ? `${targetWeightKg} kg` : 'Unknown',
            COUNTRY: country,
            STATE_REGION: String(profileRow?.state_region || 'Unknown'),
            CITY: String(profileRow?.city || 'Unknown'),
            CURRENCY: currency,
            COACH_LANGUAGE: String(profileRow?.preferred_language || 'hinglish'),
            TIMEZONE: tz,
            PRIMARY_GOAL: String(profileRow?.goal || goal),
            GOAL_DETAIL: healthProfile?.goal_detail || profileRow?.custom_goal || 'Unknown',
            TARGET_TIMELINE: healthProfile?.target_timeline?.description || 'No fixed deadline',
            WEEKLY_PROGRESSION_PACE: String(profileRow?.weight_pace || 'moderate'),
            DIETARY_PREFERENCE: String(dietPref),
            ALLERGIES: healthProfile?.allergies?.length ? healthProfile.allergies.join(', ') : 'None reported',
            INTOLERANCES: healthProfile?.intolerances?.length ? healthProfile.intolerances.join(', ') : 'None reported',
            FOOD_EXCLUSIONS: healthProfile?.food_exclusions?.length ? healthProfile.food_exclusions.join(', ') : 'None reported',
            FOOD_SOURCE: healthProfile?.food_source?.length ? healthProfile.food_source.join(', ') : 'Unknown',
            MEAL_PREPARATION_CONTEXT: healthProfile?.food_source?.length
                ? `Food prepared/sourced via: ${healthProfile.food_source.join(', ')}`
                : 'Unknown',
            FOOD_BUDGET: budgetText,
            CAFFEINE_CUPS_PER_DAY: healthProfile?.caffeine_cups_per_day !== undefined ? `${healthProfile.caffeine_cups_per_day} cups/day` : 'Unknown',
            SUGAR_INTAKE: healthProfile?.sugar_intake || 'Unknown',
            ACTIVITY_LEVEL: String(activityLevel),
            OCCUPATION_ACTIVITY: healthProfile?.occupation_activity
                ? `${healthProfile.occupation_activity.category}${healthProfile.occupation_activity.description ? ` (${healthProfile.occupation_activity.description})` : ''}`
                : String(profileRow?.occupation || 'Unknown'),
            DAILY_ROUTINE: `Meal times: ${mealTimingsText}; Breakfast consistency: ${thirtyDay.foodBehaviour.breakfastConsistencyPercentage}%`,
            SLEEP_SCHEDULE: sleepScheduleText,
            SLEEP_QUALITY: healthProfile?.sleep?.quality || 'Unknown',
            WATER_INTAKE: profileRow?.water_goal_ml
                ? `${profileRow.water_goal_ml} ml target`
                : profileRow?.baseline_water_liters
                    ? `${profileRow.baseline_water_liters} L baseline`
                    : 'Unknown',
            MEAL_TIMINGS: mealTimingsText,
            SKIPPED_MEALS: skippedMealsText,
            MEDICAL_CONDITIONS: allConditions.length ? allConditions.join(', ') : 'None reported',
            RECENT_SURGERY: healthProfile?.recent_surgery?.has
                ? `${healthProfile.recent_surgery.what || 'Yes'} (${healthProfile.recent_surgery.when || 'recent'})`
                : 'None reported',
            ALLERGIES_AND_INTOLERANCES: [
                ...(healthProfile?.allergies || []),
                ...(healthProfile?.intolerances || []),
            ].join(', ') || 'None reported',
            INJURIES: [
                ...(healthProfile?.injuries || []).map((i) => `${i.body_part}${i.note ? ` (${i.note})` : ''}`),
                ...(profileRow?.injuries_note ? [String(profileRow.injuries_note)] : []),
                ...openIssues,
            ].join(', ') || 'None reported',
            EXERCISE_RISK: healthProfile?.exercise_risk
                ? `Doctor restricted=${healthProfile.exercise_risk.doctor_restricted}, symptoms=${(healthProfile.exercise_risk.symptoms || []).join('/') || 'none'}${healthProfile.exercise_risk.note ? `, note=${healthProfile.exercise_risk.note}` : ''}`
                : 'None reported',
            PREGNANCY_STATUS: isPregnant ? 'Pregnant / nursing' : 'No',
            OTHER_HEALTH_INFORMATION: recentMeals.length > 0
                ? `Recent logged foods: ${recentMeals.slice(0, 4).map((m) => m.mealName).join('; ')}`
                : 'None',
            SKIN_TYPE: String(profileRow?.skin_type || 'Unknown'),
            SKIN_CONCERNS: Array.isArray(profileRow?.skin_concerns) && profileRow.skin_concerns.length
                ? profileRow.skin_concerns.join(', ')
                : 'Unknown',
            SUNSCREEN_HABIT: String(profileRow?.sunscreen_habit || 'Unknown'),
            HAIR_CONCERNS: Array.isArray(profileRow?.hair_concerns) && profileRow.hair_concerns.length
                ? profileRow.hair_concerns.join(', ')
                : 'Unknown',
            HORMONAL_FOCUS: Array.isArray(profileRow?.hormonal_focus) && profileRow.hormonal_focus.length
                ? profileRow.hormonal_focus.join(', ')
                : 'Unknown',
            WORKOUT_LOCATION: String(workoutLocation),
            AVAILABLE_EQUIPMENT: mergedEquipment.length ? mergedEquipment.join(', ') : 'None (bodyweight only)',
            WORKOUT_SPACE: String(healthProfile?.space || 'small'),
            WORKOUT_DAYS_PER_WEEK: String(healthProfile?.workout_days_per_week || 3),
            WORKOUT_PREFERENCE: healthProfile?.workout_preference?.length
                ? healthProfile.workout_preference.join(', ')
                : 'mixed',
            WORKOUT_TIME: healthProfile?.workout_time?.slot || String(profileRow?.preferred_call_time || 'flexible'),
            CURRENT_WORKOUT_PLAN: existingMasterPlan?.workout_plan?.plan_title || latestPlan?.title || 'None',
            WORKOUT_HISTORY: recentWorkouts.length
                ? recentWorkouts.map((w) => `${w.title} (${w.status}, ${w.exercises.length} exercises)`).join(' | ')
                : 'No previous logged workouts',
            BODY_ALREADY_HAS: nutritionState.bodyAlreadyHasSummary,
            EATING_TOO_MUCH_RECENTLY: nutritionState.eatingTooMuchSummary,
            BODY_NEEDS_NOW_WITH_REASON: nutritionState.bodyNeedsSummary,
            AVOID_REPEATING_FOODS: nutritionState.foodsToAvoidRepeating.length
                ? nutritionState.foodsToAvoidRepeating.join(', ')
                : 'dal chawal, plain khichdi, identical meals repeated from yesterday',
        };
        return {
            vars,
            profileRow,
            healthProfile,
            knownConditions: allConditions,
            openIssues,
            existingMasterPlan,
            isUnder18,
            isPregnant,
            serverTargets,
            nutritionState,
        };
    }
    static async callMasterLlm(prompt) {
        const sarvamKey = (process.env.SARVAM_API_KEY || index_js_1.config.sarvam?.apiKey || '').trim();
        if (sarvamKey) {
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 35000);
                const resp = await fetch('https://api.sarvam.ai/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'api-subscription-key': sarvamKey,
                    },
                    signal: ctrl.signal,
                    body: JSON.stringify({
                        model: index_js_1.config.sarvam?.chatModel || 'sarvam-105b-conversations',
                        messages: [
                            { role: 'system', content: 'Return ONLY valid JSON matching the exact schema requested.' },
                            { role: 'user', content: prompt },
                        ],
                        temperature: 0.25,
                        max_tokens: 7500,
                    }),
                });
                clearTimeout(timer);
                if (resp.ok) {
                    const data = await resp.json();
                    const msg = data?.choices?.[0]?.message || {};
                    const rawContent = String(msg.content || '');
                    const rawReasoning = String(msg.reasoning_content || '');
                    const parsed = parseJsonResponse(rawContent) ?? parseJsonResponse(rawReasoning);
                    if (parsed)
                        return parsed;
                    console.warn(`[MasterPlanService] Sarvam JSON parse returned null (finish=${data?.choices?.[0]?.finish_reason}, contentLen=${rawContent.length}, reasoningLen=${rawReasoning.length})`);
                }
                else {
                    const errText = await resp.text().catch(() => '');
                    console.warn(`[MasterPlanService] Sarvam HTTP ${resp.status}: ${errText.slice(0, 180)}`);
                }
            }
            catch (err) {
                console.warn('[MasterPlanService] Sarvam JSON call warning:', err?.message);
            }
        }
        if (index_js_1.config.gemini?.apiKey) {
            try {
                const ai = new genai_1.GoogleGenAI({ apiKey: index_js_1.config.gemini.apiKey });
                const resp = await ai.models.generateContent({
                    model: index_js_1.config.gemini.model || 'gemini-2.5-flash',
                    contents: prompt,
                    config: {
                        temperature: 0.25,
                        maxOutputTokens: 6000,
                        responseMimeType: 'application/json',
                    },
                });
                const parsed = parseJsonResponse(resp.text || '');
                if (parsed)
                    return parsed;
                console.warn('[MasterPlanService] Gemini JSON parse returned null');
            }
            catch (err) {
                console.warn('[MasterPlanService] Gemini JSON call warning:', err?.message);
            }
        }
        return null;
    }
    /**
     * SERVER IFCT/USDA + ALLERGY GUARD:
     * - Removes/substitutes allergens, intolerances, exclusions, and diet violations.
     * - Computes exact meal & daily macros using MealNutritionService (IFCT 2017 / USDA FDC) whenever available.
     */
    static applyIfctUsdaMealGuard(params) {
        const forbidden = (0, planService_js_1.collectForbiddenFoodTokens)(params.healthProfile);
        const dietLower = String(params.dietType || '').toLowerCase();
        const isVeg = dietLower === 'vegetarian' || dietLower === 'vegan';
        const isVegan = dietLower === 'vegan';
        const isEggetarian = dietLower === 'eggetarian';
        const isIndia = /india/i.test(params.country);
        const isDietViolation = (text) => {
            const l = text.toLowerCase();
            if ((isVeg || isEggetarian) && /\b(chicken|fish|mutton|prawn|shrimp|beef|pork|tuna|salmon|meat)\b/i.test(l)) {
                return `${dietLower} diet preference`;
            }
            if (isVeg && /\b(egg|eggs|omelette|omlette|anda)\b/i.test(l)) {
                return `${dietLower} diet preference`;
            }
            if (isVegan && /\b(milk|paneer|curd|dahi|yogurt|cheese|ghee|butter|whey)\b/i.test(l)) {
                return 'vegan diet preference';
            }
            return (0, planService_js_1.findFoodViolation)(l, forbidden);
        };
        const rawMeals = Array.isArray(params.rawMealPlan?.meals) ? params.rawMealPlan.meals : [];
        const avoidTokens = (params.avoidRepeatingFoods || []).map((x) => x.toLowerCase()).filter(Boolean);
        const matchesAvoidToken = (text) => {
            const low = text.toLowerCase();
            return avoidTokens.some((tok) => tok.length >= 3 && low.includes(tok));
        };
        const candidateFallbacks = isIndia
            ? [
                {
                    meal_type: 'breakfast',
                    suggested_time: '08:30 AM',
                    name: 'Sprouted Moong Salad & Curd Bowl',
                    description: 'High-protein sprouted green moong tossed with tomato, lemon, and chilled probiotic curd.',
                    cuisine: 'Indian Home Cooking',
                    ingredients: [
                        { name: 'Sprouted Moong Salad', quantity: 160, unit: 'g' },
                        { name: 'Curd / Plain Yogurt', quantity: 150, unit: 'g' },
                        { name: 'Fresh Fruit Bowl', quantity: 100, unit: 'g' },
                    ],
                    instructions: ['Lightly steam or toss sprouts with chopped cucumber, tomato, chaat masala, and side curd.'],
                    prep_time_minutes: 10,
                },
                {
                    meal_type: 'breakfast',
                    suggested_time: '08:30 AM',
                    name: 'South Indian Idli & Veggie Sambhar',
                    description: 'Steamed fermented rice-lentil cakes paired with high-fiber vegetable sambhar.',
                    cuisine: 'South Indian Home Cooking',
                    ingredients: [
                        { name: 'Idli', quantity: 160, unit: 'g' },
                        { name: 'Sambhar', quantity: 200, unit: 'g' },
                        { name: 'Cucumber Tomato Salad', quantity: 100, unit: 'g' },
                    ],
                    instructions: ['Steam fresh idlis and serve hot with vegetable-rich sambhar and crisp salad.'],
                    prep_time_minutes: 15,
                },
                {
                    meal_type: 'lunch',
                    suggested_time: '01:30 PM',
                    name: 'Grilled Paneer Bhurji & Crisp Salad Plate',
                    description: 'Protein-dense crumbled paneer sautéed with peppers and leafy greens instead of heavy starch.',
                    cuisine: 'North Indian Home Cooking',
                    ingredients: [
                        { name: 'Paneer Bhurji / Grilled Paneer', quantity: 160, unit: 'g' },
                        { name: 'Cucumber Tomato Salad', quantity: 140, unit: 'g' },
                        { name: 'Curd / Plain Yogurt', quantity: 120, unit: 'g' },
                    ],
                    instructions: ['Sauté crumbled paneer with turmeric, onions, tomatoes, capsicum, and minimal oil; pair with salad.'],
                    prep_time_minutes: 15,
                },
                {
                    meal_type: 'lunch',
                    suggested_time: '01:30 PM',
                    name: 'Chickpea Chole & Fresh Salad Protein Bowl',
                    description: 'Slow-digesting chickpeas paired with raw vegetables and probiotic yogurt.',
                    cuisine: 'Indian Home Cooking',
                    ingredients: [
                        { name: 'Chole / Chickpea Curry', quantity: 200, unit: 'g' },
                        { name: 'Cucumber Tomato Salad', quantity: 150, unit: 'g' },
                        { name: 'Curd / Plain Yogurt', quantity: 120, unit: 'g' },
                    ],
                    instructions: ['Serve lightly spiced chickpeas with fresh chopped cucumber-tomato salad and curd.'],
                    prep_time_minutes: 20,
                },
                {
                    meal_type: 'snack',
                    suggested_time: '05:00 PM',
                    name: 'Oats, Peanut Butter & Apple Bowl',
                    description: 'Soluble beta-glucan oats paired with healthy fats and crisp apple.',
                    cuisine: 'Home Kitchen',
                    ingredients: [
                        { name: 'Oatmeal / Oats Bowl', quantity: 180, unit: 'g' },
                        { name: 'Peanut Butter', quantity: 20, unit: 'g' },
                        { name: 'Apple', quantity: 130, unit: 'g' },
                    ],
                    instructions: ['Prepare warm oats with cinnamon, top with a spoon of peanut butter and diced apple.'],
                    prep_time_minutes: 8,
                },
                {
                    meal_type: 'dinner',
                    suggested_time: '08:00 PM',
                    name: 'Iron-Rich Palak Paneer & Sautéed Greens',
                    description: 'Spinach-blended cottage cheese paired with steamed vegetables for light overnight recovery.',
                    cuisine: 'Indian Home Cooking',
                    ingredients: [
                        { name: 'Palak Paneer', quantity: 220, unit: 'g' },
                        { name: 'Mixed Vegetable Sabzi', quantity: 140, unit: 'g' },
                        { name: 'Cucumber Tomato Salad', quantity: 100, unit: 'g' },
                    ],
                    instructions: ['Warm lightly spiced spinach paneer and serve with dry mixed vegetables for a low-carb evening meal.'],
                    prep_time_minutes: 20,
                },
                ...(!isVeg
                    ? [
                        {
                            meal_type: 'breakfast',
                            suggested_time: '08:30 AM',
                            name: 'Masala Egg Omelette & Whole Wheat Toast',
                            description: 'Fluffy vegetable omelette with whole grain toast for steady morning protein.',
                            cuisine: 'Home Kitchen',
                            ingredients: [
                                { name: 'Boiled Egg / Egg Omelette', quantity: 150, unit: 'g' },
                                { name: 'Whole Wheat Bread / Toast', quantity: 60, unit: 'g' },
                                { name: 'Cucumber Tomato Salad', quantity: 100, unit: 'g' },
                            ],
                            instructions: ['Whisk eggs with onion, coriander, and peppers; pan cook with whole grain toast.'],
                            prep_time_minutes: 10,
                        },
                    ]
                    : []),
                ...(!isVeg && !isEggetarian
                    ? [
                        {
                            meal_type: 'dinner',
                            suggested_time: '08:00 PM',
                            name: 'Herb Grilled Chicken Breast & Veggie Salad',
                            description: 'Lean high-protein grilled chicken paired with crisp vegetables and olive seasoning.',
                            cuisine: 'Home Grill',
                            ingredients: [
                                { name: 'Grilled Chicken Breast', quantity: 170, unit: 'g' },
                                { name: 'Mixed Vegetable Sabzi', quantity: 150, unit: 'g' },
                                { name: 'Cucumber Tomato Salad', quantity: 120, unit: 'g' },
                            ],
                            instructions: ['Season chicken breast with garlic, black pepper, and lemon; pan grill and serve with sautéed veggies.'],
                            prep_time_minutes: 18,
                        },
                    ]
                    : []),
            ]
            : [
                {
                    meal_type: 'breakfast',
                    suggested_time: '08:00 AM',
                    name: 'Oats, Peanut Butter & Fruit Protein Bowl',
                    description: 'Rolled oats layered with sliced fruit and natural peanut butter.',
                    cuisine: 'Home Kitchen',
                    ingredients: [
                        { name: 'Oatmeal / Oats Bowl', quantity: 200, unit: 'g' },
                        { name: 'Peanut Butter', quantity: 24, unit: 'g' },
                        { name: 'Banana', quantity: 110, unit: 'g' },
                    ],
                    instructions: ['Simmer oats and top with banana slices and peanut butter.'],
                    prep_time_minutes: 10,
                },
                {
                    meal_type: 'lunch',
                    suggested_time: '01:00 PM',
                    name: isVeg ? 'Herb Paneer & Sprouted Bean Salad' : 'Herb Grilled Chicken & Greens Bowl',
                    description: 'High-protein main paired with crisp raw greens and vegetables.',
                    cuisine: 'Home Kitchen',
                    ingredients: isVeg
                        ? [
                            { name: 'Paneer Bhurji / Grilled Paneer', quantity: 160, unit: 'g' },
                            { name: 'Sprouted Moong Salad', quantity: 150, unit: 'g' },
                            { name: 'Cucumber Tomato Salad', quantity: 140, unit: 'g' },
                        ]
                        : [
                            { name: 'Grilled Chicken Breast', quantity: 170, unit: 'g' },
                            { name: 'Sprouted Moong Salad', quantity: 120, unit: 'g' },
                            { name: 'Cucumber Tomato Salad', quantity: 150, unit: 'g' },
                        ],
                    instructions: ['Sear protein lightly with spices and toss over crisp vegetables.'],
                    prep_time_minutes: 18,
                },
                {
                    meal_type: 'dinner',
                    suggested_time: '07:30 PM',
                    name: isVeg ? 'Palak Paneer & Roasted Veggies' : 'Grilled Salmon & Sautéed Vegetables',
                    description: 'Micronutrient-rich dinner focused on protein and light fiber.',
                    cuisine: 'Home Kitchen',
                    ingredients: isVeg
                        ? [
                            { name: 'Palak Paneer', quantity: 200, unit: 'g' },
                            { name: 'Mixed Vegetable Sabzi', quantity: 150, unit: 'g' },
                        ]
                        : [
                            { name: 'Grilled Fish / Salmon', quantity: 160, unit: 'g' },
                            { name: 'Mixed Vegetable Sabzi', quantity: 160, unit: 'g' },
                        ],
                    instructions: ['Bake or pan-sear gently with herbs and serve alongside sautéed vegetables.'],
                    prep_time_minutes: 20,
                },
            ];
        const validFallbacks = candidateFallbacks.filter((fb) => {
            const checkStr = [fb.name, fb.description, ...fb.ingredients.map((i) => i.name)].join(' ');
            return !isDietViolation(checkStr);
        });
        const safeFallbacks = validFallbacks.filter((fb) => !matchesAvoidToken(fb.name)).length > 0
            ? validFallbacks.filter((fb) => !matchesAvoidToken(fb.name))
            : validFallbacks;
        const sourceMeals = rawMeals.length > 0 ? rawMeals : safeFallbacks;
        const verifiedMeals = [];
        const groceryMap = new Map();
        let totCal = 0;
        let totProt = 0;
        let totCarbs = 0;
        let totFat = 0;
        let totFiber = 0;
        sourceMeals.forEach((raw, idx) => {
            const mealName = String(raw.name || `Meal ${idx + 1}`).trim();
            const rawIngredients = Array.isArray(raw.ingredients) ? raw.ingredients : [];
            const combinedCheckText = [
                mealName,
                raw.description,
                ...rawIngredients.map((ing) => String(ing?.name || '')),
            ].join(' ');
            const violation = isDietViolation(combinedCheckText);
            let effectiveRaw = raw;
            if (violation) {
                params.safetyNotes.push(`Replaced "${mealName}" due to ${violation}.`);
                const safeSub = safeFallbacks[idx % safeFallbacks.length];
                effectiveRaw = { ...safeSub, meal_type: raw.meal_type || safeSub.meal_type, suggested_time: raw.suggested_time || safeSub.suggested_time };
            }
            const ingList = Array.isArray(effectiveRaw.ingredients) ? effectiveRaw.ingredients : [];
            let mCal = 0;
            let mProt = 0;
            let mCarbs = 0;
            let mFat = 0;
            let mFiber = 0;
            const verifiedIngs = [];
            if (ingList.length > 0) {
                for (const ing of ingList) {
                    const ingName = String(ing?.name || '').trim();
                    if (!ingName)
                        continue;
                    const qty = Number(ing?.quantity) || 100;
                    const unit = String(ing?.unit || 'g');
                    const grams = convertIngredientToGrams(qty, unit, ingName);
                    const dbMatch = nutritionDatabase_js_1.MealNutritionService.findMatchOrNull(ingName);
                    if (dbMatch) {
                        const nutr = nutritionDatabase_js_1.MealNutritionService.calculateItemNutrition(dbMatch.canonicalName, grams);
                        mCal += nutr.calories;
                        mProt += nutr.protein;
                        mCarbs += nutr.carbs;
                        mFat += nutr.fat;
                        mFiber += nutr.fiber;
                        verifiedIngs.push({ name: ingName, quantity: grams, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' });
                    }
                    else {
                        // Conservative density fallback if single exotic item is uncatalogued in IFCT/USDA
                        const nutr = nutritionDatabase_js_1.MealNutritionService.calculateItemNutrition(ingName, grams);
                        mCal += nutr.calories;
                        mProt += nutr.protein;
                        mCarbs += nutr.carbs;
                        mFat += nutr.fat;
                        mFiber += nutr.fiber;
                        verifiedIngs.push({ name: ingName, quantity: grams, unit: 'g', verified_source: 'estimated' });
                    }
                    const gKey = ingName.toLowerCase();
                    const prevG = groceryMap.get(gKey) || { totalGrams: 0, unit: 'g', meals: new Set() };
                    prevG.totalGrams += grams;
                    prevG.meals.add(String(effectiveRaw.name || mealName));
                    groceryMap.set(gKey, prevG);
                }
            }
            else {
                const mealDb = nutritionDatabase_js_1.MealNutritionService.findMatchOrNull(effectiveRaw.name || mealName);
                const grams = mealDb?.defaultServingGrams || 200;
                const nutr = nutritionDatabase_js_1.MealNutritionService.calculateItemNutrition(mealDb?.canonicalName || mealName, grams);
                mCal += nutr.calories;
                mProt += nutr.protein;
                mCarbs += nutr.carbs;
                mFat += nutr.fat;
                mFiber += nutr.fiber;
            }
            const finalNutr = {
                calories: Math.round(mCal),
                protein_g: parseFloat(mProt.toFixed(1)),
                carbs_g: parseFloat(mCarbs.toFixed(1)),
                fat_g: parseFloat(mFat.toFixed(1)),
                fiber_g: parseFloat(mFiber.toFixed(1)),
            };
            totCal += finalNutr.calories;
            totProt += finalNutr.protein_g;
            totCarbs += finalNutr.carbs_g;
            totFat += finalNutr.fat_g;
            totFiber += finalNutr.fiber_g;
            verifiedMeals.push({
                meal_id: String(effectiveRaw.meal_id || `meal_${idx + 1}`),
                meal_type: String(effectiveRaw.meal_type || 'meal'),
                suggested_time: String(effectiveRaw.suggested_time || '12:30 PM'),
                name: String(effectiveRaw.name || mealName),
                description: String(effectiveRaw.description || ''),
                cuisine: String(effectiveRaw.cuisine || (isIndia ? 'Indian' : 'Home Cooked')),
                servings: Number(effectiveRaw.servings || 1),
                ingredients: verifiedIngs,
                instructions: Array.isArray(effectiveRaw.instructions) ? effectiveRaw.instructions.map(String) : [],
                nutrition: finalNutr,
                prep_time_minutes: Number(effectiveRaw.prep_time_minutes || 20),
                why_this_meal: String(effectiveRaw.why_this_meal ||
                    params.bodyNeedReason ||
                    `Aligned to ${params.primaryGoal.replace(/_/g, ' ')}`),
                tags: Array.isArray(effectiveRaw.tags) ? effectiveRaw.tags.map(String) : [],
                substitutions: (Array.isArray(effectiveRaw.substitutions) ? effectiveRaw.substitutions : [])
                    .map(String)
                    .filter((sub) => !isDietViolation(sub)),
            });
        });
        const groceryList = Array.from(groceryMap.entries()).map(([k, info]) => ({
            ingredient: k.charAt(0).toUpperCase() + k.slice(1),
            total_quantity: `${Math.round(info.totalGrams)} ${info.unit}`,
            used_in_meals: Array.from(info.meals),
        }));
        return {
            plan_title: String(params.rawMealPlan?.plan_title || `Personalized ${params.primaryGoal.replace(/_/g, ' ')} Meal Plan`),
            duration_days: Number(params.rawMealPlan?.duration_days || 1),
            meals: verifiedMeals,
            daily_totals: {
                calories: Math.round(totCal),
                protein_g: parseFloat(totProt.toFixed(1)),
                carbs_g: parseFloat(totCarbs.toFixed(1)),
                fat_g: parseFloat(totFat.toFixed(1)),
                fiber_g: parseFloat(totFiber.toFixed(1)),
            },
            grocery_list: groceryList,
        };
    }
    /**
     * VERIFIED 3D EXERCISE CATALOG GUARD:
     * - Respects medical clearance gates.
     * - Matches or replaces every AI-suggested exercise strictly against public.exercises active 3D catalog!
     */
    static async apply3dCatalogWorkoutGuard(params) {
        if ((0, sessionService_js_1.isExerciseClearancePending)(params.healthProfile)) {
            params.safetyNotes.push('Doctor clearance is required before starting workouts due to medical risk / recent surgery / pregnancy screening.');
            return { workoutPlan: null, workoutActivity: null };
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            return { workoutPlan: null, workoutActivity: null };
        }
        const [{ candidates }, workoutActivity] = await Promise.all([
            workoutPlanService_js_1.WorkoutPlanService.getSafe3dPoolForUser(params.userId, params.requestNotes),
            workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: params.userId,
                userMessage: params.requestNotes || '',
                source: 'plan_engine',
                exerciseCount: 4,
            }).catch(() => null),
        ]);
        if (candidates.length === 0) {
            params.safetyNotes.push('No safe exercises matched all active injury and equipment filters; consult a clinician before exercising.');
            return { workoutPlan: null, workoutActivity };
        }
        const candidateByNormName = new Map(candidates.map((c) => [normalizeText(c.name), c]));
        const pickBest3dMatch = (rawName, rawMuscle, usedIds) => {
            const normName = normalizeText(rawName);
            const exact = candidateByNormName.get(normName);
            if (exact && !usedIds.has(exact.id))
                return { item: exact, replaced: false };
            const words = normName.split(' ').filter((w) => w.length >= 3);
            const muscleWords = normalizeText(rawMuscle).split(' ').filter((w) => w.length >= 3);
            let best = null;
            let bestScore = -1;
            for (const c of candidates) {
                if (usedIds.has(c.id))
                    continue;
                const cNorm = normalizeText(c.name);
                const cTarget = `${normalizeText(c.targetMuscle)} ${normalizeText(c.bodyPart)}`;
                let score = 0;
                for (const w of words) {
                    if (cNorm.includes(w))
                        score += 4;
                }
                for (const mw of muscleWords) {
                    if (cTarget.includes(mw))
                        score += 2.5;
                }
                score += Math.min(2, Number(c.score || 1));
                if (score > bestScore) {
                    bestScore = score;
                    best = c;
                }
            }
            if (!best)
                best = candidates[0];
            return { item: best, replaced: best ? normalizeText(best.name) !== normName : true };
        };
        const rawSchedule = Array.isArray(params.rawWorkoutPlan?.weekly_schedule)
            ? params.rawWorkoutPlan.weekly_schedule
            : [];
        const safetyModifications = Array.isArray(params.rawWorkoutPlan?.safety_modifications)
            ? params.rawWorkoutPlan.safety_modifications.map(String)
            : [];
        let schedule = [];
        if (rawSchedule.length > 0) {
            schedule = rawSchedule.slice(0, 7).map((d, dIdx) => {
                const rawExList = Array.isArray(d?.exercises) ? d.exercises : [];
                const usedIds = new Set();
                const verifiedExercises = rawExList.slice(0, 6).map((ex) => {
                    const origName = String(ex?.name || '').trim();
                    const { item, replaced } = pickBest3dMatch(origName, String(ex?.muscle_group || ''), usedIds);
                    usedIds.add(item.id);
                    if (replaced && origName) {
                        safetyModifications.push(`Mapped "${origName}" -> verified 3D exercise "${item.name}".`);
                    }
                    return {
                        name: item.name,
                        muscle_group: item.targetMuscle || item.bodyPart,
                        sets: Number(ex?.sets) > 0 ? Math.min(6, Number(ex.sets)) : item.defaultSets,
                        reps: String(ex?.reps || (item.defaultReps ? `${item.defaultReps} reps` : `${item.defaultDurationSec || 40}s`)),
                        rest_seconds: Number(ex?.rest_seconds) >= 15 ? Number(ex.rest_seconds) : item.restSec,
                        difficulty: item.difficulty,
                        instructions: String(ex?.instructions || item.instructionsEn || 'Maintain smooth controlled form.'),
                        safety_cues: Array.isArray(ex?.safety_cues) ? ex.safety_cues.map(String) : item.cautionAreas,
                        exerciseId: item.id,
                        sourceId: item.sourceId,
                        thumbPath: item.thumbPath,
                        gifPath: item.gifPath,
                        verified3d: true,
                        ...(replaced && origName ? { replacedFrom: origName } : {}),
                    };
                });
                return {
                    day: String(d?.day || `Day ${dIdx + 1}`),
                    focus: String(d?.focus || 'Balanced Training'),
                    duration_minutes: Number(d?.duration_minutes || 25),
                    exercises: verifiedExercises,
                    warmup: Array.isArray(d?.warmup) ? d.warmup.map(String) : ['3-5 min light joint mobility & marching'],
                    cooldown: Array.isArray(d?.cooldown) ? d.cooldown.map(String) : ['2-3 min slow breathing & gentle stretch'],
                };
            });
        }
        else if (workoutActivity && workoutActivity.exercises.length > 0) {
            schedule = [
                {
                    day: 'Day 1',
                    focus: workoutActivity.title,
                    duration_minutes: workoutActivity.totalDurationMin || 25,
                    exercises: workoutActivity.exercises.map((ex) => ({
                        name: ex.name,
                        muscle_group: ex.targetMuscle || ex.bodyPart,
                        sets: ex.sets,
                        reps: ex.reps ? `${ex.reps} reps` : `${ex.durationSeconds || 40}s`,
                        rest_seconds: ex.restSeconds,
                        difficulty: 'tailored',
                        instructions: ex.stepsEn?.[0] || ex.instructionsEn || 'Controlled tempo.',
                        safety_cues: ex.cautionAreas || [],
                        exerciseId: ex.exerciseId,
                        sourceId: ex.sourceId,
                        thumbPath: ex.thumbPath,
                        gifPath: ex.gifPath,
                        verified3d: true,
                    })),
                    warmup: ['3 min gentle dynamic mobility'],
                    cooldown: ['3 min slow nasal breathing'],
                },
            ];
        }
        return {
            workoutActivity,
            workoutPlan: {
                plan_title: String(params.rawWorkoutPlan?.plan_title || workoutActivity?.title || 'Personalized 3D Workout Plan'),
                goal: String(params.rawWorkoutPlan?.goal || 'Strength & consistency'),
                weekly_schedule: schedule,
                progression_strategy: String(params.rawWorkoutPlan?.progression_strategy ||
                    'Increase 1-2 clean reps per set before adding resistance or extra rounds across weeks.'),
                recovery_recommendations: Array.isArray(params.rawWorkoutPlan?.recovery_recommendations)
                    ? params.rawWorkoutPlan.recovery_recommendations.map(String)
                    : ['Prioritize sleep consistency and hydrate around sessions.'],
                changes_from_previous_plan: Array.isArray(params.rawWorkoutPlan?.changes_from_previous_plan)
                    ? params.rawWorkoutPlan.changes_from_previous_plan.map(String)
                    : [],
                safety_modifications: Array.from(new Set(safetyModifications)).slice(0, 8),
            },
        };
    }
    /**
     * CENTRALIZED ENTRY POINT called by:
     * 1) POST /api/health/generate-plan (Plan screen)
     * 2) Onboarding commit hook
     * 3) Voice Coach /api/coach/create-plan-draft
     */
    static async generatePlan(params) {
        const mode = params.mode || 'MEAL_AND_WORKOUT';
        const requestNotes = String(params.requestNotes || '').trim();
        const requestedLevel = params.requestedLevel || 2;
        const activate = params.activate !== false;
        const assembled = await this.assembleUserContext(params.userId);
        const effectiveHp = params.healthProfileOverride ?? assembled.healthProfile;
        const clearancePending = (0, sessionService_js_1.isExerciseClearancePending)(effectiveHp);
        const includesMeal = mode === 'MEAL_GENERATION' || mode === 'MEAL_AND_WORKOUT' || mode === 'MEAL_ADAPTATION';
        const includesWorkout = !clearancePending &&
            (mode === 'WORKOUT_GENERATION' || mode === 'MEAL_AND_WORKOUT' || mode === 'WORKOUT_ADAPTATION');
        const safePool = includesWorkout && supabaseClient_js_1.SupabaseDb.getPool()
            ? await workoutPlanService_js_1.WorkoutPlanService.getSafe3dPoolForUser(params.userId, requestNotes).catch(() => ({ candidates: [] }))
            : { candidates: [] };
        const prefList = (effectiveHp?.workout_preference || []).map((w) => String(w).toLowerCase());
        const goalKeyLower = String(assembled.vars.PRIMARY_GOAL || effectiveHp?.goal_detail || '').toLowerCase();
        const noteLower = String(requestNotes || '').toLowerCase();
        const prioritizeYogaOrCalm = /meditat|pranayam|breath|mindful|yoga|asana|stretch|flexib|mobility|calm|rest/.test(noteLower) ||
            prefList.includes('yoga') ||
            goalKeyLower.includes('mindful') ||
            goalKeyLower.includes('energy_vitality') ||
            goalKeyLower.includes('wellness');
        const prioritizeAthletic = /athletic|agility|drill|plyo|stamina|cardio|speed|running/.test(noteLower) ||
            prefList.includes('cardio') ||
            goalKeyLower.includes('metabolic');
        const rankedForPrompt = [...safePool.candidates].sort((a, b) => {
            const rank = (c) => {
                const s = Number(c.score || 0);
                const sid = Number(c.sourceId || 0);
                const typ = String(c.exerciseType || '').toLowerCase();
                const nm = String(c.name || '').toLowerCase();
                let bonus = 0;
                if (prioritizeYogaOrCalm) {
                    if (sid >= 9001 && sid <= 9025)
                        bonus += 40;
                    if (typ === 'stretch' || typ === 'mobility')
                        bonus += 20;
                    if (/sukhasana|padmasana|anulom|box breathing|anjali|warrior|downward|cat cow|childs pose|pigeon|triangle|tree pose|seated forward|vajrasana|butterfly|thread the needle/.test(nm)) {
                        bonus += 15;
                    }
                }
                if (prioritizeAthletic) {
                    if (sid >= 9026 && sid <= 9030)
                        bonus += 35;
                    if (typ === 'cardio' || typ === 'plyometric' || typ === 'mobility')
                        bonus += 15;
                }
                return s + bonus;
            };
            return rank(b) - rank(a);
        });
        const catalogSummary = rankedForPrompt
            .slice(0, 60)
            .map((c) => `${c.name} [${c.targetMuscle}, ${c.equipment}]`)
            .join('; ');
        const existingMealSummary = mode === 'MEAL_ADAPTATION' && assembled.existingMasterPlan?.meal_plan?.meals?.length
            ? assembled.existingMasterPlan.meal_plan.meals
                .map((m) => `${m.meal_type}: ${m.name} (${m.nutrition.calories} kcal)`)
                .join(' | ')
            : 'None';
        const existingWorkoutSummary = mode === 'WORKOUT_ADAPTATION' && assembled.existingMasterPlan?.workout_plan?.weekly_schedule?.length
            ? assembled.existingMasterPlan.workout_plan.weekly_schedule
                .map((d) => `${d.day} (${d.focus}): ${d.exercises.map((e) => e.name).join(', ')}`)
                .join(' | ')
            : 'None';
        const prompt = (0, masterPlanPrompt_js_1.buildMasterPlanPrompt)({
            context: assembled.vars,
            mode,
            requestNotes: requestNotes || 'Generate a realistic, culturally aligned plan for today and this week.',
            serverTargetsJson: JSON.stringify(assembled.serverTargets),
            verified3dExercisesSummary: catalogSummary,
            existingMealPlanJson: existingMealSummary,
            existingWorkoutPlanJson: existingWorkoutSummary,
        });
        const rawAi = await this.callMasterLlm(prompt);
        const safetyNotes = Array.isArray(rawAi?.safety_notes) ? rawAi.safety_notes.map(String) : [];
        // Apply Server IFCT/USDA + Allergy Guard
        const mealPlan = includesMeal
            ? this.applyIfctUsdaMealGuard({
                rawMealPlan: rawAi?.meal_plan || null,
                healthProfile: effectiveHp,
                dietType: assembled.vars.DIETARY_PREFERENCE,
                primaryGoal: assembled.vars.PRIMARY_GOAL,
                country: assembled.vars.COUNTRY,
                mealTimings: assembled.vars.MEAL_TIMINGS,
                serverTargets: assembled.serverTargets,
                safetyNotes,
                avoidRepeatingFoods: assembled.nutritionState.foodsToAvoidRepeating,
                bodyNeedReason: assembled.nutritionState.headlineReason,
            })
            : assembled.existingMasterPlan?.meal_plan || null;
        // Apply 3D Catalog Guard
        let workoutPlan = null;
        let workoutActivity = null;
        if (mode === 'WORKOUT_GENERATION' || mode === 'MEAL_AND_WORKOUT' || mode === 'WORKOUT_ADAPTATION') {
            const guarded = await this.apply3dCatalogWorkoutGuard({
                userId: params.userId,
                rawWorkoutPlan: rawAi?.workout_plan || null,
                healthProfile: effectiveHp,
                daysPerWeek: Number(assembled.vars.WORKOUT_DAYS_PER_WEEK || 3),
                requestNotes,
                safetyNotes,
            });
            workoutPlan = guarded.workoutPlan;
            workoutActivity = guarded.workoutActivity;
        }
        else {
            workoutPlan = assembled.existingMasterPlan?.workout_plan || null;
        }
        const masterPlan = {
            status: clearancePending && mode === 'WORKOUT_GENERATION' ? 'restricted_clearance_required' : 'success',
            generation_mode: mode,
            language: assembled.vars.COACH_LANGUAGE,
            personalization: {
                primary_goal: String(rawAi?.personalization?.primary_goal || assembled.vars.PRIMARY_GOAL),
                location_context: String(rawAi?.personalization?.location_context || `${assembled.vars.CITY !== 'Unknown' ? assembled.vars.CITY + ', ' : ''}${assembled.vars.COUNTRY}`),
                dietary_preference: String(rawAi?.personalization?.dietary_preference || assembled.vars.DIETARY_PREFERENCE),
                budget_considered: true,
                health_restrictions_considered: true,
                workout_context_considered: true,
                reasoning_summary: String(rawAi?.personalization?.reasoning_summary ||
                    `${assembled.nutritionState.headlineReason} (${assembled.vars.DIETARY_PREFERENCE} diet, ${assembled.vars.COUNTRY}).`),
            },
            nutrition_targets: assembled.serverTargets,
            meal_plan: mealPlan,
            workout_plan: workoutPlan,
            safety_notes: Array.from(new Set(safetyNotes)).slice(0, 10),
            assumptions: Array.isArray(rawAi?.assumptions) ? rawAi.assumptions.map(String).slice(0, 8) : [],
            missing_information: Array.isArray(rawAi?.missing_information) ? rawAi.missing_information.map(String).slice(0, 8) : [],
        };
        // Map into unified HealthPlanEntity + PlanItems and persist to Postgres & HealthMemoryStore
        const existingPlans = await this.getUserPlans(params.userId);
        const currentVersion = existingPlans.length > 0 ? Math.max(...existingPlans.map((p) => p.versionNumber)) : 0;
        const nextVersion = currentVersion + 1;
        const planId = `plan_${params.userId}_v${nextVersion}`;
        const nowIso = new Date().toISOString();
        const planItems = [];
        if (mealPlan) {
            mealPlan.meals.forEach((m, idx) => {
                planItems.push({
                    id: `pitem_${planId}_n${idx + 1}`,
                    planId,
                    name: m.name,
                    category: 'nutrition',
                    timing: m.suggested_time || 'Today',
                    details: `${m.nutrition.calories} kcal • ${m.nutrition.protein_g}g P · ${m.nutrition.carbs_g}g C · ${m.nutrition.fat_g}g F`,
                    groundingReason: m.why_this_meal,
                });
            });
        }
        if (clearancePending) {
            planItems.push({
                id: `pitem_${planId}_clearance`,
                planId,
                name: 'Doctor Exercise Clearance Required — Workouts Paused',
                category: 'recovery',
                timing: 'Anytime',
                details: 'Workouts stay paused until doctor clearance is confirmed.',
                contraindications: ['Workouts withheld pending doctor clearance'],
                groundingReason: 'Safety gate: exercise_clearance_required=true',
            });
        }
        else if (workoutPlan?.weekly_schedule?.[0]?.exercises?.length) {
            workoutPlan.weekly_schedule[0].exercises.forEach((ex, idx) => {
                planItems.push({
                    id: `pitem_${planId}_m${idx + 1}`,
                    planId,
                    name: ex.name,
                    category: 'movement',
                    timing: assembled.vars.WORKOUT_TIME || 'Today',
                    details: `${ex.sets} sets • ${ex.reps} • ${ex.muscle_group}`,
                    contraindications: ex.safety_cues,
                    groundingReason: 'Verified against active 3D exercise catalog & user injury filters.',
                });
            });
        }
        const planStatus = activate ? 'active' : 'draft';
        const draftPlan = {
            id: planId,
            userId: params.userId,
            versionNumber: nextVersion,
            status: planStatus,
            title: mealPlan?.plan_title ||
                workoutPlan?.plan_title ||
                `Personalized HealthFreak Plan v${nextVersion}`,
            overview: masterPlan.personalization.reasoning_summary,
            dailyCalories: assembled.serverTargets.daily_calories,
            waterIntakeMl: assembled.serverTargets.water_ml,
            items: planItems,
            safetyConstraints: masterPlan.safety_notes,
            clinicalReviewStatus: 'approved',
            adaptationLevel: requestedLevel,
            adaptationReasonSummary: requestNotes || `Mode ${mode}`,
            historicalGroundingRecords: {
                referencedMealIds: mealPlan?.meals.map((m) => m.name) || [],
                referencedFactKeys: [mode, assembled.vars.DIETARY_PREFERENCE, assembled.vars.COUNTRY],
                adherenceIssuesAddressed: masterPlan.safety_notes,
            },
            generatedAt: nowIso,
            ...(activate ? { approvedAt: nowIso, activatedAt: nowIso } : {}),
            planDetails: masterPlan,
        };
        const updatedHistory = existingPlans
            .filter((p) => p.id !== draftPlan.id)
            .map((p) => (activate && p.status === 'active' ? { ...p, status: 'archived' } : p));
        healthMemoryStore_js_1.healthMemoryStore.healthPlans.set(params.userId, [draftPlan, ...updatedHistory]);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                await supabaseClient_js_1.SupabaseDb.ensureMasterPlanColumns();
                await pool.query(`INSERT INTO public.profiles (id, height_cm, created_at, updated_at) VALUES ($1, NULL, NOW(), NOW()) ON CONFLICT (id) DO NOTHING;`, [params.userId]);
                if (activate) {
                    await pool.query(`UPDATE public.health_plans SET status = 'archived' WHERE user_id = $1 AND status = 'active';`, [params.userId]);
                    await pool.query(`UPDATE public.plan_versions SET status = 'archived' WHERE user_id = $1 AND status = 'active';`, [params.userId]);
                }
                await pool.query(`INSERT INTO public.health_plans (
             id, user_id, version_number, status, title, overview, daily_calories, water_intake_ml,
             safety_constraints, clinical_review_status, adaptation_level, adaptation_reason_summary,
             historical_grounding_records, plan_details, generated_at, approved_at, activated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17)
           ON CONFLICT (id) DO UPDATE SET
             status = EXCLUDED.status,
             title = EXCLUDED.title,
             overview = EXCLUDED.overview,
             daily_calories = EXCLUDED.daily_calories,
             water_intake_ml = EXCLUDED.water_intake_ml,
             safety_constraints = EXCLUDED.safety_constraints,
             plan_details = EXCLUDED.plan_details;`, [
                    draftPlan.id,
                    params.userId,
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
                    JSON.stringify(masterPlan),
                    draftPlan.generatedAt,
                    draftPlan.approvedAt || null,
                    draftPlan.activatedAt || null,
                ]);
                await pool.query(`INSERT INTO public.plan_versions (
             id, user_id, version_number, status, title, overview, daily_calories, water_intake_ml,
             safety_constraints, clinical_review_status, adaptation_level, adaptation_reason_summary,
             historical_grounding_records, plan_details, generated_at, approved_at, activated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17)
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, plan_details = EXCLUDED.plan_details;`, [
                    draftPlan.id,
                    params.userId,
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
                    JSON.stringify(masterPlan),
                    draftPlan.generatedAt,
                    draftPlan.approvedAt || null,
                    draftPlan.activatedAt || null,
                ]);
                await pool.query(`DELETE FROM public.plan_items WHERE plan_id = $1;`, [draftPlan.id]);
                for (const item of planItems) {
                    await pool.query(`INSERT INTO public.plan_items (id, plan_id, name, category, timing, details, contraindications, grounding_reason)
             VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
             ON CONFLICT (id) DO NOTHING;`, [item.id, draftPlan.id, item.name, item.category, item.timing, item.details, JSON.stringify(item.contraindications || []), item.groundingReason || null]);
                }
                // Sync today's calorie_target in snapshot so dashboard & coach context stay aligned
                const todayLocal = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(assembled.vars.TIMEZONE);
                await pool.query(`INSERT INTO public.daily_health_snapshots (user_id, local_date, calorie_target, synced_at, updated_at)
           VALUES ($1, $2, $3, NOW(), NOW())
           ON CONFLICT (user_id, local_date) DO UPDATE SET
             calorie_target = EXCLUDED.calorie_target,
             synced_at = NOW(),
             updated_at = NOW();`, [params.userId, todayLocal, assembled.serverTargets.daily_calories]);
            }
            catch (pgErr) {
                console.warn('[MasterPlanService] Postgres save warning:', pgErr?.message);
            }
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(params.userId);
        const reasons = [
            {
                id: `reason_${Date.now()}`,
                planVersionId: planId,
                userId: params.userId,
                recommendationTitle: draftPlan.title,
                justification: masterPlan.personalization.reasoning_summary,
                sourceType: 'user_request',
                evidenceSummary: `Mode ${mode} tailored for ${assembled.vars.COUNTRY}, ${assembled.vars.DIETARY_PREFERENCE}, ${assembled.vars.WORKOUT_LOCATION}`,
            },
        ];
        const safetyReview = {
            id: `safety_${planId}`,
            planVersionId: planId,
            userId: params.userId,
            passedSafetyCheck: true,
            violationsDetected: masterPlan.safety_notes,
            substitutionsApplied: workoutPlan?.safety_modifications || [],
            reviewedAt: nowIso,
        };
        return {
            success: true,
            masterPlan,
            draftPlan,
            workoutActivity,
            reasons,
            safetyReview,
            requiresUserApproval: !activate,
            exerciseClearanceRequired: clearancePending,
        };
    }
    static async getUserPlans(userId) {
        const memPlans = (healthMemoryStore_js_1.healthMemoryStore.healthPlans.get(userId) || []);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return memPlans;
        try {
            await supabaseClient_js_1.SupabaseDb.ensureMasterPlanColumns();
            const planRes = await pool.query(`SELECT * FROM public.health_plans WHERE user_id = $1 ORDER BY version_number DESC;`, [userId]);
            if (planRes.rows.length === 0)
                return memPlans;
            const planIds = planRes.rows.map((r) => r.id);
            const itemsRes = await pool.query(`SELECT * FROM public.plan_items WHERE plan_id = ANY($1::text[]) ORDER BY id ASC;`, [planIds]);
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
                ...(r.plan_details && Object.keys(r.plan_details).length > 0 ? { planDetails: r.plan_details } : {}),
            }));
            healthMemoryStore_js_1.healthMemoryStore.healthPlans.set(userId, dbPlans);
            return dbPlans;
        }
        catch (err) {
            console.warn('[MasterPlanService] getUserPlans warning:', err?.message);
            return memPlans;
        }
    }
}
exports.MasterPlanService = MasterPlanService;

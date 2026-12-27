"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NutritionStateService = void 0;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
const STAPLE_DETECTORS = [
    { label: 'Dal / Lentil curry (Daal)', banToken: 'dal', pattern: /\b(dal|daal|tadka|toor|arhar|masoor|urad)\b/i },
    { label: 'White Rice / Chawal / Khichdi', banToken: 'rice', pattern: /\b(rice|chawal|jeera rice|basmati|khichdi|pulao|biryani)\b/i },
    { label: 'Roti / Chapati / Wheat flatbread', banToken: 'roti', pattern: /\b(roti|chapati|phulka|fulka|paratha)\b/i },
    { label: 'Paneer dishes', banToken: 'paneer', pattern: /\b(paneer|cottage cheese)\b/i },
    { label: 'Poha / Flattened rice', banToken: 'poha', pattern: /\b(poha)\b/i },
    { label: 'Oats / Dalia porridge', banToken: 'oats', pattern: /\b(oats|oatmeal|dalia)\b/i },
    { label: 'Curd / Yogurt / Dahi', banToken: 'curd', pattern: /\b(curd|dahi|yogurt)\b/i },
    { label: 'Eggs / Omelette', banToken: 'egg', pattern: /\b(egg|eggs|omelette|omlette|anda|bhurji)\b/i },
    { label: 'Chicken dishes', banToken: 'chicken', pattern: /\b(chicken)\b/i },
    { label: 'Idli / Dosa / Upma', banToken: 'idli_dosa', pattern: /\b(idli|dosa|upma|uttapam)\b/i },
    { label: 'Chole / Rajma curry', banToken: 'chole_rajma', pattern: /\b(chole|rajma|chickpea curry)\b/i },
];
class NutritionStateService {
    /**
     * Computes what the user is eating too much of, what is already in their body today/recently,
     * and what their body needs right now with explicit nutritional & recovery reasons.
     */
    static async analyzeUserNutritionState(params) {
        const tz = params.timezone || 'Asia/Kolkata';
        const todayLocal = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let recentMeals = [];
        let todaySnapshot = null;
        let latestSleepHours = null;
        let recentWorkoutRows = [];
        let recentActivityRows = [];
        if (pool) {
            const [dbMeals, snapRes, sleepRes, wkRes, actRes] = await Promise.all([
                supabaseClient_js_1.SupabaseDb.getMealsByUser(params.userId, undefined, 14).catch(() => []),
                pool
                    .query(`SELECT * FROM public.daily_health_snapshots WHERE user_id = $1 AND local_date = $2 LIMIT 1;`, [params.userId, todayLocal])
                    .catch(() => ({ rows: [] })),
                pool
                    .query(`SELECT duration_hours, local_date FROM public.sleep_logs WHERE user_id = $1 ORDER BY wake_time DESC LIMIT 1;`, [params.userId])
                    .catch(() => ({ rows: [] })),
                pool
                    .query(`SELECT focus_keys, trained_muscles, intensity_target, created_at
             FROM public.workout_generation_history
             WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '10 days'
             ORDER BY created_at DESC LIMIT 8;`, [params.userId])
                    .catch(() => ({ rows: [] })),
                pool
                    .query(`SELECT activity_type, duration_minutes, intensity, local_date
             FROM public.activity_logs
             WHERE user_id = $1 AND local_date >= (CURRENT_DATE - INTERVAL '7 days')::date
             ORDER BY local_date DESC LIMIT 12;`, [params.userId])
                    .catch(() => ({ rows: [] })),
            ]);
            recentMeals = dbMeals;
            todaySnapshot = snapRes.rows[0] || null;
            recentWorkoutRows = wkRes.rows || [];
            recentActivityRows = actRes.rows || [];
            if (sleepRes.rows[0]?.duration_hours !== undefined && sleepRes.rows[0]?.duration_hours !== null) {
                latestSleepHours = Number(sleepRes.rows[0].duration_hours);
            }
        }
        // Fallback to in-memory store if DB had no rows (e.g., offline / unit tests)
        if (recentMeals.length === 0) {
            const memMeals = healthMemoryStore_js_1.healthMemoryStore.getThirtyDayMeals(params.userId, tz);
            recentMeals = memMeals.map((m) => ({
                id: m.id,
                mealName: m.mealDescription || m.mealCategory || 'Meal',
                consumptionDate: m.consumptionDate,
                totalNutrition: {
                    calories: m.totalNutrients.calories,
                    proteinGrams: m.totalNutrients.protein,
                    carbsGrams: m.totalNutrients.carbohydrates,
                    fatGrams: m.totalNutrients.totalFat,
                    fiberGrams: m.totalNutrients.dietaryFiber,
                },
                foods: (m.items || []).map((it) => ({ name: it.standardFoodName })),
            }));
        }
        const todayMeals = recentMeals.filter((m) => String(m.consumptionDate || '').slice(0, 10) === todayLocal);
        const todayMealsCal = todayMeals.reduce((s, m) => s + Number(m.totalNutrition?.calories || 0), 0);
        const todayMealsProt = todayMeals.reduce((s, m) => s + Number(m.totalNutrition?.proteinGrams || 0), 0);
        const todayMealsCarbs = todayMeals.reduce((s, m) => s + Number(m.totalNutrition?.carbsGrams || 0), 0);
        const todayMealsFat = todayMeals.reduce((s, m) => s + Number(m.totalNutrition?.fatGrams || 0), 0);
        const todayMealsFiber = todayMeals.reduce((s, m) => s + Number(m.totalNutrition?.fiberGrams || 0), 0);
        const todayCal = Math.max(Math.round(todayMealsCal), Math.round(Number(todaySnapshot?.calories_in || 0)));
        const todayProt = Math.round(Math.max(todayMealsProt, Number(todaySnapshot?.protein_g || 0)));
        const todayCarbs = Math.round(Math.max(todayMealsCarbs, Number(todaySnapshot?.carbs_g || 0)));
        const todayFat = Math.round(Math.max(todayMealsFat, Number(todaySnapshot?.fat_g || 0)));
        const todayFiber = Math.round(Math.max(todayMealsFiber, Number(todaySnapshot?.fiber_g || 0)));
        const todayWaterMl = Math.round(Number(todaySnapshot?.water_ml || 0));
        const todaySteps = Math.round(Number(todaySnapshot?.steps || 0));
        const workoutsDone = Math.round(Number(todaySnapshot?.workouts_done || 0));
        const mealsLoggedToday = todayMeals.map((m) => String(m.mealName || 'Logged meal')).filter(Boolean);
        // Group 14-day meals per local_date
        const byDate = new Map();
        const dishFreq = new Map();
        const stapleFreq = new Map();
        for (const m of recentMeals) {
            const d = String(m.consumptionDate || '').slice(0, 10) || todayLocal;
            const cur = byDate.get(d) || { cal: 0, p: 0, c: 0, f: 0, fib: 0 };
            cur.cal += Number(m.totalNutrition?.calories || 0);
            cur.p += Number(m.totalNutrition?.proteinGrams || 0);
            cur.c += Number(m.totalNutrition?.carbsGrams || 0);
            cur.f += Number(m.totalNutrition?.fatGrams || 0);
            cur.fib += Number(m.totalNutrition?.fiberGrams || 0);
            byDate.set(d, cur);
            const textParts = [
                String(m.mealName || ''),
                ...(Array.isArray(m.foods) ? m.foods.map((f) => String(f?.name || '')) : []),
            ];
            const normDish = String(m.mealName || '').trim();
            if (normDish && !/^logged meal$/i.test(normDish)) {
                dishFreq.set(normDish, (dishFreq.get(normDish) || 0) + 1);
            }
            const combinedMealText = textParts.join(' ');
            const matchedInThisMeal = new Set();
            for (const det of STAPLE_DETECTORS) {
                if (det.pattern.test(combinedMealText) && !matchedInThisMeal.has(det.banToken)) {
                    matchedInThisMeal.add(det.banToken);
                    const prev = stapleFreq.get(det.banToken) || { label: det.label, banToken: det.banToken, count: 0 };
                    prev.count += 1;
                    stapleFreq.set(det.banToken, prev);
                }
            }
        }
        const daysWithMeals = byDate.size;
        const dayDiv = Math.max(1, daysWithMeals);
        let sumCal = 0;
        let sumP = 0;
        let sumC = 0;
        let sumF = 0;
        let sumFib = 0;
        for (const d of byDate.values()) {
            sumCal += d.cal;
            sumP += d.p;
            sumC += d.c;
            sumF += d.f;
            sumFib += d.fib;
        }
        const avgDailyCalories = daysWithMeals > 0 ? Math.round(sumCal / dayDiv) : 0;
        const avgDailyProteinG = daysWithMeals > 0 ? Math.round((sumP / dayDiv) * 10) / 10 : 0;
        const avgDailyCarbsG = daysWithMeals > 0 ? Math.round((sumC / dayDiv) * 10) / 10 : 0;
        const avgDailyFatG = daysWithMeals > 0 ? Math.round((sumF / dayDiv) * 10) / 10 : 0;
        const avgDailyFiberG = daysWithMeals > 0 ? Math.round((sumFib / dayDiv) * 10) / 10 : 0;
        const avgMacroKcal = Math.max(1, avgDailyProteinG * 4 + avgDailyCarbsG * 4 + avgDailyFatG * 9);
        const carbCaloriePct = daysWithMeals > 0 ? Math.round(((avgDailyCarbsG * 4) / avgMacroKcal) * 100) : 0;
        const proteinCaloriePct = daysWithMeals > 0 ? Math.round(((avgDailyProteinG * 4) / avgMacroKcal) * 100) : 0;
        const fatCaloriePct = daysWithMeals > 0 ? Math.max(0, 100 - carbCaloriePct - proteinCaloriePct) : 0;
        const eatingTooMuch = [];
        const foodsToAvoidRepeating = [];
        const sortedStaples = Array.from(stapleFreq.values()).sort((a, b) => b.count - a.count);
        for (const st of sortedStaples) {
            if (st.count >= 2) {
                eatingTooMuch.push(`${st.label} (${st.count} meals in last 14 days)`);
                foodsToAvoidRepeating.push(st.banToken);
            }
        }
        // Also include today's exact meal dishes so Coach doesn't echo back today's lunch as dinner/next plan
        for (const tm of mealsLoggedToday) {
            foodsToAvoidRepeating.push(tm.toLowerCase());
        }
        // Always avoid defaulting back to generic "dal chawal" unless user specifically craves it
        if (sortedStaples.some((s) => (s.banToken === 'dal' || s.banToken === 'rice') && s.count >= 1)) {
            if (!foodsToAvoidRepeating.includes('dal'))
                foodsToAvoidRepeating.push('dal');
            if (!foodsToAvoidRepeating.includes('rice'))
                foodsToAvoidRepeating.push('rice');
            if (!foodsToAvoidRepeating.includes('khichdi'))
                foodsToAvoidRepeating.push('khichdi');
        }
        const sortedDishes = Array.from(dishFreq.entries())
            .filter(([, cnt]) => cnt >= 2)
            .sort((a, b) => b[1] - a[1]);
        for (const [dName, cnt] of sortedDishes.slice(0, 4)) {
            eatingTooMuch.push(`Repeated dish "${dName}" (${cnt}x recently)`);
        }
        if (daysWithMeals > 0 && carbCaloriePct >= 56) {
            eatingTooMuch.push(`Heavy refined/starchy carbohydrates (${carbCaloriePct}% of recent calories)`);
        }
        if (daysWithMeals > 0 && fatCaloriePct >= 34) {
            eatingTooMuch.push(`Elevated dietary fats/oils (${fatCaloriePct}% of recent calories)`);
        }
        const remainingCalories = Math.max(0, Math.round(params.serverTargets.daily_calories - todayCal));
        const remainingProteinG = Math.max(0, Math.round(params.serverTargets.protein_g - todayProt));
        const remainingCarbsG = Math.max(0, Math.round(params.serverTargets.carbs_g - todayCarbs));
        const remainingFatG = Math.max(0, Math.round(params.serverTargets.fat_g - todayFat));
        const remainingFiberG = Math.max(0, Math.round(params.serverTargets.fiber_g - todayFiber));
        const remainingWaterMl = Math.max(0, Math.round(params.serverTargets.water_ml - todayWaterMl));
        const bodyAlreadyHasParts = [];
        if (todayCal > 0) {
            bodyAlreadyHasParts.push(`Today logged (${mealsLoggedToday.length ? mealsLoggedToday.join(', ') : 'intake'}): ${todayCal} kcal (${todayProt}g P, ${todayCarbs}g C, ${todayFat}g F, ${todayFiber}g fiber)`);
        }
        else {
            bodyAlreadyHasParts.push('No meals logged yet today');
        }
        if (todayWaterMl > 0) {
            bodyAlreadyHasParts.push(`${todayWaterMl} ml water consumed today`);
        }
        if (daysWithMeals > 0) {
            bodyAlreadyHasParts.push(`14-day baseline (${daysWithMeals} logged days): ~${avgDailyCalories} kcal/day (${carbCaloriePct}% carbs, ${proteinCaloriePct}% protein, ${fatCaloriePct}% fat, ~${avgDailyFiberG}g fiber)`);
        }
        const bodyAlreadyHasSummary = bodyAlreadyHasParts.join(' | ');
        const bodyNeedsNow = [];
        const proteinRatioToday = params.serverTargets.protein_g > 0 ? todayProt / params.serverTargets.protein_g : 1;
        const proteinRatioAvg = params.serverTargets.protein_g > 0 ? avgDailyProteinG / params.serverTargets.protein_g : 1;
        if (remainingProteinG >= 25 || (daysWithMeals > 0 && proteinRatioAvg < 0.78)) {
            const reason = todayCal > 0
                ? `You already consumed ${todayProt}g protein (${todayCarbs}g carbs) today — your body still needs ${remainingProteinG}g protein for muscle repair, satiety, and steady metabolism without loading extra starch.`
                : `Recent diet averages only ${avgDailyProteinG || 0}g protein/day vs ${params.serverTargets.protein_g}g target (${carbCaloriePct || 55}% calories coming from carbs) — body urgently needs bioavailable protein instead of another carb-heavy dal/rice plate.`;
            bodyNeedsNow.push({ focus: 'Protein Density Boost', priority: 'high', reason });
        }
        const fiberShortToday = todayCal > 0 && remainingFiberG >= 10;
        const fiberShortAvg = daysWithMeals > 0 && avgDailyFiberG < Math.max(18, params.serverTargets.fiber_g * 0.7);
        if (fiberShortToday || fiberShortAvg || daysWithMeals === 0) {
            bodyNeedsNow.push({
                focus: 'Micronutrients, Greens & Soluble Fiber',
                priority: fiberShortToday || fiberShortAvg ? 'high' : 'medium',
                reason: fiberShortAvg
                    ? `Average fiber is low (~${avgDailyFiberG}g/day vs ${params.serverTargets.fiber_g}g target) — fresh greens, sprouts, cruciferous veggies, and seeds are needed for gut digestion, vitamin C/iron absorption, and glucose control.`
                    : 'Colorful vegetables, probiotics/curd or fermented foods, and seeds fill micronutrient gaps left by plain grain-lentil staples.',
            });
        }
        const carbsAlreadyHighToday = todayCarbs >= params.serverTargets.carbs_g * 0.7 || (daysWithMeals > 0 && carbCaloriePct >= 56);
        if (carbsAlreadyHighToday) {
            bodyNeedsNow.push({
                focus: 'Lower-Starch Carb Swap',
                priority: 'high',
                reason: `Carbohydrate load is already high (${todayCarbs}g today / ${carbCaloriePct}% recently) — shift to lower-glycemic protein + veggies instead of rice, chawal, or heavy wheat rotis.`,
            });
        }
        if (todayFat >= params.serverTargets.fat_g * 0.75 || (daysWithMeals > 0 && fatCaloriePct >= 34)) {
            bodyNeedsNow.push({
                focus: 'Light Cooking Oils & Grill/Steam Prep',
                priority: 'medium',
                reason: `Fat intake is already near limit (${todayFat}g today) — keep meals roasted, steamed, grilled, or lightly sautéed so total calories stay aligned.`,
            });
        }
        if (remainingWaterMl >= 1200 || (latestSleepHours !== null && latestSleepHours < 6.5) || workoutsDone > 0) {
            const recoveryReasons = [];
            if (remainingWaterMl >= 1200)
                recoveryReasons.push(`${remainingWaterMl} ml hydration still pending today`);
            if (latestSleepHours !== null && latestSleepHours < 6.5)
                recoveryReasons.push(`last sleep was short (${latestSleepHours}h) — light magnesium/tryptophan-rich foods aid overnight recovery`);
            if (workoutsDone > 0)
                recoveryReasons.push(`${workoutsDone} workout session(s) done today — post-session protein + electrolytes needed for recovery`);
            bodyNeedsNow.push({
                focus: 'Hydration & Recovery Fuel',
                priority: 'medium',
                reason: recoveryReasons.join('; ') + '.',
            });
        }
        if (bodyNeedsNow.length === 0) {
            bodyNeedsNow.push({
                focus: 'Balanced Variety & Clean Macros',
                priority: 'medium',
                reason: `Balanced protein (~${params.serverTargets.protein_g}g target) across diverse regional dishes avoids taste fatigue and improves micronutrient coverage.`,
            });
        }
        if (workoutsDone > 0 || recentWorkoutRows.length > 0 || recentActivityRows.length > 0) {
            // Synthesize muscle workload & recovery needs from recent workouts
        }
        const trainedMuscleCounts = new Map();
        for (const w of recentWorkoutRows) {
            const list = [...(Array.isArray(w.trained_muscles) ? w.trained_muscles : []), ...(Array.isArray(w.focus_keys) ? w.focus_keys : [])];
            for (const m of list) {
                const clean = String(m || '').toLowerCase().trim();
                if (clean)
                    trainedMuscleCounts.set(clean, (trainedMuscleCounts.get(clean) || 0) + 1);
            }
        }
        const trainedMusclesLast7Days = Array.from(trainedMuscleCounts.keys()).slice(0, 6);
        const coreMovementGroups = ['chest', 'back', 'shoulders', 'upper legs', 'waist', 'full body'];
        const undertrainedFocus = coreMovementGroups.find((g) => !trainedMuscleCounts.has(g)) || 'core stability & mobility';
        const recentWorkoutsCount = Math.max(workoutsDone, recentWorkoutRows.length, recentActivityRows.length);
        const recoveryNeedSummary = trainedMusclesLast7Days.length > 0
            ? `Recently trained ${trainedMusclesLast7Days.slice(0, 3).join(', ')} (${recentWorkoutsCount} recent sessions) — muscles need bioavailable amino acids + anti-inflammatory greens while rotating toward ${undertrainedFocus}.`
            : 'Low recent structured training volume logged — pair balanced protein intake with progressive compound movement.';
        if (trainedMusclesLast7Days.length > 0 && remainingProteinG >= 15) {
            bodyNeedsNow.push({
                focus: 'Post-Training Muscle Recovery',
                priority: 'high',
                reason: recoveryNeedSummary,
            });
        }
        const eatingTooMuchSummary = eatingTooMuch.length > 0
            ? eatingTooMuch.join('; ')
            : 'No single food excessively repeated yet — maintain broad ingredient rotation and avoid defaulting to plain dal-chawal.';
        const bodyNeedsSummary = bodyNeedsNow
            .map((b, i) => `${i + 1}. ${b.focus}: ${b.reason}`)
            .join(' | ');
        const topNeed = bodyNeedsNow[0];
        const headlineReason = topNeed
            ? `${topNeed.focus}: ${topNeed.reason}`
            : 'Balanced micronutrient-rich variety tailored to your remaining daily targets.';
        return {
            todayLocalDate: todayLocal,
            today: {
                calories: todayCal,
                proteinG: todayProt,
                carbsG: todayCarbs,
                fatG: todayFat,
                fiberG: todayFiber,
                waterMl: todayWaterMl,
                steps: todaySteps,
                workoutsDone,
                sleepHours: latestSleepHours,
                mealsLoggedToday,
            },
            remainingToday: {
                calories: remainingCalories,
                proteinG: remainingProteinG,
                carbsG: remainingCarbsG,
                fatG: remainingFatG,
                fiberG: remainingFiberG,
                waterMl: remainingWaterMl,
            },
            recentWindow: {
                daysEvaluated: 14,
                daysWithMeals,
                totalMealsLogged: recentMeals.length,
                avgDailyCalories,
                avgDailyProteinG,
                avgDailyCarbsG,
                avgDailyFatG,
                avgDailyFiberG,
                carbCaloriePct,
                proteinCaloriePct,
                fatCaloriePct,
            },
            recentTraining: {
                recentWorkoutsCount,
                trainedMusclesLast7Days,
                undertrainedFocus,
                recoveryNeedSummary,
            },
            eatingTooMuch,
            foodsToAvoidRepeating: Array.from(new Set(foodsToAvoidRepeating)),
            bodyAlreadyHasSummary,
            eatingTooMuchSummary,
            bodyNeedsNow,
            bodyNeedsSummary,
            headlineReason,
        };
    }
}
exports.NutritionStateService = NutritionStateService;

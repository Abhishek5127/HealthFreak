"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoachActionService = void 0;
const genai_1 = require("@google/genai");
const index_js_1 = require("../config/index.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const bulkSyncService_js_1 = require("./bulkSyncService.js");
const coachContextService_js_1 = require("./coachContextService.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const mealStore_js_1 = require("../db/mealStore.js");
const masterPlanService_js_1 = require("../plans/masterPlanService.js");
const mealRecommendationService_js_1 = require("../nutrition/mealRecommendationService.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
const routinePlanStoreService_js_1 = require("./routinePlanStoreService.js");
const pendingDietSwitches = new Map();
const pendingMicrobiomeSwaps = new Map();
const MICROBIOME_ALTERNATIVES = [
    {
        pattern: /\bwalnut|akhrot\b/i,
        defaultSwap: 'Soaked Almonds + Chia',
        nutAllergySwap: 'Flaxseeds + Pumpkin Seeds',
        reason: 'Gives plant omega-3 (ALA) + polyphenols without walnuts.',
    },
    {
        pattern: /\bchia|flax|alsi\b/i,
        defaultSwap: 'Roasted Pumpkin + Sunflower Seeds',
        nutAllergySwap: 'Roasted Pumpkin + Sunflower Seeds',
        reason: 'Delivers prebiotic fiber, magnesium, and lignin diversity cleanly.',
    },
    {
        pattern: /\bcurd|dahi|yogurt|kefir|kanji\b/i,
        defaultSwap: 'Home Beet Kanji / Sauerkraut',
        nutAllergySwap: 'Home Beet Kanji / Sauerkraut',
        reason: 'Provides dairy-free live Lactobacillus probiotics for gut flora.',
    },
    {
        pattern: /\bkiwi\b/i,
        defaultSwap: 'Ripe Papaya + Soaked Prunes',
        nutAllergySwap: 'Ripe Papaya + Soaked Prunes',
        reason: 'Contains digestive enzymes and soluble motility fiber like kiwi.',
    },
    {
        pattern: /\bberr(?:y|ies)|blueberry|strawberry\b/i,
        defaultSwap: 'Fresh Pomegranate Arils + Jamun',
        nutAllergySwap: 'Fresh Pomegranate Arils + Jamun',
        reason: 'Rich in anthocyanins & urolithin-A polyphenol precursors for microbes.',
    },
];
function extractDateHintFromText(message) {
    const m = String(message || '').trim();
    const explicit = m.match(/\b(\d{4}-\d{2}-\d{2}|\d{1,2}\s*(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?:\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?)\b/i);
    if (explicit) {
        return { hint: explicit[1], preferPast: false };
    }
    // Handle "tomorrow's not today's" / "for tomorrow instead of today" corrections accurately
    const notTodayToTomorrow = /\bnot\s+today(?:'?s|’s)?\b/i.test(m) && /\b(tomorrow|tmrw|tommorow|tomorow)(?:'?s|’s)?\b/i.test(m);
    if (notTodayToTomorrow) {
        return { hint: 'tomorrow', preferPast: false };
    }
    const preferPast = /\b(yesterday|last\s+night|ago|ate|had|logged|walked|ran|slept|forgot)\b/i.test(m);
    const kw = m.match(/\b(tomorrow|tmrw|tommorow|tomorow|yesterday|today|aaj|kal|parso|(?:last|next)?\s*(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))(?:'?s|’s)?\b/i);
    return {
        hint: kw ? kw[1] : '',
        preferPast,
    };
}
function parseJsonCommandSafe(raw) {
    if (!raw || !raw.trim())
        return null;
    try {
        const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
        const cleaned = (fenced ? fenced[1] : raw).trim();
        const s = cleaned.indexOf('{');
        const e = cleaned.lastIndexOf('}');
        if (s === -1 || e <= s)
            return null;
        return JSON.parse(cleaned.slice(s, e + 1));
    }
    catch {
        return null;
    }
}
function extractProfileChangesFromText(lowerMsg) {
    let dietType;
    if (/\b(?:non[- ]?veg(?:etarian|iterian|eterian)?)\b/i.test(lowerMsg) &&
        /\b(profile|change|switch|update|convert|make\s+(?:me|my|it)|i\s+am|i'm|am)\b/i.test(lowerMsg)) {
        dietType = 'non_vegetarian';
    }
    else if (/\beggetarian\b/i.test(lowerMsg) && /\b(profile|change|switch|update|make\s+(?:me|my|it)|i\s+am|am)\b/i.test(lowerMsg)) {
        dietType = 'eggetarian';
    }
    else if (/\bvegan\b/i.test(lowerMsg) && /\b(profile|change|switch|update|make\s+(?:me|my|it)|i\s+am|am)\b/i.test(lowerMsg)) {
        dietType = 'vegan';
    }
    else if (/\bvegetarian\b/i.test(lowerMsg) && !/non[- ]?veg/i.test(lowerMsg) &&
        /\b(profile|change|switch|update|make\s+(?:me|my|it)|i\s+am|am)\b/i.test(lowerMsg)) {
        dietType = 'vegetarian';
    }
    const removeList = [];
    if (/\b(?:not|no\s+longer|don'?t\s+have|remove|clear|cured\s+of|over)\b.{0,28}\b(lactose|dairy|milk|gluten|peanut|peanuts|nut|nuts|soy|egg|eggs|shellfish|seafood|wheat)\b/i.test(lowerMsg) ||
        /\b(lactose|dairy|milk|gluten|peanut|nut)\b.{0,20}\b(intoleran\w*|allerg\w*)\s+(?:anymore|removed|gone|no\s+more)\b/i.test(lowerMsg)) {
        const tokens = lowerMsg.match(/\b(lactose|dairy|milk|gluten|peanut|peanuts|nut|nuts|soy|egg|eggs|shellfish|seafood|wheat)\b/gi) || [];
        for (const t of tokens) {
            if (!removeList.includes(t.toLowerCase()))
                removeList.push(t.toLowerCase());
        }
    }
    const clearAllergies = /\b(?:remove|clear|no|not)\b.{0,18}\b(?:all\s+)?allerg(?:y|ies)\b.{0,12}\b(?:anymore|now)?\b/i.test(lowerMsg) && removeList.length === 0;
    const clearIntolerances = /\b(?:remove|clear|no|not)\b.{0,18}\b(?:all\s+)?intoleran(?:ce|ces)\b.{0,12}\b(?:anymore|now)?\b/i.test(lowerMsg) && removeList.length === 0;
    return {
        dietType,
        removeAllergiesOrIntolerances: removeList,
        addAllergiesOrIntolerances: [],
        clearAllergies,
        clearIntolerances,
    };
}
function mapRecMealsToRoutine(meals, forcedSlot) {
    return meals.map((m) => ({
        meal_id: m.id,
        meal_type: forcedSlot || m.mealType,
        suggested_time: m.suggestedTime,
        name: m.name,
        description: m.description,
        why_this_meal: m.whyChosen,
        servings: m.servings,
        ingredients: m.ingredients,
        instructions: m.instructions,
        nutrition: {
            calories: m.calories,
            protein_g: m.proteinGrams,
            carbs_g: m.carbsGrams,
            fat_g: m.fatGrams,
            fiber_g: m.fiberGrams,
        },
    }));
}
class CoachActionService {
    /**
     * Executes lazy, scoped analytics queries ONLY when requested by Chat or Voice Call (#12, #16).
     * Returns failure/opportunity coaching insights rather than dumping raw telemetry arrays.
     */
    static async queryScopedSummary(params) {
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(params.userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const period = params.period || 'week';
        let endDate = params.targetDateIso && /^\d{4}-\d{2}-\d{2}$/.test(params.targetDateIso)
            ? params.targetDateIso
            : todayIso;
        let startDate = endDate;
        let periodLabel = `on ${endDate}`;
        if (period === 'week' || period === 'weight_week') {
            startDate = routinePlanStoreService_js_1.RoutinePlanStoreService.addDaysToIso(todayIso, -6);
            endDate = todayIso;
            periodLabel = `last 7 days (${startDate} to ${endDate})`;
        }
        else if (period === 'month') {
            startDate = routinePlanStoreService_js_1.RoutinePlanStoreService.addDaysToIso(todayIso, -29);
            endDate = todayIso;
            periodLabel = `last 30 days (${startDate} to ${endDate})`;
        }
        let profile = null;
        let snapRows = [];
        let sleepRows = [];
        let weightRows = [];
        let activityRows = [];
        let caffeineRows = [];
        let meals = [];
        if (pool) {
            await supabaseClient_js_1.SupabaseDb.ensureRoutineSyncTables();
            const [pRes, sRes, slRes, wRes, aRes, cRes, mList] = await Promise.all([
                pool.query(`SELECT step_goal, water_goal_ml, weight_kg, goal FROM public.profiles WHERE id = $1 LIMIT 1;`, [params.userId]).catch(() => ({ rows: [] })),
                pool.query(`SELECT * FROM public.daily_health_snapshots WHERE user_id = $1 AND local_date BETWEEN $2 AND $3 ORDER BY local_date ASC;`, [params.userId, startDate, endDate]).catch(() => ({ rows: [] })),
                pool.query(`SELECT local_date::text AS local_date, duration_hours, bed_time, wake_time, quality_rating
           FROM public.sleep_logs
           WHERE user_id = $1 AND local_date BETWEEN $2 AND $3
           ORDER BY local_date ASC, wake_time DESC;`, [params.userId, startDate, endDate]).catch(() => ({ rows: [] })),
                pool.query(`SELECT local_date, weight_kg FROM public.weight_logs WHERE user_id = $1 AND local_date BETWEEN $2 AND $3 ORDER BY local_date ASC;`, [params.userId, startDate, endDate]).catch(() => ({ rows: [] })),
                pool.query(`SELECT local_date, activity_type, duration_minutes FROM public.activity_logs WHERE user_id = $1 AND local_date BETWEEN $2 AND $3;`, [params.userId, startDate, endDate]).catch(() => ({ rows: [] })),
                pool.query(`SELECT local_date, mg, calories FROM public.caffeine_logs WHERE user_id = $1 AND local_date BETWEEN $2 AND $3;`, [params.userId, startDate, endDate]).catch(() => ({ rows: [] })),
                supabaseClient_js_1.SupabaseDb.getMealsByUser(params.userId, undefined, period === 'month' ? 30 : 8).catch(() => []),
            ]);
            profile = pRes.rows[0] || null;
            snapRows = sRes.rows || [];
            sleepRows = slRes.rows || [];
            weightRows = wRes.rows || [];
            activityRows = aRes.rows || [];
            caffeineRows = cRes.rows || [];
            meals = (mList || []).filter((m) => {
                const d = String(m.consumptionDate || m.timestamp || '').slice(0, 10);
                return d >= startDate && d <= endDate;
            });
        }
        const stepGoal = Number(profile?.step_goal || 10000);
        const waterGoalMl = Number(profile?.water_goal_ml || 2500);
        const daysCount = Math.max(1, snapRows.length);
        let sumSteps = 0;
        let stepHits = 0;
        let sumWater = 0;
        let waterLowDays = 0;
        let workoutsFromSnaps = 0;
        const snapWeightPoints = [];
        for (const r of snapRows) {
            const st = Number(r.steps || 0);
            const wat = Number(r.water_ml || 0);
            sumSteps += st;
            if (st >= stepGoal)
                stepHits++;
            sumWater += wat;
            if (wat > 0 && wat < waterGoalMl * 0.7)
                waterLowDays++;
            workoutsFromSnaps += Number(r.workouts_done || 0);
            if (r.weight_kg) {
                snapWeightPoints.push({ date: String(r.local_date).slice(0, 10), weightKg: Number(r.weight_kg) });
            }
        }
        // Aggregate calories & protein per day from meals + snapshot fallback
        const mealByDate = new Map();
        for (const m of meals) {
            const d = String(m.consumptionDate || m.timestamp || '').slice(0, 10);
            const prev = mealByDate.get(d) || { cal: 0, prot: 0 };
            prev.cal += Number(m.totalNutrition?.calories || 0);
            prev.prot += Number(m.totalNutrition?.proteinGrams || 0);
            mealByDate.set(d, prev);
        }
        for (const s of snapRows) {
            const d = String(s.local_date).slice(0, 10);
            if (!mealByDate.has(d) && Number(s.calories_in || 0) > 0) {
                mealByDate.set(d, { cal: Number(s.calories_in), prot: Number(s.protein_g || 0) });
            }
        }
        const nutritionDays = Math.max(1, mealByDate.size);
        const totalCal = Array.from(mealByDate.values()).reduce((a, b) => a + b.cal, 0);
        const totalProt = Array.from(mealByDate.values()).reduce((a, b) => a + b.prot, 0);
        // Merge Postgres sleep_logs + local recentSleep fallback deduped by date
        const sleepByDate = new Map();
        const fmtClock = (raw) => {
            if (!raw)
                return undefined;
            const d = new Date(raw);
            if (isNaN(d.getTime()))
                return undefined;
            try {
                return new Intl.DateTimeFormat('en-US', {
                    timeZone: tz,
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true,
                }).format(d);
            }
            catch {
                return undefined;
            }
        };
        for (const s of sleepRows) {
            const dStr = String(s.local_date || '').slice(0, 10);
            const h = Number(s.duration_hours || 0);
            if (!dStr || h <= 0)
                continue;
            const prev = sleepByDate.get(dStr);
            if (!prev || h > prev.hours) {
                const b = fmtClock(s.bed_time);
                const w = fmtClock(s.wake_time);
                sleepByDate.set(dStr, {
                    date: dStr,
                    hours: Math.round(h * 10) / 10,
                    bedIso: s.bed_time ? String(s.bed_time) : undefined,
                    wakeIso: s.wake_time ? String(s.wake_time) : undefined,
                    window: b && w ? `${b} to ${w}` : undefined,
                });
            }
        }
        for (const cs of params.clientRecentSleep || []) {
            const dStr = String(cs?.date || '').slice(0, 10);
            if (!dStr || dStr < startDate || dStr > endDate)
                continue;
            const hrs = typeof cs.durationHours === 'number' && cs.durationHours > 0
                ? cs.durationHours
                : typeof cs.durationMinutes === 'number' && cs.durationMinutes > 0
                    ? cs.durationMinutes / 60
                    : 0;
            if (hrs <= 0)
                continue;
            const prev = sleepByDate.get(dStr);
            if (!prev || hrs > prev.hours) {
                const b = fmtClock(cs.bedtimeIso);
                const w = fmtClock(cs.wakeTimeIso);
                sleepByDate.set(dStr, {
                    date: dStr,
                    hours: Math.round(hrs * 10) / 10,
                    bedIso: cs.bedtimeIso,
                    wakeIso: cs.wakeTimeIso,
                    window: b && w ? `${b} to ${w}` : undefined,
                });
            }
        }
        const mergedSleepNights = Array.from(sleepByDate.values()).sort((a, b) => a.date.localeCompare(b.date));
        const sleepDurs = mergedSleepNights.map((n) => n.hours);
        const avgSleepHours = sleepDurs.length > 0
            ? Math.round((sleepDurs.reduce((a, b) => a + b, 0) / sleepDurs.length) * 10) / 10
            : null;
        const latestSleepNight = mergedSleepNights.length > 0 ? mergedSleepNights[mergedSleepNights.length - 1] : null;
        const sleepSummary = mergedSleepNights.length > 0 && avgSleepHours !== null && latestSleepNight
            ? {
                nightsLogged: mergedSleepNights.length,
                avgHours: avgSleepHours,
                latestHours: latestSleepNight.hours,
                latestDate: latestSleepNight.date,
                latestWindow: latestSleepNight.window,
                nights: mergedSleepNights.map((n) => ({
                    date: n.date,
                    hours: n.hours,
                    window: n.window,
                })),
            }
            : undefined;
        // Weight progression (prefer weight_logs, fill gaps from snapshot weights)
        const weightMap = new Map();
        for (const sw of snapWeightPoints)
            weightMap.set(sw.date, sw.weightKg);
        for (const wl of weightRows) {
            weightMap.set(String(wl.local_date).slice(0, 10), Number(wl.weight_kg));
        }
        const weightDates = Array.from(weightMap.entries())
            .map(([date, weightKg]) => ({ date, weightKg }))
            .sort((a, b) => a.date.localeCompare(b.date));
        let baselinePriorWeight = null;
        if (pool && weightDates.length < 2) {
            const priorRes = await pool
                .query(`SELECT weight_kg FROM public.weight_logs WHERE user_id = $1 AND local_date < $2 ORDER BY local_date DESC LIMIT 1;`, [params.userId, startDate])
                .catch(() => ({ rows: [] }));
            if (priorRes.rows[0]?.weight_kg) {
                baselinePriorWeight = Number(priorRes.rows[0].weight_kg);
            }
        }
        const startKg = baselinePriorWeight ?? (weightDates.length > 0 ? weightDates[0].weightKg : null);
        const endKg = weightDates.length > 0 ? weightDates[weightDates.length - 1].weightKg : null;
        const deltaKg = startKg !== null && endKg !== null ? Math.round((endKg - startKg) * 10) / 10 : null;
        const avgSteps = snapRows.length > 0 ? Math.round(sumSteps / daysCount) : 0;
        const avgWaterMl = snapRows.length > 0 ? Math.round(sumWater / daysCount) : 0;
        const avgCalories = mealByDate.size > 0 ? Math.round(totalCal / nutritionDays) : 0;
        const avgProteinG = mealByDate.size > 0 ? Math.round(totalProt / nutritionDays) : 0;
        const workoutsLogged = Math.max(workoutsFromSnaps, activityRows.length);
        const totalCaffeineMg = caffeineRows.reduce((s, r) => s + Number(r.mg || 0), 0);
        const failuresAndGaps = [];
        const improvementsToDo = [];
        const expectedDays = period === 'day' ? 1 : period === 'month' ? 30 : 7;
        if (mealByDate.size === 0) {
            failuresAndGaps.push(`Zero meals were logged in your food diary for ${periodLabel}, so calorie and protein tracking had blind spots.`);
            improvementsToDo.push('Log even simple meals daily (or snap/say them) so macro gaps stay accurate.');
        }
        else if (avgProteinG > 0 && avgProteinG < 65) {
            failuresAndGaps.push(`Protein averaged ~${avgProteinG}g/day — below optimal recovery/satiety levels.`);
            improvementsToDo.push('Add one high-protein anchor per meal (+20-25g via paneer/soya/eggs/curd).');
        }
        if (avgSteps > 0 && avgSteps < stepGoal * 0.7) {
            failuresAndGaps.push(`Activity stayed low at ~${avgSteps.toLocaleString()} steps/day (${stepHits}/${expectedDays} days hit your ${stepGoal.toLocaleString()} goal).`);
            improvementsToDo.push('Insert a 15-min brisk walk after lunch/dinner (+2,000 steps effortlessly).');
        }
        else if (snapRows.length > 0 && stepHits === 0 && avgSteps > 0) {
            failuresAndGaps.push(`You did not hit your ${stepGoal.toLocaleString()} step goal on any day in ${periodLabel}.`);
            improvementsToDo.push('Target 2 short walk blocks instead of relying on a single long walk.');
        }
        if (avgWaterMl > 0 && (avgWaterMl < waterGoalMl * 0.75 || waterLowDays >= 2)) {
            failuresAndGaps.push(`Hydration lagged at ~${avgWaterMl} ml/day vs your ${waterGoalMl} ml goal.`);
            improvementsToDo.push('Use the Hydration Dial reminder interval (every 90-120 min) to clear at least 2.5L.');
        }
        if (avgSleepHours !== null && avgSleepHours < 6.8) {
            failuresAndGaps.push(`Sleep averaged only ${avgSleepHours}h/night (${mergedSleepNights.length} nights logged) — short sleep spikes cortisol & cravings.`);
            improvementsToDo.push('Pull bedtime 60-90 minutes earlier and keep caffeine 9 hours before bed.');
        }
        else if (mergedSleepNights.length === 0) {
            failuresAndGaps.push(`No sleep sessions were recorded during ${periodLabel}.`);
        }
        if (period !== 'day' && workoutsLogged < Math.floor(expectedDays / 3)) {
            failuresAndGaps.push(`Only ${workoutsLogged} workouts completed in ${periodLabel}.`);
            improvementsToDo.push('Lock in at least 3-4 short 20-min routine sessions per week.');
        }
        const insightParts = [];
        if (params.focus === 'sleep' && sleepSummary) {
            const nightsDetail = sleepSummary.nights
                .slice(-5)
                .map((n) => `${n.date}: ${n.hours}h${n.window ? ` (${n.window})` : ''}`)
                .join('; ');
            insightParts.push(`Sleep over ${periodLabel}: ${sleepSummary.nightsLogged} nights logged, averaging ${sleepSummary.avgHours}h/night. Most recent (${sleepSummary.latestDate}): ${sleepSummary.latestHours}h${sleepSummary.latestWindow ? ` (${sleepSummary.latestWindow})` : ''}. Log breakdown: ${nightsDetail}.`);
        }
        else if (params.period === 'weight_week') {
            if (weightDates.length === 0 && profile?.weight_kg) {
                insightParts.push(`No weigh-ins logged specifically inside ${periodLabel} (current profile weight: ${Number(profile.weight_kg)} kg). Log today's weight in the Weight Tracker card to start tracking weekly deltas.`);
            }
            else if (weightDates.length === 1 && startKg === endKg) {
                insightParts.push(`Only one weigh-in recorded in ${periodLabel}: ${endKg} kg on ${weightDates[0].date}. Add today's weight so we can compare your exact weekly change.`);
            }
            else if (deltaKg !== null) {
                const direction = deltaKg > 0 ? `gained +${deltaKg} kg` : deltaKg < 0 ? `lost ${Math.abs(deltaKg)} kg` : 'maintained steady weight (0 kg change)';
                insightParts.push(`Over the last 7 days you ${direction} (${startKg} kg -> ${endKg} kg across ${weightDates.length} recorded weigh-in(s)).`);
            }
        }
        else {
            const telemetryDates = new Set([
                ...snapRows.map((r) => String(r.local_date || '').slice(0, 10)),
                ...mergedSleepNights.map((n) => n.date),
                ...weightDates.map((w) => w.date),
                ...Array.from(mealByDate.keys()),
                ...caffeineRows.map((c) => String(c.local_date || '').slice(0, 10)),
                ...activityRows.map((a) => String(a.local_date || '').slice(0, 10)),
            ].filter(Boolean));
            const scopeTag = period === 'month' ? '30-Day Database Query' : period === 'day' ? 'Single-Day Database Query' : '7-Day Database Query';
            insightParts.push(`${scopeTag} (${periodLabel}, ${telemetryDates.size} active days recorded): ${avgSteps ? `${avgSteps.toLocaleString()} avg steps/day` : 'steps minimal'}, ${avgCalories ? `${avgCalories} kcal & ${avgProteinG}g protein/day` : 'meals unlogged'}, ${avgWaterMl ? `${avgWaterMl} ml avg water` : 'low water logs'}, ${avgSleepHours !== null ? `${avgSleepHours}h avg sleep (${mergedSleepNights.length} nights)` : 'sleep unlogged'}, ${workoutsLogged} workouts.${weightDates.length >= 2 && deltaKg !== null ? ` Weight moved ${startKg} -> ${endKg} kg (${deltaKg >= 0 ? `+${deltaKg}` : deltaKg} kg).` : ''}${totalCaffeineMg > 0 ? ` Caffeine logged: ${totalCaffeineMg}mg.` : ''}`);
        }
        if (failuresAndGaps.length > 0) {
            insightParts.push(`Key misses: ${failuresAndGaps.slice(0, 3).join(' ')}`);
        }
        if (improvementsToDo.length > 0) {
            insightParts.push(`Next focus: ${improvementsToDo.slice(0, 2).join(' ')}`);
        }
        return {
            periodLabel,
            startDate,
            endDate,
            daysWithData: snapRows.length,
            ...(params.period === 'weight_week' || weightDates.length > 0
                ? {
                    weightSummary: {
                        startKg,
                        endKg,
                        deltaKg,
                        entriesCount: weightDates.length,
                        dates: weightDates,
                    },
                }
                : {}),
            ...(sleepSummary ? { sleepSummary } : {}),
            metrics: {
                avgSteps,
                stepGoalHits: stepHits,
                avgCalories,
                avgProteinG,
                avgWaterMl,
                avgSleepHours,
                workoutsLogged,
                totalCaffeineMg,
            },
            failuresAndGaps,
            improvementsToDo,
            coachingSummaryText: insightParts.join(' '),
        };
    }
    /**
     * Direct handler invoked by voice agent tool OR backend intent router for executing
     * any of the 20 routine/coach mutations across Chat & Calls cleanly.
     */
    static async executeRoutineMutation(params) {
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(params.userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const targetDateIso = routinePlanStoreService_js_1.RoutinePlanStoreService.resolveTargetDateIso(params.targetDateHint, todayIso, params.actionType === 'remove_logged_meal' ||
            params.actionType === 'log_distance_steps' ||
            params.actionType === 'track_period' ||
            params.actionType === 'log_weight' ||
            params.actionType === 'log_caffeine' ||
            params.actionType === 'log_completed_workout');
        try {
            switch (params.actionType) {
                case 'update_workout': {
                    routinePlanStoreService_js_1.RoutinePlanStoreService.assertEditablePlanDate(targetDateIso, todayIso);
                    const { workoutOverride, workoutActivity } = await workoutPlanService_js_1.WorkoutPlanService.generateRoutineWorkoutPayload({
                        userId: params.userId,
                        focusPrompt: params.details || 'balanced workout',
                        persistAsTodayWorkout: targetDateIso === todayIso,
                        source: 'ai_coach',
                    });
                    const savedWorkoutRow = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
                        userId: params.userId,
                        localDate: targetDateIso,
                        todayIso,
                        workoutOverride,
                        reason: params.details,
                    });
                    const dayLabel = targetDateIso === todayIso ? 'today' : targetDateIso;
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        ...(targetDateIso === todayIso && workoutActivity ? { workoutActivity } : {}),
                        routinePatch: {
                            todayIso,
                            dailyPlans: { [targetDateIso]: savedWorkoutRow },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'Check out routine',
                            targetDateIso,
                            cardKind: 'workout',
                        },
                        promptDirective: `\n[ROUTINE WORKOUT UPDATED FOR ${targetDateIso} ONLY — ALL OTHER DAYS LEFT UNTOUCHED]: Updated ${dayLabel}'s workout plan in Routine to focus on "${workoutOverride.primaryFocus}" (${workoutOverride.exercises.length} exercises). Do NOT print an exercise list or plan in chat — just confirm briefly and point to the "Check out routine" button opening ${targetDateIso}.`,
                        customStyleRule: `2. Reply in 1-2 short friendly sentences confirming you updated ONLY ${dayLabel}'s Routine workout to focus on ${workoutOverride.primaryFocus} (without changing other days) and point to "Check out routine". NEVER write a list of exercises or workout plan in chat.`,
                    };
                }
                case 'boost_workout': {
                    routinePlanStoreService_js_1.RoutinePlanStoreService.assertEditablePlanDate(targetDateIso, todayIso);
                    const existingDaily = await routinePlanStoreService_js_1.RoutinePlanStoreService.getDailyRoutinePlan(params.userId, targetDateIso);
                    const { workoutOverride, workoutActivity, boostSummary } = await workoutPlanService_js_1.WorkoutPlanService.boostWorkoutIntensity({
                        userId: params.userId,
                        existingOverride: existingDaily?.workout_override,
                        persistGlobal: targetDateIso === todayIso,
                    });
                    const savedBoostRow = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
                        userId: params.userId,
                        localDate: targetDateIso,
                        todayIso,
                        workoutOverride,
                        reason: boostSummary,
                    });
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        ...(targetDateIso === todayIso && workoutActivity ? { workoutActivity } : {}),
                        routinePatch: {
                            todayIso,
                            dailyPlans: { [targetDateIso]: savedBoostRow },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'Check out routine',
                            targetDateIso,
                            cardKind: 'workout',
                        },
                        promptDirective: `\n[WORKOUT STRENGTH INCREASED FOR ${targetDateIso} ONLY]: ${boostSummary}`,
                        customStyleRule: `2. Reply in 1-2 short energetic sentences confirming you dialed up the strength & volume for ${targetDateIso === todayIso ? 'today' : targetDateIso} in Routine (${boostSummary}) and point to the "Check out routine" button. NEVER list exercises in chat.`,
                    };
                }
                case 'update_meals': {
                    routinePlanStoreService_js_1.RoutinePlanStoreService.assertEditablePlanDate(targetDateIso, todayIso);
                    let profilePatchForClient;
                    // If caller also requested profile updates in the same turn (e.g. "switch to non veg & remove lactose intolerance and add pizza"), apply them first!
                    if (params.dietTypeUpdate ||
                        params.removeAllergiesOrIntolerances?.length ||
                        params.addAllergiesOrIntolerances?.length ||
                        params.clearAllergies ||
                        params.clearIntolerances) {
                        profilePatchForClient = await routinePlanStoreService_js_1.RoutinePlanStoreService.updateUserProfileAttributes(params.userId, {
                            diet_type: params.dietTypeUpdate,
                            remove_allergies_or_intolerances: params.removeAllergiesOrIntolerances,
                            add_allergies_or_intolerances: params.addAllergiesOrIntolerances,
                            clear_allergies: params.clearAllergies,
                            clear_intolerances: params.clearIntolerances,
                        });
                    }
                    const pool = supabaseClient_js_1.SupabaseDb.getPool();
                    let currentDiet = profilePatchForClient?.diet_type || 'vegetarian';
                    if (pool && !profilePatchForClient?.diet_type) {
                        const pRes = await pool.query(`SELECT diet_type FROM public.profiles WHERE id = $1 LIMIT 1;`, [params.userId]).catch(() => ({ rows: [] }));
                        if (pRes.rows[0]?.diet_type)
                            currentDiet = String(pRes.rows[0].diet_type);
                    }
                    const wantsNonVeg = Boolean(params.dietOverride && /non.?veg/i.test(params.dietOverride)) ||
                        /\b(non[- ]?veg(?:etarian|iterian|eterian)?|chicken|fish|mutton|prawn|sushi|salmon|tuna)\b/i.test(params.details || '');
                    const isCurrentlyVeg = /^(vegetarian|vegan|eggetarian)$/i.test(currentDiet.trim());
                    const slotScope = params.slot && params.slot !== 'full_day'
                        ? params.slot
                        : (0, mealRecommendationService_js_1.detectRequestedMealSlot)(params.details || '');
                    const overrideRestrictions = params.overrideRestrictions !== false;
                    const mealRec = await mealRecommendationService_js_1.MealRecommendationService.generateMealRecommendation({
                        userId: params.userId,
                        userMessage: params.details || 'personalized daily meals',
                        dietOverride: params.dietTypeUpdate || (wantsNonVeg ? 'non_vegetarian' : params.dietOverride),
                        slotOverride: slotScope,
                        requestedCount: slotScope === 'full_day' ? 6 : 2,
                        overrideRestrictions,
                    });
                    const mappedForRoutine = mapRecMealsToRoutine(mealRec.meals, slotScope === 'full_day' ? undefined : slotScope);
                    const mealMode = params.mergeItems
                        ? 'merge_items'
                        : slotScope === 'full_day'
                            ? 'all_day'
                            : 'single_slot';
                    const savedMealRow = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyMealOverride({
                        userId: params.userId,
                        localDate: targetDateIso,
                        todayIso,
                        mode: mealMode,
                        slot: slotScope === 'full_day' ? undefined : slotScope,
                        meals: mappedForRoutine,
                        reason: mealRec.subtitle,
                    });
                    let profileUpdatePrompt;
                    if (!params.dietTypeUpdate && wantsNonVeg && isCurrentlyVeg) {
                        pendingDietSwitches.set(params.userId, {
                            proposedDiet: 'non_vegetarian',
                            createdAt: Date.now(),
                        });
                        profileUpdatePrompt = {
                            id: `prof_upd_${Date.now()}`,
                            field: 'diet_type',
                            proposedValue: 'non_vegetarian',
                            title: 'Switch diet preference to Non-Vegetarian?',
                            description: `Your profile is currently saved as ${currentDiet}. Would you like me to permanently update your profile to Non-Vegetarian for future plans?`,
                            confirmLabel: 'Yes, Update Profile',
                            declineLabel: 'Keep Current',
                            status: 'pending',
                        };
                    }
                    const effectiveAppliedDiet = params.dietTypeUpdate || (wantsNonVeg ? 'non_vegetarian' : currentDiet);
                    const generatedDishNames = mealRec.meals.map((m) => m.name).slice(0, 6).join(', ');
                    const profileNote = profilePatchForClient
                        ? ` Also updated saved profile (${[
                            profilePatchForClient.diet_type ? `diet=${profilePatchForClient.diet_type}` : '',
                            params.removeAllergiesOrIntolerances?.length ? `removed ${params.removeAllergiesOrIntolerances.join(', ')}` : '',
                        ].filter(Boolean).join(', ')}).`
                        : '';
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            dailyPlans: { [targetDateIso]: savedMealRow },
                            ...(profilePatchForClient ? { profile: profilePatchForClient } : {}),
                        },
                        profileUpdatePrompt,
                        actionLink: {
                            type: 'check_routine',
                            label: 'Check out routine',
                            targetDateIso,
                            cardKind: 'food',
                        },
                        promptDirective: `\n[FOOD ROUTINE CARD UPDATED FOR ${targetDateIso} ONLY (${mealMode}/${slotScope}) | DIET=${effectiveAppliedDiet}]: Added/updated dishes directly inside the Routine Food card: ${generatedDishNames}.${profileNote}${profileUpdatePrompt ? ' Mention gently they can switch their saved profile to Non-Vegetarian using the button below if desired.' : ''} Do NOT output a meal chart, table, or multi-day schedule in chat.`,
                        customStyleRule: `2. Confirm clearly in 1-2 friendly sentences that you updated ${targetDateIso === todayIso ? "today's" : targetDateIso} Routine Food card directly with (${generatedDishNames})${profilePatchForClient ? ' and updated their saved profile as requested' : ''}, and point to the "Check out routine" button. NEVER refuse or claim you cannot edit Routine or profile.`,
                    };
                }
                case 'generate_weekly_plan': {
                    routinePlanStoreService_js_1.RoutinePlanStoreService.assertEditablePlanDate(targetDateIso, todayIso);
                    const poolWk = supabaseClient_js_1.SupabaseDb.getPool();
                    let currentDietWk = 'vegetarian';
                    if (poolWk) {
                        const pRes = await poolWk
                            .query(`SELECT diet_type FROM public.profiles WHERE id = $1 LIMIT 1;`, [params.userId])
                            .catch(() => ({ rows: [] }));
                        if (pRes.rows[0]?.diet_type)
                            currentDietWk = String(pRes.rows[0].diet_type);
                    }
                    const wantsNonVegWk = Boolean(params.dietOverride && /non.?veg/i.test(params.dietOverride)) ||
                        /\b(non[- ]?veg(?:etarian|iterian|eterian)?|chicken|fish|mutton|prawn|eggs?)\b/i.test(params.details || '');
                    const isCurrentlyVegWk = /^(vegetarian|vegan)$/i.test(currentDietWk.trim());
                    const explicitDietOverrideWk = Boolean(params.overrideRestrictions) ||
                        wantsNonVegWk ||
                        /\b(junk|pizza|burger|sushi|paneer|dairy|curd|cheese|without\s+restrictions|ignore\s+allerg)\b/i.test(params.details || '');
                    const weeklyDailyPlans = {};
                    if (params.mealsOnly) {
                        const weeklyMealRes = await mealRecommendationService_js_1.MealRecommendationService.generateUniqueWeeklyMeals({
                            userId: params.userId,
                            userMessage: params.details || 'personalized unique high-protein weekly meals with zero repeats',
                            dietOverride: wantsNonVegWk ? 'non_vegetarian' : params.dietOverride,
                            overrideRestrictions: explicitDietOverrideWk,
                            days: 7,
                            mealsPerDay: 6,
                        });
                        for (const dayPlan of weeklyMealRes.days) {
                            const dateIso = routinePlanStoreService_js_1.RoutinePlanStoreService.addDaysToIso(todayIso, dayPlan.dayIndex);
                            const routineMeals = mapRecMealsToRoutine(dayPlan.meals);
                            if (routineMeals.length > 0) {
                                weeklyDailyPlans[dateIso] = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyMealOverride({
                                    userId: params.userId,
                                    localDate: dateIso,
                                    todayIso,
                                    mode: 'all_day',
                                    meals: routineMeals,
                                    reason: dayPlan.subtitle,
                                });
                            }
                        }
                        let wkProfilePrompt;
                        if (wantsNonVegWk && isCurrentlyVegWk) {
                            pendingDietSwitches.set(params.userId, {
                                proposedDiet: 'non_vegetarian',
                                createdAt: Date.now(),
                            });
                            wkProfilePrompt = {
                                id: `prof_upd_${Date.now()}`,
                                field: 'diet_type',
                                proposedValue: 'non_vegetarian',
                                title: 'Switch diet preference to Non-Vegetarian?',
                                description: `Your profile is currently saved as ${currentDietWk}. Would you like me to permanently update your profile to Non-Vegetarian for future plans?`,
                                confirmLabel: 'Yes, Update Profile',
                                declineLabel: 'Keep Current',
                                status: 'pending',
                            };
                        }
                        const dayHighlights = weeklyMealRes.days
                            .slice(0, 3)
                            .map((dp, idx) => `Day ${idx + 1} (${Math.round(dp.totalProteinGrams)}g P): ${dp.meals
                            .slice(0, 2)
                            .map((m) => m.name)
                            .join(', ')}`)
                            .join(' | ');
                        const totalUniqueDishes = weeklyMealRes.days.reduce((sum, dp) => sum + dp.meals.length, 0);
                        return {
                            handled: true,
                            routineSyncNeeded: true,
                            routinePatch: {
                                todayIso,
                                dailyPlans: weeklyDailyPlans,
                            },
                            profileUpdatePrompt: wkProfilePrompt,
                            weeklyPlanGenerated: true,
                            actionLink: {
                                type: 'check_routine',
                                label: 'Check out routine',
                                targetDateIso: todayIso,
                                cardKind: 'food',
                            },
                            promptDirective: `\n[7-DAY UNIQUE NON-REPEATING WEEKLY MEAL PLAN SAVED FOR ${todayIso}..+6d — WORKOUTS UNCHANGED]: Saved ${totalUniqueDishes} completely distinct non-repeating meals across all 7 days (${dayHighlights}). ZERO meals repeat between days.${wkProfilePrompt ? ' ALSO ask if they want to save Non-Vegetarian to their profile permanently.' : ''}`,
                            customStyleRule: wkProfilePrompt
                                ? `2. Confirm clearly in 2 short sentences that you generated and saved ${totalUniqueDishes} non-repeating meals across all 7 days in Your Routine (${dayHighlights}) with zero duplicate dishes AND ask if they want to save Non-Vegetarian permanently. NEVER dump a meal chart in chat.`
                                : `2. Confirm clearly in 2 short sentences that all 7 upcoming days in Your Routine now have completely different non-repeating meals (${totalUniqueDishes} unique dishes total, e.g. ${dayHighlights}) without changing workouts, and point to "Check out routine". NEVER list only one day's dishes as if every day repeats them.`,
                        };
                    }
                    if (params.workoutsOnly) {
                        const rawDetails = String(params.details || '');
                        const placeSuffix = /\b(at\s+the\s+gym|gym\s+workout|for\s+gym|\bgym\b)\b/i.test(rawDetails)
                            ? ' gym workout'
                            : /\b(at\s+home|home\s+workout|for\s+home|\bhome\b)\b/i.test(rawDetails)
                                ? ' home workout'
                                : '';
                        const equipSuffix = /\b(no[- ]?equipment|without\s+equipment|body[- ]?weight\s+only)\b/i.test(rawDetails)
                            ? ' bodyweight only'
                            : '';
                        const bodyPartWeekSplits = [
                            { label: 'Chest & Triceps', prompt: `chest and triceps${placeSuffix}${equipSuffix}` },
                            { label: 'Back & Core', prompt: `back and lats${placeSuffix}${equipSuffix}` },
                            { label: 'Legs & Glutes', prompt: `quads, hamstrings, glutes and calves legs${placeSuffix}${equipSuffix}` },
                            { label: 'Shoulders & Upper Body', prompt: `shoulders and delts${placeSuffix}${equipSuffix}` },
                            { label: 'Arms & Forearms', prompt: `arms, biceps, triceps and forearms${placeSuffix}${equipSuffix}` },
                            { label: 'Abs & Cardio Conditioning', prompt: `abs, core and cardio conditioning${placeSuffix}${equipSuffix}` },
                            { label: 'Mobility & Recovery Stretch', prompt: `yoga and mobility stretching${placeSuffix}${equipSuffix}` },
                        ];
                        const generatedWeek = [];
                        for (let d = 0; d < bodyPartWeekSplits.length; d++) {
                            const split = bodyPartWeekSplits[d];
                            const dateIso = routinePlanStoreService_js_1.RoutinePlanStoreService.addDaysToIso(todayIso, d);
                            try {
                                const genW = await workoutPlanService_js_1.WorkoutPlanService.generateRoutineWorkoutPayload({
                                    userId: params.userId,
                                    focusPrompt: split.prompt,
                                    persistAsTodayWorkout: d === 0,
                                    source: 'plan_engine',
                                });
                                if (genW?.workoutOverride) {
                                    const savedRow = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
                                        userId: params.userId,
                                        localDate: dateIso,
                                        todayIso,
                                        workoutOverride: genW.workoutOverride,
                                        reason: `Weekly split: ${split.label}`,
                                    });
                                    generatedWeek.push({
                                        dateIso,
                                        savedRow,
                                        focusLabel: genW.workoutOverride.primaryFocus || split.label,
                                    });
                                }
                            }
                            catch (splitErr) {
                                console.warn(`[CoachActionService] Weekly split day ${d} (${split.label}) warning:`, splitErr?.message || splitErr);
                            }
                        }
                        const splitSummaryList = [];
                        for (const entry of generatedWeek) {
                            if (!entry)
                                continue;
                            weeklyDailyPlans[entry.dateIso] = entry.savedRow;
                            splitSummaryList.push(`${entry.dateIso}: ${entry.focusLabel}`);
                        }
                        const endIso = routinePlanStoreService_js_1.RoutinePlanStoreService.addDaysToIso(todayIso, 6);
                        return {
                            handled: true,
                            routineSyncNeeded: true,
                            routinePatch: {
                                todayIso,
                                dailyPlans: weeklyDailyPlans,
                            },
                            weeklyPlanGenerated: true,
                            actionLink: {
                                type: 'check_routine',
                                label: 'Check out routine',
                                targetDateIso: todayIso,
                                cardKind: 'workout',
                            },
                            promptDirective: `\n[7-DAY FULL-BODY WORKOUT SPLIT SAVED TO ROUTINE FOR ${todayIso} TO ${endIso} — NUTRITION CARDS UNCHANGED]: Successfully created and saved 7 distinct workouts covering every major muscle group directly in Your Routine (${splitSummaryList.join('; ')}). Confirm warmly that the whole week is updated in Your Routine (do NOT say you can only edit today, and do NOT print an exercise list in chat) and point to "Check out routine".`,
                            customStyleRule: `2. Confirm enthusiastically in 2 short sentences that you planned and saved a full 7-day rotating workout split targeting chest, back, legs, shoulders, arms, core, and mobility across ALL 7 upcoming days directly inside Your Routine, and point to "Check out routine". NEVER say you can only update today or that the user has to set the weekly plan manually.`,
                        };
                    }
                    const [masterRes, weeklyUniqueMeals] = await Promise.all([
                        masterPlanService_js_1.MasterPlanService.generatePlan({
                            userId: params.userId,
                            mode: 'MEAL_AND_WORKOUT',
                            requestNotes: params.details || 'Complete fresh 7-day personalized routine plan',
                            activate: true,
                        }),
                        mealRecommendationService_js_1.MealRecommendationService.generateUniqueWeeklyMeals({
                            userId: params.userId,
                            userMessage: params.details || 'Complete fresh 7-day personalized non-repeating meal plan',
                            dietOverride: wantsNonVegWk ? 'non_vegetarian' : params.dietOverride,
                            overrideRestrictions: explicitDietOverrideWk,
                            days: 7,
                            mealsPerDay: 6,
                        }),
                    ]);
                    const splits = ['push & core', 'pull & posture', 'legs & glutes', 'active yoga & mobility', 'upper strength', 'athletic conditioning & abs', 'stretching & recovery'];
                    const fallbackMealsList = masterRes.masterPlan?.meal_plan?.meals || [];
                    const weeklySchedule = masterRes.masterPlan?.workout_plan?.weekly_schedule || [];
                    // Populate 7 forward days (Day 0..Day 6) with varied non-repeating dishes & split workouts
                    for (let d = 0; d < 7; d++) {
                        const dateIso = routinePlanStoreService_js_1.RoutinePlanStoreService.addDaysToIso(todayIso, d);
                        const dayPlan = weeklyUniqueMeals.days[d];
                        const uniqueDayMeals = dayPlan?.meals?.length ? mapRecMealsToRoutine(dayPlan.meals) : [];
                        const dayMealsToSave = uniqueDayMeals.length > 0
                            ? uniqueDayMeals
                            : fallbackMealsList.length > 0
                                ? fallbackMealsList.map((_, idx) => fallbackMealsList[(idx + d) % fallbackMealsList.length])
                                : [];
                        if (dayMealsToSave.length > 0) {
                            weeklyDailyPlans[dateIso] = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyMealOverride({
                                userId: params.userId,
                                localDate: dateIso,
                                todayIso,
                                mode: 'all_day',
                                meals: dayMealsToSave,
                                reason: dayPlan?.subtitle || masterRes.masterPlan?.meal_plan?.plan_title || 'Weekly adaptive nutrition plan',
                            });
                        }
                        const schedDay = weeklySchedule[d];
                        if (schedDay && Array.isArray(schedDay.exercises) && schedDay.exercises.length > 0) {
                            weeklyDailyPlans[dateIso] = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
                                userId: params.userId,
                                localDate: dateIso,
                                todayIso,
                                workoutOverride: {
                                    id: `wk_day_${d}_${Date.now()}`,
                                    planName: schedDay.focus || splits[d % splits.length],
                                    primaryFocus: schedDay.focus || splits[d % splits.length],
                                    location: masterRes.workoutActivity?.location || 'home',
                                    durationMin: 30,
                                    exercises: schedDay.exercises,
                                    updatedAt: new Date().toISOString(),
                                },
                                reason: masterRes.masterPlan?.workout_plan?.progression_strategy,
                            });
                        }
                        else {
                            const genW = await workoutPlanService_js_1.WorkoutPlanService.generateRoutineWorkoutPayload({
                                userId: params.userId,
                                focusPrompt: `${splits[d % splits.length]} ${params.details || ''}`,
                                persistAsTodayWorkout: false,
                                source: 'plan_engine',
                            }).catch(() => null);
                            if (genW?.workoutOverride) {
                                weeklyDailyPlans[dateIso] = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
                                    userId: params.userId,
                                    localDate: dateIso,
                                    todayIso,
                                    workoutOverride: genW.workoutOverride,
                                });
                            }
                        }
                    }
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            dailyPlans: weeklyDailyPlans,
                        },
                        weeklyPlanGenerated: true,
                        actionLink: {
                            type: 'check_routine',
                            label: 'Check out routine',
                            targetDateIso: todayIso,
                            cardKind: 'food',
                        },
                        promptDirective: `\n[7-DAY WEEKLY PLAN GENERATED & SAVED TO ROUTINE]: Personalized meals and 7-day rotating workouts are now populated across all upcoming days in Your Routine. Do NOT write out the 7-day plan in chat.`,
                        customStyleRule: `2. Confirm in 2 warm sentences that the complete fresh 7-day workout & nutrition plan is now saved across Your Routine (mentioning why it fits their deficiencies/training balance) and point to "Check out routine".`,
                    };
                }
                case 'remove_logged_meal': {
                    const removed = await this.removeLoggedMealByHint(params.userId, params.details || '', targetDateIso, todayIso);
                    if (!removed) {
                        return {
                            handled: true,
                            promptDirective: `\n[MEAL REMOVE CHECK]: No matching logged meal was found in today's or yesterday's food diary.`,
                            customStyleRule: `2. Tell the user gently in 1 short sentence that you did not find that logged entry in their recent food diary, and ask which meal name they want removed.`,
                        };
                    }
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        removedMeal: removed,
                        promptDirective: `\n[MEAL REMOVED FROM DIARY]: Deleted "${removed.mealName}" (${removed.calories} kcal) from ${removed.consumptionDate} and updated macros.`,
                        customStyleRule: `2. Confirm warmly in 1 short sentence that you removed "${removed.mealName}" (${removed.calories} kcal) from their food diary and updated today's totals.`,
                    };
                }
                case 'log_distance_steps': {
                    const km = Math.max(0.1, Number(params.distanceKm || 1));
                    const stepRes = await routinePlanStoreService_js_1.RoutinePlanStoreService.logDistanceAsSteps({
                        userId: params.userId,
                        localDate: targetDateIso,
                        distanceKm: km,
                        isRunning: Boolean(params.isRunning),
                    });
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            stepsByDate: {
                                [targetDateIso]: {
                                    steps: stepRes.totalSteps,
                                    caloriesBurned: stepRes.caloriesBurned,
                                    activeMinutes: Math.round(stepRes.addedSteps / 95),
                                },
                            },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'View Activity card',
                            targetDateIso,
                            cardKind: 'activity',
                        },
                        promptDirective: `\n[DISTANCE -> STEPS LOGGED]: Added +${stepRes.addedSteps} steps (${km} km ${params.isRunning ? 'run' : 'walk'}) on ${targetDateIso} (total ${stepRes.totalSteps} steps, +${stepRes.caloriesBurned} kcal).`,
                        customStyleRule: `2. Confirm in 1 short enthusiastic sentence that ${km} km was converted into +${stepRes.addedSteps.toLocaleString()} steps (now ${stepRes.totalSteps.toLocaleString()} steps on ${targetDateIso === todayIso ? 'today' : targetDateIso}).`,
                    };
                }
                case 'backfill_coffee_week': {
                    const cups = Math.max(1, Math.min(4, parseInt(String((params.details || '').match(/(\d+)\s*cups?/i)?.[1] || '1'), 10) || 1));
                    const backfilled = await routinePlanStoreService_js_1.RoutinePlanStoreService.backfillCaffeineWeek({
                        userId: params.userId,
                        endDateIso: todayIso,
                        days: 7,
                        cupsPerDay: cups,
                        mgPerCup: 120,
                        caloriesPerCup: 60,
                        label: 'Coffee',
                    });
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        actionLink: {
                            type: 'check_routine',
                            label: 'Check Caffeine Clock',
                            targetDateIso: todayIso,
                            cardKind: 'metabolic_2',
                        },
                        promptDirective: `\n[7-DAY COFFEE & CAFFEINE BACKFILLED]: Logged ${cups} cup/day (${backfilled.totalMgPerDay}mg caffeine, ~${backfilled.totalCaloriesPerDay} kcal/day) across the last 7 days (${backfilled.datesUpdated[0]}..${todayIso}). Offer to adjust cups/black vs milk coffee if needed.`,
                        customStyleRule: `2. Confirm in 2 short sentences that you updated caffeine (${backfilled.totalMgPerDay}mg/day) and ~${backfilled.totalCaloriesPerDay} kcal/day across the past 7 days in Caffeine Clock & calorie logs, and ask if they take more than ${cups} cup or drink it black/with sugar so you can fine-tune.`,
                    };
                }
                case 'swap_microbiome_food': {
                    const orig = (params.originalFood || 'Walnuts').trim();
                    const repl = await this.pickBestMicrobiomeAlternative(params.userId, orig, params.replacementFood);
                    const swapsMap = await routinePlanStoreService_js_1.RoutinePlanStoreService.swapMicrobiomeFood({
                        userId: params.userId,
                        originalFood: orig,
                        replacementFood: repl.replacement,
                        reason: repl.reason,
                    });
                    pendingMicrobiomeSwaps.set(params.userId, { originalFood: orig, createdAt: Date.now() });
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            cardStatePatch: { microbiomeSwaps: swapsMap },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'Check Microbiome card',
                            targetDateIso: todayIso,
                            cardKind: 'gut_2',
                        },
                        promptDirective: `\n[MICROBIOME SWAP APPLIED]: Replaced "${orig}" with "${repl.replacement}" (${repl.reason}) inside their Microbiome 30 Routine card.`,
                        customStyleRule: `2. Reply in 2 short helpful sentences recommending "${repl.replacement}" (${repl.reason}) and confirming you automatically updated their Microbiome Routine card.`,
                    };
                }
                case 'track_period': {
                    const res = await routinePlanStoreService_js_1.RoutinePlanStoreService.recordPeriodStartDate({
                        userId: params.userId,
                        localDate: targetDateIso,
                    });
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            cardStatePatch: { pcosCycleMeta: { cycleStartIso: res.cycleStartIso } },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'View Cycle Compass',
                            targetDateIso,
                            cardKind: 'pcos_2',
                        },
                        promptDirective: `\n[PERIOD LOGGED AS CYCLE DAY 1]: Updated cycle start to ${res.cycleStartIso} inside PCOS Cycle Compass.`,
                        customStyleRule: `2. Reply empathetically in 1-2 short warm sentences confirming you marked ${targetDateIso === todayIso ? 'today' : targetDateIso} as Cycle Day 1 in their Cycle Compass and keep hydration, warmth, and iron-rich foods prioritized.`,
                    };
                }
                case 'update_skin_type': {
                    const cleanSkin = (params.skinType || 'dry').toLowerCase();
                    await routinePlanStoreService_js_1.RoutinePlanStoreService.updateUserProfileAttributes(params.userId, {
                        skin_type: cleanSkin,
                    });
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            profile: { skin_type: cleanSkin },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'View Skincare Routine',
                            targetDateIso: todayIso,
                            cardKind: 'skincare_1',
                        },
                        promptDirective: `\n[SKIN TYPE UPDATED TO ${cleanSkin.toUpperCase()}]: Updated profile & AM/PM barrier remedies in Skincare Routine card for ${cleanSkin} skin.`,
                        customStyleRule: `2. Confirm in 2 short sentences that you updated their skin profile to "${cleanSkin}" and calibrated their Routine skincare remedies (gentle hydration, ceramides, barrier lock, SPF) — check out the Skincare card in Routine.`,
                    };
                }
                case 'switch_diet_profile': {
                    const targetDiet = params.details || 'non_vegetarian';
                    pendingDietSwitches.delete(params.userId);
                    const updatedProf = await routinePlanStoreService_js_1.RoutinePlanStoreService.updateUserProfileAttributes(params.userId, {
                        diet_type: targetDiet,
                    });
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            profile: updatedProf,
                        },
                        promptDirective: `\n[PROFILE DIET UPDATED]: Saved diet preference as ${targetDiet}.`,
                        customStyleRule: `2. Confirm warmly in 1 short sentence that their saved diet preference is now updated to ${targetDiet.replace(/_/g, ' ')}.`,
                    };
                }
                case 'log_weight': {
                    const weightVal = Number(params.weightKg || 0);
                    if (!Number.isFinite(weightVal) || weightVal < 25 || weightVal > 300) {
                        return {
                            handled: true,
                            promptDirective: `\n[WEIGHT INPUT NEEDED]: Ask user gently for a valid weight in kg (25–300 kg).`,
                            customStyleRule: `2. Ask in 1 short sentence what weight in kg they would like to log.`,
                        };
                    }
                    const savedW = await routinePlanStoreService_js_1.RoutinePlanStoreService.logWeightForDate(params.userId, targetDateIso, weightVal, 'ai_coach');
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        loggedWeight: savedW,
                        routinePatch: {
                            todayIso,
                            weightLogs: { [savedW.localDate]: savedW.weightKg },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'View Weight Graph',
                            targetDateIso: savedW.localDate,
                            cardKind: 'weight_1',
                        },
                        promptDirective: `\n[WEIGHT LOGGED TO DATABASE]: Saved ${savedW.weightKg} kg on ${savedW.localDate} in Weight Tracker & profile.`,
                        customStyleRule: `2. Confirm warmly in 1 short sentence that you logged ${savedW.weightKg} kg for ${savedW.localDate === todayIso ? 'today' : savedW.localDate} inside Weight Tracker.`,
                    };
                }
                case 'log_caffeine': {
                    const label = (params.caffeineLabel || 'Coffee').trim();
                    const mg = Math.max(15, Math.min(450, Math.round(Number(params.caffeineMg || 120))));
                    const cals = Math.max(0, Math.min(400, Math.round(Number(params.caffeineCalories ?? 15))));
                    const nowIso = new Date().toISOString();
                    const entry = await routinePlanStoreService_js_1.RoutinePlanStoreService.logCaffeineForDate({
                        userId: params.userId,
                        localDate: targetDateIso,
                        label,
                        mg,
                        calories: cals,
                        source: 'ai_coach',
                        loggedAtIso: targetDateIso === todayIso ? nowIso : `${targetDateIso}T10:00:00.000Z`,
                    });
                    const pool = supabaseClient_js_1.SupabaseDb.getPool();
                    if (pool && cals > 0) {
                        await pool
                            .query(`INSERT INTO public.daily_health_snapshots (user_id, local_date, calories_in, synced_at, updated_at)
                 VALUES ($1, $2, $3, NOW(), NOW())
                 ON CONFLICT (user_id, local_date) DO UPDATE SET
                   calories_in = COALESCE(daily_health_snapshots.calories_in, 0) + EXCLUDED.calories_in,
                   synced_at = NOW(), updated_at = NOW();`, [params.userId, targetDateIso, cals])
                            .catch(() => { });
                    }
                    const recentCaf = await routinePlanStoreService_js_1.RoutinePlanStoreService.getRoutineSyncState(params.userId, todayIso, 7, 1, tz).catch(() => null);
                    const dateList = recentCaf?.caffeineByDate?.[targetDateIso] || [
                        { id: entry.id, label: entry.label, mg: entry.mg, calories: entry.calories, loggedAtIso: entry.loggedAtIso },
                    ];
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            caffeineByDate: { [targetDateIso]: dateList },
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'Check Caffeine Clock',
                            targetDateIso,
                            cardKind: 'metabolic_2',
                        },
                        promptDirective: `\n[CAFFEINE LOGGED]: Logged ${label} (${mg}mg caffeine, ~${cals} kcal) on ${targetDateIso} in Caffeine Clock.`,
                        customStyleRule: `2. Confirm concisely in 1-2 short sentences that you logged ${label} (${mg}mg caffeine) in their Caffeine Clock for ${targetDateIso === todayIso ? 'today' : targetDateIso}.`,
                    };
                }
                case 'log_completed_workout': {
                    const exName = (params.exerciseName || 'Workout session').trim().slice(0, 120);
                    const duration = Math.max(5, Math.min(240, Math.round(Number(params.durationMinutes || 25))));
                    const addedCalories = Math.round(duration * 7);
                    const pool = supabaseClient_js_1.SupabaseDb.getPool();
                    if (pool) {
                        await routinePlanStoreService_js_1.RoutinePlanStoreService.ensureProfileExists(pool, params.userId);
                        const logId = `act_chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                        await pool
                            .query(`INSERT INTO activity_logs (id, user_id, local_date, activity_type, duration_minutes, intensity, calories_burned, notes, completed_at)
                 VALUES ($1, $2, $3, $4, $5, 'moderate', $6, 'Logged via Coach Mack chat', NOW());`, [logId, params.userId, targetDateIso, exName, duration, addedCalories])
                            .catch(() => { });
                        await pool
                            .query(`INSERT INTO daily_health_snapshots (user_id, local_date, active_minutes, workouts_done, plan_day_completed, source, synced_at, updated_at)
                 VALUES ($1, $2, $3, 1, TRUE, 'coach_chat', NOW(), NOW())
                 ON CONFLICT (user_id, local_date) DO UPDATE SET
                   active_minutes = COALESCE(daily_health_snapshots.active_minutes, 0) + EXCLUDED.active_minutes,
                   workouts_done = COALESCE(daily_health_snapshots.workouts_done, 0) + 1,
                   plan_day_completed = TRUE,
                   synced_at = NOW(), updated_at = NOW();`, [params.userId, targetDateIso, duration])
                            .catch(() => { });
                        if (targetDateIso === todayIso) {
                            await pool
                                .query(`UPDATE public.workout_activities SET status = 'completed', completed_at = NOW(), updated_at = NOW()
                   WHERE id = (SELECT id FROM public.workout_activities WHERE user_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1);`, [params.userId])
                                .catch(() => { });
                        }
                    }
                    coachContextService_js_1.CoachContextService.invalidateUserCache(params.userId);
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        loggedWorkout: {
                            exerciseName: exName,
                            durationMinutes: duration,
                            caloriesBurned: addedCalories,
                            localDate: targetDateIso,
                        },
                        actionLink: {
                            type: 'check_routine',
                            label: 'View Workout Card',
                            targetDateIso,
                            cardKind: 'workout',
                        },
                        promptDirective: `\n[COMPLETED WORKOUT LOGGED]: Saved ${duration} min ${exName} (~${addedCalories} kcal) on ${targetDateIso}.`,
                        customStyleRule: `2. Celebrate warmly in 1-2 short sentences confirming you logged ${duration} min of ${exName} (~${addedCalories} kcal burned) for ${targetDateIso === todayIso ? 'today' : targetDateIso}.`,
                    };
                }
                case 'update_profile': {
                    pendingDietSwitches.delete(params.userId);
                    const updatedProf = await routinePlanStoreService_js_1.RoutinePlanStoreService.updateUserProfileAttributes(params.userId, {
                        diet_type: params.dietTypeUpdate,
                        skin_type: params.skinType,
                        remove_allergies_or_intolerances: params.removeAllergiesOrIntolerances,
                        add_allergies_or_intolerances: params.addAllergiesOrIntolerances,
                        clear_allergies: params.clearAllergies,
                        clear_intolerances: params.clearIntolerances,
                    });
                    const changedSummary = [
                        updatedProf.diet_type ? `diet preference set to ${updatedProf.diet_type.replace(/_/g, ' ')}` : '',
                        params.removeAllergiesOrIntolerances?.length
                            ? `removed ${params.removeAllergiesOrIntolerances.join(', ')} restriction`
                            : '',
                        params.clearIntolerances ? 'cleared intolerances' : '',
                        params.clearAllergies ? 'cleared allergies' : '',
                        params.skinType ? `skin type updated to ${params.skinType}` : '',
                    ]
                        .filter(Boolean)
                        .join(' & ');
                    return {
                        handled: true,
                        routineSyncNeeded: true,
                        routinePatch: {
                            todayIso,
                            profile: updatedProf,
                        },
                        promptDirective: `\n[PROFILE UPDATED IN DATABASE]: ${changedSummary || 'Profile updated cleanly.'}`,
                        customStyleRule: `2. Confirm clearly in 1-2 warm sentences that you updated their saved profile (${changedSummary || 'preferences saved'}) and future suggestions will use it immediately.`,
                    };
                }
            }
        }
        catch (err) {
            if (err instanceof routinePlanStoreService_js_1.PastPlanImmutableError) {
                return {
                    handled: true,
                    pastDateBlocked: true,
                    promptDirective: `\n[PAST PLAN MODIFICATION BLOCKED]: ${err.message}`,
                    customStyleRule: `2. Explain politely in 2 short sentences that meal recommendations and workout plans cannot be created or altered for a past date (${err.targetDate}), though logged data (what they actually ate, slept, walked, or weighed) can still be updated.`,
                };
            }
            throw err;
        }
    }
    static async pickBestMicrobiomeAlternative(userId, originalFood, explicitReplacement) {
        if (explicitReplacement && explicitReplacement.trim().length >= 2) {
            return {
                replacement: explicitReplacement.trim(),
                reason: `Swapped in place of ${originalFood}`,
            };
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let allergiesText = '';
        if (pool) {
            const aRes = await pool
                .query(`SELECT value FROM public.profile_facts WHERE user_id = $1 AND category = 'allergies';`, [userId])
                .catch(() => ({ rows: [] }));
            allergiesText = JSON.stringify(aRes.rows || []).toLowerCase();
        }
        const hasNutAllergy = /\b(nut|almond|peanut|tree nut|walnut|cashew)\b/.test(allergiesText);
        for (const rule of MICROBIOME_ALTERNATIVES) {
            if (rule.pattern.test(originalFood)) {
                return {
                    replacement: hasNutAllergy ? rule.nutAllergySwap : rule.defaultSwap,
                    reason: rule.reason,
                };
            }
        }
        return {
            replacement: hasNutAllergy ? 'Roasted Pumpkin + Flaxseeds' : 'Soaked Almonds + Pumpkin Seeds',
            reason: `Provides similar fiber, healthy fats, and prebiotic polyphenols without ${originalFood}.`,
        };
    }
    static async removeLoggedMealByHint(userId, hintText, targetDateIso, todayIso) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let candidateMeals = [];
        if (pool) {
            candidateMeals = await supabaseClient_js_1.SupabaseDb.getMealsByUser(userId, undefined, 3).catch(() => []);
        }
        else {
            candidateMeals = healthMemoryStore_js_1.healthMemoryStore
                .getThirtyDayMeals(userId, 'Asia/Kolkata')
                .map((m) => ({
                id: m.id,
                mealName: m.mealDescription,
                consumptionDate: m.consumptionDate,
                totalNutrition: { calories: m.totalNutrients.calories },
            }));
        }
        if (candidateMeals.length === 0)
            return null;
        const cleanHint = hintText
            .toLowerCase()
            .replace(/\b(i|sorry|didn'?t|did not|mean to|log|it|this|that|meal|food|undo|remove|delete|please|my|from|diary|yesterday|today)\b/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        let match = candidateMeals.find((m) => {
            const mDate = String(m.consumptionDate || m.timestamp || '').slice(0, 10);
            if (targetDateIso !== todayIso && mDate !== targetDateIso)
                return false;
            if (!cleanHint || cleanHint.length < 2)
                return true;
            return String(m.mealName || '').toLowerCase().includes(cleanHint);
        });
        if (!match) {
            match = candidateMeals[0];
        }
        const consumptionDate = String(match.consumptionDate || todayIso).slice(0, 10);
        const calories = Math.round(Number(match.totalNutrition?.calories || 0));
        if (pool) {
            await supabaseClient_js_1.SupabaseDb.deleteMeal(userId, match.id);
            await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(userId, consumptionDate);
        }
        mealStore_js_1.MealStore.getInstance().deleteMeal(match.id);
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        return {
            id: match.id,
            mealName: match.mealName || 'Logged meal',
            consumptionDate,
            calories,
        };
    }
    /**
     * Top-level natural language intent detector for Coach Chat (/chat/stream & /chat).
     * Returns null if message is standard chat/logging/Q&A handled elsewhere.
     */
    static async tryHandleChatMessage(params) {
        const msg = String(params.message || '').trim();
        if (!msg || !params.userId)
            return null;
        const lower = msg.toLowerCase();
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(params.userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const { hint: dateHint, preferPast } = extractDateHintFromText(msg);
        // 1. Check pending Non-Veg profile switch confirmation (#5) - ONLY match short direct yes/no answers
        const pendingDiet = pendingDietSwitches.get(params.userId);
        if (pendingDiet && Date.now() - pendingDiet.createdAt < 10 * 60_000) {
            const wordCount = msg.split(/\s+/).filter(Boolean).length;
            const containsNewDirective = /\b(add|eat|without|ghee|dal|daal|bati|pizza|burger|chowm|golgapp|sushi|workout|exercise|leg|abs|back|routine|dinner|lunch|breakfast|snack|there|paneer|diet|lactose|intoleran|tommorow|tomorrow)\b/i.test(lower);
            if (wordCount <= 5 && !containsNewDirective) {
                if (/^(?:yes|haan|han|yeah|yep|ok|okay|sure|kar\s*do|update|switch|please\s*do)\b/i.test(lower)) {
                    return this.executeRoutineMutation({
                        userId: params.userId,
                        actionType: 'switch_diet_profile',
                        details: pendingDiet.proposedDiet,
                    });
                }
                if (/^(?:no|nahi|nope|don'?t|keep)\b/i.test(lower)) {
                    pendingDietSwitches.delete(params.userId);
                    return {
                        handled: true,
                        promptDirective: `\n[KEPT EXISTING PROFILE DIET]: User declined permanent diet switch.`,
                        customStyleRule: `2. Confirm warmly in 1 short sentence that you kept their profile diet unchanged.`,
                    };
                }
            }
            else {
                // User moved on to a different request; don't let stale prompt hijack future messages
                pendingDietSwitches.delete(params.userId);
            }
        }
        // 2. Undo / remove erroneously logged meal (#8)
        if (/\b(didn'?t\s+(?:mean|meant|want|wanted)\s+to\s+log|did\s+not\s+(?:mean|meant)\s+to\s+log|undo\s+(?:the\s+)?(?:last\s+)?(?:meal|food|log)|remove\s+(?:my\s+)?(?:last\s+)?(?:logged\s+)?(?:meal|food)|delete\s+(?:my\s+)?(?:last\s+)?logged|unlog|mistakenly\s+logged|galat\s+log)\b/i.test(lower)) {
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'remove_logged_meal',
                targetDateHint: dateHint,
                details: msg,
            });
        }
        // 3. Water ambiguity ("I drank 2 bottles of water") vs clear water log (#11)
        const waterMatch = lower.match(/\b(?:i\s+)?(?:just\s+|also\s+)?(?:drank|had|finished|piya|pee|logged)\s+(?:about\s+)?(\d+(?:\.\d+)?|a|an|one|two|three|four|ek|do|teen)\s+(bottles?|botal|glasses?|glasse?s?|cups?|liters?|litres?|l|ml)\b/i);
        if (waterMatch && /\b(water|paani|pani|hydrat)/i.test(lower + ' ' + waterMatch[2])) {
            const wordNum = { a: 1, an: 1, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4 };
            const rawNum = waterMatch[1].toLowerCase();
            const count = wordNum[rawNum] || parseFloat(rawNum) || 1;
            const unit = waterMatch[2].toLowerCase();
            const targetIso = routinePlanStoreService_js_1.RoutinePlanStoreService.resolveTargetDateIso(dateHint, todayIso, true);
            if (/bottle|botal/.test(unit)) {
                const prompt = {
                    id: `wat_p_${Date.now()}`,
                    count,
                    unit: 'bottle',
                    localDate: targetIso,
                    title: `Log ${count} ${count === 1 ? 'bottle' : 'bottles'} of water`,
                    options: [
                        { label: `${count} × 500 ml (${Math.round(count * 500)} ml)`, amountMl: Math.round(count * 500) },
                        { label: `${count} × 750 ml (${Math.round(count * 750)} ml)`, amountMl: Math.round(count * 750) },
                        { label: `${count} × 1 L (${Math.round(count * 1000)} ml)`, amountMl: Math.round(count * 1000) },
                    ],
                    status: 'pending',
                };
                return {
                    handled: true,
                    waterPrompt: prompt,
                    promptDirective: `\n[WATER BOTTLE SIZE CLARIFICATION CARD ATTACHED]: Ask briefly which bottle size they drank so they can tap Log right below.`,
                    customStyleRule: `2. Ask in 1 short sentence (~12 words) how large the ${count} ${count === 1 ? 'bottle was' : 'bottles were'} and point to the tap-to-log buttons below.`,
                };
            }
            const addedMl = /^l|liter|litre/.test(unit)
                ? Math.round(count * 1000)
                : /ml/.test(unit)
                    ? Math.round(count)
                    : Math.round(count * 250);
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            let totalWaterMl = addedMl;
            if (pool) {
                const evId = `water_chat_${Date.now()}`;
                await pool.query(`INSERT INTO water_intake_logs (id, user_id, local_date, amount_ml, logged_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT DO NOTHING;`, [evId, params.userId, targetIso, addedMl]).catch(() => { });
                const snap = await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, water_ml, synced_at, updated_at)
           VALUES ($1, $2, $3, NOW(), NOW())
           ON CONFLICT (user_id, local_date) DO UPDATE SET
             water_ml = COALESCE(daily_health_snapshots.water_ml, 0) + EXCLUDED.water_ml,
             synced_at = NOW(), updated_at = NOW()
           RETURNING water_ml;`, [params.userId, targetIso, addedMl]).catch(() => ({ rows: [] }));
                if (snap.rows[0]?.water_ml !== undefined)
                    totalWaterMl = Number(snap.rows[0].water_ml);
            }
            return {
                handled: true,
                routineSyncNeeded: true,
                loggedWater: { addedMl, totalWaterMl, localDate: targetIso },
                promptDirective: `\n[WATER LOGGED]: Added +${addedMl} ml (total ${totalWaterMl} ml on ${targetIso}).`,
                customStyleRule: `2. Confirm warmly in 1 short sentence that +${addedMl} ml is logged (total ${totalWaterMl} ml today).`,
            };
        }
        // 4. Distance -> Steps without phone (#14)
        const distMatch = lower.match(/\b(?:i\s+)?(?:walked|ran|rant|run|jogged|chala|dauda)\s+(?:for\s+|about\s+)?(\d+(?:\.\d+)?)\s*(km|kilometers?|kilometres?|miles?|mi)\b/i);
        if (distMatch) {
            const val = parseFloat(distMatch[1]) || 1;
            const km = /mi/i.test(distMatch[2]) ? Math.round(val * 1.609 * 10) / 10 : val;
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'log_distance_steps',
                targetDateHint: dateHint,
                distanceKm: km,
                isRunning: /\b(ran|rant|run|jogged|dauda)\b/i.test(lower),
            });
        }
        // 5. Multi-day coffee backfill (#15) OR single coffee/caffeine entry today
        if (/\b(?:been\s+)?(?:drinking|having|taking)\s+(?:\d+\s*(?:cups?\s+of\s+)?)?coffee\b.{0,30}\b(?:last\s+week|past\s+week|all\s+week|this\s+week|7\s*days|pichle\s+hafte)/i.test(lower)) {
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'backfill_coffee_week',
                details: msg,
            });
        }
        const singleCafMatch = lower.match(/\b(?:i\s+)?(?:just\s+|already\s+|had|drank|finished|log|add|record|piya)\b.{0,28}\b(\d+(?:\.\d+)?)?\s*(?:cups?\s+of\s+|shots?\s+of\s+|cans?\s+of\s+|glasses?\s+of\s+)?(black coffee|espresso|cold coffee|latte|cappuccino|coffee|green tea|matcha|chai|tea|energy drink|pre[- ]?workout)\b/i);
        if (singleCafMatch && !/\b(breakfast|lunch|dinner|roti|dal|rice|egg|paneer|oats|poha)\b/i.test(lower)) {
            const cafQty = Math.max(1, Math.min(4, parseFloat(singleCafMatch[1] || '1') || 1));
            const drinkName = singleCafMatch[2];
            const isBlackOrEspresso = /black coffee|espresso|pre[- ]?workout/i.test(drinkName);
            const isTea = /tea|chai|matcha/i.test(drinkName);
            const baseMg = isTea ? 45 : /pre[- ]?workout|energy/i.test(drinkName) ? 160 : 110;
            const baseKcal = isBlackOrEspresso ? 5 : /latte|cappuccino|cold coffee/i.test(drinkName) ? 110 : isTea ? 30 : 25;
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'log_caffeine',
                targetDateHint: dateHint,
                caffeineLabel: drinkName.replace(/\b\w/g, (c) => c.toUpperCase()),
                caffeineMg: Math.round(baseMg * cafQty),
                caffeineCalories: Math.round(baseKcal * cafQty),
            });
        }
        // 5b. Weight logging ("my weight is 71.5 kg", "log my weight 68 kg", "weighed 72 kg today")
        const weightLogMatch = lower.match(/\b(?:my\s+(?:current\s+)?weight\s+(?:is|was|today\s+is)|weighed(?:\s+myself)?(?:\s+at)?|(?:log|update|record|save|set)\s+(?:my\s+)?(?:today'?s?\s+)?weight(?:\s+(?:as|to|at))?)\s*(?:is\s+|was\s+|to\s+|at\s+)?(\d{2,3}(?:\.\d+)?)\s*(kg|kgs|kilograms?|lbs?|pounds?)?\b/i);
        if (weightLogMatch && !/\b(how\s+much|target|goal|want\s+to\s+(?:reach|lose|gain))\b/i.test(lower)) {
            const rawW = parseFloat(weightLogMatch[1]);
            const isLbs = Boolean(weightLogMatch[2] && /lb|pound/i.test(weightLogMatch[2]));
            const kg = isLbs ? Math.round((rawW / 2.20462) * 10) / 10 : rawW;
            if (Number.isFinite(kg) && kg >= 25 && kg <= 300) {
                return this.executeRoutineMutation({
                    userId: params.userId,
                    actionType: 'log_weight',
                    targetDateHint: dateHint,
                    weightKg: kg,
                });
            }
        }
        // 5c. Completed workout logging in Text Chat ("I did 30 min pushups / leg workout / gym", "finished my workout")
        const completedWorkoutMatch = /\b(?:i\s+)?(?:just\s+|already\s+)?(?:did|finished|completed|done(?:\s+with)?|worked\s+out|logged)\b.{0,35}\b(workout|exercise|training|pushups?|pullups?|squats?|planks?|running|jogging|cycling|swimming|yoga|cardio|hiit|gym|leg\s+day|chest\s+day|back\s+day|abs)\b/i.test(lower) &&
            !/\b(plan|change|update|modify|make|set|suggest|recommend|create|build|generate|tomorrow|tmrw|next)\b/i.test(lower);
        if (completedWorkoutMatch) {
            const durMatch = lower.match(/\b(\d{1,3})\s*(?:mins?|minutes?|m|hrs?|hours?)\b/i);
            let mins = 25;
            if (durMatch) {
                const val = parseInt(durMatch[1], 10);
                mins = /hr|hour/i.test(durMatch[0]) ? val * 60 : val;
            }
            const exMatch = lower.match(/\b(workout|pushups?|pullups?|squats?|planks?|running|jogging|cycling|swimming|yoga|cardio|hiit|gym|leg\s+day|chest\s+day|back\s+day|abs)\b/i);
            const exLabel = exMatch ? exMatch[1].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Workout Session';
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'log_completed_workout',
                targetDateHint: dateHint,
                exerciseName: exLabel,
                durationMinutes: mins,
            });
        }
        // 6. Microbiome ingredient swap (#17)
        if (/\b(?:(?:do\s*not|don'?t|do\s+n['']t|nahi|nhi)\s+have|lack(?:ing)?|out\s+of|alternative\s+(?:for|to)|instead\s+of|substitute\s+(?:for|with)|swap|replace)\b/i.test(lower) &&
            /\b(walnuts?|akhrots?|chia|flax(?:seeds?)?|alsi|curd|dahi|yogurt|kefir|kanji|kiwis?|berr(?:y|ies)|microbiome|gut)\b/i.test(lower)) {
            const origMatch = lower.match(/\b(walnuts?|akhrot|chia|flax(?:seeds?)?|curd|dahi|yogurt|kefir|kanji|kiwis?|berr(?:y|ies))\b/i);
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'swap_microbiome_food',
                originalFood: origMatch ? origMatch[1] : 'walnuts',
                details: msg,
            });
        }
        const pendingSwap = pendingMicrobiomeSwaps.get(params.userId);
        if (pendingSwap && Date.now() - pendingSwap.createdAt < 10 * 60_000) {
            const chosenAlt = msg.match(/\b(?:use|with|to|prefer|pick|choose|try)\s+([a-z][a-z\s&+]{2,28})(?:\s+instead|\b)/i);
            if (chosenAlt && /\b(seed|seeds|almond|pistachio|pecan|cashew|oat|berry|berries|curd|yogurt|kefir|prune|papaya)\b/i.test(chosenAlt[1])) {
                const cleanedAlt = chosenAlt[1]
                    .replace(/\b(?:instead|please|now)\b/gi, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                return this.executeRoutineMutation({
                    userId: params.userId,
                    actionType: 'swap_microbiome_food',
                    originalFood: pendingSwap.originalFood,
                    replacementFood: cleanedAlt,
                });
            }
        }
        // 7. Period start tracking (#18)
        if (/\b(?:my\s+period|period\s+(?:is\s+)?going\s+on|started\s+my\s+period|got\s+my\s+period|period\s+aaya|menstruation|on\s+my\s+period)\b/i.test(lower)) {
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'track_period',
                targetDateHint: dateHint,
            });
        }
        // 8. Skin type update (#20)
        const skinMatch = lower.match(/\b(?:i\s+have\s+(?:a\s+)?|my\s+skin\s+(?:is|type\s+is)\s+)(dry|oily|combination|sensitive|normal)(?:\s+skin)?\b/i);
        if (skinMatch) {
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'update_skin_type',
                skinType: skinMatch[1],
            });
        }
        // 9. Weight change question (#16) OR weekly/monthly/few-days/sleep analytics (#12)
        if (/\bhow\s+much\s+weight\b.*\b(gain|lose|lost|gained|change|week|month)\b|\bweight\s+(?:gain|loss|change|progress|stats)\b.*\b(last\s+week|this\s+week|month)\b/i.test(lower)) {
            const summary = await this.queryScopedSummary({
                userId: params.userId,
                period: /\bmonth|30\b/i.test(lower) ? 'month' : 'weight_week',
                clientRecentSleep: params.activityContext?.recentSleep,
            });
            return {
                handled: true,
                promptDirective: `\n[ON-DEMAND WEIGHT PROGRESS QUERY RESULT]: ${summary.coachingSummaryText}\nMetrics: ${JSON.stringify(summary.weightSummary || summary.metrics)}`,
                customStyleRule: `2. Answer directly using ONLY the fetched numbers above, explain any trend/missed weigh-ins, and give 1 practical tip. Keep to 2-3 crisp sentences.`,
            };
        }
        const isExplicitSleepLogRequest = /\b(log|update|record|add|save|set)\s+(?:my\s+)?sleep\b|\bslept\s+(?:from|at|for)\b|\bwoke\s+up\s+at\b/i.test(lower);
        const isSleepAnalyticsAsk = !isExplicitSleepLogRequest &&
            /\b(sleep|neend)\b/i.test(lower) &&
            /\b(last\s+(?:few|\d+|several)?\s*days?|past\s+(?:few|\d+|several)?\s*days?|recent|weekly|monthly|this\s+weeks?['’]?s?|last\s+weeks?['’]?s?|last\s+night|how\s+(?:was|is|did)|say\s+about|analytics|summary|review|stats|pattern|rhythm|recovery|score|average)\b/i.test(lower);
        const isGeneralAnalyticsAsk = /\b(monthly|30[- ]?day|weekly|weeks?['’]?s?|this\s+month|last\s+month|last\s+weeks?['’]?s?|this\s+weeks?['’]?s?|last\s+(?:few|\d+)\s*days?|past\s+(?:few|\d+)\s*days?)\b.*\b(summary|report|review|analytics|progress|stats|how\s+did\s+i|how\s+was|say\s+about)\b|\b(?:summary|analytics|how\s+did\s+i\s+do|say\s+about)\b.*\b(yesterday|last\s+weeks?['’]?s?|last\s+(?:few|\d+)\s*days?|month|today|this\s+weeks?['’]?s?)\b/i.test(lower);
        if (isSleepAnalyticsAsk || isGeneralAnalyticsAsk) {
            const periodType = /\b(month|30[- ]?day)\b/i.test(lower)
                ? 'month'
                : dateHint && !/\b(week|few|days)\b/i.test(lower)
                    ? 'day'
                    : 'week';
            const targetIso = dateHint ? routinePlanStoreService_js_1.RoutinePlanStoreService.resolveTargetDateIso(dateHint, todayIso, preferPast || true) : todayIso;
            const summary = await this.queryScopedSummary({
                userId: params.userId,
                period: periodType,
                targetDateIso: targetIso,
                focus: isSleepAnalyticsAsk ? 'sleep' : 'overall',
                clientRecentSleep: params.activityContext?.recentSleep,
            });
            return {
                handled: true,
                promptDirective: `\n[ON-DEMAND SCOPED ANALYTICS (${summary.periodLabel})]: ${summary.coachingSummaryText}\nSleep: ${JSON.stringify(summary.sleepSummary || 'none')}\nFailures/Misses: ${summary.failuresAndGaps.join(' | ')}\nCould have done more: ${summary.improvementsToDo.join(' | ')}`,
                customStyleRule: `2. You HAVE direct access to the fetched ${summary.periodLabel} database query above — NEVER claim you only see 7 days or cannot build a monthly summary. Use the real fetched ${isSleepAnalyticsAsk ? 'sleep nights, hours, and bedtimes' : 'sleep, weight, caffeine, steps, nutrition & workout records'} above to explain what went well, where they fell short, and 1 concrete next step in 3-4 crisp sentences.`,
            };
        }
        // 9.5 Explicit Profile Update (diet preference / allergies / intolerances) OR Compound "Change profile ... and add these ..."
        const profChanges = extractProfileChangesFromText(lower);
        const hasProfileMutation = Boolean(profChanges.dietType ||
            profChanges.removeAllergiesOrIntolerances.length > 0 ||
            profChanges.clearAllergies ||
            profChanges.clearIntolerances);
        if (hasProfileMutation) {
            const recentUserMsgs = (params.cleanHistory || [])
                .filter((h) => h.role === 'user')
                .slice(-4)
                .map((h) => h.content || '');
            const priorFoodReq = [...recentUserMsgs]
                .reverse()
                .find((t) => /\b(pizza|burger|chowm|golgapp|sushi|da+l\s*ba+t|japanese|junk\s*food|diet|meal|dinner|lunch|breakfast|snack|add|routine)\b/i.test(t) &&
                !/\b(profile|lactose\s+intoleran|not\s+lactose|change\s+my\s+profile)\b/i.test(t));
            const wantsAlsoAddFoods = /\b(?:add\s+(?:these|those|them|it|that)|then\s+add)\b/i.test(lower) ||
                /\b(pizza|burger|chowm|golgapp|sushi|da+l\s*ba+t|japanese|junk\s*food)\b/i.test(lower);
            if (wantsAlsoAddFoods && (priorFoodReq || /\b(pizza|burger|chowm|golgapp|sushi|da+l\s*ba+t)\b/i.test(lower))) {
                const dishDetails = priorFoodReq ? `${priorFoodReq} (${msg})` : msg;
                const histHint = priorFoodReq ? extractDateHintFromText(priorFoodReq).hint : '';
                return this.executeRoutineMutation({
                    userId: params.userId,
                    actionType: 'update_meals',
                    targetDateHint: dateHint || histHint,
                    mergeItems: true,
                    overrideRestrictions: true,
                    details: dishDetails,
                    dietTypeUpdate: profChanges.dietType,
                    removeAllergiesOrIntolerances: profChanges.removeAllergiesOrIntolerances,
                    clearAllergies: profChanges.clearAllergies,
                    clearIntolerances: profChanges.clearIntolerances,
                });
            }
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'update_profile',
                dietTypeUpdate: profChanges.dietType,
                removeAllergiesOrIntolerances: profChanges.removeAllergiesOrIntolerances,
                clearAllergies: profChanges.clearAllergies,
                clearIntolerances: profChanges.clearIntolerances,
                details: msg,
            });
        }
        // 10. Full 7-day weekly plan overhaul OR weekly workouts split OR weekly diet updates
        const mentionsWholeWeekSpan = /\b(?:entire|whole|full|complete|all|next|coming|7[- ]?day|weekly)\b.{0,35}\b(?:week|7\s*days?|days\s+of\s+(?:the\s+)?week)\b|\b(?:plan|build|create|generate|make|set|update|schedule|prepare|give)\b.{0,45}\b(?:entire|whole|full|7[- ]?day|weekly)\s*(?:week|plan|split|schedule|routine)\b|\b(?:all\s+(?:different\s+)?(?:parts|muscles?)\s+of\s+(?:my|the)\s+body|all\s+body\s*parts)\b.{0,45}\b(?:week|routine|split|days)\b|\b(?:entire\s+week|whole\s+week|for\s+(?:the\s+)?(?:entire|whole)\s+week|for\s+7\s*days)\b/i.test(lower);
        const isPastWeeklySummaryAsk = /\b(?:how\s+(?:did|many|much|was)|last\s+week|past\s+week|previous\s+week|summary|stats|progress|avg|average|report|sleep|slept|weight\s+(?:gain|lost)|already\s+drank|drinking\s+coffee\s+from\s+last\s+week)\b/i.test(lower);
        const hasWeeklyWorkoutWords = /\b(?:workouts?|exercises?|training|body\s*parts?|parts?\s+of\s+(?:my|the)\s+body|muscles?|split)\b/i.test(lower);
        const hasWeeklyMealWords = /\b(?:diets?|meals?|foods?|dishes?|nutrition|eating)\b/i.test(lower);
        if (mentionsWholeWeekSpan && !isPastWeeklySummaryAsk) {
            const isWeeklyMealsOnlyAsk = hasWeeklyMealWords && !hasWeeklyWorkoutWords;
            const isWeeklyWorkoutsOnlyAsk = hasWeeklyWorkoutWords && !hasWeeklyMealWords;
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'generate_weekly_plan',
                targetDateHint: dateHint,
                mealsOnly: isWeeklyMealsOnlyAsk,
                workoutsOnly: isWeeklyWorkoutsOnlyAsk,
                details: msg,
            });
        }
        // 10b. Context-aware date corrections & insistent follow-ups ("I said tommorow's not today's", "Just do it", "Okay i will eat it without ghee but add it there", "No there is paneer tikka and no daal bat", "create the routine")
        const recentUserHistory = (params.cleanHistory || [])
            .filter((h) => h.role === 'user')
            .slice(-5)
            .map((h) => h.content || '');
        const isDateCorrectionTurn = /\b(?:i\s+said|meant|for|not\s+today|not\s+tomorrow|instead\s+of\s+today)\b/i.test(lower) &&
            Boolean(dateHint);
        const isInsistOrMissingTurn = /^\s*(?:just\s+do\s+it|do\s+it(?:\s+anyway)?|please\s+do\s+it|add\s+(?:it|that|this|those|them)(?:\s+(?:anyway|please|now|there))?|ok(?:ay)?\s+add\s+it)\s*[!.]*$/i.test(lower) ||
            (/\b(?:add\s+(?:it|that|this|those|them)\s+(?:there|to|in|into|on)|without\s+ghee.{0,30}add|create\s+the\s+routine|no\s+da+l\s*ba+t|no\s+.*there|still\s+(?:shows?|showing|has|is)|didn'?t\s+(?:change|update))\b/i.test(lower) &&
                !/\b(steps|water|sleep|weight)\b/i.test(lower)) ||
            /^\s*(?:please\s+|can\s+you\s+)?(?:update|add|put|save|sync|apply|set|keep|make)\s+(?:it|this|that|those|them|(?:the\s+|these\s+|those\s+)?(?:diets?|meals?|foods?|dishes?|fruits?|workouts?|exercises?))\s+(?:in|to|into|on|there)(?:\s+(?:my\s+)?(?:today['’]?s?\s+|tomorrow['’]?s?\s+|tommorow['’]?s?\s+)?(?:routine|plan)(?:\s+plan)?)?\b/i.test(lower) ||
            /^\s*(?:update|apply|sync|save)\s+(?:in|to)\s+(?:my\s+)?routine\b/i.test(lower);
        if (isDateCorrectionTurn || isInsistOrMissingTurn) {
            const reversedUserMsgs = [...recentUserHistory].reverse();
            const priorActionTurn = reversedUserMsgs.find((t) => t.trim().toLowerCase() !== lower &&
                !/^\s*(?:just\s+do\s+it|do\s+it|add\s+(?:it|that|this|those|them)|i\s+said)\s*[!.]*$/i.test(t) &&
                /\b(workout|exercise|leg|abs|back|chest|arm|bicep|tricep|shoulder|yoga|meal|diet|food|dish|breakfast|lunch|dinner|snack|pizza|burger|chowm|golgapp|sushi|da+l\s*ba+t|japanese|junk|fruit|routine|plan)\b/i.test(t));
            if (priorActionTurn || /\b(da+l\s*ba+t|pizza|burger|chowm|golgapp|sushi)\b/i.test(lower)) {
                const combinedContext = [priorActionTurn || '', msg].filter(Boolean).join(' ');
                const resolvedHint = dateHint || (priorActionTurn ? extractDateHintFromText(priorActionTurn).hint : '');
                const isWorkoutContext = /\b(workouts?|exercises?|training|abs|back|chest|legs?|arms?|biceps?|triceps?|shoulders?|yoga|stretch|strength)\b/i.test(combinedContext) &&
                    !/\b(diets?|meals?|foods?|dishes?|fruits?|pizza|burger|chowm|golgapp|sushi|da+l\s*ba+t|ghee|dinner|lunch|breakfast|snack|paneer)\b/i.test(combinedContext);
                if (isWorkoutContext) {
                    return this.executeRoutineMutation({
                        userId: params.userId,
                        actionType: 'update_workout',
                        targetDateHint: resolvedHint,
                        details: combinedContext,
                    });
                }
                const explicitSlotInPrior = (0, mealRecommendationService_js_1.detectRequestedMealSlot)(priorActionTurn || msg);
                const additiveFood = !/\b(entire|complete|whole|full\s+day)\b/i.test(combinedContext) &&
                    explicitSlotInPrior === 'full_day';
                return this.executeRoutineMutation({
                    userId: params.userId,
                    actionType: 'update_meals',
                    targetDateHint: resolvedHint,
                    slot: explicitSlotInPrior,
                    mergeItems: additiveFood,
                    overrideRestrictions: true,
                    details: combinedContext,
                });
            }
        }
        // 11. Increase strength / intensity of workout (#7)
        if (/\b(?:increase|boost|raise|make\s+.*?(?:harder|heavier|stronger|more\s+intense))\b.{0,30}\b(?:str[ea]+ngth|intensity|workout|exercise|sets|reps|routine)\b/i.test(lower)) {
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'boost_workout',
                targetDateHint: dateHint,
                details: msg,
            });
        }
        const isPurePainOrFormQuestion = (/\b(pain|hurt|hurts|hurting|ache|aching|injur\w*|sore|stiff|dard|takleef)\b/i.test(lower) &&
            !/\b(change|update|modify|turn|plan|focus|set|customize|tailor|build|create|generate|give|suggest|recommend|workout\s+plan)\b/i.test(lower)) ||
            /^\s*(?:how\s+(?:to|do\s+i)|what\s+is\s+(?:the\s+)?proper|is\s+\w+\s+safe|why\s+does)\b/i.test(lower);
        // 12. Workout / Exercise routine plan updates (#1, #6, #9, including typo "tommorows" & replace/switch/convert)
        if (!isPurePainOrFormQuestion &&
            (/\b(?:change|update|modify|switch|replace|convert|swap|shift|make|turn|plan|focus|set|customize|tailor|build|create|generate|give|suggest|recommend|add|do|want|prefer)\b.{0,65}\b(?:workouts?|exercises?|training|yoga|stretching|abs|core|back|chest|legs?|arms?|biceps?|triceps?|shoulders?)\b|\b(?:tomorrow|tmrw|tommorow|tomorow|today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:'?s|’s)?\s+(?:workouts?|exercises?|training)\b|\b(?:workouts?|exercises?)\s+(?:plan|routine|for)\b|\b(?:back|abs|core|chest|leg|legs|arm|arms|biceps?|triceps?|shoulder|shoulders|full\s*body|upper\s*body|lower\s*body|muscle\s+gain|fat\s+loss)\s+(?:focused\s+)?(?:workouts?|exercises?|routine)\b/i.test(lower)) &&
            !/\b(meals?|breakfasts?|lunches?|dinners?|snacks?|diets?|foods?|dishes?|fruits?)\b/i.test(lower)) {
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'update_workout',
                targetDateHint: dateHint,
                details: msg,
            });
        }
        const isPastFoodIntakeOrQA = /\b(?:i\s+(?:just\s+)?(?:ate|eaten|had|finished|consumed|drank|took|grabbed)|already\s+(?:ate|had)|forgot\s+to\s+log|forget\s+to\s+log|maine\s+.*?(?:khaya|khayi|khaye|piya|liya)|slept\s+(?:from|at)|woke\s+up|soya\s+tha|log\s+(?:this|my|a|the)\s+(?:meal|food|breakfast|lunch|dinner|snack|apple|banana|fruit))\b/i.test(lower) ||
            /^\s*(?:how\s+many|how\s+much|kitn[aei]|is\s+\w+\s+good|are\s+\w+\s+good|can\s+i\s+eat|why\s+(?:do|should)|what\s+(?:is|are)\s+the\s+(?:calories|protein|carbs|benefits)|what\s+should\s+i\s+avoid)\b/i.test(lower) ||
            /\b(whey|creatine|protein\s+powder|supplement|medicine|tablet|dosage|prescription|lab\s+report)\b/i.test(lower);
        // 13. Food / Meal / Diet / Cuisine / Custom Dish updates directly into Routine Food card
        const isAdditiveFoodRequest = (/\b(?:suggest|add|include|put|recommend)\b.{0,45}\b(?:fruits?|berries|papaya|apple|banana|salad|smoothies?|sushi|pizza|burger|chowm\w*|gol\s*gapp\w*|pani\s*puri|da+l\s*ba+t\w*|momos?|fries|samosa|ramen|bento|japanese|italian|chinese|mexican)\b/i.test(lower) ||
            /^\s*(?:suggest|add|include)\s+(?:me\s+)?(?:some\s+)?(?:more\s+)?(?:fruits?|berries|salads?)\b/i.test(lower)) &&
            !/\b(?:entire|complete|whole|full\s+day)\b/i.test(lower);
        const isExplicitRoutineFoodMatch = isAdditiveFoodRequest ||
            /\b(?:change|update|replace|swap|refresh|give|switch|set|suggest|add|include|modify|build|create|make|plan|prepare|generate)\b.{0,80}\b(?:meals?|breakfasts?|lunches?|dinners?|snacks?|diets?(?:\s+plans?)?|meal\s*plans?|foods?(?:\s+recomm?[ae]nd\w*)?|dishes?|recomm?[ae]nd\w*\s+(?:foods?|dishes?|meals?)|fruits?|routine|plan)\b/i.test(lower) ||
            /\b(?:meals?|diets?|foods?|breakfasts?|lunches?|dinners?|snacks?|dishes?|junk\s+food\w*|japanese\s+food\w*)\s+(?:plans?|ideas?|options?|recomm?[ae]nd\w*)\b|\b(?:h[ie]+gh[- ]?prot[ei]+n|muscle\s*gain|weight\s*loss|fat\s*loss|healthy|junk\s+food|japanese|fast\s+food)\b.{0,30}\b(?:meals?|diets?|breakfasts?|lunches?|dinners?|snacks?|foods?|dishes?|routine|plan)\b|\b(?:non[- ]?veg\w*\s+diets?(?:\s+plans?)?|give\s+me\s+(?:a\s+)?non[- ]?veg\w*)\b/i.test(lower);
        const looksLikeFitnessOnly = /\b(workouts?|exercises?|training|legs?|abs|back|chest|arms?|yoga)\b/i.test(lower) &&
            !/\b(meals?|diets?|foods?|dishes?|breakfast|lunch|dinner|snack|pizza|burger|sushi|da+l|japanese|junk|fruit)\b/i.test(lower);
        if (!isPastFoodIntakeOrQA && !looksLikeFitnessOnly && isExplicitRoutineFoodMatch) {
            const isWholePlanOverhaul = /\b(?:entire|complete|whole|full\s*day|junk\s+food\w*\s+recommand\w*|meal\s*plan|diet\s*plan)\b/i.test(lower) &&
                !/\b(breakfast|lunch|dinner|snack)\b/i.test(lower);
            const explicitSlot = (0, mealRecommendationService_js_1.detectRequestedMealSlot)(msg);
            return this.executeRoutineMutation({
                userId: params.userId,
                actionType: 'update_meals',
                targetDateHint: dateHint,
                slot: explicitSlot,
                mergeItems: !isWholePlanOverhaul && explicitSlot === 'full_day',
                overrideRestrictions: true,
                details: msg,
            });
        }
        // 14. Structured LLM Intent Classifier Fallback: catches nuanced / misspelled / multi-turn routine or profile commands cleanly
        const maybeCommandOrFollowup = /\b(add|change|update|modify|make|set|create|put|remove|delete|replace|swap|switch|want|need|do\s+it|routine|plan|diet|food|meal|dinner|lunch|breakfast|snack|workout|exercise|profile|veg|non|allerg|intoleran|lactose|tomorrow|tommorow|today|not\s+today|there\s+is|no\s+)\b/i.test(lower) || msg.length <= 60;
        if (!isPurePainOrFormQuestion && !isPastFoodIntakeOrQA && maybeCommandOrFollowup) {
            const llmDecision = await this.classifyCoachCommandWithLlm({
                message: msg,
                cleanHistory: params.cleanHistory,
                todayIso,
            });
            if (llmDecision && llmDecision.intent !== 'none') {
                if (llmDecision.intent === 'update_workout') {
                    return this.executeRoutineMutation({
                        userId: params.userId,
                        actionType: 'update_workout',
                        targetDateHint: llmDecision.targetDateHint || dateHint,
                        details: llmDecision.details || msg,
                    });
                }
                if (llmDecision.intent === 'boost_workout') {
                    return this.executeRoutineMutation({
                        userId: params.userId,
                        actionType: 'boost_workout',
                        targetDateHint: llmDecision.targetDateHint || dateHint,
                        details: llmDecision.details || msg,
                    });
                }
                if (llmDecision.intent === 'update_meals') {
                    return this.executeRoutineMutation({
                        userId: params.userId,
                        actionType: 'update_meals',
                        targetDateHint: llmDecision.targetDateHint || dateHint,
                        slot: llmDecision.slot || 'full_day',
                        mergeItems: llmDecision.mergeMode === 'merge_items',
                        overrideRestrictions: true,
                        details: llmDecision.details || msg,
                        dietTypeUpdate: llmDecision.profileChanges?.diet_type || undefined,
                        removeAllergiesOrIntolerances: llmDecision.profileChanges?.remove_allergies_or_intolerances || undefined,
                    });
                }
                if (llmDecision.intent === 'generate_weekly_plan') {
                    return this.executeRoutineMutation({
                        userId: params.userId,
                        actionType: 'generate_weekly_plan',
                        targetDateHint: llmDecision.targetDateHint || dateHint,
                        mealsOnly: Boolean(llmDecision.mealsOnly),
                        workoutsOnly: Boolean(llmDecision.workoutsOnly),
                        details: llmDecision.details || msg,
                    });
                }
                if (llmDecision.intent === 'update_profile') {
                    return this.executeRoutineMutation({
                        userId: params.userId,
                        actionType: 'update_profile',
                        dietTypeUpdate: llmDecision.profileChanges?.diet_type || undefined,
                        removeAllergiesOrIntolerances: llmDecision.profileChanges?.remove_allergies_or_intolerances || undefined,
                        addAllergiesOrIntolerances: llmDecision.profileChanges?.add_allergies_or_intolerances || undefined,
                        skinType: llmDecision.profileChanges?.skin_type || undefined,
                        details: msg,
                    });
                }
            }
        }
        return null;
    }
    static async classifyCoachCommandWithLlm(params) {
        const recentTurns = (params.cleanHistory || [])
            .slice(-6)
            .map((h) => `${h.role}: ${String(h.content || '').slice(0, 180)}`)
            .join('\n');
        const classifierPrompt = `Classify if the user's message is a command, follow-up insistence, date correction, or preference change for Coach Mack's app state.
Today's date: ${params.todayIso}
Recent conversation:
${recentTurns || '(none)'}

Current user message: "${params.message}"

Return ONLY compact JSON:
{
  "intent": "none" | "update_workout" | "boost_workout" | "update_meals" | "generate_weekly_plan" | "update_profile",
  "targetDateHint": "today" | "tomorrow" | "YYYY-MM-DD" | "",
  "slot": "full_day" | "breakfast" | "lunch" | "snack" | "dinner",
  "mergeMode": "merge_items" | "single_slot" | "all_day",
  "mealsOnly": false,
  "workoutsOnly": false,
  "details": "concise exact dishes/focus requested (include context if current message says 'it/these/just do it/without ghee/not today')",
  "profileChanges": {
    "diet_type": null | "vegetarian" | "non_vegetarian" | "eggetarian" | "vegan",
    "remove_allergies_or_intolerances": [],
    "add_allergies_or_intolerances": [],
    "skin_type": null | "dry" | "oily" | "combination" | "sensitive" | "normal"
  }
}

Rules:
- General health Q&A ("how many calories in roti", "my knee hurts", "I ate lunch already") -> intent "none".
- Asking to add/change ANY food/dish/cuisine/junk food (even against restrictions) or insist/correct a routine meal -> "update_meals".
- Asking to plan/generate an entire week / 7-day plan / split across different body parts -> "generate_weekly_plan" (set "workoutsOnly": true when only asking for workouts/body parts, "mealsOnly": true when only asking for meals/diet).
- Asking to add/change ANY single-day workout/muscle focus or fix today vs tomorrow date for workout -> "update_workout".
- Asking to change saved diet type or remove/clear an allergy/intolerance -> "update_profile" (OR "update_meals" with profileChanges if also asking to add foods).`;
        const sarvamKey = (process.env.SARVAM_API_KEY || index_js_1.config.sarvam?.apiKey || '').trim();
        if (sarvamKey) {
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 5000);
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
                            { role: 'system', content: 'Return ONLY valid JSON.' },
                            { role: 'user', content: classifierPrompt },
                        ],
                        temperature: 0.1,
                        max_tokens: 450,
                    }),
                });
                clearTimeout(timer);
                if (resp.ok) {
                    const data = await resp.json();
                    const m = data?.choices?.[0]?.message || {};
                    const parsed = parseJsonCommandSafe(String(m.content || '')) ?? parseJsonCommandSafe(String(m.reasoning_content || ''));
                    if (parsed && typeof parsed.intent === 'string')
                        return parsed;
                }
            }
            catch { }
        }
        if (index_js_1.config.gemini?.apiKey) {
            try {
                const ai = new genai_1.GoogleGenAI({ apiKey: index_js_1.config.gemini.apiKey });
                const resp = await ai.models.generateContent({
                    model: index_js_1.config.gemini.model || 'gemini-2.5-flash',
                    contents: classifierPrompt,
                    config: { temperature: 0.1, maxOutputTokens: 450, responseMimeType: 'application/json' },
                });
                const parsed = parseJsonCommandSafe(resp.text || '');
                if (parsed && typeof parsed.intent === 'string')
                    return parsed;
            }
            catch { }
        }
        return null;
    }
}
exports.CoachActionService = CoachActionService;

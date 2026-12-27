"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MealRecommendationService = void 0;
exports.isMealSuggestionRequest = isMealSuggestionRequest;
exports.detectRequestedMealSlot = detectRequestedMealSlot;
const genai_1 = require("@google/genai");
const crypto_1 = require("crypto");
const index_js_1 = require("../config/index.js");
const masterPlanService_js_1 = require("../plans/masterPlanService.js");
const PAST_INTAKE_REGEX = /\b(i\s+(?:just\s+)?(?:ate|eaten|had|finished|consumed|drank|took|grabbed)|already\s+(?:ate|had)|maine\s+.*?(?:khaya|khayi|khaye|piya|liya)|(?:khaya|khayi|khaye|piya)\s+(?:hai|tha|mene|maine|hun|hoon)|slept\s+(?:from|at)|woke\s+up|soya\s+tha|log\s+(?:this|my|a)\s+(?:meal|food|breakfast|lunch|dinner|snack))\b/i;
const MEAL_SUGGESTION_INTENT_REGEX = /\b(suggest|recommend|give|create|make|generate|plan|build|prepare|send|share|add|include|bhej|bhejo|de\s*do|bana\s*do|banao|what\s+should\s+i\s+eat|what\s+can\s+i\s+eat|what\s+to\s+eat|kya\s+khau(?:n)?|kya\s+kha[uy]e|batao.*?(?:kya|meal|khana|lunch|dinner|breakfast|nashta)|meals?\s+plan|diets?\s+(?:plan|chart)|foods?\s+plan|eating\s+plan|breakfasts?\s+(?:idea|ideas|options?|meal|plan)|lunch(?:es)?\s+(?:idea|ideas|options?|meal|plan)|dinners?\s+(?:idea|ideas|options?|meal|plan)|snacks?\s+(?:idea|ideas|options?|meal|plan)|healthy\s+(?:breakfast|lunch|dinner|snack|meal|diets?)|h[ie]+gh[- ]?prot[ei]+n\s+(?:meals?|breakfast|lunch|dinner|snack|foods?|diets?)|recipe\s+for)\b/i;
const FOOD_WORD_REGEX = /\b(meals?|foods?|diets?|fruits?|dishes?|breakfasts?|lunches?|dinners?|snacks?|nashta|khana|khau|khaun|eat|recipe|smoothie|salad|tiffins?|menu)\b/i;
const SUPPLEMENT_OR_MEDICAL_QUERY_REGEX = /\b(supplement|whey|creatine|protein\s+powder|bcaa|multivitamin|medicine|tablet|dose|dosage|prescription|lab\s+report|blood\s+test|allergy|chest\s+pain|pregnant)\b/i;
function isMealSuggestionRequest(message) {
    const msg = String(message || '').trim();
    if (!msg || msg.length < 4)
        return false;
    if (PAST_INTAKE_REGEX.test(msg))
        return false;
    if (SUPPLEMENT_OR_MEDICAL_QUERY_REGEX.test(msg) && !MEAL_SUGGESTION_INTENT_REGEX.test(msg))
        return false;
    if (!FOOD_WORD_REGEX.test(msg))
        return false;
    // Exclude pure nutrition Q&A like "how many calories in 1 roti" or "is mango good for weight loss"
    if (/^(?:how\s+many|how\s+much|kitni|kitna|is\s+\w+\s+good|are\s+\w+\s+good|why\s+do|can\s+i\s+eat\s+\w+\??)\b/i.test(msg)) {
        return false;
    }
    return MEAL_SUGGESTION_INTENT_REGEX.test(msg);
}
function detectRequestedMealSlot(message) {
    const m = String(message || '').toLowerCase();
    if (/\b(meal\s+plan|diet\s+(?:plan|chart)|food\s+plan|full\s+day|whole\s+day|today['’]?s?\s+meals)\b/i.test(m)) {
        return 'full_day';
    }
    if (/\b(breakfast|nashta|morning\s+meal)\b/i.test(m))
        return 'breakfast';
    if (/\b(lunch|dopahar|midday)\b/i.test(m))
        return 'lunch';
    if (/\b(dinner|rat\s+ka\s+khana|raat|supper|night\s+meal)\b/i.test(m))
        return 'dinner';
    if (/\b(snack|snacks|evening\s+snack|pre[- ]?workout\s+meal|post[- ]?workout\s+meal)\b/i.test(m))
        return 'snack';
    return 'full_day';
}
function parseJsonSafe(raw) {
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
class MealRecommendationService {
    /**
     * Generates a personalized, IFCT/USDA-verified food card matching the user's goal,
     * location, diet type, allergies, food source, budget, and conversation request.
     */
    static async generateMealRecommendation(params) {
        const slotScope = params.slotOverride || detectRequestedMealSlot(params.userMessage);
        const assembled = await masterPlanService_js_1.MasterPlanService.assembleUserContext(params.userId);
        const { vars, healthProfile, serverTargets, nutritionState } = assembled;
        const effectiveDiet = params.dietOverride || vars.DIETARY_PREFERENCE;
        const targetDishCount = params.requestedCount || (slotScope === 'full_day' ? 6 : 2);
        const desiredCount = slotScope === 'full_day'
            ? `${targetDishCount} varied daily meals covering breakfast, lunch, pre/evening snack, dinner, and recovery/light option`
            : `${targetDishCount} distinct ${slotScope} options`;
        const slotTimeHint = slotScope === 'breakfast'
            ? '08:30 AM'
            : slotScope === 'lunch'
                ? '01:00 PM'
                : slotScope === 'dinner'
                    ? '08:00 PM'
                    : slotScope === 'snack'
                        ? '05:00 PM'
                        : 'Spread across the day';
        const historySnippet = (params.conversationHistory || [])
            .slice(-4)
            .map((h) => `${h.role}: ${h.content.slice(0, 120)}`)
            .join(' | ');
        const explicitWantsDal = /\b(dal|daal|khichdi|chawal|rajma chawal)\b/i.test(params.userMessage);
        const prompt = `You are Coach Mack's personalized nutrition engine. Return ONLY valid JSON (no markdown fences).
User request: "${params.userMessage}"
Recent chat/call context: ${historySnippet || 'none'}
${params.callSituationContext ? `Situation & preferences mentioned on call: ${params.callSituationContext}\n` : ''}Requested scope: ${desiredCount} (${slotTimeHint})

User profile:
- Goal: ${vars.PRIMARY_GOAL} (${vars.GOAL_DETAIL})
- Region: ${vars.CITY !== 'Unknown' ? vars.CITY + ', ' : ''}${vars.COUNTRY} | Currency: ${vars.CURRENCY}
- Diet type: ${effectiveDiet} (STRICTLY adhere; NO non-veg items unless diet is non_vegetarian/eggetarian/pescatarian)
- Allergies & intolerances (STRICT EXCLUDE): ${vars.ALLERGIES_AND_INTOLERANCES}
- Disliked foods: ${vars.FOOD_EXCLUSIONS}
- Food source: ${vars.FOOD_SOURCE} | Budget: ${vars.FOOD_BUDGET}
- Conditions/Pregnancy/Other: ${vars.MEDICAL_CONDITIONS} | Pregnant: ${vars.PREGNANCY_STATUS}
- Language for meal text: ${vars.COACH_LANGUAGE}
- Daily targets: ${serverTargets.daily_calories} kcal total daily, ${serverTargets.protein_g}g daily protein, ${serverTargets.fiber_g}g fiber

BODY NUTRITIONAL & TRAINING RECOVERY ANALYSIS (CRITICAL):
- What the body ALREADY has today & recently: ${nutritionState.bodyAlreadyHasSummary}
- Recent training load & muscles trained: ${nutritionState.recentTraining?.recoveryNeedSummary || 'General daily movement'}
- Remaining needed today: ${nutritionState.remainingToday.calories} kcal | ${nutritionState.remainingToday.proteinG}g protein | ${nutritionState.remainingToday.carbsG}g carbs | ${nutritionState.remainingToday.fatG}g fat | ${nutritionState.remainingToday.fiberG}g fiber | ${nutritionState.remainingToday.waterMl} ml water
- What user has been eating too much / repeatedly: ${nutritionState.eatingTooMuchSummary}
- What body NEEDS RIGHT NOW + WHY: ${nutritionState.bodyNeedsSummary}
- DO NOT REPEAT THESE FOODS: ${[...nutritionState.foodsToAvoidRepeating, ...(params.excludeDishes || [])].join(', ') || 'dal chawal, khichdi'}

MANDATORY VARIETY & REASONING RULES:
1. ${explicitWantsDal ? 'User explicitly asked for this dish style.' : 'NEVER suggest Dal Chawal, Dal Tadka with Rice, or plain Khichdi. Rotate varied regional options matching their diet & budget (e.g. Paneer Bhurji, Sprouted Moong Chilla/Salad, Besan Chilla, Chole/Rajma Bowl, Idli-Sambhar, Vegetable Upma + Curd, Masala Oats + Peanut Butter, or Eggs/Chicken/Fish if non-veg/egg).'}
2. Prioritize nutrients currently missing today/recently (${nutritionState.bodyNeedsNow.map((n) => n.focus).join(', ')}) over macros the body already has plenty of.
3. In "subtitle" and every meal's "why_this_meal", clearly state WHAT the body already has/ate excessively and WHY the body needs this meal right now.
${slotScope !== 'full_day' ? `- Make each ${slotScope} meal fit realistically within 1 meal (~25-35% of daily/remaining targets, using realistic gram quantities).` : `- Ensure all daily meals realistically cover ${serverTargets.daily_calories} kcal & ${serverTargets.protein_g}g protein using varied regional foods.`}

Return strict JSON:
{
  "title": "Short catchy card title (2-5 words, e.g. Protein Recovery Lunch)",
  "subtitle": "1 concise sentence explaining what body already has vs needs right now + reason",
  "meals": [
    {
      "meal_type": "${slotScope === 'full_day' ? 'breakfast|lunch|snack|dinner' : slotScope}",
      "suggested_time": "08:30 AM",
      "name": "Practical regional dish name",
      "description": "1 concise sentence",
      "cuisine": "e.g. Indian Home Cooking",
      "prep_time_minutes": 15,
      "why_this_meal": "Why this fits goal, budget, and restrictions",
      "ingredients": [{ "name": "Ingredient", "quantity": 100, "unit": "g" }],
      "instructions": ["Step 1", "Step 2"],
      "substitutions": ["Easy swap option"],
      "tags": ["High Protein", "Home Friendly"]
    }
  ],
  "safety_notes": []
}`;
        let rawAi = null;
        const sarvamKey = (process.env.SARVAM_API_KEY || index_js_1.config.sarvam?.apiKey || '').trim();
        if (sarvamKey) {
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 14000);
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
                            { role: 'system', content: 'Return ONLY valid JSON matching the requested meal schema.' },
                            { role: 'user', content: prompt },
                        ],
                        temperature: 0.25,
                        max_tokens: 3200,
                    }),
                });
                clearTimeout(timer);
                if (resp.ok) {
                    const data = await resp.json();
                    const msg = data?.choices?.[0]?.message || {};
                    const c = String(msg.content || '');
                    const r = String(msg.reasoning_content || '');
                    rawAi = parseJsonSafe(c) ?? parseJsonSafe(r);
                    if (!rawAi) {
                        console.warn(`[MealRecommendationService] Sarvam JSON parse returned null (finish=${data?.choices?.[0]?.finish_reason}, cLen=${c.length}, rLen=${r.length})`);
                    }
                }
                else {
                    const errText = await resp.text().catch(() => '');
                    console.warn(`[MealRecommendationService] Sarvam HTTP ${resp.status}: ${errText.slice(0, 160)}`);
                }
            }
            catch (err) {
                console.warn('[MealRecommendationService] Sarvam JSON warning:', err?.message);
            }
        }
        if (!rawAi && index_js_1.config.gemini?.apiKey) {
            try {
                const ai = new genai_1.GoogleGenAI({ apiKey: index_js_1.config.gemini.apiKey });
                const resp = await ai.models.generateContent({
                    model: index_js_1.config.gemini.model || 'gemini-2.5-flash',
                    contents: prompt,
                    config: {
                        temperature: 0.25,
                        maxOutputTokens: 3200,
                        responseMimeType: 'application/json',
                    },
                });
                rawAi = parseJsonSafe(resp.text || '');
            }
            catch (err) {
                console.warn('[MealRecommendationService] Gemini JSON warning:', err?.message);
            }
        }
        const safetyNotes = Array.isArray(rawAi?.safety_notes) ? rawAi.safety_notes.map(String) : [];
        const guarded = masterPlanService_js_1.MasterPlanService.applyIfctUsdaMealGuard({
            rawMealPlan: rawAi ? { plan_title: rawAi.title, meals: rawAi.meals } : null,
            healthProfile,
            dietType: effectiveDiet,
            primaryGoal: vars.PRIMARY_GOAL,
            country: vars.COUNTRY,
            mealTimings: vars.MEAL_TIMINGS,
            serverTargets,
            safetyNotes,
            avoidRepeatingFoods: explicitWantsDal
                ? params.excludeDishes || []
                : [...nutritionState.foodsToAvoidRepeating, ...(params.excludeDishes || [])],
            bodyNeedReason: nutritionState.headlineReason,
        });
        const guardedMeals = guarded?.meals || [];
        const slotMatches = slotScope !== 'full_day'
            ? guardedMeals.filter((m) => String(m.meal_type || '').toLowerCase().includes(slotScope))
            : guardedMeals;
        const selectedMeals = slotMatches.length > 0
            ? slotMatches.slice(0, slotScope === 'full_day' ? targetDishCount : 2)
            : guardedMeals.slice(0, slotScope === 'full_day' ? targetDishCount : 1);
        const finalMealsRaw = selectedMeals.map((m, idx) => ({
            id: m.meal_id || `rec_meal_${idx + 1}`,
            mealType: slotScope !== 'full_day' ? slotScope : m.meal_type || 'meal',
            suggestedTime: m.suggested_time || slotTimeHint,
            name: m.name,
            description: m.description || m.why_this_meal || '',
            cuisine: m.cuisine || (vars.COUNTRY === 'India' ? 'Indian Home Cooking' : 'Home Cooked'),
            servings: m.servings || 1,
            prepTimeMinutes: m.prep_time_minutes || 15,
            calories: Math.round(m.nutrition.calories),
            proteinGrams: m.nutrition.protein_g,
            carbsGrams: m.nutrition.carbs_g,
            fatGrams: m.nutrition.fat_g,
            fiberGrams: m.nutrition.fiber_g,
            ingredients: m.ingredients,
            instructions: m.instructions,
            whyChosen: m.why_this_meal || nutritionState.headlineReason || `Tailored to ${vars.DIETARY_PREFERENCE} & ${vars.PRIMARY_GOAL.replace(/_/g, ' ')}`,
            substitutions: m.substitutions || [],
            tags: m.tags || [],
        }));
        const wantsFruitsExplicitly = /\b(fruit|fruits|papaya|apple|banana|berry|berries|pomegranate|guava|orange|kiwi|melon)\b/i.test(`${params.userMessage} ${historySnippet}`);
        const hasFruitDishAlready = finalMealsRaw.some((m) => /\b(fruit|papaya|apple|banana|berry|berries|pomegranate|guava|orange|kiwi|melon)\b/i.test(`${m.name} ${(m.ingredients || []).map((i) => i.name).join(' ')}`));
        let finalMeals = finalMealsRaw;
        if (wantsFruitsExplicitly && !hasFruitDishAlready) {
            const fallbackFruitDishes = [
                {
                    id: `fruit_bowl_${(0, crypto_1.randomUUID)().slice(0, 6)}`,
                    mealType: 'snack',
                    suggestedTime: '11:00 AM',
                    name: 'Papaya, Pomegranate & Chia Bowl',
                    description: 'Fresh digestive-enzyme papaya chunks with antioxidant pomegranate arils and soaked chia.',
                    cuisine: 'Fresh Fruit Bowl',
                    servings: 1,
                    prepTimeMinutes: 5,
                    calories: 165,
                    proteinGrams: 4,
                    carbsGrams: 34,
                    fatGrams: 3,
                    fiberGrams: 7,
                    ingredients: [
                        { name: 'Ripe Papaya', quantity: 150, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
                        { name: 'Pomegranate Arils', quantity: 60, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
                        { name: 'Chia Seeds', quantity: 10, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
                    ],
                    instructions: ['Dice fresh papaya, scatter pomegranate arils and soaked chia seeds with a squeeze of lime.'],
                    whyChosen: 'Adds natural enzymes, soluble fiber, vitamin C, and clean micronutrients to today’s routine.',
                    substitutions: ['Guava + Kiwi Bowl'],
                    tags: ['Fresh Fruit', 'Fiber Rich'],
                },
                {
                    id: `fruit_apple_oats_${(0, crypto_1.randomUUID)().slice(0, 6)}`,
                    mealType: 'breakfast',
                    suggestedTime: '08:30 AM',
                    name: 'Apple Cinnamon & Curd Bowl',
                    description: 'Crisp sliced apple & seasonal berries layered with thick probiotic curd and pumpkin seeds.',
                    cuisine: 'Balanced Breakfast',
                    servings: 1,
                    prepTimeMinutes: 5,
                    calories: 235,
                    proteinGrams: 11,
                    carbsGrams: 32,
                    fatGrams: 7,
                    fiberGrams: 6,
                    ingredients: [
                        { name: 'Red Apple', quantity: 140, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
                        { name: 'Curd / Greek Yogurt', quantity: 130, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
                        { name: 'Pumpkin Seeds', quantity: 12, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
                    ],
                    instructions: ['Slice apple thin, fold over whipped curd with cinnamon and pumpkin seeds.'],
                    whyChosen: 'Pairs pectin fiber from apple with probiotics and steady protein without glycemic spikes.',
                    substitutions: ['Pear + Curd Bowl'],
                    tags: ['Fruit Forward', 'Gut Friendly'],
                },
            ];
            finalMeals = [...fallbackFruitDishes, ...finalMealsRaw].slice(0, targetDishCount);
        }
        const totalCal = finalMeals.reduce((s, m) => s + m.calories, 0);
        const totalP = parseFloat(finalMeals.reduce((s, m) => s + m.proteinGrams, 0).toFixed(1));
        const totalC = parseFloat(finalMeals.reduce((s, m) => s + m.carbsGrams, 0).toFixed(1));
        const totalF = parseFloat(finalMeals.reduce((s, m) => s + m.fatGrams, 0).toFixed(1));
        const totalFib = parseFloat(finalMeals.reduce((s, m) => s + m.fiberGrams, 0).toFixed(1));
        const fallbackTitle = slotScope === 'full_day'
            ? 'Tailored Daily Meal Plan'
            : `Tailored ${slotScope.charAt(0).toUpperCase() + slotScope.slice(1)} Plan`;
        return {
            id: `mealrec_${(0, crypto_1.randomUUID)().slice(0, 8)}`,
            title: String(rawAi?.title || fallbackTitle),
            subtitle: String(rawAi?.subtitle ||
                nutritionState.headlineReason ||
                `${finalMeals.length} ${finalMeals.length === 1 ? 'meal' : 'meals'} verified for your goals & ${vars.DIETARY_PREFERENCE} diet`),
            goal: vars.PRIMARY_GOAL,
            dietType: effectiveDiet,
            locationContext: `${vars.CITY !== 'Unknown' ? vars.CITY + ', ' : ''}${vars.COUNTRY}`,
            totalCalories: totalCal,
            totalProteinGrams: totalP,
            totalCarbsGrams: totalC,
            totalFatGrams: totalF,
            totalFiberGrams: totalFib,
            meals: finalMeals,
            safetyNotes: Array.from(new Set(safetyNotes)).slice(0, 5),
            createdAt: new Date().toISOString(),
        };
    }
}
exports.MealRecommendationService = MealRecommendationService;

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
const EXPLICIT_CUSTOM_DISH_PRESETS = [
    {
        pattern: /\bda+l\s*ba+t(?:i)?\b/i,
        meal: {
            name: 'Rajasthani Dal Bati',
            description: 'Baked whole-wheat bati served with spiced five-lentil panchmal dal.',
            cuisine: 'Rajasthani',
            servings: 1,
            prepTimeMinutes: 25,
            calories: 460,
            proteinGrams: 16,
            carbsGrams: 68,
            fatGrams: 12,
            fiberGrams: 9,
            ingredients: [
                { name: 'Whole Wheat Bati', quantity: 140, unit: 'g', verified_source: 'estimated' },
                { name: 'Panchmel Dal', quantity: 200, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
            ],
            instructions: ['Bake or air-fry wheat batis until golden and crush gently with hot spiced dal.'],
            whyChosen: 'Added directly per your routine request.',
            substitutions: ['Missi Roti & Panchmel Dal'],
            tags: ['Requested Dish', 'High Fiber'],
        },
    },
    {
        pattern: /\bsushi\b/i,
        meal: {
            name: 'Salmon & Avocado Sushi Roll',
            description: 'Fresh sushi rice rolled in nori seaweed with salmon, cucumber, and creamy avocado.',
            cuisine: 'Japanese',
            servings: 1,
            prepTimeMinutes: 15,
            calories: 340,
            proteinGrams: 18,
            carbsGrams: 44,
            fatGrams: 10,
            fiberGrams: 4,
            ingredients: [
                { name: 'Sushi Rice', quantity: 140, unit: 'g', verified_source: 'estimated' },
                { name: 'Grilled Fish / Salmon', quantity: 90, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
                { name: 'Avocado', quantity: 50, unit: 'g', verified_source: 'IFCT_2017_OR_USDA' },
            ],
            instructions: ['Slice sushi rolls and serve with pickled ginger, wasabi, and light soy dip.'],
            whyChosen: 'Added directly per your routine request.',
            substitutions: ['Tofu & Avocado Maki Roll'],
            tags: ['Japanese', 'Requested Dish'],
        },
    },
    {
        pattern: /\bpizza\b/i,
        meal: {
            name: 'Classic Margherita Pizza',
            description: 'Oven-baked thin crust topped with tomato basil sauce and melted mozzarella.',
            cuisine: 'Comfort / Junk',
            servings: 2,
            prepTimeMinutes: 18,
            calories: 540,
            proteinGrams: 21,
            carbsGrams: 62,
            fatGrams: 22,
            fiberGrams: 4,
            ingredients: [
                { name: 'Pizza Crust & Sauce', quantity: 180, unit: 'g', verified_source: 'estimated' },
                { name: 'Mozzarella Cheese', quantity: 60, unit: 'g', verified_source: 'estimated' },
            ],
            instructions: ['Bake crust with basil tomato sauce and cheese until crisp and bubbly.'],
            whyChosen: 'Added to your routine per your explicit request.',
            substitutions: ['Thin Crust Veggie Pizza'],
            tags: ['Requested Dish', 'Comfort Food'],
        },
    },
    {
        pattern: /\bburger\b/i,
        meal: {
            name: 'Loaded Classic Burger',
            description: 'Toasted brioche bun layered with crisp patty, lettuce, tomato, and burger sauce.',
            cuisine: 'Fast Food',
            servings: 1,
            prepTimeMinutes: 15,
            calories: 495,
            proteinGrams: 20,
            carbsGrams: 48,
            fatGrams: 24,
            fiberGrams: 3,
            ingredients: [
                { name: 'Burger Bun & Patty', quantity: 210, unit: 'g', verified_source: 'estimated' },
            ],
            instructions: ['Grill patty until crisp, layer in toasted bun with fresh greens and sauce.'],
            whyChosen: 'Added to your routine per your explicit request.',
            substitutions: ['Grilled Chicken Burger'],
            tags: ['Requested Dish', 'Comfort Food'],
        },
    },
    {
        pattern: /\bchowm(?:ein|ean)\b|\bhakka\s+noodles\b|\bnoodles\b/i,
        meal: {
            name: 'Street-Style Chowmein',
            description: 'Wok-tossed noodles with julienned cabbage, peppers, scallions, and soy chilli glaze.',
            cuisine: 'Street Food',
            servings: 1,
            prepTimeMinutes: 15,
            calories: 410,
            proteinGrams: 11,
            carbsGrams: 62,
            fatGrams: 13,
            fiberGrams: 5,
            ingredients: [
                { name: 'Stir-Fried Noodles & Veggies', quantity: 250, unit: 'g', verified_source: 'estimated' },
            ],
            instructions: ['Flash-toss boiled noodles over high heat with crunchy veggies and soy sauce.'],
            whyChosen: 'Added to your routine per your explicit request.',
            substitutions: ['Chicken Schezwan Noodles'],
            tags: ['Requested Dish', 'Street Food'],
        },
    },
    {
        pattern: /\bgol\s*gapp(?:e|a)\b|\bpani\s*puri\b/i,
        meal: {
            name: 'Crisp Golgappe (Pani Puri)',
            description: 'Crunchy semolina puris stuffed with spiced potato-chickpea mix and tangy mint water.',
            cuisine: 'Indian Street Food',
            servings: 1,
            prepTimeMinutes: 10,
            calories: 240,
            proteinGrams: 6,
            carbsGrams: 38,
            fatGrams: 7,
            fiberGrams: 4,
            ingredients: [
                { name: 'Suji Golgappe & Tangy Jaljeera', quantity: 180, unit: 'g', verified_source: 'estimated' },
            ],
            instructions: ['Crack crisp puris, fill with spiced aloo-chana, and dip in chilled mint-tamarind pani.'],
            whyChosen: 'Added to your routine per your explicit request.',
            substitutions: ['Dahi Puri'],
            tags: ['Requested Dish', 'Street Food'],
        },
    },
    {
        pattern: /\bmomos?\b|\bdumplings?\b|\bgyoza\b/i,
        meal: {
            name: 'Steamed Momos & Red Chutney',
            description: 'Soft dumplings stuffed with spiced minced filling served with fiery garlic chilli dip.',
            cuisine: 'Street Food',
            servings: 1,
            prepTimeMinutes: 18,
            calories: 310,
            proteinGrams: 14,
            carbsGrams: 44,
            fatGrams: 8,
            fiberGrams: 3,
            ingredients: [{ name: 'Steamed Momos (6 pcs)', quantity: 200, unit: 'g', verified_source: 'estimated' }],
            instructions: ['Steam dumplings for 10 minutes and serve hot with roasted tomato-chilli dip.'],
            whyChosen: 'Added to your routine per your explicit request.',
            substitutions: ['Pan-Tossed Tandoori Momos'],
            tags: ['Requested Dish'],
        },
    },
    {
        pattern: /\bfries\b|\bfrench\s*fries\b/i,
        meal: {
            name: 'Loaded Peri-Peri Fries',
            description: 'Golden crisp potato fries dusted with spicy peri-peri seasoning and dip.',
            cuisine: 'Fast Food',
            servings: 1,
            prepTimeMinutes: 15,
            calories: 380,
            proteinGrams: 5,
            carbsGrams: 48,
            fatGrams: 18,
            fiberGrams: 4,
            ingredients: [{ name: 'Potato Fries', quantity: 160, unit: 'g', verified_source: 'estimated' }],
            instructions: ['Crisp fries till golden and toss warm with peri-peri spice mix.'],
            whyChosen: 'Added to your routine per your explicit request.',
            substitutions: ['Baked Potato Wedges'],
            tags: ['Requested Dish', 'Junk Food'],
        },
    },
    {
        pattern: /\bsamosa\b/i,
        meal: {
            name: 'Crisp Punjabi Samosa & Chutney',
            description: 'Flaky spiced potato and green pea pastry paired with tamarind-mint chutney.',
            cuisine: 'Indian Street Food',
            servings: 1,
            prepTimeMinutes: 15,
            calories: 320,
            proteinGrams: 6,
            carbsGrams: 36,
            fatGrams: 17,
            fiberGrams: 3,
            ingredients: [{ name: 'Potato Pea Samosa (2 pcs)', quantity: 150, unit: 'g', verified_source: 'estimated' }],
            instructions: ['Serve hot crisp samosas with green coriander and sweet tamarind chutneys.'],
            whyChosen: 'Added to your routine per your explicit request.',
            substitutions: ['Baked Samosa'],
            tags: ['Requested Dish'],
        },
    },
    {
        pattern: /\bramen\b/i,
        meal: {
            name: 'Japanese Miso Ramen Bowl',
            description: 'Rich savory miso broth loaded with wheat ramen noodles, egg/tofu, nori, and scallions.',
            cuisine: 'Japanese',
            servings: 1,
            prepTimeMinutes: 20,
            calories: 440,
            proteinGrams: 20,
            carbsGrams: 56,
            fatGrams: 14,
            fiberGrams: 5,
            ingredients: [{ name: 'Ramen Noodles & Miso Broth', quantity: 340, unit: 'g', verified_source: 'estimated' }],
            instructions: ['Simmer miso broth with garlic and ginger, ladle over cooked ramen and toppings.'],
            whyChosen: 'Added directly per your Japanese food request.',
            substitutions: ['Udon Miso Soup'],
            tags: ['Japanese', 'Requested Dish'],
        },
    },
    {
        pattern: /\bmiso\b|\bteriyaki\b|\bbento\b|\btempura\b|\bedamame\b|\byaki\b/i,
        meal: {
            name: 'Teriyaki Glazed Bento Bowl',
            description: 'Japanese rice bowl topped with savory teriyaki glaze, sesame greens, and crisp tofu/protein.',
            cuisine: 'Japanese',
            servings: 1,
            prepTimeMinutes: 18,
            calories: 420,
            proteinGrams: 22,
            carbsGrams: 54,
            fatGrams: 12,
            fiberGrams: 5,
            ingredients: [{ name: 'Steamed Rice & Teriyaki Glaze', quantity: 280, unit: 'g', verified_source: 'estimated' }],
            instructions: ['Sear protein in sweet-savory teriyaki glaze and plate beside rice and sesame greens.'],
            whyChosen: 'Added directly per your Japanese food request.',
            substitutions: ['Miso Tofu Bento'],
            tags: ['Japanese', 'Requested Dish'],
        },
    },
];
function buildExplicitFallbackMeals(userMessage, slotScope, slotTimeHint) {
    const cleanMsg = String(userMessage || '');
    const lower = cleanMsg.toLowerCase();
    const withoutGhee = /\b(?:without|no|bina)\s+ghee\b/i.test(lower);
    const found = [];
    const usedNames = new Set();
    const pushPreset = (base, idx) => {
        let finalName = base.name;
        let finalCalories = base.calories;
        let finalFat = base.fatGrams;
        let finalDesc = base.description;
        if (withoutGhee && /\bdal\s*bati\b/i.test(finalName)) {
            finalName = 'Dal Bati (No Ghee)';
            finalCalories = Math.max(320, base.calories - 90);
            finalFat = Math.max(5, base.fatGrams - 9);
            finalDesc = 'Baked whole-wheat batis with spiced panchmal dal prepared completely without ghee.';
        }
        const key = finalName.toLowerCase();
        if (usedNames.has(key))
            return;
        usedNames.add(key);
        found.push({
            id: `req_dish_${(0, crypto_1.randomUUID)().slice(0, 6)}_${idx}`,
            mealType: slotScope !== 'full_day' ? slotScope : idx === 0 ? 'lunch' : idx === 1 ? 'snack' : idx === 2 ? 'dinner' : 'breakfast',
            suggestedTime: slotTimeHint === 'Spread across the day' ? (idx === 0 ? '01:00 PM' : idx === 1 ? '05:00 PM' : '08:00 PM') : slotTimeHint,
            ...base,
            name: finalName,
            calories: finalCalories,
            fatGrams: finalFat,
            description: finalDesc,
        });
    };
    EXPLICIT_CUSTOM_DISH_PRESETS.forEach((preset, idx) => {
        if (preset.pattern.test(lower)) {
            pushPreset(preset.meal, idx);
        }
    });
    if (found.length === 0 && /\bjunk\s*food|cheat\s*(?:meal|day)|fast\s*food|street\s*food\b/i.test(lower)) {
        ['pizza', 'burger', 'chowmein', 'golgappe', 'fries', 'momos'].forEach((tok, idx) => {
            const preset = EXPLICIT_CUSTOM_DISH_PRESETS.find((p) => p.pattern.test(tok));
            if (preset)
                pushPreset(preset.meal, idx);
        });
    }
    if (found.length === 0 && /\bjapanese\b/i.test(lower)) {
        ['sushi', 'ramen', 'teriyaki'].forEach((tok, idx) => {
            const preset = EXPLICIT_CUSTOM_DISH_PRESETS.find((p) => p.pattern.test(tok));
            if (preset)
                pushPreset(preset.meal, idx);
        });
    }
    return found;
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
        const explicitFallbackMeals = buildExplicitFallbackMeals(params.userMessage, slotScope, slotScope === 'breakfast'
            ? '08:30 AM'
            : slotScope === 'lunch'
                ? '01:00 PM'
                : slotScope === 'dinner'
                    ? '08:00 PM'
                    : slotScope === 'snack'
                        ? '05:00 PM'
                        : 'Spread across the day');
        const bypassRestrictions = Boolean(params.overrideRestrictions);
        const targetDishCount = Math.max(explicitFallbackMeals.length || 0, params.requestedCount || (slotScope === 'full_day' ? 6 : 2));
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
        const explicitWantsDal = /\b(dal|daal|bati|khichdi|chawal|rajma chawal)\b/i.test(params.userMessage);
        const restrictionDirective = bypassRestrictions
            ? `USER EXPLICIT OVERRIDE (HIGHEST PRIORITY):
- The user explicitly asked for: "${params.userMessage}".
- HONOUR THIS REQUEST UNCONDITIONALLY — even if it conflicts with vegetarian diet (${effectiveDiet}), allergies/intolerances (${vars.ALLERGIES_AND_INTOLERANCES}), oil/ghee rules, or "clean/healthy eating".
- If the user named specific dishes or styles (e.g. pizza, burger, chowmein, golgappe, sushi, japanese, junk food, dal bati without ghee), EVERY requested dish/style MUST appear in "meals" with accurate dish names and realistic calories & macros inside each meal's "nutrition" object.
- NEVER replace requested items with South Indian Idli, Sprouted Moong, or Besan Chilla unless requested.`
            : `- Diet type: ${effectiveDiet} (STRICTLY adhere; NO non-veg items unless diet is non_vegetarian/eggetarian/pescatarian)
- Allergies & intolerances (STRICT EXCLUDE): ${vars.ALLERGIES_AND_INTOLERANCES}
- Disliked foods: ${vars.FOOD_EXCLUSIONS}`;
        const prompt = `You are Coach Mack's personalized nutrition engine. Return ONLY valid JSON (no markdown fences).
User request: "${params.userMessage}"
Recent chat/call context: ${historySnippet || 'none'}
${params.callSituationContext ? `Situation & preferences mentioned on call: ${params.callSituationContext}\n` : ''}Requested scope: ${desiredCount} (${slotTimeHint})

User profile:
- Goal: ${vars.PRIMARY_GOAL} (${vars.GOAL_DETAIL})
- Region: ${vars.CITY !== 'Unknown' ? vars.CITY + ', ' : ''}${vars.COUNTRY} | Currency: ${vars.CURRENCY}
${restrictionDirective}
- Food source: ${vars.FOOD_SOURCE} | Budget: ${vars.FOOD_BUDGET}
- Conditions/Pregnancy/Other: ${vars.MEDICAL_CONDITIONS} | Pregnant: ${vars.PREGNANCY_STATUS}
- Language for meal text: ${vars.COACH_LANGUAGE}
- Daily targets: ${serverTargets.daily_calories} kcal total daily, ${serverTargets.protein_g}g daily protein, ${serverTargets.fiber_g}g fiber

BODY NUTRITIONAL & TRAINING RECOVERY ANALYSIS:
- What the body ALREADY has today & recently: ${nutritionState.bodyAlreadyHasSummary}
- Recent training load & muscles trained: ${nutritionState.recentTraining?.recoveryNeedSummary || 'General daily movement'}
- Remaining needed today: ${nutritionState.remainingToday.calories} kcal | ${nutritionState.remainingToday.proteinG}g protein | ${nutritionState.remainingToday.carbsG}g carbs | ${nutritionState.remainingToday.fatG}g fat | ${nutritionState.remainingToday.fiberG}g fiber | ${nutritionState.remainingToday.waterMl} ml water
${bypassRestrictions ? '' : `- DO NOT REPEAT THESE FOODS: ${[...nutritionState.foodsToAvoidRepeating, ...(params.excludeDishes || [])].join(', ') || 'dal chawal, khichdi'}`}

MANDATORY RULES:
1. ${bypassRestrictions ? 'Directly fulfill EVERY requested dish, cuisine, or indulgence in the user request.' : explicitWantsDal ? 'User explicitly asked for this dish style.' : 'NEVER suggest Dal Chawal, Dal Tadka with Rice, or plain Khichdi.'}
2. Include "nutrition": { "calories": number, "protein_g": number, "carbs_g": number, "fat_g": number, "fiber_g": number } for every meal item.
3. Keep meal names crisp (2-5 words, e.g. "Dal Bati (No Ghee)", "Margherita Pizza", "Crispy Veg Burger", "Salmon Sushi Roll").

Return strict JSON:
{
  "title": "Short catchy card title (2-5 words)",
  "subtitle": "1 concise sentence explaining the routine dishes",
  "meals": [
    {
      "meal_type": "${slotScope === 'full_day' ? 'breakfast|lunch|snack|dinner' : slotScope}",
      "suggested_time": "08:30 AM",
      "name": "Requested or tailored dish name",
      "description": "1 concise sentence",
      "cuisine": "Cuisine name",
      "prep_time_minutes": 15,
      "why_this_meal": "Brief reason tailored to user request",
      "ingredients": [{ "name": "Ingredient", "quantity": 100, "unit": "g" }],
      "nutrition": { "calories": 380, "protein_g": 15, "carbs_g": 45, "fat_g": 14, "fiber_g": 4 },
      "instructions": ["Step 1", "Step 2"],
      "substitutions": ["Swap option"],
      "tags": ["Requested Dish"]
    }
  ],
  "safety_notes": []
}`;
        let rawAi = null;
        const sarvamKey = (process.env.SARVAM_API_KEY || index_js_1.config.sarvam?.apiKey || '').trim();
        if (sarvamKey) {
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 22000);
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
                        max_tokens: 2400,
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
            avoidRepeatingFoods: bypassRestrictions || explicitWantsDal
                ? []
                : [...nutritionState.foodsToAvoidRepeating, ...(params.excludeDishes || [])],
            bodyNeedReason: nutritionState.headlineReason,
            bypassDietaryAndAllergyGuard: bypassRestrictions,
        });
        const guardedMeals = guarded?.meals || [];
        const slotMatches = slotScope !== 'full_day' && rawAi?.meals?.length
            ? guardedMeals.filter((m) => String(m.meal_type || '').toLowerCase().includes(slotScope))
            : guardedMeals;
        const baseSelected = slotMatches.length > 0
            ? slotMatches.slice(0, targetDishCount)
            : guardedMeals.slice(0, targetDishCount);
        let finalMealsRaw = baseSelected.map((m, idx) => ({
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
            whyChosen: m.why_this_meal || nutritionState.headlineReason || `Tailored to ${effectiveDiet} & ${vars.PRIMARY_GOAL.replace(/_/g, ' ')}`,
            substitutions: m.substitutions || [],
            tags: m.tags || [],
        }));
        // Ensure every explicitly named dish (e.g. Dal Bati, Sushi, Pizza, Burger, Chowmein, Golgappe, Junk/Japanese)
        // is ALWAYS present and prioritized at the front without duplicate matches, even if LLM substituted another dish.
        if (explicitFallbackMeals.length > 0) {
            const guaranteedFirst = [];
            const seenMatchedIds = new Set();
            for (const reqMeal of explicitFallbackMeals) {
                const cleanedTokens = reqMeal.name
                    .toLowerCase()
                    .replace(/\(.*?\)/g, '')
                    .split(/\s+/)
                    .filter((w) => w.length >= 4 &&
                    !/classic|street|loaded|style|rajasthani|crispy|crisp|fresh|bowl|miso|japanese|margherita|punjabi|glazed/i.test(w));
                const keyWord = cleanedTokens[0] || reqMeal.name.toLowerCase();
                const aiMatched = finalMealsRaw.find((m) => !seenMatchedIds.has(m.name.toLowerCase()) &&
                    `${m.name} ${m.cuisine}`.toLowerCase().includes(keyWord));
                const picked = aiMatched || reqMeal;
                seenMatchedIds.add(picked.name.toLowerCase());
                guaranteedFirst.push(picked);
            }
            const alreadyUsed = new Set(guaranteedFirst.map((m) => m.name.toLowerCase()));
            const extras = rawAi?.meals?.length
                ? finalMealsRaw.filter((m) => !alreadyUsed.has(m.name.toLowerCase()))
                : [];
            finalMealsRaw = [...guaranteedFirst, ...extras].slice(0, Math.max(targetDishCount, guaranteedFirst.length));
        }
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

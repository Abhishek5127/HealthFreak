"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationalLoggingService = void 0;
const crypto_1 = require("crypto");
const genai_1 = require("@google/genai");
const index_js_1 = require("../config/index.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const mealStore_js_1 = require("../db/mealStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const nutritionDatabase_js_1 = require("./nutritionDatabase.js");
const bulkSyncService_js_1 = require("./bulkSyncService.js");
const coachContextService_js_1 = require("./coachContextService.js");
const VARIABLE_COUNT_STAPLES = [
    { regex: /(?:^|[\s,।.])(rotis?|chapatis?|chapattis?|phulkas?|fulkas?|रोटी|रोटियाँ|रोटियां|चपाती|फुल्का)(?=$|[\s,।.!?])/i, canonicalHint: 'Roti / Chapati', unitLabel: 'roti', gramsPerUnit: 40, defaultCount: 2, presetCounts: [1, 2, 3, 4, 5, 6] },
    { regex: /(?:^|[\s,।.])(parathas?|paranthas?|aloo parathas?|पराठा|पराठे)(?=$|[\s,।.!?])/i, canonicalHint: 'Aloo Paratha', unitLabel: 'paratha', gramsPerUnit: 100, defaultCount: 2, presetCounts: [1, 2, 3, 4] },
    { regex: /(?:^|[\s,।.])(naans?|kulchas?|bhature|नान|कुलचा|भटूरे)(?=$|[\s,।.!?])/i, canonicalHint: 'Naan / Kulcha', unitLabel: 'naan', gramsPerUnit: 65, defaultCount: 2, presetCounts: [1, 2, 3, 4] },
    { regex: /(?:^|[\s,।.])(pooris?|puris?|पूरी|पूरियाँ)(?=$|[\s,।.!?])/i, canonicalHint: 'Naan / Kulcha', unitLabel: 'poori', gramsPerUnit: 30, defaultCount: 4, presetCounts: [2, 3, 4, 5, 6] },
    { regex: /(?:^|[\s,।.])(idlis?|इडली)(?=$|[\s,।.!?])/i, canonicalHint: 'Idli', unitLabel: 'idli', gramsPerUnit: 40, defaultCount: 3, presetCounts: [1, 2, 3, 4, 5, 6] },
    { regex: /(?:^|[\s,।.])(dosas?|masala dosas?|डोसा)(?=$|[\s,।.!?])/i, canonicalHint: 'Masala Dosa', unitLabel: 'dosa', gramsPerUnit: 150, defaultCount: 1, presetCounts: [1, 2, 3] },
    { regex: /(?:^|[\s,।.])(eggs?|boiled eggs?|omelettes?|omlettes?|anda|ande|अंडा|अंडे|ऑमलेट)(?=$|[\s,।.!?])/i, canonicalHint: 'Boiled Egg / Egg Omelette', unitLabel: 'egg', gramsPerUnit: 50, defaultCount: 2, presetCounts: [1, 2, 3, 4, 5, 6] },
    { regex: /(?:^|[\s,।.])(breads?|toasts?|bread slices?|slices? of bread|ब्रेड)(?=$|[\s,।.!?])/i, canonicalHint: 'Whole Wheat Bread / Toast', unitLabel: 'slice', gramsPerUnit: 30, defaultCount: 2, presetCounts: [1, 2, 3, 4] },
    { regex: /(?:^|[\s,।.])(momos?|dumplings?|मोमोज)(?=$|[\s,।.!?])/i, canonicalHint: 'Steamed Momos', unitLabel: 'piece', gramsPerUnit: 30, defaultCount: 6, presetCounts: [4, 6, 8, 10, 12] },
    { regex: /(?:^|[\s,।.])(samosas?|kachoris?|pakoras?|vadas?|समोसा|समोसे|पकौड़े|कचौड़ी)(?=$|[\s,।.!?])/i, canonicalHint: 'Samosa / Pakora Snack', unitLabel: 'piece', gramsPerUnit: 90, defaultCount: 2, presetCounts: [1, 2, 3, 4] },
];
const NUMBER_WORD_MAP = {
    a: 1, an: 1, ek: 1, one: 1, single: 1, 'एक': 1,
    do: 2, two: 2, couple: 2, pair: 2, 'दो': 2,
    teen: 3, three: 3, 'तीन': 3,
    char: 4, chaar: 4, four: 4, 'चार': 4,
    paanch: 5, panch: 5, five: 5, 'पांच': 5, 'पाँच': 5,
    chhe: 6, che: 6, six: 6, 'छह': 6, 'छ': 6,
    saat: 7, seven: 7, 'सात': 7,
    aath: 8, eight: 8, 'आठ': 8,
    half: 0.5, aadha: 0.5, aadhi: 0.5, 'आधा': 0.5, 'आधी': 0.5,
    'डेढ़': 1.5, 'ढाई': 2.5,
};
const pendingMealClarifications = new Map();
const PENDING_TTL_MS = 15 * 60 * 1000;
function getTimezoneNowParts(tz = 'Asia/Kolkata') {
    const now = new Date();
    const localDate = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            hour12: false,
        }).formatToParts(now);
        const getNum = (type, fallback) => {
            const v = parts.find((p) => p.type === type)?.value;
            const n = v ? parseInt(v, 10) : NaN;
            return isNaN(n) ? fallback : n;
        };
        const [yr, mo, dy] = localDate.split('-').map(Number);
        return {
            localDate,
            year: yr || getNum('year', now.getFullYear()),
            month: mo || getNum('month', now.getMonth() + 1),
            day: dy || getNum('day', now.getDate()),
            hour: getNum('hour', now.getHours()) % 24,
            minute: getNum('minute', now.getMinutes()),
        };
    }
    catch {
        return {
            localDate,
            year: now.getFullYear(),
            month: now.getMonth() + 1,
            day: now.getDate(),
            hour: now.getHours(),
            minute: now.getMinutes(),
        };
    }
}
function getTimeZoneOffsetMinutes(tz = 'Asia/Kolkata') {
    try {
        const now = new Date();
        const utcStr = now.toLocaleString('en-US', { timeZone: 'UTC' });
        const tzStr = now.toLocaleString('en-US', { timeZone: tz });
        return Math.round((new Date(tzStr).getTime() - new Date(utcStr).getTime()) / 60000);
    }
    catch {
        return 330; // IST fallback +05:30
    }
}
function buildUtcFromTzClock(year, month, day, hour24, minute, tz = 'Asia/Kolkata') {
    const offsetMin = getTimeZoneOffsetMinutes(tz);
    const utcMs = Date.UTC(year, month - 1, day, hour24, minute, 0) - offsetMin * 60000;
    return new Date(utcMs);
}
function formatTime12InTz(date, tz = 'Asia/Kolkata') {
    try {
        return new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
        }).format(date);
    }
    catch {
        return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
}
function inferMealCategory(text, hour24) {
    const lower = text.toLowerCase();
    if (/\b(breakfast|nashta|morning meal|subah)\b/i.test(lower))
        return 'breakfast';
    if (/\b(lunch|dopahar|afternoon)\b/i.test(lower))
        return 'lunch';
    if (/\b(dinner|supper|raat|night meal)\b/i.test(lower))
        return 'dinner';
    if (/\b(snack|evening|shaam|tea time|post workout|pre workout)\b/i.test(lower))
        return 'snack';
    if (hour24 >= 5 && hour24 < 11)
        return 'breakfast';
    if (hour24 >= 11 && hour24 < 16)
        return 'lunch';
    if (hour24 >= 16 && hour24 < 19)
        return 'snack';
    return 'dinner';
}
function parseClockToken(rawClock, meridiem, contextHint) {
    const parts = rawClock.trim().replace('.', ':').split(':');
    let h = parseInt(parts[0], 10);
    const m = parts[1] ? parseInt(parts[1], 10) : 0;
    if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59)
        return null;
    const mer = (meridiem || '').toLowerCase().trim();
    const hint = (contextHint || '').toLowerCase();
    if (mer === 'pm') {
        if (h < 12)
            h += 12;
    }
    else if (mer === 'am') {
        if (h === 12)
            h = 0;
    }
    else if (h <= 12) {
        if (hint.includes('raat') || hint.includes('night') || hint.includes('bed')) {
            if (h >= 7 && h <= 11)
                h += 12;
            else if (h === 12)
                h = 0;
        }
        else if (hint.includes('subah') || hint.includes('morning') || hint.includes('woke') || hint.includes('utha')) {
            if (h === 12)
                h = 0;
        }
        else if (hint.includes('dopahar') || hint.includes('afternoon')) {
            if (h >= 1 && h <= 6)
                h += 12;
        }
    }
    return { hour24: h, minute: m };
}
function parseJsonBlock(raw) {
    if (!raw)
        return null;
    const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start)
        return null;
    try {
        return JSON.parse(cleaned.slice(start, end + 1));
    }
    catch {
        return null;
    }
}
async function runStructuredJsonExtraction(systemPrompt, userMessage) {
    const sarvamKey = (process.env.SARVAM_API_KEY || index_js_1.config.sarvam?.apiKey || '').trim();
    if (sarvamKey) {
        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 5500);
            const resp = await fetch('https://api.sarvam.ai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'api-subscription-key': sarvamKey,
                },
                signal: ctrl.signal,
                body: JSON.stringify({
                    model: 'sarvam-105b',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userMessage },
                    ],
                    temperature: 0.1,
                    max_tokens: 450,
                }),
            });
            clearTimeout(timer);
            if (resp.ok) {
                const data = await resp.json();
                const parsed = parseJsonBlock(data?.choices?.[0]?.message?.content || '');
                if (parsed)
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
                contents: `${systemPrompt}\n\nUser utterance: ${userMessage}`,
                config: { maxOutputTokens: 450, temperature: 0.1 },
            });
            const parsed = parseJsonBlock(resp.text || '');
            if (parsed)
                return parsed;
        }
        catch { }
    }
    return null;
}
function hasNegatedConsumption(text) {
    const t = text.toLowerCase();
    return (/\b(?:haven'?t|have\s+not|hadn'?t|didn'?t|did\s+not|don'?t|do\s+not|never|not|nahi|nahin|nai)\s+(?:even\s+|yet\s+|still\s+|ever\s+)?(?:ate|eaten|eat|had|have|consumed|drank|khaya|khayi|khaye|piya)\b/i.test(t) ||
        /\b(?:nothing|anything|kuch)\s+(?:yet|nahi|nahin)\s+(?:ate|eaten|eat|had|khaya|khayi)\b/i.test(t) ||
        /\b(?:ate|eaten|eat|had|khaya|khayi)\s+(?:nothing|nahi|nahin)\b/i.test(t));
}
function hasExplicitConsumedClause(text) {
    const t = text.toLowerCase();
    if (hasNegatedConsumption(t))
        return false;
    return /\b(i\s+(?:just\s+|already\s+)?(?:ate|eaten|had|finished|consumed|drank|took|grabbed)|just\s+(?:ate|had|finished)|maine\s+.*?(?:khaya|khayi|khaye|piya)|(?:khaya|khayi|khaye|piya)\s+(?:hai|tha|mene|maine|hun|hoon)|log\s+(?:this|my|the)\s+(?:meal|food|breakfast|lunch|dinner|snack)|(?:forgot|forget|missed)\s+to\s+log|add\s+(?:this|these|it)\s+to\s+(?:my\s+)?(?:diary|food\s*diary|macros)|update\s+(?:my\s+)?(?:food\s*diary|macros?\s+with)|(?:log|update|record|save)\s+(?:my\s+)?sleep|slept\s+(?:from|at|for)|woke\s+up\s+at|soya\s+tha|soyi\s+thi)\b/i.test(t);
}
function hasPlanOrAdviceIntent(text) {
    const t = text.toLowerCase().trim();
    return (/\b(what\s+should|can\s+i\s+eat|should\s+i\s+eat|what\s+to\s+eat|is\s+it\s+good|suggest|recommend|generate|create|prepare|build|send|share|how\s+many\s+calories\s+in|benefits\s+of|meal\s+plan|diet\s+(?:plan|chart)|food\s+plan|workout|kya\s+khau|kya\s+khaun|kya\s+khana|kya\s+lena|kya\s+piyu|batao|bataiye|bhej|bhejo|de\s+do|bana\s+do|banao|options?|ideas?|summary|analytics|say\s+about|last\s+few\s+days|kaisa\s+rahega|theek\s+hai\s+kya|chahiye)\b/i.test(t) ||
        t.endsWith('?'));
}
function isPureQuestionOrAdviceRequest(text) {
    const t = text.toLowerCase().trim();
    if (hasNegatedConsumption(t))
        return true;
    if (hasPlanOrAdviceIntent(t) && !/\b(i\s+(?:just\s+|already\s+)?(?:ate|eaten|had|finished|consumed|drank)|maine\s+.*?(?:khaya|khayi|piya)|(?:log|update|record|save)\s+(?:my\s+)?sleep|(?:forgot|forget|missed)\s+to\s+log|slept\s+(?:from|at)|soya\s+tha)\b/i.test(t)) {
        return true;
    }
    if (hasExplicitConsumedClause(t))
        return false;
    return hasPlanOrAdviceIntent(t);
}
function mightMentionFoodOrSleep(message, hasPendingClarification) {
    if (hasPendingClarification && /\b(\d+|one|two|three|four|five|six|ek|do|teen|chaar|paanch|chhe|half|some|bowl|katori|plate|piece|roti|paratha|idli|egg)\b/i.test(message)) {
        return true;
    }
    const lower = message.toLowerCase();
    if (hasNegatedConsumption(lower) && !/\b(slept|sleep|woke\s+up|soya|utha|uthi)\b/i.test(lower)) {
        return false;
    }
    const isSleepQuestionOnly = /\b(sleep|neend)\b/i.test(lower) &&
        (lower.endsWith('?') || /\b(analytics|summary|say\s+about|last\s+few\s+days|how\s+(?:did|was|is)|why)\b/i.test(lower)) &&
        !/\b(log|update|record|save)\s+(?:my\s+|the\s+|yesterday'?s?\s+)?sleep\b/i.test(lower);
    if (isSleepQuestionOnly) {
        return false;
    }
    if (isPureQuestionOrAdviceRequest(lower) && !/\b(slept\s+(?:from|at|for)|(?:log|update|record|save)\s+(?:my\s+|the\s+|yesterday'?s?\s+)?sleep|went\s+to\s+bed|woke\s+up|soya|utha|uthi)\b/i.test(lower)) {
        return false;
    }
    return /\b(ate|eaten|had\s+(?:a|an|some|\d+|rotis?|chapatis?|pizza|burger|breakfast|lunch|dinner|snack|eggs?|dal|rice|poha|idli|dosa|paratha|paneer|chicken|biryani|oats|milk|shake|coffee|chai|banana|apple|sandwich|pasta|noodles|momos|fries|samosa)|khaya|khayi|piya|(?:forgot|forget|missed)\s+to\s+log|slept|sleep\s+(?:from|at|for|log|update)|went\s+to\s+bed|woke\s+up|soya|utha|uthi|update\s+(?:my\s+)?(?:food\s*diary|macros?|calories|yesterday'?s?\s+sleep|sleep)|log\s+(?:my\s+|this\s+|yesterday'?s?\s+)?(?:food|meal|macros?|sleep)|(?:ate|had|finished)\s+(?:my\s+)?(?:breakfast|lunch|dinner))\b/i.test(lower);
}
function parseNumericWord(token) {
    if (!token)
        return null;
    const clean = token.toLowerCase().trim();
    if (/^\d+(?:\.\d+)?$/.test(clean))
        return parseFloat(clean);
    return NUMBER_WORD_MAP[clean] ?? null;
}
function calculateSleepRecoveryScore(durationMinutes) {
    if (durationMinutes < 30) {
        return { recoveryScore: 0, qualityLabel: durationMinutes > 0 ? 'Incomplete Rest' : 'Ready to track' };
    }
    const hours = durationMinutes / 60;
    let score = 60;
    if (hours >= 7 && hours <= 9) {
        score = Math.round(92 - Math.abs(8 - hours) * 8);
    }
    else if (hours >= 5.5 && hours < 7) {
        score = Math.round(70 + (hours - 5.5) * 10);
    }
    else if (hours > 9) {
        score = Math.max(72, Math.round(90 - (hours - 9) * 8));
    }
    else {
        score = Math.max(30, Math.round((hours / 5.5) * 68));
    }
    score = Math.min(99, Math.max(20, score));
    const qualityLabel = score >= 85 ? 'Optimal Recovery' : score >= 70 ? 'Good Rest' : score >= 50 ? 'Moderate Rest' : 'Low Sleep Debt';
    return { recoveryScore: score, qualityLabel };
}
function buildFoodItemFromSpec(spec, idx, mealId) {
    const verified = nutritionDatabase_js_1.MealNutritionService.findMatchOrNull(spec.name);
    const count = Math.max(0.25, spec.quantity || 1);
    let grams = Math.round((spec.gramsPerUnit || verified?.defaultServingGrams || 100) * count);
    if (spec.isSomeOrPartial && !spec.quantitySpecified && grams > 85) {
        grams = Math.round(grams * 0.65);
    }
    grams = Math.max(15, grams);
    let nutrition;
    if (verified) {
        nutrition = nutritionDatabase_js_1.MealNutritionService.calculateItemNutrition(verified.canonicalName, grams);
    }
    else if (spec.per100g && spec.per100g.calories > 0) {
        const f = grams / 100;
        nutrition = {
            calories: Math.round(spec.per100g.calories * f),
            protein: parseFloat((spec.per100g.protein * f).toFixed(1)),
            carbs: parseFloat((spec.per100g.carbs * f).toFixed(1)),
            fat: parseFloat((spec.per100g.fat * f).toFixed(1)),
            fiber: parseFloat((spec.per100g.fiber * f).toFixed(1)),
            sugar: parseFloat((spec.per100g.carbs * 0.1 * f).toFixed(1)),
            sodium: Math.round(180 * f),
            potassium: Math.round(160 * f),
        };
    }
    else {
        nutrition = nutritionDatabase_js_1.MealNutritionService.calculateItemNutrition(spec.name, grams);
    }
    const displayName = verified ? verified.canonicalName : spec.name;
    const unitLabel = spec.unitLabel || (verified ? 'serving' : 'portion');
    const servingDescription = count === 1
        ? `1 ${unitLabel} (~${grams}g)`
        : `${Number.isInteger(count) ? count : count.toFixed(1)} ${unitLabel}${count > 1 && !unitLabel.endsWith('s') ? 's' : ''} (~${grams}g)`;
    return {
        id: `food_${mealId}_${idx + 1}`,
        name: displayName,
        estimatedWeightGrams: grams,
        servingDescription,
        confidence: verified ? 0.94 : 0.85,
        visibleIngredients: [displayName],
        inferredIngredients: [],
        nutrition,
    };
}
class ConversationalLoggingService {
    /**
     * Checks if there is an active pending meal clarification for a user (chat or call).
     */
    static getPendingClarification(userId) {
        if (!userId)
            return null;
        const entry = pendingMealClarifications.get(userId);
        if (!entry)
            return null;
        if (Date.now() - entry.createdAt > PENDING_TTL_MS) {
            pendingMealClarifications.delete(userId);
            return null;
        }
        return entry;
    }
    static clearPendingClarification(userId) {
        if (userId)
            pendingMealClarifications.delete(userId);
    }
    static shouldProcessTurn(userId, message) {
        if (!userId || !message?.trim())
            return false;
        const pending = this.getPendingClarification(userId);
        return mightMentionFoodOrSleep(message, Boolean(pending));
    }
    /**
     * Main entry point called by /chat/stream, /chat, and /audio-turn.
     */
    static async processConversationalTurn(params) {
        const { userId, message, channel } = params;
        const emptyResult = { promptDirective: '' };
        if (!userId || !message?.trim())
            return emptyResult;
        const pending = this.getPendingClarification(userId);
        if (!mightMentionFoodOrSleep(message, Boolean(pending))) {
            return emptyResult;
        }
        const tz = await this.getUserTimezone(userId);
        const directives = [];
        let loggedSleep;
        let loggedMeal;
        let mealClarification;
        let customStyleRule = null;
        // 1. Check if answering an active pending clarification (e.g. "3 rotis" or "I had 3")
        if (pending) {
            const resolvedFromReply = this.tryResolvePendingClarification(pending, message);
            if (resolvedFromReply) {
                this.clearPendingClarification(userId);
                loggedMeal = await this.persistConfirmedMeal({
                    userId,
                    mealCategory: resolvedFromReply.mealCategory,
                    foodItems: resolvedFromReply.foodItems,
                    notes: `${pending.originalText} -> ${message}`,
                    source: channel === 'call' ? 'voice_report' : 'chat_log',
                    tz,
                });
                directives.push(`\n[MEAL LOGGED FROM FOLLOW-UP TO DIARY & POSTGRES]: "${loggedMeal.mealName}" (${loggedMeal.totalNutrition.calories} kcal, ${loggedMeal.totalNutrition.proteinGrams}g P, ${loggedMeal.totalNutrition.carbsGrams}g C, ${loggedMeal.totalNutrition.fatGrams}g F).`);
                customStyleRule = `2. Length & style: Reply in 1 short, friendly sentence confirming you logged "${loggedMeal.mealName}" (~${loggedMeal.totalNutrition.calories} kcal, ${loggedMeal.totalNutrition.proteinGrams}g protein) and updated today's macros. Do not recite bullet lists.`;
                return { loggedMeal, promptDirective: directives.join('\n'), customStyleRule };
            }
        }
        // 2. Try deterministic + AI sleep detection
        const sleepSpec = await this.extractSleepFromText(message, tz);
        if (sleepSpec) {
            loggedSleep = await this.persistSleepLog(userId, sleepSpec, tz);
            directives.push(`\n[SLEEP LOGGED TO SLEEP & RECOVERY]: ${loggedSleep.bedtimeFormatted} to ${loggedSleep.wakeTimeFormatted} (${(loggedSleep.durationMinutes / 60).toFixed(1)}h, recovery score ${loggedSleep.recoveryScore}%).`);
            customStyleRule = `2. Length & style: Reply in 1 short, friendly sentence confirming you updated their sleep tracking from ${loggedSleep.bedtimeFormatted} to ${loggedSleep.wakeTimeFormatted} (${(loggedSleep.durationMinutes / 60).toFixed(1)} hours).`;
        }
        // 3. Extract food items if intake mentioned
        if (!isPureQuestionOrAdviceRequest(message)) {
            const foodExtraction = await this.extractFoodItems(message, tz);
            if (foodExtraction && foodExtraction.items.length > 0) {
                const itemsNeedingCount = foodExtraction.items.filter((it) => it.needsCountClarification);
                if (itemsNeedingCount.length > 0) {
                    // Ambiguous staple quantity (e.g. "Roti, sabzi with some dahi")
                    pendingMealClarifications.set(userId, {
                        userId,
                        mealCategory: foodExtraction.mealCategory,
                        originalText: message,
                        items: foodExtraction.items,
                        createdAt: Date.now(),
                    });
                    const askItem = itemsNeedingCount[0];
                    const pluralLabel = askItem.unitLabel.endsWith('s') ? askItem.unitLabel : `${askItem.unitLabel}s`;
                    const question = `How many ${pluralLabel} did you eat?`;
                    if (channel === 'chat') {
                        mealClarification = this.buildClarificationCard({
                            mealCategory: foodExtraction.mealCategory,
                            originalText: message,
                            items: foodExtraction.items,
                            question,
                        });
                        directives.push(`\n[MEAL PORTION UI CARD ATTACHED WITH BUTTONS]: User mentioned "${message}". An interactive portion picker UI card is ALREADY attached below asking "${question}" for exact macro tracking.`);
                        customStyleRule = `2. Length & style: Reply in ONE short, friendly sentence (max 15 words) asking "${question}" so they can tap the buttons below or tell you the count. Do NOT list calories or guesses yet.`;
                    }
                    else {
                        directives.push(`\n[VOICE FOOD CLARIFICATION NEEDED]: User said "${message}". Ask clearly in ONE short spoken sentence: "${question}" so you can update their exact macros once they answer.`);
                        customStyleRule = `2. Length & style: Ask in ONE short, warm spoken sentence: "Got it — how many ${pluralLabel} did you eat?" Do not guess the count yet.`;
                    }
                }
                else {
                    // Unambiguous OR average-size discrete foods (e.g. "I ate a pizza and burger")
                    const foodItems = foodExtraction.items.map((spec, idx) => buildFoodItemFromSpec(spec, idx, `tmp_${Date.now()}`));
                    loggedMeal = await this.persistConfirmedMeal({
                        userId,
                        mealCategory: foodExtraction.mealCategory,
                        foodItems,
                        notes: message,
                        source: channel === 'call' ? 'voice_report' : 'chat_log',
                        tz,
                    });
                    directives.push(`\n[MEAL AUTO-LOGGED TO DIARY & MACROS UPDATED]: "${loggedMeal.mealName}" (${loggedMeal.totalNutrition.calories} kcal, ${loggedMeal.totalNutrition.proteinGrams}g protein, ${loggedMeal.totalNutrition.carbsGrams}g carbs, ${loggedMeal.totalNutrition.fatGrams}g fat).`);
                    if (!loggedSleep) {
                        customStyleRule = `2. Length & style: Reply in 1 to 2 short sentences confirming you updated their daily macros with ${loggedMeal.mealName} (~${loggedMeal.totalNutrition.calories} kcal, ${loggedMeal.totalNutrition.proteinGrams}g protein). No long paragraphs or bullet lists.`;
                    }
                }
            }
        }
        return {
            loggedMeal,
            mealClarification,
            loggedSleep,
            promptDirective: directives.join('\n'),
            customStyleRule,
        };
    }
    /**
     * Logs confirmed items from either the interactive chat UI card buttons or explicit client payload.
     */
    static async logMealFromClarificationCard(params) {
        const tz = await this.getUserTimezone(params.userId);
        this.clearPendingClarification(params.userId);
        const foodItems = params.items.map((it, idx) => buildFoodItemFromSpec({
            name: it.name,
            quantitySpecified: true,
            quantity: Math.max(0.25, Number(it.quantity) || 1),
            unitLabel: it.unitLabel || 'serving',
            gramsPerUnit: Number(it.gramsPerUnit) || 100,
            needsCountClarification: false,
            per100g: it.per100g,
        }, idx, `card_${Date.now()}`));
        return this.persistConfirmedMeal({
            userId: params.userId,
            mealCategory: params.mealCategory || 'lunch',
            foodItems,
            notes: params.notes,
            source: 'chat_log',
            tz,
        });
    }
    /**
     * Logs a meal spoken during a voice call via /api/coach/log-meal.
     * Supports multi-dish Hindi/Hinglish/English descriptions, resolves pending clarification answers,
     * and returns either needsClarification (portion buttons / short question) OR saved meal + daily rollup.
     */
    static async logMealFromVoiceTool(params) {
        const tz = await this.getUserTimezone(params.userId);
        const cleanText = String(params.foodText || '').trim();
        const pending = this.getPendingClarification(params.userId);
        // Guard: NEVER log generated/suggested/future/negated meals to the Food Diary unless the user actually ate them
        if (!pending) {
            if (hasNegatedConsumption(cleanText)) {
                return {
                    needsClarification: false,
                    rejectedReason: 'User indicated they have NOT eaten yet. Do not add anything to the Food Diary.',
                };
            }
            if (hasPlanOrAdviceIntent(cleanText) &&
                !/\b(i\s+(?:just\s+|already\s+)?(?:ate|eaten|had|finished|consumed|drank)|maine\s+.*?(?:khaya|khayi|piya))\b/i.test(cleanText)) {
                return {
                    needsClarification: false,
                    rejectedReason: 'User is requesting a meal suggestion or diet plan, not reporting food eaten. Do NOT log generated/recommended meals to Food Diary.',
                };
            }
        }
        if (pending) {
            const resolved = this.tryResolvePendingClarification(pending, cleanText);
            if (resolved) {
                this.clearPendingClarification(params.userId);
                const loggedMeal = await this.persistConfirmedMeal({
                    userId: params.userId,
                    mealCategory: resolved.mealCategory,
                    foodItems: resolved.foodItems,
                    notes: params.notes || `${pending.originalText} -> ${cleanText}`,
                    source: 'voice_report',
                    tz,
                });
                const localDate = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
                const dailyTotals = supabaseClient_js_1.SupabaseDb.getPool()
                    ? await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(params.userId, localDate)
                    : null;
                return { needsClarification: false, loggedMeal, dailyTotals };
            }
        }
        const parts = getTimezoneNowParts(tz);
        const normalizedCategory = params.mealCategory === 'breakfast' ||
            params.mealCategory === 'lunch' ||
            params.mealCategory === 'dinner' ||
            params.mealCategory === 'snack'
            ? params.mealCategory
            : inferMealCategory(cleanText, parts.hour);
        const foodExtraction = await this.extractFoodItems(`User ate for ${normalizedCategory}: ${cleanText}`, tz);
        if (foodExtraction && foodExtraction.items.length > 0) {
            const itemsNeedingCount = foodExtraction.items.filter((it) => it.needsCountClarification);
            if (itemsNeedingCount.length > 0) {
                const effectiveCategory = params.mealCategory === 'breakfast' ||
                    params.mealCategory === 'lunch' ||
                    params.mealCategory === 'dinner' ||
                    params.mealCategory === 'snack'
                    ? params.mealCategory
                    : foodExtraction.mealCategory;
                pendingMealClarifications.set(params.userId, {
                    userId: params.userId,
                    mealCategory: effectiveCategory,
                    originalText: cleanText,
                    items: foodExtraction.items,
                    createdAt: Date.now(),
                });
                const askItem = itemsNeedingCount[0];
                const pluralLabel = askItem.unitLabel.endsWith('s') ? askItem.unitLabel : `${askItem.unitLabel}s`;
                const question = `How many ${pluralLabel} did you eat?`;
                const mealClarification = this.buildClarificationCard({
                    mealCategory: effectiveCategory,
                    originalText: cleanText,
                    items: foodExtraction.items,
                    question,
                });
                return {
                    needsClarification: true,
                    clarificationQuestion: question,
                    mealClarification,
                };
            }
            const foodItems = foodExtraction.items.map((spec, idx) => buildFoodItemFromSpec(spec, idx, `voice_${Date.now()}`));
            const effectiveCategory = params.mealCategory === 'breakfast' ||
                params.mealCategory === 'lunch' ||
                params.mealCategory === 'dinner' ||
                params.mealCategory === 'snack'
                ? params.mealCategory
                : foodExtraction.mealCategory;
            const loggedMeal = await this.persistConfirmedMeal({
                userId: params.userId,
                mealCategory: effectiveCategory,
                foodItems,
                notes: params.notes || cleanText,
                source: 'voice_report',
                tz,
            });
            const localDate = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
            const dailyTotals = supabaseClient_js_1.SupabaseDb.getPool()
                ? await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(params.userId, localDate)
                : null;
            return { needsClarification: false, loggedMeal, dailyTotals };
        }
        // Fallback when unparsed single phrase: split on commas / 'aur' / 'and' / 'with' so multi-dish meals still resolve items
        const rawParts = cleanText
            .split(/\s*(?:,|aur|and|with|\+|&|और|के साथ)\s*/i)
            .map((s) => s.trim())
            .filter((s) => s.length >= 2);
        const itemsList = (rawParts.length > 0 ? rawParts : [cleanText]).map((seg, idx) => {
            const qtyMatch = seg.match(/(?:^|\s)(\d+(?:\.\d+)?|ek|one|two|do|three|teen|four|char|chaar|five|paanch|half|aadha|एक|दो|तीन|चार|पांच|पाँच|छह|आधा|थोड़ा|थोड़[ीा])(?:\s|$)/iu);
            const qty = qtyMatch ? (parseNumericWord(qtyMatch[1]) ?? (qtyMatch[1].startsWith('थोड') ? 0.65 : 1)) : 1;
            const verified = nutritionDatabase_js_1.MealNutritionService.findMatchOrNull(seg);
            const nameOnly = seg.replace(/(?:^|\s)(\d+(?:\.\d+)?|ek|one|two|do|three|teen|four|char|chaar|five|paanch|half|aadha|एक|दो|तीन|चार|पांच|पाँच|छह|आधा|थोड़ा|कटोरी|कप|गिलास)(?=\s|$)/giu, ' ').trim();
            return buildFoodItemFromSpec({
                name: verified?.canonicalName || nameOnly || seg,
                quantitySpecified: Boolean(qtyMatch),
                quantity: qty,
                unitLabel: seg.includes('रोटी') || /roti/i.test(seg) ? 'roti' : seg.includes('कटोरी') || /katori/i.test(seg) ? 'katori' : 'serving',
                gramsPerUnit: verified?.defaultServingGrams || (/रोटी|roti/iu.test(seg) ? 45 : /दही|dahi|curd/iu.test(seg) ? 100 : 140),
                needsCountClarification: false,
            }, idx, `vfb_${Date.now()}`);
        });
        const loggedMeal = await this.persistConfirmedMeal({
            userId: params.userId,
            mealCategory: normalizedCategory,
            foodItems: itemsList,
            notes: params.notes || cleanText,
            source: 'voice_report',
            tz,
        });
        const localDate = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const dailyTotals = supabaseClient_js_1.SupabaseDb.getPool()
            ? await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(params.userId, localDate)
            : null;
        return { needsClarification: false, loggedMeal, dailyTotals };
    }
    /**
     * Logs a sleep session from voice call (bedtime/wake time, duration, or natural Hindi/English phrase).
     */
    static async logSleepFromVoiceTool(params) {
        const tz = await this.getUserTimezone(params.userId);
        const combinedText = [
            params.rawText,
            params.bedTimeStr && params.wakeTimeStr ? `slept from ${params.bedTimeStr} to ${params.wakeTimeStr}` : '',
        ]
            .filter(Boolean)
            .join(' ')
            .trim();
        let spec = combinedText ? await this.extractSleepFromText(combinedText, tz) : null;
        if (!spec) {
            const explicitMins = typeof params.durationMinutes === 'number' && params.durationMinutes > 0
                ? Math.round(params.durationMinutes)
                : typeof params.durationHours === 'number' && params.durationHours > 0
                    ? Math.round(params.durationHours * 60)
                    : null;
            if (explicitMins && explicitMins >= 30 && explicitMins <= 960) {
                const now = new Date();
                const parts = getTimezoneNowParts(tz);
                let wakeTime = buildUtcFromTzClock(parts.year, parts.month, parts.day, 7, 0, tz);
                if (wakeTime.getTime() > now.getTime()) {
                    wakeTime = now;
                }
                const bedTime = new Date(wakeTime.getTime() - explicitMins * 60000);
                spec = { bedTime, wakeTime, durationMinutes: explicitMins };
            }
        }
        if (!spec)
            return null;
        return this.persistSleepLog(params.userId, spec, tz);
    }
    static async getUserTimezone(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                const res = await pool.query('SELECT timezone FROM profiles WHERE id = $1 LIMIT 1;', [userId]);
                if (res.rows[0]?.timezone)
                    return res.rows[0].timezone;
            }
            catch { }
        }
        return healthMemoryStore_js_1.healthMemoryStore.profiles.get(userId)?.timezone || 'Asia/Kolkata';
    }
    static tryResolvePendingClarification(pending, message) {
        const lower = message.toLowerCase().trim();
        if (/\b(cancel|nevermind|ignore|leave it|chhod)\b/i.test(lower)) {
            this.clearPendingClarification(pending.userId);
            return null;
        }
        // Check if reply contains a numeric answer or unit count like "3", "3 rotis", "दो रोटी", "two parathas", "4"
        const directCountMatch = lower.match(/(?:^|[\s,।.])(?:i\s+ate|i\s+had|had|ate|maine|only|around|about)?\s*(\d+(?:\.\d+)?|a|an|ek|one|two|do|three|teen|four|char|chaar|five|paanch|panch|six|chhe|che|half|aadha|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|आधा|आधी)(?=$|[\s,।.!?])/iu);
        if (!directCountMatch)
            return null;
        const countVal = parseNumericWord(directCountMatch[1]);
        if (!countVal || countVal <= 0 || countVal > 25)
            return null;
        // Update items that needed clarification with the answered count
        const updatedSpecs = pending.items.map((item) => {
            if (item.needsCountClarification) {
                return {
                    ...item,
                    quantity: countVal,
                    quantitySpecified: true,
                    needsCountClarification: false,
                };
            }
            return item;
        });
        const foodItems = updatedSpecs.map((spec, idx) => buildFoodItemFromSpec(spec, idx, `clr_${Date.now()}`));
        return { mealCategory: pending.mealCategory, foodItems };
    }
    static async extractSleepFromText(message, tz) {
        const lower = message.toLowerCase();
        const explicitLogOrUpdate = /\b(log|update|record|save|add|set)\b.{0,24}\b(sleep|neend)\b|\bsleep\b.{0,15}\b(log|update|record|save)\b/i.test(lower);
        const mentionsSleepRange = /\b(slept|went\s+to\s+bed|soya|soyi|woke\s+up|utha|uthi)\b/i.test(lower);
        const mentionsSleep = explicitLogOrUpdate || mentionsSleepRange;
        if (!mentionsSleep)
            return null;
        // Never log if user is purely asking an analytics/advice question without requesting log/update (#12)
        if (!explicitLogOrUpdate &&
            (lower.endsWith('?') || /\b(analytics|summary|say\s+about|last\s+few\s+days|why\s+|how\s+(?:was|is|did)|should\s+i)\b/i.test(lower))) {
            return null;
        }
        // 1. Fast regex range matcher: "from 11 PM to 7 AM", "11:30pm to 6:45am", "11 se 7 baje"
        const rangeRegex = /(?:from\s+|at\s+)?(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)?\s*(?:to|till|until|-|–|se)\s*(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)?/i;
        const seqRegex = /(?:slept|went\s+to\s+bed|soya|soyi).*?(?:at\s+)?(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)?.*?(?:woke\s*up|utha|uthi|got\s+up).*?(?:at\s+)?(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)?/i;
        const match = lower.match(seqRegex) || lower.match(rangeRegex);
        let bedClock = null;
        let wakeClock = null;
        if (match) {
            bedClock = parseClockToken(match[1], match[2], lower.includes('slept') ? `${lower} night` : lower);
            wakeClock = parseClockToken(match[3], match[4], lower.includes('woke') || lower.includes('utha') ? `${lower} morning` : lower);
            // Disambiguate bare numbers when neither AM nor PM was spoken: e.g. "slept from 11 to 7"
            if (bedClock && wakeClock && !match[2] && !match[4]) {
                const bH = parseInt(match[1].split(/[:.]/)[0], 10);
                const wH = parseInt(match[3].split(/[:.]/)[0], 10);
                if (bH >= 8 && bH <= 11 && wH >= 4 && wH <= 11) {
                    bedClock.hour24 = bH + 12; // 11 -> 23:00
                    wakeClock.hour24 = wH; // 7 -> 07:00
                }
                else if (bH === 12 && wH >= 4 && wH <= 11) {
                    bedClock.hour24 = 0; // 12 -> 00:00
                    wakeClock.hour24 = wH;
                }
            }
        }
        else if (explicitLogOrUpdate) {
            // Duration-only explicit log/update: e.g. "log my sleep 7.5 hours", "update yesterday's sleep to 6h 30m" (#12, #19)
            const durMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)\b(?:\s*(\d+)\s*(?:m|min|mins|minutes?)\b)?|\b(\d+)\s*(?:minutes?|mins?)\b/i);
            if (durMatch) {
                const totalMins = durMatch[1]
                    ? Math.round(parseFloat(durMatch[1]) * 60 + (durMatch[2] ? parseInt(durMatch[2], 10) : 0))
                    : parseInt(durMatch[3], 10);
                if (totalMins >= 30 && totalMins <= 960) {
                    const parts = getTimezoneNowParts(tz);
                    let wakeDate = buildUtcFromTzClock(parts.year, parts.month, parts.day, 7, 30, tz);
                    if (/\byesterday\b/i.test(lower)) {
                        wakeDate = new Date(wakeDate.getTime() - 24 * 3600000);
                    }
                    else if (wakeDate.getTime() > Date.now() + 10 * 60000) {
                        wakeDate = buildUtcFromTzClock(parts.year, parts.month, parts.day, Math.max(0, parts.hour), parts.minute, tz);
                    }
                    const bedDate = new Date(wakeDate.getTime() - totalMins * 60000);
                    return { bedTime: bedDate, wakeTime: wakeDate, durationMinutes: totalMins };
                }
            }
        }
        if (!bedClock || !wakeClock) {
            // 2. AI structured sleep extraction fallback (only when range/intent present)
            const aiRes = await runStructuredJsonExtraction(`Extract sleep times from the user's message. Return ONLY valid JSON:
{"hasSleep": boolean, "bedHour24": number, "bedMinute": number, "wakeHour24": number, "wakeMinute": number}
If the user did not report or ask to log actual sleep start & wake times (just asking a question), set "hasSleep": false.`, message);
            if (aiRes?.hasSleep && typeof aiRes.bedHour24 === 'number' && typeof aiRes.wakeHour24 === 'number') {
                bedClock = { hour24: aiRes.bedHour24, minute: Number(aiRes.bedMinute) || 0 };
                wakeClock = { hour24: aiRes.wakeHour24, minute: Number(aiRes.wakeMinute) || 0 };
            }
        }
        if (!bedClock || !wakeClock)
            return null;
        const now = new Date();
        const parts = getTimezoneNowParts(tz);
        let wakeDate = buildUtcFromTzClock(parts.year, parts.month, parts.day, wakeClock.hour24, wakeClock.minute, tz);
        if (/\byesterday\b/i.test(lower)) {
            wakeDate = new Date(wakeDate.getTime() - 24 * 3600000);
        }
        // Do not set wake time in the future (shift back a day if needed)
        if (wakeDate.getTime() > now.getTime() + 15 * 60000) {
            wakeDate = new Date(wakeDate.getTime() - 24 * 3600000);
        }
        let bedDate = buildUtcFromTzClock(wakeDate.getUTCFullYear(), wakeDate.getUTCMonth() + 1, wakeDate.getUTCDate(), bedClock.hour24, bedClock.minute, tz);
        // Align bedDate to same tz calendar day as wakeDate, then shift back 1 day if bedtime >= wakeTime
        const wakeLocalDate = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(wakeDate).split('-').map(Number);
        bedDate = buildUtcFromTzClock(wakeLocalDate[0], wakeLocalDate[1], wakeLocalDate[2], bedClock.hour24, bedClock.minute, tz);
        if (bedDate.getTime() >= wakeDate.getTime()) {
            bedDate = new Date(bedDate.getTime() - 24 * 3600000);
        }
        const durationMinutes = Math.round((wakeDate.getTime() - bedDate.getTime()) / 60000);
        if (durationMinutes < 30 || durationMinutes > 960)
            return null;
        return { bedTime: bedDate, wakeTime: wakeDate, durationMinutes };
    }
    static async persistSleepLog(userId, spec, tz) {
        const wakeLocalDate = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(spec.wakeTime);
        const { recoveryScore, qualityLabel } = calculateSleepRecoveryScore(spec.durationMinutes);
        const qualityRating = recoveryScore > 0 ? Math.max(1, Math.min(5, Math.round(recoveryScore / 20))) : 3;
        const durationHours = +(spec.durationMinutes / 60).toFixed(2);
        const sleepId = `sleep_${userId}_${wakeLocalDate}`;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                await pool.query(`INSERT INTO profiles (id, name, created_at, updated_at)
           VALUES ($1, $2, NOW(), NOW()) ON CONFLICT (id) DO NOTHING;`, [userId, userId.replace('usr_', '')]);
                // Replace existing entries for that wake date so conversational updates overwrite cleanly
                await pool.query(`DELETE FROM sleep_logs WHERE user_id = $1 AND local_date = $2;`, [userId, wakeLocalDate]);
                await pool.query(`INSERT INTO sleep_logs (id, user_id, local_date, bed_time, wake_time, duration_hours, quality_rating)
           VALUES ($1, $2, $3, $4, $5, $6, $7);`, [sleepId, userId, wakeLocalDate, spec.bedTime, spec.wakeTime, durationHours, qualityRating]);
            }
            catch (err) {
                console.warn('[ConversationalLoggingService] sleep_logs persist error:', err?.message);
            }
        }
        const deepSleepMinutes = Math.round(spec.durationMinutes * 0.24);
        const remSleepMinutes = Math.round(spec.durationMinutes * 0.22);
        const lightSleepMinutes = Math.max(0, spec.durationMinutes - deepSleepMinutes - remSleepMinutes);
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        return {
            id: sleepId,
            date: wakeLocalDate,
            bedtimeIso: spec.bedTime.toISOString(),
            wakeTimeIso: spec.wakeTime.toISOString(),
            bedtimeFormatted: formatTime12InTz(spec.bedTime, tz),
            wakeTimeFormatted: formatTime12InTz(spec.wakeTime, tz),
            durationMinutes: spec.durationMinutes,
            recoveryScore,
            qualityLabel,
            deepSleepMinutes,
            remSleepMinutes,
            lightSleepMinutes,
        };
    }
    static async extractFoodItems(message, tz) {
        const parts = getTimezoneNowParts(tz);
        const defaultCategory = inferMealCategory(message, parts.hour);
        // Try AI structured extraction first for arbitrary global/Indian dishes & nuanced grammar
        const aiRes = await runStructuredJsonExtraction(`Extract all consumed food/drink items from the user's message so we can track their macros.
Return ONLY valid JSON:
{
  "isConsumedFoodReport": boolean,
  "mealCategory": "breakfast"|"lunch"|"dinner"|"snack",
  "items": [
    {
      "name": "canonical dish name e.g. Pizza, Burger, Roti / Chapati, Mixed Vegetable Sabzi, Curd / Plain Yogurt",
      "quantitySpecified": boolean,
      "quantity": number,
      "unitLabel": "serving"|"pizza"|"burger"|"roti"|"paratha"|"naan"|"idli"|"dosa"|"egg"|"slice"|"piece"|"bowl"|"cup",
      "gramsPerUnit": number,
      "isSomeOrPartial": boolean,
      "per100g": { "calories": number, "protein": number, "carbs": number, "fat": number, "fiber": number }
    }
  ]
}
Rules:
- Set "isConsumedFoodReport": true ONLY if the user clearly states they ALREADY ATE or DRANK that food/drink or explicitly asks to log already-eaten food.
- ALWAYS set "isConsumedFoodReport": false if the user is asking for meal recommendations, generating a diet plan, asking what to eat, talking about future/planned meals, OR saying they have NOT eaten yet ("haven't eaten", "didn't eat", "abhi tak nahi khaya").
- Set "quantitySpecified": false for countable staples like "roti", "chapati", "paratha", "naan", "idli", "dosa", "egg", "bread slice", "momo", "samosa" ONLY if the user did NOT mention a number (e.g. "I ate roti, sabzi with some dahi" -> roti has quantitySpecified: false!).
- For average discrete items like "I ate a pizza and burger" -> quantitySpecified: true, quantity: 1 each with realistic average weights (pizza ~280g, burger ~180g).
- For gravies/bowls like sabzi, dal, dahi/curd, rice: quantitySpecified: true (or 1 bowl / 0.5 bowl if "some" -> isSomeOrPartial: true), gramsPerUnit ~120-150g.`, message);
        if (aiRes && aiRes.isConsumedFoodReport === false) {
            return null;
        }
        if (aiRes?.isConsumedFoodReport && Array.isArray(aiRes.items) && aiRes.items.length > 0) {
            const normalized = aiRes.items
                .filter((it) => it?.name && String(it.name).trim().length > 1)
                .map((it) => this.normalizeFoodSpec(it, message));
            if (normalized.length > 0) {
                return {
                    mealCategory: aiRes.mealCategory || defaultCategory,
                    items: normalized,
                };
            }
        }
        // Deterministic fallback parser if LLM unavailable or timed out
        const fallbackItems = this.deterministicExtractFoods(message);
        if (fallbackItems.length === 0)
            return null;
        return {
            mealCategory: defaultCategory,
            items: fallbackItems,
        };
    }
    static normalizeFoodSpec(rawItem, fullMessage) {
        const rawName = String(rawItem.name || '').trim();
        const verified = nutritionDatabase_js_1.MealNutritionService.findMatchOrNull(rawName);
        const canonical = verified?.canonicalName || rawName;
        const stapleRule = VARIABLE_COUNT_STAPLES.find((s) => s.regex.test(rawName) || s.regex.test(canonical));
        // Double-check explicitly spoken count near this food OR any matching staple alias in user text
        const tokenWord = rawName.toLowerCase().split(/[\s/]+/)[0];
        const escapedToken = tokenWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const explicitNumRegex = new RegExp(`(?:^|[\\s,।.])(\\d+(?:\\.\\d+)?|a|an|ek|one|two|do|three|teen|four|char|chaar|five|paanch|six|chhe|half|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|आधा)\\s+(?:[^\\s,।]+\\s+){0,2}${escapedToken}s?(?=$|[\\s,।.!?])`, 'iu');
        let numMatch = fullMessage.match(explicitNumRegex);
        if (!numMatch && stapleRule) {
            const stapleSrc = stapleRule.regex.source;
            const stapleCountRegex = new RegExp(`(?:^|[\\s,।.])(\\d+(?:\\.\\d+)?|a|an|ek|one|two|do|three|teen|four|char|chaar|five|paanch|six|chhe|half|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|आधा)\\s+(?:[^\\s,।]+\\s+){0,2}${stapleSrc}`, 'iu');
            numMatch = fullMessage.match(stapleCountRegex);
        }
        const explicitNum = numMatch ? parseNumericWord(numMatch[1]) : null;
        let quantitySpecified = Boolean(rawItem.quantitySpecified);
        let quantity = Number(rawItem.quantity) || 1;
        if (explicitNum !== null) {
            quantitySpecified = true;
            quantity = explicitNum;
        }
        const isSomeOrPartial = Boolean(rawItem.isSomeOrPartial) ||
            new RegExp(`(?:^|[\\s,।.])(some|little|thoda|thodi|थोड़ा|थोड़ी)\\s+${escapedToken}`, 'iu').test(fullMessage);
        const needsCountClarification = Boolean(stapleRule && !quantitySpecified && explicitNum === null);
        const p100 = rawItem.per100g;
        const customPer100g = p100 && Number(p100.calories) > 0
            ? {
                calories: Number(p100.calories),
                protein: Number(p100.protein) || 0,
                carbs: Number(p100.carbs) || 0,
                fat: Number(p100.fat) || 0,
                fiber: Number(p100.fiber) || 0,
            }
            : undefined;
        return {
            name: canonical,
            quantitySpecified,
            quantity: needsCountClarification ? (stapleRule?.defaultCount || 2) : quantity,
            unitLabel: stapleRule?.unitLabel || String(rawItem.unitLabel || 'serving'),
            gramsPerUnit: stapleRule?.gramsPerUnit || Number(rawItem.gramsPerUnit) || verified?.defaultServingGrams || 120,
            isSomeOrPartial,
            needsCountClarification,
            per100g: verified
                ? {
                    calories: verified.per100g.calories,
                    protein: verified.per100g.protein,
                    carbs: verified.per100g.carbs,
                    fat: verified.per100g.fat,
                    fiber: verified.per100g.fiber,
                }
                : customPer100g,
        };
    }
    static deterministicExtractFoods(message) {
        const cleaned = message
            .toLowerCase()
            .replace(/\b(i\s+(?:ate|eaten|had|just\s+ate|just\s+had|finished|consumed)|maine|aaj|kal|today|yesterday|(?:but\s+)?(?:forgot|forget|missed)\s+to\s+log(?:\s+it)?|for\s+(?:breakfast|lunch|dinner|snacks?)|update\s+my\s+food|log\s+my\s+meal)\b/gi, ' ')
            .trim();
        const segments = cleaned
            .split(/\b(?:,|and|with|plus|aur|or|&)\b/i)
            .map((s) => s.trim())
            .filter((s) => s.length >= 2);
        const specs = [];
        const seen = new Set();
        for (const seg of segments) {
            const verified = nutritionDatabase_js_1.MealNutritionService.findMatchOrNull(seg);
            if (!verified)
                continue;
            if (seen.has(verified.canonicalName))
                continue;
            seen.add(verified.canonicalName);
            const qtyMatch = seg.match(/\b(\d+(?:\.\d+)?|a|an|ek|one|two|do|three|teen|four|char|chaar|five|paanch|six|chhe|half)\b/i);
            const parsedQty = qtyMatch ? parseNumericWord(qtyMatch[1]) : null;
            const isSome = /\b(some|thoda|thodi|little)\b/i.test(seg);
            const stapleRule = VARIABLE_COUNT_STAPLES.find((s) => s.regex.test(seg) || s.canonicalHint === verified.canonicalName);
            specs.push({
                name: verified.canonicalName,
                quantitySpecified: parsedQty !== null,
                quantity: parsedQty ?? (stapleRule ? stapleRule.defaultCount : 1),
                unitLabel: stapleRule?.unitLabel || 'serving',
                gramsPerUnit: stapleRule?.gramsPerUnit || verified.defaultServingGrams,
                isSomeOrPartial: isSome,
                needsCountClarification: Boolean(stapleRule && parsedQty === null),
                per100g: {
                    calories: verified.per100g.calories,
                    protein: verified.per100g.protein,
                    carbs: verified.per100g.carbs,
                    fat: verified.per100g.fat,
                    fiber: verified.per100g.fiber,
                },
            });
        }
        return specs;
    }
    static buildClarificationCard(params) {
        const shortNames = params.items.map((it) => it.name.split('/')[0].split('(')[0].trim());
        const title = shortNames.slice(0, 3).join(', ') + (shortNames.length > 3 ? ' & more' : '');
        const cardItems = params.items.map((spec, idx) => {
            const staple = VARIABLE_COUNT_STAPLES.find((s) => s.regex.test(spec.name) || s.canonicalHint === spec.name);
            const verified = nutritionDatabase_js_1.MealNutritionService.findMatchOrNull(spec.name);
            const p100 = spec.per100g || (verified ? {
                calories: verified.per100g.calories,
                protein: verified.per100g.protein,
                carbs: verified.per100g.carbs,
                fat: verified.per100g.fat,
                fiber: verified.per100g.fiber,
            } : { calories: 140, protein: 4, carbs: 20, fat: 4.5, fiber: 2 });
            const baseGrams = spec.gramsPerUnit || verified?.defaultServingGrams || 120;
            const portionOptions = spec.needsCountClarification
                ? undefined
                : [
                    { label: spec.isSomeOrPartial ? 'Some' : 'Small', grams: Math.round(baseGrams * 0.65) },
                    { label: 'Medium', grams: baseGrams },
                    { label: 'Large', grams: Math.round(baseGrams * 1.45) },
                ];
            return {
                id: `mci_${idx}_${(0, crypto_1.randomUUID)().slice(0, 6)}`,
                name: spec.name,
                unitLabel: staple?.unitLabel || spec.unitLabel || 'serving',
                needsCount: spec.needsCountClarification,
                defaultCount: spec.needsCountClarification ? (staple?.defaultCount || 2) : (spec.quantity || 1),
                gramsPerUnit: spec.needsCountClarification
                    ? (staple?.gramsPerUnit || spec.gramsPerUnit)
                    : (spec.isSomeOrPartial ? Math.round(baseGrams * 0.65) : baseGrams),
                presetCounts: staple?.presetCounts || (spec.needsCountClarification ? [1, 2, 3, 4] : undefined),
                portionOptions,
                per100g: p100,
            };
        });
        return {
            id: `mclar_${Date.now()}_${(0, crypto_1.randomUUID)().slice(0, 5)}`,
            mealCategory: params.mealCategory,
            title: title || 'Log Meal Portions',
            promptQuestion: params.question,
            originalText: params.originalText,
            items: cardItems,
            status: 'pending',
        };
    }
    static async persistConfirmedMeal(params) {
        const { userId, mealCategory, foodItems, notes, source, tz } = params;
        const now = new Date();
        const todayLocal = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        let localDate = todayLocal;
        if (notes && /\byesterday|last\s+night\b/i.test(notes)) {
            const p = todayLocal.split('-').map((n) => parseInt(n, 10));
            const d = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12, 0, 0));
            d.setUTCDate(d.getUTCDate() - 1);
            localDate = d.toISOString().slice(0, 10);
        }
        const mealTimestampIso = localDate === todayLocal ? now.toISOString() : `${localDate}T13:00:00.000Z`;
        const mealId = `meal_${source}_${Date.now()}_${(0, crypto_1.randomUUID)().slice(0, 6)}`;
        const items = foodItems.map((f, idx) => ({ ...f, id: f.id.includes('tmp_') ? `item_${mealId}_${idx + 1}` : f.id }));
        const totalNutrition = nutritionDatabase_js_1.MealNutritionService.aggregateMacros(items);
        const micronutrients = nutritionDatabase_js_1.MealNutritionService.calculateMicronutrients(items);
        const healthBenefits = nutritionDatabase_js_1.MealNutritionService.deriveHealthBenefits(totalNutrition, items);
        const considerations = nutritionDatabase_js_1.MealNutritionService.deriveDietaryConsiderations(totalNutrition, items);
        const coachInsight = nutritionDatabase_js_1.MealNutritionService.generateCoachInsight('Friend', [], totalNutrition, mealCategory);
        const shortLabel = items
            .map((f) => f.name.split('/')[0].split('(')[0].trim())
            .slice(0, 3)
            .join(' & ');
        const clientMeal = {
            id: mealId,
            userId,
            mealName: shortLabel || `${mealCategory.charAt(0).toUpperCase() + mealCategory.slice(1)} Meal`,
            mealType: mealCategory,
            timestamp: mealTimestampIso,
            recognitionConfidence: 0.92,
            foods: items,
            totalNutrition,
            micronutrients,
            healthBenefits,
            considerations,
            coachInsight,
            status: 'saved',
        };
        // 1. In-memory MealStore
        mealStore_js_1.MealStore.getInstance().saveMeal(clientMeal);
        // 3. HealthMemoryStore + Postgres sync
        const memoryItems = items.map((f, idx) => ({
            id: f.id || `item_${mealId}_${idx + 1}`,
            mealId,
            userId,
            standardFoodName: f.name,
            foodCategory: 'general',
            estimatedQuantity: 1,
            servingUnit: f.servingDescription || 'portion',
            servingCount: 1,
            estimatedWeightGrams: f.estimatedWeightGrams,
            minEstimatedWeightGrams: Math.round(f.estimatedWeightGrams * 0.85),
            mostLikelyEstimatedWeightGrams: f.estimatedWeightGrams,
            maxEstimatedWeightGrams: Math.round(f.estimatedWeightGrams * 1.15),
            portionSource: 'user_confirmed',
            portionConfidence: 0.92,
            recognitionConfidence: f.confidence,
            ingredients: f.visibleIngredients.map((v) => ({ name: v, isInferred: false })),
            nutrients: {
                calories: f.nutrition.calories,
                protein: f.nutrition.protein,
                carbohydrates: f.nutrition.carbs,
                dietaryFiber: f.nutrition.fiber,
                totalFat: f.nutrition.fat,
                sugar: f.nutrition.sugar,
                sodiumMg: f.nutrition.sodium,
                potassiumMg: f.nutrition.potassium,
            },
            nutrientSource: 'IFCT_2017',
            nutrientReferenceVersion: '1.0',
            source: source === 'voice_report' ? 'voice_report' : 'manual_entry',
            confirmationStatus: 'user_confirmed',
        }));
        const memoryMeal = {
            id: mealId,
            userId,
            consumptionDate: localDate,
            consumptionTimestamp: now.toISOString(),
            localTimezone: tz,
            mealCategory,
            mealSource: source === 'voice_report' ? 'voice_report' : 'manual_entry',
            mealStatus: 'confirmed',
            mealDescription: clientMeal.mealName,
            overallAnalysisConfidence: 0.92,
            userConfirmationStatus: 'user_confirmed',
            notes,
            items: memoryItems,
            totalNutrients: {
                calories: totalNutrition.calories,
                protein: totalNutrition.proteinGrams,
                carbohydrates: totalNutrition.carbsGrams,
                dietaryFiber: totalNutrition.fiberGrams,
                totalFat: totalNutrition.fatGrams,
                sugar: totalNutrition.sugarGrams,
                sodiumMg: totalNutrition.sodiumMg,
                potassiumMg: totalNutrition.potassiumMg,
                proteinPercent: totalNutrition.proteinPercent,
                carbsPercent: totalNutrition.carbsPercent,
                fatPercent: totalNutrition.fatPercent,
            },
            coachInsight,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
        };
        const hasPg = Boolean(supabaseClient_js_1.SupabaseDb.getPool());
        healthMemoryStore_js_1.healthMemoryStore.saveMeal(memoryMeal, hasPg);
        if (hasPg) {
            await supabaseClient_js_1.SupabaseDb.syncMeal({ ...memoryMeal, micronutrients, healthBenefits, considerations });
            await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(userId, localDate);
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        return clientMeal;
    }
}
exports.ConversationalLoggingService = ConversationalLoggingService;

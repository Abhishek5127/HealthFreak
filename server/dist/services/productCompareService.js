"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProductCompareService = void 0;
const genai_1 = require("@google/genai");
const index_js_1 = require("../config/index.js");
const LANG_CODE_NAMES = {
    en: 'English',
    hi: 'Hindi',
    cs: 'Czech',
    fr: 'French',
    de: 'German',
    es: 'Spanish',
    it: 'Italian',
    pt: 'Portuguese',
    pl: 'Polish',
    uk: 'Ukrainian',
    ru: 'Russian',
    ja: 'Japanese',
    ko: 'Korean',
    zh: 'Chinese',
    ar: 'Arabic',
    nl: 'Dutch',
    tr: 'Turkish',
};
const TARGET_LANG_SHORT = {
    English: 'EN',
    Hindi: 'HI',
    Hinglish: 'HI-EN',
    Spanish: 'ES',
    French: 'FR',
    German: 'DE',
    Japanese: 'JA',
    Arabic: 'AR',
};
const HARMFUL_INGREDIENT_RULES = [
    {
        name: 'Partially Hydrogenated / Trans Fat',
        patterns: [/partially\s+hydrogenated/i, /\bhydrogenated\s+(vegetable|palm|soybean)?\s*oil/i, /vanaspati/i, /interesterified/i],
        severity: 'high',
        category: 'Trans / Refined Fat',
        reason: 'Raises LDL cholesterol, triggers vascular inflammation, and harms long-term heart health.',
    },
    {
        name: 'Refined Palm Oil / Palmolein',
        patterns: [/\bpalm\s*oil\b/i, /\bpalmolein\b/i, /\bpalm\s+fat\b/i, /\bpalm\s+kernel\b/i, /\bpalmový\s+olej\b/i],
        severity: 'moderate',
        category: 'Trans / Refined Fat',
        reason: 'High in palmitic saturated fat; heavily refined palm oil can stress lipid balance and acne.',
    },
    {
        name: 'High-Fructose Corn Syrup / Invert Syrup',
        patterns: [/high[- ]?fructose\s+corn\s+syrup/i, /\bhfcs\b/i, /glucose[- ]?fructose/i, /\binvert\s+sugar/i, /\bliquid\s+glucose/i, /\bcorn\s+syrup\b/i],
        severity: 'high',
        category: 'Added Sugar',
        reason: 'Rapidly spikes blood glucose and insulin, driving triglycerides, cravings, and visceral fat.',
    },
    {
        name: 'Maltodextrin',
        patterns: [/\bmaltodextrin\b/i],
        severity: 'moderate',
        category: 'Added Sugar',
        reason: 'Ultra-high glycemic starch (~100+ GI) that spikes blood sugar faster than table sugar.',
    },
    {
        name: 'Added Refined Sugar',
        patterns: [/\brefined\s+sugar\b/i, /\bcane\s+sugar\b/i, /\badded\s+sugar/i, /\bdextrose\b/i, /\bsucrose\b/i, /\bcukru?\b/i],
        severity: 'low',
        category: 'Added Sugar',
        reason: 'Contributes empty calories and insulin surges when consumed frequently.',
    },
    {
        name: 'Aspartame (E951)',
        patterns: [/\baspartame\b/i, /\be951\b/i],
        severity: 'high',
        category: 'Artificial Sweetener',
        reason: 'Artificial intense sweetener linked to headache/appetite signaling concerns in sensitive individuals.',
    },
    {
        name: 'Acesulfame-K (E950)',
        patterns: [/\bacesulfame/i, /\be950\b/i],
        severity: 'moderate',
        category: 'Artificial Sweetener',
        reason: 'Zero-calorie artificial sweetener that may disturb gut microbiome balance when used daily.',
    },
    {
        name: 'Sucralose (E955) / Saccharin (E954)',
        patterns: [/\bsucralose\b/i, /\be955\b/i, /\bsaccharin\b/i, /\be954\b/i],
        severity: 'moderate',
        category: 'Artificial Sweetener',
        reason: 'Can alter gut bacteria diversity and insulin response with frequent consumption.',
    },
    {
        name: 'Artificial Food Dyes (E102 / E110 / E129 / E133)',
        patterns: [/tartrazine/i, /sunset\s+yellow/i, /allura\s+red/i, /brilliant\s+blue/i, /red\s*#?40/i, /yellow\s*#?[56]/i, /blue\s*#?1/i, /\be102\b/i, /\be110\b/i, /\be122\b/i, /\be124\b/i, /\be129\b/i, /\be133\b/i, /\bsynthetic\s+(food\s*)?colou?r/i],
        severity: 'high',
        category: 'Artificial Dye',
        reason: 'Synthetic petroleum-based dyes linked to sensitivity reactions and behavioral irritability.',
    },
    {
        name: 'Sodium Nitrite / Nitrate (E250 / E251)',
        patterns: [/sodium\s+nitrit/i, /sodium\s+nitrat/i, /\be250\b/i, /\be251\b/i],
        severity: 'high',
        category: 'Preservative',
        reason: 'Can form nitrosamines during digestion/cooking; avoid frequent intake in processed foods.',
    },
    {
        name: 'Synthetic Antioxidants (TBHQ / BHA / BHT)',
        patterns: [/\btbhq\b/i, /\be319\b/i, /\bbha\b/i, /\be320\b/i, /\bbht\b/i, /\be321\b/i],
        severity: 'high',
        category: 'Preservative',
        reason: 'Synthetic oil preservatives used for long shelf life; frequent intake is discouraged.',
    },
    {
        name: 'Sodium Benzoate / Potassium Sorbate (E211 / E202)',
        patterns: [/sodium\s+benzoate/i, /\be211\b/i, /potassium\s+sorbate/i, /\be202\b/i],
        severity: 'moderate',
        category: 'Preservative',
        reason: 'Chemical preservatives; benzoates with vitamin C can form trace benzene.',
    },
    {
        name: 'Industrial Emulsifiers (Carrageenan / Polysorbate)',
        patterns: [/carrageenan/i, /\be407\b/i, /polysorbate/i, /\be433\b/i, /\bdatem\b/i, /\be471\b/i, /\be472/i, /carboxymethyl\s*cellulose/i, /\be466\b/i],
        severity: 'moderate',
        category: 'Emulsifier',
        reason: 'Industrial thickeners/emulsifiers can irritate the gut lining in sensitive people.',
    },
    {
        name: 'MSG / Flavor Enhancers (E621 / E627 / E631)',
        patterns: [/monosodium\s+glutamate/i, /\bmsg\b/i, /\be621\b/i, /\be627\b/i, /\be631\b/i, /hydrolysed\s+vegetable\s+protein/i, /hydrolyzed\s+vegetable\s+protein/i],
        severity: 'low',
        category: 'Ultra-Processed',
        reason: 'Hyper-palatable flavor enhancers that can drive overeating and bloating.',
    },
    {
        name: 'Titanium Dioxide (E171) / Potassium Bromate',
        patterns: [/titanium\s+dioxide/i, /\be171\b/i, /potassium\s+bromate/i, /\be924\b/i],
        severity: 'high',
        category: 'Artificial Dye',
        reason: 'Restricted/banned in EU food products due to safety and thyroid concerns.',
    },
    {
        name: 'Refined Wheat Flour (Maida)',
        patterns: [/\bmaida\b/i, /refined\s+wheat\s+flour/i, /bleached\s+wheat\s+flour/i],
        severity: 'low',
        category: 'Ultra-Processed',
        reason: 'Low-fiber refined grain flour that raises blood sugar quickly.',
    },
];
class ProductCompareService {
    static ai = null;
    static getAiClient() {
        const apiKey = index_js_1.config.gemini.apiKey;
        if (!apiKey || apiKey.includes('DemoKey')) {
            return null;
        }
        if (!this.ai) {
            this.ai = new genai_1.GoogleGenAI({ apiKey });
        }
        return this.ai;
    }
    static getTargetShortCode(targetLang) {
        return TARGET_LANG_SHORT[targetLang] || 'EN';
    }
    static mergeHarmfulFlags(baseFlags, aiFlags) {
        const merged = [...baseFlags];
        if (!Array.isArray(aiFlags))
            return merged;
        const STOP_TOKENS = new Set(['content', 'very', 'high', 'added', 'excess', 'elevated', 'refined', 'artificial', 'and', 'or']);
        const tokenize = (s) => s
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length > 2 && !STOP_TOKENS.has(w));
        const isDuplicateFlag = (candidateName) => {
            const lowerCand = candidateName.trim().toLowerCase();
            const candTokens = tokenize(lowerCand);
            return merged.some((existing) => {
                const lowerEx = existing.name.trim().toLowerCase();
                if (lowerEx === lowerCand || lowerEx.includes(lowerCand) || lowerCand.includes(lowerEx)) {
                    return true;
                }
                const exTokens = tokenize(lowerEx);
                const overlap = candTokens.filter((t) => exTokens.includes(t));
                return overlap.length > 0 && overlap.length >= Math.min(candTokens.length, exTokens.length);
            });
        };
        for (const h of aiFlags) {
            const name = String(h?.name || '').trim();
            if (!name || isDuplicateFlag(name))
                continue;
            merged.push({
                name,
                matchedText: h.matchedText ? String(h.matchedText) : undefined,
                severity: h.severity === 'high' || h.severity === 'moderate' ? h.severity : 'low',
                category: h.category || 'Ultra-Processed',
                reason: String(h.reason || 'Flagged by AI ingredient safety review.'),
            });
        }
        return merged;
    }
    static detectHarmfulIngredients(ingredientsText, per100g, additivesTags = [], userAllergens = []) {
        const combined = `${ingredientsText || ''} ${(additivesTags || []).join(' ')}`.trim();
        const flags = [];
        const seen = new Set();
        if (combined) {
            for (const rule of HARMFUL_INGREDIENT_RULES) {
                for (const rx of rule.patterns) {
                    const match = combined.match(rx);
                    if (match) {
                        if (!seen.has(rule.name)) {
                            seen.add(rule.name);
                            flags.push({
                                name: rule.name,
                                matchedText: match[0],
                                severity: rule.severity,
                                category: rule.category,
                                reason: rule.reason,
                            });
                        }
                        break;
                    }
                }
            }
        }
        if (per100g.sugar >= 22.5 && !seen.has('Very High Sugar Content')) {
            seen.add('Very High Sugar Content');
            flags.push({
                name: 'Very High Sugar Content',
                matchedText: `${per100g.sugar.toFixed(1)}g sugar / 100g`,
                severity: 'high',
                category: 'Added Sugar',
                reason: 'Above 22.5g sugar per 100g; causes sharp glucose and insulin spikes.',
            });
        }
        else if (per100g.sugar >= 12.5 && !seen.has('Elevated Sugar Content')) {
            seen.add('Elevated Sugar Content');
            flags.push({
                name: 'Elevated Sugar Content',
                matchedText: `${per100g.sugar.toFixed(1)}g sugar / 100g`,
                severity: 'moderate',
                category: 'Added Sugar',
                reason: 'Contains 12.5g+ sugar per 100g; moderate portion recommended.',
            });
        }
        if (per100g.saturatedFat >= 5 && !seen.has('High Saturated Fat')) {
            seen.add('High Saturated Fat');
            flags.push({
                name: 'High Saturated Fat',
                matchedText: `${per100g.saturatedFat.toFixed(1)}g sat. fat / 100g`,
                severity: per100g.saturatedFat >= 10 ? 'high' : 'moderate',
                category: 'Trans / Refined Fat',
                reason: 'High saturated fat per 100g can elevate LDL cholesterol over time.',
            });
        }
        if (per100g.salt >= 1.5 && !seen.has('High Sodium / Salt')) {
            seen.add('High Sodium / Salt');
            flags.push({
                name: 'High Sodium / Salt',
                matchedText: `${per100g.salt.toFixed(2)}g salt / 100g`,
                severity: 'moderate',
                category: 'Excess Sodium',
                reason: 'Above 1.5g salt per 100g; may drive water retention and high blood pressure.',
            });
        }
        const lowerCombined = combined.toLowerCase();
        for (const allergy of userAllergens || []) {
            const clean = String(allergy || '').trim().toLowerCase();
            if (!clean || clean === 'none')
                continue;
            const checks = [clean];
            if (clean.includes('lactose') || clean.includes('dairy')) {
                checks.push('milk', 'lactose', 'whey', 'casein', 'cream', 'butter', 'cheese', 'yogurt', 'curd', 'paneer', 'mléko');
            }
            if (clean.includes('gluten') || clean.includes('wheat')) {
                checks.push('wheat', 'gluten', 'barley', 'rye', 'maida', 'semolina', 'pšenice');
            }
            if (clean.includes('peanut'))
                checks.push('peanut', 'groundnut');
            if (clean.includes('soy'))
                checks.push('soy', 'soya', 'soybean');
            if (clean.includes('nut'))
                checks.push('almond', 'cashew', 'walnut', 'hazelnut', 'pistachio');
            const hit = checks.find((kw) => kw.length > 2 && lowerCombined.includes(kw));
            if (hit) {
                const flagName = `Personal Sensitivity: ${allergy}`;
                if (!seen.has(flagName)) {
                    seen.add(flagName);
                    flags.push({
                        name: flagName,
                        matchedText: hit,
                        severity: 'high',
                        category: 'Allergen',
                        reason: `Matches "${allergy}" saved in your HealthFreak profile.`,
                    });
                }
            }
        }
        return flags;
    }
    static computeNutriScore(per100g, harmfulCount, explicitGrade, explicitPoints) {
        let score = 78;
        score -= Math.min(28, Math.max(0, per100g.sugar * 1.15));
        score -= Math.min(22, Math.max(0, per100g.saturatedFat * 1.8));
        score -= Math.min(18, Math.max(0, per100g.salt * 8.5));
        score -= Math.min(16, Math.max(0, (per100g.calories - 90) * 0.04));
        score -= Math.min(24, harmfulCount * 7);
        score += Math.min(15, per100g.protein * 1.25);
        score += Math.min(14, per100g.fiber * 2.2);
        const computed = Math.max(5, Math.min(98, Math.round(score)));
        let grade = computed >= 76 ? 'A' : computed >= 58 ? 'B' : computed >= 40 ? 'C' : computed >= 24 ? 'D' : 'E';
        const g = explicitGrade?.trim().toUpperCase();
        if (g === 'A' || g === 'B' || g === 'C' || g === 'D' || g === 'E') {
            grade = g;
        }
        let points = computed;
        if (typeof explicitPoints === 'number' && Number.isFinite(explicitPoints)) {
            if (explicitPoints >= -15 && explicitPoints <= 40 && explicitGrade) {
                const mapped = Math.round(100 - ((explicitPoints + 15) / 55) * 85);
                points = Math.max(8, Math.min(96, Math.round((mapped + computed) / 2)));
            }
            else if (explicitPoints > 40 && explicitPoints <= 100) {
                points = Math.round(explicitPoints);
            }
        }
        return { grade, points };
    }
    static parseNumber(val, fallback = 0) {
        const n = Number(val);
        return Number.isFinite(n) ? Math.max(0, +n.toFixed(2)) : fallback;
    }
    static mapOpenFoodFactsProduct(raw, barcode, targetLang, userAllergens) {
        const n = raw?.nutriments || {};
        const caloriesRaw = n['energy-kcal_100g'] ??
            n['energy-kcal_value'] ??
            (n['energy_100g'] ? Number(n['energy_100g']) / 4.184 : 0);
        const saltRaw = n['salt_100g'] ?? (n['sodium_100g'] ? Number(n['sodium_100g']) * 2.5 : 0);
        const per100g = {
            calories: Math.round(this.parseNumber(caloriesRaw)),
            protein: this.parseNumber(n['proteins_100g']),
            carbs: this.parseNumber(n['carbohydrates_100g']),
            fat: this.parseNumber(n['fat_100g']),
            sugar: this.parseNumber(n['sugars_100g']),
            saturatedFat: this.parseNumber(n['saturated-fat_100g']),
            fiber: this.parseNumber(n['fiber_100g']),
            salt: this.parseNumber(saltRaw),
        };
        const langCode = String(raw?.lang || 'en').toLowerCase().slice(0, 2);
        const originalName = String(raw?.product_name || raw?.product_name_en || 'Packaged Food Product').trim();
        const enName = String(raw?.product_name_en || originalName).trim();
        const originalIngredients = String(raw?.ingredients_text || raw?.ingredients_text_en || 'Ingredients not listed on barcode record.').trim();
        const enIngredients = String(raw?.ingredients_text_en || originalIngredients).trim();
        const additivesTags = Array.isArray(raw?.additives_tags)
            ? raw.additives_tags.map((t) => t.replace(/^en:/i, '').replace(/-/g, ' '))
            : [];
        const allergens = Array.isArray(raw?.allergens_tags)
            ? raw.allergens_tags.map((t) => t.replace(/^[a-z]{2}:/i, '').replace(/-/g, ' '))
            : [];
        const harmfulIngredients = this.detectHarmfulIngredients(`${enIngredients} ${originalIngredients}`, per100g, additivesTags, userAllergens);
        const { grade, points } = this.computeNutriScore(per100g, harmfulIngredients.length, raw?.nutriscore_grade, raw?.nutriscore_score);
        const targetShort = this.getTargetShortCode(targetLang);
        const srcUpper = langCode.toUpperCase();
        const needsTranslationLabel = srcUpper !== targetShort && Boolean(LANG_CODE_NAMES[langCode]);
        return {
            id: `prod_${barcode || Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            barcode: barcode || raw?.code,
            name: targetShort === 'EN' ? enName : originalName,
            originalName: originalName !== enName || needsTranslationLabel ? originalName : undefined,
            brand: String(raw?.brands || 'Store Brand').split(',')[0].trim() || 'Store Brand',
            imageUrl: raw?.image_front_small_url || raw?.image_front_url || raw?.image_url || null,
            source: 'Open Food Facts',
            sourceLang: srcUpper,
            targetLang: targetShort,
            translatedFrom: needsTranslationLabel ? LANG_CODE_NAMES[langCode] : undefined,
            nutriScoreGrade: grade,
            nutriScorePoints: points,
            novaGroup: raw?.nova_group >= 1 && raw?.nova_group <= 4
                ? Number(raw.nova_group)
                : undefined,
            per100g,
            servingSize: raw?.serving_size || undefined,
            ingredientsText: targetShort === 'EN' ? enIngredients : originalIngredients,
            originalIngredientsText: originalIngredients !== enIngredients || needsTranslationLabel
                ? originalIngredients
                : undefined,
            harmfulIngredients,
            allergens,
            benefitSummary: this.buildFallbackBenefitSummary(enName, per100g, harmfulIngredients),
            keyIngredientHighlights: [],
            scannedAt: Date.now(),
        };
    }
    static buildFallbackBenefitSummary(name, per100g, harmful) {
        const positives = [];
        if (per100g.protein >= 8)
            positives.push(`good protein (${per100g.protein}g/100g) for satiety and muscle repair`);
        if (per100g.fiber >= 4)
            positives.push(`solid dietary fiber (${per100g.fiber}g/100g) supporting digestion`);
        if (per100g.sugar <= 5)
            positives.push(`low sugar (${per100g.sugar}g/100g) for steady blood glucose`);
        if (harmful.length === 0)
            positives.push('clean ingredient profile with zero flagged artificial additives');
        const benefitPart = positives.length > 0
            ? `${name} provides ${positives.join(', ')}.`
            : `${name} supplies ${per100g.calories} kcal, ${per100g.protein}g protein, and ${per100g.carbs}g carbs per 100g.`;
        const riskPart = harmful.length > 0
            ? ` Caution: ${harmful.length} flagged item${harmful.length > 1 ? 's' : ''} (${harmful.slice(0, 3).map((h) => h.name).join(', ')}).`
            : ' Safe for regular inclusion in a balanced routine.';
        return `${benefitPart}${riskPart}`;
    }
    static async enrichAndTranslateWithGemini(product, targetLang, userGoals, userAllergens) {
        const ai = this.getAiClient();
        if (!ai)
            return product;
        const targetShort = this.getTargetShortCode(targetLang);
        const shouldTranslate = targetLang !== 'English' || (product.sourceLang && product.sourceLang !== 'EN');
        const prompt = `Analyze this food product for HealthFreak Product Compare & Safety Scanner.
Product Name: "${product.originalName || product.name}"
Brand: "${product.brand}"
Source Language Hint: "${product.sourceLang || 'auto'}"
Target Output Language: "${targetLang}"
Nutrition per 100g: ${JSON.stringify(product.per100g)}
Ingredients: "${product.originalIngredientsText || product.ingredientsText}"
User Goals: ${JSON.stringify(userGoals)}
User Allergens/Intolerances: ${JSON.stringify(userAllergens)}

Tasks:
1. ${shouldTranslate ? `Translate the product name and ingredients list cleanly into ${targetLang}.` : 'Keep natural clean English naming and ingredients formatting.'}
2. Identify the source language name (e.g., "Czech", "French", "Hindi", "English") and 2-letter code (e.g. "CS", "FR", "HI", "EN").
3. Scan ingredients & additives carefully for harmful/risky substances (trans/hydrogenated oils, refined palm oil, HFCS/glucose syrup, maltodextrin, artificial sweeteners, synthetic E-dyes, nitrites, TBHQ/BHA/BHT, benzoate/sorbate, harsh emulsifiers like carrageenan/polysorbate, excess sugar/sodium, or user allergens). Only flag real concerns found in the text or macro thresholds.
4. Write a concise 3-4 sentence "benefitSummary" explaining what the core ingredients do nutritionally AND any health cautions.

Return STRICT JSON:
{
  "translatedName": "string",
  "translatedIngredients": "string",
  "detectedSourceLangName": "English",
  "detectedSourceLangCode": "EN",
  "additionalHarmful": [
    {
      "name": "string",
      "matchedText": "string",
      "severity": "high" | "moderate" | "low",
      "category": "Trans / Refined Fat" | "Added Sugar" | "Artificial Sweetener" | "Artificial Dye" | "Preservative" | "Emulsifier" | "Excess Sodium" | "Allergen" | "Ultra-Processed",
      "reason": "string (in ${targetLang})"
    }
  ],
  "benefitSummary": "string (in ${targetLang})"
}`;
        try {
            const response = await ai.models.generateContent({
                model: index_js_1.config.gemini.model || 'gemini-3.5-flash-lite',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                config: { responseMimeType: 'application/json' },
            });
            const raw = response.text?.trim();
            if (!raw)
                return product;
            const parsed = JSON.parse(raw);
            const mergedHarmful = this.mergeHarmfulFlags(product.harmfulIngredients, parsed.additionalHarmful);
            const srcCode = String(parsed.detectedSourceLangCode || product.sourceLang || 'EN').toUpperCase().slice(0, 2);
            const srcName = parsed.detectedSourceLangName ? String(parsed.detectedSourceLangName) : product.translatedFrom;
            const isTranslated = srcCode !== targetShort && Boolean(srcName);
            const { grade, points } = this.computeNutriScore(product.per100g, mergedHarmful.length, product.nutriScoreGrade, product.nutriScorePoints);
            return {
                ...product,
                name: parsed.translatedName ? String(parsed.translatedName).trim() : product.name,
                originalName: product.originalName || (isTranslated ? product.name : undefined),
                ingredientsText: parsed.translatedIngredients
                    ? String(parsed.translatedIngredients).trim()
                    : product.ingredientsText,
                originalIngredientsText: product.originalIngredientsText || (isTranslated ? product.ingredientsText : undefined),
                sourceLang: srcCode,
                targetLang: targetShort,
                translatedFrom: isTranslated ? srcName : undefined,
                harmfulIngredients: mergedHarmful,
                nutriScoreGrade: grade,
                nutriScorePoints: points,
                benefitSummary: parsed.benefitSummary
                    ? String(parsed.benefitSummary).trim()
                    : product.benefitSummary,
            };
        }
        catch (err) {
            console.warn('[ProductCompareService] Gemini enrich skipped:', err?.message);
            return product;
        }
    }
    static async lookupBarcode(barcode, targetLang = 'English', userGoals = [], userAllergens = []) {
        const cleanCode = barcode.trim().replace(/\s+/g, '');
        if (!cleanCode)
            return null;
        const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanCode)}.json?fields=code,product_name,product_name_en,brands,image_front_small_url,image_front_url,image_url,nutriments,nutriscore_grade,nutriscore_score,nova_group,ingredients_text,ingredients_text_en,lang,additives_tags,allergens_tags,serving_size`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8500);
        try {
            const res = await fetch(url, {
                headers: {
                    'User-Agent': 'HealthFreak/1.1 (support@healthfreak.app)',
                    Accept: 'application/json',
                },
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (!res.ok)
                return null;
            const data = await res.json();
            if (data?.status !== 1 || !data?.product) {
                return null;
            }
            const mapped = this.mapOpenFoodFactsProduct(data.product, cleanCode, targetLang, userAllergens);
            return await this.enrichAndTranslateWithGemini(mapped, targetLang, userGoals, userAllergens);
        }
        catch (err) {
            clearTimeout(timer);
            console.warn('[ProductCompareService] OpenFoodFacts barcode lookup error:', err?.message);
            return null;
        }
    }
    static async searchByQuery(query, targetLang = 'English', userGoals = [], userAllergens = []) {
        const clean = query.trim();
        if (!clean)
            return [];
        // If purely numeric >= 8 chars, try exact barcode first
        if (/^\d{8,14}$/.test(clean)) {
            const exact = await this.lookupBarcode(clean, targetLang, userGoals, userAllergens);
            if (exact)
                return [exact];
        }
        const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(clean)}&search_simple=1&action=process&json=1&page_size=5&fields=code,product_name,product_name_en,brands,image_front_small_url,image_front_url,nutriments,nutriscore_grade,nutriscore_score,nova_group,ingredients_text,ingredients_text_en,lang,additives_tags,allergens_tags,serving_size`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8500);
        let results = [];
        try {
            const res = await fetch(url, {
                headers: {
                    'User-Agent': 'HealthFreak/1.1 (support@healthfreak.app)',
                    Accept: 'application/json',
                },
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (res.ok) {
                const data = await res.json();
                const rawProducts = Array.isArray(data?.products) ? data.products : [];
                results = rawProducts
                    .filter((p) => Boolean(p?.product_name || p?.product_name_en))
                    .slice(0, 4)
                    .map((p) => this.mapOpenFoodFactsProduct(p, p.code, targetLang, userAllergens));
            }
        }
        catch (err) {
            clearTimeout(timer);
            console.warn('[ProductCompareService] Search error:', err?.message);
        }
        if (results.length > 0) {
            results[0] = await this.enrichAndTranslateWithGemini(results[0], targetLang, userGoals, userAllergens);
            return results;
        }
        // Fallback: Ask Gemini knowledge for common packaged grocery item if OFF search returned empty
        const ai = this.getAiClient();
        if (!ai)
            return [];
        try {
            const prompt = `Provide accurate typical nutrition per 100g, ingredients list, and safety audit for this grocery food item: "${clean}".
Output language: "${targetLang}". User allergens: ${JSON.stringify(userAllergens)}.
Return STRICT JSON:
{
  "name": "string",
  "brand": "string",
  "per100g": { "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "sugar": 0, "saturatedFat": 0, "fiber": 0, "salt": 0 },
  "ingredientsText": "string",
  "benefitSummary": "string"
}`;
            const resp = await ai.models.generateContent({
                model: index_js_1.config.gemini.model || 'gemini-3.5-flash-lite',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                config: { responseMimeType: 'application/json' },
            });
            const parsed = JSON.parse(resp.text?.trim() || '{}');
            if (parsed?.name) {
                const per100g = {
                    calories: Math.round(this.parseNumber(parsed.per100g?.calories, 100)),
                    protein: this.parseNumber(parsed.per100g?.protein),
                    carbs: this.parseNumber(parsed.per100g?.carbs),
                    fat: this.parseNumber(parsed.per100g?.fat),
                    sugar: this.parseNumber(parsed.per100g?.sugar),
                    saturatedFat: this.parseNumber(parsed.per100g?.saturatedFat),
                    fiber: this.parseNumber(parsed.per100g?.fiber),
                    salt: this.parseNumber(parsed.per100g?.salt),
                };
                const ingredientsText = String(parsed.ingredientsText || clean);
                const harmfulIngredients = this.detectHarmfulIngredients(ingredientsText, per100g, [], userAllergens);
                const { grade, points } = this.computeNutriScore(per100g, harmfulIngredients.length);
                return [
                    {
                        id: `prod_search_${Date.now()}`,
                        name: String(parsed.name),
                        brand: String(parsed.brand || 'Common Brand'),
                        imageUrl: null,
                        source: 'Product Search',
                        sourceLang: this.getTargetShortCode(targetLang),
                        targetLang: this.getTargetShortCode(targetLang),
                        nutriScoreGrade: grade,
                        nutriScorePoints: points,
                        per100g,
                        ingredientsText,
                        harmfulIngredients,
                        allergens: [],
                        benefitSummary: String(parsed.benefitSummary ||
                            this.buildFallbackBenefitSummary(parsed.name, per100g, harmfulIngredients)),
                        keyIngredientHighlights: [],
                        scannedAt: Date.now(),
                    },
                ];
            }
        }
        catch (err) {
            console.warn('[ProductCompareService] Gemini search fallback failed:', err?.message);
        }
        return [];
    }
    static async analyzeProductImage(imageBuffer, mimeType = 'image/jpeg', targetLang = 'English', userGoals = [], userAllergens = []) {
        const ai = this.getAiClient();
        if (!ai) {
            throw new Error('Gemini API key not configured for label photo scanning.');
        }
        const base64Data = imageBuffer.toString('base64');
        const modelsToTry = [
            index_js_1.config.gemini.visionModel || process.env.GEMINI_VISION_MODEL || 'gemini-3.8-flash',
            'gemini-3.5-flash-lite',
            'gemini-flash-latest',
        ];
        const targetShort = this.getTargetShortCode(targetLang);
        const prompt = `You are a clinical nutritionist and packaged-food label OCR analyzer.
Inspect this photo of a food package (front label, nutrition facts table, or ingredients list, in ANY language).
1. Read exact nutrition values normalized to **per 100g / 100ml** (convert from per-serving if needed).
2. Extract the FULL ingredients list (in original language AND translated cleanly into ${targetLang}).
3. Identify any harmful or ultra-processed ingredients (palm oil, trans/hydrogenated oil, HFCS, liquid glucose, maltodextrin, artificial sweeteners, E-number synthetic dyes, preservatives like E211/E250/TBHQ/BHA/BHT, industrial emulsifiers, excess sugar/sodium, or user allergens: ${JSON.stringify(userAllergens)}).
4. Write a clear 3-4 sentence "benefitSummary" for the "Benefits of ingredients" view explaining the nutritional benefits and any health cautions for goals ${JSON.stringify(userGoals)}.

If the image is NOT a packaged food / nutrition label / food item, return { "status": "not_product", "error": "Please point camera at a food package, nutrition table, or ingredients label." }.

Otherwise return STRICT JSON:
{
  "status": "success",
  "originalName": "string",
  "translatedName": "string (in ${targetLang})",
  "brand": "string",
  "barcodeIfVisible": "string or null",
  "sourceLangName": "e.g. English / Czech / Hindi / French",
  "sourceLangCode": "EN / CS / HI / FR",
  "servingSize": "e.g. 150g or 30g",
  "per100g": { "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "sugar": 0, "saturatedFat": 0, "fiber": 0, "salt": 0 },
  "originalIngredientsText": "string",
  "translatedIngredientsText": "string (in ${targetLang})",
  "harmfulIngredients": [
    {
      "name": "string",
      "matchedText": "string",
      "severity": "high" | "moderate" | "low",
      "category": "Trans / Refined Fat" | "Added Sugar" | "Artificial Sweetener" | "Artificial Dye" | "Preservative" | "Emulsifier" | "Excess Sodium" | "Allergen" | "Ultra-Processed",
      "reason": "string (in ${targetLang})"
    }
  ],
  "benefitSummary": "string (in ${targetLang})"
}`;
        let parsed = null;
        let lastErr = null;
        for (const model of modelsToTry) {
            try {
                const res = await ai.models.generateContent({
                    model,
                    contents: [
                        {
                            role: 'user',
                            parts: [
                                { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64Data } },
                                { text: prompt },
                            ],
                        },
                    ],
                    config: { responseMimeType: 'application/json' },
                });
                const text = res.text?.trim();
                if (text) {
                    parsed = JSON.parse(text);
                    break;
                }
            }
            catch (err) {
                lastErr = err;
            }
        }
        if (!parsed) {
            throw new Error(lastErr?.message || 'Unable to read product packaging photo.');
        }
        if (parsed.status === 'not_product') {
            throw new Error(parsed.error || 'No food product detected in image.');
        }
        const per100g = {
            calories: Math.round(this.parseNumber(parsed.per100g?.calories, 0)),
            protein: this.parseNumber(parsed.per100g?.protein),
            carbs: this.parseNumber(parsed.per100g?.carbs),
            fat: this.parseNumber(parsed.per100g?.fat),
            sugar: this.parseNumber(parsed.per100g?.sugar),
            saturatedFat: this.parseNumber(parsed.per100g?.saturatedFat),
            fiber: this.parseNumber(parsed.per100g?.fiber),
            salt: this.parseNumber(parsed.per100g?.salt),
        };
        const originalIngredientsText = String(parsed.originalIngredientsText || '').trim();
        const translatedIngredientsText = String(parsed.translatedIngredientsText || originalIngredientsText || 'Ingredients extracted from label.').trim();
        const deterministicFlags = this.detectHarmfulIngredients(`${originalIngredientsText} ${translatedIngredientsText}`, per100g, [], userAllergens);
        const mergedHarmful = this.mergeHarmfulFlags(deterministicFlags, parsed.harmfulIngredients);
        const srcCode = String(parsed.sourceLangCode || targetShort).toUpperCase().slice(0, 2);
        const srcName = parsed.sourceLangName ? String(parsed.sourceLangName) : undefined;
        const isTranslated = srcCode !== targetShort && Boolean(srcName);
        const { grade, points } = this.computeNutriScore(per100g, mergedHarmful.length);
        const translatedName = String(parsed.translatedName || parsed.originalName || 'Scanned Product').trim();
        const originalName = parsed.originalName ? String(parsed.originalName).trim() : undefined;
        return {
            id: `prod_scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            barcode: parsed.barcodeIfVisible || undefined,
            name: translatedName,
            originalName: originalName && originalName !== translatedName ? originalName : undefined,
            brand: String(parsed.brand || 'Packaged Label').trim(),
            imageUrl: null,
            source: 'AI Label Scan',
            sourceLang: srcCode,
            targetLang: targetShort,
            translatedFrom: isTranslated ? srcName : undefined,
            nutriScoreGrade: grade,
            nutriScorePoints: points,
            per100g,
            servingSize: parsed.servingSize ? String(parsed.servingSize) : undefined,
            ingredientsText: translatedIngredientsText,
            originalIngredientsText: originalIngredientsText && originalIngredientsText !== translatedIngredientsText
                ? originalIngredientsText
                : undefined,
            harmfulIngredients: mergedHarmful,
            allergens: [],
            benefitSummary: String(parsed.benefitSummary ||
                this.buildFallbackBenefitSummary(translatedName, per100g, mergedHarmful)),
            keyIngredientHighlights: [],
            scannedAt: Date.now(),
        };
    }
    static async translateProducts(products, targetLang) {
        const ai = this.getAiClient();
        const targetShort = this.getTargetShortCode(targetLang);
        if (!ai || products.length === 0) {
            return products.map((p) => ({ ...p, targetLang: targetShort }));
        }
        try {
            const compactInput = products.map((p) => ({
                id: p.id,
                name: p.originalName || p.name,
                ingredientsText: p.originalIngredientsText || p.ingredientsText,
                benefitSummary: p.benefitSummary,
                harmfulReasons: p.harmfulIngredients.map((h) => h.reason),
            }));
            const prompt = `Translate the following food product entries cleanly into "${targetLang}".
Return STRICT JSON:
{
  "items": [
    {
      "id": "string",
      "name": "string",
      "ingredientsText": "string",
      "benefitSummary": "string",
      "harmfulReasons": ["string"]
    }
  ]
}
Input: ${JSON.stringify(compactInput)}`;
            const res = await ai.models.generateContent({
                model: index_js_1.config.gemini.model || 'gemini-3.5-flash-lite',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                config: { responseMimeType: 'application/json' },
            });
            const parsed = JSON.parse(res.text?.trim() || '{}');
            const byId = new Map((Array.isArray(parsed.items) ? parsed.items : []).map((it) => [it.id, it]));
            return products.map((p) => {
                const tr = byId.get(p.id);
                if (!tr)
                    return { ...p, targetLang: targetShort };
                return {
                    ...p,
                    originalName: p.originalName || p.name,
                    originalIngredientsText: p.originalIngredientsText || p.ingredientsText,
                    name: tr.name ? String(tr.name) : p.name,
                    ingredientsText: tr.ingredientsText ? String(tr.ingredientsText) : p.ingredientsText,
                    benefitSummary: tr.benefitSummary ? String(tr.benefitSummary) : p.benefitSummary,
                    harmfulIngredients: p.harmfulIngredients.map((h, i) => ({
                        ...h,
                        reason: Array.isArray(tr.harmfulReasons) && tr.harmfulReasons[i]
                            ? String(tr.harmfulReasons[i])
                            : h.reason,
                    })),
                    targetLang: targetShort,
                    translatedFrom: p.sourceLang && p.sourceLang !== targetShort
                        ? LANG_CODE_NAMES[p.sourceLang.toLowerCase()] || p.sourceLang
                        : undefined,
                };
            });
        }
        catch (err) {
            console.warn('[ProductCompareService] Batch translation failed:', err?.message);
            return products;
        }
    }
    static async suggestDishes(products, targetLang = 'English', dietaryPreference = 'vegetarian', userGoals = []) {
        const names = products.map((p) => p.name);
        const ai = this.getAiClient();
        if (ai && names.length > 0) {
            try {
                const prompt = `Create 3 healthy, practical dishes using these scanned grocery products: ${JSON.stringify(names)}.
Dietary preference: ${dietaryPreference}. User goals: ${JSON.stringify(userGoals)}.
Output language: ${targetLang}.
Return STRICT JSON:
{
  "dishes": [
    {
      "id": "dish_1",
      "title": "string",
      "prepTime": "5 mins",
      "caloriesEstimate": 260,
      "proteinEstimate": 14,
      "whyHealthy": "string (1 sentence tied to goal & nutrients)",
      "ingredientsUsed": ["string"],
      "steps": ["step 1", "step 2", "step 3"]
    }
  ]
}`;
                const res = await ai.models.generateContent({
                    model: index_js_1.config.gemini.model || 'gemini-3.5-flash-lite',
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    config: { responseMimeType: 'application/json' },
                });
                const parsed = JSON.parse(res.text?.trim() || '{}');
                if (Array.isArray(parsed.dishes) && parsed.dishes.length > 0) {
                    return parsed.dishes.map((d, idx) => ({
                        id: String(d.id || `dish_${idx + 1}`),
                        title: String(d.title || 'Balanced Quick Bowl'),
                        prepTime: String(d.prepTime || '5 mins'),
                        caloriesEstimate: Math.round(this.parseNumber(d.caloriesEstimate, 240)),
                        proteinEstimate: Math.round(this.parseNumber(d.proteinEstimate, 12)),
                        whyHealthy: String(d.whyHealthy || 'Balanced protein, fiber, and controlled sugar.'),
                        ingredientsUsed: Array.isArray(d.ingredientsUsed) ? d.ingredientsUsed.map(String) : names,
                        steps: Array.isArray(d.steps) ? d.steps.map(String) : [],
                    }));
                }
            }
            catch (err) {
                console.warn('[ProductCompareService] Dish suggestion fallback triggered:', err?.message);
            }
        }
        const joined = names.slice(0, 3).join(' + ') || 'Selected items';
        const avgCal = Math.round(products.reduce((acc, p) => acc + p.per100g.calories, 0) / Math.max(1, products.length));
        const avgProt = Math.round(products.reduce((acc, p) => acc + p.per100g.protein, 0) / Math.max(1, products.length));
        return [
            {
                id: 'dish_fallback_1',
                title: `Protein & Fiber Power Bowl with ${names[0] || 'Choice'}`,
                prepTime: '5 mins',
                caloriesEstimate: Math.max(180, avgCal + 120),
                proteinEstimate: Math.max(10, avgProt + 8),
                whyHealthy: `Pairs ${joined} with soaked chia seeds and nuts to slow glucose spikes and boost satiety.`,
                ingredientsUsed: [...names.slice(0, 2), '1 tbsp Chia / Pumpkin seeds', 'Handful berries or cucumber'],
                steps: [
                    `Portion 100-150g of ${names[0] || 'your cleanest-label product'} into a bowl.`,
                    'Top with 1 tbsp pumpkin or chia seeds for extra protein and omega fats.',
                    'Add fresh herbs, cucumber, or seasonal berries instead of extra sugar.',
                ],
            },
            {
                id: 'dish_fallback_2',
                title: `Clean Energy Parfait / Savoury Plate`,
                prepTime: '4 mins',
                caloriesEstimate: Math.max(160, avgCal + 90),
                proteinEstimate: Math.max(9, avgProt + 6),
                whyHealthy: 'Portion-controlled combo that maximizes micronutrients while limiting added sugars.',
                ingredientsUsed: [...names.slice(0, 2), 'Pinch of cinnamon or roasted cumin'],
                steps: [
                    'Measure one balanced serving per person.',
                    'Pair with fiber-rich greens or oats to blunt post-meal glucose swings.',
                    'Serve fresh without ultra-processed sauces.',
                ],
            },
        ];
    }
}
exports.ProductCompareService = ProductCompareService;

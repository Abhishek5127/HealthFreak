"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CorrectnessTools = void 0;
const nutritionDatabase_js_1 = require("../../services/nutritionDatabase.js");
class CorrectnessTools {
    /**
     * Estimates weight in grams from household quantities commonly used in Indian nutrition.
     */
    static parseHouseholdGrams(foodName, quantityText = '') {
        const qLower = (quantityText || '').toLowerCase().trim();
        const fLower = (foodName || '').toLowerCase().trim();
        // Check for explicit grams like "100g", "150 gram"
        const gramMatch = qLower.match(/(\d+)\s*(g|gm|gram|ग्राम)/i);
        if (gramMatch) {
            const g = parseInt(gramMatch[1], 10);
            return { grams: g, desc: `${g}g ${foodName}` };
        }
        // Number extractor (e.g. "2 roti", "1 katori")
        const countMatch = qLower.match(/(\d+)/);
        const count = countMatch ? parseInt(countMatch[1], 10) : 1;
        // Roti / Chapati: ~40g per piece
        if (fLower.includes('roti') || fLower.includes('chapati') || fLower.includes('phulka') || fLower.includes('रोटी')) {
            const grams = count * 40;
            return { grams, desc: `${count} roti (~${grams}g)` };
        }
        // Paratha: ~80g per piece
        if (fLower.includes('paratha') || fLower.includes('पराठा')) {
            const grams = count * 80;
            return { grams, desc: `${count} paratha (~${grams}g)` };
        }
        // Katori / Bowl / Cup: ~150g for dal, sabzi, curd, khichdi
        if (qLower.includes('katori') || qLower.includes('bowl') || qLower.includes('cup') || qLower.includes('कटोरी')) {
            const grams = count * 150;
            return { grams, desc: `${count} katori (${grams}g)` };
        }
        // Idli: ~50g per piece
        if (fLower.includes('idli') || fLower.includes('इडली')) {
            const grams = count * 50;
            return { grams, desc: `${count} idli (~${grams}g)` };
        }
        // Egg: ~50g per egg
        if (fLower.includes('egg') || fLower.includes('अंडा')) {
            const grams = count * 50;
            return { grams, desc: `${count} egg (~${grams}g)` };
        }
        // Banana: ~100g per medium piece
        if (fLower.includes('banana') || fLower.includes('केला')) {
            const grams = count * 100;
            return { grams, desc: `${count} banana (~${grams}g)` };
        }
        // Default 100g standard portion
        return { grams: 100, desc: `100g ${foodName}` };
    }
    /**
     * Looks up real verified nutritional numbers from Indian food database.
     */
    static lookupFood(foodName, quantityText = '') {
        const { grams, desc } = this.parseHouseholdGrams(foodName, quantityText);
        const profile = nutritionDatabase_js_1.MealNutritionService.matchFoodItem(foodName);
        const nutrition = nutritionDatabase_js_1.MealNutritionService.calculateItemNutrition(profile.canonicalName, grams);
        const summaryText = `${desc} contains approximately ${nutrition.calories} kcal, ${nutrition.protein}g protein, ${nutrition.carbs}g carbs, and ${nutrition.fat}g fat.`;
        return {
            matchedFood: profile.canonicalName,
            quantityDescription: desc,
            estimatedGrams: grams,
            calories: nutrition.calories,
            proteinGrams: nutrition.protein,
            carbsGrams: nutrition.carbs,
            fatGrams: nutrition.fat,
            fiberGrams: nutrition.fiber,
            summaryText,
        };
    }
    /**
     * Detects food mentions in text to auto-prefetch nutrition facts.
     */
    static detectFoodMention(text) {
        const lower = (text || '').toLowerCase();
        const commonFoods = [
            'roti', 'chapati', 'paratha', 'dal', 'paneer', 'poha', 'dalia',
            'khichdi', 'idli', 'dosa', 'curd', 'dahi', 'sattu', 'egg',
            'banana', 'sprouts', 'rice', 'chawal', 'chana', 'makhana',
            'oats', 'chicken', 'fish', 'tofu', 'soya', 'रोटी', 'पनीर', 'दाल'
        ];
        for (const food of commonFoods) {
            if (lower.includes(food)) {
                return food;
            }
        }
        return null;
    }
}
exports.CorrectnessTools = CorrectnessTools;

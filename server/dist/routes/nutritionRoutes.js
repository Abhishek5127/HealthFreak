"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.nutritionRouter = void 0;
const express_1 = require("express");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const thirtyDayAnalysisService_js_1 = require("../nutrition/thirtyDayAnalysisService.js");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
exports.nutritionRouter = (0, express_1.Router)();
exports.nutritionRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
async function hydrateMealsIntoMemoryStore(userId) {
    if (!supabaseClient_js_1.SupabaseDb.getPool())
        return;
    const dbMeals = await supabaseClient_js_1.SupabaseDb.getMealsByUser(userId, undefined, 30);
    for (const m of dbMeals) {
        if (!healthMemoryStore_js_1.healthMemoryStore.meals.has(m.id)) {
            healthMemoryStore_js_1.healthMemoryStore.meals.set(m.id, {
                id: m.id,
                userId: m.userId,
                consumptionDate: m.consumptionDate || (m.timestamp || '').split('T')[0],
                consumptionTimestamp: m.timestamp,
                localTimezone: 'Asia/Kolkata',
                mealCategory: m.mealType || 'lunch',
                mealSource: 'camera_scan',
                mealStatus: 'confirmed',
                mealDescription: m.mealName,
                overallAnalysisConfidence: m.recognitionConfidence || 0.95,
                userConfirmationStatus: 'user_confirmed',
                items: (m.foods || []).map((f) => ({
                    id: f.id,
                    mealId: m.id,
                    userId: m.userId,
                    standardFoodName: f.name,
                    localizedFoodName: f.localizedName,
                    foodCategory: 'general',
                    estimatedQuantity: 1,
                    servingUnit: f.servingDescription || 'portion',
                    servingCount: 1,
                    estimatedWeightGrams: f.estimatedWeightGrams || 100,
                    portionSource: 'user_confirmed',
                    portionConfidence: 0.95,
                    recognitionConfidence: f.confidence || 0.95,
                    nutrients: {
                        calories: f.nutrition?.calories || 0,
                        protein: f.nutrition?.protein || 0,
                        carbohydrates: f.nutrition?.carbs || 0,
                        dietaryFiber: f.nutrition?.fiber || 0,
                        totalFat: f.nutrition?.fat || 0,
                    },
                    nutrientSource: 'IFCT_2017',
                    nutrientReferenceVersion: '1.0',
                    source: 'camera_scan',
                    confirmationStatus: 'user_confirmed',
                })),
                totalNutrients: {
                    calories: m.totalNutrition?.calories || 0,
                    protein: m.totalNutrition?.proteinGrams || 0,
                    carbohydrates: m.totalNutrition?.carbsGrams || 0,
                    dietaryFiber: m.totalNutrition?.fiberGrams || 0,
                    totalFat: m.totalNutrition?.fatGrams || 0,
                },
                coachInsight: m.coachInsight,
                createdAt: m.timestamp,
                updatedAt: m.timestamp,
            });
        }
    }
}
/**
 * GET /api/nutrition/daily
 * Daily nutrition totals for a specific date (defaults to today)
 */
exports.nutritionRouter.get('/daily', async (req, res) => {
    try {
        const userId = req.userId;
        const dateStr = req.query.date || new Date().toISOString().split('T')[0];
        await hydrateMealsIntoMemoryStore(userId);
        const summary = healthMemoryStore_js_1.healthMemoryStore.getDailySummary(userId, dateStr);
        res.json({ success: true, summary });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * GET /api/nutrition/last-30-days
 * Rolling 30-day nutrition history, macro averages, food frequency, and data coverage indicators
 */
exports.nutritionRouter.get('/last-30-days', async (req, res) => {
    try {
        const userId = req.userId;
        const timezone = req.query.timezone || 'Asia/Kolkata';
        await hydrateMealsIntoMemoryStore(userId);
        const report = thirtyDayAnalysisService_js_1.ThirtyDayAnalysisService.getThirtyDayNutritionHistory(userId, timezone);
        res.json({ success: true, report });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * GET /api/nutrition/trends
 * 7-day and 30-day trends with data coverage percentages
 */
exports.nutritionRouter.get('/trends', async (req, res) => {
    try {
        const userId = req.userId;
        await hydrateMealsIntoMemoryStore(userId);
        const report = thirtyDayAnalysisService_js_1.ThirtyDayAnalysisService.getThirtyDayNutritionHistory(userId);
        res.json({
            success: true,
            trends: {
                caloriesAverage: report.overallNutrition.averageDailyCalories,
                proteinAverage: report.overallNutrition.averageDailyProtein,
                fiberAverage: report.overallNutrition.averageDailyFiber,
                dataCoveragePct: report.dataReliability.coveragePercentage,
                frequentFoods: report.foodBehaviour.frequentlyConsumedFoods,
                skippedCount: report.planAdherence.explicitlySkippedMeals.length,
            },
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

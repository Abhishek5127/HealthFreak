import { Router, Request, Response } from 'express';
import { healthMemoryStore } from '../db/healthMemoryStore.js';
import { SupabaseDb } from '../db/supabaseClient.js';
import { ThirtyDayAnalysisService } from '../nutrition/thirtyDayAnalysisService.js';
import { authenticateSupabaseToken, AuthenticatedRequest } from '../middleware/authMiddleware.js';

export const nutritionRouter = Router();

nutritionRouter.use(authenticateSupabaseToken as any);

async function hydrateMealsIntoMemoryStore(userId: string): Promise<void> {
  if (!SupabaseDb.getPool()) return;
  const dbMeals = await SupabaseDb.getMealsByUser(userId, undefined, 30);
  for (const m of dbMeals) {
    if (!healthMemoryStore.meals.has(m.id)) {
      healthMemoryStore.meals.set(m.id, {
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
        items: (m.foods || []).map((f: any) => ({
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
nutritionRouter.get('/daily', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const dateStr = (req.query.date as string) || new Date().toISOString().split('T')[0];

    await hydrateMealsIntoMemoryStore(userId);
    const summary = healthMemoryStore.getDailySummary(userId, dateStr);
    res.json({ success: true, summary });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/nutrition/last-30-days
 * Rolling 30-day nutrition history, macro averages, food frequency, and data coverage indicators
 */
nutritionRouter.get('/last-30-days', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const timezone = (req.query.timezone as string) || 'Asia/Kolkata';

    await hydrateMealsIntoMemoryStore(userId);
    const report = ThirtyDayAnalysisService.getThirtyDayNutritionHistory(userId, timezone);
    res.json({ success: true, report });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/nutrition/trends
 * 7-day and 30-day trends with data coverage percentages
 */
nutritionRouter.get('/trends', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    await hydrateMealsIntoMemoryStore(userId);
    const report = ThirtyDayAnalysisService.getThirtyDayNutritionHistory(userId);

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
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});


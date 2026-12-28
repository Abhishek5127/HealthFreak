"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mealRouter = void 0;
exports.getLegacyMealJsonCount = getLegacyMealJsonCount;
exports.resetLegacyMealJsonCountForTesting = resetLegacyMealJsonCountForTesting;
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const geminiVisionService_js_1 = require("../services/geminiVisionService.js");
const mealStore_js_1 = require("../db/mealStore.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const nutritionDatabase_js_1 = require("../services/nutritionDatabase.js");
const mealFollowupService_js_1 = require("../nutrition/mealFollowupService.js");
const conversationalLoggingService_js_1 = require("../services/conversationalLoggingService.js");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const imageValidator_js_1 = require("../nutrition/imageValidator.js");
const mealRateLimiter_js_1 = require("../nutrition/mealRateLimiter.js");
const secrets_js_1 = require("../config/secrets.js");
const subscriptionService_js_1 = require("../services/subscriptionService.js");
exports.mealRouter = (0, express_1.Router)();
// Track legacy base64 JSON uploads during rollout migration window
let legacyMealJsonUsageCounter = 0;
function getLegacyMealJsonCount() {
    return legacyMealJsonUsageCounter;
}
function resetLegacyMealJsonCountForTesting() {
    legacyMealJsonUsageCounter = 0;
}
/**
 * GET /api/meals/legacy-stats
 * Returns telemetry on legacy JSON base64 upload usage (Internal admin key only, Rule X4)
 */
exports.mealRouter.get('/legacy-stats', (req, res) => {
    const internalSecret = (0, secrets_js_1.getCoachHmacSecret)();
    const adminKey = req.headers['x-internal-admin-key'];
    if (!(0, secrets_js_1.safeCompareSecrets)(adminKey, internalSecret)) {
        return res.status(401).json({ success: false, error: 'Unauthorized: internal admin key required' });
    }
    res.json({
        legacy_uses: legacyMealJsonUsageCounter,
        allow_legacy: process.env.ALLOW_LEGACY_MEAL_JSON !== 'false',
    });
});
exports.mealRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
// Multer memory storage config: max 4MB, 1 file, strict mime allowlist
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: {
        fileSize: 4 * 1024 * 1024, // 4MB strictly
        files: 1,
    },
    fileFilter: (_req, file, cb) => {
        if (ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
            cb(null, true);
        }
        else {
            cb(new Error('Invalid file format. Only JPEG, PNG, and WebP images are allowed.'));
        }
    },
});
const handleUpload = (req, res, next) => {
    upload.single('image')(req, res, (err) => {
        if (err) {
            if (err instanceof multer_1.default.MulterError && err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({
                    success: false,
                    error: 'File size exceeds maximum allowed limit of 4MB.',
                });
            }
            return res.status(400).json({
                success: false,
                error: err.message || 'File upload error',
            });
        }
        next();
    });
};
const mealStore = mealStore_js_1.MealStore.getInstance();
/**
 * POST /api/meals/analyze
 * STRICT ZERO IMAGE RETENTION: Buffer is analyzed transiently and cleared immediately.
 */
exports.mealRouter.post('/analyze', handleUpload, async (req, res) => {
    const userId = req.userId || req.body?.userId || 'anonymous';
    // 1. Per-user rate limiting (max 10 analyses / user / minute)
    const rateLimit = mealRateLimiter_js_1.mealAnalysisLimiter.checkUserRateLimit(userId);
    if (!rateLimit.allowed) {
        res.status(429).json({
            success: false,
            error: 'Rate limit exceeded: Maximum 10 meal analyses per minute.',
        });
        return;
    }
    // 2. Global concurrency limiter (max 3 concurrent analyses across the server)
    if (!mealRateLimiter_js_1.mealAnalysisLimiter.acquireConcurrencySlot()) {
        res.setHeader('Retry-After', '5');
        res.status(429).json({
            success: false,
            error: 'Maximum concurrent meal analyses (3) reached. Please retry in a few seconds.',
            retryAfter: 5,
        });
        return;
    }
    let imageBuffer = null;
    let mimeType = 'image/jpeg';
    let scanReservedDateIst;
    try {
        if (req.file) {
            imageBuffer = req.file.buffer;
            mimeType = req.file.mimetype;
        }
        else if (req.body?.imageBase64) {
            if (process.env.ALLOW_LEGACY_MEAL_JSON === 'false') {
                res.status(400).json({
                    success: false,
                    error: 'Legacy JSON base64 meal upload is deprecated and disabled. Please update your app to upload multipart/form-data images.',
                });
                return;
            }
            legacyMealJsonUsageCounter++;
            console.warn(`[Meal API DEPRECATION] Legacy JSON base64 meal upload received (count: ${legacyMealJsonUsageCounter}). Please migrate to multipart/form-data.`);
            const cleanedBase64 = req.body.imageBase64.replace(/^data:image\/\w+;base64,/, '');
            imageBuffer = Buffer.from(cleanedBase64, 'base64');
            if (req.body.mimeType) {
                mimeType = req.body.mimeType;
            }
        }
        if (!imageBuffer) {
            res.status(400).json({
                success: false,
                error: 'No image provided. Please upload an image file.',
            });
            return;
        }
        // Check file size strictly
        if (imageBuffer.length > 4 * 1024 * 1024) {
            res.status(400).json({
                success: false,
                error: 'File size exceeds maximum allowed limit of 4MB.',
            });
            return;
        }
        // 3. Magic byte check (first 4-12 bytes)
        const magic = (0, imageValidator_js_1.isValidImageMagicBytes)(imageBuffer);
        if (!magic.valid) {
            res.status(400).json({
                success: false,
                error: 'Invalid image format: Magic byte validation failed. Must be JPEG, PNG, or WebP.',
            });
            return;
        }
        const userName = req.body?.userName || 'Friend';
        const userNote = req.body?.userNote || undefined;
        let healthGoals = ['Weight management', 'Cardiovascular endurance'];
        if (req.body?.healthGoals) {
            try {
                if (typeof req.body.healthGoals === 'string' && req.body.healthGoals.trim().startsWith('[')) {
                    healthGoals = JSON.parse(req.body.healthGoals);
                }
                else if (Array.isArray(req.body.healthGoals)) {
                    healthGoals = req.body.healthGoals;
                }
                else {
                    healthGoals = [req.body.healthGoals];
                }
            }
            catch {
                healthGoals = ['Weight management', 'Cardiovascular endurance'];
            }
        }
        console.log(`[Meal API] Starting meal analysis for ${userName} (${imageBuffer.length} bytes)${userNote ? ` with note: "${userNote}"` : ''}...`);
        const scanQuota = await subscriptionService_js_1.SubscriptionService.reserveFoodScan(userId);
        if (!scanQuota.allowed) {
            res.status(402).json({
                success: false,
                code: 'LIMIT_REACHED',
                limitType: scanQuota.limitType,
                resetsAt: scanQuota.resetsAt,
                error: scanQuota.message || 'Daily food scan limit reached.',
                snapshot: scanQuota.snapshot,
            });
            return;
        }
        scanReservedDateIst = scanQuota.usageDateIst;
        const mealResult = await geminiVisionService_js_1.GeminiMealVisionProvider.analyzeMealImage(imageBuffer, mimeType, {
            userId,
            name: userName,
            healthGoals,
            userNote,
        });
        // STRICT ZERO-IMAGE RETENTION: Purge ephemeral imageUri / base64
        delete mealResult.imageUri;
        delete mealResult.imageBase64;
        // Save draft for user verification
        mealStore.saveDraft(mealResult);
        res.json({
            success: true,
            meal: mealResult,
            usage: scanQuota.snapshot,
        });
    }
    catch (err) {
        if (scanReservedDateIst) {
            await subscriptionService_js_1.SubscriptionService.refundFoodScan(userId, scanReservedDateIst).catch(() => { });
        }
        console.error('[Meal API] Error analyzing meal:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to analyze meal image',
        });
    }
    finally {
        // Release concurrency slot and clean buffer
        mealRateLimiter_js_1.mealAnalysisLimiter.releaseConcurrencySlot();
        imageBuffer = null;
    }
});
/**
 * POST /api/meals
 * Save a confirmed meal to the 30-day diary and update user's daily totals
 * STRICT ZERO-IMAGE RETENTION: Strip any image parameters before persisting!
 */
exports.mealRouter.post('/', async (req, res) => {
    try {
        const userId = req.userId;
        const mealData = req.body;
        if (!mealData || !mealData.id || !mealData.foods) {
            res.status(400).json({
                success: false,
                error: 'Invalid meal data. ID and foods list are required.',
            });
            return;
        }
        // Bind strictly to verified authenticated user
        mealData.userId = userId;
        // Strip any possible image properties
        delete mealData.imageUri;
        delete mealData.imageBase64;
        delete mealData.imageBuffer;
        const savedMeal = mealStore.saveMeal(mealData);
        // Derive local calendar date reliably (client explicit localDate/consumptionDate preferred)
        const explicitLocalDate = typeof mealData.consumptionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(mealData.consumptionDate)
            ? mealData.consumptionDate
            : typeof mealData.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(mealData.localDate)
                ? mealData.localDate
                : null;
        const localDate = explicitLocalDate ||
            new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date(savedMeal.timestamp || Date.now()));
        const memoryMealItems = (savedMeal.foods || []).map((f, idx) => ({
            id: f.id || `item_${savedMeal.id}_${idx + 1}`,
            mealId: savedMeal.id,
            userId: savedMeal.userId,
            standardFoodName: f.name,
            localizedFoodName: f.localizedName,
            foodCategory: 'general',
            estimatedQuantity: 1,
            servingUnit: f.servingDescription || 'portion',
            servingCount: 1,
            estimatedWeightGrams: f.estimatedWeightGrams || 100,
            minEstimatedWeightGrams: Math.round((f.estimatedWeightGrams || 100) * 0.8),
            mostLikelyEstimatedWeightGrams: f.estimatedWeightGrams || 100,
            maxEstimatedWeightGrams: Math.round((f.estimatedWeightGrams || 100) * 1.2),
            portionSource: 'user_confirmed',
            portionConfidence: 0.95,
            recognitionConfidence: f.confidence || 0.95,
            ingredients: [
                ...(f.visibleIngredients || []).map((vi) => ({ name: vi, isInferred: false })),
                ...(f.inferredIngredients || []).map((ii) => ({ name: ii, isInferred: true })),
            ],
            cookingMethod: f.cookingMethod,
            nutrients: {
                calories: f.nutrition?.calories || 0,
                protein: f.nutrition?.protein || 0,
                carbohydrates: f.nutrition?.carbs || 0,
                dietaryFiber: f.nutrition?.fiber || 0,
                totalFat: f.nutrition?.fat || 0,
                sugar: f.nutrition?.sugar || 0,
                sodiumMg: f.nutrition?.sodium || 0,
                potassiumMg: f.nutrition?.potassium || 0,
            },
            nutrientSource: 'IFCT_2017',
            nutrientReferenceVersion: '1.0',
            source: 'camera_scan',
            confirmationStatus: 'user_confirmed',
        }));
        const memoryMeal = {
            id: savedMeal.id,
            userId: savedMeal.userId,
            consumptionDate: localDate,
            consumptionTimestamp: savedMeal.timestamp || new Date().toISOString(),
            localTimezone: 'Asia/Kolkata',
            mealCategory: savedMeal.mealType || 'lunch',
            mealSource: 'camera_scan',
            mealStatus: 'confirmed',
            mealDescription: savedMeal.mealName || 'Logged Meal',
            overallAnalysisConfidence: savedMeal.recognitionConfidence || 0.95,
            userConfirmationStatus: 'user_confirmed',
            items: memoryMealItems,
            totalNutrients: {
                calories: savedMeal.totalNutrition?.calories || 0,
                protein: savedMeal.totalNutrition?.proteinGrams || 0,
                carbohydrates: savedMeal.totalNutrition?.carbsGrams || 0,
                dietaryFiber: savedMeal.totalNutrition?.fiberGrams || 0,
                totalFat: savedMeal.totalNutrition?.fatGrams || 0,
                sugar: savedMeal.totalNutrition?.sugarGrams || 0,
                sodiumMg: savedMeal.totalNutrition?.sodiumMg || 0,
                potassiumMg: savedMeal.totalNutrition?.potassiumMg || 0,
                proteinPercent: savedMeal.totalNutrition?.proteinPercent,
                carbsPercent: savedMeal.totalNutrition?.carbsPercent,
                fatPercent: savedMeal.totalNutrition?.fatPercent,
            },
            coachInsight: savedMeal.coachInsight,
            createdAt: savedMeal.timestamp || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        };
        const skipMemoryRemoteSync = Boolean(supabaseClient_js_1.SupabaseDb.getPool());
        healthMemoryStore_js_1.healthMemoryStore.saveMeal(memoryMeal, skipMemoryRemoteSync);
        // Persist directly to Supabase PostgreSQL and recompute daily macro snapshot before replying
        if (supabaseClient_js_1.SupabaseDb.getPool()) {
            await supabaseClient_js_1.SupabaseDb.syncMeal({
                ...memoryMeal,
                micronutrients: savedMeal.micronutrients || [],
                healthBenefits: savedMeal.healthBenefits || [],
                considerations: savedMeal.considerations || [],
            });
            await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(userId, localDate);
        }
        const dailySummary = mealStore.getDailySummary(savedMeal.userId, localDate);
        console.log(`[Meal API] Meal "${savedMeal.mealName}" persisted for ${localDate}. Today total: ${dailySummary.caloriesTotal} kcal`);
        res.json({
            success: true,
            meal: savedMeal,
            dailySummary,
        });
    }
    catch (err) {
        console.error('[Meal API] Error saving meal:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to save meal',
        });
    }
});
/**
 * GET /api/meals
 * List meals for user and optional date (backed by PostgreSQL with in-memory fallback)
 */
exports.mealRouter.get('/', async (req, res) => {
    try {
        const userId = req.userId;
        const date = req.query.date ||
            new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date());
        let meals = [];
        if (supabaseClient_js_1.SupabaseDb.getPool()) {
            const dbMeals = await supabaseClient_js_1.SupabaseDb.getMealsByUser(userId, date);
            for (const m of dbMeals) {
                mealStore.saveMeal(m);
            }
            meals = dbMeals;
        }
        else {
            meals = mealStore.getMealsByUser(userId, date);
        }
        res.json({
            success: true,
            meals,
        });
    }
    catch (err) {
        console.error('[Meal API] Error fetching meals:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to fetch meals',
        });
    }
});
/**
 * GET /api/meals/daily-summary
 * Get today's nutritional summary vs target (backed by PostgreSQL)
 */
exports.mealRouter.get('/daily-summary', async (req, res) => {
    try {
        const userId = req.userId;
        const date = req.query.date ||
            new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date());
        if (supabaseClient_js_1.SupabaseDb.getPool()) {
            const dbMeals = await supabaseClient_js_1.SupabaseDb.getMealsByUser(userId, date);
            for (const m of dbMeals) {
                mealStore.saveMeal(m);
            }
        }
        const summary = mealStore.getDailySummary(userId, date);
        res.json({
            success: true,
            summary,
        });
    }
    catch (err) {
        console.error('[Meal API] Error fetching daily summary:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to fetch daily summary',
        });
    }
});
/**
 * PATCH /api/meals/:mealId
 * Update portion weights or food items in a meal (persisted to PostgreSQL)
 */
exports.mealRouter.patch('/:mealId', async (req, res) => {
    try {
        const userId = req.userId;
        const { mealId } = req.params;
        const updates = req.body;
        if (!mealStore.getMealById(mealId) && supabaseClient_js_1.SupabaseDb.getPool()) {
            const dbMeals = await supabaseClient_js_1.SupabaseDb.getMealsByUser(userId, undefined, 30);
            for (const m of dbMeals)
                mealStore.saveMeal(m);
        }
        const updated = mealStore.updateMeal(mealId, updates);
        if (!updated || updated.userId !== userId) {
            res.status(404).json({
                success: false,
                error: `Meal ${mealId} not found`,
            });
            return;
        }
        const localDate = updated.consumptionDate ||
            new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date(updated.timestamp || Date.now()));
        if (supabaseClient_js_1.SupabaseDb.getPool()) {
            await supabaseClient_js_1.SupabaseDb.syncMeal({
                id: updated.id,
                userId: updated.userId,
                consumptionDate: localDate,
                consumptionTimestamp: updated.timestamp || new Date().toISOString(),
                mealCategory: updated.mealType,
                mealSource: 'camera_scan',
                mealStatus: 'confirmed',
                mealDescription: updated.mealName,
                totalNutrients: {
                    calories: updated.totalNutrition.calories,
                    protein: updated.totalNutrition.proteinGrams,
                    carbohydrates: updated.totalNutrition.carbsGrams,
                    totalFat: updated.totalNutrition.fatGrams,
                    dietaryFiber: updated.totalNutrition.fiberGrams,
                    sugar: updated.totalNutrition.sugarGrams,
                    sodiumMg: updated.totalNutrition.sodiumMg,
                    potassiumMg: updated.totalNutrition.potassiumMg,
                    proteinPercent: updated.totalNutrition.proteinPercent,
                    carbsPercent: updated.totalNutrition.carbsPercent,
                    fatPercent: updated.totalNutrition.fatPercent,
                },
                micronutrients: updated.micronutrients || [],
                healthBenefits: updated.healthBenefits || [],
                considerations: updated.considerations || [],
                coachInsight: updated.coachInsight,
                items: updated.foods || [],
            });
            await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(userId, localDate);
        }
        const dailySummary = mealStore.getDailySummary(updated.userId, localDate);
        res.json({
            success: true,
            meal: updated,
            dailySummary,
        });
    }
    catch (err) {
        console.error('[Meal API] Error updating meal:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to update meal',
        });
    }
});
/**
 * DELETE /api/meals/:mealId
 * Remove a meal from memory and PostgreSQL and recompute daily macro snapshot
 */
exports.mealRouter.delete('/:mealId', async (req, res) => {
    try {
        const { mealId } = req.params;
        const userId = req.userId;
        const existingMem = mealStore.getMealById(mealId);
        const deletedMem = mealStore.deleteMeal(mealId);
        healthMemoryStore_js_1.healthMemoryStore.deleteMeal(userId, mealId);
        let dbDeleted = false;
        let consumptionDate = existingMem?.consumptionDate ||
            (existingMem?.timestamp ? existingMem.timestamp.split('T')[0] : undefined);
        if (supabaseClient_js_1.SupabaseDb.getPool()) {
            const dbRes = await supabaseClient_js_1.SupabaseDb.deleteMeal(userId, mealId);
            dbDeleted = dbRes.deleted;
            if (dbRes.consumptionDate) {
                consumptionDate = dbRes.consumptionDate;
            }
            if (consumptionDate) {
                await supabaseClient_js_1.SupabaseDb.syncDailyMacroRollup(userId, consumptionDate);
            }
        }
        const dailySummary = mealStore.getDailySummary(userId, consumptionDate);
        res.json({
            success: deletedMem || dbDeleted,
            dailySummary,
        });
    }
    catch (err) {
        console.error('[Meal API] Error deleting meal:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to delete meal',
        });
    }
});
/**
 * POST /api/meals/recalculate
 * Dynamically recalculate nutrition for food items in real-time when user edits portions
 */
exports.mealRouter.post('/recalculate', (req, res) => {
    try {
        const foods = req.body.foods || [];
        const updatedFoods = foods.map((f) => ({
            ...f,
            nutrition: nutritionDatabase_js_1.MealNutritionService.calculateItemNutrition(f.name, f.estimatedWeightGrams),
        }));
        const totalNutrition = nutritionDatabase_js_1.MealNutritionService.aggregateMacros(updatedFoods);
        const micronutrients = nutritionDatabase_js_1.MealNutritionService.calculateMicronutrients(updatedFoods);
        const healthBenefits = nutritionDatabase_js_1.MealNutritionService.deriveHealthBenefits(totalNutrition, updatedFoods);
        const considerations = nutritionDatabase_js_1.MealNutritionService.deriveDietaryConsiderations(totalNutrition, updatedFoods);
        res.json({
            success: true,
            foods: updatedFoods,
            totalNutrition,
            micronutrients,
            healthBenefits,
            considerations,
        });
    }
    catch (err) {
        console.error('[Meal API] Error recalculating nutrition:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to recalculate nutrition',
        });
    }
});
// ==========================================
// MEAL FOLLOW-UP & VOICE CORRECTION ENDPOINTS
// ==========================================
/**
 * POST /api/meals/log-from-chat
 * Confirms portion counts/sizes from the interactive chat MealClarificationCard UI
 * and persists the verified meal + daily macro rollup directly to PostgreSQL.
 */
exports.mealRouter.post('/log-from-chat', async (req, res) => {
    try {
        const userId = req.userId;
        const { mealCategory, items, notes, chatMessageId, mealClarification } = req.body || {};
        if (!Array.isArray(items) || items.length === 0) {
            res.status(400).json({ success: false, error: 'items array is required' });
            return;
        }
        const savedMeal = await conversationalLoggingService_js_1.ConversationalLoggingService.logMealFromClarificationCard({
            userId,
            mealCategory: mealCategory || 'lunch',
            items,
            notes,
        });
        if (chatMessageId && supabaseClient_js_1.SupabaseDb.getPool()) {
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            const updatedMeta = {
                ...(mealClarification ? { mealClarification: { ...mealClarification, status: 'logged', loggedMealId: savedMeal.id } } : {}),
                loggedMeal: savedMeal,
            };
            await pool
                .query(`UPDATE conversation_messages
           SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
           WHERE id = $1 AND user_id = $3;`, [chatMessageId, JSON.stringify(updatedMeta), userId])
                .catch(() => { });
        }
        res.json({ success: true, meal: savedMeal });
    }
    catch (err) {
        console.error('[Meal API] Error logging meal from chat card:', err);
        res.status(500).json({
            success: false,
            error: err?.message || 'Failed to log meal from chat',
        });
    }
});
/**
 * POST /api/meals/followups
 * Resolves conversational utterance to a meal and updates it or logs voice meal
 */
exports.mealRouter.post('/followups', (req, res) => {
    try {
        const userId = req.userId;
        const { utterance, sessionId } = req.body;
        if (!utterance) {
            res.status(400).json({ success: false, error: 'utterance is required' });
            return;
        }
        const parsed = mealFollowupService_js_1.MealFollowupService.parseFollowupCorrection(utterance);
        if (parsed.isSkipped) {
            const skippedMeal = mealFollowupService_js_1.MealFollowupService.markMealSkipped({
                userId,
                mealCategory: parsed.mealCategory || 'dinner',
                dateStr: parsed.targetDate === 'yesterday'
                    ? new Date(Date.now() - 86400000).toISOString().split('T')[0]
                    : new Date().toISOString().split('T')[0],
                reason: parsed.skipReason,
                sessionId,
            });
            res.json({
                success: true,
                action: 'meal_marked_skipped',
                meal: skippedMeal,
            });
            return;
        }
        // Resolve existing meal for correction
        const targetMeal = mealFollowupService_js_1.MealFollowupService.findMealForFollowup(userId, parsed.targetDate, parsed.mealCategory || 'lunch');
        if (targetMeal) {
            const correctionResult = healthMemoryStore_js_1.healthMemoryStore.applyMealCorrection({
                userId,
                mealId: targetMeal.id,
                reason: `Follow-up correction: "${utterance}"`,
                source: 'voice_followup',
                sessionId,
                itemUpdates: parsed.quantityModifications.map((qm) => ({
                    foodName: qm.foodName,
                    newWeightGrams: qm.estimatedGrams,
                    newQuantity: qm.newQuantity,
                })),
                itemsToAdd: parsed.additions.map((a) => ({
                    foodName: a.foodName,
                    weightGrams: a.estimatedGrams,
                })),
                itemsToRemove: parsed.removals,
            });
            res.json({
                success: true,
                action: 'meal_corrected',
                meal: correctionResult.updatedMeal,
                correctionEvents: correctionResult.correctionEvents,
            });
            return;
        }
        // If no existing meal found and items were mentioned, add from voice
        const itemsToAdd = [
            ...parsed.quantityModifications.map((qm) => ({ name: qm.foodName, estimatedWeightGrams: qm.estimatedGrams })),
            ...parsed.additions.map((a) => ({ name: a.foodName, estimatedWeightGrams: a.estimatedGrams })),
        ];
        if (itemsToAdd.length > 0) {
            const addedMeal = mealFollowupService_js_1.MealFollowupService.addMealFromVoice({
                userId,
                mealCategory: parsed.mealCategory || 'lunch',
                dateStr: parsed.targetDate === 'yesterday'
                    ? new Date(Date.now() - 86400000).toISOString().split('T')[0]
                    : new Date().toISOString().split('T')[0],
                foodItems: itemsToAdd,
                sessionId,
            });
            res.json({
                success: true,
                action: 'meal_added_from_voice',
                meal: addedMeal,
            });
            return;
        }
        res.json({
            success: true,
            action: 'clarification_needed',
            message: 'Could not resolve meal reference. Please specify meal name and date.',
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * GET /api/meals/followups/history
 */
exports.mealRouter.get('/followups/history', (req, res) => {
    try {
        const userId = req.userId;
        const followups = healthMemoryStore_js_1.healthMemoryStore.mealFollowupEvents.get(userId) || [];
        const corrections = healthMemoryStore_js_1.healthMemoryStore.mealItemCorrectionEvents.get(userId) || [];
        res.json({
            success: true,
            followupEvents: followups,
            correctionEvents: corrections,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

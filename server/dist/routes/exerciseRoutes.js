"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exerciseRouter = void 0;
const express_1 = require("express");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const exerciseLibraryService_js_1 = require("../exercises/exerciseLibraryService.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
exports.exerciseRouter = (0, express_1.Router)();
// Fix 4: All exercise & media endpoints strictly require a signed-in user
exports.exerciseRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
function splitCsv(val) {
    if (Array.isArray(val)) {
        return val.map((v) => String(v).trim()).filter(Boolean);
    }
    if (typeof val === 'string' && val.trim()) {
        return val.split(',').map((v) => v.trim()).filter(Boolean);
    }
    return undefined;
}
/**
 * GET /api/exercises/search
 * Returns paginated matches with thumbnail signed URLs only.
 */
exports.exerciseRouter.get('/search', async (req, res) => {
    try {
        const query = typeof req.query.q === 'string' ? req.query.q : '';
        const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 25;
        const offset = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;
        const filters = {};
        if (typeof req.query.location === 'string' && req.query.location) {
            filters.location = req.query.location;
        }
        const owned = splitCsv(req.query.equipment_owned);
        if (owned)
            filters.equipment_owned = owned;
        if (typeof req.query.target === 'string' && req.query.target) {
            filters.target = req.query.target;
        }
        if (typeof req.query.difficulty === 'string' && req.query.difficulty) {
            filters.difficulty = req.query.difficulty;
        }
        if (typeof req.query.exercise_type === 'string' && req.query.exercise_type) {
            filters.exercise_type = req.query.exercise_type;
        }
        if (typeof req.query.impact_level === 'string' && req.query.impact_level) {
            filters.impact_level = req.query.impact_level;
        }
        const excludedCautions = splitCsv(req.query.excluded_caution_areas);
        if (excludedCautions)
            filters.excluded_caution_areas = excludedCautions;
        const data = await exerciseLibraryService_js_1.ExerciseLibraryService.searchExercises({
            query,
            filters,
            limit,
            offset,
        });
        return res.json({ success: true, ...data });
    }
    catch (err) {
        console.error('[exerciseRoutes] GET /search error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to search exercises' });
    }
});
/**
 * POST /api/exercises/search
 */
exports.exerciseRouter.post('/search', async (req, res) => {
    try {
        const { query, filters, limit, offset } = req.body || {};
        const data = await exerciseLibraryService_js_1.ExerciseLibraryService.searchExercises({
            query: typeof query === 'string' ? query : '',
            filters: filters && typeof filters === 'object' ? filters : {},
            limit: typeof limit === 'number' ? limit : 25,
            offset: typeof offset === 'number' ? offset : 0,
        });
        return res.json({ success: true, ...data });
    }
    catch (err) {
        console.error('[exerciseRoutes] POST /search error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to search exercises' });
    }
});
/**
 * POST /api/exercises/recommend
 */
exports.exerciseRouter.post('/recommend', async (req, res) => {
    try {
        const { location, equipment_owned, goal, mood, level, pain_areas, recently_done_ids, limit, offset, } = req.body || {};
        const data = await exerciseLibraryService_js_1.ExerciseLibraryService.recommendExercises({
            location,
            equipmentOwned: Array.isArray(equipment_owned) ? equipment_owned : [],
            goal,
            mood,
            level,
            painAreas: Array.isArray(pain_areas) ? pain_areas : [],
            recentlyDoneIds: Array.isArray(recently_done_ids) ? recently_done_ids : [],
            limit: typeof limit === 'number' ? limit : 15,
            offset: typeof offset === 'number' ? offset : 0,
        });
        return res.json({ success: true, ...data });
    }
    catch (err) {
        console.error('[exerciseRoutes] POST /recommend error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to recommend exercises' });
    }
});
/**
 * POST /api/exercises/workouts/generate
 * Generates and persists a personalized, safety-filtered workout activity session.
 */
exports.exerciseRouter.post('/workouts/generate', async (req, res) => {
    try {
        const userId = req.userId;
        const { message = '', source = 'manual', exerciseCount, history, mood } = req.body || {};
        const workout = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
            userId,
            userMessage: String(message),
            conversationHistory: Array.isArray(history) ? history : [],
            mood: typeof mood === 'string' ? mood : undefined,
            source,
            exerciseCount: typeof exerciseCount === 'number' ? exerciseCount : undefined,
        });
        return res.json({ success: true, workout });
    }
    catch (err) {
        console.error('[exerciseRoutes] POST /workouts/generate error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to generate workout activity' });
    }
});
/**
 * POST /api/exercises/workouts/:id/swap
 * Replaces one exercise in the same slot without loosening safety/equipment filters.
 */
exports.exerciseRouter.post('/workouts/:id/swap', async (req, res) => {
    try {
        const userId = req.userId;
        const rawId = req.params.id;
        const workoutId = Array.isArray(rawId) ? rawId[0] : rawId;
        const { exerciseIndex, exerciseId, swapTargetHint } = req.body || {};
        const updated = await workoutPlanService_js_1.WorkoutPlanService.swapExerciseInWorkout({
            userId,
            workoutId,
            exerciseIndex: typeof exerciseIndex === 'number' ? exerciseIndex : undefined,
            exerciseId: typeof exerciseId === 'string' ? exerciseId : undefined,
            swapTargetHint: typeof swapTargetHint === 'string' ? swapTargetHint : undefined,
        });
        if (!updated) {
            return res.status(404).json({ success: false, error: 'Workout activity not found' });
        }
        return res.json({ success: true, workout: updated });
    }
    catch (err) {
        console.error('[exerciseRoutes] POST /workouts/:id/swap error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to swap exercise' });
    }
});
/**
 * GET /api/exercises/workouts
 * Returns recent persistent workout activities created for the signed-in user.
 */
exports.exerciseRouter.get('/workouts', async (req, res) => {
    try {
        const userId = req.userId;
        const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 5;
        const workouts = await workoutPlanService_js_1.WorkoutPlanService.getUserWorkoutActivities(userId, limit);
        return res.json({ success: true, workouts });
    }
    catch (err) {
        console.error('[exerciseRoutes] GET /workouts error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to load workout activities' });
    }
});
/**
 * GET /api/exercises/workouts/:id
 */
exports.exerciseRouter.get('/workouts/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const rawId = req.params.id;
        const workoutId = Array.isArray(rawId) ? rawId[0] : rawId;
        const workout = await workoutPlanService_js_1.WorkoutPlanService.getWorkoutActivityById(userId, workoutId);
        if (!workout) {
            return res.status(404).json({ success: false, error: 'Workout activity not found' });
        }
        return res.json({ success: true, workout });
    }
    catch (err) {
        console.error('[exerciseRoutes] GET /workouts/:id error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to fetch workout activity' });
    }
});
/**
 * POST /api/exercises/workouts/:id/complete
 */
exports.exerciseRouter.post('/workouts/:id/complete', async (req, res) => {
    try {
        const userId = req.userId;
        const rawId = req.params.id;
        const workoutId = Array.isArray(rawId) ? rawId[0] : rawId;
        const updated = await workoutPlanService_js_1.WorkoutPlanService.markWorkoutCompleted(userId, workoutId);
        return res.json({ success: true, completed: updated });
    }
    catch (err) {
        console.error('[exerciseRoutes] POST /workouts/:id/complete error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to mark workout complete' });
    }
});
/**
 * GET /api/exercises/:id/media
 * Authenticated-only endpoint returning signed GIF + thumbnail URLs when an exercise is opened.
 */
exports.exerciseRouter.get('/:id/media', async (req, res) => {
    try {
        const rawId = req.params.id;
        const idOrSourceId = Array.isArray(rawId) ? rawId[0] : rawId;
        if (!idOrSourceId) {
            return res.status(400).json({ success: false, error: 'Missing exercise id' });
        }
        const detail = await exerciseLibraryService_js_1.ExerciseLibraryService.getExerciseDetailWithMedia(idOrSourceId);
        if (!detail) {
            return res.status(404).json({ success: false, error: 'Exercise not found' });
        }
        return res.json({ success: true, exercise: detail });
    }
    catch (err) {
        console.error('[exerciseRoutes] GET /:id/media error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to load exercise media' });
    }
});

import { Router, Response } from 'express';
import { authenticateSupabaseToken, AuthenticatedRequest } from '../middleware/authMiddleware.js';
import {
  ExerciseLibraryService,
  ExerciseSearchFilters,
} from '../exercises/exerciseLibraryService.js';
import { WorkoutPlanService } from '../exercises/workoutPlanService.js';

export const exerciseRouter = Router();

// Fix 4: All exercise & media endpoints strictly require a signed-in user
exerciseRouter.use(authenticateSupabaseToken as any);

function splitCsv(val: unknown): string[] | undefined {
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
exerciseRouter.get('/search', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 25;
    const offset = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;

    const filters: ExerciseSearchFilters = {};
    if (typeof req.query.location === 'string' && req.query.location) {
      filters.location = req.query.location as ExerciseSearchFilters['location'];
    }
    const owned = splitCsv(req.query.equipment_owned);
    if (owned) filters.equipment_owned = owned;
    if (typeof req.query.target === 'string' && req.query.target) {
      filters.target = req.query.target;
    }
    if (typeof req.query.difficulty === 'string' && req.query.difficulty) {
      filters.difficulty = req.query.difficulty as ExerciseSearchFilters['difficulty'];
    }
    if (typeof req.query.exercise_type === 'string' && req.query.exercise_type) {
      filters.exercise_type = req.query.exercise_type as ExerciseSearchFilters['exercise_type'];
    }
    if (typeof req.query.impact_level === 'string' && req.query.impact_level) {
      filters.impact_level = req.query.impact_level as ExerciseSearchFilters['impact_level'];
    }
    const excludedCautions = splitCsv(req.query.excluded_caution_areas);
    if (excludedCautions) filters.excluded_caution_areas = excludedCautions;

    const data = await ExerciseLibraryService.searchExercises({
      query,
      filters,
      limit,
      offset,
    });
    return res.json({ success: true, ...data });
  } catch (err: any) {
    console.error('[exerciseRoutes] GET /search error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to search exercises' });
  }
});

/**
 * POST /api/exercises/search
 */
exerciseRouter.post('/search', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { query, filters, limit, offset } = req.body || {};
    const data = await ExerciseLibraryService.searchExercises({
      query: typeof query === 'string' ? query : '',
      filters: filters && typeof filters === 'object' ? filters : {},
      limit: typeof limit === 'number' ? limit : 25,
      offset: typeof offset === 'number' ? offset : 0,
    });
    return res.json({ success: true, ...data });
  } catch (err: any) {
    console.error('[exerciseRoutes] POST /search error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to search exercises' });
  }
});

/**
 * POST /api/exercises/recommend
 */
exerciseRouter.post('/recommend', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      location,
      equipment_owned,
      goal,
      mood,
      level,
      pain_areas,
      recently_done_ids,
      limit,
      offset,
    } = req.body || {};

    const data = await ExerciseLibraryService.recommendExercises({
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
  } catch (err: any) {
    console.error('[exerciseRoutes] POST /recommend error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to recommend exercises' });
  }
});

/**
 * POST /api/exercises/workouts/generate
 * Generates and persists a personalized, safety-filtered workout activity session.
 */
exerciseRouter.post('/workouts/generate', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { message = '', source = 'manual', exerciseCount, history, mood } = req.body || {};
    const workout = await WorkoutPlanService.generateAndSaveWorkoutActivity({
      userId,
      userMessage: String(message),
      conversationHistory: Array.isArray(history) ? history : [],
      mood: typeof mood === 'string' ? mood : undefined,
      source,
      exerciseCount: typeof exerciseCount === 'number' ? exerciseCount : undefined,
    });
    return res.json({ success: true, workout });
  } catch (err: any) {
    console.error('[exerciseRoutes] POST /workouts/generate error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to generate workout activity' });
  }
});

/**
 * POST /api/exercises/workouts/:id/swap
 * Replaces one exercise in the same slot without loosening safety/equipment filters.
 */
exerciseRouter.post('/workouts/:id/swap', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const rawId = req.params.id;
    const workoutId = Array.isArray(rawId) ? rawId[0] : rawId;
    const { exerciseIndex, exerciseId, swapTargetHint } = req.body || {};
    const updated = await WorkoutPlanService.swapExerciseInWorkout({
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
  } catch (err: any) {
    console.error('[exerciseRoutes] POST /workouts/:id/swap error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to swap exercise' });
  }
});

/**
 * GET /api/exercises/workouts
 * Returns recent persistent workout activities created for the signed-in user.
 */
exerciseRouter.get('/workouts', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 5;
    const workouts = await WorkoutPlanService.getUserWorkoutActivities(userId, limit);
    return res.json({ success: true, workouts });
  } catch (err: any) {
    console.error('[exerciseRoutes] GET /workouts error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load workout activities' });
  }
});

/**
 * GET /api/exercises/workouts/:id
 */
exerciseRouter.get('/workouts/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const rawId = req.params.id;
    const workoutId = Array.isArray(rawId) ? rawId[0] : rawId;
    const workout = await WorkoutPlanService.getWorkoutActivityById(userId, workoutId);
    if (!workout) {
      return res.status(404).json({ success: false, error: 'Workout activity not found' });
    }
    return res.json({ success: true, workout });
  } catch (err: any) {
    console.error('[exerciseRoutes] GET /workouts/:id error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch workout activity' });
  }
});

/**
 * POST /api/exercises/workouts/:id/complete
 */
exerciseRouter.post('/workouts/:id/complete', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const rawId = req.params.id;
    const workoutId = Array.isArray(rawId) ? rawId[0] : rawId;
    const updated = await WorkoutPlanService.markWorkoutCompleted(userId, workoutId);
    return res.json({ success: true, completed: updated });
  } catch (err: any) {
    console.error('[exerciseRoutes] POST /workouts/:id/complete error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to mark workout complete' });
  }
});

/**
 * GET /api/exercises/:id/media
 * Authenticated-only endpoint returning signed GIF + thumbnail URLs when an exercise is opened.
 */
exerciseRouter.get('/:id/media', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawId = req.params.id;
    const idOrSourceId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!idOrSourceId) {
      return res.status(400).json({ success: false, error: 'Missing exercise id' });
    }

    const detail = await ExerciseLibraryService.getExerciseDetailWithMedia(idOrSourceId);
    if (!detail) {
      return res.status(404).json({ success: false, error: 'Exercise not found' });
    }

    return res.json({ success: true, exercise: detail });
  } catch (err: any) {
    console.error('[exerciseRoutes] GET /:id/media error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load exercise media' });
  }
});

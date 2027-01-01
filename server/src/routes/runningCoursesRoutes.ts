import { Router, Request, Response } from 'express';
import {
  authenticateSupabaseToken,
  AuthenticatedRequest,
} from '../middleware/authMiddleware.js';
import { RunningCoursesService } from '../services/runningCoursesService.js';

export const runningCoursesRouter = Router();

runningCoursesRouter.use(authenticateSupabaseToken as any);

function isFeatureEnabled(): boolean {
  return process.env.ENABLE_RUNNING_COURSES === 'true' || process.env.ENABLE_RUNNING_COURSES === '1';
}

runningCoursesRouter.get('/settings', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const settings = await RunningCoursesService.getUserSettings(userId);
    return res.json({ success: true, ...settings });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to load settings' });
  }
});

runningCoursesRouter.put('/settings', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const helpImproveRoutes = Boolean(req.body?.helpImproveRoutes);
    const result = await RunningCoursesService.setOptInPreference(userId, helpImproveRoutes);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to update preference' });
  }
});

runningCoursesRouter.get('/courses/viewport', async (req: Request, res: Response) => {
  if (!isFeatureEnabled()) {
    return res.json({ type: 'FeatureCollection', features: [] });
  }
  const minLng = Number(req.query.minLng);
  const minLat = Number(req.query.minLat);
  const maxLng = Number(req.query.maxLng);
  const maxLat = Number(req.query.maxLat);
  const zoom = Number(req.query.zoom);
  if (![minLng, minLat, maxLng, maxLat, zoom].every(Number.isFinite)) {
    return res.status(400).json({ error: 'Invalid viewport bounding box or zoom' });
  }
  try {
    const geojson = await RunningCoursesService.getViewportCourses({
      minLng,
      minLat,
      maxLng,
      maxLat,
      zoom,
    });
    return res.json(geojson);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Viewport query failed' });
  }
});

runningCoursesRouter.get('/courses/nearby', async (req: Request, res: Response) => {
  if (!isFeatureEnabled()) {
    return res.json({ courses: [] });
  }
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radiusM = req.query.radiusM !== undefined ? Number(req.query.radiusM) : 10000;
  const minLenM = req.query.minLenM !== undefined ? Number(req.query.minLenM) : 0;
  const maxLenM =
    req.query.maxLenM !== undefined && req.query.maxLenM !== ''
      ? Number(req.query.maxLenM)
      : null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Invalid lat/lng coordinates' });
  }
  try {
    const courses = await RunningCoursesService.getNearbyCourses({
      lat,
      lng,
      radiusM,
      minLenM,
      maxLenM,
    });
    return res.json({ courses });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Nearby courses query failed' });
  }
});

runningCoursesRouter.post('/runs/complete', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const {
      id,
      courseId,
      courseName,
      startedAtIso,
      durationSec,
      distanceKm,
      avgPaceSecPerKm,
      caloriesBurned,
      elevationGainM,
      points,
    } = req.body || {};

    if (!Array.isArray(points) || points.length < 2) {
      return res.status(400).json({ error: 'At least 2 GPS points are required' });
    }

    const result = await RunningCoursesService.recordCompletedRun(userId, {
      id,
      courseId,
      courseName: String(courseName || 'Outdoor Run'),
      startedAtIso,
      durationSec: Number(durationSec || 0),
      distanceKm: Number(distanceKm || 0),
      avgPaceSecPerKm: Number(avgPaceSecPerKm || 0),
      caloriesBurned: Number(caloriesBurned || 0),
      elevationGainM: Number(elevationGainM || 0),
      points,
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to process completed run' });
  }
});

runningCoursesRouter.post('/suggestions', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const { name, surface, notes, points } = req.body || {};
    if (!String(name || '').trim()) {
      return res.status(400).json({ error: 'Course name is required' });
    }
    const created = await RunningCoursesService.suggestCourseFromRun(userId, {
      name: String(name),
      surface: surface ? String(surface) : 'Mixed',
      notes: notes ? String(notes) : '',
      points: Array.isArray(points) ? points : [],
    });
    return res.status(201).json({ success: true, suggestion: created });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to submit course suggestion' });
  }
});

runningCoursesRouter.get('/admin/courses', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const items = await RunningCoursesService.adminListCurated(userId);
    return res.json({ success: true, courses: items });
  } catch (err: any) {
    if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    return res.status(500).json({ error: err?.message || 'Failed to list curated courses' });
  }
});

runningCoursesRouter.post('/admin/courses', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const { name, surface, notes, sourceKind, points } = req.body || {};
    if (!String(name || '').trim()) {
      return res.status(400).json({ error: 'Course name is required' });
    }
    const created = await RunningCoursesService.adminCreateCourse(userId, {
      name: String(name),
      surface: surface ? String(surface) : 'Mixed',
      notes: notes ? String(notes) : '',
      sourceKind: sourceKind === 'admin_run' ? 'admin_run' : 'admin_draw',
      points: Array.isArray(points) ? points : [],
    });
    return res.status(201).json({ success: true, course: created });
  } catch (err: any) {
    if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    return res.status(400).json({ error: err?.message || 'Failed to create course' });
  }
});

runningCoursesRouter.patch('/admin/courses/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const courseId = String(req.params.id || '');
    const { name, surface, notes, status } = req.body || {};
    const ok = await RunningCoursesService.adminUpdateCourse(userId, courseId, {
      name,
      surface,
      notes,
      status,
    });
    if (!ok) {
      return res.status(404).json({ error: 'Course not found' });
    }
    return res.json({ success: true });
  } catch (err: any) {
    if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    return res.status(500).json({ error: err?.message || 'Failed to update course' });
  }
});

runningCoursesRouter.delete('/admin/courses/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const courseId = String(req.params.id || '');
    const ok = await RunningCoursesService.adminDeleteCourse(userId, courseId);
    if (!ok) {
      return res.status(404).json({ error: 'Course not found' });
    }
    return res.json({ success: true });
  } catch (err: any) {
    if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    return res.status(500).json({ error: err?.message || 'Failed to delete course' });
  }
});

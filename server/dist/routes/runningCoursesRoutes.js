"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runningCoursesRouter = void 0;
const express_1 = require("express");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const runningCoursesService_js_1 = require("../services/runningCoursesService.js");
exports.runningCoursesRouter = (0, express_1.Router)();
exports.runningCoursesRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
function isFeatureEnabled() {
    return process.env.ENABLE_RUNNING_COURSES === 'true' || process.env.ENABLE_RUNNING_COURSES === '1';
}
exports.runningCoursesRouter.get('/settings', async (req, res) => {
    try {
        const userId = req.userId;
        const settings = await runningCoursesService_js_1.RunningCoursesService.getUserSettings(userId);
        return res.json({ success: true, ...settings });
    }
    catch (err) {
        return res.status(500).json({ success: false, error: err?.message || 'Failed to load settings' });
    }
});
exports.runningCoursesRouter.put('/settings', async (req, res) => {
    try {
        const userId = req.userId;
        const helpImproveRoutes = Boolean(req.body?.helpImproveRoutes);
        const result = await runningCoursesService_js_1.RunningCoursesService.setOptInPreference(userId, helpImproveRoutes);
        return res.json({ success: true, ...result });
    }
    catch (err) {
        return res.status(500).json({ success: false, error: err?.message || 'Failed to update preference' });
    }
});
exports.runningCoursesRouter.get('/courses/viewport', async (req, res) => {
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
        const geojson = await runningCoursesService_js_1.RunningCoursesService.getViewportCourses({
            minLng,
            minLat,
            maxLng,
            maxLat,
            zoom,
        });
        return res.json(geojson);
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Viewport query failed' });
    }
});
exports.runningCoursesRouter.get('/courses/nearby', async (req, res) => {
    if (!isFeatureEnabled()) {
        return res.json({ courses: [] });
    }
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radiusM = req.query.radiusM !== undefined ? Number(req.query.radiusM) : 10000;
    const minLenM = req.query.minLenM !== undefined ? Number(req.query.minLenM) : 0;
    const maxLenM = req.query.maxLenM !== undefined && req.query.maxLenM !== ''
        ? Number(req.query.maxLenM)
        : null;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return res.status(400).json({ error: 'Invalid lat/lng coordinates' });
    }
    try {
        const courses = await runningCoursesService_js_1.RunningCoursesService.getNearbyCourses({
            lat,
            lng,
            radiusM,
            minLenM,
            maxLenM,
        });
        return res.json({ courses });
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Nearby courses query failed' });
    }
});
exports.runningCoursesRouter.post('/runs/complete', async (req, res) => {
    try {
        const userId = req.userId;
        const { id, courseId, courseName, startedAtIso, durationSec, distanceKm, avgPaceSecPerKm, caloriesBurned, elevationGainM, points, } = req.body || {};
        if (!Array.isArray(points) || points.length < 2) {
            return res.status(400).json({ error: 'At least 2 GPS points are required' });
        }
        const result = await runningCoursesService_js_1.RunningCoursesService.recordCompletedRun(userId, {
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
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Failed to process completed run' });
    }
});
exports.runningCoursesRouter.post('/suggestions', async (req, res) => {
    try {
        const userId = req.userId;
        const { name, surface, notes, points } = req.body || {};
        if (!String(name || '').trim()) {
            return res.status(400).json({ error: 'Course name is required' });
        }
        const created = await runningCoursesService_js_1.RunningCoursesService.suggestCourseFromRun(userId, {
            name: String(name),
            surface: surface ? String(surface) : 'Mixed',
            notes: notes ? String(notes) : '',
            points: Array.isArray(points) ? points : [],
        });
        return res.status(201).json({ success: true, suggestion: created });
    }
    catch (err) {
        return res.status(400).json({ error: err?.message || 'Failed to submit course suggestion' });
    }
});
exports.runningCoursesRouter.get('/admin/courses', async (req, res) => {
    try {
        const userId = req.userId;
        const items = await runningCoursesService_js_1.RunningCoursesService.adminListCurated(userId);
        return res.json({ success: true, courses: items });
    }
    catch (err) {
        if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
            return res.status(403).json({ error: 'Admin role required' });
        }
        return res.status(500).json({ error: err?.message || 'Failed to list curated courses' });
    }
});
exports.runningCoursesRouter.post('/admin/courses', async (req, res) => {
    try {
        const userId = req.userId;
        const { name, surface, notes, sourceKind, points } = req.body || {};
        if (!String(name || '').trim()) {
            return res.status(400).json({ error: 'Course name is required' });
        }
        const created = await runningCoursesService_js_1.RunningCoursesService.adminCreateCourse(userId, {
            name: String(name),
            surface: surface ? String(surface) : 'Mixed',
            notes: notes ? String(notes) : '',
            sourceKind: sourceKind === 'admin_run' ? 'admin_run' : 'admin_draw',
            points: Array.isArray(points) ? points : [],
        });
        return res.status(201).json({ success: true, course: created });
    }
    catch (err) {
        if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
            return res.status(403).json({ error: 'Admin role required' });
        }
        return res.status(400).json({ error: err?.message || 'Failed to create course' });
    }
});
exports.runningCoursesRouter.patch('/admin/courses/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const courseId = String(req.params.id || '');
        const { name, surface, notes, status } = req.body || {};
        const ok = await runningCoursesService_js_1.RunningCoursesService.adminUpdateCourse(userId, courseId, {
            name,
            surface,
            notes,
            status,
        });
        if (!ok) {
            return res.status(404).json({ error: 'Course not found' });
        }
        return res.json({ success: true });
    }
    catch (err) {
        if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
            return res.status(403).json({ error: 'Admin role required' });
        }
        return res.status(500).json({ error: err?.message || 'Failed to update course' });
    }
});
exports.runningCoursesRouter.delete('/admin/courses/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const courseId = String(req.params.id || '');
        const ok = await runningCoursesService_js_1.RunningCoursesService.adminDeleteCourse(userId, courseId);
        if (!ok) {
            return res.status(404).json({ error: 'Course not found' });
        }
        return res.json({ success: true });
    }
    catch (err) {
        if (err?.message === 'FORBIDDEN_ADMIN_ONLY') {
            return res.status(403).json({ error: 'Admin role required' });
        }
        return res.status(500).json({ error: err?.message || 'Failed to delete course' });
    }
});

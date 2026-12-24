"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.planRouter = void 0;
const express_1 = require("express");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const planGenerationService_js_1 = require("../plans/planGenerationService.js");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
exports.planRouter = (0, express_1.Router)();
exports.planRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
/**
 * GET /api/plans/clearance-status
 */
exports.planRouter.get('/clearance-status', async (req, res) => {
    try {
        const userId = req.userId;
        const hp = await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId);
        res.json({
            success: true,
            hasHealthProfile: Boolean(hp),
            exercise_clearance_required: Boolean(hp?.exercise_clearance_required),
            clearancePending: (0, sessionService_js_1.isExerciseClearancePending)(hp),
            clearance_confirmed_at: hp?.clearance_confirmed_at || null,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * POST /api/plans/confirm-clearance
 * Authenticated endpoint recording doctor clearance and unlocking workouts.
 */
exports.planRouter.post('/confirm-clearance', async (req, res) => {
    try {
        const userId = req.userId;
        const conf = await sessionService_js_1.OnboardingSessionService.confirmDoctorClearance(userId);
        if (!conf.ok || !conf.healthProfile) {
            res.status(404).json({ success: false, error: 'Health profile not found.' });
            return;
        }
        const regenerated = await planGenerationService_js_1.PlanGenerationService.generatePersonalizedPlanDraft({
            userId,
            requestedLevel: 2,
            triggerReason: 'Doctor clearance confirmed — unlocked workout plan',
            healthProfileOverride: conf.healthProfile,
        }).catch(() => null);
        res.json({
            success: true,
            clearancePending: conf.clearancePending,
            clearance_confirmed_at: conf.healthProfile.clearance_confirmed_at,
            regeneratedPlan: regenerated?.draftPlan || null,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * GET /api/plans/active
 */
exports.planRouter.get('/active', async (req, res) => {
    try {
        const userId = req.userId;
        const hp = await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId);
        const plans = await planGenerationService_js_1.PlanGenerationService.getUserPlans(userId);
        const active = plans.find((p) => p.status === 'active') || plans[0];
        res.json({
            success: true,
            plan: active || null,
            exercise_clearance_required: (0, sessionService_js_1.isExerciseClearancePending)(hp),
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * GET /api/plans/history
 * All versions with justifications and safety review status
 */
exports.planRouter.get('/history', async (req, res) => {
    try {
        const userId = req.userId;
        const plans = await planGenerationService_js_1.PlanGenerationService.getUserPlans(userId);
        const reasons = healthMemoryStore_js_1.healthMemoryStore.planPersonalizationReasons.get(userId) || [];
        const safetyReviews = healthMemoryStore_js_1.healthMemoryStore.planSafetyReviews.get(userId) || [];
        res.json({
            success: true,
            plans,
            reasons,
            safetyReviews,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * POST /api/plans/generate-draft
 * Generates an adaptive draft plan referencing user 30-day food history
 */
exports.planRouter.post('/generate-draft', async (req, res) => {
    try {
        const userId = req.userId;
        const { requestedLevel = 2, reason = 'User requested routine update' } = req.body;
        const hp = await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId);
        const result = await planGenerationService_js_1.PlanGenerationService.generatePersonalizedPlanDraft({
            userId,
            requestedLevel,
            triggerReason: reason,
        });
        res.json({
            success: result.success,
            exercise_clearance_required: (0, sessionService_js_1.isExerciseClearancePending)(hp),
            result,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * POST /api/plans/:id/approve
 * Promotes draft plan to active status
 */
exports.planRouter.post('/:id/approve', async (req, res) => {
    try {
        const planId = req.params.id;
        const userId = req.userId;
        const activated = await planGenerationService_js_1.PlanGenerationService.approveAndActivatePlan(userId, planId);
        if (!activated) {
            res.status(404).json({ success: false, error: 'Plan not found or could not be activated.' });
            return;
        }
        res.json({ success: true, plan: activated });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

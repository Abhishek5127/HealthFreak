import { Router, Request, Response } from 'express';
import { healthMemoryStore } from '../db/healthMemoryStore.js';
import { PlanGenerationService } from '../plans/planGenerationService.js';
import { authenticateSupabaseToken, AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { OnboardingSessionService, isExerciseClearancePending } from '../onboarding/sessionService.js';

export const planRouter = Router();

planRouter.use(authenticateSupabaseToken as any);

/**
 * GET /api/plans/clearance-status
 */
planRouter.get('/clearance-status', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const hp = await OnboardingSessionService.getHealthProfile(userId);
    res.json({
      success: true,
      hasHealthProfile: Boolean(hp),
      exercise_clearance_required: Boolean(hp?.exercise_clearance_required),
      clearancePending: isExerciseClearancePending(hp),
      clearance_confirmed_at: hp?.clearance_confirmed_at || null,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/plans/confirm-clearance
 * Authenticated endpoint recording doctor clearance and unlocking workouts.
 */
planRouter.post('/confirm-clearance', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const conf = await OnboardingSessionService.confirmDoctorClearance(userId);
    if (!conf.ok || !conf.healthProfile) {
      res.status(404).json({ success: false, error: 'Health profile not found.' });
      return;
    }

    const regenerated = await PlanGenerationService.generatePersonalizedPlanDraft({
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
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/plans/active
 */
planRouter.get('/active', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const hp = await OnboardingSessionService.getHealthProfile(userId);
    const plans = await PlanGenerationService.getUserPlans(userId);
    const active = plans.find((p) => p.status === 'active') || plans[0];

    res.json({
      success: true,
      plan: active || null,
      exercise_clearance_required: isExerciseClearancePending(hp),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/plans/history
 * All versions with justifications and safety review status
 */
planRouter.get('/history', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const plans = await PlanGenerationService.getUserPlans(userId);
    const reasons = healthMemoryStore.planPersonalizationReasons.get(userId) || [];
    const safetyReviews = healthMemoryStore.planSafetyReviews.get(userId) || [];

    res.json({
      success: true,
      plans,
      reasons,
      safetyReviews,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/plans/generate-draft
 * Generates an adaptive draft plan referencing user 30-day food history
 */
planRouter.post('/generate-draft', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const { requestedLevel = 2, reason = 'User requested routine update' } = req.body;
    const hp = await OnboardingSessionService.getHealthProfile(userId);
    const result = await PlanGenerationService.generatePersonalizedPlanDraft({
      userId,
      requestedLevel,
      triggerReason: reason,
    });

    res.json({
      success: result.success,
      exercise_clearance_required: isExerciseClearancePending(hp),
      result,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/plans/:id/approve
 * Promotes draft plan to active status
 */
planRouter.post('/:id/approve', async (req: Request, res: Response): Promise<void> => {
  try {
    const planId = req.params.id;
    const userId = (req as AuthenticatedRequest).userId!;

    const activated = await PlanGenerationService.approveAndActivatePlan(userId, planId);
    if (!activated) {
      res.status(404).json({ success: false, error: 'Plan not found or could not be activated.' });
      return;
    }

    res.json({ success: true, plan: activated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});


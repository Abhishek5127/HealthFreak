import { healthMemoryStore } from '../db/healthMemoryStore.js';
import { SupabaseDb } from '../db/supabaseClient.js';
import { GeneratedWorkoutActivity } from '../exercises/workoutPlanService.js';
import {
  HealthProfileRecord,
  registerPostCommitPlanHook,
} from '../onboarding/sessionService.js';
import { MasterPlanOutput, MasterPlanService } from './masterPlanService.js';
import {
  HealthPlanEntity,
  PlanPersonalizationReasonEntity,
  PlanSafetyReviewEntity,
} from '../types/healthMemory.js';

export interface PlanGenerationResult {
  success: boolean;
  draftPlan?: HealthPlanEntity & { planDetails?: MasterPlanOutput };
  masterPlan?: MasterPlanOutput;
  workoutActivity?: GeneratedWorkoutActivity | null;
  reasons: PlanPersonalizationReasonEntity[];
  safetyReview: PlanSafetyReviewEntity;
  requiresUserApproval: boolean;
  exerciseClearanceRequired?: boolean;
}

export class PlanGenerationService {
  /**
   * Generates a personalized wellness plan by delegating to the centralized
   * MasterPlanService (unified prompt, IFCT/USDA nutrition guards, and 3D catalog guards).
   */
  public static async generatePersonalizedPlanDraft(params: {
    userId: string;
    requestedLevel?: 1 | 2 | 3;
    triggerReason?: string;
    activate?: boolean;
    healthProfileOverride?: HealthProfileRecord | null;
  }): Promise<PlanGenerationResult> {
    const result = await MasterPlanService.generatePlan({
      userId: params.userId,
      mode: 'MEAL_AND_WORKOUT',
      requestNotes: params.triggerReason,
      requestedLevel: params.requestedLevel ?? 2,
      activate: params.activate ?? false,
      healthProfileOverride: params.healthProfileOverride,
    });

    return {
      success: result.success,
      draftPlan: result.draftPlan,
      masterPlan: result.masterPlan,
      workoutActivity: result.workoutActivity,
      reasons: result.reasons,
      safetyReview: result.safetyReview,
      requiresUserApproval: result.requiresUserApproval,
      exerciseClearanceRequired: result.exerciseClearanceRequired,
    };
  }

  public static async getUserPlans(
    userId: string
  ): Promise<Array<HealthPlanEntity & { planDetails?: MasterPlanOutput }>> {
    return MasterPlanService.getUserPlans(userId);
  }

  /**
   * Promotes a reviewed draft plan to active status, archiving previous versions.
   */
  public static async approveAndActivatePlan(
    userId: string,
    planId: string
  ): Promise<HealthPlanEntity | null> {
    const plans = await this.getUserPlans(userId);
    const target = plans.find((p) => p.id === planId);
    if (!target) return null;

    const nowIso = new Date().toISOString();
    const updatedPlans = plans.map((p) => {
      if (p.id === planId) {
        return {
          ...p,
          status: 'active' as const,
          approvedAt: nowIso,
          activatedAt: nowIso,
        };
      } else if (p.status === 'active') {
        return {
          ...p,
          status: 'archived' as const,
        };
      }
      return p;
    });

    healthMemoryStore.healthPlans.set(userId, updatedPlans);
    const pool = SupabaseDb.getPool();
    if (pool) {
      try {
        await pool.query(
          `UPDATE public.health_plans SET status = 'archived' WHERE user_id = $1 AND status = 'active' AND id != $2;`,
          [userId, planId]
        );
        await pool.query(
          `UPDATE public.health_plans SET status = 'active', approved_at = NOW(), activated_at = NOW() WHERE id = $1 AND user_id = $2;`,
          [planId, userId]
        );
        await pool.query(
          `UPDATE public.plan_versions SET status = 'archived' WHERE user_id = $1 AND status = 'active' AND id != $2;`,
          [userId, planId]
        );
        await pool.query(
          `UPDATE public.plan_versions SET status = 'active', approved_at = NOW(), activated_at = NOW() WHERE id = $1 AND user_id = $2;`,
          [planId, userId]
        );
      } catch (err: any) {
        console.warn('[PlanGenerationService] Postgres plan approve warning:', err?.message);
      }
    }

    return updatedPlans.find((p) => p.id === planId) || null;
  }
}

registerPostCommitPlanHook(async (userId, healthProfile) => {
  await PlanGenerationService.generatePersonalizedPlanDraft({
    userId,
    requestedLevel: 2,
    triggerReason: 'Initial personalized plan generated after onboarding commit',
    activate: true,
    healthProfileOverride: healthProfile,
  });
});

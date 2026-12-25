"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlanGenerationService = void 0;
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const masterPlanService_js_1 = require("./masterPlanService.js");
class PlanGenerationService {
    /**
     * Generates a personalized wellness plan by delegating to the centralized
     * MasterPlanService (unified prompt, IFCT/USDA nutrition guards, and 3D catalog guards).
     */
    static async generatePersonalizedPlanDraft(params) {
        const result = await masterPlanService_js_1.MasterPlanService.generatePlan({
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
    static async getUserPlans(userId) {
        return masterPlanService_js_1.MasterPlanService.getUserPlans(userId);
    }
    /**
     * Promotes a reviewed draft plan to active status, archiving previous versions.
     */
    static async approveAndActivatePlan(userId, planId) {
        const plans = await this.getUserPlans(userId);
        const target = plans.find((p) => p.id === planId);
        if (!target)
            return null;
        const nowIso = new Date().toISOString();
        const updatedPlans = plans.map((p) => {
            if (p.id === planId) {
                return {
                    ...p,
                    status: 'active',
                    approvedAt: nowIso,
                    activatedAt: nowIso,
                };
            }
            else if (p.status === 'active') {
                return {
                    ...p,
                    status: 'archived',
                };
            }
            return p;
        });
        healthMemoryStore_js_1.healthMemoryStore.healthPlans.set(userId, updatedPlans);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                await pool.query(`UPDATE public.health_plans SET status = 'archived' WHERE user_id = $1 AND status = 'active' AND id != $2;`, [userId, planId]);
                await pool.query(`UPDATE public.health_plans SET status = 'active', approved_at = NOW(), activated_at = NOW() WHERE id = $1 AND user_id = $2;`, [planId, userId]);
                await pool.query(`UPDATE public.plan_versions SET status = 'archived' WHERE user_id = $1 AND status = 'active' AND id != $2;`, [userId, planId]);
                await pool.query(`UPDATE public.plan_versions SET status = 'active', approved_at = NOW(), activated_at = NOW() WHERE id = $1 AND user_id = $2;`, [planId, userId]);
            }
            catch (err) {
                console.warn('[PlanGenerationService] Postgres plan approve warning:', err?.message);
            }
        }
        return updatedPlans.find((p) => p.id === planId) || null;
    }
}
exports.PlanGenerationService = PlanGenerationService;
(0, sessionService_js_1.registerPostCommitPlanHook)(async (userId, healthProfile) => {
    await PlanGenerationService.generatePersonalizedPlanDraft({
        userId,
        requestedLevel: 2,
        triggerReason: 'Initial personalized plan generated after onboarding commit',
        activate: true,
        healthProfileOverride: healthProfile,
    });
});

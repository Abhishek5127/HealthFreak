import { z } from 'zod';
import { db, HealthPlan, PlanItem } from '../db/index.js';
import {
  HealthProfileRecord,
  OnboardingSessionService,
  isExerciseClearancePending,
} from '../onboarding/sessionService.js';

const LACTOSE_DAIRY_TOKENS = [
  'lactose',
  'milk',
  'dairy',
  'paneer',
  'curd',
  'yogurt',
  'dahi',
  'whey',
  'cheese',
  'butter',
  'ghee',
  'lassi',
  'buttermilk',
];

export function collectForbiddenFoodTokens(healthProfile?: HealthProfileRecord | null): Array<{ trigger: string; tokens: string[] }> {
  if (!healthProfile) return [];
  const rawList = [
    ...(healthProfile.allergies || []),
    ...(healthProfile.intolerances || []),
    ...(healthProfile.food_exclusions || []),
  ];
  const entries: Array<{ trigger: string; tokens: string[] }> = [];
  for (const item of rawList) {
    const clean = String(item || '').trim().toLowerCase();
    if (!clean) continue;
    const tokens = [clean];
    if (clean.endsWith('s') && clean.length > 3) tokens.push(clean.slice(0, -1));
    if (clean.includes('lactose') || clean.includes('dairy')) {
      tokens.push(...LACTOSE_DAIRY_TOKENS);
    } else if (clean.includes('peanut')) {
      tokens.push('peanut', 'moongphali', 'groundnut');
    } else if (clean.includes('egg')) {
      tokens.push('egg', 'anda');
    } else if (clean.includes('gluten') || clean.includes('wheat')) {
      tokens.push('wheat', 'roti', 'chapati', 'paratha', 'bread', 'maida', 'gluten', 'dalia');
    } else if (clean.includes('nut')) {
      tokens.push('almond', 'cashew', 'walnut', 'pistachio', 'nut');
    }
    entries.push({ trigger: clean, tokens: Array.from(new Set(tokens)) });
  }
  return entries;
}

export function findFoodViolation(text: string, forbidden: Array<{ trigger: string; tokens: string[] }>): string | null {
  const lower = text.toLowerCase();
  for (const entry of forbidden) {
    for (const tok of entry.tokens) {
      if (lower.includes(tok)) {
        return entry.trigger;
      }
    }
  }
  return null;
}

// Strict schema validation for generated plans
export const PlanItemSchema = z.object({
  name: z.string().min(3),
  category: z.enum(['nutrition', 'movement', 'recovery']),
  timing: z.string(),
  details: z.string().min(5),
  contraindications: z.array(z.string()).optional(),
});

export const PlanGenerationDraftSchema = z.object({
  title: z.string().min(5),
  overview: z.string().min(10),
  dailyCalories: z.number().int().min(1000).max(4500),
  waterIntakeMl: z.number().int().min(1500).max(6000),
  items: z.array(PlanItemSchema).min(2),
  safetyConstraints: z.array(z.string()),
});

export type PlanGenerationDraft = z.infer<typeof PlanGenerationDraftSchema>;

export class PlanService {
  /**
   * Health safety validator engine.
   * Checks conditions and filters/flags contraindicated exercises or dietary hazards.
   */
  public static validateSafetyConstraints(
    draft: PlanGenerationDraft,
    knownConditions: string[],
    healthProfile?: HealthProfileRecord | null
  ): {
    isValid: boolean;
    violations: string[];
    sanitizedDraft: PlanGenerationDraft;
    exerciseClearanceRequired: boolean;
  } {
    const violations: string[] = [];
    const sanitizedItems: PlanItem[] = [];
    const clearancePending = isExerciseClearancePending(healthProfile);
    const forbiddenFood = collectForbiddenFoodTokens(healthProfile);

    const allConditions = [
      ...knownConditions,
      ...(healthProfile?.medical_conditions || []),
      ...(healthProfile?.injuries || []).map((i) => `${i.body_part} ${i.note || ''}`),
    ];

    // Joint / Knee pain rules
    const hasKneePain = allConditions.some((c) =>
      c.toLowerCase().includes('knee') || c.toLowerCase().includes('joint')
    );
    const hasBackPain = allConditions.some((c) => c.toLowerCase().includes('back'));
    const hasShoulderPain = allConditions.some((c) => c.toLowerCase().includes('shoulder'));
    const forbiddenKneeKeywords = ['jumping squat', 'plyometric burpee', 'box jump', 'heavy lunges', 'jump rope'];
    const forbiddenBackKeywords = ['heavy deadlift', 'good morning', 'sit-up'];
    const forbiddenShoulderKeywords = ['overhead press', 'handstand'];

    // Cardiovascular / Hypertension rules
    const hasCardioCondition = allConditions.some((c) =>
      c.toLowerCase().includes('hypertension') || c.toLowerCase().includes('heart') || c.toLowerCase().includes('bp')
    );
    const forbiddenCardioKeywords = ['max heart rate sprint', 'valsalva heavy deadlift'];

    const noEquipment = Array.isArray(healthProfile?.equipment) && healthProfile!.equipment.length === 0;

    for (const item of draft.items) {
      const lowerName = item.name.toLowerCase();
      const lowerDetails = item.details.toLowerCase();
      const combined = `${lowerName} ${lowerDetails}`;

      if (item.category === 'movement' && clearancePending) {
        violations.push(`Withheld movement item "${item.name}": doctor exercise clearance required`);
        continue;
      }

      if (item.category === 'nutrition' && forbiddenFood.length > 0) {
        const badFood = findFoodViolation(combined, forbiddenFood);
        if (badFood) {
          violations.push(`Food item "${item.name}" triggers allergen/intolerance/exclusion (${badFood})`);
          sanitizedItems.push({
            id: `item_safe_food_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: 'Balanced Safe Home Meal (Customised)',
            category: 'nutrition',
            timing: item.timing,
            details: `Home-cooked balanced meal excluding ${badFood}.`,
          });
          continue;
        }
      }

      let itemViolation = false;

      if (item.category === 'movement') {
        if (noEquipment && /\b(dumbbell|barbell|kettlebell|gym machine)\b/i.test(combined)) {
          violations.push(`Equipment mismatch for "${item.name}": user has no home equipment`);
          itemViolation = true;
        }
        if (hasKneePain) {
          for (const kw of forbiddenKneeKeywords) {
            if (combined.includes(kw)) {
              violations.push(`Contraindicated for knee condition: "${item.name}" contains ${kw}`);
              itemViolation = true;
            }
          }
        }
        if (hasBackPain) {
          for (const kw of forbiddenBackKeywords) {
            if (combined.includes(kw)) {
              violations.push(`Contraindicated for back injury: "${item.name}" contains ${kw}`);
              itemViolation = true;
            }
          }
        }
        if (hasShoulderPain) {
          for (const kw of forbiddenShoulderKeywords) {
            if (combined.includes(kw)) {
              violations.push(`Contraindicated for shoulder pain: "${item.name}" contains ${kw}`);
              itemViolation = true;
            }
          }
        }
        if (hasCardioCondition) {
          for (const kw of forbiddenCardioKeywords) {
            if (combined.includes(kw)) {
              violations.push(`Contraindicated for cardiovascular condition: "${item.name}" contains ${kw}`);
              itemViolation = true;
            }
          }
        }
      }

      if (!itemViolation) {
        sanitizedItems.push({
          id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ...item,
        });
      } else {
        sanitizedItems.push({
          id: `item_safe_${Date.now()}`,
          name: hasKneePain ? 'Low-Impact Isometric Wall Sit & Glute Bridges' : 'Gentle Bodyweight Mobility Stretch',
          category: 'movement',
          timing: item.timing,
          details: 'Safe bodyweight home routine tailored to your joint and equipment constraints.',
        });
      }
    }

    const sanitizedDraft: PlanGenerationDraft = {
      ...draft,
      items: sanitizedItems,
      safetyConstraints: Array.from(new Set([
        ...draft.safetyConstraints,
        ...(clearancePending ? ['Workouts paused pending doctor clearance (exercise_clearance_required=true)'] : []),
        ...(hasKneePain ? ['No high-impact jumping or plyometrics (Knee safety protocol)'] : []),
        ...(hasCardioCondition ? ['Sub-maximal steady state exertion only (Cardio safety protocol)'] : []),
      ])),
    };

    return {
      isValid: violations.length === 0,
      violations,
      sanitizedDraft,
      exerciseClearanceRequired: clearancePending,
    };
  }

  /**
   * Generates or adapts a plan based on user facts and safety constraints.
   */
  public static async generatePlanDraft(
    userId: string,
    unvalidatedPayload: any
  ): Promise<{ success: boolean; plan?: HealthPlan; errors?: string[]; exerciseClearanceRequired?: boolean }> {
    const user = db.getUser(userId);
    const healthProfile = await OnboardingSessionService.getHealthProfile(userId);
    if (!user && !healthProfile) {
      return { success: false, errors: ['User not found'] };
    }

    // 1. Zod Schema Validation
    const parseResult = PlanGenerationDraftSchema.safeParse(unvalidatedPayload);
    if (!parseResult.success) {
      const issues = parseResult.error.issues || (parseResult.error as any).errors || [];
      return {
        success: false,
        errors: issues.map((e: any) => `${e.path?.join('.') || 'root'}: ${e.message}`),
      };
    }

    // 2. Health Safety Constraint Check
    const safetyCheck = this.validateSafetyConstraints(
      parseResult.data,
      user?.knownConditions || [],
      healthProfile
    );

    // 3. Save as DRAFT (requires explicit user confirmation before becoming active)
    const savedDraft = db.saveDraftPlan(userId, {
      title: safetyCheck.sanitizedDraft.title,
      overview: safetyCheck.sanitizedDraft.overview,
      dailyCalories: safetyCheck.sanitizedDraft.dailyCalories,
      waterIntakeMl: safetyCheck.sanitizedDraft.waterIntakeMl,
      items: safetyCheck.sanitizedDraft.items as PlanItem[],
      safetyConstraints: safetyCheck.sanitizedDraft.safetyConstraints,
    });

    return {
      success: true,
      plan: savedDraft,
      errors: safetyCheck.violations.length > 0 ? safetyCheck.violations : undefined,
      exerciseClearanceRequired: safetyCheck.exerciseClearanceRequired,
    };
  }

  /**
   * Confirms a draft plan and promotes it to active.
   */
  public static confirmDraftPlan(userId: string, planId: string): HealthPlan | undefined {
    return db.confirmPlan(userId, planId);
  }
}


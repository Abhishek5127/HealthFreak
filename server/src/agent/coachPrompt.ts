import { User } from '../db/index.js';
import { healthMemoryStore } from '../db/healthMemoryStore.js';
import { ThirtyDayAnalysisService } from '../nutrition/thirtyDayAnalysisService.js';
import { PromptFragmentsBuilder, CanonicalContextPack } from '../coach/promptFragments.js';
import { getAllowed3DExerciseCatalogPromptSnippet } from '../exercises/curated3dIds.js';

export function buildCoachSystemPrompt(user: User, memoryFacts: Record<string, any>): string {
  const profile = healthMemoryStore.profiles.get(user.id);
  const activeFacts = healthMemoryStore.getActiveProfileFacts(user.id);
  const thirtyDayData = ThirtyDayAnalysisService.getThirtyDayNutritionHistory(user.id, profile?.timezone || 'Asia/Kolkata');
  const recentMeals = healthMemoryStore.getMealsByUser(user.id).slice(0, 3);

  const combinedFacts: Record<string, any> = { ...memoryFacts };
  for (const f of activeFacts) {
    combinedFacts[f.key] = f.value;
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const todayKey = `${user.id}_${todayStr}`;
  const todayActivity = healthMemoryStore.dailyActivities.get(todayKey);

  const lang = ((user as any).preferredLanguage || user.languagePreference || 'en').toLowerCase().includes('hi')
    ? 'hi'
    : 'en';

  const p = profile as any;
  const canonicalPack: CanonicalContextPack = {
    profile: {
      first_name: user?.name?.trim() ? user.name.trim().split(' ')[0] : undefined,
      gender: p?.gender as any,
      age: p?.age,
      height_cm: p?.heightCm,
      weight_kg: p?.weightKg,
      primary_goal: user?.healthGoals?.[0] || 'General Fitness',
      diet_type: p?.dietType,
      allergies: p?.allergies || [],
      conditions: user?.knownConditions || [],
      language: lang as any,
    },
    metrics: {
      today: {
        steps: todayActivity?.steps || 0,
        step_goal: todayActivity?.stepGoal || 10000,
        calories_in: recentMeals.reduce((acc, m) => acc + (m.totalNutrients?.calories || 0), 0),
        calorie_target: p?.targetDailyCalories || 0,
        protein_g: recentMeals.reduce((acc, m) => acc + (m.totalNutrients?.protein || 0), 0),
        protein_target: p?.targetDailyProteinGrams || 0,
        water_ml: todayActivity?.waterIntakeMl || 0,
      },
      seven_day_summary: {
        avg_steps: 7500,
        steps_goal_hit_count: 4,
        avg_calories: thirtyDayData.overallNutrition.averageDailyCalories || 2000,
        avg_protein_g: thirtyDayData.overallNutrition.averageDailyProtein || 80,
        days_with_meals_logged: thirtyDayData.dataReliability.daysWithRecords,
      },
      meals_today: recentMeals.map((m) => m.mealDescription || 'Meal'),
      today_mood: user.currentEnergyLevel,
    },
    open_issues: [],
    commitments: [],
  };

  const factsList = Object.keys(combinedFacts).length > 0
    ? Object.entries(combinedFacts)
        .map(([k, v]) => `- ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
        .join('\n')
    : '';

  const shared = PromptFragmentsBuilder.buildSharedPrompt(canonicalPack, {
    channel: 'voice',
    lang: lang as any,
    openerAllowed: true,
  });

  const strict3dRule = `\n\n### STRICT 3D EXERCISE WHITELIST (NEVER RECOMMEND OUTSIDE THIS LIST)\nOnly recommend or suggest exercises that exist in this verified 3D catalog: ${getAllowed3DExerciseCatalogPromptSnippet()}`;

  return factsList
    ? `${shared}${strict3dRule}\n\n### PERSISTENT USER MEMORY (FROM PREVIOUS SESSIONS)\n${factsList}`
    : `${shared}${strict3dRule}`;
}

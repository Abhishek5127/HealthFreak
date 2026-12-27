import type { DailyActivityItem, UserProfile } from '../../types';
import type { MealAnalysisResult } from '../../types/meal';
import type { DailyNutritionState } from '../../state/AppContext';
import type { RoutineSyncStateBundle } from '../../services/routineSyncClient';
import type { SleepHistoryItem, SleepSession } from '../../services/sleepService';
import type { StepSummary } from '../activity/types/pedometer.types';
import {
  formatIsoFromDate,
  parseIsoLocalNoon,
  type WeightLogsMap,
} from '../../services/weightRoutineStorage';

export type ProgressHorizon = '7d' | '14d' | '30d';

export interface HorizonOption {
  id: ProgressHorizon;
  label: string;
  days: number;
  subtitleTag: string;
}

export const PROGRESS_HORIZONS: HorizonOption[] = [
  { id: '7d', label: 'This Week', days: 7, subtitleTag: '7-Day Trajectory' },
  { id: '14d', label: '14 Days', days: 14, subtitleTag: '2-Week Trend' },
  { id: '30d', label: '30 Days', days: 30, subtitleTag: 'Monthly Panorama' },
];

export type ProgressCardKind =
  | 'consistency'
  | 'activity'
  | 'sleep'
  | 'nutrition'
  | 'weight'
  | 'hydration'
  | 'labs';

export const PROGRESS_CARD_ORDER: ProgressCardKind[] = [
  'consistency',
  'activity',
  'sleep',
  'nutrition',
  'weight',
  'hydration',
  'labs',
];

export const PROGRESS_CARD_TILT_DEGREES: Record<ProgressCardKind, number> = {
  consistency: -2.8,
  activity: 2.5,
  sleep: -2.2,
  nutrition: 2.4,
  weight: -2.1,
  hydration: 2.3,
  labs: -2.0,
};

export interface ConsistencyDayPoint {
  dateIso: string;
  dayShort: string;
  dateLabel: string;
  pct: number;
  completedCount: number;
  totalCount: number;
}

export interface ActivityDayPoint {
  dateIso: string;
  dayShort: string;
  dateLabel: string;
  steps: number;
  kcal: number;
}

export interface SleepNightPoint {
  dateIso: string;
  dayLabel: string;
  durationMinutes: number;
  recoveryScore: number;
  qualityLabel: string;
  windowLabel: string;
}

export interface WeightPointItem {
  dateIso: string;
  dayShort: string;
  dateLabel: string;
  weightKg: number;
  isLogged: boolean;
}

export interface TopLoggedFoodItem {
  name: string;
  count: number;
  calories: number;
  proteinG: number;
  mealRef?: MealAnalysisResult;
}

export interface ProgressAnalyticsBundle {
  horizon: HorizonOption;
  dateRangeLabel: string;
  consistency: {
    todayPct: number;
    periodAvgPct: number;
    activeDaysCount: number;
    streakDays: number;
    todayDone: number;
    todayTotal: number;
    days: ConsistencyDayPoint[];
  };
  activity: {
    todaySteps: number;
    stepGoal: number;
    totalSteps: number;
    avgSteps: number;
    totalBurnKcal: number;
    bestDaySteps: number;
    bestDayLabel: string;
    workoutsCompletedCount: number;
    activeMinutesTotal: number;
    series: ActivityDayPoint[];
  };
  sleep: {
    nightsLogged: number;
    avgDurationMin: number;
    avgRecoveryScore: number;
    lastNightDurationMin: number;
    lastNightRecovery: number;
    isSleeping: boolean;
    bedtimeIso: string | null;
    nights: SleepNightPoint[];
  };
  nutrition: {
    daysTracked: number;
    coveragePct: number;
    avgCalories: number;
    avgProteinG: number;
    avgCarbsG: number;
    avgFatG: number;
    avgFiberG: number;
    calorieTarget: number;
    proteinTarget: number;
    todayMealsCount: number;
    topFoods: TopLoggedFoodItem[];
  };
  weight: {
    currentKg: number;
    startKg: number;
    targetKg: number;
    deltaKg: number;
    isGainGoal: boolean;
    loggedCount: number;
    points: WeightPointItem[];
  };
  hydration: {
    waterLoggedMl: number;
    waterTargetMl: number;
    hydrationPct: number;
    todayLiters: number;
    targetLiters: number;
    totalCaffeineMg: number;
    avgCaffeineMg: number;
    caffeineLoggedDays: number;
  };
  labs: {
    goalLabel: string;
    dietLabel: string;
    calorieTarget: number;
    proteinTargetG: number;
    conditionsList: string[];
    skinTypeLabel: string;
  };
}

function buildHorizonDates(endIso: string, count: number): string[] {
  const end = parseIsoLocalNoon(endIso);
  const out: string[] = [];
  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const d = new Date(end);
    d.setDate(end.getDate() + offset);
    out.push(formatIsoFromDate(d));
  }
  return out;
}

function formatShortDate(iso: string): { dayShort: string; dateLabel: string } {
  const d = parseIsoLocalNoon(iso);
  return {
    dayShort: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3),
    dateLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  };
}

export function formatMinutesAsHoursText(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${m}m`;
}

function formatClock12(iso?: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function buildProgressAnalytics(params: {
  horizonId: ProgressHorizon;
  todayIso: string;
  userProfile: UserProfile;
  activities: DailyActivityItem[];
  completionsByDate: Record<string, Record<string, boolean>>;
  todaysNutrition: DailyNutritionState;
  recentMeals: MealAnalysisResult[];
  waterLoggedMl: number;
  waterTargetMl: number;
  todaySteps: number;
  stepGoal: number;
  weeklySteps: number[];
  stepHistoryByDate: Record<string, StepSummary>;
  sleepSession: SleepSession;
  sleepHistory: SleepHistoryItem[];
  weightLogsMap: WeightLogsMap;
  routineSyncBundle: RoutineSyncStateBundle | null;
}): ProgressAnalyticsBundle {
  const horizon =
    PROGRESS_HORIZONS.find((h) => h.id === params.horizonId) || PROGRESS_HORIZONS[0];
  const dates = buildHorizonDates(params.todayIso, horizon.days);
  const startShort = formatShortDate(dates[0]).dateLabel;
  const endShort = formatShortDate(dates[dates.length - 1]).dateLabel;

  const {
    userProfile,
    activities,
    completionsByDate,
    todaysNutrition,
    recentMeals,
    waterLoggedMl,
    waterTargetMl,
    todaySteps,
    stepGoal,
    weeklySteps,
    stepHistoryByDate,
    sleepSession,
    sleepHistory,
    weightLogsMap,
    routineSyncBundle,
  } = params;

  // 1. Consistency & Streak
  const totalTasks = Math.max(0, activities.length);
  const todayCompleted = activities.filter((a) => a.completed).length;
  const todayPct = totalTasks > 0 ? Math.round((todayCompleted / totalTasks) * 100) : 0;

  const consistencyDays: ConsistencyDayPoint[] = dates.map((dIso) => {
    const labels = formatShortDate(dIso);
    const isToday = dIso === params.todayIso;
    if (isToday) {
      return {
        dateIso: dIso,
        dayShort: labels.dayShort,
        dateLabel: labels.dateLabel,
        pct: todayPct,
        completedCount: todayCompleted,
        totalCount: totalTasks,
      };
    }
    const dayMap = completionsByDate[dIso] || {};
    const doneIds = Object.values(dayMap).filter(Boolean).length;
    const denom = Math.max(totalTasks, doneIds, 1);
    const pct = totalTasks === 0 && doneIds === 0 ? 0 : Math.min(100, Math.round((doneIds / denom) * 100));
    return {
      dateIso: dIso,
      dayShort: labels.dayShort,
      dateLabel: labels.dateLabel,
      pct,
      completedCount: doneIds,
      totalCount: totalTasks,
    };
  });

  const activeConsistencyDays = consistencyDays.filter((d) => d.pct > 0);
  const periodAvgPct =
    activeConsistencyDays.length > 0
      ? Math.round(
          consistencyDays.reduce((sum, d) => sum + d.pct, 0) / consistencyDays.length
        )
      : todayPct;

  // 2. Activity & Steps Trend
  const currentDowIdx = (parseIsoLocalNoon(params.todayIso).getDay() + 6) % 7;
  const weekStepByDate: Record<string, number> = {};
  if (Array.isArray(weeklySteps) && weeklySteps.length === 7) {
    const todayDate = parseIsoLocalNoon(params.todayIso);
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(todayDate);
      d.setDate(todayDate.getDate() - (currentDowIdx - i));
      weekStepByDate[formatIsoFromDate(d)] = Math.max(0, Number(weeklySteps[i] || 0));
    }
  }

  const activitySeries: ActivityDayPoint[] = dates.map((dIso) => {
    const labels = formatShortDate(dIso);
    const syncEntry = routineSyncBundle?.stepsByDate?.[dIso];
    const localEntry = stepHistoryByDate[dIso];
    const weekVal = weekStepByDate[dIso] || 0;
    const steps =
      dIso === params.todayIso
        ? Math.max(0, todaySteps, syncEntry?.steps || 0, localEntry?.steps || 0)
        : Math.max(0, syncEntry?.steps || 0, localEntry?.steps || 0, weekVal);
    const kcal = Math.max(
      Math.round(steps * 0.04),
      syncEntry?.caloriesBurned || 0,
      localEntry?.caloriesBurned || 0
    );
    return {
      dateIso: dIso,
      dayShort: labels.dayShort,
      dateLabel: labels.dateLabel,
      steps,
      kcal,
    };
  });

  const totalSteps = activitySeries.reduce((sum, d) => sum + d.steps, 0);
  const avgSteps = Math.round(totalSteps / Math.max(1, activitySeries.length));
  const totalBurnKcal = activitySeries.reduce((sum, d) => sum + d.kcal, 0);
  let bestActivity = activitySeries[activitySeries.length - 1] || {
    steps: todaySteps,
    dateLabel: endShort,
  };
  for (const pt of activitySeries) {
    if (pt.steps >= bestActivity.steps) bestActivity = pt;
  }

  let workoutsCompletedCount = 0;
  let activeMinutesTotal = 0;
  const completedWorkoutsByDate = routineSyncBundle?.completedWorkoutsByDate || {};
  for (const dIso of dates) {
    const dayWks = completedWorkoutsByDate[dIso];
    if (Array.isArray(dayWks) && dayWks.length > 0) {
      workoutsCompletedCount += dayWks.length;
    }
    const syncAct = routineSyncBundle?.stepsByDate?.[dIso]?.activeMinutes || 0;
    const localAct = stepHistoryByDate[dIso]?.activeMinutes || 0;
    activeMinutesTotal += Math.max(syncAct, localAct);
  }

  // 3. Sleep & Recovery
  const safeSleepHist = Array.isArray(sleepHistory) ? sleepHistory : [];
  const todayIdx = Math.max(0, safeSleepHist.length - 1);
  const nights: SleepNightPoint[] = safeSleepHist.map((item, idx) => {
    const isTodaySlot = idx === todayIdx;
    const durationMin =
      isTodaySlot && sleepSession.durationMinutes > 0
        ? sleepSession.durationMinutes
        : Math.max(0, item.durationMinutes || 0);
    const recoveryScore =
      isTodaySlot && sleepSession.durationMinutes > 0
        ? sleepSession.recoveryScore
        : Math.max(0, item.recoveryScore || 0);
    const qualityLabel =
      isTodaySlot && sleepSession.durationMinutes > 0
        ? sleepSession.qualityLabel
        : item.qualityLabel || (durationMin > 0 ? 'Logged' : 'No log');
    const bedStr =
      isTodaySlot && sleepSession.bedtimeIso
        ? formatClock12(sleepSession.bedtimeIso)
        : formatClock12(item.bedtimeIso);
    const wakeStr =
      isTodaySlot && sleepSession.wakeTimeIso
        ? formatClock12(sleepSession.wakeTimeIso)
        : formatClock12(item.wakeTimeIso);

    return {
      dateIso: item.date,
      dayLabel: item.dayLabel,
      durationMinutes: durationMin,
      recoveryScore,
      qualityLabel,
      windowLabel: durationMin > 0 ? `${bedStr} – ${wakeStr}` : 'Ready to log',
    };
  });

  const loggedNights = nights.filter((n) => n.durationMinutes > 0);
  const avgDurationMin =
    loggedNights.length > 0
      ? Math.round(loggedNights.reduce((s, n) => s + n.durationMinutes, 0) / loggedNights.length)
      : 0;
  const avgRecoveryScore =
    loggedNights.length > 0
      ? Math.round(loggedNights.reduce((s, n) => s + n.recoveryScore, 0) / loggedNights.length)
      : 0;
  const latestNight = nights[nights.length - 1];

  // 4. Nutrition & Macro Analytics (Cloud 30d + Today Diary)
  const mealsByDate = routineSyncBundle?.mealsByDate || {};
  let calSum = 0;
  let protSum = 0;
  let carbSum = 0;
  let fatSum = 0;
  let fibSum = 0;
  let trackedNutritionDays = 0;
  const foodFreq = new Map<string, TopLoggedFoodItem>();

  const accumulateMeal = (meal: any) => {
    const mealName = String(meal?.mealName || meal?.meal_name || meal?.name || '').trim();
    const cal = Number(meal?.totalNutrition?.calories ?? meal?.calories ?? 0);
    const p = Number(meal?.totalNutrition?.proteinGrams ?? meal?.proteinGrams ?? meal?.protein_grams ?? 0);
    if (!mealName) return;
    const key = mealName.toLowerCase();
    const prev = foodFreq.get(key);
    foodFreq.set(key, {
      name: mealName,
      count: (prev?.count || 0) + 1,
      calories: Math.round(cal || prev?.calories || 0),
      proteinG: Math.round(p || prev?.proteinG || 0),
      mealRef: meal?.id && meal?.foods ? meal : prev?.mealRef,
    });
  };

  for (const dIso of dates) {
    if (dIso === params.todayIso && recentMeals.length > 0) {
      trackedNutritionDays += 1;
      calSum += todaysNutrition.caloriesTotal;
      protSum += todaysNutrition.proteinTotal;
      carbSum += todaysNutrition.carbsTotal;
      fatSum += todaysNutrition.fatTotal;
      fibSum += todaysNutrition.fiberTotal;
      recentMeals.forEach(accumulateMeal);
      continue;
    }

    const dayMeals = mealsByDate[dIso];
    if (Array.isArray(dayMeals) && dayMeals.length > 0) {
      trackedNutritionDays += 1;
      for (const m of dayMeals) {
        calSum += Number(m?.totalNutrition?.calories ?? m?.calories ?? 0);
        protSum += Number(m?.totalNutrition?.proteinGrams ?? m?.proteinGrams ?? m?.protein_grams ?? 0);
        carbSum += Number(m?.totalNutrition?.carbsGrams ?? m?.carbsGrams ?? m?.carbs_grams ?? 0);
        fatSum += Number(m?.totalNutrition?.fatGrams ?? m?.fatGrams ?? m?.fat_grams ?? 0);
        fibSum += Number(m?.totalNutrition?.fiberGrams ?? m?.fiberGrams ?? m?.fiber_grams ?? 0);
        accumulateMeal(m);
      }
    }
  }

  const divisor = Math.max(1, trackedNutritionDays);
  const avgCalories = trackedNutritionDays > 0 ? Math.round(calSum / divisor) : todaysNutrition.caloriesTotal;
  const avgProteinG = trackedNutritionDays > 0 ? Math.round(protSum / divisor) : todaysNutrition.proteinTotal;
  const avgCarbsG = trackedNutritionDays > 0 ? Math.round(carbSum / divisor) : todaysNutrition.carbsTotal;
  const avgFatG = trackedNutritionDays > 0 ? Math.round(fatSum / divisor) : todaysNutrition.fatTotal;
  const avgFiberG = trackedNutritionDays > 0 ? Math.round(fibSum / divisor) : todaysNutrition.fiberTotal;

  const topFoods = Array.from(foodFreq.values())
    .sort((a, b) => b.count - a.count || b.proteinG - a.proteinG)
    .slice(0, 5);

  // 5. Weight Trajectory (Merged Cloud + Local + Baseline)
  const mergedWeights: WeightLogsMap = {
    ...(routineSyncBundle?.weightLogs || {}),
    ...weightLogsMap,
  };
  const baselineWeight =
    Number(
      userProfile.surveyAssessment?.currentWeightKg ||
        routineSyncBundle?.profile?.weight_kg ||
        70
    ) || 70;
  const targetWeightKg = Number(userProfile.surveyAssessment?.targetWeightKg || baselineWeight);
  const isGainGoal =
    /gain|muscle/i.test(String(userProfile.selectedGoal || '')) ||
    targetWeightKg > baselineWeight;

  let carryWeight = baselineWeight;
  const sortedPriorKeys = Object.keys(mergedWeights).sort();
  for (const k of sortedPriorKeys) {
    if (k <= dates[0] && mergedWeights[k] >= 20) {
      carryWeight = mergedWeights[k];
    }
  }

  const weightPoints: WeightPointItem[] = dates.map((dIso) => {
    const labels = formatShortDate(dIso);
    const val = mergedWeights[dIso];
    if (typeof val === 'number' && val >= 20 && val <= 300) {
      carryWeight = val;
      return {
        dateIso: dIso,
        dayShort: labels.dayShort,
        dateLabel: labels.dateLabel,
        weightKg: Math.round(val * 10) / 10,
        isLogged: true,
      };
    }
    return {
      dateIso: dIso,
      dayShort: labels.dayShort,
      dateLabel: labels.dateLabel,
      weightKg: Math.round(carryWeight * 10) / 10,
      isLogged: false,
    };
  });

  const currentKg = weightPoints[weightPoints.length - 1]?.weightKg ?? baselineWeight;
  const startKg = weightPoints[0]?.weightKg ?? baselineWeight;
  const deltaKg = Math.round((currentKg - startKg) * 10) / 10;
  const loggedWeightCount = weightPoints.filter((w) => w.isLogged).length;

  // 6. Hydration & Caffeine Load
  const safeTargetWater = Math.max(1000, waterTargetMl || 2500);
  const hydrationPct = Math.min(100, Math.round((waterLoggedMl / safeTargetWater) * 100));
  const caffeineByDate = routineSyncBundle?.caffeineByDate || {};
  let totalCaffeineMg = 0;
  let caffeineLoggedDays = 0;
  for (const dIso of dates) {
    const entries = caffeineByDate[dIso];
    if (Array.isArray(entries) && entries.length > 0) {
      caffeineLoggedDays += 1;
      for (const c of entries) {
        totalCaffeineMg += Number(c?.mg || 0);
      }
    }
  }

  // 7. Labs & Profile Vault
  const skinTypeRaw =
    routineSyncBundle?.profile?.skin_type ||
    userProfile.surveyAssessment?.skinType ||
    'Balanced';
  const dietRaw =
    routineSyncBundle?.profile?.diet_type ||
    userProfile.surveyAssessment?.dietaryPreference ||
    'Personalized';

  return {
    horizon,
    dateRangeLabel: `${startShort} – ${endShort}`,
    consistency: {
      todayPct,
      periodAvgPct,
      activeDaysCount: activeConsistencyDays.length,
      streakDays: userProfile.streakDays || 0,
      todayDone: todayCompleted,
      todayTotal: totalTasks,
      days: consistencyDays,
    },
    activity: {
      todaySteps,
      stepGoal: Math.max(2000, stepGoal || 8000),
      totalSteps,
      avgSteps,
      totalBurnKcal,
      bestDaySteps: bestActivity.steps,
      bestDayLabel: bestActivity.dateLabel,
      workoutsCompletedCount,
      activeMinutesTotal,
      series: activitySeries,
    },
    sleep: {
      nightsLogged: loggedNights.length,
      avgDurationMin,
      avgRecoveryScore,
      lastNightDurationMin: latestNight?.durationMinutes || 0,
      lastNightRecovery: latestNight?.recoveryScore || 0,
      isSleeping: Boolean(sleepSession.isSleeping),
      bedtimeIso: sleepSession.bedtimeIso || null,
      nights,
    },
    nutrition: {
      daysTracked: trackedNutritionDays,
      coveragePct: Math.min(100, Math.round((trackedNutritionDays / Math.max(1, horizon.days)) * 100)),
      avgCalories,
      avgProteinG,
      avgCarbsG,
      avgFatG,
      avgFiberG,
      calorieTarget: todaysNutrition.caloriesTarget || 2000,
      proteinTarget: todaysNutrition.proteinTarget || 90,
      todayMealsCount: recentMeals.length,
      topFoods,
    },
    weight: {
      currentKg,
      startKg,
      targetKg: Math.round(targetWeightKg * 10) / 10,
      deltaKg,
      isGainGoal,
      loggedCount: loggedWeightCount,
      points: weightPoints,
    },
    hydration: {
      waterLoggedMl,
      waterTargetMl: safeTargetWater,
      hydrationPct,
      todayLiters: Math.round((waterLoggedMl / 1000) * 10) / 10,
      targetLiters: Math.round((safeTargetWater / 1000) * 10) / 10,
      totalCaffeineMg,
      avgCaffeineMg:
        caffeineLoggedDays > 0 ? Math.round(totalCaffeineMg / caffeineLoggedDays) : 0,
      caffeineLoggedDays,
    },
    labs: {
      goalLabel: userProfile.goalLabel || 'Wellness',
      dietLabel: String(dietRaw).replace(/_/g, ' '),
      calorieTarget: todaysNutrition.caloriesTarget || 2000,
      proteinTargetG: todaysNutrition.proteinTarget || 90,
      conditionsList: userProfile.healthConditions || [],
      skinTypeLabel: String(skinTypeRaw).replace(/_/g, ' '),
    },
  };
}

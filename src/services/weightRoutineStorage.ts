import AsyncStorage from '@react-native-async-storage/async-storage';

export type WeightLogsMap = Record<string, number>;
export type CalorieAdjustmentsMap = Record<string, number>;

export interface TenDayWeightPoint {
  dateIso: string;
  dayShort: string;
  weightKg: number;
  isLogged: boolean;
}

export interface WeekCalorieDayEntry {
  dateIso: string;
  dayLetter: string;
  dayLabel: string;
  consumedKcal: number;
  targetKcal: number;
  adjustmentKcal: number;
  hasData: boolean;
  isPastOrSelected: boolean;
}

const WEIGHT_LOGS_KEY = 'HEALTHFREAK_ROUTINE_WEIGHT_LOGS_V1';
const CALBANK_ADJ_KEY = 'HEALTHFREAK_ROUTINE_CALBANK_ADJ_V1';

export function parseIsoLocalNoon(iso: string): Date {
  const parts = iso.split('-').map((n) => parseInt(n, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
  }
  const fallback = new Date();
  fallback.setHours(12, 0, 0, 0);
  return fallback;
}

export function formatIsoFromDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function loadWeightLogsMap(): Promise<WeightLogsMap> {
  try {
    const raw = await AsyncStorage.getItem(WEIGHT_LOGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: WeightLogsMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 20 && v <= 300) {
        clean[k] = Math.round(v * 10) / 10;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export async function saveWeightLogsMap(map: WeightLogsMap): Promise<void> {
  try {
    await AsyncStorage.setItem(WEIGHT_LOGS_KEY, JSON.stringify(map));
  } catch {
    // Non-fatal fallback
  }
}

export async function loadCalorieBankAdjustments(): Promise<CalorieAdjustmentsMap> {
  try {
    const raw = await AsyncStorage.getItem(CALBANK_ADJ_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: CalorieAdjustmentsMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        clean[k] = Math.round(v);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export async function saveCalorieBankAdjustments(
  map: CalorieAdjustmentsMap
): Promise<void> {
  try {
    await AsyncStorage.setItem(CALBANK_ADJ_KEY, JSON.stringify(map));
  } catch {
    // Non-fatal fallback
  }
}

/**
 * Builds the 10-day series concluding on `endDateIso` (inclusive: -9d .. 0d).
 * Unlogged days carry forward prior logged weight (or baseline onboarding weight)
 * while preserving `isLogged` so the UI highlights true weigh-in nodes.
 */
export function buildTenDayWeightSeries(
  logsMap: WeightLogsMap,
  endDateIso: string,
  baselineWeightKg: number
): TenDayWeightPoint[] {
  const safeBaseline =
    Number.isFinite(baselineWeightKg) && baselineWeightKg >= 20
      ? Math.round(baselineWeightKg * 10) / 10
      : 70;

  const endDate = parseIsoLocalNoon(endDateIso);
  const dates: string[] = [];
  for (let offset = -9; offset <= 0; offset += 1) {
    const d = new Date(endDate);
    d.setDate(endDate.getDate() + offset);
    dates.push(formatIsoFromDate(d));
  }

  // Seed starting reference from any earliest log at or before window start
  const windowStartIso = dates[0];
  let runningWeight = safeBaseline;
  const sortedPriorDates = Object.keys(logsMap)
    .filter((d) => d < windowStartIso)
    .sort();
  if (sortedPriorDates.length > 0) {
    runningWeight = logsMap[sortedPriorDates[sortedPriorDates.length - 1]];
  } else {
    // Otherwise look forward for first logged point inside window so leading line aligns
    const firstInWindow = dates.find((d) => typeof logsMap[d] === 'number');
    if (firstInWindow) {
      runningWeight = logsMap[firstInWindow];
    }
  }

  return dates.map((iso) => {
    const logged = logsMap[iso];
    const isLogged = typeof logged === 'number' && Number.isFinite(logged);
    if (isLogged) {
      runningWeight = logged;
    }
    const d = parseIsoLocalNoon(iso);
    const dayShort = d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
    return {
      dateIso: iso,
      dayShort,
      weightKg: runningWeight,
      isLogged,
    };
  });
}

/**
 * Builds Monday..Sunday 7-day calorie ledger for the ISO week containing `selectedDateIso`.
 */
export function buildWeeklyCalorieBankLedger(params: {
  selectedDateIso: string;
  actualTodayIso: string;
  dailyTargetKcal: number;
  todayLoggedKcal: number;
  mealKcalByDate: Record<string, number>;
  adjustmentsByDate: CalorieAdjustmentsMap;
  isGainGoal: boolean;
}): {
  days: WeekCalorieDayEntry[];
  weeklyBudgetKcal: number;
  bankedDeltaKcal: number;
  remainingDaysCount: number;
  rebalancedDailyTargetKcal: number;
} {
  const {
    selectedDateIso,
    actualTodayIso,
    dailyTargetKcal,
    todayLoggedKcal,
    mealKcalByDate,
    adjustmentsByDate,
    isGainGoal,
  } = params;

  const target = Math.max(800, Math.round(dailyTargetKcal || 2000));
  const anchor = parseIsoLocalNoon(selectedDateIso);
  const dayOfWeek = anchor.getDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() + diffToMonday);

  const dayLetters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const days: WeekCalorieDayEntry[] = [];
  let totalTargetElapsed = 0;
  let totalConsumedElapsed = 0;
  let remainingDaysCount = 0;

  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = formatIsoFromDate(d);
    const baseKcal =
      iso === actualTodayIso
        ? Math.max(0, Math.round(todayLoggedKcal || 0))
        : Math.max(0, Math.round(mealKcalByDate[iso] || 0));
    const adj = adjustmentsByDate[iso] || 0;
    const consumedKcal = Math.max(0, baseKcal + adj);
    const hasData = consumedKcal > 0 || adj !== 0;
    const isPastOrSelected = iso <= selectedDateIso;

    if (isPastOrSelected && hasData) {
      totalTargetElapsed += target;
      totalConsumedElapsed += consumedKcal;
    }
    if (iso > selectedDateIso) {
      remainingDaysCount += 1;
    }

    days.push({
      dateIso: iso,
      dayLetter: dayLetters[i],
      dayLabel: dayNames[i],
      consumedKcal,
      targetKcal: target,
      adjustmentKcal: adj,
      hasData,
      isPastOrSelected,
    });
  }

  // Positive bankedDeltaKcal = ahead/banked flexibility; negative = behind target
  const rawDiff = totalTargetElapsed - totalConsumedElapsed;
  const bankedDeltaKcal = isGainGoal ? -rawDiff : rawDiff;

  const divisor = Math.max(1, remainingDaysCount);
  const perRemainingDelta = Math.round(bankedDeltaKcal / divisor);
  const rebalancedDailyTargetKcal = Math.max(
    1100,
    isGainGoal
      ? target - Math.min(450, perRemainingDelta)
      : target + Math.max(-450, Math.min(350, perRemainingDelta))
  );

  return {
    days,
    weeklyBudgetKcal: target * 7,
    bankedDeltaKcal,
    remainingDaysCount,
    rebalancedDailyTargetKcal,
  };
}

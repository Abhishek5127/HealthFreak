import AsyncStorage from '@react-native-async-storage/async-storage';

export type GutMotilityStatus = 'slow' | 'smooth' | 'sensitive';
export type GutSymptomZone = 'calm' | 'upper_heavy' | 'lower_bloat' | 'acidity';

export interface DailyGutState {
  bitterGingerPreMeal: boolean;
  slowChewDone: boolean;
  noSnackGapDone: boolean;
  elixirTaken: boolean;
  motility: GutMotilityStatus | null;
  symptomZone: GutSymptomZone;
  plantsLoggedToday: string[];
}

export interface GutTimingMeta {
  lastMealIso: string;
}

export interface WeeklyMicrobiomeState {
  isoWeekKey: string;
  plantIds: string[];
}

const DAILY_GUT_PREFIX = 'HEALTHFREAK_ROUTINE_GUT_DAILY_V1_';
const GUT_TIMING_KEY = 'HEALTHFREAK_GUT_MMC_TIMING_V1';
const MICROBIOME_WEEK_KEY = 'HEALTHFREAK_GUT_MICROBIOME_WEEK_V1';

export const DEFAULT_DAILY_GUT_STATE: DailyGutState = {
  bitterGingerPreMeal: false,
  slowChewDone: false,
  noSnackGapDone: false,
  elixirTaken: false,
  motility: null,
  symptomZone: 'calm',
  plantsLoggedToday: [],
};

export function getIsoWeekKey(dateStr?: string): string {
  const base = dateStr ? new Date(dateStr) : new Date();
  const d = Number.isFinite(base.getTime()) ? base : new Date();
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${weekNo}`;
}

export function getDefaultLastMealIso(): string {
  // Default to ~2h 40m since last meal so user sees live MMC Sweeper in action immediately
  return new Date(Date.now() - 160 * 60000).toISOString();
}

export function getDefaultGutTimingMeta(): GutTimingMeta {
  return { lastMealIso: getDefaultLastMealIso() };
}

export async function loadGutTimingMeta(): Promise<GutTimingMeta> {
  try {
    const raw = await AsyncStorage.getItem(GUT_TIMING_KEY);
    if (!raw) return { lastMealIso: getDefaultLastMealIso() };
    const parsed = JSON.parse(raw) as Partial<GutTimingMeta>;
    return {
      lastMealIso:
        typeof parsed.lastMealIso === 'string' && parsed.lastMealIso.length >= 10
          ? parsed.lastMealIso
          : getDefaultLastMealIso(),
    };
  } catch {
    return { lastMealIso: getDefaultLastMealIso() };
  }
}

export async function saveGutTimingMeta(meta: GutTimingMeta): Promise<void> {
  try {
    await AsyncStorage.setItem(GUT_TIMING_KEY, JSON.stringify(meta));
  } catch {
    // Non-fatal fallback
  }
}

export async function loadWeeklyMicrobiome(dateStr?: string): Promise<WeeklyMicrobiomeState> {
  const currentWeek = getIsoWeekKey(dateStr);
  try {
    const raw = await AsyncStorage.getItem(MICROBIOME_WEEK_KEY);
    if (!raw) {
      return { isoWeekKey: currentWeek, plantIds: [] };
    }
    const parsed = JSON.parse(raw) as Partial<WeeklyMicrobiomeState>;
    if (parsed.isoWeekKey !== currentWeek) {
      return { isoWeekKey: currentWeek, plantIds: [] };
    }
    return {
      isoWeekKey: currentWeek,
      plantIds: Array.isArray(parsed.plantIds) ? parsed.plantIds : [],
    };
  } catch {
    return { isoWeekKey: currentWeek, plantIds: [] };
  }
}

export async function saveWeeklyMicrobiome(state: WeeklyMicrobiomeState): Promise<void> {
  try {
    await AsyncStorage.setItem(MICROBIOME_WEEK_KEY, JSON.stringify(state));
  } catch {
    // Non-fatal fallback
  }
}

export async function loadDailyGutState(dateKey: string): Promise<DailyGutState> {
  try {
    const raw = await AsyncStorage.getItem(`${DAILY_GUT_PREFIX}${dateKey}`);
    if (!raw) return DEFAULT_DAILY_GUT_STATE;
    const parsed = JSON.parse(raw) as Partial<DailyGutState>;
    return {
      bitterGingerPreMeal: Boolean(parsed.bitterGingerPreMeal),
      slowChewDone: Boolean(parsed.slowChewDone),
      noSnackGapDone: Boolean(parsed.noSnackGapDone),
      elixirTaken: Boolean(parsed.elixirTaken),
      motility:
        parsed.motility === 'slow' ||
        parsed.motility === 'smooth' ||
        parsed.motility === 'sensitive'
          ? parsed.motility
          : null,
      symptomZone:
        parsed.symptomZone === 'upper_heavy' ||
        parsed.symptomZone === 'lower_bloat' ||
        parsed.symptomZone === 'acidity'
          ? parsed.symptomZone
          : 'calm',
      plantsLoggedToday: Array.isArray(parsed.plantsLoggedToday)
        ? parsed.plantsLoggedToday
        : [],
    };
  } catch {
    return DEFAULT_DAILY_GUT_STATE;
  }
}

export async function saveDailyGutState(
  dateKey: string,
  state: DailyGutState
): Promise<void> {
  try {
    await AsyncStorage.setItem(`${DAILY_GUT_PREFIX}${dateKey}`, JSON.stringify(state));
  } catch {
    // Non-fatal fallback
  }
}

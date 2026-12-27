import AsyncStorage from '@react-native-async-storage/async-storage';
import { getIsoWeekKey } from './gutCareStorage';

export type MetabolicEnergyLevel = 'sharp' | 'steady' | 'dipping' | 'drained';

export interface CaffeineIntakeItem {
  id: string;
  label: string;
  mg: number;
  loggedAtIso: string;
}

export interface DailyMetabolicState {
  zone2MinutesToday: number;
  vo2BurstsToday: number;
  fastedAmMove: boolean;
  nasalPaceLocked: boolean;
  postDinnerStroll: boolean;
  delayedAm90m: boolean;
  caffeineEntries: CaffeineIntakeItem[];
  neatBreakIds: string[];
  deskResetsCompleted: number;
  energyLevel: MetabolicEnergyLevel | null;
  anchorMorningSun: boolean;
  anchorElectrolytes: boolean;
  anchorMiddayLight: boolean;
  anchorScreenDim: boolean;
}

export interface WeeklyMetabolicZone2State {
  isoWeekKey: string;
  minutesByDate: Record<string, number>;
  vo2BurstsByDate: Record<string, number>;
}

const DAILY_METABOLIC_PREFIX = 'HEALTHFREAK_ROUTINE_METABOLIC_DAILY_V1_';
const WEEKLY_METABOLIC_KEY = 'HEALTHFREAK_METABOLIC_WEEKLY_ZONE2_V1';

export const WEEKLY_ZONE2_GOAL_MINUTES = 150;
export const DAILY_CAFFEINE_MAX_MG = 400;
export const CAFFEINE_HALF_LIFE_HOURS = 5;

export const DEFAULT_DAILY_METABOLIC_STATE: DailyMetabolicState = {
  zone2MinutesToday: 0,
  vo2BurstsToday: 0,
  fastedAmMove: false,
  nasalPaceLocked: false,
  postDinnerStroll: false,
  delayedAm90m: false,
  caffeineEntries: [],
  neatBreakIds: [],
  deskResetsCompleted: 0,
  energyLevel: null,
  anchorMorningSun: false,
  anchorElectrolytes: false,
  anchorMiddayLight: false,
  anchorScreenDim: false,
};

export function sumWeeklyMinutes(weekly: WeeklyMetabolicZone2State): number {
  return Object.values(weekly.minutesByDate).reduce(
    (acc, val) => acc + Math.max(0, Math.round(val || 0)),
    0
  );
}

export function sumWeeklyVo2Bursts(weekly: WeeklyMetabolicZone2State): number {
  return Object.values(weekly.vo2BurstsByDate).reduce(
    (acc, val) => acc + Math.max(0, Math.round(val || 0)),
    0
  );
}

export function computeTargetBedtimeDate(
  dateKey: string,
  bedtimeHour: number,
  bedtimeMinute: number
): Date {
  const parts = dateKey.split('-').map((n) => parseInt(n, 10));
  const base =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2], bedtimeHour, bedtimeMinute, 0, 0)
      : new Date();
  // Bedtime past midnight (e.g. 00:30 or 01:00) rolls into next calendar night
  if (bedtimeHour < 12) {
    base.setDate(base.getDate() + 1);
  }
  return base;
}

export function computeCaffeineRemainingAtTime(
  entries: CaffeineIntakeItem[],
  targetTimeMs: number
): number {
  let remaining = 0;
  for (const item of entries) {
    const tMs = Date.parse(item.loggedAtIso);
    if (!Number.isFinite(tMs)) continue;
    const elapsedHours = Math.max(0, (targetTimeMs - tMs) / 3600000);
    remaining += item.mg * Math.pow(0.5, elapsedHours / CAFFEINE_HALF_LIFE_HOURS);
  }
  return Math.round(remaining);
}

export function computeCaffeineCutoffLabel(
  bedtimeHour: number,
  bedtimeMinute: number
): string {
  // Recommended 9.5 hours before target sleep onset for clean adenosine architecture
  const totalMinutes = bedtimeHour * 60 + bedtimeMinute - 9 * 60 - 30;
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  const d = new Date();
  d.setHours(h24, mins, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export async function loadWeeklyMetabolicZone2(
  dateStr?: string
): Promise<WeeklyMetabolicZone2State> {
  const isoWeekKey = getIsoWeekKey(dateStr);
  try {
    const raw = await AsyncStorage.getItem(WEEKLY_METABOLIC_KEY);
    if (!raw) {
      return { isoWeekKey, minutesByDate: {}, vo2BurstsByDate: {} };
    }
    const parsed = JSON.parse(raw) as Partial<WeeklyMetabolicZone2State>;
    if (parsed.isoWeekKey !== isoWeekKey) {
      return { isoWeekKey, minutesByDate: {}, vo2BurstsByDate: {} };
    }
    return {
      isoWeekKey,
      minutesByDate:
        parsed.minutesByDate && typeof parsed.minutesByDate === 'object'
          ? parsed.minutesByDate
          : {},
      vo2BurstsByDate:
        parsed.vo2BurstsByDate && typeof parsed.vo2BurstsByDate === 'object'
          ? parsed.vo2BurstsByDate
          : {},
    };
  } catch {
    return { isoWeekKey, minutesByDate: {}, vo2BurstsByDate: {} };
  }
}

export async function saveWeeklyMetabolicZone2(
  state: WeeklyMetabolicZone2State
): Promise<void> {
  try {
    await AsyncStorage.setItem(WEEKLY_METABOLIC_KEY, JSON.stringify(state));
  } catch {
    // Non-fatal storage fallback
  }
}

export async function loadDailyMetabolicState(
  dateKey: string
): Promise<DailyMetabolicState> {
  try {
    const raw = await AsyncStorage.getItem(`${DAILY_METABOLIC_PREFIX}${dateKey}`);
    if (!raw) return DEFAULT_DAILY_METABOLIC_STATE;
    const parsed = JSON.parse(raw) as Partial<DailyMetabolicState>;
    return {
      zone2MinutesToday:
        typeof parsed.zone2MinutesToday === 'number'
          ? Math.max(0, Math.round(parsed.zone2MinutesToday))
          : 0,
      vo2BurstsToday:
        typeof parsed.vo2BurstsToday === 'number'
          ? Math.max(0, Math.round(parsed.vo2BurstsToday))
          : 0,
      fastedAmMove: Boolean(parsed.fastedAmMove),
      nasalPaceLocked: Boolean(parsed.nasalPaceLocked),
      postDinnerStroll: Boolean(parsed.postDinnerStroll),
      delayedAm90m: Boolean(parsed.delayedAm90m),
      caffeineEntries: Array.isArray(parsed.caffeineEntries)
        ? parsed.caffeineEntries.filter(
            (e): e is CaffeineIntakeItem =>
              Boolean(e && typeof e.mg === 'number' && typeof e.loggedAtIso === 'string')
          )
        : [],
      neatBreakIds: Array.isArray(parsed.neatBreakIds) ? parsed.neatBreakIds : [],
      deskResetsCompleted:
        typeof parsed.deskResetsCompleted === 'number'
          ? Math.max(0, Math.round(parsed.deskResetsCompleted))
          : 0,
      energyLevel:
        parsed.energyLevel === 'sharp' ||
        parsed.energyLevel === 'steady' ||
        parsed.energyLevel === 'dipping' ||
        parsed.energyLevel === 'drained'
          ? parsed.energyLevel
          : null,
      anchorMorningSun: Boolean(parsed.anchorMorningSun),
      anchorElectrolytes: Boolean(parsed.anchorElectrolytes),
      anchorMiddayLight: Boolean(parsed.anchorMiddayLight),
      anchorScreenDim: Boolean(parsed.anchorScreenDim),
    };
  } catch {
    return DEFAULT_DAILY_METABOLIC_STATE;
  }
}

export async function saveDailyMetabolicState(
  dateKey: string,
  state: DailyMetabolicState
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      `${DAILY_METABOLIC_PREFIX}${dateKey}`,
      JSON.stringify(state)
    );
  } catch {
    // Non-fatal storage fallback
  }
}

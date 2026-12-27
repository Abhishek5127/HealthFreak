import AsyncStorage from '@react-native-async-storage/async-storage';

export type PcosCyclePhaseKey = 'menstrual' | 'follicular' | 'ovulatory' | 'luteal';
export type PcosSymptomKey = 'cravings' | 'bloating' | 'chin_flare' | 'fatigue';

export interface DailyPcosState {
  glucoseFiber: boolean;
  glucoseWalk: boolean;
  glucoseProtein: boolean;
  inositolDone: boolean;
  spearmintCups: 0 | 1 | 2;
  seedsDone: boolean;
  magnesiumDone: boolean;
  cortisolBreathSessions: number;
  activeSymptoms: PcosSymptomKey[];
}

export interface PcosCycleMeta {
  cycleStartIso: string;
  typicalCycleDays: number;
}

const DAILY_PCOS_PREFIX = 'HEALTHFREAK_ROUTINE_PCOS_DAILY_V1_';
const CYCLE_META_KEY = 'HEALTHFREAK_PCOS_CYCLE_META_V1';

export const DEFAULT_DAILY_PCOS_STATE: DailyPcosState = {
  glucoseFiber: false,
  glucoseWalk: false,
  glucoseProtein: false,
  inositolDone: false,
  spearmintCups: 0,
  seedsDone: false,
  magnesiumDone: false,
  cortisolBreathSessions: 0,
  activeSymptoms: [],
};

function getDefaultCycleStartIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 16); // Sensible Day 17 midpoint default until user calibrates
  return d.toISOString().slice(0, 10);
}

export function getDefaultPcosCycleMeta(): PcosCycleMeta {
  return {
    cycleStartIso: getDefaultCycleStartIso(),
    typicalCycleDays: 34,
  };
}

export async function loadPcosCycleMeta(): Promise<PcosCycleMeta> {
  try {
    const raw = await AsyncStorage.getItem(CYCLE_META_KEY);
    if (!raw) {
      return getDefaultPcosCycleMeta();
    }
    const parsed = JSON.parse(raw) as Partial<PcosCycleMeta>;
    return {
      cycleStartIso:
        typeof parsed.cycleStartIso === 'string' && parsed.cycleStartIso.length >= 10
          ? parsed.cycleStartIso
          : getDefaultCycleStartIso(),
      typicalCycleDays:
        typeof parsed.typicalCycleDays === 'number' && parsed.typicalCycleDays >= 21
          ? Math.min(90, Math.round(parsed.typicalCycleDays))
          : 34,
    };
  } catch {
    return getDefaultPcosCycleMeta();
  }
}

export async function savePcosCycleMeta(meta: PcosCycleMeta): Promise<void> {
  try {
    await AsyncStorage.setItem(CYCLE_META_KEY, JSON.stringify(meta));
  } catch {
    // Non-fatal fallback
  }
}

export function computeCycleDayAndPhase(
  meta: PcosCycleMeta,
  todayIso: string
): { cycleDay: number; phase: PcosCyclePhaseKey } {
  const startMs = Date.parse(meta.cycleStartIso);
  const nowMs = Date.parse(todayIso) || Date.now();
  const diffDays = Number.isFinite(startMs)
    ? Math.max(0, Math.floor((nowMs - startMs) / 86400000))
    : 14;
  const cycleDay = diffDays + 1;

  if (cycleDay <= 5) return { cycleDay, phase: 'menstrual' };
  if (cycleDay <= Math.max(13, Math.round(meta.typicalCycleDays * 0.44))) {
    return { cycleDay, phase: 'follicular' };
  }
  if (cycleDay <= Math.max(17, Math.round(meta.typicalCycleDays * 0.56))) {
    return { cycleDay, phase: 'ovulatory' };
  }
  return { cycleDay, phase: 'luteal' };
}

export async function loadDailyPcosState(dateKey: string): Promise<DailyPcosState> {
  try {
    const raw = await AsyncStorage.getItem(`${DAILY_PCOS_PREFIX}${dateKey}`);
    if (!raw) return DEFAULT_DAILY_PCOS_STATE;
    const parsed = JSON.parse(raw) as Partial<DailyPcosState>;
    const cups = parsed.spearmintCups === 2 ? 2 : parsed.spearmintCups === 1 ? 1 : 0;
    return {
      glucoseFiber: Boolean(parsed.glucoseFiber),
      glucoseWalk: Boolean(parsed.glucoseWalk),
      glucoseProtein: Boolean(parsed.glucoseProtein),
      inositolDone: Boolean(parsed.inositolDone),
      spearmintCups: cups,
      seedsDone: Boolean(parsed.seedsDone),
      magnesiumDone: Boolean(parsed.magnesiumDone),
      cortisolBreathSessions:
        typeof parsed.cortisolBreathSessions === 'number'
          ? Math.max(0, parsed.cortisolBreathSessions)
          : 0,
      activeSymptoms: Array.isArray(parsed.activeSymptoms) ? parsed.activeSymptoms : [],
    };
  } catch {
    return DEFAULT_DAILY_PCOS_STATE;
  }
}

export async function saveDailyPcosState(
  dateKey: string,
  state: DailyPcosState
): Promise<void> {
  try {
    await AsyncStorage.setItem(`${DAILY_PCOS_PREFIX}${dateKey}`, JSON.stringify(state));
  } catch {
    // Non-fatal fallback
  }
}

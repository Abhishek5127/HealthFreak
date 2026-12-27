import AsyncStorage from '@react-native-async-storage/async-storage';

export type HairRitualMode = 'leave_in' | 'wash_day';
export type HairSheddingLevel = 'light' | 'normal' | 'heavy';

export interface DailyHairState {
  mode: HairRitualMode;
  doneMap: Record<string, boolean>;
  massageCompletedToday: boolean;
  sheddingLevel: HairSheddingLevel | null;
  dermaStampDoneThisWeek: boolean;
}

const HAIR_STATE_PREFIX = 'HEALTHFREAK_ROUTINE_HAIR_STATE_V1_';

export const DEFAULT_DAILY_HAIR_STATE: DailyHairState = {
  mode: 'leave_in',
  doneMap: {},
  massageCompletedToday: false,
  sheddingLevel: null,
  dermaStampDoneThisWeek: false,
};

export async function loadDailyHairState(dateKey: string): Promise<DailyHairState> {
  try {
    const raw = await AsyncStorage.getItem(`${HAIR_STATE_PREFIX}${dateKey}`);
    if (!raw) return DEFAULT_DAILY_HAIR_STATE;
    const parsed = JSON.parse(raw) as Partial<DailyHairState>;
    return {
      mode: parsed.mode === 'wash_day' ? 'wash_day' : 'leave_in',
      doneMap: parsed.doneMap && typeof parsed.doneMap === 'object' ? parsed.doneMap : {},
      massageCompletedToday: Boolean(parsed.massageCompletedToday),
      sheddingLevel:
        parsed.sheddingLevel === 'light' ||
        parsed.sheddingLevel === 'normal' ||
        parsed.sheddingLevel === 'heavy'
          ? parsed.sheddingLevel
          : null,
      dermaStampDoneThisWeek: Boolean(parsed.dermaStampDoneThisWeek),
    };
  } catch {
    return DEFAULT_DAILY_HAIR_STATE;
  }
}

export async function saveDailyHairState(
  dateKey: string,
  state: DailyHairState
): Promise<void> {
  try {
    await AsyncStorage.setItem(`${HAIR_STATE_PREFIX}${dateKey}`, JSON.stringify(state));
  } catch {
    // Non-fatal persistence fallback
  }
}

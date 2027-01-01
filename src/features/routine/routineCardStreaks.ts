import AsyncStorage from '@react-native-async-storage/async-storage';
import { ALL_ROUTINE_CARD_KINDS, RoutineCardKind } from './routineCatalog';

export interface CardStreakRecord {
  streak: number;
  bestStreak: number;
  lastCompletedDate: string | null;
  prevStreakBeforeToday?: number;
  prevLastDateBeforeToday?: string | null;
}

export type CardStreaksMap = Record<RoutineCardKind, CardStreakRecord>;

export interface RoutineCardGoalEvaluation {
  fulfilled: boolean;
  ruleText: string;
}

export interface RoutineCardStreakSignals {
  targetDateIso: string;
  todayIso: string;
  caloriesTotal: number;
  caloriesTarget: number;
  proteinTotal: number;
  proteinTarget: number;
  mealsCount: number;
  waterLoggedMl: number;
  waterTargetMl: number;
  workoutCompletionPct: number;
  isWorkoutDone: boolean;
  stepsCount: number;
  stepGoal: number;
  burnedKcal: number;
  sleepMinutesForDate: number;
  skincareDoneCount: number;
  skincareTotalCount: number;
  spfAppliedToday: boolean;
  hairDoneCount: number;
  hairMassageDone: boolean;
  hairRootDoneCount: number;
  pcosGlucoseHits: number;
  pcosEndocrineDone: boolean;
  pcosCortisolDone: boolean;
  pcosSymptomsTracked: boolean;
  gutDecoderDone: boolean;
  gutMmcDone: boolean;
  gutPlantsCount: number;
  metabolicZone2Done: boolean;
  metabolicCaffeineDone: boolean;
  metabolicNeatCount: number;
  metabolicCircadianCount: number;
  loggedWeightToday: number | null;
  bankedDeltaKcal: number;
  rebalancedDailyTargetKcal: number;
}

const STORAGE_KEY_PREFIX = 'HEALTHFREAK_ROUTINE_CARD_STREAKS_V1_';

export function shiftIsoDays(iso: string, delta: number): string {
  const parts = iso.split('-').map((n) => parseInt(n, 10));
  const d =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0))
      : new Date();
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function createEmptyCardStreaksMap(): CardStreaksMap {
  const map = {} as CardStreaksMap;
  for (const kind of ALL_ROUTINE_CARD_KINDS) {
    map[kind] = {
      streak: 0,
      bestStreak: 0,
      lastCompletedDate: null,
    };
  }
  return map;
}

export function normalizeCardStreaksMap(raw: any): CardStreaksMap {
  const base = createEmptyCardStreaksMap();
  if (!raw || typeof raw !== 'object') return base;
  for (const kind of ALL_ROUTINE_CARD_KINDS) {
    const item = raw[kind];
    if (item && typeof item === 'object') {
      base[kind] = {
        streak: Math.max(0, Math.round(Number(item.streak || 0))),
        bestStreak: Math.max(0, Math.round(Number(item.bestStreak || item.streak || 0))),
        lastCompletedDate:
          typeof item.lastCompletedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.lastCompletedDate)
            ? item.lastCompletedDate
            : null,
        prevStreakBeforeToday:
          typeof item.prevStreakBeforeToday === 'number' ? item.prevStreakBeforeToday : undefined,
        prevLastDateBeforeToday:
          typeof item.prevLastDateBeforeToday === 'string' ? item.prevLastDateBeforeToday : undefined,
      };
    }
  }
  return base;
}

export async function loadCardStreaksMap(userId?: string): Promise<CardStreaksMap> {
  try {
    const raw = await AsyncStorage.getItem(`${STORAGE_KEY_PREFIX}${userId || 'guest'}`);
    if (!raw) return createEmptyCardStreaksMap();
    return normalizeCardStreaksMap(JSON.parse(raw));
  } catch {
    return createEmptyCardStreaksMap();
  }
}

export async function saveCardStreaksMap(
  userId: string | undefined,
  map: CardStreaksMap
): Promise<void> {
  try {
    await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX}${userId || 'guest'}`, JSON.stringify(map));
  } catch {}
}

/**
 * Returns the active streak count taking consecutive-day continuity into account.
 */
export function getDisplayedCardStreak(record: CardStreakRecord | undefined, todayIso: string): number {
  if (!record || !record.lastCompletedDate || record.streak <= 0) return 0;
  const yesterdayIso = shiftIsoDays(todayIso, -1);
  if (record.lastCompletedDate >= yesterdayIso) {
    return record.streak;
  }
  return 0;
}

export function evaluateRoutineCardGoals(
  s: RoutineCardStreakSignals
): Record<RoutineCardKind, RoutineCardGoalEvaluation> {
  const calTarget = Math.max(1, s.caloriesTarget || 2100);
  const protTarget = Math.max(1, s.proteinTarget || 90);
  const inCalorieWindow =
    s.caloriesTotal >= calTarget * 0.78 && s.caloriesTotal <= calTarget * 1.15;
  const hitProtein = s.proteinTotal >= protTarget * 0.8;

  return {
    food: {
      fulfilled: s.mealsCount > 0 && (hitProtein || inCalorieWindow),
      ruleText: 'Hit >=80% protein or stay in 78-115% calorie zone',
    },
    water: {
      fulfilled: s.waterLoggedMl >= Math.max(500, s.waterTargetMl) * 0.85,
      ruleText: 'Reach >=85% of your daily water goal',
    },
    workout: {
      fulfilled: s.isWorkoutDone || s.workoutCompletionPct >= 80,
      ruleText: 'Complete >=80% of daily workout exercises',
    },
    activity: {
      fulfilled: s.stepsCount >= Math.max(2000, s.stepGoal) * 0.8 || s.burnedKcal >= 220,
      ruleText: 'Hit >=80% step target or burn 220+ kcal',
    },
    sleep: {
      fulfilled: s.sleepMinutesForDate >= 390,
      ruleText: 'Log 6.5h+ sleep recovery',
    },
    skincare_1: {
      fulfilled: s.skincareTotalCount > 0 && s.skincareDoneCount >= Math.max(2, Math.ceil(s.skincareTotalCount * 0.6)),
      ruleText: 'Finish core AM/PM skincare steps',
    },
    skincare_2: {
      fulfilled: s.spfAppliedToday,
      ruleText: 'Log sunscreen application for the day',
    },
    skincare_3: {
      fulfilled: s.skincareTotalCount > 0 && s.skincareDoneCount >= s.skincareTotalCount,
      ruleText: 'Complete full barrier ledger checklist',
    },
    hair_1: {
      fulfilled: s.hairDoneCount >= 2,
      ruleText: 'Check off >=2 follicle protocol actions',
    },
    hair_2: {
      fulfilled: s.hairMassageDone,
      ruleText: 'Finish 4-min scalp circulation massage',
    },
    hair_3: {
      fulfilled: s.hairRootDoneCount >= 2,
      ruleText: 'Complete >=2 root strength habits',
    },
    pcos_1: {
      fulfilled: s.pcosGlucoseHits >= 2,
      ruleText: 'Hit >=2 glucose-flattening rituals',
    },
    pcos_2: {
      fulfilled: s.pcosEndocrineDone,
      ruleText: 'Log inositol, spearmint, or seed cycling',
    },
    pcos_3: {
      fulfilled: s.pcosCortisolDone,
      ruleText: 'Complete breath reset or magnesium protocol',
    },
    pcos_4: {
      fulfilled: s.pcosSymptomsTracked || s.pcosEndocrineDone,
      ruleText: 'Track cycle phase or hormonal notes',
    },
    gut_1: {
      fulfilled: s.gutDecoderDone,
      ruleText: 'Complete pre-meal bitter, chew, or elixir step',
    },
    gut_2: {
      fulfilled: s.gutMmcDone,
      ruleText: 'Log 3-4h meal gap or motility status',
    },
    gut_3: {
      fulfilled: s.gutPlantsCount >= 2,
      ruleText: 'Log >=2 microbiome diversity plants',
    },
    metabolic_1: {
      fulfilled: s.metabolicZone2Done,
      ruleText: 'Log 20m+ Zone 2 cardio or fasted AM move',
    },
    metabolic_2: {
      fulfilled: s.metabolicCaffeineDone,
      ruleText: 'Follow 90m cortisol coffee rule / log intake',
    },
    metabolic_3: {
      fulfilled: s.metabolicNeatCount >= 2,
      ruleText: 'Complete >=2 NEAT movement breaks',
    },
    metabolic_4: {
      fulfilled: s.metabolicCircadianCount >= 2,
      ruleText: 'Hit >=2 circadian sunlight & energy anchors',
    },
    weight_1: {
      fulfilled: s.loggedWeightToday !== null && s.loggedWeightToday > 0,
      ruleText: 'Log today body weight reading',
    },
    weight_2: {
      fulfilled:
        s.mealsCount > 0 &&
        (s.bankedDeltaKcal >= 0 ||
          s.caloriesTotal <= Math.max(1200, s.rebalancedDailyTargetKcal) * 1.08),
      ruleText: 'Stay within weekly rebalanced calorie bank',
    },
  };
}

/**
 * Advances or cleanly reconciles per-card streak counts for `dateIso` (only mutating for `todayIso`).
 */
export function reconcileCardStreaksMap(
  currentMap: CardStreaksMap,
  evaluations: Record<RoutineCardKind, RoutineCardGoalEvaluation>,
  dateIso: string,
  todayIso: string
): { nextMap: CardStreaksMap; changed: boolean } {
  if (dateIso !== todayIso) {
    return { nextMap: currentMap, changed: false };
  }

  const yesterdayIso = shiftIsoDays(todayIso, -1);
  let changed = false;
  const nextMap = { ...currentMap };

  for (const kind of ALL_ROUTINE_CARD_KINDS) {
    const fulfilled = Boolean(evaluations[kind]?.fulfilled);
    const prev = currentMap[kind] || {
      streak: 0,
      bestStreak: 0,
      lastCompletedDate: null,
    };

    if (fulfilled) {
      if (prev.lastCompletedDate !== todayIso) {
        const hadConsecutive = prev.lastCompletedDate === yesterdayIso;
        const basePrev = prev.lastCompletedDate && prev.lastCompletedDate >= yesterdayIso ? prev.streak : 0;
        const newStreak = hadConsecutive ? basePrev + 1 : 1;
        nextMap[kind] = {
          streak: newStreak,
          bestStreak: Math.max(prev.bestStreak || 0, newStreak),
          lastCompletedDate: todayIso,
          prevStreakBeforeToday: prev.streak,
          prevLastDateBeforeToday: prev.lastCompletedDate,
        };
        changed = true;
      }
    } else if (prev.lastCompletedDate === todayIso) {
      // User toggled off a goal completed earlier today -> undo cleanly without inflating
      const restoredStreak = Math.max(0, Number(prev.prevStreakBeforeToday ?? 0));
      nextMap[kind] = {
        streak: restoredStreak,
        bestStreak: prev.bestStreak || restoredStreak,
        lastCompletedDate: prev.prevLastDateBeforeToday ?? null,
      };
      changed = true;
    }
  }

  return { nextMap, changed };
}

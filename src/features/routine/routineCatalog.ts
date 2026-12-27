import AsyncStorage from '@react-native-async-storage/async-storage';
import { WellnessGoal } from '../../types';

export type RoutineCardKind =
  | 'food'
  | 'water'
  | 'workout'
  | 'activity'
  | 'sleep'
  | 'skincare_1'
  | 'skincare_2'
  | 'skincare_3'
  | 'hair_1'
  | 'hair_2'
  | 'hair_3'
  | 'pcos_1'
  | 'pcos_2'
  | 'pcos_3'
  | 'pcos_4'
  | 'gut_1'
  | 'gut_2'
  | 'gut_3'
  | 'metabolic_1'
  | 'metabolic_2'
  | 'metabolic_3'
  | 'metabolic_4'
  | 'weight_1'
  | 'weight_2';

export type RoutineCatalogCategory =
  | 'essentials'
  | 'weight'
  | 'metabolic'
  | 'gut'
  | 'pcos'
  | 'skincare'
  | 'hair';

export interface RoutineCardCatalogItem {
  kind: RoutineCardKind;
  title: string;
  subtitle: string;
  category: RoutineCatalogCategory;
  categoryLabel: string;
  previewBg: string;
  previewBorder?: string;
  previewAccent: string;
  previewIsLight: boolean;
}

export const ROUTINE_CATEGORY_ORDER: {
  key: RoutineCatalogCategory;
  label: string;
}[] = [
  { key: 'essentials', label: 'Daily Essentials' },
  { key: 'weight', label: 'Weight Gain & Loss' },
  { key: 'metabolic', label: 'Metabolic & Energy' },
  { key: 'gut', label: 'Gut & Digestion' },
  { key: 'pcos', label: 'PCOS & Hormones' },
  { key: 'skincare', label: 'Skin Care & Acne' },
  { key: 'hair', label: 'Hair & Scalp' },
];

export const ROUTINE_CARD_CATALOG: RoutineCardCatalogItem[] = [
  {
    kind: 'food',
    title: 'Food & Macros',
    subtitle: 'Calories, protein & 1-tap meal suggestions',
    category: 'essentials',
    categoryLabel: 'Essentials',
    previewBg: '#FFFFFF',
    previewBorder: '#FF5E1A',
    previewAccent: '#FF5E1A',
    previewIsLight: true,
  },
  {
    kind: 'water',
    title: 'Hydration Dial',
    subtitle: 'Daily water intake & analog reminder timer',
    category: 'essentials',
    categoryLabel: 'Essentials',
    previewBg: '#091B2C',
    previewAccent: '#38BDF8',
    previewIsLight: false,
  },
  {
    kind: 'workout',
    title: 'Workout Plan',
    subtitle: '3D exercise guidance & daily session progress',
    category: 'essentials',
    categoryLabel: 'Essentials',
    previewBg: '#111714',
    previewAccent: '#86EFAC',
    previewIsLight: false,
  },
  {
    kind: 'activity',
    title: 'Activity & Burn',
    subtitle: 'Live step count & total active kcal burn',
    category: 'essentials',
    categoryLabel: 'Essentials',
    previewBg: '#17171A',
    previewAccent: '#FF6B35',
    previewIsLight: false,
  },
  {
    kind: 'sleep',
    title: 'Sleep Tracker',
    subtitle: 'Overnight duration, 7-night bars & sleep log',
    category: 'essentials',
    categoryLabel: 'Essentials',
    previewBg: '#070908',
    previewAccent: '#9BE0B0',
    previewIsLight: false,
  },
  {
    kind: 'weight_1',
    title: 'Weight Tracker',
    subtitle: 'Smooth 10-day weight graph & daily weigh-in',
    category: 'weight',
    categoryLabel: 'Weight',
    previewBg: '#111318',
    previewAccent: '#4ADE80',
    previewIsLight: false,
  },
  {
    kind: 'weight_2',
    title: 'Calorie Bank',
    subtitle: 'Weekly Mon–Sun surplus/deficit rebalancer',
    category: 'weight',
    categoryLabel: 'Weight',
    previewBg: '#EFF2EC',
    previewBorder: '#D5DCCE',
    previewAccent: '#15803D',
    previewIsLight: true,
  },
  {
    kind: 'metabolic_1',
    title: 'Mito Engine',
    subtitle: 'Weekly Zone-2 minutes, VO2 bursts & fat fuel',
    category: 'metabolic',
    categoryLabel: 'Metabolic',
    previewBg: '#120F0A',
    previewAccent: '#FBBF24',
    previewIsLight: false,
  },
  {
    kind: 'metabolic_2',
    title: 'Caffeine Clock',
    subtitle: '5h half-life bedtime curve & 90m AM delay',
    category: 'metabolic',
    categoryLabel: 'Metabolic',
    previewBg: '#F2ECE1',
    previewBorder: '#DCD2C1',
    previewAccent: '#92400E',
    previewIsLight: true,
  },
  {
    kind: 'metabolic_3',
    title: 'NEAT Spark',
    subtitle: 'Anti-slump movement breaks & 90s desk reset',
    category: 'metabolic',
    categoryLabel: 'Metabolic',
    previewBg: '#0A111D',
    previewAccent: '#38BDF8',
    previewIsLight: false,
  },
  {
    kind: 'metabolic_4',
    title: 'Energy Tide',
    subtitle: 'Circadian light anchors & crash rescue plan',
    category: 'metabolic',
    categoryLabel: 'Metabolic',
    previewBg: '#1B0E09',
    previewAccent: '#FB923C',
    previewIsLight: false,
  },
  {
    kind: 'gut_1',
    title: 'MMC Sweeper',
    subtitle: 'Between-meal motility wave clock & digestion gaps',
    category: 'gut',
    categoryLabel: 'Gut',
    previewBg: '#061A1D',
    previewAccent: '#5EEAD4',
    previewIsLight: false,
  },
  {
    kind: 'gut_2',
    title: 'Microbiome 30',
    subtitle: 'Weekly 30 unique plants & ferments counter',
    category: 'gut',
    categoryLabel: 'Gut',
    previewBg: '#161B11',
    previewAccent: '#BEF264',
    previewIsLight: false,
  },
  {
    kind: 'gut_3',
    title: 'Digestive Decoder',
    subtitle: 'Bloat, transit speed & soothing elixir cue',
    category: 'gut',
    categoryLabel: 'Gut',
    previewBg: '#E7DDD1',
    previewBorder: '#D4C7B8',
    previewAccent: '#C2410C',
    previewIsLight: true,
  },
  {
    kind: 'pcos_1',
    title: 'Glucose Wave',
    subtitle: 'Insulin spike flattener & meal buffer checks',
    category: 'pcos',
    categoryLabel: 'PCOS',
    previewBg: '#120C14',
    previewAccent: '#E2D4EA',
    previewIsLight: false,
  },
  {
    kind: 'pcos_2',
    title: 'Cycle Compass',
    subtitle: 'Cycle phase training guide & seed cycling',
    category: 'pcos',
    categoryLabel: 'PCOS',
    previewBg: '#241014',
    previewAccent: '#FCA5A5',
    previewIsLight: false,
  },
  {
    kind: 'pcos_3',
    title: 'Cortisol Reset',
    subtitle: 'Coherent breathing orb & flare symptom cues',
    category: 'pcos',
    categoryLabel: 'PCOS',
    previewBg: '#0B1712',
    previewAccent: '#6EE7B7',
    previewIsLight: false,
  },
  {
    kind: 'pcos_4',
    title: 'Hormone Stack',
    subtitle: 'Inositol, spearmint tea & magnesium matrix',
    category: 'pcos',
    categoryLabel: 'PCOS',
    previewBg: '#EFE9DF',
    previewBorder: '#D6CCBE',
    previewAccent: '#1A1715',
    previewIsLight: true,
  },
  {
    kind: 'skincare_1',
    title: 'Skin Care AM/PM',
    subtitle: 'Step-by-step personalized cleanser & active flow',
    category: 'skincare',
    categoryLabel: 'Skincare',
    previewBg: '#18181B',
    previewAccent: '#F4F4F5',
    previewIsLight: false,
  },
  {
    kind: 'skincare_2',
    title: 'Sun & Shield',
    subtitle: 'Interactive SPF reapply timer arc',
    category: 'skincare',
    categoryLabel: 'Skincare',
    previewBg: '#120C06',
    previewAccent: '#F59E0B',
    previewIsLight: false,
  },
  {
    kind: 'skincare_3',
    title: 'Skin Barrier',
    subtitle: 'Porcelain AM/PM step completion checklist',
    category: 'skincare',
    categoryLabel: 'Skincare',
    previewBg: '#F5F1E8',
    previewBorder: '#DFD8C8',
    previewAccent: '#141210',
    previewIsLight: true,
  },
  {
    kind: 'hair_1',
    title: 'Scalp Care',
    subtitle: 'Wash day & peptide leave-in follicle routine',
    category: 'hair',
    categoryLabel: 'Hair',
    previewBg: '#16120E',
    previewAccent: '#E7C88B',
    previewIsLight: false,
  },
  {
    kind: 'hair_2',
    title: 'Follicle Flow',
    subtitle: '4-minute guided scalp circulation & stamp timer',
    category: 'hair',
    categoryLabel: 'Hair',
    previewBg: '#0E0B08',
    previewAccent: '#E7C88B',
    previewIsLight: false,
  },
  {
    kind: 'hair_3',
    title: 'Root Strength',
    subtitle: 'Ferritin, heat guard & daily shedding log',
    category: 'hair',
    categoryLabel: 'Hair',
    previewBg: '#EFECE6',
    previewBorder: '#DDD5C7',
    previewAccent: '#1A1614',
    previewIsLight: true,
  },
];

export const ALL_ROUTINE_CARD_KINDS: RoutineCardKind[] = ROUTINE_CARD_CATALOG.map(
  (c) => c.kind
);

const ALL_KINDS_SET = new Set<RoutineCardKind>(ALL_ROUTINE_CARD_KINDS);

export const ROUTINE_CATALOG_BY_KIND: Record<
  RoutineCardKind,
  RoutineCardCatalogItem
> = ROUTINE_CARD_CATALOG.reduce((acc, item) => {
  acc[item.kind] = item;
  return acc;
}, {} as Record<RoutineCardKind, RoutineCardCatalogItem>);

export function getDefaultRoutineCardsForGoal(
  goal?: WellnessGoal
): RoutineCardKind[] {
  const core: RoutineCardKind[] = ['food', 'water', 'workout', 'activity', 'sleep'];

  switch (goal) {
    case 'weight_gain':
    case 'weight_loss':
    case 'weight_management':
      return [...core, 'weight_1', 'weight_2'];
    case 'metabolic_fitness':
    case 'energy_vitality':
      return [...core, 'metabolic_1', 'metabolic_2', 'metabolic_3', 'metabolic_4'];
    case 'acne_control':
    case 'skincare_glow':
      return [...core, 'skincare_1', 'skincare_2', 'skincare_3', 'gut_1'];
    case 'hair_health':
      return [...core, 'hair_1', 'hair_2', 'hair_3'];
    case 'pcos_pcod':
    case 'thyroid_health':
      return [...core, 'pcos_1', 'pcos_2', 'pcos_3', 'pcos_4'];
    default:
      return [...core, 'weight_1', 'metabolic_1', 'metabolic_4'];
  }
}

export interface PersistedRoutineLayout {
  customized: boolean;
  goalAtInit?: WellnessGoal;
  activeKinds: RoutineCardKind[];
}

const ROUTINE_LAYOUT_KEY_PREFIX = 'HEALTHFREAK_ROUTINE_LAYOUT_V2_';

export async function loadPersistedRoutineLayout(
  userId: string | undefined,
  currentGoal: WellnessGoal | undefined
): Promise<PersistedRoutineLayout> {
  const storageKey = `${ROUTINE_LAYOUT_KEY_PREFIX}${userId || 'guest'}`;
  const fallback: PersistedRoutineLayout = {
    customized: false,
    goalAtInit: currentGoal,
    activeKinds: getDefaultRoutineCardsForGoal(currentGoal),
  };

  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedRoutineLayout>;
    const validKinds = Array.isArray(parsed.activeKinds)
      ? parsed.activeKinds.filter(
          (k): k is RoutineCardKind =>
            typeof k === 'string' && ALL_KINDS_SET.has(k as RoutineCardKind)
        )
      : [];

    // Dedupe cleanly while preserving custom order
    const seen = new Set<RoutineCardKind>();
    const uniqueKinds = validKinds.filter((k) => {
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    if (parsed.customized) {
      return {
        customized: true,
        goalAtInit: parsed.goalAtInit,
        activeKinds: uniqueKinds,
      };
    }

    // Not yet customized by user: keep aligned with current primary goal
    if (parsed.goalAtInit && currentGoal && parsed.goalAtInit !== currentGoal) {
      return fallback;
    }

    return {
      customized: false,
      goalAtInit: currentGoal || parsed.goalAtInit,
      activeKinds:
        uniqueKinds.length > 0
          ? uniqueKinds
          : getDefaultRoutineCardsForGoal(currentGoal),
    };
  } catch {
    return fallback;
  }
}

export async function savePersistedRoutineLayout(
  userId: string | undefined,
  layout: PersistedRoutineLayout
): Promise<void> {
  const storageKey = `${ROUTINE_LAYOUT_KEY_PREFIX}${userId || 'guest'}`;
  try {
    await AsyncStorage.setItem(storageKey, JSON.stringify(layout));
  } catch {
    // Non-fatal fallback
  }
}

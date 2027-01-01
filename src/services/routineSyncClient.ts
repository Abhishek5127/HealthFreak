import { fetchWithAuth } from './apiClient';
import { getBackendBaseUrl } from './aiChatService';

export interface RoutineDailyPlanDTO {
  local_date: string;
  meal_slots: Record<string, any>;
  recommended_meals: any[];
  workout_override: any | null;
  source?: string;
  generation_reason?: string | null;
  updated_at?: string;
}

export interface RoutineCardStateDTO {
  user_id?: string;
  layout_config: Record<string, any>;
  pcos_cycle_meta: Record<string, any>;
  microbiome_swaps: Record<string, any>;
  daily_cards_by_date: Record<string, any>;
  calorie_bank_adj: Record<string, number>;
  water_reminder_config: Record<string, any>;
  spf_timer_config: Record<string, any>;
  updated_at?: string;
}

export interface RoutineSyncStateBundle {
  todayIso: string;
  dailyPlans: Record<string, RoutineDailyPlanDTO>;
  cardState: RoutineCardStateDTO;
  weightLogs: Record<string, number>;
  caffeineByDate: Record<string, { id: string; label: string; mg: number; calories?: number; loggedAtIso: string }[]>;
  stepsByDate: Record<string, { steps: number; caloriesBurned: number; activeMinutes: number }>;
  mealsByDate: Record<string, any[]>;
  completedWorkoutsByDate?: Record<string, any[]>;
  profile?: {
    diet_type?: string | null;
    skin_type?: string | null;
    goal?: string | null;
    weight_kg?: number | null;
    allergies?: string[];
    intolerances?: string[];
  };
}

export interface RoutineOptimisticPatch {
  todayIso?: string;
  dailyPlans?: Record<string, RoutineDailyPlanDTO>;
  weightLogs?: Record<string, number>;
  stepsByDate?: Record<string, { steps: number; caloriesBurned: number; activeMinutes: number }>;
  caffeineByDate?: Record<string, { id: string; label: string; mg: number; calories?: number; loggedAtIso: string }[]>;
  profile?: {
    diet_type?: string | null;
    skin_type?: string | null;
    goal?: string | null;
    weight_kg?: number | null;
    allergies?: string[];
    intolerances?: string[];
  };
  cardStatePatch?: {
    microbiomeSwaps?: Record<string, any>;
    pcosCycleMeta?: Record<string, any>;
    cardStreaks?: Record<string, any>;
  };
}

let cachedBundle: RoutineSyncStateBundle | null = null;
const listeners = new Set<(bundle: RoutineSyncStateBundle) => void>();

export function subscribeRoutineSyncUpdates(
  fn: (bundle: RoutineSyncStateBundle) => void
): () => void {
  listeners.add(fn);
  if (cachedBundle) {
    try {
      fn(cachedBundle);
    } catch {}
  }
  return () => {
    listeners.delete(fn);
  };
}

export function getCachedRoutineSyncBundle(): RoutineSyncStateBundle | null {
  return cachedBundle;
}

function notifyListeners(bundle: RoutineSyncStateBundle): void {
  cachedBundle = bundle;
  for (const fn of listeners) {
    try {
      fn(bundle);
    } catch {}
  }
}

export const routineSyncClient = {
  applyOptimisticRoutinePatch(patch: RoutineOptimisticPatch | undefined | null): void {
    if (!patch) return;
    const base: RoutineSyncStateBundle = cachedBundle || {
      todayIso: patch.todayIso || new Date().toISOString().slice(0, 10),
      dailyPlans: {},
      cardState: {
        layout_config: {},
        pcos_cycle_meta: {},
        microbiome_swaps: {},
        daily_cards_by_date: {},
        calorie_bank_adj: {},
        water_reminder_config: {},
        spf_timer_config: {},
      },
      weightLogs: {},
      caffeineByDate: {},
      stepsByDate: {},
      mealsByDate: {},
      completedWorkoutsByDate: {},
    };

    const nextCardState: RoutineCardStateDTO = {
      ...base.cardState,
      ...(patch.cardStatePatch?.microbiomeSwaps
        ? {
            microbiome_swaps: {
              ...(base.cardState?.microbiome_swaps || {}),
              ...patch.cardStatePatch.microbiomeSwaps,
            },
          }
        : {}),
      ...(patch.cardStatePatch?.pcosCycleMeta
        ? {
            pcos_cycle_meta: {
              ...(base.cardState?.pcos_cycle_meta || {}),
              ...patch.cardStatePatch.pcosCycleMeta,
            },
          }
        : {}),
      ...(patch.cardStatePatch?.cardStreaks
        ? {
            layout_config: {
              ...(base.cardState?.layout_config || {}),
              card_streaks: {
                ...(base.cardState?.layout_config?.card_streaks || {}),
                ...patch.cardStatePatch.cardStreaks,
              },
            },
          }
        : {}),
    };

    const next: RoutineSyncStateBundle = {
      ...base,
      todayIso: patch.todayIso || base.todayIso,
      dailyPlans: patch.dailyPlans
        ? { ...base.dailyPlans, ...patch.dailyPlans }
        : base.dailyPlans,
      weightLogs: patch.weightLogs
        ? { ...(base.weightLogs || {}), ...patch.weightLogs }
        : base.weightLogs,
      stepsByDate: patch.stepsByDate
        ? { ...base.stepsByDate, ...patch.stepsByDate }
        : base.stepsByDate,
      caffeineByDate: patch.caffeineByDate
        ? { ...base.caffeineByDate, ...patch.caffeineByDate }
        : base.caffeineByDate,
      profile: patch.profile ? { ...(base.profile || {}), ...patch.profile } : base.profile,
      cardState: nextCardState,
    };
    notifyListeners(next);
  },

  async fetchRoutineSyncState(todayIso?: string): Promise<RoutineSyncStateBundle | null> {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
      const qs = new URLSearchParams();
      if (todayIso) qs.set('today', todayIso);
      qs.set('timezone', tz);

      const res = await fetchWithAuth(`${getBackendBaseUrl()}/api/routine/state?${qs.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const json = await res.json();
      if (!json?.success) return null;

      const bundle: RoutineSyncStateBundle = {
        todayIso: json.todayIso || todayIso || new Date().toISOString().slice(0, 10),
        dailyPlans: json.dailyPlans || {},
        cardState: json.cardState || {
          layout_config: {},
          pcos_cycle_meta: {},
          microbiome_swaps: {},
          daily_cards_by_date: {},
          calorie_bank_adj: {},
          water_reminder_config: {},
          spf_timer_config: {},
        },
        weightLogs: json.weightLogs || {},
        caffeineByDate: json.caffeineByDate || {},
        stepsByDate: json.stepsByDate || {},
        mealsByDate: json.mealsByDate || {},
        completedWorkoutsByDate: json.completedWorkoutsByDate || {},
        ...(json.profile ? { profile: json.profile } : {}),
      };
      notifyListeners(bundle);
      return bundle;
    } catch {
      return null;
    }
  },

  async patchCardState(patch: Partial<{
    layoutConfig: Record<string, any>;
    pcosCycleMeta: Record<string, any>;
    microbiomeSwaps: Record<string, any>;
    dailyCardsByDate: Record<string, any>;
    calorieBankAdj: Record<string, number>;
    waterReminderConfig: Record<string, any>;
    spfTimerConfig: Record<string, any>;
  }>): Promise<void> {
    if (cachedBundle?.cardState) {
      const nextCardState = {
        ...cachedBundle.cardState,
        ...(patch.layoutConfig !== undefined ? { layout_config: patch.layoutConfig } : {}),
        ...(patch.pcosCycleMeta !== undefined ? { pcos_cycle_meta: patch.pcosCycleMeta } : {}),
        ...(patch.microbiomeSwaps !== undefined ? { microbiome_swaps: patch.microbiomeSwaps } : {}),
        ...(patch.dailyCardsByDate !== undefined ? { daily_cards_by_date: patch.dailyCardsByDate } : {}),
        ...(patch.calorieBankAdj !== undefined ? { calorie_bank_adj: patch.calorieBankAdj } : {}),
        ...(patch.waterReminderConfig !== undefined ? { water_reminder_config: patch.waterReminderConfig } : {}),
        ...(patch.spfTimerConfig !== undefined ? { spf_timer_config: patch.spfTimerConfig } : {}),
      };
      notifyListeners({ ...cachedBundle, cardState: nextCardState });
    }
    try {
      const res = await fetchWithAuth(`${getBackendBaseUrl()}/api/routine/card-state`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.cardState && cachedBundle) {
          notifyListeners({ ...cachedBundle, cardState: json.cardState });
        }
      }
    } catch {}
  },

  async postWeight(weightKg: number, localDate: string): Promise<void> {
    try {
      await fetchWithAuth(`${getBackendBaseUrl()}/api/routine/weight`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weightKg, localDate }),
      });
    } catch {}
  },

  async postCaffeine(payload: {
    localDate: string;
    label: string;
    mg: number;
    calories?: number;
    loggedAtIso?: string;
  }): Promise<void> {
    try {
      await fetchWithAuth(`${getBackendBaseUrl()}/api/routine/caffeine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {}
  },
};

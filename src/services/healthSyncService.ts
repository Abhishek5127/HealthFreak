import { Platform } from 'react-native';
import { getBackendBaseUrl } from './aiChatService';
import { fetchWithAuth } from './apiClient';
import { StepPersistenceService } from '../features/activity/services/stepPersistenceService';
import { expoSecureStoreAdapter } from './auth/secureStorageAdapter';
import { getWaterWidgetState } from '../widgets/widgetStorage';
import { syncService } from '../sync/syncService';

function getLocalDateStr(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface DailyHealthSyncData {
  local_date: string;
  steps: number;
  step_goal?: number;
  calories_in?: number;
  calorie_target?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  fiber_g?: number;
  water_ml?: number;
  workouts_done?: number;
  plan_day_completed?: boolean;
  source?: string;
}

export class HealthSyncService {
  private static lastSyncTimestamp = 0;

  /**
   * Syncs daily snapshot to server idempotently.
   */
  public static async syncDailySnapshot(
    userId: string = '',
    data?: Partial<DailyHealthSyncData>
  ): Promise<boolean> {
    const now = Date.now();
    // Debounce to at most once every 10 seconds unless forced
    if (now - this.lastSyncTimestamp < 10000 && !data) {
      return true;
    }
    this.lastSyncTimestamp = now;

    try {
      const todayStr = getLocalDateStr();
      const baseUrl = getBackendBaseUrl();
      const isLocalhostOnNative =
        Platform.OS !== 'web' && (baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1'));

      if (isLocalhostOnNative) {
        return false;
      }

      // First flush any queued sync events (steps, water deltas, sleep, mood)
      await syncService.flush().catch(() => {});

      // Read local cached metrics if not provided
      let steps = data?.steps ?? 0;
      let stepGoal = data?.step_goal ?? 10000;
      let waterMl = data?.water_ml ?? 0;

      if (!data) {
        try {
          const [session, goal, dailySummary] = await Promise.all([
            StepPersistenceService.getOrCreateTodaySession(),
            StepPersistenceService.getStepGoal(),
            StepPersistenceService.getDailySummary(todayStr),
          ]);
          const sessionSteps = (session?.accumulatedSteps || 0) + (session?.sessionSteps || 0);
          steps =
            Platform.OS === 'android' && sessionSteps > 0
              ? sessionSteps
              : Math.max(sessionSteps, dailySummary?.steps || 0);
          stepGoal = goal || dailySummary?.stepGoal || 10000;
        } catch {}

        try {
          const immWater = syncService.getImmediateState().water_ml;
          const rawWater = await expoSecureStoreAdapter.getItem('HEALTHFREAK_WATER_LOGGED');
          const storageWater = rawWater ? parseInt(rawWater, 10) || 0 : 0;
          const widgetWater = await getWaterWidgetState();
          if (syncService.getImmediateState().water_reset) {
            waterMl = 0;
          } else if (typeof immWater === 'number') {
            waterMl = immWater;
          } else if (storageWater > 0) {
            waterMl = storageWater;
          } else if (typeof widgetWater.waterLoggedMl === 'number' && widgetWater.waterLoggedMl > 0) {
            waterMl = widgetWater.waterLoggedMl;
          }
        } catch {}

        const imm = syncService.getImmediateState();
        if (typeof imm.steps === 'number') {
          steps = Platform.OS === 'android' && imm.steps > 0 ? imm.steps : Math.max(steps, imm.steps);
        }
      }

      const payload: DailyHealthSyncData = {
        local_date: data?.local_date || todayStr,
        steps: steps || data?.steps || 0,
        step_goal: stepGoal,
        calories_in: data?.calories_in || 0,
        calorie_target: data?.calorie_target || 2000,
        protein_g: data?.protein_g || 0,
        carbs_g: data?.carbs_g || 0,
        fat_g: data?.fat_g || 0,
        fiber_g: data?.fiber_g || 0,
        water_ml: waterMl || data?.water_ml || 0,
        workouts_done: data?.workouts_done || 0,
        plan_day_completed: data?.plan_day_completed || false,
        source: Platform.OS === 'web' ? 'web' : 'mobile_app',
      };

      const res = await fetchWithAuth(`${baseUrl}/api/health/daily-sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      return res.ok;
    } catch {
      return false;
    }
  }
}


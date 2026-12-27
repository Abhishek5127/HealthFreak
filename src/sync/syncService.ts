import { AppState, AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SyncQueue } from './syncQueue';
import { SyncEvent, SyncEventType, ClientImmediateState, SyncStatusSummary } from './syncTypes';
import { fetchWithAuth } from '../services/apiClient';
import { getBackendBaseUrl } from '../services/aiChatService';

const LAST_SYNCED_KEY = '@healthfreak:last_synced_at';
const DEBOUNCE_DELAY_MS = 5000;
const FOREGROUND_INTERVAL_MS = 60000;

function getTodayLocalDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export class SyncService {
  private static instance: SyncService | null = null;
  private debounceTimer: any = null;
  private intervalTimer: any = null;
  private isSyncing = false;
  private lastSyncedAt: string | null = null;
  private lastError: string | null = null;
  private appStateSubscription: any = null;
  private hasDirtyImmediateState = false;

  // Immediate in-memory cached state for today's counters
  private immediateState: ClientImmediateState = {
    local_date: getTodayLocalDate(),
  };

  private constructor() {
    this.initLastSynced();
    this.setupAppStateListener();
    this.startForegroundInterval();
  }

  public static getInstance(): SyncService {
    if (!this.instance) {
      this.instance = new SyncService();
    }
    return this.instance;
  }

  private async initLastSynced(): Promise<void> {
    try {
      this.lastSyncedAt = await AsyncStorage.getItem(LAST_SYNCED_KEY);
    } catch {}
  }

  private setupAppStateListener(): void {
    this.appStateSubscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        // App brought to foreground -> flush backlog
        this.flush();
        this.startForegroundInterval();
      } else if (nextAppState === 'background' || nextAppState === 'inactive') {
        // App going to background -> flush immediately before suspension
        this.flush();
        this.stopForegroundInterval();
      }
    });
  }

  public startForegroundInterval(): void {
    this.stopForegroundInterval();
    this.intervalTimer = setInterval(() => {
      this.flush();
    }, FOREGROUND_INTERVAL_MS);
  }

  public stopForegroundInterval(): void {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  /**
   * Triggers a debounced flush (e.g. 5s after a local metric change).
   */
  public triggerDebouncedFlush(delayMs: number = DEBOUNCE_DELAY_MS): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.flush();
    }, delayMs);
  }

  /**
   * Pre-call flush: flushes pending queue and immediate state with a strict timeout (e.g. 3000ms).
   */
  public async flushPreCall(timeoutMs: number = 3000): Promise<boolean> {
    const flushPromise = this.flush();
    const timeoutPromise = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs));
    return Promise.race([flushPromise, timeoutPromise]);
  }

  /**
   * Returns current immediate client state for inclusion in pre-call or prompt payloads.
   */
  public getImmediateState(): ClientImmediateState {
    const today = getTodayLocalDate();
    if (this.immediateState.local_date !== today) {
      this.immediateState = { local_date: today };
    }
    return { ...this.immediateState };
  }

  /**
   * Updates today's immediate in-memory client state.
   */
  public updateImmediateState(partial: Partial<ClientImmediateState>): void {
    const today = getTodayLocalDate();
    if (this.immediateState.local_date !== today) {
      this.immediateState = { local_date: today };
    }
    this.immediateState = {
      ...this.immediateState,
      ...partial,
      local_date: today,
    };
  }

  /**
   * Records steps count and idle minutes and queues for sync.
   */
  public async recordSteps(
    steps: number,
    stepGoal?: number,
    localDate?: string,
    idleMinutes?: number,
    longestIdleMinutes?: number,
    options?: { forceAuthoritative?: boolean; activeMinutes?: number }
  ): Promise<void> {
    const date = localDate || getTodayLocalDate();
    const forceAuthoritative = Boolean(options?.forceAuthoritative);
    const activeMinutes =
      typeof options?.activeMinutes === 'number' ? options.activeMinutes : undefined;

    this.hasDirtyImmediateState = true;
    this.updateImmediateState({
      steps,
      step_goal: stepGoal,
      ...(typeof activeMinutes === 'number' ? { active_minutes: activeMinutes } : {}),
      ...(typeof idleMinutes === 'number' ? { idle_minutes: idleMinutes } : {}),
      ...(typeof longestIdleMinutes === 'number' ? { longest_idle_minutes: longestIdleMinutes } : {}),
      ...(forceAuthoritative ? { force_authoritative: true } : {}),
    });
    await SyncQueue.enqueue('daily_snapshot', date, {
      steps,
      step_goal: stepGoal,
      ...(typeof activeMinutes === 'number' ? { active_minutes: activeMinutes } : {}),
      ...(typeof idleMinutes === 'number' ? { idle_minutes: idleMinutes } : {}),
      ...(typeof longestIdleMinutes === 'number' ? { longest_idle_minutes: longestIdleMinutes } : {}),
      ...(forceAuthoritative ? { force_authoritative: true } : {}),
      source: 'device',
    });
    this.triggerDebouncedFlush(forceAuthoritative ? 1200 : DEBOUNCE_DELAY_MS);
  }

  /**
   * Records a water intake delta (e.g. +250ml) and queues for sync.
   */
  public async recordWaterDelta(amountMl: number, totalWaterMl?: number, localDate?: string): Promise<void> {
    const date = localDate || getTodayLocalDate();
    this.hasDirtyImmediateState = true;
    this.updateImmediateState({
      ...(totalWaterMl !== undefined ? { water_ml: totalWaterMl } : {}),
      water_reset: false,
    });
    await SyncQueue.enqueue('water_delta', date, {
      amount_ml: amountMl,
      logged_at: new Date().toISOString(),
    });
    this.triggerDebouncedFlush(1200);
  }

  /**
   * Records an explicit reset of today's water intake to 0 ml and queues for sync.
   */
  public async recordWaterReset(localDate?: string): Promise<void> {
    const date = localDate || getTodayLocalDate();
    this.hasDirtyImmediateState = true;
    this.updateImmediateState({ water_ml: 0, water_reset: true });
    await SyncQueue.enqueue('water_reset', date, {
      reset_water: true,
      logged_at: new Date().toISOString(),
    });
    this.triggerDebouncedFlush(600);
  }

  /**
   * Records custom daily water target and queues for sync.
   */
  public async recordWaterGoal(waterGoalMl: number, localDate?: string): Promise<void> {
    const date = localDate || getTodayLocalDate();
    this.hasDirtyImmediateState = true;
    this.updateImmediateState({ water_goal_ml: waterGoalMl });
    await SyncQueue.enqueue('water_goal', date, { water_goal_ml: waterGoalMl });
    this.triggerDebouncedFlush(800);
  }

  /**
   * Records sleep schedule bedtime & target duration and queues for sync.
   */
  public async recordSleepSchedule(
    schedule: { bedtimeHour: number; bedtimeMinute: number; targetDurationMinutes: number },
    localDate?: string
  ): Promise<void> {
    const date = localDate || getTodayLocalDate();
    await SyncQueue.enqueue('sleep_schedule', date, {
      bedtime_hour: schedule.bedtimeHour,
      bedtime_minute: schedule.bedtimeMinute,
      target_duration_minutes: schedule.targetDurationMinutes,
    });
    this.triggerDebouncedFlush(800);
  }

  /**
   * Records completed exercise session.
   */
  public async recordExercise(
    exercise: {
      activityType: string;
      durationMinutes: number;
      intensity?: string;
      caloriesBurned?: number;
      notes?: string;
    },
    localDate?: string
  ): Promise<void> {
    const date = localDate || getTodayLocalDate();
    await SyncQueue.enqueue('exercise_completed', date, exercise);
    this.triggerDebouncedFlush();
  }

  /**
   * Records mood checkin.
   */
  public async recordMood(mood: string, energyScore?: number, localDate?: string): Promise<void> {
    const date = localDate || getTodayLocalDate();
    this.hasDirtyImmediateState = true;
    this.updateImmediateState({ mood });
    await SyncQueue.enqueue('mood_checkin', date, {
      mood,
      energy_score: energyScore,
    });
    this.triggerDebouncedFlush();
  }

  /**
   * Records sleep session.
   */
  public async recordSleep(
    sleep: {
      bedTime: string;
      wakeTime: string;
      durationHours: number;
      qualityRating?: number;
    },
    localDate?: string
  ): Promise<void> {
    const date = localDate || getTodayLocalDate();
    await SyncQueue.enqueue('sleep_session', date, {
      bed_time: sleep.bedTime,
      wake_time: sleep.wakeTime,
      duration_hours: sleep.durationHours,
      quality_rating: sleep.qualityRating,
      bedTime: sleep.bedTime,
      wakeTime: sleep.wakeTime,
      durationHours: sleep.durationHours,
      qualityRating: sleep.qualityRating,
    });
    this.triggerDebouncedFlush(1200);
  }

  /**
   * Records weight measurement.
   */
  public async recordWeight(weightKg: number, localDate?: string): Promise<void> {
    const date = localDate || getTodayLocalDate();
    this.hasDirtyImmediateState = true;
    this.updateImmediateState({ weight_kg: weightKg });
    await SyncQueue.enqueue('weight_entry', date, { weight_kg: weightKg });
    this.triggerDebouncedFlush();
  }

  /**
   * Records a daily activity / habit completion toggle and queues for sync.
   */
  public async recordHabitToggle(habitKey: string, completed: boolean, localDate?: string): Promise<void> {
    const date = localDate || getTodayLocalDate();
    await SyncQueue.enqueue('habit_toggle', date, {
      habit_key: habitKey,
      completed,
    });
    this.triggerDebouncedFlush(1500);
  }

  /**
   * Records updated daily streak state and queues for sync.
   */
  public async recordStreakUpdate(
    streakDays: number,
    lastCompletedDate: string | null,
    lastActiveDate: string
  ): Promise<void> {
    const date = lastActiveDate || getTodayLocalDate();
    await SyncQueue.enqueue('streak_update', date, {
      streak_days: streakDays,
      last_completed_date: lastCompletedDate,
      last_active_date: lastActiveDate,
    });
    this.triggerDebouncedFlush(1500);
  }

  /**
   * Core flush routine: pulls up to 50 items from queue and posts to /api/health/sync.
   */
  public async flush(): Promise<boolean> {
    if (this.isSyncing) return false;
    this.isSyncing = true;

    try {
      const events = await SyncQueue.peek(50);
      const queueSize = await SyncQueue.size();

      // If nothing in queue and no un-synced immediate state changes, avoid overwriting newer server resets
      if (events.length === 0 && queueSize === 0 && !this.hasDirtyImmediateState) {
        this.isSyncing = false;
        return true;
      }

      const backendUrl = getBackendBaseUrl();
      const payload: Record<string, any> = {
        events: events.map((e) => ({
          event_id: e.id,
          event_type: e.type,
          local_date: e.localDate,
          payload: e.payload,
        })),
      };
      if (this.hasDirtyImmediateState || events.length > 0) {
        payload.client_state = {
          ...this.immediateState,
          last_synced_at: this.lastSyncedAt || undefined,
        };
      }

      const res = await fetchWithAuth(`${backendUrl}/api/health/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        // Success: remove acknowledged events from outbox
        const ids = events.map((e) => e.id);
        await SyncQueue.remove(ids);
        this.immediateState.force_authoritative = false;
        this.immediateState.water_reset = false;
        this.hasDirtyImmediateState = false;

        const nowIso = new Date().toISOString();
        this.lastSyncedAt = nowIso;
        this.lastError = null;
        await AsyncStorage.setItem(LAST_SYNCED_KEY, nowIso);
        this.isSyncing = false;
        return true;
      } else if (res.status === 409) {
        // Stale events rejected by retention window: prune them so queue doesn't stay blocked
        const ids = events.map((e) => e.id);
        await SyncQueue.remove(ids);
        this.lastError = 'Some events were older than retention policy';
        this.isSyncing = false;
        return false;
      } else {
        const errText = await res.text().catch(() => '');
        this.lastError = `Server returned ${res.status}: ${errText}`;
        const ids = events.map((e) => e.id);
        await SyncQueue.incrementRetry(ids);
        this.isSyncing = false;
        return false;
      }
    } catch (err: any) {
      this.lastError = err?.message || 'Network error during sync';
      this.isSyncing = false;
      return false;
    }
  }

  /**
   * Returns current sync telemetry summary.
   */
  public async getStatusSummary(): Promise<SyncStatusSummary> {
    const queueSize = await SyncQueue.size();
    return {
      lastSyncedAt: this.lastSyncedAt,
      pendingQueueSize: queueSize,
      lastError: this.lastError,
      isSyncing: this.isSyncing,
    };
  }
  /**
   * Resets in-memory state and queued outbox items on sign-out.
   */
  public async resetForSignOut(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.hasDirtyImmediateState = false;
    this.immediateState = { local_date: getTodayLocalDate() };
    this.lastSyncedAt = null;
    this.lastError = null;
    await SyncQueue.clear();
    await AsyncStorage.removeItem(LAST_SYNCED_KEY).catch(() => {});
  }
}

export const syncService = SyncService.getInstance();

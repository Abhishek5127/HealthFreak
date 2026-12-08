/**
 * HealthFreak Sync Engine Types
 */

export type SyncEventType =
  | 'daily_snapshot'
  | 'water_delta'
  | 'exercise_completed'
  | 'mood_checkin'
  | 'sleep_session'
  | 'weight_entry'
  | 'habit_toggle'
  | 'streak_update';

export interface SyncEvent {
  id: string; // Unique client event UUID
  type: SyncEventType;
  localDate: string; // YYYY-MM-DD in user device local time
  payload: Record<string, any>;
  createdAt: string; // ISO 8601
  retryCount?: number;
}

export interface ClientImmediateState {
  local_date: string;
  steps?: number;
  step_goal?: number;
  water_ml?: number;
  mood?: string;
  weight_kg?: number;
  calories_in?: number;
  workouts_done?: number;
  active_minutes?: number;
  idle_minutes?: number;
  longest_idle_minutes?: number;
}

export interface SyncStatusSummary {
  lastSyncedAt: string | null;
  pendingQueueSize: number;
  lastError: string | null;
  isSyncing: boolean;
}

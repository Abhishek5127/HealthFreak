/**
 * HealthFreak Application Storage Module (Items #5 & #12)
 *
 * Responsibilities:
 * 1. Typed Storage Key Registry (AsyncStorage for data, SecureStore reserved strictly for secrets).
 * 2. Schema-versioned JSON envelope { version, updatedAt, data }.
 * 3. Idempotent one-time migration from SecureStore -> AsyncStorage.
 * 4. Chat history capping (strictly at 100 messages).
 * 5. Full user data wipe on logout (clearAllUserData).
 * 6. Try/catch error logging containing strictly key names (ZERO PII).
 *
 * Storage Architecture Inventory of Other Storage Call Sites:
 * - HEALTHFREAK_USER_PROFILE -> Proposed: UserProfileStore (AsyncStorage, user demographic cache)
 * - HEALTHFREAK_SURVEY_ASSESSMENT -> Proposed: AssessmentStore (AsyncStorage, onboarding survey state)
 * - HEALTHFREAK_WATER_LOGGED / DATE / TARGET -> Proposed: HydrationStore (AsyncStorage, hydration widget)
 * - HEALTHFREAK_STEP_* -> Proposed: PedometerStore (AsyncStorage, step counter sessions & sync queue)
 * - HEALTHFREAK_SLEEP_* -> Proposed: SleepStore (AsyncStorage, sleep logs and prompts)
 * - HEALTHFREAK_STREAK_* -> Proposed: StreakStore (AsyncStorage, streak tracker)
 * - sb-*-auth-token (Supabase Auth) -> Retained in SecureStore (Tokens/Secrets only)
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { expoSecureStoreAdapter } from '../services/auth/secureStorageAdapter';

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  multiRemove?(keys: string[]): Promise<void>;
}

export const STORAGE_KEYS = {
  CHAT_MESSAGES: 'healthfreak:chat_messages:v1',
  TODAYS_MEALS: 'healthfreak:todays_meals:v1',
  MIGRATION_FLAGS: 'healthfreak:storage_migrated:v1',
  COMPLETIONS_BY_DATE: 'healthfreak:completions_by_date:v1',
} as const;

export type RegisteredStorageKey = typeof STORAGE_KEYS[keyof typeof STORAGE_KEYS];

export interface StorageEnvelope<T> {
  schemaVersion: number;
  updatedAt: string;
  data: T;
}

export class AppStorage {
  private static engine: KeyValueStorage = AsyncStorage;
  private static secureEngine: KeyValueStorage = expoSecureStoreAdapter;
  private static migrationDone = false;

  /**
   * Overrides storage engine for testing (e.g. In-memory adapter).
   */
  public static setEnginesForTesting(
    asyncEngine: KeyValueStorage,
    secureEngine: KeyValueStorage = expoSecureStoreAdapter
  ): void {
    this.engine = asyncEngine;
    this.secureEngine = secureEngine;
    this.migrationDone = false;
  }

  public static resetEngines(): void {
    this.engine = AsyncStorage;
    this.secureEngine = expoSecureStoreAdapter;
    this.migrationDone = false;
  }

  /**
   * Generic schema-versioned JSON read.
   * Catches errors and logs only the key name (never payload or PII).
   */
  public static async get<T>(key: RegisteredStorageKey, defaultVal: T): Promise<T> {
    try {
      const raw = await this.engine.getItem(key);
      if (!raw) return defaultVal;
      const envelope = JSON.parse(raw) as StorageEnvelope<T>;
      if (envelope && typeof envelope === 'object' && 'data' in envelope) {
        return envelope.data;
      }
      return (envelope as unknown as T) ?? defaultVal;
    } catch (err: any) {
      console.warn(`[AppStorage] Failed to read key "${key}":`, err?.message || 'parse error');
      return defaultVal;
    }
  }

  /**
   * Generic schema-versioned JSON write.
   * Encapsulates data with version 1 envelope.
   */
  public static async set<T>(key: RegisteredStorageKey, data: T): Promise<boolean> {
    try {
      const envelope: StorageEnvelope<T> = {
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        data,
      };
      await this.engine.setItem(key, JSON.stringify(envelope));
      return true;
    } catch (err: any) {
      console.warn(`[AppStorage] Failed to write key "${key}":`, err?.message || 'storage error');
      return false;
    }
  }

  /**
   * Removes a registered key.
   */
  public static async remove(key: RegisteredStorageKey): Promise<void> {
    try {
      await this.engine.removeItem(key);
    } catch (err: any) {
      console.warn(`[AppStorage] Failed to remove key "${key}":`, err?.message || 'storage error');
    }
  }

  /**
   * Chat History: Loads chat messages, capped at last 100 messages.
   */
  public static async getChatMessages<T = any>(defaultVal: T[] = []): Promise<T[]> {
    const messages = await this.get<T[]>(STORAGE_KEYS.CHAT_MESSAGES, defaultVal);
    if (Array.isArray(messages) && messages.length > 100) {
      return messages.slice(-100);
    }
    return Array.isArray(messages) ? messages : defaultVal;
  }

  /**
   * Chat History: Saves chat messages, enforcing a hard 100-message cap.
   */
  public static async setChatMessages<T = any>(messages: T[]): Promise<boolean> {
    const capped = Array.isArray(messages) && messages.length > 100
      ? messages.slice(-100)
      : messages;
    return this.set(STORAGE_KEYS.CHAT_MESSAGES, capped);
  }

  /**
   * Todays Meals: Loads meals from AsyncStorage.
   */
  public static async getTodaysMeals<T = any>(defaultVal: T[] = []): Promise<T[]> {
    return this.get<T[]>(STORAGE_KEYS.TODAYS_MEALS, defaultVal);
  }

  /**
   * Todays Meals: Saves meals to AsyncStorage.
   */
  public static async setTodaysMeals<T = any>(meals: T[]): Promise<boolean> {
    return this.set(STORAGE_KEYS.TODAYS_MEALS, meals);
  }

  /**
   * One-time idempotent migration from legacy SecureStore keys:
   * 'HEALTHFREAK_CHAT_MESSAGES' -> STORAGE_KEYS.CHAT_MESSAGES
   * 'HEALTHFREAK_TODAYS_MEALS'  -> STORAGE_KEYS.TODAYS_MEALS
   *
   * Migration Rule:
   * 1. Read legacy SecureStore key.
   * 2. If present, parse and write to new AsyncStorage key.
   * 3. ONLY after successful write, delete legacy SecureStore key.
   * 4. Record migration completed flag to ensure idempotency.
   */
  public static async runOneTimeMigration(): Promise<void> {
    if (this.migrationDone) return;

    try {
      // 1. Check if already migrated
      const migratedFlag = await this.engine.getItem(STORAGE_KEYS.MIGRATION_FLAGS);
      if (migratedFlag === 'true') {
        this.migrationDone = true;
        return;
      }

      // 2. Migrate Chat Messages
      try {
        const legacyChatsRaw = await this.secureEngine.getItem('HEALTHFREAK_CHAT_MESSAGES');
        if (legacyChatsRaw) {
          const chats = JSON.parse(legacyChatsRaw);
          const cappedChats = Array.isArray(chats) ? chats.slice(-100) : [];
          const wrote = await this.setChatMessages(cappedChats);
          if (wrote) {
            await this.secureEngine.removeItem('HEALTHFREAK_CHAT_MESSAGES').catch(() => {});
          }
        }
      } catch (err: any) {
        console.warn('[AppStorage] Migration error for key "HEALTHFREAK_CHAT_MESSAGES":', err?.message);
      }

      // 3. Migrate Today's Meals
      try {
        const legacyMealsRaw = await this.secureEngine.getItem('HEALTHFREAK_TODAYS_MEALS');
        if (legacyMealsRaw) {
          const meals = JSON.parse(legacyMealsRaw);
          const wrote = await this.setTodaysMeals(Array.isArray(meals) ? meals : []);
          if (wrote) {
            await this.secureEngine.removeItem('HEALTHFREAK_TODAYS_MEALS').catch(() => {});
          }
        }
      } catch (err: any) {
        console.warn('[AppStorage] Migration error for key "HEALTHFREAK_TODAYS_MEALS":', err?.message);
      }

      // 4. Mark migration complete
      await this.engine.setItem(STORAGE_KEYS.MIGRATION_FLAGS, 'true').catch(() => {});
      this.migrationDone = true;
    } catch (err: any) {
      console.warn('[AppStorage] Migration error:', err?.message);
    }
  }

  /**
   * Date-indexed workout/activity completion map: Record<localDate, Record<habitKey, boolean>>
   */
  public static async getCompletionsByDate(): Promise<Record<string, Record<string, boolean>>> {
    try {
      const raw = await this.engine.getItem(STORAGE_KEYS.COMPLETIONS_BY_DATE);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed.data || parsed) : {};
    } catch {
      return {};
    }
  }

  public static async setCompletionsByDate(map: Record<string, Record<string, boolean>>): Promise<void> {
    try {
      await this.engine.setItem(
        STORAGE_KEYS.COMPLETIONS_BY_DATE,
        JSON.stringify({ schemaVersion: 1, updatedAt: new Date().toISOString(), data: map })
      );
    } catch {}
  }

  /**
   * Complete user data wipe on logout.
   * Wipes every registered key from AsyncStorage plus widget hydration data.
   */
  public static async clearAllUserData(): Promise<void> {
    try {
      const keysToRemove: string[] = [
        STORAGE_KEYS.CHAT_MESSAGES,
        STORAGE_KEYS.TODAYS_MEALS,
        STORAGE_KEYS.MIGRATION_FLAGS,
        STORAGE_KEYS.COMPLETIONS_BY_DATE,
        'HEALTHFREAK_WATER_LOGGED',
        'HEALTHFREAK_WATER_LOGGED_DATE',
        'HEALTHFREAK_WATER_TARGET_ML',
        'HEALTHFREAK_USER_PROFILE',
        'HEALTHFREAK_SURVEY_ASSESSMENT',
        'HEALTHFREAK_ACTIVE_AVATAR',
        'HEALTHFREAK_SLEEP_SESSION_V2',
        'HEALTHFREAK_SLEEP_HISTORY_V2',
        'HEALTHFREAK_LAST_ACTIVE_TIMESTAMP',
        'HEALTHFREAK_PROMPT_DISMISSED_DATE',
        'HEALTHFREAK_SLEEP_SCHEDULE_V1',
        'HEALTHFREAK_STEP_GOAL',
        'HEALTHFREAK_STEP_CURRENT_SESSION',
        'HEALTHFREAK_STEP_HISTORY',
        'HEALTHFREAK_STEP_PENDING_SYNCS',
        'HEALTHFREAK_DAILY_STREAK_V1',
        '@healthfreak:sync_outbox:v1',
        '@healthfreak:last_synced_at',
        '@healthfreak:pending_meals_sync:v1',
        '@healthfreak:pending_meal_deletes:v1',
      ];

      for (const k of keysToRemove) {
        await this.engine.removeItem(k).catch(() => {});
        await this.secureEngine.removeItem(k).catch(() => {});
      }

      // Also ensure legacy SecureStore residue is deleted
      await this.secureEngine.removeItem('HEALTHFREAK_CHAT_MESSAGES').catch(() => {});
      await this.secureEngine.removeItem('HEALTHFREAK_TODAYS_MEALS').catch(() => {});

      this.migrationDone = false;
    } catch (err: any) {
      console.warn('[AppStorage] Error during clearAllUserData:', err?.message);
    }
  }
}

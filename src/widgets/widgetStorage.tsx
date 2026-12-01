import React from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { WaterBottleWidget } from './WaterBottleWidget';
import { SleepTrackingWidget } from './SleepTrackingWidget';
import { FoodScannerWidget } from './FoodScannerWidget';
import {
  getDeviceLocalDate,
  WidgetStateManager,
  WIDGET_STORAGE_KEYS,
  WidgetData,
  PendingIncrement,
} from './widgetStateManager';

export const ASYNC_STORAGE_WATER_LOGGED_KEY = WIDGET_STORAGE_KEYS.LEGACY_LOGGED;
export const ASYNC_STORAGE_WATER_TARGET_KEY = WIDGET_STORAGE_KEYS.WATER_TARGET;
export const ASYNC_STORAGE_WATER_LOGGED_DATE_KEY = WIDGET_STORAGE_KEYS.LEGACY_DATE;

// Sleep Widget Storage Keys
export const ASYNC_STORAGE_SLEEP_STATE_KEY = 'HEALTHFREAK_SLEEP_SESSION_V2';
export const ASYNC_STORAGE_SLEEP_HISTORY_KEY = 'HEALTHFREAK_SLEEP_HISTORY_V2';

export interface SleepWidgetData {
  isSleeping: boolean;
  bedtimeIso: string | null;
  wakeTimeIso: string | null;
  durationMinutes: number;
  recoveryScore: number;
  qualityLabel: string;
  deepSleepMinutes?: number;
  remSleepMinutes?: number;
  lightSleepMinutes?: number;
  bedtimeSteps?: number;
  bedtimeDateStr?: string;
}

const MAX_REALISTIC_SLEEP_MINUTES = 14 * 60; // 14 hours hard cap
const DEFAULT_FORGOTTEN_SLEEP_MINUTES = 8 * 60; // 8 hours fallback if user forgot to tap I Woke Up

export interface WaterWidgetState {
  waterLoggedMl: number;
  waterTargetMl: number;
  percentage: number;
  isGoalReached: boolean;
  date: string;
}

/**
 * Retrieves the current water hydration state from local storage for the widget.
 * Rule #18: A stale date renders 0ml immediately upon date rollover!
 */
export async function getWaterWidgetState(now: Date = new Date()): Promise<WaterWidgetState> {
  const todayStr = getDeviceLocalDate(now);
  try {
    const [dataRaw, targetRaw, legacyLogged, legacyDate] = await Promise.all([
      AsyncStorage.getItem(WIDGET_STORAGE_KEYS.WIDGET_DATA),
      AsyncStorage.getItem(WIDGET_STORAGE_KEYS.WATER_TARGET),
      AsyncStorage.getItem(WIDGET_STORAGE_KEYS.LEGACY_LOGGED),
      AsyncStorage.getItem(WIDGET_STORAGE_KEYS.LEGACY_DATE),
    ]);

    let stored: WidgetData | null = null;
    if (dataRaw) {
      try {
        stored = JSON.parse(dataRaw);
      } catch {}
    } else if (legacyDate) {
      stored = {
        date: legacyDate,
        ml: parseInt(legacyLogged || '0', 10) || 0,
      };
    }

    const waterTargetMl = targetRaw ? Math.max(500, parseInt(targetRaw, 10) || 3200) : 3200;
    const evaluated = WidgetStateManager.evaluateRenderState(stored, waterTargetMl, now);

    const percentage = Math.round((evaluated.waterLoggedMl / evaluated.waterTargetMl) * 100);
    const isGoalReached = evaluated.waterLoggedMl >= evaluated.waterTargetMl;

    return {
      waterLoggedMl: evaluated.waterLoggedMl,
      waterTargetMl: evaluated.waterTargetMl,
      percentage,
      isGoalReached,
      date: evaluated.date,
    };
  } catch (error) {
    console.warn('[WaterWidgetStorage] Error reading widget state:', error);
    return {
      waterLoggedMl: 0,
      waterTargetMl: 3200,
      percentage: 0,
      isGoalReached: false,
      date: todayStr,
    };
  }
}

/**
 * Increments water consumption from the widget.
 * Rule #18: If date != today, resets to 0 first, then adds amount.
 * Appends increment to pending queue for in-app synchronization.
 */
export async function addWaterFromWidget(
  amountMl: number = 150,
  now: Date = new Date()
): Promise<WaterWidgetState> {
  const todayStr = getDeviceLocalDate(now);

  try {
    const [dataRaw, queueRaw, targetRaw] = await Promise.all([
      AsyncStorage.getItem(WIDGET_STORAGE_KEYS.WIDGET_DATA),
      AsyncStorage.getItem(WIDGET_STORAGE_KEYS.PENDING_INCREMENTS),
      AsyncStorage.getItem(WIDGET_STORAGE_KEYS.WATER_TARGET),
    ]);

    let stored: WidgetData | null = null;
    if (dataRaw) {
      try {
        stored = JSON.parse(dataRaw);
      } catch {}
    }

    let existingQueue: PendingIncrement[] = [];
    if (queueRaw) {
      try {
        existingQueue = JSON.parse(queueRaw);
      } catch {}
    }

    const { nextData, nextQueue } = WidgetStateManager.computeIncrement(
      stored,
      amountMl,
      existingQueue,
      now
    );

    const waterTargetMl = targetRaw ? Math.max(500, parseInt(targetRaw, 10) || 3200) : 3200;

    await Promise.all([
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.WIDGET_DATA, JSON.stringify(nextData)),
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.PENDING_INCREMENTS, JSON.stringify(nextQueue)),
      // Maintain legacy keys for compatibility
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.LEGACY_LOGGED, nextData.ml.toString()),
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.LEGACY_DATE, nextData.date),
    ]);

    const percentage = Math.round((nextData.ml / waterTargetMl) * 100);
    const isGoalReached = nextData.ml >= waterTargetMl;

    return {
      waterLoggedMl: nextData.ml,
      waterTargetMl,
      percentage,
      isGoalReached,
      date: todayStr,
    };
  } catch (error) {
    console.warn('[WaterWidgetStorage] Error adding water from widget:', error);
    return {
      waterLoggedMl: amountMl,
      waterTargetMl: 3200,
      percentage: Math.round((amountMl / 3200) * 100),
      isGoalReached: false,
      date: todayStr,
    };
  }
}

/**
 * Saves in-app values to storage and broadcasts an update to the home screen widget.
 */
export async function syncWidgetStateToHomeScreen(
  waterLoggedMl: number,
  waterTargetMl: number,
  lastAddedAmountOrNow?: number | Date
): Promise<void> {
  try {
    const now = lastAddedAmountOrNow instanceof Date ? lastAddedAmountOrNow : new Date();
    const todayStr = getDeviceLocalDate(now);
    const widgetData: WidgetData = {
      date: todayStr,
      ml: waterLoggedMl,
    };

    await Promise.all([
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.WIDGET_DATA, JSON.stringify(widgetData)),
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.WATER_TARGET, waterTargetMl.toString()),
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.LEGACY_LOGGED, waterLoggedMl.toString()),
      AsyncStorage.setItem(WIDGET_STORAGE_KEYS.LEGACY_DATE, todayStr),
    ]);

    if (Platform.OS === 'android') {
      requestWidgetUpdate({
        widgetName: 'WaterBottleWidget',
        renderWidget: (widgetInfo) => (
          <WaterBottleWidget
            waterLoggedMl={waterLoggedMl}
            waterTargetMl={waterTargetMl}
            widgetWidth={widgetInfo?.width}
            widgetHeight={widgetInfo?.height}
          />
        ),
        widgetNotFound: () => {},
      });
    }
  } catch (error: any) {
    console.warn('[WaterWidgetStorage] syncWidgetStateToHomeScreen note:', error?.message || error);
  }
}

// ---------------------------------------------------------------------------
// SLEEP TRACKER WIDGET STORAGE & TWO-WAY SYNC
// ---------------------------------------------------------------------------

function calculateSleepRecovery(minutes: number): { score: number; label: string } {
  if (minutes < 30) {
    return { score: 0, label: 'Incomplete Rest' };
  } else if (minutes >= 480) {
    const score = Math.min(100, Math.round(92 + Math.min(7, (minutes - 480) / 15)));
    return { score, label: 'Optimal Deep Recovery' };
  } else if (minutes >= 420) {
    const score = Math.round(84 + ((minutes - 420) / 60) * 8);
    return { score, label: 'Restored Balance' };
  } else if (minutes >= 360) {
    const score = Math.round(72 + ((minutes - 360) / 60) * 12);
    return { score, label: 'Moderate Rest' };
  } else if (minutes >= 300) {
    const score = Math.round(58 + ((minutes - 300) / 60) * 14);
    return { score, label: 'Light Sleep' };
  } else {
    // 30m to 300m (5 hours): scale recovery from 10% to 58%
    const score = Math.round(10 + ((minutes - 30) / (300 - 30)) * 48);
    return { score: Math.min(58, Math.max(10, score)), label: 'Minimal Rest' };
  }
}

export async function getSleepWidgetState(): Promise<SleepWidgetData> {
  const defaultState: SleepWidgetData = {
    isSleeping: false,
    bedtimeIso: null,
    wakeTimeIso: null,
    durationMinutes: 0,
    recoveryScore: 0,
    qualityLabel: 'No sleep logged',
  };

  try {
    const raw = await AsyncStorage.getItem(ASYNC_STORAGE_SLEEP_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed) {
        const isSleep = !!parsed.isSleeping;
        if (isSleep && parsed.bedtimeIso) {
          const elapsedMin = Math.round((Date.now() - new Date(parsed.bedtimeIso).getTime()) / 60000);
          if (elapsedMin > MAX_REALISTIC_SLEEP_MINUTES) {
            return await wakeUpFromWidget();
          }
        }
        const dur = typeof parsed.durationMinutes === 'number' ? parsed.durationMinutes : 0;
        const rec = dur < 30 && !isSleep ? 0 : (typeof parsed.recoveryScore === 'number' ? parsed.recoveryScore : 0);
        return {
          isSleeping: isSleep,
          bedtimeIso: parsed.bedtimeIso || null,
          wakeTimeIso: parsed.wakeTimeIso || null,
          durationMinutes: dur,
          recoveryScore: rec,
          qualityLabel: dur < 30 && dur > 0 && !isSleep ? 'Incomplete Rest' : (parsed.qualityLabel || 'No sleep logged'),
          bedtimeSteps: typeof parsed.bedtimeSteps === 'number' ? parsed.bedtimeSteps : undefined,
          bedtimeDateStr: parsed.bedtimeDateStr || undefined,
        };
      }
    }
  } catch (e) {
    console.warn('[SleepWidgetStorage] getSleepWidgetState error:', e);
  }

  return defaultState;
}

export async function startSleepFromWidget(): Promise<SleepWidgetData> {
  const nowIso = new Date().toISOString();
  const newState: SleepWidgetData = {
    isSleeping: true,
    bedtimeIso: nowIso,
    wakeTimeIso: null,
    durationMinutes: 0,
    recoveryScore: 0,
    qualityLabel: 'Sleeping...',
    deepSleepMinutes: 0,
    remSleepMinutes: 0,
    lightSleepMinutes: 0,
    bedtimeDateStr: getDeviceLocalDate(),
  };

  try {
    await AsyncStorage.setItem(ASYNC_STORAGE_SLEEP_STATE_KEY, JSON.stringify(newState));
  } catch (e) {
    console.warn('[SleepWidgetStorage] startSleepFromWidget error:', e);
  }

  return newState;
}

export async function wakeUpFromWidget(): Promise<SleepWidgetData> {
  // Read raw storage directly to avoid recursion with getSleepWidgetState()
  let currentBedtimeIso: string | null = null;
  try {
    const raw = await AsyncStorage.getItem(ASYNC_STORAGE_SLEEP_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      currentBedtimeIso = parsed?.bedtimeIso || null;
    }
  } catch {}

  const now = new Date();
  const bedtime = currentBedtimeIso
    ? new Date(currentBedtimeIso)
    : new Date(now.getTime() - DEFAULT_FORGOTTEN_SLEEP_MINUTES * 60000);

  const rawDiffMinutes = Math.max(1, Math.round((now.getTime() - bedtime.getTime()) / (1000 * 60)));
  // Guard against forgotten multi-day sessions (e.g. 30h+ after 3-4 days)
  const isStaleSession = rawDiffMinutes > MAX_REALISTIC_SLEEP_MINUTES;
  const diffMinutes = isStaleSession ? DEFAULT_FORGOTTEN_SLEEP_MINUTES : rawDiffMinutes;
  const effectiveWakeDate = isStaleSession
    ? new Date(bedtime.getTime() + DEFAULT_FORGOTTEN_SLEEP_MINUTES * 60000)
    : now;
  const wakeTimeIso = effectiveWakeDate.toISOString();
  const { score, label } = calculateSleepRecovery(diffMinutes);
  const deepMinutes = diffMinutes >= 30 ? Math.round(diffMinutes * 0.25) : 0;
  const remMinutes = diffMinutes >= 30 ? Math.round(diffMinutes * 0.22) : 0;
  const lightMinutes = Math.max(0, diffMinutes - deepMinutes - remMinutes);

  const newState: SleepWidgetData = {
    isSleeping: false,
    bedtimeIso: bedtime.toISOString(),
    wakeTimeIso,
    durationMinutes: diffMinutes,
    recoveryScore: score,
    qualityLabel: label,
    deepSleepMinutes: deepMinutes,
    remSleepMinutes: remMinutes,
    lightSleepMinutes: lightMinutes,
  };

  try {
    await AsyncStorage.setItem(ASYNC_STORAGE_SLEEP_STATE_KEY, JSON.stringify(newState));

    // Also update history list in storage under the effective wake date
    const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const wakeDateStr = effectiveWakeDate.toISOString().split('T')[0];

    const rawHistory = await AsyncStorage.getItem(ASYNC_STORAGE_SLEEP_HISTORY_KEY);
    let historyList: any[] = [];
    if (rawHistory) {
      try {
        historyList = JSON.parse(rawHistory) || [];
      } catch {}
    }

    historyList = historyList.filter((h) => h.source !== 'historical' && h.date !== wakeDateStr);
    historyList.push({
      id: `sleep_${Date.now()}`,
      date: wakeDateStr,
      dayLabel: DAY_NAMES[effectiveWakeDate.getDay()],
      bedtimeIso: bedtime.toISOString(),
      wakeTimeIso,
      durationMinutes: diffMinutes,
      recoveryScore: score,
      qualityLabel: label,
      deepSleepMinutes: deepMinutes,
      remSleepMinutes: remMinutes,
      lightSleepMinutes: lightMinutes,
      source: 'manual',
    });

    historyList.sort((a, b) => a.date.localeCompare(b.date));
    await AsyncStorage.setItem(ASYNC_STORAGE_SLEEP_HISTORY_KEY, JSON.stringify(historyList.slice(-7)));
  } catch (e) {
    console.warn('[SleepWidgetStorage] wakeUpFromWidget error:', e);
  }

  return newState;
}

export async function syncSleepWidgetToHomeScreen(
  data?: Partial<SleepWidgetData>
): Promise<void> {
  try {
    const currentState = await getSleepWidgetState();
    const updatedState: SleepWidgetData = { ...currentState, ...data };

    await AsyncStorage.setItem(ASYNC_STORAGE_SLEEP_STATE_KEY, JSON.stringify(updatedState));

    if (Platform.OS === 'android') {
      requestWidgetUpdate({
        widgetName: 'SleepTrackingWidget',
        renderWidget: (widgetInfo) => (
          <SleepTrackingWidget
            state={updatedState}
            widgetWidth={widgetInfo?.width}
            widgetHeight={widgetInfo?.height}
          />
        ),
        widgetNotFound: () => {
          // Widget not pinned on home screen; safe no-op
        },
      });
    }
  } catch (error: any) {
    console.warn('[SleepWidgetStorage] syncSleepWidgetToHomeScreen note:', error?.message || error);
  }
}

/**
 * Drains and returns any pending widget increments queued while the app was closed.
 */
export async function drainPendingWidgetIncrements(): Promise<PendingIncrement[]> {
  try {
    const queueRaw = await AsyncStorage.getItem(WIDGET_STORAGE_KEYS.PENDING_INCREMENTS);
    if (!queueRaw) return [];
    const queue: PendingIncrement[] = JSON.parse(queueRaw);
    await AsyncStorage.removeItem(WIDGET_STORAGE_KEYS.PENDING_INCREMENTS);
    return Array.isArray(queue) ? queue : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// FOOD SCANNER WIDGET STORAGE & SYNC
// ---------------------------------------------------------------------------

const ASYNC_STORAGE_NUTRITION_WIDGET_KEY = 'HEALTHFREAK_NUTRITION_WIDGET_V1';

export interface NutritionWidgetState {
  caloriesLogged: number;
  caloriesTarget: number;
  date: string;
}

export async function getNutritionWidgetState(): Promise<NutritionWidgetState> {
  const todayStr = getDeviceLocalDate();
  try {
    const raw = await AsyncStorage.getItem(ASYNC_STORAGE_NUTRITION_WIDGET_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.date === todayStr) {
        return {
          caloriesLogged: typeof parsed.caloriesLogged === 'number' ? parsed.caloriesLogged : 0,
          caloriesTarget: typeof parsed.caloriesTarget === 'number' ? parsed.caloriesTarget : 2200,
          date: todayStr,
        };
      }
    }
  } catch (e) {
    console.warn('[NutritionWidgetStorage] getNutritionWidgetState error:', e);
  }
  return { caloriesLogged: 0, caloriesTarget: 2200, date: todayStr };
}

export async function syncNutritionWidgetToHomeScreen(
  caloriesLogged: number,
  caloriesTarget: number
): Promise<void> {
  const todayStr = getDeviceLocalDate();
  try {
    await AsyncStorage.setItem(
      ASYNC_STORAGE_NUTRITION_WIDGET_KEY,
      JSON.stringify({ caloriesLogged, caloriesTarget, date: todayStr })
    );
    if (Platform.OS === 'android') {
      requestWidgetUpdate({
        widgetName: 'FoodScannerWidget',
        renderWidget: (widgetInfo) => (
          <FoodScannerWidget
            caloriesLogged={caloriesLogged}
            caloriesTarget={caloriesTarget}
            widgetWidth={widgetInfo?.width}
            widgetHeight={widgetInfo?.height}
          />
        ),
        widgetNotFound: () => {},
      });
    }
  } catch (e: any) {
    console.warn('[NutritionWidgetStorage] syncNutritionWidgetToHomeScreen note:', e?.message || e);
  }
}

import React from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { WaterBottleWidget } from './WaterBottleWidget';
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

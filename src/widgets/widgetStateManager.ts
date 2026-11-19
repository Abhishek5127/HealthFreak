/**
 * HealthFreak: Water Widget State Manager & Midnight Rollover (Item #18)
 *
 * Responsibilities:
 * 1. Single shared device-local date helper (getDeviceLocalDate).
 * 2. Unified { date, ml } storage model.
 * 3. Stale date renders 0ml immediately upon date transition.
 * 4. Increment on new day resets to 0 first, then adds amount.
 * 5. Pending increments queue with timestamps for reliable app sync.
 * 6. Pure injectable clock for deterministic testing around midnight.
 */

export interface WidgetData {
  date: string;
  ml: number;
}

export interface PendingIncrement {
  date: string;
  amountMl: number;
  timestamp: string;
}

export interface WidgetStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const WIDGET_STORAGE_KEYS = {
  WIDGET_DATA: 'HEALTHFREAK_WIDGET_DATA_V1',
  PENDING_INCREMENTS: 'HEALTHFREAK_WIDGET_PENDING_INCREMENTS',
  WATER_TARGET: 'HEALTHFREAK_WATER_TARGET_ML',
  // Backward compatibility keys
  LEGACY_LOGGED: 'HEALTHFREAK_WATER_LOGGED',
  LEGACY_DATE: 'HEALTHFREAK_WATER_LOGGED_DATE',
};

/**
 * Shared device-local date helper: formats YYYY-MM-DD using device timezone.
 */
export function getDeviceLocalDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export class WidgetStateManager {
  /**
   * Evaluates the rendered widget state given stored data and current time.
   * If stored date is stale (date !== today), returns ml: 0.
   */
  public static evaluateRenderState(
    storedData: WidgetData | null,
    targetMl: number = 3200,
    now: Date = new Date()
  ): { waterLoggedMl: number; waterTargetMl: number; date: string; isStale: boolean } {
    const today = getDeviceLocalDate(now);
    const effectiveTarget = Math.max(500, targetMl || 3200);

    if (!storedData || storedData.date !== today) {
      return {
        waterLoggedMl: 0,
        waterTargetMl: effectiveTarget,
        date: today,
        isStale: true,
      };
    }

    return {
      waterLoggedMl: Math.max(0, storedData.ml || 0),
      waterTargetMl: effectiveTarget,
      date: today,
      isStale: false,
    };
  }

  /**
   * Applies an increment (+100ml, +150ml, etc.) with automatic midnight reset.
   * If date != today, resets to 0 before adding the increment.
   * Queues pending increment for in-app synchronization.
   */
  public static computeIncrement(
    storedData: WidgetData | null,
    amountMl: number,
    existingQueue: PendingIncrement[] = [],
    now: Date = new Date()
  ): {
    nextData: WidgetData;
    nextQueue: PendingIncrement[];
    resetApplied: boolean;
  } {
    const today = getDeviceLocalDate(now);
    const isNewDay = !storedData || storedData.date !== today;
    const baseMl = isNewDay ? 0 : Math.max(0, storedData.ml || 0);
    const nextMl = baseMl + amountMl;

    const nextData: WidgetData = {
      date: today,
      ml: nextMl,
    };

    const newIncrement: PendingIncrement = {
      date: today,
      amountMl,
      timestamp: now.toISOString(),
    };

    const nextQueue = [...existingQueue, newIncrement];

    return {
      nextData,
      nextQueue,
      resetApplied: isNewDay,
    };
  }

  /**
   * Reconciles queued widget increments into in-app hydration state.
   */
  public static reconcilePendingIncrements(
    currentAppWaterMl: number,
    pendingQueue: PendingIncrement[],
    now: Date = new Date()
  ): {
    todayIncrementTotal: number;
    reconciledWaterMl: number;
    historyEntries: Record<string, number>;
  } {
    const today = getDeviceLocalDate(now);
    let todayIncrementTotal = 0;
    const historyEntries: Record<string, number> = {};

    for (const inc of pendingQueue) {
      if (inc.date === today) {
        todayIncrementTotal += inc.amountMl;
      } else {
        historyEntries[inc.date] = (historyEntries[inc.date] || 0) + inc.amountMl;
      }
    }

    return {
      todayIncrementTotal,
      reconciledWaterMl: currentAppWaterMl + todayIncrementTotal,
      historyEntries,
    };
  }
}

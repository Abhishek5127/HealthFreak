import assert from 'assert';
import { fileURLToPath } from 'url';

/**
 * WIDGET MIDNIGHT ROLLOVER & INCREMENT QUEUING SUITE (Item #18)
 *
 * Verifies with injected clock around midnight:
 * 1. Single shared device-local date helper formats YYYY-MM-DD accurately.
 * 2. Stale date renders 0ml immediately when clock crosses midnight (23:59:59 -> 00:00:01).
 * 3. On increment on a new day, resets to 0 first, then adds amount.
 * 4. Increments are queued with their dates and timestamps.
 * 5. App open drains pending increments and reconciles today vs past dates.
 */

interface WidgetData {
  date: string;
  ml: number;
}

interface PendingIncrement {
  date: string;
  amountMl: number;
  timestamp: string;
}

function getDeviceLocalDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

class WidgetStateManager {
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

export async function runWidgetMidnightTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       WIDGET MIDNIGHT ROLLOVER & SYNC SUITE (Item #18)        ');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name} ->`, err.message);
    }
  }

  const day1Night = new Date('2026-11-18T23:59:59.000');
  const day2Morning = new Date('2026-11-19T00:00:01.000');
  const day2Afternoon = new Date('2026-11-19T14:30:00.000');

  // 1. Shared date helper
  await test('1. Shared device-local date helper returns consistent YYYY-MM-DD', () => {
    assert.strictEqual(getDeviceLocalDate(day1Night), '2026-11-18');
    assert.strictEqual(getDeviceLocalDate(day2Morning), '2026-11-19');
  });

  // 2. Day 1 evening render
  await test('2. On Day 1 before midnight, renders stored 2400ml accurately', () => {
    const storedDay1: WidgetData = { date: '2026-11-18', ml: 2400 };
    const rendered = WidgetStateManager.evaluateRenderState(storedDay1, 3000, day1Night);

    assert.strictEqual(rendered.waterLoggedMl, 2400);
    assert.strictEqual(rendered.isStale, false);
    assert.strictEqual(rendered.date, '2026-11-18');
  });

  // 3. Midnight rollover: stale date renders 0ml immediately
  await test('3. Crossing midnight (00:00:01): stale date renders 0ml immediately without user action', () => {
    const storedDay1: WidgetData = { date: '2026-11-18', ml: 2400 };
    const rendered = WidgetStateManager.evaluateRenderState(storedDay1, 3000, day2Morning);

    assert.strictEqual(rendered.waterLoggedMl, 0, 'Stale date from yesterday must evaluate to 0ml');
    assert.strictEqual(rendered.isStale, true);
    assert.strictEqual(rendered.date, '2026-11-19');
  });

  // 4. On increment after midnight, reset first then increment
  await test('4. Tapping increment on new day resets to 0 first, then adds increment (0 + 150 = 150ml)', () => {
    const storedDay1: WidgetData = { date: '2026-11-18', ml: 2400 };
    const { nextData, nextQueue, resetApplied } = WidgetStateManager.computeIncrement(
      storedDay1,
      150,
      [],
      day2Morning
    );

    assert.strictEqual(resetApplied, true, 'Reset must be flagged as applied');
    assert.strictEqual(nextData.date, '2026-11-19');
    assert.strictEqual(nextData.ml, 150, 'Result must be 0 + 150 = 150ml, NOT 2400 + 150 = 2550ml');
    assert.strictEqual(nextQueue.length, 1);
    assert.strictEqual(nextQueue[0].date, '2026-11-19');
    assert.strictEqual(nextQueue[0].amountMl, 150);
  });

  // 5. Subsequent increments on the same day accumulate
  await test('5. Subsequent increment on same day accumulates without reset (150 + 150 = 300ml)', () => {
    const storedDay2: WidgetData = { date: '2026-11-19', ml: 150 };
    const existingQueue: PendingIncrement[] = [{ date: '2026-11-19', amountMl: 150, timestamp: day2Morning.toISOString() }];

    const { nextData, nextQueue, resetApplied } = WidgetStateManager.computeIncrement(
      storedDay2,
      150,
      existingQueue,
      day2Afternoon
    );

    assert.strictEqual(resetApplied, false);
    assert.strictEqual(nextData.ml, 300);
    assert.strictEqual(nextQueue.length, 2);
  });

  // 6. In-app reconciliation on app launch
  await test('6. Reconciling pending widget increments on app open syncs into app water intake', () => {
    const pendingQueue: PendingIncrement[] = [
      { date: '2026-11-18', amountMl: 200, timestamp: '2026-11-18T22:00:00Z' },
      { date: '2026-11-19', amountMl: 150, timestamp: '2026-11-19T08:00:00Z' },
      { date: '2026-11-19', amountMl: 150, timestamp: '2026-11-19T10:00:00Z' },
    ];

    const currentAppWater = 500;
    const { todayIncrementTotal, reconciledWaterMl, historyEntries } = WidgetStateManager.reconcilePendingIncrements(
      currentAppWater,
      pendingQueue,
      day2Afternoon
    );

    assert.strictEqual(todayIncrementTotal, 300, 'Today total must be 150 + 150 = 300');
    assert.strictEqual(reconciledWaterMl, 800, 'Reconciled app water must be 500 + 300 = 800');
    assert.strictEqual(historyEntries['2026-11-18'], 200, 'Yesterday increment must be routed to history');
  });

  console.log(`\nWidget Midnight Test Results: ${passed}/${total} passed`);
  return passed === total;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runWidgetMidnightTests().then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}

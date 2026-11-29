import assert from 'assert';
import { PollingScheduler } from '../src/coach/pollingScheduler.js';

/**
 * FOREGROUND POLLING SCHEDULER TEST SUITE (Fix #4)
 * Tests windowed polling rules with injected clock:
 * - Never poll in background
 * - 10s short poll only in [-2m, +3m] window around scheduled call
 * - 30s slow poll when scheduled call is within 10 min
 * - Zero polling otherwise
 */
export async function runPollingSchedulerTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   FOREGROUND POLLING SCHEDULER SUITE (Fix #4)');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name} ->`, err.message);
    }
  }

  const callTime = new Date('2026-11-18T12:00:00.000Z');

  function timeAt(secondsRelative: number): Date {
    // secondsRelative > 0: before call; secondsRelative < 0: after call
    return new Date(callTime.getTime() - secondsRelative * 1000);
  }

  // 1. Never poll in background even if call is due right now
  test('1. Never poll in background even when scheduled call is due', () => {
    const decision = PollingScheduler.evaluate({
      appState: 'background',
      scheduledCallTime: callTime,
      now: callTime,
    });

    assert.strictEqual(decision.shouldPoll, false);
    assert.strictEqual(decision.action, 'none');
    assert.strictEqual(decision.intervalMs, null);
  });

  // 2. Foreground with no scheduled call: zero polling
  test('2. Zero polling in foreground when no scheduled call exists', () => {
    const decision = PollingScheduler.evaluate({
      appState: 'active',
      scheduledCallTime: null,
      now: callTime,
    });

    assert.strictEqual(decision.shouldPoll, false);
    assert.strictEqual(decision.action, 'none');
    assert.strictEqual(decision.intervalMs, null);
  });

  // 3. Scheduled call 15 minutes away (>10m): zero polling
  test('3. Zero polling when scheduled call is more than 10 minutes away', () => {
    const decision = PollingScheduler.evaluate({
      appState: 'active',
      scheduledCallTime: callTime,
      now: timeAt(900), // 15 mins before call
    });

    assert.strictEqual(decision.shouldPoll, false);
    assert.strictEqual(decision.action, 'none');
    assert.strictEqual(decision.intervalMs, null);
  });

  // 4. Scheduled call 8 minutes away: 30s slow poll
  test('4. 30s slow poll when scheduled call is within 10 minutes ([-10m, -2m])', () => {
    const decision = PollingScheduler.evaluate({
      appState: 'active',
      scheduledCallTime: callTime,
      now: timeAt(480), // 8 mins before call
    });

    assert.strictEqual(decision.shouldPoll, true);
    assert.strictEqual(decision.action, 'slow_poll');
    assert.strictEqual(decision.intervalMs, 30000);
  });

  // 5. Scheduled call 1 minute away: 10s short poll (within [-2m, +3m])
  test('5. 10s short poll when call is 1 minute away (within [-2m, +3m] window)', () => {
    const decision = PollingScheduler.evaluate({
      appState: 'active',
      scheduledCallTime: callTime,
      now: timeAt(60), // 1 min before call
    });

    assert.strictEqual(decision.shouldPoll, true);
    assert.strictEqual(decision.action, 'short_poll');
    assert.strictEqual(decision.intervalMs, 10000);
  });

  // 6. Scheduled call 2 minutes past: 10s short poll (still within [-2m, +3m])
  test('6. 10s short poll when call is 2 minutes past (within [-2m, +3m] window)', () => {
    const decision = PollingScheduler.evaluate({
      appState: 'active',
      scheduledCallTime: callTime,
      now: timeAt(-120), // 2 mins after call
    });

    assert.strictEqual(decision.shouldPoll, true);
    assert.strictEqual(decision.action, 'short_poll');
    assert.strictEqual(decision.intervalMs, 10000);
  });

  // 7. Scheduled call 5 minutes past: zero polling (outside [-2m, +3m])
  test('7. Zero polling when call is more than 3 minutes past', () => {
    const decision = PollingScheduler.evaluate({
      appState: 'active',
      scheduledCallTime: callTime,
      now: timeAt(-300), // 5 mins after call
    });

    assert.strictEqual(decision.shouldPoll, false);
    assert.strictEqual(decision.action, 'none');
    assert.strictEqual(decision.intervalMs, null);
  });

  console.log(`\nPolling Scheduler Test Results: ${passed}/${total} passed\n`);
  return passed === total;
}

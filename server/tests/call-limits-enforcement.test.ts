import assert from 'assert';
import { CallLimitEnforcer } from '../src/coach/callLimitEnforcer.js';

/**
 * CALL LIMITS & TIME-GATED ENFORCEMENT SUITE (Fix #6)
 * Tests server-enforced limits with an injected clock:
 * - Returning user: soft wrap @ 360s, hard end @ 480s
 * - First-ever completed call: soft wrap @ 600s, hard end @ 720s
 * - Crisis exemption: +300s (5 min) extension, preventing premature cutoff
 * - Rejection of subsequent turns after hard end
 */
export async function runCallLimitsTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   CALL LIMITS & DURATION ENFORCEMENT SUITE (Fix #6)');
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

  const baseStartTime = new Date('2026-11-18T10:00:00.000Z');

  // Helper to simulate time elapsed from baseStartTime
  function timeAt(secondsElapsed: number): Date {
    return new Date(baseStartTime.getTime() + secondsElapsed * 1000);
  }

  // 1. Returning user normal turn (<360s)
  test('1. Returning user under soft limit (<360s) proceeds normally', () => {
    const decision = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(200),
      completedCallsCount: 3,
      isCrisis: false,
    });

    assert.strictEqual(decision.allowed, true);
    assert.strictEqual(decision.wrap_up, false);
    assert.strictEqual(decision.end, false);
    assert.strictEqual(decision.elapsedSeconds, 200);
    assert.strictEqual(decision.softLimitSeconds, 360);
    assert.strictEqual(decision.hardLimitSeconds, 480);
    assert.strictEqual(decision.promptInstruction, undefined);
  });

  // 2. Returning user soft wrap (>=360s, <480s)
  test('2. Returning user at/over soft limit (>=360s) triggers wrap_up=true with prompt instruction', () => {
    const decision = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(365),
      completedCallsCount: 1,
      isCrisis: false,
    });

    assert.strictEqual(decision.allowed, true);
    assert.strictEqual(decision.wrap_up, true);
    assert.strictEqual(decision.end, false);
    assert.strictEqual(decision.elapsedSeconds, 365);
    assert.strictEqual(typeof decision.promptInstruction, 'string');
    assert.strictEqual(decision.promptInstruction?.includes('WRAP-UP REQUIRED'), true);
  });

  // 3. Returning user hard end (>=480s) - Final goodbye turn
  test('3. Returning user at/over hard limit (>=480s) returns final goodbye turn with end=true', () => {
    const decision = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(480),
      completedCallsCount: 2,
      isCrisis: false,
    });

    assert.strictEqual(decision.allowed, true);
    assert.strictEqual(decision.wrap_up, true);
    assert.strictEqual(decision.end, true);
    assert.strictEqual(decision.isFinalTurn, true);
    assert.strictEqual(decision.elapsedSeconds, 480);
    assert.strictEqual(decision.promptInstruction?.includes('CALL TERMINATION REQUIRED'), true);
  });

  // 4. Subsequent turn after hard end is rejected
  test('4. Subsequent turn after hard end is strictly rejected', () => {
    const decision = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(485),
      completedCallsCount: 2,
      isCrisis: false,
      isAlreadyEnded: true,
    });

    assert.strictEqual(decision.allowed, false);
    assert.strictEqual(decision.end, true);
    assert.strictEqual(typeof decision.errorMessage, 'string');
  });

  // 5. First-ever call has extended limits (600s soft wrap, 720s hard end)
  test('5. First-ever completed call (completedCallsCount=0) extends limits to 600s and 720s', () => {
    // At 400s: returning user would be in wrap-up, but first call is still normal
    const decisionAt400 = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(400),
      completedCallsCount: 0,
      isCrisis: false,
    });
    assert.strictEqual(decisionAt400.allowed, true);
    assert.strictEqual(decisionAt400.wrap_up, false);
    assert.strictEqual(decisionAt400.end, false);
    assert.strictEqual(decisionAt400.softLimitSeconds, 600);
    assert.strictEqual(decisionAt400.hardLimitSeconds, 720);

    // At 610s: first call triggers soft wrap
    const decisionAt610 = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(610),
      completedCallsCount: 0,
      isCrisis: false,
    });
    assert.strictEqual(decisionAt610.allowed, true);
    assert.strictEqual(decisionAt610.wrap_up, true);
    assert.strictEqual(decisionAt610.end, false);

    // At 720s: first call triggers final goodbye turn
    const decisionAt720 = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(720),
      completedCallsCount: 0,
      isCrisis: false,
    });
    assert.strictEqual(decisionAt720.allowed, true);
    assert.strictEqual(decisionAt720.wrap_up, true);
    assert.strictEqual(decisionAt720.end, true);
  });

  // 6. Crisis exemption: allows +5 minutes (300s) extra duration
  test('6. Crisis exemption extends soft and hard limits by +300s (+5 minutes)', () => {
    // Returning user at 480s would normally be hard-ended; under crisis, they are still allowed!
    const decisionAt480Crisis = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(480),
      completedCallsCount: 5,
      isCrisis: true,
    });
    assert.strictEqual(decisionAt480Crisis.allowed, true);
    assert.strictEqual(decisionAt480Crisis.wrap_up, false);
    assert.strictEqual(decisionAt480Crisis.end, false);
    assert.strictEqual(decisionAt480Crisis.softLimitSeconds, 660); // 360 + 300
    assert.strictEqual(decisionAt480Crisis.hardLimitSeconds, 780); // 480 + 300

    // At 660s in crisis: soft wrap triggers
    const decisionAt660Crisis = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(660),
      completedCallsCount: 5,
      isCrisis: true,
    });
    assert.strictEqual(decisionAt660Crisis.allowed, true);
    assert.strictEqual(decisionAt660Crisis.wrap_up, true);
    assert.strictEqual(decisionAt660Crisis.end, false);

    // At 780s in crisis: hard end triggers
    const decisionAt780Crisis = CallLimitEnforcer.evaluateLimits({
      callStartedAt: baseStartTime,
      now: timeAt(780),
      completedCallsCount: 5,
      isCrisis: true,
    });
    assert.strictEqual(decisionAt780Crisis.allowed, true);
    assert.strictEqual(decisionAt780Crisis.wrap_up, true);
    assert.strictEqual(decisionAt780Crisis.end, true);
  });

  console.log(`\nCall Limits Test Results: ${passed}/${total} passed\n`);
  return passed === total;
}

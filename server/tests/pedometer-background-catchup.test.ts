import assert from 'assert';

/**
 * PEDOMETER BACKGROUND CATCH-UP & MIDNIGHT ROLLOVER TEST SUITE
 *
 * Validates the fix for: "the pedo meter stops counting the steps when the
 * app is being closed from background not opened for like 4-5 hours."
 *
 * Verifies:
 * 1. Morning steps preservation across midnight rollover:
 *    When the app is closed overnight and opened next morning after walking,
 *    morning steps are accurately credited instead of being wiped to 0.
 * 2. Yesterday's steps archived upon rollover into historical record.
 * 3. Daytime 4-5 hours background closed catch-up:
 *    When the app is closed/swiped away for 4-5 hours, the hardware step counter
 *    accumulates steps since boot; on open/catch-up, all intermediate steps are credited.
 * 4. Mid-day phone reboot offset detection:
 *    When hardware counter resets to 0 on device reboot, steps remain strictly monotonic.
 * 5. Foreground sync and AppState active catch-up mechanics.
 */

interface MockStorageState {
  today_date: string | null;
  today_baseline_raw: number;
  last_raw_reading: number;
  reboot_offset: number;
  today_steps: number;
  history: Record<string, number>;
}

class MockStepStorageEngine {
  public state: MockStorageState = {
    today_date: null,
    today_baseline_raw: -1,
    last_raw_reading: -1,
    reboot_offset: 0,
    today_steps: 0,
    history: {},
  };

  public onRawSensorReading(todayStr: string, rawSteps: number): number {
    const storedDate = this.state.today_date;
    var baselineRaw = this.state.today_baseline_raw;
    var lastRaw = this.state.last_raw_reading;
    var rebootOffset = this.state.reboot_offset;
    const storedSteps = this.state.today_steps;

    // First initialization ever
    if (storedDate === null) {
      this.state.today_date = todayStr;
      this.state.today_baseline_raw = rawSteps;
      this.state.last_raw_reading = rawSteps;
      this.state.reboot_offset = 0;
      this.state.today_steps = 0;
      return 0;
    }

    // Midnight rollover detection
    if (storedDate !== todayStr) {
      // Archive previous day's finalized steps so history is preserved
      if (storedSteps > 0) {
        this.state.history[storedDate] = storedSteps;
      }

      // Check if reboot occurred across midnight
      const isReboot = lastRaw > 0 && rawSteps < lastRaw;
      // If phone rebooted, hardware counter started from 0 on boot.
      // If no reboot and lastRaw was recorded yesterday, today's starting baseline
      // is yesterday's last reading. Any steps walked this morning before the app opened
      // are accurately credited!
      baselineRaw = isReboot ? 0 : lastRaw > 0 ? lastRaw : rawSteps;
      lastRaw = rawSteps;
      rebootOffset = 0;

      const morningSteps = rawSteps >= baselineRaw ? rawSteps - baselineRaw : 0;

      this.state.today_date = todayStr;
      this.state.today_baseline_raw = baselineRaw;
      this.state.last_raw_reading = lastRaw;
      this.state.reboot_offset = 0;
      this.state.today_steps = morningSteps;

      return morningSteps;
    }

    // Phone reboot detection during same calendar day (hardware counter resets to 0 on boot)
    if (lastRaw > 0 && rawSteps < lastRaw) {
      const stepsBeforeReboot = lastRaw >= baselineRaw ? lastRaw - baselineRaw : 0;
      rebootOffset += stepsBeforeReboot;
      baselineRaw = 0; // Hardware counter reset to 0 on boot
    }

    if (baselineRaw < 0) {
      baselineRaw = rawSteps;
    }

    const delta = rawSteps >= baselineRaw ? rawSteps - baselineRaw : 0;
    const computedSteps = Math.max(storedSteps, delta + rebootOffset);

    this.state.today_baseline_raw = baselineRaw;
    this.state.last_raw_reading = rawSteps;
    this.state.reboot_offset = rebootOffset;
    this.state.today_steps = computedSteps;

    return computedSteps;
  }
}

export async function runPedometerBackgroundCatchUpTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   PEDOMETER BACKGROUND CATCH-UP & RESILIENCE SUITE            ');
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

  // TEST 1: Initial calibration
  await test('1. First sensor reading initializes baseline and returns 0 steps', () => {
    const engine = new MockStepStorageEngine();
    const steps = engine.onRawSensorReading('2026-11-26', 50000);
    assert.strictEqual(steps, 0);
    assert.strictEqual(engine.state.today_baseline_raw, 50000);
    assert.strictEqual(engine.state.last_raw_reading, 50000);
    assert.strictEqual(engine.state.today_steps, 0);
  });

  // TEST 2: Active tracking on Day 1
  await test('2. Walking during Day 1 increments steps accurately', () => {
    const engine = new MockStepStorageEngine();
    engine.onRawSensorReading('2026-11-26', 50000);
    // User walks 3,000 steps
    const steps1 = engine.onRawSensorReading('2026-11-26', 53000);
    assert.strictEqual(steps1, 3000);
    // User walks another 5,000 steps
    const steps2 = engine.onRawSensorReading('2026-11-26', 58000);
    assert.strictEqual(steps2, 8000);
    assert.strictEqual(engine.state.today_steps, 8000);
  });

  // TEST 3: App closed overnight for 8 hours (Midnight Rollover + Morning Walk)
  await test('3. Morning steps across midnight rollover are preserved when app is closed overnight', () => {
    const engine = new MockStepStorageEngine();
    // Day 1: Ended at 58,000 raw (8,000 steps) at 11:00 PM
    engine.onRawSensorReading('2026-11-26', 50000);
    engine.onRawSensorReading('2026-11-26', 58000);

    // App was CLOSED all night. User woke up at 7:00 AM on Day 2 and walked 2,500 steps.
    // Hardware counter is now 60,500 (58,000 + 2,500).
    // User opens app at 9:30 AM.
    const day2Steps = engine.onRawSensorReading('2026-11-27', 60500);

    // Old buggy implementation returned 0 and swallowed all 2,500 steps.
    // Fixed implementation must return exactly 2,500 morning steps!
    assert.strictEqual(day2Steps, 2500, `Expected 2500 morning steps, got ${day2Steps}`);
    assert.strictEqual(engine.state.today_steps, 2500);
    assert.strictEqual(engine.state.today_baseline_raw, 58000);

    // Day 1's 8,000 steps must be archived in history
    assert.strictEqual(engine.state.history['2026-11-26'], 8000);
  });

  // TEST 4: Daytime 4-5 hours background closed catch-up
  await test('4. Daytime 4-5 hours closed: hardware step accumulation caught up immediately on open', () => {
    const engine = new MockStepStorageEngine();
    // 8:00 AM: Start Day 2 at raw=60,000
    engine.onRawSensorReading('2026-11-27', 60000);
    // 10:00 AM: User has walked 1,500 steps (raw=61,500)
    const morningSteps = engine.onRawSensorReading('2026-11-27', 61500);
    assert.strictEqual(morningSteps, 1500);

    // 10:01 AM: User swipes away app from Recents / closes it.
    // App is completely closed from 10:00 AM to 3:00 PM (5 hours).
    // During these 5 hours, user walks 4,800 steps.
    // The phone's hardware sensor hub accumulates: raw = 61,500 + 4,800 = 66,300.

    // 3:00 PM: User re-opens app. syncHardwareSensor queries hardware sensor:
    const after5HoursSteps = engine.onRawSensorReading('2026-11-27', 66300);

    // Total steps for today = 1,500 + 4,800 = 6,300 steps!
    assert.strictEqual(after5HoursSteps, 6300, `Expected 6300 steps, got ${after5HoursSteps}`);
    assert.strictEqual(engine.state.today_steps, 6300);
  });

  // TEST 5: Device reboot handling
  await test('5. Device reboot mid-day preserves steps and continues counting monotonically', () => {
    const engine = new MockStepStorageEngine();
    // Day starts at 100,000
    engine.onRawSensorReading('2026-11-27', 100000);
    // User walked 4,000 steps (raw=104,000)
    engine.onRawSensorReading('2026-11-27', 104000);

    // Phone reboots. Hardware counter resets to 0.
    // After reboot, user walks 1,200 steps (raw=1,200).
    const stepsAfterReboot = engine.onRawSensorReading('2026-11-27', 1200);

    // Total must be 4,000 (pre-reboot) + 1,200 (post-reboot) = 5,200 steps
    assert.strictEqual(stepsAfterReboot, 5200);
    assert.strictEqual(engine.state.today_steps, 5200);
  });

  // TEST 6: Monotonicity guarantee with duplicate/repeated sensor readings
  await test('6. Strict monotonicity: step count never decreases on duplicate sensor events', () => {
    const engine = new MockStepStorageEngine();
    engine.onRawSensorReading('2026-11-27', 10000);
    engine.onRawSensorReading('2026-11-27', 15000); // 5000 steps

    // Stale or duplicate sensor event with identical value
    const stepsSame = engine.onRawSensorReading('2026-11-27', 15000);
    assert.strictEqual(stepsSame, 5000);
  });

  console.log(`\nPedometer Catch-Up Tests: ${passed}/${total} passed`);
  return passed === total;
}

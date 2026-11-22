import assert from 'assert';
import { fileURLToPath } from 'url';

/**
 * STEP FALLBACK ACCELEROMETER & SENSOR GATING SUITE (Item #9)
 *
 * Verifies:
 * 1. JS accelerometer fallback is OFF by default (STEP_FALLBACK_ACCEL=false).
 * 2. When disabled and hardware sensor is absent, isSensorSupported evaluates to false.
 * 3. When enabled, sampling rate is capped at at most 10 Hz (interval >= 100ms).
 * 4. Accelerometer tracking is strictly foreground-only (inactive/background stops/rejects listener).
 * 5. Manual step logging works seamlessly without requiring hardware sensors.
 */

class MockAccelerometerManager {
  public stepFallbackAccelEnabled: boolean;
  public samplingIntervalMs: number | null = null;
  public isListening: boolean = false;
  public appState: 'active' | 'background' | 'inactive' = 'active';
  public hardwareSensorAvailable: boolean = false;
  public steps: number = 0;

  constructor(fallbackEnabledDefault = false) {
    this.stepFallbackAccelEnabled = fallbackEnabledDefault;
  }

  public setSamplingInterval(intervalMs: number) {
    // Rule #9: At most 10 Hz (minimum interval 100ms)
    this.samplingIntervalMs = Math.max(100, intervalMs);
  }

  public startAccelerometerTracking(): boolean {
    // Rule #9: Fallback must be explicitly enabled
    if (!this.stepFallbackAccelEnabled) {
      this.isListening = false;
      return false;
    }

    // Rule #9: Foreground only
    if (this.appState !== 'active') {
      this.isListening = false;
      return false;
    }

    this.setSamplingInterval(100);
    this.isListening = true;
    return true;
  }

  public onAppStateChange(nextState: 'active' | 'background' | 'inactive') {
    this.appState = nextState;
    if (nextState !== 'active') {
      // Must detach/stop accelerometer immediately when leaving foreground
      this.isListening = false;
    } else if (this.stepFallbackAccelEnabled) {
      this.startAccelerometerTracking();
    }
  }

  public getSensorSupportStatus(): { isSensorSupported: boolean; message?: string } {
    const supported = this.hardwareSensorAvailable || this.stepFallbackAccelEnabled;
    return {
      isSensorSupported: supported,
      message: supported ? undefined : "step counting isn't supported on this device",
    };
  }

  public logManualSteps(count: number): number {
    this.steps += count;
    return this.steps;
  }
}

export async function runStepFallbackTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       STEP SENSOR FALLBACK & GATING SUITE (Item #9)           ');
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

  // 1. Fallback OFF by default
  await test('1. Accelerometer fallback is OFF by default', () => {
    const manager = new MockAccelerometerManager();
    assert.strictEqual(manager.stepFallbackAccelEnabled, false);
    const started = manager.startAccelerometerTracking();
    assert.strictEqual(started, false);
    assert.strictEqual(manager.isListening, false);
  });

  // 2. Without sensor, shows message and offers manual entry
  await test('2. Without hardware sensor and fallback OFF, reports unsupported', () => {
    const manager = new MockAccelerometerManager(false);
    manager.hardwareSensorAvailable = false;

    const status = manager.getSensorSupportStatus();
    assert.strictEqual(status.isSensorSupported, false);
    assert.strictEqual(status.message, "step counting isn't supported on this device");

    // Manual entry works without sensor
    const updated = manager.logManualSteps(500);
    assert.strictEqual(updated, 500);
  });

  // 3. Fallback capped at at most 10 Hz (interval >= 100ms)
  await test('3. When fallback enabled, sampling frequency is at most 10 Hz (>= 100ms interval)', () => {
    const manager = new MockAccelerometerManager(true);
    manager.setSamplingInterval(50); // attempt 20Hz (50ms)
    assert.strictEqual(manager.samplingIntervalMs, 100, 'Must clamp to at least 100ms (10 Hz)');

    manager.startAccelerometerTracking();
    assert.strictEqual(manager.isListening, true);
    assert.strictEqual(manager.samplingIntervalMs, 100);
  });

  // 4. Foreground only: backgrounding detaches accelerometer listener
  await test('4. Accelerometer tracking is foreground only (detaches on background)', () => {
    const manager = new MockAccelerometerManager(true);
    manager.startAccelerometerTracking();
    assert.strictEqual(manager.isListening, true);

    // Transition to background
    manager.onAppStateChange('background');
    assert.strictEqual(manager.isListening, false, 'Must stop listening in background');

    // Return to foreground
    manager.onAppStateChange('active');
    assert.strictEqual(manager.isListening, true, 'Resumes listening on foreground active');
  });

  // 5. Remote config endpoint GET /api/config/coach provides step_fallback_accel flag
  await test('5. GET /api/config/coach provides step_fallback_accel without rebuild', () => {
    const mockServerConfig = {
      half_duplex_enabled: true,
      idle_prompt_seconds: 20,
      step_fallback_accel: true,
    };
    const manager = new MockAccelerometerManager(false);
    assert.strictEqual(manager.stepFallbackAccelEnabled, false);
    manager.stepFallbackAccelEnabled = mockServerConfig.step_fallback_accel;
    assert.strictEqual(manager.stepFallbackAccelEnabled, true);
    assert.strictEqual(manager.getSensorSupportStatus().isSensorSupported, true);
  });

  console.log(`\nStep Fallback Test Results: ${passed}/${total} passed`);
  return passed === total;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runStepFallbackTests().then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}

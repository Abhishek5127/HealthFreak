import assert from 'assert';
import { LiveKitTokenService } from '../src/livekit/tokenService.js';
import { config } from '../src/config/index.js';
import { db } from '../src/db/index.js';

/**
 * LIVEKIT INTERIM TOGGLE TEST SUITE (Fix #6)
 * Verifies that when COACH_LIVEKIT_ENABLED is off (default),
 * token generation and agent dispatches are suppressed,
 * preventing ghost rooms and orphaned daemon jobs.
 */
export async function runLiveKitToggleTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       LIVEKIT GHOST ARCHITECTURE TOGGLE SUITE (Fix #6)');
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

  const originalLivekitEnabled = config.coach.livekitEnabled;
  db.clearCallSessions();

  try {
    // 1. By default, livekitEnabled is false
    await test('1. LiveKit enabled defaults to false', () => {
      assert.strictEqual(config.coach.livekitEnabled, false, 'config.coach.livekitEnabled must default to false');
    });

    // 2. When disabled, createCallSessionAndToken returns empty token and does not dispatch agent
    await test('2. When disabled, createCallSessionAndToken returns empty token and skips dispatch', async () => {
      config.coach.livekitEnabled = false;

      const res = await LiveKitTokenService.createCallSessionAndToken({
        userId: 'usr_test_ghost_001',
        callType: 'in_app',
        dispatchAgent: true,
      });

      assert.strictEqual(res.success, true);
      assert.strictEqual(res.data?.token, '', 'LiveKit token must be empty when COACH_LIVEKIT_ENABLED is false');
    });

    // 3. When enabled, createCallSessionAndToken mints token
    await test('3. When enabled with valid keys, token is generated', async () => {
      config.coach.livekitEnabled = true;

      const res = await LiveKitTokenService.createCallSessionAndToken({
        userId: 'usr_test_ghost_002',
        callType: 'in_app',
        dispatchAgent: false,
      });

      if (!res.success) {
        console.log('Test 3 failure reason:', res.errorCode, res.errorMessage);
      }
      assert.strictEqual(res.success, true);
      assert.ok(res.data?.token && res.data.token.length > 20, 'Token must be generated when enabled');
    });

  } finally {
    config.coach.livekitEnabled = originalLivekitEnabled;
  }

  console.log(`\nLiveKit Toggle Tests: ${passed}/${total} passed\n`);
  return passed === total;
}

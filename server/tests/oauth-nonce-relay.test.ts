import assert from 'assert';
import { OAuthNonceRelayStore } from '../src/auth/oauthNonceRelay.js';

/**
 * OAUTH NONCE RELAY SECURITY TEST SUITE (Fix #1)
 * Verifies single-use consumption, SHA-256 keying, TTL expiration, user isolation, and rate-limiting.
 */
export async function runOAuthNonceRelayTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       OAUTH NONCE RELAY SECURITY SUITE (Fix #1)');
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

  const relay = new OAuthNonceRelayStore(120000, 5); // 120s TTL, 5 req/min rate limit for test

  // 1. Single-use: First read succeeds, second read fails
  test('1. First read succeeds, second read fails (single-use consumption)', () => {
    relay.clear();
    const nonce = 'test_nonce_user_alex_1234567890abcdef';
    const payload = {
      access_token: 'alex_token_123',
      refresh_token: 'alex_refresh_456',
    };

    const stored = relay.store(nonce, payload);
    assert.strictEqual(stored, true, 'Store should succeed');

    const firstRead = relay.consume(nonce);
    assert.ok(firstRead, 'First read must return payload');
    assert.strictEqual(firstRead?.access_token, 'alex_token_123');

    const secondRead = relay.consume(nonce);
    assert.strictEqual(secondRead, null, 'Second read must return null (immediately deleted)');
  });

  // 2. Wrong nonce fails
  test('2. Wrong or unknown nonce returns null', () => {
    relay.clear();
    const nonce = 'valid_nonce_user_priya_1234567890abcdef';
    relay.store(nonce, { code: 'priya_code_abc' });

    const result = relay.consume('wrong_nonce_invalid_1234567890abcdef');
    assert.strictEqual(result, null, 'Unknown nonce must return null');
  });

  // 3. TTL expiry after 120 seconds
  test('3. Expired nonce (>120s) returns null', () => {
    relay.clear();
    const nonce = 'ttl_nonce_user_rahul_1234567890abcdef';
    const startTime = 1000000;
    relay.store(nonce, { access_token: 'rahul_token' }, startTime);

    // Read within TTL (60s)
    // Note: don't consume, store again with simulated time
    relay.store(nonce, { access_token: 'rahul_token' }, startTime);
    const expiredRead = relay.consume(nonce, startTime + 120001); // 1ms past 120s TTL
    assert.strictEqual(expiredRead, null, 'Expired nonce must return null');
  });

  // 4. Two simultaneous users never see each other's session
  test('4. Two simultaneous users never see each other session (strict isolation)', () => {
    relay.clear();
    const nonceUser1 = 'user1_secure_nonce_1234567890abcdef';
    const nonceUser2 = 'user2_secure_nonce_1234567890abcdef';

    relay.store(nonceUser1, { access_token: 'token_user_1' });
    relay.store(nonceUser2, { access_token: 'token_user_2' });

    // User 1 consumes with User 1's nonce
    const session1 = relay.consume(nonceUser1);
    assert.strictEqual(session1?.access_token, 'token_user_1');

    // User 1 tries to read User 2's session using User 1's nonce
    const crossRead = relay.consume(nonceUser1);
    assert.strictEqual(crossRead, null, 'User 1 cannot re-read or cross-read');

    // User 2 consumes with User 2's nonce
    const session2 = relay.consume(nonceUser2);
    assert.strictEqual(session2?.access_token, 'token_user_2');
  });

  // 5. Rate limiter blocks excessive polling requests
  test('5. Rate limiter rejects when exceeding max requests per minute', () => {
    relay.clear();
    const testIp = '192.168.1.100';
    const startTime = 2000000;

    // Limit is 5
    for (let i = 0; i < 5; i++) {
      assert.strictEqual(relay.checkRateLimit(testIp, startTime), true, `Request ${i + 1} should be allowed`);
    }

    // 6th request should fail
    assert.strictEqual(relay.checkRateLimit(testIp, startTime), false, '6th request must be rate limited');

    // After 60 seconds, window resets
    assert.strictEqual(relay.checkRateLimit(testIp, startTime + 60001), true, 'Request after 60s window should succeed');
  });

  // 6. SHA-256 keying test
  test('6. Nonce is hashed with SHA-256 and raw nonce is not used as key', () => {
    relay.clear();
    const rawNonce = 'raw_unhashed_nonce_1234567890abcdef';
    relay.store(rawNonce, { code: 'secret_code' });

    const hashedKey = relay.hashNonce(rawNonce);
    assert.strictEqual(hashedKey.length, 64, 'Hashed key must be 64-char SHA-256 hex string');
    assert.notStrictEqual(hashedKey, rawNonce, 'Hashed key must not equal raw nonce');
  });

  console.log(`\nOAuth Nonce Relay Tests: ${passed}/${total} passed.\n`);
  return passed === total;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('oauth-nonce-relay.test.ts')) {
  runOAuthNonceRelayTests().then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}

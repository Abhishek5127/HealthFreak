import assert from 'assert';
import express, { Request, Response } from 'express';
import http from 'http';
import { isValidImageMagicBytes } from '../src/nutrition/imageValidator.js';
import { MealAnalysisLimiter, mealAnalysisLimiter } from '../src/nutrition/mealRateLimiter.js';
import { mealRouter, getLegacyMealJsonCount, resetLegacyMealJsonCountForTesting } from '../src/routes/mealRoutes.js';
import { getCoachHmacSecret } from '../src/config/secrets.js';

/**
 * MEAL SCANNER SECURITY TEST SUITE (Fix #3, #14, #15)
 * Verifies:
 * 1. Image magic-byte validation (JPEG, PNG, WebP vs malicious/corrupt).
 * 2. Concurrency limiting (max 3 concurrent -> 4th gets 429 Retry-After: 5).
 * 3. User rate limiting (max 10 analyses/min/user).
 * 4. End-to-end HTTP tests:
 *    - Unauthenticated request is rejected with 401.
 *    - Payload > 4MB is rejected with 400.
 *    - Corrupted / invalid magic bytes rejected with 400.
 *    - Exhausted concurrency returns 429 with Retry-After header.
 */
export async function runMealScannerSecurityTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('    MEAL SCANNER SECURITY & CONCURRENCY SUITE (Fix #3, #14, #15)');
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

  // Unit 1: Magic Byte Validation
  await test('1. Magic byte validator correctly identifies JPEG, PNG, WebP and rejects invalid data', () => {
    // Valid JPEG header
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    assert.strictEqual(isValidImageMagicBytes(validJpeg).valid, true);
    assert.strictEqual(isValidImageMagicBytes(validJpeg).format, 'jpeg');

    // Valid PNG header
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    assert.strictEqual(isValidImageMagicBytes(validPng).valid, true);
    assert.strictEqual(isValidImageMagicBytes(validPng).format, 'png');

    // Valid WebP header: 'RIFF' + 4 bytes size + 'WEBP'
    const validWebp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, // RIFF
      0x20, 0x00, 0x00, 0x00, // size
      0x57, 0x45, 0x42, 0x50, // WEBP
      0x56, 0x50, 0x38, 0x20  // VP8
    ]);
    assert.strictEqual(isValidImageMagicBytes(validWebp).valid, true);
    assert.strictEqual(isValidImageMagicBytes(validWebp).format, 'webp');

    // Malicious text / executable disguised as image
    const fakeImage = Buffer.from('<?php echo "evil payload"; ?>');
    assert.strictEqual(isValidImageMagicBytes(fakeImage).valid, false);

    // Empty or short buffer
    assert.strictEqual(isValidImageMagicBytes(Buffer.alloc(0)).valid, false);
    assert.strictEqual(isValidImageMagicBytes(Buffer.from([0x01, 0x02])).valid, false);
  });

  // Unit 2: Concurrency & Rate Limiter Logic
  await test('2. Concurrency limiter strictly caps at 3 concurrent requests and recovers on release', () => {
    const limiter = new MealAnalysisLimiter(3, 10);

    // Acquire 3 slots
    assert.strictEqual(limiter.acquireConcurrencySlot(), true, 'Slot 1 should be acquired');
    assert.strictEqual(limiter.acquireConcurrencySlot(), true, 'Slot 2 should be acquired');
    assert.strictEqual(limiter.acquireConcurrencySlot(), true, 'Slot 3 should be acquired');

    // 4th slot must fail
    assert.strictEqual(limiter.acquireConcurrencySlot(), false, 'Slot 4 must be rejected (concurrency max 3)');

    // Release 1 slot
    limiter.releaseConcurrencySlot();
    assert.strictEqual(limiter.acquireConcurrencySlot(), true, 'Slot 3 should now be available again');

    // Clean up
    limiter.releaseConcurrencySlot();
    limiter.releaseConcurrencySlot();
    limiter.releaseConcurrencySlot();
    assert.strictEqual(limiter.getActiveConcurrentCount(), 0);
  });

  await test('3. Per-user rate limiter enforces 10 requests per minute', () => {
    const limiter = new MealAnalysisLimiter(3, 10);
    const userId = 'usr_test_rate_limit_001';

    for (let i = 1; i <= 10; i++) {
      const res = limiter.checkUserRateLimit(userId);
      assert.strictEqual(res.allowed, true, `Request ${i} should be allowed`);
    }

    const eleventh = limiter.checkUserRateLimit(userId);
    assert.strictEqual(eleventh.allowed, false, '11th request in same window must be rate limited');
  });

  // HTTP Integration Tests
  const app = express();
  app.use(express.json());
  app.use('/api/meals', mealRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 4. Unauthenticated request gets 401
    await test('4. HTTP: Unauthenticated request to /api/meals/analyze is rejected with 401', async () => {
      const res = await fetch(`${baseUrl}/api/meals/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.success, false);
      assert.ok(data.error.includes('Missing Authorization header'));
    });

    // 5. 4th concurrent request returns 429 with Retry-After: 5
    await test('5. HTTP: When 3 slots are occupied, /api/meals/analyze responds 429 with Retry-After: 5', async () => {
      // Force 3 slots occupied in the shared limiter
      mealAnalysisLimiter.reset();
      mealAnalysisLimiter.acquireConcurrencySlot();
      mealAnalysisLimiter.acquireConcurrencySlot();
      mealAnalysisLimiter.acquireConcurrencySlot();

      // Note: We use test synthetic auth header allowed in test mode
      process.env.NODE_ENV = 'test';
      const res = await fetch(`${baseUrl}/api/meals/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'usr_test_client_001',
        },
        body: JSON.stringify({}),
      });

      assert.strictEqual(res.status, 429);
      assert.strictEqual(res.headers.get('retry-after'), '5');
      const data = await res.json();
      assert.strictEqual(data.retryAfter, 5);
      assert.ok(data.error.includes('Maximum concurrent meal analyses (3) reached'));

      // Clean up slots
      mealAnalysisLimiter.reset();
    });

    // 6. Magic byte failure returns 400
    await test('6. HTTP: Request with corrupted/non-image magic bytes returns 400', async () => {
      mealAnalysisLimiter.reset();
      process.env.NODE_ENV = 'test';

      const invalidPayload = {
        imageBase64: Buffer.from('NOT_AN_IMAGE_CONTENT_HERE').toString('base64'),
        mimeType: 'image/jpeg',
      };

      const res = await fetch(`${baseUrl}/api/meals/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'usr_test_client_002',
        },
        body: JSON.stringify(invalidPayload),
      });

      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.success, false);
      assert.ok(data.error.includes('Magic byte validation failed'));
    });

    // 7. Payload exceeding 4MB returns 400 or 413
    await test('7. HTTP: Payload exceeding 4MB limit is rejected with 400 or 413', async () => {
      mealAnalysisLimiter.reset();
      process.env.NODE_ENV = 'test';

      // 4.5 MB buffer of zeroes
      const hugeBuffer = Buffer.alloc(4.5 * 1024 * 1024);
      // Put valid JPEG start so it only fails on size check
      hugeBuffer[0] = 0xff;
      hugeBuffer[1] = 0xd8;
      hugeBuffer[2] = 0xff;

      const res = await fetch(`${baseUrl}/api/meals/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'usr_test_client_003',
        },
        body: JSON.stringify({
          imageBase64: hugeBuffer.toString('base64'),
          mimeType: 'image/jpeg',
        }),
      });

      assert.ok(
        [400, 413].includes(res.status),
        `Status ${res.status} should be 400 (Multer/Validator rejection) or 413 (Payload Too Large)`
      );
    });

    // 8. Legacy meal json upload increments counter and is reflected on /api/meals/legacy-stats
    await test('8. HTTP: Legacy base64 upload increments legacyMealJsonUsageCounter and is reported on /api/meals/legacy-stats', async () => {
      mealAnalysisLimiter.reset();
      resetLegacyMealJsonCountForTesting();
      delete process.env.ALLOW_LEGACY_MEAL_JSON;
      process.env.NODE_ENV = 'test';

      const initialCount = getLegacyMealJsonCount();
      assert.strictEqual(initialCount, 0);

      // Send a base64 request with bad magic bytes to trigger count increment before validator
      const res = await fetch(`${baseUrl}/api/meals/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'usr_test_client_legacy_001',
        },
        body: JSON.stringify({
          imageBase64: Buffer.from('TEST_BASE64_DATA').toString('base64'),
          mimeType: 'image/jpeg',
        }),
      });

      // The count should have incremented
      assert.strictEqual(getLegacyMealJsonCount(), 1);

      // Check stats endpoint without admin key -> 401
      const unauthStatsRes = await fetch(`${baseUrl}/api/meals/legacy-stats`);
      assert.strictEqual(unauthStatsRes.status, 401);

      // Check stats endpoint with admin key -> 200
      const statsRes = await fetch(`${baseUrl}/api/meals/legacy-stats`, {
        headers: { 'x-internal-admin-key': getCoachHmacSecret() },
      });
      assert.strictEqual(statsRes.status, 200);
      const statsData = await statsRes.json();
      assert.strictEqual(statsData.legacy_uses, 1);
      assert.strictEqual(statsData.allow_legacy, true);
    });

    // 9. When ALLOW_LEGACY_MEAL_JSON=false, legacy base64 upload is rejected with 400
    await test('9. HTTP: When ALLOW_LEGACY_MEAL_JSON=false, legacy base64 upload is rejected with 400', async () => {
      mealAnalysisLimiter.reset();
      process.env.ALLOW_LEGACY_MEAL_JSON = 'false';
      process.env.NODE_ENV = 'test';

      const res = await fetch(`${baseUrl}/api/meals/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'usr_test_client_legacy_002',
        },
        body: JSON.stringify({
          imageBase64: Buffer.from('TEST_BASE64_DATA').toString('base64'),
          mimeType: 'image/jpeg',
        }),
      });

      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.success, false);
      assert.ok(data.error.includes('Legacy JSON base64 meal upload is deprecated and disabled'));

      // Restore env
      delete process.env.ALLOW_LEGACY_MEAL_JSON;
    });

  } finally {
    server.close();
    mealAnalysisLimiter.reset();
  }

  console.log(`\nMeal Scanner Security Test Results: ${passed}/${total} passed\n`);
  return passed === total;
}

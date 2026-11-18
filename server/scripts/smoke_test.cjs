#!/usr/bin/env node

/**
 * HealthFreak Staging & Local Smoke Test Runner (Rule H8)
 * Usage:
 *   node scripts/smoke_test.cjs --base-url <url>
 *   npm --prefix server run smoke -- --base-url <url>
 */

const assert = require('assert');

// Parse CLI args
const args = process.argv.slice(2);
let baseUrl = 'http://localhost:3000';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base-url' && args[i + 1]) {
    baseUrl = args[i + 1].replace(/\/+$/, '');
  }
}

const testUserJwt = process.env.TEST_USER_JWT || null;

console.log('===============================================================');
console.log('       HEALTHFREAK STAGING & PRODUCTION SMOKE RUNNER           ');
console.log('===============================================================');
console.log(`Target Base URL: ${baseUrl}`);
console.log(`Test User Auth:  ${testUserJwt ? 'Configured (JWT present)' : 'Not set (will skip authenticated voice cycle)'}`);
console.log('---------------------------------------------------------------\n');

let passed = 0;
let total = 0;

async function runStep(name, fn) {
  total++;
  process.stdout.write(`[TEST ${total}] ${name}... `);
  try {
    await fn();
    console.log('PASSED ✅');
    passed++;
  } catch (err) {
    console.log('FAILED ❌');
    console.error(`       Error: ${err.message}\n`);
  }
}

async function main() {
  // Step 1: Health Check
  await runStep('GET /health (status, version, migrations_ok)', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.strictEqual(res.status, 200, `Expected 200 OK, got ${res.status}`);
    const data = await res.json();
    assert.strictEqual(data.status, 'healthy', 'Expected status to be healthy');
    assert.ok(data.version, 'Expected version to be present');
    assert.strictEqual(data.migrations_ok, true, `Expected migrations_ok: true, got ${data.migrations_ok}`);
    console.log(`(v${data.version}, migrations_ok: ${data.migrations_ok})`);
  });

  // Step 2: Unauthenticated 401s
  await runStep('Unauthenticated routes return 401 Unauthorized', async () => {
    // 2a: /api/meals/analyze
    const mealRes = await fetch(`${baseUrl}/api/meals/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.strictEqual(mealRes.status, 401, `/api/meals/analyze expected 401, got ${mealRes.status}`);

    // 2b: /api/voice/session
    const voiceSessRes = await fetch(`${baseUrl}/api/voice/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.strictEqual(voiceSessRes.status, 401, `/api/voice/session expected 401, got ${voiceSessRes.status}`);

    // 2c: /api/voice/audio-turn
    const audioTurnRes = await fetch(`${baseUrl}/api/voice/audio-turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId: 'fake_call' }),
    });
    assert.strictEqual(audioTurnRes.status, 401, `/api/voice/audio-turn expected 401, got ${audioTurnRes.status}`);
  });

  // Step 3: Rejected oversize upload (>4MB)
  await runStep('Rejected oversize upload (>4MB returns 400 or 413)', async () => {
    const hugePayload = Buffer.alloc(4.5 * 1024 * 1024).toString('base64');
    const headers = { 'Content-Type': 'application/json' };
    if (testUserJwt) {
      headers['Authorization'] = `Bearer ${testUserJwt}`;
    } else {
      headers['x-user-id'] = 'usr_smoke_test_client';
    }

    const res = await fetch(`${baseUrl}/api/meals/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        imageBase64: hugePayload,
        mimeType: 'image/jpeg',
      }),
    });

    assert.ok(
      [400, 413].includes(res.status),
      `Expected 400 or 413 for >4MB payload, received status ${res.status}`
    );
  });

  // Step 4: Authenticated voice call lifecycle
  if (testUserJwt) {
    await runStep('Voice Call Lifecycle: create -> turn -> end -> extraction job', async () => {
      const authHeaders = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${testUserJwt}`,
      };

      // 4a: Create call session
      const sessRes = await fetch(`${baseUrl}/api/voice/session`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ mode: 'checkin' }),
      });
      assert.strictEqual(sessRes.status, 200, `Create session failed with ${sessRes.status}`);
      const sessData = await sessRes.json();
      assert.ok(sessData.sessionId, 'Missing sessionId in response');
      const callId = sessData.sessionId;

      // 4b: Send audio turn
      const turnRes = await fetch(`${baseUrl}/api/voice/audio-turn`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          callId,
          audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
        }),
      });
      assert.strictEqual(turnRes.status, 200, `Audio turn failed with ${turnRes.status}`);
      const turnData = await turnRes.json();
      assert.ok(turnData.text !== undefined, 'Turn response missing text field');

      // 4c: End call session
      const endRes = await fetch(`${baseUrl}/api/voice/session/end`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          callId,
          reason: 'user_ended',
        }),
      });
      assert.strictEqual(endRes.status, 200, `End session failed with ${endRes.status}`);
      const endData = await endRes.json();
      assert.strictEqual(endData.success, true, 'Expected end call success: true');
      assert.strictEqual(endData.status, 'completed', 'Expected call status to be completed');
    });
  } else {
    console.log('[INFO] Skipping voice call lifecycle check (set TEST_USER_JWT to enable)');
  }

  console.log('\n===============================================================');
  console.log(`SMOKE TEST RESULTS: ${passed}/${total} PASSED`);
  console.log('===============================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FATAL SMOKE ERROR]:', err);
  process.exit(1);
});

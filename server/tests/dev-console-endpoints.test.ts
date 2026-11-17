import assert from 'assert';
import express from 'express';
import http from 'http';
import { voiceRouter } from '../src/routes/voiceRoutes.js';

/**
 * DEV CONSOLE ENDPOINTS TEST SUITE (Fix #20)
 * Verifies that /api/voice/console/* endpoints return 404 in production
 * or when ENABLE_DEV_ENDPOINTS is not set to 'true'.
 */
export async function runDevConsoleEndpointsTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       DEV CONSOLE ENDPOINTS SECURITY SUITE (Fix #20)');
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

  const app = express();
  app.use(express.json());
  app.use('/api/voice', voiceRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const originalNodeEnv = process.env.NODE_ENV;
  const originalEnableDev = process.env.ENABLE_DEV_ENDPOINTS;

  try {
    // 1. In production, /console/stop returns 404
    await test('1. Production environment strictly disables /api/voice/console/stop with 404', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ENABLE_DEV_ENDPOINTS = 'true';

      const res = await fetch(`${baseUrl}/api/voice/console/stop`, { method: 'POST' });
      assert.strictEqual(res.status, 404);
      const body = await res.json();
      assert.strictEqual(body.error, 'Not found');
    });

    // 2. In production, /console/start and /console/events return 404
    await test('2. Production environment strictly disables /api/voice/console/start and /console/events', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ENABLE_DEV_ENDPOINTS = 'true';

      const startRes = await fetch(`${baseUrl}/api/voice/console/start`, { method: 'POST' });
      assert.strictEqual(startRes.status, 404);

      const eventsRes = await fetch(`${baseUrl}/api/voice/console/events`, { method: 'GET' });
      assert.strictEqual(eventsRes.status, 404);
    });

    // 3. When ENABLE_DEV_ENDPOINTS is not 'true', endpoints return 404 even in non-production
    await test('3. Endpoints return 404 in non-production if ENABLE_DEV_ENDPOINTS is not "true"', async () => {
      process.env.NODE_ENV = 'development';
      delete process.env.ENABLE_DEV_ENDPOINTS;

      const stopRes = await fetch(`${baseUrl}/api/voice/console/stop`, { method: 'POST' });
      assert.strictEqual(stopRes.status, 404);

      process.env.ENABLE_DEV_ENDPOINTS = 'false';
      const startRes = await fetch(`${baseUrl}/api/voice/console/start`, { method: 'POST' });
      assert.strictEqual(startRes.status, 404);
    });

    // 4. When non-production AND ENABLE_DEV_ENDPOINTS === 'true', endpoints are reachable (not 404)
    await test('4. Endpoints are accessible when NODE_ENV!=production and ENABLE_DEV_ENDPOINTS="true"', async () => {
      process.env.NODE_ENV = 'development';
      process.env.ENABLE_DEV_ENDPOINTS = 'true';

      const stopRes = await fetch(`${baseUrl}/api/voice/console/stop`, { method: 'POST' });
      assert.notStrictEqual(stopRes.status, 404);
    });

  } finally {
    process.env.NODE_ENV = originalNodeEnv;
    process.env.ENABLE_DEV_ENDPOINTS = originalEnableDev;
    server.close();
  }

  console.log(`\nDev Console Endpoints Tests: ${passed}/${total} passed\n`);
  return passed === total;
}

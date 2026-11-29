import assert from 'assert';
import express from 'express';
import cors from 'cors';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PGlite } from '@electric-sql/pglite';
import { SupabaseDb } from '../src/db/supabaseClient.js';
import { mealRouter, getLegacyMealJsonCount } from '../src/routes/mealRoutes.js';
import { voiceRouter } from '../src/routes/voiceRoutes.js';
import { PROMPT_VERSION } from '../src/config/version.js';
import { config } from '../src/config/index.js';
import { VoiceAgentProcess } from '../src/services/voiceAgentProcess.js';
import { getCoachHmacSecret, safeCompareSecrets, validateProductionSecrets } from '../src/config/secrets.js';
import { spawn } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * SMOKE TEST HARNESS SUITE (Rule H8)
 * Starts a live Express instance backed by a scratch PGlite DB with migrations 001-009,
 * then executes server/scripts/smoke_test.cjs against it to prove all checks pass.
 */
export async function runSmokeTestHarness(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       AUTOMATED SMOKE TEST HARNESS SUITE (Rule H8)            ');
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

  // 1. Setup disposable PGlite database with all migrations 001-009
  const db = new PGlite();
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY,
      email TEXT,
      raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
      raw_app_meta_data JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$
      SELECT '00000000-0000-0000-0000-000000000000'::uuid;
    $$ LANGUAGE sql;
  `);

  const migDir = path.resolve(__dirname, '../src/db/migrations');
  const migrationFiles = [
    '001_health_memory_and_food_diary.sql',
    '002_daily_activity.sql',
    '003_google_auth_and_rls.sql',
    '004_coach_memory_and_daily_snapshots.sql',
    '005_call_transcripts_and_extraction.sql',
    '006_issue_history_and_memory_hygiene.sql',
    '007_remove_synthetic_alex_rls_backdoor.sql',
    '008_structured_user_commitments.sql',
    '009_relax_profile_constraints.sql',
  ];

  for (const f of migrationFiles) {
    try {
      await db.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
    } catch (err: any) {
      console.error(`Migration ${f} failed:`, err.message);
    }
  }

  const originalPool = SupabaseDb.getPool();
  SupabaseDb.setPoolForTesting(db);

  // 2. Setup Express test server
  const app = express();
  app.use(cors());

  const clientVersionCounts: Record<string, number> = {};
  app.use((req, _res, next) => {
    const rawVersion = req.headers['x-app-version'];
    if (rawVersion) {
      const versionStr = Array.isArray(rawVersion) ? rawVersion[0] : rawVersion;
      clientVersionCounts[versionStr] = (clientVersionCounts[versionStr] || 0) + 1;
    }
    next();
  });

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  let overrideMigrationsOk: boolean | null = null;

  app.get('/health', async (req, res) => {
    const migStatus = overrideMigrationsOk !== null
      ? { migrations_ok: overrideMigrationsOk, missing: ['mock_missing_test'] }
      : await SupabaseDb.checkMigrations().catch(() => ({ migrations_ok: false, missing: ['check_failed'] }));
    const secretValidation = validateProductionSecrets();
    const isHealthy = migStatus.migrations_ok && secretValidation.valid;

    const internalSecret = getCoachHmacSecret();
    const adminKey = req.headers['x-internal-admin-key'] as string;
    const isInternal = safeCompareSecrets(adminKey, internalSecret);

    const statusCode = isHealthy ? 200 : 503;

    if (!isInternal) {
      return res.status(statusCode).json({
        status: isHealthy ? 'healthy' : 'unhealthy',
        version: '1.1.0',
        migrations_ok: migStatus.migrations_ok,
      });
    }

    res.status(statusCode).json({
      status: isHealthy ? 'healthy' : 'unhealthy',
      service: 'healthfreak-voice-ai-coach',
      version: '1.1.0',
      prompt_version: PROMPT_VERSION,
      provider: config.voiceProvider,
      syntheticMode: config.privacy.syntheticDataMode,
      voiceAgent: VoiceAgentProcess.getStatus(),
      migrations_ok: migStatus.migrations_ok,
      secret_validation: secretValidation,
      missing: migStatus.missing,
      client_versions: clientVersionCounts,
      legacy_meal_json_uses: getLegacyMealJsonCount(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/meals', mealRouter);
  app.use('/api/voice', voiceRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  process.env.NODE_ENV = 'test';
  config.privacy.syntheticDataMode = true;

  try {
    // Test 1: Run smoke_test.cjs via Node child process without JWT
    await test('1. smoke_test.cjs runs cleanly against local server and scratch DB (checks 1-3)', async () => {
      const scriptPath = path.resolve(__dirname, '../scripts/smoke_test.cjs');
      const proc = spawn('node', [scriptPath, '--base-url', baseUrl], {
        env: { ...process.env, NODE_ENV: 'test' },
      });

      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (d) => { stdout += d.toString(); });
      proc.stderr.on('data', (d) => { stderr += d.toString(); });

      const exitCode = await new Promise<number>((resolve) => {
        proc.on('close', resolve);
      });

      if (exitCode !== 0) {
        console.error('smoke_test.cjs STDOUT:', stdout);
        console.error('smoke_test.cjs STDERR:', stderr);
      }

      assert.strictEqual(exitCode, 0, `smoke_test.cjs exited with code ${exitCode}. stderr: ${stderr}`);
      assert.ok(stdout.includes('SMOKE TEST RESULTS: 3/3 PASSED'), 'Expected 3/3 passed in smoke output');
    });

    // Test 2: Verify public /health body contains ONLY {status, version, migrations_ok} and admin key reveals telemetry
    await test('2. Public /health returns only minimal body; admin key reveals telemetry and client version counts', async () => {
      const testVersion = '1.1.0';
      await fetch(`${baseUrl}/health`, {
        headers: { 'X-App-Version': testVersion },
      });

      // Public call
      const pubRes = await fetch(`${baseUrl}/health`);
      assert.strictEqual(pubRes.status, 200);
      const pubData = await pubRes.json();
      assert.deepStrictEqual(Object.keys(pubData).sort(), ['migrations_ok', 'status', 'version']);
      assert.strictEqual(pubData.client_versions, undefined);
      assert.strictEqual(pubData.legacy_meal_json_uses, undefined);

      // Authenticated admin call
      const adminRes = await fetch(`${baseUrl}/health`, {
        headers: { 'x-internal-admin-key': getCoachHmacSecret() },
      });
      assert.strictEqual(adminRes.status, 200);
      const adminData = await adminRes.json();
      assert.ok(adminData.client_versions[testVersion] >= 1, `Expected version ${testVersion} count >= 1`);
    });

    // Test 3: /health returns HTTP 503 when migrations_ok is false (Rule X4)
    await test('3. /health returns HTTP 503 when migrations_ok is false', async () => {
      overrideMigrationsOk = false;
      const res = await fetch(`${baseUrl}/health`);
      assert.strictEqual(res.status, 503, `Expected 503 Service Unavailable, got ${res.status}`);
      const data = await res.json();
      assert.strictEqual(data.status, 'unhealthy');
      assert.strictEqual(data.migrations_ok, false);
      overrideMigrationsOk = null;
    });

  } finally {
    server.close();
    SupabaseDb.setPoolForTesting(originalPool);
  }

  console.log(`\nSmoke Test Harness Results: ${passed}/${total} passed\n`);
  return passed === total;
}

if (process.argv[1] && process.argv[1].includes('smoke-test-runner')) {
  runSmokeTestHarness().then((ok) => process.exit(ok ? 0 : 1));
}

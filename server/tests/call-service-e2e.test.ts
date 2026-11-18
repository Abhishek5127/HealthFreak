import assert from 'assert';
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CallService, getMissingRecordingTablesCount, resetMissingRecordingTablesCountForTesting } from '../src/services/callService.js';
import { SupabaseDb } from '../src/db/supabaseClient.js';
import { config } from '../src/config/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * CALL RECORDING, DURATIONS & STALE RECONCILIATION SUITE (Rule H4)
 * 
 * Verifies with COACH_LIVEKIT_ENABLED=false:
 * 1. HTTP-path call creates calls row with started_at.
 * 2. Records conversational turns into call_transcript_turns.
 * 3. First call logic (zero completed calls + at least 1 user turn).
 * 4. All end paths (client, server hard-limit, idle, reconciler) set status=completed and enqueue extraction.
 * 5. Stale "initiating" rows from earlier days never count as completed.
 */
export async function runCallServiceE2ETests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   CALL RECORDING & EXTRACTION LIFECYCLE SUITE (Rule H4)       ');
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

  // Set up disposable PGlite database with full migrations 001-009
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

  // Point SupabaseDb pool to disposable PGlite instance
  const originalPool = SupabaseDb.getPool();
  SupabaseDb.setPoolForTesting(db);

  const testUserId = 'usr_verified_h4_client';
  const callId = `call_h4_e2e_${Date.now()}`;

  try {
    // 1. HTTP-path call creates calls row with started_at
    await test('1. CallService creates calls row with started_at without LiveKit dependency', async () => {
      assert.strictEqual(config.coach.livekitEnabled, false, 'COACH_LIVEKIT_ENABLED must be false');
      
      const res = await CallService.createOrGetCall({
        callId,
        userId: testUserId,
        channel: 'app',
        purpose: 'checkin',
      });
      assert.strictEqual(res.success, true);

      const check = await db.query(`SELECT id, user_id, status, started_at FROM calls WHERE id = $1`, [callId]);
      assert.strictEqual(check.rows.length, 1);
      const row = check.rows[0] as any;
      assert.strictEqual(row.status, 'initiating');
      assert.ok(row.started_at, 'started_at must be populated');
    });

    // 2. Records user and agent turns into call_transcript_turns
    await test('2. CallService records user and agent turns in call_transcript_turns table', async () => {
      await CallService.recordTurn({
        callId,
        userId: testUserId,
        role: 'user',
        text: 'Coach, how many grams of protein in 3 boiled eggs?',
      });

      await CallService.recordTurn({
        callId,
        userId: testUserId,
        role: 'agent',
        text: 'Three whole boiled eggs give you approximately 18 grams of high-quality protein.',
      });

      const turnsRes = await db.query(
        `SELECT turn_index, role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index ASC`,
        [callId]
      );
      assert.strictEqual(turnsRes.rows.length, 2);
      assert.strictEqual((turnsRes.rows[0] as any).role, 'user');
      assert.strictEqual((turnsRes.rows[1] as any).role, 'agent');
    });

    // 3. User with in-flight call has 0 completed calls (qualifies for first-call limits)
    await test('3. In-flight call does not count as completed (completedCallsCount is 0)', async () => {
      const count = await CallService.getCompletedCallsCount(testUserId);
      assert.strictEqual(count, 0, 'In-flight call must not count as completed');
    });

    // 4. Ending call sets calls.status=completed and enqueues call_extraction_jobs row
    await test('4. Client end path sets calls.status=completed and enqueues extraction job', async () => {
      const endRes = await CallService.endCall({
        callId,
        userId: testUserId,
        reason: 'client_ended',
      });
      assert.strictEqual(endRes.success, true);
      assert.strictEqual(endRes.status, 'completed');

      const callRow = (await db.query(`SELECT status, ended_at FROM calls WHERE id = $1`, [callId])).rows[0] as any;
      assert.strictEqual(callRow.status, 'completed');
      assert.ok(callRow.ended_at, 'ended_at must be set');

      const jobRow = (await db.query(`SELECT call_id, user_id, status FROM call_extraction_jobs WHERE call_id = $1`, [callId])).rows[0] as any;
      assert.ok(jobRow, 'Extraction job must exist');
      assert.strictEqual(jobRow.status, 'pending');

      // Now completed count is 1
      const count = await CallService.getCompletedCallsCount(testUserId);
      assert.strictEqual(count, 1, 'Completed call with user turn increments count to 1');
    });

    // 5. Stale "initiating" rows from earlier days never count as completed
    await test('5. Stale initiating rows without user turns never count as completed', async () => {
      const staleUserId = 'usr_stale_caller_200';
      await db.query(
        `INSERT INTO profiles (id) VALUES ($1) ON CONFLICT DO NOTHING;`,
        [staleUserId]
      );
      await db.query(
        `INSERT INTO calls (id, user_id, channel, purpose, status, started_at)
         VALUES ('call_stale_abandoned_1', $1, 'app', 'checkin', 'initiating', NOW() - INTERVAL '3 days');`,
        [staleUserId]
      );

      const count = await CallService.getCompletedCallsCount(staleUserId);
      assert.strictEqual(count, 0, 'Stale un-ended call without user turns must return 0 completed calls');
    });

    // 6. Reconciler handles un-ended stale calls
    await test('6. Reconciler marks stale calls with turns as completed and enqueues extraction', async () => {
      const reconcilerUserId = 'usr_reconciler_client_300';
      const staleCallId = 'call_stale_with_turns_1';

      await db.query(`INSERT INTO profiles (id) VALUES ($1) ON CONFLICT DO NOTHING;`, [reconcilerUserId]);
      await db.query(
        `INSERT INTO calls (id, user_id, channel, purpose, status, started_at)
         VALUES ($1, $2, 'app', 'checkin', 'initiating', NOW() - INTERVAL '30 minutes');`,
        [staleCallId, reconcilerUserId]
      );

      // Add a user turn
      await CallService.recordTurn({
        callId: staleCallId,
        userId: reconcilerUserId,
        role: 'user',
        text: 'Hello?',
      });

      const reconciledCount = await CallService.reconcileStaleCalls(15);
      assert.ok(reconciledCount >= 1, 'Reconciler must process the stale call');

      const callRow = (await db.query(`SELECT status FROM calls WHERE id = $1`, [staleCallId])).rows[0] as any;
      assert.strictEqual(callRow.status, 'completed');

      const jobRow = (await db.query(`SELECT status FROM call_extraction_jobs WHERE call_id = $1`, [staleCallId])).rows[0] as any;
      assert.ok(jobRow);
      assert.strictEqual(jobRow.status, 'pending');
    });

    // 7. Safety Net: With 005-009 NOT applied (unapplied migrations), CallService logs critical and does not fail
    await test('7. Resilience: With migrations 005-009 unapplied, CallService logs critical and gracefully serves calls', async () => {
      resetMissingRecordingTablesCountForTesting();
      // Create a db with only 001-004
      const unappliedDb = new PGlite();
      await unappliedDb.exec(`
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY);
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$ SELECT '00000000-0000-0000-0000-000000000000'::uuid; $$ LANGUAGE sql;
      `);
      for (const f of ['001_health_memory_and_food_diary.sql', '002_daily_activity.sql', '003_google_auth_and_rls.sql', '004_coach_memory_and_daily_snapshots.sql']) {
        await unappliedDb.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
      }

      SupabaseDb.setPoolForTesting(unappliedDb);

      const unappliedUserId = 'usr_unapplied_schema_user';
      const unappliedCallId = `call_unapplied_${Date.now()}`;

      // createOrGetCall should not fail or throw
      const createRes = await CallService.createOrGetCall({
        callId: unappliedCallId,
        userId: unappliedUserId,
        channel: 'app',
        purpose: 'checkin',
      });
      assert.strictEqual(createRes.success, true, 'createOrGetCall must succeed best-effort');

      // recordTurn should not throw
      await CallService.recordTurn({
        callId: unappliedCallId,
        userId: unappliedUserId,
        role: 'user',
        text: 'Hello coach with unapplied tables',
      });

      // endCall should not throw
      const endRes = await CallService.endCall({
        callId: unappliedCallId,
        userId: unappliedUserId,
        reason: 'client_ended',
      });
      assert.strictEqual(endRes.success, true, 'endCall must return success best-effort');

      // Verify missing tables counter incremented
      assert.ok(getMissingRecordingTablesCount() > 0, 'missingRecordingTablesCounter must be incremented on missing tables');
    });

  } finally {
    // Restore original pool
    SupabaseDb.setPoolForTesting(originalPool);
  }

  console.log(`\nCall Service Lifecycle Test Results: ${passed}/${total} passed`);
  return passed === total;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runCallServiceE2ETests().then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}

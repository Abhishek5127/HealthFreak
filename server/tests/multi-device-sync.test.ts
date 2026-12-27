import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { SupabaseDb } from '../src/db/supabaseClient.js';
import { BulkSyncService } from '../src/services/bulkSyncService.js';
import { calculatePersonalizedNutrition } from '../../src/services/nutritionCalculator.js';

const migrationsDir = fs.existsSync(path.resolve(process.cwd(), 'src/db/migrations'))
  ? path.resolve(process.cwd(), 'src/db/migrations')
  : path.resolve(process.cwd(), 'server/src/db/migrations');

async function setupPgDb(): Promise<PGlite> {
  const pg = new PGlite();
  await pg.exec(`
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
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
    $$ LANGUAGE sql;
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
    END $$;
  `);

  const files = [
    '001_health_memory_and_food_diary.sql',
    '002_daily_activity.sql',
    '003_google_auth_and_rls.sql',
    '004_coach_memory_and_daily_snapshots.sql',
    '005_call_transcripts_and_extraction.sql',
    '006_issue_history_and_memory_hygiene.sql',
    '007_remove_synthetic_alex_rls_backdoor.sql',
    '008_structured_user_commitments.sql',
    '009_relax_profile_constraints.sql',
    '010_enable_rls_all_public_tables.sql',
    '011_daily_sync_v2_and_period_summaries.sql',
    '012_lab_reports.sql',
    '013_onboarding_sessions_and_health_profiles.sql',
  ];

  for (const f of files) {
    await pg.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }

  return pg;
}

export async function runMultiDeviceSyncTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('        MULTI-DEVICE SYNC & HYDRATION VERIFICATION SUITE        ');
  console.log('===============================================================\n');

  const pg = await setupPgDb();
  const originalPool = SupabaseDb.getPool();
  SupabaseDb.setPoolForTesting(pg);

  const userId = 'usr_sync_e2e_user';
  const today = BulkSyncService.getTodayInTimezone('Asia/Kolkata');
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => Promise<void> | void) {
    total++;
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name} ->`, err?.message || err);
    }
  }

  try {
    await pg.query(
      `INSERT INTO public.profiles (id, name, age, height_cm, weight_kg, target_weight_kg, biological_sex, goal, preferred_language, onboarding_completed, avatar_url)
       VALUES ($1, 'Sync Tester', 27, 176, 72, 68, 'male', 'weight_loss', 'en', TRUE, 'avatar_3')
       ON CONFLICT (id) DO UPDATE SET onboarding_completed = TRUE, avatar_url = 'avatar_3';`,
      [userId]
    );

    await test('1. Phone syncs water, water_goal, steps, sleep, sleep_schedule, streak & habits -> Postgres hydrates identically', async () => {
      const syncRes = await BulkSyncService.processBulkSync(userId, {
        events: [
          {
            event_id: 'evt_water_1',
            event_type: 'water_delta',
            local_date: today,
            payload: { amount_ml: 500, logged_at: new Date().toISOString() },
          },
          {
            event_id: 'evt_water_goal_1',
            event_type: 'water_goal',
            local_date: today,
            payload: { water_goal_ml: 3600 },
          },
          {
            event_id: 'evt_steps_1',
            event_type: 'daily_snapshot',
            local_date: today,
            payload: { steps: 4520, step_goal: 10000, mood: 'energized', force_authoritative: true, source: 'device' },
          },
          {
            event_id: 'evt_sleep_1',
            event_type: 'sleep_session',
            local_date: today,
            payload: {
              bed_time: '2026-12-25T17:30:00.000Z',
              wake_time: '2026-12-26T01:00:00.000Z',
              duration_hours: 7.5,
              quality_rating: 4,
            },
          },
          {
            event_id: 'evt_sleep_sched_1',
            event_type: 'sleep_schedule',
            local_date: today,
            payload: { bedtime_hour: 22, bedtime_minute: 45, target_duration_minutes: 450 },
          },
          {
            event_id: 'evt_habit_1',
            event_type: 'habit_toggle',
            local_date: today,
            payload: { habit_key: 'act_walking', completed: true },
          },
          {
            event_id: 'evt_streak_1',
            event_type: 'streak_update',
            local_date: today,
            payload: { streak_days: 4, last_completed_date: today, last_active_date: today },
          },
        ],
      });

      assert.strictEqual(syncRes.success, true);
      assert.strictEqual(syncRes.errors.length, 0, `Unexpected sync errors: ${syncRes.errors.join(', ')}`);

      const bundle = await SupabaseDb.getHydrationBundle(userId, today);
      assert.ok(bundle, 'Hydration bundle must be present');
      assert.strictEqual(bundle.profile.avatar_url, 'avatar_3');
      assert.strictEqual(Number(bundle.profile.water_goal_ml), 3600);
      assert.strictEqual(Number(bundle.todaySnapshot.water_ml), 500);
      assert.strictEqual(Number(bundle.todaySnapshot.steps), 4520);
      assert.strictEqual(bundle.todaySnapshot.mood, 'energized');
      assert.strictEqual(bundle.sleepLogs.length, 1);
      assert.deepStrictEqual(bundle.sleepSchedule, {
        bedtimeHour: 22,
        bedtimeMinute: 45,
        targetDurationMinutes: 450,
      });
      assert.strictEqual(Number(bundle.streakState.streakDays), 4);
      assert.strictEqual(bundle.habitLogs[0].habit_key, 'act_walking');
      assert.strictEqual(bundle.habitLogs[0].completed, true);
    });

    await test('2. Water reset on Phone clears snapshot and logs to 0 ml for Web hydration', async () => {
      const resetRes = await BulkSyncService.processBulkSync(userId, {
        events: [
          {
            event_id: 'evt_water_reset_1',
            event_type: 'water_reset',
            local_date: today,
            payload: { reset_water: true },
          },
        ],
        client_state: {
          local_date: today,
          water_ml: 0,
          water_reset: true,
        },
      });
      assert.strictEqual(resetRes.success, true);

      const bundle = await SupabaseDb.getHydrationBundle(userId, today);
      assert.strictEqual(Number(bundle.todaySnapshot.water_ml), 0);
      const logCountRes = await pg.query(
        `SELECT COUNT(*)::int AS cnt FROM water_intake_logs WHERE user_id = $1 AND local_date = $2;`,
        [userId, today]
      );
      assert.strictEqual(logCountRes.rows[0].cnt, 0);
    });

    await test('3. client_state updates water_goal_ml and step_goal on profiles table', async () => {
      await BulkSyncService.processBulkSync(userId, {
        events: [],
        client_state: {
          local_date: today,
          water_goal_ml: 4000,
          step_goal: 12000,
        },
      });

      const bundle = await SupabaseDb.getHydrationBundle(userId, today);
      assert.strictEqual(Number(bundle.profile.water_goal_ml), 4000);
      assert.strictEqual(Number(bundle.profile.step_goal), 12000);
    });

    await test('4. Web / fresh install reconstructs personalized macro targets from cloud profile', () => {
      const calc = calculatePersonalizedNutrition({
        goal: 'weight_loss',
        currentWeightKg: 72,
        targetWeightKg: 68,
        heightCm: 176,
        age: 27,
        gender: 'male',
        activityLevel: 'lightly_active',
        dietaryPreference: 'vegetarian',
      });
      assert.ok(calc.dailyCalories > 1200, 'Reconstructed calories must be valid');
      assert.ok(calc.proteinGrams > 50, 'Reconstructed protein must be valid');
      assert.ok(calc.carbsGrams > 50, 'Reconstructed carbs must be valid');
      assert.ok(calc.fatGrams > 20, 'Reconstructed fat must be valid');
    });
  } finally {
    SupabaseDb.setPoolForTesting(originalPool);
    await pg.close().catch(() => {});
  }

  console.log(`\nMulti-Device Sync Suite Results: ${passed}/${total} passed\n`);
  if (passed !== total) {
    process.exitCode = 1;
    return false;
  }
  return true;
}

runMultiDeviceSyncTests().catch((err) => {
  console.error('Fatal multi-device sync test error:', err);
  process.exit(1);
});

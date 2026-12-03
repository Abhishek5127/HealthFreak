import assert from 'assert';
import { randomUUID } from 'crypto';
import { SupabaseDb } from '../../db/supabaseClient.js';
import { WorkoutPlanService, isWorkoutCreationRequest } from '../workoutPlanService.js';

async function runTests() {
  const pool = SupabaseDb.getPool();
  if (!pool) throw new Error('DATABASE_URL not configured');

  const testUsers: string[] = [];
  const createTestUser = async (opts: {
    location: 'home' | 'gym' | 'both';
    equipment?: string[];
    knownConditions?: string[];
  }) => {
    const uid = randomUUID();
    testUsers.push(uid);
    await pool.query(
      `INSERT INTO public.profiles (id, email, name, workout_location, workout_equipment, activity_level, goal)
       VALUES ($1, $2, 'Workout Test User', $3, $4, 'moderately_active', 'metabolic_fitness')`,
      [
        uid,
        `workout-test-${uid}@healthfreak.test`,
        opts.location,
        opts.equipment || [],
      ]
    );
    for (const cond of opts.knownConditions || []) {
      await pool.query(
        `INSERT INTO public.health_conditions (id, user_id, condition_name, category, source, verification_status, active, date_reported)
         VALUES ($1, $2, $3, 'general', 'onboarding', 'user_reported', TRUE, NOW())`,
        [randomUUID(), uid, cond]
      );
    }
    return uid;
  };

  let passed = 0;
  const test = async (label: string, fn: () => Promise<void>) => {
    await fn();
    passed++;
    console.log(`PASS: ${label}`);
  };

  try {
    await test('1. Intent detector distinguishes workout creation from unrelated messages', async () => {
      assert.strictEqual(isWorkoutCreationRequest('create me a workout plan based on what you know'), true);
      assert.strictEqual(isWorkoutCreationRequest('recommend me bicep exercises'), true);
      assert.strictEqual(isWorkoutCreationRequest('I had 2 rotis for lunch'), false);
    });

    await test('2. Leg injury user gets zero leg-loading exercises (prioritizes seated upper body) & excludes needs_review', async () => {
      const uid = await createTestUser({
        location: 'gym',
        knownConditions: [],
      });
      await pool.query(
        `INSERT INTO public.user_issues (id, user_id, title, category, severity, status, first_reported_at, last_mentioned_at)
         VALUES ($1, $2, 'left leg injury cannot put weight on leg', 'pain', 'moderate', 'open', NOW(), NOW())`,
        [randomUUID(), uid]
      );

      const workout = await WorkoutPlanService.generateAndSaveWorkoutActivity({
        userId: uid,
        userMessage: 'create me a workout plan based on the information you know about me',
        source: 'ai_coach',
      });

      assert.ok(workout.id);
      assert.ok(workout.exercises.length >= 4);
      assert.strictEqual(workout.safetyFlags.legInjurySafe, true);

      for (const ex of workout.exercises) {
        assert.ok(!['upper legs', 'lower legs', 'cardio'].includes(ex.bodyPart), `Leaked lower body exercise: ${ex.name}`);
        assert.ok(!['quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'].includes(ex.targetMuscle), `Leaked leg muscle: ${ex.name}`);
        assert.ok(!ex.cautionAreas.includes('knee') && !ex.cautionAreas.includes('ankle'), `Leaked knee/ankle caution: ${ex.name}`);
        assert.ok(ex.thumbUrl && ex.thumbUrl.includes('token='), 'Thumbnail signed URL missing');
        assert.ok(ex.attribution.includes('Gym visual'));
      }

      // Check persisted in workout_activities and active filter skips needs_review
      const saved = await WorkoutPlanService.getWorkoutActivityById(uid, workout.id);
      assert.ok(saved && saved.exercises.length === workout.exercises.length);

      const checkActive = await pool.query(
        `SELECT count(*)::int AS cnt FROM public.exercises WHERE source_id = ANY($1::text[]) AND needs_review = TRUE`,
        [workout.exercises.map((e) => e.sourceId)]
      );
      assert.strictEqual(checkActive.rows[0].cnt, 0, 'Must never recommend needs_review exercises');
    });

    await test('3. Pregnant user never gets heavy lifts, barbell lifts, supine abdominal compression, or high impact', async () => {
      const uid = await createTestUser({
        location: 'gym',
        knownConditions: ['pregnant'],
      });

      const workout = await WorkoutPlanService.generateAndSaveWorkoutActivity({
        userId: uid,
        userMessage: 'create me a safe workout plan',
        source: 'ai_coach',
      });

      assert.ok(workout.exercises.length >= 3);
      assert.strictEqual(workout.safetyFlags.pregnancySafe, true);

      for (const ex of workout.exercises) {
        assert.ok(
          !['barbell', 'ez barbell', 'olympic barbell', 'trap bar', 'sled machine', 'weighted'].includes(ex.equipment),
          `Pregnant user received heavy lift equipment: ${ex.name} (${ex.equipment})`
        );
        assert.notStrictEqual(ex.position, 'lying', `Pregnant user received supine/prone exercise: ${ex.name}`);
        assert.ok(!/(deadlift|crunch|sit-up|burpee|jump|clean|snatch|superman)/i.test(ex.name), `Unsafe prenatal movement: ${ex.name}`);
      }
    });

    await test('4. Home user without gym equipment gets home bodyweight/no-gear workout; gym user gets gym exercises', async () => {
      const homeUid = await createTestUser({ location: 'home', equipment: [] });
      const gymUid = await createTestUser({ location: 'gym', equipment: [] });

      const homeWorkout = await WorkoutPlanService.generateAndSaveWorkoutActivity({
        userId: homeUid,
        userMessage: 'make a workout for me',
      });
      assert.strictEqual(homeWorkout.location, 'home');
      const homeIds = homeWorkout.exercises.map((e) => e.sourceId);
      const homeDb = await pool.query(
        `SELECT source_id, requires_equipment, location FROM public.exercises WHERE source_id = ANY($1::text[])`,
        [homeIds]
      );
      for (const r of homeDb.rows) {
        assert.strictEqual(r.requires_equipment, false, `Home no-gear user got equipment exercise: ${r.source_id}`);
        assert.ok(r.location === 'home' || r.location === 'both');
      }

      const gymWorkout = await WorkoutPlanService.generateAndSaveWorkoutActivity({
        userId: gymUid,
        userMessage: 'make a workout for me',
      });
      assert.strictEqual(gymWorkout.location, 'gym');
      assert.ok(gymWorkout.exercises.length >= 4);

      // Verify completion endpoint persistence
      const done = await WorkoutPlanService.markWorkoutCompleted(homeUid, homeWorkout.id);
      assert.strictEqual(done, true);
      const after = await WorkoutPlanService.getWorkoutActivityById(homeUid, homeWorkout.id);
      assert.strictEqual(after?.status, 'completed');
    });

    console.log(`\nALL ${passed} WORKOUT ACTIVITY TESTS PASSED!`);
  } finally {
    for (const uid of testUsers) {
      await pool.query('DELETE FROM public.workout_activities WHERE user_id = $1', [uid]).catch(() => {});
      await pool.query('DELETE FROM public.health_conditions WHERE user_id = $1', [uid]).catch(() => {});
      await pool.query('DELETE FROM public.user_issues WHERE user_id = $1', [uid]).catch(() => {});
      await pool.query('DELETE FROM public.profiles WHERE id = $1', [uid]).catch(() => {});
    }
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

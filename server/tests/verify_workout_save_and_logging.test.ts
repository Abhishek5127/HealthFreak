import assert from 'node:assert/strict';
import { CoachActionService } from '../src/services/coachActionService.js';
import {
  PastPlanImmutableError,
  RoutinePlanStoreService,
} from '../src/services/routinePlanStoreService.js';
import { WorkoutPlanService } from '../src/exercises/workoutPlanService.js';

async function runTests() {
  const userId = `test_user_workout_log_${Date.now()}`;
  const todayIso = await RoutinePlanStoreService.resolveUserTimezone(userId).then((tz) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())
  );
  const yesterdayIso = RoutinePlanStoreService.addDaysToIso(todayIso, -1);

  // 1. AI Weight Logging via Coach Chat
  const weightRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'My weight is 72.4 kg today',
    cleanHistory: [],
  });
  assert.equal(weightRes?.handled, true);
  assert.equal(weightRes?.loggedWeight?.weightKg, 72.4);
  assert.equal(weightRes?.loggedWeight?.localDate, todayIso);
  assert.equal(weightRes?.routineSyncNeeded, true);

  // 2. AI Single-Day Caffeine Logging via Coach Chat
  const cafRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'I drank 1 black coffee this morning',
    cleanHistory: [],
  });
  assert.equal(cafRes?.handled, true);
  assert.equal(cafRes?.actionLink?.cardKind, 'metabolic_2');
  const syncAfterCaf = await RoutinePlanStoreService.getRoutineSyncState(userId, todayIso);
  assert.ok((syncAfterCaf.caffeineByDate[todayIso] || []).length >= 1, 'Expected single-day caffeine log');

  // 3. AI Completed Workout Logging via Coach Chat
  const doneRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'I finished 40 min pull day workout',
    cleanHistory: [],
  });
  assert.equal(doneRes?.handled, true);
  assert.equal(doneRes?.loggedWorkout?.durationMinutes, 40);
  assert.equal(doneRes?.routineSyncNeeded, true);

  // 4. Saved Workouts Bookmark + Apply + Past-Date Guard + Delete
  const savedList = await WorkoutPlanService.saveWorkoutBookmark({
    userId,
    workout: {
      title: 'Push Power A',
      primaryFocus: 'chest & triceps',
      location: 'gym',
      durationMin: 35,
      estimatedCalories: 240,
      exercises: [
        {
          name: 'Barbell Bench Press',
          targetMuscle: 'pectorals',
          sets: 4,
          reps: 8,
          restSeconds: 90,
        },
        {
          name: 'Tricep Rope Pushdown',
          targetMuscle: 'triceps',
          sets: 3,
          reps: 12,
          restSeconds: 60,
        },
      ],
    },
  });
  assert.equal(savedList.length, 1);
  const bookmarkId = savedList[0].id;
  const listed = await WorkoutPlanService.listSavedWorkouts(userId);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].title, 'Push Power A');

  const applied = await WorkoutPlanService.applySavedWorkoutToDate({
    userId,
    savedId: bookmarkId,
    targetDateIso: todayIso,
    todayIso,
  });
  assert.equal(applied.dailyPlanRow.workout_override.planName, 'Push Power A');
  assert.equal(applied.dailyPlanRow.workout_override.exercises.length, 2);

  await assert.rejects(
    () =>
      WorkoutPlanService.applySavedWorkoutToDate({
        userId,
        savedId: bookmarkId,
        targetDateIso: yesterdayIso,
        todayIso,
      }),
    (err: any) => err instanceof PastPlanImmutableError
  );

  const afterDel = await WorkoutPlanService.deleteSavedWorkout(userId, bookmarkId);
  assert.equal(afterDel.length, 0);

  // 5. Sync helper overrides today's daily workout plan cleanly
  await WorkoutPlanService.syncGeneratedWorkoutToTodayRoutine(
    userId,
    {
      id: 'wk_new_abs',
      title: 'Abs Core Shred',
      subtitle: 'abs',
      location: 'home',
      totalDurationMin: 20,
      estimatedCalories: 150,
      safetySummary: 'Core safe',
      safetyFlags: {
        excludedPainAreas: [],
        conservativeMode: false,
        usedSafeFallback: false,
        noSafeExercises: false,
      },
      poolStats: {
        poolSize: 12,
        focusKeys: ['abs'],
        usedRecentRotation: true,
      },
      exercises: [
        {
          exerciseId: 'ex_1',
          sourceId: '001',
          name: 'Hanging Leg Raise',
          targetMuscle: 'abs',
          secondaryMuscles: [],
          equipment: 'body weight',
          location: 'home',
          difficulty: 'intermediate',
          exerciseType: 'isolation',
          slotType: 'main',
          sets: 3,
          reps: 15,
          durationSeconds: null,
          restSeconds: 45,
          instructionsEn: 'Control descent.',
          thumbPath: '',
          gifPath: '',
          thumbUrl: null,
          attribution: 'HealthFreak',
          whyChosen: 'Core strength',
        },
      ],
      createdAt: new Date().toISOString(),
    },
    todayIso,
    'User asked for abs'
  );
  const stateAfterSync = await RoutinePlanStoreService.getRoutineSyncState(userId, todayIso);
  assert.equal(stateAfterSync.dailyPlans[todayIso]?.workout_override?.planName, 'Abs Core Shred');

  console.log('ALL_WORKOUT_SAVE_AND_LOGGING_TESTS_PASSED');
}

runTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});

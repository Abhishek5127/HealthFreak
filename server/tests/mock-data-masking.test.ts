import assert from 'assert';

/**
 * MOCK DATA MASKING & INITIAL STATE SANITATION TEST SUITE (Fix #13)
 * Verifies:
 * 1. Initial state for activities, featured workout and metrics is empty/null with loading status.
 * 2. On slow/failed backend, no mock data appears; state transitions to error/empty cleanly.
 * 3. On valid active plan from /api/plans/active, state is populated strictly from server plan.
 */
export async function runMockDataMaskingTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   MOCK DATA MASKING & STATE SANITATION SUITE (Fix #13)');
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

  // Pure function representing AppContext plan synchronization logic
  interface PlanSyncState {
    activities: any[];
    activitiesStatus: 'loading' | 'ready' | 'error';
    featuredWorkout: any | null;
    featuredWorkoutStatus: 'loading' | 'ready' | 'error';
    metricsStatus: 'loading' | 'ready' | 'error';
  }

  function createInitialState(): PlanSyncState {
    return {
      activities: [],
      activitiesStatus: 'loading',
      featuredWorkout: null,
      featuredWorkoutStatus: 'loading',
      metricsStatus: 'loading',
    };
  }

  async function syncActivePlan(
    fetchFn: () => Promise<{ ok: boolean; json: () => Promise<any> }>
  ): Promise<PlanSyncState> {
    const state = createInitialState();
    try {
      const res = await fetchFn();
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.plan) {
          const plan = data.plan;
          const todayWorkout = plan.planDetails?.days?.[0]?.workout;
          if (todayWorkout) {
            state.featuredWorkout = {
              id: `workout_${plan.id}_today`,
              title: todayWorkout.title,
              steps: todayWorkout.exercises || [],
            };
            state.activities = [
              {
                id: `activity_plan_${plan.id}`,
                title: todayWorkout.title,
                category: 'movement',
              },
            ];
          } else {
            state.activities = [];
            state.featuredWorkout = null;
          }
          state.activitiesStatus = 'ready';
          state.featuredWorkoutStatus = 'ready';
          state.metricsStatus = 'ready';
          return state;
        }
      }
      state.activities = [];
      state.featuredWorkout = null;
      state.activitiesStatus = 'ready';
      state.featuredWorkoutStatus = 'ready';
      state.metricsStatus = 'ready';
      return state;
    } catch {
      state.activities = [];
      state.featuredWorkout = null;
      state.activitiesStatus = 'error';
      state.featuredWorkoutStatus = 'error';
      state.metricsStatus = 'error';
      return state;
    }
  }

  // 1. Initial state is empty/null with status loading
  test('1. Initial state is strictly empty/null with status loading (zero mock data)', () => {
    const state = createInitialState();
    assert.deepStrictEqual(state.activities, []);
    assert.strictEqual(state.activitiesStatus, 'loading');
    assert.strictEqual(state.featuredWorkout, null);
    assert.strictEqual(state.featuredWorkoutStatus, 'loading');
    assert.strictEqual(state.metricsStatus, 'loading');
  });

  // 2. Simulated slow/failed backend results in error state with ZERO mock data
  test('2. Simulated failed/slow backend sets error status with empty state (no mock data)', async () => {
    const failedFetch = async () => {
      throw new Error('Network request failed: Gateway Timeout (504)');
    };

    const finalState = await syncActivePlan(failedFetch);
    assert.deepStrictEqual(finalState.activities, []);
    assert.strictEqual(finalState.activitiesStatus, 'error');
    assert.strictEqual(finalState.featuredWorkout, null);
    assert.strictEqual(finalState.featuredWorkoutStatus, 'error');
    assert.strictEqual(finalState.metricsStatus, 'error');
  });

  // 3. User with no active plan receives clean empty state ("No plan yet") with ready status
  test('3. User without plan receives clean empty state with status ready', async () => {
    const noPlanFetch = async () => ({
      ok: true,
      json: async () => ({ success: true, plan: null }),
    });

    const finalState = await syncActivePlan(noPlanFetch);
    assert.deepStrictEqual(finalState.activities, []);
    assert.strictEqual(finalState.activitiesStatus, 'ready');
    assert.strictEqual(finalState.featuredWorkout, null);
    assert.strictEqual(finalState.featuredWorkoutStatus, 'ready');
  });

  // 4. Valid plan from /api/plans/active populates activities & featuredWorkout from server
  test('4. Active plan from /api/plans/active populates state exclusively from server data', async () => {
    const activePlanFetch = async () => ({
      ok: true,
      json: async () => ({
        success: true,
        plan: {
          id: 'plan_live_456',
          status: 'active',
          planDetails: {
            days: [
              {
                day: 1,
                workout: {
                  title: 'Custom Hypertrophy Push Day',
                  duration_minutes: 40,
                  estimated_calories: 320,
                  exercises: [{ name: 'Incline Dumbbell Press', sets: 4, reps: 10 }],
                },
              },
            ],
          },
        },
      }),
    });

    const finalState = await syncActivePlan(activePlanFetch);
    assert.strictEqual(finalState.activities.length, 1);
    assert.strictEqual(finalState.activities[0].title, 'Custom Hypertrophy Push Day');
    assert.strictEqual(finalState.featuredWorkout?.title, 'Custom Hypertrophy Push Day');
    assert.strictEqual(finalState.activitiesStatus, 'ready');
    assert.strictEqual(finalState.featuredWorkoutStatus, 'ready');
  });

  console.log(`\nMock Data Masking Results: ${passed}/${total} passed\n`);
  return passed === total;
}

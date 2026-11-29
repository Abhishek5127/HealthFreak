import assert from 'assert';
import { fileURLToPath } from 'url';
import { AchievementsEngine } from '../src/coach/achievements.js';

export async function runAchievementsTests(): Promise<void> {
  console.log('--- RUNNING ACHIEVEMENTS ENGINE TESTS ---');

  // Test 1: Empty snapshots
  {
    const res = AchievementsEngine.evaluate({ snapshots: [] });
    assert.deepStrictEqual(res.wins, [], 'Expected empty wins for empty snapshots');
    assert.deepStrictEqual(res.gaps, [], 'Expected empty gaps for empty snapshots');
    console.log('  ✓ Test 1: Empty snapshots returns empty wins/gaps');
  }

  // Test 2: Step streak and bounded wins
  {
    const snapshots = [
      { local_date: '2026-11-20', steps: 11000, step_goal: 10000 },
      { local_date: '2026-11-19', steps: 10500, step_goal: 10000 },
      { local_date: '2026-11-18', steps: 12000, step_goal: 10000 },
      { local_date: '2026-11-17', steps: 8000, step_goal: 10000 },
    ];
    const res = AchievementsEngine.evaluate({ snapshots, stepGoal: 10000 });
    assert(res.wins.length >= 1, 'Expected at least 1 win for 3-day step streak');
    assert(res.wins[0].includes('3 days in a row'), 'Expected streak message');
    assert(res.wins.length <= 2, 'Wins must be capped at 2');
    console.log('  ✓ Test 2: 3-day step streak detected and wins capped at 2');
  }

  // Test 3: Weekly best day and water streak
  {
    const snapshots = [
      { local_date: '2026-11-20', steps: 10000, water_ml: 3000 },
      { local_date: '2026-11-19', steps: 14500, water_ml: 2800 },
      { local_date: '2026-11-18', steps: 9000, water_ml: 1500 },
    ];
    const res = AchievementsEngine.evaluate({ snapshots, stepGoal: 10000, waterGoalMl: 2500 });
    const hasBest = res.wins.some((w) => w.includes('Weekly best: 14,500'));
    const hasWater = res.wins.some((w) => w.includes('Hydration goal'));
    assert(hasBest || hasWater, 'Expected weekly best or water streak win');
    assert(res.wins.length <= 2, 'Wins must be capped at 2');
    console.log('  ✓ Test 3: Weekly best step day and water streak evaluated');
  }

  // Test 4: Step shortfall gap
  {
    const snapshots = [
      { local_date: '2026-11-20', steps: 2500, step_goal: 10000 },
      { local_date: '2026-11-19', steps: 3000, step_goal: 10000 },
      { local_date: '2026-11-18', steps: 3200, step_goal: 10000 },
    ];
    const res = AchievementsEngine.evaluate({ snapshots, stepGoal: 10000 });
    assert.strictEqual(res.gaps.length, 1, 'Expected exactly 1 gap');
    assert(res.gaps[0].includes('short of 10,000 goal'), 'Expected shortfall gap text');
    console.log('  ✓ Test 4: Step shortfall gap identified');
  }

  // Test 5: Inactivity gap
  {
    const snapshots = [
      { local_date: '2026-11-20', steps: 8000, workouts_done: 0 },
      { local_date: '2026-11-19', steps: 8500, workouts_done: 0 },
      { local_date: '2026-11-18', steps: 8200, workouts_done: 0 },
      { local_date: '2026-11-17', steps: 8100, workouts_done: 0 },
      { local_date: '2026-11-16', steps: 7900, workouts_done: 0 },
    ];
    const res = AchievementsEngine.evaluate({ snapshots, stepGoal: 8000 });
    assert.strictEqual(res.gaps.length, 1, 'Expected exactly 1 gap for 0 workouts');
    assert(res.gaps[0].includes('No exercise or workout sessions'), 'Expected workout gap text');
    console.log('  ✓ Test 5: Inactivity gap identified');
  }

  console.log('--- ALL ACHIEVEMENTS TESTS PASSED ---\n');
}

// Standalone execution support
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  runAchievementsTests().catch((err) => {
    console.error('Achievements tests failed:', err);
    process.exit(1);
  });
}

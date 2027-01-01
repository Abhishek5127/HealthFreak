import assert from 'assert';
import { classify, isRunningGroundSpot } from '../../src/features/running/courseClassifier.js';

export function runRunningCourseClassifierTests(): boolean {
  console.log('\n===============================================================');
  console.log('   RUNNING COURSE CLASSIFIER UNIT TESTS (PHASE 1 / CHECK 1)');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void) {
    total++;
    try {
      fn();
      console.log(`PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`FAIL: ${name} ->`, err?.message || err);
    }
  }

  // Acceptance Check 1 cases:
  test('1. Highway (motorway / trunk / construction / proposed) is always hidden', () => {
    for (const hw of ['motorway', 'trunk', 'motorway_link', 'trunk_link', 'construction', 'proposed']) {
      assert.strictEqual(
        classify({ highway: hw }, { insideParkPolygon: true, distinctUsersLast365d: 50 }),
        null,
        `highway=${hw} must be hidden`
      );
    }
  });

  test('2. Sidewalk and crossing footways are hidden by default', () => {
    assert.strictEqual(
      classify({ highway: 'footway', footway: 'sidewalk' }, { insideParkPolygon: true }),
      null
    );
    assert.strictEqual(
      classify({ highway: 'footway', footway: 'crossing' }, { insideParkPolygon: true }),
      null
    );
    assert.strictEqual(classify({ highway: 'footway', footway: 'sidewalk' }, {}), null);
  });

  test('3. Private / no-access park path is hidden unless foot explicitly allowed', () => {
    assert.strictEqual(
      classify({ highway: 'footway', access: 'private' }, { insideParkPolygon: true }),
      null
    );
    assert.strictEqual(
      classify({ highway: 'path', access: 'no' }, { insideParkPolygon: true }),
      null
    );
    assert.strictEqual(
      classify({ highway: 'footway', access: 'private', foot: 'no' }, { insideParkPolygon: true }),
      null
    );
    const allowedByFoot = classify(
      { highway: 'footway', access: 'private', foot: 'yes' },
      { insideParkPolygon: true }
    );
    assert.strictEqual(allowedByFoot?.tier, 'park');
  });

  test('4. Tunnel and indoor paths are hidden even inside parks or tracks', () => {
    assert.strictEqual(
      classify({ highway: 'footway', tunnel: 'yes' }, { insideParkPolygon: true }),
      null
    );
    assert.strictEqual(classify({ leisure: 'track', indoor: 'yes' }, {}), null);
  });

  test('5. Park footway inside park >= 200m (or single way in unit mode) is shown as park tier', () => {
    const res = classify({ highway: 'footway' }, { insideParkPolygon: true });
    assert.strictEqual(res?.tier, 'park');
    assert.strictEqual(
      classify({ highway: 'footway' }, { insideParkPolygon: true, connectedGroupLengthM: 150 }),
      null
    );
    assert.strictEqual(
      classify({ highway: 'footway' }, { insideParkPolygon: true, connectedGroupLengthM: 220 })?.tier,
      'park'
    );
  });

  test('6. leisure=track shows empty/running/athletics sport, hides horse/motor/cycling unless running present', () => {
    assert.strictEqual(classify({ leisure: 'track' }, {})?.tier, 'track');
    assert.strictEqual(classify({ leisure: 'track', sport: 'running' }, {})?.tier, 'track');
    assert.strictEqual(classify({ leisure: 'track', sport: 'athletics' }, {})?.tier, 'track');
    assert.strictEqual(classify({ leisure: 'track', sport: 'horse_racing' }, {}), null);
    assert.strictEqual(classify({ leisure: 'track', sport: 'motocross' }, {}), null);
    assert.strictEqual(classify({ leisure: 'track', sport: 'cycling' }, {}), null);
    assert.strictEqual(classify({ leisure: 'track', sport: 'dog_racing' }, {}), null);
    assert.strictEqual(classify({ leisure: 'track', sport: 'cycling;running' }, {})?.tier, 'track');
  });

  test('7. Route relation members show only for running/foot/hiking/fitness_trail (and obey always-hidden)', () => {
    assert.strictEqual(
      classify({ highway: 'residential' }, { inRouteRelation: true, routeTypes: ['running'] })?.tier,
      'route'
    );
    assert.strictEqual(
      classify({ highway: 'path' }, { inRouteRelation: true, routeTypes: ['fitness_trail'] })?.tier,
      'route'
    );
    assert.strictEqual(
      classify({ highway: 'trunk' }, { inRouteRelation: true, routeTypes: ['running'] }),
      null
    );
  });

  test('8. Residential road hidden with 0 or 2 users, shown with 3 distinct users', () => {
    assert.strictEqual(classify({ highway: 'residential' }, { distinctUsersLast365d: 0 }), null);
    assert.strictEqual(classify({ highway: 'residential' }, { distinctUsersLast365d: 2 }), null);
    assert.strictEqual(
      classify({ highway: 'residential' }, { distinctUsersLast365d: 3 })?.tier,
      'popular'
    );
  });

  test('9. Primary/secondary hidden with 4 users, shown with 5 distinct users', () => {
    assert.strictEqual(classify({ highway: 'primary' }, { distinctUsersLast365d: 4 }), null);
    assert.strictEqual(classify({ highway: 'secondary' }, { distinctUsersLast365d: 4 }), null);
    assert.strictEqual(classify({ highway: 'primary' }, { distinctUsersLast365d: 5 })?.tier, 'popular');
    assert.strictEqual(classify({ highway: 'secondary' }, { distinctUsersLast365d: 5 })?.tier, 'popular');
  });

  test('10. Motorway with 100 distinct users is STILL hidden', () => {
    assert.strictEqual(classify({ highway: 'motorway' }, { distinctUsersLast365d: 100 }), null);
    assert.strictEqual(classify({ highway: 'trunk' }, { distinctUsersLast365d: 100 }), null);
  });

  test('11. Running ground spot detection respects access and leisure/landuse rules', () => {
    assert.strictEqual(isRunningGroundSpot({ leisure: 'park', name: 'Central Park' }), true);
    assert.strictEqual(isRunningGroundSpot({ landuse: 'recreation_ground' }), true);
    assert.strictEqual(isRunningGroundSpot({ leisure: 'park', access: 'private' }), false);
    assert.strictEqual(isRunningGroundSpot({ leisure: 'park', indoor: 'yes' }), false);
  });

  console.log(`\nClassifier Tests: ${passed}/${total} passed\n`);
  return passed === total;
}

if (process.argv[1]?.includes('running-courses-classifier.test')) {
  const ok = runRunningCourseClassifierTests();
  if (!ok) process.exit(1);
}

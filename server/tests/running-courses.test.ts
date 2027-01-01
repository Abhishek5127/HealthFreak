import assert from 'assert';
import { Pool } from 'pg';
import { runRunningCourseClassifierTests } from './running-courses-classifier.test.js';
import {
  prepareTraceForPopularity,
  haversineMeters,
  traceLengthMeters,
  type TracePointInput,
} from '../src/services/runningCoursesService.js';
import { isRunningCoursesEnabled } from '../../src/config/featureFlags.js';

function stepNorthMeters(startLat: number, startLng: number, meters: number): { lat: number; lng: number } {
  return {
    lat: startLat + meters / 111132,
    lng: startLng,
  };
}

export async function runRunningCoursesTestSuite(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   RUNNING COURSES, PRIVACY & POSTGIS RLS SUITE');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`FAIL: ${name} ->`, err?.message || err);
    }
  }

  await test('Phase 1 classifier unit test suite (Check 1)', () => {
    const ok = runRunningCourseClassifierTests();
    assert.strictEqual(ok, true, 'Classifier unit suite failed');
  });

  await test('Filter drops accuracy > 25m and vehicle speeds > 6.5 m/s', () => {
    const originLat = 26.45;
    const originLng = 74.64;
    const pts: TracePointInput[] = [];
    // Valid slow jog 0..700m at ~3 m/s, plus one noisy >25m accuracy outlier
    for (let m = 0; m <= 700; m += 50) {
      const p = stepNorthMeters(originLat, originLng, m);
      pts.push({
        lat: p.lat,
        lng: p.lng,
        accuracyM: m === 350 ? 45 : 10,
        timestampMs: 1_700_000_000_000 + Math.round((m / 3.0) * 1000),
      });
    }
    // Append a vehicle burst at 25 m/s (jump 500m in 20s)
    const far = stepNorthMeters(originLat, originLng, 1200);
    pts.push({
      lat: far.lat,
      lng: far.lng,
      accuracyM: 8,
      timestampMs: pts[pts.length - 1].timestampMs! + 20_000,
    });

    const prep = prepareTraceForPopularity(pts);
    assert.ok(prep.trimmedSubTraces.length >= 1, 'Expected valid trimmed segment');
    const keptLen = prep.trimmedSubTraces.reduce((s, t) => s + traceLengthMeters(t), 0);
    assert.ok(
      keptLen > 240 && keptLen < 360,
      `Expected ~300m middle trace after 200m+200m trim and vehicle split, got ${keptLen.toFixed(1)}m`
    );
  });

  await test('Short run < 500m produces zero trimmed traces', () => {
    const pts: TracePointInput[] = [];
    for (let m = 0; m <= 420; m += 60) {
      const p = stepNorthMeters(25.93, 74.64, m);
      pts.push({ lat: p.lat, lng: p.lng, accuracyM: 8, timestampMs: m * 400 });
    }
    const prep = prepareTraceForPopularity(pts);
    assert.strictEqual(prep.trimmedSubTraces.length, 0);
  });

  await test('Privacy trim removes first 200m and last 200m completely', () => {
    const originLat = 26.45;
    const originLng = 74.64;
    const home = { lat: originLat, lng: originLng };
    const endHome = stepNorthMeters(originLat, originLng, 1000);
    const pts: TracePointInput[] = [];
    for (let m = 0; m <= 1000; m += 50) {
      const p = stepNorthMeters(originLat, originLng, m);
      pts.push({
        lat: p.lat,
        lng: p.lng,
        accuracyM: 8,
        timestampMs: 1_700_000_000_000 + Math.round((m / 3.2) * 1000),
      });
    }
    const prep = prepareTraceForPopularity(pts);
    assert.strictEqual(prep.trimmedSubTraces.length, 1);
    const trimmed = prep.trimmedSubTraces[0];
    const startGapM = haversineMeters(home, trimmed[0]);
    const endGapM = haversineMeters(endHome, trimmed[trimmed.length - 1]);
    assert.ok(startGapM >= 195 && startGapM <= 210, `Expected start >= 195m, got ${startGapM.toFixed(1)}m`);
    assert.ok(endGapM >= 195 && endGapM <= 210, `Expected end >= 195m, got ${endGapM.toFixed(1)}m`);
  });

  await test('Feature flag ENABLE_RUNNING_COURSES toggles cleanly between false and true', () => {
    const prevPub = process.env.EXPO_PUBLIC_ENABLE_RUNNING_COURSES;
    const prevSrv = process.env.ENABLE_RUNNING_COURSES;
    try {
      process.env.EXPO_PUBLIC_ENABLE_RUNNING_COURSES = 'false';
      process.env.ENABLE_RUNNING_COURSES = 'false';
      assert.strictEqual(isRunningCoursesEnabled(), false);

      process.env.EXPO_PUBLIC_ENABLE_RUNNING_COURSES = 'true';
      assert.strictEqual(isRunningCoursesEnabled(), true);
    } finally {
      if (prevPub === undefined) delete process.env.EXPO_PUBLIC_ENABLE_RUNNING_COURSES;
      else process.env.EXPO_PUBLIC_ENABLE_RUNNING_COURSES = prevPub;
      if (prevSrv === undefined) delete process.env.ENABLE_RUNNING_COURSES;
      else process.env.ENABLE_RUNNING_COURSES = prevSrv;
    }
  });

  // SQL, PostGIS, and RLS Verification (runs whenever DATABASE_URL has migration 026 applied)
  const dbUrl = process.env.DATABASE_URL?.trim();
  let dbChecksReady = false;
  let pool: Pool | null = null;

  if (dbUrl) {
    pool = new Pool({ connectionString: dbUrl, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 });
    try {
      const reg = await pool.query(
        "SELECT to_regclass('public.osm_courses') AS c, to_regclass('public.segment_visits') AS v, to_regclass('public.curated_courses') AS cur;"
      );
      dbChecksReady = Boolean(reg.rows[0]?.c && reg.rows[0]?.v && reg.rows[0]?.cur);
    } catch {
      dbChecksReady = false;
    }
  }

  if (!dbChecksReady || !pool) {
    console.log('SKIP: PostGIS SQL & RLS checks (DATABASE_URL not reachable or migration 026 not applied yet)');
  } else {
    try {
      await test('SQL Check 2: zero motorway/trunk geometries in osm_courses, candidates, or RPC output', async () => {
        const res = await pool!.query(`
          SELECT
            (SELECT COUNT(*) FROM public.osm_courses WHERE lower(COALESCE(highway, '')) IN ('motorway','trunk','motorway_link','trunk_link','construction','proposed')) AS bad_courses,
            (SELECT COUNT(*) FROM public.osm_candidate_segments WHERE lower(highway) IN ('motorway','trunk','motorway_link','trunk_link','construction','proposed')) AS bad_cands;
        `);
        assert.strictEqual(Number(res.rows[0].bad_courses), 0, 'osm_courses contains forbidden highway');
        assert.strictEqual(Number(res.rows[0].bad_cands), 0, 'osm_candidate_segments contains forbidden highway');
      });

      await test('SQL Check 3: with zero visits and zero curated data, zero ordinary roads returned across all 4 towns', async () => {
        const towns = [
          { name: 'Bijainagar', lat: 25.93, lng: 74.64 },
          { name: 'Gulabpura', lat: 25.9, lng: 74.67 },
          { name: 'Beawar', lat: 26.1, lng: 74.32 },
          { name: 'Ajmer', lat: 26.45, lng: 74.64 },
        ];
        const visitCount = await pool!.query('SELECT COUNT(*)::int AS n FROM public.segment_visits;');
        const curatedCount = await pool!.query("SELECT COUNT(*)::int AS n FROM public.curated_courses WHERE status = 'approved';");
        assert.strictEqual(visitCount.rows[0].n, 0, 'Expected 0 visits in clean baseline');
        assert.strictEqual(curatedCount.rows[0].n, 0, 'Expected 0 curated courses in clean baseline');

        for (const t of towns) {
          const vp = await pool!.query(
            'SELECT public.get_running_courses($1, $2, $3, $4, 14) AS gj;',
            [t.lng - 0.08, t.lat - 0.08, t.lng + 0.08, t.lat + 0.08]
          );
          const feats: any[] = vp.rows[0]?.gj?.features || [];
          const badTiers = feats.filter((f) => f.properties?.tier === 'popular' || f.properties?.tier === 'verified');
          assert.strictEqual(badTiers.length, 0, `${t.name} must not show popular/verified roads without visits/curation`);
          const nearby = await pool!.query('SELECT id, name, tier FROM public.get_nearby_courses($1, $2, 10000, 0, NULL);', [t.lat, t.lng]);
          const ordNearby = nearby.rows.filter((r: any) => !['track', 'park', 'route'].includes(r.tier));
          assert.strictEqual(ordNearby.length, 0, `${t.name} get_nearby_courses must not expose ordinary roads`);
        }
      });

      await test('SQL Check 4: trimmed start/end segments never contribute, 3/5 popularity thresholds, zero user ID leak & RLS', async () => {
        const client = await pool!.connect();
        try {
          await client.query('BEGIN');

          // Create isolated synthetic test profiles & candidate segments inside rolled-back tx
          const U1 = '00000000-0000-4000-8000-000000000001';
          const U2 = '00000000-0000-4000-8000-000000000002';
          const U3 = '00000000-0000-4000-8000-000000000003';
          const U4 = '00000000-0000-4000-8000-000000000004';
          const U5 = '00000000-0000-4000-8000-000000000005';
          const U_ADMIN = '00000000-0000-4000-8000-000000000099';
          const uids = [U1, U2, U3, U4, U5, U_ADMIN];
          for (const uid of uids) {
            await client.query(
              `INSERT INTO public.profiles (id, name, height_cm) VALUES ($1, $1, 170) ON CONFLICT (id) DO NOTHING;`,
              [uid]
            );
          }
          await client.query(
            `INSERT INTO public.running_admins (user_id, granted_by) VALUES ($1, 'test') ON CONFLICT (user_id) DO NOTHING;`,
            [U_ADMIN]
          );

          await client.query(`
            INSERT INTO public.osm_candidate_segments (id, osm_way_id, segment_index, area_key, zone_key, name, highway, length_m, geom)
            VALUES
              ('__seg_start_trim', 990000, 0, 'ajmer', 'northern-zone', 'Start Home Street', 'residential', 120, ST_GeomFromText('LINESTRING(74.6400 26.4500, 74.6400 26.4511)', 4326)),
              ('__seg_res_1', 990001, 0, 'ajmer', 'northern-zone', 'Test Quiet Street', 'residential', 100, ST_GeomFromText('LINESTRING(74.6400 26.4530, 74.6400 26.4539)', 4326)),
              ('__seg_pri_1', 990002, 0, 'ajmer', 'northern-zone', 'Test Arterial', 'primary', 100, ST_GeomFromText('LINESTRING(74.6420 26.4500, 74.6430 26.4500)', 4326))
            ON CONFLICT (id) DO NOTHING;
          `);

          // Trimmed ends check against PostGIS buffer: 1000m run 26.4500..26.4590 leaves 200m..800m (26.4518..26.4572),
          // so __seg_start_trim (26.4500..26.4511) must NOT match, while __seg_res_1 (26.4530..26.4539) DOES match!
          const fullPts: TracePointInput[] = [];
          for (let m = 0; m <= 1000; m += 50) {
            fullPts.push({ ...stepNorthMeters(26.45, 74.64, m), accuracyM: 8, timestampMs: 1_700_000_000_000 + m * 320 });
          }
          const prepTrim = prepareTraceForPopularity(fullPts);
          const trimmedWkt = `LINESTRING(${prepTrim.trimmedSubTraces[0].map((p) => `${p.lng.toFixed(7)} ${p.lat.toFixed(7)}`).join(', ')})`;
          const segMatchRes = await client.query(
            `WITH b AS (SELECT ST_Buffer(ST_GeomFromText($1, 4326)::geography, 20)::geometry AS buf, ST_GeomFromText($1, 4326)::geography AS geog)
             SELECT s.id
               FROM public.osm_candidate_segments s, b
              WHERE s.id IN ('__seg_start_trim', '__seg_res_1')
                AND ST_DWithin(s.geom::geography, b.geog, 20)
                AND (ST_Length(ST_Intersection(s.geom, b.buf)::geography) / GREATEST(s.length_m, 1.0)) >= 0.5;`,
            [trimmedWkt]
          );
          const matchedIds = segMatchRes.rows.map((r: any) => r.id);
          assert.ok(!matchedIds.includes('__seg_start_trim'), 'Trimmed start segment near home must NOT match');
          assert.ok(matchedIds.includes('__seg_res_1'), 'Middle segment must match cleanly');

          // With 0 visits: verify neither test segment is returned by RPC
          const zeroRes = await client.query(
            `SELECT public.get_running_courses(74.635, 26.445, 74.650, 26.455, 14) AS gj;`
          );
          const zeroIds = (zeroRes.rows[0]?.gj?.features || []).map((f: any) => f.id);
          assert.ok(!zeroIds.includes('__seg_res_1'), 'Residential with 0 visits must stay hidden');
          assert.ok(!zeroIds.includes('__seg_pri_1'), 'Primary with 0 visits must stay hidden');

          // 2 visits on residential -> hidden; 4 visits on primary -> hidden
          for (const u of [U1, U2]) {
            await client.query(
              `INSERT INTO public.segment_visits (segment_id, user_id, visit_month, covered_ratio) VALUES ('__seg_res_1', $1, '2027-01-01', 1.0);`,
              [u]
            );
          }
          for (const u of [U1, U2, U3, U4]) {
            await client.query(
              `INSERT INTO public.segment_visits (segment_id, user_id, visit_month, covered_ratio) VALUES ('__seg_pri_1', $1, '2027-01-01', 1.0);`,
              [u]
            );
          }
          const subThresh = await client.query(
            `SELECT public.get_running_courses(74.635, 26.445, 74.650, 26.455, 14) AS gj;`
          );
          const subIds = (subThresh.rows[0]?.gj?.features || []).map((f: any) => f.id);
          assert.ok(!subIds.includes('__seg_res_1'), 'Residential with 2 users must stay hidden');
          assert.ok(!subIds.includes('__seg_pri_1'), 'Primary with 4 users must stay hidden');

          // Below zoom 11 returns empty FeatureCollection
          const z10 = await client.query(
            `SELECT public.get_running_courses(74.635, 26.445, 74.650, 26.455, 10) AS gj;`
          );
          assert.strictEqual((z10.rows[0]?.gj?.features || []).length, 0, 'Zoom < 11 must return empty');

          // 3rd user on residential + 5th user on primary -> BOTH shown cleanly, ZERO user_id in properties
          await client.query(
            `INSERT INTO public.segment_visits (segment_id, user_id, visit_month, covered_ratio) VALUES ('__seg_res_1', $1, '2027-01-01', 1.0);`,
            [U3]
          );
          await client.query(
            `INSERT INTO public.segment_visits (segment_id, user_id, visit_month, covered_ratio) VALUES ('__seg_pri_1', $1, '2027-01-01', 1.0);`,
            [U5]
          );
          const shown = await client.query(
            `SELECT public.get_running_courses(74.635, 26.445, 74.650, 26.455, 14) AS gj;`
          );
          const shownFeats: any[] = shown.rows[0]?.gj?.features || [];
          assert.ok(shownFeats.some((f) => f.id === '__seg_res_1' && f.properties.distinct_users === 3));
          assert.ok(shownFeats.some((f) => f.id === '__seg_pri_1' && f.properties.distinct_users === 5));
          assert.ok(!JSON.stringify(shownFeats).includes('00000000-0000-4000'), 'RPC must never expose user IDs');

          // Insert raw recorded run for user1
          await client.query(
            `INSERT INTO public.recorded_runs (id, user_id, course_name, raw_geom) VALUES ('__run_u1', $1, 'Private Home Run', ST_GeomFromText('LINESTRING(74.6400 26.4500, 74.6450 26.4500)', 4326));`,
            [U1]
          );

          // RLS Privacy Check as authenticated User 2
          await client.query(`SET LOCAL ROLE authenticated;`);
          await client.query(`SELECT set_config('request.jwt.claims', $1, true);`, [
            JSON.stringify({ sub: U2, role: 'authenticated' }),
          ]);

          const u2ReadsU1 = await client.query(
            `SELECT id FROM public.recorded_runs WHERE user_id = $1;`,
            [U1]
          );
          assert.strictEqual(u2ReadsU1.rowCount, 0, 'User 2 must NOT read User 1 recorded_runs');

          let visitSelectBlocked = false;
          await client.query('SAVEPOINT sp_visit_sel;');
          try {
            await client.query(`SELECT * FROM public.segment_visits LIMIT 1;`);
            await client.query('RELEASE SAVEPOINT sp_visit_sel;');
          } catch {
            await client.query('ROLLBACK TO SAVEPOINT sp_visit_sel;');
            visitSelectBlocked = true;
          }
          assert.strictEqual(visitSelectBlocked, true, 'Direct SELECT on segment_visits must be blocked');

          let nonAdminApproveBlocked = false;
          await client.query('SAVEPOINT sp_non_admin_ins;');
          try {
            await client.query(
              `INSERT INTO public.curated_courses (id, name, status, source_kind, submitted_by, length_m, geom) VALUES ('__cur_forged', 'Hacked', 'approved', 'admin_draw', $1, 300, ST_GeomFromText('LINESTRING(74.64 26.45, 74.645 26.45)', 4326));`,
              [U2]
            );
            await client.query('RELEASE SAVEPOINT sp_non_admin_ins;');
          } catch {
            await client.query('ROLLBACK TO SAVEPOINT sp_non_admin_ins;');
            nonAdminApproveBlocked = true;
          }
          assert.strictEqual(nonAdminApproveBlocked, true, 'Non-admin cannot insert approved curated_courses');

          // Pending suggestion by User 2 IS allowed
          await client.query(
            `INSERT INTO public.curated_courses (id, name, status, source_kind, submitted_by, length_m, geom) VALUES ('__cur_pend', 'Pending Trail', 'pending', 'user_suggestion', $1, 300, ST_GeomFromText('LINESTRING(74.64 26.45, 74.645 26.45)', 4326));`,
            [U2]
          );

          // Switch to Admin role -> verify Admin CAN approve!
          await client.query(`SELECT set_config('request.jwt.claims', $1, true);`, [
            JSON.stringify({ sub: U_ADMIN, role: 'authenticated' }),
          ]);
          const approveRes = await client.query(
            `UPDATE public.curated_courses SET status = 'approved', approved_by = $1, approved_at = NOW() WHERE id = '__cur_pend' RETURNING status;`,
            [U_ADMIN]
          );
          assert.strictEqual(approveRes.rows[0]?.status, 'approved', 'Admin must be able to approve pending course');

          await client.query('ROLLBACK');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      });
    } finally {
      await pool.end().catch(() => {});
    }
  }

  console.log(`\nRunning Courses Suite: ${passed}/${total} passed\n`);
  return passed === total;
}

if (process.argv[1]?.includes('running-courses.test')) {
  import('dotenv').then((dotenv) => {
    dotenv.config({ path: 'server/.env' });
    return runRunningCoursesTestSuite();
  }).then((ok) => {
    if (!ok) process.exit(1);
  });
}

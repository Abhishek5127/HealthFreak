import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { Pool, loadServerEnv } from '../deps';
import { ALLOWED_GOALS, loadAndValidateDataset } from '../rules';
import { ExerciseLibraryService } from '../../../server/src/exercises/exerciseLibraryService';
import { exerciseRouter } from '../../../server/src/routes/exerciseRoutes';
import { SupabaseDb } from '../../../server/src/db/supabaseClient';
import { createClient } from '../deps';

loadServerEnv();

async function listAllBucketObjects(supabase: any, folder: string): Promise<Set<string>> {
  const out = new Set<string>();
  let offset = 0;
  while (true) {
    const { data, error } = await supabase.storage.from('exercise-media').list(folder, {
      limit: 1000,
      offset,
    });
    if (error) throw error;
    if (!data || data.length === 0) break;
    for (const f of data) {
      if (f.name) out.add(`${folder}/${f.name}`);
    }
    if (data.length < 1000) break;
    offset += 1000;
  }
  return out;
}

async function runTests() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed++;
      console.log(`PASS: ${name}`);
    } catch (err: any) {
      console.error(`FAIL: ${name} -> ${err.message}`);
      throw err;
    }
  };

  try {
    // 1. Active DB count === 1315 (9 needs_review rows skipped via is_active=false) & goal tags valid
    await check('1. Active DB count excludes needs_review (1315 active, 9 skipped) and goal_tags valid', async () => {
      const { report } = loadAndValidateDataset();
      const cntRes = await pool.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE is_active)::int AS active, count(*) FILTER (WHERE needs_review AND NOT is_active)::int AS skipped FROM public.exercises');
      assert.strictEqual(cntRes.rows[0].total, report.totalRecords, 'DB total count must match valid source records');
      assert.strictEqual(cntRes.rows[0].active + cntRes.rows[0].skipped, report.totalRecords);
      assert.strictEqual(cntRes.rows[0].skipped, 9);

      const activeReviewLeak = await pool.query('SELECT count(*)::int AS cnt FROM public.exercises WHERE is_active = TRUE AND needs_review = TRUE');
      assert.strictEqual(activeReviewLeak.rows[0].cnt, 0, 'All needs_review rows must be inactive');

      const badGoals = await pool.query(
        `SELECT source_id, goal_tags FROM public.exercises WHERE NOT (goal_tags <@ $1::text[])`,
        [ALLOWED_GOALS as unknown as string[]]
      );
      assert.strictEqual(badGoals.rowCount, 0, 'Found disallowed goal_tags');
    });

    // 2. All 1324 GIFs and thumbnails exist in private exercise-media bucket + HTTP GET on signed GIF URLs
    await check('2. All 1315 active GIFs & thumbnails exist in private bucket and signed GIF URLs load 200 OK', async () => {
      const dbPaths = await pool.query('SELECT source_id, gif_path, thumb_path FROM public.exercises WHERE is_active = TRUE ORDER BY source_id');
      const bucketGifs = await listAllBucketObjects(supabase, 'videos');
      const bucketThumbs = await listAllBucketObjects(supabase, 'images');

      for (const r of dbPaths.rows as Array<{ source_id: string; gif_path: string; thumb_path: string }>) {
        assert.ok(bucketGifs.has(r.gif_path), `Missing GIF in bucket: ${r.gif_path}`);
        assert.ok(bucketThumbs.has(r.thumb_path), `Missing thumb in bucket: ${r.thumb_path}`);
      }

      // Sign all 1324 GIFs in chunks and verify HTTP HEAD/GET loads cleanly on sampled batches & full sign check
      const paths = (dbPaths.rows as Array<{ gif_path: string }>).map((r) => r.gif_path);
      const signedUrls: string[] = [];
      for (let i = 0; i < paths.length; i += 200) {
        const chunk = paths.slice(i, i + 200);
        const { data, error } = await supabase.storage.from('exercise-media').createSignedUrls(chunk, 1800);
        assert.ifError(error);
        assert.strictEqual(data?.length, chunk.length);
        for (const entry of data!) {
          assert.ok(entry.signedUrl, `Missing signedUrl for ${entry.path}`);
          signedUrls.push(entry.signedUrl);
        }
      }
      assert.strictEqual(signedUrls.length, 1315);

      // Live HTTP fetch check across all 1324 signed GIF URLs honoring rate limits
      let cursor = 0;
      let loadedCount = 0;
      const worker = async () => {
        while (true) {
          const idx = cursor++;
          if (idx >= signedUrls.length) break;
          let status = 0;
          for (let attempt = 1; attempt <= 6; attempt++) {
            try {
              const res = await fetch(signedUrls[idx], { method: 'HEAD' });
              status = res.status;
              if (status === 200) break;
              if (status === 429 || status >= 500) {
                const retryAfter = parseInt(res.headers.get('retry-after') || '0', 10);
                const waitMs = Math.max(retryAfter * 1000, 2000 * attempt);
                await new Promise((r) => setTimeout(r, waitMs));
                continue;
              }
              break;
            } catch {
              await new Promise((r) => setTimeout(r, 1000 * attempt));
            }
          }
          assert.strictEqual(status, 200, `Expected 200 for signed GIF index ${idx}, got ${status}`);
          loadedCount++;
          await new Promise((r) => setTimeout(r, 25));
        }
      };
      await Promise.all(Array.from({ length: 4 }, () => worker()));
      assert.strictEqual(loadedCount, 1315);
    });

    // 3. Search: bicep & biceps (primary before secondary, NO unrelated triceps upper-arms leak)
    await check('3. Search "bicep" and "biceps" separate primary target vs secondary and exclude pure triceps', async () => {
      const r1 = await ExerciseLibraryService.searchExercises({ query: 'bicep', limit: 200, offset: 0 });
      const r2 = await ExerciseLibraryService.searchExercises({ query: 'biceps', limit: 200, offset: 0 });
      assert.ok(r1.pagination.totalCount > 140, `Expected >140 bicep results, got ${r1.pagination.totalCount}`);
      assert.strictEqual(r1.pagination.totalCount, r2.pagination.totalCount);
      assert.ok(r1.primaryMatches.length > 100);
      assert.ok(r1.secondaryMatches.length > 0);

      // Verify ordering: all primary_target precede secondary_muscle
      let seenSecondary = false;
      for (const item of r1.items) {
        if (item.match_group === 'secondary_muscle') seenSecondary = true;
        if (item.match_group === 'primary_target') {
          assert.strictEqual(seenSecondary, false, 'Primary match appeared after secondary match');
          assert.strictEqual(item.target_muscle.toLowerCase(), 'biceps');
        }
        if (item.target_muscle.toLowerCase() === 'triceps') {
          assert.ok(
            item.secondary_muscles.includes('biceps') || item.name.toLowerCase().includes('bicep'),
            `Pure triceps exercise leaked into bicep search: ${item.name}`
          );
        }
        // Bandwidth check: list response carries thumb_url only (no gifUrl field)
        assert.ok(item.thumb_url && item.thumb_url.includes('token='), 'Thumbnail signed URL missing');
        assert.strictEqual((item as any).gifUrl, undefined, 'GIF URL must not be signed in list search');
      }
    });

    // 4. Search: dumbell, dumbel, dumbbell, db
    await check('4. Search "dumbell", "dumbel", "dumbbell", "db" return dumbbell exercises', async () => {
      for (const q of ['dumbell', 'dumbel', 'dumbbell', 'db']) {
        const res = await ExerciseLibraryService.searchExercises({ query: q, limit: 50, offset: 0 });
        assert.ok(res.pagination.totalCount >= 294, `Expected >=294 for "${q}", got ${res.pagination.totalCount}`);
        assert.ok(res.items.every((i) => i.equipment.toLowerCase() === 'dumbbell' || i.support_equipment.includes('dumbbell') || i.name.toLowerCase().includes('dumbbell')));
      }
    });

    // 5. Search: machines + everyday words
    await check('5. Search machines ("leg press", "lat pulldown", "smith", "cable") and everyday words', async () => {
      const legPress = await ExerciseLibraryService.searchExercises({ query: 'leg press', limit: 25 });
      assert.ok(legPress.pagination.totalCount >= 3 && legPress.pagination.totalCount <= 25);
      assert.ok(legPress.items.every((i) => i.name.toLowerCase().includes('leg') || i.machine_name === 'leg press'));

      const latPulldown = await ExerciseLibraryService.searchExercises({ query: 'lat pulldown', limit: 25 });
      assert.ok(latPulldown.pagination.totalCount >= 3);

      for (const q of ['smith', 'cable', 'abs', 'stomach', 'chest', 'pecs', 'shoulders', 'delts', 'thighs', 'quads', 'butt', 'glutes', 'back', 'lats']) {
        const res = await ExerciseLibraryService.searchExercises({ query: q, limit: 10 });
        assert.ok(res.pagination.totalCount > 0, `Expected >0 matches for "${q}"`);
      }
    });

    // 6. Search: "no equipment" never returns a pull-up or bench dip
    await check('6. Search "no equipment" excludes pull-ups and bench exercises', async () => {
      const res = await ExerciseLibraryService.searchExercises({ query: 'no equipment', limit: 200, offset: 0 });
      assert.ok(res.pagination.totalCount > 50);
      for (const item of res.items) {
        assert.strictEqual(item.requires_equipment, false, `Row ${item.name} had requires_equipment=true`);
        assert.ok(!/pull[- ]?up|chin[- ]?up|bench dip/i.test(item.name), `Equipment exercise leaked into no equipment: ${item.name}`);
      }
    });

    // 7. Search: combined terms ("dumbbell bicep", "home chest") & pagination
    await check('7. Combined searches "dumbbell bicep", "home chest" and pagination', async () => {
      const dbBicep = await ExerciseLibraryService.searchExercises({ query: 'dumbbell bicep', limit: 50 });
      assert.ok(dbBicep.pagination.totalCount > 5);
      for (const item of dbBicep.items) {
        assert.strictEqual(item.equipment.toLowerCase(), 'dumbbell');
        const hasBicep =
          item.target_muscle.toLowerCase() === 'biceps' ||
          item.secondary_muscles.includes('biceps') ||
          item.name.toLowerCase().includes('bicep');
        assert.ok(hasBicep, `Expected bicep match, got ${item.name}`);
      }

      const homeChestP1 = await ExerciseLibraryService.searchExercises({ query: 'home chest', limit: 10, offset: 0 });
      const homeChestP2 = await ExerciseLibraryService.searchExercises({ query: 'home chest', limit: 10, offset: 10 });
      assert.ok(homeChestP1.pagination.totalCount > 15);
      assert.strictEqual(homeChestP1.pagination.hasMore, true);
      const p1Ids = new Set(homeChestP1.items.map((x) => x.id));
      for (const item of [...homeChestP1.items, ...homeChestP2.items]) {
        assert.ok(item.location === 'home' || item.location === 'both', `Gym-only item in home chest: ${item.name}`);
      }
      assert.ok(homeChestP2.items.every((x) => !p1Ids.has(x.id)), 'Pagination overlap between page 1 and 2');
    });

    // 8. Recommendations: pain exclusions, Fix 2 ("joint" & "upper back"), Fix 3 (needs_review excluded on pain), PCOS/thyroid fallback
    await check('8. recommend_exercises safety rules, Fix 2 ("joint", "upper back"), Fix 3 (needs_review), PCOS fallback', async () => {
      const backRec = await ExerciseLibraryService.recommendExercises({
        location: 'home',
        equipmentOwned: ['dumbbell'],
        goal: 'weight_loss',
        mood: 'Energized',
        level: 'beginner',
        painAreas: ['back'],
        limit: 30,
      });
      assert.ok(backRec.items.length > 0);
      assert.strictEqual(backRec.safety.excludedNeedsReview, true);
      for (const item of backRec.items) {
        assert.ok(!item.caution_areas.includes('lower_back'), `"back" pain failed to exclude lower_back caution: ${item.name}`);
        assert.strictEqual(item.needs_review, false, 'Pain user must never receive needs_review=true');
      }

      const jointRec = await ExerciseLibraryService.recommendExercises({
        location: 'home',
        equipmentOwned: [],
        goal: 'metabolic_fitness',
        mood: 'Balanced',
        level: 'beginner',
        painAreas: ['joint'],
        limit: 20,
      });
      assert.strictEqual(jointRec.safety.conservativeMode, true);
      assert.ok(jointRec.safety.unmappedPainAreas.includes('joint'));
      for (const item of jointRec.items) {
        assert.notStrictEqual(item.impact_level, 'high');
        assert.notStrictEqual(item.exercise_type, 'plyometric');
        assert.ok(item.intensity <= 3);
        assert.strictEqual(item.needs_review, false);
      }

      const upperBackRec = await ExerciseLibraryService.recommendExercises({
        location: 'home',
        equipmentOwned: [],
        goal: 'pcos_pcod',
        mood: 'Calm',
        level: 'beginner',
        painAreas: ['upper back'],
        limit: 20,
      });
      assert.strictEqual(upperBackRec.safety.conservativeMode, true);
      assert.ok(upperBackRec.safety.unmappedPainAreas.includes('upper back'));
      assert.strictEqual(upperBackRec.goalResolution.goalFallbackUsed, true);
      assert.strictEqual(upperBackRec.goalResolution.expertReviewRequired, true);
      for (const item of upperBackRec.items) {
        assert.ok(!item.caution_areas.includes('lower_back'), `"upper back" must also exclude lower_back: ${item.name}`);
        assert.strictEqual(item.needs_review, false);
      }
    });

    // 9. Fix 4: Detail media endpoint requires auth & returns signed GIF URL on open
    await check('9. Detail media returns signed GIF + attribution and route requires auth', async () => {
      const detail = await ExerciseLibraryService.getExerciseDetailWithMedia('0001');
      assert.ok(detail);
      assert.ok(detail.gifUrl && detail.gifUrl.includes('token='));
      assert.ok(detail.attribution.includes('Gym visual'));
      const res = await fetch(detail.gifUrl!, { method: 'HEAD' });
      assert.strictEqual(res.status, 200);

      // Verify router rejects unauthenticated requests with 401 Unauthorized (Fix 4)
      let statusCode = 200;
      let bodyPayload: any = null;
      const mockReq: any = { headers: {}, method: 'GET', url: '/0001/media', originalUrl: '/api/exercises/0001/media', params: { id: '0001' } };
      const mockRes: any = {
        status(code: number) { statusCode = code; return this; },
        json(obj: any) { bodyPayload = obj; return this; },
      };
      await new Promise<void>((resolve) => {
        (exerciseRouter as any)(mockReq, mockRes, () => resolve());
        setImmediate(() => resolve());
      });
      assert.strictEqual(statusCode, 401, `Expected 401 for unauthenticated media call, got ${statusCode}`);
      assert.strictEqual(bodyPayload?.success, false);
    });

    // 10. CSV exists for needs_review=true rows
    await check('10. needs_review.csv exists and matches DB count', async () => {
      const csvPath = path.resolve(__dirname, '../logs/needs_review.csv');
      assert.ok(fs.existsSync(csvPath), `Missing ${csvPath}`);
      const dbRes = await pool.query('SELECT count(*)::int AS cnt FROM public.exercises WHERE needs_review = TRUE');
      const lines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
      assert.strictEqual(lines.length - 1, dbRes.rows[0].cnt, 'CSV row count must match DB needs_review count');
    });

    console.log(`\nALL ${passed} ACCEPTANCE CHECKS PASSED!`);
  } finally {
    await pool.end();
    await SupabaseDb.getPool()?.end();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

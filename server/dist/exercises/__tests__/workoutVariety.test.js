"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const assert_1 = __importDefault(require("assert"));
const crypto_1 = require("crypto");
const supabaseClient_js_1 = require("../../db/supabaseClient.js");
const workoutPlanService_js_1 = require("../workoutPlanService.js");
const REQUEST_SCENARIOS = [
    // 10 body_part values
    { label: 'bp:chest', category: 'body_part', prompt: 'create a chest workout', defaultLocation: 'gym', expectedBodyParts: ['chest'] },
    { label: 'bp:back', category: 'body_part', prompt: 'create a back workout', defaultLocation: 'gym', expectedBodyParts: ['back'] },
    { label: 'bp:shoulders', category: 'body_part', prompt: 'create a shoulders workout', defaultLocation: 'gym', expectedBodyParts: ['shoulders'] },
    { label: 'bp:upper arms', category: 'body_part', prompt: 'create an upper arms workout', defaultLocation: 'gym', expectedBodyParts: ['upper arms'] },
    { label: 'bp:lower arms', category: 'body_part', prompt: 'create a lower arms workout', defaultLocation: 'gym', expectedBodyParts: ['lower arms'] },
    { label: 'bp:upper legs', category: 'body_part', prompt: 'create an upper legs workout', defaultLocation: 'gym', expectedBodyParts: ['upper legs'] },
    { label: 'bp:lower legs', category: 'body_part', prompt: 'create a lower legs workout', defaultLocation: 'gym', expectedBodyParts: ['lower legs'] },
    { label: 'bp:waist', category: 'body_part', prompt: 'create a waist workout', defaultLocation: 'gym', expectedBodyParts: ['waist'] },
    { label: 'bp:cardio', category: 'body_part', prompt: 'create a cardio workout', defaultLocation: 'gym', expectedBodyParts: ['cardio'] },
    { label: 'bp:neck', category: 'body_part', prompt: 'create a neck workout', defaultLocation: 'gym', expectedBodyParts: ['neck'] },
    // Target muscles
    { label: 'tgt:pectorals', category: 'target_muscle', prompt: 'recommend pectorals workout', defaultLocation: 'gym', expectedTargets: ['pectorals'] },
    { label: 'tgt:lats', category: 'target_muscle', prompt: 'recommend lats workout', defaultLocation: 'gym', expectedTargets: ['lats'] },
    { label: 'tgt:upper back', category: 'target_muscle', prompt: 'recommend upper back workout', defaultLocation: 'gym', expectedTargets: ['upper back'] },
    { label: 'tgt:delts', category: 'target_muscle', prompt: 'recommend delts workout', defaultLocation: 'gym', expectedTargets: ['delts'] },
    { label: 'tgt:biceps', category: 'target_muscle', prompt: 'recommend biceps workout', defaultLocation: 'gym', expectedTargets: ['biceps'] },
    { label: 'tgt:triceps', category: 'target_muscle', prompt: 'recommend triceps workout', defaultLocation: 'gym', expectedTargets: ['triceps'] },
    { label: 'tgt:forearms', category: 'target_muscle', prompt: 'recommend forearms workout', defaultLocation: 'gym', expectedTargets: ['forearms'] },
    { label: 'tgt:quads', category: 'target_muscle', prompt: 'recommend quads workout', defaultLocation: 'gym', expectedTargets: ['quads'] },
    { label: 'tgt:hamstrings', category: 'target_muscle', prompt: 'recommend hamstrings workout', defaultLocation: 'gym', expectedTargets: ['hamstrings'] },
    { label: 'tgt:glutes', category: 'target_muscle', prompt: 'recommend glutes workout', defaultLocation: 'gym', expectedTargets: ['glutes'] },
    { label: 'tgt:calves', category: 'target_muscle', prompt: 'recommend calves workout', defaultLocation: 'gym', expectedTargets: ['calves'] },
    { label: 'tgt:abs', category: 'target_muscle', prompt: 'recommend abs workout', defaultLocation: 'gym', expectedTargets: ['abs'] },
    { label: 'tgt:cardiovascular', category: 'target_muscle', prompt: 'recommend cardiovascular system workout', defaultLocation: 'gym', expectedTargets: ['cardiovascular system'] },
    { label: 'tgt:levator scapulae', category: 'target_muscle', prompt: 'recommend levator scapulae workout', defaultLocation: 'gym', expectedTargets: ['levator scapulae'] },
    // Combinations & splits
    { label: 'combo:chest+triceps', category: 'split_combo', prompt: 'create a chest + triceps workout', defaultLocation: 'gym', expectedBodyParts: ['chest', 'upper arms'] },
    { label: 'split:push', category: 'split_combo', prompt: 'give me a push day workout', defaultLocation: 'gym' },
    { label: 'split:pull', category: 'split_combo', prompt: 'give me a pull day workout', defaultLocation: 'gym' },
    { label: 'split:legs', category: 'split_combo', prompt: 'give me a leg day workout', defaultLocation: 'gym' },
    { label: 'split:upper_body', category: 'split_combo', prompt: 'give me an upper body workout', defaultLocation: 'gym' },
    { label: 'split:full_body', category: 'split_combo', prompt: 'give me a full body workout', defaultLocation: 'gym' },
    // Equipment & Place requests
    { label: 'eq:dumbbell_only', category: 'equip_place', prompt: 'create a dumbbell only chest workout', defaultLocation: 'gym', expectedEquipment: ['dumbbell'] },
    { label: 'eq:no_equipment', category: 'equip_place', prompt: 'create a no equipment workout', defaultLocation: 'home', requireNoEquipment: true },
    { label: 'place:home', category: 'equip_place', prompt: 'create a home workout', defaultLocation: 'home' },
    { label: 'place:gym', category: 'equip_place', prompt: 'create a gym workout', defaultLocation: 'gym' },
    // Open request
    { label: 'open:today', category: 'open', prompt: "give me today's workout", defaultLocation: 'gym', isOpen: true },
];
const PAIN_AREAS = ['none', 'neck', 'shoulder', 'elbow', 'wrist', 'lower_back', 'hip', 'knee', 'ankle'];
function maxBackToBackOverlapPerMuscle(prev, curr, musclePoolCounts) {
    const prevByMuscle = new Map();
    for (const e of prev.exercises) {
        const k = e.targetMuscle.toLowerCase();
        if (!prevByMuscle.has(k))
            prevByMuscle.set(k, new Set());
        prevByMuscle.get(k).add(e.exerciseId);
    }
    const currByMuscle = new Map();
    for (const e of curr.exercises) {
        const k = e.targetMuscle.toLowerCase();
        if (!currByMuscle.has(k))
            currByMuscle.set(k, new Set());
        currByMuscle.get(k).add(e.exerciseId);
    }
    let maxOverlapAny = 0;
    let maxOverlapHealthy = 0;
    let hadThinMuscle = false;
    for (const [m, cSet] of currByMuscle.entries()) {
        const pSet = prevByMuscle.get(m);
        if (!pSet)
            continue;
        let overlap = 0;
        for (const id of cSet)
            if (pSet.has(id))
                overlap++;
        if (overlap > maxOverlapAny)
            maxOverlapAny = overlap;
        const mCount = musclePoolCounts.get(m) ?? 0;
        if (mCount >= 12) {
            if (overlap > maxOverlapHealthy)
                maxOverlapHealthy = overlap;
        }
        else {
            hadThinMuscle = true;
        }
    }
    return { maxOverlapAny, maxOverlapHealthy, hadThinMuscle };
}
async function runTests() {
    const pool = supabaseClient_js_1.SupabaseDb.getPool();
    const supabase = supabaseClient_js_1.SupabaseDb.getClient();
    if (!pool)
        throw new Error('DATABASE_URL not configured');
    const testUsers = [];
    const createTestUser = async (opts) => {
        const uid = (0, crypto_1.randomUUID)();
        testUsers.push(uid);
        await pool.query(`INSERT INTO public.profiles (id, email, name, workout_location, workout_equipment, activity_level, goal, weight_kg)
       VALUES ($1, $2, 'Variety Test User', $3, $4, 'moderately_active', $5, 72)`, [
            uid,
            `variety-${uid}@healthfreak.test`,
            opts.location,
            opts.equipment || [],
            opts.goal || 'metabolic_fitness',
        ]);
        if (opts.painArea && opts.painArea !== 'none') {
            await pool.query(`INSERT INTO public.user_issues (id, user_id, title, category, severity, status, first_reported_at, last_mentioned_at)
         VALUES ($1, $2, $3, 'pain', 'moderate', 'open', NOW(), NOW())`, [(0, crypto_1.randomUUID)(), uid, `${opts.painArea} pain`]);
        }
        return uid;
    };
    try {
        const summaryRows = [];
        const sampleWorkouts = {};
        const allChosenGifPaths = new Set();
        const activeCache = new Map();
        const dbActiveRes = await pool.query(`SELECT id, needs_review, is_active, requires_equipment, lower(equipment) AS equipment, location, lower(target_muscle) AS target_muscle, caution_areas FROM public.exercises`);
        for (const r of dbActiveRes.rows) {
            activeCache.set(String(r.id), r);
        }
        const computeMusclePoolCounts = (scenario, pain) => {
            const mCounts = new Map();
            for (const row of activeCache.values()) {
                if (!row.is_active || row.needs_review)
                    continue;
                if (pain !== 'none' && row.caution_areas.includes(pain))
                    continue;
                if (scenario.defaultLocation === 'home' && !['home', 'both'].includes(row.location))
                    continue;
                if (scenario.requireNoEquipment && (row.requires_equipment || row.equipment !== 'body weight'))
                    continue;
                if (scenario.expectedEquipment && !scenario.expectedEquipment.includes(row.equipment))
                    continue;
                mCounts.set(row.target_muscle, (mCounts.get(row.target_muscle) || 0) + 1);
            }
            return mCounts;
        };
        let totalWorkoutsGenerated = 0;
        let totalViolations = 0;
        console.log(`Running 10 consecutive workouts across ${REQUEST_SCENARIOS.length} request types x ${PAIN_AREAS.length} pain states...`);
        const queue = [];
        for (const scenario of REQUEST_SCENARIOS) {
            for (const pain of PAIN_AREAS) {
                queue.push({ scenario, pain });
            }
        }
        let qIdx = 0;
        const runPair = async (scenario, pain) => {
            const uid = await createTestUser({
                location: scenario.defaultLocation,
                equipment: [],
                painArea: pain,
            });
            const generateWithRetry = async (attempt = 1) => {
                try {
                    return await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                        userId: uid,
                        userMessage: scenario.prompt,
                        source: 'ai_coach',
                    });
                }
                catch (err) {
                    if (attempt <= 3 && /connection terminated|econnreset|timeout|etimedout/i.test(String(err?.message || ''))) {
                        await new Promise((r) => setTimeout(r, 800 * attempt));
                        return generateWithRetry(attempt + 1);
                    }
                    throw err;
                }
            };
            const runs = [];
            const musclePoolCounts = computeMusclePoolCounts(scenario, pain);
            let violations = 0;
            let maxOverlap = 0;
            let maxHealthyOverlap = 0;
            let sawThinMuscle = false;
            let recencyRelaxedRuns = 0;
            let zeroSafeRuns = 0;
            let focusPoolCount = 0;
            for (let i = 0; i < 10; i++) {
                const w = await generateWithRetry();
                totalWorkoutsGenerated++;
                runs.push(w);
                if (w.poolStats) {
                    focusPoolCount = w.poolStats.focusPoolCount;
                    if (w.poolStats.recencyRelaxed)
                        recencyRelaxedRuns++;
                    if (w.poolStats.noSafeExercises)
                        zeroSafeRuns++;
                }
                for (const ex of w.exercises) {
                    allChosenGifPaths.add(ex.gifPath);
                    const dbRow = activeCache.get(ex.exerciseId);
                    if (!dbRow || !dbRow.is_active || dbRow.needs_review) {
                        violations++;
                        console.error(`VIOLATION inactive/needs_review: ${scenario.label}/${pain}: ${ex.name}`);
                    }
                    if (pain !== 'none' && ex.cautionAreas.includes(pain)) {
                        violations++;
                        console.error(`VIOLATION pain(${pain}) leaked: ${scenario.label}: ${ex.name}`);
                    }
                    if (scenario.requireNoEquipment && (dbRow?.requires_equipment || ex.equipment.toLowerCase() !== 'body weight')) {
                        violations++;
                        console.error(`VIOLATION no-equipment leaked: ${scenario.label}: ${ex.name} (${ex.equipment})`);
                    }
                    if (scenario.expectedEquipment && !scenario.expectedEquipment.includes(ex.equipment.toLowerCase())) {
                        violations++;
                        console.error(`VIOLATION expectedEquipment(${scenario.expectedEquipment}): got ${ex.equipment}`);
                    }
                    if (scenario.defaultLocation === 'home' && !['home', 'both'].includes(ex.location)) {
                        violations++;
                        console.error(`VIOLATION home location leaked gym-only: ${ex.name}`);
                    }
                }
                if (i > 0 && !w.poolStats?.noSafeExercises && !runs[i - 1].poolStats?.noSafeExercises) {
                    const ov = maxBackToBackOverlapPerMuscle(runs[i - 1], w, musclePoolCounts);
                    if (ov.maxOverlapAny > maxOverlap)
                        maxOverlap = ov.maxOverlapAny;
                    if (ov.maxOverlapHealthy > maxHealthyOverlap)
                        maxHealthyOverlap = ov.maxOverlapHealthy;
                    if (ov.hadThinMuscle)
                        sawThinMuscle = true;
                }
            }
            assert_1.default.strictEqual(violations, 0, `Violations found for ${scenario.label} / ${pain}`);
            const desiredCount = runs[0]?.exercises.length || 5;
            const poolLargeEnough = focusPoolCount >= Math.max(16, desiredCount * 4) && !sawThinMuscle;
            if (zeroSafeRuns < 10 && !scenario.isOpen) {
                assert_1.default.ok(maxHealthyOverlap <= 1, `Back-to-back overlap (${maxHealthyOverlap}) exceeded 1 on healthy muscle pool for ${scenario.label} / ${pain} (pool=${focusPoolCount})`);
            }
            totalViolations += violations;
            const counts = runs.map((r) => r.exercises.length);
            const status = zeroSafeRuns === 10
                ? 'NO_SAFE_EXERCISES'
                : poolLargeEnough
                    ? 'PASS'
                    : 'THIN_POOL';
            summaryRows.push({
                scenario: scenario.label,
                pain,
                runs: 10,
                poolCount: focusPoolCount,
                minEx: Math.min(...counts),
                maxEx: Math.max(...counts),
                maxOverlapPerMuscle: maxOverlap,
                recencyRelaxedRuns,
                zeroSafeRuns,
                violations,
                status,
            });
            if (pain === 'none' && ['bp:chest', 'tgt:biceps', 'combo:chest+triceps', 'split:push', 'eq:dumbbell_only', 'open:today', 'bp:neck'].includes(scenario.label)) {
                sampleWorkouts[`${scenario.label}_run1`] = {
                    title: runs[0].title,
                    mood: runs[0].mood,
                    exercises: runs[0].exercises.map((e) => `${e.name} [${e.equipment}, ${e.sets}x${e.reps ?? `${e.durationSeconds}s`}, rest ${e.restSeconds}s]`),
                };
                sampleWorkouts[`${scenario.label}_run2`] = {
                    title: runs[1].title,
                    mood: runs[1].mood,
                    exercises: runs[1].exercises.map((e) => `${e.name} [${e.equipment}, ${e.sets}x${e.reps ?? `${e.durationSeconds}s`}, rest ${e.restSeconds}s]`),
                };
            }
            if (pain === 'shoulder' && scenario.label === 'bp:shoulders') {
                sampleWorkouts['shoulders_with_shoulder_pain'] = {
                    title: runs[0].title,
                    noSafeExercises: runs[0].poolStats?.noSafeExercises,
                    safetySummary: runs[0].safetySummary,
                    exerciseCount: runs[0].exercises.length,
                };
            }
        };
        const workers = Array.from({ length: 4 }, async () => {
            while (true) {
                const idx = qIdx++;
                if (idx >= queue.length)
                    break;
                const { scenario, pain } = queue[idx];
                await runPair(scenario, pain);
                if ((idx + 1) % 15 === 0 || idx === queue.length - 1) {
                    console.log(`Progress: ${idx + 1}/${queue.length} pairs completed (${totalWorkoutsGenerated} workouts)...`);
                }
            }
        });
        await Promise.all(workers);
        // Behavioral tests: Goal + Mood, Conversation-History Pain, "Give me something different", "Swap this"
        console.log('\nRunning targeted behavioral feature assertions...');
        // A) "Give me something different" replaces everything
        {
            const uid = await createTestUser({ location: 'gym' });
            const w1 = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: uid,
                userMessage: 'create a chest workout',
            });
            const w2 = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: uid,
                userMessage: 'give me something different',
            });
            const s1 = new Set(w1.exercises.map((e) => e.exerciseId));
            const overlap = w2.exercises.filter((e) => s1.has(e.exerciseId)).length;
            assert_1.default.strictEqual(overlap, 0, `Expected 0 overlap after "give me something different", got ${overlap}`);
            console.log('PASS: "Give me something different" replaced 100% of exercises cleanly');
        }
        // B) "Swap this" replaces strictly 1 exercise in the same slot
        {
            const uid = await createTestUser({ location: 'gym' });
            const w1 = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: uid,
                userMessage: 'create a back workout',
            });
            const targetIdx = 1;
            const beforeId = w1.exercises[targetIdx].exerciseId;
            const wSwapped = await workoutPlanService_js_1.WorkoutPlanService.swapExerciseInWorkout({
                userId: uid,
                workoutId: w1.id,
                exerciseIndex: targetIdx,
            });
            assert_1.default.ok(wSwapped && wSwapped.exercises.length === w1.exercises.length);
            assert_1.default.notStrictEqual(wSwapped.exercises[targetIdx].exerciseId, beforeId, 'Swapped slot should change');
            for (let idx = 0; idx < w1.exercises.length; idx++) {
                if (idx !== targetIdx) {
                    assert_1.default.strictEqual(wSwapped.exercises[idx].exerciseId, w1.exercises[idx].exerciseId, `Other slot ${idx} changed unexpectedly`);
                }
            }
            console.log('PASS: "Swap this" replaced strictly 1 exercise in the same slot');
        }
        // C) Conversation history pain extraction blocks unsafe exercises immediately
        {
            const uid = await createTestUser({ location: 'gym' });
            const w = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: uid,
                userMessage: 'give me a quads workout',
                conversationHistory: [
                    { role: 'user', content: 'Hey coach, I have sharp knee pain today when bending' },
                ],
            });
            for (const ex of w.exercises) {
                assert_1.default.ok(!ex.cautionAreas.includes('knee'), `Knee caution leaked from conversationHistory: ${ex.name}`);
            }
            console.log('PASS: Conversation history pain ("sharp knee pain") enforced immediately');
        }
        // D) Goal & Mood modulate sets, reps, rest, and intensity
        {
            const uidGain = await createTestUser({ location: 'gym', goal: 'weight_gain' });
            const uidLoss = await createTestUser({ location: 'gym', goal: 'weight_loss' });
            const gainEnergized = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: uidGain,
                userMessage: 'create a chest workout',
                mood: 'Energized',
            });
            const gainLowEnergy = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: uidGain,
                userMessage: 'create a chest workout',
                mood: 'Low Energy',
            });
            const lossBalanced = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: uidLoss,
                userMessage: 'create a chest workout',
                mood: 'Balanced',
            });
            const gEnMain = gainEnergized.exercises[1];
            const gLoMain = gainLowEnergy.exercises[1];
            const lBaMain = lossBalanced.exercises[1];
            assert_1.default.ok(gEnMain.sets > gLoMain.sets, `Energized sets (${gEnMain.sets}) must exceed Low Energy sets (${gLoMain.sets})`);
            assert_1.default.ok(gEnMain.restSeconds < gLoMain.restSeconds, `Energized rest (${gEnMain.restSeconds}s) must be shorter than Low Energy rest (${gLoMain.restSeconds}s)`);
            assert_1.default.ok((gainEnergized.targetIntensity || 0) > (gainLowEnergy.targetIntensity || 0), 'Target intensity must increase from Low Energy to Energized');
            assert_1.default.ok((lBaMain.reps || 0) > (gEnMain.reps || 0) || lBaMain.restSeconds < gEnMain.restSeconds, 'weight_loss vs weight_gain must differ in reps/rest');
            sampleWorkouts['goal_mood_comparison'] = {
                weight_gain_Energized: `${gEnMain.name}: ${gEnMain.sets}x${gEnMain.reps}, rest ${gEnMain.restSeconds}s, intensity ${gainEnergized.targetIntensity}`,
                weight_gain_LowEnergy: `${gLoMain.name}: ${gLoMain.sets}x${gLoMain.reps}, rest ${gLoMain.restSeconds}s, intensity ${gainLowEnergy.targetIntensity}`,
                weight_loss_Balanced: `${lBaMain.name}: ${lBaMain.sets}x${lBaMain.reps}, rest ${lBaMain.restSeconds}s, intensity ${lossBalanced.targetIntensity}`,
            };
            console.log('PASS: Goal & Mood modulated sets, reps, restSeconds, and targetIntensity');
        }
        // E) Verify EVERY unique GIF chosen across the entire test suite loads 200 OK via signed URL
        const gifArray = [...allChosenGifPaths].filter(Boolean);
        console.log(`\nVerifying ${gifArray.length} unique chosen GIFs load HTTP 200 from Supabase Storage...`);
        const signedGifUrls = [];
        for (let i = 0; i < gifArray.length; i += 200) {
            const chunk = gifArray.slice(i, i + 200);
            const { data, error } = await supabase.storage.from('exercise-media').createSignedUrls(chunk, 1800);
            assert_1.default.ifError(error);
            for (const entry of data || []) {
                assert_1.default.ok(entry.signedUrl, `Missing signedUrl for GIF ${entry.path}`);
                signedGifUrls.push(entry.signedUrl);
            }
        }
        assert_1.default.strictEqual(signedGifUrls.length, gifArray.length);
        let cursor = 0;
        let gifOkCount = 0;
        const worker = async () => {
            while (true) {
                const idx = cursor++;
                if (idx >= signedGifUrls.length)
                    break;
                let status = 0;
                for (let attempt = 1; attempt <= 5; attempt++) {
                    try {
                        const res = await fetch(signedGifUrls[idx], { method: 'HEAD' });
                        status = res.status;
                        if (status === 200)
                            break;
                        await new Promise((r) => setTimeout(r, 1500 * attempt));
                    }
                    catch {
                        await new Promise((r) => setTimeout(r, 1000 * attempt));
                    }
                }
                assert_1.default.strictEqual(status, 200, `GIF failed to load (status=${status}) at index ${idx}`);
                gifOkCount++;
                await new Promise((r) => setTimeout(r, 20));
            }
        };
        await Promise.all(Array.from({ length: 6 }, () => worker()));
        console.log(`PASS: All ${gifOkCount}/${gifArray.length} unique chosen GIFs returned HTTP 200 OK`);
        // Compact summary & thin/failed reporting
        const thinOrEmpty = summaryRows.filter((r) => r.status !== 'PASS');
        const summaryTotals = {
            totalScenarios: REQUEST_SCENARIOS.length,
            painStatesPerScenario: PAIN_AREAS.length,
            totalConsecutiveWorkouts: totalWorkoutsGenerated,
            totalSafetyOrEquipmentViolations: totalViolations,
            passHealthyPools: summaryRows.filter((r) => r.status === 'PASS').length,
            thinPools: summaryRows.filter((r) => r.status === 'THIN_POOL').length,
            zeroSafeCombinations: summaryRows.filter((r) => r.status === 'NO_SAFE_EXERCISES').length,
            uniqueGifsVerified200: gifOkCount,
        };
        try {
            const fs = await import('fs');
            const scratchDir = 'C:/Users/itzab/.gemini/antigravity/brain/79b1f7da-2ee6-45d4-9c46-1e7bba793b6e/scratch';
            fs.mkdirSync(scratchDir, { recursive: true });
            fs.writeFileSync(`${scratchDir}/variety_test_report.json`, JSON.stringify({ summaryTotals, summaryRows, thinOrEmpty, sampleWorkouts }, null, 2), 'utf8');
        }
        catch { }
        console.log('\n=== TEST MATRIX TOTALS ===');
        console.log(summaryTotals);
        console.log('\n=== SUMMARY TABLE (NO PAIN vs SAMPLE PAIN STATES + ALL THIN/ZERO COMBINATIONS) ===');
        console.table(summaryRows.filter((r) => r.pain === 'none' || r.status !== 'PASS'));
        console.log('\n=== THIN & ZERO-SAFE COMBINATIONS DETAIL ===');
        console.table(thinOrEmpty);
        console.log('\n=== SAMPLE WORKOUTS ===');
        console.log(JSON.stringify(sampleWorkouts, null, 2));
    }
    finally {
        for (const uid of testUsers) {
            await pool.query('DELETE FROM public.user_main_lift_pins WHERE user_id = $1', [uid]).catch(() => { });
            await pool.query('DELETE FROM public.workout_generation_history WHERE user_id = $1', [uid]).catch(() => { });
            await pool.query('DELETE FROM public.workout_activities WHERE user_id = $1', [uid]).catch(() => { });
            await pool.query('DELETE FROM public.user_issues WHERE user_id = $1', [uid]).catch(() => { });
            await pool.query('DELETE FROM public.profiles WHERE id = $1', [uid]).catch(() => { });
        }
        await pool.end();
    }
}
runTests().catch((err) => {
    console.error(err);
    process.exit(1);
});

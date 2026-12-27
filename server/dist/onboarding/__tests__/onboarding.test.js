"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runOnboardingAcceptanceTests = runOnboardingAcceptanceTests;
const assert_1 = __importDefault(require("assert"));
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const express_1 = __importDefault(require("express"));
const pglite_1 = require("@electric-sql/pglite");
const supabaseClient_js_1 = require("../../db/supabaseClient.js");
const secrets_js_1 = require("../../config/secrets.js");
const callLimitEnforcer_js_1 = require("../../coach/callLimitEnforcer.js");
const callService_js_1 = require("../../services/callService.js");
const tokenService_js_1 = require("../../livekit/tokenService.js");
const coachRoutes_js_1 = require("../../routes/coachRoutes.js");
const voiceRoutes_js_1 = require("../../routes/voiceRoutes.js");
const planGenerationService_js_1 = require("../../plans/planGenerationService.js");
const planService_js_1 = require("../../services/planService.js");
const coachContextService_js_1 = require("../../services/coachContextService.js");
const questions_config_js_1 = require("../questions.config.js");
const sessionService_js_1 = require("../sessionService.js");
const validator_js_1 = require("../validator.js");
const onboardingCoach_js_1 = require("../onboardingCoach.js");
const migrationsDir = fs_1.default.existsSync(path_1.default.resolve(process.cwd(), 'src/db/migrations'))
    ? path_1.default.resolve(process.cwd(), 'src/db/migrations')
    : path_1.default.resolve(process.cwd(), 'server/src/db/migrations');
const SAMPLE_ANSWERS = {
    q01: { value: 'Reduce belly fat and feel more energetic daily', raw: 'Reduce belly fat and feel more energetic daily' },
    q02: { value: { has_target: true, description: 'Gradual 3 months', duration_weeks: 12 }, raw: 'Over the next 3 months' },
    q05: { value: [], raw: 'none' },
    q11: { value: { allergies: ['peanuts', 'marshmallows'], intolerances: ['lactose'] }, raw: 'Peanuts and marshmallows allergy, lactose intolerant' },
};
function signCoachHeaders(method, routePath, callId, body = '') {
    const ts = String(Date.now());
    const secret = (0, secrets_js_1.getCoachHmacSecret)();
    const bodyHash = crypto_1.default.createHash('sha256').update(Buffer.from(body, 'utf8')).digest('hex');
    const canonical = `${ts}\n${method.toUpperCase()}\n${routePath}\n${bodyHash}\n${callId}`;
    const sig = crypto_1.default.createHmac('sha256', secret).update(canonical).digest('hex');
    return {
        'Content-Type': 'application/json',
        'X-Coach-Call-Id': callId,
        'X-Coach-Timestamp': ts,
        'X-Coach-Signature': sig,
    };
}
async function setupPgDb() {
    const pg = new pglite_1.PGlite();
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
    const migDir = migrationsDir;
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
        '023_trim_onboarding_to_four_questions.sql',
    ];
    for (const f of files) {
        await pg.exec(fs_1.default.readFileSync(path_1.default.join(migDir, f), 'utf8'));
    }
    // Test fixture schema for exercise recommendation & master plans inside PGlite (without pg_trgm extension)
    await pg.exec(`
    CREATE TABLE IF NOT EXISTS public.exercises (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      source_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      body_part TEXT NOT NULL,
      target_muscle TEXT NOT NULL,
      muscle_group TEXT,
      secondary_muscles TEXT[] NOT NULL DEFAULT '{}',
      equipment TEXT NOT NULL,
      instructions_en TEXT NOT NULL,
      instructions_hi TEXT NOT NULL DEFAULT '',
      steps_en TEXT[] NOT NULL DEFAULT '{}',
      steps_hi TEXT[] NOT NULL DEFAULT '{}',
      gif_path TEXT NOT NULL,
      thumb_path TEXT NOT NULL,
      attribution TEXT NOT NULL,
      requires_equipment BOOLEAN NOT NULL DEFAULT TRUE,
      support_equipment TEXT[] NOT NULL DEFAULT '{}',
      machine_name TEXT,
      location TEXT NOT NULL CHECK (location IN ('home', 'gym', 'both')),
      difficulty TEXT NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
      exercise_type TEXT NOT NULL CHECK (exercise_type IN ('strength', 'cardio', 'stretch', 'mobility', 'plyometric')),
      mechanic TEXT NOT NULL CHECK (mechanic IN ('compound', 'isolation')),
      movement_pattern TEXT NOT NULL CHECK (movement_pattern IN ('push', 'pull', 'squat', 'hinge', 'lunge', 'carry', 'rotation', 'core', 'other')),
      "position" TEXT NOT NULL CHECK ("position" IN ('standing', 'seated', 'lying', 'kneeling', 'hanging')),
      is_unilateral BOOLEAN NOT NULL DEFAULT FALSE,
      impact_level TEXT NOT NULL CHECK (impact_level IN ('low', 'medium', 'high')),
      intensity SMALLINT NOT NULL CHECK (intensity BETWEEN 1 AND 5),
      space_needed TEXT NOT NULL CHECK (space_needed IN ('mat', 'small', 'large')),
      is_quiet BOOLEAN NOT NULL DEFAULT TRUE,
      goal_tags TEXT[] NOT NULL DEFAULT '{}',
      mood_tags TEXT[] NOT NULL DEFAULT '{}',
      caution_areas TEXT[] NOT NULL DEFAULT '{}',
      default_sets SMALLINT,
      default_reps SMALLINT,
      default_duration_sec INTEGER,
      rest_sec INTEGER NOT NULL DEFAULT 60,
      met_estimate NUMERIC(4,2) NOT NULL DEFAULT 4.0,
      easier_variant_id UUID,
      harder_variant_id UUID,
      tag_source TEXT NOT NULL DEFAULT 'rule',
      needs_review BOOLEAN NOT NULL DEFAULT FALSE,
      review_reason TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
    for (const postMig of [
        '015_workout_activities_and_gym_flag.sql',
        '016_workout_variety_and_tracking.sql',
        '018_master_plan_context_and_payload.sql',
    ]) {
        await pg.exec(fs_1.default.readFileSync(path_1.default.join(migDir, postMig), 'utf8'));
    }
    await pg.exec(`
    INSERT INTO public.exercises (
      source_id, name, slug, body_part, target_muscle, muscle_group, secondary_muscles,
      equipment, instructions_en, steps_en, gif_path, thumb_path, attribution,
      requires_equipment, location, difficulty, exercise_type, mechanic, movement_pattern,
      "position", is_unilateral, impact_level, intensity, space_needed, is_quiet,
      goal_tags, mood_tags, caution_areas, default_sets, default_reps, default_duration_sec,
      rest_sec, met_estimate
    ) VALUES
    ('0662', 'push-up', 'push-up-test', 'chest', 'pectorals', 'chest', ARRAY['triceps'],
      'body weight', 'Keep core braced and lower chest gently.', ARRAY['Plank position', 'Bend elbows', 'Push up'],
      '/ex/0662.gif', '/ex/0662.jpg', 'test', FALSE, 'home', 'beginner', 'strength', 'compound', 'push',
      'kneeling', FALSE, 'low', 2, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Low Energy'], ARRAY[]::TEXT[], 3, 10, NULL, 60, 4.0),
    ('1311', 'bodyweight squat', 'bw-squat-test', 'upper legs', 'quads', 'legs', ARRAY['glutes'],
      'body weight', 'Sit hips back smoothly.', ARRAY['Stand tall', 'Lower hips', 'Rise up'],
      '/ex/1311.gif', '/ex/1311.jpg', 'test', FALSE, 'home', 'beginner', 'strength', 'compound', 'squat',
      'standing', FALSE, 'low', 2, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Low Energy'], ARRAY[]::TEXT[], 3, 12, NULL, 60, 4.5),
    ('3211', 'forearm plank', 'plank-test', 'waist', 'abs', 'core', ARRAY['shoulders'],
      'body weight', 'Hold steady trunk line.', ARRAY['Rest on forearms', 'Brace core', 'Breathe slowly'],
      '/ex/3211.gif', '/ex/3211.jpg', 'test', FALSE, 'home', 'beginner', 'strength', 'isolation', 'core',
      'lying', FALSE, 'low', 2, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Low Energy'], ARRAY[]::TEXT[], 3, NULL, 30, 45, 3.5),
    ('3294', 'glute bridge', 'glute-bridge-test', 'upper legs', 'glutes', 'legs', ARRAY['hamstrings'],
      'body weight', 'Press heels and lift hips slowly.', ARRAY['Lie on back', 'Bend knees', 'Lift hips'],
      '/ex/3294.gif', '/ex/3294.jpg', 'test', FALSE, 'home', 'beginner', 'strength', 'compound', 'hinge',
      'lying', FALSE, 'low', 1, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Low Energy'], ARRAY[]::TEXT[], 3, 12, NULL, 45, 3.2),
    ('1457', 'superman row', 'superman-row-test', 'back', 'lats', 'back', ARRAY['upper back'],
      'body weight', 'Lift chest slightly and squeeze shoulder blades.', ARRAY['Lie prone', 'Pull elbows back', 'Lower smoothly'],
      '/ex/1457.gif', '/ex/1457.jpg', 'test', FALSE, 'home', 'beginner', 'strength', 'compound', 'pull',
      'lying', FALSE, 'low', 1, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Low Energy'], ARRAY[]::TEXT[], 3, 12, NULL, 45, 3.4),
    ('0414', 'pike shoulder tap', 'shoulder-tap-test', 'shoulders', 'delts', 'shoulders', ARRAY['abs'],
      'body weight', 'Tap opposite shoulder without hip sway.', ARRAY['High plank', 'Tap left shoulder', 'Tap right shoulder'],
      '/ex/0414.gif', '/ex/0414.jpg', 'test', FALSE, 'home', 'beginner', 'strength', 'compound', 'push',
      'standing', FALSE, 'low', 2, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Low Energy'], ARRAY[]::TEXT[], 3, 12, NULL, 45, 3.6),
    ('0243', 'triceps bench dip', 'triceps-dip-test', 'upper arms', 'triceps', 'arms', ARRAY['biceps','forearms'],
      'body weight', 'Lower hips slowly with elbows tucked.', ARRAY['Hands on edge', 'Bend elbows', 'Press up'],
      '/ex/0243.gif', '/ex/0243.jpg', 'test', FALSE, 'home', 'beginner', 'strength', 'compound', 'push',
      'seated', FALSE, 'low', 2, 'small', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Low Energy'], ARRAY[]::TEXT[], 3, 10, NULL, 45, 3.5),
    ('9001', 'cat cow stretch', 'cat-cow-test', 'back', 'upper back', 'spine', ARRAY['abs'],
      'body weight', 'Flow smoothly between arch and round.', ARRAY['Hands and knees', 'Arch gently', 'Round spine'],
      '/ex/9001.gif', '/ex/9001.jpg', 'test', FALSE, 'home', 'beginner', 'stretch', 'compound', 'other',
      'kneeling', FALSE, 'low', 1, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Calm','Low Energy'], ARRAY[]::TEXT[], 2, NULL, 30, 30, 2.5),
    ('9002', 'warrior pose', 'warrior-pose-test', 'upper legs', 'quads', 'quads', ARRAY['glutes'],
      'body weight', 'Hold lunge stance softly.', ARRAY['Step back', 'Bend front knee', 'Raise arms'],
      '/ex/9002.gif', '/ex/9002.jpg', 'test', FALSE, 'home', 'beginner', 'stretch', 'compound', 'lunge',
      'standing', TRUE, 'low', 2, 'mat', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Calm'], ARRAY[]::TEXT[], 2, NULL, 30, 30, 2.8),
    ('1160', 'high knees', 'high-knees-test', 'cardio', 'cardiovascular system', 'cardio', ARRAY['quads'],
      'body weight', 'Drive knees rhythmically at comfortable pace.', ARRAY['Stand tall', 'Lift knees alternating'],
      '/ex/1160.gif', '/ex/1160.jpg', 'test', FALSE, 'home', 'beginner', 'cardio', 'compound', 'other',
      'standing', FALSE, 'low', 2, 'small', TRUE, ARRAY['weight_loss','metabolic_fitness','energy_vitality'],
      ARRAY['Balanced','Energized'], ARRAY[]::TEXT[], 3, NULL, 30, 45, 5.5);
  `);
    return pg;
}
async function seedProfile(pg, userId, opts = {}) {
    const { age = 26, heightCm = 175, weightKg = 74, targetWeightKg = 68, onboardingCompleted = true } = opts;
    await pg.query(`INSERT INTO public.profiles (id, name, age, height_cm, weight_kg, target_weight_kg, biological_sex, goal, preferred_language, onboarding_completed)
     VALUES ($1, 'Test User', $2, $3, $4, $5, 'male', 'weight_loss', 'hinglish', $6)
     ON CONFLICT (id) DO UPDATE SET age = EXCLUDED.age, height_cm = EXCLUDED.height_cm, weight_kg = EXCLUDED.weight_kg, target_weight_kg = EXCLUDED.target_weight_kg, onboarding_completed = EXCLUDED.onboarding_completed`, [userId, age, heightCm, weightKg, targetWeightKg, onboardingCompleted]);
}
async function answerRange(userId, callId, questionIds, skipFinalConfirmFor) {
    for (const qId of questionIds) {
        const sample = SAMPLE_ANSWERS[qId];
        const res = await sessionService_js_1.OnboardingSessionService.submitAnswer({
            userId,
            callId,
            questionId: qId,
            extraction: {
                question_id: qId,
                verdict: 'valid',
                value: sample.value,
                raw_utterance: sample.raw,
                reason: '',
                confidence: 0.95,
            },
        });
        assert_1.default.strictEqual(res.accepted, true, `Expected ${qId} accepted, got reason: ${res.reason}`);
        if (sample.confirm && skipFinalConfirmFor !== qId) {
            assert_1.default.strictEqual(res.needsConfirmation, true, `Expected ${qId} to require confirmation`);
            const conf = await sessionService_js_1.OnboardingSessionService.confirmAnswer({
                userId,
                callId,
                questionId: qId,
                confirmed: true,
            });
            assert_1.default.strictEqual(conf.accepted, true, `Confirmation for ${qId} failed`);
        }
    }
}
async function runOnboardingAcceptanceTests() {
    console.log('\n===============================================================');
    console.log('   COACH MACK RESUMABLE ONBOARDING — 22 ACCEPTANCE TESTS');
    console.log('===============================================================\n');
    let passed = 0;
    let total = 0;
    async function test(name, fn) {
        total++;
        try {
            await fn();
            passed++;
            console.log(`✅ PASS: ${name}`);
        }
        catch (err) {
            console.error(`❌ FAIL: ${name}`);
            console.error(`   ${err?.stack || err?.message || err}`);
        }
    }
    const pg = await setupPgDb();
    const originalPool = supabaseClient_js_1.SupabaseDb.getPool();
    supabaseClient_js_1.SupabaseDb.setPoolForTesting(pg);
    (0, sessionService_js_1.clearInMemoryOnboardingState)();
    try {
        // Tests 1, 2, 3, 4, 5, 6, 12
        await test('AT1-6 & AT12: Drop mid-onboarding, resume cleanly, kill app persists draft, no premature health_profiles, atomic idempotent commit, then normal mode', async () => {
            const uid = '11111111-1111-1111-1111-111111111101';
            await seedProfile(pg, uid);
            // Call 1: Answer q01 & q02 then drop abruptly
            const call1 = 'call_at1_1';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, call1);
            await answerRange(uid, call1, ['q01', 'q02']);
            let preCount = (await pg.query(`SELECT COUNT(*)::int AS c FROM health_profiles WHERE user_id = $1`, [uid])).rows[0];
            assert_1.default.strictEqual(preCount.c, 0, 'AT5: No health_profiles row may exist before completion');
            // Simulate abrupt drop & resume in Call 2
            const res2 = await sessionService_js_1.OnboardingSessionService.resolveCallMode(uid);
            assert_1.default.strictEqual(res2.mode, 'onboarding_resume');
            const call2 = 'call_at1_2';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, call2);
            const stateAfterDrop = await sessionService_js_1.OnboardingSessionService.getPublicState(uid);
            assert_1.default.strictEqual(stateAfterDrop.currentQuestion?.id, 'q05', 'AT1: After q02, resume starts at q05');
            assert_1.default.strictEqual(stateAfterDrop.totalQuestions, 4, 'Total questions must equal 4');
            // Answer q05 then drop again (Drop 2 -> AT3)
            await answerRange(uid, call2, ['q05']);
            // Simulate app kill right after accepted q05 -> DB must have it immediately (AT4)
            const rowBeforeKill = await sessionService_js_1.OnboardingSessionService.getSession(uid);
            assert_1.default.strictEqual(rowBeforeKill?.answers.q05.status, 'answered', 'AT4: Saved to DB right after accepted answer');
            // Call 3: resume from q11 and finish with turnId for duplicate request idempotency (AT6)
            const call3 = 'call_at1_3';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, call3);
            const beforeFinal = await sessionService_js_1.OnboardingSessionService.getPublicState(uid);
            assert_1.default.strictEqual(beforeFinal.currentQuestion?.id, 'q11');
            const finalRes1 = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                userId: uid,
                callId: call3,
                questionId: 'q11',
                turnId: 'turn_q11_dup',
                extraction: {
                    question_id: 'q11',
                    verdict: 'valid',
                    value: SAMPLE_ANSWERS.q11.value,
                    raw_utterance: SAMPLE_ANSWERS.q11.raw,
                    reason: '',
                    confidence: 0.99,
                },
            });
            assert_1.default.strictEqual(finalRes1.completed, true, 'AT6: Last answer completes onboarding');
            // Duplicate request must not create duplicate row or throw
            const finalRes2 = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                userId: uid,
                callId: call3,
                questionId: 'q11',
                turnId: 'turn_q11_dup',
                extraction: {
                    question_id: 'q11',
                    verdict: 'valid',
                    value: SAMPLE_ANSWERS.q11.value,
                    raw_utterance: SAMPLE_ANSWERS.q11.raw,
                    reason: '',
                    confidence: 0.99,
                },
            });
            assert_1.default.strictEqual(finalRes2.completed, true);
            const postCount = (await pg.query(`SELECT COUNT(*)::int AS c FROM health_profiles WHERE user_id = $1`, [uid])).rows[0];
            assert_1.default.strictEqual(postCount.c, 1, 'AT6: Exactly one health_profiles row exists');
            const completedSess = (await pg.query(`SELECT status, answers, recent_turns FROM onboarding_sessions WHERE user_id = $1`, [uid])).rows[0];
            assert_1.default.strictEqual(completedSess.status, 'completed');
            assert_1.default.deepStrictEqual(completedSess.answers, {}, 'Draft answers cleared after atomic commit');
            assert_1.default.deepStrictEqual(completedSess.recent_turns, [], 'Draft turns cleared after atomic commit');
            // AT12: Completed user always gets normal mode
            const nextRes = await sessionService_js_1.OnboardingSessionService.resolveCallMode(uid);
            assert_1.default.strictEqual(nextRes.mode, 'normal', 'AT12: Completed user gets normal call');
        });
        // Test 7: Realism rules
        await test('AT7: "Gain 100 kg in a week" rejected and never stored; adult BMI < 18.5 & >1kg/wk rejected', async () => {
            const uid = '11111111-1111-1111-1111-111111111107';
            await seedProfile(pg, uid, { age: 25, heightCm: 175, weightKg: 70, targetWeightKg: 65 });
            const callId = 'call_at7';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, callId);
            await answerRange(uid, callId, ['q01']);
            const bad = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                userId: uid,
                callId,
                questionId: 'q02',
                extraction: {
                    question_id: 'q02',
                    verdict: 'valid', // Even if LLM fails and says 'valid', server catches it!
                    value: { has_target: true, description: 'Gain 100 kg in a week', metric: 'weight_gain', change_value: 100, duration_weeks: 1 },
                    raw_utterance: 'Gain 100 kg in a week',
                    reason: '',
                    confidence: 0.9,
                },
            });
            assert_1.default.strictEqual(bad.accepted, false, 'AT7: Server must reject gain 100 kg in a week');
            const sess = await sessionService_js_1.OnboardingSessionService.getSession(uid);
            assert_1.default.strictEqual(sess?.answers.q02.value, null, 'AT7: Unrealistic value never stored');
            // Adult BMI < 18.5 target check (height 175cm -> BMI 18.5 is 56.6 kg; target 50 kg -> BMI 16.3)
            const lowBmi = (0, validator_js_1.validateQuestionAnswer)({
                questionId: 'q02',
                extraction: {
                    question_id: 'q02',
                    verdict: 'valid',
                    value: { has_target: true, description: 'Reach 50 kg in 6 months', metric: 'weight_loss', target_weight_kg: 50, duration_weeks: 26 },
                    raw_utterance: 'Reach 50 kg in 6 months',
                    reason: '',
                    confidence: 0.9,
                },
                signupProfile: { age: 25, height_cm: 175, weight_kg: 68, target_weight_kg: 50 },
            });
            assert_1.default.strictEqual(lowBmi.accepted, false, 'Target implying BMI < 18.5 rejected');
            assert_1.default.strictEqual(lowBmi.verdict, 'unrealistic');
        });
        // Test 8: Allergies vs Intolerances
        await test('AT8: "Peanuts and marshmallow allergy, lactose intolerant" -> allergies [peanuts, marshmallows], intolerances [lactose]', () => {
            const res = (0, validator_js_1.validateQuestionAnswer)({
                questionId: 'q11',
                extraction: {
                    question_id: 'q11',
                    verdict: 'valid',
                    // Even if LLM mistakenly drops lactose in allergies, server enforces lactose -> intolerances!
                    value: { allergies: ['peanuts', 'marshmallows', 'lactose'], intolerances: [] },
                    raw_utterance: 'Peanuts and marshmallows allergy, lactose intolerant',
                    reason: '',
                    confidence: 0.95,
                },
                signupProfile: { age: 26, height_cm: 170, weight_kg: 70, target_weight_kg: 65 },
            });
            assert_1.default.strictEqual(res.accepted, true);
            assert_1.default.strictEqual(res.needsConfirmation, false);
            assert_1.default.deepStrictEqual(res.normalizedValue.allergies, ['peanuts', 'marshmallows']);
            assert_1.default.deepStrictEqual(res.normalizedValue.intolerances, ['lactose']);
        });
        // Test 9: Partial allergy answer preserves allergies and still asks about intolerances
        await test('AT9: Partial q11 answer preserves allergies [peanuts] and still asks about intolerances', async () => {
            const uid = '11111111-1111-1111-1111-111111111109';
            await seedProfile(pg, uid);
            const callId = 'call_at9';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, callId);
            const first = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                userId: uid,
                callId,
                questionId: 'q11',
                extraction: {
                    question_id: 'q11',
                    verdict: 'valid',
                    value: { allergies: ['peanuts'] },
                    raw_utterance: 'Allergic to peanuts',
                    reason: '',
                    confidence: 0.9,
                },
            });
            assert_1.default.strictEqual(first.accepted, false, 'AT9: Must remain incomplete until intolerances is answered');
            const sess = await sessionService_js_1.OnboardingSessionService.getSession(uid);
            assert_1.default.deepStrictEqual(sess?.answers.q11.partial_value?.allergies, ['peanuts'], 'Allergies [peanuts] preserved partially');
            const second = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                userId: uid,
                callId,
                questionId: 'q11',
                extraction: {
                    question_id: 'q11',
                    verdict: 'valid',
                    value: { intolerances: ['lactose'] },
                    raw_utterance: 'Lactose intolerant',
                    reason: '',
                    confidence: 0.9,
                },
            });
            assert_1.default.strictEqual(second.accepted, true);
            const sess2 = await sessionService_js_1.OnboardingSessionService.getSession(uid);
            assert_1.default.deepStrictEqual(sess2?.answers.q11.value, { allergies: ['peanuts'], intolerances: ['lactose'] });
        });
        // Test 10 & 11: Noise, silence, jokes, pata nahi not stored; after 3 attempts deferred with no loop
        await test('AT10 & AT11: Noise, silence, jokes, "pata nahi" rejected; after 3 attempts question deferred with no loop', async () => {
            const uid = '11111111-1111-1111-1111-111111111110';
            await seedProfile(pg, uid);
            const callId = 'call_at10';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, callId);
            const garbageInputs = ['[silence]', 'pata nahi', 'lol haha'];
            let lastRes;
            for (const txt of garbageInputs) {
                lastRes = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                    userId: uid,
                    callId,
                    questionId: 'q01',
                    extraction: {
                        question_id: 'q01',
                        verdict: 'valid',
                        value: [],
                        raw_utterance: txt,
                        reason: '',
                        confidence: 0.2,
                    },
                });
                assert_1.default.strictEqual(lastRes.accepted, false, `Input "${txt}" must never be accepted`);
            }
            assert_1.default.strictEqual(lastRes.deferred, true, 'AT11: Deferred after 3 failed attempts');
            assert_1.default.strictEqual(lastRes.nextQuestionId, 'q02', 'AT11: Moves to next question q02 without looping on q01');
            const sess = await sessionService_js_1.OnboardingSessionService.getSession(uid);
            assert_1.default.strictEqual(sess?.answers.q01.status, 'deferred');
            assert_1.default.strictEqual(sess?.answers.q01.value, null, 'AT10: Garbage never stored');
        });
        // Test 13 & 17: Concurrent writes + stale call rejection + drop without /session/end
        await test('AT13 & AT17: Concurrent calls cannot corrupt draft; new call takes over & stale old-call turns rejected', async () => {
            const uid = '11111111-1111-1111-1111-111111111113';
            await seedProfile(pg, uid);
            const callOld = 'call_at13_old';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, callOld);
            // Simultaneous writes within same call serialize cleanly via mutex + row_version
            await Promise.all([
                sessionService_js_1.OnboardingSessionService.submitAnswer({
                    userId: uid,
                    callId: callOld,
                    questionId: 'q01',
                    extraction: { question_id: 'q01', verdict: 'valid', value: SAMPLE_ANSWERS.q01.value, raw_utterance: SAMPLE_ANSWERS.q01.raw, reason: '', confidence: 0.9 },
                }),
                sessionService_js_1.OnboardingSessionService.submitAnswer({
                    userId: uid,
                    callId: callOld,
                    questionId: 'q02',
                    extraction: { question_id: 'q02', verdict: 'valid', value: SAMPLE_ANSWERS.q02.value, raw_utterance: SAMPLE_ANSWERS.q02.raw, reason: '', confidence: 0.9 },
                }),
            ]);
            const midSess = await sessionService_js_1.OnboardingSessionService.getSession(uid);
            assert_1.default.strictEqual(midSess?.answers.q01.status, 'answered');
            assert_1.default.strictEqual(midSess?.answers.q02.status, 'answered');
            // New call starts WITHOUT /session/end on old call (drop recovery + takeover)
            const callNew = 'call_at13_new';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, callNew);
            const staleAttempt = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                userId: uid,
                callId: callOld,
                questionId: 'q05',
                extraction: { question_id: 'q05', verdict: 'valid', value: ['asthma'], raw_utterance: 'asthma', reason: '', confidence: 0.9 },
            });
            assert_1.default.strictEqual(staleAttempt.staleCall, true, 'AT17: Stale turn from dropped call must be rejected');
            const liveSess = await sessionService_js_1.OnboardingSessionService.getSession(uid);
            assert_1.default.strictEqual(liveSess?.answers.q05, undefined, 'Stale call write did not mutate draft');
        });
        // Test 14 & 19: Isolation & RLS privileges
        await test('AT14 & AT19: RLS policies isolate rows by auth.uid() and revoke client INSERT/UPDATE/DELETE', async () => {
            const privRes = await pg.query(`SELECT table_name, privilege_type FROM information_schema.role_table_grants
         WHERE grantee = 'authenticated' AND table_name IN ('onboarding_sessions', 'health_profiles')`);
            const privs = privRes.rows;
            for (const tbl of ['onboarding_sessions', 'health_profiles']) {
                const tablePrivs = privs.filter((p) => p.table_name === tbl).map((p) => p.privilege_type);
                assert_1.default.ok(tablePrivs.includes('SELECT'), `authenticated has SELECT on ${tbl}`);
                assert_1.default.ok(!tablePrivs.includes('INSERT'), `AT19: authenticated must NOT have INSERT on ${tbl}`);
                assert_1.default.ok(!tablePrivs.includes('UPDATE'), `AT19: authenticated must NOT have UPDATE on ${tbl}`);
                assert_1.default.ok(!tablePrivs.includes('DELETE'), `AT19: authenticated must NOT have DELETE on ${tbl}`);
            }
            const polRes = await pg.query(`SELECT tablename, cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('onboarding_sessions', 'health_profiles')`);
            const policies = polRes.rows;
            assert_1.default.strictEqual(policies.length, 2, 'Exactly one owner SELECT policy per table');
            assert_1.default.ok(policies.every((p) => p.cmd === 'SELECT' && p.qual.includes('auth.uid()')));
            // Separate users never cross-read
            const stateOther = await sessionService_js_1.OnboardingSessionService.getPublicState('99999999-9999-9999-9999-999999999999');
            assert_1.default.strictEqual(stateOther.answeredCount, 0);
        });
        // Test 16: Limits by mode (resumed onboarding gets 600s/720s even when prior calls completed > 0)
        await test('AT16: Resumed onboarding call gets 600s / 720s limits; normal call gets 360s / 480s', () => {
            const fiveMinAgo = new Date(Date.now() - 390 * 1000); // 6m 30s elapsed
            const resumedDecision = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
                callStartedAt: fiveMinAgo,
                completedCallsCount: 3, // Would wrongly trigger 360s/480s without callMode!
                callMode: 'onboarding_resume',
            });
            assert_1.default.strictEqual(resumedDecision.softLimitSeconds, 600);
            assert_1.default.strictEqual(resumedDecision.hardLimitSeconds, 720);
            assert_1.default.strictEqual(resumedDecision.wrap_up, false, 'AT16: Resumed onboarding should not wrap up at 6m 30s');
            const elevenMinAgo = new Date(Date.now() - 620 * 1000);
            const onboardingWrap = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
                callStartedAt: elevenMinAgo,
                completedCallsCount: 0,
                callMode: 'onboarding_resume',
            });
            assert_1.default.strictEqual(onboardingWrap.wrap_up, true);
            const normalDecision = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
                callStartedAt: fiveMinAgo,
                completedCallsCount: 0,
                callMode: 'normal',
            });
            assert_1.default.strictEqual(normalDecision.softLimitSeconds, 360);
            assert_1.default.strictEqual(normalDecision.hardLimitSeconds, 480);
            assert_1.default.strictEqual(normalDecision.wrap_up, true);
        });
        // Test 18: NULL age -> signup_incomplete; under-18 cannot set numeric weight target & no calorie deficit
        await test('AT18: NULL age returns signup_incomplete; under-18 cannot set numeric weight target', async () => {
            const nullAgeUid = '11111111-1111-1111-1111-111111111118';
            await seedProfile(pg, nullAgeUid, { age: null, onboardingCompleted: false });
            const res = await sessionService_js_1.OnboardingSessionService.resolveCallMode(nullAgeUid);
            assert_1.default.strictEqual(res.mode, 'signup_incomplete', 'AT18: NULL age must return signup_incomplete');
            const tok = await tokenService_js_1.LiveKitTokenService.createCallSessionAndToken({ userId: nullAgeUid, callType: 'in_app' });
            assert_1.default.strictEqual(tok.success, false);
            assert_1.default.strictEqual(tok.errorCode, 'SIGNUP_INCOMPLETE');
            // Under-18 user test
            const teenUid = '11111111-1111-1111-1111-111111111119';
            await seedProfile(pg, teenUid, { age: 16, heightCm: 165, weightKg: 60, targetWeightKg: 54 });
            const teenCall = 'call_at18_teen';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(teenUid, teenCall);
            await answerRange(teenUid, teenCall, ['q01']);
            const numericWeightRes = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                userId: teenUid,
                callId: teenCall,
                questionId: 'q02',
                extraction: {
                    question_id: 'q02',
                    verdict: 'valid',
                    value: { has_target: true, description: 'Lose 5 kg in 3 months', metric: 'weight_loss', change_value: 5, duration_weeks: 12 },
                    raw_utterance: 'Lose 5 kg in 3 months',
                    reason: '',
                    confidence: 0.9,
                },
            });
            assert_1.default.strictEqual(numericWeightRes.accepted, false, 'AT18: Under-18 user cannot set numeric weight target');
        });
        // Test 20: Clearance pending withholds workouts across every path; confirming unlocks them
        await test('AT20: Cardiac/restricted condition in q05 sets exercise_clearance_required=true, withholds workouts everywhere, and confirm unlocks them', async () => {
            const uid = '11111111-1111-1111-1111-111111111120';
            await seedProfile(pg, uid);
            const callId = 'call_at20';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, callId);
            for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
                const sample = q.id === 'q05'
                    ? {
                        value: ['Heart arrhythmia - doctor advised no workout'],
                        raw: 'I have heart arrhythmia and my doctor advised no workout for now',
                    }
                    : SAMPLE_ANSWERS[q.id];
                const sub = await sessionService_js_1.OnboardingSessionService.submitAnswer({
                    userId: uid,
                    callId,
                    questionId: q.id,
                    extraction: {
                        question_id: q.id,
                        verdict: 'valid',
                        value: sample.value,
                        raw_utterance: sample.raw,
                        reason: '',
                        confidence: 0.95,
                    },
                });
                assert_1.default.strictEqual(sub.accepted, true);
                if (sample.confirm) {
                    await sessionService_js_1.OnboardingSessionService.confirmAnswer({ userId: uid, callId, questionId: q.id, confirmed: true });
                }
            }
            const hp = await sessionService_js_1.OnboardingSessionService.getHealthProfile(uid);
            assert_1.default.strictEqual(hp?.exercise_clearance_required, true);
            assert_1.default.strictEqual(hp?.clearance_confirmed_at, null);
            // 20a. PlanGenerationService withholds movement items, keeps nutrition items
            const planRes = await planGenerationService_js_1.PlanGenerationService.generatePersonalizedPlanDraft({ userId: uid });
            assert_1.default.strictEqual(planRes.exerciseClearanceRequired, true);
            assert_1.default.ok(planRes.draftPlan?.items.some((i) => i.category === 'nutrition'), 'Meal plan still generated');
            assert_1.default.strictEqual(planRes.draftPlan?.items.some((i) => i.category === 'movement'), false, 'AT20: PlanGenerationService withholds workouts while clearance pending');
            // 20b. Allergen/lactose/exclusion check on generated meals
            const allMealText = (planRes.draftPlan?.items || []).map((i) => `${i.name} ${i.details}`).join(' ').toLowerCase();
            assert_1.default.ok(!allMealText.includes('peanut') && !allMealText.includes('paneer') && !allMealText.includes('milk'));
            // 20c. PlanService strips movement items too
            const psRes = await planService_js_1.PlanService.generatePlanDraft(uid, {
                title: 'Mixed Test Plan',
                overview: 'Should withhold workout and substitute peanut meal',
                dailyCalories: 2000,
                waterIntakeMl: 2500,
                safetyConstraints: [],
                items: [
                    { name: 'Peanut Butter Toast', category: 'nutrition', timing: '08:00 AM', details: 'Toast with peanuts' },
                    { name: 'Morning Squats', category: 'movement', timing: '07:00 AM', details: '3x12 bodyweight squats' },
                ],
            });
            assert_1.default.strictEqual(psRes.exerciseClearanceRequired, true);
            assert_1.default.strictEqual(psRes.plan?.items.some((i) => i.category === 'movement'), false);
            assert_1.default.strictEqual(psRes.plan?.items.some((i) => i.name.toLowerCase().includes('peanut')), false);
            // 20d. /api/coach/suggest-workout returns [] and exercise_clearance_required=true
            await callService_js_1.CallService.createOrGetCall({ callId: 'call_at20_suggest', userId: uid });
            const app = (0, express_1.default)();
            app.use(express_1.default.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
            app.use('/api/coach', coachRoutes_js_1.coachRouter);
            const srv = await new Promise((resolve) => {
                const s = app.listen(0, '127.0.0.1', () => resolve(s));
            });
            const base = `http://127.0.0.1:${srv.address().port}`;
            try {
                const body = JSON.stringify({ body_part: 'full_body', duration_minutes: 20 });
                const sugResp = await fetch(`${base}/api/coach/suggest-workout`, {
                    method: 'POST',
                    headers: signCoachHeaders('POST', '/api/coach/suggest-workout', 'call_at20_suggest', body),
                    body,
                });
                const sugJson = (await sugResp.json());
                assert_1.default.strictEqual(sugJson.exercise_clearance_required, true);
                assert_1.default.deepStrictEqual(sugJson.exercises, []);
                // 20e. Confirm doctor clearance -> unlocks workouts!
                await sessionService_js_1.OnboardingSessionService.confirmDoctorClearance(uid);
                const sugRespAfter = await fetch(`${base}/api/coach/suggest-workout`, {
                    method: 'POST',
                    headers: signCoachHeaders('POST', '/api/coach/suggest-workout', 'call_at20_suggest', body),
                    body,
                });
                const sugJsonAfter = (await sugRespAfter.json());
                assert_1.default.strictEqual(sugJsonAfter.exercise_clearance_required, false);
                assert_1.default.ok(sugJsonAfter.exercises.length > 0, 'AT20: Confirming clearance unlocks workout suggestions');
                const planUnlocked = await planGenerationService_js_1.PlanGenerationService.generatePersonalizedPlanDraft({ userId: uid });
                assert_1.default.strictEqual(planUnlocked.exerciseClearanceRequired, false);
                assert_1.default.ok(planUnlocked.draftPlan?.items.some((i) => i.category === 'movement'));
            }
            finally {
                srv.close();
            }
        });
        // Test 21: /audio-turn runner and agent.py HMAC endpoint produce identical state
        await test('AT21: /audio-turn runner (mock LLM) and agent.py HMAC tool endpoint produce the same state', async () => {
            const uidVoice = '11111111-1111-1111-1111-111111111121';
            const uidAgent = '11111111-1111-1111-1111-111111111122';
            await seedProfile(pg, uidVoice);
            await seedProfile(pg, uidAgent);
            const cVoice = 'call_at21_voice';
            const cAgent = 'call_at21_agent';
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uidVoice, cVoice);
            await callService_js_1.CallService.createOrGetCall({ callId: cAgent, userId: uidAgent, callMode: 'onboarding_new' });
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uidAgent, cAgent);
            // Run /audio-turn onboarding runner for q01
            const turnRes = await (0, onboardingCoach_js_1.runOnboardingVoiceTurn)({
                userId: uidVoice,
                callId: cVoice,
                mode: 'onboarding_new',
                userTranscript: 'I want to lose stubborn waist fat and improve energy',
                signupProfile: { age: 26, height_cm: 175, weight_kg: 74, target_weight_kg: 68 },
                limitDecision: callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({ callStartedAt: new Date(), callMode: 'onboarding_new' }),
                customExtractor: async () => JSON.stringify({
                    confirmation_decision: 'none',
                    extractions: [
                        {
                            question_id: 'q01',
                            verdict: 'valid',
                            value: 'Lose waist fat and improve daily energy',
                            raw_utterance: 'I want to lose stubborn waist fat and improve energy',
                            reason: '',
                            confidence: 0.95,
                        },
                    ],
                }),
            });
            assert_1.default.strictEqual(turnRes.state.currentQuestion?.id, 'q02');
            // Run agent.py's HMAC endpoint (/api/coach/onboarding/submit) for q01
            const app = (0, express_1.default)();
            app.use(express_1.default.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
            app.use('/api/coach', coachRoutes_js_1.coachRouter);
            const srv = await new Promise((resolve) => {
                const s = app.listen(0, '127.0.0.1', () => resolve(s));
            });
            const base = `http://127.0.0.1:${srv.address().port}`;
            try {
                const body = JSON.stringify({
                    question_id: 'q01',
                    value: 'Lose waist fat and improve daily energy',
                    verdict: 'valid',
                    raw_utterance: 'I want to lose stubborn waist fat and improve energy',
                });
                const resp = await fetch(`${base}/api/coach/onboarding/submit`, {
                    method: 'POST',
                    headers: signCoachHeaders('POST', '/api/coach/onboarding/submit', cAgent, body),
                    body,
                });
                const json = (await resp.json());
                assert_1.default.strictEqual(json.accepted, true);
                assert_1.default.strictEqual(json.nextQuestionId, turnRes.state.currentQuestion?.id, 'Both paths advance identically to q02');
            }
            finally {
                srv.close();
            }
        });
        // Test 22: Existing user without health_profiles continues using app and next call enters onboarding_new
        await test('AT22: Existing user (onboarding_completed=true, age=29) without health_profiles enters onboarding_new on next call', async () => {
            const uid = '11111111-1111-1111-1111-111111111123';
            await seedProfile(pg, uid, { age: 29, onboardingCompleted: true });
            const resolution = await sessionService_js_1.OnboardingSessionService.resolveCallMode(uid);
            assert_1.default.strictEqual(resolution.mode, 'onboarding_new');
            const tok = await tokenService_js_1.LiveKitTokenService.createCallSessionAndToken({ userId: uid, callType: 'in_app' });
            assert_1.default.strictEqual(tok.success, true);
            assert_1.default.strictEqual(tok.data?.callMode, 'onboarding_new');
            // Verify normal ContextPack never reads draft onboarding_sessions
            const pack = await coachContextService_js_1.CoachContextService.buildContextPack(uid);
            assert_1.default.strictEqual(pack.health_profile, null, 'Normal context never exposes uncommitted draft');
        });
        // Extra Layer 3 completeness & midnight sleep verification
        await test('Extra: Layer 3 detects missing q05 & sets cardiac clearance flag + midnight sleep hours utility', () => {
            assert_1.default.strictEqual((0, validator_js_1.computeSleepHours)('23:45', '06:15'), 6.5);
            const ansMap = {};
            for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
                ansMap[q.id] = {
                    status: 'answered',
                    value: SAMPLE_ANSWERS[q.id].value,
                    raw_utterance: SAMPLE_ANSWERS[q.id].raw,
                };
            }
            ansMap.q05 = {
                status: 'answered',
                value: ['Postpartum recovery'],
                raw_utterance: 'Postpartum recovery',
            };
            const clearanceCheck = (0, validator_js_1.runLayer3PreCommitValidation)(ansMap, {
                age: 28,
                height_cm: 175,
                weight_kg: 72,
                target_weight_kg: 70,
            });
            assert_1.default.strictEqual(clearanceCheck.ok, true);
            assert_1.default.strictEqual(clearanceCheck.exerciseClearanceRequired, true);
            delete ansMap.q05;
            const missingCheck = (0, validator_js_1.runLayer3PreCommitValidation)(ansMap, {
                age: 28,
                height_cm: 175,
                weight_kg: 72,
                target_weight_kg: 70,
            });
            assert_1.default.strictEqual(missingCheck.ok, false);
            assert_1.default.ok(missingCheck.reopenQuestionIds.includes('q05'), 'Missing q05 flagged by Layer 3');
        });
        await test('Extra: Devanagari Hindi speech preserved (not stripped by ASCII regex); bare "हाँ हाँ हाँ" rejected as unclear', () => {
            assert_1.default.strictEqual((0, validator_js_1.isNoiseOrUnknown)('मुझे अपना पेट और वजन कम करना है'), false);
            assert_1.default.strictEqual((0, validator_js_1.isNoiseOrUnknown)('हाँ हाँ हाँ'), true);
            const validHindi = (0, validator_js_1.validateQuestionAnswer)({
                questionId: 'q01',
                extraction: {
                    question_id: 'q01',
                    verdict: 'valid',
                    value: 'Reduce belly fat and lose weight',
                    raw_utterance: 'मुझे अपना पेट और वजन कम करना है',
                    reason: '',
                    confidence: 0.95,
                },
                signupProfile: { age: 25, height_cm: 174, weight_kg: 74, target_weight_kg: 68 },
            });
            assert_1.default.strictEqual(validHindi.accepted, true);
        });
        await test('Extra: Colloquial negatives like "not really, nothing too much" accepted directly without re-confirmation', () => {
            const q05Casual = (0, validator_js_1.validateQuestionAnswer)({
                questionId: 'q05',
                extraction: {
                    question_id: 'q05',
                    verdict: 'valid',
                    value: [],
                    raw_utterance: 'not really, nothing too much',
                    reason: '',
                    confidence: 0.9,
                },
                signupProfile: { age: 26, height_cm: 175, weight_kg: 74, target_weight_kg: 68 },
            });
            assert_1.default.strictEqual(q05Casual.accepted, true);
            assert_1.default.strictEqual(q05Casual.needsConfirmation, false);
            assert_1.default.deepStrictEqual(q05Casual.normalizedValue, []);
        });
        await test('Stream endpoint (/api/voice/chat/stream with callId) routes onboarding calls cleanly without "aage bataun?"', async () => {
            const uid = '11111111-1111-1111-1111-111111111198';
            const cid = 'call_stream_onb_1';
            await seedProfile(pg, uid, { age: 23, heightCm: 175, weightKg: 58, targetWeightKg: 66 });
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(uid, cid);
            const app = (0, express_1.default)();
            app.use(express_1.default.json());
            app.use('/api/voice', voiceRoutes_js_1.voiceRouter);
            const srv = await new Promise((resolve) => {
                const s = app.listen(0, '127.0.0.1', () => resolve(s));
            });
            const base = `http://127.0.0.1:${srv.address().port}`;
            try {
                const resp = await fetch(`${base}/api/voice/chat/stream`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        userId: uid,
                        callId: cid,
                        message: 'I want to gain 6 kg healthy muscle mass',
                    }),
                });
                assert_1.default.strictEqual(resp.status, 200);
                const sse = await resp.text();
                assert_1.default.ok(!sse.toLowerCase().includes('aage bata'), 'Must NEVER reply with normal-mode "aage bataun?"');
                const st = await sessionService_js_1.OnboardingSessionService.getPublicState(uid);
                assert_1.default.strictEqual(st.currentQuestion?.id, 'q02', 'SSE onboarding turn advanced cleanly to q02');
            }
            finally {
                srv.close();
            }
        });
    }
    finally {
        supabaseClient_js_1.SupabaseDb.setPoolForTesting(originalPool);
        await pg.close().catch(() => { });
    }
    console.log(`\nOnboarding Acceptance Suite Results: ${passed}/${total} passed\n`);
    return passed === total;
}
if (process.argv[1] && process.argv[1].includes('onboarding.test')) {
    runOnboardingAcceptanceTests().then((ok) => process.exit(ok ? 0 : 1));
}

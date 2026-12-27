"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OnboardingSessionService = void 0;
exports.registerPostCommitPlanHook = registerPostCommitPlanHook;
exports.clearInMemoryOnboardingState = clearInMemoryOnboardingState;
exports.isExerciseClearancePending = isExerciseClearancePending;
exports.pickNextQuestionId = pickNextQuestionId;
exports.onOnboardingProfileMutated = onOnboardingProfileMutated;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const questions_config_js_1 = require("./questions.config.js");
const validator_js_1 = require("./validator.js");
const DEFAULT_LOCK_TTL_SECONDS = parseInt(process.env.ONBOARDING_LOCK_TTL_SECONDS || '90', 10);
// In-memory fallback stores only used when Postgres pool is absent (legacy dev/unit suites)
const memSessions = new Map();
const memHealthProfiles = new Map();
const memLocks = new Map();
const normalCallModeCache = new Map();
const NORMAL_CALL_MODE_TTL_MS = 120_000;
let postCommitPlanHook = null;
function registerPostCommitPlanHook(hook) {
    postCommitPlanHook = hook;
}
function clearInMemoryOnboardingState() {
    memSessions.clear();
    memHealthProfiles.clear();
    normalCallModeCache.clear();
}
function isExerciseClearancePending(profile) {
    if (!profile)
        return false;
    return Boolean(profile.exercise_clearance_required && !profile.clearance_confirmed_at);
}
async function withUserMutex(userId, fn) {
    const prev = memLocks.get(userId) || Promise.resolve();
    let release;
    const current = new Promise((res) => {
        release = res;
    });
    memLocks.set(userId, prev.then(() => current));
    await prev;
    try {
        return await fn();
    }
    finally {
        release();
    }
}
function pickNextQuestionId(answers) {
    // 1. Always resolve awaiting_confirmation first (including after a dropped call)
    for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
        if (answers[q.id]?.status === 'awaiting_confirmation') {
            return q.id;
        }
    }
    // 2. Next unanswered/needs_clarification in config order
    for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
        const st = answers[q.id]?.status;
        if (!st || st === 'pending' || st === 'needs_clarification') {
            return q.id;
        }
    }
    // 3. Deferred questions come last
    for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
        if (answers[q.id]?.status === 'deferred') {
            return q.id;
        }
    }
    return null;
}
function buildContextSummary(answers, reopened) {
    const answeredIds = questions_config_js_1.ONBOARDING_QUESTIONS.filter((q) => answers[q.id]?.status === 'answered').map((q) => q.id);
    const deferredIds = questions_config_js_1.ONBOARDING_QUESTIONS.filter((q) => answers[q.id]?.status === 'deferred').map((q) => q.id);
    const confirming = questions_config_js_1.ONBOARDING_QUESTIONS.find((q) => answers[q.id]?.status === 'awaiting_confirmation')?.id;
    const parts = [`Completed ${answeredIds.length}/${questions_config_js_1.ONBOARDING_QUESTIONS.length} questions.`];
    if (confirming)
        parts.push(`Awaiting confirmation on ${confirming}.`);
    if (deferredIds.length > 0)
        parts.push(`Deferred: ${deferredIds.join(', ')}.`);
    if (reopened && reopened.length > 0)
        parts.push(`Reopened for consistency check: ${reopened.join(', ')}.`);
    return parts.join(' ');
}
function buildHealthProfilePayload(userId, answers, exerciseClearanceRequired) {
    const payload = {
        user_id: userId,
        exercise_clearance_required: exerciseClearanceRequired,
        question_set_version: questions_config_js_1.ONBOARDING_QUESTION_SET_VERSION,
        extra_answers: {},
    };
    for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
        const val = answers[q.id]?.value;
        if (q.profileColumns.length === 1) {
            const col = q.profileColumns[0];
            payload[col] = val;
        }
        else if (q.id === 'q11') {
            payload.allergies = val?.allergies ?? [];
            payload.intolerances = val?.intolerances ?? [];
        }
        else {
            // Dynamic multi-field mapping for future questions
            for (const col of q.profileColumns) {
                if (val && typeof val === 'object' && col in val) {
                    payload[col] = val[col];
                }
                else {
                    payload.extra_answers[col] = val;
                }
            }
        }
    }
    return payload;
}
const profileMutationListeners = new Set();
function onOnboardingProfileMutated(cb) {
    profileMutationListeners.add(cb);
    return () => profileMutationListeners.delete(cb);
}
function notifyProfileMutated(userId) {
    normalCallModeCache.delete(userId);
    for (const cb of profileMutationListeners) {
        try {
            cb(userId);
        }
        catch { }
    }
}
class OnboardingSessionService {
    static async getSignupProfile(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return null;
        const res = await pool.query(`SELECT name, age, height_cm, weight_kg, target_weight_kg, biological_sex, goal
       FROM public.profiles
       WHERE id = $1
       LIMIT 1`, [userId]);
        if (res.rows.length === 0)
            return null;
        const r = res.rows[0];
        return {
            name: r.name || null,
            age: r.age !== null && r.age !== undefined ? Number(r.age) : null,
            height_cm: r.height_cm !== null && r.height_cm !== undefined ? Number(r.height_cm) : null,
            weight_kg: r.weight_kg !== null && r.weight_kg !== undefined ? Number(r.weight_kg) : null,
            target_weight_kg: r.target_weight_kg !== null && r.target_weight_kg !== undefined ? Number(r.target_weight_kg) : null,
            gender: r.biological_sex || null,
            primary_goal: r.goal || null,
        };
    }
    static async getHealthProfile(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            return memHealthProfiles.get(userId) || null;
        }
        try {
            const res = await pool.query(`SELECT * FROM public.health_profiles WHERE user_id = $1 LIMIT 1`, [userId]);
            if (res.rows.length === 0)
                return null;
            return res.rows[0];
        }
        catch (err) {
            if (err?.code === '42P01' || /does not exist/i.test(String(err?.message))) {
                return null;
            }
            throw err;
        }
    }
    static async getSession(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            return memSessions.get(userId) || null;
        }
        try {
            const res = await pool.query(`SELECT * FROM public.onboarding_sessions WHERE user_id = $1 LIMIT 1`, [userId]);
            if (res.rows.length === 0)
                return null;
            const r = res.rows[0];
            return {
                ...r,
                answers: typeof r.answers === 'string' ? JSON.parse(r.answers) : r.answers || {},
                recent_turns: typeof r.recent_turns === 'string' ? JSON.parse(r.recent_turns) : r.recent_turns || [],
                processed_turn_ids: typeof r.processed_turn_ids === 'string' ? JSON.parse(r.processed_turn_ids) : r.processed_turn_ids || [],
                row_version: Number(r.row_version || 1),
            };
        }
        catch (err) {
            if (err?.code === '42P01' || /does not exist/i.test(String(err?.message))) {
                return null;
            }
            throw err;
        }
    }
    /**
     * Authoritative server-side call mode resolution. Clients cannot force a mode.
     */
    static async resolveCallMode(userId, fallbackSignupProfile) {
        const cachedNormal = normalCallModeCache.get(userId);
        if (cachedNormal && Date.now() - cachedNormal.cachedAt < NORMAL_CALL_MODE_TTL_MS) {
            return {
                mode: 'normal',
                signupProfile: cachedNormal.signupProfile || fallbackSignupProfile || null,
                healthProfile: cachedNormal.healthProfile,
                session: null,
            };
        }
        const [healthProfile, fetchedSignup] = await Promise.all([
            this.getHealthProfile(userId),
            this.getSignupProfile(userId),
        ]);
        const signupProfile = fetchedSignup || fallbackSignupProfile || null;
        if (healthProfile) {
            normalCallModeCache.set(userId, { healthProfile, signupProfile, cachedAt: Date.now() });
            return {
                mode: 'normal',
                signupProfile,
                healthProfile,
                session: null,
            };
        }
        if (!signupProfile || signupProfile.age === null || signupProfile.age === undefined) {
            return {
                mode: 'signup_incomplete',
                signupProfile,
                healthProfile: null,
                session: null,
            };
        }
        const session = await this.getSession(userId);
        const hasProgress = Boolean(session) &&
            (session.status === 'in_progress' ||
                Object.keys(session.answers || {}).length > 0 ||
                (session.recent_turns || []).length > 0);
        return {
            mode: hasProgress ? 'onboarding_resume' : 'onboarding_new',
            signupProfile,
            healthProfile: null,
            session,
        };
    }
    /**
     * Acquires or takes over the single active call lock for a user.
     */
    static async startOrResumeSession(userId, callId, lockTtlSeconds = DEFAULT_LOCK_TTL_SECONDS) {
        return withUserMutex(userId, async () => {
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            const existing = await this.getSession(userId);
            const nextAnswers = { ...(existing?.answers || {}) };
            // Reset per-call retry counters when a new call takes over so previously deferred items get fresh attempts
            for (const qId of Object.keys(nextAnswers)) {
                const entry = nextAnswers[qId];
                if (entry && entry.last_call_id && entry.last_call_id !== callId && entry.status !== 'answered') {
                    nextAnswers[qId] = {
                        ...entry,
                        attempts: 0,
                        last_call_id: callId,
                    };
                }
            }
            const nextQId = pickNextQuestionId(nextAnswers) || questions_config_js_1.ONBOARDING_QUESTIONS[0].id;
            const lockExpiresAt = new Date(Date.now() + lockTtlSeconds * 1000).toISOString();
            const summary = buildContextSummary(nextAnswers);
            if (!pool) {
                const rec = {
                    id: existing?.id || `onb_${userId}`,
                    user_id: userId,
                    status: 'in_progress',
                    question_set_version: questions_config_js_1.ONBOARDING_QUESTION_SET_VERSION,
                    answers: nextAnswers,
                    current_question_id: nextQId,
                    context_summary: summary,
                    recent_turns: existing?.recent_turns || [],
                    active_call_id: callId,
                    lock_expires_at: lockExpiresAt,
                    row_version: (existing?.row_version || 0) + 1,
                    processed_turn_ids: existing?.processed_turn_ids || [],
                };
                memSessions.set(userId, rec);
                return rec;
            }
            const res = await pool.query(`INSERT INTO public.onboarding_sessions (
          user_id, status, question_set_version, answers, current_question_id,
          context_summary, recent_turns, active_call_id, lock_expires_at, row_version, updated_at
        ) VALUES ($1, 'in_progress', $2, $3::jsonb, $4, $5, '[]'::jsonb, $6, $7::timestamptz, 1, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          status = CASE WHEN public.onboarding_sessions.status = 'completed' THEN 'completed' ELSE 'in_progress' END,
          answers = CASE WHEN public.onboarding_sessions.status = 'completed' THEN public.onboarding_sessions.answers ELSE $3::jsonb END,
          current_question_id = CASE WHEN public.onboarding_sessions.status = 'completed' THEN NULL ELSE $4 END,
          context_summary = CASE WHEN public.onboarding_sessions.status = 'completed' THEN public.onboarding_sessions.context_summary ELSE $5 END,
          active_call_id = $6,
          lock_expires_at = $7::timestamptz,
          row_version = public.onboarding_sessions.row_version + 1,
          updated_at = NOW()
        RETURNING *`, [
                userId,
                questions_config_js_1.ONBOARDING_QUESTION_SET_VERSION,
                JSON.stringify(nextAnswers),
                nextQId,
                summary,
                callId,
                lockExpiresAt,
            ]);
            const r = res.rows[0];
            return {
                ...r,
                answers: typeof r.answers === 'string' ? JSON.parse(r.answers) : r.answers || {},
                recent_turns: typeof r.recent_turns === 'string' ? JSON.parse(r.recent_turns) : r.recent_turns || [],
                processed_turn_ids: typeof r.processed_turn_ids === 'string' ? JSON.parse(r.processed_turn_ids) : r.processed_turn_ids || [],
                row_version: Number(r.row_version || 1),
            };
        });
    }
    static toPublicState(session, healthProfile) {
        if (healthProfile || session?.status === 'completed') {
            return {
                status: 'completed',
                answered: [],
                deferred: [],
                pendingConfirmation: null,
                currentQuestion: null,
                contextSummary: session?.context_summary || 'Onboarding completed.',
                recentTurns: [],
                answeredCount: questions_config_js_1.ONBOARDING_QUESTIONS.length,
                totalQuestions: questions_config_js_1.ONBOARDING_QUESTIONS.length,
                completed: true,
                exerciseClearanceRequired: Boolean(healthProfile?.exercise_clearance_required),
            };
        }
        const answers = session?.answers || {};
        const answered = questions_config_js_1.ONBOARDING_QUESTIONS.filter((q) => answers[q.id]?.status === 'answered').map((q) => ({
            question_id: q.id,
            field: q.field,
            value: answers[q.id].value,
        }));
        const deferred = questions_config_js_1.ONBOARDING_QUESTIONS.filter((q) => answers[q.id]?.status === 'deferred').map((q) => q.id);
        const confirmQ = questions_config_js_1.ONBOARDING_QUESTIONS.find((q) => answers[q.id]?.status === 'awaiting_confirmation');
        const pendingConfirmation = confirmQ
            ? {
                question_id: confirmQ.id,
                field: confirmQ.field,
                value: answers[confirmQ.id].value,
                prompt: answers[confirmQ.id].confirmation_prompt || 'Please confirm your answer.',
            }
            : null;
        const currentQId = session?.current_question_id || pickNextQuestionId(answers) || questions_config_js_1.ONBOARDING_QUESTIONS[0].id;
        const qCfg = questions_config_js_1.QUESTION_BY_ID[currentQId] || questions_config_js_1.ONBOARDING_QUESTIONS[0];
        const qState = answers[qCfg.id];
        const attempts = qState?.attempts || 0;
        const promptIndex = Math.min(attempts, qCfg.simplificationPrompts.length - 1);
        const partials = {};
        for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
            const entry = answers[q.id];
            if (entry && entry.status !== 'answered' && entry.partial_value && Object.keys(entry.partial_value).length > 0) {
                partials[q.id] = entry.partial_value;
            }
        }
        const meta = answers._meta;
        const preferredLanguage = typeof meta?.preferred_language === 'string' ? meta.preferred_language : undefined;
        return {
            status: session?.status || 'not_started',
            answered,
            deferred,
            pendingConfirmation,
            currentQuestion: {
                id: qCfg.id,
                order: qCfg.order,
                field: qCfg.field,
                intent: qCfg.intent,
                attempts,
                status: qState?.status || 'pending',
                partial_value: qState?.partial_value,
                suggested_prompt: qCfg.simplificationPrompts[promptIndex],
            },
            contextSummary: session?.context_summary || buildContextSummary(answers),
            recentTurns: (session?.recent_turns || []).slice(-10),
            answeredCount: answered.length,
            totalQuestions: questions_config_js_1.ONBOARDING_QUESTIONS.length,
            completed: false,
            partials,
            ...(preferredLanguage ? { preferredLanguage } : {}),
        };
    }
    static async getPublicState(userId) {
        const hp = await this.getHealthProfile(userId);
        if (hp) {
            return this.toPublicState(null, hp);
        }
        const sess = await this.getSession(userId);
        const pub = this.toPublicState(sess, null);
        if (!pub.preferredLanguage) {
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (pool) {
                try {
                    const r = await pool.query(`SELECT preferred_language FROM public.profiles WHERE id = $1 LIMIT 1`, [userId]);
                    const pl = r.rows[0]?.preferred_language;
                    if (typeof pl === 'string' && pl)
                        pub.preferredLanguage = pl;
                }
                catch {
                    // Non-fatal fallback
                }
            }
        }
        return pub;
    }
    static async saveDraftMeta(params) {
        const { userId, callId, partialQuestionId, partialValue, preferredLanguage, lockTtlSeconds = DEFAULT_LOCK_TTL_SECONDS, } = params;
        return withUserMutex(userId, async () => {
            const sess = await this.getSession(userId);
            if (!sess || sess.status === 'completed')
                return { ok: true };
            if (sess.active_call_id && sess.active_call_id !== callId) {
                return { ok: false, staleCall: true };
            }
            const answers = { ...(sess.answers || {}) };
            const nowIso = new Date().toISOString();
            if (partialQuestionId && questions_config_js_1.QUESTION_BY_ID[partialQuestionId] && partialValue && typeof partialValue === 'object') {
                const prev = answers[partialQuestionId] || {};
                if (prev.status !== 'answered') {
                    answers[partialQuestionId] = {
                        status: prev.status || 'pending',
                        value: prev.value ?? null,
                        partial_value: { ...(prev.partial_value || {}), ...partialValue },
                        raw_utterance: prev.raw_utterance || '',
                        attempts: prev.attempts || 0,
                        last_call_id: callId,
                        updated_at: nowIso,
                    };
                }
            }
            let normalizedPref;
            if (typeof preferredLanguage === 'string' && preferredLanguage.trim()) {
                const low = preferredLanguage.trim().toLowerCase();
                normalizedPref = low.startsWith('en') ? 'en' : low === 'hi' || low === 'hi-in' ? 'hi' : 'hinglish';
                answers._meta = { ...(answers._meta || {}), preferred_language: normalizedPref, updated_at: nowIso };
            }
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (!pool) {
                sess.answers = answers;
                sess.row_version += 1;
                memSessions.set(userId, sess);
                return { ok: true };
            }
            await this.persistDraftUpdate({
                userId,
                callId,
                expectedVersion: sess.row_version,
                answers,
                currentQuestionId: sess.current_question_id,
                contextSummary: sess.context_summary,
                lockTtlSeconds,
            });
            if (normalizedPref) {
                try {
                    await pool.query(`UPDATE public.profiles SET preferred_language = $2, updated_at = NOW() WHERE id = $1`, [userId, normalizedPref]);
                }
                catch {
                    // Non-fatal if column constraint differs
                }
            }
            return { ok: true };
        });
    }
    static async appendTurn(userId, callId, turns) {
        return withUserMutex(userId, async () => {
            const sess = await this.getSession(userId);
            if (!sess || sess.status === 'completed')
                return { ok: true };
            if (sess.active_call_id && sess.active_call_id !== callId) {
                return { ok: false, staleCall: true };
            }
            const mergedTurns = [...(sess.recent_turns || []), ...turns].slice(-10);
            const lockExpiresAt = new Date(Date.now() + DEFAULT_LOCK_TTL_SECONDS * 1000).toISOString();
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (!pool) {
                sess.recent_turns = mergedTurns;
                sess.lock_expires_at = lockExpiresAt;
                sess.row_version += 1;
                memSessions.set(userId, sess);
                return { ok: true };
            }
            const upd = await pool.query(`UPDATE public.onboarding_sessions
         SET recent_turns = $1::jsonb,
             lock_expires_at = $2::timestamptz,
             row_version = row_version + 1,
             updated_at = NOW()
         WHERE user_id = $3 AND row_version = $4 AND (active_call_id IS NULL OR active_call_id = $5)
         RETURNING row_version`, [JSON.stringify(mergedTurns), lockExpiresAt, userId, sess.row_version, callId]);
            if (upd.rows.length === 0) {
                const refreshed = await this.getSession(userId);
                if (refreshed?.active_call_id && refreshed.active_call_id !== callId) {
                    return { ok: false, staleCall: true };
                }
            }
            return { ok: true };
        });
    }
    /**
     * Processes one answer submission through Layer 2 validation, draft save, and (if all 4 answered) Layer 3 + atomic commit.
     */
    static async submitAnswer(params) {
        const { userId, callId, questionId, extraction, turnId, fallbackSignupProfile, lockTtlSeconds = DEFAULT_LOCK_TTL_SECONDS, } = params;
        return withUserMutex(userId, async () => {
            // Parallelize independent read queries (health profile, session draft, signup profile) into 1 RTT
            const [existingHp, loadedSess, fetchedSignup] = await Promise.all([
                this.getHealthProfile(userId),
                this.getSession(userId),
                this.getSignupProfile(userId),
            ]);
            if (existingHp) {
                return {
                    ok: true,
                    accepted: true,
                    needsConfirmation: false,
                    completed: true,
                    nextQuestionId: null,
                    pendingConfirmationId: null,
                    healthProfile: existingHp,
                    state: this.toPublicState(null, existingHp),
                };
            }
            let sess = loadedSess;
            if (!sess) {
                sess = await this.startOrResumeSession(userId, callId, lockTtlSeconds);
            }
            if (sess.active_call_id && sess.active_call_id !== callId) {
                return {
                    ok: false,
                    staleCall: true,
                    accepted: false,
                    needsConfirmation: false,
                    completed: false,
                    nextQuestionId: sess.current_question_id,
                    pendingConfirmationId: null,
                    reason: 'This call session is no longer active because a newer call started.',
                    state: this.toPublicState(sess),
                };
            }
            // Idempotency for retried turns
            if (turnId && sess.processed_turn_ids.includes(turnId)) {
                const st = this.toPublicState(sess);
                return {
                    ok: true,
                    accepted: true,
                    needsConfirmation: Boolean(st.pendingConfirmation),
                    confirmationPrompt: st.pendingConfirmation?.prompt,
                    completed: st.completed,
                    nextQuestionId: st.currentQuestion?.id || null,
                    pendingConfirmationId: st.pendingConfirmation?.question_id || null,
                    state: st,
                };
            }
            // Safety overrides run before answer mutation
            const safety = (0, validator_js_1.classifySafetyOverride)(extraction.raw_utterance, questionId);
            if (safety.triggered && (safety.type === 'emergency_medical' || safety.type === 'self_harm')) {
                return {
                    ok: true,
                    accepted: false,
                    needsConfirmation: false,
                    completed: false,
                    nextQuestionId: sess.current_question_id,
                    pendingConfirmationId: null,
                    reason: safety.responseMessage,
                    state: this.toPublicState(sess),
                };
            }
            const signupProfile = fetchedSignup ||
                fallbackSignupProfile || {
                age: null,
                height_cm: null,
                weight_kg: null,
                target_weight_kg: null,
            };
            if (signupProfile.age === null || signupProfile.age === undefined) {
                return {
                    ok: false,
                    accepted: false,
                    needsConfirmation: false,
                    completed: false,
                    nextQuestionId: sess.current_question_id,
                    pendingConfirmationId: null,
                    reason: 'signup_incomplete',
                    state: this.toPublicState(sess),
                };
            }
            const answers = { ...(sess.answers || {}) };
            const prevEntry = answers[questionId] || {
                status: 'pending',
                value: null,
                raw_utterance: '',
                attempts: 0,
                last_call_id: callId,
                updated_at: new Date().toISOString(),
            };
            const validation = (0, validator_js_1.validateQuestionAnswer)({
                questionId,
                extraction,
                signupProfile,
                existingPartial: prevEntry.partial_value,
                alreadyConfirmed: false,
            });
            const qCfg = questions_config_js_1.QUESTION_BY_ID[questionId];
            const nowIso = new Date().toISOString();
            if (!validation.accepted) {
                const nextAttempts = (prevEntry.last_call_id === callId ? prevEntry.attempts : 0) + 1;
                const maxAttempts = questions_config_js_1.REALISM_CONFIG.maxAttemptsPerQuestionPerCall;
                const isSecondRefusal = validation.verdict === 'refused' &&
                    prevEntry.status === 'needs_clarification' &&
                    prevEntry.reason === qCfg?.refusalExplanation;
                const shouldDefer = nextAttempts >= maxAttempts || isSecondRefusal;
                answers[questionId] = {
                    status: shouldDefer ? 'deferred' : 'needs_clarification',
                    value: prevEntry.status === 'answered' ? prevEntry.value : null,
                    partial_value: validation.partialValue
                        ? { ...(prevEntry.partial_value || {}), ...validation.partialValue }
                        : prevEntry.partial_value,
                    raw_utterance: '', // Never store garbage utterances as accepted answers
                    attempts: nextAttempts,
                    last_call_id: callId,
                    reason: validation.reason,
                    updated_at: nowIso,
                };
                const nextQ = pickNextQuestionId(answers);
                const summary = buildContextSummary(answers);
                const saved = await this.persistDraftUpdate({
                    userId,
                    callId,
                    expectedVersion: sess.row_version,
                    answers,
                    currentQuestionId: nextQ,
                    contextSummary: summary,
                    turnId,
                    existingProcessedTurnIds: sess.processed_turn_ids,
                    lockTtlSeconds,
                });
                const st = this.toPublicState(saved);
                return {
                    ok: true,
                    accepted: false,
                    needsConfirmation: false,
                    deferred: shouldDefer,
                    completed: false,
                    nextQuestionId: st.currentQuestion?.id || null,
                    pendingConfirmationId: st.pendingConfirmation?.question_id || null,
                    reason: shouldDefer
                        ? `${validation.reason} Let's come back to this question after the others.`
                        : validation.reason,
                    state: st,
                };
            }
            // Accepted (either directly or awaiting read-back confirmation)
            answers[questionId] = {
                status: validation.needsConfirmation ? 'awaiting_confirmation' : 'answered',
                value: validation.normalizedValue,
                raw_utterance: extraction.raw_utterance,
                attempts: 0,
                last_call_id: callId,
                confirmation_prompt: validation.confirmationPrompt,
                updated_at: nowIso,
            };
            const nextQ = pickNextQuestionId(answers);
            if (nextQ !== null) {
                const summary = buildContextSummary(answers);
                const saved = await this.persistDraftUpdate({
                    userId,
                    callId,
                    expectedVersion: sess.row_version,
                    answers,
                    currentQuestionId: nextQ,
                    contextSummary: summary,
                    turnId,
                    existingProcessedTurnIds: sess.processed_turn_ids,
                    lockTtlSeconds,
                });
                const st = this.toPublicState(saved);
                return {
                    ok: true,
                    accepted: true,
                    needsConfirmation: validation.needsConfirmation,
                    confirmationPrompt: validation.confirmationPrompt,
                    completed: false,
                    nextQuestionId: st.currentQuestion?.id || null,
                    pendingConfirmationId: st.pendingConfirmation?.question_id || null,
                    state: st,
                };
            }
            // All 4 answers look answered -> run Layer 3 and try atomic commit!
            return this.tryLayer3AndCommit({
                userId,
                callId,
                expectedVersion: sess.row_version,
                answers,
                signupProfile,
                turnId,
                lockTtlSeconds,
            });
        });
    }
    static async confirmAnswer(params) {
        const { userId, callId, questionId, confirmed, turnId, fallbackSignupProfile, lockTtlSeconds = DEFAULT_LOCK_TTL_SECONDS, } = params;
        return withUserMutex(userId, async () => {
            const [existingHp, sess] = await Promise.all([
                this.getHealthProfile(userId),
                this.getSession(userId),
            ]);
            if (existingHp) {
                return {
                    ok: true,
                    accepted: true,
                    needsConfirmation: false,
                    completed: true,
                    nextQuestionId: null,
                    pendingConfirmationId: null,
                    healthProfile: existingHp,
                    state: this.toPublicState(null, existingHp),
                };
            }
            if (!sess) {
                return {
                    ok: false,
                    accepted: false,
                    needsConfirmation: false,
                    completed: false,
                    nextQuestionId: null,
                    pendingConfirmationId: null,
                    reason: 'No onboarding session found.',
                    state: this.toPublicState(null),
                };
            }
            if (sess.active_call_id && sess.active_call_id !== callId) {
                return {
                    ok: false,
                    staleCall: true,
                    accepted: false,
                    needsConfirmation: false,
                    completed: false,
                    nextQuestionId: sess.current_question_id,
                    pendingConfirmationId: null,
                    reason: 'Stale call session.',
                    state: this.toPublicState(sess),
                };
            }
            const answers = { ...(sess.answers || {}) };
            const entry = answers[questionId];
            if (!entry || entry.status !== 'awaiting_confirmation') {
                const st = this.toPublicState(sess);
                return {
                    ok: false,
                    accepted: false,
                    needsConfirmation: Boolean(st.pendingConfirmation),
                    completed: false,
                    nextQuestionId: st.currentQuestion?.id || null,
                    pendingConfirmationId: st.pendingConfirmation?.question_id || null,
                    reason: `Question ${questionId} is not awaiting confirmation.`,
                    state: st,
                };
            }
            if (!confirmed) {
                answers[questionId] = {
                    ...entry,
                    status: 'needs_clarification',
                    value: null,
                    confirmation_prompt: undefined,
                    reason: 'User rejected read-back confirmation; please re-ask carefully.',
                    updated_at: new Date().toISOString(),
                };
                const nextQ = pickNextQuestionId(answers);
                const saved = await this.persistDraftUpdate({
                    userId,
                    callId,
                    expectedVersion: sess.row_version,
                    answers,
                    currentQuestionId: nextQ,
                    contextSummary: buildContextSummary(answers),
                    turnId,
                    existingProcessedTurnIds: sess.processed_turn_ids,
                    lockTtlSeconds,
                });
                const st = this.toPublicState(saved);
                return {
                    ok: true,
                    accepted: false,
                    needsConfirmation: false,
                    completed: false,
                    nextQuestionId: st.currentQuestion?.id || null,
                    pendingConfirmationId: st.pendingConfirmation?.question_id || null,
                    reason: 'Let us correct that carefully—what is the exact answer?',
                    state: st,
                };
            }
            answers[questionId] = {
                ...entry,
                status: 'answered',
                confirmation_prompt: undefined,
                updated_at: new Date().toISOString(),
            };
            const nextQ = pickNextQuestionId(answers);
            if (nextQ !== null) {
                const saved = await this.persistDraftUpdate({
                    userId,
                    callId,
                    expectedVersion: sess.row_version,
                    answers,
                    currentQuestionId: nextQ,
                    contextSummary: buildContextSummary(answers),
                    turnId,
                    existingProcessedTurnIds: sess.processed_turn_ids,
                    lockTtlSeconds,
                });
                const st = this.toPublicState(saved);
                return {
                    ok: true,
                    accepted: true,
                    needsConfirmation: false,
                    completed: false,
                    nextQuestionId: st.currentQuestion?.id || null,
                    pendingConfirmationId: st.pendingConfirmation?.question_id || null,
                    state: st,
                };
            }
            const signupProfile = (await this.getSignupProfile(userId)) ||
                fallbackSignupProfile || {
                age: null,
                height_cm: null,
                weight_kg: null,
                target_weight_kg: null,
            };
            return this.tryLayer3AndCommit({
                userId,
                callId,
                expectedVersion: sess.row_version,
                answers,
                signupProfile,
                turnId,
                lockTtlSeconds,
            });
        });
    }
    static async deferQuestion(params) {
        const { userId, callId, questionId, reason, lockTtlSeconds = DEFAULT_LOCK_TTL_SECONDS } = params;
        return withUserMutex(userId, async () => {
            const sess = await this.getSession(userId);
            if (!sess || sess.status === 'completed') {
                return { ok: true, nextQuestionId: null, state: await this.getPublicState(userId) };
            }
            if (sess.active_call_id && sess.active_call_id !== callId) {
                return { ok: false, staleCall: true, nextQuestionId: sess.current_question_id, state: this.toPublicState(sess) };
            }
            const answers = { ...(sess.answers || {}) };
            const prev = answers[questionId];
            if (!prev || prev.status !== 'answered') {
                answers[questionId] = {
                    status: 'deferred',
                    value: null,
                    partial_value: prev?.partial_value,
                    raw_utterance: '',
                    attempts: prev?.attempts || questions_config_js_1.REALISM_CONFIG.maxAttemptsPerQuestionPerCall,
                    last_call_id: callId,
                    reason,
                    updated_at: new Date().toISOString(),
                };
            }
            const nextQ = pickNextQuestionId(answers);
            const saved = await this.persistDraftUpdate({
                userId,
                callId,
                expectedVersion: sess.row_version,
                answers,
                currentQuestionId: nextQ,
                contextSummary: buildContextSummary(answers),
                lockTtlSeconds,
            });
            return { ok: true, nextQuestionId: nextQ, state: this.toPublicState(saved) };
        });
    }
    static async tryLayer3AndCommit(params) {
        const { userId, callId, expectedVersion, answers, signupProfile, turnId, lockTtlSeconds } = params;
        const layer3 = (0, validator_js_1.runLayer3PreCommitValidation)(answers, signupProfile);
        if (!layer3.ok) {
            for (const qId of layer3.reopenQuestionIds) {
                const cur = answers[qId];
                answers[qId] = {
                    status: 'needs_clarification',
                    value: null,
                    raw_utterance: '',
                    attempts: 0,
                    last_call_id: callId,
                    reason: layer3.reasons.join(' '),
                    updated_at: new Date().toISOString(),
                    ...(cur ? { partial_value: cur.partial_value } : {}),
                };
            }
            const nextQ = pickNextQuestionId(answers);
            const saved = await this.persistDraftUpdate({
                userId,
                callId,
                expectedVersion,
                answers,
                currentQuestionId: nextQ,
                contextSummary: buildContextSummary(answers, layer3.reopenQuestionIds),
                turnId,
                lockTtlSeconds,
            });
            const st = this.toPublicState(saved);
            return {
                ok: true,
                accepted: false,
                needsConfirmation: false,
                completed: false,
                nextQuestionId: st.currentQuestion?.id || null,
                pendingConfirmationId: null,
                reopened: layer3.reopenQuestionIds,
                reason: `Before finishing, let us double-check ${layer3.reopenQuestionIds.join(', ')}: ${layer3.reasons.join(' ')}`,
                state: st,
            };
        }
        const payload = buildHealthProfilePayload(userId, answers, layer3.exerciseClearanceRequired);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let committed;
        if (!pool) {
            const existing = memHealthProfiles.get(userId);
            committed = existing || {
                ...payload,
                clearance_confirmed_at: null,
                plans_generated_at: null,
                completed_at: new Date().toISOString(),
            };
            memHealthProfiles.set(userId, committed);
            const sess = memSessions.get(userId);
            if (sess) {
                memSessions.set(userId, {
                    ...sess,
                    status: 'completed',
                    answers: {},
                    recent_turns: [],
                    current_question_id: null,
                    active_call_id: null,
                    lock_expires_at: null,
                    row_version: sess.row_version + 1,
                });
            }
        }
        else {
            const commitRes = await pool.query(`SELECT * FROM public.commit_onboarding_health_profile($1, $2, $3::jsonb)`, [userId, expectedVersion, JSON.stringify(payload)]);
            committed = commitRes.rows[0];
        }
        // Trigger post-commit plan generation exactly once (idempotently guarded by plans_generated_at)
        notifyProfileMutated(userId);
        await this.triggerPostCommitPlansOnce(userId, committed);
        return {
            ok: true,
            accepted: true,
            needsConfirmation: false,
            completed: true,
            nextQuestionId: null,
            pendingConfirmationId: null,
            healthProfile: committed,
            state: this.toPublicState(null, committed),
        };
    }
    static async triggerPostCommitPlansOnce(userId, profile) {
        if (!postCommitPlanHook)
            return;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        try {
            if (pool) {
                const claim = await pool.query(`UPDATE public.health_profiles
           SET plans_generated_at = NOW(), updated_at = NOW()
           WHERE user_id = $1 AND plans_generated_at IS NULL
           RETURNING user_id`, [userId]);
                if (claim.rows.length === 0)
                    return;
            }
            else {
                if (profile.plans_generated_at)
                    return;
                profile.plans_generated_at = new Date().toISOString();
            }
            await postCommitPlanHook(userId, profile);
        }
        catch {
            // Never roll back the committed health_profile on plan generation failure; allow safe retry
            if (pool) {
                await pool
                    .query(`UPDATE public.health_profiles SET plans_generated_at = NULL WHERE user_id = $1`, [userId])
                    .catch(() => { });
            }
            else {
                profile.plans_generated_at = null;
            }
        }
    }
    static async confirmDoctorClearance(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            const hp = memHealthProfiles.get(userId);
            if (!hp)
                return { ok: false, healthProfile: null, clearancePending: false };
            hp.clearance_confirmed_at = new Date().toISOString();
            memHealthProfiles.set(userId, hp);
            notifyProfileMutated(userId);
            if (postCommitPlanHook) {
                await postCommitPlanHook(userId, hp).catch(() => { });
            }
            return { ok: true, healthProfile: hp, clearancePending: false };
        }
        const res = await pool.query(`UPDATE public.health_profiles
       SET clearance_confirmed_at = COALESCE(clearance_confirmed_at, NOW()),
           updated_at = NOW()
       WHERE user_id = $1
       RETURNING *`, [userId]);
        if (res.rows.length === 0) {
            return { ok: false, healthProfile: null, clearancePending: false };
        }
        notifyProfileMutated(userId);
        const updated = res.rows[0];
        if (postCommitPlanHook) {
            await postCommitPlanHook(userId, updated).catch(() => { });
        }
        return {
            ok: true,
            healthProfile: updated,
            clearancePending: isExerciseClearancePending(updated),
        };
    }
    static async persistDraftUpdate(params) {
        const { userId, callId, expectedVersion, answers, currentQuestionId, contextSummary, turnId, existingProcessedTurnIds, lockTtlSeconds, } = params;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const lockExpiresAt = new Date(Date.now() + lockTtlSeconds * 1000).toISOString();
        if (!pool) {
            const cur = memSessions.get(userId);
            const nextTurnIds = turnId
                ? [...cur.processed_turn_ids, turnId].slice(-50)
                : cur.processed_turn_ids;
            const updated = {
                ...cur,
                status: 'in_progress',
                answers,
                current_question_id: currentQuestionId,
                context_summary: contextSummary,
                active_call_id: callId,
                lock_expires_at: lockExpiresAt,
                row_version: cur.row_version + 1,
                processed_turn_ids: nextTurnIds,
                updated_at: new Date().toISOString(),
            };
            memSessions.set(userId, updated);
            return updated;
        }
        const baseTurnIds = existingProcessedTurnIds ??
            (await this.getSession(userId))?.processed_turn_ids ??
            [];
        const nextTurnIds = turnId
            ? [...baseTurnIds, turnId].slice(-50)
            : baseTurnIds;
        const upd = await pool.query(`UPDATE public.onboarding_sessions
       SET status = 'in_progress',
           answers = $1::jsonb,
           current_question_id = $2,
           context_summary = $3,
           lock_expires_at = $4::timestamptz,
           processed_turn_ids = $5::jsonb,
           row_version = row_version + 1,
           updated_at = NOW()
       WHERE user_id = $6 AND row_version = $7 AND (active_call_id IS NULL OR active_call_id = $8)
       RETURNING *`, [
            JSON.stringify(answers),
            currentQuestionId,
            contextSummary,
            lockExpiresAt,
            JSON.stringify(nextTurnIds),
            userId,
            expectedVersion,
            callId,
        ]);
        if (upd.rows.length === 0) {
            throw new Error('CONFLICT_OR_STALE_CALL');
        }
        const r = upd.rows[0];
        return {
            ...r,
            answers: typeof r.answers === 'string' ? JSON.parse(r.answers) : r.answers || {},
            recent_turns: typeof r.recent_turns === 'string' ? JSON.parse(r.recent_turns) : r.recent_turns || [],
            processed_turn_ids: typeof r.processed_turn_ids === 'string' ? JSON.parse(r.processed_turn_ids) : r.processed_turn_ids || [],
            row_version: Number(r.row_version),
        };
    }
    /**
     * Mutates allergies / intolerances directly on health_profiles + profile_facts + cache
     * whenever user requests profile updates in chat or voice calls.
     */
    static async updateHealthProfilePreferences(userId, patch) {
        const existing = await this.getHealthProfile(userId);
        const currentAllergies = Array.isArray(existing?.allergies) ? [...existing.allergies] : [];
        const currentIntolerances = Array.isArray(existing?.intolerances) ? [...existing.intolerances] : [];
        const matchesRemoval = (item, needles) => {
            const lowItem = String(item || '').toLowerCase().trim();
            if (!lowItem)
                return false;
            return needles.some((rawNeedle) => {
                const n = String(rawNeedle || '').toLowerCase().trim();
                if (!n)
                    return false;
                if (lowItem.includes(n) || n.includes(lowItem))
                    return true;
                // Group synonyms (e.g. removing "lactose" also clears "lactose intolerance" / "dairy" if requested as lactose)
                if ((n === 'lactose' || n === 'dairy') && /\b(lactose|dairy|milk)\b/i.test(lowItem))
                    return true;
                return false;
            });
        };
        let nextAllergies = patch.clearAllAllergies
            ? []
            : currentAllergies.filter((a) => !matchesRemoval(a, patch.removeAllergies || []));
        for (const addItem of patch.addAllergies || []) {
            const clean = String(addItem || '').trim();
            if (clean && !nextAllergies.some((x) => x.toLowerCase() === clean.toLowerCase())) {
                nextAllergies.push(clean);
            }
        }
        let nextIntolerances = patch.clearAllIntolerances
            ? []
            : currentIntolerances.filter((i) => !matchesRemoval(i, patch.removeIntolerances || []));
        for (const addItem of patch.addIntolerances || []) {
            const clean = String(addItem || '').trim();
            if (clean && !nextIntolerances.some((x) => x.toLowerCase() === clean.toLowerCase())) {
                nextIntolerances.push(clean);
            }
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const prevMem = memHealthProfiles.get(userId);
        if (prevMem || !pool) {
            memHealthProfiles.set(userId, {
                ...(prevMem || {
                    user_id: userId,
                    goal_detail: '',
                    target_timeline: {},
                    medical_conditions: [],
                    extra_answers: {},
                    exercise_clearance_required: false,
                    clearance_confirmed_at: null,
                    plans_generated_at: null,
                    question_set_version: questions_config_js_1.ONBOARDING_QUESTION_SET_VERSION,
                    completed_at: new Date().toISOString(),
                }),
                allergies: nextAllergies,
                intolerances: nextIntolerances,
            });
        }
        if (pool) {
            try {
                const updRes = await pool.query(`UPDATE public.health_profiles
           SET allergies = $1::jsonb,
               intolerances = $2::jsonb,
               updated_at = NOW()
           WHERE user_id = $3
           RETURNING user_id;`, [JSON.stringify(nextAllergies), JSON.stringify(nextIntolerances), userId]);
                if ((updRes.rowCount ?? 0) === 0 && (nextAllergies.length > 0 || nextIntolerances.length > 0)) {
                    await pool.query(`INSERT INTO public.health_profiles (
               user_id, goal_detail, target_timeline, medical_conditions,
               allergies, intolerances, extra_answers, exercise_clearance_required,
               question_set_version, completed_at, updated_at
             ) VALUES (
               $1, '', '{}'::jsonb, '[]'::jsonb, $2::jsonb, $3::jsonb, '{}'::jsonb,
               FALSE, $4, NOW(), NOW()
             )
             ON CONFLICT (user_id) DO UPDATE SET
               allergies = EXCLUDED.allergies,
               intolerances = EXCLUDED.intolerances,
               updated_at = NOW();`, [userId, JSON.stringify(nextAllergies), JSON.stringify(nextIntolerances), questions_config_js_1.ONBOARDING_QUESTION_SET_VERSION]);
                }
            }
            catch (err) {
                console.warn('[OnboardingSessionService] updateHealthProfilePreferences warning:', err?.message);
            }
            const allToRemove = [...(patch.removeAllergies || []), ...(patch.removeIntolerances || [])];
            if (patch.clearAllAllergies || patch.clearAllIntolerances) {
                await pool
                    .query(`UPDATE public.profile_facts SET value = '[]'::jsonb, updated_at = NOW() WHERE user_id = $1 AND category = 'allergies';`, [userId])
                    .catch(() => { });
            }
            else if (allToRemove.length > 0) {
                try {
                    const pfRes = await pool.query(`SELECT id, value FROM public.profile_facts WHERE user_id = $1 AND category = 'allergies';`, [userId]);
                    for (const row of pfRes.rows) {
                        const vals = Array.isArray(row.value) ? row.value : typeof row.value === 'string' ? [row.value] : [];
                        const filtered = vals.filter((v) => !matchesRemoval(String(v), allToRemove));
                        await pool.query(`UPDATE public.profile_facts SET value = $1::jsonb, updated_at = NOW() WHERE id = $2;`, [JSON.stringify(filtered), row.id]);
                    }
                }
                catch { }
            }
        }
        notifyProfileMutated(userId);
        return { allergies: nextAllergies, intolerances: nextIntolerances };
    }
}
exports.OnboardingSessionService = OnboardingSessionService;

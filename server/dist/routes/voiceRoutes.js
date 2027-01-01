"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.voiceRouter = void 0;
exports.isSelfEcho = isSelfEcho;
const express_1 = require("express");
const genai_1 = require("@google/genai");
const tokenService_js_1 = require("../livekit/tokenService.js");
const scheduledCallQueue_js_1 = require("../queue/scheduledCallQueue.js");
const index_js_1 = require("../db/index.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const planService_js_1 = require("../services/planService.js");
const costTracker_js_1 = require("../services/costTracker.js");
const index_js_2 = require("../config/index.js");
const version_js_1 = require("../config/version.js");
const openerBudget_js_1 = require("../coach/style/openerBudget.js");
const voiceAgentProcess_js_1 = require("../services/voiceAgentProcess.js");
const sarvamService_js_1 = require("../services/sarvamService.js");
const healthMemoryEngine_js_1 = require("../services/healthMemoryEngine.js");
const pendingOpsManager_js_1 = require("../coach/memory/pendingOpsManager.js");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const promptFragments_js_1 = require("../coach/promptFragments.js");
const callLimitEnforcer_js_1 = require("../coach/callLimitEnforcer.js");
const callService_js_1 = require("../services/callService.js");
const postCallPlanService_js_1 = require("../coach/postCallPlanService.js");
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
const chatPersistenceService_js_1 = require("../services/chatPersistenceService.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const onboardingCoach_js_1 = require("../onboarding/onboardingCoach.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
const curated3dIds_js_1 = require("../exercises/curated3dIds.js");
const conversationalLoggingService_js_1 = require("../services/conversationalLoggingService.js");
const mealChartService_js_1 = require("../services/mealChartService.js");
const mealRecommendationService_js_1 = require("../nutrition/mealRecommendationService.js");
const coachActionService_js_1 = require("../services/coachActionService.js");
const routinePlanStoreService_js_1 = require("../services/routinePlanStoreService.js");
const coachContextService_js_1 = require("../services/coachContextService.js");
const subscriptionService_js_1 = require("../services/subscriptionService.js");
let geminiClient = null;
function getGeminiClient() {
    if (!geminiClient) {
        geminiClient = new genai_1.GoogleGenAI({ apiKey: index_js_2.config.gemini.apiKey });
    }
    return geminiClient;
}
exports.voiceRouter = (0, express_1.Router)();
async function syncWorkoutToTodayRoutinePatch(userId, generatedWorkout, reason, tzOverride) {
    if (!userId || !generatedWorkout || !Array.isArray(generatedWorkout.exercises) || generatedWorkout.exercises.length === 0) {
        return null;
    }
    try {
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId, typeof tzOverride === 'string' ? tzOverride : undefined);
        const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
        const syncedRow = await workoutPlanService_js_1.WorkoutPlanService.syncGeneratedWorkoutToTodayRoutine(userId, generatedWorkout, todayIso, reason || generatedWorkout.title);
        return {
            todayIso,
            dailyPlans: {
                [todayIso]: syncedRow,
            },
        };
    }
    catch (err) {
        console.warn('[VoiceRoutes] Non-fatal workout routine sync warning:', err?.message);
        return null;
    }
}
function buildVoiceRouteCoachInput(params) {
    const { healthContext, userName, conditions = [], activityContext, cleanHistory, exerciseCatalog, wrapUpRequired, } = params;
    const lastUserTurn = [...cleanHistory].reverse().find((h) => h.role === 'user')?.content;
    if (healthContext.contextPack) {
        const packInput = promptFragments_js_1.PromptFragmentsBuilder.fromCoachContextPack(healthContext.contextPack, {
            pastSessionNotes: healthContext.pastSessionNotes,
            openLoops: healthContext.openLoops,
            exerciseCatalog,
            wrapUpRequired,
            lastUserTurn,
            conditions,
        });
        if (activityContext) {
            const acWater = typeof activityContext.todayWaterMl === 'number' && activityContext.todayWaterMl > 0
                ? activityContext.todayWaterMl
                : 0;
            const clientSleepArr = Array.isArray(activityContext.recentSleep) ? activityContext.recentSleep : [];
            const todayIsoGuess = new Date().toISOString().slice(0, 10);
            const clientLatestSleep = clientSleepArr.find((s) => s?.date === todayIsoGuess) || clientSleepArr[0];
            const clientLatestHours = clientLatestSleep?.durationMinutes > 0
                ? Math.round((clientLatestSleep.durationMinutes / 60) * 10) / 10
                : null;
            packInput.metrics = packInput.metrics || {};
            packInput.metrics.today = {
                steps: activityContext.todaySteps ?? packInput.metrics.today?.steps ?? 0,
                step_goal: activityContext.stepGoal ?? packInput.metrics.today?.step_goal ?? 10000,
                calories_in: packInput.metrics.today?.calories_in ?? 0,
                calorie_target: packInput.metrics.today?.calorie_target ?? 0,
                protein_g: packInput.metrics.today?.protein_g ?? 0,
                water_ml: Math.max(packInput.metrics.today?.water_ml ?? 0, acWater),
                workouts_done: packInput.metrics.today?.workouts_done ?? 0,
                sleep_hours: packInput.metrics.today?.sleep_hours ?? clientLatestHours,
            };
            if (clientSleepArr.length > 0 && (!packInput.metrics.recent_sleep || packInput.metrics.recent_sleep.length === 0)) {
                const normalizedClientSleep = clientSleepArr
                    .filter((s) => (s?.durationMinutes || 0) > 0)
                    .map((s) => ({
                    date: String(s.date || '').slice(0, 10),
                    duration_hours: Math.round((Number(s.durationMinutes) / 60) * 10) / 10,
                }));
                if (normalizedClientSleep.length > 0) {
                    packInput.metrics.recent_sleep = normalizedClientSleep;
                    const avgH = Math.round((normalizedClientSleep.reduce((sum, item) => sum + item.duration_hours, 0) /
                        normalizedClientSleep.length) *
                        10) / 10;
                    packInput.metrics.seven_day_summary = {
                        avg_steps: packInput.metrics.seven_day_summary?.avg_steps ?? 0,
                        steps_goal_hit_count: packInput.metrics.seven_day_summary?.steps_goal_hit_count ?? 0,
                        avg_calories: packInput.metrics.seven_day_summary?.avg_calories ?? 0,
                        avg_protein_g: packInput.metrics.seven_day_summary?.avg_protein_g ?? 0,
                        adherence_rate_pct: packInput.metrics.seven_day_summary?.adherence_rate_pct ?? 0,
                        avg_sleep_hours: packInput.metrics.seven_day_summary?.avg_sleep_hours ?? avgH,
                        sleep_nights_logged: packInput.metrics.seven_day_summary?.sleep_nights_logged || normalizedClientSleep.length,
                    };
                }
            }
            if (typeof activityContext.mood === 'string' && activityContext.mood.trim()) {
                packInput.metrics.today_mood = activityContext.mood.trim();
            }
        }
        return packInput;
    }
    return {
        profile: {
            first_name: userName && userName !== 'Friend' ? userName : undefined,
            primary_goal: 'general_wellness',
            conditions,
            allergies: [],
            step_goal: activityContext?.stepGoal || undefined,
        },
        metrics: activityContext
            ? {
                today: {
                    steps: activityContext.todaySteps ?? 0,
                    step_goal: activityContext.stepGoal ?? 10000,
                    calories_in: 0,
                    calorie_target: 0,
                    protein_g: 0,
                    water_ml: 0,
                },
                today_mood: typeof activityContext.mood === 'string' ? activityContext.mood : undefined,
            }
            : undefined,
        past_session_notes: healthContext.pastSessionNotes,
        open_loops: healthContext.openLoops,
        exercise_catalog: exerciseCatalog,
        wrap_up_required: wrapUpRequired,
        last_user_turn: lastUserTurn,
    };
}
// Ephemeral in-memory cache for streamable synthesized neural audio files
const generatedAudioCache = new Map();
setInterval(() => {
    const now = Date.now();
    for (const [id, item] of generatedAudioCache.entries()) {
        if (now - item.createdAt > 15 * 60 * 1000) {
            generatedAudioCache.delete(id);
        }
    }
}, 5 * 60 * 1000);
// Endpoint to stream generated WAV audio files directly to mobile / web players
exports.voiceRouter.get('/audio/:id.wav', (req, res) => {
    const item = generatedAudioCache.get(req.params.id);
    if (!item) {
        res.status(404).send('Audio not found or expired');
        return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', item.buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(item.buffer);
});
// 1. In-App Call Session Token
exports.voiceRouter.post('/session', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { providerOverride, purpose, scheduledCallId, client_state } = req.body;
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            sarvamService_js_1.SarvamService.prewarmTtsSocket('shubh');
            sarvamService_js_1.SarvamService.prewarmChatConnection();
        }
        // Upsert client_state if provided so context pack has today's latest data
        if (client_state) {
            const localDate = client_state.local_date || new Date().toISOString().slice(0, 10);
            await bulkSyncService_js_1.BulkSyncService.upsertClientState(userId, localDate, client_state).catch((err) => {
                console.warn('[VoiceRoutes/Session] client_state upsert warning:', err?.message);
            });
        }
        if (scheduledCallId) {
            let callUserId = null;
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (pool) {
                try {
                    const checkRes = await pool.query('SELECT user_id FROM scheduled_calls WHERE id = $1 LIMIT 1', [scheduledCallId]);
                    if (checkRes.rows[0]) {
                        callUserId = checkRes.rows[0].user_id;
                    }
                }
                catch { }
            }
            if (!callUserId && supabaseClient_js_1.SupabaseDb.isConfigured()) {
                try {
                    const { data } = await supabaseClient_js_1.SupabaseDb.getClient()
                        .from('scheduled_calls')
                        .select('user_id')
                        .eq('id', scheduledCallId)
                        .maybeSingle();
                    if (data?.user_id) {
                        callUserId = data.user_id;
                    }
                }
                catch { }
            }
            if (!callUserId) {
                const memSession = index_js_1.db.getCallSession(scheduledCallId);
                if (memSession) {
                    callUserId = memSession.userId;
                }
            }
            if (!callUserId || callUserId !== userId) {
                res.status(403).json({ error: 'Forbidden: scheduled call does not belong to user' });
                return;
            }
        }
        const result = await tokenService_js_1.LiveKitTokenService.createCallSessionAndToken({
            userId,
            callType: 'in_app',
            providerOverride,
            purpose,
            scheduledCallId,
        });
        if (!result.success) {
            let statusCode = 400;
            if (result.errorCode === 'LIMIT_REACHED') {
                statusCode = 402;
            }
            else if (result.errorCode === 'CONCURRENCY_LIMIT' || result.errorCode === 'DAILY_QUOTA_EXCEEDED') {
                statusCode = 429;
            }
            else if (result.errorCode === 'SIGNUP_INCOMPLETE') {
                statusCode = 428;
            }
            else {
                statusCode = 400;
            }
            res.status(statusCode).json({
                error: result.errorMessage,
                code: result.errorCode,
                limitType: result.limitType,
                resetsAt: result.resetsAt,
                canFinishInChat: result.canFinishInChat,
                currentPlan: result.snapshot?.planTier,
                snapshot: result.snapshot,
                mode: result.errorCode === 'SIGNUP_INCOMPLETE' ? 'signup_incomplete' : undefined,
            });
            return;
        }
        // Standalone console mode only launched if explicitly requested by developer in non-production environments
        if (req.body.startConsole === true &&
            process.env.NODE_ENV !== 'production' &&
            process.env.ENABLE_DEV_ENDPOINTS === 'true') {
            voiceAgentProcess_js_1.VoiceAgentProcess.startConsole();
        }
        res.json(result.data);
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Server error creating session' });
    }
});
// 1a-1. Coach Configuration (Rule H5: half-duplex and idle prompt settings, Rule #9 step fallback)
exports.voiceRouter.get('/config/coach', (_req, res) => {
    res.json({
        half_duplex_enabled: process.env.COACH_HALF_DUPLEX !== 'false',
        idle_prompt_seconds: parseInt(process.env.COACH_IDLE_PROMPT_SECONDS || '20', 10),
        step_fallback_accel: process.env.STEP_FALLBACK_ACCEL === 'true',
    });
});
// 1a-2. Conclude Call Session (Rule H4: marks status=completed and triggers extraction)
exports.voiceRouter.post('/session/end', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { callId, reason = 'client_ended' } = req.body;
        if (!callId) {
            res.status(400).json({ error: 'callId is required' });
            return;
        }
        const result = await callService_js_1.CallService.endCall({ callId, userId, reason });
        const postCallPlanJob = await postCallPlanService_js_1.PostCallPlanService.preScanAndTrigger(callId, userId).catch(() => null);
        res.json({ ...result, postCallPlanJob });
    }
    catch (err) {
        res.status(500).json({ error: err.message || 'Error ending call session' });
    }
});
/**
 * Middleware ensuring console/developer debugging endpoints are strictly disabled in production
 * and require process.env.ENABLE_DEV_ENDPOINTS === 'true'.
 */
const requireDevConsoleEndpoints = (_req, res, next) => {
    if (process.env.NODE_ENV === 'production' || process.env.ENABLE_DEV_ENDPOINTS !== 'true') {
        res.status(404).json({ error: 'Not found' });
        return;
    }
    next();
};
// 1b. Start Standalone LiveKit + Sarvam AI Voice Agent Console Mode (Dev only)
exports.voiceRouter.post('/console/start', requireDevConsoleEndpoints, (_req, res) => {
    const result = voiceAgentProcess_js_1.VoiceAgentProcess.startConsole();
    res.json(result);
});
// 1c. Stop Standalone LiveKit + Sarvam AI Voice Agent Console Mode (Dev only)
exports.voiceRouter.post('/console/stop', requireDevConsoleEndpoints, (_req, res) => {
    const result = voiceAgentProcess_js_1.VoiceAgentProcess.stopConsole();
    res.json(result);
});
// 1d. Live Transcripts & Events from Standalone Voice Agent (Dev only)
exports.voiceRouter.get('/console/events', requireDevConsoleEndpoints, (req, res) => {
    const since = parseFloat(req.query.since) || 0;
    const events = voiceAgentProcess_js_1.VoiceAgentProcess.getLatestTranscripts(since);
    const status = voiceAgentProcess_js_1.VoiceAgentProcess.getStatus();
    res.json({ success: true, events, status });
});
// 2. Schedule In-App Ringing Call via BullMQ
exports.voiceRouter.post('/call/schedule', async (req, res) => {
    try {
        const { userId, preferredHourIST, idempotencyKey, scheduledTime, topic, language } = req.body;
        if (!userId) {
            res.status(400).json({ error: 'userId is required' });
            return;
        }
        const key = idempotencyKey || `sched_${userId}_${new Date().toISOString().slice(0, 10)}`;
        const result = await scheduledCallQueue_js_1.ScheduledCallQueue.scheduleCall({
            userId,
            preferredHourIST,
            scheduledTime,
            topic,
            language,
            idempotencyKey: key,
            attemptNumber: 1,
            maxAttempts: 3,
        });
        if (!result.success) {
            res.status(400).json({ error: result.reason });
            return;
        }
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// 4. User Opt-Out / Consent Revocation
exports.voiceRouter.post('/opt-out', (req, res) => {
    const { userId } = req.body;
    if (!userId) {
        res.status(400).json({ error: 'userId is required' });
        return;
    }
    const success = index_js_1.db.optOutUser(userId);
    if (!success) {
        res.status(404).json({ error: `User ${userId} not found` });
        return;
    }
    res.json({ success: true, message: `User ${userId} successfully opted out of all automated voice calls.` });
});
// 5. Update Calling Consent
exports.voiceRouter.post('/consent', (req, res) => {
    const { userId, consent } = req.body;
    if (!userId || typeof consent !== 'boolean') {
        res.status(400).json({ error: 'userId and boolean consent are required' });
        return;
    }
    const success = index_js_1.db.setUserConsent(userId, consent);
    if (!success) {
        res.status(404).json({ error: `User ${userId} not found` });
        return;
    }
    res.json({ success: true, consent, timestamp: new Date().toISOString() });
});
// 7. Get Call Session Details & Transcript
exports.voiceRouter.get('/call/:callId', (req, res) => {
    const session = index_js_1.db.getCallSession(req.params.callId);
    if (!session) {
        res.status(404).json({ error: 'Call session not found' });
        return;
    }
    res.json(session);
});
// 8. Get User Memory & Active Plan
exports.voiceRouter.get('/user/:userId/memory', (req, res) => {
    const user = index_js_1.db.getUser(req.params.userId);
    if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
    }
    const memory = index_js_1.db.getUserMemory(user.id);
    const activePlan = index_js_1.db.getActivePlan(user.id);
    const draftPlan = index_js_1.db.getDraftPlan(user.id);
    res.json({
        user: {
            id: user.id,
            name: user.name,
            phone: user.phone,
            languagePreference: user.languagePreference,
            callingConsent: user.callingConsent,
            optedOut: user.optedOut,
            conditions: user.knownConditions,
            energy: user.currentEnergyLevel,
        },
        memory,
        activePlan,
        draftPlan,
    });
});
// 9. Generate Plan Draft (Backend Health-Safety Validation)
exports.voiceRouter.post('/plan/generate', async (req, res) => {
    try {
        const { userId, draft } = req.body;
        if (!userId || !draft) {
            res.status(400).json({ error: 'userId and draft are required' });
            return;
        }
        const result = await planService_js_1.PlanService.generatePlanDraft(userId, draft);
        if (!result.success) {
            res.status(400).json({ error: 'Validation failed', details: result.errors });
            return;
        }
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// 10. Confirm Plan Draft
exports.voiceRouter.post('/plan/confirm', (req, res) => {
    const { userId, planId } = req.body;
    if (!userId || !planId) {
        res.status(400).json({ error: 'userId and planId are required' });
        return;
    }
    const confirmed = planService_js_1.PlanService.confirmDraftPlan(userId, planId);
    if (!confirmed) {
        res.status(404).json({ error: 'Draft plan not found or already archived' });
        return;
    }
    res.json({ success: true, activePlan: confirmed });
});
// 11. Cost & Privacy Metrics
exports.voiceRouter.get('/metrics', (_req, res) => {
    const metrics = costTracker_js_1.CostAndPrivacyTracker.getMetrics();
    res.json(metrics);
});
/**
 * Converts raw 16-bit linear PCM audio into standard RIFF WAVE (.wav) container.
 */
function pcmToWav(pcmBuffer, sampleRate = 24000, numChannels = 1, bitDepth = 16) {
    const header = Buffer.alloc(44);
    const dataLen = pcmBuffer.length;
    const byteRate = (sampleRate * numChannels * bitDepth) / 8;
    const blockAlign = (numChannels * bitDepth) / 8;
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataLen, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitDepth, 34);
    header.write('data', 36);
    header.writeUInt32LE(dataLen, 40);
    return Buffer.concat([header, pcmBuffer]);
}
const audioCache = new Map();
// Periodically clean up clips older than 10 minutes
setInterval(() => {
    const now = Date.now();
    for (const [key, value] of audioCache.entries()) {
        if (now - value.createdAt > 600000) {
            audioCache.delete(key);
        }
    }
}, 60000);
// Endpoint to stream generated neural speech directly to client AudioPlayer
exports.voiceRouter.get('/audio/:id.wav', (req, res) => {
    const id = req.params.id;
    const item = audioCache.get(id);
    if (!item) {
        res.status(404).send('Audio clip not found or expired');
        return;
    }
    res.set({
        'Content-Type': item.mime || 'audio/wav',
        'Content-Length': item.buffer.length.toString(),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
    });
    res.send(item.buffer);
});
// 12. Dynamic Health Coach Greeting (Sarvam AI Hinglish Voice Persona with In-Memory Audio Cache)
const greetingAudioCache = new Map();
exports.voiceRouter.post('/greeting', async (req, res) => {
    try {
        const { userId, userName: incomingUserName } = req.body;
        let verifiedAuthUserId = null;
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ') && supabaseClient_js_1.SupabaseDb.isConfigured()) {
            try {
                const token = authHeader.slice(7).trim();
                const { data } = await supabaseClient_js_1.SupabaseDb.getClient().auth.getUser(token);
                if (data?.user?.id)
                    verifiedAuthUserId = data.user.id;
            }
            catch { }
        }
        let pool = supabaseClient_js_1.SupabaseDb.getPool();
        let userTz = 'Asia/Kolkata';
        let dbName = '';
        let dbPreferredLang = '';
        const lookupUserId = verifiedAuthUserId || userId;
        if (pool && lookupUserId) {
            try {
                const pRes = await pool.query('SELECT name, timezone, preferred_language FROM profiles WHERE id = $1 LIMIT 1;', [lookupUserId]);
                if (pRes.rows[0]) {
                    if (pRes.rows[0].timezone)
                        userTz = pRes.rows[0].timezone;
                    if (pRes.rows[0].name)
                        dbName = pRes.rows[0].name.split(' ')[0];
                    if (pRes.rows[0].preferred_language)
                        dbPreferredLang = pRes.rows[0].preferred_language;
                }
            }
            catch { }
        }
        const user = lookupUserId ? index_js_1.db.getUser(lookupUserId) : null;
        const resolvedName = incomingUserName?.trim() || dbName || (user?.name ? user.name.split(' ')[0] : '');
        const firstName = resolvedName && resolvedName !== 'Friend' ? resolvedName : '';
        // Mode-aware greeting only when caller proved identity via Bearer JWT (prevents leaking draft state)
        if (verifiedAuthUserId) {
            const resolution = await sessionService_js_1.OnboardingSessionService.resolveCallMode(verifiedAuthUserId);
            if (resolution.mode === 'signup_incomplete') {
                res.json({
                    greeting: '',
                    mode: 'signup_incomplete',
                    signupIncomplete: true,
                });
                return;
            }
            if (resolution.mode === 'onboarding_new' || resolution.mode === 'onboarding_resume') {
                const state = await sessionService_js_1.OnboardingSessionService.getPublicState(verifiedAuthUserId);
                const onboardingGreeting = (0, onboardingCoach_js_1.buildOnboardingGreeting)({
                    name: resolution.signupProfile?.name || firstName,
                    mode: resolution.mode,
                    signupProfile: resolution.signupProfile,
                    state,
                    preferredLanguage: dbPreferredLang || user?.languagePreference,
                });
                let audioBase64Onb;
                if (sarvamService_js_1.SarvamService.isConfigured()) {
                    audioBase64Onb = await sarvamService_js_1.SarvamService.synthesizeSpeech(onboardingGreeting);
                }
                res.json({
                    greeting: onboardingGreeting,
                    audioBase64: audioBase64Onb,
                    audioMime: 'audio/wav',
                    provider: 'sarvam',
                    mode: resolution.mode,
                    onboardingProgress: {
                        answeredCount: state.answeredCount,
                        totalQuestions: state.totalQuestions,
                        remainingCount: state.completed ? 0 : Math.max(0, state.totalQuestions - state.answeredCount),
                        completed: state.completed,
                    },
                });
                return;
            }
        }
        const hourStr = new Intl.DateTimeFormat('en-US', {
            timeZone: userTz,
            hour: 'numeric',
            hour12: false,
        }).format(new Date());
        const hour = parseInt(hourStr, 10);
        let timeGreeting = 'Namaste';
        if (hour >= 5 && hour < 12)
            timeGreeting = 'Suprabhat';
        else if (hour >= 18 && hour < 22)
            timeGreeting = 'Shubh Sandhya';
        const greeting = firstName
            ? `${timeGreeting} ${firstName}! Main Coach Mack hoon. Aaj aapki fitness aur diet mein kya help karoon?`
            : `${timeGreeting}! Main Coach Mack hoon. Aaj aapki fitness aur diet mein kya help karoon?`;
        const cacheKey = `${timeGreeting}_${firstName || 'noname'}`;
        let audioBase64 = greetingAudioCache.get(cacheKey);
        if (!audioBase64 && sarvamService_js_1.SarvamService.isConfigured()) {
            audioBase64 = await sarvamService_js_1.SarvamService.synthesizeSpeech(greeting);
            if (audioBase64) {
                greetingAudioCache.set(cacheKey, audioBase64);
            }
        }
        res.json({
            greeting,
            audioBase64,
            audioMime: 'audio/wav',
            provider: sarvamService_js_1.SarvamService.isConfigured() ? 'sarvam' : 'gemini',
        });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// 12b. Speech Synthesis Turn (Sarvam AI Bulbul Neural Voice)
exports.voiceRouter.post('/tts', async (req, res) => {
    try {
        const { text, speaker = 'shubh' } = req.body;
        if (!text || typeof text !== 'string') {
            res.status(400).json({ error: 'text is required' });
            return;
        }
        let audioBase64;
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            audioBase64 = await sarvamService_js_1.SarvamService.synthesizeSpeech(text, speaker);
        }
        res.json({
            audioBase64,
            audioMime: 'audio/wav',
            provider: 'sarvam',
        });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// 12b. Persistent Chat History Endpoints (PostgreSQL-backed across logout/reinstall)
exports.voiceRouter.get('/chat/history', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const limit = parseInt(req.query.limit, 10) || 100;
        const [messages, postCallPlanJob] = await Promise.all([
            chatPersistenceService_js_1.ChatPersistenceService.getChatHistory(userId, limit),
            postCallPlanService_js_1.PostCallPlanService.getJobStatusForUser(userId).catch(() => null),
        ]);
        res.json({ success: true, messages, postCallPlanJob });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to fetch chat history' });
    }
});
exports.voiceRouter.get('/post-call-status', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const callId = typeof req.query.callId === 'string' ? req.query.callId.trim() : undefined;
        const job = await postCallPlanService_js_1.PostCallPlanService.getJobStatusForUser(userId, callId || undefined);
        res.json({ success: true, job });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to fetch post-call plan status' });
    }
});
exports.voiceRouter.post('/chat/message', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { id, speaker, sender, text, sessionId, timestamp, workoutActivity, mealChart, mealRecommendation, mealClarification, loggedMeal, loggedSleep, actionLink, suggestions, } = req.body || {};
        const resolvedSpeaker = (speaker === 'user' || sender === 'user') ? 'user' : 'coach';
        if (!text || typeof text !== 'string' || !text.trim()) {
            res.status(400).json({ success: false, error: 'text is required' });
            return;
        }
        const hasMeta = workoutActivity ||
            mealChart ||
            mealRecommendation ||
            mealClarification ||
            loggedMeal ||
            loggedSleep ||
            actionLink ||
            (Array.isArray(suggestions) && suggestions.length > 0);
        const saved = await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
            userId,
            speaker: resolvedSpeaker,
            text,
            messageId: id,
            sessionId,
            timestamp,
            metadata: hasMeta
                ? {
                    ...(workoutActivity ? { workoutActivity } : {}),
                    ...(mealChart ? { mealChart } : {}),
                    ...(mealRecommendation ? { mealRecommendation } : {}),
                    ...(mealClarification ? { mealClarification } : {}),
                    ...(loggedMeal ? { loggedMeal } : {}),
                    ...(loggedSleep ? { loggedSleep } : {}),
                    ...(actionLink ? { actionLink } : {}),
                    ...(Array.isArray(suggestions) && suggestions.length > 0 ? { suggestions } : {}),
                }
                : undefined,
        });
        res.json({ success: true, message: saved });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to save chat message' });
    }
});
/**
 * POST /api/voice/confirm-water-prompt
 * Logs exact bottle volume from inline Chat UI water card & marks card message as logged.
 */
exports.voiceRouter.post('/confirm-water-prompt', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { amountMl, localDate: rawDate, messageId, optionLabel } = req.body || {};
        const ml = Math.round(Number(amountMl));
        if (!Number.isFinite(ml) || ml < 50 || ml > 5000) {
            res.status(400).json({ success: false, error: 'Valid amountMl (50-5000) required' });
            return;
        }
        const tz = await routinePlanStoreService_js_1.RoutinePlanStoreService.resolveUserTimezone(userId);
        const todayIso = bulkSyncService_js_1.BulkSyncService.getTodayInTimezone(tz);
        const targetIso = typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
            ? rawDate
            : todayIso;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let totalWaterMl = ml;
        if (pool) {
            const evId = `water_btn_${Date.now()}`;
            await pool.query(`INSERT INTO water_intake_logs (id, user_id, local_date, amount_ml, logged_at)
         VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT DO NOTHING;`, [evId, userId, targetIso, ml]).catch(() => { });
            const snap = await pool.query(`INSERT INTO daily_health_snapshots (user_id, local_date, water_ml, synced_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           water_ml = COALESCE(daily_health_snapshots.water_ml, 0) + EXCLUDED.water_ml,
           synced_at = NOW(), updated_at = NOW()
         RETURNING water_ml;`, [userId, targetIso, ml]).catch(() => ({ rows: [] }));
            if (snap.rows[0]?.water_ml !== undefined) {
                totalWaterMl = Number(snap.rows[0].water_ml);
            }
            if (messageId) {
                await pool.query(`UPDATE conversation_messages
           SET metadata = jsonb_set(
             COALESCE(metadata, '{}'::jsonb),
             '{waterPrompt}',
             COALESCE(metadata->'waterPrompt', '{}'::jsonb) || $1::jsonb
           )
           WHERE id = $2 AND user_id = $3;`, [JSON.stringify({ status: 'logged', loggedMl: ml, chosenLabel: optionLabel || `${ml} ml` }), messageId, userId]).catch(() => { });
            }
        }
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        res.json({ success: true, addedMl: ml, totalWaterMl, localDate: targetIso });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to log water' });
    }
});
/**
 * POST /api/voice/confirm-profile-update
 * Applies or declines profile diet/skin switch prompted in Coach Chat (#5, #20).
 */
exports.voiceRouter.post('/confirm-profile-update', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { field, value, confirmed, messageId } = req.body || {};
        const accepted = Boolean(confirmed);
        if (accepted && field && value) {
            if (field === 'diet_type') {
                await routinePlanStoreService_js_1.RoutinePlanStoreService.updateUserProfileAttributes(userId, { diet_type: String(value) });
            }
            else if (field === 'skin_type') {
                await routinePlanStoreService_js_1.RoutinePlanStoreService.updateUserProfileAttributes(userId, { skin_type: String(value) });
            }
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool && messageId) {
            await pool.query(`UPDATE conversation_messages
         SET metadata = jsonb_set(
           COALESCE(metadata, '{}'::jsonb),
           '{profileUpdatePrompt}',
           COALESCE(metadata->'profileUpdatePrompt', '{}'::jsonb) || $1::jsonb
         )
         WHERE id = $2 AND user_id = $3;`, [JSON.stringify({ status: accepted ? 'confirmed' : 'declined' }), messageId, userId]).catch(() => { });
        }
        res.json({ success: true, updated: accepted, field, value });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to update profile preference' });
    }
});
// Helper shared by /chat/stream and /chat so workout card state & directives stay uniform
function buildWorkoutPromptMeta(generatedWorkout, userMessage = '') {
    if (!generatedWorkout) {
        const topics = promptFragments_js_1.TopicRouter.routeTopics(userMessage);
        const mentionsFitness = topics.includes('exercise') ||
            topics.includes('pain') ||
            /\b(bench|dumbbell|barbell|machine|cardio|stretch|mobility|yoga|workout|exercise|exercises|routine|abs|chest|back|shoulder|bicep|tricep|fore[- ]?arms?|forarms?|wrist|grip|glutes?|calves|hamstrings?|quads?|neck|leg|squat|pushup|plank|dip|pullup)\b/i.test(userMessage);
        const catalogConstraint = mentionsFitness
            ? `\n[STRICT 3D EXERCISE WHITELIST]: You may ONLY recommend or name exercises from HealthFreak's verified 3D animated catalog below (NEVER invent, guess, or suggest any exercise or equipment move outside this list; if asked about something outside it like abdominal bench, balance board, or wall angels, state cleanly it is not in the guided 3D library and offer safe alternatives ONLY from this list): ${(0, curated3dIds_js_1.getAllowed3DExerciseCatalogPromptSnippet)(userMessage)}`
            : '';
        return { workoutForCard: undefined, workoutDirective: catalogConstraint, customStyleRule: null };
    }
    if (generatedWorkout.safetyFlags?.noSafeExercises || generatedWorkout.exercises.length === 0) {
        return {
            workoutForCard: undefined,
            workoutDirective: `\n[NO SAFE EXERCISES AVAILABLE]: ${generatedWorkout.safetySummary}`,
            customStyleRule: `2. Length & style: Based on the verified exercise safety filters, zero safe exercises remain for this request (${generatedWorkout.safetySummary}). Do NOT invent, guess, or suggest ANY exercises. In 2-3 compassionate sentences explain why we are holding off and advise resting that area and consulting a physiotherapist or healthcare professional.`,
        };
    }
    const hasWarning = Boolean(generatedWorkout.safetyFlags?.clearanceRequired) ||
        Boolean(generatedWorkout.safetyFlags?.legInjurySafe) ||
        Boolean(generatedWorkout.safetyFlags?.pregnancySafe) ||
        (Array.isArray(generatedWorkout.safetyFlags?.excludedJoints) && generatedWorkout.safetyFlags.excludedJoints.length > 0);
    const safetyNote = hasWarning ? ` Safety note: ${generatedWorkout.safetySummary}.` : '';
    return {
        workoutForCard: generatedWorkout,
        workoutDirective: `\n[WORKOUT ACTIVITY CREATED & ATTACHED AS UI CARD]: "${generatedWorkout.title}" (${generatedWorkout.location}).${safetyNote} Every exercise, set, rep, rest timer, and instruction is ALREADY shown inside the UI card below.`,
        customStyleRule: `2. Length & style: Reply in ONE short, warm sentence (maximum 15 words total), such as "Here is your ${generatedWorkout.title}, stay hydrated!" Strictly DO NOT name individual exercises, sets, reps, rest seconds, sequences, or bullet lists.`,
    };
}
function buildMealPromptMeta(generatedMeal) {
    if (!generatedMeal || !generatedMeal.meals?.length) {
        return { mealForCard: undefined, mealDirective: '', mealStyleRule: null };
    }
    return {
        mealForCard: generatedMeal,
        mealDirective: `\n[MEAL RECOMMENDATION CARD CREATED & ATTACHED AS UI CARD]: "${generatedMeal.title}" (${generatedMeal.meals.length} meal option(s), ${generatedMeal.totalCalories} kcal, ${generatedMeal.totalProteinGrams}g protein). Every meal name, ingredient, prep time, swap option, and verified IFCT/USDA macro is ALREADY displayed inside the interactive Food Card UI below.`,
        mealStyleRule: `2. Length & style: Reply in ONE short, warm sentence (maximum 16 words total), such as "Here is your ${generatedMeal.title}, tailored to your goals!" Strictly DO NOT list dish names, ingredients, cooking steps, calories, or bullet lists in text.`,
    };
}
// 13. Health Coach Streaming Turn (SSE: Sarvam AI 105B + Bulbul Neural Voice)
exports.voiceRouter.post('/chat/stream', async (req, res) => {
    const startTime = Date.now();
    const { message, userId, userName: incomingUserName, activityContext, lastCoachReply = '', sessionId, callId, history, userMessageId, coachMessageId, mood } = req.body;
    if (!message || typeof message !== 'string') {
        res.status(400).json({ error: 'message is required' });
        return;
    }
    const resolvedAuthUserId = await chatPersistenceService_js_1.ChatPersistenceService.resolveUserId(req, userId);
    const effectiveUserId = resolvedAuthUserId || userId || '';
    const pool = supabaseClient_js_1.SupabaseDb.getPool();
    const effectiveVoiceCallId = callId || (typeof sessionId === 'string' && sessionId.startsWith('call_') ? sessionId : undefined);
    const isLegacySyntheticInMem = Boolean(effectiveUserId) &&
        ((!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_2.config.privacy.syntheticDataMode && effectiveUserId.startsWith('usr_')) ||
            (!pool && index_js_2.config.privacy.syntheticDataMode));
    // Pre-flight chat quota & onboarding text fallback check BEFORE opening SSE stream
    let streamOnboardingResolution = null;
    let isOnboardingTextFallback = false;
    let streamChatReservedDateIst;
    if (!effectiveVoiceCallId && effectiveUserId) {
        if (!isLegacySyntheticInMem) {
            const [modeRes, usageSnap] = await Promise.all([
                sessionService_js_1.OnboardingSessionService.resolveCallMode(effectiveUserId).catch(() => null),
                subscriptionService_js_1.SubscriptionService.getUsageSnapshot(effectiveUserId).catch(() => null),
            ]);
            streamOnboardingResolution = modeRes;
            if (modeRes &&
                (modeRes.mode === 'onboarding_new' || modeRes.mode === 'onboarding_resume') &&
                ((usageSnap && usageSnap.calls.onboardingRemainingSeconds <= 0) ||
                    modeRes.session?.active_call_id?.startsWith('onb_text_'))) {
                isOnboardingTextFallback = true;
            }
        }
        const chatQuota = await subscriptionService_js_1.SubscriptionService.reserveCoachChat(effectiveUserId, {
            isOnboardingTextFallback,
        });
        if (!chatQuota.allowed) {
            res.status(402).json({
                error: chatQuota.message || 'Daily Coach Mack chat limit reached.',
                code: 'LIMIT_REACHED',
                limitType: chatQuota.limitType,
                resetsAt: chatQuota.resetsAt,
                currentPlan: chatQuota.snapshot.planTier,
                snapshot: chatQuota.snapshot,
            });
            return;
        }
        if (!isOnboardingTextFallback) {
            streamChatReservedDateIst = chatQuota.usageDateIst;
        }
    }
    // Setup Server-Sent Events headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-Prompt-Version', version_js_1.PROMPT_VERSION);
    res.flushHeaders?.();
    const abortController = new AbortController();
    // CRITICAL FIX: In Node.js / Express, req emits 'close' as soon as the POST request body is read!
    // Listening to req.on('close') caused the abortController to abort immediately on every single request.
    // We MUST listen to res.on('close') and ONLY abort if the client dropped the connection prematurely before completion!
    res.on('close', () => {
        if (!res.writableEnded) {
            console.log('[VoiceRoutes/Stream] Client disconnected prematurely. Aborting upstream stream.');
            abortController.abort();
        }
    });
    const sendEvent = (event, data) => {
        if (res.writableEnded)
            return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const saveVoiceOrChatTurn = async (opts) => {
        if (!effectiveUserId || !opts.text?.trim())
            return;
        if (effectiveVoiceCallId) {
            await callService_js_1.CallService.recordTurn({
                callId: effectiveVoiceCallId,
                userId: effectiveUserId,
                role: opts.speaker === 'coach' ? 'agent' : 'user',
                text: opts.text,
            });
            return;
        }
        await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
            userId: effectiveUserId,
            speaker: opts.speaker,
            text: opts.text,
            messageId: opts.messageId,
            sessionId,
            provider: opts.provider,
            metadata: opts.metadata,
        });
    };
    // Fire-and-forget turn persistence (call_transcript_turns for calls, conversation_messages for text chats)
    // so remote Postgres INSERT roundtrips never block safety validation or TTS streaming.
    const saveUserMsgPromise = saveVoiceOrChatTurn({
        speaker: 'user',
        text: message,
        messageId: userMessageId,
    }).catch((err) => {
        console.warn('[VoiceRoutes/Stream] Non-fatal user turn save warning:', err?.message);
    });
    // If user ran out of 5-min free onboarding call time and is finishing onboarding in text Coach Chat
    if (isOnboardingTextFallback && effectiveUserId && streamOnboardingResolution) {
        const textOnbCallId = `onb_text_${effectiveUserId}`;
        await sessionService_js_1.OnboardingSessionService.startOrResumeSession(effectiveUserId, textOnbCallId);
        const textOnbResult = await (0, onboardingCoach_js_1.runOnboardingVoiceTurn)({
            userId: effectiveUserId,
            callId: textOnbCallId,
            mode: streamOnboardingResolution.mode,
            userTranscript: message,
            signupProfile: streamOnboardingResolution.signupProfile,
            limitDecision: {
                allowed: true,
                wrap_up: false,
                end: false,
                elapsedSeconds: 0,
                softLimitSeconds: 99999,
                hardLimitSeconds: 99999,
                isFirstCall: true,
                isCrisis: false,
            },
            turnId: userMessageId,
        });
        if (textOnbResult.coachReply) {
            await saveVoiceOrChatTurn({
                speaker: 'coach',
                text: textOnbResult.coachReply,
                messageId: coachMessageId,
                provider: 'onboarding_text',
            }).catch(() => { });
        }
        const onbProgress = {
            answeredCount: textOnbResult.state.answeredCount,
            totalQuestions: textOnbResult.state.totalQuestions,
            remainingCount: textOnbResult.completed
                ? 0
                : Math.max(0, textOnbResult.state.totalQuestions - textOnbResult.state.answeredCount),
            completed: textOnbResult.completed,
        };
        sendEvent('response_start', { timestamp: Date.now(), mode: streamOnboardingResolution.mode });
        sendEvent('text_delta', { delta: textOnbResult.coachReply });
        sendEvent('text_complete', {
            fullText: textOnbResult.coachReply,
            suggestions: [],
            completed: textOnbResult.completed,
            onboardingProgress: onbProgress,
        });
        sendEvent('audio_complete', { totalChunks: 0 });
        sendEvent('response_complete', {
            durationMs: Date.now() - startTime,
            completed: textOnbResult.completed,
            mode: streamOnboardingResolution.mode,
            onboardingProgress: onbProgress,
        });
        await saveUserMsgPromise;
        res.end();
        return;
    }
    const skipExtraNameQuery = Boolean(incomingUserName?.trim()) || !pool || !effectiveUserId;
    const [dbNameRow, modeResolution] = await Promise.all([
        skipExtraNameQuery
            ? Promise.resolve({ rows: [] })
            : pool.query('SELECT name FROM profiles WHERE id = $1 LIMIT 1;', [effectiveUserId]).catch(() => ({ rows: [] })),
        effectiveUserId && effectiveVoiceCallId && !isLegacySyntheticInMem
            ? sessionService_js_1.OnboardingSessionService.resolveCallMode(effectiveUserId)
            : Promise.resolve(null),
    ]);
    let dbName = '';
    if (dbNameRow.rows[0]?.name)
        dbName = dbNameRow.rows[0].name.split(' ')[0];
    const user = effectiveUserId ? index_js_1.db.getUser(effectiveUserId) : null;
    const resolvedUserName = incomingUserName?.trim() || dbName || (user?.name ? user.name.split(' ')[0] : '');
    const userName = resolvedUserName && resolvedUserName !== 'Friend' ? resolvedUserName : '';
    // Route active voice call turns through authoritative onboarding state machine when in onboarding mode
    if (effectiveUserId && effectiveVoiceCallId && modeResolution) {
        if (modeResolution.mode === 'signup_incomplete') {
            sendEvent('response_complete', { durationMs: Date.now() - startTime, end: true, signupIncomplete: true });
            res.end();
            return;
        }
        if (modeResolution.mode === 'onboarding_new' || modeResolution.mode === 'onboarding_resume') {
            let callStartedAt = new Date();
            const memSess = index_js_1.db.getCallSession(effectiveVoiceCallId);
            if (memSess?.startedAt)
                callStartedAt = new Date(memSess.startedAt);
            const [, , completedCallsCount] = await Promise.all([
                callService_js_1.CallService.createOrGetCall({
                    callId: effectiveVoiceCallId,
                    userId: effectiveUserId,
                    channel: 'app',
                    purpose: 'checkin',
                    callMode: modeResolution.mode,
                }),
                !modeResolution.session?.active_call_id
                    ? sessionService_js_1.OnboardingSessionService.startOrResumeSession(effectiveUserId, effectiveVoiceCallId)
                    : Promise.resolve(),
                callService_js_1.CallService.getCompletedCallsCount(effectiveUserId),
            ]);
            const limitDecision = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
                callStartedAt,
                completedCallsCount,
                callMode: modeResolution.mode,
                isCrisis: false,
                isAlreadyEnded: false,
            });
            const onbResult = await (0, onboardingCoach_js_1.runOnboardingVoiceTurn)({
                userId: effectiveUserId,
                callId: effectiveVoiceCallId,
                mode: modeResolution.mode,
                userTranscript: message,
                signupProfile: modeResolution.signupProfile,
                limitDecision,
                turnId: userMessageId,
            });
            if (onbResult.staleCall) {
                sendEvent('response_complete', { durationMs: Date.now() - startTime, staleCall: true, end: true });
                res.end();
                return;
            }
            if (onbResult.coachReply) {
                await callService_js_1.CallService.recordTurn({
                    callId: effectiveVoiceCallId,
                    userId: effectiveUserId,
                    role: 'agent',
                    text: onbResult.coachReply,
                });
            }
            if (onbResult.end) {
                await callService_js_1.CallService.endCall({
                    callId: effectiveVoiceCallId,
                    userId: effectiveUserId,
                    reason: onbResult.completed ? 'client_ended' : 'hard_limit',
                });
            }
            const onbProgress = {
                answeredCount: onbResult.state.answeredCount,
                totalQuestions: onbResult.state.totalQuestions,
                remainingCount: onbResult.completed
                    ? 0
                    : Math.max(0, onbResult.state.totalQuestions - onbResult.state.answeredCount),
                completed: onbResult.completed,
            };
            sendEvent('response_start', { timestamp: Date.now(), mode: modeResolution.mode });
            sendEvent('text_delta', { delta: onbResult.coachReply });
            sendEvent('text_complete', {
                fullText: onbResult.coachReply,
                suggestions: [],
                end: onbResult.end,
                completed: onbResult.completed,
                onboardingProgress: onbProgress,
            });
            let totalChunks = 0;
            let onbTtsMetrics = {};
            if (sarvamService_js_1.SarvamService.isConfigured() && onbResult.coachReply) {
                try {
                    const wsRes = await sarvamService_js_1.SarvamService.synthesizeSpeechWs(onbResult.coachReply, {
                        speaker: 'shubh',
                        abortSignal: abortController.signal,
                    });
                    if (wsRes?.audioBase64) {
                        totalChunks = 1;
                        onbTtsMetrics = {
                            ttsConnectionMs: wsRes.connectionLatencyMs,
                            ttsFirstAudioMs: wsRes.ttfaMs,
                            usedWarmSocket: wsRes.usedWarmSocket,
                        };
                        sendEvent('audio_chunk', { sequence: 0, text: onbResult.coachReply, audioBase64: wsRes.audioBase64, sampleRate: 22050, mimeType: wsRes.mimeType });
                    }
                }
                catch { }
            }
            sendEvent('audio_complete', { totalChunks });
            sendEvent('response_complete', {
                durationMs: Date.now() - startTime,
                end: onbResult.end,
                completed: onbResult.completed,
                mode: modeResolution.mode,
                onboardingProgress: onbProgress,
                metrics: onbTtsMetrics,
            });
            res.end();
            return;
        }
    }
    const lowerMsg = message.toLowerCase();
    // 1. Critical Health Safety & Red Flag Escalation (deterministic check before LLM)
    const safetyCheckedAt = Date.now();
    const isRedFlag = lowerMsg.includes('chest pain') ||
        lowerMsg.includes('chhati') ||
        lowerMsg.includes('chhaati') ||
        lowerMsg.includes('shortness of breath') ||
        lowerMsg.includes('saans nahi') ||
        lowerMsg.includes('faint') ||
        lowerMsg.includes('behoshi') ||
        lowerMsg.includes('palpitation');
    if (isRedFlag) {
        const safetyReply = userName
            ? `Dhyan se sunein ${userName}: Chest discomfort ya saans lene mein takleef serious medical condition ke lakshan ho sakte hain. Kripya turant kisi physician ya emergency room se consult karein aur saare workouts immediately rok dein.`
            : `Dhyan se sunein: Chest discomfort ya saans lene mein takleef serious medical condition ke lakshan ho sakte hain. Kripya turant kisi physician ya emergency room se consult karein aur saare workouts immediately rok dein.`;
        if (effectiveUserId) {
            await saveVoiceOrChatTurn({
                speaker: 'coach',
                text: safetyReply,
                messageId: coachMessageId,
                provider: 'safety_guard',
            });
        }
        sendEvent('response_start', { timestamp: Date.now(), isSafetyAlert: true });
        sendEvent('text_delta', { delta: safetyReply });
        sendEvent('text_complete', {
            fullText: safetyReply,
            suggestions: ['Contact emergency care', 'Consult a doctor', 'Rest immediately'],
        });
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            try {
                const wsRes = await sarvamService_js_1.SarvamService.synthesizeSpeechWs(safetyReply, {
                    speaker: 'shubh',
                    abortSignal: abortController.signal,
                });
                if (wsRes?.audioBase64) {
                    sendEvent('audio_chunk', { sequence: 0, text: safetyReply, audioBase64: wsRes.audioBase64, sampleRate: 22050, mimeType: wsRes.mimeType });
                }
            }
            catch { }
        }
        sendEvent('audio_complete', { totalChunks: 1 });
        sendEvent('response_complete', {
            durationMs: Date.now() - startTime,
            metrics: { safetyValidatedMs: safetyCheckedAt - startTime },
        });
        res.end();
        return;
    }
    // Pre-warm Bulbul v3 WebSocket concurrently with context fetch
    if (sarvamService_js_1.SarvamService.isConfigured()) {
        sarvamService_js_1.SarvamService.prewarmTtsSocket('shubh');
    }
    // 2. Parallelize context retrieval, voice transcript fallback recovery, and workout/logging classification
    healthMemoryEngine_js_1.HealthMemoryEngine.scheduleSymptomIngestion(effectiveUserId, message);
    let cleanHistory = history && Array.isArray(history) && history.length > 0
        ? openerBudget_js_1.OpenerBudget.sanitizeHistory(history.slice(-10), userName)
            .map((h) => ({
            role: h.role === 'coach' ? 'assistant' : h.role,
            content: (h.content || h.text || '').trim(),
        }))
            .filter((h) => h.content.length > 0)
        : [];
    const needsHistoryRecovery = cleanHistory.length === 0 && Boolean(effectiveVoiceCallId);
    const memTurns = needsHistoryRecovery && effectiveVoiceCallId ? index_js_1.db.getCallSession(effectiveVoiceCallId)?.transcript || [] : [];
    if (needsHistoryRecovery && memTurns.length > 0) {
        cleanHistory = memTurns
            .slice(-8)
            .map((t) => ({
            role: t.speaker === 'coach' || t.role === 'agent' ? 'assistant' : 'user',
            content: String(t.text || '').trim(),
        }))
            .filter((t) => t.content.length > 0);
    }
    const isWeeklyOverhaulAsk = /\b(?:complete|entire|whole|full|fresh)\b.{0,20}\b(?:week|7[- ]?day|weekly)\b.{0,20}\b(?:plan|routine|schedule)\b|\b(?:new\s+plan\s+for\s+(?:the\s+)?(?:entire|whole)\s+week)\b/i.test(message);
    if (isWeeklyOverhaulAsk) {
        sendEvent('response_status', { label: 'Generating complete weekly plan...' });
    }
    let coachAction = null;
    if (effectiveUserId) {
        try {
            coachAction = await coachActionService_js_1.CoachActionService.tryHandleChatMessage({
                userId: effectiveUserId,
                message,
                cleanHistory,
                activityContext,
            });
        }
        catch (caErr) {
            console.warn('[VoiceRoutes/Stream] CoachActionService notice:', caErr?.message);
        }
    }
    const isMealChartReq = !coachAction && (0, mealChartService_js_1.isMealChartRequest)(message, cleanHistory);
    const wantsWorkout = Boolean(effectiveUserId && !coachAction && !isMealChartReq && (0, workoutPlanService_js_1.isWorkoutCreationRequest)(message));
    const wantsMealSuggestion = Boolean(effectiveUserId && !coachAction && !wantsWorkout && !isMealChartReq && (0, mealRecommendationService_js_1.isMealSuggestionRequest)(message));
    const shouldLogTurn = Boolean(effectiveUserId &&
        !coachAction &&
        !wantsWorkout &&
        !isMealChartReq &&
        !wantsMealSuggestion &&
        conversationalLoggingService_js_1.ConversationalLoggingService.shouldProcessTurn(effectiveUserId, message));
    const [healthContext, recoveredRows, preGeneratedWorkout, preGeneratedMeal, preConvLog] = await Promise.all([
        healthMemoryEngine_js_1.HealthMemoryEngine.getRelevantContext(effectiveUserId, message, activityContext),
        needsHistoryRecovery && memTurns.length === 0 && pool && effectiveVoiceCallId
            ? pool
                .query(`SELECT role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index DESC LIMIT 8;`, [effectiveVoiceCallId])
                .catch(() => ({ rows: [] }))
            : Promise.resolve({ rows: [] }),
        wantsWorkout && (!needsHistoryRecovery || memTurns.length > 0)
            ? workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: effectiveUserId,
                userMessage: message,
                conversationHistory: cleanHistory,
                mood: typeof mood === 'string' ? mood : activityContext?.mood,
                source: 'ai_coach',
            }).catch((wErr) => {
                console.warn('[VoiceRoutes/Stream] Workout activity generation warning:', wErr?.message);
                return null;
            })
            : Promise.resolve(null),
        wantsMealSuggestion && (!needsHistoryRecovery || memTurns.length > 0)
            ? mealRecommendationService_js_1.MealRecommendationService.generateMealRecommendation({
                userId: effectiveUserId,
                userMessage: message,
                conversationHistory: cleanHistory,
            }).catch((mErr) => {
                console.warn('[VoiceRoutes/Stream] Meal recommendation generation warning:', mErr?.message);
                return null;
            })
            : Promise.resolve(null),
        shouldLogTurn && (!needsHistoryRecovery || memTurns.length > 0)
            ? conversationalLoggingService_js_1.ConversationalLoggingService.processConversationalTurn({
                userId: effectiveUserId,
                message,
                channel: callId ? 'call' : 'chat',
                recentHistory: cleanHistory,
            }).catch((cErr) => {
                console.warn('[VoiceRoutes/Stream] Conversational food/sleep logging warning:', cErr?.message);
                return { promptDirective: '' };
            })
            : Promise.resolve({ promptDirective: '' }),
    ]);
    if (needsHistoryRecovery && memTurns.length === 0 && recoveredRows.rows.length > 0) {
        const rows = [...recoveredRows.rows].reverse();
        cleanHistory = rows
            .map((r) => ({
            role: r.role === 'agent' ? 'assistant' : 'user',
            content: String(r.text || '').trim(),
        }))
            .filter((t) => t.content.length > 0);
    }
    if (needsHistoryRecovery &&
        cleanHistory.length > 0 &&
        cleanHistory[cleanHistory.length - 1].role === 'user' &&
        cleanHistory[cleanHistory.length - 1].content === message.trim()) {
        cleanHistory.pop();
    }
    let generatedWorkout = preGeneratedWorkout;
    if (wantsWorkout && needsHistoryRecovery && memTurns.length === 0) {
        try {
            generatedWorkout = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                userId: effectiveUserId,
                userMessage: message,
                conversationHistory: cleanHistory,
                mood: typeof mood === 'string' ? mood : activityContext?.mood,
                source: 'ai_coach',
            });
        }
        catch (wErr) {
            console.warn('[VoiceRoutes/Stream] Workout activity generation warning:', wErr?.message);
        }
    }
    let generatedMealRec = preGeneratedMeal;
    if (wantsMealSuggestion && !generatedWorkout && needsHistoryRecovery && memTurns.length === 0) {
        try {
            generatedMealRec = await mealRecommendationService_js_1.MealRecommendationService.generateMealRecommendation({
                userId: effectiveUserId,
                userMessage: message,
                conversationHistory: cleanHistory,
            });
        }
        catch (mErr) {
            console.warn('[VoiceRoutes/Stream] Meal recommendation generation warning:', mErr?.message);
        }
    }
    let convLog = preConvLog;
    if (shouldLogTurn && !generatedWorkout && !generatedMealRec && needsHistoryRecovery && memTurns.length === 0) {
        try {
            convLog = await conversationalLoggingService_js_1.ConversationalLoggingService.processConversationalTurn({
                userId: effectiveUserId,
                message,
                channel: callId ? 'call' : 'chat',
                recentHistory: cleanHistory,
            });
        }
        catch (cErr) {
            console.warn('[VoiceRoutes/Stream] Conversational food/sleep logging warning:', cErr?.message);
        }
    }
    sendEvent('response_start', { timestamp: Date.now(), model: 'sarvam-105b-conversations' });
    const sessionKey = sessionId || userId || 'default';
    const state = openerBudget_js_1.OpenerBudget.getState(sessionKey);
    const openerAllowed = openerBudget_js_1.OpenerBudget.isOpenerAllowed(sessionKey);
    const recentOpeners = state.lastOpenerUsed ? `"${state.lastOpenerUsed}"` : 'none';
    const { workoutForCard, workoutDirective, customStyleRule } = buildWorkoutPromptMeta(coachAction?.workoutActivity || generatedWorkout, message);
    const generatedWorkoutSyncPromise = !coachAction && generatedWorkout?.exercises?.length && effectiveUserId
        ? syncWorkoutToTodayRoutinePatch(effectiveUserId, generatedWorkout, message, typeof activityContext?.timezone === 'string' ? activityContext.timezone : undefined)
        : Promise.resolve(null);
    const { mealForCard, mealDirective, mealStyleRule } = buildMealPromptMeta(coachAction?.mealRecommendation || generatedMealRec);
    const effectiveStyleRule = coachAction?.customStyleRule || customStyleRule || mealStyleRule || convLog.customStyleRule || undefined;
    const uiCardMode = coachAction?.customStyleRule
        ? undefined
        : workoutForCard
            ? 'workout'
            : mealForCard
                ? 'meal_recommendation'
                : convLog.mealClarification
                    ? 'meal_clarification'
                    : undefined;
    const exerciseCatalog = (0, curated3dIds_js_1.getAllowed3DExerciseCatalogPromptSnippet)(message);
    const extraDirective = [coachAction?.promptDirective, workoutDirective, mealDirective, convLog.promptDirective].filter(Boolean).join('\n') || undefined;
    const packInput = buildVoiceRouteCoachInput({
        healthContext,
        userName,
        conditions: user?.knownConditions || [],
        activityContext,
        cleanHistory,
        exerciseCatalog,
    });
    let generatedMealChart;
    if (!workoutForCard && !convLog.mealClarification && (0, mealChartService_js_1.isMealChartRequest)(message, cleanHistory)) {
        try {
            generatedMealChart = await mealChartService_js_1.MealChartService.generateMealChart({
                userMessage: message,
                conversationHistory: cleanHistory,
                dietType: packInput.profile.diet_type,
                goal: user?.knownConditions?.length ? user.knownConditions.join(', ') : undefined,
            });
        }
        catch (mcErr) {
            console.warn('[VoiceRoutes/Stream] MealChart generation warning:', mcErr?.message);
        }
    }
    const chartStyleRule = generatedMealChart
        ? `2. Meal Chart Card Mode (STRICT): A visual 7-Day Meal Chart card is attached right below your message. Output ONLY 1 short friendly intro sentence (max 20 words) introducing the "${generatedMealChart.title}" card. Do NOT list the meals in your text.`
        : undefined;
    // 4. Construct Coach Mack System Prompt v2 with live user_context + memory
    const systemPrompt = promptFragments_js_1.PromptFragmentsBuilder.buildSharedPrompt(packInput, {
        channel: effectiveVoiceCallId ? 'voice' : 'chat',
        lang: packInput.profile.language || 'hinglish',
        userMessage: message,
        openerAllowed,
        recentOpener: recentOpeners,
        hasWorkoutCard: Boolean(workoutForCard || mealForCard),
        uiCardMode,
        customStyleRule: effectiveStyleRule || chartStyleRule,
        extraDirective,
        exerciseCatalog,
    });
    const isWeeklySummary = (0, promptFragments_js_1.isWeeklySummaryRequest)(message);
    const contextReadyAt = Date.now();
    let llmFirstTokenAt = null;
    let ttsFirstChunkAt = null;
    let firstTtsDetails = null;
    let totalAudioChunks = 0;
    const ttsBuffer = new sarvamService_js_1.SentenceTTSBuffer((chunk) => {
        if (ttsFirstChunkAt === null && chunk.audioBase64) {
            ttsFirstChunkAt = Date.now();
        }
        totalAudioChunks++;
        sendEvent('audio_chunk', chunk);
    }, 'shubh', {
        abortSignal: abortController.signal,
        onFirstChunkMetrics: (m) => {
            firstTtsDetails = m;
        },
    });
    let fullGeneratedText = '';
    const streamFilter = new openerBudget_js_1.StreamingOpenerFilter({
        sessionId: sessionKey,
        userName,
        path: '/chat/stream',
        lang: 'hi',
        onToken: (filteredToken) => {
            if (llmFirstTokenAt === null && filteredToken) {
                llmFirstTokenAt = Date.now();
            }
            fullGeneratedText += filteredToken;
            sendEvent('text_delta', { delta: filteredToken });
            ttsBuffer.addToken(filteredToken);
        },
    });
    // 5. PRIMARY: Stream LLM via Sarvam 105B
    let sarvamSuccess = false;
    if (sarvamService_js_1.SarvamService.isConfigured()) {
        try {
            await sarvamService_js_1.SarvamService.streamChatCompletion({
                messages: [
                    { role: 'system', content: systemPrompt },
                    ...cleanHistory,
                    { role: 'user', content: message },
                ],
                maxTokens: coachAction?.customStyleRule
                    ? 180
                    : workoutForCard || mealForCard || convLog.mealClarification || generatedMealChart
                        ? 110
                        : isWeeklySummary
                            ? 260
                            : undefined,
                abortSignal: abortController.signal,
                onToken: (token) => {
                    streamFilter.push(token);
                },
            });
            await streamFilter.flush();
            sarvamSuccess = true;
        }
        catch (err) {
            console.warn('[VoiceRoutes/Stream] Sarvam streaming notice:', err?.message || err);
        }
    }
    // If request was aborted by client (e.g. user interrupted or new note arrived), STOP immediately!
    if (abortController.signal.aborted) {
        console.log('[VoiceRoutes/Stream] Stream aborted by client. Terminating cleanly.');
        res.end();
        return;
    }
    // 6. SECONDARY FALLBACK: Google Gemini 3.5 Flash-Lite (TTS still routes via Bulbul Shubh!)
    if (!sarvamSuccess && !abortController.signal.aborted) {
        if (index_js_2.config.gemini.apiKey) {
            try {
                const ai = getGeminiClient();
                const geminiStream = await ai.models.generateContentStream({
                    model: index_js_2.config.gemini.model || 'gemini-3.5-flash-lite',
                    contents: [
                        ...cleanHistory.map((h) => ({
                            role: h.role === 'assistant' ? 'model' : 'user',
                            parts: [{ text: h.content }],
                        })),
                        {
                            role: 'user',
                            parts: [{ text: message }],
                        },
                    ],
                    config: {
                        systemInstruction: systemPrompt,
                        maxOutputTokens: coachAction?.customStyleRule
                            ? 200
                            : workoutForCard || mealForCard || convLog.mealClarification || generatedMealChart
                                ? 120
                                : isWeeklySummary
                                    ? 280
                                    : 220,
                    },
                });
                for await (const chunk of geminiStream) {
                    if (abortController.signal.aborted)
                        break;
                    const textChunk = chunk.text || '';
                    if (textChunk) {
                        await streamFilter.push(textChunk);
                    }
                }
                await streamFilter.flush();
                sarvamSuccess = true;
            }
            catch (geminiErr) {
                console.warn('[VoiceRoutes/Stream] Gemini fallback notice:', geminiErr?.message || geminiErr);
            }
        }
    }
    if (abortController.signal.aborted) {
        console.log('[VoiceRoutes/Stream] Stream aborted before completion. Ending.');
        res.end();
        return;
    }
    // 7. If generation completely failed (both Sarvam and Gemini unavailable)
    // Per instruction: No default fallback messages. Report error clearly & do NOT charge quota.
    if (!fullGeneratedText.trim()) {
        if (streamChatReservedDateIst && effectiveUserId) {
            await subscriptionService_js_1.SubscriptionService.refundCoachChat(effectiveUserId, streamChatReservedDateIst).catch(() => { });
        }
        console.error('[VoiceRoutes/Stream] AI generation failed completely.');
        const errorMsg = 'Error: Coach Mack could not generate a response. Please try again.';
        sendEvent('text_delta', { delta: errorMsg });
        sendEvent('text_complete', {
            fullText: errorMsg,
            suggestions: ['Try asking again', 'Check connection'],
        });
        sendEvent('error', { error: 'AI generation failed' });
        sendEvent('response_complete', { durationMs: Date.now() - startTime });
        res.end();
        return;
    }
    // 8. Finalize text, persist coach reply to DB immediately, and flush sentence audio buffer
    const suggestions = [];
    const finalCoachText = fullGeneratedText.trim();
    const generatedWorkoutRoutinePatch = await generatedWorkoutSyncPromise;
    const effectiveRoutinePatch = coachAction?.routinePatch || generatedWorkoutRoutinePatch || undefined;
    const effectiveRoutineSyncNeeded = Boolean(coachAction?.routineSyncNeeded || generatedWorkoutRoutinePatch);
    const streamActionLink = coachAction?.actionLink ||
        (workoutForCard
            ? {
                type: 'open_workout',
                label: 'Start Guided Workout',
                workoutId: workoutForCard.id,
            }
            : undefined);
    const saveCoachPromise = effectiveUserId && finalCoachText
        ? saveVoiceOrChatTurn({
            speaker: 'coach',
            text: finalCoachText,
            messageId: coachMessageId,
            provider: sarvamSuccess ? 'sarvam' : 'gemini',
            metadata: {
                ...(workoutForCard ? { workoutActivity: workoutForCard } : {}),
                ...(streamActionLink ? { actionLink: streamActionLink } : {}),
                ...(generatedMealChart ? { mealChart: generatedMealChart } : {}),
                ...(mealForCard ? { mealRecommendation: mealForCard } : {}),
                ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
                ...(coachAction?.waterPrompt ? { waterPrompt: coachAction.waterPrompt } : {}),
                ...(coachAction?.profileUpdatePrompt ? { profileUpdatePrompt: coachAction.profileUpdatePrompt } : {}),
                ...(coachAction?.loggedWater ? { loggedWater: coachAction.loggedWater } : {}),
                ...(coachAction?.loggedWeight ? { loggedWeight: coachAction.loggedWeight } : {}),
                ...(coachAction?.loggedWorkout ? { loggedWorkout: coachAction.loggedWorkout } : {}),
                ...(coachAction?.removedMeal ? { removedMeal: coachAction.removedMeal } : {}),
                ...(effectiveRoutineSyncNeeded ? { routineSyncNeeded: true } : {}),
                suggestions,
            },
        }).catch((err) => {
            console.warn('[VoiceRoutes/Stream] Non-fatal coach turn save warning:', err?.message);
        })
        : Promise.resolve();
    sendEvent('text_complete', {
        fullText: finalCoachText,
        suggestions,
        workoutActivity: workoutForCard,
        ...(streamActionLink ? { actionLink: streamActionLink } : {}),
        ...(generatedMealChart ? { mealChart: generatedMealChart } : {}),
        ...(mealForCard ? { mealRecommendation: mealForCard } : {}),
        ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
        ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
        ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
        ...(coachAction?.waterPrompt ? { waterPrompt: coachAction.waterPrompt } : {}),
        ...(coachAction?.profileUpdatePrompt ? { profileUpdatePrompt: coachAction.profileUpdatePrompt } : {}),
        ...(coachAction?.loggedWater ? { loggedWater: coachAction.loggedWater } : {}),
        ...(coachAction?.loggedWeight ? { loggedWeight: coachAction.loggedWeight } : {}),
        ...(coachAction?.loggedWorkout ? { loggedWorkout: coachAction.loggedWorkout } : {}),
        ...(coachAction?.removedMeal ? { removedMeal: coachAction.removedMeal } : {}),
        ...(effectiveRoutineSyncNeeded ? { routineSyncNeeded: true } : {}),
        ...(effectiveRoutinePatch ? { routinePatch: effectiveRoutinePatch } : {}),
    });
    await ttsBuffer.flush();
    void Promise.all([saveUserMsgPromise, saveCoachPromise]);
    sendEvent('audio_complete', { totalChunks: totalAudioChunks });
    const streamLatency = {
        route: '/chat/stream',
        safetyValidatedMs: safetyCheckedAt - startTime,
        contextReadyMs: contextReadyAt - startTime,
        llmFirstTokenMs: llmFirstTokenAt ? llmFirstTokenAt - startTime : null,
        ttsFirstChunkMs: ttsFirstChunkAt ? ttsFirstChunkAt - startTime : null,
        totalMs: Date.now() - startTime,
        ...(firstTtsDetails || {}),
    };
    console.log('[VoiceRoutes/Latency]', JSON.stringify(streamLatency));
    sendEvent('response_complete', {
        durationMs: streamLatency.totalMs,
        metrics: streamLatency,
    });
    res.end();
});
// 14. Health Coach Chat Turn (Synchronous JSON Fallback)
exports.voiceRouter.post('/chat', async (req, res) => {
    try {
        res.setHeader('X-Prompt-Version', version_js_1.PROMPT_VERSION);
        const { message, userId, userName: incomingUserName, activityContext, lastCoachReply = '', sessionId, history, client_state, userMessageId, coachMessageId, callId, mood } = req.body;
        if (!message || typeof message !== 'string') {
            res.status(400).json({ error: 'message is required' });
            return;
        }
        const resolvedAuthUserId = await chatPersistenceService_js_1.ChatPersistenceService.resolveUserId(req, userId);
        const canonicalUserId = resolvedAuthUserId || userId || '';
        const effectiveVoiceCallId = req.body.callId || (typeof sessionId === 'string' && sessionId.startsWith('call_') ? sessionId : undefined);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const isLegacySyntheticInMem = Boolean(canonicalUserId) &&
            ((!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_2.config.privacy.syntheticDataMode && canonicalUserId.startsWith('usr_')) ||
                (!pool && index_js_2.config.privacy.syntheticDataMode));
        let chatOnboardingResolution = null;
        let isOnboardingTextFallback = false;
        if (!effectiveVoiceCallId && canonicalUserId) {
            if (!isLegacySyntheticInMem) {
                const [modeRes, usageSnap] = await Promise.all([
                    sessionService_js_1.OnboardingSessionService.resolveCallMode(canonicalUserId).catch(() => null),
                    subscriptionService_js_1.SubscriptionService.getUsageSnapshot(canonicalUserId).catch(() => null),
                ]);
                chatOnboardingResolution = modeRes;
                if (modeRes &&
                    (modeRes.mode === 'onboarding_new' || modeRes.mode === 'onboarding_resume') &&
                    ((usageSnap && usageSnap.calls.onboardingRemainingSeconds <= 0) ||
                        modeRes.session?.active_call_id?.startsWith('onb_text_'))) {
                    isOnboardingTextFallback = true;
                }
            }
            const chatQuota = await subscriptionService_js_1.SubscriptionService.reserveCoachChat(canonicalUserId, {
                isOnboardingTextFallback,
            });
            if (!chatQuota.allowed) {
                res.status(402).json({
                    error: chatQuota.message || 'Daily Coach Mack chat limit reached.',
                    code: 'LIMIT_REACHED',
                    limitType: chatQuota.limitType,
                    resetsAt: chatQuota.resetsAt,
                    currentPlan: chatQuota.snapshot.planTier,
                    snapshot: chatQuota.snapshot,
                });
                return;
            }
        }
        const persistChatOrCall = async (opts) => {
            if (!canonicalUserId || !opts.text?.trim())
                return;
            if (effectiveVoiceCallId) {
                await callService_js_1.CallService.recordTurn({
                    callId: effectiveVoiceCallId,
                    userId: canonicalUserId,
                    role: opts.speaker === 'coach' ? 'agent' : 'user',
                    text: opts.text,
                });
                return;
            }
            await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                userId: canonicalUserId,
                speaker: opts.speaker,
                text: opts.text,
                messageId: opts.messageId,
                sessionId,
                provider: opts.provider,
                metadata: opts.metadata,
            });
        };
        if (canonicalUserId) {
            await persistChatOrCall({
                speaker: 'user',
                text: message,
                messageId: userMessageId,
            });
        }
        if (isOnboardingTextFallback && canonicalUserId && chatOnboardingResolution) {
            const textOnbCallId = `onb_text_${canonicalUserId}`;
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(canonicalUserId, textOnbCallId);
            const textOnbResult = await (0, onboardingCoach_js_1.runOnboardingVoiceTurn)({
                userId: canonicalUserId,
                callId: textOnbCallId,
                mode: chatOnboardingResolution.mode,
                userTranscript: message,
                signupProfile: chatOnboardingResolution.signupProfile,
                limitDecision: {
                    allowed: true,
                    wrap_up: false,
                    end: false,
                    elapsedSeconds: 0,
                    softLimitSeconds: 99999,
                    hardLimitSeconds: 99999,
                    isFirstCall: true,
                    isCrisis: false,
                },
                turnId: userMessageId,
            });
            if (textOnbResult.coachReply) {
                await persistChatOrCall({
                    speaker: 'coach',
                    text: textOnbResult.coachReply,
                    messageId: coachMessageId,
                    provider: 'onboarding_text',
                }).catch(() => { });
            }
            const onbProgress = {
                answeredCount: textOnbResult.state.answeredCount,
                totalQuestions: textOnbResult.state.totalQuestions,
                remainingCount: textOnbResult.completed
                    ? 0
                    : Math.max(0, textOnbResult.state.totalQuestions - textOnbResult.state.answeredCount),
                completed: textOnbResult.completed,
            };
            res.json({
                text: textOnbResult.coachReply,
                suggestions: [],
                completed: textOnbResult.completed,
                mode: chatOnboardingResolution.mode,
                onboardingProgress: onbProgress,
            });
            return;
        }
        if (canonicalUserId && client_state) {
            const localDate = client_state.local_date || new Date().toISOString().slice(0, 10);
            await bulkSyncService_js_1.BulkSyncService.upsertClientState(canonicalUserId, localDate, client_state).catch((err) => {
                console.warn('[VoiceRoutes/Chat] client_state upsert warning:', err?.message);
            });
        }
        let dbName = '';
        if (pool && canonicalUserId) {
            try {
                const pRes = await pool.query('SELECT name FROM profiles WHERE id = $1 LIMIT 1;', [canonicalUserId]);
                if (pRes.rows[0]?.name)
                    dbName = pRes.rows[0].name.split(' ')[0];
            }
            catch { }
        }
        const user = canonicalUserId ? index_js_1.db.getUser(canonicalUserId) : null;
        const resolvedUserName = incomingUserName?.trim() || dbName || (user?.name ? user.name.split(' ')[0] : '');
        const userName = resolvedUserName && resolvedUserName !== 'Friend' ? resolvedUserName : '';
        if (canonicalUserId && effectiveVoiceCallId) {
            const isLegacySyntheticInMem = (!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_2.config.privacy.syntheticDataMode && canonicalUserId.startsWith('usr_')) ||
                (!pool && index_js_2.config.privacy.syntheticDataMode);
            if (!isLegacySyntheticInMem) {
                const modeResolution = await sessionService_js_1.OnboardingSessionService.resolveCallMode(canonicalUserId);
                if (modeResolution.mode === 'signup_incomplete') {
                    res.status(428).json({ text: '', end: true, signupIncomplete: true });
                    return;
                }
                if (modeResolution.mode === 'onboarding_new' || modeResolution.mode === 'onboarding_resume') {
                    if (!modeResolution.session?.active_call_id) {
                        await sessionService_js_1.OnboardingSessionService.startOrResumeSession(canonicalUserId, effectiveVoiceCallId);
                    }
                    const completedCallsCount = await callService_js_1.CallService.getCompletedCallsCount(canonicalUserId);
                    const limitDecision = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
                        callStartedAt: new Date(),
                        completedCallsCount,
                        callMode: modeResolution.mode,
                    });
                    const onbResult = await (0, onboardingCoach_js_1.runOnboardingVoiceTurn)({
                        userId: canonicalUserId,
                        callId: effectiveVoiceCallId,
                        mode: modeResolution.mode,
                        userTranscript: message,
                        signupProfile: modeResolution.signupProfile,
                        limitDecision,
                        turnId: userMessageId,
                    });
                    if (onbResult.staleCall) {
                        res.status(409).json({ text: '', staleCall: true, end: true });
                        return;
                    }
                    if (onbResult.coachReply) {
                        await callService_js_1.CallService.recordTurn({
                            callId: effectiveVoiceCallId,
                            userId: canonicalUserId,
                            role: 'agent',
                            text: onbResult.coachReply,
                        });
                    }
                    let audioBase64Onb;
                    if (sarvamService_js_1.SarvamService.isConfigured() && onbResult.coachReply) {
                        audioBase64Onb = await sarvamService_js_1.SarvamService.synthesizeSpeech(onbResult.coachReply, 'shubh');
                    }
                    res.json({
                        text: onbResult.coachReply,
                        suggestions: [],
                        audioBase64: audioBase64Onb,
                        audioMime: 'audio/wav',
                        provider: 'sarvam',
                        mode: modeResolution.mode,
                        end: onbResult.end,
                        completed: onbResult.completed,
                        onboardingProgress: {
                            answeredCount: onbResult.state.answeredCount,
                            totalQuestions: onbResult.state.totalQuestions,
                            remainingCount: onbResult.completed
                                ? 0
                                : Math.max(0, onbResult.state.totalQuestions - onbResult.state.answeredCount),
                            completed: onbResult.completed,
                        },
                    });
                    return;
                }
            }
        }
        const lower = message.toLowerCase();
        // Critical Red Flag check
        if (lower.includes('chest pain') || lower.includes('chhati') || lower.includes('shortness of breath')) {
            const safetyReply = userName
                ? `Dhyan se sunein ${userName}: Chest discomfort ya saans lene mein takleef serious signs hain. Turant kisi emergency medical center se contact karein aur sabhi exercises band kar dein.`
                : `Dhyan se sunein: Chest discomfort ya saans lene mein takleef serious signs hain. Turant kisi emergency medical center se contact karein aur sabhi exercises band kar dein.`;
            if (canonicalUserId) {
                await persistChatOrCall({
                    speaker: 'coach',
                    text: safetyReply,
                    messageId: coachMessageId,
                    provider: 'safety_guard',
                });
            }
            res.json({
                text: safetyReply,
                suggestions: ['Contact emergency care', 'Consult a doctor', 'Rest immediately'],
                provider: 'safety_guard',
            });
            return;
        }
        // Context retrieval and confirmation-gated memory operations (Part 3)
        const activeUserId = canonicalUserId || sessionId || 'default';
        const sessionKey = sessionId || activeUserId || 'default';
        const healthContext = await healthMemoryEngine_js_1.HealthMemoryEngine.getRelevantContext(activeUserId, message, activityContext);
        await pendingOpsManager_js_1.PendingOpsManager.incrementTurn(activeUserId, sessionKey);
        const existingOp = await pendingOpsManager_js_1.PendingOpsManager.getPendingOp(activeUserId, sessionKey);
        let memoryDirective = '';
        if (existingOp) {
            const conf = pendingOpsManager_js_1.PendingOpsManager.classifyConfirmation(message, existingOp.type);
            if (conf === 'yes') {
                await pendingOpsManager_js_1.PendingOpsManager.applyOp(existingOp);
                await pendingOpsManager_js_1.PendingOpsManager.discardPendingOp(activeUserId, sessionKey);
                if (existingOp.type === 'resolve_issue') {
                    memoryDirective = `\n[ACTION COMPLETED]: User confirmed ${existingOp.payload.title} is completely resolved. It has been permanently purged from records. Celebrate recovery warmly in 1 short sentence, and DO NOT mention this pain or issue ever again.`;
                }
                else if (existingOp.type === 'add_issue') {
                    memoryDirective = `\n[ACTION COMPLETED]: User confirmed tracking for ${existingOp.payload.title}. It has been saved. Acknowledge supportively.`;
                }
            }
            else if (conf === 'ambiguous') {
                const attempts = (existingOp.ambiguousAttempts || 0) + 1;
                if (attempts <= 1) {
                    existingOp.ambiguousAttempts = attempts;
                    await pendingOpsManager_js_1.PendingOpsManager.setPendingOp(existingOp, sessionKey);
                    memoryDirective = `\n[AMBIGUOUS CONFIRMATION]: User answer was ambiguous. Re-ask ONCE in plain words: "हटा दूँ? हाँ या ना" (or "Should I remove it? Yes or No"). Do not modify records yet.`;
                }
                else {
                    await pendingOpsManager_js_1.PendingOpsManager.discardPendingOp(activeUserId, sessionKey);
                    memoryDirective = `\n[CONFIRMATION EXPIRED]: Ambiguous limit reached. Do not modify records.`;
                }
            }
            else if (conf === 'no') {
                await pendingOpsManager_js_1.PendingOpsManager.discardPendingOp(activeUserId, sessionKey);
                memoryDirective = `\n[ACTION CANCELLED]: User stated the issue is not yet resolved. Continue caring for it gently without purging.`;
            }
        }
        else {
            const openIssuesList = healthContext.activeIssues.map((i) => ({ id: i.id, title: i.title, category: i.category }));
            const turnNum = pendingOpsManager_js_1.PendingOpsManager.getTurn(activeUserId);
            const candidateOp = pendingOpsManager_js_1.PendingOpsManager.detectCandidate(message, openIssuesList, turnNum, activeUserId, sessionKey);
            if (candidateOp) {
                await pendingOpsManager_js_1.PendingOpsManager.setPendingOp(candidateOp, sessionKey);
                memoryDirective = `\n[CONFIRMATION REQUIRED]: ${candidateOp.confirmationQuestion} Ask this exact confirmation in your reply in 1 short sentence before modifying any records.`;
            }
        }
        const cleanHistory = history && Array.isArray(history) && history.length > 0
            ? openerBudget_js_1.OpenerBudget.sanitizeHistory(history.slice(-10), userName)
                .map((h) => ({
                role: h.role === 'coach' ? 'assistant' : h.role,
                content: (h.content || h.text || '').trim(),
            }))
                .filter((h) => h.content.length > 0)
            : [];
        let chatCoachAction = null;
        if (canonicalUserId) {
            try {
                chatCoachAction = await coachActionService_js_1.CoachActionService.tryHandleChatMessage({
                    userId: canonicalUserId,
                    message,
                    cleanHistory,
                    activityContext,
                });
            }
            catch (caErr) {
                console.warn('[VoiceRoutes/Chat] CoachActionService notice:', caErr?.message);
            }
        }
        // Check if user requested a workout plan / exercise recommendation
        // (Skip if the user is asking for a meal / diet / skincare nutrition chart)
        const isMealChartReq = !chatCoachAction && (0, mealChartService_js_1.isMealChartRequest)(message, cleanHistory);
        let generatedWorkout = chatCoachAction?.workoutActivity || null;
        if (canonicalUserId && !chatCoachAction && !isMealChartReq && (0, workoutPlanService_js_1.isWorkoutCreationRequest)(message)) {
            try {
                generatedWorkout = await workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                    userId: canonicalUserId,
                    userMessage: message,
                    conversationHistory: cleanHistory,
                    mood: typeof mood === 'string' ? mood : activityContext?.mood,
                    source: 'ai_coach',
                });
            }
            catch (wErr) {
                console.warn('[VoiceRoutes/Chat] Workout generation warning:', wErr?.message);
            }
        }
        const { workoutForCard, workoutDirective, customStyleRule } = buildWorkoutPromptMeta(generatedWorkout, message);
        const chatWorkoutSyncPromise = !chatCoachAction && generatedWorkout?.exercises?.length && canonicalUserId
            ? syncWorkoutToTodayRoutinePatch(canonicalUserId, generatedWorkout, message, typeof activityContext?.timezone === 'string' ? activityContext.timezone : undefined)
            : Promise.resolve(null);
        let generatedMealChart;
        if (!chatCoachAction && !workoutForCard && isMealChartReq) {
            try {
                generatedMealChart = await mealChartService_js_1.MealChartService.generateMealChart({
                    userMessage: message,
                    conversationHistory: cleanHistory,
                    dietType: healthContext.contextPack?.profile?.diet_type || undefined,
                    goal: user?.knownConditions?.length ? user.knownConditions.join(', ') : undefined,
                });
            }
            catch (mcErr) {
                console.warn('[VoiceRoutes/Chat] Meal chart generation warning:', mcErr?.message);
            }
        }
        let generatedMealRec = chatCoachAction?.mealRecommendation || null;
        if (canonicalUserId && !chatCoachAction && !generatedWorkout && !generatedMealChart && (0, mealRecommendationService_js_1.isMealSuggestionRequest)(message)) {
            try {
                generatedMealRec = await mealRecommendationService_js_1.MealRecommendationService.generateMealRecommendation({
                    userId: canonicalUserId,
                    userMessage: message,
                    conversationHistory: cleanHistory,
                });
            }
            catch (mErr) {
                console.warn('[VoiceRoutes/Chat] Meal recommendation generation warning:', mErr?.message);
            }
        }
        const { mealForCard, mealDirective, mealStyleRule } = buildMealPromptMeta(generatedMealRec);
        let convLog = {
            promptDirective: '',
        };
        if (canonicalUserId && !chatCoachAction && !generatedWorkout && !generatedMealChart && !generatedMealRec) {
            try {
                convLog = await conversationalLoggingService_js_1.ConversationalLoggingService.processConversationalTurn({
                    userId: canonicalUserId,
                    message,
                    channel: callId ? 'call' : 'chat',
                    recentHistory: cleanHistory,
                });
            }
            catch (cErr) {
                console.warn('[VoiceRoutes/Chat] Conversational food/sleep logging warning:', cErr?.message);
            }
        }
        const activeFacts = user ? healthMemoryStore_js_1.healthMemoryStore.getActiveProfileFacts(user.id) : [];
        const fallbackMemorySnippet = (!healthContext.contextPack
            ? healthContext.promptSnippet || activeFacts.map((f) => `${f.key}: ${f.value}`).join('; ')
            : '') || '';
        const isChartReq = !chatCoachAction &&
            !generatedMealChart &&
            !generatedMealRec &&
            /\b(7\s*day|7-day|weekly|week\s*ka|next\s*\d+\s*days|agle\s*\d+\s*din|chart|table)\b/i.test(lower) &&
            /\b(meal|diet|food|khana|sabji|sabzi|skincare|skin|weight|nutrition|breakfast|lunch|dinner|eat|chart|plan)\b/i.test(lower);
        const mealChartDirective = generatedMealChart
            ? `[MEAL CHART CARD INSTRUCTION]: A structured 7-day meal chart card ("${generatedMealChart.title}") is already attached below your message. Reply with ONLY a warm, concise 1-2 sentence intro letting the user know their 7-day chart is ready below. Do NOT list all 7 days in text.`
            : '';
        const chartDirective = isChartReq
            ? `[CHART REQUEST INSTRUCTION]: User wants a NEW forward-looking meal/diet chart. NEVER say you lack past logs. Put each day on its own line strictly as "Monday: ...", "Tuesday: ...", ..., "Sunday: ...". Do NOT write a single paragraph.`
            : '';
        const extraDirective = [
            memoryDirective,
            chatCoachAction?.promptDirective,
            workoutDirective,
            mealChartDirective,
            mealDirective,
            convLog.promptDirective,
            chartDirective,
        ]
            .filter(Boolean)
            .join('\n') || undefined;
        const exerciseCatalog = (0, curated3dIds_js_1.getAllowed3DExerciseCatalogPromptSnippet)(message);
        const uiCardMode = chatCoachAction?.customStyleRule
            ? undefined
            : workoutForCard
                ? 'workout'
                : mealForCard
                    ? 'meal_recommendation'
                    : convLog.mealClarification
                        ? 'meal_clarification'
                        : undefined;
        const effectiveStyleRule = chatCoachAction?.customStyleRule ||
            customStyleRule ||
            mealStyleRule ||
            (generatedMealChart ? 'Write ONLY 1-2 warm intro sentences; the 7-day meal chart card renders below.' : undefined) ||
            convLog.customStyleRule ||
            undefined;
        const isWeeklySummary = (0, promptFragments_js_1.isWeeklySummaryRequest)(message);
        const activitySnippet = activityContext
            ? `Today steps: ${activityContext.todaySteps || 0} / ${activityContext.stepGoal || 10000}, active calories: ${activityContext.caloriesBurned || 0} kcal`
            : '';
        const state = openerBudget_js_1.OpenerBudget.getState(sessionKey);
        const openerAllowed = openerBudget_js_1.OpenerBudget.isOpenerAllowed(sessionKey);
        const recentOpeners = state.lastOpenerUsed ? `"${state.lastOpenerUsed}"` : 'none';
        // PRIMARY: Generate conversational reply and neural voice directly via Sarvam AI
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            const sarvamResult = await sarvamService_js_1.SarvamService.generateChatReply({
                message,
                userName,
                conditions: user?.knownConditions || [],
                memorySnippet: fallbackMemorySnippet,
                activitySnippet,
                synthesizeVoice: true,
                sessionId: sessionKey,
                history: cleanHistory,
                hasWorkoutCard: Boolean(workoutForCard || generatedMealChart || mealForCard || convLog.mealClarification),
                contextPack: healthContext.contextPack,
                pastSessionNotes: healthContext.pastSessionNotes,
                openLoops: healthContext.openLoops,
                exerciseCatalog,
                uiCardMode,
                customStyleRule: effectiveStyleRule,
                extraDirective,
                channel: callId ? 'voice' : 'chat',
            });
            if (sarvamResult) {
                const finalSuggestions = [];
                const generatedChatWorkoutPatch = await chatWorkoutSyncPromise;
                const effectiveChatRoutinePatch = chatCoachAction?.routinePatch || generatedChatWorkoutPatch || undefined;
                const effectiveChatRoutineSyncNeeded = Boolean(chatCoachAction?.routineSyncNeeded || generatedChatWorkoutPatch);
                const chatActionLink = chatCoachAction?.actionLink ||
                    (workoutForCard
                        ? {
                            type: 'open_workout',
                            label: 'Start Guided Workout',
                            workoutId: workoutForCard.id,
                        }
                        : undefined);
                if (canonicalUserId && sarvamResult.text) {
                    await persistChatOrCall({
                        speaker: 'coach',
                        text: sarvamResult.text,
                        messageId: coachMessageId,
                        provider: 'sarvam',
                        metadata: {
                            ...(workoutForCard ? { workoutActivity: workoutForCard } : {}),
                            ...(chatActionLink ? { actionLink: chatActionLink } : {}),
                            ...(generatedMealChart ? { mealChart: generatedMealChart } : {}),
                            ...(mealForCard ? { mealRecommendation: mealForCard } : {}),
                            ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                            ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                            ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
                            ...(chatCoachAction?.waterPrompt ? { waterPrompt: chatCoachAction.waterPrompt } : {}),
                            ...(chatCoachAction?.profileUpdatePrompt ? { profileUpdatePrompt: chatCoachAction.profileUpdatePrompt } : {}),
                            ...(chatCoachAction?.loggedWater ? { loggedWater: chatCoachAction.loggedWater } : {}),
                            ...(chatCoachAction?.loggedWeight ? { loggedWeight: chatCoachAction.loggedWeight } : {}),
                            ...(chatCoachAction?.loggedWorkout ? { loggedWorkout: chatCoachAction.loggedWorkout } : {}),
                            ...(chatCoachAction?.removedMeal ? { removedMeal: chatCoachAction.removedMeal } : {}),
                            ...(effectiveChatRoutineSyncNeeded ? { routineSyncNeeded: true } : {}),
                            suggestions: finalSuggestions,
                        },
                    });
                }
                res.json({
                    text: sarvamResult.text,
                    suggestions: finalSuggestions,
                    audioBase64: sarvamResult.audioBase64,
                    audioMime: 'audio/wav',
                    provider: 'sarvam',
                    workoutActivity: workoutForCard,
                    ...(chatActionLink ? { actionLink: chatActionLink } : {}),
                    ...(generatedMealChart ? { mealChart: generatedMealChart } : {}),
                    ...(mealForCard ? { mealRecommendation: mealForCard } : {}),
                    ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                    ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                    ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
                    ...(chatCoachAction?.waterPrompt ? { waterPrompt: chatCoachAction.waterPrompt } : {}),
                    ...(chatCoachAction?.profileUpdatePrompt ? { profileUpdatePrompt: chatCoachAction.profileUpdatePrompt } : {}),
                    ...(chatCoachAction?.loggedWater ? { loggedWater: chatCoachAction.loggedWater } : {}),
                    ...(chatCoachAction?.loggedWeight ? { loggedWeight: chatCoachAction.loggedWeight } : {}),
                    ...(chatCoachAction?.loggedWorkout ? { loggedWorkout: chatCoachAction.loggedWorkout } : {}),
                    ...(chatCoachAction?.removedMeal ? { removedMeal: chatCoachAction.removedMeal } : {}),
                    ...(effectiveChatRoutineSyncNeeded ? { routineSyncNeeded: true } : {}),
                    ...(effectiveChatRoutinePatch ? { routinePatch: effectiveChatRoutinePatch } : {}),
                });
                return;
            }
        }
        // SECONDARY FALLBACK: Google Gemini
        let replyText = '';
        let suggestions = [];
        if (index_js_2.config.gemini.apiKey) {
            const packInput = buildVoiceRouteCoachInput({
                healthContext,
                userName,
                conditions: user?.knownConditions || [],
                activityContext,
                cleanHistory,
                exerciseCatalog,
            });
            const systemPrompt = promptFragments_js_1.PromptFragmentsBuilder.buildSharedPrompt(packInput, {
                channel: callId ? 'voice' : 'chat',
                lang: packInput.profile.language || 'hinglish',
                userMessage: message,
                openerAllowed,
                recentOpener: recentOpeners,
                hasWorkoutCard: Boolean(workoutForCard || generatedMealChart || mealForCard),
                uiCardMode,
                customStyleRule: effectiveStyleRule,
                extraDirective,
                exerciseCatalog,
                jsonResponseFormat: true,
            });
            const modelsToTry = [
                index_js_2.config.gemini.model || 'gemini-3.5-flash-lite',
                'gemini-3.8-flash',
                'gemini-3.1-flash-lite',
                'gemini-flash-latest',
            ];
            for (const m of modelsToTry) {
                try {
                    const ai = getGeminiClient();
                    const response = await ai.models.generateContent({
                        model: m,
                        contents: [
                            ...cleanHistory.map((h) => ({
                                role: h.role === 'assistant' ? 'model' : 'user',
                                parts: [{ text: h.content }],
                            })),
                            {
                                role: 'user',
                                parts: [{ text: message }],
                            },
                        ],
                        config: {
                            systemInstruction: systemPrompt,
                            responseMimeType: 'application/json',
                            maxOutputTokens: 400,
                        },
                    });
                    const rawText = response.text?.trim();
                    if (rawText) {
                        const parsed = JSON.parse(rawText);
                        if (parsed.text) {
                            const processed = openerBudget_js_1.OpenerBudget.processReply({
                                sessionId: sessionKey,
                                text: promptFragments_js_1.SentenceLimiter.limitSentences(parsed.text, isWeeklySummary ? promptFragments_js_1.MAX_SUMMARY_SENTENCES : promptFragments_js_1.MAX_COACH_SENTENCES),
                                userName,
                                path: '/chat',
                                lang: 'hi',
                            });
                            replyText = processed.cleanedText;
                            suggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
                            break;
                        }
                    }
                }
                catch (err) {
                    console.warn(`[VoiceRoutes] Gemini model ${m} notice:`, err?.message || err);
                }
            }
        }
        // If all AI APIs failed, report error — no canned fallback strings
        if (!replyText) {
            const uid = req.body?.userId;
            const resolvedUid = await chatPersistenceService_js_1.ChatPersistenceService.resolveUserId(req, uid).catch(() => null);
            const effUid = resolvedUid || uid || '';
            if (effUid && !req.body?.callId) {
                await subscriptionService_js_1.SubscriptionService.refundCoachChat(effUid).catch(() => { });
            }
            res.status(500).json({
                error: 'AI generation failed. Please try again.',
                text: 'Error: Coach Mack could not generate a response. Please try again.',
                suggestions: ['Try asking again', 'Check connection'],
            });
            return;
        }
        if (suggestions.length === 0) {
            suggestions = ['Check my active plan', 'How is my hydration today?', 'Adjust my workout intensity'];
        }
        // Always attempt Bulbul TTS synthesis for single voice consistency
        let audioBase64;
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            audioBase64 = await sarvamService_js_1.SarvamService.synthesizeSpeech(replyText);
        }
        const finalReply = replyText.trim();
        const finalSuggestions = [];
        const generatedGeminiWorkoutPatch = await chatWorkoutSyncPromise;
        const effectiveGeminiRoutinePatch = chatCoachAction?.routinePatch || generatedGeminiWorkoutPatch || undefined;
        const effectiveGeminiRoutineSyncNeeded = Boolean(chatCoachAction?.routineSyncNeeded || generatedGeminiWorkoutPatch);
        const chatActionLink2 = chatCoachAction?.actionLink ||
            (workoutForCard
                ? {
                    type: 'open_workout',
                    label: 'Start Guided Workout',
                    workoutId: workoutForCard.id,
                }
                : undefined);
        if (canonicalUserId && finalReply) {
            await persistChatOrCall({
                speaker: 'coach',
                text: finalReply,
                messageId: coachMessageId,
                provider: 'gemini',
                metadata: {
                    ...(workoutForCard ? { workoutActivity: workoutForCard } : {}),
                    ...(chatActionLink2 ? { actionLink: chatActionLink2 } : {}),
                    ...(generatedMealChart ? { mealChart: generatedMealChart } : {}),
                    ...(mealForCard ? { mealRecommendation: mealForCard } : {}),
                    ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                    ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                    ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
                    ...(chatCoachAction?.waterPrompt ? { waterPrompt: chatCoachAction.waterPrompt } : {}),
                    ...(chatCoachAction?.profileUpdatePrompt ? { profileUpdatePrompt: chatCoachAction.profileUpdatePrompt } : {}),
                    ...(chatCoachAction?.loggedWater ? { loggedWater: chatCoachAction.loggedWater } : {}),
                    ...(chatCoachAction?.loggedWeight ? { loggedWeight: chatCoachAction.loggedWeight } : {}),
                    ...(chatCoachAction?.loggedWorkout ? { loggedWorkout: chatCoachAction.loggedWorkout } : {}),
                    ...(chatCoachAction?.removedMeal ? { removedMeal: chatCoachAction.removedMeal } : {}),
                    ...(effectiveGeminiRoutineSyncNeeded ? { routineSyncNeeded: true } : {}),
                    suggestions: finalSuggestions,
                },
            });
        }
        res.json({
            text: finalReply,
            provider: 'gemini',
            suggestions: finalSuggestions,
            audioBase64,
            audioMime: 'audio/wav',
            workoutActivity: workoutForCard,
            ...(chatActionLink2 ? { actionLink: chatActionLink2 } : {}),
            ...(generatedMealChart ? { mealChart: generatedMealChart } : {}),
            ...(mealForCard ? { mealRecommendation: mealForCard } : {}),
            ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
            ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
            ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
            ...(chatCoachAction?.waterPrompt ? { waterPrompt: chatCoachAction.waterPrompt } : {}),
            ...(chatCoachAction?.profileUpdatePrompt ? { profileUpdatePrompt: chatCoachAction.profileUpdatePrompt } : {}),
            ...(chatCoachAction?.loggedWater ? { loggedWater: chatCoachAction.loggedWater } : {}),
            ...(chatCoachAction?.loggedWeight ? { loggedWeight: chatCoachAction.loggedWeight } : {}),
            ...(chatCoachAction?.loggedWorkout ? { loggedWorkout: chatCoachAction.loggedWorkout } : {}),
            ...(chatCoachAction?.removedMeal ? { removedMeal: chatCoachAction.removedMeal } : {}),
            ...(effectiveGeminiRoutineSyncNeeded ? { routineSyncNeeded: true } : {}),
            ...(effectiveGeminiRoutinePatch ? { routinePatch: effectiveGeminiRoutinePatch } : {}),
        });
    }
    catch (err) {
        const uid = req.body?.userId;
        if (uid && !req.body?.callId) {
            const resolvedUid = await chatPersistenceService_js_1.ChatPersistenceService.resolveUserId(req, uid).catch(() => null);
            const effUid = resolvedUid || uid || '';
            if (effUid) {
                await subscriptionService_js_1.SubscriptionService.refundCoachChat(effUid).catch(() => { });
            }
        }
        console.error('❌  [CHAT PROCESSING ERROR]:', err.message);
        res.status(500).json({ error: err.message || 'Error processing chat' });
    }
});
function isSelfEcho(userText, coachText) {
    if (!userText || !coachText)
        return false;
    const cleanUser = userText
        .toLowerCase()
        .replace(/[^\w\s\u0900-\u097F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const cleanCoach = coachText
        .toLowerCase()
        .replace(/[^\w\s\u0900-\u097F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleanUser || !cleanCoach)
        return false;
    if (cleanUser.includes('(speaker echo') || cleanUser.includes('speaker feedback')) {
        return true;
    }
    const coachIdentityPhrases = [
        'main mack bol raha hoon',
        'main mack bol raha',
        'main mack hoon',
        'mack bol raha hoon',
        'coach mack here',
        'aapki ai health coach',
        'aapki health coach',
        'healthfreak coach',
        'ai health coach from healthfreak',
        'taking a quick wellness check in',
        'time for a peaceful wind down',
    ];
    for (const phrase of coachIdentityPhrases) {
        if (cleanUser.includes(phrase)) {
            return true;
        }
    }
    if (cleanUser.length >= 12 && cleanCoach.includes(cleanUser)) {
        return true;
    }
    return false;
}
// 14. Audio Turn (Full Speech-to-Speech: Sarvam Saaras v3 STT -> Sarvam 105B LLM -> Bulbul v3 Shubh TTS)
exports.voiceRouter.post('/audio-turn', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    const turnStart = Date.now();
    try {
        res.setHeader('X-Prompt-Version', version_js_1.PROMPT_VERSION);
        const userId = req.userId;
        const { audioBase64, mimeType = 'audio/m4a', lastCoachReply = '', userName: incomingUserName, callId, history, } = req.body;
        if (!audioBase64) {
            res.status(400).json({ error: 'audioBase64 is required' });
            return;
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const isLegacySyntheticInMem = (!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_2.config.privacy.syntheticDataMode && userId.startsWith('usr_')) ||
            (!pool && index_js_2.config.privacy.syntheticDataMode);
        // Parallelize profile name lookup + authoritative mode resolution
        const [pRes, modeResolution] = await Promise.all([
            pool && userId
                ? pool.query('SELECT name FROM profiles WHERE id = $1 LIMIT 1;', [userId]).catch(() => ({ rows: [] }))
                : Promise.resolve({ rows: [] }),
            isLegacySyntheticInMem
                ? Promise.resolve({ mode: 'normal', signupProfile: null, healthProfile: null, session: null })
                : sessionService_js_1.OnboardingSessionService.resolveCallMode(userId),
        ]);
        const dbName = pRes.rows[0]?.name ? pRes.rows[0].name.split(' ')[0] : '';
        const user = userId ? index_js_1.db.getUser(userId) : null;
        const resolvedUserName = incomingUserName?.trim() || dbName || (user?.name ? user.name.split(' ')[0] : '');
        const userName = resolvedUserName && resolvedUserName !== 'Friend' ? resolvedUserName : '';
        if (modeResolution.mode === 'signup_incomplete') {
            res.status(428).json({
                error: 'Signup profile incomplete (missing age). Please complete signup first.',
                code: 'SIGNUP_INCOMPLETE',
                mode: 'signup_incomplete',
                end: true,
            });
            return;
        }
        const callMode = modeResolution.mode;
        const isOnboardingMode = callMode === 'onboarding_new' || callMode === 'onboarding_resume';
        const audioTurnAuthz = await subscriptionService_js_1.SubscriptionService.authorizeCall(userId, {
            isOnboarding: isOnboardingMode,
        });
        if (!audioTurnAuthz.allowed) {
            res.status(402).json({
                error: audioTurnAuthz.message || 'Call minutes limit reached.',
                code: 'LIMIT_REACHED',
                limitType: audioTurnAuthz.limitType,
                resetsAt: audioTurnAuthz.resetsAt,
                canFinishInChat: audioTurnAuthz.canFinishInChat,
                currentPlan: audioTurnAuthz.snapshot.planTier,
                snapshot: audioTurnAuthz.snapshot,
                wrap_up: true,
                end: true,
                userTranscript: '',
                coachReply: audioTurnAuthz.message || '',
            });
            return;
        }
        // Call Limit Enforcement keyed on calls.started_at & callMode + plan remaining seconds
        const isCrisis = Boolean(req.body.isCrisis || (req.body.conditions && req.body.conditions.includes('crisis')));
        let callStartedAt = new Date();
        let isAlreadyEnded = false;
        const effectiveCallId = callId || `call_${userId}_audio`;
        const [, , callRowRes, completedCallsCount] = await Promise.all([
            effectiveCallId
                ? callService_js_1.CallService.createOrGetCall({
                    callId: effectiveCallId,
                    userId,
                    channel: 'app',
                    purpose: 'checkin',
                    callMode,
                })
                : Promise.resolve(),
            effectiveCallId &&
                !isLegacySyntheticInMem &&
                (callMode === 'onboarding_new' || callMode === 'onboarding_resume') &&
                !modeResolution.session?.active_call_id
                ? sessionService_js_1.OnboardingSessionService.startOrResumeSession(userId, effectiveCallId)
                : Promise.resolve(),
            pool && userId && callId
                ? pool.query('SELECT started_at, status FROM calls WHERE id = $1 LIMIT 1;', [callId]).catch(() => ({ rows: [] }))
                : Promise.resolve({ rows: [] }),
            callService_js_1.CallService.getCompletedCallsCount(userId),
        ]);
        const memSession = callId ? index_js_1.db.getCallSession(callId) : undefined;
        if (memSession?.startedAt) {
            callStartedAt = new Date(memSession.startedAt);
            if (memSession.status === 'completed') {
                isAlreadyEnded = true;
            }
        }
        if (callRowRes.rows[0]?.started_at) {
            callStartedAt = new Date(callRowRes.rows[0].started_at);
            if (callRowRes.rows[0].status === 'completed') {
                isAlreadyEnded = true;
            }
        }
        const limitDecision = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
            callStartedAt,
            completedCallsCount,
            callMode,
            isCrisis,
            isAlreadyEnded,
            maxAllowedDurationSeconds: audioTurnAuthz.maxCallSeconds,
        });
        if (!limitDecision.allowed) {
            res.status(410).json({
                error: limitDecision.errorMessage || 'Call duration limit exceeded. This call session has ended.',
                wrap_up: true,
                end: true,
                userTranscript: '',
                coachReply: '',
            });
            return;
        }
        if (limitDecision.end && callId) {
            await callService_js_1.CallService.endCall({ callId, userId, reason: 'hard_limit' });
        }
        // Pre-warm Bulbul v3 WebSocket concurrently while STT transcribes audio
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            sarvamService_js_1.SarvamService.prewarmTtsSocket('shubh');
        }
        const audioBuffer = Buffer.from(audioBase64, 'base64');
        console.log(`[VoiceRoutes/AudioTurn] Received audio chunk (${audioBuffer.length} bytes, ${mimeType})`);
        // 1. Indian Spoken Speech-to-Text via Sarvam Saaras
        const sttStart = Date.now();
        let userTranscript = '';
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            userTranscript = await sarvamService_js_1.SarvamService.transcribeAudio(audioBuffer, mimeType);
        }
        const sttDoneAt = Date.now();
        userTranscript = (userTranscript || '').trim();
        console.log(`[VoiceRoutes/AudioTurn] Transcribed text in ${sttDoneAt - turnStart}ms (STT ${sttDoneAt - sttStart}ms): "${userTranscript}"`);
        if (callId && userTranscript) {
            await callService_js_1.CallService.recordTurn({
                callId,
                userId,
                role: 'user',
                text: userTranscript,
            });
        }
        // 2. Silence or Empty Transcript Check
        if (!userTranscript) {
            res.json({
                userTranscript: '',
                coachReply: '',
                isEcho: false,
                provider: 'sarvam',
                wrap_up: limitDecision.wrap_up,
                end: limitDecision.end,
            });
            return;
        }
        // 3. Acoustic Speaker Echo Suppression
        if (isSelfEcho(userTranscript, lastCoachReply)) {
            console.log(`[VoiceRoutes/AudioTurn] Speaker echo detected and suppressed: "${userTranscript}"`);
            res.json({
                userTranscript,
                coachReply: '',
                isEcho: true,
                provider: 'sarvam',
                wrap_up: limitDecision.wrap_up,
                end: limitDecision.end,
            });
            return;
        }
        // 4a. Onboarding mode branch (authoritative state machine + 3-layer validation)
        if (callMode === 'onboarding_new' || callMode === 'onboarding_resume') {
            const onbResult = await (0, onboardingCoach_js_1.runOnboardingVoiceTurn)({
                userId,
                callId: effectiveCallId,
                mode: callMode,
                userTranscript,
                signupProfile: modeResolution.signupProfile,
                limitDecision,
                turnId: req.body.turnId,
            });
            if (onbResult.staleCall) {
                res.status(409).json({
                    error: 'Stale call session superseded by a newer call.',
                    staleCall: true,
                    end: true,
                });
                return;
            }
            if (callId && onbResult.coachReply) {
                await callService_js_1.CallService.recordTurn({
                    callId,
                    userId,
                    role: 'agent',
                    text: onbResult.coachReply,
                });
            }
            if (onbResult.end && callId) {
                await callService_js_1.CallService.endCall({
                    callId,
                    userId,
                    reason: onbResult.completed ? 'client_ended' : 'hard_limit',
                });
            }
            let audioReplyOnb;
            let audioUrlOnb;
            let onbMime = 'audio/mp3';
            if (sarvamService_js_1.SarvamService.isConfigured() && onbResult.coachReply) {
                const wsRes = await sarvamService_js_1.SarvamService.synthesizeSpeechWs(onbResult.coachReply, { speaker: 'shubh' });
                if (wsRes?.audioBase64) {
                    audioReplyOnb = wsRes.audioBase64;
                    onbMime = wsRes.mimeType;
                    const audioId = `turn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                    generatedAudioCache.set(audioId, {
                        buffer: Buffer.from(audioReplyOnb, 'base64'),
                        createdAt: Date.now(),
                    });
                    audioUrlOnb = `/api/voice/audio/${audioId}.${onbMime.includes('mp3') ? 'mp3' : 'wav'}`;
                }
            }
            res.json({
                userTranscript,
                coachReply: onbResult.coachReply,
                audioBase64: audioReplyOnb,
                audioUrl: audioUrlOnb,
                audioMime: onbMime,
                provider: 'sarvam',
                mode: callMode,
                isEcho: false,
                wrap_up: onbResult.wrap_up,
                end: onbResult.end,
                completed: onbResult.completed,
                state: onbResult.state,
                onboardingProgress: {
                    answeredCount: onbResult.state.answeredCount,
                    totalQuestions: onbResult.state.totalQuestions,
                    remainingCount: onbResult.completed
                        ? 0
                        : Math.max(0, onbResult.state.totalQuestions - onbResult.state.answeredCount),
                    completed: onbResult.completed,
                },
            });
            return;
        }
        const lower = userTranscript.toLowerCase();
        // 4. Critical Health Safety & Red Flag Escalation
        const isRedFlag = lower.includes('chest pain') ||
            lower.includes('chhati') ||
            lower.includes('chhaati') ||
            lower.includes('shortness of breath') ||
            lower.includes('saans nahi') ||
            lower.includes('faint') ||
            lower.includes('behoshi') ||
            lower.includes('palpitation');
        if (isRedFlag) {
            const safetyReply = userName
                ? `Dhyan se sunein ${userName}: Chest discomfort ya saans lene mein takleef serious medical conditions ke lakshan ho sakte hain. Kripya turant kisi emergency room ya physician se consult karein aur sabhi exercises band kar dein.`
                : `Dhyan se sunein: Chest discomfort ya saans lene mein takleef serious medical conditions ke lakshan ho sakte hain. Kripya turant kisi emergency room ya physician se consult karein aur sabhi exercises band kar dein.`;
            let audioBase64Reply;
            let audioMimeReply = 'audio/mp3';
            if (sarvamService_js_1.SarvamService.isConfigured()) {
                const wsRes = await sarvamService_js_1.SarvamService.synthesizeSpeechWs(safetyReply, { speaker: 'shubh' });
                if (wsRes?.audioBase64) {
                    audioBase64Reply = wsRes.audioBase64;
                    audioMimeReply = wsRes.mimeType;
                }
            }
            res.json({
                userTranscript,
                coachReply: safetyReply,
                audioBase64: audioBase64Reply,
                audioMime: audioMimeReply,
                provider: 'safety_guard',
                isEcho: false,
                wrap_up: limitDecision.wrap_up,
                end: limitDecision.end,
            });
            return;
        }
        // 5. Parallelize context retrieval, history recovery, and optional conversational food/sleep extraction
        healthMemoryEngine_js_1.HealthMemoryEngine.scheduleSymptomIngestion(userId, userTranscript);
        const sessionKey = callId || userId || 'default';
        const state = openerBudget_js_1.OpenerBudget.getState(sessionKey);
        const openerAllowed = openerBudget_js_1.OpenerBudget.isOpenerAllowed(sessionKey);
        const recentOpeners = state.lastOpenerUsed ? `"${state.lastOpenerUsed}"` : 'none';
        let cleanHistory = history && Array.isArray(history) && history.length > 0
            ? openerBudget_js_1.OpenerBudget.sanitizeHistory(history.slice(-10), userName)
                .map((h) => ({
                role: h.role === 'coach' ? 'assistant' : h.role,
                content: (h.content || h.text || '').trim(),
            }))
                .filter((h) => h.content.length > 0)
            : [];
        const needsAudioHistRecovery = cleanHistory.length === 0 && Boolean(callId);
        const memAudioTurns = needsAudioHistRecovery && callId ? index_js_1.db.getCallSession(callId)?.transcript || [] : [];
        if (needsAudioHistRecovery && memAudioTurns.length > 1) {
            cleanHistory = memAudioTurns.slice(-9, -1).map((t) => ({
                role: t.speaker === 'coach' || t.role === 'agent' ? 'assistant' : 'user',
                content: String(t.text || '').trim(),
            })).filter((t) => t.content.length > 0);
        }
        const shouldProcessConvAudio = Boolean(userId && conversationalLoggingService_js_1.ConversationalLoggingService.shouldProcessTurn(userId, userTranscript));
        const [healthContext, audioTurnRows, preConvAudio] = await Promise.all([
            healthMemoryEngine_js_1.HealthMemoryEngine.getRelevantContext(userId, userTranscript),
            needsAudioHistRecovery && memAudioTurns.length <= 1 && pool && callId
                ? pool
                    .query(`SELECT role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index DESC LIMIT 9;`, [callId])
                    .catch(() => ({ rows: [] }))
                : Promise.resolve({ rows: [] }),
            shouldProcessConvAudio && (!needsAudioHistRecovery || memAudioTurns.length > 1)
                ? conversationalLoggingService_js_1.ConversationalLoggingService.processConversationalTurn({
                    userId,
                    message: userTranscript,
                    channel: 'call',
                    recentHistory: cleanHistory,
                }).catch((cErr) => {
                    console.warn('[VoiceRoutes/AudioTurn] Conversational food/sleep logging warning:', cErr?.message);
                    return { promptDirective: '' };
                })
                : Promise.resolve({ promptDirective: '' }),
        ]);
        if (needsAudioHistRecovery && memAudioTurns.length <= 1 && audioTurnRows.rows.length > 1) {
            const rows = [...audioTurnRows.rows].reverse();
            cleanHistory = rows.slice(0, -1).map((r) => ({
                role: r.role === 'agent' ? 'assistant' : 'user',
                content: String(r.text || '').trim(),
            })).filter((t) => t.content.length > 0);
        }
        let convLog = preConvAudio;
        if (shouldProcessConvAudio && needsAudioHistRecovery && memAudioTurns.length <= 1) {
            try {
                convLog = await conversationalLoggingService_js_1.ConversationalLoggingService.processConversationalTurn({
                    userId,
                    message: userTranscript,
                    channel: 'call',
                    recentHistory: cleanHistory,
                });
            }
            catch (cErr) {
                console.warn('[VoiceRoutes/AudioTurn] Conversational food/sleep logging warning:', cErr?.message);
            }
        }
        // 6. Primary LLM Generation: Sarvam 105B Conversations
        let coachReply = '';
        const audioExerciseCatalog = (0, curated3dIds_js_1.getAllowed3DExerciseCatalogPromptSnippet)(userTranscript);
        const audioUiCardMode = convLog.mealClarification ? 'meal_clarification' : undefined;
        const isWeeklySummaryAudio = (0, promptFragments_js_1.isWeeklySummaryRequest)(userTranscript);
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            const sarvamResult = await sarvamService_js_1.SarvamService.generateChatReply({
                message: userTranscript,
                userName,
                conditions: user?.knownConditions || [],
                memorySnippet: !healthContext.contextPack ? healthContext.promptSnippet : '',
                synthesizeVoice: false,
                sessionId: sessionKey,
                history: cleanHistory,
                hasWorkoutCard: Boolean(convLog.mealClarification),
                contextPack: healthContext.contextPack,
                pastSessionNotes: healthContext.pastSessionNotes,
                openLoops: healthContext.openLoops,
                exerciseCatalog: audioExerciseCatalog,
                wrapUpRequired: limitDecision.promptInstruction || undefined,
                uiCardMode: audioUiCardMode,
                customStyleRule: convLog.customStyleRule || undefined,
                extraDirective: convLog.promptDirective || undefined,
                channel: 'voice',
            });
            if (sarvamResult?.text) {
                coachReply = sarvamResult.text;
            }
        }
        // 7. Secondary Fallback: Google Gemini
        if (!coachReply && index_js_2.config.gemini.apiKey) {
            try {
                const ai = getGeminiClient();
                const packInput = buildVoiceRouteCoachInput({
                    healthContext,
                    userName,
                    conditions: user?.knownConditions || [],
                    cleanHistory,
                    exerciseCatalog: audioExerciseCatalog,
                    wrapUpRequired: limitDecision.promptInstruction || undefined,
                });
                const systemPrompt = promptFragments_js_1.PromptFragmentsBuilder.buildSharedPrompt(packInput, {
                    channel: 'voice',
                    lang: packInput.profile.language || 'hinglish',
                    userMessage: userTranscript,
                    openerAllowed,
                    recentOpener: recentOpeners,
                    uiCardMode: audioUiCardMode,
                    customStyleRule: convLog.customStyleRule || undefined,
                    extraDirective: convLog.promptDirective || undefined,
                    exerciseCatalog: audioExerciseCatalog,
                });
                const resp = await ai.models.generateContent({
                    model: index_js_2.config.gemini.model || 'gemini-3.5-flash-lite',
                    contents: [
                        ...cleanHistory.map((h) => ({
                            role: h.role === 'assistant' ? 'model' : 'user',
                            parts: [{ text: h.content }],
                        })),
                        {
                            role: 'user',
                            parts: [{ text: userTranscript }],
                        },
                    ],
                    config: {
                        systemInstruction: systemPrompt,
                        maxOutputTokens: 400,
                    },
                });
                const geminiText = resp.text?.trim();
                if (geminiText) {
                    const limitedText = promptFragments_js_1.SentenceLimiter.limitSentences(geminiText, isWeeklySummaryAudio ? promptFragments_js_1.MAX_SUMMARY_SENTENCES : promptFragments_js_1.MAX_COACH_SENTENCES);
                    const processed = openerBudget_js_1.OpenerBudget.processReply({
                        sessionId: sessionKey,
                        text: sarvamService_js_1.SarvamService.normalizeForSpokenTTS(limitedText),
                        userName,
                        path: '/audio-turn',
                        lang: 'hi',
                    });
                    coachReply = processed.cleanedText;
                }
            }
            catch (geminiErr) {
                console.warn('[VoiceRoutes/AudioTurn] Gemini fallback notice:', geminiErr?.message || geminiErr);
            }
        }
        // If all AI models failed, report error — no canned fallback strings
        if (!coachReply) {
            res.status(500).json({
                error: 'AI generation failed',
                userTranscript,
                coachReply: '',
            });
            return;
        }
        if (callId && coachReply) {
            await callService_js_1.CallService.recordTurn({
                callId,
                userId,
                role: 'agent',
                text: coachReply,
            });
        }
        // 9. Neural Speech Synthesis via Sarvam Bulbul v3 WebSocket (Shubh) with REST fallback
        let audioReplyBase64;
        let audioUrl;
        let audioMime = 'audio/mp3';
        let wsTtsMetrics = {};
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            const wsRes = await sarvamService_js_1.SarvamService.synthesizeSpeechWs(coachReply, { speaker: 'shubh' });
            if (wsRes?.audioBase64) {
                audioReplyBase64 = wsRes.audioBase64;
                audioMime = wsRes.mimeType;
                wsTtsMetrics = {
                    ttsConnectionMs: wsRes.connectionLatencyMs,
                    ttsFirstAudioMs: wsRes.ttfaMs,
                    ttsTotalMs: wsRes.totalMs,
                    usedWarmSocket: wsRes.usedWarmSocket,
                };
                const audioId = `turn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                generatedAudioCache.set(audioId, {
                    buffer: Buffer.from(audioReplyBase64, 'base64'),
                    createdAt: Date.now(),
                });
                audioUrl = `/api/voice/audio/${audioId}.${audioMime.includes('mp3') ? 'mp3' : 'wav'}`;
            }
        }
        console.log(`[VoiceRoutes/AudioTurn] Completed full turn in ${Date.now() - turnStart}ms (WS TTS ${wsTtsMetrics.ttsTotalMs ?? 'n/a'}ms, warm=${wsTtsMetrics.usedWarmSocket ?? false}). Coach: "${coachReply}"`);
        res.json({
            userTranscript,
            coachReply,
            audioBase64: audioReplyBase64,
            audioUrl,
            audioMime,
            provider: 'sarvam',
            isEcho: false,
            wrap_up: limitDecision.wrap_up,
            end: limitDecision.end,
            metrics: {
                sttMs: sttDoneAt - sttStart,
                totalMs: Date.now() - turnStart,
                ...wsTtsMetrics,
            },
            ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
            ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
        });
    }
    catch (err) {
        console.error('[VoiceRoutes/AudioTurn Error]:', err?.message || err);
        res.status(500).json({
            userTranscript: 'Voice note received',
            coachReply: 'Error: Audio turn processing failed. ' + (err?.message || 'Please try again.'),
            error: err?.message || 'Audio turn processing failed',
        });
    }
});
// 17. Streaming Audio Turn (SSE: Saaras STT -> Safety -> Streaming LLM -> Bulbul v3 WS Chunked Audio)
exports.voiceRouter.post('/audio-turn-stream', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    const turnStart = Date.now();
    const userId = req.userId;
    const { audioBase64, mimeType = 'audio/m4a', lastCoachReply = '', userName: incomingUserName, callId, history, } = req.body;
    if (!audioBase64) {
        res.status(400).json({ error: 'audioBase64 is required' });
        return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-Prompt-Version', version_js_1.PROMPT_VERSION);
    res.flushHeaders?.();
    const abortController = new AbortController();
    res.on('close', () => {
        if (!res.writableEnded) {
            abortController.abort();
        }
    });
    const sendEvent = (event, data) => {
        if (res.writableEnded)
            return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    try {
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            sarvamService_js_1.SarvamService.prewarmTtsSocket('shubh');
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const isLegacySyntheticInMem = (!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_2.config.privacy.syntheticDataMode && userId.startsWith('usr_')) ||
            (!pool && index_js_2.config.privacy.syntheticDataMode);
        const audioBuffer = Buffer.from(audioBase64, 'base64');
        const sttStart = Date.now();
        const [pRes, modeResolution] = await Promise.all([
            pool && userId
                ? pool.query('SELECT name FROM profiles WHERE id = $1 LIMIT 1;', [userId]).catch(() => ({ rows: [] }))
                : Promise.resolve({ rows: [] }),
            isLegacySyntheticInMem
                ? Promise.resolve({ mode: 'normal', signupProfile: null, healthProfile: null, session: null })
                : sessionService_js_1.OnboardingSessionService.resolveCallMode(userId),
        ]);
        if (modeResolution.mode === 'signup_incomplete') {
            sendEvent('response_complete', {
                durationMs: Date.now() - turnStart,
                end: true,
                signupIncomplete: true,
            });
            res.end();
            return;
        }
        const callMode = modeResolution.mode;
        const isOnboardingMode = callMode === 'onboarding_new' || callMode === 'onboarding_resume';
        const voiceAuthz = await subscriptionService_js_1.SubscriptionService.authorizeCall(userId, {
            isOnboarding: isOnboardingMode,
        });
        if (!voiceAuthz.allowed) {
            sendEvent('error', {
                code: 'LIMIT_REACHED',
                error: voiceAuthz.message || 'Call minutes limit reached.',
                limitType: voiceAuthz.limitType,
                resetsAt: voiceAuthz.resetsAt,
                canFinishInChat: voiceAuthz.canFinishInChat,
                currentPlan: voiceAuthz.snapshot.planTier,
                snapshot: voiceAuthz.snapshot,
                wrap_up: true,
                end: true,
            });
            sendEvent('response_complete', {
                durationMs: Date.now() - turnStart,
                wrap_up: true,
                end: true,
                limitReached: true,
                limitType: voiceAuthz.limitType,
                resetsAt: voiceAuthz.resetsAt,
                canFinishInChat: voiceAuthz.canFinishInChat,
                snapshot: voiceAuthz.snapshot,
            });
            res.end();
            return;
        }
        const transcribed = sarvamService_js_1.SarvamService.isConfigured()
            ? await sarvamService_js_1.SarvamService.transcribeAudio(audioBuffer, mimeType).catch(() => '')
            : '';
        const sttDoneAt = Date.now();
        const userTranscript = (transcribed || '').trim();
        const dbName = pRes.rows[0]?.name ? pRes.rows[0].name.split(' ')[0] : '';
        const user = userId ? index_js_1.db.getUser(userId) : null;
        const resolvedUserName = incomingUserName?.trim() || dbName || (user?.name ? user.name.split(' ')[0] : '');
        const userName = resolvedUserName && resolvedUserName !== 'Friend' ? resolvedUserName : '';
        const isCrisis = Boolean(req.body.isCrisis || (req.body.conditions && req.body.conditions.includes('crisis')));
        const effectiveCallId = callId || `call_${userId}_audio`;
        const [, , callRowRes, completedCallsCount] = await Promise.all([
            effectiveCallId
                ? callService_js_1.CallService.createOrGetCall({
                    callId: effectiveCallId,
                    userId,
                    channel: 'app',
                    purpose: 'checkin',
                    callMode,
                })
                : Promise.resolve(),
            effectiveCallId &&
                !isLegacySyntheticInMem &&
                (callMode === 'onboarding_new' || callMode === 'onboarding_resume') &&
                !modeResolution.session?.active_call_id
                ? sessionService_js_1.OnboardingSessionService.startOrResumeSession(userId, effectiveCallId)
                : Promise.resolve(),
            pool && userId && callId
                ? pool.query('SELECT started_at, status FROM calls WHERE id = $1 LIMIT 1;', [callId]).catch(() => ({ rows: [] }))
                : Promise.resolve({ rows: [] }),
            callService_js_1.CallService.getCompletedCallsCount(userId),
        ]);
        let callStartedAt = new Date();
        let isAlreadyEnded = false;
        const memSession = callId ? index_js_1.db.getCallSession(callId) : undefined;
        if (memSession?.startedAt) {
            callStartedAt = new Date(memSession.startedAt);
            if (memSession.status === 'completed')
                isAlreadyEnded = true;
        }
        if (callRowRes.rows[0]?.started_at) {
            callStartedAt = new Date(callRowRes.rows[0].started_at);
            if (callRowRes.rows[0].status === 'completed')
                isAlreadyEnded = true;
        }
        const limitDecision = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
            callStartedAt,
            completedCallsCount,
            callMode,
            isCrisis,
            isAlreadyEnded,
            maxAllowedDurationSeconds: voiceAuthz.maxCallSeconds,
        });
        if (!limitDecision.allowed) {
            sendEvent('response_complete', {
                durationMs: Date.now() - turnStart,
                userTranscript: '',
                wrap_up: true,
                end: true,
            });
            res.end();
            return;
        }
        if (limitDecision.end && callId) {
            await callService_js_1.CallService.endCall({ callId, userId, reason: 'hard_limit' });
        }
        if (!userTranscript) {
            sendEvent('transcript', { userTranscript: '', isEcho: false });
            sendEvent('response_complete', { durationMs: Date.now() - turnStart, userTranscript: '', wrap_up: limitDecision.wrap_up, end: limitDecision.end });
            res.end();
            return;
        }
        if (isSelfEcho(userTranscript, lastCoachReply)) {
            sendEvent('transcript', { userTranscript, isEcho: true });
            sendEvent('response_complete', { durationMs: Date.now() - turnStart, userTranscript, isEcho: true, wrap_up: limitDecision.wrap_up, end: limitDecision.end });
            res.end();
            return;
        }
        sendEvent('transcript', { userTranscript, isEcho: false });
        const recordUserTurnPromise = callId
            ? callService_js_1.CallService.recordTurn({ callId, userId, role: 'user', text: userTranscript }).catch(() => { })
            : Promise.resolve();
        if (callMode === 'onboarding_new' || callMode === 'onboarding_resume') {
            await recordUserTurnPromise;
            const onbResult = await (0, onboardingCoach_js_1.runOnboardingVoiceTurn)({
                userId,
                callId: effectiveCallId,
                mode: callMode,
                userTranscript,
                signupProfile: modeResolution.signupProfile,
                limitDecision,
                turnId: req.body.turnId,
            });
            if (onbResult.staleCall) {
                sendEvent('response_complete', { durationMs: Date.now() - turnStart, staleCall: true, end: true });
                res.end();
                return;
            }
            if (callId && onbResult.coachReply) {
                await callService_js_1.CallService.recordTurn({ callId, userId, role: 'agent', text: onbResult.coachReply });
            }
            if (onbResult.end && callId) {
                await callService_js_1.CallService.endCall({ callId, userId, reason: onbResult.completed ? 'client_ended' : 'hard_limit' });
            }
            const onbProgress = {
                answeredCount: onbResult.state.answeredCount,
                totalQuestions: onbResult.state.totalQuestions,
                remainingCount: onbResult.completed
                    ? 0
                    : Math.max(0, onbResult.state.totalQuestions - onbResult.state.answeredCount),
                completed: onbResult.completed,
            };
            sendEvent('text_delta', { delta: onbResult.coachReply });
            sendEvent('text_complete', {
                fullText: onbResult.coachReply,
                userTranscript,
                suggestions: [],
                end: onbResult.end,
                completed: onbResult.completed,
                onboardingProgress: onbProgress,
            });
            let totalChunks = 0;
            if (sarvamService_js_1.SarvamService.isConfigured() && onbResult.coachReply) {
                const wsRes = await sarvamService_js_1.SarvamService.synthesizeSpeechWs(onbResult.coachReply, { speaker: 'shubh', abortSignal: abortController.signal });
                if (wsRes?.audioBase64) {
                    totalChunks = 1;
                    sendEvent('audio_chunk', { sequence: 0, text: onbResult.coachReply, audioBase64: wsRes.audioBase64, sampleRate: 22050, mimeType: wsRes.mimeType });
                }
            }
            sendEvent('audio_complete', { totalChunks });
            sendEvent('response_complete', {
                durationMs: Date.now() - turnStart,
                end: onbResult.end,
                completed: onbResult.completed,
                mode: callMode,
                onboardingProgress: onbProgress,
            });
            res.end();
            return;
        }
        const lower = userTranscript.toLowerCase();
        const safetyValidatedAt = Date.now();
        const isRedFlag = lower.includes('chest pain') ||
            lower.includes('chhati') ||
            lower.includes('chhaati') ||
            lower.includes('shortness of breath') ||
            lower.includes('saans nahi') ||
            lower.includes('faint') ||
            lower.includes('behoshi') ||
            lower.includes('palpitation');
        if (isRedFlag) {
            await recordUserTurnPromise;
            const safetyReply = userName
                ? `Dhyan se sunein ${userName}: Chest discomfort ya saans lene mein takleef serious medical conditions ke lakshan ho sakte hain. Kripya turant kisi emergency room ya physician se consult karein aur sabhi exercises band kar dein.`
                : `Dhyan se sunein: Chest discomfort ya saans lene mein takleef serious medical conditions ke lakshan ho sakte hain. Kripya turant kisi emergency room ya physician se consult karein aur sabhi exercises band kar dein.`;
            sendEvent('text_delta', { delta: safetyReply });
            sendEvent('text_complete', { fullText: safetyReply, userTranscript, suggestions: [] });
            if (sarvamService_js_1.SarvamService.isConfigured()) {
                const wsRes = await sarvamService_js_1.SarvamService.synthesizeSpeechWs(safetyReply, { speaker: 'shubh', abortSignal: abortController.signal });
                if (wsRes?.audioBase64) {
                    sendEvent('audio_chunk', { sequence: 0, text: safetyReply, audioBase64: wsRes.audioBase64, sampleRate: 22050, mimeType: wsRes.mimeType });
                }
            }
            sendEvent('audio_complete', { totalChunks: 1 });
            sendEvent('response_complete', { durationMs: Date.now() - turnStart, wrap_up: limitDecision.wrap_up, end: limitDecision.end });
            res.end();
            return;
        }
        healthMemoryEngine_js_1.HealthMemoryEngine.scheduleSymptomIngestion(userId, userTranscript);
        let cleanHistory = history && Array.isArray(history) && history.length > 0
            ? openerBudget_js_1.OpenerBudget.sanitizeHistory(history.slice(-10), userName)
                .map((h) => ({ role: h.role === 'coach' ? 'assistant' : h.role, content: (h.content || h.text || '').trim() }))
                .filter((h) => h.content.length > 0)
            : [];
        const needsHistRec = cleanHistory.length === 0 && Boolean(callId);
        const memAudioTurns = needsHistRec && callId ? index_js_1.db.getCallSession(callId)?.transcript || [] : [];
        if (needsHistRec && memAudioTurns.length > 1) {
            cleanHistory = memAudioTurns.slice(-9, -1).map((t) => ({
                role: t.speaker === 'coach' || t.role === 'agent' ? 'assistant' : 'user',
                content: String(t.text || '').trim(),
            })).filter((t) => t.content.length > 0);
        }
        const shouldConv = Boolean(userId && conversationalLoggingService_js_1.ConversationalLoggingService.shouldProcessTurn(userId, userTranscript));
        const [healthContext, audioTurnRows, convLog] = await Promise.all([
            healthMemoryEngine_js_1.HealthMemoryEngine.getRelevantContext(userId, userTranscript),
            needsHistRec && memAudioTurns.length <= 1 && pool && callId
                ? pool.query(`SELECT role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index DESC LIMIT 9;`, [callId]).catch(() => ({ rows: [] }))
                : Promise.resolve({ rows: [] }),
            shouldConv
                ? conversationalLoggingService_js_1.ConversationalLoggingService.processConversationalTurn({
                    userId,
                    message: userTranscript,
                    channel: 'call',
                    recentHistory: cleanHistory,
                }).catch(() => ({ promptDirective: '' }))
                : Promise.resolve({ promptDirective: '' }),
        ]);
        if (needsHistRec && memAudioTurns.length <= 1 && audioTurnRows.rows.length > 1) {
            const rows = [...audioTurnRows.rows].reverse();
            cleanHistory = rows.slice(0, -1).map((r) => ({
                role: r.role === 'agent' ? 'assistant' : 'user',
                content: String(r.text || '').trim(),
            })).filter((t) => t.content.length > 0);
        }
        const contextReadyAt = Date.now();
        const sessionKey = callId || userId || 'default';
        const state = openerBudget_js_1.OpenerBudget.getState(sessionKey);
        const openerAllowed = openerBudget_js_1.OpenerBudget.isOpenerAllowed(sessionKey);
        const recentOpeners = state.lastOpenerUsed ? `"${state.lastOpenerUsed}"` : 'none';
        const audioExerciseCatalog = (0, curated3dIds_js_1.getAllowed3DExerciseCatalogPromptSnippet)(userTranscript);
        const audioUiCardMode = convLog.mealClarification ? 'meal_clarification' : undefined;
        const isWeeklySummaryAudio = (0, promptFragments_js_1.isWeeklySummaryRequest)(userTranscript);
        const packInput = buildVoiceRouteCoachInput({
            healthContext,
            userName,
            conditions: user?.knownConditions || [],
            cleanHistory,
            exerciseCatalog: audioExerciseCatalog,
            wrapUpRequired: limitDecision.promptInstruction || undefined,
        });
        const systemPrompt = promptFragments_js_1.PromptFragmentsBuilder.buildSharedPrompt(packInput, {
            channel: 'voice',
            lang: packInput.profile.language || 'hinglish',
            userMessage: userTranscript,
            openerAllowed,
            recentOpener: recentOpeners,
            uiCardMode: audioUiCardMode,
            customStyleRule: convLog.customStyleRule || undefined,
            extraDirective: convLog.promptDirective || undefined,
            exerciseCatalog: audioExerciseCatalog,
        });
        let llmFirstTokenAt = null;
        let ttsFirstChunkAt = null;
        let firstTtsDetails = null;
        let totalAudioChunks = 0;
        const ttsBuffer = new sarvamService_js_1.SentenceTTSBuffer((chunk) => {
            if (ttsFirstChunkAt === null && chunk.audioBase64) {
                ttsFirstChunkAt = Date.now();
            }
            totalAudioChunks++;
            sendEvent('audio_chunk', chunk);
        }, 'shubh', {
            abortSignal: abortController.signal,
            onFirstChunkMetrics: (m) => {
                firstTtsDetails = m;
            },
        });
        let fullGeneratedText = '';
        const streamFilter = new openerBudget_js_1.StreamingOpenerFilter({
            sessionId: sessionKey,
            userName,
            path: '/audio-turn-stream',
            lang: 'hi',
            onToken: (filteredToken) => {
                if (llmFirstTokenAt === null && filteredToken)
                    llmFirstTokenAt = Date.now();
                fullGeneratedText += filteredToken;
                sendEvent('text_delta', { delta: filteredToken });
                ttsBuffer.addToken(filteredToken);
            },
        });
        let llmSuccess = false;
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            try {
                await sarvamService_js_1.SarvamService.streamChatCompletion({
                    messages: [
                        { role: 'system', content: systemPrompt },
                        ...cleanHistory,
                        { role: 'user', content: userTranscript },
                    ],
                    maxTokens: audioUiCardMode ? 65 : isWeeklySummaryAudio ? 260 : 180,
                    abortSignal: abortController.signal,
                    onToken: (tok) => streamFilter.push(tok),
                });
                await streamFilter.flush();
                llmSuccess = true;
            }
            catch (err) {
                console.warn('[VoiceRoutes/AudioTurnStream] Sarvam stream notice:', err?.message);
            }
        }
        if (!llmSuccess && !abortController.signal.aborted && index_js_2.config.gemini.apiKey) {
            try {
                const ai = getGeminiClient();
                const geminiStream = await ai.models.generateContentStream({
                    model: index_js_2.config.gemini.model || 'gemini-3.5-flash-lite',
                    contents: [
                        ...cleanHistory.map((h) => ({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: h.content }] })),
                        { role: 'user', parts: [{ text: userTranscript }] },
                    ],
                    config: { systemInstruction: systemPrompt, maxOutputTokens: isWeeklySummaryAudio ? 280 : 200 },
                });
                for await (const chunk of geminiStream) {
                    if (abortController.signal.aborted)
                        break;
                    if (chunk.text)
                        await streamFilter.push(chunk.text);
                }
                await streamFilter.flush();
                llmSuccess = true;
            }
            catch (gErr) {
                console.warn('[VoiceRoutes/AudioTurnStream] Gemini fallback notice:', gErr?.message);
            }
        }
        if (abortController.signal.aborted) {
            res.end();
            return;
        }
        const finalCoachText = fullGeneratedText.trim();
        if (!finalCoachText) {
            sendEvent('error', { error: 'AI generation failed' });
            sendEvent('response_complete', { durationMs: Date.now() - turnStart, userTranscript });
            res.end();
            return;
        }
        sendEvent('text_complete', {
            fullText: finalCoachText,
            userTranscript,
            wrap_up: limitDecision.wrap_up,
            end: limitDecision.end,
            ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
            ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
        });
        const recordCoachPromise = callId
            ? callService_js_1.CallService.recordTurn({ callId, userId, role: 'agent', text: finalCoachText }).catch(() => { })
            : Promise.resolve();
        await ttsBuffer.flush();
        void Promise.all([recordUserTurnPromise, recordCoachPromise]);
        sendEvent('audio_complete', { totalChunks: totalAudioChunks });
        const audioStreamLatency = {
            route: '/audio-turn-stream',
            sttMs: sttDoneAt - sttStart,
            safetyValidatedMs: safetyValidatedAt - turnStart,
            contextReadyMs: contextReadyAt - turnStart,
            llmFirstTokenMs: llmFirstTokenAt ? llmFirstTokenAt - turnStart : null,
            ttsFirstChunkMs: ttsFirstChunkAt ? ttsFirstChunkAt - turnStart : null,
            totalMs: Date.now() - turnStart,
            ...(firstTtsDetails || {}),
        };
        console.log('[VoiceRoutes/Latency]', JSON.stringify(audioStreamLatency));
        sendEvent('response_complete', {
            durationMs: audioStreamLatency.totalMs,
            userTranscript,
            wrap_up: limitDecision.wrap_up,
            end: limitDecision.end,
            metrics: audioStreamLatency,
        });
        res.end();
    }
    catch (err) {
        console.error('[VoiceRoutes/AudioTurnStream Error]:', err?.message || err);
        sendEvent('error', { error: err?.message || 'Audio stream turn failed' });
        sendEvent('response_complete', { durationMs: Date.now() - turnStart });
        res.end();
    }
});

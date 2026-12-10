"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.voiceRouter = void 0;
exports.isSelfEcho = isSelfEcho;
const express_1 = require("express");
const genai_1 = require("@google/genai");
const tokenService_js_1 = require("../livekit/tokenService.js");
const exotelSipService_js_1 = require("../sip/exotelSipService.js");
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
const bulkSyncService_js_1 = require("../services/bulkSyncService.js");
const chatPersistenceService_js_1 = require("../services/chatPersistenceService.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const onboardingCoach_js_1 = require("../onboarding/onboardingCoach.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
const curated3dIds_js_1 = require("../exercises/curated3dIds.js");
const conversationalLoggingService_js_1 = require("../services/conversationalLoggingService.js");
let geminiClient = null;
function getGeminiClient() {
    if (!geminiClient) {
        geminiClient = new genai_1.GoogleGenAI({ apiKey: index_js_2.config.gemini.apiKey });
    }
    return geminiClient;
}
exports.voiceRouter = (0, express_1.Router)();
function buildVoiceRouteCoachInput(params) {
    const { healthContext, userName, conditions = [], activityContext, cleanHistory, exerciseCatalog, wrapUpRequired, } = params;
    const lastUserTurn = [...cleanHistory].reverse().find((h) => h.role === 'user')?.content;
    if (healthContext.contextPack) {
        const packInput = promptFragments_js_1.PromptFragmentsBuilder.fromCoachContextPack(healthContext.contextPack, {
            pastSessionNotes: healthContext.pastSessionNotes,
            openLoops: healthContext.openLoops,
            labReportsSummary: healthContext.labReportsSummary,
            exerciseCatalog,
            wrapUpRequired,
            lastUserTurn,
            conditions,
        });
        if (activityContext) {
            packInput.metrics = packInput.metrics || {};
            packInput.metrics.today = {
                steps: activityContext.todaySteps ?? packInput.metrics.today?.steps ?? 0,
                step_goal: activityContext.stepGoal ?? packInput.metrics.today?.step_goal ?? 10000,
                calories_in: packInput.metrics.today?.calories_in ?? 0,
                calorie_target: packInput.metrics.today?.calorie_target ?? 0,
                protein_g: packInput.metrics.today?.protein_g ?? 0,
                water_ml: packInput.metrics.today?.water_ml ?? 0,
                workouts_done: packInput.metrics.today?.workouts_done ?? 0,
            };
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
        lab_reports_summary: healthContext.labReportsSummary,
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
            if (result.errorCode === 'CONCURRENCY_LIMIT' || result.errorCode === 'DAILY_QUOTA_EXCEEDED') {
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
        res.json(result);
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
// 2. Outbound PSTN Call (Direct)
exports.voiceRouter.post('/call/outbound', async (req, res) => {
    try {
        const { userId, phone, idempotencyKey } = req.body;
        if (!userId) {
            res.status(400).json({ error: 'userId is required' });
            return;
        }
        const result = await exotelSipService_js_1.ExotelSipService.initiateOutboundCall({
            userId,
            phone,
            idempotencyKey,
        });
        if (!result.success) {
            res.status(400).json({ error: result.error, status: result.status });
            return;
        }
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// 3. Schedule Outbound PSTN Call via BullMQ
exports.voiceRouter.post('/call/schedule', async (req, res) => {
    try {
        const { userId, phone, preferredHourIST, idempotencyKey } = req.body;
        if (!userId) {
            res.status(400).json({ error: 'userId is required' });
            return;
        }
        const key = idempotencyKey || `sched_${userId}_${new Date().toISOString().slice(0, 10)}`;
        const result = await scheduledCallQueue_js_1.ScheduledCallQueue.scheduleCall({
            userId,
            phone,
            preferredHourIST,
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
// 6. Exotel / LiveKit SIP Webhook Handler
exports.voiceRouter.post('/sip/webhook', (req, res) => {
    const result = exotelSipService_js_1.ExotelSipService.handleStatusWebhook(req.body);
    res.json(result);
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
        const messages = await chatPersistenceService_js_1.ChatPersistenceService.getChatHistory(userId, limit);
        res.json({ success: true, messages });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to fetch chat history' });
    }
});
exports.voiceRouter.post('/chat/message', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { id, speaker, sender, text, sessionId, timestamp, workoutActivity, mealClarification, loggedMeal, loggedSleep, actionLink, suggestions, } = req.body || {};
        const resolvedSpeaker = (speaker === 'user' || sender === 'user') ? 'user' : 'coach';
        if (!text || typeof text !== 'string' || !text.trim()) {
            res.status(400).json({ success: false, error: 'text is required' });
            return;
        }
        const hasMeta = workoutActivity ||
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
// 13. Health Coach Streaming Turn (SSE: Sarvam AI 105B + Bulbul Neural Voice)
exports.voiceRouter.post('/chat/stream', async (req, res) => {
    const startTime = Date.now();
    const { message, userId, userName: incomingUserName, activityContext, lastCoachReply = '', sessionId, callId, history, userMessageId, coachMessageId, mood } = req.body;
    if (!message || typeof message !== 'string') {
        res.status(400).json({ error: 'message is required' });
        return;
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
    const resolvedAuthUserId = await chatPersistenceService_js_1.ChatPersistenceService.resolveUserId(req, userId);
    const effectiveUserId = resolvedAuthUserId || userId || '';
    // Immediately persist user message to PostgreSQL as soon as it arrives
    if (effectiveUserId) {
        await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
            userId: effectiveUserId,
            speaker: 'user',
            text: message,
            messageId: userMessageId,
            sessionId,
        });
    }
    let dbName = '';
    const pool = supabaseClient_js_1.SupabaseDb.getPool();
    if (pool && effectiveUserId) {
        try {
            const pRes = await pool.query('SELECT name FROM profiles WHERE id = $1 LIMIT 1;', [effectiveUserId]);
            if (pRes.rows[0]?.name)
                dbName = pRes.rows[0].name.split(' ')[0];
        }
        catch { }
    }
    const user = effectiveUserId ? index_js_1.db.getUser(effectiveUserId) : null;
    const resolvedUserName = incomingUserName?.trim() || dbName || (user?.name ? user.name.split(' ')[0] : '');
    const userName = resolvedUserName && resolvedUserName !== 'Friend' ? resolvedUserName : '';
    // Route active voice call turns through authoritative onboarding state machine when in onboarding mode
    const effectiveVoiceCallId = callId || (typeof sessionId === 'string' && sessionId.startsWith('call_') ? sessionId : undefined);
    if (effectiveUserId && effectiveVoiceCallId) {
        const isLegacySyntheticInMem = (!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_2.config.privacy.syntheticDataMode && effectiveUserId.startsWith('usr_')) ||
            (!pool && index_js_2.config.privacy.syntheticDataMode);
        if (!isLegacySyntheticInMem) {
            const modeResolution = await sessionService_js_1.OnboardingSessionService.resolveCallMode(effectiveUserId);
            if (modeResolution.mode === 'signup_incomplete') {
                sendEvent('response_complete', { durationMs: Date.now() - startTime, end: true, signupIncomplete: true });
                res.end();
                return;
            }
            if (modeResolution.mode === 'onboarding_new' || modeResolution.mode === 'onboarding_resume') {
                await callService_js_1.CallService.createOrGetCall({
                    callId: effectiveVoiceCallId,
                    userId: effectiveUserId,
                    channel: 'app',
                    purpose: 'checkin',
                    callMode: modeResolution.mode,
                });
                if (!modeResolution.session?.active_call_id) {
                    await sessionService_js_1.OnboardingSessionService.startOrResumeSession(effectiveUserId, effectiveVoiceCallId);
                }
                let callStartedAt = new Date();
                const memSess = index_js_1.db.getCallSession(effectiveVoiceCallId);
                if (memSess?.startedAt)
                    callStartedAt = new Date(memSess.startedAt);
                const completedCallsCount = await callService_js_1.CallService.getCompletedCallsCount(effectiveUserId);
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
                    await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                        userId: effectiveUserId,
                        speaker: 'coach',
                        text: onbResult.coachReply,
                        messageId: coachMessageId,
                        sessionId,
                        provider: 'sarvam',
                    });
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
                sendEvent('response_start', { timestamp: Date.now(), mode: modeResolution.mode });
                sendEvent('text_delta', { delta: onbResult.coachReply });
                sendEvent('text_complete', {
                    fullText: onbResult.coachReply,
                    suggestions: [],
                    end: onbResult.end,
                    completed: onbResult.completed,
                });
                let totalChunks = 0;
                if (sarvamService_js_1.SarvamService.isConfigured() && onbResult.coachReply) {
                    try {
                        const audio = await sarvamService_js_1.SarvamService.synthesizeSpeech(onbResult.coachReply, 'shubh');
                        if (audio) {
                            totalChunks = 1;
                            sendEvent('audio_chunk', { sequence: 0, text: onbResult.coachReply, audioBase64: audio, sampleRate: 22050, mimeType: 'audio/wav' });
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
                });
                res.end();
                return;
            }
        }
    }
    const lowerMsg = message.toLowerCase();
    // 1. Critical Health Safety & Red Flag Escalation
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
            await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                userId: effectiveUserId,
                speaker: 'coach',
                text: safetyReply,
                messageId: coachMessageId,
                sessionId,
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
                const audio = await sarvamService_js_1.SarvamService.synthesizeSpeech(safetyReply);
                if (audio) {
                    sendEvent('audio_chunk', { sequence: 0, text: safetyReply, audioBase64: audio, sampleRate: 22050, mimeType: 'audio/wav' });
                }
            }
            catch { }
        }
        sendEvent('audio_complete', { totalChunks: 1 });
        sendEvent('response_complete', { durationMs: Date.now() - startTime });
        res.end();
        return;
    }
    // 2. Long-term contextual memory retrieval (< 35 ms)
    const healthContext = await healthMemoryEngine_js_1.HealthMemoryEngine.getRelevantContext(effectiveUserId, message, activityContext);
    // 3. Asynchronously ingest symptoms without blocking the response path
    healthMemoryEngine_js_1.HealthMemoryEngine.scheduleSymptomIngestion(effectiveUserId, message);
    let cleanHistory = history && Array.isArray(history) && history.length > 0
        ? openerBudget_js_1.OpenerBudget.sanitizeHistory(history.slice(-10), userName)
            .map((h) => ({
            role: h.role === 'coach' ? 'assistant' : h.role,
            content: (h.content || h.text || '').trim(),
        }))
            .filter((h) => h.content.length > 0)
        : [];
    // Recover recent voice call transcript turns when a live call stream omits client history
    if (cleanHistory.length === 0 && effectiveVoiceCallId) {
        const memTurns = index_js_1.db.getCallSession(effectiveVoiceCallId)?.transcript || [];
        if (memTurns.length > 0) {
            cleanHistory = memTurns
                .slice(-8)
                .map((t) => ({
                role: t.speaker === 'coach' || t.role === 'agent' ? 'assistant' : 'user',
                content: String(t.text || '').trim(),
            }))
                .filter((t) => t.content.length > 0);
        }
        else if (pool) {
            try {
                const tRes = await pool.query(`SELECT role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index DESC LIMIT 8;`, [effectiveVoiceCallId]);
                const rows = [...tRes.rows].reverse();
                cleanHistory = rows
                    .map((r) => ({
                    role: r.role === 'agent' ? 'assistant' : 'user',
                    content: String(r.text || '').trim(),
                }))
                    .filter((t) => t.content.length > 0);
            }
            catch { }
        }
        if (cleanHistory.length > 0 &&
            cleanHistory[cleanHistory.length - 1].role === 'user' &&
            cleanHistory[cleanHistory.length - 1].content === message.trim()) {
            cleanHistory.pop();
        }
    }
    // 3b. If user asked Coach to recommend exercises / create a workout plan, build a real Workout Activity
    let generatedWorkout = null;
    if (effectiveUserId && (0, workoutPlanService_js_1.isWorkoutCreationRequest)(message)) {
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
    // 3c. Extract & log meals (with button clarification for uncounted staples) and sleep times
    let convLog = {
        promptDirective: '',
    };
    if (effectiveUserId && !generatedWorkout) {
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
    const { workoutForCard, workoutDirective, customStyleRule } = buildWorkoutPromptMeta(generatedWorkout, message);
    const effectiveStyleRule = customStyleRule || convLog.customStyleRule || undefined;
    const uiCardMode = workoutForCard ? 'workout' : convLog.mealClarification ? 'meal_clarification' : undefined;
    const exerciseCatalog = (0, curated3dIds_js_1.getAllowed3DExerciseCatalogPromptSnippet)(message);
    const extraDirective = [workoutDirective, convLog.promptDirective].filter(Boolean).join('\n') || undefined;
    const packInput = buildVoiceRouteCoachInput({
        healthContext,
        userName,
        conditions: user?.knownConditions || [],
        activityContext,
        cleanHistory,
        exerciseCatalog,
    });
    // 4. Construct Coach Mack System Prompt v2 with live user_context + memory
    const systemPrompt = promptFragments_js_1.PromptFragmentsBuilder.buildSharedPrompt(packInput, {
        channel: effectiveVoiceCallId ? 'voice' : 'chat',
        lang: packInput.profile.language || 'hinglish',
        userMessage: message,
        openerAllowed,
        recentOpener: recentOpeners,
        hasWorkoutCard: Boolean(workoutForCard),
        uiCardMode,
        customStyleRule: effectiveStyleRule,
        extraDirective,
        exerciseCatalog,
    });
    const isWeeklySummary = (0, promptFragments_js_1.isWeeklySummaryRequest)(message);
    let totalAudioChunks = 0;
    const ttsBuffer = new sarvamService_js_1.SentenceTTSBuffer((chunk) => {
        totalAudioChunks++;
        sendEvent('audio_chunk', chunk);
    }, 'shubh');
    let fullGeneratedText = '';
    const streamFilter = new openerBudget_js_1.StreamingOpenerFilter({
        sessionId: sessionKey,
        userName,
        path: '/chat/stream',
        lang: 'hi',
        onToken: (filteredToken) => {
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
                maxTokens: workoutForCard || convLog.mealClarification ? 65 : isWeeklySummary ? 260 : undefined,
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
                        maxOutputTokens: workoutForCard || convLog.mealClarification ? 80 : isWeeklySummary ? 280 : 220,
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
    // Per instruction: No default fallback messages. Report error clearly.
    if (!fullGeneratedText.trim()) {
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
    if (effectiveUserId && finalCoachText) {
        await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
            userId: effectiveUserId,
            speaker: 'coach',
            text: finalCoachText,
            messageId: coachMessageId,
            sessionId,
            provider: sarvamSuccess ? 'sarvam' : 'gemini',
            metadata: {
                ...(workoutForCard
                    ? {
                        workoutActivity: workoutForCard,
                        actionLink: {
                            type: 'open_workout',
                            label: 'Start Guided Workout',
                            workoutId: workoutForCard.id,
                        },
                    }
                    : {}),
                ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
                suggestions,
            },
        });
    }
    sendEvent('text_complete', {
        fullText: finalCoachText,
        suggestions,
        workoutActivity: workoutForCard,
        ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
        ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
        ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
    });
    await ttsBuffer.flush();
    sendEvent('audio_complete', { totalChunks: totalAudioChunks });
    sendEvent('response_complete', { durationMs: Date.now() - startTime });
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
        if (canonicalUserId) {
            await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                userId: canonicalUserId,
                speaker: 'user',
                text: message,
                messageId: userMessageId,
                sessionId,
            });
        }
        if (canonicalUserId && client_state) {
            const localDate = client_state.local_date || new Date().toISOString().slice(0, 10);
            await bulkSyncService_js_1.BulkSyncService.upsertClientState(canonicalUserId, localDate, client_state).catch((err) => {
                console.warn('[VoiceRoutes/Chat] client_state upsert warning:', err?.message);
            });
        }
        let dbName = '';
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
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
        const effectiveVoiceCallId = req.body.callId || (typeof sessionId === 'string' && sessionId.startsWith('call_') ? sessionId : undefined);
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
                await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                    userId: canonicalUserId,
                    speaker: 'coach',
                    text: safetyReply,
                    messageId: coachMessageId,
                    sessionId,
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
        // Check if user requested a workout plan / exercise recommendation
        let generatedWorkout = null;
        if (canonicalUserId && (0, workoutPlanService_js_1.isWorkoutCreationRequest)(message)) {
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
        let convLog = {
            promptDirective: '',
        };
        if (canonicalUserId && !generatedWorkout) {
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
        const extraDirective = [memoryDirective, workoutDirective, convLog.promptDirective].filter(Boolean).join('\n') || undefined;
        const exerciseCatalog = (0, curated3dIds_js_1.getAllowed3DExerciseCatalogPromptSnippet)(message);
        const uiCardMode = workoutForCard ? 'workout' : convLog.mealClarification ? 'meal_clarification' : undefined;
        const effectiveStyleRule = customStyleRule || convLog.customStyleRule || undefined;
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
                hasWorkoutCard: Boolean(workoutForCard || convLog.mealClarification),
                contextPack: healthContext.contextPack,
                pastSessionNotes: healthContext.pastSessionNotes,
                openLoops: healthContext.openLoops,
                labReportsSummary: healthContext.labReportsSummary,
                exerciseCatalog,
                uiCardMode,
                customStyleRule: effectiveStyleRule,
                extraDirective,
                channel: callId ? 'voice' : 'chat',
            });
            if (sarvamResult) {
                const finalSuggestions = [];
                if (canonicalUserId && sarvamResult.text) {
                    await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                        userId: canonicalUserId,
                        speaker: 'coach',
                        text: sarvamResult.text,
                        messageId: coachMessageId,
                        sessionId,
                        provider: 'sarvam',
                        metadata: {
                            ...(workoutForCard
                                ? {
                                    workoutActivity: workoutForCard,
                                    actionLink: {
                                        type: 'open_workout',
                                        label: 'Start Guided Workout',
                                        workoutId: workoutForCard.id,
                                    },
                                }
                                : {}),
                            ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                            ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                            ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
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
                    ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                    ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                    ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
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
                hasWorkoutCard: Boolean(workoutForCard),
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
        if (canonicalUserId && finalReply) {
            await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                userId: canonicalUserId,
                speaker: 'coach',
                text: finalReply,
                messageId: coachMessageId,
                sessionId,
                provider: 'gemini',
                metadata: {
                    ...(workoutForCard
                        ? {
                            workoutActivity: workoutForCard,
                            actionLink: {
                                type: 'open_workout',
                                label: 'Start Guided Workout',
                                workoutId: workoutForCard.id,
                            },
                        }
                        : {}),
                    ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
                    ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
                    ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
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
            ...(convLog.mealClarification ? { mealClarification: convLog.mealClarification } : {}),
            ...(convLog.loggedMeal ? { loggedMeal: convLog.loggedMeal } : {}),
            ...(convLog.loggedSleep ? { loggedSleep: convLog.loggedSleep } : {}),
        });
    }
    catch (err) {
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
        let dbName = '';
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool && userId) {
            try {
                const pRes = await pool.query('SELECT name FROM profiles WHERE id = $1 LIMIT 1;', [userId]);
                if (pRes.rows[0]?.name)
                    dbName = pRes.rows[0].name.split(' ')[0];
            }
            catch { }
        }
        const user = userId ? index_js_1.db.getUser(userId) : null;
        const resolvedUserName = incomingUserName?.trim() || dbName || (user?.name ? user.name.split(' ')[0] : '');
        const userName = resolvedUserName && resolvedUserName !== 'Friend' ? resolvedUserName : '';
        if (!audioBase64) {
            res.status(400).json({ error: 'audioBase64 is required' });
            return;
        }
        // Authoritative server-side mode resolution (ignores any client-forced mode)
        const isLegacySyntheticInMem = (!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_2.config.privacy.syntheticDataMode && userId.startsWith('usr_')) ||
            (!pool && index_js_2.config.privacy.syntheticDataMode);
        const modeResolution = isLegacySyntheticInMem
            ? { mode: 'normal', signupProfile: null, healthProfile: null, session: null }
            : await sessionService_js_1.OnboardingSessionService.resolveCallMode(userId);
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
        // Call Limit Enforcement keyed on calls.started_at & callMode (600/720s for ALL onboarding calls; 360/480s normal)
        const isCrisis = Boolean(req.body.isCrisis || (req.body.conditions && req.body.conditions.includes('crisis')));
        let callStartedAt = new Date();
        let isAlreadyEnded = false;
        const effectiveCallId = callId || `call_${userId}_audio`;
        if (effectiveCallId) {
            await callService_js_1.CallService.createOrGetCall({
                callId: effectiveCallId,
                userId,
                channel: 'app',
                purpose: 'checkin',
                callMode,
            });
            if (!isLegacySyntheticInMem &&
                (callMode === 'onboarding_new' || callMode === 'onboarding_resume') &&
                !modeResolution.session?.active_call_id) {
                await sessionService_js_1.OnboardingSessionService.startOrResumeSession(userId, effectiveCallId);
            }
        }
        const memSession = callId ? index_js_1.db.getCallSession(callId) : undefined;
        if (memSession?.startedAt) {
            callStartedAt = new Date(memSession.startedAt);
            if (memSession.status === 'completed') {
                isAlreadyEnded = true;
            }
        }
        if (pool && userId && callId) {
            try {
                const callRow = await pool.query('SELECT started_at, status FROM calls WHERE id = $1 LIMIT 1;', [callId]);
                if (callRow.rows[0]?.started_at) {
                    callStartedAt = new Date(callRow.rows[0].started_at);
                    if (callRow.rows[0].status === 'completed') {
                        isAlreadyEnded = true;
                    }
                }
            }
            catch { }
        }
        const completedCallsCount = await callService_js_1.CallService.getCompletedCallsCount(userId);
        const limitDecision = callLimitEnforcer_js_1.CallLimitEnforcer.evaluateLimits({
            callStartedAt,
            completedCallsCount,
            callMode,
            isCrisis,
            isAlreadyEnded,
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
        const audioBuffer = Buffer.from(audioBase64, 'base64');
        console.log(`[VoiceRoutes/AudioTurn] Received audio chunk (${audioBuffer.length} bytes, ${mimeType})`);
        // 1. Indian Spoken Speech-to-Text via Sarvam Saaras v3
        let userTranscript = '';
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            userTranscript = await sarvamService_js_1.SarvamService.transcribeAudio(audioBuffer, mimeType);
        }
        userTranscript = (userTranscript || '').trim();
        console.log(`[VoiceRoutes/AudioTurn] Transcribed text in ${Date.now() - turnStart}ms: "${userTranscript}"`);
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
            if (sarvamService_js_1.SarvamService.isConfigured() && onbResult.coachReply) {
                audioReplyOnb = await sarvamService_js_1.SarvamService.synthesizeSpeech(onbResult.coachReply, 'shubh');
                if (audioReplyOnb) {
                    const audioId = `turn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                    generatedAudioCache.set(audioId, {
                        buffer: Buffer.from(audioReplyOnb, 'base64'),
                        createdAt: Date.now(),
                    });
                    audioUrlOnb = `/api/voice/audio/${audioId}.wav`;
                }
            }
            res.json({
                userTranscript,
                coachReply: onbResult.coachReply,
                audioBase64: audioReplyOnb,
                audioUrl: audioUrlOnb,
                audioMime: 'audio/wav',
                provider: 'sarvam',
                mode: callMode,
                isEcho: false,
                wrap_up: onbResult.wrap_up,
                end: onbResult.end,
                completed: onbResult.completed,
                state: onbResult.state,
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
            if (sarvamService_js_1.SarvamService.isConfigured()) {
                audioBase64Reply = await sarvamService_js_1.SarvamService.synthesizeSpeech(safetyReply);
            }
            res.json({
                userTranscript,
                coachReply: safetyReply,
                audioBase64: audioBase64Reply,
                audioMime: 'audio/wav',
                provider: 'safety_guard',
                isEcho: false,
                wrap_up: limitDecision.wrap_up,
                end: limitDecision.end,
            });
            return;
        }
        // 5. Context Retrieval and Background Symptom Ingestion
        const healthContext = await healthMemoryEngine_js_1.HealthMemoryEngine.getRelevantContext(userId, userTranscript);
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
        // Recover call transcript context if client did not send history (multi-turn call food clarification)
        if (cleanHistory.length === 0 && callId) {
            const memTurns = index_js_1.db.getCallSession(callId)?.transcript || [];
            if (memTurns.length > 1) {
                cleanHistory = memTurns.slice(-9, -1).map((t) => ({
                    role: t.speaker === 'coach' || t.role === 'agent' ? 'assistant' : 'user',
                    content: String(t.text || '').trim(),
                })).filter((t) => t.content.length > 0);
            }
            else if (pool) {
                try {
                    const tRes = await pool.query(`SELECT role, text FROM call_transcript_turns WHERE call_id = $1 ORDER BY turn_index DESC LIMIT 9;`, [callId]);
                    const rows = [...tRes.rows].reverse();
                    if (rows.length > 1) {
                        cleanHistory = rows.slice(0, -1).map((r) => ({
                            role: r.role === 'agent' ? 'assistant' : 'user',
                            content: String(r.text || '').trim(),
                        })).filter((t) => t.content.length > 0);
                    }
                }
                catch { }
            }
        }
        // 5b. Extract & log food/sleep mentioned on call into Postgres + app state
        let convLog = {
            promptDirective: '',
        };
        if (userId) {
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
                labReportsSummary: healthContext.labReportsSummary,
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
        // 9. Neural Speech Synthesis via Sarvam Bulbul (Shubh)
        let audioReplyBase64;
        let audioUrl;
        if (sarvamService_js_1.SarvamService.isConfigured()) {
            audioReplyBase64 = await sarvamService_js_1.SarvamService.synthesizeSpeech(coachReply, 'shubh');
            if (audioReplyBase64) {
                const audioId = `turn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                generatedAudioCache.set(audioId, {
                    buffer: Buffer.from(audioReplyBase64, 'base64'),
                    createdAt: Date.now(),
                });
                audioUrl = `/api/voice/audio/${audioId}.wav`;
            }
        }
        console.log(`[VoiceRoutes/AudioTurn] Completed full turn in ${Date.now() - turnStart}ms. Coach: "${coachReply}"`);
        res.json({
            userTranscript,
            coachReply,
            audioBase64: audioReplyBase64,
            audioUrl,
            audioMime: 'audio/wav',
            provider: 'sarvam',
            isEcho: false,
            wrap_up: limitDecision.wrap_up,
            end: limitDecision.end,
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

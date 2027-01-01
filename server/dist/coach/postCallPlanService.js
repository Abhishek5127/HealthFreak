"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostCallPlanService = void 0;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const index_js_1 = require("../db/index.js");
const postCallExtraction_js_1 = require("./postCallExtraction.js");
const sarvamService_js_1 = require("../services/sarvamService.js");
const workoutPlanService_js_1 = require("../exercises/workoutPlanService.js");
const mealRecommendationService_js_1 = require("../nutrition/mealRecommendationService.js");
const chatPersistenceService_js_1 = require("../services/chatPersistenceService.js");
const masterPlanService_js_1 = require("../plans/masterPlanService.js");
const conversationalLoggingService_js_1 = require("../services/conversationalLoggingService.js");
const mealRecommendationService_js_2 = require("../nutrition/mealRecommendationService.js");
const coachActionService_js_1 = require("../services/coachActionService.js");
const jobMemoryStore = new Map();
const inflightByCallId = new Map();
function formatStatusLabel(types) {
    const hasW = types.includes('workout');
    const hasM = types.includes('meal');
    if (hasW && hasM)
        return 'Generating workout & meal plan';
    if (hasW)
        return 'Generating workout plan';
    if (hasM)
        return 'Generating meal plan';
    return '';
}
function heuristicDetectPostCallPlanIntent(turns) {
    const userText = turns
        .filter((t) => t.role === 'user')
        .map((t) => t.text)
        .join(' \n ')
        .trim();
    const coachText = turns
        .filter((t) => t.role === 'agent')
        .map((t) => t.text)
        .join(' \n ')
        .trim();
    const lowerU = userText.toLowerCase();
    const lowerC = coachText.toLowerCase();
    const workoutAskRe = /\b(send|share|give|make|create|build|prepare|suggest|recommend|bhej|bhejo|bhej\s*dena|de\s*do|bana|banao|batao|chahiye)\b.{0,55}\b(workout|exercise|exercises|training|routine|split|forearms?|biceps?|triceps?|chest|legs?|back|abs|core|shoulders?|cardio|stretch\w*|mobility|flexib\w*|yoga|asana|meditat\w*|pranayam\w*|breath(?:ing|work)?|mindful\w*|athletic\w*|agility|fitness\s+plan)\b|\b(workout|exercise|routine|yoga|meditation|pranayama|stretching|mobility|athletic|forearms?|biceps?|triceps?|chest|legs?|back|abs|core|shoulders?)\b.{0,45}\b(plan|send|bhej|bhejo|chahiye|banana|bana|suggest|after\s+call|in\s+chat|chat\s+(?:mein|me|par|pe))\b/i;
    const coachPromisedWorkoutRe = /\b(workout\s*(?:plan|routine|card)?|exercises?)\b.{0,45}\b(chat\s*(?:mein|me)|bhej\s*(?:dunga|doonga|rah[ai])|send(?:ing)?|ready)\b/i;
    const pastMealLogOnlyRe = /^(?:i\s+(?:just\s+)?(?:ate|had|finished|consumed|drank)|maine\s+.*?(?:khaya|khayi|piya)|slept\s+(?:from|at)|soya\s+tha)\b/i;
    const mealAskRe = /\b(send|share|give|make|create|build|prepare|suggest|recommend|bhej|bhejo|bhej\s*dena|de\s*do|bana|banao|batao|chahiye)\b.{0,55}\b(diet|meal\s*plan|food\s*plan|nutrition\s*plan|eating\s*plan|meals?|khana|breakfast|lunch|dinner|snacks?|nashta|protein\s*(?:diet|meals?|plan)|diet\s*chart)\b|\b(diet|meal|food|nutrition|breakfast|lunch|dinner|high[- ]?protein)\b.{0,45}\b(plan|chart|send|bhej|bhejo|chahiye|banana|bana|suggest|after\s+call|in\s+chat|chat\s+(?:mein|me|par|pe))\b|\b(?:what\s+should\s+i\s+eat|kya\s+kha(?:u|un|na))\b/i;
    const coachPromisedMealRe = /\b(diet|meal\s*(?:plan|chart)?|nutrition\s*plan)\b.{0,45}\b(chat\s*(?:mein|me)|bhej\s*(?:dunga|doonga|rah[ai])|send(?:ing)?|ready)\b/i;
    const individualUserLines = turns.filter((t) => t.role === 'user').map((t) => t.text.trim());
    const nonLogUserLines = individualUserLines.filter((line) => !pastMealLogOnlyRe.test(line));
    const combinedIntentText = nonLogUserLines.join(' ');
    const wantsWorkout = workoutAskRe.test(lowerU) ||
        workoutAskRe.test(combinedIntentText.toLowerCase()) ||
        coachPromisedWorkoutRe.test(lowerC);
    const wantsMeal = mealAskRe.test(combinedIntentText.toLowerCase()) ||
        (/\b(diet\s*plan|meal\s*plan|diet\s*chart|kya\s+kha(?:u|un))\b/i.test(lowerU)) ||
        coachPromisedMealRe.test(lowerC);
    const situationSnippets = individualUserLines.slice(-6).join(' | ');
    const isFullPlan = /\b(full\s+(?:plan|diet|routine)|whole\s+day|weekly\s+plan|daily\s+plan|chart|complete\s+(?:diet|workout))\b/i.test(lowerU);
    return {
        wantsWorkoutPlan: wantsWorkout,
        workoutRequestText: wantsWorkout
            ? nonLogUserLines.slice(-4).join('. ') || 'Personalized workout plan based on call discussion'
            : '',
        wantsMealPlan: wantsMeal,
        mealRequestText: wantsMeal
            ? nonLogUserLines.slice(-4).join('. ') || 'Personalized diet & meal plan based on call discussion'
            : '',
        callSituationSummary: situationSnippets || 'Requested after voice coaching call.',
        isFullPlanOverhaul: isFullPlan,
    };
}
function collectCombinedCallTurns(callId, dbTurns) {
    const merged = [...dbTurns];
    const session = index_js_1.db.getCallSession(callId);
    if (session?.transcript?.length) {
        const existingKeys = new Set(merged.map((t) => `${t.role}:${t.text.trim().toLowerCase()}`));
        let nextIdx = merged.length > 0 ? merged[merged.length - 1].turnIndex + 1 : 1;
        for (const st of session.transcript) {
            const role = st?.speaker === 'user' || st?.role === 'user' ? 'user' : 'agent';
            const txt = String(st?.text || '').trim();
            if (!txt)
                continue;
            const key = `${role}:${txt.toLowerCase()}`;
            if (!existingKeys.has(key)) {
                existingKeys.add(key);
                merged.push({
                    callId,
                    userId: session.userId,
                    turnIndex: nextIdx++,
                    role,
                    text: txt,
                    createdAt: new Date(st?.timestamp || Date.now()),
                });
            }
        }
    }
    return merged;
}
class PostCallPlanService {
    static async saveJob(job) {
        job.updatedAt = new Date().toISOString();
        jobMemoryStore.set(job.callId, job);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return;
        try {
            await supabaseClient_js_1.SupabaseDb.ensurePostCallPlanJobsTable();
            await pool.query(`INSERT INTO public.post_call_plan_jobs (
           call_id, user_id, status, requested_types, status_label, request_summary,
           workout_message_id, meal_message_id, error_text, created_at, updated_at, completed_at
         ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, NOW(), NOW(), $10)
         ON CONFLICT (call_id) DO UPDATE SET
           status = EXCLUDED.status,
           requested_types = EXCLUDED.requested_types,
           status_label = EXCLUDED.status_label,
           request_summary = COALESCE(EXCLUDED.request_summary, public.post_call_plan_jobs.request_summary),
           workout_message_id = COALESCE(EXCLUDED.workout_message_id, public.post_call_plan_jobs.workout_message_id),
           meal_message_id = COALESCE(EXCLUDED.meal_message_id, public.post_call_plan_jobs.meal_message_id),
           error_text = EXCLUDED.error_text,
           updated_at = NOW(),
           completed_at = COALESCE(EXCLUDED.completed_at, public.post_call_plan_jobs.completed_at);`, [
                job.callId,
                job.userId,
                job.status,
                JSON.stringify(job.requestedTypes),
                job.statusLabel,
                job.requestSummary || null,
                job.workoutMessageId || null,
                job.mealMessageId || null,
                job.errorText || null,
                job.completedAt || null,
            ]);
        }
        catch (err) {
            console.warn('[PostCallPlanService] saveJob warning:', err?.message);
        }
    }
    static async getJobStatusForUser(userId, callId) {
        if (callId) {
            const mem = jobMemoryStore.get(callId);
            if (mem && (!userId || mem.userId === userId))
                return mem;
        }
        if (userId) {
            // Check latest active in-memory job for user (last 3 min)
            const now = Date.now();
            let latestMem = null;
            for (const j of jobMemoryStore.values()) {
                if (j.userId !== userId)
                    continue;
                const ageMs = now - new Date(j.updatedAt).getTime();
                if (ageMs <= 180_000) {
                    if (!latestMem || new Date(j.updatedAt) > new Date(latestMem.updatedAt)) {
                        latestMem = j;
                    }
                }
            }
            if (latestMem && (latestMem.status === 'processing' || latestMem.status === 'pending')) {
                return latestMem;
            }
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool || !userId)
            return null;
        try {
            await supabaseClient_js_1.SupabaseDb.ensurePostCallPlanJobsTable();
            const res = callId
                ? await pool.query(`SELECT * FROM public.post_call_plan_jobs WHERE call_id = $1 AND user_id = $2 LIMIT 1;`, [callId, userId])
                : await pool.query(`SELECT * FROM public.post_call_plan_jobs
             WHERE user_id = $1 AND updated_at >= NOW() - INTERVAL '3 minutes'
             ORDER BY updated_at DESC LIMIT 1;`, [userId]);
            const r = res.rows[0];
            if (!r)
                return null;
            const dto = {
                callId: r.call_id,
                userId: r.user_id,
                status: r.status,
                requestedTypes: Array.isArray(r.requested_types) ? r.requested_types : [],
                statusLabel: r.status_label || formatStatusLabel(Array.isArray(r.requested_types) ? r.requested_types : []),
                requestSummary: r.request_summary || undefined,
                workoutMessageId: r.workout_message_id || undefined,
                mealMessageId: r.meal_message_id || undefined,
                errorText: r.error_text || undefined,
                createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
                updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
                completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : undefined,
            };
            jobMemoryStore.set(dto.callId, dto);
            return dto;
        }
        catch (err) {
            console.warn('[PostCallPlanService] getJobStatusForUser warning:', err?.message);
            return null;
        }
    }
    /**
     * Fast synchronous/low-latency pre-scan called right when the user cuts a call so
     * the chat UI immediately knows to display the 3-dot waving "Generating ... plan" indicator.
     */
    static async preScanAndTrigger(callId, userId) {
        if (!callId)
            return null;
        const existing = await this.getJobStatusForUser(userId || '', callId);
        if (existing && (existing.status === 'processing' || existing.status === 'completed')) {
            return existing;
        }
        const session = index_js_1.db.getCallSession(callId);
        const resolvedUserId = userId || session?.userId || '';
        if (!resolvedUserId)
            return null;
        // Skip post-call chat plan delivery during active onboarding calls
        const isOnboarding = await this.isCallOnboarding(callId);
        if (isOnboarding)
            return null;
        const dbTurns = await (0, postCallExtraction_js_1.getCallTranscriptTurns)(callId).catch(() => []);
        const turns = collectCombinedCallTurns(callId, dbTurns);
        const guess = heuristicDetectPostCallPlanIntent(turns);
        const types = [];
        if (guess.wantsWorkoutPlan)
            types.push('workout');
        if (guess.wantsMealPlan)
            types.push('meal');
        if (types.length > 0) {
            const nowIso = new Date().toISOString();
            const job = {
                callId,
                userId: resolvedUserId,
                status: 'processing',
                requestedTypes: types,
                statusLabel: formatStatusLabel(types),
                requestSummary: guess.callSituationSummary.slice(0, 280),
                createdAt: nowIso,
                updatedAt: nowIso,
            };
            await this.saveJob(job);
            void this.processEndedCall(callId, resolvedUserId);
            return job;
        }
        // Even if regex missed subtle phrasing (e.g. mixed Hindi-English idioms), kick off async analyzer
        // silently without showing a premature spinner unless LLM confirms a plan was requested.
        if (turns.length > 0) {
            void this.processEndedCall(callId, resolvedUserId);
        }
        return null;
    }
    static async isCallOnboarding(callId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return false;
        try {
            const res = await pool.query(`SELECT call_mode FROM public.calls WHERE id = $1 LIMIT 1;`, [callId]);
            const mode = String(res.rows[0]?.call_mode || '');
            return mode === 'onboarding_new' || mode === 'onboarding_resume';
        }
        catch {
            return false;
        }
    }
    static async extractIntentWithLlm(turns, heuristic) {
        if (turns.length === 0)
            return heuristic;
        const convo = turns
            .slice(-24)
            .map((t) => `${t.role === 'user' ? 'User' : 'Coach'}: ${t.text}`)
            .join('\n');
        const sys = `You analyze completed fitness/nutrition voice calls and return ONLY strict JSON (no markdown).`;
        const prompt = `Analyze this voice call transcript between User and Coach Mack.
Did the User ask Coach Mack to send/create/suggest a WORKOUT plan/routine or a MEAL/DIET plan (or did Coach Mack promise to send one after the call / in the app chat)?

Transcript:
${convo}

Rules:
- Distinguish LOGGING past intake ("I ate 2 rotis", "I slept 6 hours", "I walked 20 min") vs REQUESTING a workout or meal/diet plan ("send me a diet plan", "kya khau", "kal ke liye workout plan bhej do", "forearms ke liye exercise bhej do").
- Extract ALL user situations, constraints, preferences, timings, injuries, fatigue, pain, skipped meals, budget, dislikes (e.g. "don't want dal chawal") mentioned on this call into callSituationSummary.
- Set wantsWorkoutPlan=true ONLY if user requested or Coach agreed to provide a workout routine/plan.
- Set wantsMealPlan=true ONLY if user requested or Coach agreed to provide meal suggestions or a diet plan.

Return JSON:
{
  "wantsWorkoutPlan": false,
  "workoutRequestText": "",
  "wantsMealPlan": false,
  "mealRequestText": "",
  "callSituationSummary": "",
  "isFullPlanOverhaul": false
}`;
        try {
            const rawJson = await sarvamService_js_1.SarvamService.generateStructuredJson(sys, prompt);
            if (rawJson) {
                const cleaned = rawJson
                    .replace(/^```(?:json)?/i, '')
                    .replace(/```$/i, '')
                    .trim();
                const s = cleaned.indexOf('{');
                const e = cleaned.lastIndexOf('}');
                if (s !== -1 && e > s) {
                    const parsed = JSON.parse(cleaned.slice(s, e + 1));
                    return {
                        wantsWorkoutPlan: Boolean(parsed.wantsWorkoutPlan || heuristic.wantsWorkoutPlan),
                        workoutRequestText: String(parsed.workoutRequestText || heuristic.workoutRequestText || '').trim(),
                        wantsMealPlan: Boolean(parsed.wantsMealPlan || heuristic.wantsMealPlan),
                        mealRequestText: String(parsed.mealRequestText || heuristic.mealRequestText || '').trim(),
                        callSituationSummary: String(parsed.callSituationSummary || heuristic.callSituationSummary || '').trim(),
                        isFullPlanOverhaul: Boolean(parsed.isFullPlanOverhaul || heuristic.isFullPlanOverhaul),
                    };
                }
            }
        }
        catch (err) {
            console.warn('[PostCallPlanService] LLM intent extraction warning:', err?.message);
        }
        return heuristic;
    }
    /**
     * Main idempotent algorithm executed after a voice call cuts:
     * - Gathers call transcript + call situations
     * - Sets processing state immediately so Coach Chat displays waving 3-dot animation
     * - Runs personalized Workout & Nutrition generation respecting body state + situations
     * - Persists interactive UI cards into Coach Chat (`conversation_messages`)
     * - Marks job completed
     */
    static async processEndedCall(callId, userId) {
        if (!callId || !userId)
            return null;
        const existingInflight = inflightByCallId.get(callId);
        if (existingInflight) {
            return existingInflight;
        }
        const work = (async () => {
            const existingDone = await this.getJobStatusForUser(userId, callId);
            if (existingDone?.status === 'completed') {
                return existingDone;
            }
            if (await this.isCallOnboarding(callId)) {
                return null;
            }
            // Retrieve call turns (wait briefly only if zero turns present yet while LiveKit flushes)
            let dbTurns = await (0, postCallExtraction_js_1.getCallTranscriptTurns)(callId).catch(() => []);
            let turns = collectCombinedCallTurns(callId, dbTurns);
            if (turns.length === 0) {
                await new Promise((r) => setTimeout(r, 900));
                dbTurns = await (0, postCallExtraction_js_1.getCallTranscriptTurns)(callId).catch(() => []);
                turns = collectCombinedCallTurns(callId, dbTurns);
            }
            if (turns.length === 0) {
                const skippedJob = {
                    callId,
                    userId,
                    status: 'skipped',
                    requestedTypes: [],
                    statusLabel: '',
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    completedAt: new Date().toISOString(),
                };
                await this.saveJob(skippedJob);
                return skippedJob;
            }
            const heuristic = heuristicDetectPostCallPlanIntent(turns);
            const intent = await this.extractIntentWithLlm(turns, heuristic);
            // Avoid double-sending a WorkoutCard if the voice agent already called suggest_workout cleanly
            // during this exact call window AND user didn't explicitly ask for it after call
            let workoutAlreadyCreatedInCall = false;
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            const userAllTextLower = turns
                .filter((t) => t.role === 'user')
                .map((t) => t.text.toLowerCase())
                .join(' ');
            const askedAfterCallExplicit = /\b(after\s+(?:the\s+)?call|call\s+(?:ke\s+baad|cut)|in\s+chat|chat\s+(?:mein|me)|send\s+me|bhej\s*do|bhej\s*dena)\b/i.test(userAllTextLower);
            if (pool && intent.wantsWorkoutPlan && !askedAfterCallExplicit) {
                try {
                    const callTimeRes = await pool.query(`SELECT started_at FROM public.calls WHERE id = $1 LIMIT 1;`, [callId]);
                    const startedAt = callTimeRes.rows[0]?.started_at;
                    if (startedAt) {
                        const wRes = await pool.query(`SELECT id FROM public.workout_activities
               WHERE user_id = $1 AND source IN ('voice_coach', 'ai_coach') AND created_at >= $2
               LIMIT 1;`, [userId, startedAt]);
                        workoutAlreadyCreatedInCall = Boolean(wRes.rows[0]?.id);
                    }
                }
                catch { }
            }
            // Check if this post-call workout message was already saved earlier
            const workoutMsgId = `msg_postcall_workout_${callId}`;
            const mealMsgId = `msg_postcall_meal_${callId}`;
            const needWorkout = intent.wantsWorkoutPlan && (!workoutAlreadyCreatedInCall || askedAfterCallExplicit);
            const needMeal = intent.wantsMealPlan;
            const requestedTypes = [];
            if (needWorkout)
                requestedTypes.push('workout');
            if (needMeal)
                requestedTypes.push('meal');
            // Fallback safety net: scan individual user turns for missed sleep or explicitly eaten intake,
            // strictly skipping turns that asked for a meal plan or negated eating ("haven't eaten yet").
            let callAlreadyLoggedMeal = false;
            if (pool) {
                try {
                    const callStartRes = await pool.query(`SELECT started_at FROM public.calls WHERE id = $1 LIMIT 1;`, [callId]);
                    const startedAt = callStartRes.rows[0]?.started_at;
                    if (startedAt) {
                        const mRes = await pool.query(`SELECT id FROM public.meals
               WHERE user_id = $1 AND meal_source IN ('voice_report', 'voice_followup') AND created_at >= $2
               LIMIT 1;`, [userId, startedAt]);
                        callAlreadyLoggedMeal = Boolean(mRes.rows[0]?.id);
                    }
                }
                catch { }
            }
            let handledRoutineCardInLoop = false;
            for (const ut of turns.filter((t) => t.role === 'user')) {
                const turnTxt = ut.text.trim();
                if (!turnTxt)
                    continue;
                const turnIsPlanAsk = (0, mealRecommendationService_js_2.isMealSuggestionRequest)(turnTxt) || heuristicDetectPostCallPlanIntent([ut]).wantsMealPlan;
                const hasSleepMention = /\b(slept|sleep|soya|soyi|went\s+to\s+bed|woke\s+up|utha|uthi)\b/i.test(turnTxt);
                // Execute routine mutations requested during the call (tomorrow workout, breakfast swap, weekly overhaul, coffee week, distance->steps, period, skin type, microbiome swap, meal removal)
                const actionHandled = await coachActionService_js_1.CoachActionService.tryHandleChatMessage({
                    userId,
                    message: turnTxt,
                    cleanHistory: turns.slice(-8).map((t) => ({ role: t.role === 'user' ? 'user' : 'assistant', content: t.text })),
                }).catch(() => null);
                if (actionHandled?.handled && (actionHandled.actionLink || actionHandled.removedMeal || actionHandled.waterPrompt || actionHandled.profileUpdatePrompt || actionHandled.loggedWeight || actionHandled.loggedWorkout)) {
                    if (actionHandled.actionLink?.cardKind === 'workout') {
                        handledRoutineCardInLoop = true;
                    }
                    if (actionHandled.actionLink?.cardKind === 'food') {
                        handledRoutineCardInLoop = true;
                    }
                    await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                        userId,
                        speaker: 'coach',
                        messageId: `msg_postcall_action_${callId}_${Buffer.from(turnTxt).toString('hex').slice(0, 8)}`,
                        provider: 'sarvam',
                        text: actionHandled.actionLink?.cardKind === 'workout'
                            ? 'I updated your Workout Routine from our call — tap below to view that day.'
                            : actionHandled.actionLink?.cardKind === 'food'
                                ? 'I updated your Routine food recommendations from our call — tap below to check them.'
                                : actionHandled.loggedWeight
                                    ? `Logged your weight (${actionHandled.loggedWeight.weightKg} kg) in Weight Tracker from our call.`
                                    : actionHandled.removedMeal
                                        ? `Removed "${actionHandled.removedMeal.mealName}" from your food diary.`
                                        : 'I updated your routine details from our call.',
                        metadata: {
                            ...(actionHandled.waterPrompt ? { waterPrompt: actionHandled.waterPrompt } : {}),
                            ...(actionHandled.profileUpdatePrompt ? { profileUpdatePrompt: actionHandled.profileUpdatePrompt } : {}),
                            ...(actionHandled.loggedWeight ? { loggedWeight: actionHandled.loggedWeight } : {}),
                            ...(actionHandled.loggedWorkout ? { loggedWorkout: actionHandled.loggedWorkout } : {}),
                            ...(actionHandled.removedMeal ? { removedMeal: actionHandled.removedMeal } : {}),
                            ...(actionHandled.actionLink ? { actionLink: actionHandled.actionLink } : {}),
                            ...(actionHandled.routineSyncNeeded ? { routineSyncNeeded: true } : {}),
                            ...(actionHandled.routinePatch ? { routinePatch: actionHandled.routinePatch } : {}),
                        },
                    }).catch(() => { });
                    continue;
                }
                if (turnIsPlanAsk && !hasSleepMention)
                    continue;
                if (callAlreadyLoggedMeal && !hasSleepMention)
                    continue;
                if (conversationalLoggingService_js_1.ConversationalLoggingService.shouldProcessTurn(userId, turnTxt)) {
                    await conversationalLoggingService_js_1.ConversationalLoggingService.processConversationalTurn({
                        userId,
                        message: turnTxt,
                        channel: 'call',
                    }).catch(() => { });
                }
            }
            if (handledRoutineCardInLoop || requestedTypes.length === 0) {
                const skippedJob = {
                    callId,
                    userId,
                    status: 'skipped',
                    requestedTypes: [],
                    statusLabel: '',
                    requestSummary: intent.callSituationSummary.slice(0, 280),
                    createdAt: existingDone?.createdAt || new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    completedAt: new Date().toISOString(),
                };
                await this.saveJob(skippedJob);
                return skippedJob;
            }
            const processingJob = {
                callId,
                userId,
                status: 'processing',
                requestedTypes,
                statusLabel: formatStatusLabel(requestedTypes),
                requestSummary: intent.callSituationSummary.slice(0, 280),
                createdAt: existingDone?.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            await this.saveJob(processingJob);
            const historyForGen = turns.slice(-12).map((t) => ({
                role: t.role === 'user' ? 'user' : 'assistant',
                content: t.text,
            }));
            try {
                const [workoutResult, mealResult] = await Promise.all([
                    needWorkout
                        ? workoutPlanService_js_1.WorkoutPlanService.generateAndSaveWorkoutActivity({
                            userId,
                            userMessage: [intent.workoutRequestText, intent.callSituationSummary]
                                .filter(Boolean)
                                .join(' — '),
                            conversationHistory: historyForGen,
                            source: 'ai_coach',
                        }).catch((err) => {
                            console.warn('[PostCallPlanService] Workout generation error:', err?.message);
                            return null;
                        })
                        : Promise.resolve(null),
                    needMeal
                        ? mealRecommendationService_js_1.MealRecommendationService.generateMealRecommendation({
                            userId,
                            userMessage: intent.mealRequestText || 'Personalized meal plan from call',
                            conversationHistory: historyForGen,
                            callSituationContext: intent.callSituationSummary,
                        }).catch((err) => {
                            console.warn('[PostCallPlanService] Meal generation error:', err?.message);
                            return null;
                        })
                        : Promise.resolve(null),
                ]);
                // Also update MasterPlan in Plan tab if full overhaul requested
                if (intent.isFullPlanOverhaul && (needWorkout || needMeal)) {
                    const masterMode = needWorkout && needMeal
                        ? 'MEAL_AND_WORKOUT'
                        : needMeal
                            ? 'MEAL_GENERATION'
                            : 'WORKOUT_GENERATION';
                    masterPlanService_js_1.MasterPlanService.generatePlan({
                        userId,
                        mode: masterMode,
                        requestNotes: [intent.workoutRequestText, intent.mealRequestText, intent.callSituationSummary]
                            .filter(Boolean)
                            .join(' | '),
                        activate: true,
                    }).catch((e) => console.warn('[PostCallPlanService] MasterPlan background sync warning:', e?.message));
                }
                let savedWorkoutMsgId;
                let savedMealMsgId;
                if (workoutResult && workoutResult.exercises?.length > 0) {
                    await workoutPlanService_js_1.WorkoutPlanService.syncGeneratedWorkoutToTodayRoutine(userId, workoutResult, new Date().toISOString().slice(0, 10), workoutResult.title).catch(() => { });
                    const savedW = await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                        userId,
                        speaker: 'coach',
                        messageId: workoutMsgId,
                        provider: 'sarvam',
                        text: `Here is your personalized workout plan from our call (${workoutResult.title})!`,
                        metadata: {
                            workoutActivity: workoutResult,
                            actionLink: {
                                type: 'check_routine',
                                label: 'Check out routine',
                                workoutId: workoutResult.id,
                                cardKind: 'workout',
                            },
                            routineSyncNeeded: true,
                        },
                    });
                    if (savedW)
                        savedWorkoutMsgId = savedW.id;
                }
                else if (needWorkout && workoutResult?.safetyFlags?.noSafeExercises) {
                    const savedSafety = await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                        userId,
                        speaker: 'coach',
                        messageId: workoutMsgId,
                        provider: 'sarvam',
                        text: workoutResult.safetySummary || 'Based on your call safety profile, workouts are paused until doctor clearance.',
                    });
                    if (savedSafety)
                        savedWorkoutMsgId = savedSafety.id;
                }
                if (mealResult && mealResult.meals?.length > 0) {
                    const savedM = await chatPersistenceService_js_1.ChatPersistenceService.saveMessage({
                        userId,
                        speaker: 'coach',
                        messageId: mealMsgId,
                        provider: 'sarvam',
                        text: mealResult.subtitle
                            ? `Based on our call, I put together your meal plan: ${mealResult.subtitle}`
                            : `Here is your tailored meal plan from our call (${mealResult.title})!`,
                        metadata: {
                            mealRecommendation: mealResult,
                        },
                    });
                    if (savedM)
                        savedMealMsgId = savedM.id;
                }
                const completedJob = {
                    callId,
                    userId,
                    status: 'completed',
                    requestedTypes,
                    statusLabel: formatStatusLabel(requestedTypes),
                    requestSummary: intent.callSituationSummary.slice(0, 280),
                    workoutMessageId: savedWorkoutMsgId,
                    mealMessageId: savedMealMsgId,
                    createdAt: processingJob.createdAt,
                    updatedAt: new Date().toISOString(),
                    completedAt: new Date().toISOString(),
                };
                await this.saveJob(completedJob);
                return completedJob;
            }
            catch (err) {
                const failedJob = {
                    callId,
                    userId,
                    status: 'failed',
                    requestedTypes,
                    statusLabel: formatStatusLabel(requestedTypes),
                    errorText: err?.message || 'Post-call plan generation failed',
                    createdAt: processingJob.createdAt,
                    updatedAt: new Date().toISOString(),
                };
                await this.saveJob(failedJob);
                return failedJob;
            }
        })();
        inflightByCallId.set(callId, work);
        try {
            return await work;
        }
        finally {
            inflightByCallId.delete(callId);
        }
    }
}
exports.PostCallPlanService = PostCallPlanService;

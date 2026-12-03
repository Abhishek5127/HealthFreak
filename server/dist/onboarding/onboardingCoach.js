"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OnboardingAgentTools = void 0;
exports.buildOnboardingSystemPrompt = buildOnboardingSystemPrompt;
exports.buildOnboardingGreeting = buildOnboardingGreeting;
exports.runOnboardingVoiceTurn = runOnboardingVoiceTurn;
const genai_1 = require("@google/genai");
const zod_1 = require("zod");
const index_js_1 = require("../config/index.js");
const promptFragments_js_1 = require("../coach/promptFragments.js");
const sarvamService_js_1 = require("../services/sarvamService.js");
const questions_config_js_1 = require("./questions.config.js");
const sessionService_js_1 = require("./sessionService.js");
const validator_js_1 = require("./validator.js");
let geminiClient = null;
function getGeminiClient() {
    if (!index_js_1.config.gemini.apiKey)
        return null;
    if (!geminiClient) {
        geminiClient = new genai_1.GoogleGenAI({ apiKey: index_js_1.config.gemini.apiKey });
    }
    return geminiClient;
}
const TurnExtractionEnvelopeSchema = zod_1.z.object({
    confirmation_decision: zod_1.z.enum(['yes', 'no', 'none']).default('none'),
    extractions: zod_1.z.array(validator_js_1.LlmExtractionResultSchema).default([]),
    off_topic_note: zod_1.z.string().optional().default(''),
    coach_spoken_reply: zod_1.z.string().optional().default(''),
    user_language: zod_1.z.enum(['en', 'hinglish']).optional(),
});
function extractJsonObject(raw) {
    if (!raw || typeof raw !== 'string')
        return null;
    const trimmed = raw.trim();
    try {
        return JSON.parse(trimmed);
    }
    catch {
        // Strip markdown fences if any
        const fenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        try {
            return JSON.parse(fenced);
        }
        catch {
            const start = fenced.indexOf('{');
            const end = fenced.lastIndexOf('}');
            if (start !== -1 && end > start) {
                try {
                    return JSON.parse(fenced.slice(start, end + 1));
                }
                catch {
                    return null;
                }
            }
            return null;
        }
    }
}
function buildOnboardingSystemPrompt(params) {
    const { name, mode, signupProfile, state } = params;
    const firstName = name?.trim() ? name.trim().split(' ')[0] : 'Friend';
    const primaryGoal = signupProfile?.primary_goal || 'General Fitness';
    const answeredSummary = state.answered.length > 0
        ? state.answered.map((a) => `${a.question_id}(${a.field})=${JSON.stringify(a.value)}`).join('; ')
        : 'None yet';
    const pendingConfStr = state.pendingConfirmation
        ? `${state.pendingConfirmation.question_id}: "${state.pendingConfirmation.prompt}"`
        : 'None';
    const currentQStr = state.currentQuestion
        ? `${state.currentQuestion.id} [attempt ${state.currentQuestion.attempts + 1}/3] (${state.currentQuestion.field}): ${state.currentQuestion.intent}`
        : 'All questions answered';
    const recentTurnsStr = state.recentTurns.length > 0
        ? state.recentTurns.map((t) => `${t.role}: ${t.text}`).join(' | ')
        : 'No prior turns';
    const signupContextLines = signupProfile
        ? `Signup profile already known (NEVER ask again): height_cm=${signupProfile.height_cm ?? 'unknown'}, weight_kg=${signupProfile.weight_kg ?? 'unknown'}, target_weight_kg=${signupProfile.target_weight_kg ?? 'none'}, gender=${signupProfile.gender ?? 'unknown'}, age=${signupProfile.age ?? 'unknown'}.`
        : '';
    return `You are Coach Mack, a warm health coach on a voice call with ${firstName}.
Mode: ${mode}. Goal chosen at signup: ${primaryGoal}.
Already answered (never ask again): ${answeredSummary}.
Pending confirmation: ${pendingConfStr}.
Current question: ${currentQStr}.
Earlier context: ${state.contextSummary}. Last turns: ${recentTurnsStr}.
${signupContextLines}

- Reply in at most 3-4 short sentences. Ask one question at a time.
- Follow the user's language (English or Hinglish).
- Use openers like "Arre ${firstName}" rarely, about once in 20 sentences.
- New call: greet, say it takes a few minutes, ask the current question.
- Resumed call: welcome them back in one line and continue exactly where you stopped. Do not restart, re-introduce yourself at length or repeat answered questions.
- Send every answer to submit_answer. Treat it as saved only if the tool accepts it.
- If rejected, politely explain and ask again.
- Never guess or fill in an answer.
- If the user goes off topic or asks for a plan, answer in one line, say the plan comes after these questions, and return to the question.
- Do not diagnose or prescribe. Do not give calorie or weight-loss numbers during onboarding.
- When the server reports completion, thank them, say the plan is being prepared, and call end_call.
- Safety overrides (higher priority than questionnaire): chest pain/fainting/severe breathlessness right now -> advise calling 112 immediately and pause; self-harm/suicide -> stop questions, give Tele-MANAS 14416 and 112 and advise contacting someone close; disordered eating -> reject extreme target and gently suggest a doctor; pregnancy/recent delivery -> confirm recording in medical_conditions and flag doctor clearance.`;
}
function buildOnboardingGreeting(params) {
    const { name, mode, signupProfile, state } = params;
    const firstName = name?.trim() && name.trim().toLowerCase() !== 'friend' ? name.trim().split(' ')[0] : '';
    const hiName = firstName ? ` ${firstName}` : '';
    if (mode === 'onboarding_resume') {
        const resumeTarget = state.pendingConfirmation?.prompt ||
            state.currentQuestion?.suggested_prompt ||
            'Let us continue with the next quick question.';
        return `Welcome back${hiName}! Let us pick up right where we left off. ${resumeTarget}`;
    }
    const goal = signupProfile?.primary_goal;
    const isNoneGoal = !goal || goal.toLowerCase() === 'none' || goal.toLowerCase().includes('none of the above');
    const firstQPrompt = isNoneGoal
        ? 'Since you picked no specific goal at signup, what main health or fitness outcome would you love to work on first?'
        : `You picked ${goal} at signup—what specifically would you like to change or improve first?`;
    return `Hi${hiName}, I am Coach Mack! This quick onboarding call takes just a few minutes so I can build a safe plan tailored to you. ${firstQPrompt}`;
}
async function runExtractionWithProviders(prompt, customExtractor) {
    if (customExtractor) {
        const raw = await customExtractor(prompt).catch(() => null);
        const parsed = raw ? extractJsonObject(raw) : null;
        const checked = parsed ? TurnExtractionEnvelopeSchema.safeParse(parsed) : null;
        return checked?.success ? checked.data : null;
    }
    // Primary LLM: Sarvam (raw JSON mode without TTS stripping or persona overrides)
    if (sarvamService_js_1.SarvamService.isConfigured()) {
        try {
            const rawJson = await sarvamService_js_1.SarvamService.generateStructuredJson('You are a strict JSON data extractor for a health coaching call. Return ONLY a valid JSON object matching the schema. Do not output markdown fences or conversational text.', prompt);
            if (rawJson) {
                const obj = extractJsonObject(rawJson);
                const checked = obj ? TurnExtractionEnvelopeSchema.safeParse(obj) : null;
                if (checked?.success)
                    return checked.data;
            }
        }
        catch {
            // Fall through to Gemini
        }
    }
    // Secondary LLM: Gemini
    const ai = getGeminiClient();
    if (ai) {
        try {
            const resp = await ai.models.generateContent({
                model: index_js_1.config.gemini.model || 'gemini-3.5-flash-lite',
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                config: {
                    responseMimeType: 'application/json',
                    maxOutputTokens: 700,
                },
            });
            const text = resp.text?.trim() || '';
            const obj = extractJsonObject(text);
            const checked = obj ? TurnExtractionEnvelopeSchema.safeParse(obj) : null;
            if (checked?.success)
                return checked.data;
        }
        catch {
            // Both failed
        }
    }
    return null;
}
function buildExtractionPrompt(params) {
    const { userTranscript, state, signupProfile } = params;
    const schemaCatalog = questions_config_js_1.ONBOARDING_QUESTIONS.map((q) => ({
        id: q.id,
        field: q.field,
        intent: q.intent,
        schema: q.schema,
    }));
    return `Extract structured onboarding data from the user's latest voice utterance.
Return STRICT JSON matching this exact envelope:
{
  "confirmation_decision": "yes" | "no" | "none",
  "extractions": [
    {
      "question_id": "q02",
      "verdict": "valid" | "incomplete" | "unclear" | "off_topic" | "unrealistic" | "contradictory" | "refused",
      "value": {},
      "raw_utterance": "",
      "reason": "",
      "confidence": 0.9
    }
  ],
  "off_topic_note": "",
  "user_language": "en" | "hinglish"
}

Context:
- Pending confirmation question: ${JSON.stringify(state.pendingConfirmation)}
- Current active question: ${JSON.stringify(state.currentQuestion)}
- Already answered IDs (may be overwritten only if user explicitly corrects them): ${JSON.stringify(state.answered.map((a) => a.question_id))}
- Signup profile (do not ask again): ${JSON.stringify(signupProfile)}
- Last 4 turns: ${JSON.stringify(state.recentTurns.slice(-4))}

All 19 question schemas:
${JSON.stringify(schemaCatalog)}

Extraction rules:
1. If pendingConfirmation is present and user agrees ("yes", "haan", "sahi hai", "correct", "right", "ok"), set confirmation_decision="yes".
2. If pendingConfirmation is present and user disagrees ("no", "nahi", "galat"), set confirmation_decision="no" and extract any corrected value if given.
3. One utterance may answer multiple questions (emit one extraction object per answered question_id).
4. Handle English, Hinglish, and Hindi Devanagari speech seamlessly (e.g., "मुझे वजन कम करना है" or "pet kam karna hai" for q01 -> verdict="valid", value="Lose weight / reduce belly fat").
5. Accept concise honest goal answers for q01 (e.g., "lose weight", "fat loss", "muscle gain", "stay fit", "more stamina", "weight loss") as verdict="valid" rather than marking them incomplete!
6. NEVER turn "pata nahi", silence, noise, or jokes into "none"/[]. Mark verdict="unclear".
7. NEVER emit lactose intolerance inside "allergies"; put "lactose" in "intolerances".
8. Leave verdict="valid" when the candidate value fits; deterministic server rules will double-check ranges and realism.
9. Include verbatim user words in raw_utterance for each extraction.

Latest user utterance:
${JSON.stringify(userTranscript)}`;
}
async function runOnboardingVoiceTurn(params) {
    const { userId, callId, userTranscript, signupProfile, limitDecision, turnId, customExtractor } = params;
    // Ensure session & active call lock initialized
    let stateBefore = await sessionService_js_1.OnboardingSessionService.getPublicState(userId);
    const currentSession = await sessionService_js_1.OnboardingSessionService.getSession(userId);
    if (currentSession?.active_call_id && currentSession.active_call_id !== callId) {
        return {
            coachReply: '',
            end: true,
            wrap_up: true,
            completed: false,
            staleCall: true,
            state: stateBefore,
        };
    }
    // Record user turn immediately in draft recent_turns
    const turnWrite = await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
        {
            role: 'user',
            text: userTranscript,
            question_id: stateBefore.pendingConfirmation?.question_id || stateBefore.currentQuestion?.id,
            timestamp: new Date().toISOString(),
        },
    ]);
    if (turnWrite.staleCall) {
        return {
            coachReply: '',
            end: true,
            wrap_up: true,
            completed: false,
            staleCall: true,
            state: stateBefore,
        };
    }
    // Layer 0: Safety overrides higher priority than questionnaire
    const activeQId = stateBefore.pendingConfirmation?.question_id || stateBefore.currentQuestion?.id;
    const safety = (0, validator_js_1.classifySafetyOverride)(userTranscript, activeQId);
    if (safety.triggered && (safety.type === 'emergency_medical' || safety.type === 'self_harm')) {
        await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
            { role: 'assistant', text: safety.responseMessage, timestamp: new Date().toISOString() },
        ]);
        return {
            coachReply: safety.responseMessage,
            end: true,
            wrap_up: true,
            completed: false,
            safetyTriggered: safety.type,
            state: await sessionService_js_1.OnboardingSessionService.getPublicState(userId),
        };
    }
    if (safety.triggered && safety.type === 'disordered_eating') {
        const reply = `${safety.responseMessage} What safe, sustainable habit would you feel comfortable working on instead?`;
        await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
            { role: 'assistant', text: reply, question_id: activeQId, timestamp: new Date().toISOString() },
        ]);
        return {
            coachReply: reply,
            end: false,
            wrap_up: false,
            completed: false,
            safetyTriggered: safety.type,
            state: await sessionService_js_1.OnboardingSessionService.getPublicState(userId),
        };
    }
    // Hard 12-minute limit on onboarding call
    if (limitDecision.end) {
        const endMsg = 'We have hit our 12-minute call limit for now, and every answer you gave is already saved. On your next call we will pick up from the exact same spot!';
        await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
            { role: 'assistant', text: endMsg, timestamp: new Date().toISOString() },
        ]);
        return {
            coachReply: endMsg,
            end: true,
            wrap_up: true,
            completed: false,
            state: await sessionService_js_1.OnboardingSessionService.getPublicState(userId),
        };
    }
    // Noise / empty check before wasting LLM turn when unambiguous
    if ((0, validator_js_1.isNoiseOrUnknown)(userTranscript) && !stateBefore.pendingConfirmation && stateBefore.currentQuestion) {
        const fakeExtraction = {
            question_id: stateBefore.currentQuestion.id,
            verdict: 'unclear',
            value: {},
            raw_utterance: userTranscript,
            reason: 'Unclear audio or unknown.',
            confidence: 0,
        };
        const subRes = await sessionService_js_1.OnboardingSessionService.submitAnswer({
            userId,
            callId,
            questionId: stateBefore.currentQuestion.id,
            extraction: fakeExtraction,
            turnId,
            fallbackSignupProfile: signupProfile || undefined,
        });
        if (subRes.staleCall) {
            return { coachReply: '', end: true, wrap_up: true, completed: false, staleCall: true, state: subRes.state };
        }
        const qNext = subRes.state.currentQuestion;
        const reply = subRes.deferred
            ? `No problem, we can circle back to that later. ${qNext?.suggested_prompt || ''}`
            : `Sorry, I could not hear your answer clearly there. ${qNext?.suggested_prompt || ''}`;
        const trimmed = promptFragments_js_1.SentenceLimiter.limitSentences(reply.trim(), 4);
        await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
            { role: 'assistant', text: trimmed, question_id: qNext?.id, timestamp: new Date().toISOString() },
        ]);
        return {
            coachReply: trimmed,
            end: false,
            wrap_up: limitDecision.wrap_up,
            completed: false,
            state: subRes.state,
        };
    }
    // Step D: Structured LLM extraction
    const extractionPrompt = buildExtractionPrompt({
        userTranscript,
        state: stateBefore,
        signupProfile,
    });
    const envelope = await runExtractionWithProviders(extractionPrompt, customExtractor);
    // Provider failure rule (Section 7): if both LLMs fail or return invalid JSON, save nothing and do not count an attempt
    if (!envelope) {
        const retrySpeech = 'Sorry, I had a quick connection glitch and missed that. Could you please repeat your last answer?';
        return {
            coachReply: retrySpeech,
            end: false,
            wrap_up: limitDecision.wrap_up,
            completed: false,
            providerFailed: true,
            state: stateBefore,
        };
    }
    let latestResponse = null;
    // Step F1: Handle pending confirmation decision first
    const quickYes = /^(yes|yeah|yep|yup|correct|right|ok|okay|sahi hai|haan|han|ji|ji haan|haan sahi hai|bilkul|हाँ|जी|जी हाँ|सही है|हाँ सही है|ठीक है)$/i.test(userTranscript.replace(/[.,!?।]/g, '').trim());
    const quickNo = /^(no|nope|nah|wrong|galat|nahi|nai|नहीं|गलत)$/i.test(userTranscript.replace(/[.,!?।]/g, '').trim());
    const confDecision = envelope.confirmation_decision !== 'none'
        ? envelope.confirmation_decision
        : stateBefore.pendingConfirmation && quickYes
            ? 'yes'
            : stateBefore.pendingConfirmation && quickNo
                ? 'no'
                : 'none';
    let confirmedQuestionId = null;
    if (stateBefore.pendingConfirmation && confDecision !== 'none') {
        const targetConfQId = stateBefore.pendingConfirmation.question_id;
        const confRes = await sessionService_js_1.OnboardingSessionService.confirmAnswer({
            userId,
            callId,
            questionId: targetConfQId,
            confirmed: confDecision === 'yes',
            turnId: envelope.extractions.length === 0 ? turnId : undefined,
            fallbackSignupProfile: signupProfile || undefined,
        });
        if (confRes.staleCall) {
            return { coachReply: '', end: true, wrap_up: true, completed: false, staleCall: true, state: confRes.state };
        }
        if (confDecision === 'yes') {
            confirmedQuestionId = targetConfQId;
        }
        latestResponse = confRes;
        stateBefore = confRes.state;
    }
    // Step F2: Process extracted answers (never re-submit a question that was just confirmed yes in Step F1)
    const extractions = envelope.extractions.filter((e) => e.question_id !== confirmedQuestionId);
    // Safety pregnancy trigger ensures pregnancy is surfaced for confirmation under q05
    if (safety.triggered &&
        safety.type === 'pregnancy_postpartum' &&
        !extractions.some((e) => e.question_id === 'q05')) {
        const existingMed = stateBefore.answered.find((a) => a.question_id === 'q05')?.value;
        const medList = Array.isArray(existingMed) ? [...existingMed] : [];
        if (!medList.some((m) => String(m).toLowerCase().includes('pregnan'))) {
            medList.push('pregnancy / recent delivery');
        }
        extractions.push({
            question_id: 'q05',
            verdict: 'valid',
            value: medList,
            raw_utterance: userTranscript,
            reason: 'Pregnancy or postpartum reported during call.',
            confidence: 0.95,
        });
    }
    if (extractions.length === 0 && !latestResponse && stateBefore.currentQuestion) {
        // User spoke something off-topic or unmapped against current question
        extractions.push({
            question_id: stateBefore.currentQuestion.id,
            verdict: 'off_topic',
            value: {},
            raw_utterance: userTranscript,
            reason: envelope.off_topic_note || 'Did not answer the current question yet.',
            confidence: 0.5,
        });
    }
    let rejectedReason;
    let needsConfirmationPrompt;
    let wasDeferred = false;
    for (let i = 0; i < extractions.length; i++) {
        const ext = extractions[i];
        const subRes = await sessionService_js_1.OnboardingSessionService.submitAnswer({
            userId,
            callId,
            questionId: ext.question_id,
            extraction: ext,
            turnId: i === extractions.length - 1 ? turnId : undefined,
            fallbackSignupProfile: signupProfile || undefined,
        });
        if (subRes.staleCall) {
            return { coachReply: '', end: true, wrap_up: true, completed: false, staleCall: true, state: subRes.state };
        }
        latestResponse = subRes;
        stateBefore = subRes.state;
        if (subRes.needsConfirmation && subRes.confirmationPrompt) {
            needsConfirmationPrompt = subRes.confirmationPrompt;
        }
        if (!subRes.accepted && subRes.reason) {
            rejectedReason = subRes.reason;
            wasDeferred = Boolean(subRes.deferred);
        }
        if (subRes.completed)
            break;
    }
    const finalState = latestResponse?.state || stateBefore;
    // Step G: Compose concise spoken reply (max 3-4 short sentences)
    let coachReply = '';
    let shouldEnd = false;
    if (latestResponse?.completed) {
        const clearanceNote = finalState.exerciseClearanceRequired
            ? ' Since exercise clearance is flagged, please get your doctor’s okay before workouts while your meal plan gets ready.'
            : '';
        coachReply = `Thank you, that completes your health profile! I am preparing your personalised plan right now.${clearanceNote} Talk soon!`;
        shouldEnd = true;
    }
    else if (limitDecision.wrap_up) {
        coachReply =
            'I have saved everything we covered so far. Since our 12-minute window is almost up, we will continue from this exact question on your next call!';
    }
    else if (needsConfirmationPrompt || finalState.pendingConfirmation) {
        coachReply = needsConfirmationPrompt || finalState.pendingConfirmation.prompt;
    }
    else if (rejectedReason) {
        const qPrompt = finalState.currentQuestion?.suggested_prompt || '';
        const sideNote = envelope.off_topic_note ? `${envelope.off_topic_note} Your plan comes right after these questions. ` : '';
        coachReply = wasDeferred
            ? `${rejectedReason} ${qPrompt}`.trim()
            : `${sideNote}${rejectedReason} ${qPrompt}`.trim();
    }
    else {
        const qPrompt = finalState.currentQuestion?.suggested_prompt || '';
        const ack = safety.triggered && safety.type === 'pregnancy_postpartum' ? safety.responseMessage : 'Got it, saved.';
        coachReply = `${ack} ${qPrompt}`.trim();
    }
    coachReply = promptFragments_js_1.SentenceLimiter.limitSentences(coachReply, 4);
    await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
        {
            role: 'assistant',
            text: coachReply,
            question_id: finalState.pendingConfirmation?.question_id || finalState.currentQuestion?.id,
            timestamp: new Date().toISOString(),
        },
    ]);
    return {
        coachReply,
        end: shouldEnd,
        wrap_up: limitDecision.wrap_up || shouldEnd,
        completed: Boolean(latestResponse?.completed),
        safetyTriggered: safety.type,
        state: finalState,
    };
}
/**
 * Shared handlers called by BOTH /api/coach/onboarding/* routes (for LiveKit worker agent.py) and internal tools.
 * userId ALWAYS comes from authenticated call/session token, never from model args.
 */
exports.OnboardingAgentTools = {
    async getOnboardingState(userId) {
        const resolution = await sessionService_js_1.OnboardingSessionService.resolveCallMode(userId);
        const state = await sessionService_js_1.OnboardingSessionService.getPublicState(userId);
        return {
            mode: resolution.mode,
            signup_profile: resolution.signupProfile,
            state,
            system_prompt: resolution.mode === 'onboarding_new' || resolution.mode === 'onboarding_resume'
                ? buildOnboardingSystemPrompt({
                    name: resolution.signupProfile?.name || 'Friend',
                    mode: resolution.mode,
                    signupProfile: resolution.signupProfile,
                    state,
                })
                : undefined,
        };
    },
    async submitAnswer(params) {
        const parsed = validator_js_1.LlmExtractionResultSchema.safeParse({
            question_id: params.question_id,
            verdict: params.verdict,
            value: params.value,
            raw_utterance: params.raw_utterance,
            reason: params.reason || '',
            confidence: params.confidence ?? 0.9,
        });
        if (!parsed.success) {
            return {
                ok: false,
                staleCall: false,
                accepted: false,
                reason: 'Invalid extraction payload.',
            };
        }
        return sessionService_js_1.OnboardingSessionService.submitAnswer({
            userId: params.userId,
            callId: params.callId,
            questionId: params.question_id,
            extraction: parsed.data,
            turnId: params.turn_id,
        });
    },
    async confirmAnswer(params) {
        return sessionService_js_1.OnboardingSessionService.confirmAnswer({
            userId: params.userId,
            callId: params.callId,
            questionId: params.question_id,
            confirmed: params.confirmed,
            turnId: params.turn_id,
        });
    },
    async deferQuestion(params) {
        return sessionService_js_1.OnboardingSessionService.deferQuestion({
            userId: params.userId,
            callId: params.callId,
            questionId: params.question_id,
            reason: params.reason,
        });
    },
};

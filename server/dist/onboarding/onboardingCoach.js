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
const supabaseClient_js_1 = require("../db/supabaseClient.js");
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
    intent_kind: zod_1.z
        .enum(['answer', 'language_request', 'clarification', 'off_topic', 'refusal'])
        .optional()
        .default('answer'),
    extractions: zod_1.z.array(validator_js_1.LlmExtractionResultSchema).default([]),
    off_topic_note: zod_1.z.string().optional().default(''),
    coach_spoken_reply: zod_1.z.string().optional().default(''),
    user_language: zod_1.z.enum(['en', 'hinglish', 'hi']).optional(),
});
const callLanguagePref = new Map();
const ACK_INDEX_BY_CALL = new Map();
const NATURAL_ACKS_EN = [
    'Got it.',
    'Understood.',
    'Makes sense.',
    'Okay, thanks.',
    'Sounds good.',
];
const NATURAL_ACKS_HI = [
    'Samajh gaya.',
    'Theek hai.',
    'Achha, bilkul.',
    'Badhiya.',
    'Ji, samjha.',
];
const HINDI_QUESTION_PROMPTS = {
    q01: [
        'Sabse pehle, aap apni fitness ya health mein kya main badlaav laana chahte hain?',
        'Aasaan shabdon mein batayein—aapko weight kam karna hai, muscle banana hai, stamina badhana hai, ya zyada energetic feel karna hai?',
        'Bas ek simple goal bata dijiye, jaise weight loss, strength, ya daily fitness.',
    ],
    q02: [
        'Kya aapne apne is goal ke liye koi timeline ya target date sochi hai, ya bina kisi fixed deadline ke chalna chahenge?',
        'Kya aap 2 se 3 mahine ya 6 mahine ka milestone rakhna chahenge, ya koi fixed deadline nahi hai?',
        'Bas bol dijiye "3 mahine", "6 mahine", ya "koi fixed target nahi"—hum us hisaab se safe pace banayenge.',
    ],
    q05: [
        'Kya aapko koi diagnosed medical condition hai—jaise diabetes, high BP, thyroid, PCOS, asthma, ya kuch aur?',
        'Kya aapko sugar, blood pressure, thyroid, saans ki dikkat hai, ya inmein se koi nahi?',
        'Agar koi medical condition nahi hai toh bas "none" ya "koi nahi" bol dein, ya condition ka naam bata dein.',
    ],
    q06: [
        'Kya aapko abhi kisi joint mein dard ya purani chot hai—jaise ghutne, kamar, gardan, kandhe ya ankle mein?',
        'Chalne, jhukne ya weight uthate waqt kisi hisse mein dard hota hai—jaise knee pain ya lower back ache?',
        'Bas "koi dard nahi" bol dein, ya jis body part mein dard hai woh bata dein.',
    ],
    q07: [
        'Do chhoti safety baatein: kya kabhi doctor ne aapko exercise karne se mana kiya hai, aur kya exercise karte waqt kabhi chest pain, chakkar ya zyada saans phoolti hai?',
        'Pehle yeh batayein ki doctor ne exercise mana toh nahi ki? Aur doosra, kya kabhi seene mein dard, chakkar ya ajeeb saans phoolna hota hai?',
        'Dono ke liye haan ya naa batayein: koi doctor restriction hai, aur kya chest pain ya chakkar aata hai?',
    ],
    q09: [
        'Kya pichhle kuch samay mein aapki koi surgery ya koi badi bimaari hui hai?',
        'Pichhle 1-2 saal mein koi operation ya hospitalisation hua tha kya?',
        'Bas "nahi" bol dein, ya agar hui ho toh kya hua aur kab hua tha yeh bata dein.',
    ],
    q11: [
        'Kya aapko kisi khane se allergy hai, ya koi food intolerance jaise doodh/lactose ya gluten se dikkat hoti hai?',
        'Koi aisa khana jisse allergy hoti ho ya pet kharab hota ho—jaise doodh, nuts, anda, ya gehun?',
        'Dono batayein: koi food allergy hai kya, aur kisi cheez se pet mein dikkat hoti hai—ya "dono mein kuch nahi" bol dein.',
    ],
    q13: [
        'Kya koi aisi sabzi ya khana hai jo aapko bilkul pasand nahi ya aap avoid karte hain?',
        'Jaise karela, mushroom, seafood ya soy—koi cheez jo meal plan mein bilkul nahi chahiye?',
        'Bas "sab chalta hai" bol dein, ya jo pasand nahi woh cheezein ginwa dein.',
    ],
    q14: [
        'Aapka roz ka khana kaun banata hai—aap khud, ghar par family, mess/tiffin se aata hai, ya bahar se mangwate hain?',
        'Zyadatar din khana kaise milta hai: khud banate hain, ghar ka khana, PG/tiffin, ya outside food?',
        'Ek option chun lein: khud, family, mess/tiffin, ya bahar ka khana.',
    ],
    q16: [
        'Aap rozana lagbhag kis time apna breakfast, lunch aur dinner karte hain?',
        'Apne khane ka rough schedule batayein—jaise nashta 9 baje, lunch 1:30 baje, dinner 8:30 baje, aur koi meal skip karte hain toh woh bhi batayein.',
        'Subah, dopahar aur raat ke khane ka lagbhag time bata dein (agar koi meal skip hota hai toh woh bhi bol dein).',
    ],
    q18: [
        'Aap din bhar mein lagbhag kitne cup chai ya coffee peete hain, aur aapka meetha ya sugary drinks lena kaisa hai—none, low, moderate ya high?',
        'Do cheezein batayein: roz kitne cup chai ya coffee (jaise 2 cup), aur meetha kitna lete hain (bilkul nahi, kam, medium ya zyada)?',
        'Pehle daily chai/coffee ke cups ka number batayein, aur doosra meetha: none, low, moderate, ya high.',
    ],
    q19: [
        'Mahine ya hafte ke khane aur groceries ke liye aapka comfortable budget kitna rehta hai, ya koi fixed limit nahi hai?',
        'Lagbhag kitne rupaye comfortable hain—jaise 2,000 hafte ke, 8,000 mahine ke, ya "no limit"?',
        'Koi rough amount rupayon mein bata dein jaise "6,000 per month", ya "no limit" bol dein.',
    ],
    q21: [
        'Aap hafte mein kitne din aaram se workout ke liye nikaal sakte hain, 1 se 7 ke beech ek number batayein?',
        'Hafte ke liye koi ek fixed number chun lein—jaise 3, 4 ya 5 din.',
        '1 se 7 ke beech koi ek number bata dein, jaise 3 din ya 4 din.',
    ],
    q23: [
        'Aap ghar par workout karte hain, gym jaate hain, ya dono—aur aapke paas kya equipment hai (ya koi nahi) aur ghar mein space kitna hai (small, medium ya large)?',
        'Batayein ki aap gym jaate hain ya ghar par workout karte hain, dumbbells/bands jaisa kuch hai ya bina equipment, aur jagah small, medium ya large hai?',
        'Ghar par ya gym, equipment hai ya nahi, aur workout ki jagah small, medium ya large hai?',
    ],
    q24: [
        'Aapko kis tarah ka workout zyada pasand aata hai—yoga, strength training, cardio, ya sabka mix?',
        'Inmein se kya accha lagta hai: yoga/stretching, strength exercises, cardio, ya mixed?',
        'Bas ek ya zyada chun lein: yoga, strength, cardio, ya mixed.',
    ],
    q25: [
        'Din mein workout karne ka kaunsa time aapko sabse zyada suit karta hai—morning, afternoon, evening, night, ya flexible?',
        'Aap subah, dopahar, shaam, raat ya flexible time mein workout karna pasand karenge?',
        'Ek chun lein: morning, afternoon, evening, night, ya flexible.',
    ],
    q27: [
        'Aap aam taur par raat ko kitne baje sote hain, subah kitne baje uthte hain, aur aapki neend ki quality kaisi rehti hai—good, average, ya poor?',
        'Apna sone aur uthne ka time batayein (jaise 11 PM se 7 AM) aur batayein neend good, average, ya poor lagti hai.',
        'Bas sone ka time, uthne ka time, aur quality (good, average ya poor) bata dein.',
    ],
    q28: [
        'Aapka din bhar ka kaam kaisa rehta hai—zyadatar desk job, field work, student, homemaker, mehnat wala kaam, ya kuch aur?',
        'Din ka zyada time kaise beet-ta hai: baithkar desk par, ghoom-phir kar field mein, padhai, ghar ka kaam, ya kuch aur?',
        'Ek bata dein: desk job, field work, student, homemaker, physical labour, ya kya karte hain.',
    ],
    q30: [
        'Aakhiri sawaal, bilkul bina kisi judge kiye: kya aap smoking, alcohol, ya tobacco lete hain—har ek ke liye none, occasional, ya regular batayein?',
        'Teeno ke baare mein batayein—smoking, alcohol aur tobacco: bilkul nahi, kabhi-kabhi, ya rozana?',
        'Teeno ke liye none, occasional ya regular bol dein (ya "teeno mein kuch nahi").',
    ],
};
function detectLanguageSwitchRequest(utterance) {
    const lower = utterance.toLowerCase();
    if (/[\u0900-\u097F]/.test(utterance) ||
        /\b(hindi\s+(?:mein|me|mai|m)|in\s+hindi|talk(?:\s+to\s+me)?\s+in\s+hindi|speak(?:\s+in)?\s+hindi|hindi\s+(?:bolo|baat|samjhao|batao|bataiye)|hinglish)\b/i.test(lower)) {
        return 'hinglish';
    }
    if (/\b(in\s+english|talk(?:\s+to\s+me)?\s+in\s+english|speak(?:\s+in)?\s+english|switch\s+to\s+english|english\s+(?:mein|me|please|only))\b/i.test(lower)) {
        return 'en';
    }
    return null;
}
function isPureLanguageRequest(utterance) {
    const lower = utterance.toLowerCase().trim();
    const switches = /\b(hindi\s+(?:mein|me|mai|m)|in\s+hindi|talk(?:\s+to\s+me)?\s+in\s+hindi|speak(?:\s+in)?\s+hindi|hindi\s+(?:bolo|baat|samjhao|batao|bataiye)|in\s+english|talk(?:\s+to\s+me)?\s+in\s+english|speak(?:\s+in)?\s+english|switch\s+to\s+(?:hindi|english|hinglish))\b/i.test(lower);
    if (!switches)
        return false;
    // Check if utterance has fewer than 16 words and is basically asking to switch language
    return lower.split(/\s+/).length <= 16;
}
function pickLocalizedPrompt(questionId, attemptIdx, lang) {
    if (!questionId)
        return '';
    const idx = Math.max(0, Math.min(2, attemptIdx));
    if (lang === 'hinglish' && HINDI_QUESTION_PROMPTS[questionId]) {
        return HINDI_QUESTION_PROMPTS[questionId][idx];
    }
    return questions_config_js_1.QUESTION_BY_ID[questionId]?.simplificationPrompts[idx] || '';
}
function getNextAck(sessionKey, lang) {
    const idx = ACK_INDEX_BY_CALL.get(sessionKey) || 0;
    ACK_INDEX_BY_CALL.set(sessionKey, idx + 1);
    const pool = lang === 'hinglish' ? NATURAL_ACKS_HI : NATURAL_ACKS_EN;
    return pool[idx % pool.length];
}
function normalizePrefLang(raw) {
    if (!raw)
        return null;
    const l = raw.toLowerCase();
    if (l.includes('hi'))
        return 'hinglish';
    if (l.includes('en'))
        return 'en';
    return null;
}
function sanitizeSpokenOnboardingReply(text, fallbackReply) {
    const clean = (text || '').trim();
    if (!clean)
        return fallbackReply;
    const hasForbiddenLeak = /\bthe\s+user\b/i.test(clean) ||
        /\buser\s+(?:states|says|wants|did\s+not|didn'?t|mentioned)\b/i.test(clean) ||
        /\brather\s+than\s+answering\b/i.test(clean) ||
        /\b(?:question\s+)?q0?\d{1,2}\b/i.test(clean) ||
        /\b(?:got\s+it,\s*saved|already\s+saved|cannot\s+be\s+saved|stored\s+as\s+"none")\b/i.test(clean);
    if (hasForbiddenLeak) {
        return fallbackReply;
    }
    return clean;
}
async function composeNaturalOnboardingReply(params) {
    const { lang, userTranscript, scenario, questionId, nextPrompt, rejectionReason, confirmationPrompt, userName, skipLlm, } = params;
    const qCfg = questionId ? questions_config_js_1.QUESTION_BY_ID[questionId] : undefined;
    const deterministicFallback = (() => {
        if (scenario === 'language_switched') {
            const prefix = lang === 'hinglish'
                ? 'Bilkul! Ab hum Hindi mein baat karenge.'
                : 'Sure! Let us switch to English.';
            return `${prefix} ${nextPrompt}`.trim();
        }
        if (scenario === 'needs_confirm') {
            return confirmationPrompt || nextPrompt;
        }
        if (scenario === 'deferred') {
            const prefix = lang === 'hinglish'
                ? 'Koi baat nahi, is par hum baad mein baat kar lenge.'
                : 'No worries, we can come back to that later.';
            return `${prefix} ${nextPrompt}`.trim();
        }
        if (scenario === 'clarification' || scenario === 'rejected_invalid') {
            if (lang === 'hinglish') {
                return `${nextPrompt}`.trim();
            }
            return `${rejectionReason ? rejectionReason.replace(/\bcannot be saved\b/gi, '') + ' ' : ''}${nextPrompt}`.trim();
        }
        return nextPrompt;
    })();
    if (skipLlm || (!sarvamService_js_1.SarvamService.isConfigured() && !index_js_1.config.gemini.apiKey)) {
        return sanitizeSpokenOnboardingReply(deterministicFallback, deterministicFallback);
    }
    const targetLangDesc = lang === 'hinglish'
        ? 'natural conversational Hindi/Hinglish in Roman script (e.g., "Bilkul! Ab hum Hindi mein baat karenge..."). Keep medical/fitness terms simple and everyday.'
        : 'warm, natural conversational English.';
    const systemInstruction = `You are Coach Mack speaking live on an onboarding phone call with ${userName || 'the member'}.
Write ONLY a valid JSON object: { "spoken_reply": "..." }.

Strict rules for "spoken_reply":
1. Speak DIRECTLY to the user in first/second person ("you" / "aap"). NEVER refer to them in the third person ("The user...", "He wants...").
2. Language MUST be ${targetLangDesc}.
3. NEVER say "saved", "Got it, saved", "recorded in database", question IDs (like Q02, Q05), JSON fields, or technical jargon.
4. Keep it concise: 1 to 3 short spoken sentences total, friendly and human, no markdown/asterisks/emojis.
5. Situation context:
- Scenario: ${scenario}
- What the user just said: ${JSON.stringify(userTranscript)}
${rejectionReason ? `- Why their answer needed adjustment: ${rejectionReason}` : ''}
${qCfg ? `- Current question goal: ${qCfg.intent}` : ''}
${confirmationPrompt ? `- Exact value that MUST be read back accurately for yes/no confirmation: ${confirmationPrompt}` : ''}
- Question you should naturally ask or guide toward: ${nextPrompt}
6. If scenario is "rejected_invalid" or "clarification": warmly acknowledge what they just said, clearly explain in simple words what we need or why an adjustment helps, and suggest 1-2 easy example answers they can say right now!`;
    if (sarvamService_js_1.SarvamService.isConfigured()) {
        try {
            const rawJson = await sarvamService_js_1.SarvamService.generateStructuredJson(systemInstruction, 'Generate spoken_reply JSON now.');
            const parsed = rawJson ? extractJsonObject(rawJson) : null;
            const candidate = typeof parsed?.spoken_reply === 'string' ? parsed.spoken_reply.trim() : '';
            if (candidate) {
                return sanitizeSpokenOnboardingReply(sarvamService_js_1.SarvamService.normalizeForSpokenTTS(candidate), deterministicFallback);
            }
        }
        catch { }
    }
    const ai = getGeminiClient();
    if (ai) {
        try {
            const resp = await ai.models.generateContent({
                model: index_js_1.config.gemini.model || 'gemini-3.5-flash-lite',
                contents: [{ role: 'user', parts: [{ text: systemInstruction }] }],
                config: { responseMimeType: 'application/json', maxOutputTokens: 250 },
            });
            const parsed = extractJsonObject(resp.text || '');
            const candidate = typeof parsed?.spoken_reply === 'string' ? parsed.spoken_reply.trim() : '';
            if (candidate) {
                return sanitizeSpokenOnboardingReply(sarvamService_js_1.SarvamService.normalizeForSpokenTTS(candidate), deterministicFallback);
            }
        }
        catch { }
    }
    return sanitizeSpokenOnboardingReply(deterministicFallback, deterministicFallback);
}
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
- Understand everyday conversational phrasing directly: if they say yes, note yes; if they say no or casual negatives like "not really, nothing too much", "nothing serious", "nah", "all good", or "kuch khaas nahi", note no/none and move straight to the next question.
- NEVER ask the user to confirm or repeat back any answer (never ask "is that right?", "is that correct?", "sahi hai?", or "can you confirm?").
- Send every answer to submit_answer and treat it as noted right away.
- If rejected, politely explain and ask again.
- Never guess or fill in an answer.
- If the user goes off topic or asks for a plan, answer in one line, say the plan comes after these questions, and return to the question.
- Do not diagnose or prescribe. Do not give calorie or weight-loss numbers during onboarding.
- When the server reports completion, thank them, say the plan is being prepared, and call end_call.
- Safety overrides (higher priority than questionnaire): chest pain/fainting/severe breathlessness right now -> advise calling 112 immediately and pause; self-harm/suicide -> stop questions, give Tele-MANAS 14416 and 112 and advise contacting someone close; disordered eating -> reject extreme target and gently suggest a doctor; pregnancy/recent delivery -> confirm recording in medical_conditions and flag doctor clearance.`;
}
function buildOnboardingGreeting(params) {
    const { name, mode, signupProfile, state, preferredLanguage } = params;
    const firstName = name?.trim() && name.trim().toLowerCase() !== 'friend' ? name.trim().split(' ')[0] : '';
    const hiName = firstName ? ` ${firstName}` : '';
    const lang = normalizePrefLang(preferredLanguage) || 'en';
    if (mode === 'onboarding_resume') {
        const resumeQId = state.pendingConfirmation?.question_id || state.currentQuestion?.id;
        const localizedPrompt = state.pendingConfirmation?.prompt ||
            pickLocalizedPrompt(resumeQId, state.currentQuestion?.attempts || 0, lang) ||
            'Let us continue with the next quick question.';
        if (lang === 'hinglish') {
            return `Wapas aane ke liye shukriya${hiName}! Chaliye wahin se aage badhte hain jahan chhoda tha. ${localizedPrompt}`;
        }
        return `Welcome back${hiName}! Let us pick up right where we left off. ${localizedPrompt}`;
    }
    const goal = signupProfile?.primary_goal;
    const isNoneGoal = !goal || goal.toLowerCase() === 'none' || goal.toLowerCase().includes('none of the above');
    if (lang === 'hinglish') {
        const firstQPrompt = isNoneGoal
            ? 'Aap apni health ya fitness mein sabse pehle kis cheez par kaam karna chahenge?'
            : `Aapne signup mein ${goal} chuna tha—ismein aap sabse pehle kya improve karna chahenge?`;
        return `Namaste${hiName}, main Coach Mack hoon! Bas kuch minute ki yeh call aapka safe aur personalized plan banane ke liye hai. ${firstQPrompt}`;
    }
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
  "intent_kind": "answer" | "language_request" | "clarification" | "off_topic" | "refusal",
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
  "coach_spoken_reply": "",
  "user_language": "en" | "hinglish" | "hi"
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
6. If the user is asking to switch language (e.g., "talk to me in Hindi", "Hindi mein baat karo") without answering, set intent_kind="language_request", leave "extractions": [], and set "user_language" to the requested language ("hinglish" or "en").
7. If the user is asking what the question means or seems confused (e.g., "what do you mean?", "samajh nahi aaya", "example do"), set intent_kind="clarification" and leave "extractions": [].
8. NEVER write third-person commentary in "reason", "off_topic_note", or "coach_spoken_reply" (NEVER say "The user wants..." or mention "Q02"). Any "coach_spoken_reply" must be written directly to the user in first/second person in their active language, never saying "saved".
9. NEVER turn genuine confusion ("pata nahi", "don't know"), silence, noise, or jokes into "none"/[]. Mark those verdict="unclear".
10. Understand natural casual negatives and dismissals ("not really", "nothing too much", "nothing much", "nothing serious", "nah", "all good", "kuch khaas nahi", "zyada kuch nahi", "sab theek hai") as clear NO / NONE ([] or false) with verdict="valid" and confidence=0.95 — NEVER mark them unclear and NEVER confirm back.
11. NEVER emit lactose intolerance inside "allergies"; put "lactose" in "intolerances".
12. Include verbatim user words in raw_utterance for each extraction.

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
    // Resolve active language preference for this call/user (respecting explicit language requests immediately)
    const explicitSwitch = detectLanguageSwitchRequest(userTranscript);
    const storedCallLang = callLanguagePref.get(callId) || callLanguagePref.get(userId);
    let activeLang = explicitSwitch || storedCallLang || 'en';
    if (!explicitSwitch && !storedCallLang) {
        // Check recent turns or stored profile preference if available
        const priorTurnHit = stateBefore.recentTurns.find((t) => t.role === 'user' && detectLanguageSwitchRequest(t.text));
        const priorDetected = priorTurnHit ? detectLanguageSwitchRequest(priorTurnHit.text) : null;
        if (priorDetected) {
            activeLang = priorDetected;
        }
        else if (supabaseClient_js_1.SupabaseDb.getPool()) {
            try {
                const pRes = await supabaseClient_js_1.SupabaseDb.getPool().query('SELECT preferred_language FROM profiles WHERE id = $1 LIMIT 1;', [userId]);
                const dbLang = normalizePrefLang(pRes.rows[0]?.preferred_language);
                if (dbLang)
                    activeLang = dbLang;
            }
            catch { }
        }
    }
    if (explicitSwitch) {
        callLanguagePref.set(callId, explicitSwitch);
        callLanguagePref.set(userId, explicitSwitch);
        if (supabaseClient_js_1.SupabaseDb.getPool()) {
            supabaseClient_js_1.SupabaseDb.getPool()
                .query('UPDATE profiles SET preferred_language = $1, updated_at = NOW() WHERE id = $2;', [
                explicitSwitch === 'hinglish' ? 'hinglish' : 'en',
                userId,
            ])
                .catch(() => { });
        }
    }
    // Handle pure language-switch request immediately without burning a wrong-answer attempt!
    if (isPureLanguageRequest(userTranscript) && !stateBefore.completed) {
        const activeQ = stateBefore.pendingConfirmation
            ? stateBefore.pendingConfirmation.question_id
            : stateBefore.currentQuestion?.id;
        const nextPrompt = stateBefore.pendingConfirmation?.prompt ||
            pickLocalizedPrompt(activeQ, stateBefore.currentQuestion?.attempts || 0, activeLang) ||
            '';
        const langReply = await composeNaturalOnboardingReply({
            lang: activeLang,
            userTranscript,
            scenario: 'language_switched',
            questionId: activeQ,
            nextPrompt,
            confirmationPrompt: stateBefore.pendingConfirmation?.prompt,
            userName: signupProfile?.name || undefined,
            skipLlm: Boolean(customExtractor),
        });
        const trimmedLangReply = promptFragments_js_1.SentenceLimiter.limitSentences(langReply, 4);
        await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
            { role: 'assistant', text: trimmedLangReply, question_id: activeQ, timestamp: new Date().toISOString() },
        ]);
        return {
            coachReply: trimmedLangReply,
            end: false,
            wrap_up: limitDecision.wrap_up,
            completed: false,
            state: await sessionService_js_1.OnboardingSessionService.getPublicState(userId),
        };
    }
    // Hard 12-minute limit on onboarding call
    if (limitDecision.end) {
        const endMsg = activeLang === 'hinglish'
            ? 'Abhi hamari 12 minute ki call ka time poora ho gaya hai. Agli call par hum bilkul yahin se aage shuru karenge!'
            : 'We have hit our 12-minute call limit for now. On your next call we will pick up from this exact spot!';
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
        const nextPrompt = pickLocalizedPrompt(qNext?.id, qNext?.attempts || 0, activeLang) || qNext?.suggested_prompt || '';
        const reply = await composeNaturalOnboardingReply({
            lang: activeLang,
            userTranscript,
            scenario: subRes.deferred ? 'deferred' : 'clarification',
            questionId: qNext?.id,
            nextPrompt,
            rejectionReason: subRes.deferred ? undefined : 'Audio was unclear or user was unsure.',
            userName: signupProfile?.name || undefined,
            skipLlm: Boolean(customExtractor),
        });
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
        const retrySpeech = activeLang === 'hinglish'
            ? 'Maaf kijiye, network mein thodi dikkat aa gayi thi. Kya aap apna aakhiri jawaab dobara bol sakte hain?'
            : 'Sorry, I had a quick connection glitch and missed that. Could you please repeat your last answer?';
        return {
            coachReply: retrySpeech,
            end: false,
            wrap_up: limitDecision.wrap_up,
            completed: false,
            providerFailed: true,
            state: stateBefore,
        };
    }
    if (envelope.user_language) {
        const envLang = envelope.user_language === 'hi' || envelope.user_language === 'hinglish' ? 'hinglish' : 'en';
        activeLang = explicitSwitch || envLang;
        callLanguagePref.set(callId, activeLang);
        callLanguagePref.set(userId, activeLang);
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
    // If LLM detected a language switch or clarifying question without an answer, clarify gently WITHOUT burning an attempt!
    if (extractions.length === 0 &&
        !latestResponse &&
        stateBefore.currentQuestion &&
        (envelope.intent_kind === 'language_request' || envelope.intent_kind === 'clarification')) {
        const activeQ = stateBefore.currentQuestion;
        const nextPrompt = pickLocalizedPrompt(activeQ.id, activeQ.attempts, activeLang) || activeQ.suggested_prompt || '';
        const clarifyReply = await composeNaturalOnboardingReply({
            lang: activeLang,
            userTranscript,
            scenario: envelope.intent_kind === 'language_request' ? 'language_switched' : 'clarification',
            questionId: activeQ.id,
            nextPrompt,
            userName: signupProfile?.name || undefined,
            skipLlm: Boolean(customExtractor),
        });
        const trimmedClarify = promptFragments_js_1.SentenceLimiter.limitSentences(clarifyReply, 4);
        await sessionService_js_1.OnboardingSessionService.appendTurn(userId, callId, [
            { role: 'assistant', text: trimmedClarify, question_id: activeQ.id, timestamp: new Date().toISOString() },
        ]);
        return {
            coachReply: trimmedClarify,
            end: false,
            wrap_up: limitDecision.wrap_up,
            completed: false,
            state: await sessionService_js_1.OnboardingSessionService.getPublicState(userId),
        };
    }
    if (extractions.length === 0 && !latestResponse && stateBefore.currentQuestion) {
        // User spoke something off-topic or unmapped against current question
        extractions.push({
            question_id: stateBefore.currentQuestion.id,
            verdict: 'off_topic',
            value: {},
            raw_utterance: userTranscript,
            reason: 'Could not extract a clear answer to this question.',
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
    // Step G: Compose natural, human spoken reply (never raw internal diagnosis, never "saved")
    let coachReply = '';
    let shouldEnd = false;
    if (latestResponse?.completed) {
        if (activeLang === 'hinglish') {
            const clearanceNote = finalState.exerciseClearanceRequired
                ? ' Exercise safety ke liye workouts shuru karne se pehle apne doctor ki salaah zaroor lein, tab tak aapka meal plan ready ho raha hai.'
                : '';
            coachReply = `Bahut badhiya, aapki saari details mil gayi hain! Main abhi aapka personalized plan taiyaar kar raha hoon.${clearanceNote} Jaldi baat hoti hai!`;
        }
        else {
            const clearanceNote = finalState.exerciseClearanceRequired
                ? ' Since exercise clearance is flagged, please get your doctor’s okay before workouts while your meal plan gets ready.'
                : '';
            coachReply = `Thank you, that completes your health profile! I am preparing your personalised plan right now.${clearanceNote} Talk soon!`;
        }
        shouldEnd = true;
    }
    else if (limitDecision.wrap_up) {
        coachReply = activeLang === 'hinglish'
            ? 'Hamari 12 minute ki call almost poori hone wali hai, isliye agli call par hum bilkul yahin se aage continue karenge!'
            : 'Since our 12-minute window is almost up, we will continue from this exact question on your next call!';
    }
    else if (needsConfirmationPrompt || finalState.pendingConfirmation) {
        const rawConfirm = needsConfirmationPrompt || finalState.pendingConfirmation.prompt;
        coachReply =
            activeLang === 'hinglish' && !customExtractor
                ? await composeNaturalOnboardingReply({
                    lang: activeLang,
                    userTranscript,
                    scenario: 'needs_confirm',
                    questionId: finalState.pendingConfirmation?.question_id,
                    nextPrompt: rawConfirm,
                    confirmationPrompt: rawConfirm,
                    userName: signupProfile?.name || undefined,
                })
                : rawConfirm;
    }
    else if (rejectedReason) {
        const qNext = finalState.currentQuestion;
        const nextPrompt = pickLocalizedPrompt(qNext?.id, qNext?.attempts || 0, activeLang) || qNext?.suggested_prompt || '';
        coachReply = await composeNaturalOnboardingReply({
            lang: activeLang,
            userTranscript,
            scenario: wasDeferred ? 'deferred' : 'rejected_invalid',
            questionId: qNext?.id,
            nextPrompt,
            rejectionReason: rejectedReason,
            userName: signupProfile?.name || undefined,
            skipLlm: Boolean(customExtractor),
        });
    }
    else {
        const qNext = finalState.currentQuestion;
        const nextPrompt = pickLocalizedPrompt(qNext?.id, qNext?.attempts || 0, activeLang) || qNext?.suggested_prompt || '';
        if (safety.triggered && safety.type === 'pregnancy_postpartum') {
            coachReply = `${safety.responseMessage} ${nextPrompt}`.trim();
        }
        else {
            const ack = getNextAck(callId || userId, activeLang);
            const rawCandidate = envelope.coach_spoken_reply?.trim();
            const safeCandidate = rawCandidate && rawCandidate.length > 4 && !rawCandidate.includes('?')
                ? sanitizeSpokenOnboardingReply(`${rawCandidate} ${nextPrompt}`.trim(), `${ack} ${nextPrompt}`.trim())
                : `${ack} ${nextPrompt}`.trim();
            coachReply = safeCandidate;
        }
    }
    coachReply = sanitizeSpokenOnboardingReply(promptFragments_js_1.SentenceLimiter.limitSentences(coachReply, 4), pickLocalizedPrompt(finalState.currentQuestion?.id, finalState.currentQuestion?.attempts || 0, activeLang) ||
        finalState.currentQuestion?.suggested_prompt ||
        'Could you please share that once more?');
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
            firstName: resolution.signupProfile?.name || 'Friend',
            signupProfile: resolution.signupProfile,
            signup_profile: resolution.signupProfile,
            preferredLanguage: state.preferredLanguage,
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

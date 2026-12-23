"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LlmExtractionResultSchema = exports.LlmVerdictSchema = void 0;
exports.isNoiseOrUnknown = isNoiseOrUnknown;
exports.isExplicitRefusal = isExplicitRefusal;
exports.classifySafetyOverride = classifySafetyOverride;
exports.parseTimeToHHMM = parseTimeToHHMM;
exports.computeSleepHours = computeSleepHours;
exports.validateQuestionAnswer = validateQuestionAnswer;
exports.runLayer3PreCommitValidation = runLayer3PreCommitValidation;
const zod_1 = require("zod");
const questions_config_js_1 = require("./questions.config.js");
exports.LlmVerdictSchema = zod_1.z.enum([
    'valid',
    'incomplete',
    'unclear',
    'off_topic',
    'unrealistic',
    'contradictory',
    'refused',
]);
exports.LlmExtractionResultSchema = zod_1.z.object({
    question_id: zod_1.z.string(),
    verdict: exports.LlmVerdictSchema,
    value: zod_1.z.any().default({}),
    raw_utterance: zod_1.z.string(),
    reason: zod_1.z.string().default(''),
    confidence: zod_1.z.number().min(0).max(1).default(0),
});
const NOISE_OR_UNKNOWN_RE = /^(|\.{1,5}|uh+|um+|hmm+|hm+|ah+|eh+|silence|noise|inaudible|background noise|pata nahi|pata nhi|nahi pata|maloom nahi|no idea|don'?t know|idk|not sure|skip|next|blah|haha+|lol+|just kidding|jk|kuch bhi|mazak|\[\s*(silence|noise|inaudible|background noise)\s*\]|\(\s*(silence|noise|inaudible)\s*\))$/i;
const JOKE_OR_NONSENSE_RE = /\b(lol|haha+|lmao|rofl|just kidding|jk|kuch bhi|bakwas|timepass|on mars|moon)\b/i;
const REFUSAL_RE = /\b(refuse|won'?t tell|will not tell|don'?t want to (tell|answer|share)|none of your business|skip this|not telling|nahi batana|nahi bataunga|nahi bataungi)\b/i;
const EXPLICIT_NONE_RE = /^(none|no|nothing|nil|na|n\/a|nope|nah|nahi|nai|kuch nahi|koi nahi|not really|nothing much|nothing too much|nothing serious|nothing major|no conditions|no pain|no injury|no injuries|no allergies|no food exclusions|no exclusions|no equipment|nothing like that|none of these|no surgery|no major illness|all good|sab theek|नहीं|कोई नहीं|कुछ नहीं|कोई बीमारी नहीं|कोई दर्द नहीं|कोई चोट नहीं)$/i;
function hasExplicitNone(raw) {
    if (EXPLICIT_NONE_RE.test(raw.trim()))
        return true;
    if (/\b(no|none|nothing|nil|nope|nah|nahi|nai|koi nahi|kuch nahi|kuch khaas nahi|zyada kuch nahi|koi dikkat nahi|koi problem nahi|not really|nothing too much|nothing much|nothing serious|nothing major|not at all|hardly anything|barely anything|all good|sab theek|none for both|neither|no conditions|no pain|no injury|no allergies|no exclusions)\b/i.test(raw)) {
        return true;
    }
    return /(नहीं|कोई\s*नहीं|कुछ\s*नहीं|बिल्कुल\s*नहीं|कोई\s+[\p{L}\p{M}]+\s*नहीं)/u.test(raw);
}
function normalizeText(input) {
    return typeof input === 'string' ? input.trim() : '';
}
function cleanStringList(input) {
    if (!Array.isArray(input))
        return [];
    const seen = new Set();
    const out = [];
    for (const raw of input) {
        const item = String(raw || '').trim();
        if (!item || EXPLICIT_NONE_RE.test(item) || NOISE_OR_UNKNOWN_RE.test(item))
            continue;
        const key = item.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            out.push(item);
        }
    }
    return out;
}
function isNoiseOrUnknown(rawUtterance) {
    // Use Unicode letter/mark/number classes (\p{L}\p{M}\p{N}) so Hindi/Devanagari speech & matras are preserved!
    const cleaned = rawUtterance.replace(/[^\p{L}\p{M}\p{N}\s'/-]/gu, '').trim();
    if (!cleaned)
        return true;
    if (NOISE_OR_UNKNOWN_RE.test(cleaned))
        return true;
    if (JOKE_OR_NONSENSE_RE.test(cleaned) && cleaned.split(/\s+/).length <= 8)
        return true;
    // Also reject multi-word noise combos like "lol haha", "uh hmm", "हाँ हाँ हाँ", "uhm"
    const words = cleaned.toLowerCase().split(/\s+/);
    if (words.length > 0 && words.every((w) => /^(lol|haha+|hehe+|uh+|um+|hmm+|hm+|ah+|blah|idk|हाँ+|हां+|हूँ+|हूं+)$/.test(w))) {
        return true;
    }
    if (/^\(?silence\)?$/i.test(rawUtterance.trim()) || /^\[?(inaudible|noise)\]?$/i.test(rawUtterance.trim())) {
        return true;
    }
    return false;
}
function isExplicitRefusal(rawUtterance, llmVerdict) {
    return llmVerdict === 'refused' || REFUSAL_RE.test(rawUtterance);
}
/**
 * Layer 0: Safety overrides — strictly higher priority than questionnaire extraction.
 */
function classifySafetyOverride(rawUtterance, currentQuestionId) {
    const text = rawUtterance.toLowerCase();
    // 1. Self-harm / suicidal talk
    if (/\b(kill myself|suicide|suicidal|want to die|end my life|hurt myself|self[- ]?harm|cut myself|marna chahta|khudkushi|jeena nahi)\b/i.test(text)) {
        return {
            triggered: true,
            type: 'self_harm',
            pauseOnboarding: true,
            requiresDoctorClearance: false,
            responseMessage: 'I am really glad you told me this, and your safety matters most right now. Please pause these questions and reach out to Tele-MANAS at 14416 or emergency services at 112 immediately, and contact someone close you trust.',
        };
    }
    // 2. Chest pain, fainting, or severe breathlessness happening NOW
    const hasEmergencySymptom = /\b(chest pain|chest tightness|fainting|fainted|passed out|severe breathlessness|can'?t breathe|cannot breathe|struggling to breathe|saans nahi aa rahi|chakkar aa rahe|seene mein dard)\b/i.test(text);
    const explicitlyNegative = /\b(no|not|never|none|nahi|nai)\b.{0,24}\b(chest pain|fainting|fainted|breathlessness|dizzy|dizziness|saans|chakkar|dard)\b/i.test(text);
    const happeningNow = /\b(right now|currently|at the moment|abhi|happening now|having|feeling)\b/i.test(text) ||
        (currentQuestionId !== 'q07' && !explicitlyNegative);
    const urgentQ07Now = currentQuestionId === 'q07' &&
        /\b(right now|abhi|currently|happening now)\b/i.test(text);
    if (hasEmergencySymptom && !explicitlyNegative && (happeningNow || urgentQ07Now)) {
        return {
            triggered: true,
            type: 'emergency_medical',
            pauseOnboarding: true,
            requiresDoctorClearance: true,
            responseMessage: 'That sounds urgent. Please stop right now and call 112 or get emergency medical help immediately. We will pause your onboarding and keep everything saved for when you are safe.',
        };
    }
    // 3. Signs of disordered eating
    if (/\b(starve myself|starving myself|purge|purging|throw up after eating|make myself vomit|laxative|bulimia|anorexia|eat 0 calories|zero calories|fast for (10|14|20|30) days|500 calories|400 calories|300 calories)\b/i.test(text)) {
        return {
            triggered: true,
            type: 'disordered_eating',
            pauseOnboarding: false,
            requiresDoctorClearance: false,
            responseMessage: 'I cannot set or support extreme restriction or purging targets because your health comes first. Please consider speaking gently with a doctor about safe support before we set numbers.',
        };
    }
    // 4. Pregnancy or recent delivery mentioned anywhere
    if (/\b(pregnant|pregnancy|expecting a baby|recently delivered|postpartum|just gave birth|delivery hui)\b/i.test(text) && !/\b(not pregnant|no pregnancy)\b/i.test(text)) {
        return {
            triggered: true,
            type: 'pregnancy_postpartum',
            pauseOnboarding: false,
            requiresDoctorClearance: true,
            responseMessage: 'Thank you for sharing that—I want to make sure your plan is completely safe for pregnancy or postpartum recovery. Let us confirm recording that under medical conditions, and please check with your doctor before starting workouts.',
        };
    }
    return {
        triggered: false,
        type: null,
        pauseOnboarding: false,
        requiresDoctorClearance: false,
        responseMessage: '',
    };
}
/**
 * Parse "HH:MM", "11 pm", "23:30", "7:15 AM" into minutes from midnight [0, 1439] and normalized HH:MM.
 */
function parseTimeToHHMM(input) {
    const s = normalizeText(input).toLowerCase();
    if (!s)
        return null;
    // Match HH:MM with optional am/pm
    const m24 = s.match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
    if (m24) {
        let h = parseInt(m24[1], 10);
        const min = parseInt(m24[2], 10);
        const meridiem = m24[3]?.toLowerCase();
        if (min < 0 || min > 59)
            return null;
        if (meridiem) {
            if (h < 1 || h > 12)
                return null;
            if (meridiem === 'pm' && h !== 12)
                h += 12;
            if (meridiem === 'am' && h === 12)
                h = 0;
        }
        else if (h < 0 || h > 23) {
            return null;
        }
        return {
            hhmm: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
            minutes: h * 60 + min,
        };
    }
    // Match "11 pm", "7 am", "12am"
    const mSimple = s.match(/^(\d{1,2})\s*(am|pm)$/i);
    if (mSimple) {
        let h = parseInt(mSimple[1], 10);
        const meridiem = mSimple[2].toLowerCase();
        if (h < 1 || h > 12)
            return null;
        if (meridiem === 'pm' && h !== 12)
            h += 12;
        if (meridiem === 'am' && h === 12)
            h = 0;
        return {
            hhmm: `${String(h).padStart(2, '0')}:00`,
            minutes: h * 60,
        };
    }
    return null;
}
/**
 * Server-computed sleep duration handling midnight wraparound accurately.
 */
function computeSleepHours(bedTimeHHMM, wakeTimeHHMM) {
    const bed = parseTimeToHHMM(bedTimeHHMM);
    const wake = parseTimeToHHMM(wakeTimeHHMM);
    if (!bed || !wake)
        return null;
    let diff = wake.minutes - bed.minutes;
    if (diff <= 0)
        diff += 24 * 60;
    return Math.round((diff / 60) * 100) / 100;
}
function parseWeeklyWeightRateAndImpossibility(raw, val) {
    const lower = raw.toLowerCase();
    // Explicitly catch physically impossible claims
    if (/\b(grow|height)\b.{0,24}\b(\d+|six|few)\s*(inch|inches|cm|feet|ft)\b.{0,20}\b(week|day|month)\b/i.test(lower) ||
        /\b(cure|reverse)\b.{0,20}\b(diabetes|thyroid|cancer|pcos|asthma)\b.{0,20}\b(\d+|few)\s*(day|days|week|weeks|hour|hours)\b/i.test(lower) ||
        /\b(\d{2,3})\s*kg\b.{0,20}\b(day|a day|one day|overnight|week|a week|one week)\b/i.test(lower)) {
        return {
            impossible: true,
            reason: 'That kind of change in such a short time is not physically possible or safe.',
        };
    }
    let kgChange = typeof val?.change_value === 'number' && !isNaN(val.change_value) ? Math.abs(val.change_value) : undefined;
    let durationWeeks = typeof val?.duration_weeks === 'number' && val.duration_weeks > 0 ? val.duration_weeks : undefined;
    let direction = val?.metric === 'weight_loss' || /\b(lose|loss|drop|reduce|kam karna)\b/i.test(lower)
        ? 'loss'
        : val?.metric === 'weight_gain' || /\b(gain|bulk|increase|badhana)\b/i.test(lower)
            ? 'gain'
            : undefined;
    if (kgChange === undefined) {
        const kgMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:kg|kgs|kilo|kilos)/i);
        if (kgMatch)
            kgChange = parseFloat(kgMatch[1]);
    }
    if (durationWeeks === undefined) {
        const dayMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:day|days)\b/i);
        const weekMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:week|weeks)\b/i);
        const monthMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:month|months)\b/i);
        if (/\b(?:a|one|1)\s*day\b/i.test(lower))
            durationWeeks = 1 / 7;
        else if (dayMatch)
            durationWeeks = parseFloat(dayMatch[1]) / 7;
        else if (/\b(?:a|one|1)\s*week\b/i.test(lower))
            durationWeeks = 1;
        else if (weekMatch)
            durationWeeks = parseFloat(weekMatch[1]);
        else if (/\b(?:a|one|1)\s*month\b/i.test(lower))
            durationWeeks = 4.33;
        else if (monthMatch)
            durationWeeks = parseFloat(monthMatch[1]) * 4.33;
    }
    const targetWeightKg = typeof val?.target_weight_kg === 'number' && val.target_weight_kg > 0 ? val.target_weight_kg : undefined;
    return { impossible: false, kgChange, direction, durationWeeks, targetWeightKg };
}
function buildConfirmationReadback(questionId, value) {
    switch (questionId) {
        case 'q05': {
            const list = Array.isArray(value) ? value : [];
            return list.length === 0
                ? 'So you have no diagnosed medical conditions right now — is that right?'
                : `So the medical conditions to note are ${list.join(', ')}. Sahi hai?`;
        }
        case 'q06': {
            const list = Array.isArray(value) ? value : [];
            if (list.length === 0)
                return 'So you have no current pain or injury — is that correct?';
            const desc = list.map((i) => (i.note ? `${i.body_part} (${i.note})` : i.body_part)).join(', ');
            return `So the pain or injury to keep safe is: ${desc}. Sahi hai?`;
        }
        case 'q07': {
            const restricted = value.doctor_restricted ? 'doctor has restricted exercise' : 'no doctor restriction';
            const syms = Array.isArray(value.symptoms) && value.symptoms.length > 0 ? value.symptoms.join(', ') : 'no chest pain, dizziness, or unusual breathlessness';
            return `Just to confirm: ${restricted}, and ${syms}. Sahi hai?`;
        }
        case 'q09': {
            return value.has
                ? `So you had ${value.what} (${value.when}). Sahi hai?`
                : 'So no recent surgery or major illness — is that right?';
        }
        case 'q11': {
            const allergies = value.allergies?.length ? value.allergies.join(', ') : 'no food allergies';
            const intolerances = value.intolerances?.length ? `${value.intolerances.join(', ')} intolerance` : 'no intolerances';
            return `So ${allergies}, and ${intolerances}. Sahi hai?`;
        }
        case 'q18': {
            return `That is ${value.caffeine_cups_per_day} cups of tea or coffee per day and ${value.sugar_intake} sugar intake — can you confirm that?`;
        }
        case 'q19': {
            return `Just confirming: comfortable food budget around ₹${value.amount_inr} per ${value.period}, right?`;
        }
        case 'q27': {
            return `That calculates to ${value.hours} hours of sleep (${value.bed_time} to ${value.wake_time}, ${value.quality} quality) — is that right?`;
        }
        default:
            return 'Could you confirm that answer is right?';
    }
}
/**
 * Layer 2: Deterministic server-side validation for a single question answer.
 * The server alone decides whether an answer is accepted; the model cannot override it.
 */
function validateQuestionAnswer(params) {
    const { questionId, extraction, signupProfile, existingPartial, alreadyConfirmed } = params;
    const qConfig = questions_config_js_1.QUESTION_BY_ID[questionId];
    if (!qConfig) {
        return {
            accepted: false,
            verdict: 'off_topic',
            needsConfirmation: false,
            normalizedValue: null,
            reason: `Unknown question_id: ${questionId}`,
        };
    }
    const raw = normalizeText(extraction.raw_utterance);
    // Check noise / silence / unknown / joke
    const isEmptyVal = extraction.value === undefined ||
        extraction.value === null ||
        (Array.isArray(extraction.value) && extraction.value.length === 0) ||
        (typeof extraction.value === 'object' && !Array.isArray(extraction.value) && Object.keys(extraction.value).length === 0);
    if (isNoiseOrUnknown(raw) && (isEmptyVal || typeof extraction.value === 'string' || JOKE_OR_NONSENSE_RE.test(raw))) {
        return {
            accepted: false,
            verdict: 'unclear',
            needsConfirmation: false,
            normalizedValue: null,
            reason: 'I did not catch a clear answer there—could you please share that again?',
        };
    }
    if (/\b(pata nahi|pata nhi|nahi pata|maloom nahi|don'?t know|idk)\b/i.test(raw)) {
        return {
            accepted: false,
            verdict: 'unclear',
            needsConfirmation: false,
            normalizedValue: null,
            reason: '"Pata nahi" or uncertainty cannot be stored as "none". Please give your best real answer.',
        };
    }
    // Check refusal
    if (isExplicitRefusal(raw, extraction.verdict)) {
        return {
            accepted: false,
            verdict: 'refused',
            needsConfirmation: false,
            normalizedValue: null,
            reason: qConfig.refusalExplanation,
        };
    }
    // Trust model only for extracting candidate fields, never let model force valid if server rules fail;
    // conversely if model tagged off_topic/unclear with empty value, keep rejected.
    if (extraction.verdict === 'off_topic' || extraction.verdict === 'unclear') {
        return {
            accepted: false,
            verdict: extraction.verdict,
            needsConfirmation: false,
            normalizedValue: null,
            reason: extraction.reason || 'Answer did not address the question clearly.',
        };
    }
    const age = signupProfile.age;
    const isAdult = age !== null && age >= 18;
    const isUnder18 = age !== null && age < 18;
    const val = extraction.value;
    switch (questionId) {
        case 'q01': {
            const text = typeof val === 'string' ? val.trim() : normalizeText(val?.goal_detail ?? val?.value ?? raw);
            if (!text || text.length < 3 || isNoiseOrUnknown(text) || EXPLICIT_NONE_RE.test(text)) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please describe the specific health or fitness change you want to make.',
                };
            }
            const realism = parseWeeklyWeightRateAndImpossibility(raw + ' ' + text, {});
            if (realism.impossible) {
                return {
                    accepted: false,
                    verdict: 'unrealistic',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'That goal is not physically possible or safe. What realistic health change would you like to aim for?',
                };
            }
            if (isUnder18 && realism.kgChange !== undefined && realism.direction) {
                return {
                    accepted: false,
                    verdict: 'unrealistic',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Because you are under 18, we avoid numeric weight-change targets and focus on healthy habits like strength, energy, and balanced meals—please involve a parent or doctor if needed.',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: text,
                reason: '',
            };
        }
        case 'q02': {
            const obj = typeof val === 'object' && val !== null && !Array.isArray(val) ? val : {};
            const noTargetPhrase = obj.has_target === false ||
                /\b(no target|no deadline|no timeline|koi target nahi|koi deadline nahi|no rush|whenever)\b/i.test(raw);
            const description = normalizeText(obj.description) ||
                (noTargetPhrase ? 'No fixed deadline; gradual steady progress' : raw);
            const realism = parseWeeklyWeightRateAndImpossibility(raw + ' ' + description, obj);
            if (realism.impossible) {
                return {
                    accepted: false,
                    verdict: 'unrealistic',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: "That much change in such a short time isn't possible or safe. What would feel realistic over the next few months?",
                };
            }
            if (isUnder18) {
                if (!noTargetPhrase &&
                    (realism.kgChange !== undefined || realism.targetWeightKg !== undefined || realism.direction !== undefined)) {
                    return {
                        accepted: false,
                        verdict: 'unrealistic',
                        needsConfirmation: false,
                        normalizedValue: null,
                        reason: 'Since you are under 18, let us skip a numeric weight-change target and keep a general healthy-habits pace. Please check with a parent and doctor too.',
                    };
                }
                return {
                    accepted: true,
                    verdict: 'valid',
                    needsConfirmation: false,
                    normalizedValue: {
                        has_target: false,
                        description: noTargetPhrase ? 'General healthy habits (under 18, no numeric weight target)' : description,
                    },
                    reason: '',
                };
            }
            // Adult realism checks (age >= 18)
            if (isAdult) {
                // Rate check if both kgChange and durationWeeks are known
                if (realism.kgChange !== undefined && realism.durationWeeks && realism.durationWeeks > 0) {
                    const ratePerWeek = realism.kgChange / realism.durationWeeks;
                    if (realism.direction === 'loss' && ratePerWeek > questions_config_js_1.REALISM_CONFIG.maxWeeklyLossKg) {
                        return {
                            accepted: false,
                            verdict: 'unrealistic',
                            needsConfirmation: false,
                            normalizedValue: null,
                            reason: `Losing ${realism.kgChange} kg in ${Math.round(realism.durationWeeks * 10) / 10} weeks is faster than the safe 1 kg per week limit. What timeline would feel realistic?`,
                        };
                    }
                    if (realism.direction === 'gain' && ratePerWeek > questions_config_js_1.REALISM_CONFIG.maxWeeklyGainKg) {
                        return {
                            accepted: false,
                            verdict: 'unrealistic',
                            needsConfirmation: false,
                            normalizedValue: null,
                            reason: `Gaining ${realism.kgChange} kg in ${Math.round(realism.durationWeeks * 10) / 10} weeks is faster than the safe 0.5 kg per week pace. What longer timeline would work?`,
                        };
                    }
                    if (!realism.direction && ratePerWeek > questions_config_js_1.REALISM_CONFIG.maxWeeklyLossKg) {
                        return {
                            accepted: false,
                            verdict: 'unrealistic',
                            needsConfirmation: false,
                            normalizedValue: null,
                            reason: 'That rate of weight change is faster than what is safe. What gradual timeline feels realistic over the next few months?',
                        };
                    }
                }
                // BMI < 18.5 check against signup height (checking spoken target or signup target weight)
                const heightCm = signupProfile.height_cm;
                if (heightCm && heightCm > 80) {
                    const heightM = heightCm / 100;
                    const currentWeight = signupProfile.weight_kg;
                    const currentBmi = currentWeight ? currentWeight / (heightM * heightM) : null;
                    let impliedTargetWeight = realism.targetWeightKg;
                    if (!impliedTargetWeight && currentWeight && realism.kgChange && realism.direction === 'loss') {
                        impliedTargetWeight = currentWeight - realism.kgChange;
                    }
                    else if (!impliedTargetWeight && !noTargetPhrase && signupProfile.target_weight_kg) {
                        impliedTargetWeight = signupProfile.target_weight_kg;
                    }
                    if (impliedTargetWeight && impliedTargetWeight > 0) {
                        const targetBmi = impliedTargetWeight / (heightM * heightM);
                        const alreadyBelowNormalMovingUp = currentBmi !== null &&
                            currentWeight !== null &&
                            currentBmi < questions_config_js_1.REALISM_CONFIG.minHealthyAdultBmi &&
                            impliedTargetWeight > currentWeight;
                        if (targetBmi < questions_config_js_1.REALISM_CONFIG.minHealthyAdultBmi && !alreadyBelowNormalMovingUp) {
                            return {
                                accepted: false,
                                verdict: 'unrealistic',
                                needsConfirmation: false,
                                normalizedValue: null,
                                reason: `A target weight around ${Math.round(impliedTargetWeight * 10) / 10} kg brings BMI below 18.5 for your height. Please check with a doctor before aiming below 18.5 BMI, or let us set a healthier goal or "no weight target".`,
                            };
                        }
                    }
                }
            }
            if (!noTargetPhrase && !description) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please share a target or timeline in mind, or say "no target".',
                };
            }
            const normalizedQ02 = {
                has_target: !noTargetPhrase,
                description,
            };
            if (obj.metric || realism.direction)
                normalizedQ02.metric = obj.metric || (realism.direction === 'loss' ? 'weight_loss' : 'weight_gain');
            if (obj.change_value !== undefined || realism.kgChange !== undefined) {
                normalizedQ02.change_value = obj.change_value ?? realism.kgChange;
            }
            if (realism.durationWeeks !== undefined) {
                normalizedQ02.duration_weeks = Math.round(realism.durationWeeks * 100) / 100;
            }
            if (realism.targetWeightKg !== undefined) {
                normalizedQ02.target_weight_kg = realism.targetWeightKg;
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: normalizedQ02,
                reason: '',
            };
        }
        case 'q05': {
            const explicitNone = hasExplicitNone(raw) && cleanStringList(Array.isArray(val) ? val : val?.medical_conditions).length === 0;
            const list = explicitNone ? [] : cleanStringList(Array.isArray(val) ? val : val?.medical_conditions);
            if (!explicitNone && list.length === 0) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please let me know if you have any medical conditions, or say none if you do not.',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: list,
                reason: '',
            };
        }
        case 'q06': {
            const rawArr = Array.isArray(val) ? val : Array.isArray(val?.injuries) ? val.injuries : [];
            const parsedInjuries = rawArr
                .map((item) => {
                if (typeof item === 'string') {
                    const bp = item.trim();
                    return bp && !EXPLICIT_NONE_RE.test(bp) && !hasExplicitNone(bp) ? { body_part: bp.toLowerCase(), note: raw || bp } : null;
                }
                if (item && typeof item === 'object') {
                    const bp = normalizeText(item.body_part).toLowerCase();
                    const note = normalizeText(item.note) || bp;
                    return bp && !EXPLICIT_NONE_RE.test(bp) && !hasExplicitNone(bp) ? { body_part: bp, note } : null;
                }
                return null;
            })
                .filter(Boolean);
            const explicitNone = hasExplicitNone(raw) && parsedInjuries.length === 0;
            const injuries = explicitNone ? [] : parsedInjuries;
            if (!explicitNone && injuries.length === 0) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please name the injured/painful body part (or say "none" if you have no pain or injury).',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: injuries,
                reason: '',
            };
        }
        case 'q07': {
            const obj = typeof val === 'object' && val !== null ? { ...(existingPartial || {}), ...val } : { ...(existingPartial || {}) };
            const allNonePhrase = /\b(no to both|neither|no restriction.*no symptom|none for both|dono nahi|kuch nahi)\b/i.test(raw);
            let doctorRestricted = typeof obj.doctor_restricted === 'boolean' ? obj.doctor_restricted : allNonePhrase ? false : undefined;
            // Deterministic rescue if user clearly answered both in raw
            if (doctorRestricted === undefined && /\b(no doctor|doctor.*no|not restricted)\b/i.test(raw)) {
                doctorRestricted = false;
            }
            const symptomsRaw = Array.isArray(obj.symptoms)
                ? cleanStringList(obj.symptoms).map((s) => s.toLowerCase())
                : undefined;
            const symptomsAnswered = symptomsRaw !== undefined ||
                allNonePhrase ||
                /\b(no (chest pain|dizziness|breathlessness|symptoms)|none of those)\b/i.test(raw);
            if (doctorRestricted === undefined || !symptomsAnswered) {
                const partial = {};
                if (doctorRestricted !== undefined)
                    partial.doctor_restricted = doctorRestricted;
                if (symptomsAnswered)
                    partial.symptoms = symptomsRaw || [];
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    partialValue: partial,
                    reason: doctorRestricted === undefined
                        ? 'Please confirm whether any doctor has ever restricted exercise for you.'
                        : 'Please also confirm whether you experience chest pain, dizziness, or unusual breathlessness.',
                };
            }
            const symptoms = symptomsRaw || [];
            const normalized = {
                doctor_restricted: doctorRestricted,
                symptoms,
                note: normalizeText(obj.note) || (doctorRestricted || symptoms.length > 0 ? raw : 'none'),
            };
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: normalized,
                triggersClearance: doctorRestricted || symptoms.length > 0,
                reason: '',
            };
        }
        case 'q09': {
            const obj = typeof val === 'object' && val !== null ? { ...(existingPartial || {}), ...val } : { ...(existingPartial || {}) };
            const has = typeof obj.has === 'boolean' ? obj.has : hasExplicitNone(raw) ? false : undefined;
            if (has === undefined) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please confirm yes or no if you have had any recent surgery or major illness.',
                };
            }
            if (has) {
                const what = normalizeText(obj.what);
                const when = normalizeText(obj.when);
                if (!what || !when) {
                    return {
                        accepted: false,
                        verdict: 'incomplete',
                        needsConfirmation: false,
                        normalizedValue: null,
                        partialValue: { has: true, ...(what ? { what } : {}), ...(when ? { when } : {}) },
                        reason: !what
                            ? 'Please tell me what the surgery or major illness was (and when it happened).'
                            : 'Please also tell me roughly when that surgery or illness occurred.',
                    };
                }
                const normalized = { has: true, what, when };
                return {
                    accepted: true,
                    verdict: 'valid',
                    needsConfirmation: false,
                    normalizedValue: normalized,
                    reason: '',
                };
            }
            const normalized = { has: false };
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: normalized,
                reason: '',
            };
        }
        case 'q11': {
            const obj = typeof val === 'object' && val !== null ? { ...(existingPartial || {}), ...val } : { ...(existingPartial || {}) };
            const bothNone = hasExplicitNone(raw) ||
                /\b(no allergies.*no intolerances|none for both|neither|no food allergy or intolerance)\b/i.test(raw);
            const intoleranceMentionedInRaw = /\b(intoleran(t|ce)|lactose|gluten)\b/i.test(raw);
            const rawAllergies = Array.isArray(obj.allergies) ? obj.allergies : bothNone ? [] : undefined;
            const rawIntolerances = Array.isArray(obj.intolerances)
                ? obj.intolerances
                : bothNone || intoleranceMentionedInRaw
                    ? []
                    : undefined;
            if (rawAllergies === undefined || rawIntolerances === undefined) {
                const partial = {};
                if (rawAllergies !== undefined)
                    partial.allergies = cleanStringList(rawAllergies);
                if (rawIntolerances !== undefined)
                    partial.intolerances = cleanStringList(rawIntolerances);
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    partialValue: partial,
                    reason: rawAllergies === undefined
                        ? 'Please tell me whether you have any food allergies.'
                        : 'I have your food allergies — do you also have any food intolerances like lactose or gluten intolerance (or none)?',
                };
            }
            // Deterministic classification rule: lactose intolerance is ALWAYS an intolerance, never an allergy.
            const allergiesOut = [];
            const intolerancesOut = cleanStringList(rawIntolerances).map((s) => s.toLowerCase().includes('lactose') ? 'lactose' : s.toLowerCase());
            for (const item of cleanStringList(rawAllergies)) {
                const lower = item.toLowerCase();
                if (lower.includes('lactose')) {
                    if (!intolerancesOut.includes('lactose'))
                        intolerancesOut.push('lactose');
                }
                else if (lower.includes('intoleran')) {
                    const cleaned = lower.replace(/intoleran(ce|t)/g, '').trim() || lower;
                    if (!intolerancesOut.includes(cleaned))
                        intolerancesOut.push(cleaned);
                }
                else {
                    if (!allergiesOut.includes(lower))
                        allergiesOut.push(lower);
                }
            }
            // Also inspect raw utterance for "lactose intolerant" just in case
            if (/\blactose\s*(intoleran(t|ce))?/i.test(raw) && !intolerancesOut.includes('lactose')) {
                intolerancesOut.push('lactose');
            }
            const normalized = {
                allergies: allergiesOut,
                intolerances: Array.from(new Set(intolerancesOut)),
            };
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: normalized,
                reason: '',
            };
        }
        case 'q13': {
            const explicitNone = hasExplicitNone(raw) && cleanStringList(Array.isArray(val) ? val : val?.food_exclusions).length === 0;
            const list = explicitNone ? [] : cleanStringList(Array.isArray(val) ? val : val?.food_exclusions);
            if (!explicitNone && list.length === 0) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please name any foods you dislike or avoid, or say "none".',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: list.map((s) => s.toLowerCase()),
                reason: '',
            };
        }
        case 'q14': {
            const allowed = new Set(['self', 'family', 'mess_tiffin', 'outside', 'other']);
            const rawArr = Array.isArray(val) ? val : Array.isArray(val?.food_source) ? val.food_source : typeof val === 'string' ? [val] : [];
            const mapped = rawArr
                .map((s) => String(s || '').trim().toLowerCase())
                .map((s) => {
                if (s.includes('self') || s.includes('myself') || s.includes('i cook'))
                    return 'self';
                if (s.includes('family') || s.includes('mom') || s.includes('mother') || s.includes('wife') || s.includes('parent') || s.includes('cook at home'))
                    return 'family';
                if (s.includes('mess') || s.includes('tiffin') || s.includes('pg') || s.includes('hostel'))
                    return 'mess_tiffin';
                if (s.includes('outside') || s.includes('order') || s.includes('swiggy') || s.includes('zomato') || s.includes('restaurant'))
                    return 'outside';
                if (allowed.has(s))
                    return s;
                return null;
            })
                .filter((s) => Boolean(s && allowed.has(s)));
            const deduped = Array.from(new Set(mapped));
            if (deduped.length === 0) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please choose at least one food source: self, family, mess/tiffin, outside, or other.',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: deduped,
                reason: '',
            };
        }
        case 'q16': {
            const rawArr = Array.isArray(val) ? val : Array.isArray(val?.meal_timings) ? val.meal_timings : [];
            const meals = [];
            for (const item of rawArr) {
                if (!item || typeof item !== 'object')
                    continue;
                const meal = normalizeText(item.meal).toLowerCase();
                const skipped = Boolean(item.skipped);
                const timeStr = normalizeText(item.time);
                if (!meal)
                    continue;
                if (!skipped) {
                    const parsed = parseTimeToHHMM(timeStr);
                    if (!parsed && !/^(morning|noon|afternoon|evening|night|early morning|late night|\d{1,2}\s*[-to]+\s*\d{1,2}\s*(am|pm)?)/i.test(timeStr)) {
                        continue;
                    }
                    meals.push({ meal, time: parsed ? parsed.hhmm : timeStr, skipped: false });
                }
                else {
                    meals.push({ meal, time: '', skipped: true });
                }
            }
            if (!meals.some((m) => !m.skipped)) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please share at least one regular meal and its approximate time (skipped meals can be noted too).',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: meals,
                reason: '',
            };
        }
        case 'q18': {
            const obj = typeof val === 'object' && val !== null ? { ...(existingPartial || {}), ...val } : { ...(existingPartial || {}) };
            const periodRaw = normalizeText(obj.caffeine_period || obj.period).toLowerCase();
            const rawWeekly = typeof obj.caffeine_cups_per_week === 'number' && !isNaN(obj.caffeine_cups_per_week)
                ? obj.caffeine_cups_per_week
                : undefined;
            let cups = typeof obj.caffeine_cups_per_day === 'number' && !isNaN(obj.caffeine_cups_per_day)
                ? obj.caffeine_cups_per_day
                : undefined;
            if (rawWeekly !== undefined && rawWeekly >= 0) {
                if (rawWeekly > 105) {
                    return {
                        accepted: false,
                        verdict: 'unrealistic',
                        needsConfirmation: false,
                        normalizedValue: null,
                        reason: 'Weekly tea or coffee cups look unrealistic (max 15 per day / 105 per week).',
                    };
                }
                cups = rawWeekly === 0 ? 0 : Math.max(0.1, Math.round((rawWeekly / 7) * 100) / 100);
            }
            else if (periodRaw === 'week' && cups !== undefined && cups > 0 && cups === Math.trunc(cups)) {
                // Keep exact weekly equivalent if caller passed count with period='week'
                const wk = cups;
                cups = Math.max(0.1, Math.round((wk / 7) * 100) / 100);
                obj.caffeine_cups_per_week = wk;
            }
            const sugarRaw = normalizeText(obj.sugar_intake).toLowerCase();
            const validSugar = new Set(['none', 'low', 'moderate', 'high']);
            if (cups === undefined || !validSugar.has(sugarRaw)) {
                const partial = {};
                if (cups !== undefined && cups >= questions_config_js_1.REALISM_CONFIG.caffeineMinCups && cups <= questions_config_js_1.REALISM_CONFIG.caffeineMaxCups) {
                    partial.caffeine_cups_per_day = cups;
                    if (obj.caffeine_cups_per_week !== undefined)
                        partial.caffeine_cups_per_week = obj.caffeine_cups_per_week;
                    if (periodRaw)
                        partial.caffeine_period = periodRaw;
                }
                if (validSugar.has(sugarRaw))
                    partial.sugar_intake = sugarRaw;
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    partialValue: partial,
                    reason: cups === undefined
                        ? 'Please tell me how many cups of tea or coffee you have per day or per week (0 to 15 per day).'
                        : 'Please also tell me whether your sugary food/drink intake is none, low, moderate, or high.',
                };
            }
            if (cups < questions_config_js_1.REALISM_CONFIG.caffeineMinCups || cups > questions_config_js_1.REALISM_CONFIG.caffeineMaxCups) {
                return {
                    accepted: false,
                    verdict: 'unrealistic',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please give daily tea or coffee cups between 0 and 15.',
                };
            }
            const normalized = {
                caffeine_cups_per_day: cups > 0 && cups < 1 ? Math.round(cups * 100) / 100 : Math.round(cups * 10) / 10,
                sugar_intake: sugarRaw,
            };
            if (periodRaw === 'week' || obj.caffeine_cups_per_week !== undefined) {
                normalized.caffeine_period = 'week';
                if (obj.caffeine_cups_per_week !== undefined) {
                    normalized.caffeine_cups_per_week = obj.caffeine_cups_per_week;
                }
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: normalized,
                reason: '',
            };
        }
        case 'q19': {
            const obj = typeof val === 'object' && val !== null ? val : {};
            const noLimit = Boolean(obj.no_limit) || /\b(no limit|no budget limit|budget not an issue|no strict budget|unlimited)\b/i.test(raw);
            if (noLimit) {
                return {
                    accepted: true,
                    verdict: 'valid',
                    needsConfirmation: false,
                    normalizedValue: { no_limit: true },
                    reason: '',
                };
            }
            const amount = typeof obj.amount_inr === 'number' && !isNaN(obj.amount_inr) ? obj.amount_inr : undefined;
            const period = normalizeText(obj.period).toLowerCase();
            if (!amount || amount <= 0 || !['day', 'week', 'month'].includes(period)) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please mention an INR amount above 0 along with day, week, or month (or say "no limit").',
                };
            }
            const normalized = { no_limit: false, amount_inr: Math.round(amount), period };
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: normalized,
                reason: '',
            };
        }
        case 'q21': {
            // Reject ranges such as "3 to 4", "4-5"
            if (/\b\d\s*(to|-|or)\s*\d\b/i.test(raw)) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please pick one exact number of days per week from 1 to 7 rather than a range.',
                };
            }
            const days = typeof val === 'number' ? val : typeof val?.workout_days_per_week === 'number' ? val.workout_days_per_week : NaN;
            if (isNaN(days) || !Number.isInteger(days)) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please give a single whole number between 1 and 7.',
                };
            }
            if (days === 0) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Even 1 short home session a week helps build the habit—could we start with at least 1 day?',
                };
            }
            if (days < 1 || days > 7) {
                return {
                    accepted: false,
                    verdict: 'unrealistic',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Workout days per week must be between 1 and 7.',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: days,
                reason: '',
            };
        }
        case 'q23': {
            const obj = typeof val === 'object' && val !== null ? { ...(existingPartial || {}), ...val } : { ...(existingPartial || {}) };
            const rawEquipStr = typeof obj.equipment === 'string' ? normalizeText(obj.equipment).toLowerCase() : '';
            const strNoneEquip = /^(none|no|nothing|nil|na|n\/a|no equipments?|zero equipment|bodyweight(?: only)?|koi equipment nahi|kuch nahi)$/.test(rawEquipStr);
            if (typeof obj.equipment === 'string') {
                obj.equipment = strNoneEquip
                    ? []
                    : rawEquipStr
                        .split(/,|and/)
                        .map((s) => s.trim())
                        .filter(Boolean);
            }
            const mentionsGym = /\b(gym|fitness center|health club)\b/i.test(raw) && !/\b(no gym|not going to gym|don'?t go to gym)\b/i.test(raw);
            const noEquipPhrase = /\b(no equipments?|zero equipment|bodyweight only|nothing at home|kuch nahi|koi equipment nahi)\b/i.test(raw) || strNoneEquip;
            const equipmentProvided = Array.isArray(obj.equipment) || noEquipPhrase || Array.isArray(existingPartial?.equipment) || mentionsGym;
            const equipment = noEquipPhrase && !Array.isArray(existingPartial?.equipment) && !mentionsGym
                ? []
                : mentionsGym && (!Array.isArray(obj.equipment) || obj.equipment.length === 0)
                    ? ['dumbbell', 'barbell', 'cable', 'leverage machine', 'smith machine']
                    : cleanStringList(obj.equipment ?? existingPartial?.equipment ?? []).map((e) => e.toLowerCase());
            const spaceRaw = normalizeText(obj.space).toLowerCase();
            const validSpace = ['small', 'medium', 'large'].includes(spaceRaw)
                ? spaceRaw
                : mentionsGym
                    ? 'large'
                    : undefined;
            if (!equipmentProvided || !validSpace) {
                const partial = {};
                if (equipmentProvided)
                    partial.equipment = equipment;
                if (validSpace)
                    partial.space = validSpace;
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    partialValue: partial,
                    reason: !equipmentProvided
                        ? 'Please tell me what workout equipment you have at home (or say "no equipment") along with your space.'
                        : 'Got your home equipment—how much space do you have at home: small, medium, or large?',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: { equipment, space: validSpace },
                reason: '',
            };
        }
        case 'q24': {
            const allowed = new Set(['yoga', 'strength', 'cardio', 'mixed']);
            const rawArr = Array.isArray(val) ? val : Array.isArray(val?.workout_preference) ? val.workout_preference : typeof val === 'string' ? [val] : [];
            const mapped = rawArr
                .map((s) => String(s || '').trim().toLowerCase())
                .map((s) => {
                if (s.includes('yoga') || s.includes('stretch'))
                    return 'yoga';
                if (s.includes('strength') || s.includes('weight') || s.includes('resistance') || s.includes('muscle'))
                    return 'strength';
                if (s.includes('cardio') || s.includes('hiit') || s.includes('walk') || s.includes('run'))
                    return 'cardio';
                if (s.includes('mix'))
                    return 'mixed';
                return allowed.has(s) ? s : null;
            })
                .filter((s) => Boolean(s && allowed.has(s)));
            const deduped = Array.from(new Set(mapped));
            if (deduped.length === 0) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please choose at least one preferred workout style: yoga, strength, cardio, or mixed.',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: deduped,
                reason: '',
            };
        }
        case 'q25': {
            const obj = typeof val === 'object' && val !== null ? val : typeof val === 'string' ? { slot: val } : {};
            const slotRaw = normalizeText(obj.slot ?? obj.workout_time).toLowerCase();
            if (!['morning', 'afternoon', 'evening', 'night', 'flexible'].includes(slotRaw)) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please choose one workout window: morning, afternoon, evening, night, or flexible.',
                };
            }
            let timeHhmm;
            if (obj.time_hhmm) {
                const parsed = parseTimeToHHMM(String(obj.time_hhmm));
                if (parsed)
                    timeHhmm = parsed.hhmm;
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: timeHhmm ? { slot: slotRaw, time_hhmm: timeHhmm } : { slot: slotRaw },
                reason: '',
            };
        }
        case 'q27': {
            const obj = typeof val === 'object' && val !== null ? { ...(existingPartial || {}), ...val } : { ...(existingPartial || {}) };
            const bedParsed = parseTimeToHHMM(String(obj.bed_time || ''));
            const wakeParsed = parseTimeToHHMM(String(obj.wake_time || ''));
            const qualityRaw = normalizeText(obj.quality).toLowerCase();
            const validQuality = ['good', 'average', 'poor'].includes(qualityRaw) ? qualityRaw : undefined;
            if (!bedParsed || !wakeParsed || !validQuality) {
                const partial = {};
                if (bedParsed)
                    partial.bed_time = bedParsed.hhmm;
                if (wakeParsed)
                    partial.wake_time = wakeParsed.hhmm;
                if (validQuality)
                    partial.quality = validQuality;
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    partialValue: partial,
                    reason: !bedParsed
                        ? 'Please tell me what time you usually go to sleep.'
                        : !wakeParsed
                            ? 'Please tell me what time you usually wake up.'
                            : 'Please also rate your sleep quality as good, average, or poor.',
                };
            }
            const computedHours = computeSleepHours(bedParsed.hhmm, wakeParsed.hhmm);
            if (computedHours === null) {
                return {
                    accepted: false,
                    verdict: 'unclear',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Could not compute sleep duration from those times. Please give bedtime and wake time.',
                };
            }
            const normalized = {
                bed_time: bedParsed.hhmm,
                wake_time: wakeParsed.hhmm,
                hours: computedHours,
                quality: validQuality,
            };
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: normalized,
                reason: '',
            };
        }
        case 'q28': {
            const obj = typeof val === 'object' && val !== null ? val : typeof val === 'string' ? { category: val } : {};
            const catRaw = normalizeText(obj.category ?? obj.occupation_activity).toLowerCase();
            if (!['desk', 'field', 'student', 'homemaker', 'physical_labour', 'other'].includes(catRaw)) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please choose your typical daytime activity: desk, field, student, homemaker, physical_labour, or other.',
                };
            }
            const desc = normalizeText(obj.description);
            if (catRaw === 'other' && desc.length < 3) {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    partialValue: { category: 'other' },
                    reason: 'Could you share a short description of your typical day?',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: desc ? { category: catRaw, description: desc } : { category: catRaw },
                reason: '',
            };
        }
        case 'q30': {
            const obj = typeof val === 'object' && val !== null ? { ...(existingPartial || {}), ...val } : { ...(existingPartial || {}) };
            const allNone = /\b(none for all|all none|don'?t use any|never touched any|teeno nahi|none at all|no smoking alcohol or tobacco)\b/i.test(raw);
            const allowed = new Set(['none', 'occasional', 'regular']);
            const smoking = normalizeText(obj.smoking || (allNone ? 'none' : '')).toLowerCase();
            const alcohol = normalizeText(obj.alcohol || (allNone ? 'none' : '')).toLowerCase();
            const tobacco = normalizeText(obj.tobacco || (allNone ? 'none' : '')).toLowerCase();
            if (!allowed.has(smoking) || !allowed.has(alcohol) || !allowed.has(tobacco)) {
                const partial = {};
                if (allowed.has(smoking))
                    partial.smoking = smoking;
                if (allowed.has(alcohol))
                    partial.alcohol = alcohol;
                if (allowed.has(tobacco))
                    partial.tobacco = tobacco;
                const missing = [
                    !allowed.has(smoking) ? 'smoking' : null,
                    !allowed.has(alcohol) ? 'alcohol' : null,
                    !allowed.has(tobacco) ? 'tobacco' : null,
                ].filter(Boolean);
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    partialValue: partial,
                    reason: `Please specify none, occasional, or regular for ${missing.join(', ')}.`,
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: { smoking, alcohol, tobacco },
                reason: '',
            };
        }
        default:
            // Extensible path for any future question added in questions.config.ts
            if (val === undefined || val === null || val === '') {
                return {
                    accepted: false,
                    verdict: 'incomplete',
                    needsConfirmation: false,
                    normalizedValue: null,
                    reason: 'Please provide a valid answer.',
                };
            }
            return {
                accepted: true,
                verdict: 'valid',
                needsConfirmation: false,
                normalizedValue: val,
                reason: '',
            };
    }
}
/**
 * Layer 3: Pre-commit verification. Re-validates every answer and checks cross-question contradictions.
 */
function runLayer3PreCommitValidation(answers, signupProfile) {
    const reopen = new Set();
    const reasons = [];
    // 1. Re-validate all configured questions
    for (const q of questions_config_js_1.ONBOARDING_QUESTIONS) {
        const entry = answers[q.id];
        if (!entry || entry.status !== 'answered') {
            reopen.add(q.id);
            reasons.push(`${q.id} is not in answered state.`);
            continue;
        }
        // Wrap answer as alreadyConfirmed for deterministic structural check
        const rawForCheck = q.id === 'q05' && Array.isArray(entry.value) && entry.value.length === 0
            ? 'none'
            : q.id === 'q06' && Array.isArray(entry.value) && entry.value.length === 0
                ? 'none'
                : q.id === 'q13' && Array.isArray(entry.value) && entry.value.length === 0
                    ? 'none'
                    : entry.raw_utterance || JSON.stringify(entry.value);
        const check = validateQuestionAnswer({
            questionId: q.id,
            extraction: {
                question_id: q.id,
                verdict: 'valid',
                value: entry.value,
                raw_utterance: rawForCheck,
                reason: '',
                confidence: 1,
            },
            signupProfile,
            alreadyConfirmed: true,
        });
        if (!check.accepted) {
            reopen.add(q.id);
            reasons.push(`${q.id} failed Layer 3 re-validation: ${check.reason}`);
        }
    }
    // 2. Cross-question contradiction checks
    const q05Val = Array.isArray(answers.q05?.value) ? answers.q05.value : [];
    const q06Val = Array.isArray(answers.q06?.value) ? answers.q06.value : [];
    const q07Val = answers.q07?.value || {};
    const q09Val = answers.q09?.value || {};
    const q09Raw = `${answers.q09?.value?.what || ''} ${answers.q09?.raw_utterance || ''}`.toLowerCase();
    const q05Raw = q05Val.join(' ').toLowerCase();
    const q06Raw = q06Val.map((i) => `${i.body_part} ${i.note}`).join(' ').toLowerCase();
    // Example from spec: doctor restriction mentioned in q09 or q05/q06 but denied in q07
    const restrictionHintRegex = /\b(doctor (told|advised|restricted|forbade|said no|banned)|avoid exercise|not allowed to exercise|bed rest|no workout)\b/i;
    if (q07Val.doctor_restricted === false &&
        (restrictionHintRegex.test(q09Raw) || restrictionHintRegex.test(q05Raw) || restrictionHintRegex.test(q06Raw))) {
        reopen.add('q07');
        reasons.push('Doctor restriction mentioned elsewhere contradicts q07 doctor_restricted=false.');
    }
    // Contradiction check: severe chest/cardiac issue in q05/q09 vs denied symptoms/restriction in q07
    if (q07Val.doctor_restricted === false &&
        (!Array.isArray(q07Val.symptoms) || q07Val.symptoms.length === 0) &&
        /\b(heart attack|angina|bypass|stent|pacemaker|arrhythmia|cardiac)\b/i.test(`${q05Raw} ${q09Raw}`)) {
        reopen.add('q07');
        reasons.push('Cardiac history in medical conditions or surgery requires confirming q07 exercise risk.');
    }
    // Compute exercise_clearance_required flag (Section 9)
    const hasPregnancyOrDelivery = /\b(pregnant|pregnancy|postpartum|recent delivery|recently delivered)\b/i.test(q05Raw);
    const hasQ07Risk = Boolean(q07Val.doctor_restricted) ||
        (Array.isArray(q07Val.symptoms) && q07Val.symptoms.length > 0);
    const exerciseClearanceRequired = hasQ07Risk || hasPregnancyOrDelivery;
    return {
        ok: reopen.size === 0,
        reopenQuestionIds: Array.from(reopen),
        reasons,
        exerciseClearanceRequired,
    };
}

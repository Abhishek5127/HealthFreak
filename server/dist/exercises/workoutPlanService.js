"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkoutPlanService = void 0;
exports.isWorkoutCreationRequest = isWorkoutCreationRequest;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const exerciseLibraryService_js_1 = require("./exerciseLibraryService.js");
const curated3dIds_js_1 = require("./curated3dIds.js");
const routinePlanStoreService_js_1 = require("../services/routinePlanStoreService.js");
const workoutSlots_config_js_1 = require("./workoutSlots.config.js");
const memSavedWorkouts = new Map();
const MEDIA_BUCKET = 'exercise-media';
const SIGNED_THUMB_TTL = 3600;
const MAIN_LIFT_PIN_DAYS = 28;
const RECENCY_WORKOUT_WINDOW = 3;
const PAIN_SIGNAL_REGEX = /\b(pain|hurt|hurts|hurting|ache|aching|injur\w*|sore(?:ness)?|strain(?:ed)?|sprain\w*|stiff(?:ness)?|issue|problem|discomfort|bothering|avoid|no pressure|recovering|fracture\w*|torn|tear|dard|takleef|chot)\b/i;
function isWorkoutCreationRequest(message) {
    const m = String(message || '').toLowerCase();
    if (!m.trim())
        return false;
    // Never hijack meal, diet, nutrition, food, skincare, or sleep requests as workouts (plural-aware)
    const hasExplicitWorkoutKeyword = /\b(workouts?|exercises?|gym|lift|lifting|weights|pushups?|push-ups?|squats?|planks?|biceps?|triceps?|chest|pectorals?|pecs?|back|lats?|shoulders?|delts?|abs|core|legs?|quads?|hamstrings?|glutes?|calves|cardio|hiit|yoga|asanas?|meditat\w*|pranayam\w*|breath(?:ing|work)?|mindful\w*|pilates|calisthenics|stretch\w*|flexib\w*|mobility|athletic\w*|agility)\b/i.test(m);
    const isNonWorkoutChartOrRoutine = /\b(meals?|diets?|foods?|fruits?|dishes?|recipes?|khana|sabji|sabzi|skincare|skin\s*care|glow|nutrition|breakfasts?|lunches?|snacks?|dinners?|sleep\s*routine|bedtime\s*routine|morning\s*routine|skin\s*routine)\b/i.test(m);
    if (isNonWorkoutChartOrRoutine && !hasExplicitWorkoutKeyword) {
        return false;
    }
    if (/\b(something different|another workout|another one|different routine|new workout|make another|regenerate|swap(?:\s+this|\s+out|\s+exercise|\s+it)?|replace(?:\s+this|\s+one|\s+exercise|\s+it)?)\b/i.test(m)) {
        return true;
    }
    // Require real movement/muscle/workout nouns (NOT bare "routine" or "plan" which also mean food/skincare routines)
    const hasWorkoutNoun = /\b(workouts?|exercises?|training|gym\s+session|split|biceps?|triceps?|fore[- ]?arms?|forarms?|wrists?|grip|chest|pectorals?|pecs?|back|lats?|shoulders?|delts?|core|abs|waist|legs?|quads?|hamstrings?|glutes?|calves|calf|neck|cardio|hiit|push\s+day|pull\s+day|leg\s+day|upper\s+body|full\s+body|yoga|asanas?|meditat\w*|pranayam\w*|breath(?:ing|work)?|mindful\w*|stretch\w*|flexib\w*|mobility|athletic\w*|agility|posture)\b/i.test(m);
    const hasRequestVerb = /\b(create|make|build|generate|suggest|recommend|give|plan|design|prepare|show|want|need|chahiye|banao|batao|do|karna|karni|start|today'?s|switch to|only|just|please|try|instead)\b/i.test(m);
    const explicitPlanPhrase = /\b(workout\s+plan|workouts?\s+routine|exercise\s+plan|yoga\s+plan|meditation\s+plan|stretching\s+plan|athletic\s+plan|recommend\s+(?:me\s+)?exercises?|suggest\s+(?:me\s+)?workouts?|exercises?\s+(?:can i do|for me|should i)|make\s+(?:a|me)\s+(?:\w+\s+)?(?:workout|yoga|meditation|stretch)|today'?s\s+(?:workout|yoga|meditation|practice))\b/i.test(m);
    // Avoid triggering workout creation on pure symptom/pain questions that don't mention workout/exercise/routine/plan
    const isPureQuestionAboutPain = PAIN_SIGNAL_REGEX.test(m) &&
        !/\b(workouts?|exercises?|workout\s+routine|workout\s+plan|stretch\w*|mobility|yoga|meditat\w*)\b/i.test(m);
    if (isPureQuestionAboutPain)
        return false;
    return explicitPlanPhrase || (hasWorkoutNoun && hasRequestVerb);
}
const THUMB_URL_CACHE = new Map();
const EXERCISE_TEXT_CACHE = new Map();
const RECOMMEND_POOL_CACHE = new Map();
const RECOMMEND_POOL_INFLIGHT = new Map();
async function getExerciseTextsBatch(pool, ids) {
    const out = new Map();
    const missing = [];
    for (const id of ids) {
        const cached = EXERCISE_TEXT_CACHE.get(id);
        if (cached)
            out.set(id, cached);
        else
            missing.push(id);
    }
    if (missing.length > 0) {
        const res = await pool.query(`SELECT id, instructions_en, instructions_hi, steps_en, steps_hi
       FROM public.exercises WHERE id = ANY($1::uuid[])`, [missing]);
        for (const r of res.rows) {
            const val = {
                instructions_en: String(r.instructions_en || ''),
                instructions_hi: String(r.instructions_hi || ''),
                steps_en: Array.isArray(r.steps_en) ? r.steps_en : [],
                steps_hi: Array.isArray(r.steps_hi) ? r.steps_hi : [],
            };
            EXERCISE_TEXT_CACHE.set(String(r.id), val);
            out.set(String(r.id), val);
        }
    }
    return out;
}
let ACTIVE_EXERCISE_META_CACHE = null;
async function getActiveExerciseMetaMap(pool) {
    const now = Date.now();
    if (ACTIVE_EXERCISE_META_CACHE && ACTIVE_EXERCISE_META_CACHE.expiresAt > now) {
        return ACTIVE_EXERCISE_META_CACHE.byId;
    }
    const res = await pool.query(`SELECT id, source_id, position, is_unilateral, gif_path
     FROM public.exercises
     WHERE is_active = TRUE AND needs_review = FALSE`);
    const byId = new Map();
    for (const r of res.rows) {
        if (!curated3dIds_js_1.ALLOWED_3D_SOURCE_IDS.has(String(r.source_id)))
            continue;
        byId.set(String(r.id), {
            position: String(r.position || 'standing'),
            is_unilateral: Boolean(r.is_unilateral),
            gif_path: String(r.gif_path || ''),
        });
    }
    ACTIVE_EXERCISE_META_CACHE = { byId, expiresAt: now + 10 * 60 * 1000 };
    return byId;
}
async function signThumbnailsBatch(paths) {
    const map = new Map();
    const unique = [...new Set(paths.map((p) => String(p || '').replace(/^\/+/, '')).filter(Boolean))];
    if (unique.length === 0)
        return map;
    const sb = supabaseClient_js_1.SupabaseDb.getClient();
    const now = Date.now();
    const missing = [];
    for (const p of unique) {
        // 3D rendered previews live in public `app-assets/exercise-previews/*` for non-expiring chat/list loading
        if (p.startsWith('previews/')) {
            const publicUrl = sb.storage.from('app-assets').getPublicUrl(`exercise-previews/${p.slice('previews/'.length)}`).data.publicUrl;
            if (publicUrl) {
                map.set(p, publicUrl);
                continue;
            }
        }
        const cached = THUMB_URL_CACHE.get(p);
        if (cached && cached.expiresAt > now) {
            map.set(p, cached.url);
        }
        else {
            missing.push(p);
        }
    }
    if (missing.length === 0)
        return map;
    try {
        const { data, error } = await sb.storage.from(MEDIA_BUCKET).createSignedUrls(missing, SIGNED_THUMB_TTL);
        if (!error && data) {
            const expiresAt = now + 45 * 60 * 1000;
            for (const item of data) {
                if (item.path && item.signedUrl) {
                    map.set(item.path, item.signedUrl);
                    THUMB_URL_CACHE.set(item.path, { url: item.signedUrl, expiresAt });
                }
            }
        }
    }
    catch (err) {
        console.warn('[WorkoutPlanService] Failed signing thumbnails:', err?.message);
    }
    return map;
}
function normalizeBaseName(name) {
    return String(name || '')
        .replace(/\b(v\.\s*\d+|\(.*?\))\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}
/**
 * Extracts sentence/clause-scoped pain tokens from natural conversation text without
 * misclassifying workout targets (e.g. "shoulder workout" != shoulder pain).
 */
function extractPainContextFromText(text, options = {}) {
    const clauses = String(text || '')
        .replace(/_/g, ' ')
        .split(/[|.;\n]+|\b(?:but|and also|though)\b/i)
        .map((c) => c.trim())
        .filter(Boolean);
    const tokens = new Set();
    const cautions = new Set();
    const bodyParts = new Set();
    const targets = new Set();
    let isPregnant = false;
    let hasLegInjury = false;
    let conservativeMode = false;
    for (const clause of clauses) {
        const lc = clause.toLowerCase();
        if (/\b(pregnan\w*|expecting|prenatal|trimester|garbhvati|maternity)\b/i.test(lc)) {
            isPregnant = true;
            conservativeMode = true;
            cautions.add('lower_back');
            cautions.add('hip');
            tokens.add('lower_back');
            tokens.add('hip');
        }
        const hasPainPhrase = options.assumeAllIsCondition || PAIN_SIGNAL_REGEX.test(lc);
        if (!hasPainPhrase)
            continue;
        // Negation sanity: "no pain" or "pain free"
        if (/\b(no|without|resolved|healed|gone)\s+(?:more\s+)?(pain|injury|issue|problem)\b/i.test(lc) || /\bpain[- ]?free\b/i.test(lc)) {
            continue;
        }
        if (/\b(leg|legs|foot|feet|shin|calf|calves|quad|quads|hamstring|hamstrings|thigh|knee|knees|ankle|ankles|hip|hips|acl|meniscus|patella|achilles|cannot stand|can't put weight on leg|fractured leg)\b/i.test(lc)) {
            if (/\b(knee|knees|acl|meniscus|patella|leg)\b/i.test(lc)) {
                tokens.add('knee');
                cautions.add('knee');
            }
            if (/\b(ankle|ankles|foot|feet|achilles|shin|calf|calves|leg)\b/i.test(lc)) {
                tokens.add('ankle');
                cautions.add('ankle');
            }
            if (/\b(hip|hips|leg)\b/i.test(lc)) {
                tokens.add('hip');
                cautions.add('hip');
            }
            if (/\b(leg injury|hurt(?:ing)? leg|leg pain|cannot stand|can't put weight|fractured leg|acl|meniscus)\b/i.test(lc)) {
                hasLegInjury = true;
                bodyParts.add('upper legs');
                bodyParts.add('lower legs');
                targets.add('quads');
                targets.add('hamstrings');
                targets.add('glutes');
                targets.add('calves');
                targets.add('adductors');
                targets.add('abductors');
            }
        }
        if (/\b(upper[- ]?back|thoracic)\b/i.test(lc)) {
            tokens.add('upper back');
            cautions.add('lower_back');
            bodyParts.add('back');
            conservativeMode = true;
        }
        else if (/\b(lower[- ]?back|back|spine|sciatica|slip disc|kamar|peeth)\b/i.test(lc)) {
            tokens.add('lower_back');
            cautions.add('lower_back');
        }
        if (/\b(shoulder|shoulders|rotator|deltoid|kandh\w*)\b/i.test(lc)) {
            tokens.add('shoulder');
            cautions.add('shoulder');
        }
        if (/\b(neck|cervical|gardan)\b/i.test(lc)) {
            tokens.add('neck');
            cautions.add('neck');
        }
        if (/\b(wrist|wrists|carpal|kalai)\b/i.test(lc)) {
            tokens.add('wrist');
            cautions.add('wrist');
        }
        if (/\b(elbow|elbows|tennis elbow|golfer'?s elbow|kohni)\b/i.test(lc)) {
            tokens.add('elbow');
            cautions.add('elbow');
        }
        if (/\b(joint|joints|arthritis)\b/i.test(lc)) {
            tokens.add('joint');
            conservativeMode = true;
        }
    }
    return {
        painTokens: [...tokens],
        isPregnant,
        hasLegInjury,
        conservativeMode,
        excludedBodyParts: [...bodyParts],
        excludedTargets: [...targets],
        excludedCautions: [...cautions],
    };
}
class WorkoutPlanService {
    /**
     * Resolves all known profile facts, injuries, pregnancy, mood, and BOTH current message
     * and recent conversation history into deterministic safety + personalization constraints.
     */
    static async resolveConstraints(userId, userMessage = '', conversationHistory = [], explicitMood) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const parsedIntent = (0, workoutSlots_config_js_1.parseWorkoutRequest)(userMessage);
        let goal = 'metabolic_fitness';
        let workoutLocation = 'home';
        let profileEquipment = [];
        let activityLevel = 'moderately_active';
        let weightKg = 68;
        let snapshotMood = null;
        const knownConditions = [];
        const openIssueTexts = [];
        const [contextRes, hp] = await Promise.all([
            pool
                ? pool
                    .query(`SELECT
                 (SELECT row_to_json(p) FROM (
                    SELECT goal, workout_location, workout_equipment, activity_level, weight_kg
                    FROM public.profiles WHERE id = $1 LIMIT 1
                  ) p) AS profile,
                 (SELECT coalesce(json_agg(condition_name), '[]'::json)
                    FROM public.health_conditions
                    WHERE user_id = $1 AND active = TRUE) AS conditions,
                 (SELECT coalesce(json_agg(trim(coalesce(title, '') || ' ' || coalesce(category, ''))), '[]'::json)
                    FROM public.user_issues
                    WHERE user_id = $1 AND status IN ('open', 'improving')) AS issues`, [userId])
                    .catch(() => ({ rows: [] }))
                : Promise.resolve({ rows: [] }),
            sessionService_js_1.OnboardingSessionService.getHealthProfile(userId),
        ]);
        const ctxRow = contextRes.rows[0];
        if (ctxRow?.profile) {
            const p = ctxRow.profile;
            if (p.goal)
                goal = String(p.goal);
            if (p.workout_location === 'home' || p.workout_location === 'gym' || p.workout_location === 'both') {
                workoutLocation = p.workout_location;
            }
            if (Array.isArray(p.workout_equipment))
                profileEquipment = p.workout_equipment;
            if (p.activity_level)
                activityLevel = String(p.activity_level);
            if (p.weight_kg)
                weightKg = Number(p.weight_kg) || 68;
        }
        if (Array.isArray(ctxRow?.conditions)) {
            for (const c of ctxRow.conditions) {
                if (c)
                    knownConditions.push(String(c));
            }
        }
        if (Array.isArray(ctxRow?.issues)) {
            for (const iss of ctxRow.issues) {
                if (iss)
                    openIssueTexts.push(String(iss));
            }
        }
        const clearancePending = (0, sessionService_js_1.isExerciseClearancePending)(hp);
        const memConditions = (healthMemoryStore_js_1.healthMemoryStore.healthConditions.get(userId) || [])
            .filter((c) => c.active)
            .map((c) => c.conditionName);
        const memFacts = healthMemoryStore_js_1.healthMemoryStore
            .getActiveProfileFacts(userId)
            .map((f) => `${f.key} ${typeof f.value === 'string' ? f.value : JSON.stringify(f.value)}`);
        const hpConditions = hp?.medical_conditions || [];
        // Conversation history user turns (scanned synchronously so same-session pain isn't missed!)
        const userHistoryTexts = (conversationHistory || [])
            .filter((h) => {
            const r = String(h.role || h.speaker || '').toLowerCase();
            return r === 'user' || r === '';
        })
            .map((h) => String(h.content || h.text || '').trim())
            .filter(Boolean);
        const structuredConditionSignals = extractPainContextFromText([...knownConditions, ...memConditions, ...memFacts, ...openIssueTexts, ...hpConditions].join(' | '), { assumeAllIsCondition: true });
        const conversationSignals = extractPainContextFromText([...userHistoryTexts, userMessage].join(' | '), {
            assumeAllIsCondition: false,
        });
        // Merge location override from userMessage
        if (parsedIntent.locationOverride) {
            workoutLocation = parsedIntent.locationOverride;
        }
        if (parsedIntent.noEquipmentRequested) {
            // User explicitly asked for zero equipment; never drop into gym-only machines unless location explicit
            if (!parsedIntent.locationOverride)
                workoutLocation = workoutLocation === 'gym' ? 'both' : 'home';
        }
        const rawProfileEquipment = [...profileEquipment]
            .map((e) => String(e).toLowerCase().trim())
            .filter(Boolean);
        let equipmentOwned = [];
        let recommendSqlEquipment = [];
        if (parsedIntent.noEquipmentRequested) {
            equipmentOwned = [];
            recommendSqlEquipment = [];
        }
        else if (parsedIntent.equipmentOverride && parsedIntent.equipmentOverride.length > 0) {
            equipmentOwned = [...new Set(parsedIntent.equipmentOverride)];
            // Allow gym support gear (bench, etc.) at gym so "dumbbell only" still includes dumbbell bench press etc.
            recommendSqlEquipment =
                workoutLocation === 'gym' || workoutLocation === 'both'
                    ? [...new Set([...equipmentOwned, 'bench', 'incline bench', 'decline bench', 'preacher bench', 'floor', 'wall', 'mat'])]
                    : equipmentOwned;
        }
        else if (workoutLocation === 'gym' && rawProfileEquipment.length === 0) {
            equipmentOwned = [...workoutSlots_config_js_1.COMMERCIAL_GYM_EQUIPMENT];
            recommendSqlEquipment = [...workoutSlots_config_js_1.COMMERCIAL_GYM_EQUIPMENT];
        }
        else {
            equipmentOwned = [...new Set(rawProfileEquipment)];
            recommendSqlEquipment =
                workoutLocation === 'gym' && rawProfileEquipment.length > 0
                    ? [...new Set([...rawProfileEquipment, 'bench', 'incline bench', 'decline bench', 'preacher bench', 'pull-up bar', 'squat rack', 'dip bars', 'floor', 'wall', 'mat'])]
                    : [...new Set(rawProfileEquipment)];
        }
        const level = activityLevel === 'very_active'
            ? 'advanced'
            : activityLevel === 'moderately_active'
                ? 'intermediate'
                : 'beginner';
        const excludedCautions = new Set([
            ...structuredConditionSignals.excludedCautions,
            ...conversationSignals.excludedCautions,
        ]);
        const excludedBodyParts = new Set([
            ...structuredConditionSignals.excludedBodyParts,
            ...conversationSignals.excludedBodyParts,
        ]);
        const excludedTargets = new Set([
            ...structuredConditionSignals.excludedTargets,
            ...conversationSignals.excludedTargets,
        ]);
        const painAreasForSql = [
            ...new Set([...structuredConditionSignals.painTokens, ...conversationSignals.painTokens]),
        ];
        const isPregnant = structuredConditionSignals.isPregnant || conversationSignals.isPregnant;
        const hasLegInjury = structuredConditionSignals.hasLegInjury || conversationSignals.hasLegInjury;
        let conservativeMode = structuredConditionSignals.conservativeMode || conversationSignals.conservativeMode;
        const notes = [];
        if (isPregnant) {
            notes.push('Pregnancy safety: excluded heavy lifts (barbells/machines/weighted), lying/prone, high impact & intensity >= 4.');
        }
        if (hasLegInjury) {
            notes.push('Leg injury safety: zero leg-pressuring exercises (excluded lower body, squats, lunges, hinges & impacts).');
        }
        if (painAreasForSql.includes('upper back')) {
            conservativeMode = true;
            notes.push('Upper back conservative protection active.');
        }
        if (painAreasForSql.includes('lower_back')) {
            notes.push('Back protection: excluded lower_back loading exercises.');
        }
        for (const p of ['shoulder', 'neck', 'wrist', 'elbow', 'knee', 'ankle', 'hip']) {
            if (excludedCautions.has(p) && !notes.some((n) => n.toLowerCase().includes(p))) {
                notes.push(`${p.charAt(0).toUpperCase() + p.slice(1)} protection active.`);
            }
        }
        if (painAreasForSql.includes('joint')) {
            conservativeMode = true;
            notes.push('General joint conservative protection active.');
        }
        // Resolve mood: explicit > message > conversation history > check-in memory > daily snapshot > Balanced
        const historyMood = [...userHistoryTexts].reverse().map(workoutSlots_config_js_1.extractMoodFromText).find(Boolean) || null;
        const msgMood = (0, workoutSlots_config_js_1.extractMoodFromText)(userMessage);
        const checkinMoodFact = healthMemoryStore_js_1.healthMemoryStore
            .getActiveProfileFacts(userId)
            .find((f) => f.key === 'last_checkin_mood')?.value;
        const checkinMood = typeof checkinMoodFact === 'string' ? checkinMoodFact : null;
        const mood = (0, workoutSlots_config_js_1.normalizeMoodValue)(explicitMood || msgMood || historyMood || checkinMood || snapshotMood || 'Balanced');
        const workoutPreferences = [];
        return {
            location: workoutLocation,
            equipmentOwned,
            recommendSqlEquipment,
            strictEquipmentOnly: parsedIntent.strictEquipmentOnly,
            noEquipmentRequested: parsedIntent.noEquipmentRequested,
            goal,
            workoutPreferences,
            mood,
            level,
            weightKg,
            isPregnant,
            hasLegInjury,
            painAreasForSql,
            excludedCautions: [...excludedCautions],
            excludedBodyParts: [...excludedBodyParts],
            excludedTargets: [...excludedTargets],
            conservativeMode,
            clearancePending,
            requestedFocus: parsedIntent.focusKeys,
            parsedIntent,
            notes,
            rawConditions: [
                ...knownConditions,
                ...memConditions,
                ...openIssueTexts,
                ...hpConditions,
                ...painAreasForSql.map((p) => `${p} pain`),
            ].filter(Boolean),
        };
    }
    /**
     * Builds and validates the candidate pool via SQL `public.recommend_exercises(...)` + DB verification.
     * Never invents exercises or loosens pain/equipment/location filters.
     */
    static async buildValidatedCandidatePool(constraints) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            throw new Error('Database pool unavailable');
        const cacheKey = JSON.stringify({
            loc: constraints.location,
            eq: [...constraints.recommendSqlEquipment].sort(),
            goal: constraints.goal,
            mood: constraints.mood,
            lvl: constraints.level,
            pains: [...constraints.painAreasForSql].sort(),
            strictEq: constraints.strictEquipmentOnly,
            noEq: constraints.noEquipmentRequested,
            eqOwned: constraints.strictEquipmentOnly ? [...constraints.equipmentOwned].sort() : [],
            leg: constraints.hasLegInjury,
            preg: constraints.isPregnant,
            cons: constraints.conservativeMode,
            clr: constraints.clearancePending,
            excl: [...constraints.excludedCautions].sort(),
        });
        const cached = RECOMMEND_POOL_CACHE.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.result;
        }
        const existingPromise = RECOMMEND_POOL_INFLIGHT.get(cacheKey);
        if (existingPromise) {
            return existingPromise;
        }
        const fetchPromise = (async () => {
            const recRes = await exerciseLibraryService_js_1.ExerciseLibraryService.recommendExercises({
                location: constraints.location,
                equipmentOwned: constraints.recommendSqlEquipment,
                goal: constraints.goal,
                mood: constraints.mood,
                level: constraints.level,
                painAreas: constraints.painAreasForSql,
                recentlyDoneIds: [],
                limit: 1500,
                offset: 0,
                skipMediaSigning: true,
            });
            if (recRes.items.length === 0) {
                const emptyResult = {
                    candidates: [],
                    poolById: new Map(),
                    recommendSafety: {
                        conservativeMode: recRes.safety.conservativeMode,
                        unmappedPainAreas: recRes.safety.unmappedPainAreas,
                    },
                };
                RECOMMEND_POOL_CACHE.set(cacheKey, { result: emptyResult, expiresAt: Date.now() + 900000 });
                return emptyResult;
            }
            // Validate every ID returned from recommend_exercises against active non-review DB rows
            const activeMetaMap = await getActiveExerciseMetaMap(pool);
            const validated = [];
            for (const rec of recRes.items) {
                if (!curated3dIds_js_1.ALLOWED_3D_SOURCE_IDS.has(String(rec.source_id)))
                    continue;
                const meta = activeMetaMap.get(String(rec.id));
                if (!meta || rec.needs_review)
                    continue;
                const r = {
                    id: rec.id,
                    source_id: rec.source_id,
                    name: rec.name,
                    slug: rec.slug,
                    body_part: rec.body_part,
                    target_muscle: rec.target_muscle,
                    secondary_muscles: rec.secondary_muscles,
                    equipment: rec.equipment,
                    support_equipment: rec.support_equipment,
                    machine_name: rec.machine_name,
                    requires_equipment: rec.requires_equipment,
                    location: rec.location,
                    difficulty: rec.difficulty,
                    exercise_type: rec.exercise_type,
                    mechanic: rec.mechanic,
                    movement_pattern: rec.movement_pattern,
                    position: meta.position,
                    is_unilateral: meta.is_unilateral,
                    impact_level: rec.impact_level,
                    intensity: rec.intensity,
                    goal_tags: rec.goal_tags,
                    mood_tags: rec.mood_tags,
                    caution_areas: rec.caution_areas,
                    default_sets: rec.default_sets,
                    default_reps: rec.default_reps,
                    default_duration_sec: rec.default_duration_sec,
                    rest_sec: rec.rest_sec,
                    met_estimate: rec.met_estimate,
                    instructions_en: '',
                    instructions_hi: '',
                    steps_en: [],
                    steps_hi: [],
                    thumb_path: rec.thumb_path,
                    gif_path: meta.gif_path,
                    attribution: rec.attribution,
                    needs_review: rec.needs_review,
                    is_active: true,
                    score: rec.score,
                };
                const nameLower = String(r.name || '').toLowerCase();
                const bodyPartLower = String(r.body_part || '').toLowerCase();
                const targetLower = String(r.target_muscle || '').toLowerCase();
                const equipLower = String(r.equipment || '').toLowerCase();
                const secondaries = Array.isArray(r.secondary_muscles)
                    ? r.secondary_muscles.map((s) => String(s).toLowerCase())
                    : [];
                const cautions = Array.isArray(r.caution_areas)
                    ? r.caution_areas.map((c) => String(c).toLowerCase())
                    : [];
                // Hard verification: caution_areas
                if (constraints.excludedCautions.some((c) => cautions.includes(c)))
                    continue;
                // Hard verification: strict equipment overrides ("no equipment" / "dumbbell only")
                if (constraints.noEquipmentRequested) {
                    if (r.requires_equipment || equipLower !== 'body weight')
                        continue;
                }
                else if (constraints.strictEquipmentOnly && constraints.equipmentOwned.length > 0) {
                    const eqMatches = constraints.equipmentOwned.some((allowed) => equipLower === allowed ||
                        (equipLower === 'resistance band' && allowed === 'band') ||
                        (equipLower === 'band' && allowed === 'resistance band'));
                    if (!eqMatches)
                        continue;
                }
                // Hard verification: Leg injury zero-leg-pressure
                if (constraints.hasLegInjury) {
                    if (['upper legs', 'lower legs', 'cardio'].includes(bodyPartLower))
                        continue;
                    if (['quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'cardiovascular system'].includes(targetLower))
                        continue;
                    if (secondaries.some((s) => ['quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'].includes(s)))
                        continue;
                    if (['squat', 'lunge', 'hinge'].includes(String(r.movement_pattern || '').toLowerCase()))
                        continue;
                    if (r.exercise_type === 'plyometric' || r.impact_level !== 'low')
                        continue;
                    if (/(squat|lunge|deadlift|leg|calf|jump|run|step-up|thruster|burpee|clean|snatch|sprint|walk|march)/i.test(nameLower))
                        continue;
                }
                // Hard verification: Pregnancy
                if (constraints.isPregnant) {
                    if (['barbell', 'ez barbell', 'olympic barbell', 'trap bar', 'sled machine', 'weighted', 'tire', 'hammer'].includes(equipLower))
                        continue;
                    if (Number(r.intensity) > 3 || r.difficulty === 'advanced' || r.impact_level !== 'low' || r.exercise_type === 'plyometric')
                        continue;
                    if (String(r.position || '').toLowerCase() === 'lying')
                        continue;
                    if (/(deadlift|heavy|clean|snatch|crunch|sit-up|sit up|leg raise|russian twist|v-up|jackknife|prone|superman|cobra|jump|burpee|sprint|plyo|plyometric)/i.test(nameLower)) {
                        continue;
                    }
                }
                // Hard verification: Conservative mode & Doctor clearance
                if (constraints.conservativeMode || recRes.safety.conservativeMode) {
                    if (r.impact_level === 'high' || r.exercise_type === 'plyometric' || Number(r.intensity) > 3)
                        continue;
                }
                if (constraints.clearancePending) {
                    if (!['stretch', 'mobility'].includes(r.exercise_type) || Number(r.intensity) > 2 || r.impact_level !== 'low')
                        continue;
                }
                validated.push(r);
            }
            const poolById = new Map(validated.map((r) => [r.id, r]));
            const result = {
                candidates: validated,
                poolById,
                recommendSafety: {
                    conservativeMode: recRes.safety.conservativeMode,
                    unmappedPainAreas: recRes.safety.unmappedPainAreas,
                },
            };
            RECOMMEND_POOL_CACHE.set(cacheKey, { result, expiresAt: Date.now() + 900000 });
            return result;
        })();
        RECOMMEND_POOL_INFLIGHT.set(cacheKey, fetchPromise);
        try {
            return await fetchPromise;
        }
        finally {
            RECOMMEND_POOL_INFLIGHT.delete(cacheKey);
        }
    }
    static buildMuscleAliasTerms(targets, bodyParts) {
        const aliases = new Set([...targets, ...bodyParts]);
        if (aliases.has('shoulders') || aliases.has('delts')) {
            aliases.add('shoulders');
            aliases.add('delts');
            aliases.add('deltoids');
            aliases.add('rear deltoids');
            aliases.add('anterior deltoids');
        }
        if (aliases.has('biceps') || aliases.has('upper arms')) {
            aliases.add('biceps');
        }
        if (aliases.has('triceps') || aliases.has('upper arms')) {
            aliases.add('triceps');
        }
        if (aliases.has('pectorals') || aliases.has('chest')) {
            aliases.add('pectorals');
            aliases.add('chest');
        }
        if (aliases.has('abs') || aliases.has('waist')) {
            aliases.add('abs');
            aliases.add('core');
            aliases.add('obliques');
        }
        return [...aliases];
    }
    static matchesSlot(row, slot, strictLevel) {
        const bp = String(row.body_part || '').toLowerCase();
        const tgt = String(row.target_muscle || '').toLowerCase();
        const pat = String(row.movement_pattern || '').toLowerCase();
        const mech = String(row.mechanic || '').toLowerCase();
        const exType = String(row.exercise_type || '').toLowerCase();
        const secondaries = Array.isArray(row.secondary_muscles)
            ? row.secondary_muscles.map((s) => String(s).toLowerCase())
            : [];
        const primaryFocusMatch = (!slot.targetMuscles && !slot.bodyParts) ||
            Boolean(slot.targetMuscles && slot.targetMuscles.includes(tgt)) ||
            Boolean(slot.bodyParts && slot.bodyParts.includes(bp));
        let focusMatch = primaryFocusMatch;
        if (!focusMatch && strictLevel === 'secondary_fallback') {
            const wanted = this.buildMuscleAliasTerms(new Set((slot.targetMuscles || []).map((s) => s.toLowerCase())), new Set((slot.bodyParts || []).map((s) => s.toLowerCase())));
            focusMatch = secondaries.some((s) => wanted.includes(s));
        }
        if (!focusMatch)
            return false;
        if (slot.allowedExerciseTypes &&
            slot.allowedExerciseTypes.length > 0 &&
            !slot.allowedExerciseTypes.includes(exType)) {
            return false;
        }
        if (strictLevel === 'secondary_fallback') {
            if (!slot.allowMobilityOrStretch && slot.role !== 'warmup' && ['stretch'].includes(exType)) {
                return false;
            }
            return true;
        }
        if (strictLevel === 'focus_only')
            return true;
        if (slot.requireAngleMatch && slot.angleRegex) {
            const re = new RegExp(slot.angleRegex, 'i');
            if (!re.test(String(row.name || '')))
                return false;
        }
        if (slot.role === 'warmup') {
            return (['stretch', 'mobility'].includes(exType) ||
                Number(row.intensity) <= 2 ||
                (slot.movementPatterns ? slot.movementPatterns.includes(pat) : true));
        }
        if (!slot.allowMobilityOrStretch && ['stretch', 'mobility'].includes(exType)) {
            return false;
        }
        if (slot.targetMuscles && !slot.targetMuscles.includes(tgt)) {
            return false;
        }
        if (slot.movementPatterns && slot.movementPatterns.length > 0 && !slot.movementPatterns.includes(pat)) {
            return false;
        }
        if (slot.preferMechanic && slot.role === 'main' && mech !== slot.preferMechanic) {
            return false;
        }
        return true;
    }
    static weightedRandomPick(items, scorer) {
        const scored = items.map((item) => ({ item, score: scorer(item) }));
        const maxScore = Math.max(...scored.map((s) => s.score));
        const weights = scored.map((s) => Math.exp((s.score - maxScore) * 0.45));
        const total = weights.reduce((a, b) => a + b, 0);
        let r = Math.random() * total;
        for (let i = 0; i < scored.length; i++) {
            r -= weights[i];
            if (r <= 0)
                return scored[i].item;
        }
        return scored[scored.length - 1].item;
    }
    static async loadUserHistoryAndPins(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return { history: [], activePins: new Map() };
        const res = await pool.query(`SELECT
         (SELECT coalesce(json_agg(h), '[]'::json) FROM (
            SELECT id, workout_activity_id, request_kind, focus_keys, trained_muscles, exercise_ids, slot_selections, created_at
            FROM public.workout_generation_history
            WHERE user_id = $1
            ORDER BY created_at DESC
            LIMIT 30
          ) h) AS history_rows,
         (SELECT coalesce(json_agg(p), '[]'::json) FROM (
            SELECT muscle_group, exercise_id, source_id, exercise_name
            FROM public.user_main_lift_pins
            WHERE user_id = $1 AND expires_at > NOW()
          ) p) AS pin_rows`, [userId]);
        const row = res.rows[0] || {};
        const historyRows = Array.isArray(row.history_rows) ? row.history_rows : [];
        const pinRows = Array.isArray(row.pin_rows) ? row.pin_rows : [];
        const activePins = new Map();
        for (const p of pinRows) {
            activePins.set(String(p.muscle_group), {
                exerciseId: String(p.exercise_id),
                sourceId: String(p.source_id),
                exerciseName: String(p.exercise_name),
            });
        }
        return { history: historyRows, activePins };
    }
    static chooseOpenSplitKey(history, constraints) {
        if (constraints.clearancePending)
            return 'mobility';
        const prefs = new Set((constraints.workoutPreferences || []).map((p) => p.toLowerCase()));
        const goalKey = String(constraints.goal || '').toLowerCase();
        let candidates;
        if (goalKey === 'energy_vitality') {
            candidates = constraints.hasLegInjury
                ? ['meditation', 'stretching', 'mobility']
                : ['meditation', 'yoga', 'stretching', 'mobility'];
        }
        else if (prefs.has('yoga') && !prefs.has('strength')) {
            candidates = constraints.hasLegInjury
                ? ['stretching', 'meditation', 'mobility', 'upper_body']
                : ['yoga', 'stretching', 'meditation', 'mobility'];
        }
        else if (goalKey === 'metabolic_fitness') {
            if (constraints.isPregnant) {
                candidates = constraints.hasLegInjury
                    ? ['stretching', 'meditation', 'upper_body']
                    : ['yoga', 'stretching', 'upper_body', 'full_body'];
            }
            else {
                candidates = constraints.hasLegInjury
                    ? ['upper_body', 'push', 'pull', 'stretching']
                    : ['athletic', 'full_body', 'yoga', 'upper_body', 'push', 'pull'];
            }
        }
        else if (goalKey === 'weight_management' ||
            goalKey === 'skincare_glow' ||
            goalKey === 'acne_control' ||
            goalKey === 'hair_health' ||
            goalKey === 'pcos_pcod' ||
            goalKey === 'thyroid_health') {
            candidates = constraints.hasLegInjury
                ? ['stretching', 'meditation', 'upper_body', 'mobility']
                : constraints.isPregnant
                    ? ['yoga', 'stretching', 'mobility', 'upper_body']
                    : ['yoga', 'stretching', 'full_body', 'athletic', 'mobility'];
        }
        else if (goalKey === 'weight_loss') {
            candidates = constraints.hasLegInjury
                ? ['upper_body', 'push', 'pull', 'arms']
                : constraints.isPregnant
                    ? ['yoga', 'stretching', 'upper_body', 'full_body']
                    : ['full_body', 'athletic', 'upper_body', 'yoga', 'push', 'pull', 'legs'];
        }
        else {
            candidates = constraints.hasLegInjury
                ? ['upper_body', 'push', 'pull', 'arms']
                : prefs.has('yoga') || prefs.has('mixed')
                    ? ['full_body', 'upper_body', 'push', 'pull', 'legs', 'yoga']
                    : ['full_body', 'upper_body', 'push', 'pull', 'legs'];
        }
        const recentFocusFlat = history
            .slice(0, 3)
            .flatMap((h) => h.focus_keys || [])
            .map((k) => String(k).toLowerCase());
        const freshSplits = candidates.filter((c) => !recentFocusFlat.includes(c));
        const poolChoices = freshSplits.length > 0 ? freshSplits : candidates.filter((c) => c !== recentFocusFlat[0]);
        const finalChoices = poolChoices.length > 0 ? poolChoices : candidates;
        return finalChoices[Math.floor(Math.random() * finalChoices.length)];
    }
    /**
     * Computes last-3 workouts recency + equipment/position history PER muscle group
     * across single-muscle, combined, and full-body/split sessions.
     */
    static buildMuscleRecencyContext(history) {
        const lastWorkoutExerciseIds = new Set(history[0]?.exercise_ids || []);
        const lastEquipByMuscle = new Map();
        const lastPosByMuscle = new Map();
        for (const h of history.slice(0, 3)) {
            for (const sel of Array.isArray(h.slot_selections) ? h.slot_selections : []) {
                const mg = String(sel?.muscleGroup || sel?.targetMuscle || '').toLowerCase();
                if (!mg)
                    continue;
                if (!lastEquipByMuscle.has(mg))
                    lastEquipByMuscle.set(mg, new Set());
                if (!lastPosByMuscle.has(mg))
                    lastPosByMuscle.set(mg, new Set());
                if (sel?.equipment)
                    lastEquipByMuscle.get(mg).add(String(sel.equipment).toLowerCase());
                if (sel?.position)
                    lastPosByMuscle.get(mg).add(String(sel.position).toLowerCase());
            }
        }
        const getRecentIdsForMuscle = (muscleGroup, bodyPart, targetMuscle) => {
            // Map<exerciseId, recencyRank (0 = most recent workout training that muscle, 1 = 2nd, 2 = 3rd)>
            const recentRank = new Map();
            const keys = new Set([muscleGroup, bodyPart, targetMuscle].map((x) => String(x || '').toLowerCase()).filter(Boolean));
            let matchedWorkouts = 0;
            for (const h of history) {
                const trained = (h.trained_muscles || []).map((t) => String(t).toLowerCase());
                const touchesMuscle = trained.some((t) => keys.has(t));
                if (!touchesMuscle)
                    continue;
                for (const id of h.exercise_ids || []) {
                    if (!recentRank.has(id))
                        recentRank.set(id, matchedWorkouts);
                }
                matchedWorkouts++;
                if (matchedWorkouts >= RECENCY_WORKOUT_WINDOW)
                    break;
            }
            return recentRank;
        };
        return { getRecentIdsForMuscle, lastEquipByMuscle, lastPosByMuscle, lastWorkoutExerciseIds };
    }
    /**
     * Generates a real, DB-backed, personalized, varied Workout Activity using `recommend_exercises`
     * + slot templates + per-muscle recency + 4-week main lift pins + goal/mood modulation.
     */
    static async generateAndSaveWorkoutActivity(params) {
        const { userId, userMessage = '', conversationHistory = [], mood: explicitMood, source = 'ai_coach', exerciseCount, skipPersist = false, } = params;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            throw new Error('Database pool unavailable');
        const [constraints, { history, activePins }] = await Promise.all([
            this.resolveConstraints(userId, userMessage, conversationHistory, explicitMood),
            this.loadUserHistoryAndPins(userId),
        ]);
        const { candidates: safePool, poolById, recommendSafety } = await this.buildValidatedCandidatePool(constraints);
        // Delegate explicit "swap this" intent ONLY when user did not ask for a completely different muscle/focus
        const requestedDifferentFocus = constraints.requestedFocus.length > 0 &&
            history.length > 0 &&
            !constraints.requestedFocus.some((fk) => (history[0].focus_keys || []).includes(fk));
        if (constraints.parsedIntent.swapSingle && !requestedDifferentFocus && history.length > 0 && history[0].workout_activity_id) {
            const swapped = await this.swapSingleSlotInWorkout({
                userId,
                workoutId: history[0].workout_activity_id,
                swapTargetHint: constraints.parsedIntent.swapTargetHint,
                constraints,
                safePool,
                poolById,
                history,
                activePins,
            });
            if (swapped)
                return swapped;
        }
        // Determine effective focus keys
        let effectiveFocusKeys = [...constraints.requestedFocus];
        let replaceAll = constraints.parsedIntent.replaceAll;
        if (replaceAll && effectiveFocusKeys.length === 0) {
            // Check recent user turns for muscle intent before falling back to open split
            const recentHistoryFocus = [...(conversationHistory || [])]
                .reverse()
                .filter((h) => String(h.role || h.speaker || '').toLowerCase() === 'user')
                .map((h) => (0, workoutSlots_config_js_1.parseWorkoutRequest)(String(h.content || h.text || '')).focusKeys)
                .find((fk) => fk.length > 0);
            const lastKeys = history[0]?.focus_keys?.filter(Boolean) || [];
            effectiveFocusKeys = recentHistoryFocus || (lastKeys.length > 0 ? lastKeys : [this.chooseOpenSplitKey(history, constraints)]);
        }
        else if (effectiveFocusKeys.length === 0) {
            effectiveFocusKeys = [this.chooseOpenSplitKey(history, constraints)];
        }
        // Check explicit focus vs leg injury safety
        if (constraints.hasLegInjury &&
            effectiveFocusKeys.some((k) => ['upper legs', 'lower legs', 'legs', 'quads', 'hamstrings', 'glutes', 'calves', 'cardio'].includes(k))) {
            return this.buildEmptySafeWorkoutResult({
                userId,
                constraints,
                focusKeys: effectiveFocusKeys,
                safePoolCount: safePool.length,
                focusPoolCount: 0,
                reason: 'Your active leg/lower-body injury protection excludes leg-loading exercises. Rest your leg and consult a doctor or physiotherapist before training lower body.',
                source,
            });
        }
        const template = (0, workoutSlots_config_js_1.buildSlotsForFocusKeys)(effectiveFocusKeys);
        const desiredCount = exerciseCount
            ? Math.max(1, Math.min(exerciseCount, template.slots.length))
            : template.targetCount;
        // Filter global focusPool (exercises matching at least one slot's bodyPart/targetMuscle)
        const focusBodyParts = new Set(template.slots.flatMap((s) => s.bodyParts || []));
        const focusTargets = new Set(template.slots.flatMap((s) => s.targetMuscles || []));
        let focusPool = safePool.filter((row) => {
            const bp = row.body_part.toLowerCase();
            const tgt = row.target_muscle.toLowerCase();
            if (focusTargets.size === 0 && focusBodyParts.size === 0)
                return true;
            return focusTargets.has(tgt) || focusBodyParts.has(bp);
        });
        // If bodyweight/location filters leave 0 primary matches for a focus (e.g., home bodyweight "shoulders"),
        // fall back cleanly to safe exercises that target those muscles via secondary_muscles instead of returning 0 exercises.
        let usedSecondaryMusclePool = false;
        if (safePool.length > 0 && focusPool.length === 0) {
            const secondaryAliases = this.buildMuscleAliasTerms(focusTargets, focusBodyParts);
            const secondaryPool = safePool.filter((row) => {
                const secs = Array.isArray(row.secondary_muscles)
                    ? row.secondary_muscles.map((s) => String(s).toLowerCase())
                    : [];
                return secs.some((s) => secondaryAliases.includes(s));
            });
            if (secondaryPool.length > 0) {
                focusPool = secondaryPool;
                usedSecondaryMusclePool = true;
            }
        }
        if (safePool.length === 0 || focusPool.length === 0) {
            return this.buildEmptySafeWorkoutResult({
                userId,
                constraints,
                focusKeys: effectiveFocusKeys,
                safePoolCount: safePool.length,
                focusPoolCount: 0,
                reason: `No safe ${template.displayName.toLowerCase()} exercises remain under your pain (${constraints.painAreasForSql.join(', ') || 'none'}), equipment, and ${constraints.location} location filters. We never override safety filters—please consult a healthcare professional or physiotherapist for safe tailored clearance.`,
                source,
            });
        }
        const recencyCtx = this.buildMuscleRecencyContext(history);
        // Choose exercises slot by slot
        const chosen = [];
        const selectedIds = new Set();
        const selectedBaseNames = new Set();
        const usedEquipments = new Map();
        const pinnedTargetMusclesInWorkout = new Set();
        const repeatedFromLastByMuscle = new Map();
        const newMainPins = new Map();
        let recencyRelaxed = false;
        const slotsToProcess = template.slots.slice(0, desiredCount);
        for (const slot of slotsToProcess) {
            if (chosen.length >= desiredCount)
                break;
            const primaryTargetForRecency = slot.targetMuscles?.[0] || slot.muscleGroup;
            const primaryBpForRecency = slot.bodyParts?.[0];
            const recentRankMap = recencyCtx.getRecentIdsForMuscle(slot.muscleGroup, primaryBpForRecency, primaryTargetForRecency);
            // Check per-muscle safe pool count for pinning (don't lock pin on a thin muscle < 10)
            const muscleSafeCount = focusPool.filter((r) => r.target_muscle.toLowerCase() === slot.muscleGroup.toLowerCase() ||
                (!slot.targetMuscles && r.body_part.toLowerCase() === slot.muscleGroup.toLowerCase())).length;
            const poolLargeEnoughForPin = muscleSafeCount >= 10;
            // 1) Check 4-week main lift progression pin (at most 1 per target_muscle, skipped on replaceAll or thin pools)
            let picked = null;
            let usedPinnedMain = false;
            if (slot.isMainLift && !replaceAll && poolLargeEnoughForPin) {
                const candidatePinKeys = [...new Set([slot.muscleGroup.toLowerCase(), ...(slot.targetMuscles || [])])];
                for (const pinKey of candidatePinKeys) {
                    const existingPin = activePins.get(pinKey);
                    if (!existingPin)
                        continue;
                    const pinnedRow = poolById.get(existingPin.exerciseId);
                    if (!pinnedRow)
                        continue;
                    const pinnedTgt = pinnedRow.target_muscle.toLowerCase();
                    if (this.matchesSlot(pinnedRow, slot, 'focus_only') &&
                        !selectedIds.has(pinnedRow.id) &&
                        !selectedBaseNames.has(normalizeBaseName(pinnedRow.name)) &&
                        !pinnedTargetMusclesInWorkout.has(pinnedTgt) &&
                        (repeatedFromLastByMuscle.get(pinnedTgt) || 0) === 0) {
                        picked = pinnedRow;
                        usedPinnedMain = true;
                        pinnedTargetMusclesInWorkout.add(pinnedTgt);
                        break;
                    }
                }
            }
            // 2) Otherwise weighted-random pick avoiding last-3 workouts + current session + rotating equipment/angles
            if (!picked) {
                const excludeCurrent = (r) => !selectedIds.has(r.id) && !selectedBaseNames.has(normalizeBaseName(r.name));
                const excludeRecentAndPrevious = (r) => {
                    if (recencyCtx.lastWorkoutExerciseIds.has(r.id))
                        return false;
                    return !recentRankMap.has(r.id);
                };
                let candidates = focusPool.filter((r) => excludeCurrent(r) && excludeRecentAndPrevious(r) && this.matchesSlot(r, slot, 'strict'));
                // For dedicated wellness/yoga/meditation/athletic slots, relax recency cleanly on strict angle match before broadening
                if (candidates.length === 0 && slot.requireAngleMatch) {
                    const relaxedStrict = focusPool.filter((r) => excludeCurrent(r) && this.matchesSlot(r, slot, 'strict'));
                    if (relaxedStrict.length > 0) {
                        const nonImm = relaxedStrict.filter((r) => !recencyCtx.lastWorkoutExerciseIds.has(r.id));
                        recencyRelaxed = true;
                        candidates = nonImm.length > 0 ? nonImm : relaxedStrict;
                    }
                }
                if (candidates.length === 0) {
                    candidates = focusPool.filter((r) => excludeCurrent(r) &&
                        excludeRecentAndPrevious(r) &&
                        this.matchesSlot(r, slot, usedSecondaryMusclePool ? 'secondary_fallback' : 'focus_only'));
                }
                // Small pool fallback: relax recency (pick oldest-used first), NEVER pad unrelated muscles
                if (candidates.length === 0) {
                    if (slot.optional && chosen.length >= Math.min(2, focusPool.length)) {
                        continue;
                    }
                    const relaxedPool = focusPool.filter((r) => excludeCurrent(r) &&
                        this.matchesSlot(r, slot, usedSecondaryMusclePool ? 'secondary_fallback' : 'focus_only'));
                    if (relaxedPool.length === 0)
                        continue;
                    const nonImmediate = relaxedPool.filter((r) => !recencyCtx.lastWorkoutExerciseIds.has(r.id));
                    if (nonImmediate.length > 0) {
                        recencyRelaxed = true;
                        candidates = nonImmediate;
                    }
                    else {
                        const safeRepeatBudget = relaxedPool.filter((r) => (repeatedFromLastByMuscle.get(r.target_muscle.toLowerCase()) || 0) < 1);
                        if (chosen.length >= 2 && safeRepeatBudget.length === 0) {
                            continue;
                        }
                        recencyRelaxed = true;
                        candidates = safeRepeatBudget.length > 0 ? safeRepeatBudget : relaxedPool;
                    }
                }
                const prescriptionPreview = (0, workoutSlots_config_js_1.computePrescriptionForSlot)({
                    goal: constraints.goal,
                    mood: constraints.mood,
                    role: slot.role,
                    exerciseType: candidates[0]?.exercise_type || 'strength',
                    defaultSets: null,
                    defaultReps: null,
                    defaultDurationSec: null,
                    isPregnant: constraints.isPregnant,
                    conservativeMode: constraints.conservativeMode || recommendSafety.conservativeMode,
                    clearancePending: constraints.clearancePending,
                });
                const prevEquip = recencyCtx.lastEquipByMuscle.get(slot.muscleGroup) || new Set();
                const prevPos = recencyCtx.lastPosByMuscle.get(slot.muscleGroup) || new Set();
                const angleRe = slot.angleRegex ? new RegExp(slot.angleRegex, 'i') : null;
                picked = this.weightedRandomPick(candidates, (item) => {
                    let w = Number(item.score || 1);
                    if (item.target_muscle.toLowerCase() === slot.muscleGroup.toLowerCase())
                        w += 5.0;
                    else if (slot.targetMuscles?.includes(item.target_muscle.toLowerCase()))
                        w += 3.0;
                    if (slot.movementPatterns?.includes(item.movement_pattern.toLowerCase()))
                        w += 2.5;
                    if (angleRe && angleRe.test(item.name))
                        w += slot.requireAngleMatch ? 8.0 : 2.5;
                    if (slot.preferMechanic && item.mechanic === slot.preferMechanic)
                        w += 2.0;
                    if (slot.preferPosition && item.position === slot.preferPosition)
                        w += 2.0;
                    if (slot.preferUnilateral && item.is_unilateral)
                        w += 2.0;
                    if (slot.allowMobilityOrStretch && ['stretch', 'mobility'].includes(item.exercise_type))
                        w += 2.0;
                    if (constraints.hasLegInjury && ['seated', 'lying'].includes(item.position))
                        w += 6.0;
                    // Equipment & position rotation across sessions & within current session
                    const eq = item.equipment.toLowerCase();
                    if (!prevEquip.has(eq))
                        w += 2.5;
                    w -= (usedEquipments.get(eq) || 0) * 1.5;
                    if (!prevPos.has(item.position.toLowerCase()))
                        w += 1.8;
                    // Intensity match with goal + mood prescription
                    w += Math.max(0, 2.0 - 0.6 * Math.abs(Number(item.intensity) - prescriptionPreview.targetIntensity));
                    // When recency relaxed, strongly favor older repeats over most-recent workout
                    const rRank = recentRankMap.get(item.id);
                    if (rRank !== undefined) {
                        w += rRank * 4.0;
                    }
                    return w;
                });
            }
            // Final validation check: picked MUST belong to validated safe pool
            if (!picked || !poolById.has(picked.id))
                continue;
            const prescription = (0, workoutSlots_config_js_1.computePrescriptionForSlot)({
                goal: constraints.goal,
                mood: constraints.mood,
                role: slot.role,
                exerciseType: picked.exercise_type,
                defaultSets: picked.default_sets,
                defaultReps: picked.default_reps,
                defaultDurationSec: picked.default_duration_sec,
                isPregnant: constraints.isPregnant,
                conservativeMode: constraints.conservativeMode || recommendSafety.conservativeMode,
                clearancePending: constraints.clearancePending,
            });
            const pickedTgt = picked.target_muscle.toLowerCase();
            selectedIds.add(picked.id);
            selectedBaseNames.add(normalizeBaseName(picked.name));
            const eqKey = picked.equipment.toLowerCase();
            usedEquipments.set(eqKey, (usedEquipments.get(eqKey) || 0) + 1);
            if (recencyCtx.lastWorkoutExerciseIds.has(picked.id)) {
                repeatedFromLastByMuscle.set(pickedTgt, (repeatedFromLastByMuscle.get(pickedTgt) || 0) + 1);
            }
            if (slot.isMainLift &&
                !usedPinnedMain &&
                poolLargeEnoughForPin &&
                !pinnedTargetMusclesInWorkout.has(pickedTgt) &&
                !newMainPins.has(pickedTgt)) {
                pinnedTargetMusclesInWorkout.add(pickedTgt);
                newMainPins.set(pickedTgt, picked);
            }
            chosen.push({
                row: picked,
                slot,
                prescription,
                isMainLiftSelected: Boolean(slot.isMainLift),
            });
        }
        if (chosen.length === 0) {
            return this.buildEmptySafeWorkoutResult({
                userId,
                constraints,
                focusKeys: effectiveFocusKeys,
                safePoolCount: safePool.length,
                focusPoolCount: focusPool.length,
                reason: 'No safe exercises remained after applying all safety constraints. Please consult a qualified doctor or physiotherapist.',
                source,
            });
        }
        const shortenedNote = chosen.length < desiredCount || recencyRelaxed
            ? `Small safe pool for ${template.displayName} (${focusPool.length} safe exercises available) — shortened session to ${chosen.length} exercise${chosen.length === 1 ? '' : 's'}${recencyRelaxed ? ' and relaxed repeat window' : ''} without adding unrelated muscles or loosening safety.`
            : null;
        return this.persistWorkoutAndHistory({
            userId,
            constraints,
            requestKind: constraints.parsedIntent.requestKind,
            focusKeys: effectiveFocusKeys,
            displayName: template.displayName,
            chosen,
            newMainPins,
            safePoolCount: safePool.length,
            focusPoolCount: focusPool.length,
            recencyRelaxed,
            shortenedNote,
            source,
            skipPersist,
        });
    }
    /**
     * Swaps ONE exercise in an existing workout (`swap this` / `/workouts/:id/swap`),
     * matching the same slot movement/muscle/safety constraints and avoiding current & recent repeats.
     */
    static async swapExerciseInWorkout(params) {
        const constraints = await this.resolveConstraints(params.userId, '');
        const { candidates: safePool, poolById } = await this.buildValidatedCandidatePool(constraints);
        const { history, activePins } = await this.loadUserHistoryAndPins(params.userId);
        return this.swapSingleSlotInWorkout({
            userId: params.userId,
            workoutId: params.workoutId,
            exerciseIndex: params.exerciseIndex,
            exerciseId: params.exerciseId,
            swapTargetHint: params.swapTargetHint,
            constraints,
            safePool,
            poolById,
            history,
            activePins,
        });
    }
    static async swapSingleSlotInWorkout(params) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return null;
        const existing = await this.getWorkoutActivityById(params.userId, params.workoutId);
        if (!existing || existing.exercises.length === 0)
            return null;
        let targetIdx = 0;
        if (typeof params.exerciseIndex === 'number' && params.exerciseIndex >= 0 && params.exerciseIndex < existing.exercises.length) {
            targetIdx = params.exerciseIndex;
        }
        else if (params.exerciseId) {
            const found = existing.exercises.findIndex((e) => e.exerciseId === params.exerciseId || e.sourceId === params.exerciseId);
            if (found >= 0)
                targetIdx = found;
        }
        else if (params.swapTargetHint) {
            const hint = params.swapTargetHint.toLowerCase();
            const ordMap = {
                first: 0, '1': 0, '1st': 0,
                second: 1, '2': 1, '2nd': 1,
                third: 2, '3': 2, '3rd': 2,
                fourth: 3, '4': 3, '4th': 3,
                fifth: 4, '5': 4, '5th': 4,
            };
            if (hint in ordMap && ordMap[hint] < existing.exercises.length) {
                targetIdx = ordMap[hint];
            }
            else {
                const nameIdx = existing.exercises.findIndex((e) => e.name.toLowerCase().includes(hint));
                if (nameIdx >= 0)
                    targetIdx = nameIdx;
            }
        }
        else {
            // Default: pick first non-warmup exercise if possible
            const nonWarmup = existing.exercises.findIndex((e) => e.slotKey && !e.slotKey.includes('warmup'));
            targetIdx = nonWarmup >= 0 ? nonWarmup : 0;
        }
        const oldEx = existing.exercises[targetIdx];
        const currentIds = new Set(existing.exercises.map((e) => e.exerciseId));
        const currentBaseNames = new Set(existing.exercises.map((e) => normalizeBaseName(e.name)));
        const recencyCtx = this.buildMuscleRecencyContext(params.history);
        const recentRankMap = recencyCtx.getRecentIdsForMuscle(oldEx.targetMuscle, oldEx.bodyPart, oldEx.targetMuscle);
        // Find slot definition from history if available, else synthesize from oldEx
        const matchingHistory = params.history.find((h) => h.workout_activity_id === params.workoutId);
        const focusKeys = matchingHistory?.focus_keys || ['full_body'];
        const tpl = (0, workoutSlots_config_js_1.buildSlotsForFocusKeys)(focusKeys);
        const slot = tpl.slots.find((s) => s.slotKey === oldEx.slotKey) || {
            slotKey: oldEx.slotKey || 'swap_slot',
            label: oldEx.slotLabel || `${oldEx.targetMuscle} Variant`,
            role: oldEx.isMainLift ? 'main' : 'angle',
            bodyParts: [oldEx.bodyPart.toLowerCase()],
            targetMuscles: [oldEx.targetMuscle.toLowerCase()],
            isMainLift: Boolean(oldEx.isMainLift),
            muscleGroup: oldEx.targetMuscle.toLowerCase(),
        };
        let candidates = params.safePool.filter((r) => !currentIds.has(r.id) &&
            !currentBaseNames.has(normalizeBaseName(r.name)) &&
            !recentRankMap.has(r.id) &&
            this.matchesSlot(r, slot, 'strict'));
        if (candidates.length === 0) {
            candidates = params.safePool.filter((r) => !currentIds.has(r.id) &&
                !currentBaseNames.has(normalizeBaseName(r.name)) &&
                !recentRankMap.has(r.id) &&
                this.matchesSlot(r, slot, 'focus_only'));
        }
        if (candidates.length === 0) {
            candidates = params.safePool.filter((r) => !currentIds.has(r.id) && this.matchesSlot(r, slot, 'focus_only'));
        }
        if (candidates.length === 0) {
            // No safe replacement exists without padding unrelated muscles -> keep existing safely
            return existing;
        }
        const picked = this.weightedRandomPick(candidates, (item) => {
            let w = Number(item.score || 1);
            if (item.equipment.toLowerCase() !== oldEx.equipment.toLowerCase())
                w += 2.5;
            if (item.position.toLowerCase() !== oldEx.position.toLowerCase())
                w += 2.0;
            const rRank = recentRankMap.get(item.id);
            if (rRank !== undefined)
                w += rRank * 4.0;
            return w;
        });
        const prescription = (0, workoutSlots_config_js_1.computePrescriptionForSlot)({
            goal: params.constraints.goal,
            mood: params.constraints.mood,
            role: slot.role,
            exerciseType: picked.exercise_type,
            defaultSets: picked.default_sets,
            defaultReps: picked.default_reps,
            defaultDurationSec: picked.default_duration_sec,
            isPregnant: params.constraints.isPregnant,
            conservativeMode: params.constraints.conservativeMode,
            clearancePending: params.constraints.clearancePending,
        });
        const [thumbMap, textRes] = await Promise.all([
            signThumbnailsBatch([picked.thumb_path]),
            pool.query(`SELECT id, instructions_en, instructions_hi, steps_en, steps_hi FROM public.exercises WHERE id = $1::uuid`, [picked.id]),
        ]);
        const textRow = textRes.rows[0] || {};
        const replacementStep = {
            exerciseId: picked.id,
            sourceId: picked.source_id,
            name: picked.name,
            bodyPart: picked.body_part,
            targetMuscle: picked.target_muscle,
            secondaryMuscles: Array.isArray(picked.secondary_muscles) ? picked.secondary_muscles : [],
            equipment: picked.equipment,
            location: picked.location,
            position: picked.position,
            sets: prescription.sets,
            reps: prescription.reps,
            durationSeconds: prescription.durationSeconds,
            restSeconds: prescription.restSeconds,
            metEstimate: Number(picked.met_estimate || 3.5),
            instructionsEn: textRow.instructions_en || '',
            instructionsHi: textRow.instructions_hi || '',
            stepsEn: Array.isArray(textRow.steps_en) ? textRow.steps_en : [],
            stepsHi: Array.isArray(textRow.steps_hi) ? textRow.steps_hi : [],
            cautionAreas: Array.isArray(picked.caution_areas) ? picked.caution_areas : [],
            thumbPath: picked.thumb_path,
            gifPath: picked.gif_path,
            thumbUrl: thumbMap.get(String(picked.thumb_path).replace(/^\/+/, '')) || null,
            attribution: picked.attribution || '© Gym visual — https://gymvisual.com/',
            whyChosen: `${slot.label} (swapped from ${oldEx.name}) • ${picked.equipment}`,
            slotKey: slot.slotKey,
            slotLabel: slot.label,
            isMainLift: Boolean(slot.isMainLift),
            targetIntensity: prescription.targetIntensity,
        };
        const updatedExercises = [...existing.exercises];
        updatedExercises[targetIdx] = replacementStep;
        const { totalDurationMin, estimatedCalories } = this.computeSessionTotals(updatedExercises, params.constraints.weightKg);
        await pool.query(`UPDATE public.workout_activities
       SET exercises = $1::jsonb, total_duration_min = $2, estimated_calories = $3, updated_at = NOW()
       WHERE id = $4::uuid AND user_id = $5`, [JSON.stringify(updatedExercises), totalDurationMin, estimatedCalories, existing.id, params.userId]);
        if (oldEx.isMainLift) {
            await pool.query(`INSERT INTO public.user_main_lift_pins (user_id, muscle_group, exercise_id, source_id, exercise_name, pinned_at, expires_at)
         VALUES ($1, $2, $3::uuid, $4, $5, NOW(), NOW() + ($6 || ' days')::interval)
         ON CONFLICT (user_id, muscle_group) DO UPDATE SET
           exercise_id = EXCLUDED.exercise_id,
           source_id = EXCLUDED.source_id,
           exercise_name = EXCLUDED.exercise_name,
           pinned_at = NOW(),
           expires_at = EXCLUDED.expires_at`, [params.userId, slot.muscleGroup, picked.id, picked.source_id, picked.name, MAIN_LIFT_PIN_DAYS]);
        }
        const trainedMuscles = [
            ...new Set(updatedExercises.flatMap((e) => [e.targetMuscle.toLowerCase(), e.bodyPart.toLowerCase()])),
        ];
        await pool.query(`INSERT INTO public.workout_generation_history (
         user_id, workout_activity_id, request_text, request_kind, focus_keys, trained_muscles,
         location, equipment_filter, pain_areas, goal, mood, intensity_target,
         exercise_ids, source_ids, slot_selections, pool_stats
       ) VALUES ($1, $2::uuid, $3, 'swap', $4, $5, $6, $7, $8, $9, $10, $11, $12::uuid[], $13, $14::jsonb, $15::jsonb)`, [
            params.userId,
            existing.id,
            `Swap ${oldEx.name} -> ${picked.name}`,
            focusKeys,
            trainedMuscles,
            params.constraints.location,
            params.constraints.equipmentOwned,
            params.constraints.painAreasForSql,
            params.constraints.goal,
            params.constraints.mood,
            prescription.targetIntensity,
            updatedExercises.map((e) => e.exerciseId),
            updatedExercises.map((e) => e.sourceId),
            JSON.stringify(updatedExercises.map((e, i) => ({
                slotIndex: i,
                slotKey: e.slotKey || `slot_${i}`,
                muscleGroup: e.targetMuscle.toLowerCase(),
                equipment: e.equipment,
                position: e.position,
                exerciseId: e.exerciseId,
                sourceId: e.sourceId,
            }))),
            JSON.stringify({ swappedFrom: oldEx.exerciseId, swappedTo: picked.id }),
        ]);
        return {
            ...existing,
            exercises: updatedExercises,
            totalDurationMin,
            estimatedCalories,
            mood: params.constraints.mood,
            targetIntensity: prescription.targetIntensity,
        };
    }
    static computeSessionTotals(exercises, weightKg) {
        const totalActiveSeconds = exercises.reduce((acc, ex) => {
            const perSetSec = ex.durationSeconds || (ex.reps || 12) * 3;
            return acc + ex.sets * (perSetSec + ex.restSeconds);
        }, 0);
        const totalDurationMin = Math.max(8, Math.round(totalActiveSeconds / 60));
        const avgMet = exercises.reduce((acc, ex) => acc + ex.metEstimate, 0) / Math.max(1, exercises.length);
        const estimatedCalories = Math.max(25, Math.round((avgMet * 3.5 * weightKg) / 200 * totalDurationMin));
        return { totalDurationMin, estimatedCalories };
    }
    static async buildEmptySafeWorkoutResult(params) {
        const template = (0, workoutSlots_config_js_1.buildSlotsForFocusKeys)(params.focusKeys);
        return {
            id: '',
            userId: params.userId,
            title: `${template.displayName} — Safety Notice`,
            subtitle: 'No safe exercises available under active filters',
            location: params.constraints.location,
            goal: params.constraints.goal,
            mood: params.constraints.mood,
            targetIntensity: 1,
            totalDurationMin: 0,
            estimatedCalories: 0,
            safetySummary: params.reason,
            safetyFlags: {
                legInjurySafe: params.constraints.hasLegInjury,
                pregnancySafe: params.constraints.isPregnant,
                clearanceRequired: params.constraints.clearancePending,
                excludedJoints: params.constraints.excludedCautions,
                conservativeMode: params.constraints.conservativeMode,
                noSafeExercises: true,
                recencyRelaxed: false,
            },
            excludedConditions: params.constraints.rawConditions,
            exercises: [],
            source: params.source,
            status: 'pending',
            createdAt: new Date().toISOString(),
            poolStats: {
                requestKind: params.constraints.parsedIntent.requestKind,
                focusKeys: params.focusKeys,
                totalSafePool: params.safePoolCount,
                focusPoolCount: params.focusPoolCount,
                recencyRelaxed: false,
                shortenedNote: params.reason,
                noSafeExercises: true,
            },
        };
    }
    static async persistWorkoutAndHistory(params) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const selectedUuids = params.chosen.map((c) => c.row.id);
        const [thumbUrls, textById] = await Promise.all([
            signThumbnailsBatch(params.chosen.map((c) => c.row.thumb_path)),
            getExerciseTextsBatch(pool, selectedUuids),
        ]);
        const exercises = params.chosen.map(({ row: r, slot, prescription, isMainLiftSelected }) => {
            const thumbPath = String(r.thumb_path);
            const tRow = textById.get(r.id) || {
                instructions_en: '',
                instructions_hi: '',
                steps_en: [],
                steps_hi: [],
            };
            const reasons = [slot.label];
            if (params.constraints.hasLegInjury)
                reasons.push(`No leg pressure (${r.position})`);
            if (params.constraints.isPregnant)
                reasons.push('Prenatal low-impact safe');
            reasons.push(`${params.constraints.mood} mood • ${prescription.sets}x${prescription.reps ?? `${prescription.durationSeconds}s`}`);
            if (params.constraints.location === 'gym')
                reasons.push(`Gym (${r.equipment})`);
            else if (!r.requires_equipment)
                reasons.push('No equipment');
            else
                reasons.push(r.equipment);
            return {
                exerciseId: r.id,
                sourceId: r.source_id,
                name: r.name,
                bodyPart: r.body_part,
                targetMuscle: r.target_muscle,
                secondaryMuscles: Array.isArray(r.secondary_muscles) ? r.secondary_muscles : [],
                equipment: r.equipment,
                location: r.location,
                position: r.position,
                sets: prescription.sets,
                reps: prescription.reps,
                durationSeconds: prescription.durationSeconds,
                restSeconds: prescription.restSeconds,
                metEstimate: Number(r.met_estimate || 3.5),
                instructionsEn: tRow.instructions_en || '',
                instructionsHi: tRow.instructions_hi || '',
                stepsEn: Array.isArray(tRow.steps_en) ? tRow.steps_en : [],
                stepsHi: Array.isArray(tRow.steps_hi) ? tRow.steps_hi : [],
                cautionAreas: Array.isArray(r.caution_areas) ? r.caution_areas : [],
                thumbPath,
                gifPath: String(r.gif_path),
                thumbUrl: thumbUrls.get(thumbPath.replace(/^\/+/, '')) || null,
                attribution: r.attribution || '© Gym visual — https://gymvisual.com/',
                whyChosen: reasons.join(' • '),
                slotKey: slot.slotKey,
                slotLabel: slot.label,
                isMainLift: isMainLiftSelected,
                targetIntensity: prescription.targetIntensity,
            };
        });
        const { totalDurationMin, estimatedCalories } = this.computeSessionTotals(exercises, params.constraints.weightKg);
        const avgTargetIntensity = Math.round(params.chosen.reduce((acc, c) => acc + c.prescription.targetIntensity, 0) /
            Math.max(1, params.chosen.length));
        const title = params.constraints.hasLegInjury
            ? 'Zero-Leg-Impact Seated Upper Workout'
            : params.constraints.isPregnant
                ? `Safe Prenatal ${params.displayName}`
                : `${params.displayName} Plan`;
        const subtitle = `${exercises.length} exercises • ${totalDurationMin} min • ${params.constraints.mood} (${params.constraints.location === 'gym' ? 'Gym' : 'Home'})`;
        const safetyNotes = [...params.constraints.notes];
        if (params.shortenedNote)
            safetyNotes.push(params.shortenedNote);
        if (safetyNotes.length === 0) {
            safetyNotes.push(`Personalized for your ${params.constraints.goal.replace(/_/g, ' ')} goal, ${params.constraints.mood} mood & ${params.constraints.location} setup.`);
        }
        const safetySummary = safetyNotes.join(' ');
        const safetyFlags = {
            legInjurySafe: params.constraints.hasLegInjury,
            pregnancySafe: params.constraints.isPregnant,
            clearanceRequired: params.constraints.clearancePending,
            excludedJoints: params.constraints.excludedCautions,
            conservativeMode: params.constraints.conservativeMode,
            noSafeExercises: false,
            recencyRelaxed: params.recencyRelaxed,
        };
        if (params.skipPersist) {
            return {
                id: `wko_routine_${Date.now()}`,
                userId: params.userId,
                title,
                subtitle,
                location: params.constraints.location,
                goal: params.constraints.goal,
                mood: params.constraints.mood,
                targetIntensity: avgTargetIntensity,
                totalDurationMin,
                estimatedCalories,
                safetySummary,
                safetyFlags,
                excludedConditions: params.constraints.rawConditions,
                exercises,
                source: params.source,
                status: 'pending',
                createdAt: new Date().toISOString(),
                poolStats: {
                    requestKind: params.requestKind,
                    focusKeys: params.focusKeys,
                    totalSafePool: params.safePoolCount,
                    focusPoolCount: params.focusPoolCount,
                    recencyRelaxed: params.recencyRelaxed,
                    shortenedNote: params.shortenedNote,
                    noSafeExercises: false,
                },
            };
        }
        // Archive older uncompleted pending plans for this user so newly generated workouts cleanly replace old ones
        await pool
            .query(`UPDATE public.workout_activities
         SET status = 'archived', updated_at = NOW()
         WHERE user_id = $1 AND status = 'pending';`, [params.userId])
            .catch(() => { });
        const insertRes = await pool.query(`INSERT INTO public.workout_activities (
         user_id, title, subtitle, location, goal,
         total_duration_min, estimated_calories, safety_summary,
         safety_flags, excluded_conditions, exercises, source, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb, $12, 'pending')
       RETURNING id, created_at`, [
            params.userId,
            title,
            subtitle,
            params.constraints.location,
            params.constraints.goal,
            totalDurationMin,
            estimatedCalories,
            safetySummary,
            JSON.stringify(safetyFlags),
            params.constraints.rawConditions,
            JSON.stringify(exercises),
            params.source,
        ]);
        const activityRow = insertRes.rows[0];
        // Record in workout_generation_history (RLS-enabled tracking table)
        const trainedMuscles = [
            ...new Set(exercises.flatMap((e) => [e.targetMuscle.toLowerCase(), e.bodyPart.toLowerCase()])),
        ];
        const slotSelections = params.chosen.map((c, idx) => ({
            slotIndex: idx,
            slotKey: c.slot.slotKey,
            slotLabel: c.slot.label,
            role: c.slot.role,
            muscleGroup: c.slot.muscleGroup,
            targetMuscle: c.row.target_muscle,
            bodyPart: c.row.body_part,
            equipment: c.row.equipment,
            position: c.row.position,
            exerciseId: c.row.id,
            sourceId: c.row.source_id,
            exerciseName: c.row.name,
            isMainLift: c.isMainLiftSelected,
            sets: c.prescription.sets,
            reps: c.prescription.reps,
            durationSeconds: c.prescription.durationSeconds,
            restSeconds: c.prescription.restSeconds,
            intensity: c.prescription.targetIntensity,
        }));
        const poolStats = {
            requestKind: params.requestKind,
            focusKeys: params.focusKeys,
            totalSafePool: params.safePoolCount,
            focusPoolCount: params.focusPoolCount,
            recencyRelaxed: params.recencyRelaxed,
            shortenedNote: params.shortenedNote,
            noSafeExercises: false,
        };
        await Promise.all([
            pool.query(`INSERT INTO public.workout_generation_history (
           user_id, workout_activity_id, request_text, request_kind, focus_keys, trained_muscles,
           location, equipment_filter, pain_areas, goal, mood, intensity_target,
           exercise_ids, source_ids, slot_selections, pool_stats
         ) VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::uuid[], $14, $15::jsonb, $16::jsonb)`, [
                params.userId,
                activityRow.id,
                params.displayName,
                ['body_part', 'target_muscle', 'split', 'combination', 'open', 'variation', 'swap'].includes(params.requestKind)
                    ? params.requestKind
                    : 'open',
                params.focusKeys,
                trainedMuscles,
                params.constraints.location,
                params.constraints.equipmentOwned,
                params.constraints.painAreasForSql,
                params.constraints.goal,
                params.constraints.mood,
                Math.max(1, Math.min(5, avgTargetIntensity)),
                exercises.map((e) => e.exerciseId),
                exercises.map((e) => e.sourceId),
                JSON.stringify(slotSelections),
                JSON.stringify(poolStats),
            ]),
            ...Array.from(params.newMainPins.entries()).map(([mg, exRow]) => pool.query(`INSERT INTO public.user_main_lift_pins (user_id, muscle_group, exercise_id, source_id, exercise_name, pinned_at, expires_at)
           VALUES ($1, $2, $3::uuid, $4, $5, NOW(), NOW() + ($6 || ' days')::interval)
           ON CONFLICT (user_id, muscle_group) DO UPDATE SET
             exercise_id = EXCLUDED.exercise_id,
             source_id = EXCLUDED.source_id,
             exercise_name = EXCLUDED.exercise_name,
             pinned_at = NOW(),
             expires_at = EXCLUDED.expires_at`, [params.userId, mg, exRow.id, exRow.source_id, exRow.name, MAIN_LIFT_PIN_DAYS])),
        ]);
        return {
            id: activityRow.id,
            userId: params.userId,
            title,
            subtitle,
            location: params.constraints.location,
            goal: params.constraints.goal,
            mood: params.constraints.mood,
            targetIntensity: avgTargetIntensity,
            totalDurationMin,
            estimatedCalories,
            safetySummary,
            safetyFlags,
            excludedConditions: params.constraints.rawConditions,
            exercises,
            source: params.source,
            status: 'pending',
            createdAt: activityRow.created_at,
            poolStats,
        };
    }
    static async getUserWorkoutActivities(userId, limit = 5) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return [];
        const res = await pool.query(`SELECT * FROM public.workout_activities
       WHERE user_id = $1 AND status <> 'archived'
       ORDER BY created_at DESC
       LIMIT $2`, [userId, limit]);
        const resolveStepThumbPath = (ex) => {
            const sid = String(ex?.sourceId || '').trim();
            if (sid && curated3dIds_js_1.ALLOWED_3D_SOURCE_IDS.has(sid)) {
                return `previews/${sid}.jpg`;
            }
            return String(ex?.thumbPath || '').replace(/^\/+/, '');
        };
        const allThumbPaths = [];
        for (const r of res.rows) {
            if (Array.isArray(r.exercises)) {
                for (const ex of r.exercises) {
                    const tp = resolveStepThumbPath(ex);
                    if (tp)
                        allThumbPaths.push(tp);
                }
            }
        }
        const thumbMap = await signThumbnailsBatch(allThumbPaths);
        return res.rows.map((r) => ({
            id: r.id,
            userId: r.user_id,
            title: r.title,
            subtitle: r.subtitle,
            location: r.location,
            goal: r.goal,
            totalDurationMin: Number(r.total_duration_min),
            estimatedCalories: Number(r.estimated_calories),
            safetySummary: r.safety_summary,
            safetyFlags: r.safety_flags || {},
            excludedConditions: r.excluded_conditions || [],
            exercises: (Array.isArray(r.exercises) ? r.exercises : []).map((ex) => {
                const tp = resolveStepThumbPath(ex);
                return {
                    ...ex,
                    thumbPath: tp || ex.thumbPath,
                    thumbUrl: thumbMap.get(tp) || ex.thumbUrl || null,
                };
            }),
            source: r.source,
            status: r.status,
            createdAt: r.created_at,
        }));
    }
    static async getWorkoutActivityById(userId, workoutId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return null;
        const res = await pool.query(`SELECT * FROM public.workout_activities WHERE id = $1::uuid AND user_id = $2 LIMIT 1`, [workoutId, userId]);
        const r = res.rows[0];
        if (!r)
            return null;
        const resolveStepThumbPath = (ex) => {
            const sid = String(ex?.sourceId || '').trim();
            if (sid && curated3dIds_js_1.ALLOWED_3D_SOURCE_IDS.has(sid)) {
                return `previews/${sid}.jpg`;
            }
            return String(ex?.thumbPath || '').replace(/^\/+/, '');
        };
        const thumbPaths = (Array.isArray(r.exercises) ? r.exercises : [])
            .map(resolveStepThumbPath)
            .filter(Boolean);
        const thumbMap = await signThumbnailsBatch(thumbPaths);
        return {
            id: r.id,
            userId: r.user_id,
            title: r.title,
            subtitle: r.subtitle,
            location: r.location,
            goal: r.goal,
            totalDurationMin: Number(r.total_duration_min),
            estimatedCalories: Number(r.estimated_calories),
            safetySummary: r.safety_summary,
            safetyFlags: r.safety_flags || {},
            excludedConditions: r.excluded_conditions || [],
            exercises: (Array.isArray(r.exercises) ? r.exercises : []).map((ex) => {
                const tp = resolveStepThumbPath(ex);
                return {
                    ...ex,
                    thumbPath: tp || ex.thumbPath,
                    thumbUrl: thumbMap.get(tp) || null,
                };
            }),
            source: r.source,
            status: r.status,
            createdAt: r.created_at,
        };
    }
    static async getSafe3dPoolForUser(userId, userMessage = '') {
        const constraints = await this.resolveConstraints(userId, userMessage);
        const { candidates } = await this.buildValidatedCandidatePool(constraints);
        return {
            constraints,
            candidates: candidates.map((r) => ({
                id: r.id,
                sourceId: r.source_id,
                name: r.name,
                bodyPart: r.body_part,
                targetMuscle: r.target_muscle,
                exerciseType: r.exercise_type,
                equipment: r.equipment,
                location: r.location,
                difficulty: r.difficulty,
                cautionAreas: Array.isArray(r.caution_areas) ? r.caution_areas : [],
                defaultSets: Number(r.default_sets || 3),
                defaultReps: r.default_reps ?? (r.default_duration_sec ? null : 10),
                defaultDurationSec: r.default_duration_sec ?? null,
                restSec: Number(r.rest_sec || 60),
                instructionsEn: r.instructions_en || '',
                thumbPath: r.thumb_path,
                gifPath: r.gif_path,
                score: Number(r.score || 1),
            })),
        };
    }
    static async markWorkoutCompleted(userId, workoutId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return false;
        const res = await pool.query(`UPDATE public.workout_activities
       SET status = 'completed', completed_at = NOW(), updated_at = NOW()
       WHERE id = $1::uuid AND user_id = $2`, [workoutId, userId]);
        return (res.rowCount || 0) > 0;
    }
    /**
     * Builds a standalone routine workout override object (sets/reps/3D preview keys) for today or future dates,
     * respecting recency/injuries without corrupting today's active workout row when targeting a future date.
     */
    static async generateRoutineWorkoutPayload(params) {
        const { userId, focusPrompt, persistAsTodayWorkout = false, source = 'ai_coach' } = params;
        const activity = await this.generateAndSaveWorkoutActivity({
            userId,
            userMessage: focusPrompt,
            source,
            skipPersist: !persistAsTodayWorkout,
        });
        if (!persistAsTodayWorkout && activity?.id) {
            // Keep future-day routine plan isolated from today's active card if we generated via the pipeline
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (pool) {
                await pool.query(`UPDATE public.workout_activities SET status = 'archived' WHERE id = $1::uuid AND user_id = $2`, [activity.id, userId]).catch(() => { });
            }
        }
        const workoutOverride = this.toRoutineWorkoutOverride(activity);
        return {
            workoutOverride,
            ...(persistAsTodayWorkout ? { workoutActivity: activity } : {}),
        };
    }
    static toRoutineWorkoutOverride(activity) {
        return {
            id: activity.id || `wko_${Date.now()}`,
            planName: activity.title || 'Custom Routine',
            primaryFocus: (activity.poolStats?.focusKeys || []).join(' & ') ||
                activity.subtitle ||
                'Targeted Session',
            location: activity.location || 'home',
            durationMin: activity.totalDurationMin || 25,
            estimatedCalories: activity.estimatedCalories || 160,
            safetySummary: activity.safetySummary,
            exercises: (activity.exercises || []).map((ex) => ({
                exerciseId: ex.exerciseId,
                sourceId: ex.sourceId,
                name: ex.name,
                targetMuscle: ex.targetMuscle,
                muscle_group: ex.targetMuscle,
                sets: ex.sets,
                reps: ex.reps,
                durationSeconds: ex.durationSeconds,
                restSeconds: ex.restSeconds,
                instructions: ex.instructionsEn || ex.whyChosen,
                thumbPath: ex.thumbPath,
                whyChosen: ex.whyChosen,
            })),
            updatedAt: new Date().toISOString(),
        };
    }
    /**
     * Ensures today's Daily Routine Plan stays synchronized whenever a workout is generated via
     * Coach Chat or LiveKit Voice Call so old routine overrides never shadow newly created workouts.
     */
    static async syncGeneratedWorkoutToTodayRoutine(userId, activity, todayIso, reason) {
        const workoutOverride = this.toRoutineWorkoutOverride(activity);
        return routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
            userId,
            localDate: todayIso,
            todayIso,
            workoutOverride,
            reason: reason || activity.title,
            source: 'ai_coach',
        });
    }
    static async addExerciseToRoutineWorkout(params) {
        routinePlanStoreService_js_1.RoutinePlanStoreService.assertEditablePlanDate(params.targetDateIso, params.todayIso);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            throw new Error('Database pool unavailable');
        }
        const exRes = await pool.query(`SELECT id, source_id, name, body_part, target_muscle, secondary_muscles,
              equipment, location, position, exercise_type, met_estimate,
              default_sets, default_reps, default_duration_sec, rest_sec,
              instructions_en, instructions_hi, steps_en, steps_hi,
              caution_areas, thumb_path, gif_path, attribution
       FROM public.exercises
       WHERE (id::text = $1 OR source_id = $1) AND is_active = TRUE
       LIMIT 1;`, [params.exerciseIdOrSourceId]);
        const picked = exRes.rows[0];
        if (!picked) {
            throw new Error('Exercise not found in catalog');
        }
        const dailyExisting = await routinePlanStoreService_js_1.RoutinePlanStoreService.getDailyRoutinePlan(params.userId, params.targetDateIso);
        let baseOverride = dailyExisting?.workout_override || params.existingOverride;
        let latestAct = null;
        if (params.targetDateIso === params.todayIso) {
            const recent = await this.getUserWorkoutActivities(params.userId, 1);
            latestAct = recent[0] || null;
            if (!baseOverride && latestAct) {
                baseOverride = this.toRoutineWorkoutOverride(latestAct);
            }
        }
        const constraints = await this.resolveConstraints(params.userId, '');
        const prescription = (0, workoutSlots_config_js_1.computePrescriptionForSlot)({
            goal: constraints.goal,
            mood: constraints.mood,
            role: 'isolation',
            exerciseType: picked.exercise_type,
            defaultSets: picked.default_sets,
            defaultReps: picked.default_reps,
            defaultDurationSec: picked.default_duration_sec,
            isPregnant: constraints.isPregnant,
            conservativeMode: constraints.conservativeMode,
            clearancePending: constraints.clearancePending,
        });
        const thumbPathClean = curated3dIds_js_1.ALLOWED_3D_SOURCE_IDS.has(String(picked.source_id || ''))
            ? `previews/${picked.source_id}.jpg`
            : String(picked.thumb_path || '').replace(/^\/+/, '');
        const thumbMap = await signThumbnailsBatch(thumbPathClean ? [thumbPathClean] : []);
        const addedStep = {
            exerciseId: picked.id,
            sourceId: picked.source_id,
            name: picked.name,
            bodyPart: picked.body_part,
            targetMuscle: picked.target_muscle,
            secondaryMuscles: Array.isArray(picked.secondary_muscles) ? picked.secondary_muscles : [],
            equipment: picked.equipment,
            location: picked.location,
            position: picked.position,
            sets: prescription.sets,
            reps: prescription.reps,
            durationSeconds: prescription.durationSeconds,
            restSeconds: prescription.restSeconds,
            metEstimate: Number(picked.met_estimate || 3.8),
            instructionsEn: picked.instructions_en || '',
            instructionsHi: picked.instructions_hi || '',
            stepsEn: Array.isArray(picked.steps_en) ? picked.steps_en : [],
            stepsHi: Array.isArray(picked.steps_hi) ? picked.steps_hi : [],
            cautionAreas: Array.isArray(picked.caution_areas) ? picked.caution_areas : [],
            thumbPath: thumbPathClean,
            gifPath: picked.gif_path || '',
            thumbUrl: thumbMap.get(thumbPathClean) || null,
            attribution: picked.attribution || '© Gym visual — https://gymvisual.com/',
            whyChosen: `Added by you • ${picked.target_muscle}`,
            slotKey: 'custom_added',
            slotLabel: 'Custom Addition',
            isMainLift: false,
            targetIntensity: prescription.targetIntensity,
        };
        const existingExercises = Array.isArray(baseOverride?.exercises)
            ? baseOverride.exercises
            : [];
        const alreadyPresent = existingExercises.some((ex) => (ex.exerciseId && ex.exerciseId === addedStep.exerciseId) ||
            (ex.sourceId && ex.sourceId === addedStep.sourceId));
        const nextOverrideExercises = alreadyPresent
            ? existingExercises
            : [
                ...existingExercises,
                {
                    exerciseId: addedStep.exerciseId,
                    sourceId: addedStep.sourceId,
                    name: addedStep.name,
                    targetMuscle: addedStep.targetMuscle,
                    muscle_group: addedStep.targetMuscle,
                    sets: addedStep.sets,
                    reps: addedStep.reps,
                    durationSeconds: addedStep.durationSeconds,
                    restSeconds: addedStep.restSeconds,
                    instructions: addedStep.instructionsEn || addedStep.whyChosen,
                    thumbPath: addedStep.thumbPath,
                    thumbUrl: addedStep.thumbUrl,
                    whyChosen: addedStep.whyChosen,
                },
            ];
        const perExMins = nextOverrideExercises.length * 5;
        const nextOverride = {
            id: baseOverride?.id || `wko_custom_${Date.now()}`,
            planName: baseOverride?.planName || 'Custom Routine',
            primaryFocus: baseOverride?.primaryFocus || picked.target_muscle || 'Strength',
            location: baseOverride?.location || constraints.location || 'home',
            durationMin: Math.max(10, perExMins),
            estimatedCalories: Math.max(60, Math.round(perExMins * 6.5)),
            exercises: nextOverrideExercises,
            updatedAt: new Date().toISOString(),
        };
        const dailyPlanRow = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
            userId: params.userId,
            localDate: params.targetDateIso,
            todayIso: params.todayIso,
            workoutOverride: nextOverride,
            reason: `Added ${picked.name}`,
            source: 'user_custom',
        });
        let updatedWorkoutActivity;
        if (params.targetDateIso === params.todayIso && latestAct?.id) {
            const actExercises = [...(latestAct.exercises || [])];
            if (!actExercises.some((e) => e.exerciseId === addedStep.exerciseId || e.sourceId === addedStep.sourceId)) {
                actExercises.push(addedStep);
            }
            const { totalDurationMin, estimatedCalories } = this.computeSessionTotals(actExercises, constraints.weightKg);
            await pool
                .query(`UPDATE public.workout_activities
           SET exercises = $1::jsonb, total_duration_min = $2, estimated_calories = $3, updated_at = NOW()
           WHERE id = $4::uuid AND user_id = $5;`, [JSON.stringify(actExercises), totalDurationMin, estimatedCalories, latestAct.id, params.userId])
                .catch(() => { });
            updatedWorkoutActivity = {
                ...latestAct,
                exercises: actExercises,
                totalDurationMin,
                estimatedCalories,
            };
        }
        return {
            dailyPlanRow,
            ...(updatedWorkoutActivity ? { workoutActivity: updatedWorkoutActivity } : {}),
        };
    }
    static async removeExerciseFromRoutineWorkout(params) {
        routinePlanStoreService_js_1.RoutinePlanStoreService.assertEditablePlanDate(params.targetDateIso, params.todayIso);
        const existing = await routinePlanStoreService_js_1.RoutinePlanStoreService.getDailyRoutinePlan(params.userId, params.targetDateIso);
        const baseOverride = existing?.workout_override;
        if (!baseOverride || !Array.isArray(baseOverride.exercises)) {
            throw new Error('No editable workout found for this date');
        }
        const filtered = baseOverride.exercises.filter((ex) => ex.exerciseId !== params.exerciseIdOrSourceId &&
            ex.sourceId !== params.exerciseIdOrSourceId &&
            ex.id !== params.exerciseIdOrSourceId);
        if (filtered.length === 0) {
            throw new Error('Workout must keep at least 1 exercise');
        }
        const nextOverride = {
            ...baseOverride,
            durationMin: Math.max(8, filtered.length * 5),
            exercises: filtered,
            updatedAt: new Date().toISOString(),
        };
        const dailyPlanRow = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
            userId: params.userId,
            localDate: params.targetDateIso,
            todayIso: params.todayIso,
            workoutOverride: nextOverride,
            reason: 'Customized workout exercises',
            source: 'user_custom',
        });
        if (params.targetDateIso === params.todayIso) {
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            const recent = await this.getUserWorkoutActivities(params.userId, 1);
            if (pool && recent[0]?.id) {
                const nextActEx = recent[0].exercises.filter((ex) => ex.exerciseId !== params.exerciseIdOrSourceId &&
                    ex.sourceId !== params.exerciseIdOrSourceId);
                if (nextActEx.length > 0) {
                    await pool
                        .query(`UPDATE public.workout_activities SET exercises = $1::jsonb, updated_at = NOW() WHERE id = $2::uuid AND user_id = $3;`, [JSON.stringify(nextActEx), recent[0].id, params.userId])
                        .catch(() => { });
                }
            }
        }
        return { dailyPlanRow };
    }
    static async listSavedWorkouts(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                const res = await pool.query(`SELECT value FROM public.profile_facts WHERE id = $1 LIMIT 1;`, [`fact_${userId}_saved_workouts`]);
                const raw = res.rows[0]?.value;
                const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                if (Array.isArray(parsed?.items)) {
                    memSavedWorkouts.set(userId, parsed.items);
                    return parsed.items;
                }
            }
            catch { }
        }
        return memSavedWorkouts.get(userId) || [];
    }
    static async saveWorkoutBookmark(params) {
        const current = await this.listSavedWorkouts(params.userId);
        const cleanName = String(params.workout.title || params.workout.planName || 'Saved Workout').trim();
        const nowIso = new Date().toISOString();
        const bookmark = {
            id: params.workout.id || `saved_wk_${Date.now()}`,
            title: cleanName,
            planName: cleanName,
            primaryFocus: String(params.workout.primaryFocus || 'Custom Split').trim(),
            location: params.workout.location === 'gym' ? 'gym' : 'home',
            durationMin: Number(params.workout.durationMin || Math.max(15, params.workout.exercises.length * 5)),
            estimatedCalories: Number(params.workout.estimatedCalories || Math.max(80, params.workout.exercises.length * 32)),
            exercises: params.workout.exercises || [],
            createdAt: nowIso,
            savedAt: nowIso,
        };
        const deduped = current.filter((item) => item.id !== bookmark.id &&
            String(item.title || item.planName || '')
                .toLowerCase()
                .trim() !== cleanName.toLowerCase());
        const next = [bookmark, ...deduped].slice(0, 24);
        memSavedWorkouts.set(params.userId, next);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await pool
                .query(`INSERT INTO profiles (id, height_cm, created_at, updated_at)
           VALUES ($1, NULL, NOW(), NOW())
           ON CONFLICT (id) DO NOTHING;`, [params.userId])
                .catch(() => { });
            await pool
                .query(`INSERT INTO profile_facts (
             id, user_id, category, key, value, confidence, verification_status, created_at, updated_at
           ) VALUES ($1, $2, 'routine', 'saved_workouts', $3, 1.0, 'user_reported', NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();`, [`fact_${params.userId}_saved_workouts`, params.userId, JSON.stringify({ items: next })])
                .catch(() => { });
        }
        return next;
    }
    static async deleteSavedWorkout(userId, savedId) {
        const current = await this.listSavedWorkouts(userId);
        const next = current.filter((item) => item.id !== savedId);
        memSavedWorkouts.set(userId, next);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await pool
                .query(`UPDATE profile_facts SET value = $1, updated_at = NOW() WHERE id = $2;`, [JSON.stringify({ items: next }), `fact_${userId}_saved_workouts`])
                .catch(() => { });
        }
        return next;
    }
    static async applySavedWorkoutToDate(params) {
        routinePlanStoreService_js_1.RoutinePlanStoreService.assertEditablePlanDate(params.targetDateIso, params.todayIso);
        const saved = await this.listSavedWorkouts(params.userId);
        const target = saved.find((s) => s.id === params.savedId);
        if (!target) {
            throw new Error('Saved workout not found');
        }
        const resolvedTitle = String(target.title || target.planName || 'Saved Workout');
        const override = {
            id: `wko_saved_${Date.now()}`,
            planName: resolvedTitle,
            primaryFocus: target.primaryFocus,
            location: target.location,
            durationMin: target.durationMin,
            estimatedCalories: target.estimatedCalories,
            exercises: target.exercises,
            updatedAt: new Date().toISOString(),
        };
        const dailyPlanRow = await routinePlanStoreService_js_1.RoutinePlanStoreService.saveDailyWorkoutOverride({
            userId: params.userId,
            localDate: params.targetDateIso,
            todayIso: params.todayIso,
            workoutOverride: override,
            reason: `Applied saved workout: ${resolvedTitle}`,
            source: 'user_saved',
        });
        return { dailyPlanRow };
    }
    /**
     * Progressively increases strength/intensity of an existing workout or generates a higher-intensity one (#7).
     */
    static async boostWorkoutIntensity(params) {
        let baseOverride = params.existingOverride;
        let latestAct = null;
        if (!baseOverride || !Array.isArray(baseOverride.exercises) || baseOverride.exercises.length === 0) {
            const recent = await this.getUserWorkoutActivities(params.userId, 1);
            if (recent.length > 0 && recent[0].exercises.length > 0) {
                latestAct = recent[0];
                baseOverride = {
                    id: latestAct.id,
                    planName: latestAct.title,
                    primaryFocus: latestAct.subtitle || 'Strength Boost',
                    location: latestAct.location,
                    durationMin: latestAct.totalDurationMin,
                    exercises: latestAct.exercises,
                };
            }
        }
        if (!baseOverride || !Array.isArray(baseOverride.exercises) || baseOverride.exercises.length === 0) {
            const fresh = await this.generateRoutineWorkoutPayload({
                userId: params.userId,
                focusPrompt: 'high intensity strength progressive overload workout',
                persistAsTodayWorkout: Boolean(params.persistGlobal),
                source: 'ai_coach',
            });
            return {
                workoutOverride: fresh.workoutOverride,
                ...(params.persistGlobal && fresh.workoutActivity ? { workoutActivity: fresh.workoutActivity } : {}),
                boostSummary: `Built a fresh high-intensity strength session (${fresh.workoutOverride.exercises.length} exercises, ~${fresh.workoutOverride.durationMin} min).`,
            };
        }
        const upgradedExercises = baseOverride.exercises.map((ex) => {
            const prevSets = Number(ex.sets || 3);
            const nextSets = Math.min(5, prevSets + 1);
            const prevReps = typeof ex.reps === 'number' ? ex.reps : null;
            const nextReps = prevReps ? Math.min(25, prevReps + 2) : null;
            const prevDur = typeof ex.durationSeconds === 'number' ? ex.durationSeconds : null;
            const nextDur = prevDur ? Math.min(90, prevDur + 10) : null;
            const nextRest = Math.max(30, Number(ex.restSeconds || 45) - 5);
            return {
                ...ex,
                sets: nextSets,
                reps: nextReps,
                durationSeconds: nextDur,
                restSeconds: nextRest,
                instructions: ex.instructions || ex.instructionsEn || 'Control eccentric tempo (2s down) and drive powerfully.',
            };
        });
        const nextDuration = Math.min(75, Math.round(Number(baseOverride.durationMin || 25) * 1.2));
        const upgradedOverride = {
            ...baseOverride,
            planName: `${String(baseOverride.planName || 'Daily Workout').replace(/\s*\(High Strength\)/i, '')} (High Strength)`,
            durationMin: nextDuration,
            exercises: upgradedExercises,
            updatedAt: new Date().toISOString(),
        };
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (params.persistGlobal && pool && latestAct?.id) {
            await pool
                .query(`UPDATE public.workout_activities
           SET title = $1, exercises = $2::jsonb, total_duration_min = $3, updated_at = NOW()
           WHERE id = $4::uuid AND user_id = $5`, [
                upgradedOverride.planName,
                JSON.stringify(upgradedExercises),
                nextDuration,
                latestAct.id,
                params.userId,
            ])
                .catch(() => { });
            latestAct = {
                ...latestAct,
                title: upgradedOverride.planName,
                exercises: upgradedExercises,
                totalDurationMin: nextDuration,
            };
        }
        return {
            workoutOverride: upgradedOverride,
            ...(params.persistGlobal && latestAct ? { workoutActivity: latestAct } : {}),
            boostSummary: `Increased volume & strength progression across ${upgradedExercises.length} exercises (+1 set each, +2 reps / +10s holds, crisp rest intervals).`,
        };
    }
}
exports.WorkoutPlanService = WorkoutPlanService;

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkoutPlanService = void 0;
exports.isWorkoutCreationRequest = isWorkoutCreationRequest;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const MEDIA_BUCKET = 'exercise-media';
const SIGNED_THUMB_TTL = 3600;
function isWorkoutCreationRequest(message) {
    const m = String(message || '').toLowerCase();
    if (!m.trim())
        return false;
    // Avoid triggering on pure food logs unless exercise/workout is explicitly requested
    const hasWorkoutNoun = /\b(workout|exercise|exercises|routine|training|gym session|fitness plan|split|bicep|tricep|chest|back|shoulder|core|abs|leg|cardio|yoga|stretch)\b/i.test(m);
    const hasRequestVerb = /\b(create|make|build|generate|suggest|recommend|give|plan|design|prepare|chahiye|banao|batao|do|karna|karni|start)\b/i.test(m);
    const explicitPlanPhrase = /\b(workout plan|exercise plan|recommend\s+(?:me\s+)?exercise|suggest\s+(?:me\s+)?workout|exercises?\s+(?:can i do|for me|should i)|make\s+(?:a|me)\s+(?:\w+\s+)?workout)\b/i.test(m);
    return explicitPlanPhrase || (hasWorkoutNoun && hasRequestVerb);
}
function extractRequestedFocus(message) {
    const m = String(message || '').toLowerCase();
    const focus = [];
    if (/\b(bicep|biceps)\b/.test(m))
        focus.push('biceps');
    if (/\b(tricep|triceps)\b/.test(m))
        focus.push('triceps');
    if (/\b(chest|pec|pecs|pectoral)\b/.test(m))
        focus.push('chest');
    if (/\b(shoulder|delts|deltoid)\b/.test(m))
        focus.push('shoulders');
    if (/\b(back|lat|lats)\b/.test(m) && !/\b(back pain|back injury|lower back|upper back)\b/.test(m))
        focus.push('back');
    if (/\b(abs|core|stomach|tummy)\b/.test(m))
        focus.push('core');
    if (/\b(arm|arms)\b/.test(m))
        focus.push('arms');
    if (/\b(upper body)\b/.test(m))
        focus.push('upper_body');
    if (/\b(yoga|stretch|mobility|flexibility)\b/.test(m))
        focus.push('mobility');
    if (/\b(cardio|stamina|fat burn)\b/.test(m))
        focus.push('cardio');
    return [...new Set(focus)];
}
async function signThumbnailsBatch(paths) {
    const map = new Map();
    const unique = [...new Set(paths.map((p) => String(p || '').replace(/^\/+/, '')).filter(Boolean))];
    if (unique.length === 0)
        return map;
    try {
        const sb = supabaseClient_js_1.SupabaseDb.getClient();
        const { data, error } = await sb.storage.from(MEDIA_BUCKET).createSignedUrls(unique, SIGNED_THUMB_TTL);
        if (!error && data) {
            for (const item of data) {
                if (item.path && item.signedUrl)
                    map.set(item.path, item.signedUrl);
            }
        }
    }
    catch (err) {
        console.warn('[WorkoutPlanService] Failed signing thumbnails:', err?.message);
    }
    return map;
}
class WorkoutPlanService {
    /**
     * Resolves all known user profile facts, injuries, pregnancy, medical conditions,
     * gym vs home location, and current message intent into strict deterministic constraints.
     */
    static async resolveConstraints(userId, userMessage = '') {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const msgLower = userMessage.toLowerCase();
        let goal = 'metabolic_fitness';
        let workoutLocation = 'home';
        let profileEquipment = [];
        let activityLevel = 'moderately_active';
        let weightKg = 68;
        let knownConditions = [];
        let openIssueTexts = [];
        if (pool) {
            try {
                const profRes = await pool.query(`SELECT goal, workout_location, workout_equipment, activity_level, weight_kg
           FROM public.profiles WHERE id = $1 LIMIT 1`, [userId]);
                if (profRes.rows[0]) {
                    const p = profRes.rows[0];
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
                const condRes = await pool.query(`SELECT condition_name FROM public.health_conditions
           WHERE user_id = $1 AND active = TRUE`, [userId]);
                for (const row of condRes.rows) {
                    if (row.condition_name)
                        knownConditions.push(String(row.condition_name));
                }
                const issueRes = await pool.query(`SELECT title, category, severity FROM public.user_issues
           WHERE user_id = $1 AND status IN ('open', 'improving')`, [userId]);
                for (const row of issueRes.rows) {
                    openIssueTexts.push(`${row.title || ''} ${row.category || ''}`.trim());
                }
            }
            catch (err) {
                console.warn('[WorkoutPlanService] Context query warning:', err.message);
            }
        }
        const hp = await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId);
        const clearancePending = (0, sessionService_js_1.isExerciseClearancePending)(hp);
        const memConditions = (healthMemoryStore_js_1.healthMemoryStore.healthConditions.get(userId) || [])
            .filter((c) => c.active)
            .map((c) => c.conditionName);
        const memFacts = healthMemoryStore_js_1.healthMemoryStore
            .getActiveProfileFacts(userId)
            .map((f) => `${f.key} ${typeof f.value === 'string' ? f.value : JSON.stringify(f.value)}`);
        const hpInjuries = (hp?.injuries || []).map((i) => `${i.body_part} ${i.note || ''}`.trim());
        const hpConditions = hp?.medical_conditions || [];
        const hpRecentSurgery = hp?.recent_surgery?.has ? [hp.recent_surgery.what || 'recent surgery'] : [];
        // Also inspect recent stored user messages in memory store or current message for explicit constraints
        const allTexts = [
            ...knownConditions,
            ...memConditions,
            ...memFacts,
            ...openIssueTexts,
            ...hpInjuries,
            ...hpConditions,
            ...hpRecentSurgery,
            userMessage,
        ]
            .filter(Boolean)
            .map((s) => s.toLowerCase());
        const combinedText = allTexts.join(' | ');
        // Prompt overrides for location (e.g., "at home", "gym workout", "no equipment")
        if (/\b(at home|home workout|from home|no equipment|without equipment)\b/.test(msgLower)) {
            workoutLocation = 'home';
        }
        else if (/\b(at gym|at the gym|in gym|gym workout|go to gym|going to gym)\b/.test(msgLower)) {
            workoutLocation = 'gym';
        }
        const rawEquipment = [
            ...profileEquipment,
            ...(hp?.equipment || []),
        ]
            .map((e) => String(e).toLowerCase().trim())
            .filter(Boolean);
        const equipmentOwned = /\b(no equipment|without equipment)\b/.test(msgLower)
            ? []
            : workoutLocation === 'gym' && rawEquipment.length === 0
                ? ['dumbbell', 'barbell', 'cable', 'leverage machine', 'smith machine', 'ez barbell', 'sled machine', 'kettlebell', 'band', 'stationary bike']
                : [...new Set(rawEquipment)];
        const level = activityLevel === 'very_active'
            ? 'advanced'
            : activityLevel === 'moderately_active'
                ? 'intermediate'
                : 'beginner';
        const excludedCautions = new Set();
        const excludedBodyParts = new Set();
        const excludedTargets = new Set();
        const notes = [];
        let conservativeMode = false;
        const isPregnant = /\b(pregnan\w*|expecting|prenatal|trimester|garbhvati|maternity)\b/i.test(combinedText);
        const hasLegInjury = /\b(leg injury|hurt(?:ing)? leg|leg pain|foot injury|foot pain|shin|calf|calves|quad|hamstring|thigh|knee|knees|ankle|ankles|hip|hips|acl|meniscus|patella|achilles|cannot stand|can't put weight on leg|fractured leg)\b/i.test(combinedText) ||
            hpInjuries.some((t) => /\b(leg|knee|ankle|hip|foot|thigh|calf|shin)\b/i.test(t));
        if (isPregnant) {
            conservativeMode = true;
            excludedCautions.add('lower_back');
            excludedCautions.add('hip');
            notes.push('Pregnancy safety: excluded heavy lifts (barbells/machines/weighted), high impact, plyometrics, intense abs compression & intensity >= 4.');
        }
        if (hasLegInjury) {
            excludedCautions.add('knee');
            excludedCautions.add('ankle');
            excludedCautions.add('hip');
            excludedBodyParts.add('upper legs');
            excludedBodyParts.add('lower legs');
            excludedTargets.add('quads');
            excludedTargets.add('hamstrings');
            excludedTargets.add('glutes');
            excludedTargets.add('calves');
            excludedTargets.add('adductors');
            excludedTargets.add('abductors');
            notes.push('Leg injury safety: zero leg-pressuring exercises (excluded lower body, squats, lunges, hinges & impacts; prioritized seated/lying upper-body exercises).');
        }
        if (/\b(upper back|upper_back|thoracic)\b/i.test(combinedText)) {
            conservativeMode = true;
            excludedCautions.add('lower_back');
            excludedBodyParts.add('back');
            notes.push('Upper back conservative protection active.');
        }
        if (/\b(lower back|lower_back|back pain|back injury|spine|sciatica|slip disc)\b/i.test(combinedText)) {
            excludedCautions.add('lower_back');
            notes.push('Back protection: excluded lower_back loading exercises.');
        }
        if (/\b(shoulder)\b/i.test(combinedText)) {
            excludedCautions.add('shoulder');
            notes.push('Shoulder protection active.');
        }
        if (/\b(neck|cervical)\b/i.test(combinedText)) {
            excludedCautions.add('neck');
            notes.push('Neck protection active.');
        }
        if (/\b(wrist|carpal)\b/i.test(combinedText)) {
            excludedCautions.add('wrist');
            notes.push('Wrist protection active.');
        }
        if (/\b(elbow)\b/i.test(combinedText)) {
            excludedCautions.add('elbow');
            notes.push('Elbow protection active.');
        }
        if (/\b(joint pain|joint ache|arthritis)\b/i.test(combinedText)) {
            conservativeMode = true;
            notes.push('General joint conservative protection active.');
        }
        return {
            location: workoutLocation,
            equipmentOwned,
            goal,
            level,
            weightKg,
            isPregnant,
            hasLegInjury,
            excludedCautions: [...excludedCautions],
            excludedBodyParts: [...excludedBodyParts],
            excludedTargets: [...excludedTargets],
            conservativeMode,
            clearancePending,
            requestedFocus: extractRequestedFocus(userMessage),
            notes,
            rawConditions: [
                ...knownConditions,
                ...memConditions,
                ...openIssueTexts,
                ...hpInjuries,
                ...hpConditions,
            ].filter(Boolean),
        };
    }
    /**
     * Generates a real, DB-backed, personalized Workout Activity and saves it to
     * public.workout_activities. Never returns text-only advice.
     */
    static async generateAndSaveWorkoutActivity(params) {
        const { userId, userMessage = '', source = 'ai_coach', exerciseCount = 5, } = params;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            throw new Error('Database pool unavailable');
        }
        const constraints = await this.resolveConstraints(userId, userMessage);
        // Build strict SQL safety filter against active, non-review exercises
        const whereClauses = [
            'is_active = TRUE',
            'needs_review = FALSE',
        ];
        const queryParams = [];
        const addParam = (val) => {
            queryParams.push(val);
            return `$${queryParams.length}`;
        };
        // 1. Location filter
        if (constraints.location === 'home') {
            whereClauses.push(`location IN ('home', 'both')`);
        }
        else if (constraints.location === 'gym') {
            whereClauses.push(`location IN ('gym', 'both')`);
        }
        // 2. Equipment filter
        if (constraints.location === 'home') {
            if (constraints.equipmentOwned.length === 0) {
                whereClauses.push(`requires_equipment = FALSE`);
            }
            else {
                const eqParam = addParam(constraints.equipmentOwned);
                whereClauses.push(`(
          requires_equipment = FALSE
          OR (
            lower(equipment) = ANY(${eqParam}::text[])
            AND (cardinality(support_equipment) = 0 OR support_equipment <@ (${eqParam}::text[] || ARRAY['floor','wall','mat']::text[]))
          )
        )`);
            }
        }
        // 3. Mapped caution areas exclusion
        if (constraints.excludedCautions.length > 0) {
            const cParam = addParam(constraints.excludedCautions);
            whereClauses.push(`NOT (caution_areas && ${cParam}::text[])`);
        }
        // 4. Leg injury strict zero-leg-pressure exclusion
        if (constraints.hasLegInjury) {
            whereClauses.push(`lower(body_part) NOT IN ('upper legs', 'lower legs', 'cardio')`);
            whereClauses.push(`lower(target_muscle) NOT IN ('quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'cardiovascular system')`);
            whereClauses.push(`NOT (secondary_muscles && ARRAY['quads','hamstrings','glutes','calves','adductors','abductors']::text[])`);
            whereClauses.push(`movement_pattern NOT IN ('squat', 'lunge', 'hinge')`);
            whereClauses.push(`exercise_type <> 'plyometric'`);
            whereClauses.push(`impact_level = 'low'`);
            // Seated/lying upper body preferred; exclude standing full-body/calf/jumping terms
            whereClauses.push(`name !~* '(squat|lunge|deadlift|leg|calf|jump|run|step-up|thruster|burpee|clean|snatch|sprint|walk|march)'`);
        }
        // 5. Pregnancy strict no-heavy-lifts & prenatal safety guard
        if (constraints.isPregnant) {
            whereClauses.push(`equipment NOT IN ('barbell', 'ez barbell', 'olympic barbell', 'trap bar', 'sled machine', 'weighted', 'tire', 'hammer')`);
            whereClauses.push(`intensity <= 3`);
            whereClauses.push(`difficulty <> 'advanced'`);
            whereClauses.push(`impact_level = 'low'`);
            whereClauses.push(`exercise_type <> 'plyometric'`);
            whereClauses.push(`position <> 'lying'`);
            whereClauses.push(`name !~* '(deadlift|heavy|clean|snatch|crunch|sit-up|sit up|leg raise|russian twist|v-up|jackknife|prone|superman|cobra|jump|burpee|sprint|plyo|plyometric)'`);
        }
        // 6. Conservative mode general ceiling
        if (constraints.conservativeMode) {
            whereClauses.push(`impact_level <> 'high'`);
            whereClauses.push(`exercise_type <> 'plyometric'`);
            whereClauses.push(`intensity <= 3`);
        }
        // 7. Doctor clearance pending -> strictly restrict to restorative gentle breathing/mobility only
        if (constraints.clearancePending) {
            whereClauses.push(`exercise_type IN ('stretch', 'mobility')`);
            whereClauses.push(`intensity <= 2`);
            whereClauses.push(`impact_level = 'low'`);
        }
        // 8. Optional focus muscle filter from prompt
        if (constraints.requestedFocus.length > 0 && !constraints.requestedFocus.includes('upper_body')) {
            const f = constraints.requestedFocus;
            const focusConds = [];
            if (f.includes('biceps'))
                focusConds.push(`lower(target_muscle) = 'biceps'`);
            if (f.includes('triceps'))
                focusConds.push(`lower(target_muscle) = 'triceps'`);
            if (f.includes('arms'))
                focusConds.push(`lower(target_muscle) IN ('biceps', 'triceps', 'forearms')`);
            if (f.includes('chest'))
                focusConds.push(`lower(body_part) = 'chest' OR lower(target_muscle) = 'pectorals'`);
            if (f.includes('shoulders'))
                focusConds.push(`lower(body_part) = 'shoulders' OR lower(target_muscle) = 'delts'`);
            if (f.includes('back'))
                focusConds.push(`lower(body_part) = 'back' OR lower(target_muscle) IN ('lats', 'upper back', 'traps')`);
            if (f.includes('core'))
                focusConds.push(`lower(body_part) = 'waist' OR lower(target_muscle) = 'abs'`);
            if (f.includes('mobility'))
                focusConds.push(`exercise_type IN ('stretch', 'mobility')`);
            if (f.includes('cardio'))
                focusConds.push(`exercise_type = 'cardio'`);
            if (focusConds.length > 0) {
                whereClauses.push(`(${focusConds.join(' OR ')})`);
            }
        }
        // Fetch pool of safe candidates ranked by seated preference (if leg injury), location fit, and difficulty match
        const seatBias = constraints.hasLegInjury
            ? `CASE WHEN position IN ('seated', 'lying') THEN 20 WHEN equipment IN ('dumbbell','band','cable','leverage machine') THEN 8 ELSE 0 END`
            : `0`;
        const diffBias = constraints.level === 'beginner'
            ? `CASE difficulty WHEN 'beginner' THEN 6 WHEN 'intermediate' THEN 2 ELSE -4 END`
            : constraints.level === 'intermediate'
                ? `CASE difficulty WHEN 'intermediate' THEN 6 WHEN 'beginner' THEN 4 ELSE 1 END`
                : `CASE difficulty WHEN 'advanced' THEN 6 WHEN 'intermediate' THEN 4 ELSE 2 END`;
        const gymBias = constraints.location === 'gym'
            ? `CASE WHEN location = 'gym' THEN 4 WHEN equipment IN ('dumbbell','cable','leverage machine') THEN 3 ELSE 0 END`
            : `CASE WHEN requires_equipment = FALSE THEN 3 ELSE 2 END`;
        const sql = `
      SELECT *
      FROM public.exercises
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY (${seatBias} + ${diffBias} + ${gymBias}) DESC, intensity ASC, random()
      LIMIT 40
    `;
        let candidateRes = await pool.query(sql, queryParams);
        // Fallback relaxation ONLY on requested focus (never relax injury/pregnancy/clearance rules!)
        if (candidateRes.rows.length === 0 && constraints.requestedFocus.length > 0) {
            const noFocusWhere = whereClauses.slice(0, -1);
            const fallbackSql = `
        SELECT *
        FROM public.exercises
        WHERE ${noFocusWhere.join(' AND ')}
        ORDER BY (${seatBias} + ${diffBias} + ${gymBias}) DESC, intensity ASC, random()
        LIMIT 30
      `;
            candidateRes = await pool.query(fallbackSql, queryParams);
        }
        // Diversify across target muscles unless a single specific muscle was asked
        const targetLimit = Math.max(3, Math.min(exerciseCount, 8));
        const selected = [];
        const seenTargets = new Set();
        const seenBaseNames = new Set();
        // First pass: distinct target muscles + distinct movement bases
        for (const row of candidateRes.rows) {
            if (selected.length >= targetLimit)
                break;
            const base = String(row.name).replace(/\b(v\.\s*\d+|\(.*?\))\b/gi, '').trim().toLowerCase();
            if (seenBaseNames.has(base))
                continue;
            if (constraints.requestedFocus.length === 0 && seenTargets.has(row.target_muscle) && candidateRes.rows.length > targetLimit) {
                continue;
            }
            selected.push(row);
            seenTargets.add(row.target_muscle);
            seenBaseNames.add(base);
        }
        // Second pass top-up if single muscle requested or pool small
        for (const row of candidateRes.rows) {
            if (selected.length >= targetLimit)
                break;
            if (selected.some((s) => s.id === row.id))
                continue;
            const base = String(row.name).replace(/\b(v\.\s*\d+|\(.*?\))\b/gi, '').trim().toLowerCase();
            if (seenBaseNames.has(base))
                continue;
            selected.push(row);
            seenBaseNames.add(base);
        }
        const thumbUrls = await signThumbnailsBatch(selected.map((r) => r.thumb_path));
        const exercises = selected.map((r) => {
            const sets = Number(r.default_sets || (constraints.isPregnant ? 2 : 3));
            const reps = r.default_reps != null ? Number(r.default_reps) : null;
            const dur = r.default_duration_sec != null ? Number(r.default_duration_sec) : null;
            const rest = Number(r.rest_sec || 45);
            const thumbPath = String(r.thumb_path);
            const reasons = [];
            if (constraints.hasLegInjury)
                reasons.push(`No leg pressure (${r.position} ${r.target_muscle})`);
            if (constraints.isPregnant)
                reasons.push('Low-impact prenatal safe (no heavy lifts)');
            if (constraints.location === 'gym')
                reasons.push(`Gym ready (${r.equipment})`);
            else if (!r.requires_equipment)
                reasons.push('Home floor/wall friendly');
            else
                reasons.push(`Home (${r.equipment})`);
            return {
                exerciseId: r.id,
                sourceId: r.source_id,
                name: r.name,
                bodyPart: r.body_part,
                targetMuscle: r.target_muscle,
                equipment: r.equipment,
                location: r.location,
                position: r.position,
                sets,
                reps,
                durationSeconds: dur,
                restSeconds: rest,
                metEstimate: Number(r.met_estimate || 3.5),
                instructionsEn: r.instructions_en || '',
                instructionsHi: r.instructions_hi || '',
                stepsEn: Array.isArray(r.steps_en) ? r.steps_en : [],
                stepsHi: Array.isArray(r.steps_hi) ? r.steps_hi : [],
                cautionAreas: Array.isArray(r.caution_areas) ? r.caution_areas : [],
                thumbPath,
                gifPath: String(r.gif_path),
                thumbUrl: thumbUrls.get(thumbPath.replace(/^\/+/, '')) || null,
                attribution: r.attribution || '© Gym visual — https://gymvisual.com/',
                whyChosen: reasons.join(' • '),
            };
        });
        // Compute realistic total duration & calories
        let totalSec = 0;
        let avgMet = 0;
        for (const ex of exercises) {
            const workSecPerSet = ex.durationSeconds || ((ex.reps || 12) * 3);
            totalSec += ex.sets * (workSecPerSet + ex.restSeconds);
            avgMet += ex.metEstimate;
        }
        const totalDurationMin = Math.max(10, Math.round(totalSec / 60));
        avgMet = exercises.length > 0 ? avgMet / exercises.length : 3.5;
        const estimatedCalories = Math.max(45, Math.round(avgMet * constraints.weightKg * (totalDurationMin / 60)));
        const title = constraints.isPregnant
            ? constraints.location === 'gym'
                ? 'Prenatal-Safe Light Gym Routine'
                : 'Prenatal Gentle Home Workout'
            : constraints.hasLegInjury
                ? constraints.requestedFocus.includes('biceps')
                    ? 'Leg-Safe Seated Biceps & Arms Workout'
                    : 'Leg-Safe Seated Upper Body Workout'
                : constraints.requestedFocus.includes('biceps')
                    ? `${constraints.location === 'gym' ? 'Gym' : 'Home'} Biceps & Arms Builder`
                    : constraints.requestedFocus.includes('chest')
                        ? `${constraints.location === 'gym' ? 'Gym' : 'Home'} Chest Strength Session`
                        : constraints.location === 'gym'
                            ? 'Personalized Gym Training Session'
                            : 'Personalized Home Workout Plan';
        const subtitle = `${exercises.length} guided exercises • ${totalDurationMin} min • ${constraints.location === 'gym' ? 'Gym' : 'Home'}`;
        const safetySummary = constraints.clearancePending
            ? 'Medical clearance pending — limited strictly to gentle, low-strain mobility until doctor clearance is confirmed.'
            : constraints.notes.length > 0
                ? constraints.notes.join(' ')
                : `Personalized for ${constraints.location === 'gym' ? 'gym' : 'home'} training with ${constraints.equipmentOwned.length > 0 ? constraints.equipmentOwned.join(', ') : 'bodyweight'}.`;
        const safetyFlags = {
            legInjurySafe: constraints.hasLegInjury,
            pregnancySafe: constraints.isPregnant,
            clearanceRequired: constraints.clearancePending,
            excludedJoints: constraints.excludedCautions,
            conservativeMode: constraints.conservativeMode,
        };
        const insertRes = await pool.query(`INSERT INTO public.workout_activities (
        user_id, title, subtitle, location, goal,
        total_duration_min, estimated_calories, safety_summary, safety_flags,
        excluded_conditions, exercises, source, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::text[], $11::jsonb, $12, 'pending')
      RETURNING id, created_at`, [
            userId,
            title,
            subtitle,
            constraints.location,
            constraints.goal,
            totalDurationMin,
            estimatedCalories,
            safetySummary,
            JSON.stringify(safetyFlags),
            constraints.rawConditions,
            JSON.stringify(exercises),
            source,
        ]);
        const row = insertRes.rows[0];
        return {
            id: row.id,
            userId,
            title,
            subtitle,
            location: constraints.location,
            goal: constraints.goal,
            totalDurationMin,
            estimatedCalories,
            safetySummary,
            safetyFlags,
            excludedConditions: constraints.rawConditions,
            exercises,
            source,
            status: 'pending',
            createdAt: row.created_at,
        };
    }
    /**
     * Lists the latest workout activities for the authenticated user (with freshly signed thumbnails).
     */
    static async getUserWorkoutActivities(userId, limit = 5) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return [];
        const res = await pool.query(`SELECT * FROM public.workout_activities
       WHERE user_id = $1 AND status <> 'archived'
       ORDER BY created_at DESC
       LIMIT $2`, [userId, limit]);
        const allThumbPaths = [];
        for (const r of res.rows) {
            if (Array.isArray(r.exercises)) {
                for (const ex of r.exercises) {
                    if (ex?.thumbPath)
                        allThumbPaths.push(ex.thumbPath);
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
            exercises: (Array.isArray(r.exercises) ? r.exercises : []).map((ex) => ({
                ...ex,
                thumbUrl: thumbMap.get(String(ex.thumbPath || '').replace(/^\/+/, '')) || ex.thumbUrl || null,
            })),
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
        const thumbPaths = (Array.isArray(r.exercises) ? r.exercises : [])
            .map((e) => e.thumbPath)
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
            exercises: (Array.isArray(r.exercises) ? r.exercises : []).map((ex) => ({
                ...ex,
                thumbUrl: thumbMap.get(String(ex.thumbPath || '').replace(/^\/+/, '')) || null,
            })),
            source: r.source,
            status: r.status,
            createdAt: r.created_at,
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
}
exports.WorkoutPlanService = WorkoutPlanService;

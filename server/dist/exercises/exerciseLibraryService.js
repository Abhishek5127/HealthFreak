"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExerciseLibraryService = void 0;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const curated3dIds_js_1 = require("./curated3dIds.js");
const MEDIA_BUCKET = 'exercise-media';
const DEFAULT_SIGNED_URL_TTL_SEC = 3600; // 1 hour
/**
 * Batch-signs ONLY thumbnail paths for list/search/recommendation views
 * to minimize bandwidth (GIFs stay unsigned until detail open).
 */
async function signPathsBatch(paths, expiresSec = DEFAULT_SIGNED_URL_TTL_SEC) {
    const map = new Map();
    const unique = [...new Set(paths.map((p) => p.replace(/^\/+/, '')).filter(Boolean))];
    if (unique.length === 0)
        return map;
    const sb = supabaseClient_js_1.SupabaseDb.getClient();
    const toSign = [];
    for (const p of unique) {
        if (p.startsWith('previews/')) {
            const publicUrl = sb.storage.from('app-assets').getPublicUrl(`exercise-previews/${p.slice('previews/'.length)}`).data.publicUrl;
            if (publicUrl) {
                map.set(p, publicUrl);
                continue;
            }
        }
        toSign.push(p);
    }
    if (toSign.length === 0)
        return map;
    const { data, error } = await sb.storage
        .from(MEDIA_BUCKET)
        .createSignedUrls(toSign, expiresSec);
    if (error || !data) {
        console.warn('[ExerciseLibrary] Failed batch signing thumbnails:', error?.message);
        return map;
    }
    for (const entry of data) {
        if (entry.path && entry.signedUrl) {
            map.set(entry.path, entry.signedUrl);
        }
    }
    return map;
}
class ExerciseLibraryService {
    /**
     * Paginated, alias- & typo-tolerant exercise search.
     * Returns thumbnail signed URLs only; primary target matches appear before secondary muscle matches.
     */
    static async searchExercises(params) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            throw new Error('Database pool unavailable');
        }
        const queryText = (params.query || '').trim();
        const filters = params.filters || {};
        const limit = Math.max(1, Math.min(params.limit ?? 25, 200));
        const offset = Math.max(0, params.offset ?? 0);
        const res = await pool.query(`SELECT * FROM public.search_exercises($1, $2::jsonb, $3, $4)`, [queryText, JSON.stringify(filters), limit, offset]);
        const allowedRows = res.rows.filter((r) => curated3dIds_js_1.ALLOWED_3D_SOURCE_IDS.has(String(r.source_id)));
        const thumbUrls = await signPathsBatch(allowedRows.map((r) => r.thumb_path));
        const totalCount = allowedRows.length;
        const items = allowedRows.map((r) => ({
            id: r.id,
            source_id: r.source_id,
            name: r.name,
            slug: r.slug,
            body_part: r.body_part,
            target_muscle: r.target_muscle,
            secondary_muscles: r.secondary_muscles || [],
            equipment: r.equipment,
            support_equipment: r.support_equipment || [],
            machine_name: r.machine_name || null,
            requires_equipment: Boolean(r.requires_equipment),
            location: r.location,
            difficulty: r.difficulty,
            exercise_type: r.exercise_type,
            mechanic: r.mechanic,
            movement_pattern: r.movement_pattern,
            position: r.position,
            is_unilateral: Boolean(r.is_unilateral),
            impact_level: r.impact_level,
            intensity: Number(r.intensity),
            space_needed: r.space_needed,
            is_quiet: Boolean(r.is_quiet),
            goal_tags: r.goal_tags || [],
            mood_tags: r.mood_tags || [],
            caution_areas: r.caution_areas || [],
            default_sets: r.default_sets != null ? Number(r.default_sets) : null,
            default_reps: r.default_reps != null ? Number(r.default_reps) : null,
            default_duration_sec: r.default_duration_sec != null ? Number(r.default_duration_sec) : null,
            rest_sec: Number(r.rest_sec),
            met_estimate: Number(r.met_estimate),
            thumb_path: r.thumb_path,
            thumb_url: thumbUrls.get(String(r.thumb_path).replace(/^\/+/, '')) || null,
            attribution: r.attribution,
            needs_review: Boolean(r.needs_review),
            match_group: r.match_group,
            rank_score: Number(r.rank_score),
        }));
        return {
            items,
            primaryMatches: items.filter((i) => i.match_group === 'primary_target'),
            secondaryMatches: items.filter((i) => i.match_group === 'secondary_muscle'),
            pagination: {
                totalCount,
                limit,
                offset,
                hasMore: offset + items.length < totalCount,
            },
        };
    }
    /**
     * Safety-first recommendation query with hard pain exclusions,
     * conservative mode for unmapped pains ("joint", "upper back", etc.),
     * automatic exclusion of needs_review rows when any pain is present,
     * and clinical fallback notices for PCOS/thyroid/non-fitness goals.
     */
    static async recommendExercises(params) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            throw new Error('Database pool unavailable');
        }
        const location = params.location || 'home';
        const equipmentOwned = params.equipmentOwned || [];
        const goal = params.goal || 'metabolic_fitness';
        const mood = params.mood || 'Balanced';
        const level = params.level || 'beginner';
        const painAreas = params.painAreas || [];
        const recentlyDoneIds = params.recentlyDoneIds || [];
        const limit = Math.max(1, Math.min(params.limit ?? 15, 1500));
        const offset = Math.max(0, params.offset ?? 0);
        const res = await pool.query(`SELECT * FROM public.recommend_exercises($1, $2::text[], $3, $4, $5, $6::text[], $7::text[], $8, $9)`, [
            location,
            equipmentOwned,
            goal,
            mood,
            level,
            painAreas,
            recentlyDoneIds,
            limit,
            offset,
        ]);
        const thumbUrls = params.skipMediaSigning
            ? new Map()
            : await signPathsBatch(res.rows.map((r) => r.thumb_path));
        const first = res.rows[0];
        const totalCount = first ? Number(first.total_count || 0) : 0;
        // Even when 0 rows match, expose accurate safety/fallback flags
        const normalizedPain = painAreas.map((p) => p.toLowerCase().trim()).filter(Boolean);
        const hasPain = normalizedPain.length > 0;
        const goalLower = goal.toLowerCase().trim();
        const isClinicalFallbackGoal = ['pcos_pcod', 'pcos', 'thyroid_health', 'thyroid'].includes(goalLower);
        const goalFallbackUsed = first
            ? Boolean(first.goal_fallback_used)
            : !['weight_gain', 'weight_loss', 'weight_management', 'metabolic_fitness', 'energy_vitality'].includes(goalLower);
        const expertReviewRequired = first
            ? Boolean(first.expert_review_required)
            : isClinicalFallbackGoal;
        const items = res.rows.map((r) => ({
            id: r.id,
            source_id: r.source_id,
            name: r.name,
            slug: r.slug,
            body_part: r.body_part,
            target_muscle: r.target_muscle,
            secondary_muscles: r.secondary_muscles || [],
            equipment: r.equipment,
            support_equipment: r.support_equipment || [],
            machine_name: r.machine_name || null,
            requires_equipment: Boolean(r.requires_equipment),
            location: r.location,
            difficulty: r.difficulty,
            exercise_type: r.exercise_type,
            mechanic: r.mechanic,
            movement_pattern: r.movement_pattern,
            impact_level: r.impact_level,
            intensity: Number(r.intensity),
            goal_tags: r.goal_tags || [],
            mood_tags: r.mood_tags || [],
            caution_areas: r.caution_areas || [],
            default_sets: r.default_sets != null ? Number(r.default_sets) : null,
            default_reps: r.default_reps != null ? Number(r.default_reps) : null,
            default_duration_sec: r.default_duration_sec != null ? Number(r.default_duration_sec) : null,
            rest_sec: Number(r.rest_sec),
            met_estimate: Number(r.met_estimate),
            thumb_path: r.thumb_path,
            thumb_url: thumbUrls.get(String(r.thumb_path).replace(/^\/+/, '')) || null,
            attribution: r.attribution,
            needs_review: Boolean(r.needs_review),
            score: Number(r.score),
        }));
        return {
            items,
            safety: {
                conservativeMode: first ? Boolean(first.conservative_mode) : false,
                unmappedPainAreas: first ? (first.unmapped_pain_areas || []) : [],
                excludedNeedsReview: hasPain,
            },
            goalResolution: {
                requestedGoal: goal,
                goalFallbackUsed,
                expertReviewRequired,
                fallbackNotice: isClinicalFallbackGoal
                    ? `Condition goal "${goal}" mapped conservatively to general fitness goals (metabolic_fitness, weight_management, energy_vitality); flagged for clinical expert review.`
                    : goalFallbackUsed
                        ? `Non-fitness/custom goal "${goal}" mapped to general wellness movement goals (energy_vitality, metabolic_fitness).`
                        : null,
            },
            pagination: {
                totalCount,
                limit,
                offset,
                hasMore: offset + items.length < totalCount,
            },
        };
    }
    /**
     * Fetches full exercise details + signs both thumbnail and animated GIF
     * ONLY when a user opens an exercise.
     */
    static async getExerciseDetailWithMedia(idOrSourceId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            throw new Error('Database pool unavailable');
        }
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSourceId);
        const res = await pool.query(isUuid
            ? `SELECT * FROM public.exercises WHERE id = $1::uuid AND is_active = TRUE LIMIT 1`
            : `SELECT * FROM public.exercises WHERE source_id = $1 AND is_active = TRUE LIMIT 1`, [idOrSourceId]);
        const row = res.rows[0];
        if (!row || !curated3dIds_js_1.ALLOWED_3D_SOURCE_IDS.has(String(row.source_id)))
            return null;
        const signed = await signPathsBatch([row.thumb_path, row.gif_path], DEFAULT_SIGNED_URL_TTL_SEC);
        return {
            id: row.id,
            source_id: row.source_id,
            name: row.name,
            slug: row.slug,
            body_part: row.body_part,
            target_muscle: row.target_muscle,
            secondary_muscles: row.secondary_muscles || [],
            equipment: row.equipment,
            support_equipment: row.support_equipment || [],
            machine_name: row.machine_name || null,
            requires_equipment: Boolean(row.requires_equipment),
            location: row.location,
            difficulty: row.difficulty,
            exercise_type: row.exercise_type,
            instructions_en: row.instructions_en,
            instructions_hi: row.instructions_hi,
            steps_en: row.steps_en || [],
            steps_hi: row.steps_hi || [],
            caution_areas: row.caution_areas || [],
            default_sets: row.default_sets != null ? Number(row.default_sets) : null,
            default_reps: row.default_reps != null ? Number(row.default_reps) : null,
            default_duration_sec: row.default_duration_sec != null ? Number(row.default_duration_sec) : null,
            rest_sec: Number(row.rest_sec),
            met_estimate: Number(row.met_estimate),
            thumb_path: row.thumb_path,
            gif_path: row.gif_path,
            thumbUrl: signed.get(String(row.thumb_path).replace(/^\/+/, '')) || null,
            gifUrl: signed.get(String(row.gif_path).replace(/^\/+/, '')) || null,
            expiresInSeconds: DEFAULT_SIGNED_URL_TTL_SEC,
            attribution: row.attribution,
        };
    }
}
exports.ExerciseLibraryService = ExerciseLibraryService;

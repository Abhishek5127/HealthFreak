"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authRouter = void 0;
const express_1 = require("express");
const node_crypto_1 = __importDefault(require("node:crypto"));
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const healthMemoryStore_js_1 = require("../db/healthMemoryStore.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
exports.authRouter = (0, express_1.Router)();
function normalizeLegacyAvatar(rawAvatar) {
    const val = String(rawAvatar || '').trim();
    if (!val)
        return '';
    const m = val.match(/^avatar_(\d+)$/i);
    if (m) {
        const n = parseInt(m[1], 10);
        const bounded = n >= 1 ? ((n - 1) % 6) + 1 : 1;
        return `avatar_${bounded}`;
    }
    const urlMatch = val.match(/\/avatars\/(avatar_(\d+))\b/i);
    if (urlMatch) {
        const n = parseInt(urlMatch[2], 10);
        const bounded = n >= 1 ? ((n - 1) % 6) + 1 : 1;
        return `avatar_${bounded}`;
    }
    return val;
}
function buildMediaVersionTag(version, updatedAt, imageUrl) {
    const urlHash = node_crypto_1.default.createHash('sha1').update(String(imageUrl || '')).digest('hex').slice(0, 8);
    const ts = updatedAt ? new Date(updatedAt).getTime() : 0;
    return `${String(version || '1')}_${Number.isFinite(ts) ? ts : 0}_${urlHash}`;
}
/**
 * GET /api/auth/avatars
 * Fetches the 6 active high-quality low-space avatar presets from PostgreSQL.
 */
exports.authRouter.get('/avatars', async (_req, res) => {
    try {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await supabaseClient_js_1.SupabaseDb.ensureAvatarsCatalog();
            const result = await pool.query(`SELECT id, name, tag, color, image_url, COALESCE(version, '1') AS version, updated_at
         FROM public.avatars
         WHERE is_active = TRUE
         ORDER BY sort_order ASC
         LIMIT 6;`);
            if (result.rows.length > 0) {
                res.json({
                    success: true,
                    source: 'database',
                    avatars: result.rows.map((r) => ({
                        assetKey: `avatar.${r.id}`,
                        id: r.id,
                        name: r.name,
                        tag: r.tag,
                        color: r.color,
                        imageUrl: r.image_url,
                        versionTag: buildMediaVersionTag(r.version, r.updated_at, r.image_url),
                    })),
                });
                return;
            }
        }
        res.status(503).json({ success: false, error: 'Avatars database unavailable' });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to fetch avatars' });
    }
});
/**
 * GET /api/auth/media-manifest
 * Returns the complete authoritative catalog of remote media assets (6 avatars + 5 mood images + app illustrations)
 * along with per-row version tags so clients download once permanently and replace only rows updated in Postgres.
 */
exports.authRouter.get('/media-manifest', async (_req, res) => {
    try {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            res.status(503).json({ success: false, error: 'Media database unavailable' });
            return;
        }
        await Promise.all([
            supabaseClient_js_1.SupabaseDb.ensureAvatarsCatalog(),
            supabaseClient_js_1.SupabaseDb.ensureAppMediaAssetsTable(),
        ]);
        const [avatarRes, mediaRes] = await Promise.all([
            pool.query(`SELECT id, name, tag, color, image_url, COALESCE(version, '1') AS version, updated_at
         FROM public.avatars
         WHERE is_active = TRUE
         ORDER BY sort_order ASC
         LIMIT 6;`),
            pool.query(`SELECT asset_key, category, image_url, COALESCE(version, '1') AS version, updated_at
         FROM public.app_media_assets
         WHERE is_active = TRUE
         ORDER BY category ASC, asset_key ASC;`),
        ]);
        res.json({
            success: true,
            source: 'database',
            avatars: avatarRes.rows.map((r) => ({
                assetKey: `avatar.${r.id}`,
                id: r.id,
                name: r.name,
                tag: r.tag,
                color: r.color,
                imageUrl: r.image_url,
                versionTag: buildMediaVersionTag(r.version, r.updated_at, r.image_url),
            })),
            mediaAssets: mediaRes.rows.map((r) => ({
                assetKey: r.asset_key,
                category: r.category,
                imageUrl: r.image_url,
                versionTag: buildMediaVersionTag(r.version, r.updated_at, r.image_url),
            })),
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to fetch media manifest' });
    }
});
/**
 * POST /api/auth/sync-profile
 * Idempotently provisions or retrieves the user's application profile
 * linked strictly to the canonical Supabase user UUID.
 */
exports.authRouter.post('/sync-profile', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized user' });
            return;
        }
        const user = req.user || {};
        const metadata = user.user_metadata || {};
        const googleName = metadata.full_name || metadata.name || req.body.name || 'HealthFreak Member';
        const googleEmail = user.email || req.body.email || '';
        const googleAvatar = normalizeLegacyAvatar(metadata.avatar_url || metadata.picture || req.body.avatarUrl || '');
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let profile = healthMemoryStore_js_1.healthMemoryStore.profiles.get(userId);
        // Check PostgreSQL if pool is available
        if (pool) {
            try {
                const dbResult = await pool.query('SELECT * FROM profiles WHERE id = $1;', [userId]);
                if (dbResult.rows.length > 0) {
                    const row = dbResult.rows[0];
                    profile = {
                        id: row.id,
                        name: row.name,
                        email: row.email,
                        avatarUrl: normalizeLegacyAvatar(row.avatar_url),
                        onboardingCompleted: Boolean(row.onboarding_completed),
                        authProvider: row.auth_provider || 'google',
                        dateOfBirth: row.date_of_birth,
                        age: row.age,
                        heightCm: row.height_cm ? parseFloat(row.height_cm) : null,
                        biologicalSex: row.biological_sex,
                        preferredLanguage: row.preferred_language || 'hinglish',
                        timezone: row.timezone || 'Asia/Kolkata',
                        location: row.location,
                        occupation: row.occupation,
                        goal: row.goal,
                        customGoal: row.custom_goal,
                        waterGoalMl: row.water_goal_ml,
                        stepGoal: row.step_goal,
                        createdAt: row.created_at?.toISOString?.() || row.created_at,
                        updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
                    };
                    healthMemoryStore_js_1.healthMemoryStore.profiles.set(userId, profile);
                }
                else {
                    // Idempotent insertion for first-time sign-in
                    const insertResult = await pool.query(`INSERT INTO profiles (
                id, name, email, avatar_url, onboarding_completed, auth_provider, height_cm, created_at, updated_at
              ) VALUES ($1, $2, $3, $4, FALSE, 'google', NULL, NOW(), NOW())
              ON CONFLICT (id) DO UPDATE SET
                email = COALESCE(profiles.email, EXCLUDED.email),
                avatar_url = COALESCE(profiles.avatar_url, EXCLUDED.avatar_url),
                updated_at = NOW()
              RETURNING *;`, [userId, googleName, googleEmail, googleAvatar]);
                    const newRow = insertResult.rows[0];
                    profile = {
                        id: newRow.id,
                        name: newRow.name,
                        email: newRow.email,
                        avatarUrl: newRow.avatar_url,
                        onboardingCompleted: Boolean(newRow.onboarding_completed),
                        authProvider: newRow.auth_provider || 'google',
                        heightCm: newRow.height_cm ? parseFloat(newRow.height_cm) : null,
                        preferredLanguage: newRow.preferred_language || 'hinglish',
                        timezone: newRow.timezone || 'Asia/Kolkata',
                        createdAt: newRow.created_at?.toISOString?.() || new Date().toISOString(),
                        updatedAt: newRow.updated_at?.toISOString?.() || new Date().toISOString(),
                    };
                    healthMemoryStore_js_1.healthMemoryStore.profiles.set(userId, profile);
                }
            }
            catch (dbErr) {
                console.warn('[AuthRouter] Remote DB profile query warning:', dbErr.message);
            }
        }
        // In-memory fallback if profile still doesn't exist
        if (!profile) {
            profile = {
                id: userId,
                name: googleName,
                email: googleEmail,
                avatarUrl: googleAvatar,
                onboardingCompleted: false,
                authProvider: 'google',
                heightCm: null,
                preferredLanguage: 'hinglish',
                timezone: 'Asia/Kolkata',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            healthMemoryStore_js_1.healthMemoryStore.profiles.set(userId, profile);
        }
        res.json({
            success: true,
            isNewUser: !profile.onboardingCompleted,
            profile,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * POST /api/auth/update-avatar
 * Persists user chosen avatar to memory and database
 */
exports.authRouter.post('/update-avatar', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }
        const { avatarUrl: rawAvatarUrl } = req.body;
        const avatarUrl = normalizeLegacyAvatar(rawAvatarUrl);
        if (!avatarUrl) {
            res.status(400).json({ success: false, error: 'avatarUrl is required' });
            return;
        }
        // Update in-memory
        let profile = healthMemoryStore_js_1.healthMemoryStore.profiles.get(userId);
        if (profile) {
            profile.avatarUrl = avatarUrl;
            profile.updatedAt = new Date().toISOString();
            healthMemoryStore_js_1.healthMemoryStore.profiles.set(userId, profile);
        }
        // Update in database
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                await pool.query(`UPDATE profiles SET avatar_url = $1, updated_at = NOW() WHERE id = $2;`, [avatarUrl, userId]);
            }
            catch (dbErr) {
                console.warn('[AuthRouter] update-avatar DB error:', dbErr.message);
            }
        }
        res.json({ success: true, avatarUrl });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * GET /api/auth/me
 * Retrieves current authenticated user profile and session info
 */
exports.authRouter.get('/me', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }
        const profile = healthMemoryStore_js_1.healthMemoryStore.profiles.get(userId);
        res.json({
            success: true,
            user: {
                id: userId,
                email: req.user?.email,
                user_metadata: req.user?.user_metadata,
            },
            profile: profile || null,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
/**
 * POST /api/auth/survey
 * Persists the user's completed survey and nutritional targets
 */
exports.authRouter.post('/survey', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }
        const { assessment } = req.body;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        // Update in-memory profile
        let profile = healthMemoryStore_js_1.healthMemoryStore.profiles.get(userId);
        if (profile) {
            profile.onboardingCompleted = true;
            if (assessment?.heightCm)
                profile.heightCm = assessment.heightCm;
            if (assessment?.age)
                profile.age = assessment.age;
            if (assessment?.gender)
                profile.biologicalSex = assessment.gender;
            profile.updatedAt = new Date().toISOString();
            healthMemoryStore_js_1.healthMemoryStore.profiles.set(userId, profile);
        }
        // Store memory facts
        if (assessment) {
            healthMemoryStore_js_1.healthMemoryStore.setProfileFact({
                userId,
                category: 'goal',
                key: 'primary_wellness_focus',
                value: assessment.goal,
                confidence: 1.0,
                verificationStatus: 'user_reported',
            });
            if (assessment.currentWeightKg) {
                healthMemoryStore_js_1.healthMemoryStore.setProfileFact({
                    userId,
                    category: 'routine',
                    key: 'current_body_weight_kg',
                    value: assessment.currentWeightKg,
                    confidence: 1.0,
                    verificationStatus: 'user_reported',
                });
            }
            if (assessment.targetWeightKg) {
                healthMemoryStore_js_1.healthMemoryStore.setProfileFact({
                    userId,
                    category: 'goal',
                    key: 'target_body_weight_kg',
                    value: assessment.targetWeightKg,
                    confidence: 1.0,
                    verificationStatus: 'user_reported',
                });
            }
            if (assessment.calculatedPlan) {
                healthMemoryStore_js_1.healthMemoryStore.setProfileFact({
                    userId,
                    category: 'routine',
                    key: 'daily_nutrition_targets',
                    value: assessment.calculatedPlan,
                    confidence: 1.0,
                    verificationStatus: 'user_reported',
                });
            }
        }
        // Update in database if pool is connected
        if (pool) {
            try {
                await pool.query(`UPDATE profiles SET onboarding_completed = TRUE, updated_at = NOW() WHERE id = $1;`, [userId]);
            }
            catch (dbErr) {
                console.warn('[AuthRouter] DB survey update warning:', dbErr.message);
            }
        }
        res.json({ success: true, profile });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

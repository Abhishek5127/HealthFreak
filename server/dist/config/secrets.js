"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OLD_DEFAULT_HMAC_SECRET = void 0;
exports.getCoachHmacSecret = getCoachHmacSecret;
exports.safeCompareSecrets = safeCompareSecrets;
exports.validateProductionSecrets = validateProductionSecrets;
const crypto_1 = __importDefault(require("crypto"));
exports.OLD_DEFAULT_HMAC_SECRET = 'healthfreak_coach_hmac_secret_default';
let devEphemeralSecret = null;
/**
 * Validates and retrieves the COACH_HMAC_SECRET.
 * In production: throws/aborts if missing, equal to old default, or shorter than 32 characters.
 * In development: uses env secret or generates an ephemeral per-process 256-bit random secret.
 */
function getCoachHmacSecret() {
    const envSecret = process.env.COACH_HMAC_SECRET;
    const isProduction = process.env.NODE_ENV === 'production';
    if (isProduction) {
        if (!envSecret || envSecret === exports.OLD_DEFAULT_HMAC_SECRET || envSecret.length < 32) {
            console.error('[FATAL] Production startup aborted: COACH_HMAC_SECRET must be set in production, cannot be default, and must be at least 32 characters long.');
            process.exit(1);
        }
        return envSecret;
    }
    // Development / Test mode
    if (envSecret && envSecret !== exports.OLD_DEFAULT_HMAC_SECRET) {
        return envSecret;
    }
    // Ephemeral secret for local dev session
    if (!devEphemeralSecret) {
        devEphemeralSecret = crypto_1.default.randomBytes(32).toString('hex');
        console.log('[HealthFreak Security] Notice: Generated ephemeral dev COACH_HMAC_SECRET for current process.');
    }
    return devEphemeralSecret;
}
/**
 * Constant-time comparison to prevent timing attacks on sensitive secrets.
 */
function safeCompareSecrets(provided, expected) {
    if (!provided || !expected || typeof provided !== 'string' || typeof expected !== 'string') {
        return false;
    }
    const bufProvided = Buffer.from(provided, 'utf8');
    const bufExpected = Buffer.from(expected, 'utf8');
    if (bufProvided.length !== bufExpected.length) {
        return false;
    }
    return crypto_1.default.timingSafeEqual(bufProvided, bufExpected);
}
/**
 * Validates secret requirements for production environment.
 */
function validateProductionSecrets(env = process.env) {
    const errors = [];
    const isProduction = env.NODE_ENV === 'production';
    if (!isProduction) {
        return { valid: true, errors: [] };
    }
    const hmac = env.COACH_HMAC_SECRET;
    if (!hmac) {
        errors.push('COACH_HMAC_SECRET is missing');
    }
    else if (hmac === exports.OLD_DEFAULT_HMAC_SECRET) {
        errors.push('COACH_HMAC_SECRET cannot use old default value');
    }
    else if (hmac.length < 32) {
        errors.push('COACH_HMAC_SECRET must be at least 32 characters long');
    }
    if (env.LIVEKIT_API_KEY === 'devkey_healthfreak') {
        errors.push('LIVEKIT_API_KEY cannot use dev placeholder in production');
    }
    if (env.LIVEKIT_API_SECRET === 'secret_healthfreak_livekit_agent_2026') {
        errors.push('LIVEKIT_API_SECRET cannot use dev placeholder in production');
    }
    if (env.GEMINI_API_KEY === 'AIzaSyDemoKeyForGeminiLiveFreeTier2026') {
        errors.push('GEMINI_API_KEY cannot use demo placeholder in production');
    }
    return { valid: errors.length === 0, errors };
}

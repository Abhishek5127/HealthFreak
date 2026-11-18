/**
 * Production Environment Validator for HealthFreak Voice AI Server
 * 
 * Verifies all required production environment variables and safety policies
 * WITHOUT printing secrets or sensitive values.
 */

try {
  require('dotenv').config();
} catch (e) {}

const DEV_DEFAULT_HMAC = 'healthfreak_dev_insecure_hmac_secret_2026';

function validateEnv() {
  console.log('===============================================================');
  console.log('       HEALTHFREAK PRODUCTION DEPLOY READINESS: ENV CHECK      ');
  console.log('===============================================================');

  const errors = [];
  const warnings = [];

  // 1. COACH_HMAC_SECRET check
  const hmacSecret = process.env.COACH_HMAC_SECRET;
  if (!hmacSecret) {
    errors.push('COACH_HMAC_SECRET: Missing. Production requires a secret with at least 32 characters.');
  } else if (hmacSecret === DEV_DEFAULT_HMAC) {
    errors.push('COACH_HMAC_SECRET: Insecure default development secret detected. Must be set to a secure unique secret.');
  } else if (hmacSecret.length < 32) {
    errors.push(`COACH_HMAC_SECRET: Length is ${hmacSecret.length} chars (minimum 32 required).`);
  } else {
    console.log('✅ PASS: COACH_HMAC_SECRET is set, >= 32 chars, and non-default');
  }

  // 2. SYNTHETIC_DATA_MODE check
  const synthMode = process.env.SYNTHETIC_DATA_MODE;
  if (synthMode && synthMode.toLowerCase() === 'true') {
    errors.push('SYNTHETIC_DATA_MODE: Enabled ("true"). Must be unset or "false" in production to prevent fake fixtures.');
  } else {
    console.log('✅ PASS: SYNTHETIC_DATA_MODE is disabled or unset (production-safe)');
  }

  // 3. ENABLE_DEV_ENDPOINTS check
  const devEndpoints = process.env.ENABLE_DEV_ENDPOINTS;
  if (devEndpoints && devEndpoints.toLowerCase() === 'true') {
    errors.push('ENABLE_DEV_ENDPOINTS: Enabled ("true"). Must be unset or "false" in production to prevent console exposure.');
  } else {
    console.log('✅ PASS: ENABLE_DEV_ENDPOINTS is disabled or unset (production-safe)');
  }

  // 4. DATABASE_URL check
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    errors.push('DATABASE_URL: Missing. Production database connection string is required.');
  } else if (!dbUrl.startsWith('postgresql://') && !dbUrl.startsWith('postgres://')) {
    errors.push('DATABASE_URL: Invalid scheme. Must start with postgresql:// or postgres://.');
  } else {
    console.log('✅ PASS: DATABASE_URL is configured with valid postgres protocol');
  }

  // 5. Model Keys (GEMINI_API_KEY, SARVAM_API_KEY)
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    errors.push('GEMINI_API_KEY: Missing. Required for Coach Mack LLM generation and meal recognition.');
  } else {
    console.log('✅ PASS: GEMINI_API_KEY is configured');
  }

  const sarvamKey = process.env.SARVAM_API_KEY;
  if (!sarvamKey) {
    warnings.push('SARVAM_API_KEY: Unset. Required if using Sarvam TTS/STT or Indian language voice models.');
  } else {
    console.log('✅ PASS: SARVAM_API_KEY is configured');
  }

  // 6. COACH_LIVEKIT_ENABLED check
  const livekitEnabled = process.env.COACH_LIVEKIT_ENABLED === 'true';
  if (livekitEnabled) {
    const lkUrl = process.env.LIVEKIT_URL;
    const lkKey = process.env.LIVEKIT_API_KEY;
    const lkSecret = process.env.LIVEKIT_API_SECRET;
    if (!lkUrl || !lkKey || !lkSecret) {
      errors.push('COACH_LIVEKIT_ENABLED is "true", but one or more LiveKit credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) are missing.');
    } else {
      console.log('✅ PASS: COACH_LIVEKIT_ENABLED is true and all LiveKit credentials are present');
    }
  } else {
    console.log('✅ PASS: COACH_LIVEKIT_ENABLED is false/unset (LiveKit ghost architecture suppressed)');
  }

  // 7. JWT / SUPABASE URL check
  const supabaseUrl = process.env.SUPABASE_URL;
  if (!supabaseUrl) {
    warnings.push('SUPABASE_URL: Unset. Required for backend auth token verification.');
  } else {
    console.log('✅ PASS: SUPABASE_URL is configured');
  }

  console.log('---------------------------------------------------------------');
  if (warnings.length > 0) {
    console.log('⚠️  WARNINGS:');
    warnings.forEach((w) => console.log(`   - ${w}`));
  }

  if (errors.length > 0) {
    console.log('❌ FAILED CHECKS:');
    errors.forEach((e) => console.log(`   - ${e}`));
    console.log('===============================================================');
    console.log(`STATUS: ❌ Deploy readiness failed with ${errors.length} error(s).`);
    process.exit(1);
  }

  console.log('STATUS: ✅ All production environment readiness checks passed.');
  console.log('===============================================================');
  process.exit(0);
}

validateEnv();

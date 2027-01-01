"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.app = exports.clientVersionCounts = void 0;
exports.startServer = startServer;
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const path_1 = __importDefault(require("path"));
const index_js_1 = require("./config/index.js");
const voiceRoutes_js_1 = require("./routes/voiceRoutes.js");
const mealRoutes_js_1 = require("./routes/mealRoutes.js");
const nutritionRoutes_js_1 = require("./routes/nutritionRoutes.js");
const healthMemoryRoutes_js_1 = require("./routes/healthMemoryRoutes.js");
const healthRoutes_js_1 = require("./routes/healthRoutes.js");
const planRoutes_js_1 = require("./routes/planRoutes.js");
const followupRoutes_js_1 = require("./routes/followupRoutes.js");
const authRoutes_js_1 = require("./routes/authRoutes.js");
const activityRoutes_js_1 = require("./routes/activityRoutes.js");
const profileRoutes_js_1 = require("./routes/profileRoutes.js");
const exerciseRoutes_js_1 = require("./routes/exerciseRoutes.js");
const routineRoutes_js_1 = require("./routes/routineRoutes.js");
const scheduledCallQueue_js_1 = require("./queue/scheduledCallQueue.js");
const aiCallRoutes_js_1 = require("./routes/aiCallRoutes.js");
const aiCallScheduler_js_1 = require("./queue/aiCallScheduler.js");
const voiceAgentProcess_js_1 = require("./services/voiceAgentProcess.js");
const coachRoutes_js_1 = require("./routes/coachRoutes.js");
const billingRoutes_js_1 = require("./routes/billingRoutes.js");
const mapsRoutes_js_1 = require("./routes/mapsRoutes.js");
const runningCoursesRoutes_js_1 = require("./routes/runningCoursesRoutes.js");
const callService_js_1 = require("./services/callService.js");
const version_js_1 = require("./config/version.js");
const supabaseClient_js_1 = require("./db/supabaseClient.js");
const oauthNonceRelay_js_1 = require("./auth/oauthNonceRelay.js");
const secrets_js_1 = require("./config/secrets.js");
process.on('uncaughtException', (err) => {
    console.error('[HealthFreak Server] Uncaught exception:', err.message);
});
process.on('unhandledRejection', (reason) => {
    console.error('[HealthFreak Server] Unhandled rejection:', reason?.message || reason);
});
// Production safeguard: refuse startup if SYNTHETIC_DATA_MODE is truthy in production
if (process.env.NODE_ENV === 'production' &&
    (process.env.SYNTHETIC_DATA_MODE === 'true' ||
        process.env.SYNTHETIC_DATA_MODE === '1' ||
        index_js_1.config.privacy.syntheticDataMode)) {
    console.error('[FATAL] Cannot start server: SYNTHETIC_DATA_MODE is not permitted when NODE_ENV=production.');
    process.exit(1);
}
// Production safeguard: validate production secrets and HMAC requirements
const secretValidation = (0, secrets_js_1.validateProductionSecrets)();
if (!secretValidation.valid) {
    console.error('[FATAL] Production startup aborted due to secret validation errors:');
    secretValidation.errors.forEach((err) => console.error(`  - ${err}`));
    process.exit(1);
}
const app = (0, express_1.default)();
exports.app = app;
app.use((0, cors_1.default)());
// Track client app versions from X-App-Version header
exports.clientVersionCounts = {};
app.use((req, _res, next) => {
    const rawVersion = req.headers['x-app-version'];
    if (rawVersion) {
        const versionStr = Array.isArray(rawVersion) ? rawVersion[0] : rawVersion;
        exports.clientVersionCounts[versionStr] = (exports.clientVersionCounts[versionStr] || 0) + 1;
    }
    next();
});
app.use(express_1.default.json({
    limit: '25mb',
    verify: (req, _res, buf) => {
        req.rawBody = buf;
    },
}));
app.use(express_1.default.urlencoded({ extended: true, limit: '25mb' }));
// Serve static assets (images, graphics, media)
app.use('/assets', express_1.default.static(path_1.default.resolve(__dirname, '../../../assets')));
// Health Check
app.get('/health', async (req, res) => {
    const migStatus = await supabaseClient_js_1.SupabaseDb.checkMigrations().catch(() => ({ migrations_ok: false, missing: ['check_failed'] }));
    const secretValidation = (0, secrets_js_1.validateProductionSecrets)();
    const isHealthy = migStatus.migrations_ok && secretValidation.valid;
    // Internal admin key check
    const internalSecret = (0, secrets_js_1.getCoachHmacSecret)();
    const adminKey = req.headers['x-internal-admin-key'];
    const isInternal = (0, secrets_js_1.safeCompareSecrets)(adminKey, internalSecret);
    // Return HTTP 503 when migrations are not ok or secrets are invalid
    const statusCode = isHealthy ? 200 : 503;
    if (!isInternal) {
        // Public body is ONLY { status, version, migrations_ok } (Rule X4)
        return res.status(statusCode).json({
            status: isHealthy ? 'healthy' : 'unhealthy',
            version: '1.1.0',
            migrations_ok: migStatus.migrations_ok,
        });
    }
    // Internal detailed payload behind admin key
    return res.status(statusCode).json({
        status: isHealthy ? 'healthy' : 'unhealthy',
        service: 'healthfreak-voice-ai-coach',
        version: '1.1.0',
        prompt_version: version_js_1.PROMPT_VERSION,
        provider: index_js_1.config.voiceProvider,
        syntheticMode: index_js_1.config.privacy.syntheticDataMode,
        voiceAgent: voiceAgentProcess_js_1.VoiceAgentProcess.getStatus(),
        migrations_ok: migStatus.migrations_ok,
        secret_validation: secretValidation,
        missing: migStatus.missing,
        client_versions: exports.clientVersionCounts,
        legacy_meal_json_uses: (0, mealRoutes_js_1.getLegacyMealJsonCount)(),
        timestamp: new Date().toISOString(),
    });
});
// OAuth Redirect Bridge for Mobile & Web Clients
const renderOAuthBridgeHtml = (req, res) => {
    const rawHost = req.headers.host ? req.headers.host.split(':')[0] : (req.hostname || 'localhost');
    const host = rawHost === '192.168.43.249' || rawHost === '192.168.43.250' ? 'localhost' : rawHost;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>HealthFreak Authentication</title>
  <style>
    body {
      background-color: #121613;
      color: #E8EFE9;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      margin: 0;
      padding: 24px;
      text-align: center;
      box-sizing: border-box;
    }
    .card {
      background: #19201B;
      border: 1px solid #2B382D;
      border-radius: 24px;
      padding: 32px 24px;
      max-width: 420px;
      width: 100%;
      box-shadow: 0 8px 32px rgba(0,0,0,0.4);
    }
    .spinner {
      width: 44px;
      height: 44px;
      border: 3px solid #253327;
      border-top: 3px solid #4AB87A;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      margin: 0 auto 20px auto;
    }
    @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    h2 { margin: 0 0 8px 0; font-size: 20px; color: #FFFFFF; font-weight: 700; }
    p { color: #9EAEA0; font-size: 14px; margin: 0 0 24px 0; line-height: 1.5; }
    .btn {
      display: block;
      background: #4AB87A;
      color: #0E1610;
      font-weight: 700;
      text-decoration: none;
      padding: 14px 20px;
      border-radius: 24px;
      font-size: 15px;
      margin-bottom: 12px;
    }
    .btn-secondary {
      background: #202C23;
      color: #C2D4C5;
      border: 1px solid #2F3E32;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="spinner"></div>
    <h2>Google Sign-In Verified</h2>
    <p>Authentication complete! Tap the button below to return to HealthFreak.</p>
    <div id="actionArea">
      <a id="goBtn" class="btn" href="#">Continue to HealthFreak</a>
      <a id="appBtn" class="btn btn-secondary" href="#">Open Standalone App</a>
    </div>
  </div>
  <script>
    const searchStr = window.location.search || '';
    const hashStr = window.location.hash || '';
    const params = searchStr + hashStr;

    // 1. Parse tokens or authorization code from callback URL cleanly
    const s = searchStr.replace(/^\\?/, '');
    const h = hashStr.replace(/^#/, '');
    const all = [s, h].filter(Boolean).join('&');
    const parsed = {};
    all.split('&').forEach(function(pair) {
      const parts = pair.split('=');
      if (parts[0] && parts[1]) {
        parsed[decodeURIComponent(parts[0])] = decodeURIComponent(parts[1]);
      }
    });

    // 2. Post tokens to secure nonce relay store for instantaneous mobile synchronization
    const nonce = parsed.nonce || parsed.state;
    if ((parsed.access_token || parsed.code) && nonce) {
      fetch('/api/auth/relay-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nonce: nonce,
          access_token: parsed.access_token,
          refresh_token: parsed.refresh_token,
          code: parsed.code,
        }),
      }).catch(function() {});
    }

    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const standaloneUri = "healthfreak://auth/callback" + params;
    const expoGoUri = "exp://" + host + ":8081/--/auth/callback" + params;
    const webUri = "http://" + host + ":8081/" + params;

    const goBtn = document.getElementById('goBtn');
    const appBtn = document.getElementById('appBtn');
    if (goBtn) {
      if (isMobile) {
        goBtn.href = expoGoUri;
        goBtn.innerText = "Open in Expo Go";
      } else {
        goBtn.href = webUri;
        goBtn.innerText = "Continue to HealthFreak";
      }
    }
    if (appBtn) {
      appBtn.href = standaloneUri;
    }

    // 3. Attempt automatic redirection
    try {
      if (isMobile) {
        window.location.href = expoGoUri;
      } else {
        setTimeout(function() {
          window.location.href = webUri;
        }, 500);
      }
    } catch(e) {}
  </script>
</body>
</html>`);
};
app.get('/', renderOAuthBridgeHtml);
app.get('/auth/callback', renderOAuthBridgeHtml);
app.get('/api/auth/callback', renderOAuthBridgeHtml);
// API endpoint for receiving relay tokens from browser
app.post('/api/auth/relay-session', (req, res) => {
    const { nonce, access_token, refresh_token, code } = req.body || {};
    if (!nonce || (!access_token && !code)) {
        return res.status(400).json({ error: 'Missing nonce or auth credentials' });
    }
    const stored = oauthNonceRelay_js_1.oauthNonceRelay.store(nonce, { access_token, refresh_token, code });
    if (stored) {
        return res.json({ success: true });
    }
    return res.status(400).json({ error: 'Invalid relay payload or nonce' });
});
// API endpoint for mobile app to fetch active OAuth session via single-use nonce
app.post('/api/auth/latest-session', (req, res) => {
    const clientIp = (req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown');
    if (!oauthNonceRelay_js_1.oauthNonceRelay.checkRateLimit(clientIp)) {
        return res.status(429).json({ error: 'Too many requests' });
    }
    const { nonce } = req.body || {};
    if (!nonce || typeof nonce !== 'string') {
        return res.status(404).json({ error: 'Session not found or expired' });
    }
    const payload = oauthNonceRelay_js_1.oauthNonceRelay.consume(nonce);
    if (!payload) {
        return res.status(404).json({ error: 'Session not found or expired' });
    }
    return res.json({ success: true, ...payload });
});
// Insecure GET requests return identical 404 to avoid leaking existence
app.get('/api/auth/latest-session', (_req, res) => {
    res.status(404).json({ error: 'Session not found or expired' });
});
// Coach configuration endpoint for app-level flags (Rule H5 & Rule #9)
app.get('/api/config/coach', (_req, res) => {
    res.json({
        half_duplex_enabled: process.env.COACH_HALF_DUPLEX !== 'false',
        idle_prompt_seconds: parseInt(process.env.COACH_IDLE_PROMPT_SECONDS || '20', 10),
        step_fallback_accel: process.env.STEP_FALLBACK_ACCEL === 'true',
    });
});
// Voice AI Routes
app.use('/api/voice', voiceRoutes_js_1.voiceRouter);
app.use('/api/ai-calls', aiCallRoutes_js_1.aiCallRouter);
// AI Meal Scanner & Food Diary Routes
app.use('/api/meals', mealRoutes_js_1.mealRouter);
// 30-Day Nutrition Intelligence & Analytics Routes
app.use('/api/nutrition', nutritionRoutes_js_1.nutritionRouter);
// Daily Health Snapshots & Context Pack Routes
app.use('/api/health', healthRoutes_js_1.healthRouter);
app.use('/health', healthRoutes_js_1.healthRouter);
// Personal Health Memory & 50-Entity Profile Routes
app.use('/api/health', healthMemoryRoutes_js_1.healthMemoryRouter);
// Adaptive Plan Engine Routes
app.use('/api/plans', planRoutes_js_1.planRouter);
// Follow-up Scheduling Routes
app.use('/api/followups', followupRoutes_js_1.followupRouter);
// Supabase Google OAuth & Authentication Routes
app.use('/api/auth', authRoutes_js_1.authRouter);
app.use('/api/activity', activityRoutes_js_1.activityRouter);
app.use('/api/profile', profileRoutes_js_1.profileRouter);
app.use('/api/exercises', exerciseRoutes_js_1.exerciseRouter);
app.use('/api/routine', routineRoutes_js_1.routineRouter);
// Server-to-Server Signed Coach Agent Routes (P2/P3/P4)
app.use('/api/coach', coachRoutes_js_1.coachRouter);
// Google Play Billing, Quotas & RTDN Routes
app.use('/api/billing', billingRoutes_js_1.billingRouter);
// High-Accuracy Maps, Tiles & Geocoding Routes
app.use('/api/maps', mapsRoutes_js_1.mapsRouter);
// Running Course & Track Finder Routes
app.use('/api/running', runningCoursesRoutes_js_1.runningCoursesRouter);
// OAuth Callback Bridge for Supabase Redirects
app.get('/auth/callback', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>HealthFreak - Authenticating...</title>
        <style>
          body {
            background-color: #111311;
            color: #F4F2EC;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            margin: 0;
            padding: 20px;
            box-sizing: border-box;
            text-align: center;
          }
          .card {
            background: #191C1A;
            border: 1px solid #2A302B;
            border-radius: 20px;
            padding: 36px 24px;
            max-width: 440px;
            width: 100%;
            box-shadow: 0 10px 30px rgba(0,0,0,0.5);
          }
          .spinner {
            width: 44px;
            height: 44px;
            border: 4px solid rgba(75, 119, 97, 0.2);
            border-top-color: #4B7761;
            border-radius: 50%;
            animation: spin 1s linear infinite;
            margin: 0 auto 20px auto;
          }
          @keyframes spin {
            to { transform: rotate(360deg); }
          }
          h2 { margin: 0 0 10px 0; color: #F4F2EC; font-size: 20px; }
          p { color: #A3A69F; line-height: 1.5; font-size: 14px; margin-bottom: 24px; }
          .btn {
            display: inline-block;
            padding: 12px 28px;
            background: #FF715F;
            color: #ffffff;
            text-decoration: none;
            border-radius: 12px;
            font-weight: bold;
            font-size: 14px;
          }
        </style>
        <script>
          function redirectBack() {
            var hash = window.location.hash || '';
            var search = window.location.search || '';
            var payload = hash || search;

            // Target web application (port 8081)
            var hostname = window.location.hostname || 'localhost';
            var targetWebUrl = 'http://' + hostname + ':8081/' + payload;

            var link = document.getElementById('forward-link');
            if (link) {
              link.href = targetWebUrl;
            }

            // Automatic redirect
            setTimeout(function() {
              window.location.replace(targetWebUrl);
            }, 600);
          }
          window.onload = redirectBack;
        </script>
      </head>
      <body>
        <div class="card">
          <div class="spinner"></div>
          <h2>Google Sign-In Successful!</h2>
          <p>Establishing secure session and redirecting you back to HealthFreak...</p>
          <a id="forward-link" class="btn" href="#">Open HealthFreak</a>
        </div>
      </body>
    </html>
  `);
});
async function startServer() {
    const port = parseInt(process.env.PORT || String(index_js_1.config.port) || '3001', 10);
    const host = '0.0.0.0';
    const server = app.listen(port, host, () => {
        console.log(`[HealthFreak Voice Server] Running on http://${host}:${port}`);
        console.log(`[HealthFreak Voice Server] Selected Voice Provider: ${index_js_1.config.voiceProvider}`);
        console.log(`[HealthFreak Voice Server] Concurrency limit: ${index_js_1.config.callingLimits.maxConcurrentCalls}`);
        console.log(`[HealthFreak Voice Server] Synthetic Data Mode: ${index_js_1.config.privacy.syntheticDataMode}`);
    });
    supabaseClient_js_1.SupabaseDb.checkMigrations().then((status) => {
        console.log(`[Migrations] Status: migrations_ok=${status.migrations_ok}, missing=[${status.missing.join(', ')}]`);
    }).catch((err) => {
        console.warn('[Migrations] Check error:', err?.message || err);
    });
    scheduledCallQueue_js_1.ScheduledCallQueue.initialize().catch((err) => {
        console.warn('[ScheduledCallQueue] Background Redis init note:', err?.message || err);
    });
    try {
        aiCallScheduler_js_1.AICallScheduler.init();
    }
    catch (err) {
        console.warn('[AICallScheduler] Scheduler init note:', err?.message || err);
    }
    // Automatically start Standalone LiveKit + Sarvam AI Voice Agent daemon
    try {
        voiceAgentProcess_js_1.VoiceAgentProcess.start();
    }
    catch (err) {
        console.warn('[VoiceAgentProcess] Auto-start note:', err?.message || err);
    }
    // Periodic background reconciler for stale calls (>15m stuck in initiating/in_progress)
    setInterval(() => {
        callService_js_1.CallService.reconcileStaleCalls(15).catch((err) => {
            console.warn('[CallService] Background stale calls reconcile note:', err?.message || err);
        });
    }, 5 * 60 * 1000);
    return server;
}
if (process.env.NODE_ENV !== 'test') {
    startServer();
}

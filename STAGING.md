# HealthFreak Staging Environment Setup Guide (STAGING.md)

This document provides instructions to establish a completely isolated staging environment for HealthFreak. This allows testing database migrations, the HTTP voice call pipeline, half-duplex audio, and profile null-safety on real mobile devices and cloud infrastructure **without touching or altering the production database**.

---

## 1. Architecture Overview

```
[ Mobile Tester (Android APK) ]  (Built via EAS 'preview' profile)
             │
             ▼ EXPO_PUBLIC_BACKEND_URL
[ Render Staging Web Service ]   (Deployed from branch: coach-context-v2)
             │
             ▼ DIRECT_DATABASE_URL
[ Supabase Staging Database ]    (Fresh free project restored from prod schema dump)
```

---

## 2. Step 1: Create Supabase Staging Project & Restore Schema

1. Log in to [Supabase Console](https://supabase.com/dashboard) and click **"New Project"**.
   - **Name**: `healthfreak-staging`
   - **Pricing Plan**: Free Tier
   - **Region**: Same region as production (e.g. `ap-south-1` Mumbai or `ap-southeast-1` Singapore)
   - Save your Database Password securely.
2. In Project Settings -> **Database**, retrieve the direct connection string (port 5432, session mode).
3. Export the connection string in your terminal:
   ```bash
   export STAGING_DB_URL="postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"
   ```
4. Restore the clean production schema dump (without real user data):
   ```bash
   psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f server/src/db/production_schema_dump.sql
   ```

---

## 3. Step 2: Apply Planned Migrations (005 through 009)

Apply all 5 pending migrations in strict transactional sequence against the staging database:

```bash
# Migration 005: Call transcripts & extraction jobs
psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/005_call_transcripts_and_extraction.sql

# Migration 006: Post-call issue history & memory hygiene
psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/006_issue_history_and_memory_hygiene.sql

# Migration 007: Drop synthetic Alex RLS backdoor policies
psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/007_remove_synthetic_alex_rls_backdoor.sql

# Migration 008: Structured user commitments
psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/008_structured_user_commitments.sql

# Migration 009: Relax profile constraints (null name, null height)
psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/009_relax_profile_constraints.sql
```

### Verification Query:
Verify that all tables and columns are present and `usr_synthetic_alex` policies are gone:
```sql
-- Verify 005-009 tables exist
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' 
AND table_name IN ('call_transcript_turns', 'call_extraction_jobs', 'issue_history', 'user_commitments');

-- Verify synthetic Alex backdoor policies are 0
SELECT COUNT(*) FROM pg_policies 
WHERE qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%';
-- Expected: 0
```

---

## 4. Step 3: Deploy Render Staging Web Service

1. In [Render Dashboard](https://dashboard.render.com), click **"New +"** -> **"Web Service"**.
2. Connect the `HealthFreak` repository.
3. Configure service settings:
   - **Name**: `healthfreak-staging`
   - **Branch**: `coach-context-v2`
   - **Root Directory**: `server`
   - **Runtime**: `Node`
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
   - **Instance Type**: Free / Starter
   - **Health Check Path**: `/health` (Strict zero-downtime gating: deploy aborts and rolls back if migrations are not applied)
4. Configure Environment Variables in Render:
   | Variable | Value | Notes |
   |:---|:---|:---|
   | `NODE_ENV` | `production` | Enables production safeguards |
   | `DATABASE_URL` | `$STAGING_DB_URL` | Supabase staging direct connection |
   | `COACH_HMAC_SECRET` | *(Random 32+ char hex)* | Generate via `openssl rand -hex 32` |
   | `GEMINI_API_KEY` | *(Your Gemini API Key)* | Required for meal scanner and coach |
   | `SARVAM_API_KEY` | *(Your Sarvam API Key)* | Audio-turn STT/TTS |
   | `ALLOW_LEGACY_MEAL_JSON` | `true` | Allows legacy base64 uploads with counter |
   | `SYNTHETIC_DATA_MODE` | `false` | Must be false in staging |
   | `ENABLE_DEV_ENDPOINTS` | `false` | Console endpoints disabled |
   | `COACH_LIVEKIT_ENABLED` | `false` | Suppresses WebRTC dispatch |
   | `CALL_SOFT_WRAP_SECONDS` | `60` | Fast staging test: wrap-up after 1 min |
   | `CALL_HARD_END_SECONDS` | `90` | Fast staging test: hard end after 1.5 min |
   | `CALL_FIRST_SOFT_WRAP_SECONDS` | `60` | Fast staging test: first call soft wrap at 1 min |
   | `CALL_FIRST_HARD_END_SECONDS` | `90` | Fast staging test: first call hard end at 1.5 min |
   | `COACH_IDLE_PROMPT_SECONDS` | `10` | Fast staging test: silence prompt after 10s |

---

## 5. Step 4: Build EAS Preview Mobile Client

The `eas.json` configuration file contains a dedicated `preview` profile:

```json
{
  "build": {
    "preview": {
      "distribution": "internal",
      "android": {
        "buildType": "apk"
      },
      "env": {
        "EXPO_PUBLIC_BACKEND_URL": "https://healthfreak-staging.onrender.com"
      }
    }
  }
}
```

To build a standalone APK configured to communicate with the staging server:

```bash
# Run EAS cloud build for internal preview APK
npx eas-cli@latest build --profile preview --platform android
```

Once complete, download the APK onto two physical Android devices for manual verification.

---

## 6. Step 5: Automated Staging Smoke Test

Before distributing the APK to testers, run the automated smoke test suite against the staging URL:

```bash
# Run basic health, unauth 401, and 4MB cap checks:
npm --prefix server run smoke -- --base-url https://healthfreak-staging.onrender.com

# Run full end-to-end voice call lifecycle check with a test user JWT:
TEST_USER_JWT="<staging_user_jwt>" npm --prefix server run smoke -- --base-url https://healthfreak-staging.onrender.com
```

### What the Smoke Test Verifies:
1. `GET /health` returns HTTP 200, `version: "1.1.0"`, and `migrations_ok: true`.
2. Unauthenticated calls to `/api/meals/analyze`, `/api/voice/session`, and `/api/voice/audio-turn` return HTTP 401.
3. Oversize meal image upload (>4MB) is rejected with HTTP 400.
4. Voice call lifecycle:
   - `POST /api/voice/session` creates session row.
   - `POST /api/voice/audio-turn` delivers coach audio turn.
   - `POST /api/voice/session/end` sets `status: 'completed'` and enqueues extraction job.
   - Database confirms `call_extraction_jobs` row exists.

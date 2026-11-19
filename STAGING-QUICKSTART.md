# HealthFreak: Staging Quickstart & End-to-End Testing Guide

This guide provides exact Windows PowerShell commands to provision a staging environment, deploy the backend, build the mobile preview, run automated smoke tests, and execute the physical device checklist.

---

## 1. Create Staging Supabase Project

1. Log into [Supabase Dashboard](https://supabase.com/dashboard) and click **New project**.
   - Organization: Select your organization
   - Name: `healthfreak-staging`
   - Database Password: Generate a secure password (save in your password manager)
   - Region: Select region closest to your users (e.g. `eu-west-1` or `ap-south-1`)
2. In Supabase Dashboard, go to **Project Settings** -> **Database**:
   - Connection parameters -> **Session mode** (Port 5432):
   - Copy the connection URI:
     `postgresql://postgres.<staging-project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`

---

## 2. Configure Google Auth in Staging Supabase

> **IMPORTANT**: Google Auth redirect URLs must include the mobile scheme, or login on the preview APK will fail.

1. Go to **Authentication** -> **Providers** -> **Google**:
   - Enable Google provider.
   - Enter your Google OAuth **Client ID** and **Client Secret** (from Google Cloud Console).
2. Go to **Authentication** -> **URL Configuration**:
   - **Site URL**: `https://<staging-app-name>.onrender.com`
   - **Redirect URLs** (add both):
     - `https://<staging-app-name>.onrender.com/auth/callback`
     - `healthfreak://auth/callback`

---

## 3. Bootstrap Staging Database

In Windows PowerShell:

```powershell
# 1. Create gitignored server/.env.staging
@"
STAGING_DATABASE_URL=postgresql://postgres.<staging-project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
"@ | Out-File -FilePath server/.env.staging -Encoding utf8

# 2. Run staging bootstrap in dry-run mode (verifies isolation from production)
npm --prefix server run staging:bootstrap

# 3. Apply base schema (001-004), migrations 005-009, and verification matrix
npm --prefix server run staging:bootstrap -- --apply
```

---

## 4. Deploy Render Staging Service

1. Create a new **Web Service** in Render connected to this repository and branch `coach-context-v2`.
   - Root Directory: `server`
   - Build Command: `npm install && npm run build`
   - Start Command: `npm start`
   - **Health Check Path**: `/health` *(Render will only route traffic when /health returns HTTP 200)*
2. Configure Staging Environment Variables in Render:
   - Run local validator to print required env names:
     ```powershell
     npm --prefix server run check:env
     ```
   - Set the variables in Render:
     - `NODE_ENV`: `production`
     - `PORT`: `10000`
     - `DATABASE_URL`: `postgresql://postgres.<staging-project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`
     - `SUPABASE_URL`: `https://<staging-project-ref>.supabase.co`
     - `SUPABASE_ANON_KEY`: `<staging-anon-key>`
     - `SUPABASE_SERVICE_ROLE_KEY`: `<staging-service-role-key>`
     - `COACH_HMAC_SECRET`: `<generated-32-byte-secret>`
     - `CRON_SECRET`: `<generated-32-byte-secret>`
     - `GEMINI_API_KEY`: `<gemini-api-key>`
     - `EXPO_PUBLIC_APP_VERSION`: `1.1.0`
     - **Short Call Limits for Fast Testing**:
       - `CALL_SOFT_WRAP_SECONDS`: `60`
       - `CALL_HARD_END_SECONDS`: `90`
       - `CALL_FIRST_SOFT_WRAP_SECONDS`: `60`
       - `CALL_FIRST_HARD_END_SECONDS`: `90`
       - `COACH_IDLE_PROMPT_SECONDS`: `10`
       - `CALL_CRISIS_EXTENSION_SECONDS`: `30`

---

## 5. Automated Staging Smoke Verification

Once Render reports the staging service is live:

```powershell
# Run the automated smoke suite against your live staging URL
npm --prefix server run smoke -- --base-url https://<staging-service-name>.onrender.com
```

Expected output:
```text
Smoke Test 1: Public /health status & migrations_ok ... PASS
Smoke Test 2: Unauthenticated /api/meals rejection (401) ... PASS
Smoke Test 3: Payload size limit >4MB rejection (413) ... PASS
Smoke Test 4: App version header tracking ... PASS
Smoke Test 5: Gated telemetry with admin key ... PASS
```

---

## 6. Build Staging Preview Mobile App

```powershell
# Set staging backend in app environment
$env:EXPO_PUBLIC_BACKEND_URL = "https://<staging-service-name>.onrender.com"
$env:EXPO_PUBLIC_SUPABASE_URL = "https://<staging-project-ref>.supabase.co"
$env:EXPO_PUBLIC_SUPABASE_ANON_KEY = "<staging-anon-key>"

# Build preview APK using EAS
eas build --profile preview --platform android
```

---

## 7. 15-Line Physical Device Verification Checklist

1. [ ] **Google Login**: Preview APK opens Google OAuth sheet and successfully logs in via `healthfreak://auth/callback`.
2. [ ] **Home Dashboard**: Dashboard displays greeting without crashes and shows clean state (no George/Alex mock data).
3. [ ] **AI Chat Stream**: Send message in chat; response streams smoothly with zero UI freeze.
4. [ ] **Meal Photo Scan**: Upload photo of meal (<4MB); scanner analyzes macros and saves meal to diary.
5. [ ] **Oversized Meal Rejection**: Attempt to upload a image >4MB; UI shows "image too large" error banner.
6. [ ] **Call Connection**: Tap voice call button; HTTP audio-turn session initializes without 500 error.
7. [ ] **Half-Duplex Mic Gate**: During coach voice playback, microphone recording pauses and resumes ~300ms after audio ends.
8. [ ] **Screen Tap Interruption**: Tapping screen while coach is speaking cuts audio immediately and re-engages mic.
9. [ ] **Idle Silence Prompt**: Stay silent for 10 seconds; coach speaks prompt: "Hey, are you still there?".
10. [ ] **Soft Wrap at 60s**: At 60 seconds of call duration, coach naturally introduces a wrap-up sentence.
11. [ ] **Hard Cutoff at 90s**: At 90 seconds, coach delivers goodbye; call concludes with HTTP 410 screen.
12. [ ] **Android Water Widget**: Widget on home screen displays today's intake.
13. [ ] **Widget Increment Sync**: Tapping +250ml updates widget count locally and syncs to app when opened.
14. [ ] **Shipped APK Login against Staging**: Existing v1.0.0 APK build logs in against staging backend without errors.
15. [ ] **Shipped APK Meal Upload**: Existing v1.0.0 APK uploads legacy base64 meal photo; server records meal and increments telemetry counter.

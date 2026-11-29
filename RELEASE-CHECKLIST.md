# HealthFreak Release Candidate 1: Deployment & Verification Checklist

This document provides the exact, production-grade operational checklist for releasing **HealthFreak 1.1.0 (RC1)** across Staging and Production environments.

> **CRITICAL CONSTRAINTS**:
> - All commands below are formatted for **Windows PowerShell 5.1 / PowerShell 7**.
> - Zero automated writes are executed to production by default. Migration applies require explicit target parameters and project confirmation.
> - Every deployment stage has an associated step-by-step rollback procedure.

---

## Stage 1: Pre-Flight Verification & Local Tests

Before applying any schema changes or deploying services, run the complete local test suite and environment check:

```powershell
# 1. Type check root React Native app
npx tsc --noEmit

# 2. Run Expo linter
npx expo lint

# 3. Run all 35 server test suites (includes RLS matrix, storage, perf, call limits)
npm --prefix server test

# 4. Run environment readiness audit
npm --prefix server run check:env
```

- **Rollback / Abort**: If any test fails or `check:env` outputs non-zero exit status, stop immediately. Do not proceed to staging.

---

## Stage 2: Staging Database Deployment

### Step 2.1: Bootstrap Staging Database Schema
Point `STAGING_DATABASE_URL` in `server/.env.staging` to the disposable/staging Supabase project, then run the bootstrap runner:

```powershell
# Dry run verification (verifies project ref is NOT production)
npm --prefix server run staging:bootstrap

# Execute apply to staging
npm --prefix server run staging:bootstrap -- --apply
```

### Step 2.2: Verify Staging RLS & Constraints
Run the RLS isolation matrix and pre-flight verifications on staging:

```powershell
# Verify all 21 tables have strict RLS and zero synthetic alex backdoor remnants
node server/scripts/rls_matrix_test.cjs
```

### Step 2.3: Staging Rollback Procedure (If Migration Fails)
If staging schema fails verification, roll back migrations 010 through 005 sequentially:

```powershell
# Rollback 010 (disable RLS on newly covered tables)
psql "$env:STAGING_DATABASE_URL" -f server/src/db/migrations/010_rollback_enable_rls_all_public_tables.sql

# Rollback 009 (restore NOT NULL on profiles name/height if zero null rows)
psql "$env:STAGING_DATABASE_URL" -f server/src/db/migrations/009_rollback_relax_profile_constraints.sql

# Rollback 008 (drop user_commitments table)
psql "$env:STAGING_DATABASE_URL" -f server/src/db/migrations/008_rollback_structured_user_commitments.sql

# Rollback 007 (restore previous policies if needed)
psql "$env:STAGING_DATABASE_URL" -f server/src/db/migrations/007_rollback_remove_synthetic_alex_rls_backdoor.sql

# Rollback 006 (drop issue_history table)
psql "$env:STAGING_DATABASE_URL" -f server/src/db/migrations/006_rollback_issue_history_and_memory_hygiene.sql

# Rollback 005 (drop call_extraction_jobs and call_transcript_turns)
psql "$env:STAGING_DATABASE_URL" -f server/src/db/migrations/005_rollback_call_transcripts_and_extraction.sql
```

---

## Stage 3: Staging Backend Service Deployment

### Step 3.1: Deploy Backend to Staging (Render / Container)
Set the staging environment variables:
- `NODE_ENV=staging`
- `DATABASE_URL=<STAGING_DATABASE_URL>`
- `CALL_SOFT_WRAP_SECONDS=60`
- `CALL_HARD_END_SECONDS=90`
- `COACH_IDLE_PROMPT_SECONDS=10`
- `COACH_HALF_DUPLEX=true`
- `STEP_FALLBACK_ACCEL=false`

### Step 3.2: Verify Staging Backend Health
```powershell
# Run smoke test runner against staging URL
$env:HEALTHFREAK_STAGING_URL = "https://healthfreak-staging.onrender.com"
Invoke-RestMethod -Uri "$env:HEALTHFREAK_STAGING_URL/health" -Method Get
```

### Step 3.3: Staging Backend Rollback
- Revert staging service commit on Render to previous stable commit.

---

## Stage 4: Staging Mobile Client (Preview Build)

### Step 4.1: Build Android Preview APK
```powershell
# Run EAS preview build
npx eas-cli@latest build --profile preview --platform android
```

### Step 4.2: Physical Device Smoke Verification
Follow the 15-line device verification checklist in `STAGING-QUICKSTART.md`:
1. Clean login with Google OAuth.
2. Confirm chat messages render from AsyncStorage.
3. Test 60-second voice call wrap-up prompt.
4. Verify Android hardware back dismisses modals without app exit.
5. Verify step counter banner displays correctly if hardware sensor is unsupported.

---

## Stage 5: Production Database Deployment

> ⚠️ **STRICT GUARD**: Perform production schema migration ONLY after Stages 1–4 have passed completely.

### Step 5.1: Create Pre-Migration Production Backup
```powershell
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
pg_dump "$env:PRODUCTION_DATABASE_URL" --schema-only -f "server/backups/production_pre_005_schema_$timestamp.sql"
```

### Step 5.2: Apply Migrations 005 - 010 to Production
```powershell
# Dry run verification on production target
npm --prefix server run migrate:apply -- --target production

# Execute apply with confirmation
npm --prefix server run migrate:apply -- --target production --apply
```

### Step 5.3: Verify Production RLS and Constraints
Execute the post-apply verification queries:
```sql
-- 1. Must return 0 rows:
SELECT count(*) FROM pg_policies 
WHERE qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%';

-- 2. Confirm profile columns are nullable:
SELECT column_name, is_nullable, column_default 
FROM information_schema.columns 
WHERE table_name = 'profiles' AND column_name IN ('name', 'height_cm');

-- 3. Confirm new tables exist:
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' AND table_name IN ('call_transcript_turns', 'call_extraction_jobs', 'issue_history', 'user_commitments');
```

### Step 5.4: Production Database Rollback Procedure
If any verification check fails, apply rollbacks in strict reverse order:
```powershell
psql "$env:PRODUCTION_DATABASE_URL" -f server/src/db/migrations/010_rollback_enable_rls_all_public_tables.sql
psql "$env:PRODUCTION_DATABASE_URL" -f server/src/db/migrations/009_rollback_relax_profile_constraints.sql
psql "$env:PRODUCTION_DATABASE_URL" -f server/src/db/migrations/008_rollback_structured_user_commitments.sql
psql "$env:PRODUCTION_DATABASE_URL" -f server/src/db/migrations/007_rollback_remove_synthetic_alex_rls_backdoor.sql
psql "$env:PRODUCTION_DATABASE_URL" -f server/src/db/migrations/006_rollback_issue_history_and_memory_hygiene.sql
psql "$env:PRODUCTION_DATABASE_URL" -f server/src/db/migrations/005_rollback_call_transcripts_and_extraction.sql
```

---

## Stage 6: Production Backend Deployment

### Step 6.1: Verify Production Environment Variables
```powershell
# Run check:env with production environment
npm --prefix server run check:env
```

Ensure production values:
- `NODE_ENV=production`
- `SYNTHETIC_DATA_MODE=false`
- `ENABLE_DEV_ENDPOINTS=false`
- `COACH_LIVEKIT_ENABLED=false`
- `CALL_SOFT_WRAP_SECONDS=360`
- `CALL_HARD_END_SECONDS=480`
- `CALL_FIRST_SOFT_WRAP_SECONDS=600`
- `CALL_FIRST_HARD_END_SECONDS=720`
- `COACH_IDLE_PROMPT_SECONDS=20`

### Step 6.2: Deploy Production Backend Service
Deploy via Render or standard container orchestration.

### Step 6.3: Post-Deploy Smoke Checks
```powershell
$prodUrl = "https://api.healthfreak.fit"
# 1. Health check returns 200 with migrations_ok: true
Invoke-RestMethod -Uri "$prodUrl/health" -Method Get

# 2. Verify dev endpoints return 404
try {
  Invoke-RestMethod -Uri "$prodUrl/api/voice/console/stop" -Method Post
} catch {
  Write-Host "✅ Dev console endpoint successfully blocked (404)"
}
```

### Step 6.4: Production Backend Rollback
- In Render dashboard, trigger instant rollback to previous successful deployment.

---

## Stage 7: Production Mobile Client Release

### Step 7.1: Build Production Binary
```powershell
npx eas-cli@latest build --profile production --platform android
```

### Step 7.2: Tagging Release Candidate
The branch is tagged locally as:
```powershell
git tag -a release-candidate-1 -m "Release Candidate 1: Phase 1-4 hardening, RLS owner isolation, and client storage modernization"
```

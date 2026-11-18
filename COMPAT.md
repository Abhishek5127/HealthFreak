# HealthFreak Monorepo Compatibility & Breaking Changes Guide (COMPAT.md)

This document tracks breaking changes, deprecated/removed endpoints, database schema shifts, and client-server version compatibility requirements introduced across **Phase 1 (Security)** and **Phase 2 (Calls & Data Correctness)** on branch `coach-context-v2`.

---

## 1. Removed & Altered Endpoints

### 1.1 OAuth Session Relay (`/api/auth/latest-session`)
- **Status**: **REMOVED**
- **Impact**: The global in-memory session relay (`latestOAuthPayload`) has been completely removed to prevent cross-user account takeover and token leaks.
- **Replacement**: Single-use nonce exchange:
  - Mobile client sends random 128-bit `state` parameter during OAuth kickoff.
  - Server stores auth token payload keyed by `SHA-256(nonce)` with 120-second TTL.
  - Mobile client retrieves payload via `POST /api/auth/exchange-session` with `{ nonce }` in request body.
  - Payload is immediately deleted upon first read.
- **Client Compatibility**: Client builds prior to commit `611da3f` that poll `GET /api/auth/latest-session` will receive `404 Not Found`.

### 1.2 Dev Voice Console Endpoints (`/api/voice/console/*`)
- **Status**: **STRICTLY GATED IN PRODUCTION**
- **Affected Endpoints**:
  - `POST /api/voice/console/start`
  - `POST /api/voice/console/stop`
  - `GET /api/voice/console/events`
- **Behavior**: In production (`NODE_ENV=production`) or whenever `ENABLE_DEV_ENDPOINTS !== 'true'`, all console endpoints return `404 Not Found`.
- **Client Compatibility**: Production client release builds must not trigger debug console hooks.

---

## 2. Client-Side AI & Fallback Changes

### 2.1 Complete Removal of Client-Side Gemini Fallback (`askGeminiDirect`)
- **Status**: **DELETED**
- **Impact**: Mobile client (`src/services/aiChatService.ts`) no longer bundles Google Generative AI SDK or direct client API key calling logic.
- **Behavior**: If the backend is unreachable or returns an error, the client presents an informative error banner with a retry action. The client never attempts direct outbound LLM calls from user devices.
- **Security Benefit**: Prevents API key leakage and circumvention of backend guardrails, prompt filtering, and context packaging.

---

## 3. Voice Call Pipeline & Duration Limits

### 3.1 HTTP Audio-Turn Enforcement (`/api/voice/audio-turn`)
- **Status**: **ACTIVE** (Option B architecture selected)
- **Duration Limits**:
  - **Returning Users**: Soft wrap at 360 seconds (6 minutes); hard termination at 480 seconds (8 minutes).
  - **First-Ever Completed Call**: Soft wrap at 600 seconds (10 minutes); hard termination at 720 seconds (12 minutes).
  - **Crisis Exemption**: When crisis flag is active, limits are extended by +300 seconds (+5 minutes).
- **Turn Response Flags**:
  - `wrap_up: true`: Prompt instructs Coach Mack to initiate conversational closing.
  - `end: true`: Final LLM turn; server terminates session and sets call state to `completed`.
- **Subsequent Turns**: Any turn requested after `end: true` receives `HTTP 410 Gone`. Older clients must handle `wrap_up` and `end` gracefully.

### 3.2 Half-Duplex Audio & Idle Prompts
- **Half-Duplex**: Client mic is muted while Coach Mack is speaking, resuming ~300ms after audio playback ends. Interruptions are tap-based.
- **Idle Silence Prompt**: If 20 seconds of silence elapse after coach speech, coach delivers one gentle prompt; a second 20 seconds of silence triggers call end.

### 3.3 LiveKit Dispatch Suppression
- **Status**: Suppressed by default (`COACH_LIVEKIT_ENABLED=false`).
- Token minting and agent dispatch return empty tokens and bypass WebRTC room generation unless explicitly enabled with valid LiveKit credentials.

---

## 4. UI State, Plans & Mock Data

### 4.1 Zero Mock Data Fallback (`AppContext.tsx`, `DashboardScreen.tsx`)
- **Status**: **REMOVED**
- **Impact**: Hardcoded mock workout data (`mockDailyActivities`, `mockFeaturedWorkout`) has been removed from production paths.
- **Behavior**:
  - Initial state is empty (`activities: []`, `featuredWorkout: null`, `metrics: []`) with `status: 'loading'`.
  - Backend integration exclusively reads from `/api/plans/active`.
  - Users without an active plan receive a clean empty state with a "Create Plan with Coach Mack" CTA.

### 4.2 Optimized Polling Scheduler
- **Status**: **OPTIMIZED**
- **Impact**: Indefinite 2.5s polling loop has been removed.
- **Behavior**:
  - Zero polling in background.
  - Windowed foreground polling: 30s slow poll in `[-10m, -2m]` window before scheduled call; 10s short poll in `[-2m, +3m]` window around call.
  - Transition check immediately upon app returning to foreground.

---

## 5. Database Schema & Profile Defaults

### 5.1 Migration Files & Exact Filenames
- `server/src/db/migrations/005_call_transcripts_and_extraction.sql` (Purely additive: creates `call_transcript_turns`, `call_extraction_jobs`, adds `calls.summary`, `calls.key_takeaways`)
- `server/src/db/migrations/006_issue_history_and_memory_hygiene.sql` (Purely additive: creates `issue_history`, adds `scheduled_followups.issue_id`, `health_conditions.source_issue_id`, `exercise_plans.constraint_issue_ids`, `exercise_plans.is_stale`)
- `server/src/db/migrations/007_remove_synthetic_alex_rls_backdoor.sql` (Policy cleanup: drops all RLS policies referencing `usr_synthetic_alex` and restores strict owner isolation)
- `server/src/db/migrations/008_structured_user_commitments.sql` (Purely additive: creates `user_commitments` table and idempotent backfill)
- `server/src/db/migrations/009_relax_profile_constraints.sql` (Constraint relaxation: drops `NOT NULL` on `profiles.name` and drops hardcoded `DEFAULT 170.0` on `profiles.height_cm`)

### 5.2 Rollout Execution Order (Strict Requirement)
1. **First**: Apply Database Migrations (005 through 009) to ensure schema and constraints support null values and new tables.
2. **Second**: Deploy Backend Service (reads/writes with null safety, validates `/health` `migrations_ok`).
3. **Third**: Release Mobile App Build (renders empty states and null-safe profiles).

---

## 6. Client & Server Version Compatibility Matrix

| Client Version | Backend Compatibility | Notes |
|:---|:---|:---|
| `< 1.1.0` | **Incompatible** | Fails on OAuth login (`/api/auth/latest-session` removed); expects continuous audio without `wrap_up`/`end` handling. |
| `>= 1.1.0` | **Compatible** | Supports nonce OAuth exchange, HTTP audio-turn limits, half-duplex audio, and `/api/plans/active`. |

---

## 7. Deploy Readiness Checklist & Migration Commands

Before deploying backend updates to production:
1. Run environment validation:
   ```bash
   npm --prefix server run check:env
   ```
2. Verify required environment variables:
   - `COACH_HMAC_SECRET`: Minimum 32 characters, non-default.
   - `SYNTHETIC_DATA_MODE`: Unset or `false`.
   - `ENABLE_DEV_ENDPOINTS`: Unset or `false`.
   - `DATABASE_URL`: Valid PostgreSQL direct connection.
   - `GEMINI_API_KEY`: Configured.
   - `COACH_LIVEKIT_ENABLED`: `false` (unless deploying WebRTC stack).

### 7.1 Transactional Apply Commands
Apply sequentially via direct session port 5432 (stops at first error, one transaction per file):
```bash
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/005_call_transcripts_and_extraction.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/006_issue_history_and_memory_hygiene.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/007_remove_synthetic_alex_rls_backdoor.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/008_structured_user_commitments.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/009_relax_profile_constraints.sql
```

### 7.2 Rollback Commands
```bash
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/rollbacks/009_rollback_relax_profile_constraints.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/rollbacks/008_rollback_structured_user_commitments.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/rollbacks/007_rollback_remove_synthetic_alex_rls_backdoor.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/rollbacks/006_rollback_issue_history.sql
psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f server/src/db/migrations/rollbacks/005_rollback_call_transcripts.sql
```

### 7.3 Post-Apply Facts-Based Verification Queries
Run directly on PostgreSQL:
```sql
-- 1. Verify 4 new tables exist (Expected count: 4)
SELECT count(*) AS new_tables_count
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('call_transcript_turns', 'call_extraction_jobs', 'issue_history', 'user_commitments');

-- 2. Verify all new columns exist on existing tables (Expected rows: 6)
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('calls', 'summary'),
    ('calls', 'key_takeaways'),
    ('scheduled_followups', 'issue_id'),
    ('health_conditions', 'source_issue_id'),
    ('exercise_plans', 'constraint_issue_ids'),
    ('exercise_plans', 'is_stale')
  );

-- 3. Verify zero backdoor policies mentioning usr_synthetic_alex (Expected count: 0)
SELECT count(*) AS backdoor_policy_count
FROM pg_policies
WHERE qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%';

-- 4. Verify profiles column constraint relaxation (Expected: name is_nullable='YES', height_cm default IS NULL)
SELECT column_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'profiles'
  AND column_name IN ('name', 'height_cm');

-- 5. Verify backend health endpoint reports migrations_ok: true
-- curl -s https://<backend-domain>/health | grep '"migrations_ok":true'
```

---

## 8. Health Gating & Render Zero-Downtime Deployment (Rule X4)

### 8.1 /health Endpoint Gating
- **HTTP 200**: Returned when `migrations_ok = true` AND all production secret checks pass.
- **HTTP 503 Service Unavailable**: Returned if any database migration (005-009) is missing or unapplied, or if required production secrets fail validation.
- **Public vs Internal Payload**:
  - **Public (no auth)**: Minimal response `{ status: "healthy" | "unhealthy", version: "1.1.0", migrations_ok: boolean }`.
  - **Internal Admin (`x-internal-admin-key: <COACH_HMAC_SECRET>`)**: Full diagnostics including missing tables, client version telemetry, legacy meal usage, and secret validation details.

### 8.2 Render Zero-Downtime Configuration
Configure the Render Web Service settings as follows:
- **Health Check Path**: `/health`
- **Behavior**: Render executes a health check against the newly deployed container prior to shifting live traffic. If the new deploy starts against a database where migrations are unapplied, `/health` returns `503`, causing Render to fail the deploy immediately and **keep the existing healthy backend container serving user traffic without downtime**.

---

## 9. Voice Call Limits & Staging Fast Testing Configurations (Rule X6)

The duration limits for Coach Mack voice calls and conversational silence timeouts are fully environment-configurable:

| Environment Variable | Description | Production Default | Staging Fast-Test Value |
|:---|:---|:---:|:---:|
| `CALL_SOFT_WRAP_SECONDS` | Seconds before coach begins closing conversation (returning users) | `360` (6m) | `60` (1m) |
| `CALL_HARD_END_SECONDS` | Hard cutoff and session completion (returning users) | `480` (8m) | `90` (1.5m) |
| `CALL_FIRST_SOFT_WRAP_SECONDS` | Soft wrap for user's first-ever completed call | `600` (10m) | `60` (1m) |
| `CALL_FIRST_HARD_END_SECONDS` | Hard cutoff for user's first-ever completed call | `720` (12m) | `90` (1.5m) |
| `COACH_IDLE_PROMPT_SECONDS` | Seconds of silence before coach prompts user | `20` | `10` |
| `CALL_CRISIS_EXTENSION_SECONDS` | Additional seconds granted during crisis mode | `300` (+5m) | `30` (+30s) |

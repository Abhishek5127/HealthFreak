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

### 5.1 Profile Data Integrity (Migrations 001-008)
- **Constraint Relaxations (Migration 005)**:
  - `profiles.name`: `NOT NULL` constraint dropped. Missing names remain `NULL` (never fabricated as "HealthFreak Member").
  - `profiles.height_cm`: Default `170.0` dropped. Missing height remains `NULL`.
- **Context Pack Rules**:
  - Missing height, weight, or gender renders as `"unknown"`.
  - Daily calorie targets and BMR are never calculated from fabricated defaults; requires verified biometric data.
- **RLS Clean-up (Migration 007)**:
  - Removes 16 legacy RLS policies referencing synthetic user fixtures (`usr_synthetic_alex`).

---

## 6. Client & Server Version Compatibility Matrix

| Client Version | Backend Compatibility | Notes |
|:---|:---|:---|
| `< 1.1.0` | **Incompatible** | Fails on OAuth login (`/api/auth/latest-session` removed); expects continuous audio without `wrap_up`/`end` handling. |
| `>= 1.1.0` | **Compatible** | Supports nonce OAuth exchange, HTTP audio-turn limits, half-duplex audio, and `/api/plans/active`. |

---

## 7. Deploy Readiness Checklist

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
3. Database Migrations (Pre-flighted): Apply migrations 005-008 using transactional single-file mode (`psql -v ON_ERROR_STOP=1 -1 -f <file>`).

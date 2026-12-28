-- Migration 025: Google Play subscriptions, usage limits, call duration ledger, RTDN events & platform alerts
-- IMPORTANT: Review first; do NOT auto-apply to live Supabase without explicit approval.

-- 1. Subscriptions table (Google Play Subscriptions v2 source of truth)
CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'google_play',
  product_id TEXT NOT NULL,
  base_plan_id TEXT,
  offer_id TEXT,
  plan_tier TEXT NOT NULL CHECK (plan_tier IN ('starter', 'plus', 'pro')),
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('starter_3d', 'monthly', 'yearly')),
  status TEXT NOT NULL CHECK (
    status IN ('active', 'canceled', 'in_grace_period', 'on_hold', 'paused', 'expired', 'revoked', 'superseded')
  ),
  is_starter_intro BOOLEAN NOT NULL DEFAULT FALSE,
  auto_renewing BOOLEAN NOT NULL DEFAULT TRUE,
  purchase_token TEXT NOT NULL UNIQUE,
  linked_purchase_token TEXT,
  latest_order_id TEXT,
  acknowledgement_state TEXT NOT NULL DEFAULT 'pending' CHECK (acknowledgement_state IN ('pending', 'acknowledged')),
  start_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_end TIMESTAMPTZ NOT NULL,
  billing_anchor_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  monthly_reset_at TIMESTAMPTZ,
  canceled_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  raw_play_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_updated
  ON public.user_subscriptions (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_status_expiry
  ON public.user_subscriptions (status, current_period_end);

-- 2. Authoritative per-user usage balance & quotas (row-locked for atomic concurrent checks)
CREATE TABLE IF NOT EXISTS public.user_usage_balances (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  effective_tier TEXT NOT NULL DEFAULT 'free' CHECK (effective_tier IN ('free', 'starter', 'plus', 'pro')),
  billing_cycle TEXT NOT NULL DEFAULT 'none' CHECK (billing_cycle IN ('none', 'starter_3d', 'monthly', 'yearly')),
  active_subscription_id TEXT REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  has_used_starter BOOLEAN NOT NULL DEFAULT FALSE,
  has_ever_subscribed BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_call_seconds_used INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_call_seconds_used >= 0),
  daily_date_ist TEXT NOT NULL,
  daily_food_scans_used INTEGER NOT NULL DEFAULT 0 CHECK (daily_food_scans_used >= 0),
  daily_coach_chats_used INTEGER NOT NULL DEFAULT 0 CHECK (daily_coach_chats_used >= 0),
  daily_call_seconds_used INTEGER NOT NULL DEFAULT 0 CHECK (daily_call_seconds_used >= 0),
  monthly_call_seconds_remaining INTEGER NOT NULL DEFAULT 0 CHECK (monthly_call_seconds_remaining >= 0),
  monthly_reset_at TIMESTAMPTZ,
  topup_call_seconds_remaining INTEGER NOT NULL DEFAULT 0 CHECK (topup_call_seconds_remaining >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Idempotent 1-row-per-call billing ledger (prevents double-charging dropped/reconciled calls)
CREATE TABLE IF NOT EXISTS public.call_usage_charges (
  call_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_onboarding BOOLEAN NOT NULL DEFAULT FALSE,
  plan_tier_at_start TEXT NOT NULL DEFAULT 'free',
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  onboarding_seconds_deducted INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_seconds_deducted >= 0),
  daily_seconds_deducted INTEGER NOT NULL DEFAULT 0 CHECK (daily_seconds_deducted >= 0),
  monthly_seconds_deducted INTEGER NOT NULL DEFAULT 0 CHECK (monthly_seconds_deducted >= 0),
  topup_seconds_deducted INTEGER NOT NULL DEFAULT 0 CHECK (topup_seconds_deducted >= 0),
  usage_date_ist TEXT NOT NULL,
  month_key_ist TEXT NOT NULL,
  end_reason TEXT NOT NULL DEFAULT 'completed',
  finalized_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_usage_charges_user_date
  ON public.call_usage_charges (user_id, usage_date_ist DESC);

-- 4. Play Billing / RTDN / Top-up idempotency & audit log (backend-only access)
CREATE TABLE IF NOT EXISTS public.play_billing_events (
  event_key TEXT PRIMARY KEY,
  user_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  notification_type INTEGER,
  product_id TEXT,
  purchase_token TEXT,
  order_id TEXT,
  topup_seconds_granted INTEGER NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_play_billing_events_token
  ON public.play_billing_events (purchase_token);

CREATE INDEX IF NOT EXISTS idx_play_billing_events_order
  ON public.play_billing_events (order_id);

-- 5. Daily per-user telemetry (call minutes, scans, chats logged per user per IST day)
CREATE TABLE IF NOT EXISTS public.daily_usage_metrics (
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  usage_date_ist DATE NOT NULL,
  call_seconds INTEGER NOT NULL DEFAULT 0 CHECK (call_seconds >= 0),
  call_minutes NUMERIC(8,2) NOT NULL DEFAULT 0,
  food_scans INTEGER NOT NULL DEFAULT 0 CHECK (food_scans >= 0),
  coach_chats INTEGER NOT NULL DEFAULT 0 CHECK (coach_chats >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, usage_date_ist)
);

CREATE INDEX IF NOT EXISTS idx_daily_usage_metrics_date
  ON public.daily_usage_metrics (usage_date_ist DESC);

-- 6. Monthly platform-wide telemetry & 2,000-minute LiveKit quota alert ledger (backend-only)
CREATE TABLE IF NOT EXISTS public.monthly_platform_usage (
  month_key_ist TEXT PRIMARY KEY,
  total_call_seconds INTEGER NOT NULL DEFAULT 0 CHECK (total_call_seconds >= 0),
  total_food_scans INTEGER NOT NULL DEFAULT 0 CHECK (total_food_scans >= 0),
  total_coach_chats INTEGER NOT NULL DEFAULT 0 CHECK (total_coach_chats >= 0),
  alert_2000m_sent_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.system_alerts (
  id TEXT PRIMARY KEY,
  alert_type TEXT NOT NULL,
  month_key_ist TEXT,
  severity TEXT NOT NULL DEFAULT 'warning',
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- STRICT ROW-LEVEL SECURITY: Users can READ only their own rows; SERVER-ONLY WRITES
-- ==============================================================================

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_usage_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_usage_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_usage_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.play_billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_platform_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_alerts ENABLE ROW LEVEL SECURITY;

-- Read-only policies for authenticated users on their own rows ONLY (no INSERT/UPDATE/DELETE policies)
DROP POLICY IF EXISTS user_read_own_subscriptions ON public.user_subscriptions;
CREATE POLICY user_read_own_subscriptions ON public.user_subscriptions
  FOR SELECT USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS user_read_own_usage_balances ON public.user_usage_balances;
CREATE POLICY user_read_own_usage_balances ON public.user_usage_balances
  FOR SELECT USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS user_read_own_call_charges ON public.call_usage_charges;
CREATE POLICY user_read_own_call_charges ON public.call_usage_charges
  FOR SELECT USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS user_read_own_daily_usage ON public.daily_usage_metrics;
CREATE POLICY user_read_own_daily_usage ON public.daily_usage_metrics
  FOR SELECT USING (auth.uid()::text = user_id);

-- Zero client policies on backend-only tables -> strict default deny for anon/authenticated
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.user_subscriptions FROM anon;
    REVOKE ALL ON public.user_usage_balances FROM anon;
    REVOKE ALL ON public.call_usage_charges FROM anon;
    REVOKE ALL ON public.daily_usage_metrics FROM anon;
    REVOKE ALL ON public.play_billing_events FROM anon;
    REVOKE ALL ON public.monthly_platform_usage FROM anon;
    REVOKE ALL ON public.system_alerts FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE INSERT, UPDATE, DELETE ON public.user_subscriptions FROM authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.user_usage_balances FROM authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.call_usage_charges FROM authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.daily_usage_metrics FROM authenticated;
    GRANT SELECT ON public.user_subscriptions TO authenticated;
    GRANT SELECT ON public.user_usage_balances TO authenticated;
    GRANT SELECT ON public.call_usage_charges TO authenticated;
    GRANT SELECT ON public.daily_usage_metrics TO authenticated;

    REVOKE ALL ON public.play_billing_events FROM authenticated;
    REVOKE ALL ON public.monthly_platform_usage FROM authenticated;
    REVOKE ALL ON public.system_alerts FROM authenticated;
  END IF;
END $$;

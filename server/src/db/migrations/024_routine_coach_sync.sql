-- Migration 024: Coach Mack routine sync tables (per-date meal/workout plans, weight logs, caffeine logs, card states)

CREATE TABLE IF NOT EXISTS public.weight_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  local_date DATE NOT NULL,
  weight_kg NUMERIC(5,2) NOT NULL CHECK (weight_kg > 20 AND weight_kg < 350),
  source TEXT NOT NULL DEFAULT 'user',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, local_date)
);

CREATE INDEX IF NOT EXISTS idx_weight_logs_user_date
  ON public.weight_logs (user_id, local_date DESC);

CREATE TABLE IF NOT EXISTS public.caffeine_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  local_date DATE NOT NULL,
  label TEXT NOT NULL DEFAULT 'Coffee',
  mg INTEGER NOT NULL DEFAULT 120,
  calories INTEGER NOT NULL DEFAULT 60,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_caffeine_logs_user_date
  ON public.caffeine_logs (user_id, local_date DESC);

CREATE TABLE IF NOT EXISTS public.user_daily_routine_plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  local_date DATE NOT NULL,
  meal_slots JSONB NOT NULL DEFAULT '{}'::jsonb,
  recommended_meals JSONB NOT NULL DEFAULT '[]'::jsonb,
  workout_override JSONB,
  source TEXT NOT NULL DEFAULT 'coach',
  generation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, local_date)
);

CREATE INDEX IF NOT EXISTS idx_user_daily_routine_plans_user_date
  ON public.user_daily_routine_plans (user_id, local_date DESC);

CREATE TABLE IF NOT EXISTS public.user_routine_card_states (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  layout_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  pcos_cycle_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  microbiome_swaps JSONB NOT NULL DEFAULT '{}'::jsonb,
  daily_cards_by_date JSONB NOT NULL DEFAULT '{}'::jsonb,
  calorie_bank_adj JSONB NOT NULL DEFAULT '{}'::jsonb,
  water_reminder_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  spf_timer_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.weight_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caffeine_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_daily_routine_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_routine_card_states ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_isolation_weight_logs ON public.weight_logs;
CREATE POLICY user_isolation_weight_logs ON public.weight_logs
  FOR ALL USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS user_isolation_caffeine_logs ON public.caffeine_logs;
CREATE POLICY user_isolation_caffeine_logs ON public.caffeine_logs
  FOR ALL USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS user_isolation_daily_routine_plans ON public.user_daily_routine_plans;
CREATE POLICY user_isolation_daily_routine_plans ON public.user_daily_routine_plans
  FOR ALL USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS user_isolation_routine_card_states ON public.user_routine_card_states;
CREATE POLICY user_isolation_routine_card_states ON public.user_routine_card_states
  FOR ALL USING (auth.uid()::text = user_id);

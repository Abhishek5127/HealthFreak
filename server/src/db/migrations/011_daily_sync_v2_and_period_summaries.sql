-- ==============================================================================
-- HEALTHFREAK: DAILY SYNC V2, ATTRIBUTE CAPTURE & PERIOD SUMMARIES
-- Migration 011: Schema for Profile Attributes, Snapshot Metrics & Period Aggregations
-- ==============================================================================

-- 1. EXTEND PROFILES WITH ONBOARDING & BODY METRICS ATTRIBUTES
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS weight_kg NUMERIC;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS target_weight_kg NUMERIC;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS diet_type TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS activity_level TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS water_goal_ml INTEGER DEFAULT 2500;

-- Remove remaining default 170.0 on height_cm so missing values stay NULL
ALTER TABLE profiles ALTER COLUMN height_cm DROP DEFAULT;

-- 2. EXTEND DAILY HEALTH SNAPSHOTS WITH WEIGHT, ACTIVE MINUTES & MOOD
ALTER TABLE daily_health_snapshots ADD COLUMN IF NOT EXISTS weight_kg NUMERIC;
ALTER TABLE daily_health_snapshots ADD COLUMN IF NOT EXISTS active_minutes INTEGER DEFAULT 0;
ALTER TABLE daily_health_snapshots ADD COLUMN IF NOT EXISTS mood TEXT;

-- 3. CREATE HEALTH PERIOD SUMMARIES (WEEKLY AND MONTHLY AGGREGATIONS)
CREATE TABLE IF NOT EXISTS health_period_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  period_type TEXT NOT NULL CHECK (period_type IN ('week', 'month')),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  days_in_period INTEGER NOT NULL,
  days_with_data INTEGER NOT NULL DEFAULT 0,
  steps_total INTEGER NOT NULL DEFAULT 0,
  steps_avg_per_active_day INTEGER NOT NULL DEFAULT 0,
  step_goal_days_hit INTEGER NOT NULL DEFAULT 0,
  best_day_date DATE,
  best_day_steps INTEGER NOT NULL DEFAULT 0,
  water_total_ml INTEGER NOT NULL DEFAULT 0,
  water_avg_ml INTEGER NOT NULL DEFAULT 0,
  water_goal_days_hit INTEGER NOT NULL DEFAULT 0,
  calories_total NUMERIC NOT NULL DEFAULT 0,
  calories_avg NUMERIC NOT NULL DEFAULT 0,
  protein_total NUMERIC NOT NULL DEFAULT 0,
  protein_avg NUMERIC NOT NULL DEFAULT 0,
  carbs_total NUMERIC NOT NULL DEFAULT 0,
  fat_total NUMERIC NOT NULL DEFAULT 0,
  fiber_total NUMERIC NOT NULL DEFAULT 0,
  workouts_count INTEGER NOT NULL DEFAULT 0,
  active_minutes_total INTEGER NOT NULL DEFAULT 0,
  weight_start_kg NUMERIC,
  weight_end_kg NUMERIC,
  weight_min_kg NUMERIC,
  weight_max_kg NUMERIC,
  weight_change_kg NUMERIC,
  mood_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  finalized_at TIMESTAMPTZ,
  source_row_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, period_type, period_start)
);

CREATE INDEX IF NOT EXISTS idx_period_summaries_user_type_start 
  ON health_period_summaries(user_id, period_type, period_start DESC);

CREATE INDEX IF NOT EXISTS idx_water_intake_logs_user_date
  ON water_intake_logs(user_id, local_date);

-- 4. ROW LEVEL SECURITY ON NEW TABLE
ALTER TABLE health_period_summaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_isolation_health_period_summaries ON health_period_summaries;
CREATE POLICY user_isolation_health_period_summaries ON health_period_summaries
  FOR ALL
  USING (auth.uid()::text = user_id);

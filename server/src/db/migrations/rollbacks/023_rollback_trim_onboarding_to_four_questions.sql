-- Rollback 023: Restore the 17 dropped health_profiles columns (nullable/defaulted for safe rollback).

ALTER TABLE public.health_profiles
  ADD COLUMN IF NOT EXISTS injuries JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS exercise_risk JSONB DEFAULT '{"doctor_restricted":false,"symptoms":[],"note":""}'::jsonb,
  ADD COLUMN IF NOT EXISTS recent_surgery JSONB DEFAULT '{"has":false}'::jsonb,
  ADD COLUMN IF NOT EXISTS food_exclusions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS food_source JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS meal_timings JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS caffeine_cups_per_day NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sugar_intake TEXT DEFAULT 'low',
  ADD COLUMN IF NOT EXISTS food_budget JSONB DEFAULT '{"no_limit":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS workout_days_per_week INTEGER DEFAULT 3,
  ADD COLUMN IF NOT EXISTS equipment JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS space TEXT DEFAULT 'small',
  ADD COLUMN IF NOT EXISTS workout_preference JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS workout_time JSONB DEFAULT '{"slot":"flexible"}'::jsonb,
  ADD COLUMN IF NOT EXISTS sleep JSONB DEFAULT '{"bed_time":"23:00","wake_time":"07:00","hours":8,"quality":"good"}'::jsonb,
  ADD COLUMN IF NOT EXISTS occupation_activity JSONB DEFAULT '{"category":"mixed"}'::jsonb,
  ADD COLUMN IF NOT EXISTS substance_use JSONB DEFAULT '{"smoking":"none","alcohol":"none","tobacco":"none"}'::jsonb;

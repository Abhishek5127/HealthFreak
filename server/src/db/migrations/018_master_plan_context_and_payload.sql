-- Migration 018: Master Personalized Nutrition & Fitness Generation Context + Rich Plan Payload

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country TEXT,
  ADD COLUMN IF NOT EXISTS state_region TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS weight_pace TEXT,
  ADD COLUMN IF NOT EXISTS custom_goal TEXT,
  ADD COLUMN IF NOT EXISTS skin_type TEXT,
  ADD COLUMN IF NOT EXISTS skin_concerns JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sunscreen_habit TEXT,
  ADD COLUMN IF NOT EXISTS hair_concerns JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS hormonal_focus JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS baseline_water_liters NUMERIC(4,2),
  ADD COLUMN IF NOT EXISTS baseline_sleep_hours NUMERIC(4,2);

ALTER TABLE public.health_plans
  ADD COLUMN IF NOT EXISTS plan_details JSONB DEFAULT '{}'::jsonb;

ALTER TABLE public.plan_versions
  ADD COLUMN IF NOT EXISTS plan_details JSONB DEFAULT '{}'::jsonb;

-- ==============================================================================
-- HEALTHFREAK: WORKOUT ACTIVITIES & GYM/HOME ONBOARDING PREFERENCES
-- Migration 015:
--   1. Deactivate needs_review = TRUE rows in exercises (skip flagged items)
--   2. Add workout_location & workout_equipment columns to profiles
--   3. Create workout_activities table for interactive step-by-step Coach workouts
-- Additive and reversible. See rollbacks/015_rollback_workout_activities_and_gym_flag.sql
-- ==============================================================================

-- 1. Skip flagged needs_review exercises from active recommendations/search
UPDATE public.exercises
SET is_active = FALSE, updated_at = NOW()
WHERE needs_review = TRUE AND is_active = TRUE;

-- 2. Add gym vs home preference and equipment to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS workout_location TEXT CHECK (workout_location IN ('home', 'gym', 'both'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS workout_equipment TEXT[] NOT NULL DEFAULT '{}';

-- 3. Persistent interactive Workout Activities created by AI Coach / Plan Engine
CREATE TABLE IF NOT EXISTS public.workout_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL CHECK (location IN ('home', 'gym', 'both')),
  goal TEXT NOT NULL DEFAULT 'metabolic_fitness',
  total_duration_min INTEGER NOT NULL DEFAULT 25,
  estimated_calories INTEGER NOT NULL DEFAULT 180,
  safety_summary TEXT NOT NULL DEFAULT '',
  safety_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
  excluded_conditions TEXT[] NOT NULL DEFAULT '{}',
  exercises JSONB NOT NULL DEFAULT '[]'::jsonb,
  source TEXT NOT NULL DEFAULT 'ai_coach' CHECK (source IN ('ai_coach', 'plan_engine', 'voice_coach', 'manual')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'archived')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workout_activities_user_created
  ON public.workout_activities (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workout_activities_user_status
  ON public.workout_activities (user_id, status);

-- 4. Row Level Security on workout_activities
ALTER TABLE public.workout_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "workout_activities_owner_select" ON public.workout_activities;
CREATE POLICY "workout_activities_owner_select"
  ON public.workout_activities
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "workout_activities_owner_update" ON public.workout_activities;
CREATE POLICY "workout_activities_owner_update"
  ON public.workout_activities
  FOR UPDATE
  TO authenticated
  USING (auth.uid()::text = user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.workout_activities FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, UPDATE ON TABLE public.workout_activities TO authenticated;
  END IF;
END $$;

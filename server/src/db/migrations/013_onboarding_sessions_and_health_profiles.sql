-- ==============================================================================
-- HEALTHFREAK: COACH MACK RESUMABLE ONBOARDING CALL
-- Migration 013: onboarding_sessions (draft) & health_profiles (committed)
-- Additive and reversible. See rollbacks/013_rollback_onboarding_sessions_and_health_profiles.sql
-- ==============================================================================

-- 1. TEMPORARY RESUMABLE DRAFT TABLE (one row per user while in onboarding)
CREATE TABLE IF NOT EXISTS public.onboarding_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed')),
  question_set_version INTEGER NOT NULL DEFAULT 1,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  current_question_id TEXT,
  context_summary TEXT NOT NULL DEFAULT '',
  recent_turns JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_call_id TEXT,
  lock_expires_at TIMESTAMPTZ,
  row_version INTEGER NOT NULL DEFAULT 1,
  processed_turn_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_onboarding_sessions_active_call
  ON public.onboarding_sessions (active_call_id)
  WHERE active_call_id IS NOT NULL;

-- 2. COMMITTED FINAL HEALTH PROFILE TABLE (written once after all 19 answers pass Layer 3)
CREATE TABLE IF NOT EXISTS public.health_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_detail TEXT NOT NULL,
  target_timeline JSONB NOT NULL,
  medical_conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  injuries JSONB NOT NULL DEFAULT '[]'::jsonb,
  exercise_risk JSONB NOT NULL,
  recent_surgery JSONB NOT NULL,
  allergies JSONB NOT NULL DEFAULT '[]'::jsonb,
  intolerances JSONB NOT NULL DEFAULT '[]'::jsonb,
  food_exclusions JSONB NOT NULL DEFAULT '[]'::jsonb,
  food_source JSONB NOT NULL DEFAULT '[]'::jsonb,
  meal_timings JSONB NOT NULL DEFAULT '[]'::jsonb,
  caffeine_cups_per_day NUMERIC NOT NULL,
  sugar_intake TEXT NOT NULL CHECK (sugar_intake IN ('none', 'low', 'moderate', 'high')),
  food_budget JSONB NOT NULL,
  workout_days_per_week INTEGER NOT NULL CHECK (workout_days_per_week BETWEEN 1 AND 7),
  equipment JSONB NOT NULL DEFAULT '[]'::jsonb,
  space TEXT NOT NULL CHECK (space IN ('small', 'medium', 'large')),
  workout_preference JSONB NOT NULL DEFAULT '[]'::jsonb,
  workout_time JSONB NOT NULL,
  sleep JSONB NOT NULL,
  occupation_activity JSONB NOT NULL,
  substance_use JSONB NOT NULL,
  extra_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  exercise_clearance_required BOOLEAN NOT NULL DEFAULT FALSE,
  clearance_confirmed_at TIMESTAMPTZ,
  plans_generated_at TIMESTAMPTZ,
  question_set_version INTEGER NOT NULL DEFAULT 1,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. ADDITIVE CALL MODE COLUMN ON CALLS (stores server-resolved normal / onboarding_new / onboarding_resume)
ALTER TABLE public.calls ADD COLUMN IF NOT EXISTS call_mode TEXT;

-- 4. ROW LEVEL SECURITY & CLIENT PRIVILEGE HARDENING
-- Owners can only SELECT their own rows. No client INSERT, UPDATE, or DELETE.
ALTER TABLE public.onboarding_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "onboarding_sessions_owner_select_only" ON public.onboarding_sessions;
CREATE POLICY "onboarding_sessions_owner_select_only"
  ON public.onboarding_sessions
  FOR SELECT
  USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "health_profiles_owner_select_only" ON public.health_profiles;
CREATE POLICY "health_profiles_owner_select_only"
  ON public.health_profiles
  FOR SELECT
  USING (auth.uid()::text = user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.onboarding_sessions FROM anon;
    REVOKE ALL ON TABLE public.health_profiles FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.onboarding_sessions FROM authenticated;
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.health_profiles FROM authenticated;
    GRANT SELECT ON TABLE public.onboarding_sessions TO authenticated;
    GRANT SELECT ON TABLE public.health_profiles TO authenticated;
  END IF;
END $$;

-- 5. ATOMIC TRANSACTIONAL COMMIT FUNCTION (idempotent; executable by service_role / owner only)
CREATE OR REPLACE FUNCTION public.commit_onboarding_health_profile(
  p_user_id TEXT,
  p_expected_row_version INTEGER,
  p_profile JSONB
)
RETURNS public.health_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.health_profiles;
  v_committed public.health_profiles;
  v_updated_id UUID;
BEGIN
  -- Serialize commits per user via advisory lock / existing row check
  SELECT * INTO v_existing
  FROM public.health_profiles
  WHERE user_id = p_user_id;

  IF FOUND THEN
    UPDATE public.onboarding_sessions
    SET status = 'completed',
        answers = '{}'::jsonb,
        recent_turns = '[]'::jsonb,
        current_question_id = NULL,
        active_call_id = NULL,
        lock_expires_at = NULL,
        row_version = row_version + 1,
        updated_at = NOW()
    WHERE user_id = p_user_id AND status <> 'completed';

    RETURN v_existing;
  END IF;

  INSERT INTO public.health_profiles (
    user_id,
    goal_detail,
    target_timeline,
    medical_conditions,
    injuries,
    exercise_risk,
    recent_surgery,
    allergies,
    intolerances,
    food_exclusions,
    food_source,
    meal_timings,
    caffeine_cups_per_day,
    sugar_intake,
    food_budget,
    workout_days_per_week,
    equipment,
    space,
    workout_preference,
    workout_time,
    sleep,
    occupation_activity,
    substance_use,
    extra_answers,
    exercise_clearance_required,
    clearance_confirmed_at,
    question_set_version,
    completed_at,
    created_at,
    updated_at
  )
  VALUES (
    p_user_id,
    COALESCE(p_profile->>'goal_detail', ''),
    p_profile->'target_timeline',
    COALESCE(p_profile->'medical_conditions', '[]'::jsonb),
    COALESCE(p_profile->'injuries', '[]'::jsonb),
    p_profile->'exercise_risk',
    p_profile->'recent_surgery',
    COALESCE(p_profile->'allergies', '[]'::jsonb),
    COALESCE(p_profile->'intolerances', '[]'::jsonb),
    COALESCE(p_profile->'food_exclusions', '[]'::jsonb),
    COALESCE(p_profile->'food_source', '[]'::jsonb),
    COALESCE(p_profile->'meal_timings', '[]'::jsonb),
    (p_profile->>'caffeine_cups_per_day')::numeric,
    p_profile->>'sugar_intake',
    p_profile->'food_budget',
    (p_profile->>'workout_days_per_week')::integer,
    COALESCE(p_profile->'equipment', '[]'::jsonb),
    p_profile->>'space',
    COALESCE(p_profile->'workout_preference', '[]'::jsonb),
    p_profile->'workout_time',
    p_profile->'sleep',
    p_profile->'occupation_activity',
    p_profile->'substance_use',
    COALESCE(p_profile->'extra_answers', '{}'::jsonb),
    COALESCE((p_profile->>'exercise_clearance_required')::boolean, FALSE),
    NULL,
    COALESCE((p_profile->>'question_set_version')::integer, 1),
    NOW(),
    NOW(),
    NOW()
  )
  ON CONFLICT (user_id) DO NOTHING
  RETURNING * INTO v_committed;

  IF NOT FOUND THEN
    SELECT * INTO v_committed FROM public.health_profiles WHERE user_id = p_user_id;
  END IF;

  UPDATE public.onboarding_sessions
  SET status = 'completed',
      answers = '{}'::jsonb,
      recent_turns = '[]'::jsonb,
      current_question_id = NULL,
      active_call_id = NULL,
      lock_expires_at = NULL,
      row_version = row_version + 1,
      updated_at = NOW()
  WHERE user_id = p_user_id
    AND (p_expected_row_version IS NULL OR row_version = p_expected_row_version OR status <> 'completed')
  RETURNING id INTO v_updated_id;

  IF v_updated_id IS NULL THEN
    -- Ensure draft is cleared even if row_version moved concurrently on duplicate retry
    UPDATE public.onboarding_sessions
    SET status = 'completed',
        answers = '{}'::jsonb,
        recent_turns = '[]'::jsonb,
        current_question_id = NULL,
        active_call_id = NULL,
        lock_expires_at = NULL,
        updated_at = NOW()
    WHERE user_id = p_user_id AND status <> 'completed';
  END IF;

  RETURN v_committed;
END;
$$;

REVOKE ALL ON FUNCTION public.commit_onboarding_health_profile(TEXT, INTEGER, JSONB) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.commit_onboarding_health_profile(TEXT, INTEGER, JSONB) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.commit_onboarding_health_profile(TEXT, INTEGER, JSONB) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.commit_onboarding_health_profile(TEXT, INTEGER, JSONB) TO service_role;
  END IF;
END $$;

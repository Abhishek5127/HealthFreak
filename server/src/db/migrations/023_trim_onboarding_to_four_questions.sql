-- Migration 023: Trim Coach Mack call onboarding to 4 questions (q01 goal_detail, q02 target_timeline,
-- q05 medical_conditions, q11 allergies & intolerances) and remove the 15 dropped question columns.

ALTER TABLE public.health_profiles
  DROP COLUMN IF EXISTS injuries,
  DROP COLUMN IF EXISTS exercise_risk,
  DROP COLUMN IF EXISTS recent_surgery,
  DROP COLUMN IF EXISTS food_exclusions,
  DROP COLUMN IF EXISTS food_source,
  DROP COLUMN IF EXISTS meal_timings,
  DROP COLUMN IF EXISTS caffeine_cups_per_day,
  DROP COLUMN IF EXISTS sugar_intake,
  DROP COLUMN IF EXISTS food_budget,
  DROP COLUMN IF EXISTS workout_days_per_week,
  DROP COLUMN IF EXISTS equipment,
  DROP COLUMN IF EXISTS space,
  DROP COLUMN IF EXISTS workout_preference,
  DROP COLUMN IF EXISTS workout_time,
  DROP COLUMN IF EXISTS sleep,
  DROP COLUMN IF EXISTS occupation_activity,
  DROP COLUMN IF EXISTS substance_use;

-- Strip dropped question keys from active in-progress drafts and realign current_question_id
UPDATE public.onboarding_sessions
SET
  answers = answers - ARRAY[
    'q06', 'q07', 'q09', 'q13', 'q14', 'q16', 'q18', 'q19',
    'q21', 'q23', 'q24', 'q25', 'q27', 'q28', 'q30'
  ],
  current_question_id = CASE
    WHEN status = 'completed' THEN NULL
    WHEN NOT ((answers ? 'q01') AND COALESCE(answers->'q01'->>'status', '') = 'answered') THEN 'q01'
    WHEN NOT ((answers ? 'q02') AND COALESCE(answers->'q02'->>'status', '') = 'answered') THEN 'q02'
    WHEN NOT ((answers ? 'q05') AND COALESCE(answers->'q05'->>'status', '') = 'answered') THEN 'q05'
    WHEN NOT ((answers ? 'q11') AND COALESCE(answers->'q11'->>'status', '') = 'answered') THEN 'q11'
    ELSE NULL
  END,
  updated_at = NOW()
WHERE status <> 'completed'
  AND (
    answers ?| ARRAY[
      'q06', 'q07', 'q09', 'q13', 'q14', 'q16', 'q18', 'q19',
      'q21', 'q23', 'q24', 'q25', 'q27', 'q28', 'q30'
    ]
    OR (current_question_id IS NOT NULL AND current_question_id NOT IN ('q01', 'q02', 'q05', 'q11'))
  );

-- Update atomic commit RPC to write only the 4-question health_profiles columns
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
    allergies,
    intolerances,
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
    COALESCE(p_profile->'allergies', '[]'::jsonb),
    COALESCE(p_profile->'intolerances', '[]'::jsonb),
    COALESCE(p_profile->'extra_answers', '{}'::jsonb),
    COALESCE((p_profile->>'exercise_clearance_required')::boolean, FALSE),
    NULL,
    COALESCE((p_profile->>'question_set_version')::integer, 2),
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

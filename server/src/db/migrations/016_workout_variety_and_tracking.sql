-- ==============================================================================
-- HEALTHFREAK: WORKOUT VARIETY HISTORY, 4-WEEK MAIN LIFT PINS & POOL CAPACITY
-- Migration 016:
--   1. Create user_workout_history (RLS-enabled) storing every generated workout,
--      muscle groups trained, slot selections, equipment/mood/goal metadata
--   2. Create user_main_lift_pins (RLS-enabled) tracking at most 1 main lift per
--      (user_id, muscle_group) for up to 4 weeks for progressive overload
--   3. Increase recommend_exercises max p_limit cap (200 -> 1500) so callers can
--      pull the complete safe candidate pool without truncation
-- Additive and reversible. See rollbacks/016_rollback_workout_variety_and_tracking.sql
-- ==============================================================================

-- 1. Workout generation history per user
CREATE TABLE IF NOT EXISTS public.workout_generation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  workout_activity_id UUID REFERENCES public.workout_activities(id) ON DELETE SET NULL,
  request_text TEXT NOT NULL DEFAULT '',
  request_kind TEXT NOT NULL DEFAULT 'open'
    CHECK (request_kind IN ('body_part', 'target_muscle', 'split', 'combination', 'open', 'variation', 'swap')),
  focus_keys TEXT[] NOT NULL DEFAULT '{}',
  trained_muscles TEXT[] NOT NULL DEFAULT '{}',
  location TEXT NOT NULL CHECK (location IN ('home', 'gym', 'both')),
  equipment_filter TEXT[] NOT NULL DEFAULT '{}',
  pain_areas TEXT[] NOT NULL DEFAULT '{}',
  goal TEXT NOT NULL DEFAULT 'metabolic_fitness',
  mood TEXT NOT NULL DEFAULT 'Balanced',
  intensity_target SMALLINT NOT NULL DEFAULT 3 CHECK (intensity_target BETWEEN 1 AND 5),
  exercise_ids UUID[] NOT NULL DEFAULT '{}',
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  slot_selections JSONB NOT NULL DEFAULT '[]'::jsonb,
  pool_stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workout_gen_history_user_created
  ON public.workout_generation_history (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workout_gen_history_muscles
  ON public.workout_generation_history USING GIN (trained_muscles);

CREATE INDEX IF NOT EXISTS idx_workout_gen_history_activity
  ON public.workout_generation_history (user_id, workout_activity_id);

ALTER TABLE public.workout_generation_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "workout_gen_history_owner_select" ON public.workout_generation_history;
CREATE POLICY "workout_gen_history_owner_select"
  ON public.workout_generation_history
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = user_id);

-- 2. Main lift 4-week tracking pins (at most 1 active main lift per user & muscle group)
CREATE TABLE IF NOT EXISTS public.user_main_lift_pins (
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  muscle_group TEXT NOT NULL,
  exercise_id UUID NOT NULL REFERENCES public.exercises(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  exercise_name TEXT NOT NULL,
  pinned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '28 days'),
  PRIMARY KEY (user_id, muscle_group)
);

CREATE INDEX IF NOT EXISTS idx_user_main_lift_pins_expires
  ON public.user_main_lift_pins (user_id, expires_at);

ALTER TABLE public.user_main_lift_pins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_main_lift_pins_owner_select" ON public.user_main_lift_pins;
CREATE POLICY "user_main_lift_pins_owner_select"
  ON public.user_main_lift_pins
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.workout_generation_history FROM anon;
    REVOKE ALL ON TABLE public.user_main_lift_pins FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON TABLE public.workout_generation_history TO authenticated;
    GRANT SELECT ON TABLE public.user_main_lift_pins TO authenticated;
  END IF;
END $$;

-- 3. Update recommend_exercises limit ceiling (200 -> 1500) keeping signature & return columns identical
CREATE OR REPLACE FUNCTION public.recommend_exercises(
  p_location TEXT DEFAULT 'home',
  p_equipment_owned TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_goal TEXT DEFAULT 'metabolic_fitness',
  p_mood TEXT DEFAULT 'Balanced',
  p_level TEXT DEFAULT 'beginner',
  p_pain_areas TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_recently_done_ids TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_limit INTEGER DEFAULT 15,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  source_id TEXT,
  name TEXT,
  slug TEXT,
  body_part TEXT,
  target_muscle TEXT,
  secondary_muscles TEXT[],
  equipment TEXT,
  support_equipment TEXT[],
  machine_name TEXT,
  requires_equipment BOOLEAN,
  location TEXT,
  difficulty TEXT,
  exercise_type TEXT,
  mechanic TEXT,
  movement_pattern TEXT,
  impact_level TEXT,
  intensity SMALLINT,
  goal_tags TEXT[],
  mood_tags TEXT[],
  caution_areas TEXT[],
  default_sets SMALLINT,
  default_reps SMALLINT,
  default_duration_sec INTEGER,
  rest_sec INTEGER,
  met_estimate NUMERIC,
  thumb_path TEXT,
  gif_path TEXT,
  attribution TEXT,
  needs_review BOOLEAN,
  conservative_mode BOOLEAN,
  unmapped_pain_areas TEXT[],
  goal_fallback_used BOOLEAN,
  expert_review_required BOOLEAN,
  score REAL,
  total_count BIGINT
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_loc TEXT := lower(trim(coalesce(p_location, 'home')));
  v_owned TEXT[] := ARRAY(
    SELECT lower(trim(x)) FROM unnest(coalesce(p_equipment_owned, ARRAY[]::TEXT[])) AS x WHERE trim(x) <> ''
  );
  v_goal_raw TEXT := lower(trim(coalesce(p_goal, 'metabolic_fitness')));
  v_goal_targets TEXT[];
  v_goal_fallback BOOLEAN := FALSE;
  v_expert_review BOOLEAN := FALSE;
  v_mood_norm TEXT := CASE lower(replace(trim(coalesce(p_mood, 'Balanced')), ' ', ''))
    WHEN 'lowenergy' THEN 'Low Energy'
    WHEN 'tense' THEN 'Tense'
    WHEN 'calm' THEN 'Calm'
    WHEN 'balanced' THEN 'Balanced'
    WHEN 'energized' THEN 'Energized'
    ELSE 'Balanced'
  END;
  v_level TEXT := lower(trim(coalesce(p_level, 'beginner')));
  v_has_pain BOOLEAN := FALSE;
  v_mapped_cautions TEXT[] := ARRAY[]::TEXT[];
  v_unmapped_pains TEXT[] := ARRAY[]::TEXT[];
  v_conservative BOOLEAN := FALSE;
  v_p TEXT;
  v_recent TEXT[] := ARRAY(
    SELECT lower(trim(x)) FROM unnest(coalesce(p_recently_done_ids, ARRAY[]::TEXT[])) AS x WHERE trim(x) <> ''
  );
  v_limit INTEGER := greatest(1, least(coalesce(p_limit, 15), 1500));
  v_offset INTEGER := greatest(0, coalesce(p_offset, 0));
BEGIN
  IF v_goal_raw IN ('weight_gain', 'weight_loss', 'weight_management', 'metabolic_fitness', 'energy_vitality') THEN
    v_goal_targets := ARRAY[v_goal_raw];
  ELSIF v_goal_raw IN ('pcos_pcod', 'pcos', 'thyroid_health', 'thyroid') THEN
    v_goal_targets := ARRAY['metabolic_fitness', 'weight_management', 'energy_vitality'];
    v_goal_fallback := TRUE;
    v_expert_review := TRUE;
  ELSE
    v_goal_targets := ARRAY['energy_vitality', 'metabolic_fitness'];
    v_goal_fallback := TRUE;
  END IF;

  FOR v_p IN
    SELECT lower(trim(x)) FROM unnest(coalesce(p_pain_areas, ARRAY[]::TEXT[])) AS x WHERE trim(x) <> ''
  LOOP
    v_has_pain := TRUE;

    IF v_p = 'joint' OR v_p ~ '\mjoint\M' THEN
      v_unmapped_pains := array_append(v_unmapped_pains, v_p);
      v_conservative := TRUE;
    ELSIF v_p = 'upper back' OR v_p = 'upper_back' THEN
      v_unmapped_pains := array_append(v_unmapped_pains, v_p);
      v_conservative := TRUE;
      v_mapped_cautions := array_append(v_mapped_cautions, 'lower_back');
    ELSIF v_p IN ('neck', 'neck_strain', 'neck_pain', 'cervical') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'neck');
    ELSIF v_p IN ('shoulder', 'shoulders', 'shoulder_pain', 'shoulder_strain', 'shoulder_injury', 'shoulder_impingement') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'shoulder');
    ELSIF v_p LIKE '%shoulder%' AND v_p LIKE '%neck%' THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'shoulder');
      v_mapped_cautions := array_append(v_mapped_cautions, 'neck');
    ELSIF v_p IN ('elbow', 'elbows', 'elbow_pain') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'elbow');
    ELSIF v_p IN ('wrist', 'wrists', 'wrist_pain', 'severe_wrist_pain') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'wrist');
    ELSIF v_p IN ('back', 'lower_back', 'lower back', 'lower_back_pain', 'severe_lower_back_pain', 'back_pain', 'spine', 'sciatica') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'lower_back');
    ELSIF v_p IN ('hip', 'hips', 'hip_pain') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'hip');
    ELSIF v_p IN ('knee', 'knees', 'knee_pain', 'knee_injury', 'severe_knee_injury') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'knee');
    ELSIF v_p IN ('ankle', 'ankles', 'ankle_pain') THEN
      v_mapped_cautions := array_append(v_mapped_cautions, 'ankle');
    ELSE
      v_unmapped_pains := array_append(v_unmapped_pains, v_p);
      v_conservative := TRUE;
    END IF;
  END LOOP;

  v_mapped_cautions := ARRAY(SELECT DISTINCT x FROM unnest(v_mapped_cautions) x);
  v_unmapped_pains := ARRAY(SELECT DISTINCT x FROM unnest(v_unmapped_pains) x);

  RETURN QUERY
  WITH eligible AS (
    SELECT
      e.*,
      (
        (CASE WHEN e.goal_tags && v_goal_targets THEN 4.0 ELSE 0.0 END)
        + (CASE WHEN v_mood_norm = ANY(e.mood_tags) THEN 2.5 ELSE 0.0 END)
        + (CASE
             WHEN v_level = 'beginner' AND e.difficulty = 'beginner' THEN 2.5
             WHEN v_level = 'beginner' AND e.difficulty = 'intermediate' THEN 0.5
             WHEN v_level = 'intermediate' AND e.difficulty IN ('beginner', 'intermediate') THEN 2.0
             WHEN v_level = 'advanced' THEN 1.5
             ELSE 0.0
           END)
        + (CASE WHEN v_conservative AND e.intensity <= 2 THEN 1.5 ELSE 0.0 END)
        + (CASE WHEN v_loc = 'home' AND e.is_quiet THEN 0.5 ELSE 0.0 END)
      )::real AS rec_score
    FROM public.exercises e
    WHERE e.is_active = TRUE
      AND e.needs_review = FALSE
      AND (
        v_loc = 'both'
        OR (v_loc = 'home' AND e.location IN ('home', 'both'))
        OR (v_loc = 'gym' AND e.location IN ('gym', 'both'))
      )
      AND (
        e.requires_equipment = FALSE
        OR (
          cardinality(v_owned) > 0
          AND (
            lower(e.equipment) = ANY(v_owned)
            OR (lower(e.equipment) = 'resistance band' AND 'band' = ANY(v_owned))
            OR (lower(e.equipment) = 'band' AND 'resistance band' = ANY(v_owned))
            OR (lower(e.equipment) = 'olympic barbell' AND 'barbell' = ANY(v_owned))
          )
          AND (
            cardinality(e.support_equipment) = 0
            OR e.support_equipment <@ (v_owned || ARRAY['floor', 'wall', 'mat']::TEXT[])
          )
        )
      )
      AND (NOT v_has_pain OR e.needs_review = FALSE)
      AND (cardinality(v_mapped_cautions) = 0 OR NOT (e.caution_areas && v_mapped_cautions))
      AND (
        NOT v_conservative
        OR (
          e.impact_level <> 'high'
          AND e.exercise_type <> 'plyometric'
          AND e.intensity <= 3
          AND NOT EXISTS (
            SELECT 1 FROM unnest(v_unmapped_pains) up
            WHERE up <> 'joint'
              AND (
                lower(e.name) LIKE '%' || up || '%'
                OR lower(e.body_part) LIKE '%' || up || '%'
                OR lower(e.target_muscle) LIKE '%' || up || '%'
              )
          )
        )
      )
      AND (
        cardinality(v_recent) = 0
        OR (
          lower(e.id::text) <> ALL(v_recent)
          AND lower(e.source_id) <> ALL(v_recent)
        )
      )
      AND (v_level <> 'beginner' OR e.difficulty IN ('beginner', 'intermediate'))
  )
  SELECT
    el.id,
    el.source_id,
    el.name,
    el.slug,
    el.body_part,
    el.target_muscle,
    el.secondary_muscles,
    el.equipment,
    el.support_equipment,
    el.machine_name,
    el.requires_equipment,
    el.location,
    el.difficulty,
    el.exercise_type,
    el.mechanic,
    el.movement_pattern,
    el.impact_level,
    el.intensity,
    el.goal_tags,
    el.mood_tags,
    el.caution_areas,
    el.default_sets,
    el.default_reps,
    el.default_duration_sec,
    el.rest_sec,
    el.met_estimate,
    el.thumb_path,
    el.gif_path,
    el.attribution,
    el.needs_review,
    v_conservative AS conservative_mode,
    v_unmapped_pains AS unmapped_pain_areas,
    v_goal_fallback AS goal_fallback_used,
    v_expert_review AS expert_review_required,
    el.rec_score AS score,
    COUNT(*) OVER() AS total_count
  FROM eligible el
  ORDER BY el.rec_score DESC, el.intensity ASC, el.name ASC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

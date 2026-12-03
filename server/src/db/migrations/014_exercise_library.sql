-- ==============================================================================
-- HEALTHFREAK: EXERCISE LIBRARY & SEARCH/RECOMMENDATION ENGINE
-- Migration 014: pg_trgm, exercises, search_aliases, RLS, search & recommend SQL
-- Additive and reversible. See rollbacks/014_rollback_exercise_library.sql
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. MASTER EXERCISES TABLE
CREATE TABLE IF NOT EXISTS public.exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  body_part TEXT NOT NULL,
  target_muscle TEXT NOT NULL,
  muscle_group TEXT,
  secondary_muscles TEXT[] NOT NULL DEFAULT '{}',
  equipment TEXT NOT NULL,
  instructions_en TEXT NOT NULL,
  instructions_hi TEXT NOT NULL DEFAULT '',
  steps_en TEXT[] NOT NULL DEFAULT '{}',
  steps_hi TEXT[] NOT NULL DEFAULT '{}',
  gif_path TEXT NOT NULL,
  thumb_path TEXT NOT NULL,
  attribution TEXT NOT NULL,

  -- Equipment & environment rules
  requires_equipment BOOLEAN NOT NULL DEFAULT TRUE,
  support_equipment TEXT[] NOT NULL DEFAULT '{}',
  machine_name TEXT,
  location TEXT NOT NULL CHECK (location IN ('home', 'gym', 'both')),

  -- Personalization fields (AI + deterministic conservative guards)
  difficulty TEXT NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  exercise_type TEXT NOT NULL CHECK (exercise_type IN ('strength', 'cardio', 'stretch', 'mobility', 'plyometric')),
  mechanic TEXT NOT NULL CHECK (mechanic IN ('compound', 'isolation')),
  movement_pattern TEXT NOT NULL CHECK (movement_pattern IN ('push', 'pull', 'squat', 'hinge', 'lunge', 'carry', 'rotation', 'core', 'other')),
  position TEXT NOT NULL CHECK (position IN ('standing', 'seated', 'lying', 'kneeling', 'hanging')),
  is_unilateral BOOLEAN NOT NULL DEFAULT FALSE,
  impact_level TEXT NOT NULL CHECK (impact_level IN ('low', 'medium', 'high')),
  intensity SMALLINT NOT NULL CHECK (intensity BETWEEN 1 AND 5),
  space_needed TEXT NOT NULL CHECK (space_needed IN ('mat', 'small', 'large')),
  is_quiet BOOLEAN NOT NULL DEFAULT TRUE,
  goal_tags TEXT[] NOT NULL DEFAULT '{}' CHECK (
    goal_tags <@ ARRAY[
      'weight_gain',
      'weight_loss',
      'weight_management',
      'metabolic_fitness',
      'energy_vitality'
    ]::TEXT[]
  ),
  mood_tags TEXT[] NOT NULL DEFAULT '{}' CHECK (
    mood_tags <@ ARRAY[
      'Low Energy',
      'Tense',
      'Calm',
      'Balanced',
      'Energized'
    ]::TEXT[]
  ),
  caution_areas TEXT[] NOT NULL DEFAULT '{}' CHECK (
    caution_areas <@ ARRAY[
      'neck',
      'shoulder',
      'elbow',
      'wrist',
      'lower_back',
      'hip',
      'knee',
      'ankle'
    ]::TEXT[]
  ),
  default_sets SMALLINT CHECK (default_sets IS NULL OR default_sets BETWEEN 1 AND 10),
  default_reps SMALLINT CHECK (default_reps IS NULL OR default_reps BETWEEN 1 AND 100),
  default_duration_sec INTEGER CHECK (default_duration_sec IS NULL OR default_duration_sec BETWEEN 5 AND 3600),
  rest_sec INTEGER NOT NULL CHECK (rest_sec BETWEEN 10 AND 300),
  met_estimate NUMERIC(4,2) NOT NULL CHECK (met_estimate BETWEEN 1.0 AND 20.0),
  easier_variant_id UUID REFERENCES public.exercises(id) ON DELETE SET NULL,
  harder_variant_id UUID REFERENCES public.exercises(id) ON DELETE SET NULL,

  -- Control & review metadata
  tag_source TEXT NOT NULL DEFAULT 'ai' CHECK (tag_source IN ('dataset', 'rule', 'ai')),
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  review_reason TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. SEARCH ALIASES TABLE
CREATE TABLE IF NOT EXISTS public.search_aliases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alias TEXT NOT NULL,
  canonical_term TEXT NOT NULL,
  term_type TEXT NOT NULL CHECK (term_type IN ('muscle', 'body_part', 'equipment', 'machine')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (alias, term_type)
);

-- 3. FILTER & FUZZY SEARCH INDEXES
CREATE INDEX IF NOT EXISTS idx_exercises_active ON public.exercises (is_active) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_exercises_location ON public.exercises (location);
CREATE INDEX IF NOT EXISTS idx_exercises_requires_equipment ON public.exercises (requires_equipment);
CREATE INDEX IF NOT EXISTS idx_exercises_equipment ON public.exercises (lower(equipment));
CREATE INDEX IF NOT EXISTS idx_exercises_body_part ON public.exercises (lower(body_part));
CREATE INDEX IF NOT EXISTS idx_exercises_target_muscle ON public.exercises (lower(target_muscle));
CREATE INDEX IF NOT EXISTS idx_exercises_machine_name ON public.exercises (lower(machine_name)) WHERE machine_name IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_exercises_difficulty ON public.exercises (difficulty);
CREATE INDEX IF NOT EXISTS idx_exercises_type ON public.exercises (exercise_type);
CREATE INDEX IF NOT EXISTS idx_exercises_impact ON public.exercises (impact_level);
CREATE INDEX IF NOT EXISTS idx_exercises_needs_review ON public.exercises (needs_review) WHERE needs_review = TRUE;

CREATE INDEX IF NOT EXISTS idx_exercises_secondary_muscles_gin ON public.exercises USING GIN (secondary_muscles);
CREATE INDEX IF NOT EXISTS idx_exercises_support_equipment_gin ON public.exercises USING GIN (support_equipment);
CREATE INDEX IF NOT EXISTS idx_exercises_goal_tags_gin ON public.exercises USING GIN (goal_tags);
CREATE INDEX IF NOT EXISTS idx_exercises_mood_tags_gin ON public.exercises USING GIN (mood_tags);
CREATE INDEX IF NOT EXISTS idx_exercises_caution_areas_gin ON public.exercises USING GIN (caution_areas);

CREATE INDEX IF NOT EXISTS idx_exercises_name_trgm ON public.exercises USING GIN (lower(name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_exercises_target_trgm ON public.exercises USING GIN (lower(target_muscle) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_exercises_equipment_trgm ON public.exercises USING GIN (lower(equipment) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_exercises_machine_trgm ON public.exercises USING GIN (lower(coalesce(machine_name, '')) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_search_aliases_alias_trgm ON public.search_aliases USING GIN (lower(alias) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_search_aliases_canonical ON public.search_aliases (lower(canonical_term), term_type);

-- 4. ROW LEVEL SECURITY (Signed-in users read; service_role writes)
ALTER TABLE public.exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_aliases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "exercises_authenticated_select" ON public.exercises;
CREATE POLICY "exercises_authenticated_select"
  ON public.exercises
  FOR SELECT
  TO authenticated
  USING (is_active = TRUE);

DROP POLICY IF EXISTS "search_aliases_authenticated_select" ON public.search_aliases;
CREATE POLICY "search_aliases_authenticated_select"
  ON public.search_aliases
  FOR SELECT
  TO authenticated
  USING (TRUE);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.exercises FROM anon;
    REVOKE ALL ON TABLE public.search_aliases FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.exercises FROM authenticated;
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.search_aliases FROM authenticated;
    GRANT SELECT ON TABLE public.exercises TO authenticated;
    GRANT SELECT ON TABLE public.search_aliases TO authenticated;
  END IF;
END $$;

-- 5. HELPER: Resolve query phrases/tokens cleanly via aliases + pg_trgm
CREATE OR REPLACE FUNCTION public._resolve_exercise_alias(p_token TEXT)
RETURNS TABLE (
  canonical_term TEXT,
  term_type TEXT,
  score REAL
)
LANGUAGE sql
STABLE
AS $$
  WITH norm AS (
    SELECT trim(lower(coalesce(p_token, ''))) AS q
  ),
  candidates AS (
    SELECT
      sa.canonical_term,
      sa.term_type,
      CASE
        WHEN lower(sa.alias) = n.q THEN 1.0::real
        WHEN rtrim(lower(sa.alias), 's') = rtrim(n.q, 's') AND length(n.q) >= 3 THEN 0.96::real
        ELSE similarity(lower(sa.alias), n.q)
      END AS score
    FROM public.search_aliases sa, norm n
    WHERE n.q <> ''
      AND (
        lower(sa.alias) = n.q
        OR (rtrim(lower(sa.alias), 's') = rtrim(n.q, 's') AND length(n.q) >= 3)
        OR similarity(lower(sa.alias), n.q) >= 0.45
      )
  )
  SELECT DISTINCT ON (canonical_term, term_type)
    canonical_term,
    term_type,
    score
  FROM candidates
  ORDER BY canonical_term, term_type, score DESC;
$$;

-- 6. SEARCH EXERCISES SQL FUNCTION (Paginated, multi-term AND, primary-before-secondary ranking)
-- Filters JSONB supports:
--   location: 'home' | 'gym' | 'both'
--   equipment_owned: string[]
--   target: string
--   difficulty: 'beginner' | 'intermediate' | 'advanced'
--   exercise_type: 'strength' | 'cardio' | 'stretch' | 'mobility' | 'plyometric'
--   impact_level: 'low' | 'medium' | 'high'
--   excluded_caution_areas: string[]
--   include_inactive: boolean
CREATE OR REPLACE FUNCTION public.search_exercises(
  p_query TEXT DEFAULT '',
  p_filters JSONB DEFAULT '{}'::jsonb,
  p_limit INTEGER DEFAULT 25,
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
  "position" TEXT,
  is_unilateral BOOLEAN,
  impact_level TEXT,
  intensity SMALLINT,
  space_needed TEXT,
  is_quiet BOOLEAN,
  goal_tags TEXT[],
  mood_tags TEXT[],
  caution_areas TEXT[],
  default_sets SMALLINT,
  default_reps SMALLINT,
  default_duration_sec INTEGER,
  rest_sec INTEGER,
  met_estimate NUMERIC,
  instructions_en TEXT,
  instructions_hi TEXT,
  steps_en TEXT[],
  steps_hi TEXT[],
  gif_path TEXT,
  thumb_path TEXT,
  attribution TEXT,
  needs_review BOOLEAN,
  match_group TEXT,
  rank_score REAL,
  total_count BIGINT
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_raw TEXT := trim(lower(coalesce(p_query, '')));
  v_no_equip_query BOOLEAN := FALSE;
  v_loc_from_query TEXT := NULL;
  v_phrases TEXT[] := ARRAY[]::TEXT[];
  v_tokens TEXT[] := ARRAY[]::TEXT[];
  v_tok TEXT;
  v_loc_filter TEXT := lower(coalesce(p_filters->>'location', ''));
  v_target_filter TEXT := lower(coalesce(p_filters->>'target', ''));
  v_diff_filter TEXT := lower(coalesce(p_filters->>'difficulty', ''));
  v_type_filter TEXT := lower(coalesce(p_filters->>'exercise_type', ''));
  v_impact_filter TEXT := lower(coalesce(p_filters->>'impact_level', ''));
  v_has_owned BOOLEAN := (p_filters ? 'equipment_owned') AND jsonb_typeof(p_filters->'equipment_owned') = 'array';
  v_owned TEXT[] := ARRAY(
    SELECT lower(trim(val))
    FROM jsonb_array_elements_text(coalesce(p_filters->'equipment_owned', '[]'::jsonb)) AS val
    WHERE trim(val) <> ''
  );
  v_excluded_cautions TEXT[] := ARRAY(
    SELECT lower(trim(val))
    FROM jsonb_array_elements_text(coalesce(p_filters->'excluded_caution_areas', '[]'::jsonb)) AS val
    WHERE trim(val) <> ''
  );
  v_include_inactive BOOLEAN := coalesce((p_filters->>'include_inactive')::boolean, FALSE);
  v_limit INTEGER := greatest(1, least(coalesce(p_limit, 25), 200));
  v_offset INTEGER := greatest(0, coalesce(p_offset, 0));
BEGIN
  -- Expand special environment & zero-equipment phrases cleanly
  IF v_raw ~ '\m(no[[:space:]]+equipment|without[[:space:]]+equipment|equipment[[:space:]]+free|bodyweight[[:space:]]+only)\M' THEN
    v_no_equip_query := TRUE;
    v_raw := regexp_replace(v_raw, '\m(no[[:space:]]+equipment|without[[:space:]]+equipment|equipment[[:space:]]+free|bodyweight[[:space:]]+only)\M', ' ', 'g');
  END IF;

  IF v_raw ~ '\mhome\M' THEN
    v_loc_from_query := 'home';
    v_raw := regexp_replace(v_raw, '\mhome\M', ' ', 'g');
  ELSIF v_raw ~ '\mgym\M' THEN
    v_loc_from_query := 'gym';
    v_raw := regexp_replace(v_raw, '\mgym\M', ' ', 'g');
  END IF;

  -- Preserve known multi-word equipment/machine/muscle phrases before word splitting
  FOREACH v_tok IN ARRAY ARRAY[
    'leg press', 'lat pulldown', 'smith machine', 'chest press', 'pec deck',
    'hack squat', 'cable crossover', 'seated row', 'cable row', 'leverage machine',
    'sled machine', 'stability ball', 'medicine ball', 'bosu ball', 'resistance band',
    'ez barbell', 'olympic barbell', 'trap bar', 'wheel roller', 'body weight',
    'stationary bike', 'elliptical machine', 'stepmill machine', 'skierg machine',
    'upper back', 'lower back', 'hip flexors', 'cardiovascular system', 'serratus anterior'
  ]
  LOOP
    IF position(v_tok IN v_raw) > 0 THEN
      v_phrases := array_append(v_phrases, v_tok);
      v_raw := replace(v_raw, v_tok, ' ');
    END IF;
  END LOOP;

  -- Split remaining single words (ignoring filler stopwords)
  IF trim(v_raw) <> '' THEN
    SELECT array_agg(w)
    INTO v_tokens
    FROM (
      SELECT DISTINCT trim(w) AS w
      FROM regexp_split_to_table(trim(v_raw), '[^a-z0-9_]+') AS w
      WHERE trim(w) <> ''
        AND trim(w) NOT IN ('for', 'with', 'and', 'the', 'exercises', 'exercise', 'workout', 'workouts', 'at', 'in', 'on')
    ) sub;
  END IF;

  v_tokens := coalesce(v_phrases, ARRAY[]::TEXT[]) || coalesce(v_tokens, ARRAY[]::TEXT[]);

  RETURN QUERY
  WITH base AS (
    SELECT e.*
    FROM public.exercises e
    WHERE (v_include_inactive OR e.is_active = TRUE)
      AND (NOT v_no_equip_query OR e.requires_equipment = FALSE)
      AND (
        v_loc_from_query IS NULL
        OR (v_loc_from_query = 'home' AND e.location IN ('home', 'both'))
        OR (v_loc_from_query = 'gym' AND e.location IN ('gym', 'both'))
      )
      AND (
        v_loc_filter = ''
        OR (v_loc_filter = 'home' AND e.location IN ('home', 'both'))
        OR (v_loc_filter = 'gym' AND e.location IN ('gym', 'both'))
        OR (v_loc_filter = 'both' AND e.location = 'both')
      )
      AND (v_target_filter = '' OR lower(e.target_muscle) = v_target_filter OR v_target_filter = ANY(e.secondary_muscles))
      AND (v_diff_filter = '' OR lower(e.difficulty) = v_diff_filter)
      AND (v_type_filter = '' OR lower(e.exercise_type) = v_type_filter)
      AND (v_impact_filter = '' OR lower(e.impact_level) = v_impact_filter)
      AND (
        cardinality(v_excluded_cautions) = 0
        OR NOT (e.caution_areas && v_excluded_cautions)
      )
      AND (
        NOT v_has_owned
        OR (
          e.requires_equipment = FALSE
          OR (
            (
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
      )
  ),
  token_list AS (
    SELECT t AS tok
    FROM unnest(v_tokens) AS t
  ),
  scored AS (
    SELECT
      b.*,
      CASE
        WHEN cardinality(v_tokens) = 0 THEN 'all'
        WHEN EXISTS (
          SELECT 1 FROM token_list tl
          LEFT JOIN LATERAL public._resolve_exercise_alias(tl.tok) al ON TRUE
          WHERE (
            (al.term_type = 'muscle' AND lower(b.target_muscle) = lower(al.canonical_term))
            OR lower(b.target_muscle) = tl.tok
            OR rtrim(lower(b.target_muscle), 's') = rtrim(tl.tok, 's')
          )
        ) THEN 'primary_target'
        WHEN EXISTS (
          SELECT 1 FROM token_list tl
          LEFT JOIN LATERAL public._resolve_exercise_alias(tl.tok) al ON TRUE
          WHERE (
            (al.term_type = 'muscle' AND lower(al.canonical_term) = ANY(b.secondary_muscles))
            OR tl.tok = ANY(b.secondary_muscles)
            OR EXISTS (
              SELECT 1 FROM unnest(b.secondary_muscles) sm
              WHERE rtrim(lower(sm), 's') = rtrim(tl.tok, 's')
            )
          )
        ) THEN 'secondary_muscle'
        ELSE 'match'
      END AS match_group_calc,
      (
        CASE
          WHEN cardinality(v_tokens) = 0 THEN 1.0
          ELSE (
            SELECT COALESCE(AVG(
              GREATEST(
                CASE WHEN EXISTS (
                  SELECT 1 FROM public._resolve_exercise_alias(tl.tok) al
                  WHERE al.term_type = 'muscle' AND lower(b.target_muscle) = lower(al.canonical_term)
                ) OR lower(b.target_muscle) = tl.tok OR rtrim(lower(b.target_muscle), 's') = rtrim(tl.tok, 's') THEN 10.0 ELSE 0.0 END,
                CASE WHEN EXISTS (
                  SELECT 1 FROM public._resolve_exercise_alias(tl.tok) al
                  WHERE al.term_type = 'muscle' AND lower(al.canonical_term) = ANY(b.secondary_muscles)
                ) OR tl.tok = ANY(b.secondary_muscles) THEN 5.0 ELSE 0.0 END,
                CASE WHEN EXISTS (
                  SELECT 1 FROM public._resolve_exercise_alias(tl.tok) al
                  WHERE (al.term_type = 'equipment' AND (lower(b.equipment) = lower(al.canonical_term) OR lower(al.canonical_term) = ANY(b.support_equipment)))
                     OR (al.term_type = 'machine' AND (lower(coalesce(b.machine_name, '')) LIKE '%' || lower(al.canonical_term) || '%' OR lower(b.name) LIKE '%' || lower(al.canonical_term) || '%'))
                     OR (al.term_type = 'body_part' AND lower(b.body_part) = lower(al.canonical_term))
                ) THEN 4.0 ELSE 0.0 END,
                CASE WHEN lower(b.name) LIKE '%' || tl.tok || '%' THEN 3.0 ELSE 0.0 END,
                GREATEST(similarity(lower(b.name), tl.tok), similarity(lower(b.equipment), tl.tok), similarity(lower(b.target_muscle), tl.tok)) * 2.5
              )
            ), 1.0)
            FROM token_list tl
          )
        END
      )::real AS computed_score
    FROM base b
    WHERE cardinality(v_tokens) = 0
      OR NOT EXISTS (
        SELECT 1
        FROM token_list tl
        WHERE NOT (
          -- Direct match on name, target_muscle, secondary_muscles, equipment, support_equipment, machine_name
          lower(b.name) LIKE '%' || tl.tok || '%'
          OR lower(b.target_muscle) = tl.tok
          OR rtrim(lower(b.target_muscle), 's') = rtrim(tl.tok, 's')
          OR tl.tok = ANY(b.secondary_muscles)
          OR EXISTS (SELECT 1 FROM unnest(b.secondary_muscles) sm WHERE rtrim(lower(sm), 's') = rtrim(tl.tok, 's'))
          OR lower(b.equipment) = tl.tok
          OR (position(' ' IN tl.tok) = 0 AND lower(b.equipment) LIKE '%' || tl.tok || '%')
          OR tl.tok = ANY(b.support_equipment)
          OR lower(coalesce(b.machine_name, '')) = tl.tok
          -- For multi-word phrases ("leg press", "lat pulldown"), require every word to match
          -- or high alias confidence instead of matching half the phrase ("press" alone).
          OR (
            position(' ' IN tl.tok) > 0
            AND NOT EXISTS (
              SELECT 1 FROM regexp_split_to_table(tl.tok, '\s+') AS pw
              WHERE pw <> ''
                AND NOT (
                  lower(b.name) LIKE '%' || pw || '%'
                  OR lower(coalesce(b.machine_name, '')) LIKE '%' || pw || '%'
                  OR lower(b.equipment) LIKE '%' || pw || '%'
                  OR lower(b.target_muscle) LIKE '%' || pw || '%'
                )
            )
          )
          -- Exact or fuzzy trigram match on single-token high-signal columns
          OR (
            position(' ' IN tl.tok) = 0
            AND (
              similarity(lower(b.equipment), tl.tok) >= 0.45
              OR similarity(lower(coalesce(b.machine_name, '')), tl.tok) >= 0.55
              OR similarity(lower(b.target_muscle), tl.tok) >= 0.55
              OR word_similarity(tl.tok, lower(b.name)) >= 0.58
            )
          )
          -- Alias expansion (muscle, body_part, equipment, machine)
          OR EXISTS (
            SELECT 1 FROM public._resolve_exercise_alias(tl.tok) al
            WHERE (al.score >= 0.85 OR position(' ' IN tl.tok) = 0)
              AND (
                (al.term_type = 'muscle' AND (
                  lower(b.target_muscle) = lower(al.canonical_term)
                  OR lower(al.canonical_term) = ANY(b.secondary_muscles)
                ))
                OR (al.term_type = 'body_part' AND lower(b.body_part) = lower(al.canonical_term))
                OR (al.term_type = 'equipment' AND (
                  lower(b.equipment) = lower(al.canonical_term)
                  OR lower(al.canonical_term) = ANY(b.support_equipment)
                ))
                OR (al.term_type = 'machine' AND (
                  lower(coalesce(b.machine_name, '')) = lower(al.canonical_term)
                  OR lower(b.name) LIKE '%' || lower(al.canonical_term) || '%'
                ))
              )
          )
        )
      )
  )
  SELECT
    s.id,
    s.source_id,
    s.name,
    s.slug,
    s.body_part,
    s.target_muscle,
    s.secondary_muscles,
    s.equipment,
    s.support_equipment,
    s.machine_name,
    s.requires_equipment,
    s.location,
    s.difficulty,
    s.exercise_type,
    s.mechanic,
    s.movement_pattern,
    s.position,
    s.is_unilateral,
    s.impact_level,
    s.intensity,
    s.space_needed,
    s.is_quiet,
    s.goal_tags,
    s.mood_tags,
    s.caution_areas,
    s.default_sets,
    s.default_reps,
    s.default_duration_sec,
    s.rest_sec,
    s.met_estimate,
    s.instructions_en,
    s.instructions_hi,
    s.steps_en,
    s.steps_hi,
    s.gif_path,
    s.thumb_path,
    s.attribution,
    s.needs_review,
    s.match_group_calc AS match_group,
    s.computed_score AS rank_score,
    COUNT(*) OVER() AS total_count
  FROM scored s
  ORDER BY
    CASE s.match_group_calc
      WHEN 'primary_target' THEN 1
      WHEN 'secondary_muscle' THEN 2
      ELSE 3
    END ASC,
    s.computed_score DESC,
    s.name ASC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

-- 7. RECOMMEND EXERCISES SQL FUNCTION
-- Enforces:
--   - Hard exclusion for mapped pain caution areas ("back" includes "lower_back"; "upper back" excludes "lower_back" AND triggers conservative mode)
--   - "joint" & "upper back" (or any unknown pain token) trigger conservative_mode = TRUE (exclude high impact, plyometric, intensity >= 4, + raw keyword exclusion)
--   - When ANY pain is present, rows with needs_review = TRUE are hard excluded
--   - Goal fallback for pcos_pcod, thyroid_health, skin/hair/unknown without inventing medical claims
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
  v_limit INTEGER := greatest(1, least(coalesce(p_limit, 15), 200));
  v_offset INTEGER := greatest(0, coalesce(p_offset, 0));
BEGIN
  -- 1. Goal mapping + clinical safety rule (no invented PCOS/thyroid/skin/hair claims)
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

  -- 2. Pain resolution: map known parts; keep "joint" and "upper back" unmapped (conservative),
  --    while ensuring "back" and "upper back" both exclude lower_back.
  FOR v_p IN
    SELECT lower(trim(x)) FROM unnest(coalesce(p_pain_areas, ARRAY[]::TEXT[])) AS x WHERE trim(x) <> ''
  LOOP
    v_has_pain := TRUE;

    IF v_p = 'joint' OR v_p ~ '\mjoint\M' THEN
      -- Fix 2: treat "joint" as unmapped -> triggers conservative mode
      v_unmapped_pains := array_append(v_unmapped_pains, v_p);
      v_conservative := TRUE;
    ELSIF v_p = 'upper back' OR v_p = 'upper_back' THEN
      -- Fix 2: treat "upper back" as unmapped (conservative) AND also exclude lower_back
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
      -- Unmapped pain value: never ignore
      v_unmapped_pains := array_append(v_unmapped_pains, v_p);
      v_conservative := TRUE;
    END IF;
  END LOOP;

  -- Deduplicate arrays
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
      -- Location check
      AND (
        v_loc = 'both'
        OR (v_loc = 'home' AND e.location IN ('home', 'both'))
        OR (v_loc = 'gym' AND e.location IN ('gym', 'both'))
      )
      -- Equipment check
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
      -- Fix 3: Any pain -> hard exclude needs_review = TRUE
      AND (NOT v_has_pain OR e.needs_review = FALSE)
      -- Hard exclude mapped caution areas
      AND (cardinality(v_mapped_cautions) = 0 OR NOT (e.caution_areas && v_mapped_cautions))
      -- Conservative mode for unmapped pains ("joint", "upper back", etc.)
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
      -- Exclude recently completed exercises
      AND (
        cardinality(v_recent) = 0
        OR (
          lower(e.id::text) <> ALL(v_recent)
          AND lower(e.source_id) <> ALL(v_recent)
        )
      )
      -- Beginner ceiling unless higher level explicitly passed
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

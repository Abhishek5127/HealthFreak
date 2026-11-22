-- ==============================================================================
-- HEALTHFREAK: ROLLBACK MIGRATION 010
-- Drops policies created in migration 010 and disables RLS on newly covered tables
-- STATUS: DRAFT / PENDING (DO NOT APPLY WITHOUT EXPLICIT USER INSTRUCTION "apply")
-- ==============================================================================

DO $$
DECLARE
  tbl TEXT;
  user_tables TEXT[] := ARRAY[
    'activity_logs',
    'call_attempts',
    'coach_recommendations',
    'conversation_messages',
    'conversation_sessions',
    'conversation_summaries',
    'data_retention_preferences',
    'exercise_feedback',
    'followup_responses',
    'habit_logs',
    'health_documents',
    'health_events',
    'lab_observations',
    'plan_adjustment_requests',
    'plan_item_logs',
    'plan_personalization_reasons',
    'plan_safety_reviews',
    'plan_versions',
    'sleep_logs',
    'unresolved_questions',
    'water_intake_logs'
  ];
  backend_only_tables TEXT[] := ARRAY[
    'meal_item_ingredients',
    'plan_items'
  ];
BEGIN
  -- 1. Drop user isolation policies
  FOREACH tbl IN ARRAY user_tables
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'user_isolation_' || tbl, tbl);
      EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY', tbl);
    END IF;
  END LOOP;

  -- 2. Disable RLS on backend-only tables
  FOREACH tbl IN ARRAY backend_only_tables
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
      EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY', tbl);
    END IF;
  END LOOP;

  -- 3. Drop public read policies and disable RLS on reference tables
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'food_reference_catalog') THEN
    DROP POLICY IF EXISTS public_read_food_catalog ON food_reference_catalog;
    ALTER TABLE food_reference_catalog DISABLE ROW LEVEL SECURITY;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'recipe_reference_profiles') THEN
    DROP POLICY IF EXISTS public_read_recipe_profiles ON recipe_reference_profiles;
    ALTER TABLE recipe_reference_profiles DISABLE ROW LEVEL SECURITY;
  END IF;
END $$;

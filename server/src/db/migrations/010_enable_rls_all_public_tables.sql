-- ==============================================================================
-- HEALTHFREAK: DATABASE SECURITY HARDENING - ALL PUBLIC TABLES RLS LOCKDOWN
-- Migration 010: Enable RLS and owner/read-only isolation on remaining 25 public tables
-- STATUS: DRAFT / PENDING (DO NOT APPLY WITHOUT EXPLICIT USER INSTRUCTION "apply")
-- ==============================================================================

DO $$
DECLARE
  tbl TEXT;
  -- Tables with user_id that require strict user isolation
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
  -- Backend-only tables (RLS enabled, zero policies = strict default deny for client/anon)
  backend_only_tables TEXT[] := ARRAY[
    'meal_item_ingredients',
    'plan_items'
  ];
BEGIN
  -- 1. Lock down user-owned tables
  FOREACH tbl IN ARRAY user_tables
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'user_isolation_' || tbl
      ) THEN
        EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (auth.uid()::text = user_id)', 'user_isolation_' || tbl, tbl);
        RAISE NOTICE 'Enabled RLS and created owner policy on %', tbl;
      END IF;
    END IF;
  END LOOP;

  -- 2. Lock down backend-only tables (zero policies = default deny)
  FOREACH tbl IN ARRAY backend_only_tables
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
      RAISE NOTICE 'Enabled RLS on backend-only table (default deny): %', tbl;
    END IF;
  END LOOP;

  -- 3. Public reference catalogs (read-only for all, write restricted to service_role)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'food_reference_catalog') THEN
    ALTER TABLE food_reference_catalog ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'food_reference_catalog' AND policyname = 'public_read_food_catalog') THEN
      CREATE POLICY public_read_food_catalog ON food_reference_catalog FOR SELECT USING (true);
      RAISE NOTICE 'Enabled RLS and read-only policy on food_reference_catalog';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'recipe_reference_profiles') THEN
    ALTER TABLE recipe_reference_profiles ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'recipe_reference_profiles' AND policyname = 'public_read_recipe_profiles') THEN
      CREATE POLICY public_read_recipe_profiles ON recipe_reference_profiles FOR SELECT USING (true);
      RAISE NOTICE 'Enabled RLS and read-only policy on recipe_reference_profiles';
    END IF;
  END IF;
END $$;

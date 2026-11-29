-- ==============================================================================
-- HEALTHFREAK: SECURITY HARDENING - REMOVE SYNTHETIC TEST USER RLS BACKDOOR
-- Migration 007: Drop every policy referencing 'usr_synthetic_alex' across all tables
-- STATUS: DRAFT / PENDING (DO NOT APPLY WITHOUT EXPLICIT USER INSTRUCTION "apply")
-- ==============================================================================

-- 1. DYNAMICALLY DROP ALL POLICIES MENTIONING 'usr_synthetic_alex'
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE (qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%')
      AND schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    RAISE NOTICE 'Dropped permissive backdoor policy: % on %.%', pol.policyname, pol.schemaname, pol.tablename;
  END LOOP;
END $$;

-- 2. RECREATE STRICT OWNER-ISOLATION POLICIES WHERE NONE REMAIN
DO $$
DECLARE
  tbl TEXT;
  tables_with_user_id TEXT[] := ARRAY[
    'daily_activity', 'daily_activity_logs', 'meals', 'meal_items', 'user_preferences',
    'user_consents', 'calls', 'call_notes', 'user_issues', 'daily_health_snapshots',
    'health_conditions', 'exercise_plans', 'scheduled_followups',
    'call_transcript_turns', 'call_extraction_jobs', 'issue_history',
    'app_messages', 'daily_checkins', 'follow_ups', 'scheduled_calls', 'user_goals'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables_with_user_id
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl AND cmd = 'ALL'
      ) THEN
        EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (auth.uid()::text = user_id)', 'user_isolation_' || tbl, tbl);
        RAISE NOTICE 'Created strict owner policy on %', tbl;
      END IF;
    END IF;
  END LOOP;

  -- Ensure profiles table has strict owner policies
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'profiles') THEN
    ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'SELECT') THEN
      CREATE POLICY user_read_own_profile ON profiles FOR SELECT USING (auth.uid()::text = id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'UPDATE') THEN
      CREATE POLICY user_update_own_profile ON profiles FOR UPDATE USING (auth.uid()::text = id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'INSERT') THEN
      CREATE POLICY user_insert_own_profile ON profiles FOR INSERT WITH CHECK (auth.uid()::text = id);
    END IF;
  END IF;
END $$;

-- 3. VERIFICATION QUERY: MUST RETURN 0 ROWS
SELECT schemaname, tablename, policyname, qual, with_check
FROM pg_policies
WHERE qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%';

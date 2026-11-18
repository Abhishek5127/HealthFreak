-- ==============================================================================
-- ROLLBACK MIGRATION 009: RELAX PROFILES CONSTRAINTS (RULE H2)
-- ==============================================================================

-- 1. Restore NOT NULL on profiles.name ONLY if no NULL rows exist
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE name IS NULL) THEN
    ALTER TABLE profiles ALTER COLUMN name SET NOT NULL;
    RAISE NOTICE 'Restored NOT NULL on profiles.name';
  ELSE
    RAISE WARNING 'Cannot restore NOT NULL on profiles.name: table contains rows with name IS NULL';
  END IF;
END $$;

-- 2. Restore default 170.0 on height_cm
ALTER TABLE profiles ALTER COLUMN height_cm SET DEFAULT 170.0;

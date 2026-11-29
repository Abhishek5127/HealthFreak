-- ==============================================================================
-- HEALTHFREAK: ROLLBACK FOR MIGRATION 011
-- ==============================================================================

-- 1. DROP HEALTH PERIOD SUMMARIES
DROP TABLE IF EXISTS health_period_summaries CASCADE;

-- 2. REVERT DAILY HEALTH SNAPSHOTS COLUMNS
ALTER TABLE daily_health_snapshots DROP COLUMN IF EXISTS weight_kg;
ALTER TABLE daily_health_snapshots DROP COLUMN IF EXISTS active_minutes;
ALTER TABLE daily_health_snapshots DROP COLUMN IF EXISTS mood;

-- 3. REVERT PROFILES COLUMNS
ALTER TABLE profiles DROP COLUMN IF EXISTS weight_kg;
ALTER TABLE profiles DROP COLUMN IF EXISTS target_weight_kg;
ALTER TABLE profiles DROP COLUMN IF EXISTS diet_type;
ALTER TABLE profiles DROP COLUMN IF EXISTS activity_level;
ALTER TABLE profiles DROP COLUMN IF EXISTS water_goal_ml;
ALTER TABLE profiles ALTER COLUMN height_cm SET DEFAULT 170.0;

-- ==============================================================================
-- ROLLBACK MIGRATION 006: ISSUE HISTORY & MEMORY HYGIENE
-- ==============================================================================

DROP TABLE IF EXISTS issue_history CASCADE;
ALTER TABLE scheduled_followups DROP COLUMN IF EXISTS issue_id;
ALTER TABLE health_conditions DROP COLUMN IF EXISTS source_issue_id;
ALTER TABLE exercise_plans DROP COLUMN IF EXISTS constraint_issue_ids;
ALTER TABLE exercise_plans DROP COLUMN IF EXISTS is_stale;

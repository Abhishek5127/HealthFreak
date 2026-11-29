-- ==============================================================================
-- ROLLBACK MIGRATION 007: REMOVE SYNTHETIC ALEX RLS BACKDOOR
-- Note: A rollback here preserves strict isolation and does NOT reintroduce backdoor policies.
-- ==============================================================================

-- Re-verification that zero policies contain backdoor references
SELECT schemaname, tablename, policyname
FROM pg_policies
WHERE qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%';

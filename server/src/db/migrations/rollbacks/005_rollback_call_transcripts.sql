-- ==============================================================================
-- ROLLBACK MIGRATION 005: CALL TRANSCRIPTS AND POST-CALL EXTRACTION
-- ==============================================================================

DROP TABLE IF EXISTS call_extraction_jobs CASCADE;
DROP TABLE IF EXISTS call_transcript_turns CASCADE;
ALTER TABLE calls DROP COLUMN IF EXISTS key_takeaways;
ALTER TABLE calls DROP COLUMN IF EXISTS summary;

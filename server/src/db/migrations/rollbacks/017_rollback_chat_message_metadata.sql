-- ==============================================================================
-- Rollback Migration 017: Remove metadata column from conversation_messages
-- ==============================================================================

ALTER TABLE public.conversation_messages
  DROP COLUMN IF EXISTS metadata;

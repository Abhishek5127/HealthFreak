-- ==============================================================================
-- HEALTHFREAK: PERSISTENT CHAT MESSAGE METADATA (WORKOUT CARDS & SUGGESTIONS)
-- Migration 017:
--   Add JSONB metadata column to conversation_messages so AI-generated workout
--   cards, action links, and follow-up suggestions persist across restarts.
-- Additive and reversible. See rollbacks/017_rollback_chat_message_metadata.sql
-- ==============================================================================

ALTER TABLE public.conversation_messages
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

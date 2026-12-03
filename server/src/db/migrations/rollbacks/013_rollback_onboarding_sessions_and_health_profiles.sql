-- ==============================================================================
-- HEALTHFREAK: ROLLBACK FOR MIGRATION 013
-- Reverses 013_onboarding_sessions_and_health_profiles.sql cleanly.
-- ==============================================================================

DROP FUNCTION IF EXISTS public.commit_onboarding_health_profile(TEXT, INTEGER, JSONB);

DROP POLICY IF EXISTS "health_profiles_owner_select_only" ON public.health_profiles;
DROP POLICY IF EXISTS "onboarding_sessions_owner_select_only" ON public.onboarding_sessions;

DROP TABLE IF EXISTS public.health_profiles CASCADE;
DROP TABLE IF EXISTS public.onboarding_sessions CASCADE;

ALTER TABLE public.calls DROP COLUMN IF EXISTS call_mode;

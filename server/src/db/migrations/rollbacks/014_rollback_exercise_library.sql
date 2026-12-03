-- ==============================================================================
-- Rollback 014: Exercise Library, Search Aliases, and Query Functions
-- Run only intentionally to reverse Migration 014.
-- ==============================================================================

DROP FUNCTION IF EXISTS public.recommend_exercises(TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT[], TEXT[], INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.search_exercises(TEXT, JSONB, INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public._resolve_exercise_alias(TEXT);

DROP POLICY IF EXISTS "search_aliases_authenticated_select" ON public.search_aliases;
DROP POLICY IF EXISTS "exercises_authenticated_select" ON public.exercises;

DROP TABLE IF EXISTS public.search_aliases;
DROP TABLE IF EXISTS public.exercises;

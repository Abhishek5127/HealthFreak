-- ==============================================================================
-- Rollback 015: Workout Activities & Gym/Home Profile Columns
-- ==============================================================================

DROP POLICY IF EXISTS "workout_activities_owner_update" ON public.workout_activities;
DROP POLICY IF EXISTS "workout_activities_owner_select" ON public.workout_activities;
DROP TABLE IF EXISTS public.workout_activities;

ALTER TABLE public.profiles DROP COLUMN IF EXISTS workout_equipment;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS workout_location;

UPDATE public.exercises
SET is_active = TRUE, updated_at = NOW()
WHERE needs_review = TRUE AND is_active = FALSE;

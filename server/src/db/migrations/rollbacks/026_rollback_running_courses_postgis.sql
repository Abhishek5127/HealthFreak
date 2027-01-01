-- Rollback Migration 026: Running Course & Track Finder objects

DROP FUNCTION IF EXISTS public.get_nearby_courses(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION);
DROP FUNCTION IF EXISTS public.get_running_courses(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION);
DROP FUNCTION IF EXISTS public.is_running_admin();

DROP TABLE IF EXISTS public.segment_visits;
DROP TABLE IF EXISTS public.recorded_runs;
DROP TABLE IF EXISTS public.curated_courses;
DROP TABLE IF EXISTS public.running_user_settings;
DROP TABLE IF EXISTS public.running_admins;
DROP TABLE IF EXISTS public.osm_spots;
DROP TABLE IF EXISTS public.osm_candidate_segments;
DROP TABLE IF EXISTS public.osm_courses;

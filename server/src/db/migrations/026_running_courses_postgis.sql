-- ==============================================================================
-- HEALTHFREAK: RUNNING COURSE & TRACK FINDER (POSTGIS + RLS + COMMUNITY VISITS)
-- Migration 026 (strictly additive; alters zero existing tables/data)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. OSM-DERIVED TABLES (populated offline by tools/osm-import; read via RPCs only)

CREATE TABLE IF NOT EXISTS public.osm_courses (
  id TEXT PRIMARY KEY,
  osm_type TEXT NOT NULL CHECK (osm_type IN ('way', 'relation', 'area')),
  osm_id BIGINT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('track', 'route', 'park')),
  name TEXT,
  surface TEXT,
  highway TEXT,
  zone_key TEXT NOT NULL,
  place_hint TEXT,
  component_key TEXT,
  length_m DOUBLE PRECISION NOT NULL CHECK (length_m >= 0),
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  geom geometry(LineString, 4326) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_osm_courses_no_banned_highway CHECK (
    highway IS NULL OR lower(highway) NOT IN (
      'motorway', 'trunk', 'motorway_link', 'trunk_link', 'construction', 'proposed'
    )
  )
);

CREATE TABLE IF NOT EXISTS public.osm_candidate_segments (
  id TEXT PRIMARY KEY,
  osm_way_id BIGINT NOT NULL,
  segment_index INTEGER NOT NULL CHECK (segment_index >= 0),
  area_key TEXT NOT NULL,
  zone_key TEXT NOT NULL,
  name TEXT,
  highway TEXT NOT NULL CHECK (
    lower(highway) IN (
      'footway', 'path', 'pedestrian', 'track', 'cycleway',
      'living_street', 'residential', 'unclassified', 'service',
      'tertiary', 'secondary', 'primary'
    )
  ),
  surface TEXT,
  length_m DOUBLE PRECISION NOT NULL CHECK (length_m > 0 AND length_m <= 165),
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  geom geometry(LineString, 4326) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.osm_spots (
  id TEXT PRIMARY KEY,
  osm_type TEXT NOT NULL,
  osm_id BIGINT NOT NULL,
  name TEXT,
  spot_kind TEXT NOT NULL,
  zone_key TEXT NOT NULL,
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  geom geometry(Point, 4326) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. APP / COMMUNITY TABLES (kept strictly separate so OSM re-imports preserve them)

CREATE TABLE IF NOT EXISTS public.running_admins (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  granted_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.running_user_settings (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  help_improve_routes BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.curated_courses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  surface TEXT NOT NULL DEFAULT 'Mixed',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  source_kind TEXT NOT NULL DEFAULT 'admin_draw' CHECK (source_kind IN ('admin_draw', 'admin_run', 'user_suggestion')),
  submitted_by TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  length_m DOUBLE PRECISION NOT NULL CHECK (length_m > 0),
  place_hint TEXT,
  geom geometry(LineString, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.recorded_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id TEXT,
  course_name TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  distance_m DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (distance_m >= 0),
  avg_pace_sec_per_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  calories_burned INTEGER NOT NULL DEFAULT 0,
  elevation_gain_m INTEGER NOT NULL DEFAULT 0,
  opt_in_contributed BOOLEAN NOT NULL DEFAULT FALSE,
  raw_geom geometry(LineString, 4326) NOT NULL,
  trimmed_geom geometry(LineString, 4326),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.segment_visits (
  segment_id TEXT NOT NULL REFERENCES public.osm_candidate_segments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  visit_month DATE NOT NULL,
  covered_ratio DOUBLE PRECISION NOT NULL DEFAULT 1.0 CHECK (covered_ratio >= 0.5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (segment_id, user_id, visit_month)
);

-- 3. SPATIAL (GiST) & LOOKUP INDEXES

CREATE INDEX IF NOT EXISTS idx_osm_courses_geom
  ON public.osm_courses USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_osm_courses_component
  ON public.osm_courses (component_key) WHERE component_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_osm_courses_zone_tier
  ON public.osm_courses (zone_key, tier);

CREATE INDEX IF NOT EXISTS idx_osm_candidate_segments_geom
  ON public.osm_candidate_segments USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_osm_candidate_segments_area
  ON public.osm_candidate_segments (area_key, osm_way_id);

CREATE INDEX IF NOT EXISTS idx_osm_spots_geom
  ON public.osm_spots USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_curated_courses_geom
  ON public.curated_courses USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_curated_courses_status
  ON public.curated_courses (status);

CREATE INDEX IF NOT EXISTS idx_recorded_runs_raw_geom
  ON public.recorded_runs USING GIST (raw_geom);
CREATE INDEX IF NOT EXISTS idx_recorded_runs_user_created
  ON public.recorded_runs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_segment_visits_month_seg
  ON public.segment_visits (visit_month DESC, segment_id);
CREATE INDEX IF NOT EXISTS idx_segment_visits_user
  ON public.segment_visits (user_id);

-- 4. ADMIN CHECK HELPER (ENFORCED IN RLS POLICIES)

CREATE OR REPLACE FUNCTION public.is_running_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.running_admins WHERE user_id = auth.uid()::text
  );
$$;

REVOKE ALL ON FUNCTION public.is_running_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_running_admin() TO authenticated, service_role;

-- 5. VIEWPORT GEOJSON RPC (min zoom 11, simplify by zoom, cap 1500, NO user IDs)

CREATE OR REPLACE FUNCTION public.get_running_courses(
  min_lng DOUBLE PRECISION,
  min_lat DOUBLE PRECISION,
  max_lng DOUBLE PRECISION,
  max_lat DOUBLE PRECISION,
  zoom DOUBLE PRECISION
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  bbox geometry;
  simplify_tol DOUBLE PRECISION;
  features_json JSONB;
BEGIN
  IF zoom IS NULL OR zoom < 11 THEN
    RETURN jsonb_build_object('type', 'FeatureCollection', 'features', '[]'::jsonb);
  END IF;

  bbox := ST_MakeEnvelope(
    LEAST(min_lng, max_lng),
    LEAST(min_lat, max_lat),
    GREATEST(min_lng, max_lng),
    GREATEST(min_lat, max_lat),
    4326
  );

  simplify_tol := CASE
    WHEN zoom >= 16 THEN 0.00003
    WHEN zoom >= 14 THEN 0.00010
    WHEN zoom >= 12 THEN 0.00025
    ELSE 0.00045
  END;

  WITH visible_popular AS (
    SELECT
      s.id,
      s.name,
      s.highway,
      s.surface,
      s.length_m,
      s.geom,
      COUNT(DISTINCT v.user_id)::integer AS distinct_users
    FROM public.osm_candidate_segments s
    JOIN public.segment_visits v
      ON v.segment_id = s.id
     AND v.visit_month >= date_trunc('month', (NOW() - INTERVAL '365 days'))::date
    WHERE s.geom && bbox
      AND lower(s.highway) NOT IN (
        'motorway', 'trunk', 'motorway_link', 'trunk_link', 'construction', 'proposed'
      )
    GROUP BY s.id, s.name, s.highway, s.surface, s.length_m, s.geom
    HAVING COUNT(DISTINCT v.user_id) >= CASE
      WHEN lower(s.highway) IN ('primary', 'secondary') THEN 5
      ELSE 3
    END
  ),
  combined AS (
    -- Priority 1: Admin-approved curated courses
    SELECT
      1 AS prio,
      c.id,
      c.name,
      'verified'::text AS tier,
      COALESCE(c.surface, 'Mixed') AS surface,
      c.length_m,
      10 AS distinct_users,
      'course'::text AS feature_kind,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(c.geom, simplify_tol), 6)::jsonb AS geometry
    FROM public.curated_courses c
    WHERE c.status = 'approved'
      AND c.geom && bbox

    UNION ALL

    -- Priority 2: OSM tracks, route relation members, and connected park paths
    SELECT
      CASE o.tier WHEN 'track' THEN 2 WHEN 'route' THEN 3 ELSE 4 END AS prio,
      o.id,
      COALESCE(NULLIF(TRIM(o.name), ''), CASE o.tier
        WHEN 'track' THEN 'Running Track'
        WHEN 'route' THEN 'Running Route'
        ELSE 'Park Path'
      END) AS name,
      o.tier,
      COALESCE(o.surface, '') AS surface,
      o.length_m,
      0 AS distinct_users,
      'course'::text AS feature_kind,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(o.geom, simplify_tol), 6)::jsonb AS geometry
    FROM public.osm_courses o
    WHERE o.geom && bbox
      AND COALESCE(lower(o.highway), '') NOT IN (
        'motorway', 'trunk', 'motorway_link', 'trunk_link', 'construction', 'proposed'
      )

    UNION ALL

    -- Priority 3: Community-popular segments (3+ / 5+ distinct runners in 365d)
    SELECT
      5 AS prio,
      vp.id,
      COALESCE(NULLIF(TRIM(vp.name), ''), 'Popular Running Segment') AS name,
      'popular'::text AS tier,
      COALESCE(vp.surface, '') AS surface,
      vp.length_m,
      vp.distinct_users,
      'course'::text AS feature_kind,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(vp.geom, simplify_tol), 6)::jsonb AS geometry
    FROM visible_popular vp

    UNION ALL

    -- Priority 4: Running ground spots (markers only, never invented lines)
    SELECT
      6 AS prio,
      sp.id,
      COALESCE(NULLIF(TRIM(sp.name), ''), 'Running ground') AS name,
      'spot'::text AS tier,
      sp.spot_kind AS surface,
      0::double precision AS length_m,
      0 AS distinct_users,
      'spot'::text AS feature_kind,
      ST_AsGeoJSON(sp.geom, 6)::jsonb AS geometry
    FROM public.osm_spots sp
    WHERE sp.geom && bbox
  ),
  limited AS (
    SELECT *
    FROM combined
    WHERE geometry IS NOT NULL
    ORDER BY prio ASC, length_m DESC
    LIMIT 1500
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'type', 'Feature',
        'id', l.id,
        'properties', jsonb_build_object(
          'id', l.id,
          'name', l.name,
          'tier', l.tier,
          'surface', l.surface,
          'length_m', ROUND(l.length_m::numeric, 1),
          'distinct_users', l.distinct_users,
          'feature_kind', l.feature_kind
        ),
        'geometry', l.geometry
      )
    ),
    '[]'::jsonb
  )
  INTO features_json
  FROM limited l;

  RETURN jsonb_build_object(
    'type', 'FeatureCollection',
    'features', features_json
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_running_courses(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_running_courses(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated, service_role;

-- 6. NEARBY GROUPED COURSES RPC (connected grouping, unnamed fallback name, NO user IDs)

CREATE OR REPLACE FUNCTION public.get_nearby_courses(
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  radius_m DOUBLE PRECISION DEFAULT 10000,
  min_len_m DOUBLE PRECISION DEFAULT 0,
  max_len_m DOUBLE PRECISION DEFAULT NULL
)
RETURNS TABLE (
  id TEXT,
  name TEXT,
  tier TEXT,
  surface TEXT,
  length_m DOUBLE PRECISION,
  distance_m DOUBLE PRECISION,
  min_lng DOUBLE PRECISION,
  min_lat DOUBLE PRECISION,
  max_lng DOUBLE PRECISION,
  max_lat DOUBLE PRECISION,
  distinct_users INTEGER,
  geojson JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
  WITH origin AS (
    SELECT
      ST_SetSRID(ST_MakePoint(lng, lat), 4326) AS pt_geom,
      ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography AS pt_geog,
      LEAST(GREATEST(COALESCE(radius_m, 10000), 100), 50000) AS eff_radius_m
  ),
  grouped_osm AS (
    SELECT
      MIN(o.id) AS id,
      COALESCE(
        NULLIF(MAX(NULLIF(TRIM(o.name), '')), ''),
        NULLIF(MAX(NULLIF(TRIM(o.place_hint), '')), '')
      ) AS raw_name,
      MAX(o.place_hint) AS place_hint,
      (ARRAY_AGG(o.tier ORDER BY CASE o.tier WHEN 'track' THEN 1 WHEN 'route' THEN 2 ELSE 3 END))[1] AS tier,
      COALESCE(MAX(NULLIF(TRIM(o.surface), '')), '') AS surface,
      ST_CollectionExtract(ST_Collect(o.geom), 2) AS geom,
      SUM(o.length_m) AS total_length_m,
      0 AS distinct_users
    FROM public.osm_courses o, origin
    WHERE ST_DWithin(o.geom::geography, origin.pt_geog, origin.eff_radius_m)
      AND COALESCE(lower(o.highway), '') NOT IN (
        'motorway', 'trunk', 'motorway_link', 'trunk_link', 'construction', 'proposed'
      )
    GROUP BY COALESCE(o.component_key, o.id)
  ),
  visible_popular AS (
    SELECT
      s.id,
      s.area_key,
      s.osm_way_id,
      s.name,
      s.surface,
      s.geom,
      s.length_m,
      COUNT(DISTINCT v.user_id)::integer AS distinct_users
    FROM public.osm_candidate_segments s
    JOIN public.segment_visits v
      ON v.segment_id = s.id
     AND v.visit_month >= date_trunc('month', (NOW() - INTERVAL '365 days'))::date
    CROSS JOIN origin
    WHERE ST_DWithin(s.geom::geography, origin.pt_geog, origin.eff_radius_m)
      AND lower(s.highway) NOT IN (
        'motorway', 'trunk', 'motorway_link', 'trunk_link', 'construction', 'proposed'
      )
    GROUP BY s.id, s.area_key, s.osm_way_id, s.name, s.surface, s.geom, s.length_m
    HAVING COUNT(DISTINCT v.user_id) >= CASE
      WHEN lower(s.highway) IN ('primary', 'secondary') THEN 5
      ELSE 3
    END
  ),
  clustered_popular AS (
    SELECT
      vp.*,
      ST_ClusterDBSCAN(vp.geom, eps := 0.00025, minpoints := 1) OVER () AS cid
    FROM visible_popular vp
  ),
  grouped_popular AS (
    SELECT
      'pop_' || MIN(cp.id) AS id,
      MAX(NULLIF(TRIM(cp.name), '')) AS raw_name,
      INITCAP(MAX(cp.area_key)) AS place_hint,
      'popular'::text AS tier,
      COALESCE(MAX(NULLIF(TRIM(cp.surface), '')), 'Street') AS surface,
      ST_CollectionExtract(ST_Collect(cp.geom), 2) AS geom,
      SUM(cp.length_m) AS total_length_m,
      MAX(cp.distinct_users)::integer AS distinct_users
    FROM clustered_popular cp
    GROUP BY cp.cid
  ),
  grouped_verified AS (
    SELECT
      c.id,
      NULLIF(TRIM(c.name), '') AS raw_name,
      c.place_hint,
      'verified'::text AS tier,
      COALESCE(NULLIF(TRIM(c.surface), ''), 'Mixed') AS surface,
      c.geom AS geom,
      c.length_m AS total_length_m,
      10 AS distinct_users
    FROM public.curated_courses c, origin
    WHERE c.status = 'approved'
      AND ST_DWithin(c.geom::geography, origin.pt_geog, origin.eff_radius_m)
  ),
  all_courses AS (
    SELECT * FROM grouped_verified
    UNION ALL
    SELECT * FROM grouped_osm
    UNION ALL
    SELECT * FROM grouped_popular
  ),
  named_courses AS (
    SELECT
      ac.id,
      COALESCE(
        ac.raw_name,
        CASE ac.tier
          WHEN 'track' THEN 'Running track near ' || COALESCE(NULLIF(TRIM(ac.place_hint), ''), NULLIF(TRIM(ns.spot_name), ''), 'nearby area')
          WHEN 'park' THEN 'Park loop near ' || COALESCE(NULLIF(TRIM(ac.place_hint), ''), NULLIF(TRIM(ns.spot_name), ''), 'nearby park')
          WHEN 'route' THEN 'Running route near ' || COALESCE(NULLIF(TRIM(ac.place_hint), ''), NULLIF(TRIM(ns.spot_name), ''), 'nearby trail')
          WHEN 'popular' THEN 'Popular run near ' || COALESCE(NULLIF(TRIM(ac.place_hint), ''), NULLIF(TRIM(ns.spot_name), ''), 'neighborhood')
          ELSE 'Verified running course'
        END
      ) AS name,
      ac.tier,
      ac.surface,
      ROUND(ac.total_length_m::numeric, 1)::double precision AS length_m,
      ROUND(ST_Distance(ac.geom::geography, origin.pt_geog)::numeric, 1)::double precision AS distance_m,
      ST_XMin(ac.geom) AS min_lng,
      ST_YMin(ac.geom) AS min_lat,
      ST_XMax(ac.geom) AS max_lng,
      ST_YMax(ac.geom) AS max_lat,
      ac.distinct_users,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(ac.geom, 0.00004), 6)::jsonb AS geojson
    FROM all_courses ac
    CROSS JOIN origin
    LEFT JOIN LATERAL (
      SELECT sp.name AS spot_name
      FROM public.osm_spots sp
      WHERE NULLIF(TRIM(sp.name), '') IS NOT NULL
      ORDER BY sp.geom <-> ST_Centroid(ac.geom)
      LIMIT 1
    ) ns ON TRUE
    WHERE ac.total_length_m >= COALESCE(min_len_m, 0)
      AND (max_len_m IS NULL OR ac.total_length_m <= max_len_m)
  )
  SELECT *
  FROM named_courses
  ORDER BY distance_m ASC
  LIMIT 60;
$$;

REVOKE ALL ON FUNCTION public.get_nearby_courses(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_nearby_courses(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated, service_role;

-- 7. STRICT ROW-LEVEL SECURITY (RLS) POLICIES

ALTER TABLE public.osm_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.osm_candidate_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.osm_spots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.running_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.running_user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curated_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recorded_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.segment_visits ENABLE ROW LEVEL SECURITY;

-- osm_courses / osm_candidate_segments / osm_spots: NO direct client table read policies (clients use RPCs only)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.osm_courses, public.osm_candidate_segments, public.osm_spots, public.segment_visits, public.recorded_runs, public.curated_courses, public.running_user_settings, public.running_admins FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.osm_courses, public.osm_candidate_segments, public.osm_spots, public.segment_visits FROM authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.recorded_runs, public.running_user_settings, public.curated_courses TO authenticated;
    GRANT SELECT ON TABLE public.running_admins TO authenticated;
    GRANT DELETE ON TABLE public.segment_visits TO authenticated;
  END IF;
END $$;

-- running_admins: users can read only their own admin flag; only SQL superuser/service_role writes
DROP POLICY IF EXISTS running_admins_read_own ON public.running_admins;
CREATE POLICY running_admins_read_own ON public.running_admins
  FOR SELECT TO authenticated
  USING (auth.uid()::text = user_id);

-- running_user_settings: strict owner isolation (default opt-in is FALSE)
DROP POLICY IF EXISTS running_user_settings_owner_all ON public.running_user_settings;
CREATE POLICY running_user_settings_owner_all ON public.running_user_settings
  FOR ALL TO authenticated
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

-- recorded_runs: strict owner isolation (second user can NEVER read first user's traces)
DROP POLICY IF EXISTS recorded_runs_owner_all ON public.recorded_runs;
CREATE POLICY recorded_runs_owner_all ON public.recorded_runs
  FOR ALL TO authenticated
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

-- segment_visits: NO SELECT for authenticated clients (only owner DELETE on opt-out; service_role/RPC aggregates)
DROP POLICY IF EXISTS segment_visits_owner_delete ON public.segment_visits;
CREATE POLICY segment_visits_owner_delete ON public.segment_visits
  FOR DELETE TO authenticated
  USING (auth.uid()::text = user_id);

-- curated_courses:
--   * Users can read only their own submissions (and approved metadata via RPCs; admins read all)
--   * Users can insert ONLY pending suggestions attributed to themselves
--   * ONLY admins (verified via public.is_running_admin()) can insert approved courses, approve/reject/edit, or delete
DROP POLICY IF EXISTS curated_courses_select_own_or_admin ON public.curated_courses;
CREATE POLICY curated_courses_select_own_or_admin ON public.curated_courses
  FOR SELECT TO authenticated
  USING (auth.uid()::text = submitted_by OR public.is_running_admin());

DROP POLICY IF EXISTS curated_courses_insert_suggestion_or_admin ON public.curated_courses;
CREATE POLICY curated_courses_insert_suggestion_or_admin ON public.curated_courses
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_running_admin()
    OR (
      status = 'pending'
      AND source_kind = 'user_suggestion'
      AND auth.uid()::text = submitted_by
    )
  );

DROP POLICY IF EXISTS curated_courses_update_admin_only ON public.curated_courses;
CREATE POLICY curated_courses_update_admin_only ON public.curated_courses
  FOR UPDATE TO authenticated
  USING (public.is_running_admin())
  WITH CHECK (public.is_running_admin());

DROP POLICY IF EXISTS curated_courses_delete_admin_only ON public.curated_courses;
CREATE POLICY curated_courses_delete_admin_only ON public.curated_courses
  FOR DELETE TO authenticated
  USING (public.is_running_admin());

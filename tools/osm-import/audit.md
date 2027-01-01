# Offline OSM Running Course Import Audit

- **Generated (UTC):** 2027-01-01 17:30:14 UTC
- **Mode:** Live Supabase Upsert
- **Zones:** northern-zone
- **Zone totals imported:** `osm_courses` = 12694 (track=133, route=3221, park=9340), `osm_spots` = 10406, `osm_candidate_segments` (<= 150 m) = 34070
- **Estimated import footprint:** 27.94 MB | **Projected total DB size:** 70.77 MB (abort limit: 350 MB / Supabase free cap: 500 MB)

## Per-Town Feature Counts (10 km radius)

| Town | Verified Coords | Track | Route | Park | Running Ground Spots | Candidate Segments (hidden) |
|------|-----------------|-------|-------|------|----------------------|-----------------------------|
| Bijainagar | (25.93, 74.64) | 0 | 0 | 0 | 4 | 2797 |
| Gulabpura | (25.9, 74.67) | 0 | 0 | 0 | 4 | 2686 |
| Beawar | (26.1, 74.32) | 0 | 0 | 0 | 0 | 6711 |
| Ajmer | (26.45, 74.64) | 1 | 0 | 10 | 65 | 22629 |

## PostgreSQL Table & Database Sizes

| Object | Size |
|--------|------|
| `public.osm_courses` | 13 MB |
| `public.osm_candidate_segments` | 13 MB |
| `public.osm_spots` | 3048 kB |
| `public.curated_courses` | 32 kB |
| `public.segment_visits` | 32 kB |
| `public.recorded_runs` | 32 kB |
| **Total Database** | **72 MB** |

# HealthFreak Offline OSM Importer

Processes regional Geofabrik India `.osm.pbf` extracts offline on Windows, applies the strict default-deny running course rules from `src/features/running/running_courses_config.json`, clusters park paths (`>= 200 m`), splits candidate roads around configured towns into `<= 150 m` segments, verifies projected database size stays under `350 MB`, writes `audit.md`, and performs idempotent upserts into Supabase PostGIS.

## Prerequisites (Windows)

- Python 3.11+
- Apply database migration `server/src/db/migrations/026_running_courses_postgis.sql` first.
- Set `DATABASE_URL` (use the Supabase pooler or direct session URI, never committed to git).

## Setup (PowerShell)

```powershell
cd tools\osm-import
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
```

## Run Unit Tests (Python classifier)

```powershell
.\.venv\Scripts\python.exe -m unittest test_classifier.py
```

## Dry Run + Size Audit (No Database Writes)

```powershell
.\.venv\Scripts\python.exe importer.py --dry-run
```

## Live Idempotent Import (Default: `northern-zone`)

```powershell
$env:DATABASE_URL="postgresql://postgres.<ref>:<password>@<host>:5432/postgres"
.\.venv\Scripts\python.exe importer.py
```

### Additional Zones (e.g. Gujarat in `western-zone`)

```powershell
.\.venv\Scripts\python.exe importer.py --zones northern-zone,western-zone
```

Re-running is safe and idempotent: it updates OSM-derived tables (`osm_courses`, `osm_candidate_segments`, `osm_spots`) without deleting or overwriting `curated_courses` or `segment_visits`.

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List

REPO_ROOT = Path(__file__).resolve().parents[2]
SHARED_CONFIG_PATH = REPO_ROOT / "src" / "features" / "running" / "running_courses_config.json"

with SHARED_CONFIG_PATH.open("r", encoding="utf-8") as fh:
    SHARED_RULES: Dict = json.load(fh)


@dataclass(frozen=True)
class ZoneConfig:
    key: str
    label: str
    pbf_url: str
    poly_url: str
    expected_region_names: tuple[str, ...]


@dataclass(frozen=True)
class CandidateAreaConfig:
    key: str
    name: str
    state: str
    zone_key: str
    lat: float
    lng: float
    radius_km: float


GEOFABRIK_INDIA_ZONES: Dict[str, ZoneConfig] = {
    "northern-zone": ZoneConfig(
        key="northern-zone",
        label="India Northern Zone (includes Rajasthan)",
        pbf_url="https://download.geofabrik.de/asia/india/northern-zone-latest.osm.pbf",
        poly_url="https://download.geofabrik.de/asia/india/northern-zone.poly",
        expected_region_names=("Rajasthan", "Delhi", "Haryana", "Punjab", "Himachal Pradesh", "Uttarakhand", "Jammu and Kashmir", "Ladakh", "Chandigarh"),
    ),
    "western-zone": ZoneConfig(
        key="western-zone",
        label="India Western Zone (includes Gujarat & Maharashtra)",
        pbf_url="https://download.geofabrik.de/asia/india/western-zone-latest.osm.pbf",
        poly_url="https://download.geofabrik.de/asia/india/western-zone.poly",
        expected_region_names=("Gujarat", "Maharashtra", "Goa", "Dadra and Nagar Haveli and Daman and Diu"),
    ),
    "central-zone": ZoneConfig(
        key="central-zone",
        label="India Central Zone",
        pbf_url="https://download.geofabrik.de/asia/india/central-zone-latest.osm.pbf",
        poly_url="https://download.geofabrik.de/asia/india/central-zone.poly",
        expected_region_names=("Madhya Pradesh", "Chhattisgarh", "Uttar Pradesh"),
    ),
    "southern-zone": ZoneConfig(
        key="southern-zone",
        label="India Southern Zone",
        pbf_url="https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf",
        poly_url="https://download.geofabrik.de/asia/india/southern-zone.poly",
        expected_region_names=("Karnataka", "Tamil Nadu", "Kerala", "Andhra Pradesh", "Telangana", "Puducherry"),
    ),
    "eastern-zone": ZoneConfig(
        key="eastern-zone",
        label="India Eastern Zone",
        pbf_url="https://download.geofabrik.de/asia/india/eastern-zone-latest.osm.pbf",
        poly_url="https://download.geofabrik.de/asia/india/eastern-zone.poly",
        expected_region_names=("West Bengal", "Bihar", "Odisha", "Jharkhand"),
    ),
}

# Candidate road areas imported cleanly at <= 150m granularity within 10km radius
DEFAULT_CANDIDATE_AREAS: List[CandidateAreaConfig] = [
    CandidateAreaConfig(
        key="bijainagar",
        name="Bijainagar",
        state="Rajasthan",
        zone_key="northern-zone",
        lat=25.93,
        lng=74.64,
        radius_km=float(SHARED_RULES["candidateAreaRadiusKm"]),
    ),
    CandidateAreaConfig(
        key="gulabpura",
        name="Gulabpura",
        state="Rajasthan",
        zone_key="northern-zone",
        lat=25.90,
        lng=74.67,
        radius_km=float(SHARED_RULES["candidateAreaRadiusKm"]),
    ),
    CandidateAreaConfig(
        key="beawar",
        name="Beawar",
        state="Rajasthan",
        zone_key="northern-zone",
        lat=26.10,
        lng=74.32,
        radius_km=float(SHARED_RULES["candidateAreaRadiusKm"]),
    ),
    CandidateAreaConfig(
        key="ajmer",
        name="Ajmer",
        state="Rajasthan",
        zone_key="northern-zone",
        lat=26.45,
        lng=74.64,
        radius_km=float(SHARED_RULES["candidateAreaRadiusKm"]),
    ),
]

# Reference coordinates used to assert Geofabrik boundary mapping even when a zone has 0 candidate towns configured
ZONE_REFERENCE_CHECKS: Dict[str, tuple[str, float, float]] = {
    "northern-zone": ("Jaipur (Rajasthan)", 26.9124, 75.7873),
    "western-zone": ("Ahmedabad (Gujarat)", 23.0225, 72.5714),
}


def get_configured_zone_keys() -> List[str]:
    env_val = os.getenv("OSM_IMPORT_ZONES", "").strip()
    if env_val:
        keys = [z.strip() for z in env_val.split(",") if z.strip()]
        for k in keys:
            if k not in GEOFABRIK_INDIA_ZONES:
                raise ValueError(f"Unknown Geofabrik India zone '{k}'. Valid: {sorted(GEOFABRIK_INDIA_ZONES.keys())}")
        return keys
    return ["northern-zone"]

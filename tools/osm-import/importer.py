from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

import osmium
import psycopg
import requests
from shapely import from_wkb
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.strtree import STRtree

from classifier import (
    ClassifyContext,
    classify,
    is_candidate_road,
    is_running_ground_spot,
)
from config import (
    DEFAULT_CANDIDATE_AREAS,
    GEOFABRIK_INDIA_ZONES,
    REPO_ROOT,
    SHARED_RULES,
    ZONE_REFERENCE_CHECKS,
    CandidateAreaConfig,
    ZoneConfig,
    get_configured_zone_keys,
)

DATA_DIR = Path(__file__).resolve().parent / "data"
AUDIT_PATH = Path(__file__).resolve().parent / "audit.md"
MAX_SEG_METERS = float(SHARED_RULES["candidateSegmentMaxMeters"])
MIN_PARK_GROUP_METERS = float(SHARED_RULES["minParkConnectedGroupMeters"])
ABORT_DB_MB = float(SHARED_RULES["projectedDbAbortMb"])


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def polyline_length_m(coords: Sequence[Tuple[float, float]]) -> float:
    if len(coords) < 2:
        return 0.0
    total = 0.0
    for i in range(1, len(coords)):
        total += haversine_m(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
    return total


def split_polyline_max_meters(
    coords: Sequence[Tuple[float, float]],
    max_meters: float = MAX_SEG_METERS,
) -> List[Tuple[List[Tuple[float, float]], float]]:
    """Splits a polyline cleanly into sequential segments each <= max_meters."""
    if len(coords) < 2:
        return []
    out: List[Tuple[List[Tuple[float, float]], float]] = []
    cur: List[Tuple[float, float]] = [coords[0]]
    cur_len = 0.0

    for i in range(1, len(coords)):
        p_prev = cur[-1]
        p_next = coords[i]
        seg_len = haversine_m(p_prev[0], p_prev[1], p_next[0], p_next[1])
        if seg_len <= 0.05:
            continue

        remaining_dist = seg_len
        start_pt = p_prev
        while cur_len + remaining_dist > max_meters:
            needed = max(0.5, max_meters - cur_len)
            ratio = min(1.0, max(0.0, needed / remaining_dist))
            mid = (
                start_pt[0] + (p_next[0] - start_pt[0]) * ratio,
                start_pt[1] + (p_next[1] - start_pt[1]) * ratio,
            )
            cur.append(mid)
            seg_total = polyline_length_m(cur)
            if seg_total >= 1.0:
                out.append((cur, round(seg_total, 2)))
            cur = [mid]
            cur_len = 0.0
            start_pt = mid
            remaining_dist = haversine_m(start_pt[0], start_pt[1], p_next[0], p_next[1])
            if remaining_dist <= 0.05:
                break

        if remaining_dist > 0.05:
            cur.append(p_next)
            cur_len += remaining_dist

    if len(cur) >= 2:
        seg_total = polyline_length_m(cur)
        if seg_total >= 1.0:
            out.append((cur, round(seg_total, 2)))
    return out


def coords_to_wkt_linestring(coords: Sequence[Tuple[float, float]]) -> str:
    pts = ", ".join(f"{lon:.7f} {lat:.7f}" for lon, lat in coords)
    return f"LINESTRING({pts})"


def parse_geofabrik_poly(poly_text: str) -> List[Polygon]:
    lines = [ln.strip() for ln in poly_text.splitlines() if ln.strip()]
    polys: List[Polygon] = []
    ring: Optional[List[Tuple[float, float]]] = None
    for line in lines[1:]:
        if line == "END":
            if ring is not None and len(ring) >= 3:
                if ring[0] != ring[-1]:
                    ring.append(ring[0])
                polys.append(Polygon(ring))
            ring = None
            continue
        if line.startswith("!"):
            continue
        parts = line.split()
        if len(parts) == 1:
            ring = []
        elif len(parts) >= 2 and ring is not None:
            ring.append((float(parts[0]), float(parts[1])))
    return polys


def download_file(url: str, dest: Path, force_refresh: bool = False) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0 and not force_refresh:
        print(f"[download] Using cached {dest.name} ({dest.stat().st_size / (1024 * 1024):.1f} MB)", flush=True)
        return dest

    tmp_path = dest.with_suffix(dest.suffix + ".part")
    if tmp_path.exists():
        tmp_path.unlink(missing_ok=True)
    print(f"[download] Downloading {url} -> {dest.name} ...", flush=True)
    headers = {"User-Agent": "HealthFreak-RunningCourseImporter/1.0 (contact@healthfreak.app)"}
    with requests.get(url, headers=headers, stream=True, timeout=(20, 45)) as resp:
        resp.raise_for_status()
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        last_pct = -10
        with tmp_path.open("wb") as fh:
            for chunk in resp.iter_content(chunk_size=1024 * 1024):
                if not chunk:
                    continue
                fh.write(chunk)
                done += len(chunk)
                if total > 0:
                    pct = int((done / total) * 100)
                    if pct >= last_pct + 10:
                        last_pct = pct
                        print(f"  {dest.name}: {pct}% ({done / (1024 * 1024):.1f} MB)", flush=True)
    tmp_path.replace(dest)
    return dest


def verify_zone_boundaries(
    zones: Sequence[ZoneConfig],
    areas: Sequence[CandidateAreaConfig],
    force_refresh: bool = False,
) -> Dict[str, List[Polygon]]:
    zone_polys: Dict[str, List[Polygon]] = {}
    for z in zones:
        poly_path = DATA_DIR / f"{z.key}.poly"
        download_file(z.poly_url, poly_path, force_refresh=force_refresh)
        polys = parse_geofabrik_poly(poly_path.read_text(encoding="utf-8"))
        if not polys:
            raise RuntimeError(f"Geofabrik .poly for {z.key} contained zero boundary polygons")
        zone_polys[z.key] = polys

        ref = ZONE_REFERENCE_CHECKS.get(z.key)
        if ref:
            ref_name, ref_lat, ref_lng = ref
            if not any(p.contains(Point(ref_lng, ref_lat)) for p in polys):
                raise RuntimeError(
                    f"Boundary verification failed: {ref_name} ({ref_lat}, {ref_lng}) not inside {z.key}.poly"
                )
            print(f"[boundary] Verified {z.key}.poly contains {ref_name}")

    for area in areas:
        if area.zone_key not in zone_polys:
            raise RuntimeError(
                f"Candidate area '{area.name}' requires zone '{area.zone_key}' which is not enabled"
            )
        pt = Point(area.lng, area.lat)
        if not any(p.contains(pt) for p in zone_polys[area.zone_key]):
            raise RuntimeError(
                f"Candidate area '{area.name}' ({area.lat}, {area.lng}) falls outside {area.zone_key}.poly"
            )
        print(f"[boundary] Verified {area.name} ({area.lat}, {area.lng}) is inside {area.zone_key}.poly")

    return zone_polys


@dataclass
class GroundPolygonRecord:
    osm_type: str
    osm_id: int
    name: str
    spot_kind: str
    tags: Dict[str, str]
    polygon: object
    centroid_lon: float
    centroid_lat: float


@dataclass
class OsmCourseRow:
    id: str
    osm_type: str
    osm_id: int
    tier: str
    name: Optional[str]
    surface: Optional[str]
    highway: Optional[str]
    zone_key: str
    place_hint: Optional[str]
    component_key: Optional[str]
    length_m: float
    tags_json: str
    wkt: str
    mid_lat: float
    mid_lon: float


@dataclass
class CandidateSegmentRow:
    id: str
    osm_way_id: int
    segment_index: int
    area_key: str
    zone_key: str
    name: Optional[str]
    highway: str
    surface: Optional[str]
    length_m: float
    tags_json: str
    wkt: str
    mid_lat: float
    mid_lon: float


@dataclass
class OsmSpotRow:
    id: str
    osm_type: str
    osm_id: int
    name: Optional[str]
    spot_kind: str
    zone_key: str
    tags_json: str
    lon: float
    lat: float


class Pass1Handler(osmium.SimpleHandler):
    """Collects route relations, running ground polygons, and multipolygon tracks."""

    def __init__(self, zone_key: str) -> None:
        super().__init__()
        self.zone_key = zone_key
        self.wkb = osmium.geom.WKBFactory()
        self.route_members: Dict[int, List[Tuple[int, str, str]]] = defaultdict(list)
        self.grounds: List[GroundPolygonRecord] = []
        self.multipolygon_tracks: List[OsmCourseRow] = []

    def relation(self, r: osmium.osm.Relation) -> None:
        if r.tags.get("type") != "route":
            return
        route_val = (r.tags.get("route") or "").strip().lower()
        if route_val not in SHARED_RULES["routeRelationTypes"]:
            return
        rel_name = (r.tags.get("name") or "").strip()
        for m in r.members:
            if m.type == "w":
                self.route_members[int(m.ref)].append((int(r.id), route_val, rel_name))

    def area(self, a: osmium.osm.Area) -> None:
        tags = {t.k: t.v for t in a.tags}
        leisure = (tags.get("leisure") or "").strip().lower()
        landuse = (tags.get("landuse") or "").strip().lower()
        wants_ground = is_running_ground_spot(tags)
        wants_mp_track = (not a.from_way()) and leisure == "track"
        if not wants_ground and not wants_mp_track:
            return

        try:
            mp = from_wkb(self.wkb.create_multipolygon(a))
            if mp is None or mp.is_empty:
                return
            if not mp.is_valid:
                mp = mp.buffer(0)
        except Exception:
            return

        osm_type = "way" if a.from_way() else "relation"
        osm_id = int(a.orig_id())

        if wants_mp_track:
            cls = classify(tags)
            if cls and cls.tier == "track":
                polys = list(mp.geoms) if isinstance(mp, MultiPolygon) else [mp]
                for idx, poly in enumerate(polys):
                    if not isinstance(poly, Polygon):
                        continue
                    ext_coords = list(poly.exterior.coords)
                    length_m = polyline_length_m(ext_coords)
                    if length_m < 40.0:
                        continue
                    c = poly.centroid
                    self.multipolygon_tracks.append(
                        OsmCourseRow(
                            id=f"osm_rel_track_{osm_id}_{idx}",
                            osm_type="area",
                            osm_id=osm_id,
                            tier="track",
                            name=(tags.get("name") or "").strip() or None,
                            surface=(tags.get("surface") or "").strip() or "Synthetic/Track",
                            highway=None,
                            zone_key=self.zone_key,
                            place_hint=None,
                            component_key=f"track_area_{osm_id}_{idx}",
                            length_m=round(length_m, 2),
                            tags_json=json.dumps(tags, ensure_ascii=False),
                            wkt=coords_to_wkt_linestring(ext_coords),
                            mid_lat=c.y,
                            mid_lon=c.x,
                        )
                    )

        if wants_ground:
            c = mp.centroid
            spot_kind = leisure or landuse or "park"
            self.grounds.append(
                GroundPolygonRecord(
                    osm_type=osm_type,
                    osm_id=osm_id,
                    name=(tags.get("name") or "").strip(),
                    spot_kind=spot_kind,
                    tags=tags,
                    polygon=mp,
                    centroid_lon=c.x,
                    centroid_lat=c.y,
                )
            )


class UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


@dataclass
class RawParkWay:
    osm_id: int
    node_refs: List[int]
    coords: List[Tuple[float, float]]
    length_m: float
    tags: Dict[str, str]
    highway: str
    ground_indices: List[int]
    line: LineString


class Pass2WayHandler(osmium.SimpleHandler):
    """Single-pass extraction of ways for tracks, route members, park paths, and town candidates."""

    def __init__(
        self,
        zone_key: str,
        route_members: Mapping[int, List[Tuple[int, str, str]]],
        grounds: Sequence[GroundPolygonRecord],
        candidate_areas: Sequence[CandidateAreaConfig],
    ) -> None:
        super().__init__()
        self.zone_key = zone_key
        self.route_members = route_members
        self.grounds = grounds
        self.ground_tree = STRtree([g.polygon for g in grounds]) if grounds else None
        self.candidate_areas = [a for a in candidate_areas if a.zone_key == zone_key]

        # Precompute generous bounding boxes (~radius_km + 1km margin) for fast per-way filtering
        self.area_boxes: List[Tuple[CandidateAreaConfig, float, float, float, float]] = []
        for area in self.candidate_areas:
            margin_km = area.radius_km + 0.5
            dlat = margin_km / 110.574
            dlng = margin_km / (max(0.2, math.cos(math.radians(area.lat))) * 111.32)
            self.area_boxes.append(
                (area, area.lng - dlng, area.lat - dlat, area.lng + dlng, area.lat + dlat)
            )

        self.tracks: List[OsmCourseRow] = []
        self.routes: List[OsmCourseRow] = []
        self.raw_park_ways: List[RawParkWay] = []
        self.candidate_segments: Dict[str, CandidateSegmentRow] = {}
        self.town_candidate_hits: Dict[str, set[str]] = {a.key: set() for a in self.candidate_areas}
        self.grounds_with_mapped_paths: set[int] = set()

    def _matching_towns(self, coords: Sequence[Tuple[float, float]]) -> List[CandidateAreaConfig]:
        if not self.area_boxes:
            return []
        lons = [c[0] for c in coords]
        lats = [c[1] for c in coords]
        min_x, max_x = min(lons), max(lons)
        min_y, max_y = min(lats), max(lats)

        hits: List[CandidateAreaConfig] = []
        for area, b_minx, b_miny, b_maxx, b_maxy in self.area_boxes:
            if max_x < b_minx or min_x > b_maxx or max_y < b_miny or min_y > b_maxy:
                continue
            mid = coords[len(coords) // 2]
            if (
                haversine_m(coords[0][0], coords[0][1], area.lng, area.lat) <= area.radius_km * 1000.0
                or haversine_m(mid[0], mid[1], area.lng, area.lat) <= area.radius_km * 1000.0
                or haversine_m(coords[-1][0], coords[-1][1], area.lng, area.lat) <= area.radius_km * 1000.0
            ):
                hits.append(area)
        return hits

    def way(self, w: osmium.osm.Way) -> None:
        if len(w.nodes) < 2:
            return
        tags = {t.k: t.v for t in w.tags}
        leisure = (tags.get("leisure") or "").strip().lower()
        highway = (tags.get("highway") or "").strip().lower()
        is_route_member = int(w.id) in self.route_members
        wants_track = leisure == "track"
        wants_park = (
            self.ground_tree is not None
            and highway in SHARED_RULES["parkPathHighways"]
            and (tags.get("footway") or "").strip().lower()
            not in SHARED_RULES["parkExcludedFootwaySubtypes"]
        )
        might_be_candidate = highway in SHARED_RULES["popularCandidateHighways"]

        if not (is_route_member or wants_track or wants_park or might_be_candidate):
            return

        coords: List[Tuple[float, float]] = []
        node_refs: List[int] = []
        for n in w.nodes:
            if n.location.valid():
                coords.append((float(n.lon), float(n.lat)))
                node_refs.append(int(n.ref))

        if len(coords) < 2:
            return

        way_len_m = polyline_length_m(coords)
        if way_len_m < 3.0:
            return

        mid = coords[len(coords) // 2]
        way_wkt = coords_to_wkt_linestring(coords)
        tags_json = json.dumps(tags, ensure_ascii=False)
        name = (tags.get("name") or "").strip() or None
        surface = (tags.get("surface") or "").strip() or None

        # 1. Track tier
        if wants_track:
            cls = classify(tags)
            if cls and cls.tier == "track":
                self.tracks.append(
                    OsmCourseRow(
                        id=f"osm_track_way_{int(w.id)}",
                        osm_type="way",
                        osm_id=int(w.id),
                        tier="track",
                        name=name,
                        surface=surface or "Track",
                        highway=highway or None,
                        zone_key=self.zone_key,
                        place_hint=None,
                        component_key=f"track_way_{int(w.id)}",
                        length_m=round(way_len_m, 2),
                        tags_json=tags_json,
                        wkt=way_wkt,
                        mid_lat=mid[1],
                        mid_lon=mid[0],
                    )
                )
                if self.ground_tree is not None:
                    line = LineString(coords)
                    for g_idx in self.ground_tree.query(line):
                        if self.grounds[g_idx].polygon.intersects(line):
                            self.grounds_with_mapped_paths.add(int(g_idx))

        # 2. Route tier
        if is_route_member:
            memberships = self.route_members[int(w.id)]
            rel_id, rel_type, rel_name = memberships[0]
            route_types = tuple(m[1] for m in memberships)
            cls = classify(
                tags,
                ClassifyContext(in_route_relation=True, route_types=route_types),
            )
            if cls and cls.tier == "route":
                self.routes.append(
                    OsmCourseRow(
                        id=f"osm_route_rel_{rel_id}_way_{int(w.id)}",
                        osm_type="relation",
                        osm_id=int(w.id),
                        tier="route",
                        name=name or (rel_name or None),
                        surface=surface,
                        highway=highway or None,
                        zone_key=self.zone_key,
                        place_hint=None,
                        component_key=f"rel_{rel_id}",
                        length_m=round(way_len_m, 2),
                        tags_json=tags_json,
                        wkt=way_wkt,
                        mid_lat=mid[1],
                        mid_lon=mid[0],
                    )
                )

        # 3. Park internal paths (clustered after Pass 2 for connected length >= 200m)
        if wants_park and self.ground_tree is not None:
            cls_park = classify(tags, ClassifyContext(inside_park_polygon=True))
            if cls_park and cls_park.tier == "park":
                line = LineString(coords)
                matched_gids: List[int] = []
                for g_idx in self.ground_tree.query(line):
                    if self.grounds[g_idx].polygon.intersects(line):
                        matched_gids.append(int(g_idx))
                if matched_gids:
                    self.raw_park_ways.append(
                        RawParkWay(
                            osm_id=int(w.id),
                            node_refs=node_refs,
                            coords=coords,
                            length_m=way_len_m,
                            tags=tags,
                            highway=highway,
                            ground_indices=matched_gids,
                            line=line,
                        )
                    )

        # 4. Hidden candidate segments (ONLY inside configured candidate town radiuses)
        if might_be_candidate and is_candidate_road(tags):
            town_hits = self._matching_towns(coords)
            if town_hits:
                segments = split_polyline_max_meters(coords, MAX_SEG_METERS)
                primary_area = town_hits[0].key
                for seg_idx, (seg_coords, seg_len_m) in enumerate(segments):
                    seg_id = f"{int(w.id)}:{seg_idx}"
                    seg_mid = seg_coords[len(seg_coords) // 2]
                    if seg_id not in self.candidate_segments:
                        self.candidate_segments[seg_id] = CandidateSegmentRow(
                            id=seg_id,
                            osm_way_id=int(w.id),
                            segment_index=seg_idx,
                            area_key=primary_area,
                            zone_key=self.zone_key,
                            name=name,
                            highway=highway,
                            surface=surface,
                            length_m=seg_len_m,
                            tags_json=tags_json,
                            wkt=coords_to_wkt_linestring(seg_coords),
                            mid_lat=seg_mid[1],
                            mid_lon=seg_mid[0],
                        )
                    for area in town_hits:
                        if haversine_m(seg_mid[0], seg_mid[1], area.lng, area.lat) <= area.radius_km * 1000.0:
                            self.town_candidate_hits[area.key].add(seg_id)


def finalize_park_courses_and_spots(
    zone_key: str,
    pass1: Pass1Handler,
    pass2: Pass2WayHandler,
) -> Tuple[List[OsmCourseRow], List[OsmSpotRow]]:
    raw_ways = pass2.raw_park_ways
    n = len(raw_ways)
    uf = UnionFind(n)

    node_to_ways: Dict[int, List[int]] = defaultdict(list)
    ground_to_ways: Dict[int, List[int]] = defaultdict(list)
    for idx, pw in enumerate(raw_ways):
        for nid in pw.node_refs:
            node_to_ways[nid].append(idx)
        for gidx in pw.ground_indices:
            ground_to_ways[gidx].append(idx)

    for idxs in node_to_ways.values():
        first = idxs[0]
        for other in idxs[1:]:
            uf.union(first, other)

    # Also bridge tiny (< 8m) gaps within the same park polygon
    for idxs in ground_to_ways.values():
        if len(idxs) > 1 and len(idxs) <= 120:
            for i in range(len(idxs)):
                for j in range(i + 1, len(idxs)):
                    if uf.find(idxs[i]) == uf.find(idxs[j]):
                        continue
                    if raw_ways[idxs[i]].line.distance(raw_ways[idxs[j]].line) <= 0.00008:
                        uf.union(idxs[i], idxs[j])

    comp_length: Dict[int, float] = defaultdict(float)
    for idx, pw in enumerate(raw_ways):
        comp_length[uf.find(idx)] += pw.length_m

    park_courses: List[OsmCourseRow] = []
    for idx, pw in enumerate(raw_ways):
        root = uf.find(idx)
        group_len = comp_length[root]
        cls = classify(
            pw.tags,
            ClassifyContext(inside_park_polygon=True, connected_group_length_m=group_len),
        )
        if not cls or cls.tier != "park":
            continue

        for gidx in pw.ground_indices:
            pass2.grounds_with_mapped_paths.add(gidx)

        ground_name = ""
        for gidx in pw.ground_indices:
            cand = pass1.grounds[gidx].name
            if cand:
                ground_name = cand
                break

        mid = pw.coords[len(pw.coords) // 2]
        park_courses.append(
            OsmCourseRow(
                id=f"osm_park_way_{pw.osm_id}",
                osm_type="way",
                osm_id=pw.osm_id,
                tier="park",
                name=(pw.tags.get("name") or "").strip() or ground_name or None,
                surface=(pw.tags.get("surface") or "").strip() or "Park Path",
                highway=pw.highway,
                zone_key=zone_key,
                place_hint=ground_name or None,
                component_key=f"park_{zone_key}_{root}",
                length_m=round(pw.length_m, 2),
                tags_json=json.dumps(pw.tags, ensure_ascii=False),
                wkt=coords_to_wkt_linestring(pw.coords),
                mid_lat=mid[1],
                mid_lon=mid[0],
            )
        )

    # Mark multipolygon track grounds too
    if pass1.multipolygon_tracks and pass2.ground_tree is not None:
        for tr in pass1.multipolygon_tracks:
            pt = Point(tr.mid_lon, tr.mid_lat)
            for g_idx in pass2.ground_tree.query(pt):
                if pass1.grounds[g_idx].polygon.contains(pt):
                    pass2.grounds_with_mapped_paths.add(int(g_idx))

    spots: List[OsmSpotRow] = []
    seen_spot_ids: set[str] = set()
    for g_idx, g in enumerate(pass1.grounds):
        if g_idx in pass2.grounds_with_mapped_paths:
            continue
        spot_id = f"osm_spot_{g.osm_type}_{g.osm_id}"
        if spot_id in seen_spot_ids:
            continue
        seen_spot_ids.add(spot_id)
        spots.append(
            OsmSpotRow(
                id=spot_id,
                osm_type=g.osm_type,
                osm_id=g.osm_id,
                name=g.name or None,
                spot_kind=g.spot_kind,
                zone_key=zone_key,
                tags_json=json.dumps(g.tags, ensure_ascii=False),
                lon=round(g.centroid_lon, 7),
                lat=round(g.centroid_lat, 7),
            )
        )

    return park_courses, spots


def process_zone(
    zone: ZoneConfig,
    candidate_areas: Sequence[CandidateAreaConfig],
    force_refresh: bool = False,
) -> Tuple[List[OsmCourseRow], List[CandidateSegmentRow], List[OsmSpotRow], Dict[str, set[str]]]:
    pbf_path = download_file(zone.pbf_url, DATA_DIR / f"{zone.key}-latest.osm.pbf", force_refresh=force_refresh)

    t0 = time.time()
    print(f"[osm] Pass 1 (relations + ground polygons) on {pbf_path.name} ...")
    p1 = Pass1Handler(zone.key)
    p1.apply_file(str(pbf_path), locations=True, idx="flex_mem")
    print(
        f"  Pass 1 done in {time.time() - t0:.1f}s: "
        f"route_member_ways={len(p1.route_members)}, ground_polygons={len(p1.grounds)}, "
        f"mp_tracks={len(p1.multipolygon_tracks)}"
    )

    t1 = time.time()
    print(f"[osm] Pass 2 (ways, spatial park join, candidate segmentation) on {pbf_path.name} ...")
    p2 = Pass2WayHandler(zone.key, p1.route_members, p1.grounds, candidate_areas)
    p2.apply_file(str(pbf_path), locations=True, idx="flex_mem")
    print(
        f"  Pass 2 done in {time.time() - t1:.1f}s: "
        f"way_tracks={len(p2.tracks)}, routes={len(p2.routes)}, "
        f"raw_park_ways={len(p2.raw_park_ways)}, candidate_segments={len(p2.candidate_segments)}"
    )

    park_courses, spots = finalize_park_courses_and_spots(zone.key, p1, p2)
    print(
        f"  Clustered parks (>= {MIN_PARK_GROUP_METERS:.0f}m): {len(park_courses)} | "
        f"Bare running-ground spots: {len(spots)}"
    )

    all_courses_map: Dict[str, OsmCourseRow] = {}
    for c in [*p1.multipolygon_tracks, *p2.tracks, *p2.routes, *park_courses]:
        all_courses_map[c.id] = c

    return (
        list(all_courses_map.values()),
        list(p2.candidate_segments.values()),
        spots,
        p2.town_candidate_hits,
    )


def resolve_database_url(cli_db_url: Optional[str]) -> Optional[str]:
    if cli_db_url:
        return cli_db_url
    if os.getenv("DATABASE_URL"):
        return os.getenv("DATABASE_URL")
    for candidate in (REPO_ROOT / "server" / ".env", REPO_ROOT / ".env"):
        if candidate.exists():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                if line.startswith("DATABASE_URL="):
                    val = line.split("=", 1)[1].strip().strip('"').strip("'")
                    if val:
                        return val
    return None


def compute_town_audit(
    areas: Sequence[CandidateAreaConfig],
    courses: Sequence[OsmCourseRow],
    candidates: Sequence[CandidateSegmentRow],
    spots: Sequence[OsmSpotRow],
    town_hits: Mapping[str, set[str]],
) -> List[Dict[str, object]]:
    cand_by_id = {c.id: c for c in candidates}
    rows: List[Dict[str, object]] = []
    for area in areas:
        r_m = area.radius_km * 1000.0
        counts: Dict[str, int] = {
            "track": 0,
            "route": 0,
            "park": 0,
            "spot": 0,
            "candidate_segments": len(town_hits.get(area.key, set())),
        }
        if counts["candidate_segments"] == 0:
            # Also scan all candidates in case another enabled zone contained the town
            counts["candidate_segments"] = sum(
                1
                for c in cand_by_id.values()
                if haversine_m(c.mid_lon, c.mid_lat, area.lng, area.lat) <= r_m
            )
        for c in courses:
            if haversine_m(c.mid_lon, c.mid_lat, area.lng, area.lat) <= r_m:
                counts[c.tier] = counts.get(c.tier, 0) + 1
        for sp in spots:
            if haversine_m(sp.lon, sp.lat, area.lng, area.lat) <= r_m:
                counts["spot"] += 1
        rows.append(
            {
                "key": area.key,
                "name": area.name,
                "lat": area.lat,
                "lng": area.lng,
                "radius_km": area.radius_km,
                **counts,
            }
        )
    return rows


def estimate_payload_mb(
    courses: Sequence[OsmCourseRow],
    candidates: Sequence[CandidateSegmentRow],
    spots: Sequence[OsmSpotRow],
) -> float:
    # Conservative tuple + TOAST + JSONB + GiST index factor
    est_bytes = (
        len(courses) * 650
        + len(candidates) * 520
        + len(spots) * 320
    )
    return round(est_bytes / (1024 * 1024), 2)


def upsert_to_postgres(
    db_url: str,
    courses: Sequence[OsmCourseRow],
    candidates: Sequence[CandidateSegmentRow],
    spots: Sequence[OsmSpotRow],
    current_db_bytes: int,
    est_new_mb: float,
) -> Tuple[Dict[str, str], str]:
    projected_mb = round(current_db_bytes / (1024 * 1024) + est_new_mb, 2)
    if projected_mb > ABORT_DB_MB:
        raise RuntimeError(
            f"Projected database size {projected_mb:.1f} MB exceeds safe upload cap of {ABORT_DB_MB:.0f} MB. Aborting before upload."
        )

    print(
        f"[db] Pre-upload check OK: current={current_db_bytes / (1024 * 1024):.1f} MB, "
        f"est_new={est_new_mb:.2f} MB, projected={projected_mb:.2f} MB <= {ABORT_DB_MB:.0f} MB"
    )

    with psycopg.connect(db_url, sslmode="require") as conn:
        with conn.cursor() as cur:
            # Verify PostGIS & tables exist cleanly
            cur.execute("SELECT to_regclass('public.osm_courses'), to_regclass('public.osm_candidate_segments'), to_regclass('public.osm_spots');")
            reg = cur.fetchone()
            if not reg or any(r is None for r in reg):
                raise RuntimeError(
                    "Running course tables missing! Apply migration 026_running_courses_postgis.sql first."
                )

            cur.execute(
                """
                CREATE TEMP TABLE tmp_osm_courses (
                  id TEXT, osm_type TEXT, osm_id BIGINT, tier TEXT, name TEXT,
                  surface TEXT, highway TEXT, zone_key TEXT, place_hint TEXT,
                  component_key TEXT, length_m DOUBLE PRECISION, tags JSONB, wkt TEXT
                ) ON COMMIT DROP;
                CREATE TEMP TABLE tmp_osm_candidates (
                  id TEXT, osm_way_id BIGINT, segment_index INTEGER, area_key TEXT, zone_key TEXT,
                  name TEXT, highway TEXT, surface TEXT, length_m DOUBLE PRECISION,
                  tags JSONB, wkt TEXT
                ) ON COMMIT DROP;
                CREATE TEMP TABLE tmp_osm_spots (
                  id TEXT, osm_type TEXT, osm_id BIGINT, name TEXT, spot_kind TEXT,
                  zone_key TEXT, tags JSONB, lon DOUBLE PRECISION, lat DOUBLE PRECISION
                ) ON COMMIT DROP;
                """
            )

            print(f"[db] Staging {len(courses)} osm_courses ...")
            with cur.copy(
                "COPY tmp_osm_courses (id, osm_type, osm_id, tier, name, surface, highway, zone_key, place_hint, component_key, length_m, tags, wkt) FROM STDIN"
            ) as copy:
                for row in courses:
                    copy.write_row((
                        row.id, row.osm_type, row.osm_id, row.tier, row.name,
                        row.surface, row.highway, row.zone_key, row.place_hint,
                        row.component_key, row.length_m, row.tags_json, row.wkt,
                    ))

            print(f"[db] Staging {len(candidates)} osm_candidate_segments ...")
            with cur.copy(
                "COPY tmp_osm_candidates (id, osm_way_id, segment_index, area_key, zone_key, name, highway, surface, length_m, tags, wkt) FROM STDIN"
            ) as copy:
                for row in candidates:
                    copy.write_row((
                        row.id, row.osm_way_id, row.segment_index, row.area_key, row.zone_key,
                        row.name, row.highway, row.surface, row.length_m, row.tags_json, row.wkt,
                    ))

            print(f"[db] Staging {len(spots)} osm_spots ...")
            with cur.copy(
                "COPY tmp_osm_spots (id, osm_type, osm_id, name, spot_kind, zone_key, tags, lon, lat) FROM STDIN"
            ) as copy:
                for row in spots:
                    copy.write_row((
                        row.id, row.osm_type, row.osm_id, row.name, row.spot_kind,
                        row.zone_key, row.tags_json, row.lon, row.lat,
                    ))

            print("[db] Executing idempotent upserts (preserving curated_courses & segment_visits) ...")
            cur.execute(
                """
                INSERT INTO public.osm_courses (
                  id, osm_type, osm_id, tier, name, surface, highway, zone_key,
                  place_hint, component_key, length_m, tags, geom, updated_at
                )
                SELECT
                  id, osm_type, osm_id, tier, name, surface, highway, zone_key,
                  place_hint, component_key, length_m, tags,
                  ST_GeomFromText(wkt, 4326), NOW()
                FROM tmp_osm_courses
                ON CONFLICT (id) DO UPDATE SET
                  tier = EXCLUDED.tier,
                  name = EXCLUDED.name,
                  surface = EXCLUDED.surface,
                  highway = EXCLUDED.highway,
                  zone_key = EXCLUDED.zone_key,
                  place_hint = EXCLUDED.place_hint,
                  component_key = EXCLUDED.component_key,
                  length_m = EXCLUDED.length_m,
                  tags = EXCLUDED.tags,
                  geom = EXCLUDED.geom,
                  updated_at = NOW();
                """
            )
            cur.execute(
                """
                INSERT INTO public.osm_candidate_segments (
                  id, osm_way_id, segment_index, area_key, zone_key, name,
                  highway, surface, length_m, tags, geom, updated_at
                )
                SELECT
                  id, osm_way_id, segment_index, area_key, zone_key, name,
                  highway, surface, length_m, tags,
                  ST_GeomFromText(wkt, 4326), NOW()
                FROM tmp_osm_candidates
                ON CONFLICT (id) DO UPDATE SET
                  area_key = EXCLUDED.area_key,
                  zone_key = EXCLUDED.zone_key,
                  name = EXCLUDED.name,
                  highway = EXCLUDED.highway,
                  surface = EXCLUDED.surface,
                  length_m = EXCLUDED.length_m,
                  tags = EXCLUDED.tags,
                  geom = EXCLUDED.geom,
                  updated_at = NOW();
                """
            )
            cur.execute(
                """
                INSERT INTO public.osm_spots (
                  id, osm_type, osm_id, name, spot_kind, zone_key, tags, geom, updated_at
                )
                SELECT
                  id, osm_type, osm_id, name, spot_kind, zone_key, tags,
                  ST_SetSRID(ST_MakePoint(lon, lat), 4326), NOW()
                FROM tmp_osm_spots
                ON CONFLICT (id) DO UPDATE SET
                  name = EXCLUDED.name,
                  spot_kind = EXCLUDED.spot_kind,
                  zone_key = EXCLUDED.zone_key,
                  tags = EXCLUDED.tags,
                  geom = EXCLUDED.geom,
                  updated_at = NOW();
                """
            )
        conn.commit()

        with conn.cursor() as cur:
            table_sizes: Dict[str, str] = {}
            for tbl in ("osm_courses", "osm_candidate_segments", "osm_spots", "curated_courses", "segment_visits", "recorded_runs"):
                cur.execute("SELECT pg_size_pretty(pg_total_relation_size(%s::regclass));", (f"public.{tbl}",))
                table_sizes[tbl] = cur.fetchone()[0]
            cur.execute("SELECT pg_size_pretty(pg_database_size(current_database()));")
            db_size_pretty = cur.fetchone()[0]
            return table_sizes, db_size_pretty


def write_audit_markdown(
    zones: Sequence[ZoneConfig],
    town_audit: Sequence[Dict[str, object]],
    zone_course_totals: Mapping[str, int],
    total_courses: int,
    total_candidates: int,
    total_spots: int,
    est_new_mb: float,
    projected_total_mb: float,
    table_sizes: Mapping[str, str],
    db_size_pretty: str,
    dry_run: bool,
) -> None:
    lines = [
        "# Offline OSM Running Course Import Audit",
        "",
        f"- **Generated (UTC):** {time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime())}",
        f"- **Mode:** {'Dry Run (no database write)' if dry_run else 'Live Supabase Upsert'}",
        f"- **Zones:** {', '.join(z.key for z in zones)}",
        f"- **Zone totals imported:** `osm_courses` = {total_courses} (track={zone_course_totals.get('track', 0)}, route={zone_course_totals.get('route', 0)}, park={zone_course_totals.get('park', 0)}), `osm_spots` = {total_spots}, `osm_candidate_segments` (<= 150 m) = {total_candidates}",
        f"- **Estimated import footprint:** {est_new_mb:.2f} MB | **Projected total DB size:** {projected_total_mb:.2f} MB (abort limit: {ABORT_DB_MB:.0f} MB / Supabase free cap: 500 MB)",
        "",
        "## Per-Town Feature Counts (10 km radius)",
        "",
        "| Town | Verified Coords | Track | Route | Park | Running Ground Spots | Candidate Segments (hidden) |",
        "|------|-----------------|-------|-------|------|----------------------|-----------------------------|",
    ]
    for r in town_audit:
        lines.append(
            f"| {r['name']} | ({r['lat']}, {r['lng']}) | {r['track']} | {r['route']} | {r['park']} | {r['spot']} | {r['candidate_segments']} |"
        )

    lines.extend([
        "",
        "## PostgreSQL Table & Database Sizes",
        "",
        "| Object | Size |",
        "|--------|------|",
    ])
    if table_sizes:
        for tbl, sz in table_sizes.items():
            lines.append(f"| `public.{tbl}` | {sz} |")
        lines.append(f"| **Total Database** | **{db_size_pretty}** |")
    else:
        lines.append("| (dry run) | Computed pre-upload estimate only |")

    AUDIT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(lines))


def main() -> None:
    parser = argparse.ArgumentParser(description="HealthFreak Offline Geofabrik OSM Importer")
    parser.add_argument(
        "--zones",
        default=",".join(get_configured_zone_keys()),
        help="Comma-separated Geofabrik India zone keys (default: northern-zone)",
    )
    parser.add_argument("--dry-run", action="store_true", help="Parse and write audit.md without DB upsert")
    parser.add_argument("--refresh", action="store_true", help="Re-download Geofabrik .poly/.osm.pbf files")
    parser.add_argument("--database-url", default=None, help="Override DATABASE_URL")
    args = parser.parse_args()

    zone_keys = [z.strip() for z in args.zones.split(",") if z.strip()]
    zones = [GEOFABRIK_INDIA_ZONES[k] for k in zone_keys]
    active_areas = [a for a in DEFAULT_CANDIDATE_AREAS if a.zone_key in zone_keys]

    print(f"[osm-import] Zones: {[z.key for z in zones]}")
    print(f"[osm-import] Candidate towns: {[a.name for a in active_areas]}")

    verify_zone_boundaries(zones, active_areas, force_refresh=args.refresh)

    all_courses: Dict[str, OsmCourseRow] = {}
    all_candidates: Dict[str, CandidateSegmentRow] = {}
    all_spots: Dict[str, OsmSpotRow] = {}
    combined_town_hits: Dict[str, set[str]] = defaultdict(set)

    for z in zones:
        z_courses, z_cands, z_spots, z_town_hits = process_zone(
            z, active_areas, force_refresh=args.refresh
        )
        for c in z_courses:
            all_courses[c.id] = c
        for seg in z_cands:
            all_candidates[seg.id] = seg
        for sp in z_spots:
            all_spots[sp.id] = sp
        for tk, seg_ids in z_town_hits.items():
            combined_town_hits[tk].update(seg_ids)

    courses_list = list(all_courses.values())
    candidates_list = list(all_candidates.values())
    spots_list = list(all_spots.values())

    town_audit = compute_town_audit(
        active_areas, courses_list, candidates_list, spots_list, combined_town_hits
    )

    # Loudly fail if any configured town returned zero candidate roads
    empty_towns = [r["name"] for r in town_audit if int(r["candidate_segments"]) == 0]
    if empty_towns:
        raise RuntimeError(
            f"Import validation failed: zero candidate roads found in town(s): {', '.join(empty_towns)}. "
            "Check zone assignment and coordinates."
        )

    zone_course_totals: Dict[str, int] = defaultdict(int)
    for c in courses_list:
        zone_course_totals[c.tier] += 1

    est_new_mb = estimate_payload_mb(courses_list, candidates_list, spots_list)

    db_url = resolve_database_url(args.database_url)
    current_db_bytes = 0
    if db_url:
        try:
            with psycopg.connect(db_url, sslmode="require") as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT pg_database_size(current_database());")
                    current_db_bytes = int(cur.fetchone()[0])
        except Exception as exc:
            if not args.dry_run:
                raise RuntimeError(f"Failed to query current DB size via DATABASE_URL: {exc}") from exc

    projected_mb = round(current_db_bytes / (1024 * 1024) + est_new_mb, 2)
    if projected_mb > ABORT_DB_MB:
        write_audit_markdown(
            zones, town_audit, zone_course_totals, len(courses_list),
            len(candidates_list), len(spots_list), est_new_mb, projected_mb,
            {}, "", True,
        )
        print(
            f"[ABORT] Projected database size {projected_mb:.2f} MB exceeds {ABORT_DB_MB:.0f} MB limit.",
            file=sys.stderr,
        )
        sys.exit(2)

    table_sizes: Dict[str, str] = {}
    db_size_pretty = ""
    if not args.dry_run:
        if not db_url:
            raise RuntimeError("DATABASE_URL is not set. Pass --database-url or set DATABASE_URL env var.")
        table_sizes, db_size_pretty = upsert_to_postgres(
            db_url, courses_list, candidates_list, spots_list, current_db_bytes, est_new_mb
        )

    write_audit_markdown(
        zones,
        town_audit,
        zone_course_totals,
        len(courses_list),
        len(candidates_list),
        len(spots_list),
        est_new_mb,
        projected_mb,
        table_sizes,
        db_size_pretty,
        dry_run=args.dry_run,
    )


if __name__ == "__main__":
    main()

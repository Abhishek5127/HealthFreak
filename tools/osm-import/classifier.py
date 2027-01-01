from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Mapping, Optional

from config import SHARED_RULES


@dataclass(frozen=True)
class ClassifyContext:
    verified_course: bool = False
    in_route_relation: bool = False
    route_types: tuple[str, ...] = ()
    inside_park_polygon: bool = False
    connected_group_length_m: Optional[float] = None
    distinct_users_last_365d: int = 0


@dataclass(frozen=True)
class ClassifyResult:
    tier: str
    reason: str


def _norm(val: Optional[str]) -> str:
    return (val or "").strip().lower()


def _split_multi(val: Optional[str]) -> list[str]:
    raw = _norm(val)
    if not raw:
        return []
    return [part.strip() for part in raw.replace(",", ";").split(";") if part.strip()]


def is_always_hidden(tags: Mapping[str, str]) -> bool:
    highway = _norm(tags.get("highway"))
    access = _norm(tags.get("access"))
    foot = _norm(tags.get("foot"))
    tunnel = _norm(tags.get("tunnel"))
    indoor = _norm(tags.get("indoor"))

    if highway and highway in SHARED_RULES["alwaysHiddenHighways"]:
        return True
    if tunnel == "yes" or indoor == "yes":
        return True
    if foot and foot in SHARED_RULES["alwaysHiddenFoot"]:
        return True
    if (
        access
        and access in SHARED_RULES["alwaysHiddenAccess"]
        and (not foot or foot not in SHARED_RULES["footOverrideAllowed"])
    ):
        return True
    return False


def classify(
    tags: Mapping[str, str],
    context: Optional[ClassifyContext] = None,
) -> Optional[ClassifyResult]:
    ctx = context or ClassifyContext()
    if is_always_hidden(tags):
        return None

    if ctx.verified_course:
        return ClassifyResult(tier="verified", reason="Admin-approved running course")

    leisure = _norm(tags.get("leisure"))
    if leisure == SHARED_RULES["trackLeisureValue"]:
        sports = _split_multi(tags.get("sport"))
        has_allowed = any(s in SHARED_RULES["trackAllowedSports"] for s in sports)
        has_excluded = any(s in SHARED_RULES["trackExcludedSports"] for s in sports)
        if not sports or has_allowed:
            return ClassifyResult(
                tier="track",
                reason="leisure=track with empty or running/athletics sport",
            )
        if has_excluded:
            return None

    rel_type = _norm(tags.get("type"))
    rel_route = _norm(tags.get("route"))
    ctx_routes = {_norm(r) for r in ctx.route_types if _norm(r)}
    allowed_routes = set(SHARED_RULES["routeRelationTypes"])
    if (ctx.in_route_relation and bool(ctx_routes & allowed_routes)) or (
        rel_type == "route" and rel_route in allowed_routes
    ):
        return ClassifyResult(
            tier="route",
            reason="Member of running/foot/hiking/fitness_trail relation",
        )

    highway = _norm(tags.get("highway"))
    footway_sub = _norm(tags.get("footway"))
    if (
        ctx.inside_park_polygon
        and highway in SHARED_RULES["parkPathHighways"]
        and footway_sub not in SHARED_RULES["parkExcludedFootwaySubtypes"]
    ):
        if (
            ctx.connected_group_length_m is None
            or ctx.connected_group_length_m >= float(SHARED_RULES["minParkConnectedGroupMeters"])
        ):
            return ClassifyResult(
                tier="park",
                reason="Connected path inside park/ground polygon >= 200m",
            )

    if highway in SHARED_RULES["popularCandidateHighways"]:
        min_users = (
            int(SHARED_RULES["popularMinDistinctUsersMajorRoads"])
            if highway in SHARED_RULES["popularMajorRoadHighways"]
            else int(SHARED_RULES["popularMinDistinctUsersDefault"])
        )
        if ctx.distinct_users_last_365d >= min_users:
            return ClassifyResult(
                tier="popular",
                reason=f"Popular {highway} ({ctx.distinct_users_last_365d} >= {min_users} runners)",
            )

    return None


def is_candidate_road(tags: Mapping[str, str]) -> bool:
    if is_always_hidden(tags):
        return False
    highway = _norm(tags.get("highway"))
    return highway in SHARED_RULES["popularCandidateHighways"]


def is_running_ground_spot(tags: Mapping[str, str]) -> bool:
    access = _norm(tags.get("access"))
    foot = _norm(tags.get("foot"))
    indoor = _norm(tags.get("indoor"))
    tunnel = _norm(tags.get("tunnel"))
    if indoor == "yes" or tunnel == "yes":
        return False
    if foot and foot in SHARED_RULES["alwaysHiddenFoot"]:
        return False
    if (
        access
        and access in SHARED_RULES["alwaysHiddenAccess"]
        and (not foot or foot not in SHARED_RULES["footOverrideAllowed"])
    ):
        return False

    leisure = _norm(tags.get("leisure"))
    landuse = _norm(tags.get("landuse"))
    return (
        leisure in SHARED_RULES["parkLeisureValues"]
        or landuse in SHARED_RULES["parkLanduseValues"]
    )

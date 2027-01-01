import { RUNNING_COURSES_CONFIG } from './courseClassifierConfig';

export type RunningCourseTier = 'track' | 'route' | 'park' | 'popular' | 'verified';

export interface ClassifyResult {
  tier: RunningCourseTier;
  reason: string;
}

export interface ClassifyContext {
  verifiedCourse?: boolean;
  inRouteRelation?: boolean;
  routeRelationType?: string | null;
  routeTypes?: string[];
  insideParkPolygon?: boolean;
  connectedGroupLengthM?: number;
  distinctUsersLast365d?: number;
}

export type OsmTagMap = Record<string, string | undefined | null>;

function normTag(value: string | undefined | null): string {
  return String(value ?? '').trim().toLowerCase();
}

function splitSemiColonTag(value: string | undefined | null): string[] {
  const raw = normTag(value);
  if (!raw) return [];
  return raw
    .split(/[;,]/)
    .map((token) => token.trim())
    .filter(Boolean);
}

/**
 * Pure default-deny classifier determining whether an OSM element or curated entity
 * qualifies as a runnable course, and which tier it belongs to.
 */
export function classify(
  tags: OsmTagMap,
  context: ClassifyContext = {}
): ClassifyResult | null {
  const cfg = RUNNING_COURSES_CONFIG;
  const highway = normTag(tags.highway);
  const access = normTag(tags.access);
  const foot = normTag(tags.foot);
  const tunnel = normTag(tags.tunnel);
  const indoor = normTag(tags.indoor);

  // Always hidden regardless of any other rule, relation, or user visit count
  if (highway && cfg.alwaysHiddenHighways.includes(highway)) {
    return null;
  }
  if (tunnel === 'yes' || indoor === 'yes') {
    return null;
  }
  if (foot && cfg.alwaysHiddenFoot.includes(foot)) {
    return null;
  }
  if (
    access &&
    cfg.alwaysHiddenAccess.includes(access) &&
    (!foot || !cfg.footOverrideAllowed.includes(foot))
  ) {
    return null;
  }

  // Tier: verified (admin-approved curated course)
  if (context.verifiedCourse) {
    return {
      tier: 'verified',
      reason: 'Approved by admin',
    };
  }

  // Tier: track (leisure=track with running/athletics or empty sport; exclude motorsport/horse/cycling unless running/athletics present)
  const leisure = normTag(tags.leisure);
  if (leisure === cfg.trackLeisureValue) {
    const sports = splitSemiColonTag(tags.sport);
    const hasAllowedSport = sports.some((s) => cfg.trackAllowedSports.includes(s));
    const hasExcludedSport = sports.some((s) => cfg.trackExcludedSports.includes(s));

    if (sports.length === 0 || hasAllowedSport) {
      return {
        tier: 'track',
        reason: hasAllowedSport ? `leisure=track (sport includes running/athletics)` : 'leisure=track (open sport)',
      };
    }
    if (hasExcludedSport) {
      return null;
    }
  }

  // Tier: route (member of running/foot/hiking/fitness_trail relation, or matching route relation)
  const relationTypeTag = normTag(tags.type);
  const relationRouteTag = normTag(tags.route);
  const contextRoutes = [
    ...(context.routeTypes ?? []).map((r) => normTag(r)),
    ...(context.routeRelationType ? [normTag(context.routeRelationType)] : []),
  ].filter(Boolean);

  if (
    (context.inRouteRelation &&
      contextRoutes.some((rt) => cfg.routeRelationTypes.includes(rt))) ||
    (relationTypeTag === 'route' && cfg.routeRelationTypes.includes(relationRouteTag))
  ) {
    return {
      tier: 'route',
      reason: 'Member of running/foot/hiking/fitness_trail route relation',
    };
  }

  // Tier: park (footway/path/pedestrian/track/cycleway inside park/garden/recreation_ground/stadium/sports_centre/nature_reserve polygon)
  const footwaySubtype = normTag(tags.footway);
  if (
    context.insideParkPolygon &&
    cfg.parkPathHighways.includes(highway) &&
    !cfg.parkExcludedFootwaySubtypes.includes(footwaySubtype)
  ) {
    if (
      context.connectedGroupLengthM === undefined ||
      context.connectedGroupLengthM >= cfg.minParkConnectedGroupMeters
    ) {
      return {
        tier: 'park',
        reason: 'Connected path inside park/ground polygon >= 200m',
      };
    }
  }

  // Tier: popular (candidate road earned via distinct user runs in last 365 days)
  if (highway && cfg.popularCandidateHighways.includes(highway)) {
    const distinctUsers = Math.max(0, Number(context.distinctUsersLast365d ?? 0));
    const isMajorRoad = cfg.popularMajorRoadHighways.includes(highway);
    const minUsers = isMajorRoad
      ? cfg.popularMinDistinctUsersMajorRoads
      : cfg.popularMinDistinctUsersDefault;

    if (distinctUsers >= minUsers) {
      return {
        tier: 'popular',
        reason: `Popular ${highway} segment (${distinctUsers} >= ${minUsers} distinct runners in ${cfg.popularLookbackDays}d)`,
      };
    }
  }

  return null;
}

/**
 * Checks whether an OSM polygon qualifies as a "Running ground" spot marker
 * (used only for parks/stadiums/grounds that lack mapped internal paths).
 */
export function isRunningGroundSpot(tags: OsmTagMap): boolean {
  const cfg = RUNNING_COURSES_CONFIG;
  const access = normTag(tags.access);
  const foot = normTag(tags.foot);
  const indoor = normTag(tags.indoor);
  const tunnel = normTag(tags.tunnel);

  if (indoor === 'yes' || tunnel === 'yes') return false;
  if (foot && cfg.alwaysHiddenFoot.includes(foot)) return false;
  if (
    access &&
    cfg.alwaysHiddenAccess.includes(access) &&
    (!foot || !cfg.footOverrideAllowed.includes(foot))
  ) {
    return false;
  }

  const leisure = normTag(tags.leisure);
  const landuse = normTag(tags.landuse);
  return cfg.parkLeisureValues.includes(leisure) || cfg.parkLanduseValues.includes(landuse);
}

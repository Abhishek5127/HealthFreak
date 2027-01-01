import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getBackendBaseUrl } from '../../services/aiChatService';

export type MapProviderId = 'google' | 'mapbox' | 'fallback';

export interface MapProviderStatus {
  configured: boolean;
  provider: MapProviderId;
}

let cachedMapProvider: { status: MapProviderStatus; fetchedAtMs: number } | null = null;

export async function fetchMapProviderStatus(
  forceRefresh: boolean = false
): Promise<MapProviderStatus> {
  if (
    !forceRefresh &&
    cachedMapProvider &&
    Date.now() - cachedMapProvider.fetchedAtMs < (cachedMapProvider.status.configured ? 300_000 : 15_000)
  ) {
    return cachedMapProvider.status;
  }

  const baseUrl = getBackendBaseUrl();
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${baseUrl}/api/maps/status`, {
      signal: controller.signal,
    });
    clearTimeout(tid);
    if (res.ok) {
      const json: any = await res.json();
      const provider: MapProviderId =
        json?.provider === 'google'
          ? 'google'
          : json?.provider === 'mapbox'
          ? 'mapbox'
          : process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim()
          ? 'mapbox'
          : 'fallback';
      const status: MapProviderStatus = {
        configured: provider === 'google' || provider === 'mapbox',
        provider,
      };
      cachedMapProvider = { status, fetchedAtMs: Date.now() };
      return status;
    }
  } catch {
    clearTimeout(tid);
  }

  const localMb = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
  const fallbackStatus: MapProviderStatus = {
    configured: Boolean(localMb),
    provider: localMb ? 'mapbox' : 'fallback',
  };
  cachedMapProvider = { status: fallbackStatus, fetchedAtMs: Date.now() };
  return fallbackStatus;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
  elevationM?: number;
  timestampMs?: number;
  accuracyM?: number;
}

export type TrackRecognitionKind = 'track' | 'park_loop' | 'street_loop' | 'out_back';

export interface RunningCourse {
  id: string;
  name: string;
  shortLabel: string;
  difficulty: 'Easy' | 'Tempo' | 'Hill' | 'Long';
  surface: 'Track Oval' | 'Park Loop' | 'Riverside' | 'Ridge Trail' | 'Road';
  recognizedKind?: TrackRecognitionKind;
  distanceKm: number;
  elevationGainM: number;
  estDurationMin: number;
  highlights: string[];
  coordinates: LatLngPoint[];
}

export interface RunKmSplit {
  km: number;
  paceSec: number;
  elevationDeltaM?: number;
}

export interface CompletedRunRecord {
  id: string;
  courseId?: string;
  courseName: string;
  startedAtIso: string;
  durationSec: number;
  distanceKm: number;
  avgPaceSecPerKm: number;
  caloriesBurned: number;
  elevationGainM: number;
  maxSpeedKmh: number;
  estimatedSteps: number;
  recognizedTrackType?: string;
  lapCount?: number;
  routeMatchPct?: number;
  splits: RunKmSplit[];
  coordinates: LatLngPoint[];
}

export const DEFAULT_ANCHOR_COORDS: LatLngPoint = {
  lat: 28.6139,
  lng: 77.209,
  elevationM: 214,
};

const RUN_HISTORY_KEY_PREFIX = 'HEALTHFREAK_RUN_HISTORY_V1_';

export function haversineDistanceKm(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sin1 = Math.sin(dLat / 2);
  const sin2 = Math.sin(dLng / 2);
  const c =
    sin1 * sin1 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sin2 * sin2;
  return 2 * R * Math.atan2(Math.sqrt(c), Math.sqrt(Math.max(0, 1 - c)));
}

export function polylineDistanceKm(points: LatLngPoint[]): number {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineDistanceKm(points[i - 1], points[i]);
  }
  return Math.round(total * 100) / 100;
}

export function computeElevationGainM(points: LatLngPoint[]): number {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let gain = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prevEl = Number(points[i - 1].elevationM ?? 0);
    const nextEl = Number(points[i].elevationM ?? 0);
    if (nextEl > prevEl) {
      gain += nextEl - prevEl;
    }
  }
  return Math.round(gain);
}

export function formatPacePerKm(secPerKm: number): string {
  if (!Number.isFinite(secPerKm) || secPerKm <= 60 || secPerKm > 1800) {
    return '--:--';
  }
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  if (secs === 60) {
    return `${mins + 1}:00`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatRunDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function projectOffsetLatLng(
  origin: LatLngPoint,
  eastKm: number,
  northKm: number,
  elevationM: number
): LatLngPoint {
  const latDeg = origin.lat + northKm / 110.574;
  const lngScale = Math.max(0.25, Math.cos((origin.lat * Math.PI) / 180) * 111.32);
  const lngDeg = origin.lng + eastKm / lngScale;
  return {
    lat: latDeg,
    lng: lngDeg,
    elevationM: Math.round(elevationM),
  };
}

function buildScaledLoop(
  origin: LatLngPoint,
  waypointsKm: [number, number, number][]
): LatLngPoint[] {
  const baseEl = Number(origin.elevationM ?? 200);
  return waypointsKm.map(([eastKm, northKm, deltaEl]) =>
    projectOffsetLatLng(origin, eastKm, northKm, baseEl + deltaEl)
  );
}

/**
 * Builds 4 realistic Strava-style running loops centered directly around the user's current GPS coordinates.
 */
export function buildAnchoredCourses(center: LatLngPoint): RunningCourse[] {
  const parkCoords = buildScaledLoop(center, [
    [0, 0, 0],
    [0.24, 0.22, 2],
    [0.52, 0.34, 4],
    [0.84, 0.28, 7],
    [0.98, 0.02, 5],
    [0.86, -0.28, 3],
    [0.48, -0.42, 1],
    [0.14, -0.26, 2],
    [0, 0, 0],
  ]);

  const tempoCoords = buildScaledLoop(center, [
    [0, 0, 0],
    [-0.18, 0.42, 4],
    [0.05, 0.92, 9],
    [0.52, 1.24, 14],
    [1.04, 1.12, 11],
    [1.36, 0.62, 8],
    [1.18, 0.08, 4],
    [0.72, -0.34, 2],
    [0.26, -0.22, 1],
    [0, 0, 0],
  ]);

  const ridgeCoords = buildScaledLoop(center, [
    [0, 0, 0],
    [-0.36, 0.35, 11],
    [-0.74, 0.88, 28],
    [-0.52, 1.46, 44],
    [0.12, 1.72, 52],
    [0.74, 1.44, 34],
    [1.06, 0.86, 19],
    [0.82, 0.26, 9],
    [0.34, -0.18, 3],
    [0, 0, 0],
  ]);

  const enduranceCoords = buildScaledLoop(center, [
    [0, 0, 0],
    [0.58, 0.56, 6],
    [1.24, 1.08, 12],
    [1.86, 1.48, 19],
    [2.32, 0.98, 24],
    [2.16, 0.16, 16],
    [1.64, -0.68, 9],
    [0.92, -0.96, 5],
    [0.28, -0.62, 2],
    [0, 0, 0],
  ]);

  const makeCourse = (
    id: string,
    name: string,
    shortLabel: string,
    difficulty: RunningCourse['difficulty'],
    surface: RunningCourse['surface'],
    coords: LatLngPoint[],
    paceMinPerKm: number,
    highlights: string[]
  ): RunningCourse => {
    const dist = Math.max(1.2, polylineDistanceKm(coords));
    const gain = Math.max(12, computeElevationGainM(coords));
    return {
      id,
      name,
      shortLabel,
      difficulty,
      surface,
      distanceKm: dist,
      elevationGainM: gain,
      estDurationMin: Math.round(dist * paceMinPerKm),
      highlights,
      coordinates: coords,
    };
  };

  return [
    makeCourse(
      'course_tempo_5k',
      'Signature Tempo Loop',
      '5K Tempo',
      'Tempo',
      'Riverside',
      tempoCoords,
      5.4,
      ['Flat fast turns', 'Negative split finish', 'GPS KM audio splits']
    ),
    makeCourse(
      'course_park_3k',
      'Aerobic Recovery Park',
      '3K Easy',
      'Easy',
      'Park Loop',
      parkCoords,
      6.2,
      ['Shaded canopy path', 'Low joint impact', 'Zone 2 fat-burn pace']
    ),
    makeCourse(
      'course_ridge_climb',
      'Summit Climb Challenge',
      'Ridge Climb',
      'Hill',
      'Ridge Trail',
      ridgeCoords,
      6.6,
      ['Sustained climb segment', 'VO2 max stimulus', 'Fast descent kick']
    ),
    makeCourse(
      'course_endurance_long',
      'City Circuit Endurance',
      'Long Run',
      'Long',
      'Road',
      enduranceCoords,
      6.0,
      ['Long steady effort', 'Smooth open straightaways', 'Weekend stamina builder']
    ),
  ];
}

const roadSnapCache = new Map<string, LatLngPoint[]>();

/**
 * Snaps a course's waypoints onto real walkable/runnable streets using public OSRM foot routing.
 * Rejects unrealistic detours (> 1.75x target distance) and falls back cleanly to balanced local loops.
 */
export async function snapCourseToRealRoads(course: RunningCourse): Promise<RunningCourse> {
  if (!course.coordinates || course.coordinates.length < 3) return course;
  const first = course.coordinates[0];
  const cacheKey = `v2_${course.id}_${first.lat.toFixed(3)}_${first.lng.toFixed(3)}`;
  const cached = roadSnapCache.get(cacheKey);
  if (cached && cached.length >= 4) {
    const snappedDist = Math.max(1.0, polylineDistanceKm(cached));
    return {
      ...course,
      distanceKm: snappedDist,
      estDurationMin: Math.max(8, Math.round(snappedDist * 5.8)),
      coordinates: cached,
    };
  }

  const fetchOsrmPoints = async (waypoints: LatLngPoint[]): Promise<LatLngPoint[] | null> => {
    const coordStr = waypoints.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/foot/${coordStr}?overview=full&geometries=geojson`,
        { signal: controller.signal }
      );
      clearTimeout(tid);
      if (!res.ok) return null;
      const json = await res.json();
      const rawCoords: [number, number][] | undefined = json?.routes?.[0]?.geometry?.coordinates;
      if (!Array.isArray(rawCoords) || rawCoords.length < 6) return null;

      const baseEl = Number(first.elevationM ?? 200);
      return rawCoords.map(([lng, lat], idx) => ({
        lat,
        lng,
        elevationM: Math.round(
          baseEl + Math.sin(idx * 0.35) * (course.difficulty === 'Hill' ? 18 : 6)
        ),
      }));
    } catch {
      clearTimeout(tid);
      return null;
    }
  };

  const snapPointToNearestRoad = async (pt: LatLngPoint): Promise<LatLngPoint> => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(
        `https://router.project-osrm.org/nearest/v1/foot/${pt.lng.toFixed(5)},${pt.lat.toFixed(5)}?number=1`,
        { signal: controller.signal }
      );
      clearTimeout(tid);
      if (!res.ok) return pt;
      const json = await res.json();
      const loc: [number, number] | undefined = json?.waypoints?.[0]?.location;
      if (Array.isArray(loc) && loc.length >= 2) {
        const snapped: LatLngPoint = {
          ...pt,
          lng: loc[0],
          lat: loc[1],
        };
        if (haversineDistanceKm(pt, snapped) <= 0.35) {
          return snapped;
        }
      }
      return pt;
    } catch {
      clearTimeout(tid);
      return pt;
    }
  };

  try {
    const coords = course.coordinates;
    const midIdx = Math.floor(coords.length / 2);
    const quarterIdx = Math.floor(coords.length / 4);
    const threeQuarterIdx = Math.floor((coords.length * 3) / 4);
    const rawAnchors = [
      coords[0],
      coords[quarterIdx],
      coords[midIdx],
      coords[threeQuarterIdx],
    ];
    const [s0, s1, s2, s3] = await Promise.all(rawAnchors.map(snapPointToNearestRoad));
    const loopWaypoints = [s0, s1, s2, s3, s0];

    let snapped = await fetchOsrmPoints(loopWaypoints);
    let snappedDist = snapped ? polylineDistanceKm(snapped) : 0;

    // Guard against OSRM highway detours that blow past intended course distance
    if (!snapped || snappedDist > course.distanceKm * 1.75 || snappedDist < course.distanceKm * 0.45) {
      const outAndBack = await fetchOsrmPoints([s0, s2, s0]);
      const outBackDist = outAndBack ? polylineDistanceKm(outAndBack) : 0;
      if (outAndBack && outBackDist <= course.distanceKm * 1.75 && outBackDist >= course.distanceKm * 0.45) {
        snapped = outAndBack;
        snappedDist = outBackDist;
      } else {
        return course;
      }
    }

    const cleanDist = Math.max(1.0, Math.round(snappedDist * 10) / 10);
    roadSnapCache.set(cacheKey, snapped);
    return {
      ...course,
      distanceKm: cleanDist,
      estDurationMin: Math.max(8, Math.round(cleanDist * 5.8)),
      coordinates: snapped,
    };
  } catch {
    return course;
  }
}

export async function loadCompletedRuns(userId?: string): Promise<CompletedRunRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(`${RUN_HISTORY_KEY_PREFIX}${userId || 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveCompletedRun(
  userId: string | undefined,
  run: CompletedRunRecord
): Promise<CompletedRunRecord[]> {
  const existing = await loadCompletedRuns(userId);
  const next = [run, ...existing.filter((r) => r.id !== run.id)].slice(0, 40);
  try {
    await AsyncStorage.setItem(`${RUN_HISTORY_KEY_PREFIX}${userId || 'guest'}`, JSON.stringify(next));
  } catch {}
  return next;
}

export async function deleteCompletedRun(
  userId: string | undefined,
  runId: string
): Promise<CompletedRunRecord[]> {
  const existing = await loadCompletedRuns(userId);
  const next = existing.filter((r) => r.id !== runId);
  try {
    await AsyncStorage.setItem(`${RUN_HISTORY_KEY_PREFIX}${userId || 'guest'}`, JSON.stringify(next));
  } catch {}
  return next;
}

export interface RealPlaceInfo {
  pillLabel: string;
  postalOrCode: string;
  placeTitle: string;
  street: string;
  address: string;
}

export interface MapPlaceLabel {
  id: string;
  name: string;
  kind: 'locality' | 'park' | 'landmark' | 'road';
  lat: number;
  lng: number;
  priority: number;
}

const PLACE_CACHE_PREFIX = 'HEALTHFREAK_PLACE_CACHE_V4_';
const memoryPlaceCache = new Map<string, RealPlaceInfo>();

function shortenLabel(value: string, maxLen: number = 16): string {
  const cleaned = value.trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

function dedupePlaceParts(parts: (string | undefined)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of parts) {
    const val = (raw || '').trim();
    if (!val) continue;
    const norm = val.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(val);
  }
  return out;
}

/**
 * Generates a tight ~65m spot contour and nearby beacon dots around the user's location.
 */
export function buildZoneContourAndBeacons(center: LatLngPoint): {
  polygon: LatLngPoint[];
  beacons: LatLngPoint[];
} {
  const polygon: LatLngPoint[] = [];
  const baseEl = Number(center.elevationM ?? 200);
  const steps = 16;
  const radiusKm = 0.065;
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    const jitter = 1 + 0.08 * Math.sin(angle * 3);
    polygon.push(
      projectOffsetLatLng(
        center,
        Math.cos(angle) * radiusKm * jitter,
        Math.sin(angle) * radiusKm * jitter,
        baseEl
      )
    );
  }
  const beaconOffsetsKm: [number, number][] = [
    [0.095, 0.075],
    [-0.085, 0.09],
    [0.105, -0.065],
  ];
  return {
    polygon,
    beacons: beaconOffsetsKm.map(([ekm, nkm]) =>
      projectOffsetLatLng(center, ekm, nkm, baseEl)
    ),
  };
}

/**
 * Resolves exact house/street/sector/locality names without letting a broad village name override granular street info.
 */
export async function reverseGeocodePosition(
  pt: LatLngPoint
): Promise<RealPlaceInfo | null> {
  const providerStatus = await fetchMapProviderStatus();
  // ~11m precision cache keyed by active provider so Google Geocoding never uses old fallback caches
  const gridKey = `${providerStatus.provider}_${pt.lat.toFixed(4)},${pt.lng.toFixed(4)}`;
  const memHit = memoryPlaceCache.get(gridKey);
  if (memHit) return memHit;

  try {
    const stored = await AsyncStorage.getItem(`${PLACE_CACHE_PREFIX}${gridKey}`);
    if (stored) {
      const parsed = JSON.parse(stored) as RealPlaceInfo;
      if (parsed && typeof parsed.pillLabel === 'string') {
        memoryPlaceCache.set(gridKey, parsed);
        return parsed;
      }
    }
  } catch {}

  if (providerStatus.provider === 'google' || providerStatus.provider === 'mapbox') {
    const baseUrl = getBackendBaseUrl();
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(
        `${baseUrl}/api/maps/reverse?lat=${encodeURIComponent(
          pt.lat.toFixed(6)
        )}&lng=${encodeURIComponent(pt.lng.toFixed(6))}`,
        { signal: ctrl.signal }
      );
      clearTimeout(tid);
      if (res.ok) {
        const json: any = await res.json();
        if (json && typeof json.pillLabel === 'string' && typeof json.street === 'string') {
          const googleInfo: RealPlaceInfo = {
            pillLabel: json.pillLabel,
            postalOrCode: String(json.postalOrCode || ''),
            placeTitle: String(json.placeTitle || 'Live Area'),
            street: json.street,
            address: String(json.address || ''),
          };
          memoryPlaceCache.set(gridKey, googleInfo);
          try {
            await AsyncStorage.setItem(
              `${PLACE_CACHE_PREFIX}${gridKey}`,
              JSON.stringify(googleInfo)
            );
          } catch {}
          return googleInfo;
        }
      }
    } catch {
      clearTimeout(tid);
    }
  }

  let houseStreet = '';
  let roadName = '';
  let blockOrSector = '';
  let locality = '';
  let cityOrTown = '';
  let region = '';
  let postal = '';

  // 1. Primary: ArcGIS World Geocoder (Street/PointAddress first, falling back cleanly to unrestricted when area lacks street tags)
  const applyArcAddr = (addr: any) => {
    if (!addr) return;
    const addNum = String(addr.AddNum || '').trim();
    const arcStreet = String(addr.Address || '').trim();
    if (!roadName && arcStreet) roadName = arcStreet;
    if (!houseStreet && (addNum || arcStreet)) {
      houseStreet = [addNum, arcStreet].filter(Boolean).join(' ');
    }
    if (!blockOrSector) {
      blockOrSector = String(
        addr.Block || addr.Sector || addr.Neighborhood || ''
      ).trim();
    }
    if (!locality) {
      locality = String(
        addr.District || addr.Sector || addr.Neighborhood || ''
      ).trim();
    }
    if (!cityOrTown) cityOrTown = String(addr.City || addr.Subregion || '').trim();
    if (!region) region = String(addr.Region || '').trim();
    if (!postal) postal = String(addr.Postal || '').trim();
  };

  const arcCtrl = new AbortController();
  const arcTid = setTimeout(() => arcCtrl.abort(), 4500);
  let needUnrestrictedArc = false;
  try {
    const arcUrl = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=pjson&featureTypes=PointAddress,StreetAddress,StreetName&location=${encodeURIComponent(
      pt.lng.toFixed(6)
    )},${encodeURIComponent(pt.lat.toFixed(6))}`;
    const res = await fetch(arcUrl, { signal: arcCtrl.signal });
    if (res.ok) {
      const json = await res.json();
      if (json?.error || !json?.address) {
        needUnrestrictedArc = true;
      } else {
        applyArcAddr(json.address);
      }
    } else {
      needUnrestrictedArc = true;
    }
  } catch {
    needUnrestrictedArc = true;
  }
  clearTimeout(arcTid);

  if (needUnrestrictedArc) {
    const arcCtrl2 = new AbortController();
    const arcTid2 = setTimeout(() => arcCtrl2.abort(), 4000);
    try {
      const arcUrl2 = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=pjson&location=${encodeURIComponent(
        pt.lng.toFixed(6)
      )},${encodeURIComponent(pt.lat.toFixed(6))}`;
      const res2 = await fetch(arcUrl2, { signal: arcCtrl2.signal });
      if (res2.ok) {
        const json2 = await res2.json();
        if (!json2?.error && json2?.address) {
          applyArcAddr(json2.address);
        }
      }
    } catch {}
    clearTimeout(arcTid2);
  }

  // 2. Native OS geocoder enrichment if needed
  if ((!houseStreet || !locality) && Platform.OS !== 'web') {
    try {
      const Location = await import('expo-location');
      const items = await Location.reverseGeocodeAsync({
        latitude: pt.lat,
        longitude: pt.lng,
      });
      const first = items?.[0];
      if (first) {
        const osRoad = String(first.street || '').trim();
        const osNum = String(first.streetNumber || '').trim();
        if (!roadName && osRoad) roadName = osRoad;
        if (!houseStreet && (osNum || osRoad)) {
          houseStreet = [osNum, osRoad].filter(Boolean).join(' ');
        }
        if (!locality) {
          locality = String(first.district || first.subregion || '').trim();
        }
        if (!cityOrTown) cityOrTown = String(first.city || '').trim();
        if (!region) region = String(first.region || '').trim();
        if (!postal) postal = String(first.postalCode || '').trim();
      }
    } catch {}
  }

  // 3. Nominatim zoom=18 enrichment only for missing granular street/neighbourhood/postal
  if (!roadName || !postal || !cityOrTown) {
    const nomCtrl = new AbortController();
    const nomTid = setTimeout(() => nomCtrl.abort(), 4500);
    try {
      const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        pt.lat.toFixed(6)
      )}&lon=${encodeURIComponent(pt.lng.toFixed(6))}&zoom=18&addressdetails=1`;
      const res = await fetch(nomUrl, {
        headers: { 'Accept-Language': 'en' },
        signal: nomCtrl.signal,
      });
      if (res.ok) {
        const json = await res.json();
        const addr = json?.address || {};
        const nomNum = String(addr.house_number || '').trim();
        const nomRoad = String(
          addr.road || addr.pedestrian || addr.residential || ''
        ).trim();
        if (!roadName && nomRoad) roadName = nomRoad;
        if (!houseStreet && (nomNum || nomRoad)) {
          houseStreet = [nomNum, nomRoad].filter(Boolean).join(' ');
        }
        if (!blockOrSector) {
          blockOrSector = String(
            addr.neighbourhood || addr.quarter || addr.residential || ''
          ).trim();
        }
        if (!locality) {
          locality = String(
            addr.neighbourhood || addr.suburb || addr.quarter || addr.hamlet || ''
          ).trim();
        }
        if (!cityOrTown) {
          cityOrTown = String(
            addr.city || addr.town || addr.village || addr.state_district || ''
          ).trim();
        }
        if (!region) region = String(addr.state || '').trim();
        if (!postal) postal = String(addr.postcode || '').trim();
      }
    } catch {}
    clearTimeout(nomTid);
  }

  if (!cityOrTown && !locality && !houseStreet) {
    const bdcCtrl = new AbortController();
    const bdcTid = setTimeout(() => bdcCtrl.abort(), 4000);
    try {
      const bdcUrl = `https://api-bdc.io/data/reverse-geocode-client?latitude=${encodeURIComponent(
        pt.lat.toFixed(5)
      )}&longitude=${encodeURIComponent(pt.lng.toFixed(5))}&localityLanguage=en`;
      const res = await fetch(bdcUrl, { signal: bdcCtrl.signal });
      if (res.ok) {
        const json = await res.json();
        locality = locality || String(json?.locality || '').trim();
        cityOrTown = cityOrTown || String(json?.city || json?.principalSubdivision || '').trim();
        region = region || String(json?.principalSubdivision || '').trim();
        postal = postal || String(json?.postcode || '').trim();
      }
    } catch {}
    clearTimeout(bdcTid);
  }

  if (!houseStreet && !blockOrSector && !locality && !cityOrTown) {
    return null;
  }

  // Pill over the user's spot MUST prioritize street/house/block over an entire village/city name
  const pillCandidate =
    houseStreet ||
    roadName ||
    blockOrSector ||
    (locality.toLowerCase() !== cityOrTown.toLowerCase() ? locality : '') ||
    'Your Spot';

  const heroRightTitle =
    cityOrTown ||
    locality ||
    region ||
    'Live Area';

  // Street row strictly displays road/house/block, never masquerading an entire village as a street
  const cleanStreet =
    houseStreet ||
    roadName ||
    blockOrSector ||
    `${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`;

  const addressParts = dedupePlaceParts([
    blockOrSector && blockOrSector.toLowerCase() !== cleanStreet.toLowerCase()
      ? blockOrSector
      : '',
    locality,
    cityOrTown,
    region,
    postal,
  ]);

  const info: RealPlaceInfo = {
    pillLabel: shortenLabel(pillCandidate, 16) || 'Your Spot',
    postalOrCode:
      postal || `${Math.abs(pt.lat).toFixed(2)}°${pt.lat >= 0 ? 'N' : 'S'}`,
    placeTitle: shortenLabel(heroRightTitle, 18),
    street: cleanStreet,
    address:
      addressParts.join(', ') || `${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`,
  };

  memoryPlaceCache.set(gridKey, info);
  try {
    await AsyncStorage.setItem(`${PLACE_CACHE_PREFIX}${gridKey}`, JSON.stringify(info));
  } catch {}
  return info;
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getBackendBaseUrl } from '../../services/aiChatService';
import {
  LatLngPoint,
  MapPlaceLabel,
  RunningCourse,
  computeElevationGainM,
  fetchMapProviderStatus,
  haversineDistanceKm,
  polylineDistanceKm,
} from './runCourses';

const MANUAL_PIN_KEY = '@healthfreak_manual_pin_v1';
const TRACK_DISCOVERY_CACHE_PREFIX = '@healthfreak_tracks_v1_';

export interface ManualLocationPin {
  lat: number;
  lng: number;
  elevationM?: number;
  label?: string;
  updatedAtMs: number;
}

export interface PlaceSearchSuggestion {
  id: string;
  title: string;
  subtitle: string;
  point: LatLngPoint;
}

export interface TrackRecognitionStatus {
  activityLabel: 'Still' | 'Walking' | 'Easy Jog' | 'Tempo Run' | 'Sprint';
  patternLabel: 'Oval / Laps' | 'Closed Loop' | 'Out & Back' | 'Road / Trail';
  lapCount: number;
  routeMatchPct: number | null;
  offRouteMeters: number | null;
}

/**
 * Persists and loads a user-corrected manual pin so inaccurate browser IP/cell fixes stay corrected.
 */
export async function loadManualPin(): Promise<ManualLocationPin | null> {
  try {
    const raw = await AsyncStorage.getItem(MANUAL_PIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ManualLocationPin;
    if (
      typeof parsed?.lat === 'number' &&
      typeof parsed?.lng === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveManualPin(
  pt: LatLngPoint,
  label?: string
): Promise<ManualLocationPin> {
  const payload: ManualLocationPin = {
    lat: pt.lat,
    lng: pt.lng,
    elevationM: pt.elevationM ?? 200,
    label,
    updatedAtMs: Date.now(),
  };
  try {
    await AsyncStorage.setItem(MANUAL_PIN_KEY, JSON.stringify(payload));
  } catch {}
  return payload;
}

export async function clearManualPin(): Promise<void> {
  try {
    await AsyncStorage.removeItem(MANUAL_PIN_KEY);
  } catch {}
}

/**
 * Accuracy-weighted 2D Kalman/EMA filter for smoothing noisy GPS breadcrumbs while running.
 */
export class KalmanLocationFilter {
  private lat = 0;
  private lng = 0;
  private variance = -1; // meters^2
  private lastTimestampMs = 0;
  private readonly processNoiseMps = 3.2;

  reset(): void {
    this.variance = -1;
    this.lastTimestampMs = 0;
  }

  process(
    raw: LatLngPoint,
    rejectWeakThresholdM: number = 95
  ): { point: LatLngPoint; accepted: boolean; speedKmh: number } {
    const nowMs = raw.timestampMs || Date.now();
    const rawAcc = Math.max(4, Math.min(250, Number(raw.accuracyM ?? 22)));

    // After lock is established, reject wild IP/cell-tower spikes cleanly
    if (this.variance >= 0 && rawAcc > rejectWeakThresholdM) {
      return { point: raw, accepted: false, speedKmh: 0 };
    }

    if (this.variance < 0) {
      this.lat = raw.lat;
      this.lng = raw.lng;
      this.variance = rawAcc * rawAcc;
      this.lastTimestampMs = nowMs;
      return {
        point: { ...raw, accuracyM: Math.round(rawAcc), timestampMs: nowMs },
        accepted: true,
        speedKmh: 0,
      };
    }

    const dtSec = Math.max(0.25, (nowMs - this.lastTimestampMs) / 1000);
    const prevPt: LatLngPoint = { lat: this.lat, lng: this.lng };
    const jumpKm = haversineDistanceKm(prevPt, raw);
    const rawSpeedKmh = (jumpKm / dtSec) * 3600;

    // Reject impossible teleportation spikes (> 38 km/h for running/sprinting)
    if (dtSec < 15 && rawSpeedKmh > 38) {
      return { point: raw, accepted: false, speedKmh: 0 };
    }

    // Reject stationary indoor GPS drift when displacement is inside noise floor
    const minMovementKm = Math.max(0.0032, (Math.min(rawAcc, 22) * 0.35) / 1000);
    if (jumpKm < minMovementKm && dtSec < 6) {
      return { point: raw, accepted: false, speedKmh: 0 };
    }

    // Kalman prediction & update step
    this.variance += dtSec * this.processNoiseMps * this.processNoiseMps;
    const measurementVar = rawAcc * rawAcc;
    const gain = this.variance / (this.variance + measurementVar);

    this.lat += gain * (raw.lat - this.lat);
    this.lng += gain * (raw.lng - this.lng);
    this.variance = (1 - gain) * this.variance;
    this.lastTimestampMs = nowMs;

    const smoothed: LatLngPoint = {
      lat: this.lat,
      lng: this.lng,
      elevationM: raw.elevationM,
      accuracyM: Math.round(Math.sqrt(this.variance)),
      timestampMs: nowMs,
    };

    const filteredDistKm = haversineDistanceKm(prevPt, smoothed);
    const speedKmh = (filteredDistKm / dtSec) * 3600;

    return {
      point: smoothed,
      accepted: filteredDistKm >= 0.002,
      speedKmh: Number.isFinite(speedKmh) ? speedKmh : 0,
    };
  }
}

/**
 * Multi-stage high-accuracy GPS resolver:
 * takes fast initial lock, refines up to 5.5s with high accuracy, and keeps the lowest-error fix.
 */
export async function fetchHighAccuracyPosition(
  promptIfNeeded: boolean = true
): Promise<{ point: LatLngPoint | null; denied: boolean }> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
    return new Promise((resolve) => {
      let best: LatLngPoint | null = null;
      let denied = false;
      let finished = false;
      let watchId: number | null = null;

      const finish = () => {
        if (finished) return;
        finished = true;
        if (watchId !== null) {
          try {
            navigator.geolocation.clearWatch(watchId);
          } catch {}
        }
        resolve({ point: best, denied });
      };

      const acceptSample = (pos: GeolocationPosition) => {
        const pt: LatLngPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          elevationM: pos.coords.altitude ?? 200,
          accuracyM: Math.round(pos.coords.accuracy ?? 80),
          timestampMs: pos.timestamp || Date.now(),
        };
        if (!best || (pt.accuracyM ?? 9999) < (best.accuracyM ?? 9999)) {
          best = pt;
        }
        if ((pt.accuracyM ?? 999) <= 25) {
          finish();
        }
      };

      const timer = setTimeout(finish, 6000);

      // Fast low-accuracy kick so initial fix arrives immediately if GPS hardware is slow
      navigator.geolocation.getCurrentPosition(
        (pos) => acceptSample(pos),
        (err) => {
          if (err?.code === 1) {
            denied = true;
            clearTimeout(timer);
            finish();
          }
        },
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 30000 }
      );

      // Simultaneous high-accuracy refinement watch
      try {
        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            acceptSample(pos);
            if (best && (best.accuracyM ?? 999) <= 25) {
              clearTimeout(timer);
              finish();
            }
          },
          () => {},
          { enableHighAccuracy: true, timeout: 5500, maximumAge: 0 }
        );
      } catch {}
    });
  }

  try {
    const Location = await import('expo-location');
    const perm = await Location.getForegroundPermissionsAsync();
    let status = perm.status;
    if (status !== 'granted' && promptIfNeeded) {
      const req = await Location.requestForegroundPermissionsAsync();
      status = req.status;
    }
    if (status !== 'granted') {
      return { point: null, denied: status === 'denied' };
    }

    let bestPt: LatLngPoint | null = null;
    try {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 120000 });
      if (last?.coords) {
        bestPt = {
          lat: last.coords.latitude,
          lng: last.coords.longitude,
          elevationM: last.coords.altitude ?? 200,
          accuracyM: Math.round(last.coords.accuracy ?? 80),
          timestampMs: last.timestamp || Date.now(),
        };
      }
    } catch {}

    try {
      const high = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      if (high?.coords) {
        const highPt: LatLngPoint = {
          lat: high.coords.latitude,
          lng: high.coords.longitude,
          elevationM: high.coords.altitude ?? 200,
          accuracyM: Math.round(high.coords.accuracy ?? 25),
          timestampMs: high.timestamp || Date.now(),
        };
        if (
          !bestPt ||
          (highPt.accuracyM ?? 999) <= (bestPt.accuracyM ?? 999) ||
          (highPt.accuracyM ?? 999) <= 50
        ) {
          bestPt = highPt;
        }
      }
    } catch {
      if (!bestPt) {
        const bal = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        bestPt = {
          lat: bal.coords.latitude,
          lng: bal.coords.longitude,
          elevationM: bal.coords.altitude ?? 200,
          accuracyM: Math.round(bal.coords.accuracy ?? 60),
          timestampMs: bal.timestamp || Date.now(),
        };
      }
    }

    return { point: bestPt, denied: false };
  } catch {
    return { point: null, denied: false };
  }
}

/**
 * Forward geocoding search for manual Location Correction (streets, parks, neighborhoods, tracks).
 */
export async function searchPlacesByQuery(
  query: string,
  near?: LatLngPoint | null
): Promise<PlaceSearchSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const providerStatus = await fetchMapProviderStatus();
  if (providerStatus.provider === 'google' || providerStatus.provider === 'mapbox') {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 5000);
    try {
      const baseUrl = getBackendBaseUrl();
      const nearQs = near
        ? `&lat=${encodeURIComponent(near.lat.toFixed(5))}&lng=${encodeURIComponent(
            near.lng.toFixed(5)
          )}`
        : '';
      const res = await fetch(
        `${baseUrl}/api/maps/search?q=${encodeURIComponent(trimmed)}${nearQs}`,
        { signal: ctrl.signal }
      );
      clearTimeout(tid);
      if (res.ok) {
        const json: any = await res.json();
        const items: any[] = Array.isArray(json?.results) ? json.results : [];
        if (items.length > 0) {
          return items.map((r, i) => ({
            id: String(r.id || `srv_${i}`),
            title: String(r.title || trimmed),
            subtitle: String(r.subtitle || ''),
            point: {
              lat: Number(r.point?.lat),
              lng: Number(r.point?.lng),
              elevationM: near?.elevationM ?? 200,
            },
          }));
        }
      }
    } catch {
      clearTimeout(tid);
    }
  }

  const results: PlaceSearchSuggestion[] = [];
  const seenKeys = new Set<string>();

  // Primary: ArcGIS World Geocoder returns precise street / block / colony / building candidates
  const arcCtrl = new AbortController();
  const arcTid = setTimeout(() => arcCtrl.abort(), 4500);
  try {
    const locationBias = near
      ? `&location=${encodeURIComponent(`${near.lng.toFixed(5)},${near.lat.toFixed(5)}`)}`
      : '';
    const arcUrl = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?SingleLine=${encodeURIComponent(
      trimmed
    )}&f=pjson&maxLocations=5${locationBias}&outFields=Match_addr,Place_addr,LongLabel,ShortLabel`;
    const res = await fetch(arcUrl, { signal: arcCtrl.signal });
    if (res.ok) {
      const json = await res.json();
      const candidates: any[] = Array.isArray(json?.candidates) ? json.candidates : [];
      for (let i = 0; i < candidates.length; i += 1) {
        const c = candidates[i];
        const lat = Number(c?.location?.y);
        const lng = Number(c?.location?.x);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const attrs = c?.attributes || {};
        const title = String(
          attrs.ShortLabel || c.address || trimmed
        ).trim();
        const subtitle = String(
          attrs.Place_addr || attrs.LongLabel || c.address || ''
        ).trim();
        const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        results.push({
          id: `arc_${i}_${key}`,
          title,
          subtitle,
          point: { lat, lng, elevationM: near?.elevationM ?? 200 },
        });
      }
    }
  } catch {}
  clearTimeout(arcTid);

  if (results.length >= 3) {
    return results.slice(0, 5);
  }

  // Secondary: Nominatim search fallback
  const nomCtrl = new AbortController();
  const nomTid = setTimeout(() => nomCtrl.abort(), 4500);
  try {
    let viewboxParam = '';
    if (near) {
      const d = 0.45;
      viewboxParam = `&viewbox=${(near.lng - d).toFixed(3)},${(near.lat + d).toFixed(3)},${(
        near.lng + d
      ).toFixed(3)},${(near.lat - d).toFixed(3)}`;
    }
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&addressdetails=1${viewboxParam}&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, {
      headers: { 'Accept-Language': 'en' },
      signal: nomCtrl.signal,
    });
    if (res.ok) {
      const items = await res.json();
      if (Array.isArray(items)) {
        for (let idx = 0; idx < items.length; idx += 1) {
          const item = items[idx];
          const lat = Number(item?.lat);
          const lng = Number(item?.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          const display = String(item?.display_name || '');
          const parts = display
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const title = String(item?.name || parts[0] || trimmed);
          const subtitle = parts.slice(1, 4).join(', ') || display;
          results.push({
            id: `nom_${item?.place_id || idx}`,
            title,
            subtitle,
            point: { lat, lng, elevationM: near?.elevationM ?? 200 },
          });
        }
      }
    }
  } catch {}
  clearTimeout(nomTid);

  return results.slice(0, 5);
}

export function classifyMovementActivity(
  speedKmh: number
): TrackRecognitionStatus['activityLabel'] {
  if (!Number.isFinite(speedKmh) || speedKmh < 1.6) return 'Still';
  if (speedKmh < 6.6) return 'Walking';
  if (speedKmh < 10.6) return 'Easy Jog';
  if (speedKmh < 15.2) return 'Tempo Run';
  return 'Sprint';
}

/**
 * Closest perpendicular distance (meters) from a GPS sample to a polyline track/route.
 */
export function distancePointToPolylineM(
  pt: LatLngPoint,
  poly: LatLngPoint[]
): number {
  if (!poly || poly.length === 0) return Infinity;
  if (poly.length === 1) return haversineDistanceKm(pt, poly[0]) * 1000;

  const cosLat = Math.max(0.2, Math.cos((pt.lat * Math.PI) / 180));
  const mPerDegLat = 111132;
  const mPerDegLng = 111320 * cosLat;

  const px = pt.lng * mPerDegLng;
  const py = pt.lat * mPerDegLat;

  let minSq = Infinity;
  for (let i = 1; i < poly.length; i += 1) {
    const ax = poly[i - 1].lng * mPerDegLng;
    const ay = poly[i - 1].lat * mPerDegLat;
    const bx = poly[i].lng * mPerDegLng;
    const by = poly[i].lat * mPerDegLat;
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    let t = 0;
    if (lenSq > 1e-6) {
      t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
    }
    const cx = ax + t * abx;
    const cy = ay + t * aby;
    const dx = px - cx;
    const dy = py - cy;
    const dSq = dx * dx + dy * dy;
    if (dSq < minSq) minSq = dSq;
  }
  return Math.round(Math.sqrt(minSq));
}

/**
 * Recognizes track shape, laps on oval/loop tracks, and percentage adherence to a target route.
 */
export function analyzeTrackRecognition(
  trace: LatLngPoint[],
  targetCourse?: RunningCourse | null,
  latestSpeedKmh: number = 0
): TrackRecognitionStatus {
  const activityLabel = classifyMovementActivity(latestSpeedKmh);
  let lapCount = 0;
  let patternLabel: TrackRecognitionStatus['patternLabel'] = 'Road / Trail';

  if (trace.length >= 6) {
    const anchor = trace[0];
    let leftAnchorZone = false;
    let furthestFromStartKm = 0;
    let runCumulativeAtExit = 0;
    let cumKm = 0;

    for (let i = 1; i < trace.length; i += 1) {
      cumKm += haversineDistanceKm(trace[i - 1], trace[i]);
      const distStartM = haversineDistanceKm(anchor, trace[i]) * 1000;
      if (distStartM > furthestFromStartKm * 1000) {
        furthestFromStartKm = distStartM / 1000;
      }

      if (!leftAnchorZone && distStartM > 65) {
        leftAnchorZone = true;
        runCumulativeAtExit = cumKm;
      } else if (leftAnchorZone && distStartM <= 38 && cumKm - runCumulativeAtExit >= 0.22) {
        lapCount += 1;
        leftAnchorZone = false;
        runCumulativeAtExit = cumKm;
      }
    }

    const endDistM = haversineDistanceKm(anchor, trace[trace.length - 1]) * 1000;
    if (lapCount >= 2) {
      patternLabel = 'Oval / Laps';
    } else if (lapCount === 1 || (cumKm >= 0.35 && endDistM <= 75)) {
      patternLabel = 'Closed Loop';
    } else if (cumKm >= 0.45 && furthestFromStartKm > 0.15 && endDistM < furthestFromStartKm * 400) {
      patternLabel = 'Out & Back';
    }
  }

  let routeMatchPct: number | null = null;
  let offRouteMeters: number | null = null;

  if (targetCourse && targetCourse.coordinates.length >= 2 && trace.length >= 1) {
    const latest = trace[trace.length - 1];
    offRouteMeters = distancePointToPolylineM(latest, targetCourse.coordinates);

    let onTrackSamples = 0;
    for (const p of trace) {
      if (distancePointToPolylineM(p, targetCourse.coordinates) <= 55) {
        onTrackSamples += 1;
      }
    }
    routeMatchPct = Math.round((onTrackSamples / trace.length) * 100);
  }

  return {
    activityLabel,
    patternLabel,
    lapCount,
    routeMatchPct,
    offRouteMeters,
  };
}

function simplifyDouglasPeucker(
  points: LatLngPoint[],
  toleranceMeters: number = 6
): LatLngPoint[] {
  if (points.length <= 4) return points;
  const toSqDist = (p: LatLngPoint, a: LatLngPoint, b: LatLngPoint) =>
    distancePointToPolylineM(p, [a, b]);

  let maxD = 0;
  let idx = 0;
  const end = points.length - 1;
  for (let i = 1; i < end; i += 1) {
    const d = toSqDist(points[i], points[0], points[end]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > toleranceMeters) {
    const left = simplifyDouglasPeucker(points.slice(0, idx + 1), toleranceMeters);
    const right = simplifyDouglasPeucker(points.slice(idx), toleranceMeters);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

/**
 * Matches a noisy recorded GPS trace onto real walkable paths/streets via OSRM `/match/v1/foot`.
 * Preserves the Kalman-smoothed trace cleanly if the user ran inside a stadium track or unmapped park.
 */
export async function snapTraceToMatchedTrack(
  trace: LatLngPoint[]
): Promise<{ coordinates: LatLngPoint[]; matchedToRoad: boolean }> {
  if (!trace || trace.length < 4) {
    return { coordinates: trace, matchedToRoad: false };
  }

  let simplified = simplifyDouglasPeucker(trace, 7);
  if (simplified.length > 36) {
    const step = simplified.length / 36;
    const sampled: LatLngPoint[] = [];
    for (let i = 0; i < 36; i += 1) {
      sampled.push(simplified[Math.min(simplified.length - 1, Math.floor(i * step))]);
    }
    simplified = sampled;
  }
  if (simplified.length < 3) {
    return { coordinates: trace, matchedToRoad: false };
  }

  const rawDist = polylineDistanceKm(trace);
  if (rawDist < 0.08) {
    return { coordinates: trace, matchedToRoad: false };
  }

  const coordStr = simplified
    .map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`)
    .join(';');
  const radiuses = simplified.map(() => '25').join(';');

  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://router.project-osrm.org/match/v1/foot/${coordStr}?overview=full&geometries=geojson&radiuses=${radiuses}&gaps=ignore&tidy=true`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(tid);
    if (!res.ok) return { coordinates: trace, matchedToRoad: false };
    const json = await res.json();
    const match = json?.matchings?.[0];
    const coords: [number, number][] | undefined = match?.geometry?.coordinates;
    const confidence = Number(match?.confidence ?? 0);

    if (!Array.isArray(coords) || coords.length < 4 || confidence < 0.42) {
      return { coordinates: trace, matchedToRoad: false };
    }

    const baseEl = Number(trace[0].elevationM ?? 200);
    const matchedPts: LatLngPoint[] = coords.map(([lng, lat]) => ({
      lat,
      lng,
      elevationM: baseEl,
    }));
    const matchedDist = polylineDistanceKm(matchedPts);

    if (matchedDist < rawDist * 0.72 || matchedDist > rawDist * 1.38) {
      return { coordinates: trace, matchedToRoad: false };
    }

    return { coordinates: matchedPts, matchedToRoad: true };
  } catch {
    clearTimeout(tid);
    return { coordinates: trace, matchedToRoad: false };
  }
}

const memoryTrackCache = new Map<string, RunningCourse[]>();

/**
 * Queries real OpenStreetMap running tracks (`leisure=track`) and named park/trail footpaths
 * around the user's location using Overpass API, returning genuine recognized local courses.
 */
export async function discoverNearbyTracks(
  center: LatLngPoint
): Promise<RunningCourse[]> {
  const gridKey = `${center.lat.toFixed(2)}_${center.lng.toFixed(2)}`;
  const memHit = memoryTrackCache.get(gridKey);
  if (memHit) return memHit;

  try {
    const cachedRaw = await AsyncStorage.getItem(`${TRACK_DISCOVERY_CACHE_PREFIX}${gridKey}`);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw) as {
        savedAtMs: number;
        courses: RunningCourse[];
      };
      if (
        Array.isArray(parsed?.courses) &&
        Date.now() - Number(parsed?.savedAtMs || 0) < 24 * 3600 * 1000
      ) {
        memoryTrackCache.set(gridKey, parsed.courses);
        return parsed.courses;
      }
    }
  } catch {}

  const query = `[out:json][timeout:6];(way["leisure"="track"](around:2600,${center.lat.toFixed(
    5
  )},${center.lng.toFixed(
    5
  )});way["highway"~"footway|path|cycleway"]["name"](around:1600,${center.lat.toFixed(
    5
  )},${center.lng.toFixed(5)}););out geom 18;`;

  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(
      `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`,
      { signal: controller.signal }
    );
    clearTimeout(tid);
    if (!res.ok) return [];
    const json = await res.json();
    const elements: any[] = Array.isArray(json?.elements) ? json.elements : [];

    const seenNames = new Set<string>();
    const recognized: RunningCourse[] = [];
    const baseEl = Number(center.elevationM ?? 200);

    for (const el of elements) {
      const geom: { lat: number; lon: number }[] = Array.isArray(el?.geometry)
        ? el.geometry
        : [];
      if (geom.length < 4) continue;

      const tags = el?.tags || {};
      const isTrack = tags.leisure === 'track' || tags.sport === 'running' || tags.sport === 'athletics';
      const rawName = String(tags.name || (isTrack ? 'Local Running Track' : '')).trim();
      if (!rawName) continue;

      const normName = rawName.toLowerCase();
      if (seenNames.has(normName)) continue;

      const pts: LatLngPoint[] = geom.map((g) => ({
        lat: Number(g.lat),
        lng: Number(g.lon),
        elevationM: baseEl,
      }));
      const rawDistKm = polylineDistanceKm(pts);
      if (rawDistKm < 0.16 || rawDistKm > 18) continue;

      // Ensure short athletic tracks show realistic clean length & loop closure
      const firstPt = pts[0];
      const lastPt = pts[pts.length - 1];
      const isClosed = haversineDistanceKm(firstPt, lastPt) < 0.08;
      const distKm = Math.round(rawDistKm * 100) / 100;

      seenNames.add(normName);
      recognized.push({
        id: `osm_${el.id}`,
        name: rawName,
        shortLabel: rawName.length > 18 ? `${rawName.slice(0, 17).trim()}…` : rawName,
        difficulty: isTrack ? 'Tempo' : 'Easy',
        surface: isTrack ? 'Track Oval' : 'Park Loop',
        recognizedKind: isTrack ? 'track' : isClosed ? 'park_loop' : 'out_back',
        distanceKm: distKm,
        elevationGainM: Math.max(4, computeElevationGainM(pts)),
        estDurationMin: Math.max(3, Math.round(distKm * 5.6)),
        highlights: isTrack
          ? ['Recognized running track', 'Auto lap counting', 'Flat speed interval surface']
          : ['Recognized local path', 'Auto track matching', 'Traffic-light free stretch'],
        coordinates: pts,
      });

      if (recognized.length >= 4) break;
    }

    // Sort athletic ovals & nearest tracks first
    recognized.sort((a, b) => {
      if (a.recognizedKind === 'track' && b.recognizedKind !== 'track') return -1;
      if (b.recognizedKind === 'track' && a.recognizedKind !== 'track') return 1;
      const distA = haversineDistanceKm(center, a.coordinates[0]);
      const distB = haversineDistanceKm(center, b.coordinates[0]);
      return distA - distB;
    });

    if (recognized.length > 0) {
      memoryTrackCache.set(gridKey, recognized);
      try {
        await AsyncStorage.setItem(
          `${TRACK_DISCOVERY_CACHE_PREFIX}${gridKey}`,
          JSON.stringify({ savedAtMs: Date.now(), courses: recognized })
        );
      } catch {}
    }

    return recognized;
  } catch {
    clearTimeout(tid);
    return [];
  }
}

/**
 * Returns an empty array because OpenFreeMap + MapLibre GL renders street, park,
 * and locality labels directly inside WebGL at 60fps.
 */
export async function discoverNearbyPlaceLabels(
  _center: LatLngPoint
): Promise<MapPlaceLabel[]> {
  return [];
}

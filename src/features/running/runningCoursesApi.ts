import AsyncStorage from '@react-native-async-storage/async-storage';
import { getBackendBaseUrl } from '../../services/aiChatService';
import { getSupabaseAccessToken, supabase } from '../../services/supabaseClient';
import { isRunningCoursesEnabled } from '../../config/featureFlags';
import { RUNNING_COURSES_CONFIG } from './courseClassifierConfig';
import type { LatLngPoint, RunningCourse } from './runCourses';
import type { RunningCourseTier } from './courseClassifier';

export interface ViewportBBox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
  zoom: number;
}

export interface NearbyCourseItem {
  id: string;
  name: string;
  tier: RunningCourseTier;
  surface: string;
  length_m: number;
  distance_m: number;
  min_lng: number;
  min_lat: number;
  max_lng: number;
  max_lat: number;
  distinct_users: number;
  geojson: {
    type: 'LineString' | 'MultiLineString';
    coordinates: any;
  };
}

export interface RunningCourseFeatureCollection {
  type: 'FeatureCollection';
  features: any[];
}

export interface CuratedAdminCourseItem {
  id: string;
  name: string;
  surface: string;
  notes: string;
  status: 'pending' | 'approved' | 'rejected';
  source_kind: string;
  length_m: number;
  geojson: any;
  created_at: string;
}

const VIEWPORT_CACHE_PREFIX = '@hf_running_vp_v1_';
const memoryViewportCache = new Map<
  string,
  { savedAtMs: number; geojson: RunningCourseFeatureCollection }
>();

function viewportCacheKey(b: ViewportBBox): string {
  return `${b.minLng.toFixed(3)}_${b.minLat.toFixed(3)}_${b.maxLng.toFixed(3)}_${b.maxLat.toFixed(3)}_z${Math.round(b.zoom)}`;
}

export async function invalidateRunningCourseCaches(): Promise<void> {
  memoryViewportCache.clear();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const toRemove = keys.filter((k) => k.startsWith(VIEWPORT_CACHE_PREFIX));
    if (toRemove.length > 0) {
      await AsyncStorage.multiRemove(toRemove);
    }
  } catch {}
}

export function getSatelliteConfig(): {
  available: boolean;
  tileUrl: string | null;
  esriCredits: string;
} {
  const esriKey = process.env.EXPO_PUBLIC_ESRI_API_KEY?.trim() || '';
  if (!isRunningCoursesEnabled()) {
    return {
      available: true,
      tileUrl:
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      esriCredits: 'Powered by Esri · Earthstar Geographics, Maxar',
    };
  }
  if (esriKey) {
    return {
      available: true,
      tileUrl: `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(
        esriKey
      )}`,
      esriCredits: 'Powered by Esri · Earthstar Geographics, Maxar',
    };
  }
  if (__DEV__) {
    return {
      available: true,
      tileUrl:
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      esriCredits: 'Powered by Esri · Dev imagery fallback (add EXPO_PUBLIC_ESRI_API_KEY)',
    };
  }
  return {
    available: false,
    tileUrl: null,
    esriCredits: '',
  };
}

export async function fetchRunningCoursesViewport(
  bbox: ViewportBBox,
  bypassCache: boolean = false
): Promise<RunningCourseFeatureCollection> {
  const empty: RunningCourseFeatureCollection = { type: 'FeatureCollection', features: [] };
  if (!isRunningCoursesEnabled()) return empty;
  if (bbox.zoom < RUNNING_COURSES_CONFIG.mapViewport.minZoom) return empty;

  const key = viewportCacheKey(bbox);
  const ttlMs = RUNNING_COURSES_CONFIG.mapViewport.cacheTtlHours * 3600 * 1000;

  if (!bypassCache) {
    const mem = memoryViewportCache.get(key);
    if (mem && Date.now() - mem.savedAtMs < ttlMs) {
      return mem.geojson;
    }
    try {
      const raw = await AsyncStorage.getItem(`${VIEWPORT_CACHE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.geojson && Date.now() - Number(parsed.savedAtMs || 0) < ttlMs) {
          memoryViewportCache.set(key, { savedAtMs: parsed.savedAtMs, geojson: parsed.geojson });
          return parsed.geojson;
        }
      }
    } catch {}
  }

  let resolved: RunningCourseFeatureCollection | null = null;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session?.access_token) {
      const { data, error } = await supabase.rpc('get_running_courses', {
        min_lng: bbox.minLng,
        min_lat: bbox.minLat,
        max_lng: bbox.maxLng,
        max_lat: bbox.maxLat,
        zoom: bbox.zoom,
      });
      if (!error && data && Array.isArray((data as any).features)) {
        resolved = data as RunningCourseFeatureCollection;
      }
    }
  } catch {}

  if (!resolved) {
    try {
      const token = await getSupabaseAccessToken();
      if (token) {
        const params = new URLSearchParams({
          minLng: String(bbox.minLng),
          minLat: String(bbox.minLat),
          maxLng: String(bbox.maxLng),
          maxLat: String(bbox.maxLat),
          zoom: String(bbox.zoom),
        });
        const res = await fetch(
          `${getBackendBaseUrl()}/api/running/courses/viewport?${params.toString()}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (res.ok) {
          const json = await res.json();
          if (json && Array.isArray(json.features)) {
            resolved = json as RunningCourseFeatureCollection;
          }
        }
      }
    } catch {}
  }

  const finalData = resolved || empty;
  const entry = { savedAtMs: Date.now(), geojson: finalData };
  memoryViewportCache.set(key, entry);
  AsyncStorage.setItem(`${VIEWPORT_CACHE_PREFIX}${key}`, JSON.stringify(entry)).catch(() => {});
  return finalData;
}

export async function fetchNearbyRunningCourses(params: {
  lat: number;
  lng: number;
  radiusM?: number;
  minLenM?: number;
  maxLenM?: number | null;
}): Promise<NearbyCourseItem[]> {
  if (!isRunningCoursesEnabled()) return [];

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session?.access_token) {
      const { data, error } = await supabase.rpc('get_nearby_courses', {
        lat: params.lat,
        lng: params.lng,
        radius_m: params.radiusM ?? RUNNING_COURSES_CONFIG.mapViewport.defaultSearchRadiusMeters,
        min_len_m: params.minLenM ?? 0,
        max_len_m: params.maxLenM ?? null,
      });
      if (!error && Array.isArray(data)) {
        return data as NearbyCourseItem[];
      }
    }
  } catch {}

  try {
    const token = await getSupabaseAccessToken();
    if (!token) return [];
    const qs = new URLSearchParams({
      lat: String(params.lat),
      lng: String(params.lng),
      radiusM: String(
        params.radiusM ?? RUNNING_COURSES_CONFIG.mapViewport.defaultSearchRadiusMeters
      ),
      minLenM: String(params.minLenM ?? 0),
    });
    if (params.maxLenM != null) qs.set('maxLenM', String(params.maxLenM));
    const res = await fetch(`${getBackendBaseUrl()}/api/running/courses/nearby?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json = await res.json();
      return Array.isArray(json?.courses) ? json.courses : [];
    }
  } catch {}

  return [];
}

export function extractLineCoordinatesFromGeoJson(geojson: any): LatLngPoint[] {
  if (!geojson) return [];
  if (geojson.type === 'LineString' && Array.isArray(geojson.coordinates)) {
    return geojson.coordinates.map(([lng, lat]: [number, number]) => ({ lat, lng }));
  }
  if (geojson.type === 'MultiLineString' && Array.isArray(geojson.coordinates)) {
    const longest = geojson.coordinates.reduce(
      (best: [number, number][], seg: [number, number][]) =>
        Array.isArray(seg) && seg.length > best.length ? seg : best,
      [] as [number, number][]
    );
    return longest.map(([lng, lat]: [number, number]) => ({ lat, lng }));
  }
  return [];
}

export function nearbyCourseToRunningCourse(item: NearbyCourseItem): RunningCourse {
  const coords = extractLineCoordinatesFromGeoJson(item.geojson);
  const distKm = Math.max(0.1, Math.round((item.length_m / 1000) * 100) / 100);
  const surfaceMap: Record<RunningCourseTier, RunningCourse['surface']> = {
    track: 'Track Oval',
    park: 'Park Loop',
    route: 'Ridge Trail',
    popular: 'Road',
    verified: 'Park Loop',
  };
  return {
    id: item.id,
    name: item.name,
    shortLabel: item.name.length > 20 ? `${item.name.slice(0, 19).trim()}…` : item.name,
    difficulty: item.tier === 'track' ? 'Tempo' : distKm >= 5 ? 'Long' : 'Easy',
    surface: surfaceMap[item.tier] || 'Park Loop',
    recognizedKind:
      item.tier === 'track' ? 'track' : item.tier === 'park' ? 'park_loop' : 'out_back',
    distanceKm: distKm,
    elevationGainM: 0,
    estDurationMin: Math.max(2, Math.round(distKm * 5.8)),
    highlights: [
      `Tier: ${item.tier.toUpperCase()}`,
      `${(item.distance_m / 1000).toFixed(2)} km away`,
    ],
    coordinates: coords,
  };
}

async function authedJsonFetch(path: string, init: RequestInit = {}): Promise<any> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error('Sign in required');
  const res = await fetch(`${getBackendBaseUrl()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || `Request failed (${res.status})`);
  }
  return json;
}

export async function fetchRunningUserSettings(): Promise<{
  helpImproveRoutes: boolean;
  isAdmin: boolean;
}> {
  if (!isRunningCoursesEnabled()) return { helpImproveRoutes: false, isAdmin: false };
  try {
    const json = await authedJsonFetch('/api/running/settings');
    return {
      helpImproveRoutes: Boolean(json?.helpImproveRoutes),
      isAdmin: Boolean(json?.isAdmin),
    };
  } catch {
    return { helpImproveRoutes: false, isAdmin: false };
  }
}

export async function setHelpImproveRoutesOptIn(helpImproveRoutes: boolean): Promise<void> {
  await authedJsonFetch('/api/running/settings', {
    method: 'PUT',
    body: JSON.stringify({ helpImproveRoutes }),
  });
  await invalidateRunningCourseCaches();
}

export async function uploadCompletedRunToServer(payload: {
  id: string;
  courseId?: string;
  courseName: string;
  startedAtIso: string;
  durationSec: number;
  distanceKm: number;
  avgPaceSecPerKm: number;
  caloriesBurned: number;
  elevationGainM: number;
  points: LatLngPoint[];
}): Promise<{ optInContributed: boolean; matchedSegmentCount: number } | null> {
  if (!isRunningCoursesEnabled() || payload.points.length < 2) return null;
  try {
    const json = await authedJsonFetch('/api/running/runs/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (json?.matchedSegmentCount > 0) {
      await invalidateRunningCourseCaches();
    }
    return {
      optInContributed: Boolean(json?.optInContributed),
      matchedSegmentCount: Number(json?.matchedSegmentCount || 0),
    };
  } catch {
    return null;
  }
}

export async function submitCourseSuggestion(payload: {
  name: string;
  surface: string;
  notes: string;
  points: LatLngPoint[];
}): Promise<{ id: string; lengthM: number }> {
  const json = await authedJsonFetch('/api/running/suggestions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return json.suggestion;
}

export async function adminListCuratedCourses(): Promise<CuratedAdminCourseItem[]> {
  const json = await authedJsonFetch('/api/running/admin/courses');
  return Array.isArray(json?.courses) ? json.courses : [];
}

export async function adminCreateCuratedCourse(payload: {
  name: string;
  surface: string;
  notes: string;
  sourceKind: 'admin_draw' | 'admin_run';
  points: LatLngPoint[];
}): Promise<void> {
  await authedJsonFetch('/api/running/admin/courses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  await invalidateRunningCourseCaches();
}

export async function adminUpdateCuratedCourse(
  id: string,
  patch: {
    name?: string;
    surface?: string;
    notes?: string;
    status?: 'approved' | 'rejected' | 'pending';
  }
): Promise<void> {
  await authedJsonFetch(`/api/running/admin/courses/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  await invalidateRunningCourseCaches();
}

export async function adminDeleteCuratedCourse(id: string): Promise<void> {
  await authedJsonFetch(`/api/running/admin/courses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await invalidateRunningCourseCaches();
}

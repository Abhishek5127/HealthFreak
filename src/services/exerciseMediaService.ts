import { Image as ExpoImage } from 'expo-image';
import { getAuthHeaders } from './apiClient';
import { getBackendBaseUrl } from './aiChatService';
import {
  getAllCuratedMotionSpecs,
  resolveExerciseMotionSpec,
} from '../features/activity/components/anatomy3d/exerciseMotionCatalog';

const BACKEND_URL = getBackendBaseUrl();
const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://tzeojqnsumumdazvwveo.supabase.co'
).replace(/\/+$/, '');

const CURATED_SPECS = getAllCuratedMotionSpecs();
const CURATED_PREVIEW_IDS = new Set(CURATED_SPECS.map((s) => s.sourceId));
const PREVIEW_ID_BY_ARCHETYPE = new Map<string, string>();
for (const spec of CURATED_SPECS) {
  if (!PREVIEW_ID_BY_ARCHETYPE.has(spec.archetype)) {
    PREVIEW_ID_BY_ARCHETYPE.set(spec.archetype, spec.sourceId);
  }
}

function buildPublicExercisePreviewUrl(sourceId: string): string {
  return `${SUPABASE_URL}/storage/v1/object/public/app-assets/exercise-previews/${sourceId}.jpg`;
}

export interface ExerciseListMediaItem {
  id: string;
  source_id: string;
  name: string;
  target_muscle: string;
  equipment: string;
  location: 'home' | 'gym' | 'both';
  thumb_path: string;
  thumb_url: string | null;
  attribution: string;
}

export interface ExerciseOpenedMedia {
  id: string;
  source_id: string;
  name: string;
  thumb_path: string;
  gif_path: string;
  thumbUrl: string | null;
  gifUrl: string | null;
  attribution: string;
  steps_en: string[];
  steps_hi: string[];
}

async function buildHeaders(): Promise<Record<string, string>> {
  return getAuthHeaders({ 'Content-Type': 'application/json' });
}

/**
 * Returns an expo-image source object with a stable cacheKey.
 * Prefers non-expiring 3D key-moment previews hosted in Supabase `app-assets/exercise-previews/`,
 * falling back cleanly to signed URLs or archetype matches for legacy cached chat cards.
 */
export function getCachedExerciseImageSource(
  signedUrl: string | null | undefined,
  storagePath?: string | null,
  sourceId?: string | null,
  exerciseName?: string | null
) {
  const cleanPath = String(storagePath || '').replace(/^\/+/, '');
  if (signedUrl && signedUrl.includes('/exercise-previews/')) {
    return {
      uri: signedUrl,
      cacheKey: `exercise-preview:${cleanPath || sourceId || signedUrl}`,
    };
  }

  if (cleanPath.startsWith('previews/')) {
    const file = cleanPath.slice('previews/'.length);
    return {
      uri: `${SUPABASE_URL}/storage/v1/object/public/app-assets/exercise-previews/${file}`,
      cacheKey: `exercise-preview:${cleanPath}`,
    };
  }

  const rawId = String(sourceId || '').trim();
  if (rawId && CURATED_PREVIEW_IDS.has(rawId)) {
    return {
      uri: buildPublicExercisePreviewUrl(rawId),
      cacheKey: `exercise-preview:${rawId}`,
    };
  }

  if (exerciseName || rawId) {
    const resolved = resolveExerciseMotionSpec(exerciseName || undefined, rawId || undefined);
    const matchedId = CURATED_PREVIEW_IDS.has(resolved.sourceId)
      ? resolved.sourceId
      : PREVIEW_ID_BY_ARCHETYPE.get(resolved.archetype);
    if (matchedId) {
      return {
        uri: buildPublicExercisePreviewUrl(matchedId),
        cacheKey: `exercise-preview:${matchedId}`,
      };
    }
  }

  if (!signedUrl) return undefined;
  return {
    uri: signedUrl,
    cacheKey: `exercise-media:${cleanPath || signedUrl}`,
  };
}

/**
 * Prefetches list thumbnails to device disk cache. Never prefetches GIFs.
 */
export async function prefetchExerciseThumbnails(items: Pick<ExerciseListMediaItem, 'thumb_url'>[]) {
  const urls = items.map((i) => i.thumb_url).filter((u): u is string => Boolean(u));
  if (urls.length === 0) return;
  try {
    await ExpoImage.prefetch(urls, 'memory-disk');
  } catch {
    // Non-fatal prefetch
  }
}

/**
 * Search exercises (list view returns thumbnails only).
 */
export async function searchExercises(params: {
  query?: string;
  filters?: Record<string, unknown>;
  limit?: number;
  offset?: number;
}) {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/search`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw new Error(`Exercise search failed (${res.status})`);
  }
  return res.json();
}

/**
 * Recommend exercises (list view returns thumbnails only + safety/goal fallback metadata).
 */
export async function recommendExercises(params: {
  location?: 'home' | 'gym' | 'both';
  equipment_owned?: string[];
  goal?: string;
  mood?: string;
  level?: string;
  pain_areas?: string[];
  recently_done_ids?: string[];
  limit?: number;
  offset?: number;
}) {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/recommend`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw new Error(`Exercise recommendation failed (${res.status})`);
  }
  return res.json();
}

/**
 * Fetch the signed GIF URL only when a user opens an exercise detail view.
 */
export async function fetchOpenedExerciseMedia(idOrSourceId: string): Promise<ExerciseOpenedMedia> {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/${encodeURIComponent(idOrSourceId)}/media`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch exercise media (${res.status})`);
  }
  const json = await res.json();
  return json.exercise as ExerciseOpenedMedia;
}

export async function generateWorkoutActivityApi(message: string, exerciseCount = 5) {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/workouts/generate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, source: 'manual', exerciseCount }),
  });
  if (!res.ok) {
    throw new Error(`Failed to generate workout (${res.status})`);
  }
  const json = await res.json();
  return json.workout;
}

export async function fetchLatestWorkoutActivitiesApi(limit = 3) {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/workouts?limit=${limit}`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) return [];
  const json = await res.json();
  return Array.isArray(json.workouts) ? json.workouts : [];
}

export async function markWorkoutActivityCompletedApi(workoutId: string) {
  const headers = await buildHeaders();
  await fetch(`${BACKEND_URL}/api/exercises/workouts/${encodeURIComponent(workoutId)}/complete`, {
    method: 'POST',
    headers,
  }).catch(() => {});
}

export async function swapWorkoutExerciseApi(
  workoutId: string,
  params: { exerciseIndex?: number; exerciseId?: string; swapTargetHint?: string }
) {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/workouts/${encodeURIComponent(workoutId)}/swap`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw new Error(`Failed to swap exercise (${res.status})`);
  }
  const json = await res.json();
  return json.workout;
}

import { Image as ExpoImage } from 'expo-image';
import { getAuthHeaders } from './apiClient';
import { getBackendBaseUrl } from './aiChatService';

const BACKEND_URL = getBackendBaseUrl();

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
 * Returns an expo-image source object with a stable cacheKey tied to the storage path
 * so signed URL query token rotation does not invalidate device disk cache.
 */
export function getCachedExerciseImageSource(signedUrl: string | null, storagePath: string) {
  if (!signedUrl) return undefined;
  return {
    uri: signedUrl,
    cacheKey: `exercise-media:${storagePath}`,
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

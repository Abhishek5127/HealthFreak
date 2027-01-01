import { Image as ExpoImage } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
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

export interface SavedWorkoutExercisePayload {
  exerciseId?: string;
  sourceId?: string;
  name: string;
  targetMuscle?: string;
  muscle_group?: string;
  sets?: number;
  reps?: number | null;
  durationSeconds?: number | null;
  restSeconds?: number;
  instructions?: string;
  thumbPath?: string;
  whyChosen?: string;
}

export interface SavedWorkoutBookmark {
  id: string;
  title: string;
  primaryFocus: string;
  location: string;
  durationMin: number;
  estimatedCalories: number;
  exercises: SavedWorkoutExercisePayload[];
  createdAt: string;
}

const LOCAL_SAVED_WORKOUTS_KEY = '@healthfreak_saved_workouts_v1';

async function loadLocalSavedWorkouts(): Promise<SavedWorkoutBookmark[]> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_SAVED_WORKOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function persistLocalSavedWorkouts(items: SavedWorkoutBookmark[]): Promise<void> {
  try {
    await AsyncStorage.setItem(LOCAL_SAVED_WORKOUTS_KEY, JSON.stringify(items));
  } catch {}
}

export async function getSavedWorkoutsApi(): Promise<SavedWorkoutBookmark[]> {
  const local = await loadLocalSavedWorkouts();
  try {
    const headers = await buildHeaders();
    const res = await fetch(`${BACKEND_URL}/api/exercises/saved`, { method: 'GET', headers });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.workouts)) {
        await persistLocalSavedWorkouts(json.workouts);
        return json.workouts as SavedWorkoutBookmark[];
      }
    }
  } catch {}
  return local;
}

export async function saveWorkoutBookmarkApi(workout: {
  id?: string;
  title: string;
  primaryFocus?: string;
  location?: string;
  durationMin?: number;
  estimatedCalories?: number;
  exercises: SavedWorkoutExercisePayload[];
}): Promise<SavedWorkoutBookmark[]> {
  try {
    const headers = await buildHeaders();
    const res = await fetch(`${BACKEND_URL}/api/exercises/saved`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ workout }),
    });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.workouts)) {
        await persistLocalSavedWorkouts(json.workouts);
        return json.workouts as SavedWorkoutBookmark[];
      }
    }
  } catch {}

  const current = await loadLocalSavedWorkouts();
  const nextItem: SavedWorkoutBookmark = {
    id: workout.id || `saved_wk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: workout.title.trim() || 'Saved Workout',
    primaryFocus: workout.primaryFocus || 'Custom Split',
    location: workout.location || 'home',
    durationMin: workout.durationMin || Math.max(15, workout.exercises.length * 6),
    estimatedCalories: workout.estimatedCalories || Math.max(110, workout.exercises.length * 38),
    exercises: workout.exercises,
    createdAt: new Date().toISOString(),
  };
  const deduped = [nextItem, ...current.filter((w) => w.title.toLowerCase() !== nextItem.title.toLowerCase())].slice(0, 30);
  await persistLocalSavedWorkouts(deduped);
  return deduped;
}

export async function deleteSavedWorkoutApi(savedId: string): Promise<SavedWorkoutBookmark[]> {
  try {
    const headers = await buildHeaders();
    const res = await fetch(`${BACKEND_URL}/api/exercises/saved/${encodeURIComponent(savedId)}`, {
      method: 'DELETE',
      headers,
    });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.workouts)) {
        await persistLocalSavedWorkouts(json.workouts);
        return json.workouts as SavedWorkoutBookmark[];
      }
    }
  } catch {}

  const current = await loadLocalSavedWorkouts();
  const filtered = current.filter((w) => w.id !== savedId);
  await persistLocalSavedWorkouts(filtered);
  return filtered;
}

export async function applySavedWorkoutApi(
  savedId: string,
  localDate?: string
): Promise<{ dailyPlanRow: any; routinePatch: any } | null> {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/saved/${encodeURIComponent(savedId)}/apply`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ localDate }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Failed to apply workout (${res.status})`);
  }
  return {
    dailyPlanRow: json.dailyPlanRow,
    routinePatch: json.routinePatch,
  };
}

export async function addExerciseToRoutineWorkoutApi(params: {
  localDate?: string;
  exerciseId?: string;
  sourceId?: string;
  existingOverride?: any;
}): Promise<{ dailyPlanRow: any; workoutActivity?: any; routinePatch: any }> {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/workouts/routine-add`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Failed to add exercise (${res.status})`);
  }
  return {
    dailyPlanRow: json.dailyPlanRow,
    workoutActivity: json.workoutActivity,
    routinePatch: json.routinePatch,
  };
}

export async function removeExerciseFromRoutineWorkoutApi(params: {
  localDate?: string;
  exerciseId?: string;
  sourceId?: string;
}): Promise<{ dailyPlanRow: any; routinePatch: any }> {
  const headers = await buildHeaders();
  const res = await fetch(`${BACKEND_URL}/api/exercises/workouts/routine-remove`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Failed to remove exercise (${res.status})`);
  }
  return {
    dailyPlanRow: json.dailyPlanRow,
    routinePatch: json.routinePatch,
  };
}

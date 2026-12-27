import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ImageSource } from 'expo-image';
import {
  ActivitySession,
  DailyActivityItem,
  MasterPlanDetails,
  MasterPlanWorkoutExercise,
  WorkoutActivityData,
  WorkoutActivityExercise,
} from '../../types';
import { getCachedExerciseImageSource } from '../../services/exerciseMediaService';
import {
  ExerciseAnimationKey,
  resolveExerciseAnimationKey,
  SHOWCASE_3D_STEPS,
} from '../activity/components/anatomy3d/showcaseWorkouts';

export interface RoutineWorkoutExercise {
  id: string;
  sourceId: string;
  name: string;
  targetMuscle: string;
  secondaryMuscles: string[];
  sets: number;
  reps: number | null;
  repsLabel: string;
  durationSeconds: number | null;
  restSeconds: number;
  equipment: string;
  instructions: string;
  exerciseKey: ExerciseAnimationKey;
  previewSource: ImageSource | number | undefined;
}

export interface RoutineTodayWorkout {
  workoutSignature: string;
  workoutActivityId?: string;
  movementActivityId?: string;
  planName: string;
  primaryFocus: string;
  locationLabel: string;
  durationMin: number;
  exercises: RoutineWorkoutExercise[];
  isCompletedInApp: boolean;
}

const WORKOUT_DONE_STORAGE_PREFIX = 'HEALTHFREAK_ROUTINE_WORKOUT_DONE_V1_';

function cleanExerciseTitle(raw: string): string {
  return String(raw || '')
    .replace(/\s*\((?:male|female)\)\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanWorkoutPlanHeading(raw: string): string {
  const cleaned = cleanExerciseTitle(raw)
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/_/g, ' ')
    .replace(/\bPlan$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned || RAW_NON_WORKOUT_GOALS.has(cleaned.toLowerCase())) {
    return "Today's Session";
  }
  return cleaned;
}

const RAW_NON_WORKOUT_GOALS = new Set([
  'acne_control',
  'acne control',
  'skincare_glow',
  'skincare glow',
  'clear_skin',
  'clear skin',
  'hair_health',
  'hair health',
  'pcos_pcod',
  'pcos pcod',
  'hormone balance',
  'hormonal balance',
  'thyroid_health',
  'thyroid health',
  'energy_vitality',
  'energy vitality',
  'weight_loss',
  'weight loss',
  'weight_gain',
  'weight gain',
  'weight_management',
  'weight management',
  'metabolic_fitness',
  'metabolic fitness',
  'mindful_wellness',
  'mindful wellness',
  'gut_health',
  'gut health',
  'custom',
]);

function resolveWorkoutFocusLabel(raw?: string | null): string {
  const cleaned = String(raw || '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Workout Plan';
  if (RAW_NON_WORKOUT_GOALS.has(cleaned.toLowerCase())) {
    return 'Workout Plan';
  }
  return cleaned;
}

function parseSetsReps(rawReps?: string | number | null): {
  reps: number | null;
  durationSeconds: number | null;
  label: string;
} {
  if (typeof rawReps === 'number' && Number.isFinite(rawReps) && rawReps > 0) {
    return { reps: rawReps, durationSeconds: null, label: `${rawReps} reps` };
  }
  const str = String(rawReps || '').trim();
  if (!str) {
    return { reps: 10, durationSeconds: null, label: '10 reps' };
  }
  const secMatch = str.match(/(\d+)\s*(?:s|sec|secs|second|seconds)\b/i);
  if (secMatch) {
    const secs = parseInt(secMatch[1], 10);
    return { reps: null, durationSeconds: secs, label: `${secs}s` };
  }
  const numMatch = str.match(/(\d+)/);
  if (numMatch) {
    const count = parseInt(numMatch[1], 10);
    return { reps: count, durationSeconds: null, label: `${str}` };
  }
  return { reps: null, durationSeconds: 45, label: str };
}

function pickTodaysMasterScheduleDay(masterPlan: MasterPlanDetails | null, targetDateIso?: string) {
  const schedule = masterPlan?.workout_plan?.weekly_schedule || [];
  if (!schedule.length) return null;

  const weekdayNames = [
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
  ];
  const dateObj =
    targetDateIso && /^\d{4}-\d{2}-\d{2}$/.test(targetDateIso)
      ? new Date(`${targetDateIso}T12:00:00`)
      : new Date();
  const targetDayName = weekdayNames[dateObj.getDay()];

  const activeDayMatch = schedule.find((dayObj) => {
    const d = String(dayObj.day || '').toLowerCase();
    return d.includes(targetDayName) && Array.isArray(dayObj.exercises) && dayObj.exercises.length > 0;
  });
  if (activeDayMatch) return activeDayMatch;

  return schedule.find((d) => Array.isArray(d.exercises) && d.exercises.length > 0) || schedule[0];
}

export function mapWorkoutActivityExercise(
  ex: WorkoutActivityExercise,
  idx: number
): RoutineWorkoutExercise {
  const cleanName = cleanExerciseTitle(ex.name) || `Exercise ${idx + 1}`;
  const repsLabel = ex.reps
    ? `${ex.sets} × ${ex.reps} reps`
    : `${ex.sets} × ${ex.durationSeconds || 30}s`;

  return {
    id: ex.exerciseId || `${ex.sourceId || 'ex'}_${idx}`,
    sourceId: ex.sourceId || 'push_up',
    name: cleanName,
    targetMuscle: ex.targetMuscle || ex.bodyPart || 'Full Body',
    secondaryMuscles: Array.isArray(ex.secondaryMuscles) ? ex.secondaryMuscles : [],
    sets: ex.sets || 3,
    reps: ex.reps ?? null,
    repsLabel,
    durationSeconds: ex.durationSeconds ?? null,
    restSeconds: ex.restSeconds || 45,
    equipment: ex.equipment || 'Bodyweight',
    instructions:
      ex.instructionsEn ||
      (Array.isArray(ex.stepsEn) && ex.stepsEn[0]) ||
      'Control the movement and keep core braced.',
    exerciseKey: resolveExerciseAnimationKey(cleanName, ex.sourceId),
    previewSource: getCachedExerciseImageSource(ex.thumbUrl, ex.thumbPath, ex.sourceId, cleanName),
  };
}

function mapMasterExercise(
  ex: MasterPlanWorkoutExercise,
  idx: number
): RoutineWorkoutExercise {
  const cleanName = cleanExerciseTitle(ex.name) || `Exercise ${idx + 1}`;
  const sets = typeof ex.sets === 'number' && ex.sets > 0 ? ex.sets : 3;
  const parsed = parseSetsReps(ex.reps);

  return {
    id: ex.exerciseId || `${ex.sourceId || cleanName.toLowerCase().replace(/\s+/g, '_')}_${idx}`,
    sourceId: ex.sourceId || '',
    name: cleanName,
    targetMuscle: ex.muscle_group || 'Strength',
    secondaryMuscles: [],
    sets,
    reps: parsed.reps,
    repsLabel: `${sets} × ${parsed.label}`,
    durationSeconds: parsed.durationSeconds,
    restSeconds: typeof ex.rest_seconds === 'number' ? ex.rest_seconds : 45,
    equipment: 'Adaptive',
    instructions: ex.instructions || 'Perform smoothly with controlled posture.',
    exerciseKey: resolveExerciseAnimationKey(cleanName, ex.sourceId),
    previewSource: getCachedExerciseImageSource(null, ex.thumbPath, ex.sourceId, cleanName),
  };
}

export function resolveTodaysWorkoutData(params: {
  latestWorkoutActivity: WorkoutActivityData | null;
  featuredWorkout: ActivitySession | null;
  activeMasterPlan: MasterPlanDetails | null;
  activities: DailyActivityItem[];
  dailyWorkoutOverride?: any | null;
  isViewingToday?: boolean;
  targetDateIso?: string;
}): RoutineTodayWorkout {
  const {
    latestWorkoutActivity,
    featuredWorkout,
    activeMasterPlan,
    activities,
    dailyWorkoutOverride,
    isViewingToday = true,
    targetDateIso,
  } = params;

  const movementActivity = activities.find(
    (item) => item.category === 'movement'
  );
  const isCompletedInApp = Boolean(
    latestWorkoutActivity?.status === 'completed' || movementActivity?.completed
  );

  // 0. Per-date Coach Mack routine override takes top priority for its specific date (today, tomorrow, etc.)
  if (
    dailyWorkoutOverride &&
    Array.isArray(dailyWorkoutOverride.exercises) &&
    dailyWorkoutOverride.exercises.length > 0
  ) {
    const mapped = dailyWorkoutOverride.exercises.map((ex: any, idx: number) =>
      mapMasterExercise(
        {
          exerciseId: ex.exerciseId || ex.id,
          sourceId: ex.sourceId,
          name: ex.name,
          muscle_group: ex.targetMuscle || ex.muscle_group || dailyWorkoutOverride.primaryFocus,
          sets: ex.sets || 3,
          reps: ex.reps ?? (ex.durationSeconds ? `${ex.durationSeconds}s` : '12'),
          rest_seconds: ex.restSeconds ?? ex.rest_seconds ?? 45,
          instructions: ex.instructions || 'Perform with clean form and full control.',
          difficulty: ex.difficulty || 'Moderate',
          safety_cues: ex.safety_cues || '',
          thumbPath: ex.thumbPath,
        },
        idx
      )
    );
    return {
      workoutSignature: `override_${dailyWorkoutOverride.updatedAt || ''}_${mapped.map((m: RoutineWorkoutExercise) => m.name).join('|')}`,
      workoutActivityId: isViewingToday ? latestWorkoutActivity?.id : undefined,
      movementActivityId: isViewingToday ? movementActivity?.id : undefined,
      planName:
        cleanWorkoutPlanHeading(dailyWorkoutOverride.planName || dailyWorkoutOverride.title) ||
        'Custom Routine',
      primaryFocus: resolveWorkoutFocusLabel(
        dailyWorkoutOverride.primaryFocus || dailyWorkoutOverride.focus || 'Workout Plan'
      ),
      locationLabel: dailyWorkoutOverride.location === 'gym' ? 'Gym' : 'Home',
      durationMin: Number(dailyWorkoutOverride.durationMin || 25),
      exercises: mapped,
      isCompletedInApp: isViewingToday ? isCompletedInApp : false,
    };
  }

  // 1. Live chat / tool generated workout takes top priority ONLY when viewing today (never leaks across entire week)
  if (
    isViewingToday &&
    latestWorkoutActivity &&
    Array.isArray(latestWorkoutActivity.exercises) &&
    latestWorkoutActivity.exercises.length > 0
  ) {
    const mapped = latestWorkoutActivity.exercises.map(mapWorkoutActivityExercise);
    return {
      workoutSignature: `${latestWorkoutActivity.id}_${mapped.map((m) => m.name).join('|')}`,
      workoutActivityId: latestWorkoutActivity.id,
      movementActivityId: movementActivity?.id,
      planName:
        cleanWorkoutPlanHeading(latestWorkoutActivity.title) || "Today's Workout",
      primaryFocus: resolveWorkoutFocusLabel(
        latestWorkoutActivity.subtitle || latestWorkoutActivity.goal
      ),
      locationLabel: latestWorkoutActivity.location === 'gym' ? 'Gym' : 'Home',
      durationMin: latestWorkoutActivity.totalDurationMin || 25,
      exercises: mapped,
      isCompletedInApp,
    };
  }

  // 2. Featured workout session mapped from plan / Supabase (today's baseline when no per-day master schedule)
  if (
    isViewingToday &&
    featuredWorkout &&
    Array.isArray(featuredWorkout.steps) &&
    featuredWorkout.steps.length > 0
  ) {
    const mapped: RoutineWorkoutExercise[] = featuredWorkout.steps.map((step, idx) => {
      const cleanName = cleanExerciseTitle(step.title) || `Exercise ${idx + 1}`;
      const sets = step.sets || 3;
      const repsLabel = step.reps
        ? `${sets} × ${step.reps} reps`
        : `${sets} × ${step.durationSeconds || 30}s`;
      return {
        id: `${step.sourceId || 'step'}_${idx}`,
        sourceId: step.sourceId || 'push_up',
        name: cleanName,
        targetMuscle: step.targetMuscle || 'Full Body',
        secondaryMuscles: Array.isArray(step.secondaryMuscles) ? step.secondaryMuscles : [],
        sets,
        reps: step.reps ?? null,
        repsLabel,
        durationSeconds: step.durationSeconds || 30,
        restSeconds: step.restSeconds || 45,
        equipment: step.equipment || 'Bodyweight',
        instructions: step.instructions || 'Maintain steady breathing and posture.',
        exerciseKey: resolveExerciseAnimationKey(cleanName, step.sourceId),
        previewSource: getCachedExerciseImageSource(
          step.thumbUrl,
          step.thumbPath,
          step.sourceId,
          cleanName
        ),
      };
    });

    return {
      workoutSignature: `${featuredWorkout.id}_${mapped.map((m) => m.name).join('|')}`,
      workoutActivityId: featuredWorkout.workoutActivityId,
      movementActivityId: movementActivity?.id,
      planName: cleanWorkoutPlanHeading(featuredWorkout.title) || "Today's Workout",
      primaryFocus: resolveWorkoutFocusLabel(featuredWorkout.subtitle),
      locationLabel: featuredWorkout.location === 'gym' ? 'Gym' : 'Home',
      durationMin: featuredWorkout.durationMinutes || 25,
      exercises: mapped,
      isCompletedInApp,
    };
  }

  // 3. Master Plan schedule day matching the selected date's weekday
  const masterDay = pickTodaysMasterScheduleDay(activeMasterPlan, targetDateIso);
  if (masterDay && Array.isArray(masterDay.exercises) && masterDay.exercises.length > 0) {
    const mapped = masterDay.exercises.map(mapMasterExercise);
    return {
      workoutSignature: `master_${masterDay.day}_${mapped.map((m) => m.name).join('|')}`,
      movementActivityId: isViewingToday ? movementActivity?.id : undefined,
      planName:
        cleanWorkoutPlanHeading(
          activeMasterPlan?.workout_plan?.plan_title || `${masterDay.focus || 'Daily'} Session`
        ) || 'Workout Plan',
      primaryFocus: resolveWorkoutFocusLabel(masterDay.focus),
      locationLabel: 'Adaptive',
      durationMin: masterDay.duration_minutes || 30,
      exercises: mapped,
      isCompletedInApp: isViewingToday ? isCompletedInApp : false,
    };
  }

  // 4. Clean 3D starter fallback so every user sees crisp interactive 3D anatomy out of the box
  const starter = SHOWCASE_3D_STEPS.map((step, idx): RoutineWorkoutExercise => {
    const cleanName = cleanExerciseTitle(step.title) || `Exercise ${idx + 1}`;
    const sets = step.sets || 3;
    const repsLabel = step.reps
      ? `${sets} × ${step.reps} reps`
      : `${sets} × ${step.durationSeconds || 30}s`;
    return {
      id: `starter_${step.sourceId || idx}`,
      sourceId: step.sourceId || 'push_up',
      name: cleanName,
      targetMuscle: step.targetMuscle || 'Full Body',
      secondaryMuscles: Array.isArray(step.secondaryMuscles) ? step.secondaryMuscles : [],
      sets,
      reps: step.reps ?? null,
      repsLabel,
      durationSeconds: step.durationSeconds || 30,
      restSeconds: step.restSeconds || 45,
      equipment: step.equipment || 'Bodyweight',
      instructions: step.instructions || 'Move smoothly through a full range of motion.',
      exerciseKey: resolveExerciseAnimationKey(cleanName, step.sourceId),
      previewSource: getCachedExerciseImageSource(
        step.thumbUrl,
        step.thumbPath,
        step.sourceId,
        cleanName
      ),
    };
  });

  return {
    workoutSignature: `starter_3d_${starter.map((s) => s.name).join('|')}`,
    movementActivityId: movementActivity?.id,
    planName:
      cleanWorkoutPlanHeading(movementActivity?.title || '') || 'Foundation Circuit',
    primaryFocus: 'Workout Plan',
    locationLabel: 'Home / Gym',
    durationMin: 20,
    exercises: starter,
    isCompletedInApp,
  };
}

export function hydrateCompletedExerciseItem(raw: any, idx: number = 0): RoutineWorkoutExercise {
  const cleanName = cleanExerciseTitle(raw?.name || '') || `Exercise ${idx + 1}`;
  const sid = String(raw?.sourceId || raw?.source_id || '').trim() || 'push_up';
  const sets = typeof raw?.sets === 'number' && raw.sets > 0 ? raw.sets : 3;
  const reps = typeof raw?.reps === 'number' && raw.reps > 0 ? raw.reps : null;
  const dur = typeof raw?.durationSeconds === 'number' && raw.durationSeconds > 0 ? raw.durationSeconds : null;
  const repsLabel =
    typeof raw?.repsLabel === 'string' && raw.repsLabel.trim()
      ? raw.repsLabel
      : reps
      ? `${sets} × ${reps} reps`
      : `${sets} × ${dur || 30}s`;
  return {
    id: String(raw?.id || raw?.exerciseId || `${sid}_${idx}`),
    sourceId: sid,
    name: cleanName,
    targetMuscle: String(raw?.targetMuscle || raw?.target_muscle || raw?.bodyPart || 'Full Body'),
    secondaryMuscles: Array.isArray(raw?.secondaryMuscles) ? raw.secondaryMuscles : [],
    sets,
    reps,
    repsLabel,
    durationSeconds: dur,
    restSeconds: Number(raw?.restSeconds || 45),
    equipment: String(raw?.equipment || 'Bodyweight'),
    instructions: String(
      raw?.instructions ||
        raw?.instructionsEn ||
        'Control the movement and keep core braced.'
    ),
    exerciseKey: raw?.exerciseKey || resolveExerciseAnimationKey(cleanName, sid),
    previewSource:
      getCachedExerciseImageSource(raw?.thumbUrl, raw?.thumbPath, sid, cleanName) ||
      (raw?.previewSource && typeof raw.previewSource !== 'number' ? raw.previewSource : undefined),
  };
}

export async function loadCompletedExerciseSnapshot(
  dateKey: string,
  signature: string
): Promise<{ map: Record<string, boolean>; doneExercises: RoutineWorkoutExercise[] }> {
  try {
    const raw = await AsyncStorage.getItem(`${WORKOUT_DONE_STORAGE_PREFIX}${dateKey}`);
    if (!raw) return { map: {}, doneExercises: [] };
    const parsed = JSON.parse(raw) as {
      signature?: string;
      map?: Record<string, boolean>;
      doneExercises?: any[];
    };
    const doneExercises = Array.isArray(parsed?.doneExercises)
      ? parsed.doneExercises.map((item, idx) => hydrateCompletedExerciseItem(item, idx))
      : [];
    const map = parsed?.signature === signature && parsed?.map ? parsed.map : {};
    return { map, doneExercises };
  } catch {
    return { map: {}, doneExercises: [] };
  }
}

export async function loadCompletedExerciseMap(
  dateKey: string,
  signature: string
): Promise<Record<string, boolean>> {
  const snap = await loadCompletedExerciseSnapshot(dateKey, signature);
  return snap.map;
}

export async function saveCompletedExerciseMap(
  dateKey: string,
  signature: string,
  map: Record<string, boolean>,
  doneExercises?: RoutineWorkoutExercise[]
): Promise<void> {
  try {
    const serializableDone = Array.isArray(doneExercises)
      ? doneExercises.map((ex) => ({
          id: ex.id,
          sourceId: ex.sourceId,
          name: ex.name,
          targetMuscle: ex.targetMuscle,
          secondaryMuscles: ex.secondaryMuscles,
          sets: ex.sets,
          reps: ex.reps,
          repsLabel: ex.repsLabel,
          durationSeconds: ex.durationSeconds,
          restSeconds: ex.restSeconds,
          equipment: ex.equipment,
          instructions: ex.instructions,
          exerciseKey: ex.exerciseKey,
          ...(typeof ex.previewSource === 'object' ? { previewSource: ex.previewSource } : {}),
        }))
      : undefined;
    await AsyncStorage.setItem(
      `${WORKOUT_DONE_STORAGE_PREFIX}${dateKey}`,
      JSON.stringify({ signature, map, doneExercises: serializableDone })
    );
  } catch {
    // non-fatal persistence fallback
  }
}

import { ActivitySessionStep } from '../../../../types';
import { resolveExerciseMotionSpec } from './exerciseMotionCatalog';

export type ExerciseAnimationKey = string;

export function resolveExerciseAnimationKey(
  title?: string,
  sourceId?: string
): ExerciseAnimationKey {
  const spec = resolveExerciseMotionSpec(title, sourceId);
  return spec.sourceId || spec.name || '1685';
}

export const SHOWCASE_3D_STEPS: ActivitySessionStep[] = [
  {
    sourceId: '3d_pushups',
    title: 'Push-Ups',
    targetMuscle: 'pectorals',
    secondaryMuscles: ['triceps', 'delts', 'abs'],
    equipment: 'body weight',
    sets: 3,
    reps: 12,
    restSeconds: 45,
    durationSeconds: 48,
    instructions:
      'Keep a rigid straight line from head to heels, lower your chest until elbows bend to 90 degrees, then press smoothly back up.',
    stepsEn: [
      'Plant palms slightly wider than shoulder-width directly under upper chest.',
      'Brace your core and glutes so your spine stays completely neutral.',
      'Lower your chest under control until elbows track back at roughly 45 degrees.',
      'Drive through the palms to lock out cleanly without flaring elbows wide.',
    ],
    postureTip: 'Interactive 3D form guide • Drag model to inspect elbow angle and torso alignment.',
  },
  {
    sourceId: '3d_diamond_pushups',
    title: 'Diamond Push-Ups',
    targetMuscle: 'triceps',
    secondaryMuscles: ['pectorals', 'delts', 'abs'],
    equipment: 'body weight',
    sets: 3,
    reps: 10,
    restSeconds: 45,
    durationSeconds: 42,
    instructions:
      'Bring hands together under your sternum forming a diamond shape, tuck elbows close to your ribs, and press through the triceps.',
    stepsEn: [
      'Form a narrow diamond with thumbs and index fingers under the center of your chest.',
      'Keep elbows tucked close beside your ribcage throughout the descent.',
      'Lower your sternum toward your hands until upper arms pass parallel.',
      'Extend powerfully at the elbow to squeeze triceps and inner chest.',
    ],
    postureTip: 'Interactive 3D form guide • Drag model to inspect narrow elbow tuck.',
  },
  {
    sourceId: '3d_bench_press',
    title: 'Bench Press',
    targetMuscle: 'pectorals',
    secondaryMuscles: ['triceps', 'delts'],
    equipment: 'barbell',
    sets: 4,
    reps: 8,
    restSeconds: 75,
    durationSeconds: 45,
    instructions:
      'Set shoulder blades down and back on the bench, lower the bar smoothly to mid-lower chest, and press upward in a controlled arc.',
    stepsEn: [
      'Plant feet flat on the floor with shoulder blades pinned together into the bench.',
      'Grip the bar slightly outside shoulder width with wrists stacked straight over forearms.',
      'Lower the bar in control toward the lower sternum with elbows tucked ~45 degrees.',
      'Drive the bar back up to lockout directly over the shoulders.',
    ],
    postureTip: 'Interactive 3D form guide • Drag model to check bar path and scapula stability.',
  },
  {
    sourceId: '3d_squats',
    title: 'Squats',
    targetMuscle: 'quads',
    secondaryMuscles: ['glutes', 'hamstrings', 'calves', 'abs'],
    equipment: 'body weight',
    sets: 3,
    reps: 12,
    restSeconds: 60,
    durationSeconds: 48,
    instructions:
      'Stand shoulder-width apart, sit hips back and down until thighs reach parallel while keeping chest proud, then drive through heels.',
    stepsEn: [
      'Set feet slightly wider than hip width with toes angled gently outward.',
      'Initiate by pushing hips back and bending knees forward in line with toes.',
      'Reach thighs to parallel or slightly below while keeping heels grounded.',
      'Drive through mid-foot and squeeze glutes to stand tall cleanly.',
    ],
    postureTip: 'Interactive 3D form guide • Drag model to view knee tracking and spine neutrality.',
  },
];

/**
 * Returns library workouts untouched now that all 250 active DB exercises
 * render natively in 3D, falling back to showcase steps only when empty.
 */
export function prependShowcaseSteps(steps: ActivitySessionStep[]): ActivitySessionStep[] {
  if (steps && steps.length > 0) {
    return steps;
  }
  return SHOWCASE_3D_STEPS;
}

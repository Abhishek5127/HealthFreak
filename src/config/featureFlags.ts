/**
 * Feature flag gating the Running Course & Track Finder experience.
 * When false, the map and running flows behave identically to the baseline app.
 */
const rawFlag =
  process.env.EXPO_PUBLIC_ENABLE_RUNNING_COURSES ??
  process.env.ENABLE_RUNNING_COURSES;

export const ENABLE_RUNNING_COURSES: boolean =
  rawFlag === 'true' || rawFlag === '1';

export function isRunningCoursesEnabled(): boolean {
  const v =
    process.env.EXPO_PUBLIC_ENABLE_RUNNING_COURSES ??
    process.env.ENABLE_RUNNING_COURSES;
  if (v !== undefined) {
    return v === 'true' || v === '1';
  }
  return ENABLE_RUNNING_COURSES;
}

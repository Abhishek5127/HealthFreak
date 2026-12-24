import { getLocalDateString } from '../../activity/utils/stepDateUtils';

export type DateRelation = 'past' | 'today' | 'future';

export interface CalendarCell {
  dateStr: string | null; // YYYY-MM-DD or null for leading/trailing padding
  dayNumber: number | null;
}

export interface MonthGrid {
  year: number;
  monthIndex: number; // 0..11
  monthName: string;
  shortName: string;
  cells: CalendarCell[];
}

export interface YearlyWorkoutStats {
  totalCompletedDays: number;
  totalScheduledDays: number;
  completionPercentage: number;
  currentStreak: number;
  longestStreak: number;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function compareLocalDates(dateStr: string, todayLocalDate: string = getLocalDateString()): DateRelation {
  if (dateStr === todayLocalDate) return 'today';
  return dateStr < todayLocalDate ? 'past' : 'future';
}

export function formatLocalDateYMD(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

/**
 * Returns YYYY-MM-DD for 1 calendar month before `localDate` (e.g. 2026-12-24 -> 2026-11-24).
 */
export function getOneMonthAgoDate(localDate: string): string {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const targetMonth = dt.getMonth() - 1;
  dt.setMonth(targetMonth);
  // Clamp month-end overflow (e.g., Mar 31 -> Feb 28/29)
  if (dt.getMonth() !== ((targetMonth % 12) + 12) % 12) {
    dt.setDate(0);
  }
  return getLocalDateString(dt);
}

/**
 * Returns ONLY the month grid(s) covering [today - 1 month, today].
 */
export function getOneMonthGrids(todayLocalDate: string): MonthGrid[] {
  const startDate = getOneMonthAgoDate(todayLocalDate);
  const startYear = Number(startDate.slice(0, 4));
  const startMonth = Number(startDate.slice(5, 7)) - 1;
  const endYear = Number(todayLocalDate.slice(0, 4));
  const endMonth = Number(todayLocalDate.slice(5, 7)) - 1;

  const grids: MonthGrid[] = [];
  if (startYear === endYear && startMonth === endMonth) {
    grids.push(getMonthGrid(endYear, endMonth));
  } else {
    grids.push(getMonthGrid(startYear, startMonth));
    grids.push(getMonthGrid(endYear, endMonth));
  }
  return grids;
}

export function formatFullDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const weekday = WEEKDAY_NAMES[dt.getDay()] || '';
  const month = MONTH_NAMES[m - 1] || '';
  return `${weekday}, ${d} ${month} ${y}`;
}

/**
 * Generates a Monday-first weekday-aligned grid for any month & year,
 * automatically handling 28/29/30/31 days and leap years.
 */
export function getMonthGrid(year: number, monthIndex: number): MonthGrid {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const firstDayJs = new Date(year, monthIndex, 1).getDay(); // 0=Sun..6=Sat
  const leadingEmpty = (firstDayJs + 6) % 7; // Convert to Mon=0..Sun=6

  const cells: CalendarCell[] = [];
  for (let i = 0; i < leadingEmpty; i++) {
    cells.push({ dateStr: null, dayNumber: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      dateStr: formatLocalDateYMD(year, monthIndex, day),
      dayNumber: day,
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ dateStr: null, dayNumber: null });
  }

  return {
    year,
    monthIndex,
    monthName: MONTH_NAMES[monthIndex],
    shortName: SHORT_MONTH_NAMES[monthIndex],
    cells,
  };
}

/**
 * Returns the 7 Monday-Sunday dates for the week containing `anchorDateStr`.
 */
export function getWeekDatesFor(anchorDateStr: string): Array<{
  dateStr: string;
  dayNumber: number;
  dayName: string;
}> {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const anchor = new Date(y, m - 1, d);
  const offsetFromMonday = (anchor.getDay() + 6) % 7;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() - offsetFromMonday);

  const dayAbbrs = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const result: Array<{ dateStr: string; dayNumber: number; dayName: string }> = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday);
    cur.setDate(monday.getDate() + i);
    result.push({
      dateStr: getLocalDateString(cur),
      dayNumber: cur.getDate(),
      dayName: dayAbbrs[i],
    });
  }
  return result;
}

/**
 * Checks whether a given date has at least one completed workout record.
 * Never returns true for future dates.
 */
export function isDateWorkoutCompleted(
  dateStr: string,
  todayLocalDate: string,
  completionsByDate: Record<string, Record<string, boolean>>,
  workoutIds?: string[]
): boolean {
  if (dateStr > todayLocalDate) return false;
  const dayMap = completionsByDate[dateStr];
  if (!dayMap) return false;

  if (workoutIds && workoutIds.length > 0) {
    if (workoutIds.some((id) => Boolean(dayMap[id]))) return true;
  }

  return Object.entries(dayMap).some(
    ([key, val]) =>
      Boolean(val) && (key.startsWith('activity_workout_') || key.startsWith('activity_plan_'))
  );
}

/**
 * Computes workout statistics strictly from date-wise completion records
 * within [startDate, endDate] (never counting future dates as missed).
 */
export function computeRangeWorkoutStats(
  startDate: string,
  endDate: string,
  completionsByDate: Record<string, Record<string, boolean>>,
  workoutIds: string[] = []
): YearlyWorkoutStats {
  const completedDatesSet = new Set<string>();
  for (const [dateStr, dayMap] of Object.entries(completionsByDate)) {
    if (dateStr < startDate || dateStr > endDate) continue;
    const anyCompleted =
      (workoutIds.length > 0 && workoutIds.some((id) => Boolean(dayMap[id]))) ||
      Object.entries(dayMap).some(
        ([k, v]) => Boolean(v) && (k.startsWith('activity_workout_') || k.startsWith('activity_plan_'))
      );
    if (anyCompleted) {
      completedDatesSet.add(dateStr);
    }
  }

  const sortedCompleted = Array.from(completedDatesSet).sort();
  const effectiveStart = sortedCompleted.length > 0 ? sortedCompleted[0] : endDate;

  let totalScheduledDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;

  const [sy, sm, sd] = effectiveStart.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const cursor = new Date(sy, sm - 1, sd);
  const endDateObj = new Date(ey, em - 1, ed);

  while (cursor <= endDateObj) {
    const dStr = getLocalDateString(cursor);
    totalScheduledDays += 1;
    if (completedDatesSet.has(dStr)) {
      runningStreak += 1;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
    } else {
      runningStreak = 0;
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  let currentStreak = 0;
  const checkDate = new Date(ey, em - 1, ed);
  if (!completedDatesSet.has(getLocalDateString(checkDate))) {
    checkDate.setDate(checkDate.getDate() - 1);
  }
  const minDateObj = new Date(sy, sm - 1, sd);
  while (checkDate >= minDateObj) {
    const dStr = getLocalDateString(checkDate);
    if (completedDatesSet.has(dStr)) {
      currentStreak += 1;
      checkDate.setDate(checkDate.getDate() - 1);
    } else {
      break;
    }
  }

  const totalCompletedDays = completedDatesSet.size;
  const completionPercentage =
    totalScheduledDays > 0 ? Math.round((totalCompletedDays / totalScheduledDays) * 100) : 0;

  return {
    totalCompletedDays,
    totalScheduledDays,
    completionPercentage,
    currentStreak,
    longestStreak,
  };
}

/**
 * Computes yearly workout statistics strictly from date-wise completion records.
 * Future dates are never counted as missed workouts.
 */
export function computeYearlyWorkoutStats(
  year: number,
  todayLocalDate: string,
  completionsByDate: Record<string, Record<string, boolean>>,
  workoutIds: string[] = []
): YearlyWorkoutStats {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const currentYear = Number(todayLocalDate.slice(0, 4));

  // For future years, nothing is scheduled/missed yet
  if (year > currentYear) {
    return {
      totalCompletedDays: 0,
      totalScheduledDays: 0,
      completionPercentage: 0,
      currentStreak: 0,
      longestStreak: 0,
    };
  }

  const effectiveEnd = year === currentYear ? todayLocalDate : yearEnd;

  // Collect all dates in the year with any completion record up to effectiveEnd
  const completedDatesSet = new Set<string>();
  for (const [dateStr, dayMap] of Object.entries(completionsByDate)) {
    if (dateStr < yearStart || dateStr > effectiveEnd) continue;
    const anyCompleted =
      (workoutIds.length > 0 && workoutIds.some((id) => Boolean(dayMap[id]))) ||
      Object.entries(dayMap).some(
        ([k, v]) => Boolean(v) && (k.startsWith('activity_workout_') || k.startsWith('activity_plan_'))
      );
    if (anyCompleted) {
      completedDatesSet.add(dateStr);
    }
  }

  // Determine the start of the active tracking window in this year so new users
  // aren't penalized for dates before they ever started tracking in this year.
  const sortedCompleted = Array.from(completedDatesSet).sort();
  let effectiveStart = year === currentYear ? todayLocalDate : yearStart;
  if (sortedCompleted.length > 0) {
    effectiveStart = sortedCompleted[0];
  } else if (year < currentYear) {
    return {
      totalCompletedDays: 0,
      totalScheduledDays: 0,
      completionPercentage: 0,
      currentStreak: 0,
      longestStreak: 0,
    };
  }

  let totalScheduledDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;

  const [sy, sm, sd] = effectiveStart.split('-').map(Number);
  const [ey, em, ed] = effectiveEnd.split('-').map(Number);
  const cursor = new Date(sy, sm - 1, sd);
  const endDateObj = new Date(ey, em - 1, ed);

  while (cursor <= endDateObj) {
    const dStr = getLocalDateString(cursor);
    totalScheduledDays += 1;
    if (completedDatesSet.has(dStr)) {
      runningStreak += 1;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
    } else {
      runningStreak = 0;
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  // Current streak: count backwards from effectiveEnd (or yesterday if today isn't completed yet)
  let currentStreak = 0;
  if (year === currentYear) {
    const checkDate = new Date(ey, em - 1, ed);
    if (!completedDatesSet.has(getLocalDateString(checkDate))) {
      checkDate.setDate(checkDate.getDate() - 1);
    }
    while (checkDate >= new Date(year, 0, 1)) {
      const dStr = getLocalDateString(checkDate);
      if (completedDatesSet.has(dStr)) {
        currentStreak += 1;
        checkDate.setDate(checkDate.getDate() - 1);
      } else {
        break;
      }
    }
  } else {
    currentStreak = runningStreak;
  }

  const totalCompletedDays = completedDatesSet.size;
  const completionPercentage =
    totalScheduledDays > 0 ? Math.round((totalCompletedDays / totalScheduledDays) * 100) : 0;

  return {
    totalCompletedDays,
    totalScheduledDays,
    completionPercentage,
    currentStreak,
    longestStreak,
  };
}

import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { Flame, Trophy, CheckCircle2, Calendar as CalendarIcon } from 'lucide-react-native';
import { Colors } from '../../../theme/colors';
import { Typography } from '../../../theme/typography';
import {
  compareLocalDates,
  computeRangeWorkoutStats,
  getOneMonthAgoDate,
  getOneMonthGrids,
  isDateWorkoutCompleted,
} from '../utils/calendarStats';
import { formatShortDate } from '../../activity/utils/stepDateUtils';

interface YearlyWorkoutCalendarProps {
  selectedYear?: number;
  onChangeYear?: (year: number) => void;
  selectedDate: string;
  todayLocalDate: string;
  onSelectDate: (dateStr: string) => void;
  completionsByDate: Record<string, Record<string, boolean>>;
  scheduledWorkoutIds: string[];
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export const YearlyWorkoutCalendar: React.FC<YearlyWorkoutCalendarProps> = ({
  selectedDate,
  todayLocalDate,
  onSelectDate,
  completionsByDate,
  scheduledWorkoutIds,
}) => {
  const { width } = useWindowDimensions();
  const columns = width >= 680 ? 2 : 1;

  const oneMonthAgo = useMemo(
    () => getOneMonthAgoDate(todayLocalDate),
    [todayLocalDate]
  );

  const stats = useMemo(
    () =>
      computeRangeWorkoutStats(
        oneMonthAgo,
        todayLocalDate,
        completionsByDate,
        scheduledWorkoutIds
      ),
    [oneMonthAgo, todayLocalDate, completionsByDate, scheduledWorkoutIds]
  );

  const months = useMemo(
    () => getOneMonthGrids(todayLocalDate),
    [todayLocalDate]
  );

  const currentYear = Number(todayLocalDate.slice(0, 4));
  const currentMonthIdx = Number(todayLocalDate.slice(5, 7)) - 1;
  const rangeLabel = `${formatShortDate(oneMonthAgo)} – ${formatShortDate(todayLocalDate)}`;

  return (
    <View style={styles.container}>
      {/* 1. Last 1-Month Workout Activity Overview */}
      <View style={styles.overviewCard}>
        <View style={styles.overviewHeaderRow}>
          <View style={styles.overviewTitleWrap}>
            <CalendarIcon size={15} color="#7AE69E" />
            <Text style={styles.overviewEyebrow}>LAST 1 MONTH ({rangeLabel.toUpperCase()})</Text>
          </View>
          <View style={styles.overviewPctBadge}>
            <Text style={styles.overviewPctText}>{stats.completionPercentage}%</Text>
          </View>
        </View>

        <View style={styles.statsGrid}>
          <View style={styles.statBox}>
            <View style={styles.statIconRow}>
              <CheckCircle2 size={13} color="#7AE69E" />
              <Text style={styles.statValue}>{stats.totalCompletedDays}</Text>
            </View>
            <Text style={styles.statLabel}>Completed</Text>
          </View>

          <View style={styles.statBox}>
            <Text style={styles.statValue}>{stats.totalScheduledDays}</Text>
            <Text style={styles.statLabel}>Scheduled</Text>
          </View>

          <View style={styles.statBox}>
            <View style={styles.statIconRow}>
              <Flame size={13} color="#FF6243" />
              <Text style={styles.statValue}>{stats.currentStreak}d</Text>
            </View>
            <Text style={styles.statLabel}>Streak</Text>
          </View>

          <View style={styles.statBox}>
            <View style={styles.statIconRow}>
              <Trophy size={13} color="#FFB84D" />
              <Text style={styles.statValue}>{stats.longestStreak}d</Text>
            </View>
            <Text style={styles.statLabel}>Best</Text>
          </View>
        </View>
      </View>

      {/* 2. Legend + Today Jump */}
      <View style={styles.controlsCard}>
        <View style={styles.controlsTopRow}>
          <Text style={styles.controlsSubtitle}>
            Showing 1-month plan history ({rangeLabel})
          </Text>
          {selectedDate !== todayLocalDate && (
            <Pressable
              onPress={() => onSelectDate(todayLocalDate)}
              style={styles.todayJumpBtn}
            >
              <Text style={styles.todayJumpText}>Today</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#7AE69E' }]} />
            <Text style={styles.legendText}>Completed</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#3E4741' }]} />
            <Text style={styles.legendText}>Not Completed</Text>
          </View>
          <View style={styles.legendItem}>
            <View
              style={[
                styles.legendDot,
                { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: '#FF6243' },
              ]}
            />
            <Text style={styles.legendText}>Today</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#1E2320', opacity: 0.45 }]} />
            <Text style={styles.legendText}>Future</Text>
          </View>
        </View>
      </View>

      {/* 3. Rolling 1-Month Calendar Grid (only relevant month(s)) */}
      <View style={[styles.monthsGrid, columns > 1 && styles.monthsGridMulti]}>
        {months.map((month) => {
          const isCurrentMonth =
            month.year === currentYear && month.monthIndex === currentMonthIdx;

          return (
            <View
              key={`${month.year}-${month.monthIndex}`}
              style={[
                styles.monthCard,
                columns === 2 && months.length > 1 && styles.monthCardTwoCol,
                isCurrentMonth && styles.monthCardCurrent,
              ]}
            >
              <View style={styles.monthCardHeader}>
                <Text style={styles.monthTitle}>
                  {month.monthName} {month.year}
                </Text>
                {isCurrentMonth && (
                  <View style={styles.currentMonthBadge}>
                    <Text style={styles.currentMonthBadgeText}>CURRENT</Text>
                  </View>
                )}
              </View>

              {/* Weekday Headers */}
              <View style={styles.weekdayRow}>
                {WEEKDAY_HEADERS.map((wd, i) => (
                  <View key={`${month.monthIndex}-wd-${i}`} style={styles.weekdayCell}>
                    <Text style={styles.weekdayText}>{wd}</Text>
                  </View>
                ))}
              </View>

              {/* Dates Grid (rows of 7) */}
              <View style={styles.daysGrid}>
                {month.cells.map((cell, cellIdx) => {
                  if (!cell.dateStr || cell.dayNumber === null) {
                    return <View key={`${month.monthIndex}-empty-${cellIdx}`} style={styles.dayCellSlot} />;
                  }

                  const isBeforeWindow = cell.dateStr < oneMonthAgo;
                  const relation = compareLocalDates(cell.dateStr, todayLocalDate);
                  const isTodayCell = relation === 'today';
                  const isFutureCell = relation === 'future';
                  const isSelectedCell = cell.dateStr === selectedDate;
                  const isCompleted =
                    !isBeforeWindow &&
                    !isFutureCell &&
                    isDateWorkoutCompleted(
                      cell.dateStr,
                      todayLocalDate,
                      completionsByDate,
                      scheduledWorkoutIds
                    );

                  return (
                    <View key={cell.dateStr} style={styles.dayCellSlot}>
                      <Pressable
                        disabled={isBeforeWindow}
                        onPress={() => onSelectDate(cell.dateStr!)}
                        style={[
                          styles.dayCircle,
                          !isBeforeWindow && relation === 'past' && !isCompleted && styles.dayCircleMissed,
                          isCompleted && styles.dayCircleCompleted,
                          (isFutureCell || isBeforeWindow) && styles.dayCircleFuture,
                          isTodayCell && styles.dayCircleToday,
                          isSelectedCell && styles.dayCircleSelected,
                        ]}
                        accessibilityLabel={`${cell.dateStr}${isCompleted ? ', completed' : ''}${isTodayCell ? ', today' : ''}`}
                      >
                        <Text
                          style={[
                            styles.dayText,
                            isCompleted && styles.dayTextCompleted,
                            (isFutureCell || isBeforeWindow) && styles.dayTextFuture,
                            isTodayCell && styles.dayTextToday,
                            isSelectedCell && styles.dayTextSelected,
                          ]}
                        >
                          {cell.dayNumber}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 18,
  },
  overviewCard: {
    backgroundColor: '#161C18',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#28352C',
    marginBottom: 12,
  },
  overviewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  overviewTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
    paddingRight: 8,
  },
  overviewEyebrow: {
    color: '#7AE69E',
    fontSize: 10.5,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.7,
    flexShrink: 1,
  },
  overviewPctBadge: {
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.32)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
  },
  overviewPctText: {
    color: '#7AE69E',
    fontSize: 11.5,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  statBox: {
    flex: 1,
    backgroundColor: '#1D2520',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#263129',
  },
  statIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statValue: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  statLabel: {
    color: Colors.textSecondary,
    fontSize: 10.5,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 2,
  },
  controlsCard: {
    backgroundColor: '#161C18',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: '#263029',
    marginBottom: 12,
  },
  controlsTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  controlsSubtitle: {
    color: Colors.textSecondary,
    fontSize: 11.5,
    fontFamily: Typography.fontFamilies.sansMedium,
    flex: 1,
  },
  todayJumpBtn: {
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.36)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  todayJumpText: {
    color: '#7AE69E',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendText: {
    color: Colors.textSecondary,
    fontSize: 10.5,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  monthsGrid: {
    gap: 10,
  },
  monthsGridMulti: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  monthCard: {
    backgroundColor: '#161C18',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: '#252E27',
    width: '100%',
  },
  monthCardTwoCol: {
    width: '48.8%',
  },
  monthCardCurrent: {
    borderColor: '#364E3E',
  },
  monthCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  monthTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  currentMonthBadge: {
    backgroundColor: 'rgba(255, 98, 67, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 98, 67, 0.35)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  currentMonthBadgeText: {
    color: '#FF7D63',
    fontSize: 9,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.5,
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekdayCell: {
    width: '14.285%',
    alignItems: 'center',
    paddingVertical: 2,
  },
  weekdayText: {
    color: Colors.textMuted,
    fontSize: 10.5,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCellSlot: {
    width: '14.285%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayCircleMissed: {
    backgroundColor: '#212723',
    borderColor: '#2B332E',
  },
  dayCircleCompleted: {
    backgroundColor: 'rgba(122, 230, 158, 0.22)',
    borderColor: '#7AE69E',
  },
  dayCircleFuture: {
    backgroundColor: 'transparent',
    opacity: 0.32,
  },
  dayCircleToday: {
    borderWidth: 2,
    borderColor: '#FF6243',
  },
  dayCircleSelected: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: '#2C4637',
  },
  dayText: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  dayTextCompleted: {
    color: '#7AE69E',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  dayTextFuture: {
    color: Colors.textMuted,
  },
  dayTextToday: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  dayTextSelected: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
});

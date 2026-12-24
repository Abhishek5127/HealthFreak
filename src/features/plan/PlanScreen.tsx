import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Alert } from 'react-native';
import { Calendar as CalendarIcon, Sparkles, Dumbbell, Utensils, Heart, ShieldAlert, Lock } from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import { fetchWithAuth } from '../../services/apiClient';
import { getBackendBaseUrl } from '../../services/aiChatService';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { SectionHeader } from '../../components/common/SectionHeader';
import { PlanActivityCard } from '../../components/cards/PlanActivityCard';
import { ProgressRing } from '../../components/illustrations/ProgressRing';
import { YearlyWorkoutCalendar } from './components/YearlyWorkoutCalendar';
import {
  compareLocalDates,
  formatFullDateLabel,
  getWeekDatesFor,
  isDateWorkoutCompleted,
} from './utils/calendarStats';
import { formatShortDate } from '../activity/utils/stepDateUtils';

export const PlanScreen: React.FC = () => {
  const {
    activities,
    currentLocalDate,
    completionsByDate,
    fetchHabitHistoryForYear,
    toggleActivityCompletion,
    setActiveModal,
    openMealScanner,
  } = useApp();

  const [selectedDate, setSelectedDate] = useState<string>(currentLocalDate);
  const [selectedYear, setSelectedYear] = useState<number>(() => Number(currentLocalDate.slice(0, 4)));
  const [showFullYearCalendar, setShowFullYearCalendar] = useState<boolean>(true);
  const [filterCategory, setFilterCategory] = useState<'all' | 'movement' | 'nutrition' | 'recovery'>('all');
  const [clearancePending, setClearancePending] = useState<boolean>(false);
  const [confirmingClearance, setConfirmingClearance] = useState<boolean>(false);
  const prevTodayRef = useRef<string>(currentLocalDate);

  // Automatically follow midnight rollover if user was viewing today
  useEffect(() => {
    if (prevTodayRef.current !== currentLocalDate) {
      if (selectedDate === prevTodayRef.current) {
        setSelectedDate(currentLocalDate);
        setSelectedYear(Number(currentLocalDate.slice(0, 4)));
      }
      prevTodayRef.current = currentLocalDate;
    }
  }, [currentLocalDate, selectedDate]);

  // Fetch date-wise workout completion history whenever selectedYear changes
  useEffect(() => {
    fetchHabitHistoryForYear(selectedYear);
  }, [selectedYear, fetchHabitHistoryForYear]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetchWithAuth(`${getBackendBaseUrl()}/api/plans/clearance-status`);
        if (res.ok && mounted) {
          const data = await res.json();
          setClearancePending(Boolean(data.clearancePending));
        }
      } catch {
        // Non-fatal offline guard
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleConfirmClearance = () => {
    Alert.alert(
      'Confirm Doctor Clearance',
      'Have you received clearance from a doctor to start home workouts? You can pause again if any new symptom occurs.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm Clearance',
          onPress: async () => {
            setConfirmingClearance(true);
            try {
              const res = await fetchWithAuth(`${getBackendBaseUrl()}/api/plans/confirm-clearance`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
              });
              if (res.ok) {
                setClearancePending(false);
              }
            } catch {
              // Keep safe paused state on error
            } finally {
              setConfirmingClearance(false);
            }
          },
        },
      ]
    );
  };

  const visibleActivities = clearancePending
    ? activities.filter((a) => a.category !== 'movement')
    : activities;

  const dateRelation = compareLocalDates(selectedDate, currentLocalDate);
  const isTodaySelected = dateRelation === 'today';
  const isPastSelected = dateRelation === 'past';
  const isFutureSelected = dateRelation === 'future';

  // Bind each activity's completion strictly to (user, selectedDate, activity.id)
  const dateScopedActivities = useMemo(() => {
    const dayMap = completionsByDate[selectedDate] || {};
    return visibleActivities.map((act) => ({
      ...act,
      completed: isFutureSelected ? false : Boolean(dayMap[act.id]),
    }));
  }, [visibleActivities, completionsByDate, selectedDate, isFutureSelected]);

  const scheduledWorkoutIds = useMemo(
    () => visibleActivities.filter((a) => a.category === 'movement').map((a) => a.id),
    [visibleActivities]
  );

  const weekDays = useMemo(() => getWeekDatesFor(selectedDate), [selectedDate]);

  const completedActivities = dateScopedActivities.filter((a) => a.completed).length;
  const totalActivities = dateScopedActivities.length;
  const completionPercentage = totalActivities > 0 ? completedActivities / totalActivities : 0;

  const filteredActivities = dateScopedActivities.filter((act) => {
    if (filterCategory === 'all') return true;
    if (filterCategory === 'movement') return act.category === 'movement';
    if (filterCategory === 'nutrition') return act.category === 'nutrition';
    if (filterCategory === 'recovery') return act.category === 'habit' || act.category === 'symptom';
    return true;
  });

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    const yr = Number(dateStr.slice(0, 4));
    if (yr !== selectedYear) {
      setSelectedYear(yr);
    }
  };

  return (
    <ScreenContainer scrollable={true}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View>
          <Text style={styles.pageTitle}>Your Plan</Text>
          <Text style={styles.pageSubtitle}>Tailored daily rhythm for metabolic health</Text>
        </View>
        <Pressable
          onPress={() => setShowFullYearCalendar((prev) => !prev)}
          style={[styles.calendarIconCircle, showFullYearCalendar && styles.calendarIconCircleActive]}
          hitSlop={10}
          accessibilityLabel={showFullYearCalendar ? 'Switch to compact week view' : 'Open full year calendar'}
        >
          <CalendarIcon size={18} color={showFullYearCalendar ? '#7AE69E' : '#FF6243'} />
        </Pressable>
      </View>

      {showFullYearCalendar ? (
        <YearlyWorkoutCalendar
          selectedYear={selectedYear}
          onChangeYear={setSelectedYear}
          selectedDate={selectedDate}
          todayLocalDate={currentLocalDate}
          onSelectDate={handleSelectDate}
          completionsByDate={completionsByDate}
          scheduledWorkoutIds={scheduledWorkoutIds}
        />
      ) : (
        <View style={styles.daysRow}>
          {weekDays.map((d) => {
            const isSelected = selectedDate === d.dateStr;
            const rel = compareLocalDates(d.dateStr, currentLocalDate);
            const isDone =
              rel !== 'future' &&
              isDateWorkoutCompleted(d.dateStr, currentLocalDate, completionsByDate, scheduledWorkoutIds);
            return (
              <Pressable
                key={d.dateStr}
                onPress={() => handleSelectDate(d.dateStr)}
                style={[
                  styles.dayPill,
                  isDone && !isSelected && styles.dayPillCompleted,
                  isSelected && styles.dayPillSelected,
                ]}
              >
                <Text style={[styles.dayNameText, isSelected && styles.dayNameSelected]}>
                  {d.dayName}
                </Text>
                <Text style={[styles.dayNumberText, isSelected && styles.dayNumberSelected]}>
                  {d.dayNumber}
                </Text>
                {rel === 'today' && <View style={styles.todayIndicatorDot} />}
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Selected Date Information & Editing Status */}
      <View style={styles.selectedDateBar}>
        <View style={{ flex: 1 }}>
          <Text style={styles.selectedDateLabel}>{formatFullDateLabel(selectedDate)}</Text>
          <Text style={styles.selectedDateHint}>
            {isTodaySelected
              ? 'Today — tap the check circle to mark or undo completion.'
              : isPastSelected
              ? 'Past date — read-only workout history.'
              : 'Future date — completion is disabled until this day arrives.'}
          </Text>
        </View>
        <View
          style={[
            styles.dateStatusBadge,
            isTodaySelected && styles.dateStatusToday,
            isPastSelected && styles.dateStatusPast,
            isFutureSelected && styles.dateStatusFuture,
          ]}
        >
          {!isTodaySelected && <Lock size={11} color="#9BA89F" />}
          <Text
            style={[
              styles.dateStatusText,
              isTodaySelected && styles.dateStatusTextToday,
            ]}
          >
            {isTodaySelected ? 'Editable' : isPastSelected ? 'Read-Only' : 'Locked'}
          </Text>
        </View>
      </View>

      {/* Daily Completion Summary Banner with Progress Ring */}
      <View style={styles.summaryBanner}>
        <View style={styles.summaryRingContainer}>
          <ProgressRing
            size={64}
            strokeWidth={5}
            percentage={completionPercentage}
            color={isTodaySelected ? Colors.coralCTA : '#7AE69E'}
            bgColor="#2C352E"
          >
            <Text style={styles.ringPercentageText}>
              {Math.round(completionPercentage * 100)}%
            </Text>
          </ProgressRing>
        </View>

        <View style={styles.summaryTextColumn}>
          <Text style={styles.summaryTitle}>
            {completedActivities} of {totalActivities} Completed
          </Text>
          <Text style={styles.summarySubtitle}>
            {isFutureSelected
              ? 'Scheduled for upcoming day.'
              : isPastSelected
              ? completedActivities > 0
                ? 'Recorded in your workout history.'
                : 'No completed workouts logged on this date.'
              : completionPercentage >= 0.8
              ? 'Outstanding commitment today!'
              : 'Keep the momentum going into this evening.'}
          </Text>
        </View>

        <Pressable
          style={styles.coachTipPill}
          onPress={() => setActiveModal('checkin')}
        >
          <Sparkles size={14} color={Colors.softYellow} />
        </Pressable>
      </View>

      {/* Activities Schedule */}
      <SectionHeader
        title={isTodaySelected ? "Today's Schedule" : `Schedule • ${formatShortDate(selectedDate)}`}
        actionText={isTodaySelected ? 'Log activity' : undefined}
        onActionPress={isTodaySelected ? () => setActiveModal('activity_session') : undefined}
      />

      {/* Routine Category Filter Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterBarScroll}
        contentContainerStyle={styles.filterBar}
      >
        <Pressable
          style={[styles.filterChip, filterCategory === 'all' && styles.filterChipActive]}
          onPress={() => setFilterCategory('all')}
        >
          <Text style={[styles.filterChipText, filterCategory === 'all' && styles.filterChipTextActive]}>
            All ({activities.length})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.filterChip, filterCategory === 'movement' && styles.filterChipActive]}
          onPress={() => setFilterCategory('movement')}
        >
          <Dumbbell size={12} color={filterCategory === 'movement' ? '#FFFFFF' : Colors.textSecondary} style={{ marginRight: 4 }} />
          <Text style={[styles.filterChipText, filterCategory === 'movement' && styles.filterChipTextActive]}>
            Workouts ({activities.filter((a) => a.category === 'movement').length})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.filterChip, filterCategory === 'nutrition' && styles.filterChipActive]}
          onPress={() => setFilterCategory('nutrition')}
        >
          <Utensils size={12} color={filterCategory === 'nutrition' ? '#FFFFFF' : Colors.textSecondary} style={{ marginRight: 4 }} />
          <Text style={[styles.filterChipText, filterCategory === 'nutrition' && styles.filterChipTextActive]}>
            Meals ({activities.filter((a) => a.category === 'nutrition').length})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.filterChip, filterCategory === 'recovery' && styles.filterChipActive]}
          onPress={() => setFilterCategory('recovery')}
        >
          <Heart size={12} color={filterCategory === 'recovery' ? '#FFFFFF' : Colors.textSecondary} style={{ marginRight: 4 }} />
          <Text style={[styles.filterChipText, filterCategory === 'recovery' && styles.filterChipTextActive]}>
            Habits
          </Text>
        </Pressable>
      </ScrollView>

      <View style={styles.activitiesList}>
        {clearancePending && (
          <View style={styles.clearanceBanner}>
            <View style={styles.clearanceHeader}>
              <ShieldAlert size={18} color="#FFB84D" />
              <Text style={styles.clearanceTitle}>Workouts Paused Pending Doctor Clearance</Text>
            </View>
            <Text style={styles.clearanceBody}>
              You noted a medical restriction, pregnancy/postpartum, or symptom like chest pain, dizziness, or breathlessness during onboarding. Your nutrition plan stays active while workouts wait for medical approval.
            </Text>
            <Pressable
              style={[styles.clearanceButton, confirmingClearance && { opacity: 0.6 }]}
              onPress={handleConfirmClearance}
              disabled={confirmingClearance}
            >
              <Text style={styles.clearanceButtonText}>
                {confirmingClearance ? 'Confirming...' : 'My doctor has cleared me to exercise'}
              </Text>
            </Pressable>
          </View>
        )}

        {filteredActivities.length > 0 ? (
          filteredActivities.map((activity) => (
            <PlanActivityCard
              key={activity.id}
              activity={activity}
              readOnly={isPastSelected}
              isFuture={isFutureSelected}
              onToggleComplete={() => {
                if (isTodaySelected) {
                  toggleActivityCompletion(activity.id, selectedDate);
                }
              }}
              onPressDetails={() => {
                if (activity.category === 'movement') {
                  setActiveModal('activity_session');
                } else if (activity.category === 'nutrition') {
                  openMealScanner();
                }
              }}
            />
          ))
        ) : (
          <View style={styles.emptyFilterState}>
            <Text style={styles.emptyFilterText}>No scheduled items in this category today.</Text>
          </View>
        )}
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingTop: 8,
  },
  pageTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes['2xl'],
    fontFamily: Typography.fontFamilies.serif,
    letterSpacing: Typography.letterSpacing.tight,
  },
  pageSubtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 2,
  },
  calendarIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1E2320',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2A302B',
  },
  calendarIconCircleActive: {
    borderColor: 'rgba(122, 230, 158, 0.45)',
    backgroundColor: '#1C2821',
  },
  dayPillCompleted: {
    borderColor: '#7AE69E',
    backgroundColor: 'rgba(122, 230, 158, 0.12)',
  },
  selectedDateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#161C18',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#27312A',
  },
  selectedDateLabel: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  selectedDateHint: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 2,
  },
  dateStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  dateStatusToday: {
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderColor: 'rgba(122, 230, 158, 0.38)',
  },
  dateStatusPast: {
    backgroundColor: '#202622',
    borderColor: '#303933',
  },
  dateStatusFuture: {
    backgroundColor: '#1B201D',
    borderColor: '#272E29',
  },
  dateStatusText: {
    color: '#9BA89F',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  dateStatusTextToday: {
    color: '#7AE69E',
  },
  daysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  dayPill: {
    width: 44,
    height: 64,
    borderRadius: 22,
    backgroundColor: '#181C19',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#242A25',
  },
  dayPillSelected: {
    backgroundColor: '#355544',
    borderColor: '#4E7A63',
  },
  dayNameText: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginBottom: 4,
  },
  dayNameSelected: {
    color: '#D4E2D6',
  },
  dayNumberText: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  dayNumberSelected: {
    color: '#FFFFFF',
  },
  todayIndicatorDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.coralCTA,
    marginTop: 4,
  },
  summaryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E2420',
    borderRadius: Spacing.borderRadius.xl,
    padding: 16,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#29332B',
  },
  summaryRingContainer: {
    marginRight: 14,
  },
  ringPercentageText: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  summaryTextColumn: {
    flex: 1,
  },
  summaryTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
  },
  summarySubtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 2,
    lineHeight: 16,
  },
  coachTipPill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#262F28',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activitiesList: {
    marginBottom: 30,
  },
  filterBarScroll: {
    flexGrow: 0,
    marginBottom: 16,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 16,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#191F1B',
    borderWidth: 1,
    borderColor: '#263129',
  },
  filterChipActive: {
    backgroundColor: '#2F4F3D',
    borderColor: '#4D7D61',
  },
  filterChipText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  emptyFilterState: {
    paddingVertical: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#191F1B',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#252F28',
  },
  emptyFilterText: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  clearanceBanner: {
    backgroundColor: '#241D14',
    borderWidth: 1,
    borderColor: '#5C431C',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  clearanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  clearanceTitle: {
    color: '#FFD28A',
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    flex: 1,
  },
  clearanceBody: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansMedium,
    lineHeight: 19,
    marginBottom: 12,
  },
  clearanceButton: {
    backgroundColor: '#3A5A46',
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#568568',
  },
  clearanceButtonText: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
});


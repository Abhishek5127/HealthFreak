import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Alert,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import {
  Calendar as CalendarIcon,
  Sparkles,
  Dumbbell,
  Utensils,
  Heart,
  ShieldAlert,
  Lock,
  ShoppingBasket,
  ChevronDown,
  ChevronUp,
  Play,
  SlidersHorizontal,
} from 'lucide-react-native';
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
import { MasterPlanGenerationMode } from '../../types';

const GENERATION_MODE_OPTIONS: { mode: MasterPlanGenerationMode; label: string }[] = [
  { mode: 'MEAL_AND_WORKOUT', label: 'Complete Plan' },
  { mode: 'MEAL_GENERATION', label: 'Meal Plan' },
  { mode: 'WORKOUT_GENERATION', label: '3D Workout' },
  { mode: 'MEAL_ADAPTATION', label: 'Adapt Meals' },
  { mode: 'WORKOUT_ADAPTATION', label: 'Adapt Workout' },
];

export const PlanScreen: React.FC = () => {
  const {
    activities,
    currentLocalDate,
    completionsByDate,
    fetchHabitHistoryForYear,
    toggleActivityCompletion,
    setActiveModal,
    openMealScanner,
    activeMasterPlan,
    isGeneratingPlan,
    generateMasterPlan,
    latestWorkoutActivity,
    openWorkoutActivity,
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

  // Plan builder controls (pure UI; all prompt + IFCT/USDA + 3D guard logic stays on backend)
  const [showBuilder, setShowBuilder] = useState<boolean>(false);
  const [selectedMode, setSelectedMode] = useState<MasterPlanGenerationMode>('MEAL_AND_WORKOUT');
  const [customNotes, setCustomNotes] = useState<string>('');
  const [showGroceryList, setShowGroceryList] = useState<boolean>(false);
  const [selectedWorkoutDayIdx, setSelectedWorkoutDayIdx] = useState<number>(0);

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
                generateMasterPlan({
                  mode: 'MEAL_AND_WORKOUT',
                  notes: 'Doctor clearance confirmed — unlock 3D workouts',
                }).catch(() => {});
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

  const handleGeneratePlan = async () => {
    const result = await generateMasterPlan({
      mode: selectedMode,
      notes: customNotes.trim() || undefined,
    });
    if (result) {
      setShowBuilder(false);
      setCustomNotes('');
      setSelectedWorkoutDayIdx(0);
    } else {
      Alert.alert(
        'Could not update plan',
        'Please check your connection and try generating your personalized plan again.'
      );
    }
  };

  const handleLaunchWorkout = () => {
    if (latestWorkoutActivity && latestWorkoutActivity.exercises?.length > 0) {
      openWorkoutActivity(latestWorkoutActivity, true);
    } else {
      setActiveModal('activity_session');
    }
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

  const meals = activeMasterPlan?.meal_plan?.meals || [];
  const groceryList = activeMasterPlan?.meal_plan?.grocery_list || [];
  const weeklyWorkouts = !clearancePending ? activeMasterPlan?.workout_plan?.weekly_schedule || [] : [];
  const activeWorkoutDay = weeklyWorkouts[selectedWorkoutDayIdx] || weeklyWorkouts[0];

  return (
    <ScreenContainer scrollable={true}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Text style={styles.pageTitle}>Your Plan</Text>
          <Text style={styles.pageSubtitle}>Tailored daily rhythm & verified nutrition</Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => setShowBuilder((prev) => !prev)}
            style={[styles.customizeButton, showBuilder && styles.customizeButtonActive]}
            hitSlop={8}
          >
            <SlidersHorizontal size={14} color="#FFFFFF" />
            <Text style={styles.customizeButtonText}>
              {activeMasterPlan ? 'Adapt Plan' : 'Build Plan'}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setShowFullYearCalendar((prev) => !prev)}
            style={[styles.calendarIconCircle, showFullYearCalendar && styles.calendarIconCircleActive]}
            hitSlop={10}
            accessibilityLabel={showFullYearCalendar ? 'Switch to compact week view' : 'Open full year calendar'}
          >
            <CalendarIcon size={18} color={showFullYearCalendar ? '#7AE69E' : '#FF6243'} />
          </Pressable>
        </View>
      </View>

      {/* Centralized Backend Plan Generator / Adapter Drawer */}
      {showBuilder && (
        <View style={styles.builderCard}>
          <View style={styles.builderHeader}>
            <Sparkles size={16} color={Colors.softYellow} />
            <Text style={styles.builderTitle}>Coach Mack Plan Engine</Text>
          </View>
          <Text style={styles.builderSubtitle}>
            Builds around your profile, location, budget, IFCT/USDA verified food composition, and active 3D exercises.
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.modeChipsRow}
            style={{ marginBottom: 12 }}
          >
            {GENERATION_MODE_OPTIONS.map((opt) => {
              const active = selectedMode === opt.mode;
              return (
                <Pressable
                  key={opt.mode}
                  onPress={() => setSelectedMode(opt.mode)}
                  style={[styles.modeChip, active && styles.modeChipActive]}
                >
                  <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <TextInput
            value={customNotes}
            onChangeText={setCustomNotes}
            placeholder="Optional note (e.g. tight budget hostel, knee-friendly home workout)"
            placeholderTextColor={Colors.textMuted}
            style={styles.builderInput}
            multiline
          />

          <Pressable
            onPress={handleGeneratePlan}
            disabled={isGeneratingPlan}
            style={[styles.generateCtaButton, isGeneratingPlan && { opacity: 0.65 }]}
          >
            {isGeneratingPlan ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text style={styles.generateCtaText}>Tailoring & verifying plan...</Text>
              </View>
            ) : (
              <Text style={styles.generateCtaText}>Generate Personalized Plan</Text>
            )}
          </Pressable>
        </View>
      )}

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

      {/* Personalized Strategy & Server-Verified Macro Targets */}
      {activeMasterPlan && (
        <View style={styles.masterStrategyCard}>
          <View style={styles.strategyHeaderRow}>
            <Text style={styles.strategyEyebrow}>
              {activeMasterPlan.personalization.primary_goal.replace(/_/g, ' ').toUpperCase()} ·{' '}
              {activeMasterPlan.personalization.location_context}
            </Text>
            <Text style={styles.strategyBadge}>
              {activeMasterPlan.personalization.dietary_preference}
            </Text>
          </View>
          <Text style={styles.strategySummary}>
            {activeMasterPlan.personalization.reasoning_summary}
          </Text>
          <View style={styles.targetsGrid}>
            <View style={styles.targetBox}>
              <Text style={styles.targetVal}>{activeMasterPlan.nutrition_targets.daily_calories}</Text>
              <Text style={styles.targetLbl}>kcal</Text>
            </View>
            <View style={styles.targetBox}>
              <Text style={styles.targetVal}>{activeMasterPlan.nutrition_targets.protein_g}g</Text>
              <Text style={styles.targetLbl}>Protein</Text>
            </View>
            <View style={styles.targetBox}>
              <Text style={styles.targetVal}>{activeMasterPlan.nutrition_targets.carbs_g}g</Text>
              <Text style={styles.targetLbl}>Carbs</Text>
            </View>
            <View style={styles.targetBox}>
              <Text style={styles.targetVal}>{activeMasterPlan.nutrition_targets.fat_g}g</Text>
              <Text style={styles.targetLbl}>Fat</Text>
            </View>
          </View>
        </View>
      )}

      {/* Safety Clearance Banner */}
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

      {/* Safety Notes */}
      {activeMasterPlan?.safety_notes?.length ? (
        <View style={styles.safetyNotesBox}>
          <Text style={styles.safetyNotesTitle}>Safety Guardrails Applied</Text>
          {activeMasterPlan.safety_notes.slice(0, 3).map((note, idx) => (
            <Text key={idx} style={styles.safetyNoteItem}>
              • {note}
            </Text>
          ))}
        </View>
      ) : null}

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
            All ({visibleActivities.length})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.filterChip, filterCategory === 'movement' && styles.filterChipActive]}
          onPress={() => setFilterCategory('movement')}
        >
          <Dumbbell size={12} color={filterCategory === 'movement' ? '#FFFFFF' : Colors.textSecondary} style={{ marginRight: 4 }} />
          <Text style={[styles.filterChipText, filterCategory === 'movement' && styles.filterChipTextActive]}>
            Workouts ({visibleActivities.filter((a) => a.category === 'movement').length})
          </Text>
        </Pressable>

        <Pressable
          style={[styles.filterChip, filterCategory === 'nutrition' && styles.filterChipActive]}
          onPress={() => setFilterCategory('nutrition')}
        >
          <Utensils size={12} color={filterCategory === 'nutrition' ? '#FFFFFF' : Colors.textSecondary} style={{ marginRight: 4 }} />
          <Text style={[styles.filterChipText, filterCategory === 'nutrition' && styles.filterChipTextActive]}>
            Meals ({visibleActivities.filter((a) => a.category === 'nutrition').length})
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

      {/* Personalized Verified Meals Section */}
      {meals.length > 0 && (filterCategory === 'all' || filterCategory === 'nutrition') && (
        <View style={styles.sectionBlock}>
          <SectionHeader
            title={activeMasterPlan?.meal_plan?.plan_title || 'Personalized Meal Plan'}
            actionText={groceryList.length > 0 ? (showGroceryList ? 'Hide Groceries' : 'Grocery List') : undefined}
            onActionPress={() => setShowGroceryList((prev) => !prev)}
          />

          {showGroceryList && groceryList.length > 0 && (
            <View style={styles.groceryCard}>
              <View style={styles.groceryHeader}>
                <ShoppingBasket size={15} color="#A6DFB4" />
                <Text style={styles.groceryTitle}>Daily Grocery Checklist</Text>
              </View>
              {groceryList.map((g, idx) => (
                <Text key={idx} style={styles.groceryRow}>
                  • {g.ingredient} — {g.total_quantity}
                </Text>
              ))}
            </View>
          )}

          {meals.map((meal, idx) => (
            <View key={meal.meal_id || `${meal.meal_type}_${idx}`} style={styles.mealCard}>
              <View style={styles.mealTopRow}>
                <Text style={styles.mealSlotTag}>
                  {(meal.meal_type || 'meal').toUpperCase()} · {meal.suggested_time}
                </Text>
                <Text style={styles.mealVerifiedTag}>IFCT/USDA · {meal.prep_time_minutes}m</Text>
              </View>
              <Text style={styles.mealTitle}>{meal.name}</Text>
              {meal.why_this_meal ? (
                <Text style={styles.mealWhy}>{meal.why_this_meal}</Text>
              ) : null}

              <View style={styles.mealMacroRow}>
                <Text style={styles.mealMacroStrong}>{meal.nutrition.calories} kcal</Text>
                <Text style={styles.mealMacroText}>P {meal.nutrition.protein_g}g</Text>
                <Text style={styles.mealMacroText}>C {meal.nutrition.carbs_g}g</Text>
                <Text style={styles.mealMacroText}>F {meal.nutrition.fat_g}g</Text>
                <Text style={styles.mealMacroText}>Fiber {meal.nutrition.fiber_g}g</Text>
              </View>

              {meal.ingredients?.length > 0 && (
                <Text style={styles.mealIngredients}>
                  {meal.ingredients.map((ing) => `${ing.name} (${ing.quantity}${ing.unit})`).join(' · ')}
                </Text>
              )}

              {meal.substitutions?.length > 0 && (
                <Text style={styles.mealSwap}>
                  Swap option: {meal.substitutions[0]}
                </Text>
              )}
            </View>
          ))}
        </View>
      )}

      {/* Personalized Weekly 3D Workout Plan Section */}
      {weeklyWorkouts.length > 0 && (filterCategory === 'all' || filterCategory === 'movement') && (
        <View style={styles.sectionBlock}>
          <SectionHeader
            title={activeMasterPlan?.workout_plan?.plan_title || 'Weekly 3D Workouts'}
            actionText="Start Workout"
            onActionPress={handleLaunchWorkout}
          />

          {weeklyWorkouts.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.workoutDaysTabs}
              style={{ marginBottom: 10 }}
            >
              {weeklyWorkouts.map((wDay, idx) => {
                const active = selectedWorkoutDayIdx === idx;
                return (
                  <Pressable
                    key={`${wDay.day}_${idx}`}
                    onPress={() => setSelectedWorkoutDayIdx(idx)}
                    style={[styles.workoutDayChip, active && styles.workoutDayChipActive]}
                  >
                    <Text style={[styles.workoutDayChipText, active && styles.workoutDayChipTextActive]}>
                      {wDay.day} · {wDay.focus}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {activeWorkoutDay && (
            <View style={styles.workoutCard}>
              <View style={styles.workoutCardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.workoutFocusTitle}>
                    {activeWorkoutDay.day}: {activeWorkoutDay.focus}
                  </Text>
                  <Text style={styles.workoutMetaSub}>
                    {activeWorkoutDay.duration_minutes} min · {activeWorkoutDay.exercises.length} verified 3D moves
                  </Text>
                </View>
                <Pressable onPress={handleLaunchWorkout} style={styles.startWorkoutBtn}>
                  <Play size={14} color="#FFFFFF" />
                  <Text style={styles.startWorkoutBtnText}>Start</Text>
                </Pressable>
              </View>

              {activeWorkoutDay.exercises.map((ex, i) => (
                <View key={`${ex.exerciseId || ex.name}_${i}`} style={styles.exerciseRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.exerciseName}>
                      {i + 1}. {ex.name}
                    </Text>
                    <Text style={styles.exerciseSub}>
                      {ex.muscle_group} · {ex.sets} sets × {ex.reps} · {ex.rest_seconds}s rest
                    </Text>
                  </View>
                  {ex.verified3d && (
                    <View style={styles.verified3dBadge}>
                      <Text style={styles.verified3dText}>3D</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {/* Activities Schedule */}
      <SectionHeader
        title={isTodaySelected ? "Today's Schedule" : `Schedule • ${formatShortDate(selectedDate)}`}
        actionText={isTodaySelected ? 'Log activity' : undefined}
        onActionPress={isTodaySelected ? handleLaunchWorkout : undefined}
      />

      <View style={styles.activitiesList}>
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
                  handleLaunchWorkout();
                } else if (activity.category === 'nutrition') {
                  openMealScanner();
                }
              }}
            />
          ))
        ) : (
          <View style={styles.emptyFilterState}>
            <Text style={styles.emptyFilterText}>
              {activeMasterPlan
                ? 'No items match this filter.'
                : 'Tap "Build Plan" above to generate your personalized meal & 3D workout plan.'}
            </Text>
          </View>
        )}
      </View>

      {activeMasterPlan && (
        <Pressable
          onPress={() => setShowBuilder((prev) => !prev)}
          style={styles.bottomAdaptBanner}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Sparkles size={15} color={Colors.softYellow} />
            <Text style={styles.bottomAdaptText}>Need to adjust budget, diet, or difficulty?</Text>
          </View>
          {showBuilder ? <ChevronUp size={16} color={Colors.textSecondary} /> : <ChevronDown size={16} color={Colors.textSecondary} />}
        </Pressable>
      )}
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customizeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2B4637',
    borderColor: '#48765C',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
  },
  customizeButtonActive: {
    backgroundColor: Colors.coralCTA,
    borderColor: Colors.coralCTA,
  },
  customizeButtonText: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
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
  builderCard: {
    backgroundColor: '#1B221E',
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#314338',
  },
  builderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  builderTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  builderSubtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 17,
    marginBottom: 12,
  },
  modeChipsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: '#151A17',
    borderWidth: 1,
    borderColor: '#28332C',
  },
  modeChipActive: {
    backgroundColor: '#355544',
    borderColor: '#5B8F72',
  },
  modeChipText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  modeChipTextActive: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  builderInput: {
    backgroundColor: '#141916',
    borderColor: '#2B362F',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    minHeight: 54,
    textAlignVertical: 'top',
    marginBottom: 12,
  },
  generateCtaButton: {
    backgroundColor: Colors.coralCTA,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  generateCtaText: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansBold,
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
    marginBottom: 14,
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
  masterStrategyCard: {
    backgroundColor: '#19211C',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#2A392F',
  },
  strategyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  strategyEyebrow: {
    color: '#A6DFB4',
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.6,
    flex: 1,
  },
  strategyBadge: {
    color: '#D7E7DC',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    backgroundColor: '#25352B',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
  },
  strategySummary: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 18,
    marginBottom: 12,
  },
  targetsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  targetBox: {
    flex: 1,
    backgroundColor: '#141916',
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#252F29',
  },
  targetVal: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  targetLbl: {
    color: Colors.textMuted,
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 2,
  },
  safetyNotesBox: {
    backgroundColor: '#231D15',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#4B3A20',
  },
  safetyNotesTitle: {
    color: '#FFD28A',
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    marginBottom: 4,
  },
  safetyNoteItem: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 17,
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
  sectionBlock: {
    marginBottom: 18,
  },
  groceryCard: {
    backgroundColor: '#18201B',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#2A3A30',
  },
  groceryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  groceryTitle: {
    color: '#A6DFB4',
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  groceryRow: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 18,
  },
  mealCard: {
    backgroundColor: '#191F1B',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#27312B',
  },
  mealTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  mealSlotTag: {
    color: '#FFB899',
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.6,
  },
  mealVerifiedTag: {
    color: '#88C89B',
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  mealTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
    marginBottom: 4,
  },
  mealWhy: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 17,
    marginBottom: 8,
  },
  mealMacroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#141916',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    marginBottom: 8,
  },
  mealMacroStrong: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  mealMacroText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  mealIngredients: {
    color: Colors.textMuted,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 16,
  },
  mealSwap: {
    color: '#A6DFB4',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 6,
  },
  workoutDaysTabs: {
    flexDirection: 'row',
    gap: 8,
  },
  workoutDayChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: '#181E1A',
    borderWidth: 1,
    borderColor: '#26312A',
  },
  workoutDayChipActive: {
    backgroundColor: '#2F4F3D',
    borderColor: '#4E7A63',
  },
  workoutDayChipText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  workoutDayChipTextActive: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  workoutCard: {
    backgroundColor: '#191F1B',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#28342C',
  },
  workoutCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 10,
  },
  workoutFocusTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
  },
  workoutMetaSub: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 2,
  },
  startWorkoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.coralCTA,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  startWorkoutBtnText: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#232C26',
    gap: 10,
  },
  exerciseName: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  exerciseSub: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 2,
  },
  verified3dBadge: {
    backgroundColor: '#233A2D',
    borderColor: '#3C6950',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  verified3dText: {
    color: '#9BE0B0',
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  activitiesList: {
    marginBottom: 20,
  },
  emptyFilterState: {
    paddingVertical: 28,
    paddingHorizontal: 16,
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
    textAlign: 'center',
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
  bottomAdaptBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#181E1A',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#253129',
  },
  bottomAdaptText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
});

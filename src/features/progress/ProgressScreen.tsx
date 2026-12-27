import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../state/AppContext';
import { Typography } from '../../theme/typography';
import { StepSummary } from '../activity/types/pedometer.types';
import { StepPersistenceService } from '../activity/services/stepPersistenceService';
import { routineSyncClient } from '../../services/routineSyncClient';
import {
  loadWeightLogsMap,
  saveWeightLogsMap,
  type WeightLogsMap,
} from '../../services/weightRoutineStorage';
import {
  buildProgressAnalytics,
  type ProgressHorizon,
} from './progressAnalytics';
import {
  ActivityTrendCard,
  BiomarkerPairRow,
  HeroConsistencyCard,
  LabReportsVaultBanner,
  NutritionInsightsCard,
  ProgressSectionHeading,
  SleepRecoveryCard,
  WeightTrendCard,
} from './components/ProgressVisualCards';

const RANGE_PILLS: { id: ProgressHorizon; label: string }[] = [
  { id: '7d', label: '7D' },
  { id: '14d', label: '14D' },
  { id: '30d', label: '30D' },
];

export const ProgressScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { width: winWidth } = useWindowDimensions();

  const {
    userProfile,
    activities,
    completionsByDate,
    fetchHabitHistoryForYear,
    currentLocalDate,
    todaysNutrition,
    recentMeals,
    waterLoggedMl,
    waterTargetMl,
    logWater,
    logWeight,
    pedometerState,
    weeklySteps,
    sleepSession,
    sleepHistory,
    startSleep,
    wakeUp,
    setActiveModal,
    setActiveTab,
    openMealResult,
    openMealScanner,
    sendChatMessage,
    routineSyncBundle,
    refreshRoutineSyncState,
  } = useApp();

  const [horizonId, setHorizonId] = useState<ProgressHorizon>('7d');
  const [stepHistoryByDate, setStepHistoryByDate] = useState<Record<string, StepSummary>>({});
  const [weightLogsMap, setWeightLogsMap] = useState<WeightLogsMap>({});

  const actualTodayIso = useMemo(
    () => currentLocalDate || new Date().toISOString().slice(0, 10),
    [currentLocalDate]
  );

  // Hydrate 32-day local & cloud telemetry on mount
  useEffect(() => {
    StepPersistenceService.getRecentHistory(32)
      .then((list) => {
        const mapped: Record<string, StepSummary> = {};
        for (const entry of list) {
          if (entry?.date) mapped[entry.date] = entry;
        }
        setStepHistoryByDate(mapped);
      })
      .catch(() => {});

    loadWeightLogsMap()
      .then((logs) => setWeightLogsMap(logs))
      .catch(() => {});

    void fetchHabitHistoryForYear(new Date().getFullYear());
    void refreshRoutineSyncState(actualTodayIso);
  }, [actualTodayIso, fetchHabitHistoryForYear, refreshRoutineSyncState]);

  const containerWidth = Math.min(480, winWidth);
  const horizontalPad = 18;
  const contentWidth = Math.max(280, containerWidth - horizontalPad * 2);
  const halfCardWidth = Math.floor((contentWidth - 12) / 2);

  const analytics = useMemo(
    () =>
      buildProgressAnalytics({
        horizonId,
        todayIso: actualTodayIso,
        userProfile,
        activities,
        completionsByDate,
        todaysNutrition,
        recentMeals,
        waterLoggedMl,
        waterTargetMl,
        todaySteps: pedometerState.steps || 0,
        stepGoal: pedometerState.stepGoal || 8000,
        weeklySteps: weeklySteps || [],
        stepHistoryByDate,
        sleepSession,
        sleepHistory,
        weightLogsMap,
        routineSyncBundle,
      }),
    [
      actualTodayIso,
      activities,
      completionsByDate,
      horizonId,
      pedometerState.stepGoal,
      pedometerState.steps,
      recentMeals,
      routineSyncBundle,
      sleepHistory,
      sleepSession,
      stepHistoryByDate,
      todaysNutrition,
      userProfile,
      waterLoggedMl,
      waterTargetMl,
      weeklySteps,
      weightLogsMap,
    ]
  );

  const handleSaveWeight = useCallback(
    (weightKg: number) => {
      const nextMap: WeightLogsMap = { ...weightLogsMap, [actualTodayIso]: weightKg };
      setWeightLogsMap(nextMap);
      void saveWeightLogsMap(nextMap);
      void logWeight(weightKg);
      void routineSyncClient.postWeight(weightKg, actualTodayIso);
    },
    [actualTodayIso, logWeight, weightLogsMap]
  );

  const handleCoachReview = useCallback(() => {
    setActiveTab('coach');
    sendChatMessage(
      `Analyze my last ${analytics.horizon.days} days of progress (${analytics.dateRangeLabel}) across workouts, sleep, nutrition, steps, and tell me what I missed and what to improve.`
    );
  }, [analytics.dateRangeLabel, analytics.horizon.days, sendChatMessage, setActiveTab]);

  const handleOpenFoodDiary = useCallback(() => {
    const firstWithDetails = analytics.nutrition.topFoods.find((f) => Boolean(f.mealRef))?.mealRef;
    if (firstWithDetails) {
      openMealResult(firstWithDetails);
    } else if (recentMeals.length > 0 && recentMeals[0]) {
      openMealResult(recentMeals[0]);
    } else {
      openMealScanner();
    }
  }, [analytics.nutrition.topFoods, openMealResult, openMealScanner, recentMeals]);

  return (
    <View style={[styles.screenRoot, { paddingTop: Math.max(insets.top, 8) }]}>
      <StatusBar style="dark" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            width: containerWidth,
            alignSelf: 'center',
            paddingHorizontal: horizontalPad,
            paddingBottom: Math.max(insets.bottom, 16) + 106,
          },
        ]}
      >
        {/* Structured Header with Compact Range Toggle (Like Previous Progress Layout) */}
        <View style={styles.headerRow}>
          <View style={styles.headerTitleCol}>
            <Text style={styles.pageTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
              Progress &amp; Insights
            </Text>
            <Text style={styles.pageSubtitle} numberOfLines={1}>
              {analytics.dateRangeLabel} · Long-term trajectory
            </Text>
          </View>

          <View style={styles.rangeToggle}>
            {RANGE_PILLS.map((pill) => {
              const active = pill.id === horizonId;
              return (
                <Pressable
                  key={pill.id}
                  onPress={() => setHorizonId(pill.id)}
                  style={[styles.rangeBtn, active && styles.rangeBtnActive]}
                >
                  <Text style={[styles.rangeBtnText, active && styles.rangeBtnTextActive]}>
                    {pill.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 1. Consistency & Streak Hero Card */}
        <HeroConsistencyCard data={analytics} onAskCoach={handleCoachReview} />

        {/* 2. Weekly / Monthly Activity Trend Line Card */}
        <ProgressSectionHeading
          title={horizonId === '7d' ? 'Weekly Activity Volume' : `${analytics.horizon.days}-Day Activity Volume`}
          actionLabel="Detailed log"
          onActionPress={() => setActiveModal('activity_detail')}
        />
        <ActivityTrendCard
          cardWidth={contentWidth}
          data={analytics}
          onOpenDetailedLog={() => setActiveModal('activity_detail')}
        />

        {/* 3. 7-Day / 30-Day Nutrition & Macro Intelligence Card */}
        <ProgressSectionHeading
          title={horizonId === '7d' ? '7-Day Nutrition Insights' : `${analytics.horizon.days}-Day Food Diary & Trends`}
          actionLabel="Food diary"
          onActionPress={handleOpenFoodDiary}
        />
        <NutritionInsightsCard
          data={analytics}
          onOpenDiary={handleOpenFoodDiary}
          onScanMeal={openMealScanner}
        />

        {/* 4. Sleep & Circadian Recovery Trajectory */}
        <ProgressSectionHeading
          title="Sleep & Recovery"
          actionLabel="Sleep stats"
          onActionPress={() => setActiveModal('sleep_stats')}
        />
        <SleepRecoveryCard
          data={analytics}
          onStartSleep={() => void startSleep()}
          onWakeUp={() => void wakeUp()}
          onOpenSleepStats={() => setActiveModal('sleep_stats')}
        />

        {/* 5. Weight Trajectory Spline Card */}
        <ProgressSectionHeading title="Weight Trajectory" />
        <WeightTrendCard
          cardWidth={contentWidth}
          data={analytics}
          onSaveWeightKg={handleSaveWeight}
        />

        {/* 6. Two-Column Hydration & Caffeine / Sessions Grid */}
        <ProgressSectionHeading title="Circadian & Metabolic Biomarkers" />
        <BiomarkerPairRow
          halfCardWidth={halfCardWidth}
          data={analytics}
          onLogWater={(ml) => logWater(ml)}
          onOpenActivityDetail={() => setActiveModal('activity_detail')}
        />

        {/* 7. Medical & Lab Reports Ivory Banner */}
        <View style={{ marginTop: 18 }}>
          <LabReportsVaultBanner
            data={analytics}
            onOpenLabReports={() => setActiveModal('lab_report')}
          />
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: '#F6F6F4',
  },
  scrollContent: {
    paddingTop: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
    gap: 10,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  pageTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 33,
    letterSpacing: -0.3,
    color: '#111111',
  },
  pageSubtitle: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
    lineHeight: 17,
    color: '#71717A',
    marginTop: 1,
  },
  rangeToggle: {
    flexDirection: 'row',
    flexShrink: 0,
    backgroundColor: '#E8E8E4',
    borderRadius: 999,
    padding: 3,
  },
  rangeBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  rangeBtnActive: {
    backgroundColor: '#111111',
  },
  rangeBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#52525B',
  },
  rangeBtnTextActive: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
});

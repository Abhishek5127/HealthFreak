import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
  PROGRESS_UI_STYLES,
  getProgressThemePalette,
  type ProgressUiStyleId,
} from './progressThemes';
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

const STYLE_SWATCH_DOTS: Record<ProgressUiStyleId, string> = {
  editorial: '#FF5E1A',
  botanical_green: '#4E9A6F',
  swiss_print: '#09090B',
  nocturne_glass: '#38BDF8',
};

const DEBUG_STYLE_STORAGE_KEY = 'HEALTHFREAK_PROGRESS_STYLE_DEBUG_V1';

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
  const [uiStyleId, setUiStyleId] = useState<ProgressUiStyleId>('editorial');
  const [stepHistoryByDate, setStepHistoryByDate] = useState<Record<string, StepSummary>>({});
  const [weightLogsMap, setWeightLogsMap] = useState<WeightLogsMap>({});

  const theme = useMemo(() => getProgressThemePalette(uiStyleId), [uiStyleId]);

  const actualTodayIso = useMemo(
    () => currentLocalDate || new Date().toISOString().slice(0, 10),
    [currentLocalDate]
  );

  // Restore user's last previewed Progress theme style
  useEffect(() => {
    AsyncStorage.getItem(DEBUG_STYLE_STORAGE_KEY)
      .then((saved) => {
        if (
          saved === 'editorial' ||
          saved === 'botanical_green' ||
          saved === 'swiss_print' ||
          saved === 'nocturne_glass'
        ) {
          setUiStyleId(saved);
        }
      })
      .catch(() => {});
  }, []);

  const handleSwitchStyle = useCallback((nextStyle: ProgressUiStyleId) => {
    setUiStyleId(nextStyle);
    void AsyncStorage.setItem(DEBUG_STYLE_STORAGE_KEY, nextStyle).catch(() => {});
  }, []);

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
    <View
      style={[
        styles.screenRoot,
        { backgroundColor: theme.screenBg, paddingTop: Math.max(insets.top, 8) },
      ]}
    >
      <StatusBar style={theme.statusBarStyle} />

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
        {/* Top Live UI Style Switcher Buttons (For Comparing & Picking Best Theme) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[
            styles.debugStyleRow,
            {
              backgroundColor: theme.debugBarBg,
              borderColor: theme.debugBarBorder,
            },
          ]}
          style={styles.debugStyleOuterScroll}
        >
          {PROGRESS_UI_STYLES.map((opt) => {
            const selected = opt.id === uiStyleId;
            return (
              <Pressable
                key={opt.id}
                onPress={() => handleSwitchStyle(opt.id)}
                style={({ pressed }) => [
                  styles.debugStylePill,
                  selected && { backgroundColor: theme.rangeActiveBg },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <View
                  style={[
                    styles.debugSwatchDot,
                    { backgroundColor: STYLE_SWATCH_DOTS[opt.id] },
                  ]}
                />
                <Text
                  style={[
                    styles.debugStyleLabel,
                    {
                      color: selected ? theme.rangeActiveText : theme.rangeInactiveText,
                      fontFamily: selected
                        ? Typography.fontFamilies.sansBold
                        : Typography.fontFamilies.sansSemiBold,
                    },
                  ]}
                >
                  {opt.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Structured Header with Compact Range Toggle */}
        <View style={styles.headerRow}>
          <View style={styles.headerTitleCol}>
            <Text
              style={[styles.pageTitle, { color: theme.pageTitleColor }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              Progress &amp; Insights
            </Text>
            <Text style={[styles.pageSubtitle, { color: theme.pageSubtitleColor }]} numberOfLines={1}>
              {analytics.dateRangeLabel} · Long-term trajectory
            </Text>
          </View>

          <View
            style={[
              styles.rangeToggle,
              {
                backgroundColor: theme.rangeTrackBg,
                borderColor: theme.rangeTrackBorder,
                borderWidth: theme.rangeTrackBorder === 'transparent' ? 0 : 1,
              },
            ]}
          >
            {RANGE_PILLS.map((pill) => {
              const active = pill.id === horizonId;
              return (
                <Pressable
                  key={pill.id}
                  onPress={() => setHorizonId(pill.id)}
                  style={[
                    styles.rangeBtn,
                    active && { backgroundColor: theme.rangeActiveBg },
                  ]}
                >
                  <Text
                    style={[
                      styles.rangeBtnText,
                      {
                        color: active ? theme.rangeActiveText : theme.rangeInactiveText,
                        fontFamily: active
                          ? Typography.fontFamilies.sansBold
                          : Typography.fontFamilies.sansSemiBold,
                      },
                    ]}
                  >
                    {pill.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 1. Consistency & Streak Hero Card */}
        <HeroConsistencyCard data={analytics} theme={theme} onAskCoach={handleCoachReview} />

        {/* 2. Weekly / Monthly Activity Trend Line Card */}
        <ProgressSectionHeading
          title={
            horizonId === '7d'
              ? 'Weekly Activity Volume'
              : `${analytics.horizon.days}-Day Activity Volume`
          }
          theme={theme}
          actionLabel="Detailed log"
          onActionPress={() => setActiveModal('activity_detail')}
        />
        <ActivityTrendCard
          cardWidth={contentWidth}
          data={analytics}
          theme={theme}
          onOpenDetailedLog={() => setActiveModal('activity_detail')}
        />

        {/* 3. 7-Day / 30-Day Nutrition & Macro Intelligence Card */}
        <ProgressSectionHeading
          title={
            horizonId === '7d'
              ? '7-Day Nutrition Insights'
              : `${analytics.horizon.days}-Day Food Diary & Trends`
          }
          theme={theme}
          actionLabel="Food diary"
          onActionPress={handleOpenFoodDiary}
        />
        <NutritionInsightsCard
          data={analytics}
          theme={theme}
          onOpenDiary={handleOpenFoodDiary}
          onScanMeal={openMealScanner}
        />

        {/* 4. Sleep & Circadian Recovery Trajectory */}
        <ProgressSectionHeading
          title="Sleep & Recovery"
          theme={theme}
          actionLabel="Sleep stats"
          onActionPress={() => setActiveModal('sleep_stats')}
        />
        <SleepRecoveryCard
          data={analytics}
          theme={theme}
          onStartSleep={() => void startSleep()}
          onWakeUp={() => void wakeUp()}
          onOpenSleepStats={() => setActiveModal('sleep_stats')}
        />

        {/* 5. Weight Trajectory Spline Card */}
        <ProgressSectionHeading title="Weight Trajectory" theme={theme} />
        <WeightTrendCard
          cardWidth={contentWidth}
          data={analytics}
          theme={theme}
          onSaveWeightKg={handleSaveWeight}
        />

        {/* 6. Two-Column Hydration & Caffeine / Sessions Grid */}
        <ProgressSectionHeading title="Circadian & Metabolic Biomarkers" theme={theme} />
        <BiomarkerPairRow
          halfCardWidth={halfCardWidth}
          data={analytics}
          theme={theme}
          onLogWater={(ml) => logWater(ml)}
          onOpenActivityDetail={() => setActiveModal('activity_detail')}
        />

        {/* 7. Medical & Lab Reports Vault Banner */}
        <View style={{ marginTop: 18 }}>
          <LabReportsVaultBanner
            data={analytics}
            theme={theme}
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
  },
  scrollContent: {
    paddingTop: 8,
  },
  debugStyleOuterScroll: {
    marginBottom: 14,
    flexGrow: 0,
  },
  debugStyleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
  },
  debugStylePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  debugSwatchDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  debugStyleLabel: {
    fontSize: 11.5,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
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
  },
  pageSubtitle: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
    lineHeight: 17,
    marginTop: 1,
  },
  rangeToggle: {
    flexDirection: 'row',
    flexShrink: 0,
    borderRadius: 999,
    padding: 3,
  },
  rangeBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  rangeBtnText: {
    fontSize: 11.5,
  },
});

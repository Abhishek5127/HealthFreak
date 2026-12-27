import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { FileText, Flame } from 'lucide-react-native';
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
  PROGRESS_CARD_ORDER,
  PROGRESS_CARD_TILT_DEGREES,
  PROGRESS_HORIZONS,
  buildProgressAnalytics,
  type ProgressCardKind,
  type ProgressHorizon,
} from './progressAnalytics';
import {
  ActivityStepsProgressCard,
  AnimatedProgressDeckCard,
  ConsistencyProgressCard,
  HydrationProgressCard,
  LabVaultProgressCard,
  NutritionProgressCard,
  SleepProgressCard,
  WeightTrajectoryProgressCard,
} from './components/ProgressVisualCards';

const AnimatedScrollView = Animated.ScrollView;

export const ProgressScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { width: winWidth, height: winHeight } = useWindowDimensions();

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
  const [expandedCardKind, setExpandedCardKind] = useState<ProgressCardKind | null>(null);
  const [expandedIdx, setExpandedIdx] = useState<number>(0);
  const [stepHistoryByDate, setStepHistoryByDate] = useState<Record<string, StepSummary>>({});
  const [weightLogsMap, setWeightLogsMap] = useState<WeightLogsMap>({});

  const scrollRef = useRef<any>(null);
  const horizonStripRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const horizonLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const isCollapsingRef = useRef<boolean>(false);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expandLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const frameWidth = Math.min(404, winWidth);
  const frameHeight = Platform.OS === 'web' ? Math.min(856, winHeight) : winHeight;
  const cardWidth = Math.min(290, Math.max(252, Math.round(frameWidth * 0.74)));
  const cardHeight = Math.min(260, Math.max(204, Math.round(frameHeight * 0.3)));
  const cardGap = 24;
  const cardStep = cardHeight + cardGap;
  const expandedHeight = Math.max(304, Math.round(cardHeight * 1.38));
  const expandedExtra = expandedHeight - cardHeight;
  const expandedLiftY = Math.round(expandedExtra * 0.2) - 10;
  const pushDownPx = Math.round(expandedExtra * 0.92) + 28;
  const topPad = 14;
  const tabBarClearance = Math.max(insets.bottom, 12) + 86;
  const bottomPad = Math.max(240, Math.round(frameHeight - cardHeight - topPad - 20)) + tabBarClearance;

  const scrollY = useSharedValue<number>(0);
  const expandProgress = useSharedValue<number>(0);
  const expandedAnchorSv = useSharedValue<number>(0);
  const expandedAnchorYSv = useSharedValue<number>(0);
  const isExpandedSv = useSharedValue<number>(0);
  const collapseTriggeredSv = useSharedValue<number>(0);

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

  const collapseExpandedCard = useCallback(() => {
    if (isCollapsingRef.current || expandedCardKind === null) return;
    isCollapsingRef.current = true;
    if (expandLockTimerRef.current) {
      clearTimeout(expandLockTimerRef.current);
      expandLockTimerRef.current = null;
    }
    isExpandedSv.set(0);

    expandProgress.set(
      withTiming(0, {
        duration: 420,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      })
    );

    if (collapseTimerRef.current) clearTimeout(collapseTimerRef.current);
    collapseTimerRef.current = setTimeout(() => {
      setExpandedCardKind(null);
      isCollapsingRef.current = false;
    }, 430);
  }, [expandProgress, expandedCardKind, isExpandedSv]);

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current) clearTimeout(collapseTimerRef.current);
      if (expandLockTimerRef.current) clearTimeout(expandLockTimerRef.current);
    };
  }, []);

  const handleCardPress = useCallback(
    (kind: ProgressCardKind, idx: number) => {
      if (isCollapsingRef.current) return;
      if (expandedCardKind === kind && expandedIdx === idx) {
        collapseExpandedCard();
        return;
      }

      if (collapseTimerRef.current) clearTimeout(collapseTimerRef.current);
      if (expandLockTimerRef.current) clearTimeout(expandLockTimerRef.current);
      const anchorY = idx * cardStep;
      expandedAnchorSv.set(idx);
      expandedAnchorYSv.set(anchorY);
      collapseTriggeredSv.set(0);
      isExpandedSv.set(0);

      setExpandedIdx(idx);
      setExpandedCardKind(kind);
      scrollRef.current?.scrollTo?.({ y: anchorY, animated: true });

      expandProgress.set(
        withTiming(1, {
          duration: 500,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
      );

      expandLockTimerRef.current = setTimeout(() => {
        isExpandedSv.set(1);
      }, 320);
    },
    [
      cardStep,
      collapseExpandedCard,
      collapseTriggeredSv,
      expandProgress,
      expandedAnchorSv,
      expandedAnchorYSv,
      expandedCardKind,
      expandedIdx,
      isExpandedSv,
    ]
  );

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const y = event.contentOffset.y;
      scrollY.value = y;
      if (isExpandedSv.value === 1 && collapseTriggeredSv.value === 0) {
        if (Math.abs(y - expandedAnchorYSv.value) > 16) {
          collapseTriggeredSv.set(1);
          runOnJS(collapseExpandedCard)();
        }
      }
    },
  });

  const handleWebWheel = useCallback(
    (event: { nativeEvent?: { deltaY?: number }; deltaY?: number }) => {
      if (expandedCardKind === null || isCollapsingRef.current) return;
      const dy = event?.nativeEvent?.deltaY ?? event?.deltaY ?? 0;
      if (Math.abs(dy) > 10) {
        collapseExpandedCard();
      }
    },
    [collapseExpandedCard, expandedCardKind]
  );

  const handleSelectHorizon = useCallback(
    (nextHorizon: ProgressHorizon) => {
      if (expandedCardKind !== null) {
        collapseExpandedCard();
      }
      setHorizonId(nextHorizon);
      const layout = horizonLayoutsRef.current[nextHorizon];
      if (layout && horizonStripRef.current) {
        const targetX = Math.max(0, layout.x - Math.round((frameWidth - layout.width) / 2));
        horizonStripRef.current.scrollTo({ x: targetX, animated: true });
      }
    },
    [collapseExpandedCard, expandedCardKind, frameWidth]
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
      `Analyze my last ${analytics.horizon.days} days of progress (${analytics.dateRangeLabel}) across workouts, sleep, nutrition, steps, and tell me what I missed and what to tighten.`
    );
  }, [analytics.dateRangeLabel, analytics.horizon.days, sendChatMessage, setActiveTab]);

  const handleOpenFoodDiary = useCallback(() => {
    const firstLoggedWithDetails = analytics.nutrition.topFoods.find((f) => Boolean(f.mealRef))?.mealRef;
    if (firstLoggedWithDetails) {
      openMealResult(firstLoggedWithDetails);
    } else if (recentMeals.length > 0 && recentMeals[0]) {
      openMealResult(recentMeals[0]);
    } else {
      openMealScanner();
    }
  }, [analytics.nutrition.topFoods, openMealResult, openMealScanner, recentMeals]);

  const renderCardBody = (kind: ProgressCardKind, idx: number) => {
    const isExpanded = expandedCardKind === kind && expandedIdx === idx;
    switch (kind) {
      case 'consistency':
        return (
          <ConsistencyProgressCard
            data={analytics}
            isExpanded={isExpanded}
            onAskCoach={handleCoachReview}
          />
        );
      case 'activity':
        return (
          <ActivityStepsProgressCard
            width={cardWidth}
            data={analytics}
            isExpanded={isExpanded}
            onOpenDetailedLog={() => setActiveModal('activity_detail')}
          />
        );
      case 'sleep':
        return (
          <SleepProgressCard
            data={analytics}
            isExpanded={isExpanded}
            onStartSleep={() => void startSleep()}
            onWakeUp={() => void wakeUp()}
            onOpenSleepStats={() => setActiveModal('sleep_stats')}
          />
        );
      case 'nutrition':
        return (
          <NutritionProgressCard
            data={analytics}
            isExpanded={isExpanded}
            onOpenDiary={handleOpenFoodDiary}
            onScanMeal={openMealScanner}
          />
        );
      case 'weight':
        return (
          <WeightTrajectoryProgressCard
            width={cardWidth}
            data={analytics}
            isExpanded={isExpanded}
            onSaveWeightKg={handleSaveWeight}
          />
        );
      case 'hydration':
        return (
          <HydrationProgressCard
            width={cardWidth}
            height={isExpanded ? expandedHeight : cardHeight}
            data={analytics}
            isExpanded={isExpanded}
            onLogWater={(ml) => logWater(ml)}
          />
        );
      case 'labs':
        return (
          <LabVaultProgressCard
            data={analytics}
            isExpanded={isExpanded}
            onOpenLabReports={() => setActiveModal('lab_report')}
          />
        );
    }
  };

  return (
    <View style={[styles.rootStage, { paddingTop: Math.max(insets.top, 10) }]}>
      <StatusBar style="dark" />

      {/* Editorial Header Matching Routine Stage */}
      <View style={styles.headerContainer}>
        <View style={styles.topRow}>
          <View style={styles.headerSideLeft}>
            <View
              style={[
                styles.streakPill,
                analytics.consistency.streakDays > 0 && styles.streakPillActive,
              ]}
            >
              <Flame
                size={13}
                color={analytics.consistency.streakDays > 0 ? '#FF5E1A' : '#71717A'}
                fill={analytics.consistency.streakDays > 0 ? '#FF5E1A' : 'transparent'}
              />
              <Text
                style={[
                  styles.streakPillText,
                  analytics.consistency.streakDays > 0 && styles.streakPillTextActive,
                ]}
              >
                {analytics.consistency.streakDays}d
              </Text>
            </View>
          </View>

          <View style={styles.headerCenterCol}>
            <Text style={styles.screenTitle}>Progress &amp; Insights</Text>
            <Text style={styles.dateRangeSubtitle}>
              {analytics.dateRangeLabel} · {analytics.horizon.subtitleTag}
            </Text>
          </View>

          <View style={styles.headerSideRight}>
            <Pressable
              onPress={() => setActiveModal('lab_report')}
              hitSlop={8}
              style={({ pressed }) => [styles.labsTopBtn, pressed && { opacity: 0.72 }]}
            >
              <FileText size={13} color="#111111" strokeWidth={2.2} />
              <Text style={styles.labsTopBtnText}>Labs</Text>
            </Pressable>
          </View>
        </View>

        {/* Large Instrument Serif Horizon Selector Strip */}
        <ScrollView
          ref={horizonStripRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          contentContainerStyle={[
            styles.horizonStripContent,
            {
              paddingHorizontal: Math.max(24, Math.round((frameWidth - 150) / 2)),
            },
          ]}
        >
          {PROGRESS_HORIZONS.map((item) => {
            const isSelected = item.id === horizonId;
            return (
              <Pressable
                key={item.id}
                onLayout={(e) => {
                  const { x, width } = e.nativeEvent.layout;
                  horizonLayoutsRef.current[item.id] = { x, width };
                }}
                onPress={() => handleSelectHorizon(item.id)}
                hitSlop={8}
                style={({ pressed }) => [styles.horizonTabItem, pressed && { opacity: 0.72 }]}
              >
                <Text
                  style={[
                    styles.horizonHeadlineText,
                    isSelected ? styles.horizonHeadlineActive : styles.horizonHeadlineMuted,
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Staggered Tilted Analytics Deck */}
      <View
        style={styles.deckViewport}
        {...(Platform.OS === 'web' ? ({ onWheel: handleWebWheel } as object) : {})}
      >
        <AnimatedScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          snapToInterval={expandedCardKind !== null ? undefined : cardStep}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={scrollHandler}
          contentContainerStyle={{
            paddingTop: topPad,
            paddingBottom: bottomPad,
          }}
        >
          {PROGRESS_CARD_ORDER.map((kind, idx) => (
            <View
              key={kind}
              style={{
                width: '100%',
                alignItems: 'center',
              }}
            >
              <View style={{ width: cardWidth }}>
                <AnimatedProgressDeckCard
                  index={idx}
                  tiltDeg={PROGRESS_CARD_TILT_DEGREES[kind]}
                  cardHeight={cardHeight}
                  expandedHeight={expandedHeight}
                  expandedLiftY={expandedLiftY}
                  cardStep={cardStep}
                  pushDownPx={pushDownPx}
                  scrollY={scrollY}
                  expandProgress={expandProgress}
                  expandedAnchorSv={expandedAnchorSv}
                  isThisExpanded={expandedCardKind === kind && expandedIdx === idx}
                  onPress={() => handleCardPress(kind, idx)}
                >
                  {renderCardBody(kind, idx)}
                </AnimatedProgressDeckCard>
              </View>
            </View>
          ))}
        </AnimatedScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  rootStage: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  headerContainer: {
    paddingHorizontal: 18,
    paddingBottom: 6,
    backgroundColor: '#FFFFFF',
    zIndex: 40,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  headerSideLeft: {
    minWidth: 68,
    alignItems: 'flex-start',
  },
  headerCenterCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSideRight: {
    minWidth: 68,
    alignItems: 'flex-end',
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F4F4F5',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#E4E4E7',
  },
  streakPillActive: {
    backgroundColor: '#FFF5F0',
    borderColor: 'rgba(255, 94, 26, 0.35)',
  },
  streakPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#52525B',
  },
  streakPillTextActive: {
    color: '#EA580C',
  },
  screenTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 24,
    color: '#111111',
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  dateRangeSubtitle: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
    lineHeight: 16,
    color: '#767980',
    textAlign: 'center',
    marginTop: 1,
  },
  labsTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F3F4F6',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  labsTopBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#111111',
  },
  horizonStripContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 24,
  },
  horizonTabItem: {
    paddingVertical: 1,
  },
  horizonHeadlineText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 31,
    lineHeight: 35,
    letterSpacing: -0.4,
  },
  horizonHeadlineActive: {
    color: '#111111',
  },
  horizonHeadlineMuted: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    color: '#9EA1A8',
  },
  deckViewport: {
    flex: 1,
    position: 'relative',
  },
});

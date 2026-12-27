import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  X,
  Calendar,
  BarChart2,
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Award,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Hourglass,
  Check,
} from 'lucide-react-native';
import { Image as ExpoImage } from 'expo-image';
import { getCachedExerciseImageSource } from '../../services/exerciseMediaService';
import { useApp } from '../../state/AppContext';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { PrimaryButton } from '../../components/common/PrimaryButton';
import { GlassCard } from '../../components/common/GlassCard';
import { GlassButton } from '../../components/common/GlassButton';
import { ProgressRing } from '../../components/illustrations/ProgressRing';
import { MuscleAnatomy3D } from './components/MuscleAnatomy3D';
import { MuscleAnatomy3DStage } from './components/anatomy3d/MuscleAnatomy3DStage';
import {
  prependShowcaseSteps,
  resolveExerciseAnimationKey,
} from './components/anatomy3d/showcaseWorkouts';
import { mockFeaturedWorkout } from '../../mock-data/healthData';
import { ActivitySession, ActivitySessionStep } from '../../types';

const THEME_GREEN = '#4AB87A';
const THEME_GREEN_SOFT = 'rgba(74, 184, 122, 0.14)';

function cleanExerciseTitle(title?: string): string {
  if (!title) return '';
  return title.replace(/\s*\((?:male|female)\)\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();
}

interface ActivityDetailScreenProps {
  activityId?: string;
  onClose?: () => void;
}

export const ActivityDetailScreen: React.FC<ActivityDetailScreenProps> = ({
  activityId,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const {
    featuredWorkout,
    routineLaunchSession,
    setActiveModal,
    toggleActivityCompletion,
    completeActiveWorkout,
    swapWorkoutExercise,
    triggerHaptic,
    activities,
    userProfile,
  } = useApp();

  const handleDismiss = () => {
    if (onClose) onClose();
    else setActiveModal(null);
  };

  const currentMood = userProfile?.currentMood || 'energized';
  const fallbackWorkout = useMemo<ActivitySession>(() => {
    if (currentMood === 'lowEnergy') {
      return {
        ...mockFeaturedWorkout,
        id: 'session_restorative_yin',
        title: 'Restorative Yin Yoga & Breathwork',
        subtitle: 'Fits your gentle recovery mood',
        intensity: 'Gentle recovery',
        durationMinutes: 20,
        tags: ['Restorative', 'Gentle', 'Recovery'],
      };
    }
    if (currentMood === 'tense') {
      return {
        ...mockFeaturedWorkout,
        id: 'session_fascial_release',
        title: 'Deep Fascial Release & Calming Pranayama',
        subtitle: 'Fits your decompressing mood',
        intensity: 'Moderate release',
        durationMinutes: 25,
        tags: ['Fascial Release', 'Neck & Shoulders', 'Pranayama'],
      };
    }
    if (currentMood === 'calm') {
      return {
        ...mockFeaturedWorkout,
        id: 'session_gentle_vinyasa',
        title: 'Gentle Vinyasa & Core Alignment',
        subtitle: 'Fits your grounded mood',
        intensity: 'Mindful flow',
        durationMinutes: 30,
        tags: ['Vinyasa', 'Core Balance', 'Mindfulness'],
      };
    }
    if (currentMood === 'balanced') {
      return {
        ...mockFeaturedWorkout,
        id: 'session_hatha_flow',
        title: 'Hatha Flow & Posture Strengthening',
        subtitle: 'Fits your focused mood',
        intensity: 'Balanced strength',
        durationMinutes: 35,
        tags: ['Posture', 'Strength', 'Alignment'],
      };
    }
    return mockFeaturedWorkout;
  }, [currentMood]);

  const activeWorkout = routineLaunchSession || featuredWorkout || fallbackWorkout;
  const rawSteps = useMemo<ActivitySessionStep[]>(
    () => activeWorkout.steps || [],
    [activeWorkout.steps]
  );
  const steps = useMemo<ActivitySessionStep[]>(
    () => prependShowcaseSteps(rawSteps),
    [rawSteps]
  );
  const showcaseOffset = Math.max(0, steps.length - rawSteps.length);
  const isLibraryWorkout = steps.some((s) => Boolean(s.sourceId));

  // Player state
  const [isSessionActive, setIsSessionActive] = useState<boolean>(false);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [currentSet, setCurrentSet] = useState<number>(1);
  const [isResting, setIsResting] = useState<boolean>(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(steps[0]?.durationSeconds || 45);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null);
  const [showMuscleModal, setShowMuscleModal] = useState<boolean>(false);

  const handleSwapExerciseAtIndex = useCallback(
    async (uiIndex: number) => {
      const backendIdx = uiIndex - showcaseOffset;
      if (
        !activeWorkout.workoutActivityId ||
        swappingIndex !== null ||
        backendIdx < 0 ||
        steps[uiIndex]?.sourceId?.startsWith('3d_')
      ) {
        return;
      }
      setSwappingIndex(uiIndex);
      try {
        const updated = await swapWorkoutExercise(activeWorkout.workoutActivityId, backendIdx);
        if (updated && uiIndex === currentStepIndex && updated.exercises?.[backendIdx]) {
          const ex = updated.exercises[backendIdx];
          setCurrentSet(1);
          setIsResting(false);
          setSecondsRemaining(ex.durationSeconds || (ex.reps ? Math.max(30, ex.reps * 4) : 45));
        }
      } finally {
        setSwappingIndex(null);
      }
    },
    [
      activeWorkout.workoutActivityId,
      currentStepIndex,
      showcaseOffset,
      steps,
      swapWorkoutExercise,
      swappingIndex,
    ]
  );

  const currentStep: ActivitySessionStep = steps[currentStepIndex] || steps[0] || {
    title: 'Warmup & Centering',
    durationSeconds: 180,
    instructions: 'Take deep breaths and prepare for movement.',
  };
  const totalSets = currentStep.sets || 1;
  const isRepBased = Boolean(currentStep.reps && currentStep.reps > 0);

  const finishWorkout = useCallback(() => {
    triggerHaptic('success');
    setIsCompleted(true);
    if (activeWorkout.workoutActivityId) {
      completeActiveWorkout(activeWorkout.workoutActivityId).catch(() => {});
    }
    const matchingMovement = activities.find(
      (a) =>
        a.id === `activity_workout_${activeWorkout.workoutActivityId}` ||
        a.category === 'movement'
    );
    const workoutIdToComplete = activityId || matchingMovement?.id || activeWorkout.id || 'act_3';
    toggleActivityCompletion(workoutIdToComplete);
  }, [activeWorkout, activities, activityId, completeActiveWorkout, toggleActivityCompletion, triggerHaptic]);

  const advanceExercise = useCallback(() => {
    triggerHaptic('selection');
    setIsResting(false);
    setCurrentSet(1);
    if (currentStepIndex < steps.length - 1) {
      const nextIdx = currentStepIndex + 1;
      setCurrentStepIndex(nextIdx);
      setSecondsRemaining(steps[nextIdx]?.durationSeconds || 45);
    } else {
      finishWorkout();
    }
  }, [currentStepIndex, finishWorkout, steps, triggerHaptic]);

  const handleCompleteSetOrAdvance = useCallback(() => {
    triggerHaptic('selection');
    if (isResting) {
      // Rest finished -> start next set or next exercise
      setIsResting(false);
      if (currentSet < totalSets) {
        setCurrentSet((s) => s + 1);
        setSecondsRemaining(currentStep.durationSeconds || 45);
      } else {
        advanceExercise();
      }
      return;
    }

    if (currentSet < totalSets) {
      const restSec = currentStep.restSeconds || 45;
      setIsResting(true);
      setSecondsRemaining(restSec);
    } else {
      advanceExercise();
    }
  }, [advanceExercise, currentSet, currentStep.durationSeconds, currentStep.restSeconds, isResting, totalSets, triggerHaptic]);

  // Countdown timer for timed sets, rest intervals, or legacy workouts
  const shouldTickTimer =
    isSessionActive &&
    !isPaused &&
    !isCompleted &&
    (isResting || !isRepBased) &&
    secondsRemaining > 0;

  useEffect(() => {
    if (!shouldTickTimer) return;
    const interval = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          handleCompleteSetOrAdvance();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [shouldTickTimer, handleCompleteSetOrAdvance]);

  const handleStartSession = (startIndex = 0) => {
    triggerHaptic('impact');
    if (steps.length > 0) {
      setCurrentStepIndex(startIndex);
      setCurrentSet(1);
      setIsResting(false);
      setIsPaused(false);
      setIsCompleted(false);
      setSecondsRemaining(steps[startIndex]?.durationSeconds || 45);
      setIsSessionActive(true);
    }
  };

  const handlePrevExercise = () => {
    triggerHaptic('selection');
    setIsResting(false);
    setCurrentSet(1);
    if (currentStepIndex > 0) {
      const prevIdx = currentStepIndex - 1;
      setCurrentStepIndex(prevIdx);
      setSecondsRemaining(steps[prevIdx]?.durationSeconds || 45);
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const targetSec = isResting
    ? currentStep.restSeconds || 45
    : currentStep.durationSeconds || 45;
  const stepProgress = targetSec > 0 ? (targetSec - secondsRemaining) / targetSec : 1;

  // Celebratory Completion Screen
  if (isCompleted) {
    return (
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 24) }]}>
        <View style={styles.celebrationCard}>
          <View style={styles.awardBadge}>
            <Award size={54} color={Colors.streakCrown} />
          </View>
          <Text style={styles.celebrationTitle}>Workout Accomplished!</Text>
          <Text style={styles.celebrationSubtitle}>
            You finished all {steps.length} exercises in {activeWorkout.title}.
          </Text>

          <GlassCard accentColor="#FFFFFF" borderRadius={20} style={styles.summaryStatsGlass}>
            <View style={styles.summaryStatsInner}>
              <View style={styles.summaryStatItem}>
                <Text style={styles.statNumber}>{activeWorkout.durationMinutes}m</Text>
                <Text style={styles.statLabel}>Duration</Text>
              </View>
              <View style={styles.summaryStatDivider} />
              <View style={styles.summaryStatItem}>
                <Text style={styles.statNumber}>{activeWorkout.estimatedCalories || 180}</Text>
                <Text style={styles.statLabel}>Active kcal</Text>
              </View>
              <View style={styles.summaryStatDivider} />
              <View style={styles.summaryStatItem}>
                <Text style={styles.statNumber}>{steps.length}</Text>
                <Text style={styles.statLabel}>Exercises</Text>
              </View>
            </View>
          </GlassCard>

          <PrimaryButton
            title="Done"
            variant="forest"
            titleColor={THEME_GREEN}
            size="lg"
            onPress={handleDismiss}
            style={styles.doneBtn}
          />
        </View>
      </View>
    );
  }

  // Active Step-by-Step Guided Player
  if (isSessionActive) {
    const activeAnimKey = resolveExerciseAnimationKey(currentStep.title, currentStep.sourceId);
    const canSwapCurrent = Boolean(
      activeWorkout.workoutActivityId &&
        currentStepIndex >= showcaseOffset &&
        !currentStep.sourceId?.startsWith('3d_')
    );
    const setFillRatio = Math.max(
      0.12,
      Math.min(1, (currentSet - (isResting ? 0 : 0.35)) / Math.max(1, totalSets))
    );
    const ringPercentage = isRepBased
      ? Math.max(0.08, currentSet / Math.max(1, totalSets))
      : targetSec > 0
      ? Math.max(0.05, secondsRemaining / targetSec)
      : 1;
    const activePrimaryMuscles = currentStep.targetMuscle
      ? [currentStep.targetMuscle]
      : activeWorkout.tags || [];
    const activeSecondaryMuscles = currentStep.secondaryMuscles || [];
    const stepList = currentStep.stepsEn || [];

    return (
      <View
        style={[
          styles.root,
          { paddingTop: Math.max(insets.top, 14), paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        {/* Top Frosted Glass Header Row */}
        <View style={styles.playerHeaderRow}>
          <GlassCard
            accentColor="#FFFFFF"
            borderRadius={22}
            onPress={() => {
              setShowMuscleModal(false);
              setIsSessionActive(false);
            }}
            style={styles.playerCircleGlass}
            contentStyle={styles.playerCircleGlassContent}
          >
            <ChevronLeft size={20} color="#FFFDF9" />
          </GlassCard>

          <View style={{ flex: 1, minWidth: 0 }}>
            <GlassCard
              accentColor="#FFFFFF"
              borderRadius={22}
              style={styles.playerTitleGlass}
              contentStyle={styles.playerTitleGlassContent}
            >
              <Text style={styles.playerTitleText} numberOfLines={1}>
                {cleanExerciseTitle(currentStep.title)}
              </Text>
              <View style={styles.playerProgressTrack}>
                <View
                  style={[
                    styles.playerProgressFill,
                    { width: `${Math.round(setFillRatio * 100)}%` },
                  ]}
                />
              </View>
            </GlassCard>
          </View>

          <GlassCard
            accentColor="#FFFFFF"
            borderRadius={22}
            style={styles.playerCounterGlass}
            contentStyle={styles.playerCounterGlassContent}
          >
            <Text style={styles.playerCounterText}>
              <Text style={styles.playerCounterCurrent}>{currentStepIndex + 1}</Text>
              <Text style={styles.playerCounterTotal}> / {steps.length}</Text>
            </Text>
          </GlassCard>
        </View>

        {/* Up-Top 3D White Muscle Figure (turns red on targeted muscles, no muscle-name text) */}
        <GlassCard
          accentColor="#FFFFFF"
          borderRadius={20}
          onPress={() => setShowMuscleModal(true)}
          style={styles.anatomyTopGlass}
          contentStyle={styles.anatomyTopContent}
        >
          <View style={styles.anatomyFigureWrap}>
            <MuscleAnatomy3D
              primaryMuscles={activePrimaryMuscles}
              secondaryMuscles={activeSecondaryMuscles}
              height={94}
              mode="dual"
            />
          </View>
          <View style={styles.anatomyChevronCorner}>
            <ChevronRight size={16} color={Colors.textSecondary} />
          </View>
        </GlassCard>

        {/* Glassy Live 3D Anatomical Exercise Stage OR Rest Timer Ring */}
        <GlassCard
          accentColor="#FFFFFF"
          borderRadius={22}
          style={styles.playerMediaGlass}
          contentStyle={styles.playerMediaGlassContent}
        >
          {!isResting ? (
            <View style={styles.playerStageInner}>
              <MuscleAnatomy3DStage
                exerciseKey={activeAnimKey}
                primaryMuscles={activePrimaryMuscles}
                secondaryMuscles={activeSecondaryMuscles}
                isPlaying={!isPaused}
              />

              {canSwapCurrent ? (
                <View style={styles.playerSwapCornerWrap}>
                  <GlassButton
                    size="xs"
                    height={36}
                    borderRadius={18}
                    titleColor="#FFFFFF"
                    onPress={() => handleSwapExerciseAtIndex(currentStepIndex)}
                    disabled={swappingIndex !== null}
                    loading={swappingIndex === currentStepIndex}
                    icon={<RefreshCw size={14} color="#FFFDF9" />}
                    containerStyle={{ paddingHorizontal: 0, width: 36 }}
                  />
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.playerRestCenter}>
              <ProgressRing
                size={190}
                strokeWidth={10}
                percentage={stepProgress}
                color={THEME_GREEN}
                bgColor="#252C27"
              >
                <View style={styles.timerInner}>
                  <Text style={styles.timerText}>{formatTimer(secondsRemaining)}</Text>
                  <Text style={styles.timerSublabel}>
                    {isResting
                      ? currentSet < totalSets
                        ? `Next: Set ${currentSet + 1}`
                        : currentStepIndex < steps.length - 1
                        ? 'Next Exercise'
                        : 'Final Rest'
                      : cleanExerciseTitle(currentStep.title)}
                  </Text>
                </View>
              </ProgressRing>

              {isResting && (
                <View style={styles.playerUpNextGlassInner}>
                  <Text style={styles.playerUpNextLabel}>
                    {currentSet < totalSets ? `UP NEXT • SET ${currentSet + 1} OF ${totalSets}` : 'UP NEXT'}
                  </Text>
                  <Text style={styles.playerUpNextTitleDark} numberOfLines={2}>
                    {currentSet < totalSets
                      ? cleanExerciseTitle(currentStep.title)
                      : currentStepIndex < steps.length - 1
                      ? cleanExerciseTitle(steps[currentStepIndex + 1]?.title)
                      : 'Workout Complete!'}
                  </Text>
                </View>
              )}
            </View>
          )}
        </GlassCard>

        {/* Bottom Glass Capsule Control Dock */}
        <GlassCard
          accentColor="#FFFFFF"
          borderRadius={40}
          style={styles.dockGlassCard}
          contentStyle={styles.dockGlassContent}
        >
          <ProgressRing
            size={52}
            strokeWidth={4.5}
            percentage={ringPercentage}
            color={THEME_GREEN}
            bgColor="#2E3630"
          >
            <Text style={styles.dockRingValue}>
              {isRepBased && !isResting ? currentStep.reps : secondsRemaining}
            </Text>
          </ProgressRing>

          <View style={styles.dockDivider} />

          <Pressable
            style={styles.dockMidBtn}
            onPress={currentStepIndex > 0 ? handlePrevExercise : () => setShowMuscleModal(true)}
            hitSlop={8}
          >
            {currentStepIndex > 0 ? (
              <SkipBack size={18} color="#B8BFB9" />
            ) : (
              <Hourglass size={18} color="#B8BFB9" />
            )}
          </Pressable>

          <View style={{ flex: 1, minWidth: 0, paddingRight: 6 }}>
            <Text style={styles.dockMetaTop} numberOfLines={1}>
              {isResting
                ? `Rest • ${formatTimer(secondsRemaining)}`
                : isRepBased
                ? `Set ${currentSet} of ${totalSets} • ${currentStep.reps} reps`
                : `Set ${currentSet} of ${totalSets} • ${formatTimer(secondsRemaining)}`}
            </Text>
            <Text style={styles.dockTitleBottom} numberOfLines={1}>
              {cleanExerciseTitle(currentStep.title)}
            </Text>
          </View>

          <GlassButton
            titleColor={THEME_GREEN}
            height={52}
            borderRadius={26}
            onPress={() => {
              if ((isResting || !isRepBased) && isPaused) {
                setIsPaused(false);
              } else {
                handleCompleteSetOrAdvance();
              }
            }}
            icon={
              (isResting || !isRepBased) && isPaused ? (
                <Play size={20} color="#FFFFFF" fill="#FFFFFF" />
              ) : (
                <Check size={22} color="#FFFFFF" strokeWidth={3} />
              )
            }
            containerStyle={{ width: 52, paddingHorizontal: 0 }}
          />
        </GlassCard>

        {/* Bottom Centered Glass Pause / Next Pill */}
        <View style={styles.pausePillRow}>
          {isResting || !isRepBased ? (
            <GlassCard
              accentColor={isPaused ? THEME_GREEN : '#FFFFFF'}
              borderRadius={22}
              onPress={() => setIsPaused(!isPaused)}
              contentStyle={styles.pauseGlassContent}
            >
              {isPaused ? (
                <>
                  <Play size={14} color={THEME_GREEN} fill={THEME_GREEN} />
                  <Text style={[styles.pauseGlassText, { color: THEME_GREEN }]}>Resume</Text>
                </>
              ) : (
                <>
                  <Pause size={14} color="#FFFDF9" fill="#FFFDF9" />
                  <Text style={styles.pauseGlassText}>Pause</Text>
                </>
              )}
            </GlassCard>
          ) : (
            <GlassCard
              accentColor="#FFFFFF"
              borderRadius={22}
              onPress={advanceExercise}
              contentStyle={styles.pauseGlassContent}
            >
              <SkipForward size={14} color="#FFFDF9" />
              <Text style={styles.pauseGlassText}>
                {currentStepIndex === steps.length - 1 ? 'Finish' : 'Next Exercise'}
              </Text>
            </GlassCard>
          )}
        </View>

        {/* Form Instructions & Swap Bottom Sheet Modal */}
        <Modal
          visible={showMuscleModal}
          transparent
          animationType="slide"
          onRequestClose={() => setShowMuscleModal(false)}
        >
          <Pressable
            style={styles.sheetBackdrop}
            onPress={() => setShowMuscleModal(false)}
          >
            <Pressable style={styles.sheetCard} onPress={() => {}}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeader}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.sheetEyebrow}>FORM & ADAPTATION</Text>
                  <Text style={styles.sheetTitle}>{cleanExerciseTitle(currentStep.title)}</Text>
                </View>
                <GlassCard
                  accentColor="#FFFFFF"
                  borderRadius={18}
                  onPress={() => setShowMuscleModal(false)}
                  contentStyle={styles.sheetCloseGlass}
                >
                  <X size={16} color="#F4F2EC" />
                </GlassCard>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 390 }}>
                <GlassCard
                  accentColor="#FFFFFF"
                  borderRadius={18}
                  style={{ marginBottom: 14 }}
                  contentStyle={{ paddingVertical: 10 }}
                >
                  <MuscleAnatomy3D
                    primaryMuscles={activePrimaryMuscles}
                    secondaryMuscles={activeSecondaryMuscles}
                    height={118}
                    mode="dual"
                  />
                </GlassCard>

                {currentStep.equipment ? (
                  <View style={styles.sheetMetaChips}>
                    <View style={styles.sheetNeutralChip}>
                      <Text style={styles.sheetNeutralChipText}>{currentStep.equipment}</Text>
                    </View>
                  </View>
                ) : null}

                {stepList.length > 0 ? (
                  <View style={styles.stepBulletsContainer}>
                    {stepList.map((line, i) => (
                      <View key={i} style={styles.stepBulletRow}>
                        <View style={styles.stepNumBadge}>
                          <Text style={styles.stepNumText}>{i + 1}</Text>
                        </View>
                        <Text style={styles.stepBulletText}>{line}</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.stepInstructions}>{currentStep.instructions}</Text>
                )}

                {Boolean(currentStep.postureTip) && (
                  <View style={styles.postureTipContainer}>
                    <Text style={styles.postureTipLabel}>Coach Safety & Adaptation:</Text>
                    <Text style={styles.postureTipText}>{currentStep.postureTip}</Text>
                  </View>
                )}
              </ScrollView>

              {activeWorkout.workoutActivityId &&
              currentStepIndex >= showcaseOffset &&
              !currentStep.sourceId?.startsWith('3d_') ? (
                <GlassButton
                  title="Swap This Exercise"
                  titleColor={THEME_GREEN}
                  size="md"
                  loading={swappingIndex === currentStepIndex}
                  disabled={swappingIndex !== null}
                  icon={<RefreshCw size={15} color={THEME_GREEN} />}
                  onPress={async () => {
                    await handleSwapExerciseAtIndex(currentStepIndex);
                    setShowMuscleModal(false);
                  }}
                  style={{ marginTop: 14 }}
                />
              ) : null}
            </Pressable>
          </Pressable>
        </Modal>
      </View>
    );
  }

  // Overview Screen (3D White Muscle Figure up top + Glassy Exercise Cards)
  const firstName = userProfile?.name?.trim() ? userProfile.name.trim().split(' ')[0] : 'You';
  const overviewPrimaryMuscles = steps
    .map((s) => s.targetMuscle)
    .filter((m): m is string => Boolean(m));
  const overviewSecondaryMuscles = steps.flatMap((s) => s.secondaryMuscles || []);

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 14), paddingBottom: Math.max(insets.bottom, 16) }]}>
      <View style={styles.videoHeaderRow}>
        <View style={{ flex: 1, minWidth: 0, paddingRight: 12 }}>
          <View style={styles.personalizedEyebrowRow}>
            <GlassCard
              accentColor={THEME_GREEN}
              borderRadius={10}
              contentStyle={styles.eyebrowGlassContent}
            >
              <Text style={styles.personalizedBadgeText}>BUILT FOR {firstName.toUpperCase()}</Text>
            </GlassCard>
            <GlassCard
              accentColor="#FFFFFF"
              borderRadius={10}
              contentStyle={styles.eyebrowGlassContent}
            >
              <Text style={styles.locationBadgeText}>{activeWorkout.timeSlot}</Text>
            </GlassCard>
          </View>
          <Text style={styles.screenMainTitle} numberOfLines={2}>{activeWorkout.title}</Text>
        </View>

        <GlassCard
          accentColor="#FFFFFF"
          borderRadius={20}
          onPress={handleDismiss}
          contentStyle={styles.overviewCloseGlass}
        >
          <X size={18} color={Colors.textPrimary} />
        </GlassCard>
      </View>

      {isLibraryWorkout ? (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
          {/* Up-Top 3D White Muscle Figure (targeted muscles glow red) */}
          <GlassCard
            accentColor="#FFFFFF"
            borderRadius={22}
            style={{ marginBottom: 12 }}
            contentStyle={styles.overviewAnatomyContent}
          >
            <MuscleAnatomy3D
              primaryMuscles={overviewPrimaryMuscles}
              secondaryMuscles={overviewSecondaryMuscles}
              height={146}
              mode="dual"
            />
          </GlassCard>

          {/* Frosted Glass 3-Metric Pill Strip */}
          <GlassCard
            accentColor="#FFFFFF"
            borderRadius={18}
            style={{ marginBottom: 14 }}
            contentStyle={styles.overviewStatsStripGlass}
          >
            <View style={styles.overviewStatBox}>
              <Text style={styles.overviewStatVal}>{steps.length}</Text>
              <Text style={styles.overviewStatLbl}>Exercises</Text>
            </View>
            <View style={styles.overviewStatDivider} />
            <View style={styles.overviewStatBox}>
              <Text style={styles.overviewStatVal}>{activeWorkout.durationMinutes} min</Text>
              <Text style={styles.overviewStatLbl}>Duration</Text>
            </View>
            <View style={styles.overviewStatDivider} />
            <View style={styles.overviewStatBox}>
              <Text style={styles.overviewStatVal}>~{activeWorkout.estimatedCalories || 180}</Text>
              <Text style={styles.overviewStatLbl}>kcal Burn</Text>
            </View>
          </GlassCard>

          {/* Frosted Glass Exercise List (no muscle-name text or exercise GIFs) */}
          <Text style={styles.sectionLabel}>ROUTINE ({steps.length})</Text>
          <View style={styles.overviewList}>
            {steps.map((step, idx) => {
              const canSwapRow = Boolean(
                activeWorkout.workoutActivityId &&
                  idx >= showcaseOffset &&
                  !step.sourceId?.startsWith('3d_')
              );
              return (
                <GlassCard
                  key={`${step.sourceId || idx}-${idx}`}
                  accentColor="#FFFFFF"
                  borderRadius={18}
                  onPress={() => handleStartSession(idx)}
                  contentStyle={styles.overviewExerciseCardContent}
                >
                  <View style={styles.overviewThumbGlass}>
                    <ExpoImage
                      source={getCachedExerciseImageSource(
                        step.thumbUrl,
                        step.thumbPath,
                        step.sourceId,
                        step.title
                      )}
                      style={styles.overviewThumbImage}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  </View>

                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.overviewExTitle} numberOfLines={1}>
                      {idx + 1}. {cleanExerciseTitle(step.title)}
                    </Text>
                    <Text style={styles.overviewExSub} numberOfLines={1}>
                      {step.sets || 3} sets × {step.reps ? `${step.reps} reps` : `${step.durationSeconds}s`}
                    </Text>
                  </View>

                  <View style={styles.overviewActionRow}>
                    {canSwapRow ? (
                      <GlassCard
                        accentColor="#FFFFFF"
                        borderRadius={17}
                        onPress={() => handleSwapExerciseAtIndex(idx)}
                        disabled={swappingIndex !== null}
                        style={styles.overviewIconBtnWrap}
                        contentStyle={styles.overviewIconBtnGlass}
                      >
                        {swappingIndex === idx ? (
                          <ActivityIndicator size="small" color={THEME_GREEN} />
                        ) : (
                          <RefreshCw size={13} color={Colors.textSecondary} />
                        )}
                      </GlassCard>
                    ) : null}
                    <GlassCard
                      accentColor={THEME_GREEN}
                      borderRadius={17}
                      style={styles.overviewIconBtnWrap}
                      contentStyle={styles.overviewIconBtnGlass}
                    >
                      <Play size={13} color={THEME_GREEN} fill={THEME_GREEN} />
                    </GlassCard>
                  </View>
                </GlassCard>
              );
            })}
          </View>

          <PrimaryButton
            title="Start Guided Workout"
            variant="forest"
            titleColor={THEME_GREEN}
            size="lg"
            onPress={() => handleStartSession(0)}
            style={{ marginTop: 18 }}
          />
        </ScrollView>
      ) : (
        <>
          <View style={styles.trainerCardContainer}>
            <Image
              source={require('../../../assets/images/trainer_inner.jpg')}
              style={styles.trainerHeroImage}
              resizeMode="cover"
            />
            <View style={styles.startTrainingWrapper}>
              <PrimaryButton
                title="Start training"
                variant="coral"
                size="md"
                onPress={() => handleStartSession(0)}
                style={styles.startTrainingBtn}
                textStyle={styles.startTrainingBtnText}
              />
            </View>
          </View>

          <View style={styles.bottomMetaContainer}>
            <View style={styles.metaRow}>
              <View style={styles.metaItem}>
                <Calendar size={14} color={Colors.textMuted} />
                <Text style={styles.metaText}>{activeWorkout.timeSlot}</Text>
              </View>
              <View style={styles.metaItem}>
                <BarChart2 size={14} color={Colors.textMuted} />
                <Text style={styles.metaText}>{activeWorkout.intensity}</Text>
              </View>
            </View>

            <View style={styles.tagsContainer}>
              {(activeWorkout.tags || []).map((tag, idx) => (
                <View key={idx} style={styles.tagPill}>
                  <Text style={styles.tagPillText}>{tag}</Text>
                </View>
              ))}
            </View>
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
    paddingHorizontal: 20,
  },
  videoHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  screenMainTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.xl,
    fontFamily: Typography.fontFamilies.serif,
  },
  screenSubtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 2,
  },
  trainerCardContainer: {
    width: '100%',
    height: 380,
    borderRadius: Spacing.borderRadius.xl,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#2A4D3B',
    borderWidth: 1,
    borderColor: '#365D48',
  },
  trainerHeroImage: {
    width: '100%',
    height: '100%',
  },
  startTrainingWrapper: {
    position: 'absolute',
    bottom: 18,
    left: 24,
    right: 24,
    alignItems: 'center',
    zIndex: 10,
  },
  startTrainingBtn: {
    width: '100%',
  },
  startTrainingBtnText: {
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  bottomMetaContainer: {
    marginTop: 18,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 12,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tagPill: {
    backgroundColor: '#1E2320',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Spacing.borderRadius.round,
    borderWidth: 1,
    borderColor: '#2A302B',
  },
  tagPillText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  overviewSafetyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(122, 230, 158, 0.08)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.22)',
    marginBottom: 16,
  },
  overviewSafetyText: {
    flex: 1,
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs + 1,
    lineHeight: 17,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  personalizedEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  personalizedBadge: {
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  personalizedBadgeText: {
    color: '#7AE69E',
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.7,
  },
  locationBadge: {
    backgroundColor: '#1E2320',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2A302B',
  },
  locationBadgeText: {
    color: Colors.textSecondary,
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  overviewStatsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1A201C',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#263029',
    marginBottom: 12,
  },
  overviewStatBox: {
    flex: 1,
    alignItems: 'center',
  },
  overviewStatVal: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.md,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  overviewStatLbl: {
    color: Colors.textMuted,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 2,
  },
  overviewStatDivider: {
    width: 1,
    height: 26,
    backgroundColor: '#29332C',
  },
  sectionLabel: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 1,
    marginBottom: 10,
  },
  overviewList: {
    gap: 10,
  },
  overviewExerciseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#191E1B',
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: '#262E28',
  },
  overviewThumbGlass: {
    width: 54,
    height: 54,
    borderRadius: 13,
    backgroundColor: '#111714',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  overviewThumbImage: {
    width: '100%',
    height: '100%',
  },
  overviewExTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'capitalize',
  },
  overviewExSub: {
    color: THEME_GREEN,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    marginTop: 2,
  },
  overviewExMeta: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 2,
    textTransform: 'capitalize',
  },
  overviewActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  overviewSwapBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#222824',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2E3631',
  },
  overviewPlayIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME_GREEN_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrowGlassContent: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  overviewCloseGlass: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overviewAnatomyContent: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overviewStatsStripGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 10,
  },
  overviewExerciseCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
  },
  overviewIconBtnWrap: {
    width: 34,
    height: 34,
  },
  overviewIconBtnGlass: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryStatsGlass: {
    width: '100%',
    marginBottom: 32,
  },
  summaryStatsInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 18,
    paddingHorizontal: 16,
  },
  playerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  playerCircleGlass: {
    width: 44,
    height: 44,
  },
  playerCircleGlassContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playerTitleGlass: {
    height: 44,
  },
  playerTitleGlassContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    position: 'relative',
  },
  playerTitleText: {
    color: '#FFFDF9',
    fontSize: 15,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'capitalize',
  },
  playerProgressTrack: {
    position: 'absolute',
    bottom: 0,
    left: 22,
    right: 22,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  playerProgressFill: {
    height: '100%',
    backgroundColor: THEME_GREEN,
    borderRadius: 2,
  },
  playerCounterGlass: {
    height: 44,
    minWidth: 58,
  },
  playerCounterGlassContent: {
    flex: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playerCounterText: {
    fontSize: 14,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  playerCounterCurrent: {
    color: THEME_GREEN,
  },
  playerCounterTotal: {
    color: '#FFFDF9',
  },
  anatomyTopGlass: {
    marginBottom: 10,
  },
  anatomyTopContent: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  anatomyFigureWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  anatomyChevronCorner: {
    position: 'absolute',
    right: 12,
    top: '50%',
    marginTop: -8,
  },
  playerMediaGlass: {
    flex: 1,
    minHeight: 300,
    marginBottom: 12,
  },
  playerMediaGlassContent: {
    flex: 1,
    padding: 8,
  },
  playerStageInner: {
    flex: 1,
    width: '100%',
    borderRadius: 16,
    backgroundColor: 'rgba(12, 16, 14, 0.45)',
    overflow: 'hidden',
    position: 'relative',
  },
  playerSwapCornerWrap: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  playerRestCenter: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  playerUpNextGlassInner: {
    marginTop: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    width: '100%',
  },
  playerUpNextLabel: {
    color: THEME_GREEN,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.9,
    marginBottom: 4,
  },
  playerUpNextTitleDark: {
    color: '#FFFDF9',
    fontSize: 16,
    fontFamily: Typography.fontFamilies.sansBold,
    textAlign: 'center',
    textTransform: 'capitalize',
  },
  dockGlassCard: {
    marginBottom: 2,
  },
  dockGlassContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  dockRingValue: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  dockDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  dockMidBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockMetaTop: {
    color: THEME_GREEN,
    fontSize: 13,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  dockTitleBottom: {
    color: '#FFFDF9',
    fontSize: 16,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'capitalize',
    marginTop: 2,
  },
  pausePillRow: {
    alignItems: 'center',
    marginTop: 12,
  },
  pauseGlassContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 22,
    paddingVertical: 10,
  },
  pauseGlassText: {
    color: '#FFFDF9',
    fontSize: 14,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#161A17',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#374039',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetEyebrow: {
    color: THEME_GREEN,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 1,
    marginBottom: 3,
  },
  sheetTitle: {
    color: Colors.textPrimary,
    fontSize: 19,
    fontFamily: Typography.fontFamilies.serif,
    textTransform: 'capitalize',
  },
  sheetCloseGlass: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetMetaChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  sheetNeutralChip: {
    backgroundColor: '#232925',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  sheetNeutralChipText: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansMedium,
    textTransform: 'capitalize',
  },
  sessionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  closeCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1E2320',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionStepCounter: {
    color: Colors.coralCTA,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'uppercase',
    letterSpacing: Typography.letterSpacing.wider,
  },
  setProgressSubtext: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 2,
  },
  activeMediaStage: {
    flex: 1,
    justifyContent: 'center',
    marginBottom: 10,
  },
  timerCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 14,
  },
  timerInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerText: {
    color: Colors.textPrimary,
    fontSize: 42,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: -1,
  },
  timerSublabel: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 4,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  stepDetailsCard: {
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.lg,
    padding: 18,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: '#262D28',
  },
  stepTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.lg,
    fontFamily: Typography.fontFamilies.serif,
    marginBottom: 8,
    textTransform: 'capitalize',
  },
  prescriptionBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  rxPill: {
    backgroundColor: 'rgba(249, 107, 79, 0.16)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  rxPillText: {
    color: Colors.coralCTA,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  rxPillSecondary: {
    backgroundColor: '#262E29',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  rxPillSecondaryText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  stepBulletsContainer: {
    gap: 8,
  },
  stepBulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  stepNumBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#28332B',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNumText: {
    color: Colors.lightSage,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  stepBulletText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs + 1,
    lineHeight: 19,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  stepInstructions: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.sm,
    lineHeight: 20,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  postureTipContainer: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#28302A',
  },
  postureTipLabel: {
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
    marginBottom: 2,
  },
  postureTipText: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 17,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 10,
  },
  controlCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#1E2320',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2A302B',
  },
  nextStepBtn: {
    flex: 1,
  },
  celebrationCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  awardBadge: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: 'rgba(234, 214, 111, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  celebrationTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes['3xl'],
    fontFamily: Typography.fontFamilies.serif,
    textAlign: 'center',
    marginBottom: 10,
  },
  celebrationSubtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 30,
  },
  summaryStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.lg,
    paddingVertical: 18,
    paddingHorizontal: 16,
    width: '100%',
    marginBottom: 32,
    borderWidth: 1,
    borderColor: '#262D28',
  },
  summaryStatItem: {
    alignItems: 'center',
  },
  summaryStatDivider: {
    width: 1,
    height: 32,
    backgroundColor: '#2A302B',
  },
  statNumber: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.lg,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  statLabel: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 2,
  },
  doneBtn: {
    width: '100%',
  },
});

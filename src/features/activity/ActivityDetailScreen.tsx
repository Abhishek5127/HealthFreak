import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  Pressable,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import {
  X,
  Calendar,
  BarChart2,
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Award,
  Dumbbell,
  ChevronLeft,
  ChevronRight,
  Check,
} from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { PrimaryButton } from '../../components/common/PrimaryButton';
import { ProgressRing } from '../../components/illustrations/ProgressRing';
import { mockFeaturedWorkout } from '../../mock-data/healthData';
import { ActivitySession, ActivitySessionStep } from '../../types';
import {
  fetchOpenedExerciseMedia,
  getCachedExerciseImageSource,
} from '../../services/exerciseMediaService';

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
    setActiveModal,
    toggleActivityCompletion,
    completeActiveWorkout,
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

  const activeWorkout = featuredWorkout || fallbackWorkout;
  const steps = useMemo<ActivitySessionStep[]>(
    () => activeWorkout.steps || [],
    [activeWorkout.steps]
  );
  const isLibraryWorkout = steps.some((s) => Boolean(s.sourceId));

  // Player state
  const [isSessionActive, setIsSessionActive] = useState<boolean>(false);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [currentSet, setCurrentSet] = useState<number>(1);
  const [isResting, setIsResting] = useState<boolean>(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(steps[0]?.durationSeconds || 45);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);

  // On-demand signed GIF URL cache keyed by sourceId (loads GIF ONLY when exercise is opened!)
  const [gifCache, setGifCache] = useState<Record<string, { gifUrl: string | null; attribution?: string; failed?: boolean }>>({});

  const currentStep: ActivitySessionStep = steps[currentStepIndex] || steps[0] || {
    title: 'Warmup & Centering',
    durationSeconds: 180,
    instructions: 'Take deep breaths and prepare for movement.',
  };
  const totalSets = currentStep.sets || 1;
  const isRepBased = Boolean(currentStep.reps && currentStep.reps > 0);
  const loadingGif = Boolean(isSessionActive && currentStep?.sourceId && !gifCache[currentStep.sourceId]);

  // Load animated GIF on demand whenever active exercise opens
  useEffect(() => {
    if (!isSessionActive || !currentStep?.sourceId) return;
    const sid = currentStep.sourceId;
    if (gifCache[sid]) return;

    let cancelled = false;
    fetchOpenedExerciseMedia(sid)
      .then((media) => {
        if (!cancelled) {
          setGifCache((prev) => ({
            ...prev,
            [sid]: { gifUrl: media.gifUrl, attribution: media.attribution },
          }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGifCache((prev) => ({
            ...prev,
            [sid]: { gifUrl: null, failed: true },
          }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isSessionActive, currentStep?.sourceId, gifCache]);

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

  const canGoPrev = isResting || currentSet > 1 || currentStepIndex > 0;

  const handlePrevExercise = () => {
    if (!canGoPrev) return;
    triggerHaptic('selection');
    if (isResting) {
      setIsResting(false);
      setSecondsRemaining(currentStep.durationSeconds || 45);
      return;
    }
    if (currentSet > 1) {
      setCurrentSet((prev) => Math.max(1, prev - 1));
      setSecondsRemaining(currentStep.durationSeconds || 45);
      return;
    }
    if (currentStepIndex > 0) {
      const prevIdx = currentStepIndex - 1;
      setCurrentSet(1);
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

          <View style={styles.summaryStatsRow}>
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

          <PrimaryButton
            title="Done"
            variant="coral"
            size="lg"
            onPress={handleDismiss}
            style={styles.doneBtn}
          />
        </View>
      </View>
    );
  }

  // Active Step-by-Step Guided Player (Full-bleed stage + Floating #1E2320 Bottom Card)
  if (isSessionActive) {
    const activeGifEntry = currentStep.sourceId ? gifCache[currentStep.sourceId] : undefined;
    const upNextTitle =
      currentSet < totalSets
        ? cleanExerciseTitle(currentStep.title)
        : currentStepIndex < steps.length - 1
        ? cleanExerciseTitle(steps[currentStepIndex + 1]?.title)
        : 'Finish Workout';

    return (
      <View style={styles.playerRoot}>
        {/* Full-bleed Media Stage or Centered Dark Rest Stage */}
        {!isResting && currentStep.sourceId ? (
          <View style={styles.fullBleedMediaStage}>
            {loadingGif && !activeGifEntry?.gifUrl ? (
              <View style={styles.gifLoaderBoxFull}>
                <ActivityIndicator size="large" color={Colors.coralCTA} />
                <Text style={styles.gifLoaderText}>Loading exercise demonstration...</Text>
              </View>
            ) : activeGifEntry?.gifUrl && currentStep.gifPath ? (
              <ExpoImage
                source={getCachedExerciseImageSource(activeGifEntry.gifUrl, currentStep.gifPath)}
                style={styles.gifImageFull}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
            ) : currentStep.thumbUrl && currentStep.thumbPath ? (
              <ExpoImage
                source={getCachedExerciseImageSource(currentStep.thumbUrl, currentStep.thumbPath)}
                style={styles.gifImageFull}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
            ) : null}
          </View>
        ) : (
          <View style={styles.timerCenterFull}>
            <ProgressRing
              size={220}
              strokeWidth={10}
              percentage={stepProgress}
              color={isResting ? '#7AE69E' : Colors.coralCTA}
              bgColor="#232924"
            >
              <View style={styles.timerInner}>
                <Text style={styles.timerText}>{formatTimer(secondsRemaining)}</Text>
                <Text style={styles.timerSublabel}>
                  {isResting ? 'Rest & Recover' : cleanExerciseTitle(currentStep.title)}
                </Text>
              </View>
            </ProgressRing>
          </View>
        )}

        {/* Top Floating Header Overlay */}
        <View style={[styles.playerTopOverlay, { top: Math.max(insets.top, 14) }]}>
          <Pressable
            style={styles.playerTopIconBtn}
            onPress={() => setIsSessionActive(false)}
            hitSlop={10}
          >
            <ChevronLeft size={20} color="#F4F2EC" />
          </Pressable>

          <View style={styles.playerTopTitlePill}>
            <Text style={styles.playerTopTitleText} numberOfLines={1}>
              {isResting ? 'Rest & Recover' : cleanExerciseTitle(currentStep.title)}
            </Text>
          </View>

          <View style={styles.playerTopCountPill}>
            <Text style={styles.playerTopCountText}>
              {currentStepIndex + 1}/{steps.length}
            </Text>
          </View>
        </View>

        {/* Floating #1E2320 Bottom Card (Reference UI Style in App Theme) */}
        <View style={[styles.floatingPlayerDock, { bottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.floatingCard}>
            {/* Left Circular Progress Ring */}
            <ProgressRing
              size={50}
              strokeWidth={4.5}
              percentage={isResting || !isRepBased ? stepProgress : Math.round((currentSet / totalSets) * 100)}
              color={Colors.coralCTA}
              bgColor="#2C342E"
            >
              <Text style={styles.floatingRingText}>
                {isResting || !isRepBased ? secondsRemaining : currentStep.reps || currentSet}
              </Text>
            </ProgressRing>

            {/* Previous Button (Before Exercise Name) */}
            <Pressable
              style={[styles.floatingPrevCircle, !canGoPrev && { opacity: 0.35 }]}
              onPress={handlePrevExercise}
              disabled={!canGoPrev}
              hitSlop={8}
            >
              <SkipBack size={18} color="#FFFFFF" />
            </Pressable>

            {/* Center Info */}
            <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
              <Text style={styles.floatingEyebrow} numberOfLines={1}>
                {isResting
                  ? currentSet < totalSets
                    ? `Coming up next • Set ${currentSet + 1}/${totalSets}`
                    : 'Coming up next'
                  : `Set ${currentSet} of ${totalSets} • ${
                      isRepBased ? `${currentStep.reps} Reps` : formatTimer(secondsRemaining)
                    }`}
              </Text>
              <Text style={styles.floatingTitle} numberOfLines={1}>
                {isResting ? upNextTitle : cleanExerciseTitle(currentStep.title)}
              </Text>
            </View>

            {/* Right Primary Action Button (Coral Circle) */}
            <Pressable
              style={styles.floatingActionCircle}
              onPress={handleCompleteSetOrAdvance}
              hitSlop={8}
            >
              {isResting ? (
                <Play size={20} color="#FFFFFF" fill="#FFFFFF" />
              ) : currentSet < totalSets ? (
                <Check size={20} color="#FFFFFF" strokeWidth={2.8} />
              ) : (
                <SkipForward size={19} color="#FFFFFF" />
              )}
            </Pressable>
          </View>

          {/* Keep ONLY Pause / Resume when timer is active */}
          {(isResting || !isRepBased) && (
            <View style={styles.floatingSubControls}>
              <Pressable style={styles.subCtrlBtn} onPress={() => setIsPaused(!isPaused)}>
                {isPaused ? (
                  <Play size={15} color={Colors.lightSage} />
                ) : (
                  <Pause size={15} color={Colors.lightSage} />
                )}
                <Text style={styles.subCtrlText}>{isPaused ? 'Resume' : 'Pause'}</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    );
  }

  // Overview Screen (Workout Playlist style in #1E2320 dark theme — full height, pinned CTA)
  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 14) }]}>
      <View style={styles.playlistHeader}>
        <Pressable style={styles.playlistBackBtn} onPress={handleDismiss} hitSlop={12}>
          <ChevronLeft size={22} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.playlistMainTitle} numberOfLines={2}>
          {activeWorkout.title}
        </Text>
        <Text style={styles.playlistSubtitle}>
          {steps.length} exercises • {activeWorkout.durationMinutes} min • ~{activeWorkout.estimatedCalories || 180} kcal
        </Text>
      </View>

      {isLibraryWorkout ? (
        <View style={{ flex: 1 }}>
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.playlistScrollContent}
          >
            {steps.map((step, idx) => (
              <Pressable
                key={`${step.sourceId || idx}`}
                style={styles.playlistCard}
                onPress={() => handleStartSession(idx)}
              >
                {step.thumbUrl && step.thumbPath ? (
                  <View style={styles.playlistThumbWrap}>
                    <ExpoImage
                      source={getCachedExerciseImageSource(step.thumbUrl, step.thumbPath)}
                      style={styles.playlistThumb}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                    />
                  </View>
                ) : (
                  <View style={[styles.playlistThumbWrap, styles.overviewThumbPlaceholder]}>
                    <Dumbbell size={22} color={Colors.lightSage} />
                  </View>
                )}

                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.playlistPartLabel}>Exercise {idx + 1}</Text>
                  <Text style={styles.playlistExTitle} numberOfLines={2}>
                    {cleanExerciseTitle(step.title)}
                  </Text>
                  <Text style={styles.playlistExMeta} numberOfLines={1}>
                    {step.sets || 3} sets × {step.reps ? `${step.reps} reps` : `${step.durationSeconds}s`} • {step.targetMuscle}
                  </Text>
                </View>

                <ChevronRight size={18} color={Colors.textMuted} />
              </Pressable>
            ))}
          </ScrollView>

          <View style={[styles.playlistBottomBar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <PrimaryButton
              title="Start Guided Workout"
              variant="coral"
              size="lg"
              onPress={() => handleStartSession(0)}
            />
          </View>
        </View>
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
  overviewThumb: {
    width: 60,
    height: 60,
    borderRadius: 12,
    backgroundColor: '#242B26',
  },
  overviewThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  overviewExTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'capitalize',
  },
  overviewExSub: {
    color: Colors.coralCTA,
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
  overviewPlayIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(249, 107, 79, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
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
  // Full-bleed Player & Floating #1E2320 Dock Styles
  playerRoot: {
    flex: 1,
    backgroundColor: '#111311',
  },
  fullBleedMediaStage: {
    flex: 1,
    backgroundColor: '#ECEFE9',
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 120,
  },
  gifImageFull: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.2 }],
  },
  gifLoaderBoxFull: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111311',
    gap: 8,
  },
  playerTopOverlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    zIndex: 10,
  },
  playerTopIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(30, 35, 32, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2E3831',
  },
  playerTopTitlePill: {
    flex: 1,
    backgroundColor: 'rgba(30, 35, 32, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#2E3831',
    alignItems: 'center',
  },
  playerTopTitleText: {
    color: '#F4F2EC',
    fontSize: 13.5,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'capitalize',
  },
  playerTopCountPill: {
    backgroundColor: 'rgba(30, 35, 32, 0.85)',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2E3831',
  },
  playerTopCountText: {
    color: '#7AE69E',
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  floatingPlayerDock: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 10,
  },
  floatingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E2320',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: '#2F3A32',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 6,
  },
  floatingRingText: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  floatingEyebrow: {
    color: Colors.coralCTA,
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    marginBottom: 2,
  },
  floatingTitle: {
    color: Colors.textPrimary,
    fontSize: 17,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'capitalize',
  },
  floatingPrevCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#2A332D',
    borderWidth: 1,
    borderColor: '#3A463E',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
    marginRight: 10,
  },
  floatingActionCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.coralCTA,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingSubControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 10,
  },
  subCtrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(30, 35, 32, 0.9)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2B352E',
  },
  subCtrlText: {
    color: Colors.lightSage,
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },

  // Workout Playlist Overview Styles (#1E2320 theme)
  playlistHeader: {
    marginBottom: 14,
  },
  playlistBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#1E2320',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2B352E',
    marginBottom: 14,
  },
  playlistMainTitle: {
    color: Colors.textPrimary,
    fontSize: 28,
    fontFamily: Typography.fontFamilies.serif,
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  playlistSubtitle: {
    color: Colors.textSecondary,
    fontSize: 13.5,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  playlistScrollContent: {
    gap: 12,
    paddingBottom: 14,
    flexGrow: 1,
    justifyContent: 'space-between',
  },
  playlistCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#1E2320',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#2A342D',
  },
  playlistThumbWrap: {
    width: 78,
    height: 78,
    borderRadius: 14,
    backgroundColor: '#ECEFE9',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistThumb: {
    width: '100%',
    height: '100%',
  },
  playlistPartLabel: {
    color: Colors.coralCTA,
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansBold,
    marginBottom: 3,
  },
  playlistExTitle: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'capitalize',
    marginBottom: 4,
  },
  playlistExMeta: {
    color: Colors.textSecondary,
    fontSize: 12.5,
    fontFamily: Typography.fontFamilies.sansMedium,
    textTransform: 'capitalize',
  },
  playlistBottomBar: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#202622',
    backgroundColor: Colors.background,
  },
  timerCenterFull: {
    flex: 1,
    backgroundColor: '#111311',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 120,
  },
  gifLoaderText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  gifMetaBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#181E1A',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  gifTargetPill: {
    color: Colors.lightSage,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    textTransform: 'capitalize',
  },
  gifAttributionText: {
    color: Colors.textMuted,
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansRegular,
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

import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  BackHandler,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  PhoneOff,
  Lock,
  Minimize2,
} from 'lucide-react-native';
import * as Speech from 'expo-speech';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { Image } from 'expo-image';
import { Typography } from '../../theme/typography';
import { voiceClient, VoiceSessionState } from '../../services/voiceClient';
import { livekitVoiceClient, LiveKitCallState } from '../../services/livekitVoiceClient';
import {
  ScheduledAICall,
  AICallService,
  LiveKitTokenData,
  OnboardingProgress,
} from '../../services/aiCallService';
import { useApp } from '../../state/AppContext';
import { MealClarificationCard } from './components/MealClarificationCard';
import { MealClarificationData } from '../../types';
import { MealType } from '../../types/meal';
import { MealScannerService } from '../../services/mealScannerService';

const CALLING_LOGO = require('../../../assets/callLogo/callingLogo.png');

interface LiveKitVoiceCallScreenProps {
  call: ScheduledAICall;
  livekitData?: LiveKitTokenData;
  greeting?: string;
  isMinimized?: boolean;
  onMinimize?: () => void;
  onCallEnded: () => void;
}

export const LiveKitVoiceCallScreen: React.FC<LiveKitVoiceCallScreenProps> = ({
  call,
  livekitData,
  greeting,
  isMinimized = false,
  onMinimize,
  onCallEnded,
}) => {
  const insets = useSafeAreaInsets();
  const {
    userProfile,
    openWorkoutActivity,
    fetchActivePlan,
    applyExternallyLoggedMeal,
    applyExternallyLoggedSleep,
    applyExternallyLoggedWater,
    applyExternallyLoggedWeight,
    applyExternallyLoggedWorkout,
    applyExternallyRemovedMeal,
    refreshRoutineSyncState,
    openPaywall,
  } = useApp();
  const [sessionState, setSessionState] = useState<VoiceSessionState>(voiceClient.getState());
  const [lkState, setLkState] = useState<LiveKitCallState>(livekitVoiceClient.getState());
  const [activeTransport, setActiveTransport] = useState<'connecting' | 'livekit' | 'http_stream'>('connecting');
  const [isSpeakerMuted, setIsSpeakerMuted] = useState<boolean>(false);
  const [onboardingProgress, setOnboardingProgress] = useState<OnboardingProgress | null>(
    livekitData?.onboardingProgress ?? null
  );
  const [activeClarification, setActiveClarification] = useState<MealClarificationData | null>(null);
  const [oneMinWarningVisible, setOneMinWarningVisible] = useState<boolean>(false);

  const waveScale1 = useSharedValue(1);
  const waveScale2 = useSharedValue(1);
  const ringSpin = useSharedValue(0);
  const isMountedRef = useRef<boolean>(true);
  const userProfileRef = useRef(userProfile);
  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  const callId = call?.id;
  const callUserId = call?.userId;
  const onCallEndedRef = useRef(onCallEnded);
  const openWorkoutActivityRef = useRef(openWorkoutActivity);
  const fetchActivePlanRef = useRef(fetchActivePlan);
  const applyMealRef = useRef(applyExternallyLoggedMeal);
  const applySleepRef = useRef(applyExternallyLoggedSleep);
  const applyWaterRef = useRef(applyExternallyLoggedWater);
  const applyWeightRef = useRef(applyExternallyLoggedWeight);
  const applyWorkoutRef = useRef(applyExternallyLoggedWorkout);
  const applyRemovedMealRef = useRef(applyExternallyRemovedMeal);
  const refreshRoutineRef = useRef(refreshRoutineSyncState);
  const openPaywallRef = useRef(openPaywall);
  useEffect(() => {
    onCallEndedRef.current = onCallEnded;
    openWorkoutActivityRef.current = openWorkoutActivity;
    fetchActivePlanRef.current = fetchActivePlan;
    applyMealRef.current = applyExternallyLoggedMeal;
    applySleepRef.current = applyExternallyLoggedSleep;
    applyWaterRef.current = applyExternallyLoggedWater;
    applyWeightRef.current = applyExternallyLoggedWeight;
    applyWorkoutRef.current = applyExternallyLoggedWorkout;
    applyRemovedMealRef.current = applyExternallyRemovedMeal;
    refreshRoutineRef.current = refreshRoutineSyncState;
    openPaywallRef.current = openPaywall;
  }, [
    onCallEnded,
    openWorkoutActivity,
    fetchActivePlan,
    applyExternallyLoggedMeal,
    applyExternallyLoggedSleep,
    applyExternallyLoggedWater,
    applyExternallyLoggedWeight,
    applyExternallyLoggedWorkout,
    applyExternallyRemovedMeal,
    refreshRoutineSyncState,
    openPaywall,
  ]);

  // Primary: Connect genuine LiveKit WebRTC when token + native WebRTC exist;
  // Automatic Fallback: Phase 2 SSE/WS streaming voiceClient for Expo Go or WebRTC unavailability.
  useEffect(() => {
    if (!callId) return;
    isMountedRef.current = true;
    let disposed = false;

    const currentProfile = userProfileRef.current;
    const userName = currentProfile?.name?.trim() ? currentProfile.name.trim().split(' ')[0] : '';
    const effectiveUserId = callUserId || currentProfile?.id || '';

    const handledEndRef = { current: false };
    const finishFromRemote = () => {
      if (handledEndRef.current || disposed || !isMountedRef.current) return;
      handledEndRef.current = true;
      voiceClient.endSession();
      livekitVoiceClient.disconnect();
      try {
        Speech.stop().catch(() => {});
      } catch {}
      AICallService.endCall(callId, effectiveUserId).catch(() => {});
      onCallEndedRef.current();
    };

    const unsubHttp = voiceClient.subscribe((state) => {
      if (isMountedRef.current) {
        setSessionState(state);
        if (state.limitReached && !handledEndRef.current) {
          handledEndRef.current = true;
          const lr = state.limitReached;
          onCallEndedRef.current();
          setTimeout(() => {
            openPaywallRef.current(lr);
          }, 120);
        } else if (state.signupIncomplete && !handledEndRef.current) {
          handledEndRef.current = true;
          Alert.alert(
            'Complete Profile Setup',
            'Please finish filling in your signup profile (including age) before starting your Coach Mack call.',
            [{ text: 'OK', onPress: () => onCallEndedRef.current() }]
          );
        } else if (state.callEndedByServer && state.status === 'disconnected' && !handledEndRef.current) {
          handledEndRef.current = true;
          onCallEndedRef.current();
        }
      }
    });

    const unsubLk = livekitVoiceClient.subscribe((state) => {
      if (isMountedRef.current) {
        setLkState(state);
        if (state.endedByRemote && !handledEndRef.current) {
          finishFromRemote();
        }
      }
    });

    const unsubData = livekitVoiceClient.onDataEvent((ev) => {
      if (!isMountedRef.current) return;
      if (ev.type === 'workout_activity' && ev.workoutActivity) {
        openWorkoutActivityRef.current(ev.workoutActivity, false);
        fetchActivePlanRef.current().catch(() => {});
      } else if (ev.type === 'plan_draft') {
        fetchActivePlanRef.current().catch(() => {});
      } else if (ev.type === 'logged_meal' && ev.loggedMeal) {
        setActiveClarification(null);
        applyMealRef.current(ev.loggedMeal);
      } else if (ev.type === 'meal_clarification' && ev.mealClarification) {
        setActiveClarification(ev.mealClarification);
      } else if (ev.type === 'logged_sleep' && ev.loggedSleep) {
        applySleepRef.current(ev.loggedSleep).catch(() => {});
      } else if (ev.type === 'logged_water') {
        applyWaterRef.current({
          addedMl: ev.addedMl,
          totalWaterMl: ev.totalWaterMl,
          localDate: ev.localDate,
        });
      } else if (ev.type === 'logged_weight' && ev.weight) {
        applyWeightRef.current({
          weightKg: Number(ev.weight.weightKg || ev.weight.weight_kg || 0),
          localDate: ev.weight.localDate,
        });
      } else if (ev.type === 'logged_workout') {
        if (ev.workout) {
          applyWorkoutRef.current(ev.workout);
        }
        fetchActivePlanRef.current().catch(() => {});
      } else if (ev.type === 'removed_meal' && ev.removedMeal?.id) {
        applyRemovedMealRef.current(ev.removedMeal.id);
        refreshRoutineRef.current().catch(() => {});
      } else if (ev.type === 'routine_sync_updated') {
        refreshRoutineRef.current().catch(() => {});
        fetchActivePlanRef.current().catch(() => {});
      } else if (ev.type === 'onboarding_progress') {
        setOnboardingProgress({
          answeredCount: Number(ev.answeredCount ?? 0),
          totalQuestions: Number(ev.totalQuestions ?? 4),
          remainingCount: Number(ev.remainingCount ?? 0),
          completed: Boolean(ev.completed),
        });
      } else if (ev.type === 'time_warning') {
        setOneMinWarningVisible(true);
      } else if (ev.type === 'call_ended') {
        finishFromRemote();
      }
    });

    const startHttpFallback = () => {
      if (disposed || !isMountedRef.current) return;
      setActiveTransport('http_stream');
      voiceClient.unlockAudio();
      voiceClient.startSession(effectiveUserId, greeting || undefined, userName, callId);
    };

    const initCall = async () => {
      if (livekitData?.token && livekitData?.serverUrl && livekitVoiceClient.isWebRTCAvailable()) {
        const res = await livekitVoiceClient.connect({
          serverUrl: livekitData.serverUrl,
          token: livekitData.token,
          roomName: livekitData.roomName || call.roomName,
        });
        if (disposed || !isMountedRef.current) return;
        if (res.connectedWebRTC) {
          setActiveTransport('livekit');
          return;
        }
      }
      startHttpFallback();
    };

    initCall();

    return () => {
      disposed = true;
      isMountedRef.current = false;
      unsubHttp();
      unsubLk();
      unsubData();
      voiceClient.endSession();
      livekitVoiceClient.disconnect();
      try {
        Speech.stop().catch(() => {});
      } catch {}
    };
  }, [callId, callUserId, call?.roomName, livekitData?.token, livekitData?.serverUrl, livekitData?.roomName, greeting]);

  const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const callOwnerId = call.userId || userProfile?.id || '';
  const handleEndCall = useCallback(() => {
    voiceClient.endSession();
    livekitVoiceClient.disconnect();
    try {
      Speech.stop().catch(() => {});
    } catch {}
    AICallService.endCall(call.id, callOwnerId).catch(() => {});
    onCallEnded();
  }, [call.id, callOwnerId, onCallEnded]);

  // Intercept Android hardware back button while fullscreen: minimize like WhatsApp when supported
  useEffect(() => {
    if (isMinimized) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onMinimize) {
        onMinimize();
      } else {
        handleEndCall();
      }
      return true;
    });
    return () => sub.remove();
  }, [call.id, handleEndCall, onMinimize, isMinimized]);

  const effectiveStatus =
    activeTransport === 'livekit'
      ? lkState.isAISpeaking
        ? 'speaking'
        : lkState.status === 'connected'
        ? 'listening'
        : lkState.status
      : activeTransport === 'connecting'
      ? 'connecting'
      : sessionState.status;
  const effectiveAudioLevel = activeTransport === 'livekit' ? lkState.audioLevel : sessionState.audioLevel;
  const effectiveDuration = activeTransport === 'livekit' ? lkState.durationSeconds : sessionState.callDuration;
  const effectiveMuted = activeTransport === 'livekit' ? lkState.isMuted : sessionState.isMuted;

  // Audio wave animation reactive to speaking state and amplitude
  useEffect(() => {
    if (effectiveStatus === 'speaking') {
      waveScale1.value = withRepeat(
        withSequence(
          withTiming(1.35, { duration: 600, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.05, { duration: 600, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      waveScale2.value = withRepeat(
        withSequence(
          withTiming(1.7, { duration: 800, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.1, { duration: 800, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
    } else if (effectiveStatus === 'listening') {
      const extra = effectiveAudioLevel > 5 ? (effectiveAudioLevel / 100) * 0.5 : 0;
      waveScale1.value = withRepeat(
        withSequence(
          withTiming(1.2 + extra, { duration: 1000, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.0, { duration: 1000, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      waveScale2.value = withRepeat(
        withSequence(
          withTiming(1.35 + extra * 1.3, { duration: 1400, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.0, { duration: 1400, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
    } else {
      waveScale1.value = withTiming(1.0, { duration: 400 });
      waveScale2.value = withTiming(1.0, { duration: 400 });
    }
  }, [effectiveStatus, effectiveAudioLevel, waveScale1, waveScale2]);

  const animatedWave1 = useAnimatedStyle(() => ({
    transform: [{ scale: waveScale1.value }],
  }));

  const animatedWave2 = useAnimatedStyle(() => ({
    transform: [{ scale: waveScale2.value }],
  }));

  const handleToggleMute = () => {
    if (activeTransport === 'livekit') {
      livekitVoiceClient.toggleMute().catch(() => {});
    } else {
      voiceClient.toggleMute();
    }
  };

  const handleToggleSpeaker = () => {
    setIsSpeakerMuted((prev) => {
      const next = !prev;
      if (activeTransport === 'livekit') {
        livekitVoiceClient.setSpeakerMuted(next).catch(() => {});
      } else if (next) {
        Speech.stop();
      }
      return next;
    });
  };

  const handleTapToTalkOrInterrupt = () => {
    if (activeTransport === 'livekit') {
      return; // Native LiveKit WebRTC supports continuous full-duplex barge-in automatically
    }
    voiceClient.unlockAudio();
    if (sessionState.status === 'speaking') {
      voiceClient.interrupt();
    } else if (sessionState.status === 'listening') {
      voiceClient.stopListening();
    } else {
      voiceClient.startListening();
    }
  };

  const isSpeaking = effectiveStatus === 'speaking';
  const isListening = effectiveStatus === 'listening';
  const isThinking = effectiveStatus === 'connecting';

  const effectiveCallMode =
    activeTransport === 'livekit'
      ? livekitData?.callMode || sessionState.callMode
      : sessionState.callMode || livekitData?.callMode;
  const effectiveOnboardingProgress =
    activeTransport === 'http_stream'
      ? sessionState.onboardingProgress ?? onboardingProgress
      : onboardingProgress ?? sessionState.onboardingProgress ?? null;
  const showOnboardingRing = Boolean(
    (effectiveCallMode === 'onboarding_new' || effectiveCallMode === 'onboarding_resume') &&
      effectiveOnboardingProgress &&
      !effectiveOnboardingProgress.completed &&
      effectiveOnboardingProgress.remainingCount > 0
  );

  useEffect(() => {
    if (showOnboardingRing) {
      ringSpin.value = withRepeat(
        withTiming(360, { duration: 2800, easing: Easing.linear }),
        -1,
        false
      );
    } else {
      ringSpin.value = 0;
    }
  }, [showOnboardingRing, ringSpin]);

  const animatedRingSpin = useAnimatedStyle(() => ({
    transform: [{ rotate: `${ringSpin.value}deg` }],
  }));

  const ringSize = 46;
  const ringStroke = 3.5;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const progressRatio =
    effectiveOnboardingProgress && effectiveOnboardingProgress.totalQuestions > 0
      ? Math.min(1, Math.max(0.06, effectiveOnboardingProgress.answeredCount / effectiveOnboardingProgress.totalQuestions))
      : 0.06;
  const ringDashOffset = ringCircumference * (1 - progressRatio);

  return (
    <View style={[styles.container, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20 }]}>
      {/* Top Header - WhatsApp Call Header with Minimize button */}
      <View style={styles.topSection}>
        <View style={styles.topActionsRow}>
          {onMinimize ? (
            <Pressable
              style={styles.minimizeBtn}
              onPress={() => {
                onMinimize();
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Minimize call to top bar"
            >
              <Minimize2 size={18} color="#DCEEE0" />
            </Pressable>
          ) : (
            <View style={styles.topActionPlaceholder} />
          )}

          <View style={styles.secureBadge}>
            <Lock size={12} color="#7C8E7F" />
            <Text style={styles.secureText}>End-to-end encrypted audio call</Text>
          </View>

          <View style={styles.topActionPlaceholder} />
        </View>

        <Text style={styles.coachName}>HealthFreak AI Coach</Text>

        <Text style={styles.callStatusText}>
          {isThinking
            ? 'Connecting...'
            : isSpeaking
            ? `Speaking • ${formatDuration(effectiveDuration)}`
            : isListening
            ? effectiveAudioLevel > 15
              ? `Listening... • ${formatDuration(effectiveDuration)}`
              : formatDuration(effectiveDuration)
            : formatDuration(effectiveDuration)}
        </Text>

        {oneMinWarningVisible && (
          <View
            style={{
              alignSelf: 'center',
              marginTop: 8,
              backgroundColor: 'rgba(242, 100, 48, 0.2)',
              borderColor: 'rgba(242, 100, 48, 0.65)',
              borderWidth: 1,
              borderRadius: 999,
              paddingHorizontal: 14,
              paddingVertical: 5,
            }}
          >
            <Text style={{ color: '#FFB78A', fontSize: 12, fontWeight: '600' }}>
              1 minute remaining on this call
            </Text>
          </View>
        )}

        {showOnboardingRing && effectiveOnboardingProgress && (
          <View style={styles.onboardingRingPill}>
            <View style={styles.onboardingRingBox}>
              <Svg width={ringSize} height={ringSize} style={{ transform: [{ rotate: '-90deg' }] }}>
                <Circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  stroke="rgba(74, 184, 122, 0.22)"
                  strokeWidth={ringStroke}
                  fill="none"
                />
                <Circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  stroke="#4AB87A"
                  strokeWidth={ringStroke}
                  strokeDasharray={`${ringCircumference} ${ringCircumference}`}
                  strokeDashoffset={ringDashOffset}
                  strokeLinecap="round"
                  fill="none"
                />
              </Svg>
              <Animated.View style={[styles.onboardingSpinnerOverlay, animatedRingSpin]} pointerEvents="none">
                <Svg width={ringSize} height={ringSize}>
                  <Circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringRadius}
                    stroke="rgba(255, 255, 255, 0.32)"
                    strokeWidth={ringStroke}
                    strokeDasharray={`12 ${ringCircumference}`}
                    strokeLinecap="round"
                    fill="none"
                  />
                </Svg>
              </Animated.View>
              <Text style={styles.onboardingRingCount}>{effectiveOnboardingProgress.remainingCount}</Text>
            </View>
            <View>
              <Text style={styles.onboardingRingTitle}>
                {effectiveOnboardingProgress.remainingCount === 1
                  ? '1 question remaining'
                  : `${effectiveOnboardingProgress.remainingCount} questions remaining`}
              </Text>
              <Text style={styles.onboardingRingSub}>
                Setup check-in • {effectiveOnboardingProgress.answeredCount}/{effectiveOnboardingProgress.totalQuestions} done
              </Text>
            </View>
          </View>
        )}
      </View>

      {/* Center Section: Large WhatsApp-style Avatar with Audio Ripple Waves */}
      <View style={styles.centerSection}>
        <Animated.View style={[styles.waveCircle, styles.waveOuter, animatedWave2]} />
        <Animated.View style={[styles.waveCircle, styles.waveInner, animatedWave1]} />

        <Pressable
          style={styles.avatarCircle}
          onPress={handleTapToTalkOrInterrupt}
          hitSlop={16}
          accessibilityRole="button"
          accessibilityLabel="Coach Mack avatar. Tap to interrupt or talk."
        >
          <Image
            source={CALLING_LOGO}
            style={styles.callingLogoImage}
            contentFit="contain"
          />
        </Pressable>

        {/* Clean, Subtle Status Indicator underneath Avatar */}
        <View style={styles.statusIndicator}>
          <View
            style={[
              styles.statusDot,
              isSpeaking
                ? styles.statusDotSpeaking
                : isListening
                ? styles.statusDotListening
                : styles.statusDotIdle,
            ]}
          />
          <Text style={styles.statusIndicatorText}>
            {isSpeaking
              ? 'Coach speaking...'
              : isListening
              ? effectiveAudioLevel > 15
                ? 'Listening to you...'
                : 'Listening...'
              : isThinking
              ? 'Connecting AI Coach...'
              : 'Connected'}
          </Text>
        </View>
      </View>

      {activeClarification && activeClarification.status !== 'logged' && (
        <View style={styles.inCallClarificationWrap}>
          <MealClarificationCard
            messageId={`call_clarify_${activeClarification.id}`}
            clarification={activeClarification}
            onConfirm={async (_msgId, clar, category: MealType, items) => {
              const saved = await MealScannerService.logMealFromChat({
                mealCategory: category,
                items,
                notes: clar.originalText,
                mealClarification: clar,
              });
              applyExternallyLoggedMeal(saved);
              setActiveClarification(null);
            }}
          />
        </View>
      )}

      {/* Bottom Controls: WhatsApp-style Call Action Bar */}
      <View style={styles.bottomSection}>
        <View style={styles.controlsRow}>
          {/* Mute Microphone Toggle */}
          <Pressable
            style={[styles.controlBtn, effectiveMuted && styles.controlBtnActiveMute]}
            onPress={handleToggleMute}
          >
            {effectiveMuted ? (
              <MicOff size={26} color="#E04A4A" />
            ) : (
              <Mic size={26} color="#FFFFFF" />
            )}
            <Text style={[styles.controlBtnLabel, effectiveMuted && styles.controlBtnLabelMuted]}>
              {effectiveMuted ? 'Unmute' : 'Mute'}
            </Text>
          </Pressable>

          {/* End Call Button */}
          <Pressable style={styles.endCallBtn} onPress={handleEndCall}>
            <PhoneOff size={32} color="#FFFFFF" />
          </Pressable>

          {/* Speaker Toggle */}
          <Pressable
            style={[styles.controlBtn, isSpeakerMuted && styles.controlBtnActiveSpeaker]}
            onPress={handleToggleSpeaker}
          >
            {!isSpeakerMuted ? (
              <Volume2 size={26} color="#FFFFFF" />
            ) : (
              <VolumeX size={26} color="#9EAEA0" />
            )}
            <Text style={styles.controlBtnLabel}>
              {!isSpeakerMuted ? 'Speaker' : 'Muted'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A120D',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  topSection: {
    alignItems: 'center',
    width: '100%',
    marginTop: 4,
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 12,
  },
  minimizeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(29, 51, 37, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topActionPlaceholder: {
    width: 38,
    height: 38,
  },
  inCallClarificationWrap: {
    width: '100%',
    marginBottom: 12,
  },
  secureBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    opacity: 0.85,
  },
  secureText: {
    color: '#7C8E7F',
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  coachName: {
    color: '#FFFFFF',
    fontSize: 26,
    fontFamily: Typography.fontFamilies.sansBold,
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  callStatusText: {
    color: '#9EAEA0',
    fontSize: 15,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  onboardingRingPill: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(20, 33, 24, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.28)',
    borderRadius: 999,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 16,
  },
  onboardingRingBox: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onboardingSpinnerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 46,
    height: 46,
  },
  onboardingRingCount: {
    position: 'absolute',
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  onboardingRingTitle: {
    color: '#E8F5EC',
    fontSize: 13,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  onboardingRingSub: {
    color: '#8FA694',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 1,
  },
  centerSection: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  waveCircle: {
    position: 'absolute',
    borderRadius: 999,
  },
  waveOuter: {
    width: 320,
    height: 320,
    backgroundColor: 'rgba(74, 184, 122, 0.06)',
  },
  waveInner: {
    width: 260,
    height: 260,
    backgroundColor: 'rgba(74, 184, 122, 0.12)',
  },
  avatarCircle: {
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: '#152219',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(74, 184, 122, 0.45)',
    shadowColor: '#4AB87A',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 24,
    elevation: 10,
  },
  callingLogoImage: {
    width: 176,
    height: 176,
  },
  statusIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 28,
    backgroundColor: 'rgba(23, 36, 27, 0.85)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.22)',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusDotSpeaking: {
    backgroundColor: '#FFD166',
  },
  statusDotListening: {
    backgroundColor: '#4AB87A',
  },
  statusDotIdle: {
    backgroundColor: '#7C8E7F',
  },
  statusIndicatorText: {
    color: '#E0EDE2',
    fontSize: 13,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  bottomSection: {
    width: '100%',
    paddingBottom: 8,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    width: '100%',
    backgroundColor: '#141E17',
    borderRadius: 44,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#1F2E23',
  },
  controlBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#1E2B21',
  },
  controlBtnActiveMute: {
    backgroundColor: 'rgba(224, 74, 74, 0.18)',
    borderWidth: 1,
    borderColor: '#E04A4A',
  },
  controlBtnActiveSpeaker: {
    backgroundColor: '#26372B',
  },
  controlBtnLabel: {
    color: '#A0B1A3',
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 3,
  },
  controlBtnLabelMuted: {
    color: '#E04A4A',
  },
  endCallBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#E04A4A',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#E04A4A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
  },
});

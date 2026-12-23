import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mic, MicOff, PhoneOff, Maximize2 } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { livekitVoiceClient, LiveKitCallState } from '../../services/livekitVoiceClient';
import { voiceClient, VoiceSessionState } from '../../services/voiceClient';
import { AICallService, LiveKitTokenData, OnboardingProgress, ScheduledAICall } from '../../services/aiCallService';
import { Typography } from '../../theme/typography';

interface MinimizedCallBannerProps {
  call: ScheduledAICall;
  livekitData?: LiveKitTokenData;
  onExpand: () => void;
  onEndCall: () => void;
}

export const MinimizedCallBanner: React.FC<MinimizedCallBannerProps> = ({
  call,
  livekitData,
  onExpand,
  onEndCall,
}) => {
  const insets = useSafeAreaInsets();
  const [lkState, setLkState] = useState<LiveKitCallState>(livekitVoiceClient.getState());
  const [httpState, setHttpState] = useState<VoiceSessionState>(voiceClient.getState());
  const [onboardingProgress, setOnboardingProgress] = useState<OnboardingProgress | null>(
    livekitData?.onboardingProgress ?? null
  );

  useEffect(() => {
    const unsubLk = livekitVoiceClient.subscribe(setLkState);
    const unsubHttp = voiceClient.subscribe(setHttpState);
    const unsubData = livekitVoiceClient.onDataEvent((ev) => {
      if (ev.type === 'onboarding_progress') {
        setOnboardingProgress({
          answeredCount: Number(ev.answeredCount ?? 0),
          totalQuestions: Number(ev.totalQuestions ?? 19),
          remainingCount: Number(ev.remainingCount ?? 0),
          completed: Boolean(ev.completed),
        });
      }
    });
    return () => {
      unsubLk();
      unsubHttp();
      unsubData();
    };
  }, []);

  const isLiveKit = lkState.connectedWebRTC || lkState.status === 'connected' || lkState.status === 'reconnecting';
  const durationSeconds = isLiveKit ? lkState.durationSeconds : httpState.callDuration;
  const isMuted = isLiveKit ? lkState.isMuted : httpState.isMuted;
  const isSpeaking = isLiveKit ? lkState.isAISpeaking : httpState.status === 'speaking';
  const isConnecting = isLiveKit ? lkState.status === 'connecting' || lkState.status === 'reconnecting' : httpState.status === 'connecting';

  const mins = Math.floor(durationSeconds / 60);
  const secs = durationSeconds % 60;
  const timerText = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  const statusLabel = isConnecting
    ? 'Connecting...'
    : isSpeaking
    ? `Speaking • ${timerText}`
    : isMuted
    ? `Muted • ${timerText}`
    : `Coach Mack • ${timerText}`;

  const progress = isLiveKit ? onboardingProgress : httpState.onboardingProgress ?? onboardingProgress;
  const showRemaining =
    (livekitData?.callMode === 'onboarding_new' || livekitData?.callMode === 'onboarding_resume') &&
    progress &&
    !progress.completed &&
    progress.remainingCount > 0;

  const handleToggleMute = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
    if (isLiveKit) {
      livekitVoiceClient.toggleMute().catch(() => {});
    } else {
      voiceClient.toggleMute();
    }
  };

  const handleHangup = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    } catch {}
    voiceClient.endSession();
    livekitVoiceClient.disconnect();
    try {
      Speech.stop().catch(() => {});
    } catch {}
    AICallService.endCall(call.id).catch(() => {});
    onEndCall();
  };

  return (
    <View style={[styles.host, { paddingTop: Math.max(insets.top, 8) + 4 }]} pointerEvents="box-none">
      <Pressable style={styles.bar} onPress={onExpand} accessibilityRole="button" accessibilityLabel="Tap to return to active Coach Mack call">
        <View style={styles.leftRow}>
          <View
            style={[
              styles.dot,
              isSpeaking ? styles.dotSpeaking : isConnecting ? styles.dotIdle : styles.dotListening,
            ]}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>
              {statusLabel}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {showRemaining && progress
                ? `${progress.remainingCount} setup left · Tap to return to call`
                : 'Tap to return to call screen'}
            </Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            onPress={handleToggleMute}
            style={[styles.iconBtn, isMuted && styles.iconBtnMuted]}
            hitSlop={8}
            accessibilityLabel={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {isMuted ? <MicOff size={16} color="#E04A4A" /> : <Mic size={16} color="#E8F5EC" />}
          </Pressable>

          <Pressable
            onPress={onExpand}
            style={styles.iconBtn}
            hitSlop={8}
            accessibilityLabel="Expand call screen"
          >
            <Maximize2 size={15} color="#7AE69E" />
          </Pressable>

          <Pressable
            onPress={handleHangup}
            style={styles.endBtn}
            hitSlop={8}
            accessibilityLabel="End call"
          >
            <PhoneOff size={15} color="#FFFFFF" />
          </Pressable>
        </View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 99998,
    paddingHorizontal: 12,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#13261A',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.42)',
    paddingVertical: 10,
    paddingHorizontal: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 12,
    gap: 10,
  },
  leftRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  dotSpeaking: {
    backgroundColor: '#FFD166',
  },
  dotListening: {
    backgroundColor: '#4AB87A',
  },
  dotIdle: {
    backgroundColor: '#8FA694',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  subtitle: {
    color: '#93B49C',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1D3325',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnMuted: {
    backgroundColor: 'rgba(224, 74, 74, 0.18)',
    borderWidth: 1,
    borderColor: '#E04A4A',
  },
  endBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#E04A4A',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

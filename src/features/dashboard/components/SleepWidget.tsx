import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Moon,
  Sparkles,
  CheckCircle2,
  X,
} from 'lucide-react-native';
import { Colors } from '../../../theme/colors';
import { Typography } from '../../../theme/typography';
import { Spacing } from '../../../theme/spacing';
import { RemoteAssets } from '../../../constants/remoteAssets';
import { useMediaUri } from '../../../services/mediaCacheService';
import {
  SleepSession,
  AutoSleepPrompt,
} from '../../../services/sleepService';

interface SleepWidgetProps {
  session: SleepSession;
  autoPrompt: AutoSleepPrompt | null;
  onConfirmAutoSleep: () => void;
  onDismissAutoSleep: () => void;
  onLearnMore: () => void;
}

function getSleepSummaryReadout(
  session: SleepSession,
  nowMs: number
): { label: string; valueText: string } {
  if (session.isSleeping && session.bedtimeIso) {
    const startMs = new Date(session.bedtimeIso).getTime();
    const diffMins = Math.max(0, Math.round((nowMs - startMs) / 60000));
    const h = Math.floor(diffMins / 60);
    const m = diffMins % 60;
    return {
      label: 'Sleeping right now',
      valueText: `${h}h ${m}m`,
    };
  }

  const totalMins = Math.max(0, Math.round(session.durationMinutes || 0));
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;

  return {
    label: "Last night's sleep",
    valueText: `${h}h ${m}m`,
  };
}

export const SleepWidget: React.FC<SleepWidgetProps> = ({
  session,
  autoPrompt,
  onConfirmAutoSleep,
  onDismissAutoSleep,
  onLearnMore,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const cardHeroUri = useMediaUri('sleep.cardHero', RemoteAssets.sleep.cardHero);

  useEffect(() => {
    if (!session.isSleeping) return;
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => clearInterval(interval);
  }, [session.isSleeping]);

  const isSleeping = session.isSleeping;
  const { label, valueText } = getSleepSummaryReadout(session, nowMs);

  return (
    <View style={styles.sectionContainer}>
      {/* Auto-detected night sleep prompt banner */}
      {autoPrompt && !isSleeping && session.durationMinutes === 0 && (
        <View style={styles.autoPromptCard}>
          <View style={styles.autoPromptHeader}>
            <View style={styles.autoPromptBadge}>
              <Sparkles size={12} color={Colors.lightSage} style={{ marginRight: 4 }} />
              <Text style={styles.autoPromptBadgeText}>NIGHT IDLE SLEEP DETECTED</Text>
            </View>
            <Pressable
              onPress={onDismissAutoSleep}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.dismissBtn}
            >
              <X size={16} color={Colors.textMuted} />
            </Pressable>
          </View>

          <View style={styles.autoPromptBody}>
            <View style={styles.autoPromptIconWrap}>
              <Moon size={22} color={Colors.lightSage} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.autoPromptQuestion}>
                Were you asleep from {autoPrompt.bedtimeFormatted} to {autoPrompt.wakeTimeFormatted}?
              </Text>
              <Text style={styles.autoPromptSubtext}>
                {autoPrompt.durationFormatted} restful gap detected • ~{autoPrompt.estimatedRecoveryScore}% recovery
              </Text>
            </View>
          </View>

          <View style={styles.autoPromptActions}>
            <Pressable
              style={styles.autoDismissTextBtn}
              onPress={onDismissAutoSleep}
            >
              <Text style={styles.autoDismissText}>No, ignore</Text>
            </Pressable>

            <Pressable
              style={styles.autoConfirmBtn}
              onPress={onConfirmAutoSleep}
            >
              <CheckCircle2 size={15} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.autoConfirmBtnText}>Yes, Confirm &amp; Log</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Compact Horizontal Sleep Card (HealthFreak Green Theme) */}
      <Pressable
        onPress={onLearnMore}
        style={({ pressed }) => [styles.cardOuter, pressed && styles.cardPressed]}
      >
        <LinearGradient
          colors={['#151D18', '#1A241E', '#1D2922']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.cardGradient}
        >
          {/* Soft green curved backdrop behind right-hand illustration */}
          <View pointerEvents="none" style={styles.artBackdropBlob} />

          {/* Left Column: Last Night's Sleep Hours & Green Learn More CTA */}
          <View style={styles.leftCol}>
            <Text style={styles.scheduleLabel} numberOfLines={1}>
              {label}
            </Text>
            <Text style={styles.countdownValue} numberOfLines={1}>
              {valueText}
            </Text>

            <Pressable
              onPress={onLearnMore}
              style={({ pressed }) => [
                styles.learnMoreBtn,
                pressed && styles.learnMoreBtnPressed,
              ]}
            >
              <Text style={styles.learnMoreBtnText}>Learn More</Text>
            </Pressable>
          </View>

          {/* Right Side: Transparent-background Green Sleep Character */}
          <View pointerEvents="none" style={styles.rightArtWrap}>
            <Image
              source={{ uri: cardHeroUri }}
              style={styles.heroImage}
              contentFit="contain"
              cachePolicy="memory-disk"
              transition={200}
            />
          </View>
        </LinearGradient>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionContainer: {
    marginBottom: Spacing.xl,
  },
  autoPromptCard: {
    backgroundColor: '#1E2320',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(75, 119, 97, 0.35)',
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  autoPromptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  autoPromptBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(75, 119, 97, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  autoPromptBadgeText: {
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansBold,
    color: Colors.lightSage,
    letterSpacing: 0.5,
  },
  dismissBtn: {
    padding: 2,
  },
  autoPromptBody: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  autoPromptIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(75, 119, 97, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  autoPromptQuestion: {
    fontSize: 14,
    fontFamily: Typography.fontFamilies.sansBold,
    color: Colors.textPrimary,
    lineHeight: 18,
  },
  autoPromptSubtext: {
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansRegular,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  autoPromptActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
  },
  autoDismissTextBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  autoDismissText: {
    fontSize: 13,
    color: Colors.textMuted,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  autoConfirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.forestGreenLight,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  autoConfirmBtnText: {
    fontSize: 13,
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#FFFFFF',
  },
  cardOuter: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#25352B',
    backgroundColor: '#161E19',
  },
  cardPressed: {
    opacity: 0.94,
    transform: [{ scale: 0.99 }],
  },
  cardGradient: {
    minHeight: 158,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 22,
    paddingRight: 8,
    paddingVertical: 18,
    position: 'relative',
  },
  artBackdropBlob: {
    position: 'absolute',
    right: -24,
    top: -12,
    width: 196,
    height: 196,
    borderRadius: 98,
    backgroundColor: 'rgba(56, 93, 75, 0.24)',
  },
  leftCol: {
    flex: 1,
    minWidth: 0,
    zIndex: 2,
    paddingRight: 6,
  },
  scheduleLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13.5,
    color: '#A5B8AC',
    marginBottom: 4,
  },
  countdownValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 31,
    lineHeight: 37,
    color: '#F4F7F4',
    letterSpacing: -0.7,
  },
  learnMoreBtn: {
    marginTop: 14,
    alignSelf: 'flex-start',
    backgroundColor: '#22A85A',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  learnMoreBtnPressed: {
    opacity: 0.86,
  },
  learnMoreBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
    letterSpacing: 0.1,
  },
  rightArtWrap: {
    width: 142,
    height: 142,
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: -18,
    zIndex: 1,
  },
  heroImage: {
    width: 142,
    height: 142,
  },
});

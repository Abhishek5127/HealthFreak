import React, { useEffect } from 'react';
import { Modal, View, Text, StyleSheet, Platform } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, Path, RadialGradient, Rect, Stop, Circle as SvgCircle } from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Moon, CheckCircle2 } from 'lucide-react-native';
import { Typography } from '../../../theme/typography';
import { GlassButton } from '../../../components/common/GlassButton';
import { AutoSleepPrompt } from '../../../services/sleepService';

const SLEEP_MOON_IMAGE = require('../../../../assets/images/sleep_moon.png');

interface AutoSleepPromptModalProps {
  visible: boolean;
  prompt: AutoSleepPrompt | null;
  onConfirm: () => void;
  onDismiss: () => void;
}

interface StarConfig {
  id: string;
  top: number;
  leftPct: number;
  kind: 'sparkle' | 'dot';
  size: number;
  minOpacity: number;
  maxOpacity: number;
  duration: number;
  delay: number;
  tint: string;
}

const NIGHT_STARS: StarConfig[] = [
  { id: 's1', top: 18, leftPct: 16, kind: 'dot', size: 2.5, minOpacity: 0.2, maxOpacity: 0.95, duration: 2100, delay: 0, tint: '#F4F2EC' },
  { id: 's2', top: 24, leftPct: 29, kind: 'sparkle', size: 11, minOpacity: 0.28, maxOpacity: 1.0, duration: 2800, delay: 350, tint: '#F4F2EC' },
  { id: 's3', top: 14, leftPct: 48, kind: 'dot', size: 2, minOpacity: 0.18, maxOpacity: 0.85, duration: 1900, delay: 700, tint: '#C9D9CA' },
  { id: 's4', top: 16, leftPct: 67, kind: 'dot', size: 2.5, minOpacity: 0.22, maxOpacity: 0.9, duration: 2400, delay: 200, tint: '#F4F2EC' },
  { id: 's5', top: 28, leftPct: 81, kind: 'sparkle', size: 10, minOpacity: 0.25, maxOpacity: 0.95, duration: 3100, delay: 900, tint: '#C9D9CA' },
  { id: 's6', top: 44, leftPct: 11, kind: 'dot', size: 2, minOpacity: 0.15, maxOpacity: 0.75, duration: 2600, delay: 450, tint: '#C9D9CA' },
  { id: 's7', top: 52, leftPct: 23, kind: 'dot', size: 3, minOpacity: 0.25, maxOpacity: 1.0, duration: 1700, delay: 1100, tint: '#F4F2EC' },
  { id: 's8', top: 48, leftPct: 74, kind: 'sparkle', size: 13, minOpacity: 0.3, maxOpacity: 1.0, duration: 2500, delay: 150, tint: '#F4F2EC' },
  { id: 's9', top: 58, leftPct: 89, kind: 'dot', size: 2.5, minOpacity: 0.18, maxOpacity: 0.85, duration: 2900, delay: 650, tint: '#F4F2EC' },
  { id: 's10', top: 72, leftPct: 15, kind: 'sparkle', size: 14, minOpacity: 0.35, maxOpacity: 1.0, duration: 3300, delay: 500, tint: '#F4F2EC' },
  { id: 's11', top: 88, leftPct: 8, kind: 'dot', size: 2, minOpacity: 0.15, maxOpacity: 0.7, duration: 2200, delay: 1300, tint: '#C9D9CA' },
  { id: 's12', top: 96, leftPct: 25, kind: 'dot', size: 2.5, minOpacity: 0.22, maxOpacity: 0.9, duration: 1850, delay: 250, tint: '#F4F2EC' },
  { id: 's13', top: 76, leftPct: 79, kind: 'dot', size: 2.5, minOpacity: 0.2, maxOpacity: 0.95, duration: 2350, delay: 800, tint: '#C9D9CA' },
  { id: 's14', top: 92, leftPct: 87, kind: 'sparkle', size: 10, minOpacity: 0.25, maxOpacity: 0.95, duration: 2700, delay: 400, tint: '#F4F2EC' },
  { id: 's15', top: 110, leftPct: 17, kind: 'dot', size: 3, minOpacity: 0.2, maxOpacity: 0.9, duration: 2050, delay: 950, tint: '#F4F2EC' },
  { id: 's16', top: 116, leftPct: 77, kind: 'dot', size: 2, minOpacity: 0.15, maxOpacity: 0.8, duration: 3000, delay: 120, tint: '#F4F2EC' },
  { id: 's17', top: 130, leftPct: 9, kind: 'sparkle', size: 9, minOpacity: 0.2, maxOpacity: 0.88, duration: 2650, delay: 600, tint: '#C9D9CA' },
  { id: 's18', top: 126, leftPct: 91, kind: 'dot', size: 2.5, minOpacity: 0.22, maxOpacity: 0.92, duration: 1950, delay: 1050, tint: '#F4F2EC' },
  { id: 's19', top: 140, leftPct: 28, kind: 'dot', size: 2, minOpacity: 0.12, maxOpacity: 0.72, duration: 2450, delay: 300, tint: '#C9D9CA' },
  { id: 's20', top: 142, leftPct: 71, kind: 'sparkle', size: 8, minOpacity: 0.2, maxOpacity: 0.85, duration: 3200, delay: 750, tint: '#9BE0B0' },
];

const TwinklingStar: React.FC<{ star: StarConfig }> = ({ star }) => {
  const pulse = useSharedValue<number>(0);

  useEffect(() => {
    cancelAnimation(pulse);
    pulse.value = 0;
    pulse.value = withDelay(
      star.delay,
      withRepeat(
        withSequence(
          withTiming(1, {
            duration: Math.round(star.duration * 0.5),
            easing: Easing.inOut(Easing.sin),
          }),
          withTiming(0, {
            duration: Math.round(star.duration * 0.5),
            easing: Easing.inOut(Easing.sin),
          })
        ),
        -1,
        false
      )
    );
    return () => {
      cancelAnimation(pulse);
    };
  }, [pulse, star.delay, star.duration]);

  const animatedStyle = useAnimatedStyle(() => {
    const opacity = star.minOpacity + (star.maxOpacity - star.minOpacity) * pulse.value;
    const scale = star.kind === 'sparkle' ? 0.72 + 0.42 * pulse.value : 0.75 + 0.45 * pulse.value;
    const rotate = star.kind === 'sparkle' ? `${-6 + 12 * pulse.value}deg` : '0deg';
    return {
      opacity,
      transform: [{ scale }, { rotate }],
    };
  });

  const frameSize = star.kind === 'sparkle' ? star.size : star.size * 2;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.starWrap,
        {
          top: star.top,
          left: `${star.leftPct}%`,
          width: frameSize,
          height: frameSize,
          marginLeft: -frameSize / 2,
          marginTop: -frameSize / 2,
        },
        animatedStyle,
      ]}
    >
      {star.kind === 'sparkle' ? (
        <Svg width={star.size} height={star.size} viewBox="0 0 24 24">
          <Path
            d="M12 0 L14.4 9.6 L24 12 L14.4 14.4 L12 24 L9.6 14.4 L0 12 L9.6 9.6 Z"
            fill={star.tint}
          />
        </Svg>
      ) : (
        <Svg width={frameSize} height={frameSize} viewBox="0 0 12 12">
          <SvgCircle cx={6} cy={6} r={5} fill={star.tint} fillOpacity={0.22} />
          <SvgCircle cx={6} cy={6} r={2.4} fill={star.tint} />
        </Svg>
      )}
    </Animated.View>
  );
};

export const AutoSleepPromptModal: React.FC<AutoSleepPromptModalProps> = ({
  visible,
  prompt,
  onConfirm,
  onDismiss,
}) => {
  const auraPulse = useSharedValue<number>(0);

  useEffect(() => {
    if (!visible) return;
    cancelAnimation(auraPulse);
    auraPulse.value = 0;
    auraPulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 2400, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
    return () => {
      cancelAnimation(auraPulse);
    };
  }, [auraPulse, visible]);

  const moonGlowStyle = useAnimatedStyle(() => ({
    opacity: 0.78 + 0.22 * auraPulse.value,
    transform: [{ scale: 0.96 + 0.08 * auraPulse.value }],
  }));

  if (!prompt || !visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <View style={styles.backdrop}>
        <LinearGradient
          colors={['#060706', '#0A0C0B', '#060807']}
          locations={[0, 0.45, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.card}
        >
          {/* Top Celestial Night Sky Zone: Animated Twinkling Stars + Full Moon */}
          <View style={styles.skyStage}>
            {NIGHT_STARS.map((star) => (
              <TwinklingStar key={star.id} star={star} />
            ))}

            {/* Soft breathing radial glow behind moon */}
            <Animated.View pointerEvents="none" style={[styles.moonAuraWrap, moonGlowStyle]}>
              <Svg width={194} height={194} viewBox="0 0 194 194">
                <Defs>
                  <RadialGradient id="moonHalo" cx="50%" cy="50%" rx="50%" ry="50%">
                    <Stop offset="0%" stopColor="#F2F4F1" stopOpacity="0.48" />
                    <Stop offset="48%" stopColor="#DCE2DD" stopOpacity="0.22" />
                    <Stop offset="76%" stopColor="#B8C2BC" stopOpacity="0.06" />
                    <Stop offset="100%" stopColor="#060706" stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="194" height="194" fill="url(#moonHalo)" />
              </Svg>
            </Animated.View>

            {/* Borderless Circular Full Moon */}
            <View style={styles.moonFrame} pointerEvents="none">
              <Image
                source={SLEEP_MOON_IMAGE}
                style={styles.moonImage}
                contentFit="contain"
              />
            </View>
          </View>

          {/* Badge: SLEEP DETECTED */}
          <View style={styles.badge}>
            <Moon size={12} color="#F4F2EC" fill="#F4F2EC" style={{ marginRight: 7 }} />
            <Text style={styles.badgeText}>SLEEP DETECTED</Text>
          </View>

          {/* Hero Question Headline (Instrument Serif) */}
          <Text style={styles.title}>
            Were you asleep from {prompt.bedtimeFormatted} to {prompt.wakeTimeFormatted}?
          </Text>

          <Text style={styles.subtitle}>
            Zero doomscrolling for {prompt.durationFormatted}. Ready to log those Zzzs?
          </Text>

          {/* 3-Column Metrics Strip */}
          <View style={styles.metricsStrip}>
            <View style={styles.metricCol}>
              <Text style={styles.metricVal} numberOfLines={1}>
                {prompt.bedtimeFormatted}
              </Text>
              <Text style={styles.metricLbl}>BEDTIME</Text>
            </View>

            <View style={styles.metricDivider} />

            <View style={styles.metricCol}>
              <Text style={styles.metricVal} numberOfLines={1}>
                {prompt.durationFormatted}
              </Text>
              <Text style={styles.metricLbl}>DETECTED</Text>
            </View>

            <View style={styles.metricDivider} />

            <View style={styles.metricCol}>
              <Text style={[styles.metricVal, styles.metricRecoveryVal]} numberOfLines={1}>
                ~{prompt.estimatedRecoveryScore}%
              </Text>
              <Text style={styles.metricLbl}>RECOVERY</Text>
            </View>
          </View>

          {/* Action Buttons: HealthFreak Frosted GlassButton */}
          <View style={styles.actionsRow}>
            <View style={styles.dismissFlex}>
              <GlassButton
                title="No, Ignore"
                titleColor="#FFFDF9"
                onPress={onDismiss}
                height={48}
                borderRadius={999}
                textStyle={styles.glassBtnLabel}
              />
            </View>
            <View style={styles.confirmFlex}>
              <GlassButton
                title="Yes, I Was Asleep"
                titleColor="#9BE0B0"
                icon={<CheckCircle2 size={16} color="#9BE0B0" strokeWidth={2.2} />}
                onPress={onConfirm}
                height={48}
                borderRadius={999}
                textStyle={styles.glassBtnLabelBold}
              />
            </View>
          </View>
        </LinearGradient>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 3, 2, 0.90)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 392,
    borderRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.65,
    shadowRadius: 32,
    elevation: 22,
    overflow: 'hidden',
  },
  skyStage: {
    height: 150,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 6,
  },
  starWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moonAuraWrap: {
    position: 'absolute',
    width: 194,
    height: 194,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moonFrame: {
    width: 114,
    height: 114,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moonImage: {
    width: 114,
    height: 114,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: 'rgba(16, 20, 17, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 16,
  },
  badgeText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    letterSpacing: 1.5,
    color: '#D5E0D7',
  },
  title: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.4,
    color: '#F4F2EC',
    textAlign: 'center',
    marginBottom: 10,
    paddingHorizontal: 4,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13.5,
    color: '#9BA69E',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
    paddingHorizontal: 6,
  },
  metricsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
    paddingVertical: 4,
  },
  metricCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  metricVal: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    color: '#F4F2EC',
    lineHeight: 26,
    includeFontPadding: false,
  },
  metricRecoveryVal: {
    color: '#9BE0B0',
  },
  metricLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    letterSpacing: 1.2,
    color: '#7E8A82',
    marginTop: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dismissFlex: {
    flex: 1,
  },
  confirmFlex: {
    flex: 1.35,
  },
  glassBtnLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: Platform.OS === 'web' ? 14 : 13.5,
  },
  glassBtnLabelBold: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: Platform.OS === 'web' ? 14 : 13.5,
  },
});

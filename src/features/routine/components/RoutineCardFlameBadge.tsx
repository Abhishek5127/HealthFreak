import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  SharedValue,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Defs,
  Ellipse,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
} from 'react-native-svg';
import { Typography } from '../../../theme/typography';

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface RoutineCardFlameBadgeProps {
  streak: number;
  fulfilledToday: boolean;
  editProgressSv: SharedValue<number>;
  cardIndex: number;
  expandedAnchorSv: SharedValue<number>;
  waterOpenSv: SharedValue<number>;
}

/**
 * Duolingo-styled streak flame badge with continuous 60fps wave-morphing
 * bezier flame tongues, rising ember teardrops, and the card's streak number inside.
 */
export const RoutineCardFlameBadge: React.FC<RoutineCardFlameBadgeProps> = ({
  streak,
  fulfilledToday,
  editProgressSv,
  cardIndex,
  expandedAnchorSv,
  waterOpenSv,
}) => {
  const isLit = fulfilledToday || streak > 0;
  const displayValue = streak > 0 ? streak : fulfilledToday ? 1 : 0;

  // Continuous seamless 0 -> 1 phase clock (avoids ping-pong velocity stops)
  const flameClock = useSharedValue(((cardIndex % 7) * 0.14) % 1);
  const sparkASv = useSharedValue(0);
  const sparkBSv = useSharedValue(0);
  const popSv = useSharedValue(1);

  useEffect(() => {
    const startPhase = ((cardIndex % 7) * 0.14) % 1;
    flameClock.value = startPhase;
    flameClock.value = withRepeat(
      withTiming(startPhase + 1, {
        duration: isLit ? 1450 : 2100,
        easing: Easing.linear,
      }),
      -1,
      false
    );

    sparkASv.value = withRepeat(
      withTiming(1, {
        duration: isLit ? 1180 : 1700,
        easing: Easing.out(Easing.cubic),
      }),
      -1,
      false
    );
    sparkBSv.value = withDelay(
      isLit ? 560 : 820,
      withRepeat(
        withTiming(1, {
          duration: isLit ? 1320 : 1850,
          easing: Easing.out(Easing.cubic),
        }),
        -1,
        false
      )
    );
  }, [cardIndex, flameClock, isLit, sparkASv, sparkBSv]);

  useEffect(() => {
    if (isLit) {
      popSv.value = withSequence(
        withSpring(1.22, { damping: 8, stiffness: 280 }),
        withSpring(1, { damping: 12, stiffness: 210 })
      );
    }
  }, [displayValue, isLit, popSv]);

  const containerAnimStyle = useAnimatedStyle(() => {
    const ep = editProgressSv.value;
    const isExpandedSelf = expandedAnchorSv.value === cardIndex ? waterOpenSv.value : 0;
    const editFade = interpolate(ep, [0, 0.25], [1, 0], Extrapolation.CLAMP);
    const expandFade = interpolate(isExpandedSelf, [0, 0.25], [1, 0], Extrapolation.CLAMP);
    return {
      opacity: editFade * expandFade,
      transform: [
        { scale: interpolate(ep, [0, 0.3], [1, 0.72], Extrapolation.CLAMP) * popSv.value },
      ],
    };
  }, [cardIndex]);

  // Layer 1: Outer Duolingo Scarlet silhouette undulating like real upward fire waves
  const outerFlameProps = useAnimatedProps(() => {
    const t = flameClock.value * Math.PI * 2;
    const amp = isLit ? 1.0 : 0.76;

    const wLower = Math.sin(t + 2.2) * amp;
    const wMid = Math.sin(t + 1.05) * amp;
    const wUpper = (Math.sin(t) * 0.72 + Math.sin(2 * t + 0.55) * 0.28) * amp;
    const wStretch = (Math.cos(2 * t + 0.3) * 0.55 + Math.sin(t + 1.4) * 0.45) * amp;
    const wLeft = (Math.sin(t + 2.45) * 0.68 + Math.cos(2 * t + 0.85) * 0.32) * amp;

    const topX = 35.8 + wUpper * 4.4;
    const topY = 8.4 + wStretch * 3.1;
    const notchX = 23.2 + wLeft * 2.3;
    const notchY = 30.0 - wMid * 2.4;
    const lPeakX = 14.5 + wLeft * 3.3;
    const lPeakY = 21.4 + Math.cos(t + 1.8) * amp * 2.5;

    const d = [
      `M 32.0 71.2`,
      `C ${(45.0 + wLower * 1.3).toFixed(2)} 71.2, ${(54.4 + wLower * 1.7).toFixed(2)} 61.8, ${(54.0 + wMid * 1.6).toFixed(2)} 48.2`,
      `C ${(53.6 + wMid * 2.1).toFixed(2)} ${(35.2 + wStretch * 0.9).toFixed(2)}, ${(45.8 - wUpper * 2.5).toFixed(2)} ${(18.8 + wStretch * 1.4).toFixed(2)}, ${topX.toFixed(2)} ${topY.toFixed(2)}`,
      `C ${(topX - 3.6).toFixed(2)} ${(topY - 0.6).toFixed(2)}, ${(27.6 + wMid * 1.5).toFixed(2)} ${(21.2 - wMid * 1.6).toFixed(2)}, ${notchX.toFixed(2)} ${notchY.toFixed(2)}`,
      `C ${(20.4 + wLeft * 1.8).toFixed(2)} ${(25.4 - wMid * 0.9).toFixed(2)}, ${(17.2 + wLeft * 2.7).toFixed(2)} ${(18.6 - wStretch * 1.0).toFixed(2)}, ${lPeakX.toFixed(2)} ${lPeakY.toFixed(2)}`,
      `C ${(11.4 + wLeft * 2.0).toFixed(2)} ${(24.2 + wMid * 0.7).toFixed(2)}, ${(9.4 + wLower * 1.7).toFixed(2)} 38.2, ${(9.8 + wLower * 1.4).toFixed(2)} 49.0`,
      `C ${(10.2 + wLower * 1.1).toFixed(2)} 62.2, ${(19.4 + wLower * 0.7).toFixed(2)} 71.2, 32.0 71.2 Z`,
    ].join(' ');

    return { d };
  }, [isLit]);

  // Subtle dark crimson base crescent keeping depth synchronized
  const baseShadowArcProps = useAnimatedProps(() => {
    const t = flameClock.value * Math.PI * 2;
    const amp = isLit ? 1.0 : 0.76;
    const wLower = Math.sin(t + 2.2) * amp;
    const d = `M ${(15.2 + wLower * 1.0).toFixed(2)} 57.6 C 20.2 64.4, 25.8 66.8, 32.0 66.8 C 38.4 66.8, 44.2 64.2, ${(49.0 + wLower * 1.0).toFixed(2)} 57.2 C 45.4 65.0, 39.2 68.8, 32.0 68.8 C 24.6 68.8, 18.4 64.8, ${(15.2 + wLower * 1.0).toFixed(2)} 57.6 Z`;
    return { d };
  }, [isLit]);

  // Layer 2: Inner Amber-Tangerine Tongue leading in phase for real independent fire licking
  const innerFlameProps = useAnimatedProps(() => {
    const t = flameClock.value * Math.PI * 2 + 0.85;
    const amp = isLit ? 1.05 : 0.78;

    const wLower = Math.sin(t + 2.0) * amp;
    const wMid = Math.sin(t + 0.9) * amp;
    const wUpper = (Math.sin(t) * 0.65 + Math.cos(2 * t + 0.4) * 0.35) * amp;
    const wStretch = (Math.sin(2 * t + 0.8) * 0.55 + Math.cos(t + 0.3) * 0.45) * amp;
    const wLeft = (Math.cos(t + 1.4) * 0.68 + Math.sin(2 * t) * 0.32) * amp;

    const topX = 35.6 + wUpper * 3.8;
    const topY = 17.6 + wStretch * 3.0;
    const notchX = 25.8 + wLeft * 2.1;
    const notchY = 34.4 - wMid * 2.2;
    const lPeakX = 18.2 + wLeft * 2.9;
    const lPeakY = 27.6 + Math.sin(t + 1.9) * amp * 2.4;

    const d = [
      `M 32.0 65.4`,
      `C ${(41.6 + wLower * 1.1).toFixed(2)} 65.4, ${(48.8 + wLower * 1.4).toFixed(2)} 58.6, ${(48.6 + wMid * 1.4).toFixed(2)} 48.2`,
      `C ${(48.4 + wMid * 1.7).toFixed(2)} ${(38.4 + wStretch * 0.8).toFixed(2)}, ${(42.6 - wUpper * 2.1).toFixed(2)} ${(26.0 + wStretch * 1.2).toFixed(2)}, ${topX.toFixed(2)} ${topY.toFixed(2)}`,
      `C ${(topX - 3.0).toFixed(2)} ${(topY - 0.5).toFixed(2)}, ${(29.4 + wMid * 1.4).toFixed(2)} ${(27.6 - wMid * 1.5).toFixed(2)}, ${notchX.toFixed(2)} ${notchY.toFixed(2)}`,
      `C ${(23.8 + wLeft * 1.4).toFixed(2)} ${(30.4 - wMid * 0.8).toFixed(2)}, ${(20.6 + wLeft * 2.1).toFixed(2)} ${(25.0 - wStretch * 0.9).toFixed(2)}, ${lPeakX.toFixed(2)} ${lPeakY.toFixed(2)}`,
      `C ${(16.2 + wLeft * 1.6).toFixed(2)} ${(30.8 + wMid * 0.6).toFixed(2)}, ${(15.2 + wLower * 1.3).toFixed(2)} 40.4, ${(15.6 + wLower * 1.1).toFixed(2)} 48.4`,
      `C ${(16.0 + wLower * 0.9).toFixed(2)} 58.8, ${(22.6 + wLower * 0.6).toFixed(2)} 65.4, 32.0 65.4 Z`,
    ].join(' ');

    return { d };
  }, [isLit]);

  // Layer 3: Glossy upper flame specular sheen tracking the inner flame crests
  const glossySheenProps = useAnimatedProps(() => {
    const t = flameClock.value * Math.PI * 2 + 0.85;
    const amp = isLit ? 1.05 : 0.78;
    const wMid = Math.sin(t + 0.9) * amp;
    const wUpper = (Math.sin(t) * 0.65 + Math.cos(2 * t + 0.4) * 0.35) * amp;
    const wStretch = (Math.sin(2 * t + 0.8) * 0.55 + Math.cos(t + 0.3) * 0.45) * amp;
    const wLeft = (Math.cos(t + 1.4) * 0.68 + Math.sin(2 * t) * 0.32) * amp;

    const topX = 35.8 + wUpper * 3.2;
    const topY = 20.6 + wStretch * 2.6;
    const notchX = 25.6 + wLeft * 1.9;
    const notchY = 35.8 - wMid * 1.9;

    const d = [
      `M ${topX.toFixed(2)} ${topY.toFixed(2)}`,
      `C ${(40.6 - wUpper * 1.2).toFixed(2)} ${(27.2 + wStretch).toFixed(2)}, ${(43.2 + wMid * 1.2).toFixed(2)} 33.4, ${(43.8 + wMid).toFixed(2)} 39.2`,
      `C 37.2 37.0, 29.6 37.4, ${(21.6 + wLeft).toFixed(2)} 39.6`,
      `C ${(20.4 + wLeft * 1.4).toFixed(2)} 36.2, ${(20.2 + wLeft * 1.8).toFixed(2)} 32.8, ${(21.0 + wLeft * 2.2).toFixed(2)} ${(29.8 + Math.sin(t + 1.9) * amp * 1.8).toFixed(2)}`,
      `L ${notchX.toFixed(2)} ${notchY.toFixed(2)} Z`,
    ].join(' ');

    return { d };
  }, [isLit]);

  // Layer 4: Plump White Core Teardrop flickering gently at tip while keeping number centered
  const whiteTeardropProps = useAnimatedProps(() => {
    const t = flameClock.value * Math.PI * 2 + 1.45;
    const amp = isLit ? 0.9 : 0.6;
    const tipX = 32.0 + Math.sin(t) * amp * 2.2;
    const tipY = 35.0 + Math.cos(2 * t + 0.5) * amp * 1.6;
    const cheekShift = Math.sin(t + 1.1) * amp * 0.7;

    const d = [
      `M ${tipX.toFixed(2)} ${tipY.toFixed(2)}`,
      `C ${(tipX + 1.5).toFixed(2)} ${tipY.toFixed(2)}, ${(35.0 + cheekShift).toFixed(2)} 36.6, ${(36.8 + cheekShift).toFixed(2)} 38.6`,
      `C ${(42.2 + cheekShift).toFixed(2)} 44.6, 44.8 49.0, 44.8 53.6`,
      `C 44.8 59.8, 39.2 64.2, 32.0 64.2`,
      `C 24.8 64.2, 19.2 59.8, 19.2 53.6`,
      `C 19.2 49.0, ${(21.8 - cheekShift).toFixed(2)} 44.6, ${(27.2 - cheekShift).toFixed(2)} 38.6`,
      `C ${(29.0 - cheekShift).toFixed(2)} 36.6, ${(tipX - 1.5).toFixed(2)} ${tipY.toFixed(2)}, ${tipX.toFixed(2)} ${tipY.toFixed(2)} Z`,
    ].join(' ');

    return { d };
  }, [isLit]);

  const glowAnimStyle = useAnimatedStyle(() => {
    const pulse = 0.5 + 0.5 * Math.sin(flameClock.value * Math.PI * 2);
    return {
      opacity: (isLit ? 0.32 : 0.16) + pulse * (isLit ? 0.18 : 0.08),
      transform: [{ scale: 0.92 + pulse * 0.14 }],
    };
  }, [isLit]);

  const groundShadowAnimStyle = useAnimatedStyle(() => {
    const pulse = Math.sin(flameClock.value * Math.PI * 4);
    return {
      opacity: isLit ? 0.44 : 0.28,
      transform: [{ scaleX: 1 - pulse * 0.07 }],
    };
  }, [isLit]);

  const sparkAAnimStyle = useAnimatedStyle(() => {
    const p = sparkASv.value;
    return {
      opacity: interpolate(p, [0, 0.16, 0.72, 1], [0, isLit ? 0.98 : 0.55, 0.65, 0]),
      transform: [
        { translateY: interpolate(p, [0, 1], [6, -12]) },
        { translateX: Math.sin(p * Math.PI * 2) * 3.2 },
        { scale: interpolate(p, [0, 0.24, 1], [0.45, 1.05, 0.22]) },
      ],
    };
  }, [isLit]);

  const sparkBAnimStyle = useAnimatedStyle(() => {
    const p = sparkBSv.value;
    return {
      opacity: interpolate(p, [0, 0.2, 0.75, 1], [0, isLit ? 0.92 : 0.5, 0.55, 0]),
      transform: [
        { translateY: interpolate(p, [0, 1], [7, -10]) },
        { translateX: -Math.sin(p * Math.PI * 2) * 3.4 },
        { scale: interpolate(p, [0, 0.28, 1], [0.4, 0.95, 0.2]) },
      ],
    };
  }, [isLit]);

  const outerGradId = `duoRealOuter_${cardIndex}`;
  const innerGradId = `duoRealInner_${cardIndex}`;

  return (
    <Animated.View pointerEvents="none" style={[styles.wrap, containerAnimStyle]}>
      {/* Soft warm fire glow behind flame */}
      <Animated.View
        style={[
          styles.fireHalo,
          !isLit && styles.fireHaloCalm,
          glowAnimStyle,
        ]}
      />

      {/* Oval Duolingo ground cast shadow */}
      <Animated.View style={[styles.groundShadowWrap, groundShadowAnimStyle]}>
        <Svg width={38} height={10} viewBox="0 0 38 10">
          <Ellipse
            cx="19"
            cy="5"
            rx="16"
            ry="4"
            fill={isLit ? '#7C1D22' : '#572824'}
          />
        </Svg>
      </Animated.View>

      {/* Rising detached mini flame sparks */}
      <Animated.View style={[styles.sparkTeardropA, sparkAAnimStyle]}>
        <Svg width={7} height={9} viewBox="0 0 10 13">
          <Path
            d="M 5 0.5 C 7.8 4.4, 9.2 6.6, 9.2 8.6 C 9.2 10.9, 7.3 12.5, 5 12.5 C 2.7 12.5, 0.8 10.9, 0.8 8.6 C 0.8 6.6, 2.2 4.4, 5 0.5 Z"
            fill="#FFD60A"
          />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.sparkTeardropB, sparkBAnimStyle]}>
        <Svg width={6} height={8} viewBox="0 0 10 13">
          <Path
            d="M 5 0.5 C 7.8 4.4, 9.2 6.6, 9.2 8.6 C 9.2 10.9, 7.3 12.5, 5 12.5 C 2.7 12.5, 0.8 10.9, 0.8 8.6 C 0.8 6.6, 2.2 4.4, 5 0.5 Z"
            fill="#FF8A1E"
          />
        </Svg>
      </Animated.View>

      {/* Unified Live Morphing Duolingo Flame SVG */}
      <View style={styles.svgStage}>
        <Svg width={46} height={58} viewBox="0 0 64 80">
          <Defs>
            <SvgLinearGradient id={outerGradId} x1="0.35" y1="0" x2="0.6" y2="1">
              <Stop offset="0%" stopColor={isLit ? '#FF3226' : '#FF5A4E'} />
              <Stop offset="55%" stopColor={isLit ? '#FF1E1A' : '#EF3A34'} />
              <Stop offset="100%" stopColor={isLit ? '#DF1117' : '#C92A2A'} />
            </SvgLinearGradient>
            <SvgLinearGradient id={innerGradId} x1="0.35" y1="0" x2="0.65" y2="1">
              <Stop offset="0%" stopColor={isLit ? '#FFCC00' : '#FFB74D'} />
              <Stop offset="48%" stopColor={isLit ? '#FF8800' : '#FF8F38'} />
              <Stop offset="100%" stopColor={isLit ? '#FF4518' : '#F4511E'} />
            </SvgLinearGradient>
          </Defs>

          {/* Outer undulating crimson flame silhouette */}
          <AnimatedPath animatedProps={outerFlameProps} fill={`url(#${outerGradId})`} />

          {/* Lower crimson bowl depth */}
          <AnimatedPath
            animatedProps={baseShadowArcProps}
            fill={isLit ? '#AF0E16' : '#9B1C1C'}
            opacity={0.52}
          />

          {/* Independent out-of-phase licking inner orange flame */}
          <AnimatedPath animatedProps={innerFlameProps} fill={`url(#${innerGradId})`} />

          {/* Glossy cartoon flame sheen */}
          <AnimatedPath
            animatedProps={glossySheenProps}
            fill="#FFF7D6"
            opacity={isLit ? 0.34 : 0.24}
          />

          {/* Glowing white core droplet cradling the streak count */}
          <AnimatedPath
            animatedProps={whiteTeardropProps}
            fill={isLit ? '#FFFFFF' : '#FFF8F3'}
          />
        </Svg>

        {/* Crisp Duolingo Streak Number Centered Inside the White Teardrop */}
        <View style={styles.numberOverlay}>
          <Text
            style={[
              styles.streakNumber,
              !isLit && styles.streakNumberPending,
              displayValue >= 10 && styles.streakNumberCompact,
              displayValue >= 100 && styles.streakNumberTiny,
            ]}
            numberOfLines={1}
          >
            {displayValue}
          </Text>
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: -18,
    right: -11,
    zIndex: 85,
    width: 48,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fireHalo: {
    position: 'absolute',
    top: 14,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FF5E1A',
  },
  fireHaloCalm: {
    backgroundColor: '#FF784E',
  },
  groundShadowWrap: {
    position: 'absolute',
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  svgStage: {
    width: 46,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkTeardropA: {
    position: 'absolute',
    top: 4,
    right: 11,
  },
  sparkTeardropB: {
    position: 'absolute',
    top: 10,
    left: 10,
  },
  numberOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 11.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakNumber: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12,
    lineHeight: 14,
    color: '#D91B18',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  streakNumberCompact: {
    fontSize: 10,
    lineHeight: 12,
  },
  streakNumberTiny: {
    fontSize: 8.5,
    lineHeight: 10,
  },
  streakNumberPending: {
    color: '#C2410C',
  },
});

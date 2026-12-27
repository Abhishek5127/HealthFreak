import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, Image } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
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
  Circle as SvgCircle,
  Defs,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
} from 'react-native-svg';
import {
  Camera,
  Check,
  ChevronRight,
  Flame,
  Moon,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react-native';
import { Typography } from '../../../theme/typography';
import { Colors } from '../../../theme/colors';
import { GlassButton } from '../../../components/common/GlassButton';

export type ShowcaseVariantId = '1' | '2' | '3';

const NUTRITION_VARIANT_STORAGE_KEY = 'HEALTHFREAK_DEBUG_NUTRITION_VARIANT_V1';
const DERMAL_VARIANT_STORAGE_KEY = 'HEALTHFREAK_DEBUG_DERMAL_VARIANT_V1';

const AnimatedSvgCircle = Animated.createAnimatedComponent(SvgCircle);

/* -------------------------------------------------------------------------- */
/* Shared Animated Micro-Primitives (Rules-of-Hooks Clean)                    */
/* -------------------------------------------------------------------------- */

function usePersistedVariant(storageKey: string): [ShowcaseVariantId, (next: ShowcaseVariantId) => void] {
  const [variant, setVariant] = useState<ShowcaseVariantId>('1');

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey)
      .then((saved) => {
        if (!active) return;
        if (saved === '1' || saved === '2' || saved === '3') {
          setVariant(saved);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [storageKey]);

  const selectVariant = (next: ShowcaseVariantId) => {
    setVariant(next);
    AsyncStorage.setItem(storageKey, next).catch(() => {});
  };

  return [variant, selectVariant];
}

interface VariantTogglePillRowProps {
  active: ShowcaseVariantId;
  options: { id: ShowcaseVariantId; label: string }[];
  onSelect: (id: ShowcaseVariantId) => void;
  accentColor?: string;
}

const VariantTogglePillRow: React.FC<VariantTogglePillRowProps> = ({
  active,
  options,
  onSelect,
  accentColor = '#7AE69E',
}) => (
  <View style={styles.variantBar}>
    <Text style={styles.variantBarEyebrow}>STYLE</Text>
    <View style={styles.variantPillsRow}>
      {options.map((opt) => {
        const isActive = opt.id === active;
        return (
          <Pressable
            key={opt.id}
            onPress={() => onSelect(opt.id)}
            style={({ pressed }) => [
              styles.variantPill,
              isActive && {
                backgroundColor: `${accentColor}20`,
                borderColor: `${accentColor}88`,
              },
              pressed && { opacity: 0.78 },
            ]}
          >
            <Text
              style={[
                styles.variantPillText,
                isActive && { color: accentColor, fontFamily: Typography.fontFamilies.sansBold },
              ]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  </View>
);

const ShimmerSweepOverlay: React.FC<{
  widthEstimate?: number;
  tintColor?: string;
  durationMs?: number;
}> = ({ widthEstimate = 240, tintColor = 'rgba(255,255,255,0.22)', durationMs = 2600 }) => {
  const offset = useSharedValue(-0.35);

  useEffect(() => {
    cancelAnimation(offset);
    offset.value = -0.35;
    offset.value = withRepeat(
      withSequence(
        withTiming(1.25, { duration: durationMs, easing: Easing.inOut(Easing.ease) }),
        withDelay(900, withTiming(-0.35, { duration: 0 }))
      ),
      -1,
      false
    );
    return () => cancelAnimation(offset);
  }, [offset, durationMs]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value * widthEstimate }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.shimmerBeamWrap, animatedStyle]}>
      <LinearGradient
        colors={['transparent', tintColor, 'transparent']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.shimmerBeamGradient}
      />
    </Animated.View>
  );
};

interface AnimatedMacroBarProps {
  label: string;
  current: number;
  target: number;
  pct: number;
  color: string;
  compact?: boolean;
}

const AnimatedMacroBar: React.FC<AnimatedMacroBarProps> = ({
  label,
  current,
  target,
  pct,
  color,
  compact = false,
}) => {
  const clamped = Math.max(0, Math.min(100, pct));
  const fillProgress = useSharedValue(clamped);

  useEffect(() => {
    fillProgress.value = withTiming(clamped, {
      duration: 680,
      easing: Easing.out(Easing.cubic),
    });
  }, [clamped, fillProgress]);

  const barStyle = useAnimatedStyle(() => ({
    width: `${Math.max(4, fillProgress.value)}%`,
  }));

  return (
    <View style={compact ? styles.macroItemCompact : styles.macroItem}>
      <View style={styles.macroLabelRow}>
        <View style={styles.macroTitleRow}>
          <View style={[styles.macroDot, { backgroundColor: color }]} />
          <Text style={styles.macroName}>{label}</Text>
        </View>
        <Text style={styles.macroNumbers}>
          {current}
          <Text style={styles.macroTarget}>/{target}g</Text>
        </Text>
      </View>
      <View style={styles.macroTrack}>
        <Animated.View style={[styles.macroFill, { backgroundColor: color }, barStyle]}>
          <ShimmerSweepOverlay widthEstimate={160} tintColor="rgba(255,255,255,0.34)" durationMs={2800} />
        </Animated.View>
      </View>
    </View>
  );
};

const RadarPulseRing: React.FC<{
  size: number;
  color: string;
  delayMs: number;
  durationMs?: number;
}> = ({ size, color, delayMs, durationMs = 2400 }) => {
  const progress = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(progress);
    progress.value = 0;
    progress.value = withDelay(
      delayMs,
      withRepeat(
        withTiming(1, { duration: durationMs, easing: Easing.out(Easing.quad) }),
        -1,
        false
      )
    );
    return () => cancelAnimation(progress);
  }, [delayMs, durationMs, progress]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.62 + progress.value * 0.86 }],
    opacity: (1 - progress.value) * 0.58,
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1.4,
          borderColor: color,
        },
        ringStyle,
      ]}
    />
  );
};

const FloatingDewParticle: React.FC<{
  leftPct: number;
  size: number;
  delayMs: number;
  durationMs: number;
  color: string;
  risePx?: number;
}> = ({ leftPct, size, delayMs, durationMs, color, risePx = 72 }) => {
  const phase = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(phase);
    phase.value = 0;
    phase.value = withDelay(
      delayMs,
      withRepeat(
        withTiming(1, { duration: durationMs, easing: Easing.inOut(Easing.sin) }),
        -1,
        false
      )
    );
    return () => cancelAnimation(phase);
  }, [delayMs, durationMs, phase]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -phase.value * risePx },
      { scale: 0.75 + Math.sin(phase.value * Math.PI) * 0.4 },
    ],
    opacity: Math.sin(phase.value * Math.PI) * 0.65,
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          bottom: 12,
          left: `${leftPct}%`,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        },
        animStyle,
      ]}
    />
  );
};

interface AnimatedRingCircleProps {
  cx: number;
  cy: number;
  radius: number;
  strokeWidth: number;
  pct: number;
  color: string;
  trackColor?: string;
}

const AnimatedRingCircle: React.FC<AnimatedRingCircleProps> = ({
  cx,
  cy,
  radius,
  strokeWidth,
  pct,
  color,
  trackColor = 'rgba(255,255,255,0.08)',
}) => {
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, pct));
  const progress = useSharedValue(clamped);

  useEffect(() => {
    progress.value = withTiming(clamped, {
      duration: 820,
      easing: Easing.out(Easing.cubic),
    });
  }, [clamped, progress]);

  const animatedProps = useAnimatedProps(() => {
    // Keep a small crisp arc lead at 0% so concentric geometries always show life.
    const visibleFraction = Math.max(0.035, progress.value / 100);
    return {
      strokeDashoffset: circumference * (1 - visibleFraction),
    };
  });

  return (
    <>
      <SvgCircle
        cx={cx}
        cy={cy}
        r={radius}
        stroke={trackColor}
        strokeWidth={strokeWidth}
        fill="transparent"
      />
      <AnimatedSvgCircle
        cx={cx}
        cy={cy}
        r={radius}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeDasharray={circumference}
        strokeLinecap="round"
        fill="transparent"
        rotation={-90}
        originX={cx}
        originY={cy}
        animatedProps={animatedProps}
      />
    </>
  );
};

interface AnimatedLiquidWaveLayerProps {
  levelPct: number;
  primaryColor: string;
  secondaryColor: string;
  gradientIdPrefix: string;
  amplitude?: 'gentle' | 'rich';
}

const WAVE_STRIP_WIDTH = 640;
const WAVE_PERIOD = 320;

const AnimatedLiquidWaveLayer: React.FC<AnimatedLiquidWaveLayerProps> = ({
  levelPct,
  primaryColor,
  secondaryColor,
  gradientIdPrefix,
  amplitude = 'gentle',
}) => {
  const clamped = Math.max(10, Math.min(98, levelPct));
  const heightSv = useSharedValue(clamped);
  const driftA = useSharedValue(0);
  const driftB = useSharedValue(0);

  useEffect(() => {
    heightSv.value = withSpring(clamped, {
      damping: 15,
      stiffness: 95,
      mass: 0.9,
    });
  }, [clamped, heightSv]);

  useEffect(() => {
    cancelAnimation(driftA);
    cancelAnimation(driftB);
    driftA.value = 0;
    driftB.value = -WAVE_PERIOD;

    driftA.value = withRepeat(
      withTiming(-WAVE_PERIOD, { duration: 4800, easing: Easing.linear }),
      -1,
      false
    );
    driftB.value = withRepeat(
      withTiming(0, { duration: 6400, easing: Easing.linear }),
      -1,
      false
    );
    return () => {
      cancelAnimation(driftA);
      cancelAnimation(driftB);
    };
  }, [driftA, driftB]);

  const containerStyle = useAnimatedStyle(() => ({
    height: `${heightSv.value}%`,
  }));

  const waveStyleA = useAnimatedStyle(() => ({
    transform: [{ translateX: driftA.value }],
  }));

  const waveStyleB = useAnimatedStyle(() => ({
    transform: [{ translateX: driftB.value }],
  }));

  const crestY = amplitude === 'rich' ? 14 : 9;
  const troughY = amplitude === 'rich' ? 2 : 5;
  const midY = (crestY + troughY) / 2;

  const wavePathA = `M 0 ${midY} Q 80 ${troughY} 160 ${midY} T 320 ${midY} Q 400 ${troughY} 480 ${midY} T 640 ${midY} L 640 220 L 0 220 Z`;
  const wavePathB = `M 0 ${midY + 2} Q 80 ${crestY + 2} 160 ${midY + 2} T 320 ${midY + 2} Q 400 ${crestY + 2} 480 ${midY + 2} T 640 ${midY + 2} L 640 220 L 0 220 Z`;

  return (
    <Animated.View pointerEvents="none" style={[styles.liquidTankBottom, containerStyle]}>
      <Animated.View style={[styles.liquidWaveTrack, waveStyleB]}>
        <Svg width={WAVE_STRIP_WIDTH} height={220} viewBox={`0 0 ${WAVE_STRIP_WIDTH} 220`}>
          <Defs>
            <SvgLinearGradient id={`${gradientIdPrefix}GradB`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={secondaryColor} stopOpacity="0.45" />
              <Stop offset="1" stopColor={secondaryColor} stopOpacity="0.08" />
            </SvgLinearGradient>
          </Defs>
          <Path d={wavePathB} fill={`url(#${gradientIdPrefix}GradB)`} />
        </Svg>
      </Animated.View>

      <Animated.View style={[styles.liquidWaveTrack, waveStyleA]}>
        <Svg width={WAVE_STRIP_WIDTH} height={220} viewBox={`0 0 ${WAVE_STRIP_WIDTH} 220`}>
          <Defs>
            <SvgLinearGradient id={`${gradientIdPrefix}GradA`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={primaryColor} stopOpacity="0.32" />
              <Stop offset="1" stopColor={primaryColor} stopOpacity="0.06" />
            </SvgLinearGradient>
          </Defs>
          <Path d={wavePathA} fill={`url(#${gradientIdPrefix}GradA)`} />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
};

/* -------------------------------------------------------------------------- */
/* SECTION A: NUTRITION & MACROS — 3 ANIMATED VARIANTS                        */
/* -------------------------------------------------------------------------- */

export interface NutritionShowcaseProps {
  caloriesTotal: number;
  caloriesTarget: number;
  proteinTotal: number;
  proteinTarget: number;
  carbsTotal: number;
  carbsTarget: number;
  fatTotal: number;
  fatTarget: number;
  caloriePct: number;
  proteinPct: number;
  carbsPct: number;
  fatsPct: number;
  foodScanUri: string;
  onOpenBreakdown: () => void;
  onOpenScanner: () => void;
}

const NUTRITION_VARIANT_OPTIONS: { id: ShowcaseVariantId; label: string }[] = [
  { id: '1', label: '1 · Scanner HUD' },
  { id: '2', label: '2 · Fuel Waves' },
  { id: '3', label: '3 · Macro Rings' },
];

const ScannerLaserReticle: React.FC<{
  foodScanUri: string;
  onPress: () => void;
}> = ({ foodScanUri, onPress }) => {
  const beamY = useSharedValue(6);
  const bracketPulse = useSharedValue(1);
  const liveDotOpacity = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(beamY);
    cancelAnimation(bracketPulse);
    cancelAnimation(liveDotOpacity);

    beamY.value = 8;
    beamY.value = withRepeat(
      withSequence(
        withTiming(78, { duration: 1550, easing: Easing.inOut(Easing.sin) }),
        withTiming(8, { duration: 1550, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );

    bracketPulse.value = withRepeat(
      withSequence(
        withTiming(1.045, { duration: 1300, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.985, { duration: 1300, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );

    liveDotOpacity.value = withRepeat(
      withSequence(
        withTiming(0.28, { duration: 750 }),
        withTiming(1, { duration: 750 })
      ),
      -1,
      true
    );

    return () => {
      cancelAnimation(beamY);
      cancelAnimation(bracketPulse);
      cancelAnimation(liveDotOpacity);
    };
  }, [beamY, bracketPulse, liveDotOpacity]);

  const beamStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: beamY.value }],
  }));

  const frameStyle = useAnimatedStyle(() => ({
    transform: [{ scale: bracketPulse.value }],
  }));

  const dotStyle = useAnimatedStyle(() => ({
    opacity: liveDotOpacity.value,
  }));

  return (
    <Pressable
      onPress={(e) => {
        e.stopPropagation();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel="Scan Meal"
      style={({ pressed }) => [
        styles.hudScannerBox,
        pressed && { opacity: 0.84, transform: [{ scale: 0.96 }] },
      ]}
    >
      <LinearGradient
        colors={['rgba(18, 30, 24, 0.96)', 'rgba(13, 21, 17, 0.98)']}
        style={StyleSheet.absoluteFill}
      />
      {Boolean(foodScanUri) && (
        <Image
          source={{ uri: foodScanUri }}
          style={[StyleSheet.absoluteFill, { opacity: 0.36 }]}
          resizeMode="cover"
        />
      )}

      {/* Animated corner brackets */}
      <Animated.View pointerEvents="none" style={[styles.hudBracketsLayer, frameStyle]}>
        <View style={[styles.cornerBracket, styles.cornerTL]} />
        <View style={[styles.cornerBracket, styles.cornerTR]} />
        <View style={[styles.cornerBracket, styles.cornerBL]} />
        <View style={[styles.cornerBracket, styles.cornerBR]} />
      </Animated.View>

      {/* Animated laser scan sweep */}
      <Animated.View pointerEvents="none" style={[styles.laserBeamWrap, beamStyle]}>
        <LinearGradient
          colors={['rgba(122, 230, 158, 0.0)', 'rgba(122, 230, 158, 0.36)', 'rgba(122, 230, 158, 0.0)']}
          style={styles.laserHalo}
        />
        <View style={styles.laserCoreLine} />
      </Animated.View>

      <View style={styles.hudLiveTag}>
        <Animated.View style={[styles.hudLiveDot, dotStyle]} />
        <Text style={styles.hudLiveText}>SCAN</Text>
      </View>

      <View style={styles.hudScannerCenterIcon}>
        <ScanLine size={20} color="#E6F5EA" strokeWidth={2} />
      </View>
    </Pressable>
  );
};

/* Variant 1: Orbital Scanner HUD */
const NutritionVariantOneHUD: React.FC<NutritionShowcaseProps> = ({
  caloriesTotal,
  caloriesTarget,
  proteinTotal,
  proteinTarget,
  carbsTotal,
  carbsTarget,
  fatTotal,
  fatTarget,
  caloriePct,
  proteinPct,
  carbsPct,
  fatsPct,
  foodScanUri,
  onOpenBreakdown,
  onOpenScanner,
}) => {
  const orbitDeg = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(orbitDeg);
    orbitDeg.value = 0;
    orbitDeg.value = withRepeat(
      withTiming(360, { duration: 18000, easing: Easing.linear }),
      -1,
      false
    );
    return () => cancelAnimation(orbitDeg);
  }, [orbitDeg]);

  const orbitStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${orbitDeg.value}deg` }],
  }));

  const remaining = Math.max(0, caloriesTarget - caloriesTotal);

  return (
    <Pressable onPress={onOpenBreakdown} style={({ pressed }) => [styles.n1Card, pressed && { opacity: 0.94 }]}>
      <LinearGradient
        colors={['#151D18', '#111613', '#18241D']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Top Calorie Telemetry Header */}
      <View style={styles.n1TopRow}>
        <View style={styles.n1CalorieCluster}>
          <View style={styles.n1FlameRingWrap}>
            <Animated.View style={[StyleSheet.absoluteFill, styles.centerAll, orbitStyle]}>
              <Svg width={46} height={46} viewBox="0 0 46 46">
                <SvgCircle
                  cx={23}
                  cy={23}
                  r={20}
                  stroke="rgba(255, 113, 95, 0.25)"
                  strokeWidth={1.5}
                  strokeDasharray="4 6"
                  fill="transparent"
                />
              </Svg>
            </Animated.View>
            <Svg width={46} height={46} viewBox="0 0 46 46" style={StyleSheet.absoluteFill}>
              <AnimatedRingCircle
                cx={23}
                cy={23}
                radius={17}
                strokeWidth={2.8}
                pct={caloriePct}
                color="#FF715F"
                trackColor="rgba(255,255,255,0.08)"
              />
            </Svg>
            <Flame size={15} color="#FF715F" />
          </View>

          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.n1HeadlineRow}>
              <Text style={styles.n1HeroNumber}>{caloriesTotal}</Text>
              <Text style={styles.n1HeroTarget}> / {caloriesTarget} kcal</Text>
            </View>
            <View style={styles.n1MetaRow}>
              <View style={styles.n1StatusPill}>
                <Text style={styles.n1StatusText}>{remaining} kcal left</Text>
              </View>
              <Text style={styles.n1PctSub}>{caloriePct}% consumed</Text>
            </View>
          </View>
        </View>
      </View>

      {/* Body Row: Shimmering Macro Bars + Animated Scanner Reticle */}
      <View style={styles.n1BodyRow}>
        <View style={styles.n1MacrosCol}>
          <AnimatedMacroBar
            label="Protein"
            current={proteinTotal}
            target={proteinTarget}
            pct={proteinPct}
            color="#FF715F"
          />
          <AnimatedMacroBar
            label="Carbs"
            current={carbsTotal}
            target={carbsTarget}
            pct={carbsPct}
            color="#EAD66F"
          />
          <AnimatedMacroBar
            label="Fats"
            current={fatTotal}
            target={fatTarget}
            pct={fatsPct}
            color="#7AE69E"
          />
        </View>

        <ScannerLaserReticle foodScanUri={foodScanUri} onPress={onOpenScanner} />
      </View>
    </Pressable>
  );
};

/* Variant 2: Editorial Metabolic Fuel (Liquid Wave + Floating Sonar Lens) */
const NutritionVariantTwoWave: React.FC<NutritionShowcaseProps> = ({
  caloriesTotal,
  caloriesTarget,
  proteinTotal,
  proteinTarget,
  carbsTotal,
  carbsTarget,
  fatTotal,
  fatTarget,
  caloriePct,
  proteinPct,
  carbsPct,
  fatsPct,
  onOpenBreakdown,
  onOpenScanner,
}) => {
  const haloRotate = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(haloRotate);
    haloRotate.value = 0;
    haloRotate.value = withRepeat(
      withTiming(360, { duration: 14000, easing: Easing.linear }),
      -1,
      false
    );
    return () => cancelAnimation(haloRotate);
  }, [haloRotate]);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${haloRotate.value}deg` }],
  }));

  const remaining = Math.max(0, caloriesTarget - caloriesTotal);
  const waveLevel = Math.max(26, Math.min(82, 26 + caloriePct * 0.52));

  return (
    <Pressable onPress={onOpenBreakdown} style={({ pressed }) => [styles.n2Card, pressed && { opacity: 0.94 }]}>
      <LinearGradient
        colors={['#17241D', '#1F3127', '#131D17']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Continuous Living Fuel Waves */}
      <AnimatedLiquidWaveLayer
        levelPct={waveLevel}
        primaryColor="#7AE69E"
        secondaryColor="#3C7958"
        gradientIdPrefix="nutriWave"
        amplitude="gentle"
      />

      {/* Header + Floating Sonar Camera FAB */}
      <View style={styles.n2TopRow}>
        <View style={{ flex: 1, minWidth: 0, paddingRight: 12 }}>
          <Text style={styles.n2Eyebrow}>METABOLIC FUEL BUDGET</Text>
          <View style={styles.n2HeroLine}>
            <Text style={styles.n2HeroKcal}>{caloriesTotal}</Text>
            <Text style={styles.n2HeroSlash}> / {caloriesTarget}</Text>
          </View>
          <Text style={styles.n2SubLabel}>
            {remaining} kcal left • {caloriePct}% fueled
          </Text>
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            onOpenScanner();
          }}
          accessibilityRole="button"
          accessibilityLabel="Scan Meal"
          style={({ pressed }) => [
            styles.n2LensTrigger,
            pressed && { transform: [{ scale: 0.93 }] },
          ]}
        >
          <RadarPulseRing size={58} color="#7AE69E" delayMs={0} durationMs={2400} />
          <RadarPulseRing size={58} color="#7AE69E" delayMs={1200} durationMs={2400} />
          <Animated.View style={[StyleSheet.absoluteFill, styles.centerAll, haloStyle]}>
            <Svg width={64} height={64} viewBox="0 0 64 64">
              <SvgCircle
                cx={32}
                cy={32}
                r={29}
                stroke="rgba(122, 230, 158, 0.48)"
                strokeWidth={1.3}
                strokeDasharray="6 5"
                fill="transparent"
              />
            </Svg>
          </Animated.View>
          <LinearGradient colors={['#294436', '#182A20']} style={styles.n2LensInner}>
            <Camera size={18} color="#EBF7EE" strokeWidth={2} />
            <Text style={styles.n2LensCaption}>AI SCAN</Text>
          </LinearGradient>
        </Pressable>
      </View>

      {/* Panoramic Trio Frosted Macro Pods */}
      <View style={styles.n2PodsRow}>
        {[
          { key: 'P', label: 'Protein', val: proteinTotal, target: proteinTarget, pct: proteinPct, color: '#FF715F' },
          { key: 'C', label: 'Carbs', val: carbsTotal, target: carbsTarget, pct: carbsPct, color: '#EAD66F' },
          { key: 'F', label: 'Fats', val: fatTotal, target: fatTarget, pct: fatsPct, color: '#7AE69E' },
        ].map((item) => (
          <View key={item.key} style={styles.n2MacroPod}>
            <View style={[styles.n2PodTopAccent, { backgroundColor: item.color }]} />
            <Text style={styles.n2PodName}>{item.label}</Text>
            <Text style={styles.n2PodValue}>
              {item.val}
              <Text style={styles.n2PodTarget}>/{item.target}g</Text>
            </Text>
            <View style={styles.n2PodMiniTrack}>
              <View
                style={[
                  styles.n2PodMiniFill,
                  { width: `${Math.max(8, Math.min(100, item.pct))}%`, backgroundColor: item.color },
                ]}
              />
            </View>
          </View>
        ))}
      </View>
    </Pressable>
  );
};

/* Variant 3: Tactile Macro Vault (3 Concentric Rings + Ledger + Glass Scan Pill) */
const NutritionVariantThreeRings: React.FC<NutritionShowcaseProps> = ({
  caloriesTotal,
  caloriesTarget,
  proteinTotal,
  proteinTarget,
  carbsTotal,
  carbsTarget,
  fatTotal,
  fatTarget,
  caloriePct,
  proteinPct,
  carbsPct,
  fatsPct,
  onOpenBreakdown,
  onOpenScanner,
}) => {
  const compassAngle = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(compassAngle);
    compassAngle.value = 0;
    compassAngle.value = withRepeat(
      withTiming(360, { duration: 28000, easing: Easing.linear }),
      -1,
      false
    );
    return () => cancelAnimation(compassAngle);
  }, [compassAngle]);

  const compassStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${compassAngle.value}deg` }],
  }));

  const remaining = Math.max(0, caloriesTarget - caloriesTotal);

  return (
    <Pressable onPress={onOpenBreakdown} style={({ pressed }) => [styles.n3Card, pressed && { opacity: 0.94 }]}>
      <LinearGradient
        colors={['#141916', '#18211C', '#1D2922']}
        start={{ x: 0, y: 1 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Warm Coral-Gold ambient flare on top-right corner */}
      <LinearGradient
        colors={['rgba(255, 113, 95, 0.16)', 'rgba(122, 230, 158, 0.05)', 'transparent']}
        start={{ x: 1, y: 0 }}
        end={{ x: 0.25, y: 0.85 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <View style={styles.n3MainRow}>
        {/* Left Concentric Multi-Macro Radial Rings */}
        <View style={styles.n3RingsStage}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.centerAll, compassStyle]}>
            <Svg width={122} height={122} viewBox="0 0 122 122">
              <SvgCircle
                cx={61}
                cy={61}
                r={58}
                stroke="rgba(201, 217, 202, 0.16)"
                strokeWidth={1}
                strokeDasharray="2 7"
                fill="transparent"
              />
            </Svg>
          </Animated.View>

          <Svg width={122} height={122} viewBox="0 0 122 122">
            {/* Outer: Fats (Emerald Mint) */}
            <AnimatedRingCircle
              cx={61}
              cy={61}
              radius={50}
              strokeWidth={6}
              pct={fatsPct}
              color="#7AE69E"
              trackColor="rgba(122, 230, 158, 0.12)"
            />
            {/* Middle: Carbs (Warm Gold) */}
            <AnimatedRingCircle
              cx={61}
              cy={61}
              radius={39}
              strokeWidth={6}
              pct={carbsPct}
              color="#EAD66F"
              trackColor="rgba(234, 214, 111, 0.12)"
            />
            {/* Inner: Protein (Coral) */}
            <AnimatedRingCircle
              cx={61}
              cy={61}
              radius={28}
              strokeWidth={6}
              pct={proteinPct}
              color="#FF715F"
              trackColor="rgba(255, 113, 95, 0.14)"
            />
          </Svg>

          <View pointerEvents="none" style={styles.n3RingsCenter}>
            <Text style={styles.n3RingsCenterPct}>{caloriePct}%</Text>
            <Text style={styles.n3RingsCenterSub}>KCAL</Text>
          </View>
        </View>

        {/* Right Telemetry Ledger + Shimmer Scan Pill */}
        <View style={styles.n3LedgerCol}>
          <View>
            <View style={styles.n3CalorieRow}>
              <Text style={styles.n3KcalVal}>{caloriesTotal}</Text>
              <Text style={styles.n3KcalSlash}> / {caloriesTarget}</Text>
            </View>
            <Text style={styles.n3LeftText}>{remaining} kcal remaining</Text>
          </View>

          <View style={styles.n3CompactList}>
            <View style={styles.n3ListItem}>
              <View style={[styles.macroDot, { backgroundColor: '#FF715F' }]} />
              <Text style={styles.n3ListName}>Protein</Text>
              <Text style={styles.n3ListNum}>
                {proteinTotal}
                <Text style={styles.n3ListTarget}>/{proteinTarget}g</Text>
              </Text>
            </View>
            <View style={styles.n3ListItem}>
              <View style={[styles.macroDot, { backgroundColor: '#EAD66F' }]} />
              <Text style={styles.n3ListName}>Carbs</Text>
              <Text style={styles.n3ListNum}>
                {carbsTotal}
                <Text style={styles.n3ListTarget}>/{carbsTarget}g</Text>
              </Text>
            </View>
            <View style={styles.n3ListItem}>
              <View style={[styles.macroDot, { backgroundColor: '#7AE69E' }]} />
              <Text style={styles.n3ListName}>Fats</Text>
              <Text style={styles.n3ListNum}>
                {fatTotal}
                <Text style={styles.n3ListTarget}>/{fatTarget}g</Text>
              </Text>
            </View>
          </View>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onOpenScanner();
            }}
            accessibilityRole="button"
            accessibilityLabel="Scan Meal"
            style={({ pressed }) => [
              styles.n3ScanActionBtn,
              pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
            ]}
          >
            <ShimmerSweepOverlay widthEstimate={180} tintColor="rgba(122, 230, 158, 0.25)" durationMs={2400} />
            <Camera size={14} color="#7AE69E" />
            <Text style={styles.n3ScanActionText}>Scan Meal AI</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
};

export const NutritionDebugCardDeck: React.FC<NutritionShowcaseProps> = (props) => {
  const [variant, selectVariant] = usePersistedVariant(NUTRITION_VARIANT_STORAGE_KEY);

  return (
    <View style={styles.deckSection}>
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { flex: 1, marginRight: 8 }]} numberOfLines={1}>
          Nutrition & Macros
        </Text>
        <GlassButton
          title="Breakdown"
          titleColor={Colors.coralCTA}
          rightIndicator={<ChevronRight size={13} color={Colors.coralCTA} />}
          size="xs"
          height={28}
          borderRadius={10}
          style={{ flexShrink: 0 }}
          onPress={props.onOpenBreakdown}
        />
      </View>

      <VariantTogglePillRow
        active={variant}
        options={NUTRITION_VARIANT_OPTIONS}
        onSelect={selectVariant}
        accentColor="#FF715F"
      />

      {variant === '1' && <NutritionVariantOneHUD {...props} />}
      {variant === '2' && <NutritionVariantTwoWave {...props} />}
      {variant === '3' && <NutritionVariantThreeRings {...props} />}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* SECTION B: DERMAL PROTOCOL / ANTI-ACNE ROUTINE — 3 ANIMATED VARIANTS       */
/* -------------------------------------------------------------------------- */

export interface DermalShowcaseProps {
  morningDone: boolean;
  eveningDone: boolean;
  onToggleMorning: () => void;
  onToggleEvening: () => void;
}

const DERMAL_VARIANT_OPTIONS: { id: ShowcaseVariantId; label: string }[] = [
  { id: '1', label: '1 · Circadian Arc' },
  { id: '2', label: '2 · Serum Waves' },
  { id: '3', label: '3 · Cellular Shield' },
];

const ProtocolStepTile: React.FC<{
  done: boolean;
  title: string;
  subtitle: string;
  mode: 'am' | 'pm';
  onPress: () => void;
}> = ({ done, title, subtitle, mode, onPress }) => {
  const checkScale = useSharedValue(done ? 1 : 0.92);

  useEffect(() => {
    checkScale.value = withSpring(done ? 1.06 : 1, { damping: 12, stiffness: 180 });
  }, [done, checkScale]);

  const badgeStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  const isMorning = mode === 'am';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.dermalTile,
        done && styles.dermalTileDone,
        pressed && { opacity: 0.86, transform: [{ scale: 0.985 }] },
      ]}
    >
      {done && (
        <LinearGradient
          colors={['rgba(122, 230, 158, 0.16)', 'rgba(41, 68, 54, 0.25)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      <Animated.View style={[styles.dermalCheckCircle, done && styles.dermalCheckCircleDone, badgeStyle]}>
        {done ? (
          <Check size={12} color="#0F1812" strokeWidth={3} />
        ) : isMorning ? (
          <Sun size={12} color="#EAD66F" />
        ) : (
          <Moon size={12} color="#9AC5AA" />
        )}
      </Animated.View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.dermalTileTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.dermalTileSub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
    </Pressable>
  );
};

/* Variant 1: Circadian Barrier Dial (Animated AM-to-PM Horizon + Floating Mist) */
const DermalVariantOneCircadian: React.FC<DermalShowcaseProps> = ({
  morningDone,
  eveningDone,
  onToggleMorning,
  onToggleEvening,
}) => {
  const doneCount = (morningDone ? 1 : 0) + (eveningDone ? 1 : 0);
  const pct = Math.round((doneCount / 2) * 100);

  // Orbit angle moves smoothly across the half-dome horizon: -165deg (rest) -> -90deg (AM) -> -18deg (PM/Done)
  const targetAngleDeg = doneCount === 0 ? -155 : doneCount === 1 ? -90 : -22;
  const orbAngle = useSharedValue(targetAngleDeg);
  const orbPulse = useSharedValue(1);

  useEffect(() => {
    orbAngle.value = withSpring(targetAngleDeg, { damping: 14, stiffness: 100 });
  }, [targetAngleDeg, orbAngle]);

  useEffect(() => {
    cancelAnimation(orbPulse);
    orbPulse.value = withRepeat(
      withSequence(
        withTiming(1.22, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.95, { duration: 1500, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
    return () => cancelAnimation(orbPulse);
  }, [orbPulse]);

  const orbPosStyle = useAnimatedStyle(() => {
    const rad = (orbAngle.value * Math.PI) / 180;
    const cx = 56;
    const cy = 50;
    const rx = 40;
    const ry = 36;
    const x = cx + Math.cos(rad) * rx;
    const y = cy + Math.sin(rad) * ry;
    return {
      transform: [
        { translateX: x - 8 },
        { translateY: y - 8 },
        { scale: orbPulse.value },
      ],
    };
  });

  return (
    <View style={styles.d1Card}>
      <LinearGradient
        colors={['#20372B', '#284536', '#1B2D23']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Ambient Hyaluronic Mist Particles */}
      <FloatingDewParticle leftPct={14} size={6} delayMs={0} durationMs={4600} color="rgba(122,230,158,0.45)" />
      <FloatingDewParticle leftPct={38} size={4} delayMs={1200} durationMs={5200} color="rgba(234,214,111,0.38)" />
      <FloatingDewParticle leftPct={66} size={7} delayMs={600} durationMs={4900} color="rgba(122,230,158,0.36)" />
      <FloatingDewParticle leftPct={86} size={5} delayMs={1900} durationMs={4300} color="rgba(201,217,202,0.40)" />

      {/* Header + Animated Circadian Horizon Arc */}
      <View style={styles.d1TopRow}>
        <View style={styles.d1TitleBlock}>
          <View style={styles.dermalIconBadge}>
            <Sparkles size={15} color="#7AE69E" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.dermalEyebrow}>DERMAL PROTOCOL</Text>
            <Text style={styles.dermalHeroTitle}>Anti-Acne Routine</Text>
          </View>
        </View>

        {/* Animated Solar -> Lunar Horizon Dome */}
        <View style={styles.d1HorizonBox}>
          <Svg width={112} height={58} viewBox="0 0 112 58">
            <Path
              d="M 16 50 A 40 36 0 0 1 96 50"
              stroke="rgba(201, 217, 202, 0.24)"
              strokeWidth={2}
              strokeDasharray="4 4"
              fill="transparent"
            />
            <SvgCircle cx={16} cy={50} r={3.5} fill={morningDone ? '#EAD66F' : 'rgba(234,214,111,0.45)'} />
            <SvgCircle cx={96} cy={50} r={3.5} fill={eveningDone ? '#7AE69E' : 'rgba(122,230,158,0.4)'} />
          </Svg>
          <Animated.View style={[styles.d1HorizonOrb, orbPosStyle]}>
            <View
              style={[
                styles.d1HorizonOrbCore,
                { backgroundColor: doneCount === 2 ? '#7AE69E' : '#EAD66F' },
              ]}
            />
          </Animated.View>
          <View style={styles.d1DoneBadgeOverlay}>
            <Text style={styles.d1DoneBadgeText}>{doneCount}/2</Text>
          </View>
        </View>
      </View>

      {/* Hero Progress & Dual AM/PM Stage Segmented Bar */}
      <View style={styles.dermalHeroRow}>
        <Text style={styles.dermalHeroPct}>{pct}%</Text>
        <Text style={styles.dermalHeroSub}>
          {doneCount === 2 ? 'barrier fully restored today' : 'daily routine completed'}
        </Text>
      </View>

      <View style={styles.d1SplitTrack}>
        <View style={[styles.d1TrackHalf, morningDone && styles.d1TrackAMDone]}>
          {morningDone && <ShimmerSweepOverlay widthEstimate={140} tintColor="rgba(255,255,255,0.38)" />}
        </View>
        <View style={[styles.d1TrackHalf, eveningDone && styles.d1TrackPMDone]}>
          {eveningDone && <ShimmerSweepOverlay widthEstimate={140} tintColor="rgba(255,255,255,0.38)" />}
        </View>
      </View>

      {/* Interactive Checklist Tiles */}
      <View style={styles.dermalStepsRow}>
        <ProtocolStepTile
          mode="am"
          done={morningDone}
          title="AM Cleanse"
          subtitle="BHA + SPF 50+"
          onPress={onToggleMorning}
        />
        <ProtocolStepTile
          mode="pm"
          done={eveningDone}
          title="PM Barrier"
          subtitle="Cleanse + Ceramide"
          onPress={onToggleEvening}
        />
      </View>
    </View>
  );
};

/* Variant 2: Cellular Hydration Waves (Dynamic Rising Serum Liquid Canvas) */
const DermalVariantTwoSerumWaves: React.FC<DermalShowcaseProps> = ({
  morningDone,
  eveningDone,
  onToggleMorning,
  onToggleEvening,
}) => {
  const doneCount = (morningDone ? 1 : 0) + (eveningDone ? 1 : 0);
  const pct = Math.round((doneCount / 2) * 100);
  const serumHeightPct = doneCount === 0 ? 25 : doneCount === 1 ? 58 : 92;

  return (
    <View style={styles.d2Card}>
      <LinearGradient
        colors={['#14231B', '#1C3126', '#101C16']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Rising Animated Serum Waves Behind Controls */}
      <AnimatedLiquidWaveLayer
        levelPct={serumHeightPct}
        primaryColor="#7AE69E"
        secondaryColor="#3C7D5A"
        gradientIdPrefix="dermalSerum"
        amplitude="rich"
      />

      {/* Floating Effervescent Hydration Beads */}
      <FloatingDewParticle leftPct={20} size={5} delayMs={200} durationMs={3800} color="rgba(255,255,255,0.28)" risePx={96} />
      <FloatingDewParticle leftPct={52} size={6} delayMs={900} durationMs={4100} color="rgba(122,230,158,0.48)" risePx={108} />
      <FloatingDewParticle leftPct={78} size={4} delayMs={1500} durationMs={3400} color="rgba(255,255,255,0.24)" risePx={88} />

      {/* Header */}
      <View style={styles.d2Header}>
        <View style={styles.dermalIconBadge}>
          <Sparkles size={15} color="#7AE69E" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.dermalEyebrow}>CELLULAR HYDRATION</Text>
          <Text style={styles.dermalHeroTitle}>Anti-Acne Routine</Text>
        </View>
        <View style={styles.d2LevelPill}>
          <Text style={styles.d2LevelPillText}>{doneCount}/2 Done</Text>
        </View>
      </View>

      {/* Hero Readout */}
      <View style={styles.dermalHeroRow}>
        <Text style={styles.dermalHeroPct}>{pct}%</Text>
        <Text style={styles.dermalHeroSub}>
          {doneCount === 0
            ? 'serum tank awaiting AM step'
            : doneCount === 1
            ? 'hydration barrier rising • 1 step left'
            : 'optimal cellular saturation reached'}
        </Text>
      </View>

      {/* Frosted Step Tiles */}
      <View style={styles.dermalStepsRow}>
        <ProtocolStepTile
          mode="am"
          done={morningDone}
          title="AM Cleanse"
          subtitle="BHA + SPF 50+"
          onPress={onToggleMorning}
        />
        <ProtocolStepTile
          mode="pm"
          done={eveningDone}
          title="PM Barrier"
          subtitle="Cleanse + Ceramide"
          onPress={onToggleEvening}
        />
      </View>
    </View>
  );
};

/* Variant 3: Botanical Apothecary Radar (Concentric Cellular Shield + Matrix Panels) */
const DermalVariantThreeShield: React.FC<DermalShowcaseProps> = ({
  morningDone,
  eveningDone,
  onToggleMorning,
  onToggleEvening,
}) => {
  const doneCount = (morningDone ? 1 : 0) + (eveningDone ? 1 : 0);
  const pct = Math.round((doneCount / 2) * 100);
  const radarColor = doneCount === 2 ? '#7AE69E' : doneCount === 1 ? '#A3E6B9' : '#EAD66F';

  return (
    <View style={styles.d3Card}>
      <LinearGradient
        colors={['#151E19', '#1E2D24', '#16211B']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Top Split: Editorial Title + Animated Concentric Radar Shield */}
      <View style={styles.d3TopRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.dermalEyebrow}>DERMAL BARRIER SHIELD</Text>
          <Text style={styles.dermalHeroTitle}>Anti-Acne Routine</Text>
          <View style={styles.d3MetricInline}>
            <Text style={styles.d3HeroPct}>{pct}%</Text>
            <View style={[styles.d3StatusBadge, { borderColor: `${radarColor}55`, backgroundColor: `${radarColor}16` }]}>
              <Text style={[styles.d3StatusBadgeText, { color: radarColor }]}>
                {doneCount === 2 ? 'SHIELD LOCKED' : doneCount === 1 ? '1/2 ACTIVE' : 'BARRIER EXPOSED'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.d3RadarStage}>
          <RadarPulseRing size={66} color={radarColor} delayMs={0} durationMs={2600} />
          <RadarPulseRing size={66} color={radarColor} delayMs={860} durationMs={2600} />
          <RadarPulseRing size={66} color={radarColor} delayMs={1720} durationMs={2600} />
          <View style={[styles.d3RadarCore, { borderColor: `${radarColor}88` }]}>
            <ShieldCheck size={20} color={radarColor} strokeWidth={2} />
          </View>
        </View>
      </View>

      {/* Split Matrix Protocol Panels */}
      <View style={styles.d3MatrixRow}>
        <Pressable
          onPress={onToggleMorning}
          style={({ pressed }) => [
            styles.d3MatrixPanel,
            morningDone && styles.d3MatrixPanelDone,
            pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
          ]}
        >
          {morningDone && (
            <>
              <LinearGradient
                colors={['rgba(122, 230, 158, 0.18)', 'rgba(41, 68, 54, 0.28)']}
                style={StyleSheet.absoluteFill}
              />
              <ShimmerSweepOverlay widthEstimate={160} tintColor="rgba(122,230,158,0.22)" />
            </>
          )}
          <View style={styles.d3PanelHeader}>
            <Sun size={14} color={morningDone ? '#7AE69E' : '#EAD66F'} />
            <View style={[styles.d3PanelCheck, morningDone && styles.d3PanelCheckDone]}>
              {morningDone && <Check size={10} color="#0F1812" strokeWidth={3} />}
            </View>
          </View>
          <Text style={styles.d3PanelTitle}>AM Cleanse</Text>
          <Text style={styles.d3PanelSub}>BHA Exfoliant + SPF 50+</Text>
        </Pressable>

        <Pressable
          onPress={onToggleEvening}
          style={({ pressed }) => [
            styles.d3MatrixPanel,
            eveningDone && styles.d3MatrixPanelDone,
            pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
          ]}
        >
          {eveningDone && (
            <>
              <LinearGradient
                colors={['rgba(122, 230, 158, 0.18)', 'rgba(41, 68, 54, 0.28)']}
                style={StyleSheet.absoluteFill}
              />
              <ShimmerSweepOverlay widthEstimate={160} tintColor="rgba(122,230,158,0.22)" />
            </>
          )}
          <View style={styles.d3PanelHeader}>
            <Moon size={14} color={eveningDone ? '#7AE69E' : '#9CC4AC'} />
            <View style={[styles.d3PanelCheck, eveningDone && styles.d3PanelCheckDone]}>
              {eveningDone && <Check size={10} color="#0F1812" strokeWidth={3} />}
            </View>
          </View>
          <Text style={styles.d3PanelTitle}>PM Barrier</Text>
          <Text style={styles.d3PanelSub}>Cleanse + Ceramide Seal</Text>
        </Pressable>
      </View>
    </View>
  );
};

export const DermalDebugCardDeck: React.FC<DermalShowcaseProps> = (props) => {
  const [variant, selectVariant] = usePersistedVariant(DERMAL_VARIANT_STORAGE_KEY);

  return (
    <View style={styles.deckSectionDermal}>
      <VariantTogglePillRow
        active={variant}
        options={DERMAL_VARIANT_OPTIONS}
        onSelect={selectVariant}
        accentColor="#7AE69E"
      />

      {variant === '1' && <DermalVariantOneCircadian {...props} />}
      {variant === '2' && <DermalVariantTwoSerumWaves {...props} />}
      {variant === '3' && <DermalVariantThreeShield {...props} />}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Styles                                                                     */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  deckSection: {
    marginBottom: 14,
  },
  deckSectionDermal: {
    marginBottom: 14,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 24,
    lineHeight: 28,
    color: '#F3F6F3',
  },
  variantBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
  },
  variantBarEyebrow: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9,
    letterSpacing: 1.1,
    color: '#768B7D',
  },
  variantPillsRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  variantPill: {
    flex: 1,
    height: 27,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.03)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  variantPillText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10.5,
    color: '#A5B7AC',
  },
  centerAll: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  shimmerBeamWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 66,
  },
  shimmerBeamGradient: {
    flex: 1,
    width: 66,
  },
  macroItem: {
    gap: 5,
  },
  macroItemCompact: {
    gap: 3,
  },
  macroLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  macroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  macroDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  macroName: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#D7E2DA',
  },
  macroNumbers: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12,
    color: '#F4F7F4',
  },
  macroTarget: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: '#829589',
  },
  macroTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.07)',
    overflow: 'hidden',
  },
  macroFill: {
    height: '100%',
    borderRadius: 3,
    overflow: 'hidden',
  },

  /* Nutrition Variant 1: Orbital Scanner HUD */
  n1Card: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.18)',
    overflow: 'hidden',
    backgroundColor: '#131A16',
  },
  n1TopRow: {
    marginBottom: 14,
  },
  n1CalorieCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  n1FlameRingWrap: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  n1HeadlineRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  n1HeroNumber: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 33,
    color: '#F6F9F6',
  },
  n1HeroTarget: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13,
    color: '#8FA295',
  },
  n1MetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  n1StatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 113, 95, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 113, 95, 0.35)',
  },
  n1StatusText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#FF988A',
  },
  n1PctSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: '#8FA295',
  },
  n1BodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  n1MacrosCol: {
    flex: 1,
    gap: 9,
  },
  hudScannerBox: {
    width: 96,
    height: 96,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudBracketsLayer: {
    position: 'absolute',
    top: 9,
    right: 9,
    bottom: 9,
    left: 9,
  },
  cornerBracket: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderColor: '#7AE69E',
  },
  cornerTL: { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2, borderTopLeftRadius: 5 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2, borderTopRightRadius: 5 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2, borderBottomLeftRadius: 5 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2, borderBottomRightRadius: 5 },
  laserBeamWrap: {
    position: 'absolute',
    left: 8,
    right: 8,
    top: 0,
    height: 14,
    justifyContent: 'center',
  },
  laserHalo: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  laserCoreLine: {
    height: 2,
    borderRadius: 1,
    backgroundColor: '#7AE69E',
    shadowColor: '#7AE69E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 6,
  },
  hudLiveTag: {
    position: 'absolute',
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(12, 20, 15, 0.8)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.3)',
  },
  hudLiveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#7AE69E',
  },
  hudLiveText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 8.5,
    letterSpacing: 0.8,
    color: '#D7F4E1',
  },
  hudScannerCenterIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(22, 34, 27, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },

  /* Nutrition Variant 2: Editorial Metabolic Fuel */
  n2Card: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.25)',
    overflow: 'hidden',
    backgroundColor: '#17241D',
  },
  liquidTankBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  liquidWaveTrack: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: WAVE_STRIP_WIDTH,
    height: 220,
  },
  n2TopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  n2Eyebrow: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    letterSpacing: 1.2,
    color: '#7AE69E',
    marginBottom: 2,
  },
  n2HeroLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  n2HeroKcal: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 38,
    lineHeight: 42,
    color: '#F6F9F6',
  },
  n2HeroSlash: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 14,
    color: '#A1B6A7',
  },
  n2SubLabel: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#C2D4C6',
    marginTop: 2,
  },
  n2LensTrigger: {
    width: 66,
    height: 66,
    alignItems: 'center',
    justifyContent: 'center',
  },
  n2LensInner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.48)',
    gap: 2,
  },
  n2LensCaption: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 8,
    letterSpacing: 0.7,
    color: '#A7ECC0',
  },
  n2PodsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  n2MacroPod: {
    flex: 1,
    backgroundColor: 'rgba(13, 21, 16, 0.68)',
    borderRadius: 15,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    overflow: 'hidden',
  },
  n2PodTopAccent: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 2,
    borderRadius: 1,
  },
  n2PodName: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#B5C8BA',
    marginTop: 2,
  },
  n2PodValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#F4F7F4',
    marginVertical: 4,
  },
  n2PodTarget: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#829589',
  },
  n2PodMiniTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
  },
  n2PodMiniFill: {
    height: '100%',
    borderRadius: 2,
  },

  /* Nutrition Variant 3: Tactile Macro Vault */
  n3Card: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    overflow: 'hidden',
    backgroundColor: '#141916',
  },
  n3MainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  n3RingsStage: {
    width: 122,
    height: 122,
    alignItems: 'center',
    justifyContent: 'center',
  },
  n3RingsCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  n3RingsCenterPct: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 24,
    color: '#F5F8F5',
  },
  n3RingsCenterSub: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 8.5,
    letterSpacing: 1,
    color: '#8DA393',
  },
  n3LedgerCol: {
    flex: 1,
    gap: 8,
  },
  n3CalorieRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  n3KcalVal: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    lineHeight: 30,
    color: '#F6F9F6',
  },
  n3KcalSlash: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#889B8E',
  },
  n3LeftText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#FF9A8B',
    marginTop: 1,
  },
  n3CompactList: {
    gap: 4,
  },
  n3ListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  n3ListName: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11.5,
    color: '#C7D6CB',
    flex: 1,
  },
  n3ListNum: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#F4F7F4',
  },
  n3ListTarget: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#809487',
  },
  n3ScanActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 32,
    borderRadius: 11,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.34)',
    overflow: 'hidden',
  },
  n3ScanActionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#DCF7E4',
  },

  /* Shared Dermal Typography & Step Tiles */
  dermalIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dermalEyebrow: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    letterSpacing: 1.2,
    color: '#7AE69E',
  },
  dermalHeroTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 25,
    color: '#F4F7F4',
  },
  dermalHeroRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginBottom: 10,
  },
  dermalHeroPct: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 38,
    lineHeight: 42,
    color: '#F5F8F5',
  },
  dermalHeroSub: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#BFD2C4',
    flex: 1,
  },
  dermalStepsRow: {
    flexDirection: 'row',
    gap: 9,
  },
  dermalTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 15,
    backgroundColor: 'rgba(11, 18, 14, 0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
  },
  dermalTileDone: {
    borderColor: 'rgba(122, 230, 158, 0.5)',
  },
  dermalCheckCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dermalCheckCircleDone: {
    backgroundColor: '#7AE69E',
    borderColor: '#7AE69E',
  },
  dermalTileTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12,
    color: '#F2F6F3',
  },
  dermalTileSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#9BB0A1',
    marginTop: 1,
  },

  /* Dermal Variant 1: Circadian Horizon */
  d1Card: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.34)',
    overflow: 'hidden',
    backgroundColor: '#20372B',
  },
  d1TopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  d1TitleBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  d1HorizonBox: {
    width: 112,
    height: 58,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  d1HorizonOrb: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(122, 230, 158, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  d1HorizonOrbCore: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  d1DoneBadgeOverlay: {
    position: 'absolute',
    bottom: 2,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(12, 20, 15, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.35)',
  },
  d1DoneBadgeText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    color: '#D5F2DF',
  },
  d1SplitTrack: {
    flexDirection: 'row',
    gap: 6,
    height: 6,
    marginBottom: 14,
  },
  d1TrackHalf: {
    flex: 1,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
  },
  d1TrackAMDone: {
    backgroundColor: '#EAD66F',
  },
  d1TrackPMDone: {
    backgroundColor: '#7AE69E',
  },

  /* Dermal Variant 2: Cellular Serum Waves */
  d2Card: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.32)',
    overflow: 'hidden',
    backgroundColor: '#14231B',
  },
  d2Header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  d2LevelPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(122, 230, 158, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.42)',
  },
  d2LevelPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11,
    color: '#C7F5D6',
  },

  /* Dermal Variant 3: Botanical Apothecary Radar */
  d3Card: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.24)',
    overflow: 'hidden',
    backgroundColor: '#151E19',
  },
  d3TopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
  },
  d3MetricInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  d3HeroPct: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    lineHeight: 34,
    color: '#F5F8F5',
  },
  d3StatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  d3StatusBadgeText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9.5,
    letterSpacing: 0.7,
  },
  d3RadarStage: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  d3RadarCore: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(20, 32, 26, 0.92)',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  d3MatrixRow: {
    flexDirection: 'row',
    gap: 10,
  },
  d3MatrixPanel: {
    flex: 1,
    borderRadius: 16,
    padding: 12,
    backgroundColor: 'rgba(10, 15, 12, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    overflow: 'hidden',
  },
  d3MatrixPanelDone: {
    borderColor: 'rgba(122, 230, 158, 0.48)',
  },
  d3PanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  d3PanelCheck: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.4,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  d3PanelCheckDone: {
    backgroundColor: '#7AE69E',
    borderColor: '#7AE69E',
  },
  d3PanelTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13,
    color: '#F3F7F4',
  },
  d3PanelSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#91A798',
    marginTop: 2,
  },
});

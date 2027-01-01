import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { Image, ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Gesture,
  GestureDetector,
  ScrollView as GHScrollView,
  NativeGesture,
  useNativeGesture,
  usePanGesture,
} from 'react-native-gesture-handler';
import Svg, { Line, Path } from 'react-native-svg';
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeInDown,
  FadeOut,
  SharedValue,
  interpolate,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {
  Bookmark,
  Check,
  ChevronLeft,
  Droplet,
  Flame,
  Moon,
  Phone,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sun,
  Utensils,
  X,
  Zap,
} from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import { Typography } from '../../theme/typography';
import { MuscleAnatomy3DStage } from '../activity/components/anatomy3d/MuscleAnatomy3DStage';
import { StepSummary } from '../activity/types/pedometer.types';
import { StepPersistenceService } from '../activity/services/stepPersistenceService';
import {
  DEFAULT_WATER_REMINDER_CONFIG,
  WaterReminderConfig,
  formatIntervalDuration,
  loadWaterReminderConfig,
  saveAndScheduleIntervalWaterReminder,
} from '../../services/waterReminderService';
import {
  DEFAULT_SPF_TIMER_CONFIG,
  SpfTimerConfig,
  applySpfAndScheduleReminder,
  formatSpfDuration,
  getSpfRemainingMinutes,
  loadSkincareDoneMap,
  loadSpfTimerConfig,
  saveSkincareDoneMap,
} from '../../services/skincareReminderService';
import {
  DEFAULT_DAILY_HAIR_STATE,
  DailyHairState,
  HairSheddingLevel,
  loadDailyHairState,
  saveDailyHairState,
} from '../../services/hairCareStorage';
import {
  DEFAULT_DAILY_PCOS_STATE,
  DailyPcosState,
  PcosCycleMeta,
  PcosSymptomKey,
  computeCycleDayAndPhase,
  getDefaultPcosCycleMeta,
  loadDailyPcosState,
  loadPcosCycleMeta,
  saveDailyPcosState,
  savePcosCycleMeta,
} from '../../services/pcosCareStorage';
import {
  DEFAULT_DAILY_GUT_STATE,
  DailyGutState,
  GutMotilityStatus,
  GutSymptomZone,
  GutTimingMeta,
  WeeklyMicrobiomeState,
  getDefaultGutTimingMeta,
  getIsoWeekKey,
  loadDailyGutState,
  loadGutTimingMeta,
  loadWeeklyMicrobiome,
  saveDailyGutState,
  saveGutTimingMeta,
  saveWeeklyMicrobiome,
} from '../../services/gutCareStorage';
import { playWatchTickSound, warmUpWatchTickAudio } from '../../utils/watchTickSound';
import {
  RoutineFoodTrayItem,
  buildMealResultFromRecommended,
  buildRoutineFoodItems,
} from './recommendedFoods';
import {
  getCachedFreeFoodImageUri,
  prefetchFoodImages,
} from '../../services/foodImageLookupService';
import { routineSyncClient, subscribeRoutineSyncUpdates } from '../../services/routineSyncClient';
import {
  RoutineWorkoutExercise,
  hydrateCompletedExerciseItem,
  loadCompletedExerciseSnapshot,
  mapWorkoutActivityExercise,
  resolveTodaysWorkoutData,
  saveCompletedExerciseMap,
} from './routineWorkoutData';
import {
  SkincarePhase,
  SkincareStepItem,
  getDefaultSkincarePhase,
  getPersonalizedSkincareSteps,
  getSkinTypeDisplayLabel,
} from './skincareRoutineData';
import { PorcelainLedgerExpanded, SunShieldDialFace } from './SkincareConcepts';
import {
  HairRitualStep,
  getHairFocusDisplayLabel,
  getPersonalizedHairSteps,
} from './hairCareData';
import {
  FollicleCirculationStudio,
  HAIR_ROOT_FACTORS,
  HairRootLedgerExpanded,
  formatMassageClock,
} from './HairConcepts';
import {
  PcosCortisolBrakeBody,
  PcosCycleCompassBody,
  PcosEndocrineMatrixBody,
  PcosGlucoseCardBody,
} from './PcosConcepts';
import {
  GutDecoderCardBody,
  GutMicrobiomeGardenBody,
  GutMmcSweeperBody,
} from './GutConcepts';
import {
  OrangeCalendarModal,
  formatRoutineDateTitle,
} from './OrangeCalendarModal';
import { SleepRoutineCardBody } from './SleepConcepts';
import {
  DEFAULT_DAILY_METABOLIC_STATE,
  DailyMetabolicState,
  MetabolicEnergyLevel,
  WeeklyMetabolicZone2State,
  loadDailyMetabolicState,
  loadWeeklyMetabolicZone2,
  saveDailyMetabolicState,
  saveWeeklyMetabolicZone2,
} from '../../services/metabolicCareStorage';
import {
  MetabolicCaffeineClockBody,
  MetabolicEnergyTideBody,
  MetabolicMitoEngineBody,
  MetabolicNeatSparkBody,
} from './MetabolicConcepts';
import {
  CalorieAdjustmentsMap,
  WeightLogsMap,
  buildTenDayWeightSeries,
  buildWeeklyCalorieBankLedger,
  loadCalorieBankAdjustments,
  loadWeightLogsMap,
  saveCalorieBankAdjustments,
  saveWeightLogsMap,
} from '../../services/weightRoutineStorage';
import {
  WeightTrackerCardBody,
  WeeklyCalorieBankCardBody,
} from './WeightConcepts';
import {
  ALL_ROUTINE_CARD_KINDS,
  RoutineCardKind,
  getDefaultRoutineCardsForGoal,
  loadPersistedRoutineLayout,
  savePersistedRoutineLayout,
} from './routineCatalog';
import {
  FloatingCardLibraryButton,
  HeaderEditButton,
  RoutineCardLibraryModal,
} from './RoutineEditUI';
import {
  WorkoutStudioInitialTab,
  WorkoutStudioModal,
} from './WorkoutStudioModal';
import { RoutineCardFlameBadge } from './components/RoutineCardFlameBadge';
import {
  CardStreaksMap,
  createEmptyCardStreaksMap,
  evaluateRoutineCardGoals,
  getDisplayedCardStreak,
  loadCardStreaksMap,
  normalizeCardStreaksMap,
  reconcileCardStreaksMap,
  saveCardStreaksMap,
} from './routineCardStreaks';

const ROUTINE_WATER_BG = require('../../../assets/images/routine_water_bg.jpg');
const ROUTINE_WORKOUT_BG = require('../../../assets/images/routine_workout_bg.jpg');
const ROUTINE_ACTIVITY_BG = require('../../../assets/images/routine_activity_bg.jpg');
const ROUTINE_SKINCARE_FROSTED_BG = require('../../../assets/images/routine_skincare_frosted_bg.jpg');
const ROUTINE_SKINCARE_SPF_BG = require('../../../assets/images/routine_skincare_spf_bg.jpg');
const ROUTINE_HAIR_SERUM_BG = require('../../../assets/images/routine_hair_serum_bg.jpg');
const ROUTINE_HAIR_FLOW_BG = require('../../../assets/images/routine_hair_flow_bg.jpg');

interface DeckEntry {
  key: string;
  kind: RoutineCardKind;
  cycle: number;
  baseIdx: number;
}

const CARD_TILT_DEGREES: Record<RoutineCardKind, number> = {
  food: -3.2,
  water: 2.8,
  workout: -2.4,
  activity: 1.6,
  sleep: -2.2,
  skincare_1: -2.6,
  skincare_2: 2.5,
  skincare_3: -2.0,
  hair_1: 2.4,
  hair_2: -2.6,
  hair_3: 2.0,
  pcos_1: -2.5,
  pcos_2: 2.3,
  pcos_3: -2.2,
  pcos_4: 2.1,
  gut_1: -2.4,
  gut_2: 2.5,
  gut_3: -2.0,
  metabolic_1: 2.4,
  metabolic_2: -2.5,
  metabolic_3: 2.2,
  metabolic_4: -2.1,
  weight_1: 2.5,
  weight_2: -2.3,
};

function isInlineLedgerKind(kind: RoutineCardKind | null): boolean {
  if (!kind) return false;
  return (
    kind === 'sleep' ||
    kind === 'skincare_3' ||
    kind === 'hair_3' ||
    kind.startsWith('pcos_') ||
    kind.startsWith('gut_') ||
    kind.startsWith('metabolic_') ||
    kind.startsWith('weight_')
  );
}

const FOOD_EXPANDED_LIFT_Y = -18;

const AnimatedScrollView = Animated.ScrollView;
const AnimatedPath = Animated.createAnimatedComponent(Path);

const FLUID_DROPLETS = [
  { xFactor: -0.32, size: 10, maxDrop: 62, phaseShift: 0.02 },
  { xFactor: -0.11, size: 14, maxDrop: 84, phaseShift: 0.0 },
  { xFactor: 0.12, size: 12, maxDrop: 78, phaseShift: 0.03 },
  { xFactor: 0.31, size: 9, maxDrop: 58, phaseShift: 0.05 },
];

interface FluidDropletProps {
  spillWidth: number;
  xFactor: number;
  size: number;
  maxDrop: number;
  phaseShift: number;
  color: string;
  expandProgress: SharedValue<number>;
}

const FluidDroplet: React.FC<FluidDropletProps> = ({
  spillWidth,
  xFactor,
  size,
  maxDrop,
  phaseShift,
  color,
  expandProgress,
}) => {
  const dropStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    const lp = Math.max(0, Math.min(1, p - phaseShift));
    const y = interpolate(
      lp,
      [0, 0.18, 0.52, 0.84, 1],
      [-4, maxDrop * 0.45, maxDrop, maxDrop * 0.72, 0],
      Extrapolation.CLAMP
    );
    const scaleY = interpolate(
      lp,
      [0, 0.25, 0.58, 0.86, 1],
      [0.4, 1.75, 1.38, 0.75, 0.2],
      Extrapolation.CLAMP
    );
    const scaleX = interpolate(
      lp,
      [0, 0.25, 0.58, 0.86, 1],
      [0.5, 0.68, 0.82, 0.6, 0.2],
      Extrapolation.CLAMP
    );
    const opacity = interpolate(
      lp,
      [0, 0.12, 0.45, 0.78, 0.94, 1],
      [0, 0.95, 1, 0.7, 0, 0],
      Extrapolation.CLAMP
    );
    return {
      opacity,
      transform: [{ translateY: y }, { scaleX }, { scaleY }],
    };
  }, [maxDrop, phaseShift]);

  const leftPx = spillWidth * (0.5 + xFactor) - size / 2;

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: 2,
          left: leftPx,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        },
        dropStyle,
      ]}
    />
  );
};

interface FluidLeakCurtainProps {
  spillWidth: number;
  color: string;
  expandProgress: SharedValue<number>;
}

const FluidLeakCurtain: React.FC<FluidLeakCurtainProps> = ({
  spillWidth,
  color,
  expandProgress,
}) => {
  const animatedPathProps = useAnimatedProps(() => {
    const p = expandProgress.value;
    if (p <= 0.004 || p >= 0.992) {
      return { d: 'M 0 0 L 0 0 Z' };
    }

    const pourDepth = interpolate(
      p,
      [0, 0.14, 0.34, 0.58, 0.8, 0.95, 1],
      [0, 0.74, 1.0, 0.76, 0.32, 0.05, 0],
      Extrapolation.CLAMP
    );
    const neckShrink = interpolate(
      p,
      [0, 0.35, 0.75, 1],
      [0.95, 0.86, 0.54, 0.3],
      Extrapolation.CLAMP
    );

    const halfW = spillWidth * 0.45 * neckShrink;
    const cx = spillWidth * 0.5;
    const xL = Math.round(cx - halfW);
    const xR = Math.round(cx + halfW);

    const midDrop = Math.round(pourDepth * 86);
    const sideDropL = Math.round(pourDepth * 56);
    const sideDropR = Math.round(pourDepth * 62);
    const valleyL = Math.round(pourDepth * 24);
    const valleyR = Math.round(pourDepth * 28);

    const lxPeak = Math.round(cx - halfW * 0.58);
    const rxPeak = Math.round(cx + halfW * 0.58);
    const lvX = Math.round(cx - halfW * 0.28);
    const rvX = Math.round(cx + halfW * 0.28);

    const d = [
      `M ${xL} 0`,
      `C ${Math.round(xL + halfW * 0.14)} ${Math.round(sideDropL * 0.82)}, ${lxPeak - 16} ${sideDropL}, ${lxPeak} ${sideDropL}`,
      `C ${lxPeak + 14} ${sideDropL}, ${lvX - 10} ${valleyL}, ${lvX} ${valleyL}`,
      `C ${lvX + 12} ${valleyL}, ${Math.round(cx - 22)} ${midDrop}, ${Math.round(cx)} ${midDrop}`,
      `C ${Math.round(cx + 22)} ${midDrop}, ${rvX - 12} ${valleyR}, ${rvX} ${valleyR}`,
      `C ${rvX + 10} ${valleyR}, ${rxPeak - 14} ${sideDropR}, ${rxPeak} ${sideDropR}`,
      `C ${rxPeak + 16} ${sideDropR}, ${Math.round(xR - halfW * 0.14)} ${Math.round(sideDropR * 0.82)}, ${xR} 0`,
      'Z',
    ].join(' ');

    return { d };
  }, [spillWidth]);

  return (
    <View
      pointerEvents="none"
      style={[styles.fluidCurtainHost, { width: spillWidth }]}
    >
      <Svg width={spillWidth} height={106} style={styles.fluidSvgCanvas}>
        <AnimatedPath animatedProps={animatedPathProps} fill={color} />
      </Svg>
      {FLUID_DROPLETS.map((drop, i) => (
        <FluidDroplet
          key={i}
          spillWidth={spillWidth}
          xFactor={drop.xFactor}
          size={drop.size}
          maxDrop={drop.maxDrop}
          phaseShift={drop.phaseShift}
          color={color}
          expandProgress={expandProgress}
        />
      ))}
    </View>
  );
};

const WATER_BUBBLES = [
  { xPct: 0.12, size: 6, speed: 1, phaseOffset: 0.08 },
  { xPct: 0.24, size: 9, speed: 2, phaseOffset: 0.42 },
  { xPct: 0.36, size: 5, speed: 2, phaseOffset: 0.78 },
  { xPct: 0.48, size: 10, speed: 1, phaseOffset: 0.24 },
  { xPct: 0.58, size: 7, speed: 2, phaseOffset: 0.61 },
  { xPct: 0.69, size: 5, speed: 1, phaseOffset: 0.89 },
  { xPct: 0.78, size: 9, speed: 2, phaseOffset: 0.15 },
  { xPct: 0.88, size: 6, speed: 1, phaseOffset: 0.53 },
  { xPct: 0.42, size: 4, speed: 2, phaseOffset: 0.34 },
];

interface WaterBubbleProps {
  tankWidth: number;
  tankHeight: number;
  xPct: number;
  size: number;
  speed: number;
  phaseOffset: number;
  waveClock: SharedValue<number>;
  fillAnim: SharedValue<number>;
  waterOpenSv: SharedValue<number>;
}

const WaterBubble: React.FC<WaterBubbleProps> = ({
  tankWidth,
  tankHeight,
  xPct,
  size,
  speed,
  phaseOffset,
  waveClock,
  fillAnim,
  waterOpenSv,
}) => {
  const bubbleStyle = useAnimatedStyle(() => {
    const drainFactor = interpolate(waterOpenSv.value, [0, 0.38, 1], [1, 0, 0], Extrapolation.CLAMP);
    const prog = (waveClock.value * speed + phaseOffset) % 1;
    const maxRise = Math.max(8, tankHeight * fillAnim.value * drainFactor - 16);
    const y = -prog * maxRise + (1 - drainFactor) * 14;
    const xSway = Math.sin(prog * Math.PI * 3 + phaseOffset * 6) * 5;
    const opacity =
      interpolate(
        prog,
        [0, 0.16, 0.75, 0.94, 1],
        [0, 0.82, 0.72, 0.12, 0],
        Extrapolation.CLAMP
      ) * drainFactor;
    const scale = interpolate(prog, [0, 0.5, 0.92, 1], [0.75, 1.05, 0.9, 0.5], Extrapolation.CLAMP);

    return {
      opacity,
      transform: [{ translateX: xSway }, { translateY: y }, { scale }],
    };
  }, [phaseOffset, speed, tankHeight]);

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          bottom: 4,
          left: Math.round(tankWidth * xPct) - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: 'rgba(224, 242, 254, 0.34)',
          borderWidth: 1,
          borderColor: 'rgba(255, 255, 255, 0.72)',
        },
        bubbleStyle,
      ]}
    />
  );
};

interface WaterRisingFillProps {
  width: number;
  height: number;
  fillRatio: number;
  hasWaterLogged: boolean;
  waterOpenSv: SharedValue<number>;
}

const WaterRisingFill: React.FC<WaterRisingFillProps> = ({
  width,
  height,
  fillRatio,
  hasWaterLogged,
  waterOpenSv,
}) => {
  const targetLevel = hasWaterLogged
    ? Math.max(0.2, Math.min(0.92, fillRatio))
    : 0.18;

  const fillAnim = useSharedValue<number>(targetLevel);
  const waveClock = useSharedValue<number>(0);

  useEffect(() => {
    fillAnim.value = withTiming(targetLevel, {
      duration: 850,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
  }, [fillAnim, targetLevel]);

  useEffect(() => {
    waveClock.value = withRepeat(
      withTiming(1, { duration: 2800, easing: Easing.linear }),
      -1,
      false
    );
  }, [waveClock]);

  const backWaveProps = useAnimatedProps(() => {
    const drainFactor = interpolate(waterOpenSv.value, [0, 0.44, 1], [1, 0, 0], Extrapolation.CLAMP);
    const baseY = height * (1 - fillAnim.value * drainFactor) + (1 - drainFactor) * 18;
    const phase = waveClock.value * Math.PI * 2 + 2.1;
    const amp = 7 * drainFactor;
    const dx = width * 0.11;
    const x1 = width * 0.25;
    const x2 = width * 0.5;
    const x3 = width * 0.75;
    const x4 = width;

    const y0 = Math.round(baseY + Math.sin(phase) * amp);
    const y1 = Math.round(baseY + Math.sin(phase + 1.57) * amp);
    const y2 = Math.round(baseY + Math.sin(phase + 3.14) * amp);
    const y3 = Math.round(baseY + Math.sin(phase + 4.71) * amp);
    const y4 = y0;

    return {
      d: [
        `M 0 ${y0}`,
        `C ${Math.round(dx)} ${y0}, ${Math.round(x1 - dx)} ${y1}, ${Math.round(x1)} ${y1}`,
        `C ${Math.round(x1 + dx)} ${y1}, ${Math.round(x2 - dx)} ${y2}, ${Math.round(x2)} ${y2}`,
        `C ${Math.round(x2 + dx)} ${y2}, ${Math.round(x3 - dx)} ${y3}, ${Math.round(x3)} ${y3}`,
        `C ${Math.round(x3 + dx)} ${y3}, ${Math.round(x4 - dx)} ${y4}, ${Math.round(x4)} ${y4}`,
        `L ${Math.round(x4)} ${Math.round(height + 24)}`,
        `L 0 ${Math.round(height + 24)}`,
        'Z',
      ].join(' '),
    };
  }, [height, width]);

  const frontWaveProps = useAnimatedProps(() => {
    const drainFactor = interpolate(waterOpenSv.value, [0, 0.44, 1], [1, 0, 0], Extrapolation.CLAMP);
    const baseY = height * (1 - fillAnim.value * drainFactor) + 3 + (1 - drainFactor) * 18;
    const phase = -waveClock.value * Math.PI * 2;
    const amp = 6 * drainFactor;
    const dx = width * 0.11;
    const x1 = width * 0.25;
    const x2 = width * 0.5;
    const x3 = width * 0.75;
    const x4 = width;

    const y0 = Math.round(baseY + Math.sin(phase) * amp);
    const y1 = Math.round(baseY + Math.sin(phase + 1.57) * amp);
    const y2 = Math.round(baseY + Math.sin(phase + 3.14) * amp);
    const y3 = Math.round(baseY + Math.sin(phase + 4.71) * amp);
    const y4 = y0;

    return {
      d: [
        `M 0 ${y0}`,
        `C ${Math.round(dx)} ${y0}, ${Math.round(x1 - dx)} ${y1}, ${Math.round(x1)} ${y1}`,
        `C ${Math.round(x1 + dx)} ${y1}, ${Math.round(x2 - dx)} ${y2}, ${Math.round(x2)} ${y2}`,
        `C ${Math.round(x2 + dx)} ${y2}, ${Math.round(x3 - dx)} ${y3}, ${Math.round(x3)} ${y3}`,
        `C ${Math.round(x3 + dx)} ${y3}, ${Math.round(x4 - dx)} ${y4}, ${Math.round(x4)} ${y4}`,
        `L ${Math.round(x4)} ${Math.round(height + 24)}`,
        `L 0 ${Math.round(height + 24)}`,
        'Z',
      ].join(' '),
    };
  }, [height, width]);

  const crestLineProps = useAnimatedProps(() => {
    const drainFactor = interpolate(waterOpenSv.value, [0, 0.44, 1], [1, 0, 0], Extrapolation.CLAMP);
    const baseY = height * (1 - fillAnim.value * drainFactor) + 3 + (1 - drainFactor) * 18;
    const phase = -waveClock.value * Math.PI * 2;
    const amp = 6 * drainFactor;
    const dx = width * 0.11;
    const x1 = width * 0.25;
    const x2 = width * 0.5;
    const x3 = width * 0.75;
    const x4 = width;

    const y0 = Math.round(baseY + Math.sin(phase) * amp);
    const y1 = Math.round(baseY + Math.sin(phase + 1.57) * amp);
    const y2 = Math.round(baseY + Math.sin(phase + 3.14) * amp);
    const y3 = Math.round(baseY + Math.sin(phase + 4.71) * amp);
    const y4 = y0;

    return {
      d: [
        `M 0 ${y0}`,
        `C ${Math.round(dx)} ${y0}, ${Math.round(x1 - dx)} ${y1}, ${Math.round(x1)} ${y1}`,
        `C ${Math.round(x1 + dx)} ${y1}, ${Math.round(x2 - dx)} ${y2}, ${Math.round(x2)} ${y2}`,
        `C ${Math.round(x2 + dx)} ${y2}, ${Math.round(x3 - dx)} ${y3}, ${Math.round(x3)} ${y3}`,
        `C ${Math.round(x3 + dx)} ${y3}, ${Math.round(x4 - dx)} ${y4}, ${Math.round(x4)} ${y4}`,
      ].join(' '),
    };
  }, [height, width]);

  return (
    <View pointerEvents="none" style={styles.waterRisingOverlay}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <AnimatedPath
          animatedProps={backWaveProps}
          fill="#0284C7"
          fillOpacity={0.36}
        />
        <AnimatedPath
          animatedProps={frontWaveProps}
          fill="#0EA5E9"
          fillOpacity={0.46}
        />
        <AnimatedPath
          animatedProps={crestLineProps}
          fill="none"
          stroke="#BAE6FD"
          strokeWidth={1.6}
          strokeOpacity={0.8}
        />
      </Svg>
      {WATER_BUBBLES.map((b, idx) => (
        <WaterBubble
          key={idx}
          tankWidth={width}
          tankHeight={height}
          xPct={b.xPct}
          size={b.size}
          speed={b.speed}
          phaseOffset={b.phaseOffset}
          waveClock={waveClock}
          fillAnim={fillAnim}
          waterOpenSv={waterOpenSv}
        />
      ))}
    </View>
  );
};

interface SquareWaterWatchFaceProps {
  width: number;
  height: number;
  initialMinutes: number;
  isActive: boolean;
  outerScrollGesture?: NativeGesture;
  isInteractiveDragSv?: SharedValue<number>;
  onChangeMinutes: (mins: number) => void;
  onDragStateChange: (dragging: boolean) => void;
}

const WATCH_MIN_DEG = 30; // 5 minutes
const WATCH_MAX_DEG = 2160; // 6 hours max (6 x 360deg)

const SquareWaterWatchFace: React.FC<SquareWaterWatchFaceProps> = ({
  width,
  height,
  initialMinutes,
  isActive,
  outerScrollGesture,
  isInteractiveDragSv,
  onChangeMinutes,
  onDragStateChange,
}) => {
  const safeInitMin = Math.max(5, Math.min(360, Math.round(initialMinutes)));
  const dialBoxRef = useRef<any>(null);
  const centerScreenRef = useRef<{ cx: number; cy: number }>({ cx: 0, cy: 0 });
  const prevRawDegRef = useRef<number | null>(null);
  const cumDegRef = useRef<number>(safeInitMin * 6);
  const lastMinuteRef = useRef<number>(safeInitMin);
  const isDraggingRef = useRef<boolean>(false);

  const [displayMinutes, setDisplayMinutes] = useState<number>(safeInitMin);
  const [draggingVisual, setDraggingVisual] = useState<boolean>(false);
  const [handAnim] = useState(() => new RNAnimated.Value(safeInitMin * 6));

  const rotateInterpolate = useMemo(
    () =>
      handAnim.interpolate({
        inputRange: [0, WATCH_MAX_DEG],
        outputRange: ['0deg', `${WATCH_MAX_DEG}deg`],
        extrapolate: 'clamp',
      }),
    [handAnim]
  );

  const callbacksRef = useRef({ onChangeMinutes, onDragStateChange });
  useEffect(() => {
    callbacksRef.current = { onChangeMinutes, onDragStateChange };
  }, [onChangeMinutes, onDragStateChange]);

  const measureCenter = useCallback((cb?: () => void) => {
    const node = dialBoxRef.current;
    if (Platform.OS === 'web' && node?.getBoundingClientRect) {
      const rect = node.getBoundingClientRect();
      if (rect && rect.width > 0) {
        centerScreenRef.current = {
          cx: rect.left + rect.width / 2,
          cy: rect.top + rect.height / 2,
        };
        cb?.();
        return;
      }
    }
    if (node?.measureInWindow) {
      node.measureInWindow((wx: number, wy: number, w: number, h: number) => {
        if (w > 0 && h > 0) {
          centerScreenRef.current = { cx: wx + w / 2, cy: wy + h / 2 };
          cb?.();
        }
      });
    }
  }, []);

  const applyClockDelta = useCallback(
    (dx: number, dy: number, isStart: boolean) => {
      if (!isStart && dx * dx + dy * dy < 16) return;

      const rawDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;

      if (isStart || prevRawDegRef.current === null) {
        prevRawDegRef.current = rawDeg;
        const turnBase = Math.floor(cumDegRef.current / 360) * 360;
        let snapped = turnBase + rawDeg;
        if (snapped - cumDegRef.current > 180) snapped -= 360;
        if (snapped - cumDegRef.current < -180) snapped += 360;
        const clampedStart = Math.max(WATCH_MIN_DEG, Math.min(WATCH_MAX_DEG, snapped));
        if (clampedStart !== cumDegRef.current) {
          const clockwise = clampedStart > cumDegRef.current;
          cumDegRef.current = clampedStart;
          handAnim.setValue(clampedStart);
          const nextMin = Math.max(5, Math.min(360, Math.round(clampedStart / 6)));
          if (nextMin !== lastMinuteRef.current) {
            lastMinuteRef.current = nextMin;
            playWatchTickSound(clockwise);
            setDisplayMinutes(nextMin);
            callbacksRef.current.onChangeMinutes(nextMin);
          }
        }
        return;
      }

      let delta = rawDeg - prevRawDegRef.current;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      prevRawDegRef.current = rawDeg;

      const nextCum = Math.max(
        WATCH_MIN_DEG,
        Math.min(WATCH_MAX_DEG, cumDegRef.current + delta)
      );
      if (nextCum !== cumDegRef.current) {
        const clockwise = nextCum > cumDegRef.current;
        cumDegRef.current = nextCum;
        handAnim.setValue(nextCum);
        const nextMin = Math.max(5, Math.min(360, Math.round(nextCum / 6)));
        if (nextMin !== lastMinuteRef.current) {
          lastMinuteRef.current = nextMin;
          playWatchTickSound(clockwise);
          setDisplayMinutes(nextMin);
          callbacksRef.current.onChangeMinutes(nextMin);
        }
      }
    },
    [handAnim]
  );

  const applyPointerAt = useCallback(
    (clientOrPageX: number, clientOrPageY: number, isStart: boolean) => {
      const { cx, cy } = centerScreenRef.current;
      if (cx === 0 && cy === 0) return;
      applyClockDelta(clientOrPageX - cx, clientOrPageY - cy, isStart);
    },
    [applyClockDelta]
  );

  const beginNativeClockDrag = useCallback(
    (localX: number, localY: number) => {
      if (!isActive) return;
      warmUpWatchTickAudio();
      isDraggingRef.current = true;
      setDraggingVisual(true);
      callbacksRef.current.onDragStateChange(true);
      applyClockDelta(localX - width / 2, localY - height / 2, true);
    },
    [applyClockDelta, height, isActive, width]
  );

  const moveNativeClockDrag = useCallback(
    (localX: number, localY: number) => {
      if (!isActive || !isDraggingRef.current) return;
      applyClockDelta(localX - width / 2, localY - height / 2, false);
    },
    [applyClockDelta, height, isActive, width]
  );

  const endNativeClockDrag = useCallback(() => {
    isDraggingRef.current = false;
    prevRawDegRef.current = null;
    setDraggingVisual(false);
    callbacksRef.current.onDragStateChange(false);
  }, []);

  useEffect(() => {
    if (!isActive && isDraggingRef.current) {
      isDraggingRef.current = false;
      prevRawDegRef.current = null;
      setDraggingVisual(false);
      isInteractiveDragSv?.set(0);
      callbacksRef.current.onDragStateChange(false);
    }
    return () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        prevRawDegRef.current = null;
        isInteractiveDragSv?.set(0);
        callbacksRef.current.onDragStateChange(false);
      }
    };
  }, [isActive, isInteractiveDragSv]);

  // Global smooth window pointer tracking on Web (tracks anywhere at 120Hz cleanly)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onWinMove = (ev: PointerEvent) => {
      if (!isDraggingRef.current) return;
      ev.preventDefault();
      applyPointerAt(ev.clientX, ev.clientY, false);
    };
    const onWinEnd = () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      prevRawDegRef.current = null;
      setDraggingVisual(false);
      isInteractiveDragSv?.set(0);
      callbacksRef.current.onDragStateChange(false);
    };
    window.addEventListener('pointermove', onWinMove, { passive: false });
    window.addEventListener('pointerup', onWinEnd);
    window.addEventListener('pointercancel', onWinEnd);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinEnd);
      window.removeEventListener('pointercancel', onWinEnd);
    };
  }, [applyPointerAt, isInteractiveDragSv]);

  const handleWebPointerDown = (ev: {
    nativeEvent?: { clientX?: number; clientY?: number; pointerId?: number };
    clientX?: number;
    clientY?: number;
    pointerId?: number;
    currentTarget?: { setPointerCapture?: (id: number) => void };
    preventDefault?: () => void;
    stopPropagation?: () => void;
  }) => {
    if (!isActive) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    const pid = ev.nativeEvent?.pointerId ?? ev.pointerId;
    if (typeof pid === 'number') {
      try {
        ev.currentTarget?.setPointerCapture?.(pid);
      } catch {}
    }
    warmUpWatchTickAudio();
    const cxPt = ev.nativeEvent?.clientX ?? ev.clientX ?? 0;
    const cyPt = ev.nativeEvent?.clientY ?? ev.clientY ?? 0;
    isDraggingRef.current = true;
    setDraggingVisual(true);
    isInteractiveDragSv?.set(1);
    callbacksRef.current.onDragStateChange(true);
    measureCenter(() => applyPointerAt(cxPt, cyPt, true));
  };

  const watchPanGesture = usePanGesture({
    enabled: isActive && Platform.OS !== 'web',
    minDistance: 0,
    maxPointers: 1,
    shouldCancelWhenOutside: false,
    block: outerScrollGesture,
    onTouchesDown: () => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(1);
    },
    onBegin: (e) => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(1);
      runOnJS(beginNativeClockDrag)(e.x, e.y);
    },
    onUpdate: (e) => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(1);
      runOnJS(moveNativeClockDrag)(e.x, e.y);
    },
    onFinalize: () => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(0);
      runOnJS(endNativeClockDrag)();
    },
  });

  const cx = width / 2;
  const cy = height / 2;
  const minSide = Math.min(width, height);

  // 12 bold white radial stick indices attached flush to card edges & corners
  const twelveSticks = useMemo(() => {
    return Array.from({ length: 12 }).map((_, i) => {
      const deg = i * 30;
      const rad = (deg * Math.PI) / 180;
      const ux = Math.sin(rad);
      const uy = -Math.cos(rad);
      const tx = Math.abs(ux) > 0.001 ? cx / Math.abs(ux) : 9999;
      const ty = Math.abs(uy) > 0.001 ? cy / Math.abs(uy) : 9999;
      const edgeDist = Math.min(tx, ty);
      const outerR = edgeDist + 3;
      const innerR = edgeDist - 22;
      return {
        i,
        x1: cx + innerR * ux,
        y1: cy + innerR * uy,
        x2: cx + outerR * ux,
        y2: cy + outerR * uy,
      };
    });
  }, [cx, cy]);

  const handLength = Math.round(minSide * 0.42);
  const rotBoxSize = Math.max(width, height);
  const labelText = `Every ${formatIntervalDuration(displayMinutes)}`;
  const centerFontSize = labelText.length > 15 ? 21 : 24;

  return (
    <View
      ref={dialBoxRef}
      style={[styles.squareWatchRoot, { width, height }]}
    >
      {/* 12 Bold White Stick Indices Attached to Corners & Edges - Zero Numbers */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={width} height={height}>
          {twelveSticks.map((s) => (
            <Line
              key={s.i}
              x1={s.x1}
              y1={s.y1}
              x2={s.x2}
              y2={s.y2}
              stroke="#FFFFFF"
              strokeWidth={4.5}
              strokeLinecap="butt"
            />
          ))}
        </Svg>
      </View>

      {/* Single Rotating Watch Hand (120Hz GPU Animated) */}
      <RNAnimated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: cx - rotBoxSize / 2,
          top: cy - rotBoxSize / 2,
          width: rotBoxSize,
          height: rotBoxSize,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ rotate: rotateInterpolate }],
          zIndex: 2,
        }}
      >
        <View
          style={{
            position: 'absolute',
            top: rotBoxSize / 2 - handLength,
            width: 3.6,
            height: handLength + 16,
            borderRadius: 2,
            backgroundColor: '#FFFFFF',
          }}
        />
      </RNAnimated.View>

      {/* Center Instrument Serif Time Readout */}
      <View pointerEvents="none" style={styles.watchCenterReadoutWrap}>
        <View
          style={[
            styles.watchCenterPillBackdrop,
            { maxWidth: Math.round(width * 0.74) },
          ]}
        >
          <Text
            style={[
              styles.watchCenterDurationText,
              {
                fontSize: centerFontSize,
                lineHeight: Math.round(centerFontSize * 1.15),
              },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {labelText}
          </Text>
        </View>
      </View>

      {/* Full-Card Gesture Hit Surface */}
      {isActive ? (
        Platform.OS === 'web' ? (
          <View
            {...({
              onPointerDown: handleWebPointerDown,
              onTouchStart: (e: { stopPropagation?: () => void }) => {
                e.stopPropagation?.();
                isInteractiveDragSv?.set(1);
                callbacksRef.current.onDragStateChange(true);
              },
              onTouchMove: (e: {
                preventDefault?: () => void;
                stopPropagation?: () => void;
              }) => {
                e.preventDefault?.();
                e.stopPropagation?.();
              },
              onWheel: (e: { stopPropagation?: () => void }) => {
                e.stopPropagation?.();
              },
            } as object)}
            style={[
              styles.watchHitSurface,
              {
                cursor: draggingVisual ? 'grabbing' : 'grab',
                touchAction: 'none',
                userSelect: 'none',
              } as object,
            ]}
          />
        ) : (
          <GestureDetector gesture={watchPanGesture} touchAction="none">
            <View style={styles.watchHitSurface} />
          </GestureDetector>
        )
      ) : null}
    </View>
  );
};

interface AnimatedLiquidTileProps {
  label: string;
  sublabel?: string;
  image: ImageSource | number | undefined;
  fallbackImage?: ImageSource | number | undefined;
  accentColor: string;
  darkFrame?: boolean;
  isDoneDot?: boolean;
  index: number;
  tileSize: number;
  tileGap: number;
  sidePad: number;
  viewportWidth: number;
  isSelected: boolean;
  expandProgress: SharedValue<number>;
  onPress: () => void;
}

const AnimatedLiquidTile: React.FC<AnimatedLiquidTileProps> = ({
  label,
  sublabel,
  image,
  fallbackImage,
  accentColor,
  darkFrame = false,
  isDoneDot = false,
  index,
  tileSize,
  tileGap,
  sidePad,
  viewportWidth,
  isSelected,
  expandProgress,
  onPress,
}) => {
  const [erroredImageKey, setErroredImageKey] = useState<string | null>(null);
  const imageKey =
    typeof image === 'object' && image && 'uri' in image ? String(image.uri || '') : String(image || '');
  const imageErrored = imageKey.length > 0 && erroredImageKey === imageKey;
  const effectiveImageSource = imageErrored && fallbackImage ? fallbackImage : image;
  const tileRestCenterX = sidePad + index * (tileSize + tileGap) + tileSize / 2;
  const collapsedShiftX = viewportWidth / 2 - tileRestCenterX;
  const swayTiltDeg = (index - 1.5) * 3.8;
  const waveDelay = Math.min(0.14, Math.abs(index - 1.5) * 0.042);

  const animStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    // Slight ripple delay outward from center while leaking simultaneously
    const lp = interpolate(
      p,
      [0, waveDelay, Math.min(0.95, 0.82 + waveDelay * 0.4), 1],
      [0, 0.01, 0.99, 1],
      Extrapolation.CLAMP
    );

    const translateY = interpolate(
      lp,
      [0, 0.35, 0.78, 0.92, 1],
      [-tileSize - 44, -18, 5, -1, 0],
      Extrapolation.CLAMP
    );
    // Spill vertically out of the liquid meniscus first, then fan/flow horizontally across slider
    const translateX = interpolate(
      lp,
      [0, 0.16, 0.56, 0.92, 1],
      [collapsedShiftX, collapsedShiftX * 0.86, collapsedShiftX * 0.24, 0, 0],
      Extrapolation.CLAMP
    );
    // Classic liquid squash & stretch: narrow-tall droplet during pour -> wide soft settle -> crisp square
    const scaleY = interpolate(
      lp,
      [0, 0.25, 0.62, 0.86, 1],
      [1.22, 1.26, 1.05, 0.93, 1],
      Extrapolation.CLAMP
    );
    const scaleX = interpolate(
      lp,
      [0, 0.25, 0.62, 0.86, 1],
      [0.64, 0.74, 0.96, 1.06, 1],
      Extrapolation.CLAMP
    );
    const rotateDeg = interpolate(
      lp,
      [0, 0.45, 0.85, 1],
      [swayTiltDeg, swayTiltDeg * 0.45, 0, 0],
      Extrapolation.CLAMP
    );
    const opacity = interpolate(
      lp,
      [0, 0.06, 0.22, 1],
      [0, 0.72, 1, 1],
      Extrapolation.CLAMP
    );

    return {
      opacity,
      transform: [
        { translateX },
        { translateY },
        { scaleX },
        { scaleY },
        { rotate: `${rotateDeg}deg` },
      ],
    };
  }, [collapsedShiftX, swayTiltDeg, tileSize, waveDelay]);

  const squareMorphStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    const lp = interpolate(
      p,
      [0, waveDelay, Math.min(0.95, 0.82 + waveDelay * 0.4), 1],
      [0, 0.01, 0.99, 1],
      Extrapolation.CLAMP
    );
    const morphRadius = interpolate(lp, [0, 0.35, 0.72, 1], [38, 32, 22, 18], Extrapolation.CLAMP);
    return {
      borderRadius: morphRadius,
    };
  }, [waveDelay]);

  const fluidBorderOverlayStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    const lp = interpolate(
      p,
      [0, waveDelay, Math.min(0.95, 0.82 + waveDelay * 0.4), 1],
      [0, 0.01, 0.99, 1],
      Extrapolation.CLAMP
    );
    const morphRadius = interpolate(lp, [0, 0.35, 0.72, 1], [38, 32, 22, 18], Extrapolation.CLAMP);
    if (isSelected) {
      return {
        borderRadius: morphRadius,
        borderWidth: 2.5,
        opacity: 1,
      };
    }
    const borderOpacity = interpolate(
      lp,
      [0, 0.65, 0.92, 1],
      [1, 1, 0.2, 0],
      Extrapolation.CLAMP
    );
    const strokeW = interpolate(
      lp,
      [0, 0.65, 0.96, 1],
      [3.5, 3, 0.8, 0],
      Extrapolation.CLAMP
    );
    return {
      borderRadius: morphRadius,
      borderWidth: strokeW,
      opacity: borderOpacity,
    };
  }, [isSelected, waveDelay]);

  return (
    <Animated.View style={[styles.recTileWrap, { width: tileSize + 8 }, animStyle]}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.recTilePressable,
          pressed && { transform: [{ scale: 0.96 }] },
        ]}
      >
        <Animated.View
          style={[
            styles.recSquareBox,
            { width: tileSize, height: tileSize },
            darkFrame && styles.recDarkFrame,
            isSelected && { shadowColor: accentColor, shadowOpacity: 0.3 },
            squareMorphStyle,
          ]}
        >
          <Image
            source={effectiveImageSource}
            style={styles.recSquareImage}
            contentFit="cover"
            cachePolicy="memory-disk"
            onError={() => {
              if (fallbackImage) {
                setErroredImageKey(imageKey);
              }
            }}
          />
          {isDoneDot ? <View style={styles.recTileDoneDot} pointerEvents="none" /> : null}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.recFluidBorderOverlay,
              { borderColor: accentColor },
              fluidBorderOverlayStyle,
            ]}
          />
        </Animated.View>
        <Text
          style={[
            styles.recFoodName,
            isSelected && { color: accentColor, fontFamily: Typography.fontFamilies.sansBold },
          ]}
          numberOfLines={2}
        >
          {label}
        </Text>
        {sublabel ? (
          <Text style={styles.recSublabel} numberOfLines={1}>
            {sublabel}
          </Text>
        ) : null}
      </Pressable>
    </Animated.View>
  );
};

interface AnimatedRoutineCardProps {
  entry: DeckEntry;
  flatIndex: number;
  totalCardsCount: number;
  cardWidth: number;
  cardHeight: number;
  expandedHeight: number;
  expandedLiftY: number;
  expandedScale: number;
  cardStep: number;
  editCardStep: number;
  pushDownPx: number;
  scrollY: SharedValue<number>;
  expandProgress: SharedValue<number>;
  waterOpenSv: SharedValue<number>;
  expandedAnchorSv: SharedValue<number>;
  editProgressSv: SharedValue<number>;
  dragFromIdxSv: SharedValue<number>;
  dragHoverIdxSv: SharedValue<number>;
  dragStartScrollYSv: SharedValue<number>;
  dragTranslateXSv: SharedValue<number>;
  dragTranslateYSv: SharedValue<number>;
  isEditMode: boolean;
  isThisCardExpanded: boolean;
  streakCount: number;
  isStreakFulfilled: boolean;
  onPress: (kind: RoutineCardKind, flatIndex: number) => void;
  onRemoveCard: (kind: RoutineCardKind) => void;
  onDragStart: (startScrollY: number) => void;
  onDragPointerMove: (absY: number) => void;
  onDragStop: () => void;
  onCommitReorder: (fromIdx: number, toIdx: number) => void;
  children: React.ReactNode;
}

const AnimatedRoutineCard: React.FC<AnimatedRoutineCardProps> = ({
  entry,
  flatIndex,
  totalCardsCount,
  cardWidth,
  cardHeight,
  expandedHeight,
  expandedLiftY,
  expandedScale,
  cardStep,
  editCardStep,
  pushDownPx,
  scrollY,
  expandProgress,
  waterOpenSv,
  expandedAnchorSv,
  editProgressSv,
  dragFromIdxSv,
  dragHoverIdxSv,
  dragStartScrollYSv,
  dragTranslateXSv,
  dragTranslateYSv,
  isEditMode,
  isThisCardExpanded,
  streakCount,
  isStreakFulfilled,
  onPress,
  onRemoveCard,
  onDragStart,
  onDragPointerMove,
  onDragStop,
  onCommitReorder,
  children,
}) => {
  const baseTilt = CARD_TILT_DEGREES[entry.kind];

  const slotAnimStyle = useAnimatedStyle(() => {
    const ep = editProgressSv.value;
    const h = interpolate(ep, [0, 1], [cardStep, editCardStep], Extrapolation.CLAMP);
    const isDragged = dragFromIdxSv.value === flatIndex;
    return {
      height: h,
      zIndex: isDragged ? 240 : isThisCardExpanded ? 30 : 1,
    };
  }, [cardStep, editCardStep, flatIndex, isThisCardExpanded]);

  const animStyle = useAnimatedStyle(() => {
    const centerOffset = flatIndex * cardStep;
    const rel = (scrollY.value - centerOffset) / cardStep;

    const baseScale = interpolate(
      rel,
      [-1.3, -1, 0, 1, 1.3],
      [0.78, 0.86, 1.0, 0.88, 0.8],
      Extrapolation.CLAMP
    );
    const baseOpacity = interpolate(
      rel,
      [-1.5, -1, 0, 0.72, 1.08],
      [0.35, 0.96, 1.0, 0.34, 0.0],
      Extrapolation.CLAMP
    );
    const baseRotateDeg = interpolate(
      rel,
      [-1, 0, 1],
      [-baseTilt * 0.65, baseTilt, baseTilt * 0.35],
      Extrapolation.CLAMP
    );
    const baseTranslateY = interpolate(
      rel,
      [-1, 0, 1],
      [-14, 0, 18],
      Extrapolation.CLAMP
    );

    const p = expandProgress.value;
    const anchorIdx = expandedAnchorSv.value;
    const ep = editProgressSv.value;

    let scale = interpolate(ep, [0, 1], [baseScale, 0.7], Extrapolation.CLAMP);
    let opacity = interpolate(ep, [0, 1], [baseOpacity, 1], Extrapolation.CLAMP);
    // Keep original alternating card tilt intact in Edit Mode
    let rotateDeg = interpolate(
      ep,
      [0, 1],
      [baseRotateDeg, baseTilt],
      Extrapolation.CLAMP
    );
    let translateX = 0;
    let translateY = interpolate(ep, [0, 1], [baseTranslateY, 0], Extrapolation.CLAMP);
    let animatedHeight = cardHeight;

    if (p > 0.001 && ep < 0.05) {
      if (flatIndex === anchorIdx) {
        scale = interpolate(p, [0, 1], [baseScale, expandedScale], Extrapolation.CLAMP);
        rotateDeg = interpolate(p, [0, 1], [baseRotateDeg, 0], Extrapolation.CLAMP);
        translateY = interpolate(p, [0, 1], [baseTranslateY, expandedLiftY], Extrapolation.CLAMP);
        if (expandedHeight !== cardHeight) {
          animatedHeight = interpolate(
            p,
            [0, 1],
            [cardHeight, expandedHeight],
            Extrapolation.CLAMP
          );
        }
        opacity = 1;
      } else if (flatIndex > anchorIdx) {
        // Push lower cards down smoothly without removing them
        const pushExtra = flatIndex === anchorIdx + 1 ? pushDownPx : pushDownPx + 24;
        translateY = baseTranslateY + p * pushExtra;
        scale = interpolate(p, [0, 1], [baseScale, Math.min(baseScale, 0.86)], Extrapolation.CLAMP);
        opacity = interpolate(p, [0, 1], [baseOpacity, Math.max(0.62, baseOpacity * 0.84)], Extrapolation.CLAMP);
      } else {
        translateY = baseTranslateY - p * 85;
        opacity = baseOpacity * (1 - p);
      }
    }

    // Hold-to-drag free 2D float with vertical slot displacement + auto-scroll compensation
    const fromIdx = dragFromIdxSv.value;
    const hoverIdx = dragHoverIdxSv.value;
    if (ep > 0.5 && fromIdx >= 0) {
      if (flatIndex === fromIdx) {
        translateX = dragTranslateXSv.value;
        translateY = dragTranslateYSv.value + (scrollY.value - dragStartScrollYSv.value);
        scale = 0.76;
        rotateDeg = baseTilt + Math.max(-7.5, Math.min(7.5, dragTranslateXSv.value * 0.04));
        opacity = 0.98;
      } else {
        let shiftY = 0;
        if (fromIdx < hoverIdx && flatIndex > fromIdx && flatIndex <= hoverIdx) {
          shiftY = -editCardStep;
        } else if (fromIdx > hoverIdx && flatIndex >= hoverIdx && flatIndex < fromIdx) {
          shiftY = editCardStep;
        }
        translateY = withTiming(shiftY, { duration: 150 });
      }
    }

    return {
      height: animatedHeight,
      opacity,
      zIndex: flatIndex === fromIdx ? 240 : flatIndex === anchorIdx && p > 0.01 ? 30 : 1,
      transform: [
        { translateX },
        { translateY },
        { scale },
        { rotate: `${rotateDeg}deg` },
      ],
    };
  }, [
    baseTilt,
    cardHeight,
    cardStep,
    editCardStep,
    expandedHeight,
    expandedLiftY,
    expandedScale,
    flatIndex,
    pushDownPx,
  ]);

  const removeBadgeAnimStyle = useAnimatedStyle(() => {
    const ep = editProgressSv.value;
    const isDragged = dragFromIdxSv.value === flatIndex;
    return {
      opacity: isDragged ? 0 : ep,
      transform: [{ scale: interpolate(ep, [0, 1], [0.5, 1], Extrapolation.CLAMP) }],
    };
  }, [flatIndex]);

  const dragPanGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(isEditMode)
        .activateAfterLongPress(190)
        .maxPointers(1)
        .onStart(() => {
          dragStartScrollYSv.set(scrollY.value);
          dragFromIdxSv.set(flatIndex);
          dragHoverIdxSv.set(flatIndex);
          dragTranslateXSv.set(0);
          dragTranslateYSv.set(0);
          runOnJS(onDragStart)(scrollY.value);
        })
        .onUpdate((e) => {
          dragTranslateXSv.set(e.translationX);
          dragTranslateYSv.set(e.translationY);
          runOnJS(onDragPointerMove)(e.absoluteY);
        })
        .onEnd((e) => {
          const effectiveDeltaY =
            e.translationY + (scrollY.value - dragStartScrollYSv.get());
          const movedSlots = Math.round(effectiveDeltaY / editCardStep);
          const targetIdx = Math.max(
            0,
            Math.min(totalCardsCount - 1, flatIndex + movedSlots)
          );
          if (targetIdx !== flatIndex) {
            runOnJS(onCommitReorder)(flatIndex, targetIdx);
          } else {
            dragFromIdxSv.set(-1);
            dragHoverIdxSv.set(-1);
            dragTranslateXSv.set(withTiming(0, { duration: 150 }));
            dragTranslateYSv.set(withTiming(0, { duration: 150 }));
            runOnJS(onDragStop)();
          }
        })
        .onFinalize((_, success) => {
          if (!success && dragFromIdxSv.get() === flatIndex) {
            dragFromIdxSv.set(-1);
            dragHoverIdxSv.set(-1);
            dragTranslateXSv.set(withTiming(0, { duration: 150 }));
            dragTranslateYSv.set(withTiming(0, { duration: 150 }));
            runOnJS(onDragStop)();
          }
        }),
    [
      dragFromIdxSv,
      dragHoverIdxSv,
      dragStartScrollYSv,
      dragTranslateXSv,
      dragTranslateYSv,
      editCardStep,
      flatIndex,
      isEditMode,
      onCommitReorder,
      onDragPointerMove,
      onDragStart,
      onDragStop,
      scrollY,
      totalCardsCount,
    ]
  );

  return (
    <Animated.View style={[styles.cardSlot, slotAnimStyle]}>
      <Animated.View
        style={[
          styles.cardAnimatedWrap,
          { width: cardWidth },
          Platform.OS === 'web' && isEditMode ? ({ userSelect: 'none' } as object) : undefined,
          animStyle,
        ]}
      >
        <GestureDetector gesture={dragPanGesture}>
          <Pressable
            disabled={isEditMode || isThisCardExpanded}
            onPress={() => {
              if (!isEditMode && !isThisCardExpanded) onPress(entry.kind, flatIndex);
            }}
            style={({ pressed }) => [
              styles.cardPressable,
              isEditMode && styles.cardPressableEditOutline,
              !isEditMode && pressed && !isThisCardExpanded && { transform: [{ scale: 0.985 }] },
            ]}
          >
            <View
              pointerEvents={isEditMode ? 'none' : 'auto'}
              style={{ flex: 1 }}
            >
              {children}
            </View>
          </Pressable>
        </GestureDetector>

        <RoutineCardFlameBadge
          streak={streakCount}
          fulfilledToday={isStreakFulfilled}
          editProgressSv={editProgressSv}
          cardIndex={flatIndex}
          expandedAnchorSv={expandedAnchorSv}
          waterOpenSv={waterOpenSv}
        />

        {isEditMode ? (
          <Animated.View
            style={[styles.editRemoveCrossWrap, removeBadgeAnimStyle]}
          >
            <Pressable
              onPress={() => onRemoveCard(entry.kind)}
              hitSlop={14}
              accessibilityLabel={`Remove ${entry.kind} card`}
              style={({ pressed }) => [
                styles.editRemoveCrossBadge,
                pressed && { transform: [{ scale: 0.9 }], opacity: 0.85 },
              ]}
            >
              <X size={17} color="#FFFFFF" strokeWidth={2.8} />
            </Pressable>
          </Animated.View>
        ) : null}
      </Animated.View>
    </Animated.View>
  );
};

interface PerCardFadeProps {
  cardIndex: number;
  expandedAnchorSv: SharedValue<number>;
  waterOpenSv: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
  children: React.ReactNode;
}

/** Fades photo backdrops/headers out only when this card index is the active expanded card. */
const PerCardBackdropFade: React.FC<PerCardFadeProps> = ({
  cardIndex,
  expandedAnchorSv,
  waterOpenSv,
  style,
  pointerEvents = 'none',
  children,
}) => {
  const animStyle = useAnimatedStyle(() => {
    const localOpen = expandedAnchorSv.value === cardIndex ? waterOpenSv.value : 0;
    return {
      opacity: interpolate(localOpen, [0, 0.45, 1], [1, 0, 0], Extrapolation.CLAMP),
    };
  }, [cardIndex]);

  return (
    <Animated.View pointerEvents={pointerEvents} style={[style, animStyle]}>
      {children}
    </Animated.View>
  );
};

/** Fades resting summary out only for the currently expanded card index. */
const PerCardSummaryFade: React.FC<PerCardFadeProps> = ({
  cardIndex,
  expandedAnchorSv,
  waterOpenSv,
  style,
  pointerEvents = 'auto',
  children,
}) => {
  const animStyle = useAnimatedStyle(() => {
    const localOpen = expandedAnchorSv.value === cardIndex ? waterOpenSv.value : 0;
    return {
      opacity: interpolate(localOpen, [0, 0.25, 1], [1, 0, 0], Extrapolation.CLAMP),
    };
  }, [cardIndex]);

  return (
    <Animated.View pointerEvents={pointerEvents} style={[style, animStyle]}>
      {children}
    </Animated.View>
  );
};

/** Reveals an inline expanded card overlay only for the active expanded card index. */
const PerCardOverlayFade: React.FC<PerCardFadeProps> = ({
  cardIndex,
  expandedAnchorSv,
  waterOpenSv,
  style,
  pointerEvents = 'none',
  children,
}) => {
  const animStyle = useAnimatedStyle(() => {
    const localOpen = expandedAnchorSv.value === cardIndex ? waterOpenSv.value : 0;
    return {
      opacity: interpolate(localOpen, [0.35, 0.85, 1], [0, 1, 1], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(localOpen, [0.35, 1], [0.92, 1], Extrapolation.CLAMP) },
      ],
    };
  }, [cardIndex]);

  return (
    <Animated.View pointerEvents={pointerEvents} style={[style, animStyle]}>
      {children}
    </Animated.View>
  );
};

interface InlineExpandCrossfadeProps {
  cardIndex: number;
  expandedAnchorSv: SharedValue<number>;
  waterOpenSv: SharedValue<number>;
  isExpanded: boolean;
  restingStyle?: StyleProp<ViewStyle>;
  restingContent: React.ReactNode;
  expandedContent: React.ReactNode;
}

/** Pairs per-card resting & expanded layers so opening one card never opens sibling cards. */
const InlineExpandCrossfade: React.FC<InlineExpandCrossfadeProps> = ({
  cardIndex,
  expandedAnchorSv,
  waterOpenSv,
  isExpanded,
  restingStyle,
  restingContent,
  expandedContent,
}) => (
  <>
    <PerCardSummaryFade
      cardIndex={cardIndex}
      expandedAnchorSv={expandedAnchorSv}
      waterOpenSv={waterOpenSv}
      pointerEvents={isExpanded ? 'none' : 'auto'}
      style={restingStyle}
    >
      {restingContent}
    </PerCardSummaryFade>
    <PerCardOverlayFade
      cardIndex={cardIndex}
      expandedAnchorSv={expandedAnchorSv}
      waterOpenSv={waterOpenSv}
      pointerEvents={isExpanded ? 'box-none' : 'none'}
      style={styles.watchFullOverlay}
    >
      {expandedContent}
    </PerCardOverlayFade>
  </>
);

interface TiltedCalendarPairButtonProps {
  dayNumber: string;
  weekdayShort: string;
  onPress: () => void;
}

const TiltedCalendarPairButton: React.FC<TiltedCalendarPairButtonProps> = ({
  dayNumber,
  weekdayShort,
  onPress,
}) => {
  const swaySv = useSharedValue<number>(0);

  useEffect(() => {
    swaySv.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 1900, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [swaySv]);

  const backPageStyle = useAnimatedStyle(() => {
    const rot = interpolate(swaySv.value, [0, 1], [8.5, 13.5], Extrapolation.CLAMP);
    const tx = interpolate(swaySv.value, [0, 1], [6, 9], Extrapolation.CLAMP);
    const ty = interpolate(swaySv.value, [0, 1], [-1, -3], Extrapolation.CLAMP);
    return {
      transform: [{ translateX: tx }, { translateY: ty }, { rotate: `${rot}deg` }],
    };
  }, []);

  const frontPageStyle = useAnimatedStyle(() => {
    const rot = interpolate(swaySv.value, [0, 1], [-7.5, -3.5], Extrapolation.CLAMP);
    const tx = interpolate(swaySv.value, [0, 1], [-5, -7], Extrapolation.CLAMP);
    const ty = interpolate(swaySv.value, [0, 1], [1, 2.5], Extrapolation.CLAMP);
    return {
      transform: [{ translateX: tx }, { translateY: ty }, { rotate: `${rot}deg` }],
    };
  }, []);

  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityLabel="Open Your Plan"
      style={({ pressed }) => [
        styles.calendarPairHit,
        pressed && { transform: [{ scale: 0.92 }], opacity: 0.88 },
      ]}
    >
      {/* Back tilted miniature calendar card */}
      <Animated.View style={[styles.miniCalCardBack, backPageStyle]}>
        <View style={styles.miniCalBackHeader}>
          <View style={styles.miniCalRingDark} />
          <View style={styles.miniCalRingDark} />
        </View>
        <View style={styles.miniCalBackGrid}>
          {Array.from({ length: 6 }).map((_, i) => (
            <View key={i} style={styles.miniCalBackDot} />
          ))}
        </View>
      </Animated.View>

      {/* Front tilted miniature calendar card */}
      <Animated.View style={[styles.miniCalCardFront, frontPageStyle]}>
        <View style={styles.miniCalFrontHeader}>
          <Text style={styles.miniCalFrontWeek} numberOfLines={1}>
            {weekdayShort}
          </Text>
        </View>
        <View style={styles.miniCalFrontBody}>
          <Text style={styles.miniCalFrontNum} numberOfLines={1}>
            {dayNumber}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
};

interface TodaysRoutineScreenProps {
  onClose: () => void;
}

export const TodaysRoutineScreen: React.FC<TodaysRoutineScreenProps> = ({ onClose }) => {
  const insets = useSafeAreaInsets();
  const { width: winWidth, height: winHeight } = useWindowDimensions();

  const {
    userProfile,
    updateUserProfile,
    activities,
    completionsByDate,
    fetchHabitHistoryForYear,
    recentMeals,
    currentLocalDate,
    todaysNutrition,
    activeMasterPlan,
    featuredWorkout,
    latestWorkoutActivity,
    waterLoggedMl,
    waterTargetMl,
    pedometerState,
    sleepSession,
    sleepHistory,
    sleepSchedule,
    autoSleepPrompt,
    startSleep,
    wakeUp,
    confirmAutoSleep,
    dismissAutoSleep,
    setActiveModal,
    setActiveTab,
    saveMealToDiary,
    toggleActivityCompletion,
    openWorkoutActivity,
    openRoutineWorkoutSession,
    completeActiveWorkout,
    sendChatMessage,
    startCall,
    routineSyncBundle,
    refreshRoutineSyncState,
    routineDeepLink,
    clearRoutineDeepLink,
  } = useApp();

  const [activeCardIdx, setActiveCardIdx] = useState<number>(0);
  const [expandedCardKind, setExpandedCardKind] = useState<
    RoutineCardKind | null
  >(null);
  const [activeTrayKind, setActiveTrayKind] = useState<RoutineCardKind>('food');
  const [expandedAnchorIdx, setExpandedAnchorIdx] = useState<number>(0);
  const [selectedFoodId, setSelectedFoodId] = useState<string | null>(null);
  const [loggedFoodIds, setLoggedFoodIds] = useState<Record<string, boolean>>({});
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null);
  const [completedExerciseIds, setCompletedExerciseIds] = useState<Record<string, boolean>>({});
  const [savedDoneExercisesSnapshot, setSavedDoneExercisesSnapshot] = useState<
    RoutineWorkoutExercise[]
  >([]);
  const [skincarePhase, setSkincarePhase] = useState<SkincarePhase>(getDefaultSkincarePhase);
  const [selectedSkincareStepId, setSelectedSkincareStepId] = useState<string | null>(null);
  const [skincareDoneMap, setSkincareDoneMap] = useState<Record<string, boolean>>({});
  const [spfConfig, setSpfConfig] = useState<SpfTimerConfig>(DEFAULT_SPF_TIMER_CONFIG);
  const [spfMinutes, setSpfMinutes] = useState<number>(120);
  const [spfSessionKey, setSpfSessionKey] = useState<number>(0);
  const [hairState, setHairState] = useState<DailyHairState>(DEFAULT_DAILY_HAIR_STATE);
  const [selectedHairStepId, setSelectedHairStepId] = useState<string | null>(null);
  const [massageSecondsLeft, setMassageSecondsLeft] = useState<number>(240);
  const [isMassageRunning, setIsMassageRunning] = useState<boolean>(false);
  const [pcosState, setPcosState] = useState<DailyPcosState>(DEFAULT_DAILY_PCOS_STATE);
  const [pcosCycleMeta, setPcosCycleMeta] = useState<PcosCycleMeta>(getDefaultPcosCycleMeta);
  const [gutState, setGutState] = useState<DailyGutState>(DEFAULT_DAILY_GUT_STATE);
  const [gutTiming, setGutTiming] = useState<GutTimingMeta>(getDefaultGutTimingMeta);
  const [mmcElapsedMinutes, setMmcElapsedMinutes] = useState<number>(160);
  const [weeklyMicrobiome, setWeeklyMicrobiome] = useState<WeeklyMicrobiomeState>({
    isoWeekKey: getIsoWeekKey(),
    plantIds: [],
  });
  const [metabolicState, setMetabolicState] = useState<DailyMetabolicState>(
    DEFAULT_DAILY_METABOLIC_STATE
  );
  const [weeklyZone2, setWeeklyZone2] = useState<WeeklyMetabolicZone2State>({
    isoWeekKey: getIsoWeekKey(),
    minutesByDate: {},
    vo2BurstsByDate: {},
  });
  const [weightLogsMap, setWeightLogsMap] = useState<WeightLogsMap>({});
  const [calorieBankAdj, setCalorieBankAdj] = useState<CalorieAdjustmentsMap>({});
  const [isInlineInputFocused, setIsInlineInputFocused] = useState<boolean>(false);
  const [activeCardKinds, setActiveCardKinds] = useState<RoutineCardKind[]>(() =>
    getDefaultRoutineCardsForGoal(userProfile.selectedGoal)
  );
  const [layoutCommitTick, setLayoutCommitTick] = useState<number>(0);
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [isDraggingCard, setIsDraggingCard] = useState<boolean>(false);
  const [showCardLibraryModal, setShowCardLibraryModal] = useState<boolean>(false);
  const [workoutStudioTab, setWorkoutStudioTab] = useState<WorkoutStudioInitialTab | null>(null);
  const [cardStreaksMap, setCardStreaksMap] = useState<CardStreaksMap>(() =>
    createEmptyCardStreaksMap()
  );
  const streaksHydratedRef = useRef<boolean>(false);
  const streakSyncTimerRef = useRef<any>(null);
  const [waterReminderConfig, setWaterReminderConfig] = useState<WaterReminderConfig>(
    DEFAULT_WATER_REMINDER_CONFIG
  );
  const [watchMinutes, setWatchMinutes] = useState<number>(120);
  const [watchSessionKey, setWatchSessionKey] = useState<number>(0);
  const [selectedDayOffset, setSelectedDayOffset] = useState<number>(0);
  const [anchorDateIso, setAnchorDateIso] = useState<string | null>(null);
  const [showCalendarModal, setShowCalendarModal] = useState<boolean>(false);
  const [stepHistoryByDate, setStepHistoryByDate] = useState<Record<string, StepSummary>>({});
  const [isDraggingDial, setIsDraggingDial] = useState<boolean>(false);
  const isDraggingDialRef = useRef<boolean>(false);
  const [askText, setAskText] = useState<string>('');
  const [foodImageMap, setFoodImageMap] = useState<Record<string, string>>({});

  const isAnyExpanded = expandedCardKind !== null;

  const assessment = userProfile.surveyAssessment;

  const scrollRef = useRef<any>(null);
  const deckViewportRef = useRef<any>(null);
  const viewportBoundsRef = useRef<{ top: number; bottom: number; height: number }>({
    top: 140,
    bottom: 720,
    height: 580,
  });
  const contentHeightRef = useRef<number>(1800);
  const dragScrollYRef = useRef<number>(0);
  const autoScrollVelocityRef = useRef<number>(0);
  const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dayStripRef = useRef<any>(null);
  const dayLayoutsRef = useRef<Record<number, { x: number; width: number }>>({});
  const foodTrayScrollRef = useRef<any>(null);
  const webWheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collapseLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCollapsingRef = useRef<boolean>(false);

  const frameWidth = Math.min(404, winWidth);
  const frameHeight = Platform.OS === 'web' ? Math.min(856, winHeight) : winHeight;
  const cardWidth = Math.min(282, Math.max(244, Math.round(frameWidth * 0.71)));
  const cardHeight = Math.min(260, Math.max(196, Math.round(frameHeight * 0.3)));
  const cardGap = 24;
  const cardStep = cardHeight + cardGap;
  const editCardStep = Math.round(cardHeight * 0.7) + 18;

  // Frame/tray geometry matching the bottom edge of expanded cards cleanly
  const tileSidePad = 20;
  const tileGap = 10;
  const recTileSize = Math.min(106, Math.max(88, Math.round((frameWidth - 78) / 3)));
  const pushDownPx = Math.max(176, recTileSize + 84);
  const topPad = 14;
  const bottomPad = Math.max(240, Math.round(frameHeight - cardHeight - topPad - 24));
  const waterExpandedHeight = Math.round(cardHeight * 1.2);
  const waterExtraHeight = waterExpandedHeight - cardHeight;
  const waterLiftY = Math.round(waterExtraHeight * 0.25) - 6;
  const spfExpandedHeight = Math.round(cardHeight * 1.24);
  const spfExtraHeight = spfExpandedHeight - cardHeight;
  const spfLiftY = Math.round(spfExtraHeight * 0.25) - 8;
  const ledgerExpandedHeight = Math.max(310, Math.round(cardHeight * 1.44));
  const ledgerExtraHeight = ledgerExpandedHeight - cardHeight;
  const ledgerLiftY = Math.round(ledgerExtraHeight * 0.2) - 4;
  const expandedFoodBottomY =
    topPad + cardGap / 2 + FOOD_EXPANDED_LIFT_Y + cardHeight + cardHeight * 0.0175;
  const expandedWaterBottomY =
    topPad +
    cardGap / 2 +
    waterExtraHeight / 2 +
    waterLiftY +
    cardHeight +
    waterExpandedHeight * 0.01;
  const expandedSpfBottomY =
    topPad +
    cardGap / 2 +
    spfExtraHeight / 2 +
    spfLiftY +
    cardHeight +
    spfExpandedHeight * 0.01;
  const waterPushDownPx = 92 + Math.round(waterExtraHeight * 0.85);
  const spfPushDownPx = 92 + Math.round(spfExtraHeight * 0.85);
  const ledgerPushDownPx = Math.round(ledgerExtraHeight * 0.92) + 26;

  const scrollY = useSharedValue<number>(0);
  const expandProgress = useSharedValue<number>(0);
  const waterOpenSv = useSharedValue<number>(0);
  const waterCardOpenSv = useSharedValue<number>(0);
  const expandedAnchorSv = useSharedValue<number>(0);
  const expandedAnchorYSv = useSharedValue<number>(0);
  const isExpandedSv = useSharedValue<number>(0);
  const collapseTriggeredSv = useSharedValue<number>(0);
  const isInlineInputFocusedSv = useSharedValue<number>(0);
  const isInteractiveDragSv = useSharedValue<number>(0);
  const editProgressSv = useSharedValue<number>(0);
  const outerScrollGesture = useNativeGesture({
    disallowInterruption: false,
    shouldCancelWhenOutside: false,
    yieldsToContinuousGestures: true,
  });
  const handleDialDragStateChange = useCallback(
    (dragging: boolean) => {
      isDraggingDialRef.current = dragging;
      isInteractiveDragSv.set(dragging ? 1 : 0);
      setIsDraggingDial(dragging);
    },
    [isInteractiveDragSv]
  );
  const dragFromIdxSv = useSharedValue<number>(-1);
  const dragHoverIdxSv = useSharedValue<number>(-1);
  const dragStartScrollYSv = useSharedValue<number>(0);
  const dragTranslateXSv = useSharedValue<number>(0);
  const dragTranslateYSv = useSharedValue<number>(0);
  const activeCardKindsRef = useRef<RoutineCardKind[]>(activeCardKinds);
  useEffect(() => {
    activeCardKindsRef.current = activeCardKinds;
  }, [activeCardKinds]);
  const layoutMutatedRef = useRef<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    streaksHydratedRef.current = false;
    loadCardStreaksMap(userProfile.id).then((loaded) => {
      if (cancelled) return;
      streaksHydratedRef.current = true;
      setCardStreaksMap(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [userProfile.id]);

  useEffect(() => {
    return () => {
      if (streakSyncTimerRef.current) {
        clearTimeout(streakSyncTimerRef.current);
        streakSyncTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPersistedRoutineLayout(userProfile.id, userProfile.selectedGoal).then((layout) => {
      if (cancelled || layoutMutatedRef.current) return;
      activeCardKindsRef.current = layout.activeKinds;
      setActiveCardKinds(layout.activeKinds);
    });
    return () => {
      cancelled = true;
    };
  }, [userProfile.id, userProfile.selectedGoal]);

  useEffect(() => {
    editProgressSv.set(
      withTiming(isEditMode ? 1 : 0, {
        duration: isEditMode ? 560 : 380,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      })
    );
  }, [editProgressSv, isEditMode]);

  useEffect(() => {
    dragFromIdxSv.set(-1);
    dragHoverIdxSv.set(-1);
    dragTranslateXSv.set(0);
    dragTranslateYSv.set(0);
  }, [dragFromIdxSv, dragHoverIdxSv, dragTranslateXSv, dragTranslateYSv, layoutCommitTick]);

  const deckEntries = useMemo<DeckEntry[]>(() => {
    return activeCardKinds.map((kind, baseIdx) => ({
      key: kind,
      kind,
      cycle: 0,
      baseIdx,
    }));
  }, [activeCardKinds]);

  const availableLibraryCount = Math.max(
    0,
    ALL_ROUTINE_CARD_KINDS.length - activeCardKinds.length
  );

  const persistRoutineCards = useCallback(
    (nextKinds: RoutineCardKind[], customizedFlag: boolean) => {
      layoutMutatedRef.current = true;
      activeCardKindsRef.current = nextKinds;
      setActiveCardKinds(nextKinds);
      const layoutPayload = {
        customized: customizedFlag,
        goalAtInit: userProfile.selectedGoal,
        activeKinds: nextKinds,
      };
      void savePersistedRoutineLayout(userProfile.id, layoutPayload);
      void routineSyncClient.patchCardState({ layoutConfig: layoutPayload });
    },
    [userProfile.id, userProfile.selectedGoal]
  );

  const stopAutoScrollLoop = useCallback(() => {
    autoScrollVelocityRef.current = 0;
    if (autoScrollTimerRef.current) {
      clearInterval(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAutoScrollLoop();
    };
  }, [stopAutoScrollLoop]);

  const measureDeckViewport = useCallback(() => {
    deckViewportRef.current?.measureInWindow?.(
      (_x: number, y: number, _w: number, h: number) => {
        if (h > 0) {
          viewportBoundsRef.current = {
            top: y,
            bottom: y + h,
            height: h,
          };
        }
      }
    );
  }, []);

  const handleDragStart = useCallback(
    (startScrollY: number) => {
      setIsDraggingCard(true);
      dragScrollYRef.current = Math.max(0, startScrollY);
      autoScrollVelocityRef.current = 0;
      measureDeckViewport();
    },
    [measureDeckViewport]
  );

  const handleDragStop = useCallback(() => {
    stopAutoScrollLoop();
    setIsDraggingCard(false);
  }, [stopAutoScrollLoop]);

  const handleDragPointerMove = useCallback(
    (absY: number) => {
      const { top, bottom, height } = viewportBoundsRef.current;
      const edgeZonePx = Math.min(115, Math.round(height * 0.22));
      let nextVel = 0;

      if (absY > bottom - edgeZonePx) {
        const ratio = Math.min(1, (absY - (bottom - edgeZonePx)) / edgeZonePx);
        nextVel = Math.round(3.5 + ratio * 11);
      } else if (absY < top + edgeZonePx) {
        const ratio = Math.min(1, ((top + edgeZonePx) - absY) / edgeZonePx);
        nextVel = -Math.round(3.5 + ratio * 11);
      }

      autoScrollVelocityRef.current = nextVel;

      if (nextVel !== 0 && !autoScrollTimerRef.current) {
        autoScrollTimerRef.current = setInterval(() => {
          const vel = autoScrollVelocityRef.current;
          if (vel === 0) return;
          const maxScroll = Math.max(
            0,
            contentHeightRef.current - viewportBoundsRef.current.height
          );
          const nextY = Math.max(
            0,
            Math.min(maxScroll, dragScrollYRef.current + vel)
          );
          if (Math.abs(nextY - dragScrollYRef.current) > 0.25) {
            dragScrollYRef.current = nextY;
            scrollRef.current?.scrollTo?.({ y: nextY, animated: false });
          }
        }, 16);
      } else if (nextVel === 0 && autoScrollTimerRef.current) {
        clearInterval(autoScrollTimerRef.current);
        autoScrollTimerRef.current = null;
      }
    },
    []
  );

  const handleToggleEditMode = () => {
    warmUpWatchTickAudio();
    playWatchTickSound();
    stopAutoScrollLoop();
    if (!isEditMode) {
      setExpandedCardKind(null);
      setIsInlineInputFocused(false);
      setIsDraggingCard(false);
      setIsEditMode(true);
      scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    } else {
      setIsDraggingCard(false);
      setShowCardLibraryModal(false);
      setIsEditMode(false);
      setLayoutCommitTick((v) => v + 1);
      setActiveCardIdx(0);
      scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    }
  };

  const handleRemoveCardFromDeck = useCallback(
    (kind: RoutineCardKind) => {
      playWatchTickSound();
      const next = activeCardKinds.filter((k) => k !== kind);
      persistRoutineCards(next, true);
    },
    [activeCardKinds, persistRoutineCards]
  );

  const handleCommitCardReorder = useCallback(
    (fromIdx: number, toIdx: number) => {
      stopAutoScrollLoop();
      playWatchTickSound();
      const prev = activeCardKindsRef.current;
      if (
        fromIdx >= 0 &&
        toIdx >= 0 &&
        fromIdx < prev.length &&
        toIdx < prev.length &&
        fromIdx !== toIdx
      ) {
        const next = [...prev];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        persistRoutineCards(next, true);
      }
      setIsDraggingCard(false);
      setLayoutCommitTick((v) => v + 1);
    },
    [persistRoutineCards, stopAutoScrollLoop]
  );

  const handleReorderTick = useCallback(() => {
    playWatchTickSound();
  }, []);

  const cardsTotalCount = activeCardKinds.length;
  useAnimatedReaction(
    () => {
      const fromIdx = dragFromIdxSv.value;
      if (fromIdx < 0) return -1;
      const effectiveDeltaY =
        dragTranslateYSv.value + (scrollY.value - dragStartScrollYSv.value);
      const movedSlots = Math.round(effectiveDeltaY / editCardStep);
      return Math.max(0, Math.min(cardsTotalCount - 1, fromIdx + movedSlots));
    },
    (nextTarget, prevTarget) => {
      if (nextTarget >= 0 && nextTarget !== dragHoverIdxSv.get()) {
        dragHoverIdxSv.set(nextTarget);
        if (prevTarget !== null && prevTarget >= 0) {
          runOnJS(handleReorderTick)();
        }
      }
    },
    [cardsTotalCount, editCardStep, handleReorderTick]
  );

  const handleAddCardFromLibrary = (kind: RoutineCardKind) => {
    playWatchTickSound();
    if (activeCardKinds.includes(kind)) return;
    persistRoutineCards([...activeCardKinds, kind], true);
  };

  const handleAddAllCardsFromLibrary = () => {
    playWatchTickSound();
    const missing = ALL_ROUTINE_CARD_KINDS.filter((k) => !activeCardKinds.includes(k));
    persistRoutineCards([...activeCardKinds, ...missing], true);
  };

  const handleResetGoalDefaults = () => {
    playWatchTickSound();
    const defaults = getDefaultRoutineCardsForGoal(userProfile.selectedGoal);
    persistRoutineCards(defaults, false);
  };

  const collapseActiveDeck = useCallback(() => {
    if (isCollapsingRef.current) return;
    isCollapsingRef.current = true;
    const prevKind = expandedCardKind;
    setExpandedCardKind(null);
    setSelectedFoodId(null);
    setSelectedExerciseId(null);
    setSelectedSkincareStepId(null);
    setSelectedHairStepId(null);
    setIsMassageRunning(false);
    handleDialDragStateChange(false);
    setIsInlineInputFocused(false);

    if (collapseLockTimerRef.current) {
      clearTimeout(collapseLockTimerRef.current);
    }

    const anchorY = expandedAnchorIdx * cardStep;
    scrollRef.current?.scrollTo?.({ y: anchorY, animated: true });

    const lockMs =
      prevKind === 'water' ||
      prevKind === 'skincare_2' ||
      prevKind === 'hair_2' ||
      isInlineLedgerKind(prevKind)
        ? 920
        : 1380;
    collapseLockTimerRef.current = setTimeout(() => {
      isCollapsingRef.current = false;
    }, lockMs);
  }, [cardStep, expandedAnchorIdx, expandedCardKind, handleDialDragStateChange]);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const y = event.contentOffset.y;
      scrollY.value = y;
      if (
        isExpandedSv.value === 1 &&
        collapseTriggeredSv.value === 0 &&
        isInlineInputFocusedSv.value === 0 &&
        isInteractiveDragSv.value === 0
      ) {
        // User scrolls up or down -> reverse animation and return to deck
        if (Math.abs(y - expandedAnchorYSv.value) > 12) {
          collapseTriggeredSv.value = 1;
          runOnJS(collapseActiveDeck)();
        }
      }
    },
  });

  // Load persisted hydration & SPF reminder intervals once
  useEffect(() => {
    loadWaterReminderConfig()
      .then((cfg) => {
        setWaterReminderConfig(cfg);
        setWatchMinutes(cfg.intervalMinutes || 120);
      })
      .catch(() => {});
    loadSpfTimerConfig()
      .then((cfg) => {
        setSpfConfig(cfg);
        setSpfMinutes(cfg.intervalMinutes || 120);
      })
      .catch(() => {});
  }, []);

  // Animate expandProgress + waterOpenSv whenever expandedCardKind changes
  useEffect(() => {
    if (
      expandedCardKind === 'water' ||
      expandedCardKind === 'skincare_2' ||
      expandedCardKind === 'hair_2' ||
      isInlineLedgerKind(expandedCardKind)
    ) {
      expandedAnchorSv.set(expandedAnchorIdx);
      expandedAnchorYSv.set(expandedAnchorIdx * cardStep);
      isExpandedSv.set(1);
      collapseTriggeredSv.set(0);
      const isShortExpand = isInlineLedgerKind(expandedCardKind);
      const openDuration = isShortExpand ? 760 : 880;
      const openEasing = Easing.bezier(0.22, 1, 0.36, 1);
      waterCardOpenSv.set(
        expandedCardKind === 'water'
          ? withTiming(1, { duration: openDuration, easing: openEasing })
          : withTiming(0, { duration: 240 })
      );
      waterOpenSv.set(
        withTiming(1, {
          duration: openDuration,
          easing: openEasing,
        })
      );
      expandProgress.set(
        withTiming(1, {
          duration: openDuration,
          easing: openEasing,
        })
      );
    } else if (
      expandedCardKind === 'food' ||
      expandedCardKind === 'workout' ||
      expandedCardKind === 'skincare_1' ||
      expandedCardKind === 'hair_1'
    ) {
      expandedAnchorSv.set(expandedAnchorIdx);
      expandedAnchorYSv.set(expandedAnchorIdx * cardStep);
      isExpandedSv.set(1);
      collapseTriggeredSv.set(0);
      waterCardOpenSv.set(withTiming(0, { duration: 240 }));
      waterOpenSv.set(withTiming(0, { duration: 240 }));
      expandProgress.set(
        withTiming(1, {
          duration: 1740,
          easing: Easing.bezier(0.2, 0.96, 0.34, 1),
        })
      );
      const resetScrollTimer = setTimeout(() => {
        foodTrayScrollRef.current?.scrollTo({ x: 0, animated: false });
      }, 16);
      return () => clearTimeout(resetScrollTimer);
    } else {
      isExpandedSv.set(0);
      collapseTriggeredSv.set(0);
      const isDialCard =
        activeTrayKind === 'water' ||
        activeTrayKind === 'skincare_2' ||
        activeTrayKind === 'hair_2' ||
        isInlineLedgerKind(activeTrayKind);
      const closeEasing = Easing.bezier(0.22, 1, 0.36, 1);
      waterCardOpenSv.set(
        withTiming(0, {
          duration: activeTrayKind === 'water' ? 820 : 240,
          easing: closeEasing,
        })
      );
      waterOpenSv.set(
        withTiming(0, {
          duration: isDialCard ? 820 : 240,
          easing: closeEasing,
        })
      );
      expandProgress.set(
        withTiming(0, {
          duration: isDialCard ? 820 : 1350,
          easing: Easing.bezier(0.32, 0, 0.2, 1),
        })
      );
    }
  }, [
    activeTrayKind,
    cardStep,
    collapseTriggeredSv,
    expandProgress,
    expandedAnchorIdx,
    expandedAnchorSv,
    expandedAnchorYSv,
    expandedCardKind,
    isExpandedSv,
    waterCardOpenSv,
    waterOpenSv,
  ]);

  // Start cleanly at the top card (Food, index 0) with zero duplicate cycles
  useEffect(() => {
    const timer = setTimeout(() => {
      scrollRef.current?.scrollTo?.({ y: 0, animated: false });
    }, 30);
    return () => clearTimeout(timer);
  }, []);

  const recenterIfBoundary = useCallback(
    (offsetY: number) => {
      if (isAnyExpanded || isCollapsingRef.current || isEditMode) return;
      const maxIdx = Math.max(0, activeCardKinds.length - 1);
      const clampedIdx = Math.max(0, Math.min(maxIdx, Math.round(offsetY / cardStep)));
      setActiveCardIdx(clampedIdx);
    },
    [activeCardKinds.length, cardStep, isAnyExpanded, isEditMode]
  );

  const handleWebOrMomentumScroll = useCallback(
    (offsetY: number) => {
      if (Platform.OS !== 'web') return;
      if (webWheelTimerRef.current) clearTimeout(webWheelTimerRef.current);
      webWheelTimerRef.current = setTimeout(() => {
        recenterIfBoundary(offsetY);
      }, 85);
    },
    [recenterIfBoundary]
  );

  const handleWebWheel = useCallback(
    (event: { nativeEvent?: { deltaY?: number }; deltaY?: number }) => {
      if (
        !isAnyExpanded ||
        isCollapsingRef.current ||
        isDraggingDialRef.current ||
        isInteractiveDragSv.get() === 1
      ) {
        return;
      }
      const dy = event?.nativeEvent?.deltaY ?? event?.deltaY ?? 0;
      if (Math.abs(dy) > 8) {
        collapseActiveDeck();
      }
    },
    [collapseActiveDeck, isAnyExpanded, isInteractiveDragSv]
  );

  // Sync local 30-day step history & habit history when routine or Orange Calendar opens
  useEffect(() => {
    StepPersistenceService.getRecentHistory(32)
      .then((list) => {
        const mapped: Record<string, StepSummary> = {};
        list.forEach((item) => {
          if (item?.date) mapped[item.date] = item;
        });
        setStepHistoryByDate(mapped);
      })
      .catch(() => {});
    if (showCalendarModal) {
      void fetchHabitHistoryForYear(new Date().getFullYear());
    }
  }, [fetchHabitHistoryForYear, showCalendarModal]);

  const actualTodayIso = useMemo(
    () => currentLocalDate || new Date().toISOString().slice(0, 10),
    [currentLocalDate]
  );

  // Scrollable 7-day selector ("27 - Dec 2026", "28 - Dec 2026", ...)
  const weekDays = useMemo(() => {
    const baseIso = anchorDateIso || actualTodayIso;
    const parts = baseIso.split('-').map((n) => parseInt(n, 10));
    const anchorDate =
      parts.length === 3 && parts.every((n) => Number.isFinite(n))
        ? new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0)
        : new Date();

    return Array.from({ length: 7 }).map((_, offset) => {
      const d = new Date(anchorDate);
      d.setDate(anchorDate.getDate() + offset);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const dateIso = `${yyyy}-${mm}-${dd}`;
      const formatted = formatRoutineDateTitle(dateIso);
      const dayNumber = String(d.getDate());
      const weekdayShort = d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();

      return {
        offset,
        dateIso,
        headline: formatted.headline,
        weekdayLabel: formatted.weekdayLabel,
        dayNumber,
        weekdayShort,
      };
    });
  }, [actualTodayIso, anchorDateIso]);

  const activeWeekDay = weekDays[selectedDayOffset] || weekDays[0];
  const dateLabel = activeWeekDay.weekdayLabel;
  const routineDateKey = activeWeekDay.dateIso;
  // Sync routine plans, weights, PCOS cycle, microbiome swaps & caffeine across devices
  useEffect(() => {
    const unsub = subscribeRoutineSyncUpdates((bundle) => {
      const cs = bundle?.cardState;
      if (cs?.pcos_cycle_meta?.cycleStartIso) {
        setPcosCycleMeta((prev) => {
          if (prev.cycleStartIso === cs.pcos_cycle_meta.cycleStartIso) return prev;
          const merged = {
            cycleStartIso: String(cs.pcos_cycle_meta.cycleStartIso),
            typicalCycleDays: Number(cs.pcos_cycle_meta.typicalCycleDays || prev.typicalCycleDays || 34),
          };
          void savePcosCycleMeta(merged);
          return merged;
        });
      }
      if (
        Array.isArray(cs?.layout_config?.activeKinds) &&
        cs.layout_config.activeKinds.length > 0 &&
        cs.layout_config.customized
      ) {
        const allowed = new Set<string>(ALL_ROUTINE_CARD_KINDS);
        const seen = new Set<RoutineCardKind>();
        const normalizedKinds: RoutineCardKind[] = [];
        for (const k of cs.layout_config.activeKinds) {
          if (typeof k === 'string' && allowed.has(k) && !seen.has(k as RoutineCardKind)) {
            seen.add(k as RoutineCardKind);
            normalizedKinds.push(k as RoutineCardKind);
          }
        }
        if (normalizedKinds.length > 0) {
          layoutMutatedRef.current = true;
          if (activeCardKindsRef.current.join('|') !== normalizedKinds.join('|')) {
            activeCardKindsRef.current = normalizedKinds;
            setActiveCardKinds(normalizedKinds);
            void savePersistedRoutineLayout(userProfile.id, {
              customized: true,
              goalAtInit:
                typeof cs.layout_config.goalAtInit === 'string' && cs.layout_config.goalAtInit.trim()
                  ? (cs.layout_config.goalAtInit as Parameters<typeof savePersistedRoutineLayout>[1]['goalAtInit'])
                  : userProfile.selectedGoal,
              activeKinds: normalizedKinds,
            });
          }
        }
      }
      if (cs?.layout_config?.card_streaks) {
        const remoteStreaks = normalizeCardStreaksMap(cs.layout_config.card_streaks);
        setCardStreaksMap((prev) => {
          const merged = { ...prev };
          let changed = false;
          for (const kind of ALL_ROUTINE_CARD_KINDS) {
            const loc = prev[kind];
            const rem = remoteStreaks[kind];
            if (!rem?.lastCompletedDate) continue;
            if (!loc?.lastCompletedDate || rem.lastCompletedDate > loc.lastCompletedDate || rem.streak > loc.streak) {
              merged[kind] = {
                ...rem,
                bestStreak: Math.max(loc?.bestStreak || 0, rem.bestStreak || 0),
              };
              changed = true;
            }
          }
          if (changed) {
            void saveCardStreaksMap(userProfile.id, merged);
          }
          return changed ? merged : prev;
        });
      }
    });
    void refreshRoutineSyncState(actualTodayIso);
    return unsub;
  }, [actualTodayIso, refreshRoutineSyncState, userProfile.id, userProfile.selectedGoal]);

  // Handle "Check out routine" deep-links from Coach Mack chat/calls -> navigate directly to described day & card
  useEffect(() => {
    if (!routineDeepLink) return;
    const tid = setTimeout(() => {
      const targetIso = routineDeepLink.targetDateIso;
      if (targetIso && /^\d{4}-\d{2}-\d{2}$/.test(targetIso)) {
        const baseParts = actualTodayIso.split('-').map((n) => parseInt(n, 10));
        const targetParts = targetIso.split('-').map((n) => parseInt(n, 10));
        const diffDays =
          baseParts.length === 3 && targetParts.length === 3
            ? Math.round(
                (Date.UTC(targetParts[0], targetParts[1] - 1, targetParts[2]) -
                  Date.UTC(baseParts[0], baseParts[1] - 1, baseParts[2])) /
                  (24 * 60 * 60 * 1000)
              )
            : -1;

        if (diffDays >= 0 && diffDays <= 6) {
          setAnchorDateIso(null);
          setSelectedDayOffset(diffDays);
        } else {
          const idxInWeek = weekDays.findIndex((d) => d.dateIso === targetIso);
          if (idxInWeek >= 0) {
            setSelectedDayOffset(idxInWeek);
          } else {
            setAnchorDateIso(targetIso === actualTodayIso ? null : targetIso);
            setSelectedDayOffset(0);
          }
        }
      }
      if (routineDeepLink.cardKind) {
        const cardIdx = activeCardKinds.indexOf(routineDeepLink.cardKind as RoutineCardKind);
        if (cardIdx >= 0) {
          setActiveCardIdx(cardIdx);
          const y = Math.max(0, cardIdx * cardStep);
          scrollY.set(y);
          scrollRef.current?.scrollTo?.({ y, animated: true });
        }
      }
      clearRoutineDeepLink();
    }, 30);
    return () => clearTimeout(tid);
  }, [activeCardKinds, actualTodayIso, cardStep, clearRoutineDeepLink, routineDeepLink, scrollY, weekDays]);

  const dailyRoutineOverride = routineSyncBundle?.dailyPlans?.[routineDateKey] || null;

  const isViewingToday = routineDateKey === actualTodayIso;
  const isPastSelectedDay = routineDateKey < actualTodayIso;

  const loggedMealsForRoutineDate = useMemo(() => {
    const byId = new Map<string, any>();
    for (const m of recentMeals) {
      const mealDate = (m as any).consumptionDate
        ? String((m as any).consumptionDate).slice(0, 10)
        : m.timestamp
        ? String(m.timestamp).slice(0, 10)
        : '';
      if (mealDate === routineDateKey) {
        byId.set(m.id, m);
      }
    }
    for (const rm of routineSyncBundle?.mealsByDate?.[routineDateKey] || []) {
      if (rm?.id && !byId.has(rm.id)) {
        byId.set(rm.id, rm);
      }
    }
    return Array.from(byId.values());
  }, [recentMeals, routineDateKey, routineSyncBundle]);

  const recommendedFoods = useMemo(
    () =>
      buildRoutineFoodItems({
        goal: userProfile.selectedGoal,
        diet: assessment?.dietaryPreference,
        activeMasterPlan,
        overrideMeals: dailyRoutineOverride?.recommended_meals,
        loggedMeals: loggedMealsForRoutineDate,
        loggedOnly: isPastSelectedDay,
      }),
    [
      userProfile.selectedGoal,
      assessment?.dietaryPreference,
      activeMasterPlan,
      dailyRoutineOverride?.recommended_meals,
      loggedMealsForRoutineDate,
      isPastSelectedDay,
    ]
  );

  const selectedFood = useMemo(
    () => recommendedFoods.find((item) => item.id === selectedFoodId) || null,
    [recommendedFoods, selectedFoodId]
  );

  useEffect(() => {
    let cancelled = false;
    prefetchFoodImages(recommendedFoods)
      .then((resolved) => {
        if (!cancelled && Object.keys(resolved).length > 0) {
          setFoodImageMap((prev) => ({ ...prev, ...resolved }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [recommendedFoods]);

  const handleSelectWeekDay = (offset: number) => {
    setSelectedDayOffset(offset);
    setSelectedFoodId(null);
    setSelectedExerciseId(null);
    setSelectedSkincareStepId(null);
    setSelectedHairStepId(null);
    setIsMassageRunning(false);
    handleDialDragStateChange(false);
    setIsInlineInputFocused(false);

    if (expandedCardKind !== null) {
      setExpandedCardKind(null);
    }

    const chipLayout = dayLayoutsRef.current[offset];
    if (chipLayout) {
      const targetX = Math.max(0, chipLayout.x + chipLayout.width / 2 - frameWidth / 2);
      dayStripRef.current?.scrollTo?.({ x: targetX, animated: true });
    }
  };

  const handleSelectCalendarDate = (dateIso: string) => {
    setShowCalendarModal(false);
    setAnchorDateIso(dateIso === actualTodayIso ? null : dateIso);
    setSelectedDayOffset(0);
    setSelectedFoodId(null);
    setSelectedExerciseId(null);
    setSelectedSkincareStepId(null);
    setSelectedHairStepId(null);
    setIsMassageRunning(false);
    handleDialDragStateChange(false);
    setIsInlineInputFocused(false);
    if (expandedCardKind !== null) {
      setExpandedCardKind(null);
    }
    dayStripRef.current?.scrollTo?.({ x: 0, animated: false });
  };

  // Live or historical date metrics (automatically displays clicked calendar date progress)
  const dayHabitCompletions = useMemo(
    () => completionsByDate[routineDateKey] || {},
    [completionsByDate, routineDateKey]
  );

  const dayHistoricalCalories = useMemo(() => {
    if (isViewingToday) {
      const syncTotal = Math.round(
        (routineSyncBundle?.mealsByDate?.[routineDateKey] || []).reduce(
          (sum: number, m: any) => sum + (m?.totalNutrition?.calories || 0),
          0
        )
      );
      return Math.max(0, Math.round(todaysNutrition.caloriesTotal || 0), syncTotal);
    }
    return Math.round(
      loggedMealsForRoutineDate.reduce((sum, m) => sum + (m.totalNutrition?.calories || 0), 0)
    );
  }, [
    isViewingToday,
    loggedMealsForRoutineDate,
    routineDateKey,
    routineSyncBundle?.mealsByDate,
    todaysNutrition.caloriesTotal,
  ]);

  const caloriesTarget = Math.max(1, todaysNutrition.caloriesTarget || 2100);
  const caloriesTotal = dayHistoricalCalories;
  const caloriesLeft = Math.max(0, caloriesTarget - caloriesTotal);
  const isOverCalories = caloriesTotal > caloriesTarget;
  const calorieOverBy = Math.max(0, caloriesTotal - caloriesTarget);
  const caloriePct = Math.min(100, Math.round((caloriesTotal / caloriesTarget) * 100));

  const effectiveWaterTargetMl = Math.max(500, waterTargetMl || 2500);
  const effectiveWaterLoggedMl = useMemo(() => {
    if (isViewingToday) return waterLoggedMl;
    const hasWaterCompletion = Object.entries(dayHabitCompletions).some(
      ([k, v]) => v && (k.toLowerCase().includes('water') || k.toLowerCase().includes('hydrat'))
    );
    return hasWaterCompletion ? effectiveWaterTargetMl : 0;
  }, [dayHabitCompletions, effectiveWaterTargetMl, isViewingToday, waterLoggedMl]);

  const todayWorkout = useMemo(
    () =>
      resolveTodaysWorkoutData({
        latestWorkoutActivity,
        featuredWorkout,
        activeMasterPlan,
        activities,
        dailyWorkoutOverride: dailyRoutineOverride?.workout_override,
        isViewingToday,
        targetDateIso: routineDateKey,
      }),
    [
      latestWorkoutActivity,
      featuredWorkout,
      activeMasterPlan,
      activities,
      dailyRoutineOverride?.workout_override,
      isViewingToday,
      routineDateKey,
    ]
  );

  const isWorkoutDoneOnSelectedDate = useMemo(() => {
    if (isViewingToday) return todayWorkout.isCompletedInApp;
    if (todayWorkout.movementActivityId && dayHabitCompletions[todayWorkout.movementActivityId]) {
      return true;
    }
    return Object.entries(dayHabitCompletions).some(
      ([k, v]) =>
        v &&
        (k.toLowerCase().includes('workout') ||
          k.toLowerCase().includes('movement') ||
          k.toLowerCase().includes('exercise'))
    );
  }, [dayHabitCompletions, isViewingToday, todayWorkout.isCompletedInApp, todayWorkout.movementActivityId]);

  useEffect(() => {
    let cancelled = false;
    loadCompletedExerciseSnapshot(routineDateKey, todayWorkout.workoutSignature).then((saved) => {
      if (!cancelled) {
        setCompletedExerciseIds(saved.map);
        setSavedDoneExercisesSnapshot(saved.doneExercises);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [routineDateKey, todayWorkout.workoutSignature]);

  const pastCompletedWorkoutData = useMemo(() => {
    const doneList: RoutineWorkoutExercise[] = [];
    const seenKeys = new Set<string>();
    const addUnique = (ex: RoutineWorkoutExercise) => {
      const key = `${ex.sourceId || ''}_${ex.name.toLowerCase().trim()}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      doneList.push(ex);
    };

    const syncedCompletedWorkouts =
      routineSyncBundle?.completedWorkoutsByDate?.[routineDateKey] || [];
    for (const wk of syncedCompletedWorkouts) {
      const rawExercises = Array.isArray(wk?.exercises) ? wk.exercises : [];
      rawExercises.forEach((ex: any, idx: number) => {
        addUnique(mapWorkoutActivityExercise(ex, idx));
      });
    }

    if (
      latestWorkoutActivity?.status === 'completed' &&
      String(latestWorkoutActivity.createdAt || '').slice(0, 10) === routineDateKey
    ) {
      (latestWorkoutActivity.exercises || []).forEach((ex, idx) => {
        addUnique(mapWorkoutActivityExercise(ex, idx));
      });
    }

    const syncedDailyDone =
      routineSyncBundle?.cardState?.daily_cards_by_date?.[routineDateKey]?.doneExercises;
    if (Array.isArray(syncedDailyDone)) {
      syncedDailyDone.forEach((rawEx: any, idx: number) => {
        addUnique(hydrateCompletedExerciseItem(rawEx, idx));
      });
    }

    for (const snapEx of savedDoneExercisesSnapshot) {
      addUnique(snapEx);
    }

    const allowFullTodayPlanForDate =
      isWorkoutDoneOnSelectedDate && !todayWorkout.workoutSignature.startsWith('starter_3d_');
    for (const ex of todayWorkout.exercises) {
      if (Boolean(completedExerciseIds[ex.id]) || allowFullTodayPlanForDate) {
        addUnique(ex);
      }
    }

    const firstCompletedTitle = syncedCompletedWorkouts[0]?.title
      ? String(syncedCompletedWorkouts[0].title).replace(/\s+Plan$/i, '').trim()
      : '';
    const title =
      firstCompletedTitle ||
      (todayWorkout.workoutSignature.startsWith('starter_3d_')
        ? 'Completed Workout'
        : todayWorkout.planName);

    const pct =
      doneList.length === 0
        ? 0
        : isWorkoutDoneOnSelectedDate || syncedCompletedWorkouts.length > 0
        ? 100
        : todayWorkout.exercises.length > 0
        ? Math.min(100, Math.round((doneList.length / todayWorkout.exercises.length) * 100))
        : 100;

    return { exercises: doneList, title, pct };
  }, [
    completedExerciseIds,
    isWorkoutDoneOnSelectedDate,
    latestWorkoutActivity,
    routineDateKey,
    routineSyncBundle?.cardState?.daily_cards_by_date,
    routineSyncBundle?.completedWorkoutsByDate,
    savedDoneExercisesSnapshot,
    todayWorkout.exercises,
    todayWorkout.planName,
    todayWorkout.workoutSignature,
  ]);

  const doneExerciseCount = useMemo(() => {
    if (isPastSelectedDay) {
      return pastCompletedWorkoutData.exercises.length;
    }
    if (isWorkoutDoneOnSelectedDate) {
      return todayWorkout.exercises.length;
    }
    return todayWorkout.exercises.filter((ex) => Boolean(completedExerciseIds[ex.id])).length;
  }, [
    isPastSelectedDay,
    pastCompletedWorkoutData.exercises.length,
    todayWorkout.exercises,
    completedExerciseIds,
    isWorkoutDoneOnSelectedDate,
  ]);

  const workoutCompletionPct =
    todayWorkout.exercises.length > 0
      ? Math.min(100, Math.round((doneExerciseCount / todayWorkout.exercises.length) * 100))
      : 0;

  const displayedWorkoutExercises = isPastSelectedDay
    ? pastCompletedWorkoutData.exercises
    : todayWorkout.exercises;

  const displayedWorkoutCompletionPct = isPastSelectedDay
    ? pastCompletedWorkoutData.pct
    : workoutCompletionPct;

  const displayedWorkoutEyebrow = isPastSelectedDay
    ? pastCompletedWorkoutData.exercises.length > 0
      ? 'Workout Done'
      : 'Workout'
    : 'Workout Plan';

  const displayedWorkoutHeading = isPastSelectedDay
    ? pastCompletedWorkoutData.exercises.length > 0
      ? pastCompletedWorkoutData.title
      : 'No exercises done'
    : todayWorkout.planName;

  const selectedWorkoutExercise = useMemo(
    () =>
      displayedWorkoutExercises.find((item) => item.id === selectedExerciseId) || null,
    [displayedWorkoutExercises, selectedExerciseId]
  );

  const syncStepInfo = routineSyncBundle?.stepsByDate?.[routineDateKey];
  const historicalStepSummary = stepHistoryByDate[routineDateKey];
  const completedMovement = activities.filter(
    (a) =>
      a.category === 'movement' &&
      (isViewingToday ? a.completed : Boolean(dayHabitCompletions[a.id]))
  );
  const workoutBurn = completedMovement.reduce((acc, a) => acc + (a.calories || 0), 0);
  const todaySteps = isViewingToday
    ? Math.max(0, pedometerState.steps || 0, syncStepInfo?.steps || 0)
    : Math.max(0, historicalStepSummary?.steps || 0, syncStepInfo?.steps || 0);
  const stepBurn = isViewingToday
    ? todaySteps > 0
      ? Math.max(pedometerState.calories ?? 0, Math.round(todaySteps * 0.04))
      : 0
    : Math.max(
        historicalStepSummary?.caloriesBurned ?? 0,
        syncStepInfo?.caloriesBurned ?? 0,
        Math.round(todaySteps * 0.04)
      );
  const totalBurnedKcal = stepBurn + workoutBurn;

  const skinTypeDisplay = useMemo(
    () => getSkinTypeDisplayLabel(userProfile),
    [userProfile]
  );

  const skincareSteps = useMemo(
    () => getPersonalizedSkincareSteps(userProfile, skincarePhase),
    [userProfile, skincarePhase]
  );

  const selectedSkincareStep = useMemo(
    () => skincareSteps.find((s) => s.id === selectedSkincareStepId) || null,
    [skincareSteps, selectedSkincareStepId]
  );

  useEffect(() => {
    let cancelled = false;
    loadSkincareDoneMap(routineDateKey).then((saved) => {
      if (!cancelled) {
        setSkincareDoneMap(saved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [routineDateKey]);

  const skincareDoneCount = useMemo(
    () => skincareSteps.filter((s) => Boolean(skincareDoneMap[s.id])).length,
    [skincareSteps, skincareDoneMap]
  );

  const spfRemainingMinutes = getSpfRemainingMinutes(spfConfig);

  const handleToggleSkincareStep = (stepId: string) => {
    const nextMap = { ...skincareDoneMap, [stepId]: !skincareDoneMap[stepId] };
    setSkincareDoneMap(nextMap);
    void saveSkincareDoneMap(routineDateKey, nextMap);
  };

  const handleCompletePhaseSkincare = () => {
    const allDone = skincareSteps.every((s) => Boolean(skincareDoneMap[s.id]));
    const nextMap = { ...skincareDoneMap };
    skincareSteps.forEach((s) => {
      nextMap[s.id] = !allDone;
    });
    setSkincareDoneMap(nextMap);
    void saveSkincareDoneMap(routineDateKey, nextMap);
  };

  const handleSelectSkincareStep = (step: SkincareStepItem) => {
    setSelectedSkincareStepId((prev) => (prev === step.id ? null : step.id));
  };

  const handleApplySpfReminderClick = async () => {
    const nextCfg = await applySpfAndScheduleReminder(spfMinutes);
    setSpfConfig(nextCfg);
    collapseActiveDeck();
  };

  // Hair Growth & Anti-Hair Fall state + interactive circulation countdown
  const hairFocusDisplay = useMemo(
    () => getHairFocusDisplayLabel(userProfile),
    [userProfile]
  );

  const hairSteps = useMemo(
    () => getPersonalizedHairSteps(userProfile, hairState.mode),
    [userProfile, hairState.mode]
  );

  const selectedHairStep = useMemo(
    () => hairSteps.find((s) => s.id === selectedHairStepId) || null,
    [hairSteps, selectedHairStepId]
  );

  useEffect(() => {
    let cancelled = false;
    loadDailyHairState(routineDateKey).then((saved) => {
      if (!cancelled) {
        setHairState(saved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [routineDateKey]);

  const persistHairState = useCallback(
    (updater: (prev: DailyHairState) => DailyHairState) => {
      setHairState((prev) => {
        const next = updater(prev);
        void saveDailyHairState(routineDateKey, next);
        return next;
      });
    },
    [routineDateKey]
  );

  useEffect(() => {
    if (!isMassageRunning || expandedCardKind !== 'hair_2') return;
    const interval = setInterval(() => {
      setMassageSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setIsMassageRunning(false);
          playWatchTickSound();
          persistHairState((st) => ({ ...st, massageCompletedToday: true }));
          return 0;
        }
        const next = prev - 1;
        if (next === 180 || next === 120 || next === 60) {
          playWatchTickSound();
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [expandedCardKind, isMassageRunning, persistHairState]);

  const hairStepsDoneCount = useMemo(
    () => hairSteps.filter((s) => Boolean(hairState.doneMap[s.id])).length,
    [hairSteps, hairState.doneMap]
  );

  const hairRitualPct =
    hairSteps.length > 0
      ? Math.min(100, Math.round((hairStepsDoneCount / hairSteps.length) * 100))
      : 0;

  const hairRootDoneCount = useMemo(
    () => HAIR_ROOT_FACTORS.filter((f) => Boolean(hairState.doneMap[f.id])).length,
    [hairState.doneMap]
  );

  const handleToggleHairStep = (stepId: string) => {
    persistHairState((prev) => ({
      ...prev,
      doneMap: { ...prev.doneMap, [stepId]: !prev.doneMap[stepId] },
    }));
  };

  const handleToggleHairMode = () => {
    setSelectedHairStepId(null);
    persistHairState((prev) => ({
      ...prev,
      mode: prev.mode === 'wash_day' ? 'leave_in' : 'wash_day',
    }));
  };

  const handleCompleteAllHairSteps = () => {
    const allDone = hairSteps.every((s) => Boolean(hairState.doneMap[s.id]));
    persistHairState((prev) => {
      const nextDone = { ...prev.doneMap };
      hairSteps.forEach((s) => {
        nextDone[s.id] = !allDone;
      });
      return { ...prev, doneMap: nextDone };
    });
  };

  const handleSelectHairStep = (step: HairRitualStep) => {
    setSelectedHairStepId((prev) => (prev === step.id ? null : step.id));
  };

  const handleToggleHairMassageAction = () => {
    warmUpWatchTickAudio();
    playWatchTickSound();
    if (hairState.massageCompletedToday) {
      persistHairState((prev) => ({ ...prev, massageCompletedToday: false }));
      setMassageSecondsLeft(240);
      setIsMassageRunning(true);
      return;
    }
    if (isMassageRunning) {
      setIsMassageRunning(false);
    } else {
      if (massageSecondsLeft <= 0) setMassageSecondsLeft(240);
      setIsMassageRunning(true);
    }
  };

  const handleToggleHairDermaStamp = () => {
    persistHairState((prev) => ({
      ...prev,
      dermaStampDoneThisWeek: !prev.dermaStampDoneThisWeek,
    }));
  };

  const handleSelectHairShedding = (level: HairSheddingLevel) => {
    persistHairState((prev) => ({ ...prev, sheddingLevel: level }));
  };

  // PCOS & Hormonal Balance persistence + phase calculator
  useEffect(() => {
    let cancelled = false;
    loadDailyPcosState(routineDateKey).then((saved) => {
      if (!cancelled) setPcosState(saved);
    });
    loadPcosCycleMeta().then((meta) => {
      if (!cancelled) setPcosCycleMeta(meta);
    });
    return () => {
      cancelled = true;
    };
  }, [routineDateKey]);

  const persistPcosState = useCallback(
    (updater: (prev: DailyPcosState) => DailyPcosState) => {
      setPcosState((prev) => {
        const next = updater(prev);
        void saveDailyPcosState(routineDateKey, next);
        return next;
      });
    },
    [routineDateKey]
  );

  const { cycleDay: pcosCycleDay, phase: pcosCurrentPhase } = useMemo(
    () => computeCycleDayAndPhase(pcosCycleMeta, routineDateKey),
    [pcosCycleMeta, routineDateKey]
  );

  const handleToggleGlucoseHack = (
    field: 'glucoseFiber' | 'glucoseWalk' | 'glucoseProtein'
  ) => {
    persistPcosState((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const handleResetPcosDay1 = () => {
    const nextMeta: PcosCycleMeta = {
      ...pcosCycleMeta,
      cycleStartIso: routineDateKey,
    };
    setPcosCycleMeta(nextMeta);
    void savePcosCycleMeta(nextMeta);
    void routineSyncClient.patchCardState({ pcosCycleMeta: nextMeta });
  };

  const handleTogglePcosSymptom = (symptom: PcosSymptomKey) => {
    persistPcosState((prev) => {
      const exists = prev.activeSymptoms.includes(symptom);
      return {
        ...prev,
        activeSymptoms: exists
          ? prev.activeSymptoms.filter((s) => s !== symptom)
          : [...prev.activeSymptoms, symptom],
      };
    });
  };

  const handleCompleteCortisolBreath = useCallback(() => {
    persistPcosState((prev) => ({
      ...prev,
      cortisolBreathSessions: prev.cortisolBreathSessions + 1,
    }));
  }, [persistPcosState]);

  const handleTogglePcosField = (field: 'inositolDone' | 'seedsDone' | 'magnesiumDone') => {
    persistPcosState((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const handleCycleSpearmintCups = () => {
    persistPcosState((prev) => ({
      ...prev,
      spearmintCups: prev.spearmintCups === 2 ? 0 : ((prev.spearmintCups + 1) as 0 | 1 | 2),
    }));
  };

  // Gut Health & Digestive Glow persistence + live MMC clock
  useEffect(() => {
    let cancelled = false;
    loadDailyGutState(routineDateKey).then((saved) => {
      if (!cancelled) setGutState(saved);
    });
    loadGutTimingMeta().then((meta) => {
      if (!cancelled) setGutTiming(meta);
    });
    loadWeeklyMicrobiome(routineDateKey).then((wk) => {
      if (!cancelled) setWeeklyMicrobiome(wk);
    });
    return () => {
      cancelled = true;
    };
  }, [routineDateKey]);

  useEffect(() => {
    const syncMmc = () => {
      const startMs = Date.parse(gutTiming.lastMealIso);
      const elapsed = Number.isFinite(startMs)
        ? Math.max(0, Math.floor((Date.now() - startMs) / 60000))
        : 0;
      setMmcElapsedMinutes(elapsed);
    };
    const initialTick = setTimeout(syncMmc, 0);
    const id = setInterval(syncMmc, 30000);
    return () => {
      clearTimeout(initialTick);
      clearInterval(id);
    };
  }, [gutTiming.lastMealIso]);

  const persistGutState = useCallback(
    (updater: (prev: DailyGutState) => DailyGutState) => {
      setGutState((prev) => {
        const next = updater(prev);
        void saveDailyGutState(routineDateKey, next);
        return next;
      });
    },
    [routineDateKey]
  );

  const handleResetGutMealNow = () => {
    const nextMeta: GutTimingMeta = { lastMealIso: new Date().toISOString() };
    setGutTiming(nextMeta);
    setMmcElapsedMinutes(0);
    void saveGutTimingMeta(nextMeta);
  };

  const handleToggleGutRitual = (
    field: 'bitterGingerPreMeal' | 'slowChewDone' | 'noSnackGapDone'
  ) => {
    persistGutState((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const handleToggleGutPlant = (plantId: string) => {
    setWeeklyMicrobiome((prev) => {
      const exists = prev.plantIds.includes(plantId);
      const nextIds = exists
        ? prev.plantIds.filter((id) => id !== plantId)
        : [...prev.plantIds, plantId];
      const next = { ...prev, plantIds: nextIds };
      void saveWeeklyMicrobiome(next);
      return next;
    });
  };

  const handleAddExtraGutPlant = () => {
    setWeeklyMicrobiome((prev) => {
      if (prev.plantIds.length >= 30) return prev;
      const customId = `custom_${prev.plantIds.length + 1}_${Date.now()}`;
      const next = { ...prev, plantIds: [...prev.plantIds, customId] };
      void saveWeeklyMicrobiome(next);
      return next;
    });
  };

  const handleResetGutWeek = () => {
    const next: WeeklyMicrobiomeState = {
      isoWeekKey: getIsoWeekKey(routineDateKey),
      plantIds: [],
    };
    setWeeklyMicrobiome(next);
    void saveWeeklyMicrobiome(next);
  };

  const handleSelectGutMotility = (m: GutMotilityStatus) => {
    persistGutState((prev) => ({ ...prev, motility: m }));
  };

  const handleSelectGutZone = (z: GutSymptomZone) => {
    persistGutState((prev) => ({ ...prev, symptomZone: z }));
  };

  const handleToggleGutElixir = () => {
    persistGutState((prev) => ({ ...prev, elixirTaken: !prev.elixirTaken }));
  };

  // Metabolic Fitness & Energy persistence + weekly Zone-2 accumulation
  useEffect(() => {
    let cancelled = false;
    loadDailyMetabolicState(routineDateKey).then((saved) => {
      if (!cancelled) setMetabolicState(saved);
    });
    loadWeeklyMetabolicZone2(routineDateKey).then((wk) => {
      if (!cancelled) setWeeklyZone2(wk);
    });
    return () => {
      cancelled = true;
    };
  }, [routineDateKey]);

  const persistMetabolicState = useCallback(
    (updater: (prev: DailyMetabolicState) => DailyMetabolicState) => {
      setMetabolicState((prev) => {
        const next = updater(prev);
        void saveDailyMetabolicState(routineDateKey, next);
        return next;
      });
    },
    [routineDateKey]
  );

  const handleAddZone2Minutes = (mins: number) => {
    persistMetabolicState((prev) => ({
      ...prev,
      zone2MinutesToday: prev.zone2MinutesToday + mins,
    }));
    setWeeklyZone2((prev) => {
      const next: WeeklyMetabolicZone2State = {
        ...prev,
        minutesByDate: {
          ...prev.minutesByDate,
          [routineDateKey]: (prev.minutesByDate[routineDateKey] || 0) + mins,
        },
      };
      void saveWeeklyMetabolicZone2(next);
      return next;
    });
  };

  const handleAddVo2Burst = () => {
    persistMetabolicState((prev) => ({
      ...prev,
      vo2BurstsToday: prev.vo2BurstsToday + 1,
    }));
    setWeeklyZone2((prev) => {
      const next: WeeklyMetabolicZone2State = {
        ...prev,
        vo2BurstsByDate: {
          ...prev.vo2BurstsByDate,
          [routineDateKey]: (prev.vo2BurstsByDate[routineDateKey] || 0) + 1,
        },
      };
      void saveWeeklyMetabolicZone2(next);
      return next;
    });
  };

  const handleResetTodayZone2 = () => {
    persistMetabolicState((prev) => ({
      ...prev,
      zone2MinutesToday: 0,
      vo2BurstsToday: 0,
    }));
    setWeeklyZone2((prev) => {
      const nextMinutes = { ...prev.minutesByDate };
      const nextVo2 = { ...prev.vo2BurstsByDate };
      delete nextMinutes[routineDateKey];
      delete nextVo2[routineDateKey];
      const next: WeeklyMetabolicZone2State = {
        ...prev,
        minutesByDate: nextMinutes,
        vo2BurstsByDate: nextVo2,
      };
      void saveWeeklyMetabolicZone2(next);
      return next;
    });
  };

  const handleToggleMetabolicPrimer = (
    field: 'fastedAmMove' | 'nasalPaceLocked' | 'postDinnerStroll'
  ) => {
    persistMetabolicState((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const handleLogCaffeine = (label: string, mg: number) => {
    const now = new Date();
    let loggedAtIso = now.toISOString();
    if (!isViewingToday) {
      const parts = routineDateKey.split('-').map((n) => parseInt(n, 10));
      if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
        const stamped = new Date(
          parts[0],
          parts[1] - 1,
          parts[2],
          now.getHours(),
          now.getMinutes(),
          now.getSeconds()
        );
        loggedAtIso = stamped.toISOString();
      }
    }
    const entry = {
      id: `caf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      mg,
      loggedAtIso,
    };
    persistMetabolicState((prev) => ({
      ...prev,
      caffeineEntries: [...prev.caffeineEntries, entry],
    }));
    void routineSyncClient.postCaffeine({
      localDate: routineDateKey,
      label,
      mg,
      calories: 60,
      loggedAtIso,
    });
  };

  const handleUndoLastCaffeine = () => {
    persistMetabolicState((prev) => ({
      ...prev,
      caffeineEntries: prev.caffeineEntries.slice(0, -1),
    }));
  };

  const handleToggleDelay90m = () => {
    persistMetabolicState((prev) => ({
      ...prev,
      delayedAm90m: !prev.delayedAm90m,
    }));
  };

  const handleToggleNeatBreak = (breakId: string) => {
    persistMetabolicState((prev) => {
      const exists = prev.neatBreakIds.includes(breakId);
      return {
        ...prev,
        neatBreakIds: exists
          ? prev.neatBreakIds.filter((id) => id !== breakId)
          : [...prev.neatBreakIds, breakId],
      };
    });
  };

  const handleCompleteDeskReset = useCallback(() => {
    persistMetabolicState((prev) => ({
      ...prev,
      deskResetsCompleted: prev.deskResetsCompleted + 1,
    }));
  }, [persistMetabolicState]);

  const handleSelectEnergyLevel = (level: MetabolicEnergyLevel) => {
    persistMetabolicState((prev) => ({ ...prev, energyLevel: level }));
  };

  const handleToggleEnergyAnchor = (
    field: 'anchorMorningSun' | 'anchorElectrolytes' | 'anchorMiddayLight' | 'anchorScreenDim'
  ) => {
    persistMetabolicState((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  // Weight Tracker & Weekly Calorie Bank storage + calculations
  useEffect(() => {
    let cancelled = false;
    loadWeightLogsMap().then((map) => {
      if (!cancelled) setWeightLogsMap(map);
    });
    loadCalorieBankAdjustments().then((adj) => {
      if (!cancelled) setCalorieBankAdj(adj);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const mergedWeightLogsMap = useMemo(
    () => ({
      ...(routineSyncBundle?.weightLogs || {}),
      ...weightLogsMap,
    }),
    [routineSyncBundle?.weightLogs, weightLogsMap]
  );

  const effectiveMetabolicState = useMemo(() => {
    const remoteCaff = routineSyncBundle?.caffeineByDate?.[routineDateKey] || [];
    if (remoteCaff.length === 0) return metabolicState;
    const seen = new Set(metabolicState.caffeineEntries.map((c) => c.id));
    const merged = [...metabolicState.caffeineEntries];
    for (const rc of remoteCaff) {
      if (rc?.id && !seen.has(rc.id)) {
        seen.add(rc.id);
        merged.push(rc);
      }
    }
    return {
      ...metabolicState,
      caffeineEntries: merged,
    };
  }, [metabolicState, routineDateKey, routineSyncBundle?.caffeineByDate]);

  const isWeightGainGoal = userProfile.selectedGoal === 'weight_gain';
  const baselineWeightKg = assessment?.currentWeightKg || 70;
  const goalWeightKg =
    assessment?.targetWeightKg ||
    (isWeightGainGoal ? baselineWeightKg + 4 : Math.max(45, baselineWeightKg - 4));

  const tenDayWeightPoints = useMemo(
    () => buildTenDayWeightSeries(mergedWeightLogsMap, routineDateKey, baselineWeightKg),
    [mergedWeightLogsMap, routineDateKey, baselineWeightKg]
  );

  const mealKcalByDate = useMemo(() => {
    const map: Record<string, number> = {};
    recentMeals.forEach((m) => {
      const iso = m.timestamp ? String(m.timestamp).slice(0, 10) : '';
      if (!iso) return;
      map[iso] = (map[iso] || 0) + Math.round(m.totalNutrition?.calories || 0);
    });
    return map;
  }, [recentMeals]);

  const weeklyBankLedger = useMemo(
    () =>
      buildWeeklyCalorieBankLedger({
        selectedDateIso: routineDateKey,
        actualTodayIso,
        dailyTargetKcal: caloriesTarget,
        todayLoggedKcal: todaysNutrition.caloriesTotal || 0,
        mealKcalByDate,
        adjustmentsByDate: calorieBankAdj,
        isGainGoal: isWeightGainGoal,
      }),
    [
      actualTodayIso,
      calorieBankAdj,
      caloriesTarget,
      isWeightGainGoal,
      mealKcalByDate,
      routineDateKey,
      todaysNutrition.caloriesTotal,
    ]
  );

  const handleSaveWeightForDate = (weightKg: number) => {
    setWeightLogsMap((prev) => {
      const next = { ...prev, [routineDateKey]: weightKg };
      void saveWeightLogsMap(next);
      return next;
    });
    void routineSyncClient.postWeight(weightKg, routineDateKey);
    if (isViewingToday && userProfile.surveyAssessment) {
      updateUserProfile({
        surveyAssessment: {
          ...userProfile.surveyAssessment,
          currentWeightKg: weightKg,
        },
      });
    }
  };

  const dayHistoricalProtein = useMemo(() => {
    if (isViewingToday) {
      const syncProtein = Math.round(
        (routineSyncBundle?.mealsByDate?.[routineDateKey] || []).reduce(
          (sum: number, m: any) => sum + (m?.totalNutrition?.protein_g || 0),
          0
        )
      );
      return Math.max(0, Math.round(todaysNutrition.proteinTotal || 0), syncProtein);
    }
    return Math.round(
      loggedMealsForRoutineDate.reduce((sum, m) => sum + (m.totalNutrition?.protein_g || 0), 0)
    );
  }, [
    isViewingToday,
    loggedMealsForRoutineDate,
    routineDateKey,
    routineSyncBundle?.mealsByDate,
    todaysNutrition.proteinTotal,
  ]);

  const cardGoalEvaluations = useMemo(() => {
    const sleepHistoryEntry = sleepHistory.find((item) => item.date === routineDateKey);
    const liveSleepMin = isViewingToday ? sleepSession.durationMinutes || 0 : 0;
    const sleepMinutesForDate = Math.max(sleepHistoryEntry?.durationMinutes || 0, liveSleepMin);
    const hairProtocolStepsDone = hairSteps.filter((s) => Boolean(hairState.doneMap[s.id])).length;
    const loggedWeightForDate =
      typeof mergedWeightLogsMap[routineDateKey] === 'number'
        ? mergedWeightLogsMap[routineDateKey]
        : null;
    const spfAppliedToday = Boolean(
      (spfConfig?.appliedAtIso && String(spfConfig.appliedAtIso).slice(0, 10) === routineDateKey) ||
        (isViewingToday && spfConfig?.enabled)
    );

    return evaluateRoutineCardGoals({
      targetDateIso: routineDateKey,
      todayIso: actualTodayIso,
      caloriesTotal,
      caloriesTarget,
      proteinTotal: dayHistoricalProtein,
      proteinTarget: Math.max(50, todaysNutrition.proteinTarget || 90),
      mealsCount: isViewingToday
        ? Math.max(recentMeals.length, loggedMealsForRoutineDate.length, caloriesTotal > 0 ? 1 : 0)
        : Math.max(loggedMealsForRoutineDate.length, caloriesTotal > 0 ? 1 : 0),
      waterLoggedMl: effectiveWaterLoggedMl,
      waterTargetMl: effectiveWaterTargetMl,
      workoutCompletionPct: displayedWorkoutCompletionPct,
      isWorkoutDone: isWorkoutDoneOnSelectedDate,
      stepsCount: todaySteps,
      stepGoal: pedometerState.stepGoal || 8000,
      burnedKcal: totalBurnedKcal,
      sleepMinutesForDate,
      skincareDoneCount,
      skincareTotalCount: skincareSteps.length,
      spfAppliedToday,
      hairDoneCount: hairProtocolStepsDone,
      hairMassageDone: Boolean(hairState.massageCompletedToday),
      hairRootDoneCount,
      pcosGlucoseHits: [
        pcosState.glucoseFiber,
        pcosState.glucoseWalk,
        pcosState.glucoseProtein,
      ].filter(Boolean).length,
      pcosEndocrineDone: Boolean(
        pcosState.inositolDone || pcosState.spearmintCups >= 1 || pcosState.seedsDone
      ),
      pcosCortisolDone: Boolean(
        pcosState.magnesiumDone || pcosState.cortisolBreathSessions >= 1
      ),
      pcosSymptomsTracked: Boolean(
        pcosState.activeSymptoms.length > 0 || pcosCycleMeta?.cycleStartIso === routineDateKey
      ),
      gutDecoderDone: Boolean(
        gutState.bitterGingerPreMeal || gutState.slowChewDone || gutState.elixirTaken
      ),
      gutMmcDone: Boolean(gutState.noSnackGapDone || gutState.motility !== null),
      gutPlantsCount: gutState.plantsLoggedToday?.length || 0,
      metabolicZone2Done: Boolean(
        effectiveMetabolicState.zone2MinutesToday >= 20 || effectiveMetabolicState.fastedAmMove
      ),
      metabolicCaffeineDone: Boolean(
        effectiveMetabolicState.delayedAm90m ||
          (effectiveMetabolicState.caffeineEntries?.length || 0) > 0
      ),
      metabolicNeatCount:
        (effectiveMetabolicState.neatBreakIds?.length || 0) +
        (effectiveMetabolicState.deskResetsCompleted || 0),
      metabolicCircadianCount: [
        effectiveMetabolicState.anchorMorningSun,
        effectiveMetabolicState.anchorElectrolytes,
        effectiveMetabolicState.anchorMiddayLight,
        effectiveMetabolicState.anchorScreenDim,
      ].filter(Boolean).length,
      loggedWeightToday: loggedWeightForDate,
      bankedDeltaKcal: weeklyBankLedger.bankedDeltaKcal,
      rebalancedDailyTargetKcal: weeklyBankLedger.rebalancedDailyTargetKcal,
    });
  }, [
    actualTodayIso,
    caloriesTarget,
    caloriesTotal,
    dayHistoricalProtein,
    displayedWorkoutCompletionPct,
    effectiveMetabolicState,
    effectiveWaterLoggedMl,
    effectiveWaterTargetMl,
    gutState,
    hairRootDoneCount,
    hairState,
    hairSteps,
    isViewingToday,
    isWorkoutDoneOnSelectedDate,
    loggedMealsForRoutineDate,
    mergedWeightLogsMap,
    pcosCycleMeta,
    pcosState,
    pedometerState,
    recentMeals,
    routineDateKey,
    skincareDoneCount,
    skincareSteps,
    sleepHistory,
    sleepSession,
    spfConfig,
    todaySteps,
    todaysNutrition,
    totalBurnedKcal,
    weeklyBankLedger,
  ]);

  useEffect(() => {
    if (!streaksHydratedRef.current || !isViewingToday) return;
    setCardStreaksMap((prev) => {
      const { nextMap, changed } = reconcileCardStreaksMap(
        prev,
        cardGoalEvaluations,
        routineDateKey,
        actualTodayIso
      );
      if (!changed) return prev;
      void saveCardStreaksMap(userProfile.id, nextMap);
      routineSyncClient.applyOptimisticRoutinePatch({
        cardStatePatch: { cardStreaks: nextMap },
      });
      if (streakSyncTimerRef.current) clearTimeout(streakSyncTimerRef.current);
      streakSyncTimerRef.current = setTimeout(() => {
        void routineSyncClient.patchCardState({
          layoutConfig: {
            ...(routineSyncBundle?.cardState?.layout_config || {}),
            card_streaks: nextMap,
          },
        });
      }, 1500);
      return nextMap;
    });
  }, [
    actualTodayIso,
    cardGoalEvaluations,
    isViewingToday,
    routineDateKey,
    routineSyncBundle?.cardState?.layout_config,
    userProfile.id,
  ]);

  const handleAdjustBankDayCalories = (dateIso: string, deltaKcal: number) => {
    setCalorieBankAdj((prev) => {
      const nextVal = Math.max(-1800, Math.min(2500, (prev[dateIso] || 0) + deltaKcal));
      const next = { ...prev, [dateIso]: nextVal };
      void saveCalorieBankAdjustments(next);
      return next;
    });
  };

  const handleResetBankDayAdjustment = (dateIso: string) => {
    setCalorieBankAdj((prev) => {
      const next = { ...prev };
      delete next[dateIso];
      void saveCalorieBankAdjustments(next);
      return next;
    });
  };

  useEffect(() => {
    isInlineInputFocusedSv.value = isInlineInputFocused ? 1 : 0;
  }, [isInlineInputFocused, isInlineInputFocusedSv]);

  const handleInlineInputFocusChange = useCallback((focused: boolean) => {
    setIsInlineInputFocused(focused);
  }, []);

  const handleCardPress = (kind: RoutineCardKind, flatIdx: number) => {
    const approxDistance = Math.abs(flatIdx * cardStep - scrollY.value);
    const currentlyFocused = Math.abs(flatIdx - activeCardIdx) === 0 || approxDistance < cardStep * 0.35;
    if (!currentlyFocused && !isAnyExpanded) {
      scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: true });
      setActiveCardIdx(flatIdx);
      return;
    }

    if (kind === 'food') {
      if (!isAnyExpanded) {
        setExpandedAnchorIdx(flatIdx);
        setSelectedFoodId(null);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('food');
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('food');
      }
      return;
    }

    if (kind === 'water') {
      if (!isAnyExpanded) {
        warmUpWatchTickAudio();
        setExpandedAnchorIdx(flatIdx);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('water');
        setWatchMinutes(waterReminderConfig.intervalMinutes || 120);
        setWatchSessionKey((prev) => prev + 1);
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('water');
      }
      return;
    }

    if (kind === 'workout') {
      if (!isAnyExpanded) {
        setExpandedAnchorIdx(flatIdx);
        setSelectedExerciseId(null);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('workout');
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('workout');
      }
      return;
    }

    if (kind === 'skincare_1') {
      if (!isAnyExpanded) {
        setExpandedAnchorIdx(flatIdx);
        setSelectedSkincareStepId(null);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('skincare_1');
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('skincare_1');
      }
      return;
    }

    if (kind === 'skincare_2') {
      if (!isAnyExpanded) {
        warmUpWatchTickAudio();
        setExpandedAnchorIdx(flatIdx);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('skincare_2');
        setSpfMinutes(spfConfig.intervalMinutes || 120);
        setSpfSessionKey((prev) => prev + 1);
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('skincare_2');
      }
      return;
    }

    if (kind === 'skincare_3') {
      if (!isAnyExpanded) {
        setExpandedAnchorIdx(flatIdx);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('skincare_3');
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('skincare_3');
      }
      return;
    }

    if (kind === 'hair_1') {
      if (!isAnyExpanded) {
        setExpandedAnchorIdx(flatIdx);
        setSelectedHairStepId(null);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('hair_1');
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('hair_1');
      }
      return;
    }

    if (kind === 'hair_2') {
      if (!isAnyExpanded) {
        warmUpWatchTickAudio();
        setExpandedAnchorIdx(flatIdx);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('hair_2');
        setIsMassageRunning(false);
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('hair_2');
      }
      return;
    }

    if (kind === 'hair_3') {
      if (!isAnyExpanded) {
        setExpandedAnchorIdx(flatIdx);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind('hair_3');
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind('hair_3');
      }
      return;
    }

    if (isInlineLedgerKind(kind)) {
      if (!isAnyExpanded) {
        warmUpWatchTickAudio();
        setExpandedAnchorIdx(flatIdx);
        setActiveCardIdx(flatIdx);
        setActiveTrayKind(kind);
        scrollRef.current?.scrollTo?.({ y: flatIdx * cardStep, animated: false });
        setExpandedCardKind(kind);
      }
      return;
    }

    if (kind === 'activity') {
      setActiveModal('activity_detail');
    }
  };

  const handleSelectWorkoutExercise = (ex: RoutineWorkoutExercise) => {
    setSelectedExerciseId((prev) => (prev === ex.id ? null : ex.id));
  };

  const handleToggleExerciseDone = (ex: RoutineWorkoutExercise) => {
    const baseMap: Record<string, boolean> = todayWorkout.isCompletedInApp
      ? Object.fromEntries(todayWorkout.exercises.map((item) => [item.id, true]))
      : { ...completedExerciseIds };
    const nextDone = !baseMap[ex.id];
    const nextMap = { ...baseMap, [ex.id]: nextDone };
    setCompletedExerciseIds(nextMap);

    const combinedCandidates: RoutineWorkoutExercise[] = [];
    const seenIds = new Set<string>();
    for (const item of [...todayWorkout.exercises, ...savedDoneExercisesSnapshot]) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        combinedCandidates.push(item);
      }
    }
    const nextDoneExercises = combinedCandidates.filter((item) => Boolean(nextMap[item.id]));
    setSavedDoneExercisesSnapshot(nextDoneExercises);
    void saveCompletedExerciseMap(
      routineDateKey,
      todayWorkout.workoutSignature,
      nextMap,
      nextDoneExercises
    );

    const serializableDone = nextDoneExercises.map((item) => ({
      id: item.id,
      sourceId: item.sourceId,
      name: item.name,
      targetMuscle: item.targetMuscle,
      secondaryMuscles: item.secondaryMuscles,
      sets: item.sets,
      reps: item.reps,
      repsLabel: item.repsLabel,
      durationSeconds: item.durationSeconds,
      restSeconds: item.restSeconds,
      equipment: item.equipment,
      instructions: item.instructions,
      exerciseKey: item.exerciseKey,
    }));
    const prevDailyCards = routineSyncBundle?.cardState?.daily_cards_by_date || {};
    void routineSyncClient.patchCardState({
      dailyCardsByDate: {
        ...prevDailyCards,
        [routineDateKey]: {
          ...(prevDailyCards[routineDateKey] || {}),
          doneExercises: serializableDone,
        },
      },
    });

    const allDoneNow =
      todayWorkout.exercises.length > 0 &&
      todayWorkout.exercises.every((item) => Boolean(nextMap[item.id]));

    if (allDoneNow && !todayWorkout.isCompletedInApp) {
      if (todayWorkout.movementActivityId) {
        toggleActivityCompletion(todayWorkout.movementActivityId);
      } else if (todayWorkout.workoutActivityId) {
        void completeActiveWorkout(todayWorkout.workoutActivityId);
      }
    } else if (!allDoneNow && todayWorkout.isCompletedInApp && todayWorkout.movementActivityId) {
      toggleActivityCompletion(todayWorkout.movementActivityId);
    }
  };

  const handleLaunchWorkoutSession = () => {
    collapseActiveDeck();
    openRoutineWorkoutSession({
      id: `routine_${routineDateKey}_${todayWorkout.workoutSignature}`,
      workoutActivityId: isViewingToday ? todayWorkout.workoutActivityId : undefined,
      title: todayWorkout.planName,
      subtitle: todayWorkout.primaryFocus,
      timeSlot: todayWorkout.locationLabel,
      durationMinutes: todayWorkout.durationMin,
      intensity: 'Tailored',
      trainerName: 'Coach Mack',
      tags: [todayWorkout.locationLabel, `${todayWorkout.exercises.length} Exercises`],
      steps: todayWorkout.exercises.map((ex) => ({
        title: ex.name,
        sourceId: ex.sourceId,
        targetMuscle: ex.targetMuscle,
        secondaryMuscles: ex.secondaryMuscles,
        equipment: ex.equipment,
        sets: ex.sets,
        reps: ex.reps ?? undefined,
        durationSeconds: ex.durationSeconds || (ex.reps ? Math.max(30, ex.reps * 4) : 45),
        restSeconds: ex.restSeconds || 45,
        instructions: ex.instructions,
        postureTip: 'Control the movement and keep steady breathing.',
      })),
    });
  };

  const handleScheduleWaterReminderClick = async () => {
    const res = await saveAndScheduleIntervalWaterReminder(watchMinutes);
    setWaterReminderConfig(res.config);
    collapseActiveDeck();
  };

  const handleSelectRecommendedFood = (food: RoutineFoodTrayItem) => {
    setSelectedFoodId((prev) => (prev === food.id ? null : food.id));
  };

  const handleLogSelectedFood = async (food: RoutineFoodTrayItem) => {
    if (food.isLogged) return;
    const mealPayload = buildMealResultFromRecommended(food, userProfile.id || 'guest');
    await saveMealToDiary(mealPayload);
    setLoggedFoodIds((prev) => ({ ...prev, [food.id]: true }));
  };

  const handleSubmitPrompt = (promptOverride?: string) => {
    const query = (promptOverride ?? askText).trim();
    if (!query) return;
    setAskText('');
    sendChatMessage(query);
    setActiveModal(null);
    setActiveTab('coach');
  };

  const handleVoicePrompt = () => {
    startCall();
  };

  const quickChips = useMemo(() => {
    if (userProfile.selectedGoal === 'weight_loss') {
      return [
        'Low-calorie high-protein meal',
        'Best fat-loss workout today',
        'How many calories left?',
      ];
    }
    return [
      'Meal plan to gain muscle',
      'Fastest way to build strength',
      'Adjust my routine today',
    ];
  }, [userProfile.selectedGoal]);

  // Synchronized clip window tracks the bottom edge of the active expanded Food card
  const trayWindowAnimStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    const anchorScrollDelta = expandedAnchorYSv.value - scrollY.value;
    return {
      opacity: p > 0.005 ? 1 : 0,
      transform: [{ translateY: anchorScrollDelta }],
    };
  }, []);

  const deckBottomDockAnimStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    return {
      opacity: interpolate(p, [0, 0.42], [1, 0], Extrapolation.CLAMP),
      transform: [
        { translateY: interpolate(p, [0, 0.55], [0, 28], Extrapolation.CLAMP) },
      ],
    };
  }, []);

  const waterScheduleBtnAnimStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    return {
      opacity: interpolate(p, [0.16, 0.56, 1], [0, 0.9, 1], Extrapolation.CLAMP),
      transform: [
        { translateY: interpolate(p, [0, 1], [-68, 18], Extrapolation.CLAMP) },
      ],
    };
  }, []);

  const foodSubtitleAnimStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    return {
      opacity: interpolate(p, [0.38, 0.84, 1], [0, 0.9, 1], Extrapolation.CLAMP),
      transform: [
        { translateY: interpolate(p, [0.38, 1], [-8, 0], Extrapolation.CLAMP) },
      ],
    };
  }, []);

  const renderCardContent = (kind: RoutineCardKind, flatIdx: number) => {
    if (kind === 'food') {
      const showDetailInThisCard =
        expandedCardKind === 'food' && flatIdx === expandedAnchorIdx && selectedFood !== null;
      const isSelectedFoodLogged = selectedFood ? Boolean(loggedFoodIds[selectedFood.id]) : false;

      return (
        <View style={styles.foodCard}>
          <View style={styles.foodCardHeader}>
            <View style={styles.cardBadgeRow}>
              <Utensils size={15} color="#111111" strokeWidth={2.3} />
              <Text style={styles.foodCardTitle}>Food</Text>
              {showDetailInThisCard ? (
                <View style={styles.foodTypeChip}>
                  <Text style={styles.foodTypeChipText}>
                    {selectedFood.mealType}
                  </Text>
                </View>
              ) : null}
            </View>

            {showDetailInThisCard ? (
              <Pressable
                onPress={() => setSelectedFoodId(null)}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.foodHeaderPillBtn,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <RotateCcw size={11} color="#FFFFFF" strokeWidth={2.5} />
                <Text style={styles.foodHeaderPillText}>Total</Text>
              </Pressable>
            ) : null}
          </View>

          {showDetailInThisCard ? (
            <Animated.View
              key={selectedFood.id}
              entering={FadeInDown.duration(220)}
              exiting={FadeOut.duration(140)}
              style={styles.foodSelectedDetailBody}
            >
              <View style={styles.foodDetailTopGroup}>
                <Text style={styles.foodDetailName} numberOfLines={1}>
                  {selectedFood.name}
                </Text>
                <Text style={styles.foodDetailDesc} numberOfLines={2}>
                  {selectedFood.shortDescription}
                  {selectedFood.properties && selectedFood.properties.length > 0
                    ? ` · ${selectedFood.properties.slice(0, 2).join(', ')}`
                    : ''}
                </Text>
              </View>

              <View style={styles.foodDetailKcalRow}>
                <Text style={styles.foodDetailKcalValue} numberOfLines={1}>
                  {selectedFood.calories} kcal
                </Text>
                <Text style={styles.foodDetailServing} numberOfLines={1}>
                  {selectedFood.servingLabel}
                </Text>
              </View>

              <View style={styles.macroStatsRow}>
                <View style={styles.macroCell}>
                  <Text style={styles.macroVal}>{selectedFood.proteinGrams}g</Text>
                  <Text style={styles.macroLbl}>Protein</Text>
                </View>
                <View style={styles.macroCell}>
                  <Text style={styles.macroVal}>{selectedFood.carbsGrams}g</Text>
                  <Text style={styles.macroLbl}>Carbs</Text>
                </View>
                <View style={styles.macroCell}>
                  <Text style={styles.macroVal}>{selectedFood.fatGrams}g</Text>
                  <Text style={styles.macroLbl}>Fat</Text>
                </View>
                <View style={styles.macroCell}>
                  <Text style={styles.macroVal}>{selectedFood.fiberGrams}g</Text>
                  <Text style={styles.macroLbl}>Fiber</Text>
                </View>
              </View>

              {selectedFood.isLogged ? (
                <View style={[styles.logFoodPill, styles.logFoodPillDone]}>
                  <Check size={12} color="#FFFFFF" strokeWidth={2.8} />
                  <Text style={styles.logFoodPillText}>
                    {isPastSelectedDay ? 'Logged' : isViewingToday ? 'Logged today' : 'Logged'}
                  </Text>
                </View>
              ) : (
                <Pressable
                  onPress={() => handleLogSelectedFood(selectedFood)}
                  style={({ pressed }) => [
                    styles.logFoodPill,
                    isSelectedFoodLogged && styles.logFoodPillDone,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  {isSelectedFoodLogged ? (
                    <Check size={12} color="#FFFFFF" strokeWidth={2.8} />
                  ) : (
                    <Plus size={12} color="#FFFFFF" strokeWidth={2.8} />
                  )}
                  <Text style={styles.logFoodPillText}>
                    {isSelectedFoodLogged ? 'Added to today' : 'Log this meal'}
                  </Text>
                </Pressable>
              )}
            </Animated.View>
          ) : (
            <Animated.View
              key="food_summary"
              entering={FadeIn.duration(200)}
              exiting={FadeOut.duration(140)}
              style={styles.cardCenterBody}
            >
              <Text style={styles.foodLeftLabel}>
                {isPastSelectedDay
                  ? 'logged'
                  : isOverCalories
                  ? `over ${calorieOverBy}`
                  : `left ${caloriesLeft}`}
              </Text>
              <Text style={styles.foodHeroValue} numberOfLines={1} adjustsFontSizeToFit>
                {caloriesTotal} kcal
              </Text>
              <View style={styles.cardBottomCaption}>
                <Text style={styles.foodGoalSub}>
                  <Text style={styles.foodGoalPct}>{caloriePct}%</Text> of daily goal
                </Text>
                <Text style={styles.foodGoalTarget}>{caloriesTarget} kcal</Text>
              </View>
            </Animated.View>
          )}
        </View>
      );
    }

    if (kind === 'water') {
      const isThisWaterExpanded =
        expandedCardKind === 'water' && flatIdx === expandedAnchorIdx;

      return (
        <View style={[styles.photoCard, styles.waterWatchCardBase]}>
          {/* Atmospheric photo + scrim fade away when opening watch, return on Schedule */}
          <PerCardBackdropFade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          >
            <Image source={ROUTINE_WATER_BG} style={StyleSheet.absoluteFill} contentFit="cover" />
            <LinearGradient
              colors={['rgba(0,0,0,0.2)', 'rgba(2,14,28,0.44)', 'rgba(2,12,24,0.78)']}
              style={StyleSheet.absoluteFill}
            />
          </PerCardBackdropFade>

          {/* Animated Rising Water + Bubbles (drains quickly away only when Water card clicks open) */}
          <WaterRisingFill
            width={Math.round(cardWidth * 1.04)}
            height={cardHeight}
            fillRatio={effectiveWaterLoggedMl / effectiveWaterTargetMl}
            hasWaterLogged={effectiveWaterLoggedMl > 0}
            waterOpenSv={waterCardOpenSv}
          />

          {/* Header (Water text + dots fade out completely when Watch opens) */}
          <PerCardBackdropFade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            pointerEvents={isThisWaterExpanded ? 'none' : 'auto'}
            style={styles.photoCardHeader}
          >
            <View style={styles.cardBadgeRow}>
              <Droplet size={15} color="#FFFFFF" fill="#FFFFFF" strokeWidth={2} />
              <Text style={styles.photoCardTitle}>Water</Text>
            </View>
          </PerCardBackdropFade>

          <View style={styles.waterCardStackArea}>
            {/* Default ml readout */}
            <PerCardSummaryFade
              cardIndex={flatIdx}
              expandedAnchorSv={expandedAnchorSv}
              waterOpenSv={waterOpenSv}
              pointerEvents={isThisWaterExpanded ? 'none' : 'auto'}
              style={styles.cardCenterBody}
            >
              <Text style={styles.photoHeroValue} numberOfLines={1} adjustsFontSizeToFit>
                {effectiveWaterLoggedMl} ml
              </Text>
              <View style={styles.cardBottomCaption}>
                <Text style={styles.photoCaptionMain}>
                  water drank of {effectiveWaterTargetMl} ml
                </Text>
                <Text style={styles.photoCaptionSub}>
                  {waterReminderConfig.enabled
                    ? `Reminder every ${formatIntervalDuration(waterReminderConfig.intervalMinutes)}`
                    : 'your daily goal'}
                </Text>
              </View>
            </PerCardSummaryFade>
          </View>

          {/* Full-Card Square Analog Watch Face (+20% height when open) */}
          <PerCardOverlayFade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            pointerEvents={isThisWaterExpanded ? 'box-none' : 'none'}
            style={styles.watchFullOverlay}
          >
            <SquareWaterWatchFace
              key={`water_watch_${watchSessionKey}`}
              width={cardWidth}
              height={waterExpandedHeight}
              initialMinutes={waterReminderConfig.intervalMinutes || 120}
              isActive={isThisWaterExpanded}
              outerScrollGesture={outerScrollGesture}
              isInteractiveDragSv={isInteractiveDragSv}
              onChangeMinutes={setWatchMinutes}
              onDragStateChange={handleDialDragStateChange}
            />
          </PerCardOverlayFade>
        </View>
      );
    }

    if (kind === 'workout') {
      const show3DDetail =
        expandedCardKind === 'workout' &&
        flatIdx === expandedAnchorIdx &&
        selectedWorkoutExercise !== null;

      if (show3DDetail && selectedWorkoutExercise) {
        const isDoneSelected =
          isPastSelectedDay ||
          todayWorkout.isCompletedInApp ||
          Boolean(completedExerciseIds[selectedWorkoutExercise.id]);

        return (
          <View style={styles.workout3DCard}>
            <View style={styles.workout3DStagePane}>
              <MuscleAnatomy3DStage
                exerciseKey={selectedWorkoutExercise.exerciseKey}
                primaryMuscles={[selectedWorkoutExercise.targetMuscle]}
                secondaryMuscles={selectedWorkoutExercise.secondaryMuscles}
                isPlaying
                minHeight={160}
              />
            </View>

            <View style={styles.workout3DInfoPane}>
              <View style={styles.workout3DTopRow}>
                <Text style={styles.workout3DMuscleLabel} numberOfLines={1}>
                  {selectedWorkoutExercise.targetMuscle}
                </Text>
                <Pressable
                  onPress={() => setSelectedExerciseId(null)}
                  hitSlop={10}
                  style={styles.workout3DCloseBtn}
                >
                  <X size={13} color="#FFFFFF" strokeWidth={2.5} />
                </Pressable>
              </View>

              <View>
                <Text style={styles.workout3DTitle} numberOfLines={2}>
                  {selectedWorkoutExercise.name}
                </Text>
                <Text style={styles.workout3DMetrics} numberOfLines={1}>
                  {selectedWorkoutExercise.repsLabel} • {selectedWorkoutExercise.restSeconds}s rest
                </Text>
                <Text style={styles.workout3DCue} numberOfLines={2}>
                  {selectedWorkoutExercise.instructions}
                </Text>
              </View>

              {isPastSelectedDay ? (
                <View style={[styles.workoutDoneBtn, styles.workoutDoneBtnActive]}>
                  <Check size={13} color="#052E16" strokeWidth={2.8} />
                  <Text
                    style={[styles.workoutDoneBtnText, styles.workoutDoneBtnTextActive]}
                    numberOfLines={1}
                  >
                    Completed
                  </Text>
                </View>
              ) : (
                <View style={styles.workout3DActionsRow}>
                  <Pressable
                    onPress={() => handleToggleExerciseDone(selectedWorkoutExercise)}
                    style={({ pressed }) => [
                      styles.workoutDoneBtn,
                      isDoneSelected && styles.workoutDoneBtnActive,
                      pressed && { opacity: 0.88 },
                    ]}
                  >
                    <Check
                      size={13}
                      color={isDoneSelected ? '#052E16' : '#FFFFFF'}
                      strokeWidth={2.8}
                    />
                    <Text
                      style={[
                        styles.workoutDoneBtnText,
                        isDoneSelected && styles.workoutDoneBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {isDoneSelected ? 'Done' : 'Mark as done'}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={handleLaunchWorkoutSession}
                    accessibilityLabel="Start Workout"
                    style={({ pressed }) => [
                      styles.workoutStartBtn,
                      pressed && { opacity: 0.88 },
                    ]}
                  >
                    <Play size={13} color="#FFFFFF" fill="#FFFFFF" strokeWidth={2} />
                  </Pressable>
                </View>
              )}
            </View>
          </View>
        );
      }

      const isThisWorkoutExpanded =
        expandedCardKind === 'workout' && flatIdx === expandedAnchorIdx;

      return (
        <View style={styles.photoCard}>
          <Image source={ROUTINE_WORKOUT_BG} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient
            colors={['rgba(0,0,0,0.28)', 'rgba(0,0,0,0.14)', 'rgba(0,0,0,0.82)']}
            locations={[0, 0.42, 1]}
            style={StyleSheet.absoluteFill}
          />

          <View style={styles.workoutTopRow}>
            <Text
              style={styles.workoutHeroPctText}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {displayedWorkoutCompletionPct}%
            </Text>
          </View>

          <View style={styles.workoutBottomEditorial}>
            <View style={styles.workoutBottomTextCol}>
              <Text style={styles.workoutFocusEyebrow} numberOfLines={1}>
                {displayedWorkoutEyebrow}
              </Text>
              <Text
                style={styles.workoutMainHeading}
                numberOfLines={2}
                adjustsFontSizeToFit
              >
                {displayedWorkoutHeading}
              </Text>
            </View>

            {isThisWorkoutExpanded && !isPastSelectedDay ? (
              <Animated.View
                entering={FadeInDown.duration(300)}
                exiting={FadeOut.duration(150)}
              >
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation?.();
                    handleLaunchWorkoutSession();
                  }}
                  style={({ pressed }) => [
                    styles.workoutBeginBtn,
                    pressed && { transform: [{ scale: 0.95 }], opacity: 0.9 },
                  ]}
                >
                  <Play size={11} color="#050608" fill="#050608" strokeWidth={2} />
                  <Text style={styles.workoutBeginBtnText}>Begin</Text>
                </Pressable>
              </Animated.View>
            ) : null}
          </View>
        </View>
      );
    }

    if (kind === 'skincare_1') {
      const isThisExpanded =
        expandedCardKind === 'skincare_1' && flatIdx === expandedAnchorIdx;
      const showStepDetail = isThisExpanded && selectedSkincareStep !== null;

      if (showStepDetail && selectedSkincareStep) {
        const stepDone = Boolean(skincareDoneMap[selectedSkincareStep.id]);
        return (
          <View style={styles.photoCard}>
            <Image
              source={selectedSkincareStep.image}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
            <LinearGradient
              colors={['rgba(8,9,10,0.52)', 'rgba(8,9,10,0.68)', 'rgba(8,9,10,0.94)']}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.workoutTopRow}>
              <Text style={styles.skincareDetailStepNum}>
                Step {selectedSkincareStep.stepNumber}
              </Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  setSelectedSkincareStepId(null);
                }}
                hitSlop={10}
                style={styles.workout3DCloseBtn}
              >
                <X size={13} color="#FFFFFF" strokeWidth={2.5} />
              </Pressable>
            </View>

            <View style={styles.skincareDetailBody}>
              <View>
                <Text style={styles.skincareDetailTitle} numberOfLines={2}>
                  {selectedSkincareStep.fullTitle}
                </Text>
                <Text style={styles.skincareDetailHow} numberOfLines={2}>
                  {selectedSkincareStep.howToApply}
                </Text>
                <Text style={styles.skincareDetailWhy} numberOfLines={2}>
                  {selectedSkincareStep.whyForYou}
                </Text>
              </View>

              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  handleToggleSkincareStep(selectedSkincareStep.id);
                }}
                style={({ pressed }) => [
                  styles.skincareStepActionBtn,
                  stepDone && styles.skincareStepActionBtnDone,
                  pressed && { opacity: 0.88 },
                ]}
              >
                <Check
                  size={12}
                  color={stepDone ? '#050608' : '#FFFFFF'}
                  strokeWidth={2.8}
                />
                <Text
                  style={[
                    styles.skincareStepActionText,
                    stepDone && styles.skincareStepActionTextDone,
                  ]}
                >
                  {stepDone ? 'Completed' : 'Mark Step Done'}
                </Text>
              </Pressable>
            </View>
          </View>
        );
      }

      const phaseAllDone = skincareDoneCount === skincareSteps.length;

      return (
        <View style={styles.photoCard}>
          <Image
            source={ROUTINE_SKINCARE_FROSTED_BG}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
          <LinearGradient
            colors={['rgba(8,9,10,0.34)', 'rgba(8,9,10,0.14)', 'rgba(8,9,10,0.88)']}
            locations={[0, 0.42, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.workoutTopRow}>
            <Text style={styles.workoutHeroPctText} numberOfLines={1}>
              {skincarePhase}
            </Text>

            {isThisExpanded ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  setSelectedSkincareStepId(null);
                  setSkincarePhase((prev) => (prev === 'AM' ? 'PM' : 'AM'));
                }}
                style={styles.skincarePhasePill}
              >
                {skincarePhase === 'AM' ? (
                  <Sun size={11} color="#FFFFFF" strokeWidth={2.2} />
                ) : (
                  <Moon size={11} color="#FFFFFF" strokeWidth={2.2} />
                )}
                <Text style={styles.skincarePhasePillText}>
                  Switch {skincarePhase === 'AM' ? 'PM' : 'AM'}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.workoutBottomEditorial}>
            <View style={styles.workoutBottomTextCol}>
              <Text style={styles.workoutFocusEyebrow} numberOfLines={1}>
                Concept 01 · {skinTypeDisplay}
              </Text>
              <Text style={styles.workoutMainHeading} numberOfLines={1}>
                Skin Care
              </Text>
            </View>

            {isThisExpanded ? (
              <Animated.View
                entering={FadeInDown.duration(300)}
                exiting={FadeOut.duration(150)}
              >
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation?.();
                    handleCompletePhaseSkincare();
                  }}
                  style={({ pressed }) => [
                    styles.workoutBeginBtn,
                    pressed && { transform: [{ scale: 0.95 }], opacity: 0.9 },
                  ]}
                >
                  <Check size={12} color="#050608" strokeWidth={2.6} />
                  <Text style={styles.workoutBeginBtnText}>
                    {phaseAllDone ? 'Reset' : 'Complete'}
                  </Text>
                </Pressable>
              </Animated.View>
            ) : null}
          </View>
        </View>
      );
    }

    if (kind === 'skincare_2') {
      const isThisSpfExpanded =
        expandedCardKind === 'skincare_2' && flatIdx === expandedAnchorIdx;
      const topStatText =
        spfRemainingMinutes > 0 ? formatSpfDuration(spfRemainingMinutes) : 'SPF';

      return (
        <View style={[styles.photoCard, styles.spfDarkBase]}>
          <PerCardBackdropFade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          >
            <Image
              source={ROUTINE_SKINCARE_SPF_BG}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
            <LinearGradient
              colors={['rgba(18,11,5,0.34)', 'rgba(18,11,5,0.1)', 'rgba(18,11,5,0.86)']}
              locations={[0, 0.42, 1]}
              style={StyleSheet.absoluteFill}
            />
          </PerCardBackdropFade>

          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isThisSpfExpanded}
            restingStyle={styles.spfRestingLayer}
            restingContent={
              <>
                <View style={styles.workoutTopRow}>
                  <Text
                    style={styles.workoutHeroPctText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {topStatText}
                  </Text>
                </View>

                <View style={styles.workoutBottomEditorial}>
                  <View style={styles.workoutBottomTextCol}>
                    <Text style={styles.workoutFocusEyebrow} numberOfLines={1}>
                      Concept 02 · Sun Protection
                    </Text>
                    <Text style={styles.workoutMainHeading} numberOfLines={1}>
                      Sun &amp; Shield
                    </Text>
                  </View>
                </View>
              </>
            }
            expandedContent={
              <SunShieldDialFace
                key={`spf_dial_${spfSessionKey}`}
                width={cardWidth}
                height={spfExpandedHeight}
                initialMinutes={spfConfig.intervalMinutes || 120}
                spfConfig={spfConfig}
                isActive={isThisSpfExpanded}
                outerScrollGesture={outerScrollGesture}
                isInteractiveDragSv={isInteractiveDragSv}
                onChangeMinutes={setSpfMinutes}
                onDragStateChange={handleDialDragStateChange}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'skincare_3') {
      const isThisLedgerExpanded =
        expandedCardKind === 'skincare_3' && flatIdx === expandedAnchorIdx;

      return (
        <View style={styles.ledgerRestingCard}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isThisLedgerExpanded}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <>
                <View style={styles.workoutTopRow}>
                  <Text style={styles.ledgerHeroFraction} numberOfLines={1}>
                    {skincareDoneCount}/{skincareSteps.length}
                  </Text>
                </View>

                <View style={styles.workoutBottomEditorial}>
                  <View style={styles.workoutBottomTextCol}>
                    <Text style={styles.ledgerRestingEyebrow} numberOfLines={1}>
                      Concept 03 · {skinTypeDisplay}
                    </Text>
                    <Text style={styles.ledgerRestingHeading} numberOfLines={1}>
                      Skin Barrier
                    </Text>
                  </View>
                </View>
              </>
            }
            expandedContent={
              <PorcelainLedgerExpanded
                phase={skincarePhase}
                skinTypeLabel={skinTypeDisplay}
                steps={skincareSteps}
                doneMap={skincareDoneMap}
                onChangePhase={setSkincarePhase}
                onToggleStep={handleToggleSkincareStep}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'hair_1') {
      const isThisExpanded =
        expandedCardKind === 'hair_1' && flatIdx === expandedAnchorIdx;
      const showStepDetail = isThisExpanded && selectedHairStep !== null;

      if (showStepDetail && selectedHairStep) {
        const stepDone = Boolean(hairState.doneMap[selectedHairStep.id]);
        return (
          <View style={styles.photoCard}>
            <Image
              source={selectedHairStep.image}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
            <LinearGradient
              colors={['rgba(10,8,6,0.52)', 'rgba(10,8,6,0.72)', 'rgba(10,8,6,0.95)']}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.workoutTopRow}>
              <Text style={styles.skincareDetailStepNum}>
                Step {selectedHairStep.stepNumber}
              </Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  setSelectedHairStepId(null);
                }}
                hitSlop={10}
                style={styles.workout3DCloseBtn}
              >
                <X size={13} color="#FFFFFF" strokeWidth={2.5} />
              </Pressable>
            </View>

            <View style={styles.skincareDetailBody}>
              <View>
                <Text style={styles.skincareDetailTitle} numberOfLines={2}>
                  {selectedHairStep.fullTitle}
                </Text>
                <Text style={styles.skincareDetailHow} numberOfLines={2}>
                  {selectedHairStep.technique}
                </Text>
                <Text style={styles.skincareDetailWhy} numberOfLines={2}>
                  {selectedHairStep.scienceReason}
                </Text>
              </View>

              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  handleToggleHairStep(selectedHairStep.id);
                }}
                style={({ pressed }) => [
                  styles.skincareStepActionBtn,
                  stepDone && styles.skincareStepActionBtnDone,
                  pressed && { opacity: 0.88 },
                ]}
              >
                <Check
                  size={12}
                  color={stepDone ? '#050608' : '#FFFFFF'}
                  strokeWidth={2.8}
                />
                <Text
                  style={[
                    styles.skincareStepActionText,
                    stepDone && styles.skincareStepActionTextDone,
                  ]}
                >
                  {stepDone ? 'Completed' : 'Mark Step Done'}
                </Text>
              </Pressable>
            </View>
          </View>
        );
      }

      const allDone = hairStepsDoneCount === hairSteps.length;

      return (
        <View style={styles.photoCard}>
          <Image
            source={ROUTINE_HAIR_SERUM_BG}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
          <LinearGradient
            colors={['rgba(10,8,6,0.36)', 'rgba(10,8,6,0.14)', 'rgba(10,8,6,0.9)']}
            locations={[0, 0.4, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.workoutTopRow}>
            <Text
              style={[
                styles.workoutHeroPctText,
                isThisExpanded && { maxWidth: '54%' },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {hairRitualPct}%
            </Text>

            {isThisExpanded ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  handleToggleHairMode();
                }}
                style={styles.skincarePhasePill}
              >
                <Droplet size={11} color="#E7C88B" strokeWidth={2.2} />
                <Text style={styles.skincarePhasePillText} numberOfLines={1}>
                  {hairState.mode === 'wash_day' ? 'Serum Day' : 'Wash Day'}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.workoutBottomEditorial}>
            <View style={styles.workoutBottomTextCol}>
              <Text style={styles.workoutFocusEyebrow} numberOfLines={1}>
                {hairState.mode === 'wash_day' ? 'Wash Day · ' : 'Leave-In · '}
                {hairFocusDisplay}
              </Text>
              <Text style={styles.workoutMainHeading} numberOfLines={1}>
                Scalp Care
              </Text>
            </View>

            {isThisExpanded ? (
              <Animated.View
                entering={FadeInDown.duration(300)}
                exiting={FadeOut.duration(150)}
              >
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation?.();
                    handleCompleteAllHairSteps();
                  }}
                  style={({ pressed }) => [
                    styles.workoutBeginBtn,
                    pressed && { transform: [{ scale: 0.95 }], opacity: 0.9 },
                  ]}
                >
                  <Check size={12} color="#050608" strokeWidth={2.6} />
                  <Text style={styles.workoutBeginBtnText}>
                    {allDone ? 'Reset' : 'Complete'}
                  </Text>
                </Pressable>
              </Animated.View>
            ) : null}
          </View>
        </View>
      );
    }

    if (kind === 'hair_2') {
      const isThisFlowExpanded =
        expandedCardKind === 'hair_2' && flatIdx === expandedAnchorIdx;
      const topClockLabel = hairState.massageCompletedToday
        ? 'Done'
        : formatMassageClock(massageSecondsLeft);

      return (
        <View style={[styles.photoCard, styles.hairFlowDarkBase]}>
          <PerCardBackdropFade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          >
            <Image
              source={ROUTINE_HAIR_FLOW_BG}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
            <LinearGradient
              colors={['rgba(14,11,8,0.34)', 'rgba(14,11,8,0.12)', 'rgba(14,11,8,0.88)']}
              locations={[0, 0.42, 1]}
              style={StyleSheet.absoluteFill}
            />
          </PerCardBackdropFade>

          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isThisFlowExpanded}
            restingStyle={styles.spfRestingLayer}
            restingContent={
              <>
                <View style={styles.workoutTopRow}>
                  <Text
                    style={styles.workoutHeroPctText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {topClockLabel}
                  </Text>
                </View>

                <View style={styles.workoutBottomEditorial}>
                  <View style={styles.workoutBottomTextCol}>
                    <Text style={styles.workoutFocusEyebrow} numberOfLines={1}>
                      Blood Flow &amp; Growth
                    </Text>
                    <Text style={styles.workoutMainHeading} numberOfLines={1}>
                      Follicle Flow
                    </Text>
                  </View>
                </View>
              </>
            }
            expandedContent={
              <FollicleCirculationStudio
                width={cardWidth}
                height={spfExpandedHeight}
                secondsLeft={massageSecondsLeft}
                isRunning={isMassageRunning}
                completedToday={hairState.massageCompletedToday}
                dermaStampDone={hairState.dermaStampDoneThisWeek}
                onToggleDermaStamp={handleToggleHairDermaStamp}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'hair_3') {
      const isThisHairLedgerExpanded =
        expandedCardKind === 'hair_3' && flatIdx === expandedAnchorIdx;

      return (
        <View style={styles.hairLedgerRestingCard}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isThisHairLedgerExpanded}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <>
                <View style={styles.workoutTopRow}>
                  <Text style={styles.hairLedgerHeroFraction} numberOfLines={1}>
                    {hairRootDoneCount}/{HAIR_ROOT_FACTORS.length}
                  </Text>
                </View>

                <View style={styles.workoutBottomEditorial}>
                  <View style={styles.workoutBottomTextCol}>
                    <Text style={styles.hairLedgerEyebrow} numberOfLines={1}>
                      Anti-Shedding · {hairFocusDisplay}
                    </Text>
                    <Text style={styles.hairLedgerHeading} numberOfLines={1}>
                      Root Strength
                    </Text>
                  </View>
                </View>
              </>
            }
            expandedContent={
              <HairRootLedgerExpanded
                doneMap={hairState.doneMap}
                sheddingLevel={hairState.sheddingLevel}
                hairConcernLabel={hairFocusDisplay}
                onToggleFactor={handleToggleHairStep}
                onSelectShedding={handleSelectHairShedding}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'pcos_1') {
      const isExpandedPcos1 =
        expandedCardKind === 'pcos_1' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedPcos1}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <PcosGlucoseCardBody
                width={cardWidth}
                isExpanded={false}
                pcosState={pcosState}
                onToggleHack={handleToggleGlucoseHack}
              />
            }
            expandedContent={
              <PcosGlucoseCardBody
                width={cardWidth}
                isExpanded
                pcosState={pcosState}
                onToggleHack={handleToggleGlucoseHack}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'pcos_2') {
      const isExpandedPcos2 =
        expandedCardKind === 'pcos_2' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedPcos2}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <PcosCycleCompassBody
                cycleDay={pcosCycleDay}
                currentPhase={pcosCurrentPhase}
                isExpanded={false}
                seedsDone={pcosState.seedsDone}
                onToggleSeeds={() => handleTogglePcosField('seedsDone')}
                onResetPeriodDay1={handleResetPcosDay1}
              />
            }
            expandedContent={
              <PcosCycleCompassBody
                cycleDay={pcosCycleDay}
                currentPhase={pcosCurrentPhase}
                isExpanded
                seedsDone={pcosState.seedsDone}
                onToggleSeeds={() => handleTogglePcosField('seedsDone')}
                onResetPeriodDay1={handleResetPcosDay1}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'pcos_3') {
      const isExpandedPcos3 =
        expandedCardKind === 'pcos_3' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedPcos3}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <PcosCortisolBrakeBody
                isExpanded={false}
                pcosState={pcosState}
                onToggleSymptom={handleTogglePcosSymptom}
                onCompleteBreathCycle={handleCompleteCortisolBreath}
              />
            }
            expandedContent={
              <PcosCortisolBrakeBody
                isExpanded={isExpandedPcos3}
                pcosState={pcosState}
                onToggleSymptom={handleTogglePcosSymptom}
                onCompleteBreathCycle={handleCompleteCortisolBreath}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'pcos_4') {
      const isExpandedPcos4 =
        expandedCardKind === 'pcos_4' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedPcos4}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <PcosEndocrineMatrixBody
                isExpanded={false}
                currentPhase={pcosCurrentPhase}
                pcosState={pcosState}
                onToggleInositol={() => handleTogglePcosField('inositolDone')}
                onCycleSpearmint={handleCycleSpearmintCups}
                onToggleSeeds={() => handleTogglePcosField('seedsDone')}
                onToggleMagnesium={() => handleTogglePcosField('magnesiumDone')}
              />
            }
            expandedContent={
              <PcosEndocrineMatrixBody
                isExpanded
                currentPhase={pcosCurrentPhase}
                pcosState={pcosState}
                onToggleInositol={() => handleTogglePcosField('inositolDone')}
                onCycleSpearmint={handleCycleSpearmintCups}
                onToggleSeeds={() => handleTogglePcosField('seedsDone')}
                onToggleMagnesium={() => handleTogglePcosField('magnesiumDone')}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'gut_1') {
      const isExpandedGut1 =
        expandedCardKind === 'gut_1' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedGut1}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <GutMmcSweeperBody
                width={cardWidth}
                elapsedMinutes={mmcElapsedMinutes}
                isExpanded={false}
                gutState={gutState}
                onResetMealNow={handleResetGutMealNow}
                onToggleRitual={handleToggleGutRitual}
              />
            }
            expandedContent={
              <GutMmcSweeperBody
                width={cardWidth}
                elapsedMinutes={mmcElapsedMinutes}
                isExpanded={isExpandedGut1}
                gutState={gutState}
                onResetMealNow={handleResetGutMealNow}
                onToggleRitual={handleToggleGutRitual}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'gut_2') {
      const isExpandedGut2 =
        expandedCardKind === 'gut_2' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedGut2}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <GutMicrobiomeGardenBody
                weeklyPlantIds={weeklyMicrobiome.plantIds}
                isExpanded={false}
                microbiomeSwaps={routineSyncBundle?.cardState?.microbiome_swaps}
                onTogglePlant={handleToggleGutPlant}
                onAddExtraPlant={handleAddExtraGutPlant}
                onResetWeek={handleResetGutWeek}
              />
            }
            expandedContent={
              <GutMicrobiomeGardenBody
                weeklyPlantIds={weeklyMicrobiome.plantIds}
                isExpanded
                microbiomeSwaps={routineSyncBundle?.cardState?.microbiome_swaps}
                outerScrollGesture={outerScrollGesture}
                isInteractiveDragSv={isInteractiveDragSv}
                onDragStateChange={handleDialDragStateChange}
                onTogglePlant={handleToggleGutPlant}
                onAddExtraPlant={handleAddExtraGutPlant}
                onResetWeek={handleResetGutWeek}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'gut_3') {
      const isExpandedGut3 =
        expandedCardKind === 'gut_3' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedGut3}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <GutDecoderCardBody
                isExpanded={false}
                gutState={gutState}
                onSelectMotility={handleSelectGutMotility}
                onSelectZone={handleSelectGutZone}
                onToggleElixir={handleToggleGutElixir}
              />
            }
            expandedContent={
              <GutDecoderCardBody
                isExpanded
                gutState={gutState}
                onSelectMotility={handleSelectGutMotility}
                onSelectZone={handleSelectGutZone}
                onToggleElixir={handleToggleGutElixir}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'metabolic_1') {
      const isExpandedMet1 =
        expandedCardKind === 'metabolic_1' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedMet1}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <MetabolicMitoEngineBody
                width={cardWidth}
                isExpanded={false}
                metabolicState={metabolicState}
                weeklyZone2={weeklyZone2}
                onAddZone2Minutes={handleAddZone2Minutes}
                onAddVo2Burst={handleAddVo2Burst}
                onResetTodayZone2={handleResetTodayZone2}
                onTogglePrimer={handleToggleMetabolicPrimer}
              />
            }
            expandedContent={
              <MetabolicMitoEngineBody
                width={cardWidth}
                isExpanded
                metabolicState={metabolicState}
                weeklyZone2={weeklyZone2}
                onAddZone2Minutes={handleAddZone2Minutes}
                onAddVo2Burst={handleAddVo2Burst}
                onResetTodayZone2={handleResetTodayZone2}
                onTogglePrimer={handleToggleMetabolicPrimer}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'metabolic_2') {
      const isExpandedMet2 =
        expandedCardKind === 'metabolic_2' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedMet2}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <MetabolicCaffeineClockBody
                width={cardWidth}
                routineDateKey={routineDateKey}
                bedtimeHour={sleepSchedule.bedtimeHour ?? 23}
                bedtimeMinute={sleepSchedule.bedtimeMinute ?? 0}
                isExpanded={false}
                metabolicState={effectiveMetabolicState}
                onLogCaffeine={handleLogCaffeine}
                onUndoLastCaffeine={handleUndoLastCaffeine}
                onToggleDelay90m={handleToggleDelay90m}
              />
            }
            expandedContent={
              <MetabolicCaffeineClockBody
                width={cardWidth}
                routineDateKey={routineDateKey}
                bedtimeHour={sleepSchedule.bedtimeHour ?? 23}
                bedtimeMinute={sleepSchedule.bedtimeMinute ?? 0}
                isExpanded
                metabolicState={effectiveMetabolicState}
                onLogCaffeine={handleLogCaffeine}
                onUndoLastCaffeine={handleUndoLastCaffeine}
                onToggleDelay90m={handleToggleDelay90m}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'metabolic_3') {
      const isExpandedMet3 =
        expandedCardKind === 'metabolic_3' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedMet3}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <MetabolicNeatSparkBody
                isExpanded={false}
                todaySteps={todaySteps}
                stepGoal={pedometerState.stepGoal || 8000}
                metabolicState={metabolicState}
                onToggleNeatBreak={handleToggleNeatBreak}
                onCompleteDeskReset={handleCompleteDeskReset}
              />
            }
            expandedContent={
              <MetabolicNeatSparkBody
                isExpanded={isExpandedMet3}
                todaySteps={todaySteps}
                stepGoal={pedometerState.stepGoal || 8000}
                metabolicState={metabolicState}
                onToggleNeatBreak={handleToggleNeatBreak}
                onCompleteDeskReset={handleCompleteDeskReset}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'metabolic_4') {
      const isExpandedMet4 =
        expandedCardKind === 'metabolic_4' && flatIdx === expandedAnchorIdx;
      const selectedHistorySleep =
        sleepHistory.find((item) => item.date === routineDateKey)?.durationMinutes || 0;
      const resolvedSleepMins = isViewingToday
        ? sleepSession.durationMinutes || 0
        : selectedHistorySleep;
      const hydroPct = Math.round(
        (effectiveWaterLoggedMl / Math.max(1, effectiveWaterTargetMl)) * 100
      );

      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedMet4}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <MetabolicEnergyTideBody
                width={cardWidth}
                sleepMinutes={resolvedSleepMins}
                hydrationPct={hydroPct}
                isExpanded={false}
                metabolicState={metabolicState}
                onSelectEnergyLevel={handleSelectEnergyLevel}
                onToggleAnchor={handleToggleEnergyAnchor}
              />
            }
            expandedContent={
              <MetabolicEnergyTideBody
                width={cardWidth}
                sleepMinutes={resolvedSleepMins}
                hydrationPct={hydroPct}
                isExpanded={isExpandedMet4}
                metabolicState={metabolicState}
                onSelectEnergyLevel={handleSelectEnergyLevel}
                onToggleAnchor={handleToggleEnergyAnchor}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'weight_1') {
      const isExpandedW1 =
        expandedCardKind === 'weight_1' && flatIdx === expandedAnchorIdx;
      const loggedToday =
        typeof mergedWeightLogsMap[routineDateKey] === 'number'
          ? mergedWeightLogsMap[routineDateKey]
          : null;

      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedW1}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <WeightTrackerCardBody
                width={cardWidth}
                routineDateKey={routineDateKey}
                isExpanded={false}
                isGainGoal={isWeightGainGoal}
                targetWeightKg={goalWeightKg}
                tenDayPoints={tenDayWeightPoints}
                loggedWeightToday={loggedToday}
                onSaveWeightKg={handleSaveWeightForDate}
                onInputFocusChange={handleInlineInputFocusChange}
              />
            }
            expandedContent={
              <WeightTrackerCardBody
                width={cardWidth}
                routineDateKey={routineDateKey}
                isExpanded={isExpandedW1}
                isGainGoal={isWeightGainGoal}
                targetWeightKg={goalWeightKg}
                tenDayPoints={tenDayWeightPoints}
                loggedWeightToday={loggedToday}
                onSaveWeightKg={handleSaveWeightForDate}
                onInputFocusChange={handleInlineInputFocusChange}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'weight_2') {
      const isExpandedW2 =
        expandedCardKind === 'weight_2' && flatIdx === expandedAnchorIdx;

      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedW2}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <WeeklyCalorieBankCardBody
                isExpanded={false}
                isGainGoal={isWeightGainGoal}
                bankedDeltaKcal={weeklyBankLedger.bankedDeltaKcal}
                weeklyBudgetKcal={weeklyBankLedger.weeklyBudgetKcal}
                rebalancedDailyTargetKcal={weeklyBankLedger.rebalancedDailyTargetKcal}
                days={weeklyBankLedger.days}
                routineDateKey={routineDateKey}
                onAdjustDayCalories={handleAdjustBankDayCalories}
                onResetDayAdjustment={handleResetBankDayAdjustment}
              />
            }
            expandedContent={
              <WeeklyCalorieBankCardBody
                isExpanded={isExpandedW2}
                isGainGoal={isWeightGainGoal}
                bankedDeltaKcal={weeklyBankLedger.bankedDeltaKcal}
                weeklyBudgetKcal={weeklyBankLedger.weeklyBudgetKcal}
                rebalancedDailyTargetKcal={weeklyBankLedger.rebalancedDailyTargetKcal}
                days={weeklyBankLedger.days}
                routineDateKey={routineDateKey}
                onAdjustDayCalories={handleAdjustBankDayCalories}
                onResetDayAdjustment={handleResetBankDayAdjustment}
              />
            }
          />
        </View>
      );
    }

    if (kind === 'sleep') {
      const isExpandedSleep =
        expandedCardKind === 'sleep' && flatIdx === expandedAnchorIdx;
      return (
        <View style={styles.pcosCardBase}>
          <InlineExpandCrossfade
            cardIndex={flatIdx}
            expandedAnchorSv={expandedAnchorSv}
            waterOpenSv={waterOpenSv}
            isExpanded={isExpandedSleep}
            restingStyle={styles.ledgerRestingInner}
            restingContent={
              <SleepRoutineCardBody
                isExpanded={false}
                isViewingToday={isViewingToday}
                routineDateKey={routineDateKey}
                session={sleepSession}
                history={sleepHistory}
                schedule={sleepSchedule}
                autoPrompt={autoSleepPrompt}
                onStartSleep={() => void startSleep()}
                onWakeUp={() => void wakeUp()}
                onConfirmAutoSleep={() => void confirmAutoSleep()}
                onDismissAutoSleep={dismissAutoSleep}
                onOpenSleepStats={() => setActiveModal('sleep_stats')}
              />
            }
            expandedContent={
              <SleepRoutineCardBody
                isExpanded
                isViewingToday={isViewingToday}
                routineDateKey={routineDateKey}
                session={sleepSession}
                history={sleepHistory}
                schedule={sleepSchedule}
                autoPrompt={autoSleepPrompt}
                onStartSleep={() => void startSleep()}
                onWakeUp={() => void wakeUp()}
                onConfirmAutoSleep={() => void confirmAutoSleep()}
                onDismissAutoSleep={dismissAutoSleep}
                onOpenSleepStats={() => setActiveModal('sleep_stats')}
              />
            }
          />
        </View>
      );
    }

    return (
      <View style={styles.photoCard}>
        <Image source={ROUTINE_ACTIVITY_BG} style={StyleSheet.absoluteFill} contentFit="cover" />
        <LinearGradient
          colors={['rgba(0,0,0,0.22)', 'rgba(0,0,0,0.44)', 'rgba(0,0,0,0.68)']}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.photoCardHeader}>
          <View style={styles.cardBadgeRow}>
            <Zap size={15} color="#FFFFFF" fill="#FFFFFF" strokeWidth={2} />
            <Text style={styles.photoCardTitle}>Activity</Text>
          </View>
        </View>

        <View style={styles.cardCenterBody}>
          <View style={styles.activityBurnEyebrow}>
            <Flame size={14} color="#FF6B35" fill="#FF6B35" />
            <Text style={styles.activityBurnEyebrowText}>You burned</Text>
          </View>
          <Text style={styles.activityKcalValue} numberOfLines={1} adjustsFontSizeToFit>
            {totalBurnedKcal} kcal
          </Text>
          <Text style={styles.activitySecondaryValue} numberOfLines={1} adjustsFontSizeToFit>
            {todaySteps.toLocaleString()} steps
          </Text>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.outerBlackShell}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top Curved Pure-White Card Deck Stage */}
      <View style={[styles.whiteStage, { paddingTop: Math.max(insets.top, 10) }]}>
        {/* Header Bar */}
        <View style={styles.headerContainer}>
          <View style={styles.topRow}>
            <View style={styles.headerSideLeft}>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
                hitSlop={10}
                accessibilityLabel="Back to Home"
              >
                <ChevronLeft size={20} color="#111111" strokeWidth={2.3} />
              </Pressable>
            </View>

            <View style={styles.headerCenterTitleCol}>
              <Text style={styles.routineScreenTitle}>
                {isEditMode ? 'Customize Routine' : 'Your Routine'}
              </Text>
              {isEditMode ? (
                <Text style={styles.dateSubtitle}>
                  Hold &amp; drag to reorder · Tap × to hide
                </Text>
              ) : isViewingToday ? (
                <Text style={styles.dateSubtitle}>{dateLabel} · Today</Text>
              ) : (
                <Pressable
                  onPress={() => handleSelectCalendarDate(actualTodayIso)}
                  hitSlop={8}
                  style={({ pressed }) => [pressed && { opacity: 0.7 }]}
                >
                  <Text style={styles.dateSubtitle}>
                    {routineDateKey < actualTodayIso
                      ? `${dateLabel} · Past (Plans Locked)`
                      : dateLabel}
                  </Text>
                </Pressable>
              )}
            </View>

            <View style={styles.headerSideRight}>
              <HeaderEditButton
                isEditMode={isEditMode}
                onPress={handleToggleEditMode}
              />
            </View>
          </View>

          {!isEditMode ? (
            <ScrollView
              ref={dayStripRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              contentContainerStyle={[
                styles.weekdayStripContent,
                {
                  paddingHorizontal: Math.max(24, Math.round((frameWidth - 178) / 2)),
                },
              ]}
            >
              {weekDays.map((day) => {
                const isSelected = day.offset === selectedDayOffset;
                return (
                  <Pressable
                    key={day.dateIso}
                    onLayout={(e) => {
                      const { x, width } = e.nativeEvent.layout;
                      dayLayoutsRef.current[day.offset] = { x, width };
                    }}
                    onPress={() => handleSelectWeekDay(day.offset)}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.weekdayStripItem,
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.weekdayHeadlineText,
                        isSelected ? styles.weekdayHeadlineActive : styles.weekdayHeadlineMuted,
                      ]}
                      numberOfLines={1}
                    >
                      {day.headline}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {/* Scrollable Tilted Card Stack */}
        <View
          ref={deckViewportRef}
          onLayout={measureDeckViewport}
          style={[
            styles.deckViewport,
            Platform.OS === 'web' && isDraggingCard ? ({ touchAction: 'none' } as object) : undefined,
          ]}
          {...(Platform.OS === 'web' ? ({ onWheel: handleWebWheel } as object) : {})}
        >
          <GestureDetector gesture={outerScrollGesture}>
            <AnimatedScrollView
              ref={scrollRef}
              showsVerticalScrollIndicator={false}
              scrollEnabled={Platform.OS === 'web' ? !isDraggingDial : !isDraggingDial && !isDraggingCard}
              snapToInterval={isAnyExpanded || isEditMode ? undefined : cardStep}
              decelerationRate={isEditMode ? 'normal' : 'fast'}
              scrollEventThrottle={16}
              onScroll={scrollHandler}
              onContentSizeChange={(_, h) => {
                contentHeightRef.current = h;
              }}
              onScrollEndDrag={(e) => handleWebOrMomentumScroll(e.nativeEvent.contentOffset.y)}
              onMomentumScrollEnd={(e) => recenterIfBoundary(e.nativeEvent.contentOffset.y)}
              contentContainerStyle={{
                paddingTop: topPad,
                paddingBottom: isEditMode ? 120 : bottomPad,
              }}
            >
            {deckEntries.length === 0 ? (
              <View style={styles.emptyDeckBox}>
                <Text style={styles.emptyDeckTitle}>Your routine is empty</Text>
                <Text style={styles.emptyDeckSub}>
                  Tap Cards below to add habits tailored to your goal.
                </Text>
              </View>
            ) : null}

            {deckEntries.map((entry, idx) => {
              let entryExpandedHeight = cardHeight;
              let entryLiftY = FOOD_EXPANDED_LIFT_Y;
              let entryScale = 1.035;

              const activeDeckPushDown =
                activeTrayKind === 'water'
                  ? waterPushDownPx
                  : activeTrayKind === 'skincare_2' || activeTrayKind === 'hair_2'
                  ? spfPushDownPx
                  : isInlineLedgerKind(activeTrayKind)
                  ? ledgerPushDownPx
                  : activeTrayKind === 'food'
                  ? Math.max(204, pushDownPx + 24)
                  : pushDownPx + 18;

              if (entry.kind === 'water') {
                entryExpandedHeight = waterExpandedHeight;
                entryLiftY = waterLiftY;
                entryScale = 1.02;
              } else if (entry.kind === 'skincare_2' || entry.kind === 'hair_2') {
                entryExpandedHeight = spfExpandedHeight;
                entryLiftY = spfLiftY;
                entryScale = 1.02;
              } else if (isInlineLedgerKind(entry.kind)) {
                entryExpandedHeight = ledgerExpandedHeight;
                entryLiftY = ledgerLiftY;
                entryScale = 1.02;
              }

              const streakCount = getDisplayedCardStreak(
                cardStreaksMap[entry.kind],
                actualTodayIso
              );
              const isStreakFulfilled = Boolean(
                cardGoalEvaluations[entry.kind]?.fulfilled
              );

              return (
                <AnimatedRoutineCard
                  key={entry.key}
                  entry={entry}
                  flatIndex={idx}
                  totalCardsCount={deckEntries.length}
                  cardWidth={cardWidth}
                  cardHeight={cardHeight}
                  expandedHeight={entryExpandedHeight}
                  expandedLiftY={entryLiftY}
                  expandedScale={entryScale}
                  cardStep={cardStep}
                  editCardStep={editCardStep}
                  pushDownPx={activeDeckPushDown}
                  scrollY={scrollY}
                  expandProgress={expandProgress}
                  waterOpenSv={waterOpenSv}
                  expandedAnchorSv={expandedAnchorSv}
                  editProgressSv={editProgressSv}
                  dragFromIdxSv={dragFromIdxSv}
                  dragHoverIdxSv={dragHoverIdxSv}
                  dragStartScrollYSv={dragStartScrollYSv}
                  dragTranslateXSv={dragTranslateXSv}
                  dragTranslateYSv={dragTranslateYSv}
                  isEditMode={isEditMode}
                  isThisCardExpanded={isAnyExpanded && idx === expandedAnchorIdx}
                  streakCount={streakCount}
                  isStreakFulfilled={isStreakFulfilled}
                  onPress={handleCardPress}
                  onRemoveCard={handleRemoveCardFromDeck}
                  onDragStart={handleDragStart}
                  onDragPointerMove={handleDragPointerMove}
                  onDragStop={handleDragStop}
                  onCommitReorder={handleCommitCardReorder}
                >
                  {renderCardContent(entry.kind, idx)}
                </AnimatedRoutineCard>
              );
            })}
            </AnimatedScrollView>
          </GestureDetector>

          {/* Clip Window Flush Beneath Expanded Card Bottom */}
          <Animated.View
            pointerEvents={
              isAnyExpanded && !isInlineLedgerKind(activeTrayKind)
                ? 'box-none'
                : 'none'
            }
            style={[
              styles.recTrayClipWindow,
              {
                top:
                  (activeTrayKind === 'water'
                    ? expandedWaterBottomY
                    : activeTrayKind === 'skincare_2' || activeTrayKind === 'hair_2'
                    ? expandedSpfBottomY
                    : expandedFoodBottomY) - 2,
              },
              trayWindowAnimStyle,
            ]}
          >
            {activeTrayKind === 'water' ? (
              <Animated.View style={[styles.scheduleWaterBtnWrap, waterScheduleBtnAnimStyle]}>
                <Pressable
                  onPress={() => void handleScheduleWaterReminderClick()}
                  style={({ pressed }) => [
                    styles.scheduleWaterBtn,
                    pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 },
                  ]}
                >
                  <Text style={styles.scheduleWaterBtnText}>Schedule Water Reminder</Text>
                </Pressable>
              </Animated.View>
            ) : activeTrayKind === 'skincare_2' ? (
              <Animated.View style={[styles.scheduleWaterBtnWrap, waterScheduleBtnAnimStyle]}>
                <Pressable
                  onPress={() => void handleApplySpfReminderClick()}
                  style={({ pressed }) => [
                    styles.spfScheduleBtn,
                    pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 },
                  ]}
                >
                  <Text style={styles.spfScheduleBtnText}>
                    Apply SPF &amp; Start {formatSpfDuration(spfMinutes)} Timer
                  </Text>
                </Pressable>
              </Animated.View>
            ) : activeTrayKind === 'hair_2' ? (
              <Animated.View style={[styles.scheduleWaterBtnWrap, waterScheduleBtnAnimStyle]}>
                <Pressable
                  onPress={handleToggleHairMassageAction}
                  style={({ pressed }) => [
                    styles.spfScheduleBtn,
                    pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 },
                  ]}
                >
                  <Text style={styles.spfScheduleBtnText}>
                    {hairState.massageCompletedToday
                      ? 'Restart 4m Scalp Massage'
                      : isMassageRunning
                      ? `Pause Massage · ${formatMassageClock(massageSecondsLeft)}`
                      : massageSecondsLeft < 240
                      ? `Resume · ${formatMassageClock(massageSecondsLeft)}`
                      : 'Start 4m Scalp Massage'}
                  </Text>
                </Pressable>
              </Animated.View>
            ) : isInlineLedgerKind(activeTrayKind) ? null : (
              <>
                <FluidLeakCurtain
                  spillWidth={Math.round(cardWidth * 1.035)}
                  color={
                    activeTrayKind === 'workout'
                      ? '#050608'
                      : activeTrayKind === 'skincare_1'
                      ? '#18181B'
                      : activeTrayKind === 'hair_1'
                      ? '#16120E'
                      : '#FF5E1A'
                  }
                  expandProgress={expandProgress}
                />
                {(activeTrayKind === 'food' &&
                  (!isPastSelectedDay || recommendedFoods.length > 0)) ||
                (activeTrayKind === 'workout' &&
                  (!isPastSelectedDay || displayedWorkoutExercises.length > 0)) ? (
                  <Animated.View
                    pointerEvents={activeTrayKind === 'workout' && !isPastSelectedDay ? 'box-none' : 'none'}
                    style={[
                      styles.recSubtitleWrap,
                      activeTrayKind === 'workout' && !isPastSelectedDay && styles.recWorkoutBarWrap,
                      foodSubtitleAnimStyle,
                    ]}
                  >
                    <Text style={styles.recSubtitleText}>
                      {activeTrayKind === 'workout'
                        ? isPastSelectedDay
                          ? 'Completed exercises'
                          : 'Recommended moves'
                        : isPastSelectedDay
                        ? 'Logged food'
                        : 'Recommended dishes'}
                    </Text>

                    {activeTrayKind === 'workout' && !isPastSelectedDay ? (
                      <View style={styles.workoutTrayPillsRow}>
                        <Pressable
                          onPress={() => setWorkoutStudioTab('find')}
                          style={({ pressed }) => [
                            styles.workoutTrayActionPill,
                            pressed && { opacity: 0.78 },
                          ]}
                        >
                          <Search size={11} color="#FFFFFF" strokeWidth={2.3} />
                          <Text style={styles.workoutTrayActionText}>Add Move</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setWorkoutStudioTab('saved')}
                          style={({ pressed }) => [
                            styles.workoutTrayActionPillSecondary,
                            pressed && { opacity: 0.78 },
                          ]}
                        >
                          <Bookmark size={11} color="#111111" strokeWidth={2.3} />
                          <Text style={styles.workoutTrayActionSecondaryText}>Saved</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </Animated.View>
                ) : null}

                {isPastSelectedDay &&
                activeTrayKind === 'food' &&
                recommendedFoods.length === 0 ? (
                  <Animated.View
                    pointerEvents="none"
                    style={[styles.pastEmptyTrayWrap, foodSubtitleAnimStyle]}
                  >
                    <Text style={styles.pastEmptyTrayText}>No food was logged</Text>
                  </Animated.View>
                ) : isPastSelectedDay &&
                  activeTrayKind === 'workout' &&
                  displayedWorkoutExercises.length === 0 ? (
                  <Animated.View
                    pointerEvents="none"
                    style={[styles.pastEmptyTrayWrap, foodSubtitleAnimStyle]}
                  >
                    <Text style={styles.pastEmptyTrayText}>
                      No exercises were done
                    </Text>
                  </Animated.View>
                ) : (
                  <GHScrollView
                    ref={foodTrayScrollRef}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    nestedScrollEnabled
                    scrollEnabled={isAnyExpanded}
                    disallowInterruption
                    block={outerScrollGesture}
                    onScrollBeginDrag={() => {
                      isInteractiveDragSv.set(1);
                    }}
                    onScrollEndDrag={() => {
                      isInteractiveDragSv.set(0);
                    }}
                    onMomentumScrollEnd={() => {
                      isInteractiveDragSv.set(0);
                    }}
                    onTouchStart={(e) => {
                      e.stopPropagation?.();
                      isInteractiveDragSv.set(1);
                    }}
                    onTouchEnd={() => {
                      isInteractiveDragSv.set(0);
                    }}
                    onTouchCancel={() => {
                      isInteractiveDragSv.set(0);
                    }}
                    {...(Platform.OS === 'web'
                      ? ({
                          onWheel: (e: {
                            nativeEvent?: { deltaX?: number; deltaY?: number };
                            deltaX?: number;
                            deltaY?: number;
                            stopPropagation?: () => void;
                          }) => {
                            const dx = Math.abs(e.nativeEvent?.deltaX ?? e.deltaX ?? 0);
                            const dy = Math.abs(e.nativeEvent?.deltaY ?? e.deltaY ?? 0);
                            if (dx >= dy) {
                              e.stopPropagation?.();
                            }
                          },
                        } as object)
                      : {})}
                    contentContainerStyle={{
                      paddingTop:
                        activeTrayKind === 'food' ||
                        activeTrayKind === 'workout'
                          ? 6
                          : 14,
                      paddingBottom: 14,
                      paddingHorizontal: tileSidePad,
                      gap: tileGap,
                    }}
                    style={styles.recTrayHorizontalScroll}
                  >
                    {activeTrayKind === 'workout'
                      ? displayedWorkoutExercises.map((ex, idx) => {
                          const isDone =
                            isPastSelectedDay ||
                            todayWorkout.isCompletedInApp ||
                            Boolean(completedExerciseIds[ex.id]);
                          return (
                            <AnimatedLiquidTile
                              key={ex.id}
                              label={ex.name}
                              sublabel={ex.repsLabel}
                              image={ex.previewSource || ROUTINE_WORKOUT_BG}
                              accentColor="#050608"
                              darkFrame
                              isDoneDot={isDone}
                              index={idx}
                              tileSize={recTileSize}
                              tileGap={tileGap + 8}
                              sidePad={tileSidePad}
                              viewportWidth={frameWidth}
                              isSelected={selectedExerciseId === ex.id}
                              expandProgress={expandProgress}
                              onPress={() => handleSelectWorkoutExercise(ex)}
                            />
                          );
                        })
                      : activeTrayKind === 'skincare_1'
                      ? skincareSteps.map((step, idx) => {
                          const isStepDone = Boolean(skincareDoneMap[step.id]);
                          return (
                            <AnimatedLiquidTile
                              key={step.id}
                              label={step.shortTitle}
                              sublabel={step.waitSeconds}
                              image={step.image}
                              accentColor="#18181B"
                              darkFrame
                              isDoneDot={isStepDone}
                              index={idx}
                              tileSize={recTileSize}
                              tileGap={tileGap + 8}
                              sidePad={tileSidePad}
                              viewportWidth={frameWidth}
                              isSelected={selectedSkincareStepId === step.id}
                              expandProgress={expandProgress}
                              onPress={() => handleSelectSkincareStep(step)}
                            />
                          );
                        })
                      : activeTrayKind === 'hair_1'
                      ? hairSteps.map((step, idx) => {
                          const isDone = Boolean(hairState.doneMap[step.id]);
                          return (
                            <AnimatedLiquidTile
                              key={step.id}
                              label={step.shortTitle}
                              sublabel={step.timingLabel}
                              image={step.image}
                              accentColor="#16120E"
                              darkFrame
                              isDoneDot={isDone}
                              index={idx}
                              tileSize={recTileSize}
                              tileGap={tileGap + 8}
                              sidePad={tileSidePad}
                              viewportWidth={frameWidth}
                              isSelected={selectedHairStepId === step.id}
                              expandProgress={expandProgress}
                              onPress={() => handleSelectHairStep(step)}
                            />
                          );
                        })
                      : recommendedFoods.map((food, idx) => {
                          const dynamicUri =
                            foodImageMap[food.id] || getCachedFreeFoodImageUri(food.name);
                          return (
                            <AnimatedLiquidTile
                              key={food.id}
                              label={food.name}
                              sublabel={food.isLogged ? 'Logged' : undefined}
                              image={dynamicUri ? { uri: dynamicUri } : food.image}
                              fallbackImage={food.image}
                              accentColor="#FF5E1A"
                              index={idx}
                              tileSize={recTileSize}
                              tileGap={tileGap + 8}
                              sidePad={tileSidePad}
                              viewportWidth={frameWidth}
                              isSelected={selectedFoodId === food.id}
                              expandProgress={expandProgress}
                              onPress={() => handleSelectRecommendedFood(food)}
                            />
                          );
                        })}
                  </GHScrollView>
                )}
              </>
            )}
          </Animated.View>

          {/* Soft white bottom dissolve + Centered Animated Tilted Calendar Pair -> opens Your Plan */}
          <Animated.View
            pointerEvents={isAnyExpanded ? 'none' : 'box-none'}
            style={[styles.deckBottomOverlayGroup, deckBottomDockAnimStyle]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.84)', '#FFFFFF']}
              locations={[0, 0.56, 1]}
              style={styles.bottomMist}
            />

            <View style={styles.floatingDockRow} pointerEvents="box-none">
              {isEditMode ? (
                <FloatingCardLibraryButton
                  availableCount={availableLibraryCount}
                  onPress={() => setShowCardLibraryModal(true)}
                />
              ) : (
                <TiltedCalendarPairButton
                  dayNumber={activeWeekDay.dayNumber}
                  weekdayShort={activeWeekDay.weekdayShort}
                  onPress={() => setShowCalendarModal(true)}
                />
              )}
            </View>
          </Animated.View>
        </View>
      </View>

      <OrangeCalendarModal
        visible={showCalendarModal}
        todayIso={actualTodayIso}
        selectedDateIso={routineDateKey}
        completionsByDate={completionsByDate}
        stepHistoryByDate={stepHistoryByDate}
        totalHabitsCount={activities.length || 5}
        onSelectDate={handleSelectCalendarDate}
        onClose={() => setShowCalendarModal(false)}
      />

      <RoutineCardLibraryModal
        visible={showCardLibraryModal}
        activeKinds={activeCardKinds}
        recommendedKinds={getDefaultRoutineCardsForGoal(userProfile.selectedGoal)}
        onAddCard={handleAddCardFromLibrary}
        onAddAllCards={handleAddAllCardsFromLibrary}
        onResetGoalDefaults={handleResetGoalDefaults}
        onClose={() => setShowCardLibraryModal(false)}
      />

      <WorkoutStudioModal
        visible={workoutStudioTab !== null}
        initialTab={workoutStudioTab || 'find'}
        targetDateIso={routineDateKey}
        targetDateLabel={
          isViewingToday ? 'Today' : `${activeWeekDay.weekdayShort} ${activeWeekDay.dayNumber}`
        }
        isPastDate={isPastSelectedDay}
        currentWorkout={todayWorkout}
        onWorkoutMutated={({ workoutActivity }) => {
          if (workoutActivity && isViewingToday) {
            openWorkoutActivity(workoutActivity, false);
          }
          void refreshRoutineSyncState(actualTodayIso);
        }}
        onClose={() => setWorkoutStudioTab(null)}
      />

      {/* Bottom Black AI Coach Bar (auto-hidden when typing inline inside Weight card) */}
      {!isInlineInputFocused ? (
        <View
          style={[
            styles.blackAiDock,
            { paddingBottom: Math.max(insets.bottom, 12) },
          ]}
        >
          <View style={styles.askInputBar}>
            <TextInput
              style={styles.askInputField}
              placeholder="Ask me..."
              placeholderTextColor="#8A8B90"
              value={askText}
              onChangeText={setAskText}
              onSubmitEditing={() => handleSubmitPrompt()}
              returnKeyType="send"
            />
            {askText.trim().length > 0 ? (
              <Pressable
                onPress={() => handleSubmitPrompt()}
                style={styles.askActionIcon}
                hitSlop={8}
              >
                <Send size={18} color="#FFFFFF" />
              </Pressable>
            ) : (
              <Pressable
                onPress={handleVoicePrompt}
                style={({ pressed }) => [
                  styles.askActionIcon,
                  pressed && { opacity: 0.7 },
                ]}
                hitSlop={8}
                accessibilityLabel="Call Coach Mack"
              >
                <Phone size={19} color="#A1A1AA" />
              </Pressable>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScrollRow}
          >
            {quickChips.map((chip) => (
              <Pressable
                key={chip}
                onPress={() => handleSubmitPrompt(chip)}
                style={({ pressed }) => [styles.promptChip, pressed && { opacity: 0.75 }]}
              >
                <Text style={styles.promptChipText}>{chip}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  outerBlackShell: {
    flex: 1,
    backgroundColor: '#000000',
  },
  whiteStage: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    overflow: 'hidden',
  },
  headerContainer: {
    paddingHorizontal: 18,
    paddingBottom: 6,
    zIndex: 40,
    backgroundColor: '#FFFFFF',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSideLeft: {
    minWidth: 64,
    alignItems: 'flex-start',
  },
  headerSideRight: {
    minWidth: 64,
    alignItems: 'flex-end',
  },
  headerCenterTitleCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routineScreenTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 24,
    color: '#111111',
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  dateSubtitle: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
    lineHeight: 16,
    color: '#767980',
    textAlign: 'center',
    marginTop: 1,
  },
  weekdayStripContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 22,
  },
  weekdayStripItem: {
    paddingVertical: 1,
  },
  weekdayHeadlineText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 31,
    lineHeight: 35,
    letterSpacing: -0.4,
  },
  weekdayHeadlineActive: {
    color: '#111111',
  },
  weekdayHeadlineMuted: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    color: '#9EA1A8',
  },
  deckViewport: {
    flex: 1,
    position: 'relative',
  },
  cardSlot: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardAnimatedWrap: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 10,
  },
  cardPressable: {
    flex: 1,
  },
  cardPressableEditOutline: {
    borderRadius: 24,
  },
  editRemoveCrossWrap: {
    position: 'absolute',
    top: -12,
    right: -12,
    zIndex: 120,
  },
  editRemoveCrossBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#111111',
    borderWidth: 2.4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 8,
  },
  emptyDeckBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingTop: 72,
    gap: 8,
  },
  emptyDeckTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    color: '#111111',
    textAlign: 'center',
  },
  emptyDeckSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13,
    color: '#71717A',
    textAlign: 'center',
  },
  cardBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardCenterBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    paddingBottom: 18,
    paddingHorizontal: 16,
  },
  cardBottomCaption: {
    alignItems: 'center',
  },

  // Card 1: Food (Orange frame on pure white)
  foodCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 5,
    borderColor: '#FF5E1A',
    overflow: 'hidden',
  },
  foodCardHeader: {
    height: 40,
    backgroundColor: '#FF5E1A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  foodCardTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 15,
    color: '#111111',
  },
  foodTypeChip: {
    backgroundColor: 'rgba(17, 17, 17, 0.12)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  foodTypeChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#111111',
    textTransform: 'capitalize',
  },
  foodExpandedActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  foodHeaderIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodHeaderPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  foodHeaderPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#FFFFFF',
  },
  foodLeftLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13.5,
    color: '#767980',
  },
  foodHeroValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 40,
    lineHeight: 46,
    letterSpacing: -1,
    color: '#111111',
  },
  foodGoalSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: '#6E7178',
  },
  foodGoalPct: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#111111',
  },
  foodGoalTarget: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#111111',
    marginTop: 1,
  },

  // Selected Recommended Food Detail State inside Food Card
  foodSelectedDetailBody: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  foodDetailTopGroup: {
    alignItems: 'center',
    width: '100%',
  },
  foodDetailName: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 16,
    lineHeight: 20,
    color: '#111111',
    textAlign: 'center',
  },
  foodDetailDesc: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    lineHeight: 14.5,
    color: '#6E7178',
    textAlign: 'center',
    marginTop: 2,
  },
  foodDetailKcalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
  },
  foodDetailKcalValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.8,
    color: '#111111',
  },
  foodDetailServing: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#8E8E93',
  },
  macroStatsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 5,
  },
  macroCell: {
    flex: 1,
    backgroundColor: '#FFF5F0',
    borderRadius: 10,
    paddingVertical: 5,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 94, 26, 0.16)',
  },
  macroVal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12.5,
    color: '#111111',
  },
  macroLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    color: '#767980',
    marginTop: 0.5,
  },
  logFoodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  logFoodPillDone: {
    backgroundColor: '#2FD158',
  },
  logFoodPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  // Emerging 6-Card Horizontal Recommended Foods Slider + Liquid Leak Curtain
  recTrayClipWindow: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 232,
    overflow: 'hidden',
    zIndex: 32,
    alignItems: 'center',
  },
  recSubtitleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 12,
    paddingBottom: 2,
    zIndex: 3,
  },
  recWorkoutBarWrap: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 4,
  },
  workoutTrayPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  workoutTrayActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  workoutTrayActionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  workoutTrayActionPillSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4D4D8',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  workoutTrayActionSecondaryText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#111111',
  },
  recSubtitleText: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 17.5,
    lineHeight: 20,
    color: '#27272A',
    letterSpacing: 0.15,
    textAlign: 'center',
  },
  pastEmptyTrayWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 54,
    paddingHorizontal: 28,
    zIndex: 3,
  },
  pastEmptyTrayText: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 21,
    lineHeight: 26,
    color: '#52525B',
    textAlign: 'center',
    letterSpacing: 0.15,
  },
  fluidCurtainHost: {
    position: 'absolute',
    top: 0,
    height: 106,
    alignSelf: 'center',
    zIndex: 1,
  },
  fluidSvgCanvas: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  recTrayHorizontalScroll: {
    flexGrow: 0,
    width: '100%',
    zIndex: 2,
  },
  recTileWrap: {
    paddingBottom: 4,
  },
  recTilePressable: {
    alignItems: 'center',
  },
  recSquareBox: {
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 4,
    position: 'relative',
  },
  recDarkFrame: {
    backgroundColor: '#111714',
  },
  recTileDoneDot: {
    position: 'absolute',
    top: 7,
    left: 7,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  recFluidBorderOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  recSquareImage: {
    width: '100%',
    height: '100%',
  },
  recFoodName: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    lineHeight: 15.5,
    color: '#18181B',
    textAlign: 'center',
    marginTop: 7,
    paddingHorizontal: 2,
    width: '100%',
  },
  recSublabel: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    lineHeight: 13,
    color: '#71717A',
    textAlign: 'center',
    marginTop: 2,
  },

  // Water Card Rising Waves, Bubbles & Full-Width Rounded-Square Analog Watch
  waterWatchCardBase: {
    backgroundColor: '#050608',
    paddingTop: 0,
  },
  waterRisingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  waterCardStackArea: {
    flex: 1,
    position: 'relative',
  },
  watchFullOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  squareWatchRoot: {
    backgroundColor: '#050608',
    position: 'relative',
    overflow: 'hidden',
  },
  watchCenterReadoutWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  watchCenterPillBackdrop: {
    backgroundColor: '#050608',
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 20,
  },
  watchCenterDurationText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    color: '#FFFFFF',
    textAlign: 'center',
    letterSpacing: 0.25,
  },
  watchHitSurface: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
  },
  scheduleWaterBtnWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleWaterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: '#050608',
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 14,
    elevation: 6,
  },
  scheduleWaterBtnText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 19,
    lineHeight: 22,
    color: '#FFFFFF',
    letterSpacing: 0.35,
  },

  // Card 2 & 4: Atmospheric Full-Bleed Photo Cards (Water & Activity)
  photoCard: {
    flex: 1,
    backgroundColor: '#111113',
    borderRadius: 24,
    overflow: 'hidden',
  },
  photoCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    paddingHorizontal: 16,
  },
  photoCardTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 15.5,
    color: '#FFFFFF',
  },
  photoHeroValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 42,
    lineHeight: 48,
    letterSpacing: -1,
    color: '#FFFFFF',
    marginTop: 16,
  },
  photoCaptionMain: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13.5,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  photoCaptionSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 1,
    textAlign: 'center',
  },

  // Card 3: Workout (Editorial Instrument Serif layout over dark athletic photo + live 3D view)
  workoutTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingHorizontal: 18,
  },
  workoutHeroPctText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 78,
    lineHeight: 74,
    letterSpacing: -1.8,
    color: '#FFFFFF',
    maxWidth: '72%',
  },
  workoutDotsWrap: {
    paddingTop: 8,
  },
  workoutBottomEditorial: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 18,
    paddingBottom: 18,
  },
  workoutBottomTextCol: {
    flex: 1,
    minWidth: 0,
  },
  workoutFocusEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 17,
    lineHeight: 20,
    color: 'rgba(255, 255, 255, 0.82)',
    marginBottom: 2,
  },
  workoutMainHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },
  workoutBeginBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 8,
    flexShrink: 0,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  workoutBeginBtnText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 18,
    lineHeight: 20,
    color: '#050608',
    letterSpacing: 0.2,
  },
  workout3DCard: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#111714',
    borderRadius: 24,
    overflow: 'hidden',
  },
  workout3DStagePane: {
    width: '41%',
    height: '100%',
    backgroundColor: '#111714',
    borderRightWidth: 1,
    borderRightColor: 'rgba(255, 255, 255, 0.08)',
  },
  workout3DInfoPane: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    justifyContent: 'space-between',
  },
  workout3DTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  workout3DMuscleLabel: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#86EFAC',
    letterSpacing: 0.2,
  },
  workout3DCloseBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  workout3DTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 24,
    color: '#FFFFFF',
  },
  workout3DMetrics: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#86EFAC',
    marginTop: 3,
  },
  workout3DCue: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    lineHeight: 14,
    color: 'rgba(255, 255, 255, 0.7)',
    marginTop: 4,
  },
  workout3DActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  workoutDoneBtn: {
    flex: 1,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  workoutDoneBtnActive: {
    backgroundColor: '#22C55E',
  },
  workoutDoneBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },
  workoutDoneBtnTextActive: {
    color: '#052E16',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  workoutStartBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#18181B',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    flexShrink: 0,
  },

  // Skincare Concepts 01, 02, 03
  skincarePhasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    marginTop: 6,
    flexShrink: 0,
  },
  skincarePhasePillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },
  skincareDetailStepNum: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 18,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  skincareDetailBody: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 16,
  },
  skincareDetailTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 32,
    color: '#FFFFFF',
  },
  skincareDetailHow: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    lineHeight: 17,
    color: 'rgba(255, 255, 255, 0.9)',
    marginTop: 8,
  },
  skincareDetailWhy: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 14,
    lineHeight: 18,
    color: 'rgba(255, 255, 255, 0.72)',
    marginTop: 6,
  },
  skincareStepActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  skincareStepActionBtnDone: {
    backgroundColor: '#FFFFFF',
  },
  skincareStepActionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  skincareStepActionTextDone: {
    color: '#050608',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  spfDarkBase: {
    backgroundColor: '#120C06',
  },
  spfRestingLayer: {
    flex: 1,
  },
  spfScheduleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#120C06',
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(252, 211, 77, 0.35)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 14,
    elevation: 6,
  },
  spfScheduleBtnText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 19,
    lineHeight: 22,
    color: '#FFFDF9',
    letterSpacing: 0.3,
  },
  ledgerRestingCard: {
    flex: 1,
    backgroundColor: '#F5F1E8',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#DFD8C8',
    overflow: 'hidden',
  },
  ledgerRestingInner: {
    flex: 1,
  },
  ledgerHeroFraction: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 74,
    lineHeight: 72,
    letterSpacing: -1.8,
    color: '#141210',
  },
  ledgerRestingEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 17,
    lineHeight: 20,
    color: '#6B655D',
    marginBottom: 2,
  },
  ledgerRestingHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#141210',
  },
  hairFlowDarkBase: {
    backgroundColor: '#0E0B08',
  },
  hairLedgerRestingCard: {
    flex: 1,
    backgroundColor: '#EFECE6',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#DDD5C7',
    overflow: 'hidden',
  },
  hairLedgerHeroFraction: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 74,
    lineHeight: 72,
    letterSpacing: -1.8,
    color: '#1A1614',
  },
  hairLedgerEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 17,
    lineHeight: 20,
    color: '#6E655E',
    marginBottom: 2,
  },
  hairLedgerHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#1A1614',
  },
  pcosCardBase: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
  },

  // Card 4: Activity extra text
  activityBurnEyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 10,
  },
  activityBurnEyebrowText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  activityKcalValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -1,
    color: '#FFFFFF',
  },
  activitySecondaryValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.8,
    color: 'rgba(255, 255, 255, 0.96)',
    marginBottom: 8,
  },

  // Floating White Mist & 3-Button Dock
  deckBottomOverlayGroup: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 112,
    zIndex: 35,
  },
  bottomMist: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 112,
  },
  floatingDockRow: {
    position: 'absolute',
    left: 22,
    right: 22,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarPairHit: {
    width: 72,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  miniCalCardBack: {
    position: 'absolute',
    width: 40,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#F4F4F5',
    borderWidth: 1,
    borderColor: '#D4D4D8',
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  miniCalBackHeader: {
    height: 11,
    backgroundColor: '#D4D4D8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 7,
  },
  miniCalRingDark: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#71717A',
  },
  miniCalBackGrid: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    paddingHorizontal: 7,
    paddingTop: 7,
    justifyContent: 'center',
  },
  miniCalBackDot: {
    width: 6,
    height: 5,
    borderRadius: 1.5,
    backgroundColor: '#D4D4D8',
  },
  miniCalCardFront: {
    position: 'absolute',
    width: 42,
    height: 48,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#18181B',
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 7,
  },
  miniCalFrontHeader: {
    height: 14,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniCalFrontWeek: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 7.5,
    letterSpacing: 0.5,
    color: '#FFFFFF',
  },
  miniCalFrontBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniCalFrontNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 24,
    color: '#111111',
  },

  // Black Bottom AI Coach Bar
  blackAiDock: {
    backgroundColor: '#000000',
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  askInputBar: {
    height: 46,
    borderRadius: 15,
    backgroundColor: '#1B1B1E',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#27272B',
  },
  askInputField: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 14.5,
    color: '#FFFFFF',
    paddingVertical: 8,
  },
  askActionIcon: {
    paddingLeft: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsScrollRow: {
    gap: 8,
    paddingTop: 10,
    paddingBottom: 2,
  },
  promptChip: {
    backgroundColor: '#1B1B1E',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#27272B',
  },
  promptChipText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
    color: '#D4D4D8',
  },
});

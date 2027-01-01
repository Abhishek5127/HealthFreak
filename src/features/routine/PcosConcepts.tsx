import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Check, Pause, Play, RotateCcw } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import { playWatchTickSound } from '../../utils/watchTickSound';
import {
  DailyPcosState,
  PcosCyclePhaseKey,
  PcosSymptomKey,
} from '../../services/pcosCareStorage';

/* -------------------------------------------------------------------------- */
/* PCOS Concept 01: Interactive Glucose Horizon & Spike Flattener             */
/* -------------------------------------------------------------------------- */

function buildGlucoseCurvePath(width: number, height: number, spikeFactor: number): string {
  const baseY = height * 0.78;
  const peakAmp = (height * 0.54) * Math.max(0.18, spikeFactor);
  const tailDip = (height * 0.14) * Math.max(0.12, spikeFactor);

  const p0x = 0;
  const p0y = baseY;
  const peakX = width * 0.34;
  const peakY = baseY - peakAmp;
  const midX = width * 0.64;
  const midY = baseY + tailDip;
  const endX = width;
  const endY = baseY - height * 0.04;

  return (
    `M ${p0x} ${p0y} ` +
    `C ${width * 0.14} ${baseY}, ${width * 0.22} ${peakY}, ${peakX} ${peakY} ` +
    `C ${width * 0.46} ${peakY}, ${width * 0.52} ${midY}, ${midX} ${midY} ` +
    `C ${width * 0.78} ${midY}, ${width * 0.88} ${endY}, ${endX} ${endY}`
  );
}

interface PcosGlucoseCardProps {
  width: number;
  isExpanded: boolean;
  pcosState: DailyPcosState;
  onToggleHack: (field: 'glucoseFiber' | 'glucoseWalk' | 'glucoseProtein') => void;
}

export const PcosGlucoseCardBody: React.FC<PcosGlucoseCardProps> = ({
  width,
  isExpanded,
  pcosState,
  onToggleHack,
}) => {
  const reductionPct =
    (pcosState.glucoseFiber ? 28 : 0) +
    (pcosState.glucoseWalk ? 34 : 0) +
    (pcosState.glucoseProtein ? 18 : 0);

  const spikeFactor = Math.max(0.2, 1 - reductionPct / 100);
  const chartW = Math.max(200, width - 36);
  const chartH = isExpanded ? 92 : 68;
  const baselinePath = buildGlucoseCurvePath(chartW, chartH, 1.0);
  const livePath = buildGlucoseCurvePath(chartW, chartH, spikeFactor);

  const curveColor =
    reductionPct >= 55 ? '#86EFAC' : reductionPct >= 25 ? '#FDE047' : '#FB923C';
  const estPeakMgDl = Math.round(166 - reductionPct * 0.62);

  if (!isExpanded) {
    return (
      <View style={styles.glucoseRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.glucoseBigHero} numberOfLines={1}>
            {reductionPct > 0 ? `-${reductionPct}%` : 'Peak'}
          </Text>
        </View>

        <View pointerEvents="none" style={styles.glucoseRestingWaveWrap}>
          <Svg width={chartW} height={chartH}>
            <Path
              d={baselinePath}
              stroke="rgba(255,255,255,0.14)"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              fill="none"
            />
            <Path
              d={livePath}
              stroke={curveColor}
              strokeWidth={2.8}
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.glucoseEyebrow}>Insulin Sensitivity · {estPeakMgDl} mg/dL</Text>
          <Text style={styles.cardTitleSerif}>Glucose Wave</Text>
        </View>
      </View>
    );
  }

  const hacks: {
    field: 'glucoseFiber' | 'glucoseWalk' | 'glucoseProtein';
    title: string;
    effect: string;
  }[] = [
    { field: 'glucoseFiber', title: 'Veggies First', effect: '-28% spike' },
    { field: 'glucoseWalk', title: '10m Post Walk', effect: '-34% AUC' },
    { field: 'glucoseProtein', title: 'Protein Pair', effect: '-18% dip' },
  ];

  return (
    <View style={[styles.glucoseRoot, styles.glucoseExpandedRoot]}>
      <View style={styles.glucoseExpandedHeader}>
        <View>
          <Text style={styles.glucoseExpandedHero}>
            {reductionPct > 0 ? `-${reductionPct}% Spike` : `${estPeakMgDl} mg/dL`}
          </Text>
          <Text style={styles.glucoseEyebrow}>
            {reductionPct >= 55
              ? 'Smooth insulin curve · Low androgen flare'
              : 'Tap meal buffers below to flatten spike'}
          </Text>
        </View>
      </View>

      <View style={styles.glucoseChartBox}>
        <Svg width={chartW} height={chartH}>
          <Line
            x1={0}
            y1={chartH * 0.78}
            x2={chartW}
            y2={chartH * 0.78}
            stroke="rgba(255,255,255,0.1)"
            strokeWidth={1}
          />
          <Path
            d={baselinePath}
            stroke="rgba(255,255,255,0.18)"
            strokeWidth={1.6}
            strokeDasharray="4 4"
            fill="none"
          />
          <Path
            d={livePath}
            stroke={curveColor}
            strokeWidth={3.2}
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      </View>

      <View style={styles.hacksColumn}>
        {hacks.map((item) => {
          const active = pcosState[item.field];
          return (
            <Pressable
              key={item.field}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onToggleHack(item.field);
              }}
              style={({ pressed }) => [
                styles.hackStrip,
                active && styles.hackStripActive,
                pressed && { transform: [{ scale: 0.985 }] },
              ]}
            >
              <Text style={[styles.hackTitle, active && styles.hackTitleActive]}>
                {item.title}
              </Text>
              <View style={styles.hackRightRow}>
                <Text
                  style={[
                    styles.hackEffectText,
                    active && { color: '#0F0B12' },
                  ]}
                >
                  {item.effect}
                </Text>
                <View style={[styles.hackDot, active && styles.hackDotActive]}>
                  {active ? <Check size={11} color="#86EFAC" strokeWidth={3} /> : null}
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* PCOS Concept 02: Orbital Irregular-Cycle & Seed-Cycling Compass            */
/* -------------------------------------------------------------------------- */

const PHASE_DETAILS: Record<
  PcosCyclePhaseKey,
  {
    label: string;
    hormoneNote: string;
    seeds: string;
    training: string;
    accent: string;
  }
> = {
  menstrual: {
    label: 'Menstrual',
    hormoneNote: 'Restorative Shedding',
    seeds: '1 tbsp Flax + 1 tbsp Pumpkin',
    training: 'Warm yoga, slow zone-2 walk · protect ferritin',
    accent: '#FCA5A5',
  },
  follicular: {
    label: 'Follicular',
    hormoneNote: 'Estrogen Rising',
    seeds: '1 tbsp Flax + 1 tbsp Pumpkin',
    training: 'Best week for progressive strength & PRs',
    accent: '#FDE68A',
  },
  ovulatory: {
    label: 'Ovulatory',
    hormoneNote: 'LH Peak & Energy',
    seeds: 'Flax & Pumpkin → switch at fade',
    training: 'High insulin uptake · compound lifts thrive',
    accent: '#FDBA74',
  },
  luteal: {
    label: 'Luteal',
    hormoneNote: 'Progesterone & Craving Shield',
    seeds: '1 tbsp Sesame + 1 tbsp Sunflower',
    training: 'Ease HIIT to avoid cortisol steal · Pilates & lift slow',
    accent: '#FBCFE8',
  },
};

interface PcosCycleCompassProps {
  cycleDay: number;
  currentPhase: PcosCyclePhaseKey;
  isExpanded: boolean;
  seedsDone: boolean;
  onToggleSeeds: () => void;
  onResetPeriodDay1: () => void;
}

export const PcosCycleCompassBody: React.FC<PcosCycleCompassProps> = ({
  cycleDay,
  currentPhase,
  isExpanded,
  seedsDone,
  onToggleSeeds,
  onResetPeriodDay1,
}) => {
  const [inspectPhase, setInspectPhase] = useState<PcosCyclePhaseKey>(currentPhase);
  const shownPhase = isExpanded ? inspectPhase : currentPhase;
  const info = PHASE_DETAILS[shownPhase];

  if (!isExpanded) {
    return (
      <View style={styles.compassRoot}>
        <View style={styles.compassOrbitArt} pointerEvents="none">
          <Svg width={132} height={132}>
            <Circle
              cx={82}
              cy={50}
              r={44}
              stroke="rgba(252, 165, 165, 0.16)"
              strokeWidth={1.2}
              strokeDasharray="3 4"
              fill="none"
            />
            <Circle cx={82} cy={50} r={22} stroke="rgba(253, 230, 138, 0.18)" strokeWidth={1} fill="none" />
            <Circle cx={108} cy={16} r={5} fill={info.accent} />
          </Svg>
        </View>

        <View style={styles.topHeaderRow}>
          <Text style={styles.compassBigDay} numberOfLines={1} adjustsFontSizeToFit>
            Day {cycleDay}
          </Text>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.compassEyebrow}>
            {info.label} · {info.hormoneNote}
          </Text>
          <Text style={styles.cardTitleSerif}>Cycle Compass</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.compassRoot, styles.compassExpandedRoot]}>
      <View style={styles.compassExpandedTop}>
        <View>
          <Text style={styles.compassSmallHero}>Day {cycleDay}</Text>
          <Text style={[styles.compassPhaseTag, { color: info.accent }]}>
            {info.label} · {info.hormoneNote}
          </Text>
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onResetPeriodDay1();
          }}
          style={({ pressed }) => [
            styles.resetCycleBtn,
            pressed && { opacity: 0.78 },
          ]}
        >
          <RotateCcw size={10} color="#FDE68A" strokeWidth={2.5} />
          <Text style={styles.resetCycleText}>Day 1 Today</Text>
        </Pressable>
      </View>

      <View style={styles.phaseTabsRow}>
        {(['menstrual', 'follicular', 'ovulatory', 'luteal'] as PcosCyclePhaseKey[]).map((key) => {
          const active = inspectPhase === key;
          return (
            <Pressable
              key={key}
              onPress={(e) => {
                e.stopPropagation?.();
                setInspectPhase(key);
              }}
              style={[styles.phaseChip, active && styles.phaseChipActive]}
            >
              <Text style={[styles.phaseChipText, active && styles.phaseChipTextActive]}>
                {PHASE_DETAILS[key].label.slice(0, 4)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.compassPrescriptionBox}>
        <Text style={styles.compassPrescEyebrow}>Training Guidance</Text>
        <Text style={styles.compassPrescText} numberOfLines={2}>
          {info.training}
        </Text>
      </View>

      <Pressable
        onPress={(e) => {
          e.stopPropagation?.();
          playWatchTickSound();
          onToggleSeeds();
        }}
        style={({ pressed }) => [
          styles.seedRowBtn,
          seedsDone && styles.seedRowBtnDone,
          pressed && { transform: [{ scale: 0.985 }] },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.seedEyebrow, seedsDone && { color: '#261015' }]}>
            Seed Cycling Today
          </Text>
          <Text style={[styles.seedValue, seedsDone && { color: '#261015' }]} numberOfLines={1}>
            {info.seeds}
          </Text>
        </View>
        <View style={[styles.hackDot, seedsDone && { backgroundColor: '#261015' }]}>
          {seedsDone ? <Check size={11} color="#FDE68A" strokeWidth={3} /> : null}
        </View>
      </Pressable>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* PCOS Concept 03: Kinetic Coherent Breath Orb & Adrenal Cortisol Brake      */
/* -------------------------------------------------------------------------- */

const SYMPTOM_META: { key: PcosSymptomKey; label: string; fix: string }[] = [
  { key: 'cravings', label: 'Cravings', fix: 'Drink warm cinnamon or spearmint + protein bite.' },
  { key: 'bloating', label: 'Bloating', fix: 'Ginger fennel tea + 5m gentle twist decompression.' },
  { key: 'chin_flare', label: 'Chin', fix: 'High adrenal pulse · take 2nd spearmint & avoid dairy sugar.' },
  { key: 'fatigue', label: 'Dip', fix: '10m sunlight + electrolytes instead of afternoon espresso.' },
];

interface PcosCortisolBrakeProps {
  isExpanded: boolean;
  pcosState: DailyPcosState;
  onToggleSymptom: (s: PcosSymptomKey) => void;
  onCompleteBreathCycle: () => void;
}

export const PcosCortisolBrakeBody: React.FC<PcosCortisolBrakeProps> = ({
  isExpanded,
  pcosState,
  onToggleSymptom,
  onCompleteBreathCycle,
}) => {
  const [isBreathing, setIsBreathing] = useState<boolean>(false);
  const [tickSec, setTickSec] = useState<number>(0);
  const breathScaleSv = useSharedValue<number>(0);

  useEffect(() => {
    if (!isExpanded || !isBreathing) {
      cancelAnimation(breathScaleSv);
      breathScaleSv.value = withTiming(0, { duration: 400 });
      return;
    }

    breathScaleSv.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 4000, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 6000, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );

    const timer = setInterval(() => {
      setTickSec((prev) => {
        const next = prev + 1;
        if (next % 10 === 0) {
          playWatchTickSound();
          onCompleteBreathCycle();
        }
        return next;
      });
    }, 1000);

    return () => {
      clearInterval(timer);
      cancelAnimation(breathScaleSv);
    };
  }, [breathScaleSv, isBreathing, isExpanded, onCompleteBreathCycle]);

  const orbStyle = useAnimatedStyle(() => {
    const scale = 0.72 + breathScaleSv.value * 0.42;
    const opacity = 0.42 + breathScaleSv.value * 0.48;
    return {
      transform: [{ scale }],
      opacity,
    };
  }, []);

  const cyclePos = tickSec % 10;
  const breathHint = !isBreathing
    ? 'Tap orb · 4s inhale / 6s exhale'
    : cyclePos < 4
    ? `Inhale · ${4 - cyclePos}s`
    : `Long Exhale · ${10 - cyclePos}s`;

  const lastSymptomKey =
    pcosState.activeSymptoms[pcosState.activeSymptoms.length - 1] || null;
  const reliefLine =
    SYMPTOM_META.find((m) => m.key === lastSymptomKey)?.fix ||
    'Long exhale lowers adrenal DHEA-S & evening cravings.';

  if (!isExpanded) {
    return (
      <View style={styles.cortisolRoot}>
        <View style={styles.cortisolRippleDecor} pointerEvents="none">
          <Svg width={130} height={130}>
            <Circle cx={95} cy={35} r={54} stroke="rgba(167, 243, 208, 0.14)" strokeWidth={1.2} fill="none" />
            <Circle cx={95} cy={35} r={34} stroke="rgba(167, 243, 208, 0.22)" strokeWidth={1.2} fill="none" />
          </Svg>
        </View>

        <View style={styles.topHeaderRow}>
          <Text style={styles.glucoseBigHero} numberOfLines={1}>
            {pcosState.cortisolBreathSessions > 0
              ? `${pcosState.cortisolBreathSessions}x`
              : 'Calm'}
          </Text>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.cortisolEyebrow}>Adrenal &amp; Vagal Brake</Text>
          <Text style={styles.cardTitleSerif}>Cortisol Reset</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.cortisolRoot, styles.cortisolExpandedRoot]}>
      <View style={styles.cortisolHeaderBar}>
        <Text style={styles.cortisolEyebrow}>Nervous System Downshift</Text>
        <Text style={styles.cortisolCountText}>
          {pcosState.cortisolBreathSessions} cycles today
        </Text>
      </View>

      <Pressable
        onPress={(e) => {
          e.stopPropagation?.();
          playWatchTickSound();
          if (isBreathing) {
            setIsBreathing(false);
          } else {
            setTickSec(0);
            setIsBreathing(true);
          }
        }}
        style={styles.breathOrbCenter}
      >
        <Animated.View style={[styles.breathHaloOuter, orbStyle]} />
        <View style={styles.breathCoreBtn}>
          {isBreathing ? (
            <Pause size={18} color="#062219" fill="#062219" />
          ) : (
            <Play size={18} color="#062219" fill="#062219" />
          )}
        </View>
        <Text style={styles.breathCueText}>{breathHint}</Text>
      </Pressable>

      <View style={styles.symptomsSection}>
        <View style={styles.symptomsRow}>
          {SYMPTOM_META.map((item) => {
            const on = pcosState.activeSymptoms.includes(item.key);
            return (
              <Pressable
                key={item.key}
                onPress={(e) => {
                  e.stopPropagation?.();
                  onToggleSymptom(item.key);
                }}
                style={[styles.symptomPill, on && styles.symptomPillActive]}
              >
                <Text
                  style={[styles.symptomPillText, on && styles.symptomPillTextActive]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.reliefCaption} numberOfLines={2}>
          {reliefLine}
        </Text>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* PCOS Concept 04: 2x2 Architectural Apothecary Endocrine Matrix             */
/* -------------------------------------------------------------------------- */

interface PcosMatrixProps {
  isExpanded: boolean;
  currentPhase: PcosCyclePhaseKey;
  pcosState: DailyPcosState;
  onToggleInositol: () => void;
  onCycleSpearmint: () => void;
  onToggleSeeds: () => void;
  onToggleMagnesium: () => void;
}

export const PcosEndocrineMatrixBody: React.FC<PcosMatrixProps> = ({
  isExpanded,
  currentPhase,
  pcosState,
  onToggleInositol,
  onCycleSpearmint,
  onToggleSeeds,
  onToggleMagnesium,
}) => {
  const doneCount =
    (pcosState.inositolDone ? 1 : 0) +
    (pcosState.spearmintCups >= 2 ? 1 : 0) +
    (pcosState.seedsDone ? 1 : 0) +
    (pcosState.magnesiumDone ? 1 : 0);

  const phaseSeedsShort =
    currentPhase === 'luteal' ? 'Sesame · Sunflower' : 'Flax · Pumpkin';

  if (!isExpanded) {
    return (
      <View style={styles.matrixRestingRoot}>
        <View style={styles.matrixCrosshairV} pointerEvents="none" />
        <View style={styles.matrixCrosshairH} pointerEvents="none" />

        <View style={styles.topHeaderRow}>
          <Text style={styles.matrixHeroNum} numberOfLines={1}>
            {doneCount}/4
          </Text>
          <Text style={styles.matrixSpecTag}>40:1 · Mg</Text>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.matrixEyebrow}>Anti-Androgen Protocol</Text>
          <Text style={styles.matrixHeading}>Hormone Stack</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.matrixExpandedRoot}>
      <View style={styles.matrixExpandedHeader}>
        <Text style={styles.matrixSmallTitle}>Endocrine Matrix</Text>
        <Text style={styles.matrixSmallCount}>{doneCount}/4 locked</Text>
      </View>

      <View style={styles.matrixGridContainer}>
        <View style={styles.matrixRow}>
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              playWatchTickSound();
              onToggleInositol();
            }}
            style={[
              styles.matrixQuad,
              styles.matrixQuadTL,
              pcosState.inositolDone && styles.matrixQuadDark,
            ]}
          >
            <Text style={[styles.quadEyebrow, pcosState.inositolDone && styles.quadTextLightDim]}>
              40:1 Insulin
            </Text>
            <Text style={[styles.quadTitle, pcosState.inositolDone && styles.quadTextLight]}>
              Myo-Inositol
            </Text>
            <Text style={[styles.quadState, pcosState.inositolDone && styles.quadTextLightAccent]}>
              {pcosState.inositolDone ? 'Taken AM' : '2000 mg'}
            </Text>
          </Pressable>

          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              playWatchTickSound();
              onCycleSpearmint();
            }}
            style={[
              styles.matrixQuad,
              styles.matrixQuadTR,
              pcosState.spearmintCups === 2 && styles.matrixQuadDark,
            ]}
          >
            <Text
              style={[
                styles.quadEyebrow,
                pcosState.spearmintCups === 2 && styles.quadTextLightDim,
              ]}
            >
              Anti-Androgen
            </Text>
            <Text
              style={[
                styles.quadTitle,
                pcosState.spearmintCups === 2 && styles.quadTextLight,
              ]}
            >
              Spearmint Tea
            </Text>
            <Text
              style={[
                styles.quadState,
                pcosState.spearmintCups === 2 && styles.quadTextLightAccent,
              ]}
            >
              {pcosState.spearmintCups}/2 cups
            </Text>
          </Pressable>
        </View>

        <View style={styles.matrixRow}>
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              playWatchTickSound();
              onToggleSeeds();
            }}
            style={[
              styles.matrixQuad,
              styles.matrixQuadBL,
              pcosState.seedsDone && styles.matrixQuadDark,
            ]}
          >
            <Text style={[styles.quadEyebrow, pcosState.seedsDone && styles.quadTextLightDim]}>
              Phase Sync
            </Text>
            <Text style={[styles.quadTitle, pcosState.seedsDone && styles.quadTextLight]}>
              Seed Cycling
            </Text>
            <Text
              style={[styles.quadState, pcosState.seedsDone && styles.quadTextLightAccent]}
              numberOfLines={1}
            >
              {phaseSeedsShort}
            </Text>
          </Pressable>

          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              playWatchTickSound();
              onToggleMagnesium();
            }}
            style={[
              styles.matrixQuad,
              pcosState.magnesiumDone && styles.matrixQuadDark,
            ]}
          >
            <Text style={[styles.quadEyebrow, pcosState.magnesiumDone && styles.quadTextLightDim]}>
              Sleep &amp; HPA
            </Text>
            <Text style={[styles.quadTitle, pcosState.magnesiumDone && styles.quadTextLight]}>
              Mg Glycinate
            </Text>
            <Text style={[styles.quadState, pcosState.magnesiumDone && styles.quadTextLightAccent]}>
              {pcosState.magnesiumDone ? 'Logged PM' : '250 mg PM'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  topHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingRight: 44,
  },
  bottomCaptionBlock: {
    justifyContent: 'flex-end',
  },
  cardTitleSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },

  // Concept 01: Glucose Wave
  glucoseRoot: {
    flex: 1,
    backgroundColor: '#120C14',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  glucoseExpandedRoot: {
    paddingBottom: 14,
  },
  glucoseBigHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 74,
    lineHeight: 72,
    letterSpacing: -1.8,
    color: '#FFFFFF',
  },
  glucoseRestingWaveWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  glucoseEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    lineHeight: 19,
    color: '#D6C2DF',
    marginBottom: 2,
  },
  glucoseExpandedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  glucoseExpandedHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    color: '#FFFFFF',
  },
  glucoseChartBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  hacksColumn: {
    gap: 6,
  },
  hackStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  hackStripActive: {
    backgroundColor: '#E2D4EA',
  },
  hackTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 19,
    color: '#FFFFFF',
  },
  hackTitleActive: {
    color: '#120C14',
  },
  hackRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hackEffectText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: 'rgba(255,255,255,0.68)',
  },
  hackDot: {
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: 1.4,
    borderColor: 'rgba(255,255,255,0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hackDotActive: {
    backgroundColor: '#120C14',
    borderColor: '#120C14',
  },

  // Concept 02: Cycle Compass
  compassRoot: {
    flex: 1,
    backgroundColor: '#241014',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  compassExpandedRoot: {
    paddingBottom: 14,
  },
  compassOrbitArt: {
    position: 'absolute',
    top: 6,
    right: 6,
  },
  compassBigDay: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 72,
    lineHeight: 70,
    letterSpacing: -1.8,
    color: '#FFF8F5',
    maxWidth: '75%',
  },
  compassEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16.5,
    lineHeight: 19,
    color: '#F5C4C4',
    marginBottom: 2,
  },
  compassExpandedTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  compassSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 35,
    color: '#FFF8F5',
  },
  compassPhaseTag: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 14,
  },
  resetCycleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexShrink: 0,
  },
  resetCycleText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: '#FDE68A',
  },
  phaseTabsRow: {
    flexDirection: 'row',
    gap: 5,
  },
  phaseChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
  },
  phaseChipActive: {
    backgroundColor: '#FFF8F5',
  },
  phaseChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: 'rgba(255,248,245,0.72)',
  },
  phaseChipTextActive: {
    color: '#241014',
  },
  compassPrescriptionBox: {
    backgroundColor: 'rgba(0,0,0,0.22)',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  compassPrescEyebrow: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: '#FCA5A5',
    marginBottom: 2,
  },
  compassPrescText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 15,
    color: 'rgba(255,248,245,0.9)',
  },
  seedRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    gap: 8,
  },
  seedRowBtnDone: {
    backgroundColor: '#FDE68A',
  },
  seedEyebrow: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: 'rgba(255,248,245,0.7)',
  },
  seedValue: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 17,
    color: '#FFF8F5',
  },

  // Concept 03: Cortisol Calm Breath
  cortisolRoot: {
    flex: 1,
    backgroundColor: '#0B1712',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  cortisolExpandedRoot: {
    paddingBottom: 13,
  },
  cortisolRippleDecor: {
    position: 'absolute',
    top: 4,
    right: 4,
  },
  cortisolEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: '#9ED8BD',
    marginBottom: 2,
  },
  cortisolHeaderBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cortisolCountText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#6EE7B7',
  },
  breathOrbCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  breathHaloOuter: {
    position: 'absolute',
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: '#6EE7B7',
  },
  breathCoreBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  breathCueText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 18,
    color: '#ECFDF5',
    marginTop: 16,
  },
  symptomsSection: {
    gap: 6,
  },
  symptomsRow: {
    flexDirection: 'row',
    gap: 5,
  },
  symptomPill: {
    flex: 1,
    minHeight: 28,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  symptomPillActive: {
    backgroundColor: '#A7F3D0',
  },
  symptomPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: 'rgba(236,253,245,0.8)',
  },
  symptomPillTextActive: {
    color: '#062219',
  },
  reliefCaption: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    lineHeight: 14,
    color: 'rgba(236,253,245,0.72)',
    textAlign: 'center',
  },

  // Concept 04: 2x2 Architectural Endocrine Matrix
  matrixRestingRoot: {
    flex: 1,
    backgroundColor: '#EFE9DF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#D6CCBE',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  matrixCrosshairV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
    width: 1,
    backgroundColor: 'rgba(26, 23, 21, 0.08)',
  },
  matrixCrosshairH: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    height: 1,
    backgroundColor: 'rgba(26, 23, 21, 0.08)',
  },
  matrixHeroNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 74,
    lineHeight: 72,
    letterSpacing: -1.8,
    color: '#1A1715',
  },
  matrixSpecTag: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 15,
    color: '#6E645C',
    paddingTop: 6,
  },
  matrixEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16.5,
    color: '#6E645C',
    marginBottom: 2,
  },
  matrixHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#1A1715',
  },
  matrixExpandedRoot: {
    flex: 1,
    backgroundColor: '#EFE9DF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#D6CCBE',
    overflow: 'hidden',
  },
  matrixExpandedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(26, 23, 21, 0.14)',
  },
  matrixSmallTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    color: '#1A1715',
  },
  matrixSmallCount: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#6E645C',
  },
  matrixGridContainer: {
    flex: 1,
  },
  matrixRow: {
    flex: 1,
    flexDirection: 'row',
  },
  matrixQuad: {
    flex: 1,
    paddingHorizontal: 11,
    paddingVertical: 10,
    justifyContent: 'space-between',
  },
  matrixQuadTL: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(26, 23, 21, 0.14)',
  },
  matrixQuadTR: {
    borderBottomWidth: 1,
    borderColor: 'rgba(26, 23, 21, 0.14)',
  },
  matrixQuadBL: {
    borderRightWidth: 1,
    borderColor: 'rgba(26, 23, 21, 0.14)',
  },
  matrixQuadDark: {
    backgroundColor: '#1A1715',
  },
  quadEyebrow: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    color: '#7A7068',
  },
  quadTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 21,
    lineHeight: 22,
    color: '#1A1715',
  },
  quadState: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#44403C',
  },
  quadTextLight: {
    color: '#FAF7F2',
  },
  quadTextLightDim: {
    color: 'rgba(250, 247, 242, 0.6)',
  },
  quadTextLightAccent: {
    color: '#FDE68A',
  },
});

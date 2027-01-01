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
import Svg, {
  Circle as SvgCircle,
  Defs,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
} from 'react-native-svg';
import { Check, Coffee, Flame, Pause, Play, RotateCcw, Sun, Zap } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import { playWatchTickSound } from '../../utils/watchTickSound';
import {
  CAFFEINE_HALF_LIFE_HOURS,
  DAILY_CAFFEINE_MAX_MG,
  DailyMetabolicState,
  MetabolicEnergyLevel,
  WEEKLY_ZONE2_GOAL_MINUTES,
  WeeklyMetabolicZone2State,
  computeCaffeineCutoffLabel,
  computeCaffeineRemainingAtTime,
  computeTargetBedtimeDate,
  sumWeeklyMinutes,
  sumWeeklyVo2Bursts,
} from '../../services/metabolicCareStorage';

/* -------------------------------------------------------------------------- */
/* Metabolic Card 01: Mito Engine — Zone-2 Fat Oxidation & VO2 Conditioning   */
/* -------------------------------------------------------------------------- */

function buildFuelCrossoverPath(width: number, height: number, fatRatio: number): string {
  const startY = height * 0.78;
  const peakY = height * (0.64 - Math.min(0.46, fatRatio * 0.46));
  const midX = width * 0.56;
  return (
    `M 0 ${startY} ` +
    `C ${width * 0.24} ${startY}, ${width * 0.34} ${peakY + 4}, ${midX} ${peakY} ` +
    `S ${width * 0.86} ${peakY + 2}, ${width} ${peakY}`
  );
}

interface MetabolicMitoEngineProps {
  width: number;
  isExpanded: boolean;
  metabolicState: DailyMetabolicState;
  weeklyZone2: WeeklyMetabolicZone2State;
  onAddZone2Minutes: (mins: number) => void;
  onAddVo2Burst: () => void;
  onResetTodayZone2: () => void;
  onTogglePrimer: (field: 'fastedAmMove' | 'nasalPaceLocked' | 'postDinnerStroll') => void;
}

export const MetabolicMitoEngineBody: React.FC<MetabolicMitoEngineProps> = ({
  width,
  isExpanded,
  metabolicState,
  weeklyZone2,
  onAddZone2Minutes,
  onAddVo2Burst,
  onResetTodayZone2,
  onTogglePrimer,
}) => {
  const weeklyMin = sumWeeklyMinutes(weeklyZone2);
  const weeklyVo2 = sumWeeklyVo2Bursts(weeklyZone2);
  const zone2Pct = Math.min(
    100,
    Math.round((weeklyMin / WEEKLY_ZONE2_GOAL_MINUTES) * 100)
  );
  const primerBonus =
    (metabolicState.fastedAmMove ? 0.08 : 0) +
    (metabolicState.nasalPaceLocked ? 0.08 : 0) +
    (metabolicState.postDinnerStroll ? 0.06 : 0);
  const fatRatio = Math.min(1, weeklyMin / WEEKLY_ZONE2_GOAL_MINUTES + primerBonus);

  const chartW = Math.max(196, width - 38);
  const chartH = isExpanded ? 54 : 56;
  const fuelPath = buildFuelCrossoverPath(chartW, chartH, fatRatio);
  const endpointY =
    chartH * (0.64 - Math.min(0.46, fatRatio * 0.46));

  if (!isExpanded) {
    return (
      <View style={styles.mitoRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.mitoBigHero} numberOfLines={1} adjustsFontSizeToFit>
            {weeklyMin}m
          </Text>
          <View style={styles.mitoPillBadge}>
            <Text style={styles.mitoPillBadgeText}>
              {weeklyVo2} VO2 · {zone2Pct}%
            </Text>
          </View>
        </View>

        <View pointerEvents="none" style={styles.svgCenterWrap}>
          <Svg width={chartW} height={chartH}>
            <Defs>
              <SvgLinearGradient id="mitoFuelGrad" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#FBBF24" />
                <Stop offset="100%" stopColor="#4ADE80" />
              </SvgLinearGradient>
            </Defs>
            <Line
              x1={0}
              y1={chartH * 0.78}
              x2={chartW}
              y2={chartH * 0.78}
              stroke="rgba(255,255,255,0.1)"
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            <Path
              d={fuelPath}
              stroke="url(#mitoFuelGrad)"
              strokeWidth={3}
              strokeLinecap="round"
              fill="none"
            />
            <SvgCircle cx={chartW - 4} cy={endpointY} r={4.5} fill="#4ADE80" />
          </Svg>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.mitoEyebrow}>
            Fat Oxidation · {weeklyMin}/{WEEKLY_ZONE2_GOAL_MINUTES}m weekly Zone-2
          </Text>
          <Text style={styles.cardTitleSerif}>Mito Engine</Text>
        </View>
      </View>
    );
  }

  const primers: {
    field: 'fastedAmMove' | 'nasalPaceLocked' | 'postDinnerStroll';
    label: string;
    note: string;
  }[] = [
    { field: 'fastedAmMove', label: 'Fasted AM Move', note: 'AMPK prime' },
    { field: 'nasalPaceLocked', label: 'Nasal Zone-2 Pace', note: 'Lactate < 2mmol' },
    { field: 'postDinnerStroll', label: 'Post-Meal Stroll', note: 'GLUT4 uptake' },
  ];

  return (
    <View style={[styles.mitoRoot, styles.mitoExpandedRoot]}>
      <View style={styles.expandedHeaderRow}>
        <View>
          <Text style={styles.mitoSmallHero}>
            {weeklyMin} / {WEEKLY_ZONE2_GOAL_MINUTES} min
          </Text>
          <Text style={styles.mitoSubNote}>
            Today +{metabolicState.zone2MinutesToday}m · {weeklyVo2} VO2 burst
            {weeklyVo2 === 1 ? '' : 's'} this wk
          </Text>
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onResetTodayZone2();
          }}
          style={styles.mitoIconResetBtn}
          hitSlop={8}
        >
          <RotateCcw size={12} color="#FDE68A" strokeWidth={2.4} />
        </Pressable>
      </View>

      <View style={styles.mitoQuickAddRow}>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onAddZone2Minutes(15);
          }}
          style={({ pressed }) => [styles.mitoAddBtn, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.mitoAddBtnText} numberOfLines={1}>
            +15m Walk
          </Text>
        </Pressable>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onAddZone2Minutes(25);
          }}
          style={({ pressed }) => [styles.mitoAddBtn, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.mitoAddBtnText} numberOfLines={1}>
            +25m Z2
          </Text>
        </Pressable>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onAddVo2Burst();
          }}
          style={({ pressed }) => [styles.mitoVo2Btn, pressed && { opacity: 0.85 }]}
        >
          <Flame size={11} color="#FBBF24" strokeWidth={2.4} />
          <Text style={styles.mitoVo2BtnText} numberOfLines={1}>
            +VO2
          </Text>
        </Pressable>
      </View>

      <View pointerEvents="none" style={styles.mitoCompactCurveBox}>
        <Svg width={chartW} height={42}>
          <Path
            d={buildFuelCrossoverPath(chartW, 42, fatRatio)}
            stroke="#4ADE80"
            strokeWidth={2.6}
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
        <View style={styles.mitoProgressTrack}>
          <View style={[styles.mitoProgressFill, { width: `${zone2Pct}%` }]} />
        </View>
      </View>

      <View style={styles.mitoPrimerCol}>
        {primers.map((p) => {
          const active = metabolicState[p.field];
          return (
            <Pressable
              key={p.field}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onTogglePrimer(p.field);
              }}
              style={[styles.mitoPrimerRow, active && styles.mitoPrimerRowOn]}
            >
              <Text style={[styles.mitoPrimerLabel, active && { color: '#120F0A' }]}>
                {p.label}
              </Text>
              <View style={styles.mitoPrimerRight}>
                <Text
                  style={[
                    styles.mitoPrimerNote,
                    active && { color: 'rgba(18,15,10,0.72)' },
                  ]}
                >
                  {p.note}
                </Text>
                <View style={[styles.mitoCheck, active && styles.mitoCheckOn]}>
                  {active ? <Check size={10} color="#4ADE80" strokeWidth={3} /> : null}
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
/* Metabolic Card 02: Caffeine Clock — Adenosine Clearance & 90m AM Delay     */
/* -------------------------------------------------------------------------- */

function buildCaffeineDecayPath(
  width: number,
  height: number,
  peakMg: number,
  bedtimeRemainMg: number
): string {
  const startY = peakMg > 0 ? height * Math.max(0.14, 0.8 - (peakMg / 350) * 0.62) : height * 0.84;
  const endY =
    bedtimeRemainMg > 0
      ? height * Math.max(0.22, 0.86 - (bedtimeRemainMg / 220) * 0.56)
      : height * 0.86;
  const midY = (startY + endY) * 0.5 + (endY - startY) * 0.12;
  return (
    `M 0 ${startY} ` +
    `Q ${width * 0.38} ${midY}, ${width} ${endY}`
  );
}

interface MetabolicCaffeineClockProps {
  width: number;
  routineDateKey: string;
  bedtimeHour: number;
  bedtimeMinute: number;
  isExpanded: boolean;
  metabolicState: DailyMetabolicState;
  onLogCaffeine: (label: string, mg: number) => void;
  onUndoLastCaffeine: () => void;
  onToggleDelay90m: () => void;
}

export const MetabolicCaffeineClockBody: React.FC<MetabolicCaffeineClockProps> = ({
  width,
  routineDateKey,
  bedtimeHour,
  bedtimeMinute,
  isExpanded,
  metabolicState,
  onLogCaffeine,
  onUndoLastCaffeine,
  onToggleDelay90m,
}) => {
  const totalMg = metabolicState.caffeineEntries.reduce((s, e) => s + e.mg, 0);
  const cutoffLabel = computeCaffeineCutoffLabel(bedtimeHour, bedtimeMinute);
  const bedMs = computeTargetBedtimeDate(
    routineDateKey,
    bedtimeHour,
    bedtimeMinute
  ).getTime();
  const bedtimeRemainMg = computeCaffeineRemainingAtTime(
    metabolicState.caffeineEntries,
    bedMs
  );

  const isCleanSleepSafe = bedtimeRemainMg <= 35;
  const isModerateRemain = bedtimeRemainMg > 35 && bedtimeRemainMg <= 75;
  const curveColor = isCleanSleepSafe
    ? '#15803D'
    : isModerateRemain
    ? '#B45309'
    : '#B91C1C';

  const chartW = Math.max(196, width - 38);
  const chartH = isExpanded ? 48 : 54;
  const sleepLineY = chartH * 0.72;
  const decayPath = buildCaffeineDecayPath(chartW, chartH, totalMg, bedtimeRemainMg);

  if (!isExpanded) {
    return (
      <View style={styles.caffeineRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.caffeineHeroVal} numberOfLines={1} adjustsFontSizeToFit>
            {totalMg > 0 ? `${totalMg}mg` : cutoffLabel}
          </Text>
          <View style={styles.caffeineAmChip}>
            <Coffee size={11} color="#181410" strokeWidth={2.4} />
            <Text style={styles.caffeineAmChipText}>
              {metabolicState.delayedAm90m ? '90m AM ✓' : 'Cutoff'}
            </Text>
          </View>
        </View>

        <View pointerEvents="none" style={styles.svgCenterWrap}>
          <Svg width={chartW} height={chartH}>
            <Line
              x1={0}
              y1={sleepLineY}
              x2={chartW}
              y2={sleepLineY}
              stroke="rgba(24,20,16,0.16)"
              strokeWidth={1.2}
              strokeDasharray="4 4"
            />
            <Path
              d={decayPath}
              stroke={curveColor}
              strokeWidth={2.8}
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.caffeineEyebrow}>
            {totalMg > 0
              ? `~${bedtimeRemainMg}mg active at bed · ${isCleanSleepSafe ? 'Deep sleep clear' : 'Late spike risk'}`
              : `Last cup before ${cutoffLabel} · ${CAFFEINE_HALF_LIFE_HOURS}h half-life`}
          </Text>
          <Text style={styles.caffeineHeading}>Caffeine Clock</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.caffeineRoot, styles.caffeineExpandedRoot]}>
      <View style={styles.expandedHeaderRow}>
        <View>
          <Text style={styles.caffeineSmallHero}>
            {totalMg} / {DAILY_CAFFEINE_MAX_MG} mg
          </Text>
          <Text style={[styles.caffeineStatusLine, { color: curveColor }]}>
            {totalMg === 0
              ? `Ideal cutoff before ${cutoffLabel}`
              : `~${bedtimeRemainMg}mg left by bedtime · ${isCleanSleepSafe ? 'Clear' : 'Trim PM'}`}
          </Text>
        </View>

        {metabolicState.caffeineEntries.length > 0 ? (
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              playWatchTickSound();
              onUndoLastCaffeine();
            }}
            style={styles.caffeineUndoBtn}
            hitSlop={8}
          >
            <RotateCcw size={11} color="#181410" strokeWidth={2.4} />
            <Text style={styles.caffeineUndoText}>Undo</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.caffeineGraphBox}>
        <Svg width={chartW} height={chartH}>
          <Line
            x1={0}
            y1={sleepLineY}
            x2={chartW}
            y2={sleepLineY}
            stroke="rgba(24,20,16,0.22)"
            strokeWidth={1.2}
            strokeDasharray="4 4"
          />
          <Path
            d={decayPath}
            stroke={curveColor}
            strokeWidth={3}
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
        <View style={styles.caffeineAxisRow}>
          <Text style={styles.caffeineAxisText}>Intake now</Text>
          <Text style={styles.caffeineAxisText}>Sleep line ≤35mg</Text>
        </View>
      </View>

      <View style={styles.caffeineQuickGrid}>
        {[
          { label: 'Matcha / Chai', mg: 45 },
          { label: 'Espresso', mg: 75 },
          { label: 'Filter Brew', mg: 120 },
        ].map((drink) => (
          <Pressable
            key={drink.label}
            onPress={(e) => {
              e.stopPropagation?.();
              playWatchTickSound();
              onLogCaffeine(drink.label, drink.mg);
            }}
            style={({ pressed }) => [
              styles.caffeineDrinkTile,
              pressed && { opacity: 0.84, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={styles.caffeineDrinkLabel} numberOfLines={1}>
              {drink.label}
            </Text>
            <Text style={styles.caffeineDrinkMg}>+{drink.mg} mg</Text>
          </Pressable>
        ))}
      </View>

      <Pressable
        onPress={(e) => {
          e.stopPropagation?.();
          playWatchTickSound();
          onToggleDelay90m();
        }}
        style={[
          styles.delay90mBtn,
          metabolicState.delayedAm90m && styles.delay90mBtnOn,
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.delay90mTitle,
              metabolicState.delayedAm90m && { color: '#F2ECE1' },
            ]}
          >
            Delayed 90m After Waking
          </Text>
          <Text
            style={[
              styles.delay90mSub,
              metabolicState.delayedAm90m && { color: 'rgba(242,236,225,0.72)' },
            ]}
          >
            Lets morning cortisol clear adenosine crash
          </Text>
        </View>
        <View
          style={[
            styles.delay90mCheck,
            metabolicState.delayedAm90m && styles.delay90mCheckOn,
          ]}
        >
          {metabolicState.delayedAm90m ? (
            <Check size={11} color="#181410" strokeWidth={3} />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Metabolic Card 03: NEAT Spark — Anti-Slump Micro-Breaks & 90s Desk Reset   */
/* -------------------------------------------------------------------------- */

const NEAT_MICRO_BREAKS: { id: string; label: string; kcal: number }[] = [
  { id: 'neat_sun', label: 'AM 5m Walk', kcal: 24 },
  { id: 'neat_squat', label: '15 Air Squats', kcal: 18 },
  { id: 'neat_stairs', label: '2m Stairs', kcal: 28 },
  { id: 'neat_calves', label: '30 Calf Pumps', kcal: 14 },
  { id: 'neat_posture', label: 'Chest Open', kcal: 10 },
  { id: 'neat_evening', label: '10m Unwind', kcal: 36 },
];

interface MetabolicNeatSparkProps {
  isExpanded: boolean;
  todaySteps: number;
  stepGoal: number;
  metabolicState: DailyMetabolicState;
  onToggleNeatBreak: (breakId: string) => void;
  onCompleteDeskReset: () => void;
}

export const MetabolicNeatSparkBody: React.FC<MetabolicNeatSparkProps> = ({
  isExpanded,
  todaySteps,
  stepGoal,
  metabolicState,
  onToggleNeatBreak,
  onCompleteDeskReset,
}) => {
  const [resetSecondsLeft, setResetSecondsLeft] = useState<number>(90);
  const [isResetRunning, setIsResetRunning] = useState<boolean>(false);

  useEffect(() => {
    if (!isExpanded && isResetRunning) {
      const resetStopTimer = setTimeout(() => {
        setIsResetRunning(false);
      }, 0);
      return () => clearTimeout(resetStopTimer);
    }
    if (!isExpanded || !isResetRunning) return;
    const timer = setInterval(() => {
      setResetSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setIsResetRunning(false);
          playWatchTickSound();
          onCompleteDeskReset();
          return 90;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isExpanded, isResetRunning, onCompleteDeskReset]);

  const doneCount = metabolicState.neatBreakIds.length;
  const breakKcal = NEAT_MICRO_BREAKS.reduce(
    (sum, item) =>
      metabolicState.neatBreakIds.includes(item.id) ? sum + item.kcal : sum,
    0
  );
  const neatKcalEstimate =
    breakKcal +
    Math.round(todaySteps * 0.036) +
    metabolicState.deskResetsCompleted * 12;
  const stepPct = Math.min(100, Math.round((todaySteps / Math.max(1, stepGoal)) * 100));

  if (!isExpanded) {
    return (
      <View style={styles.neatRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.neatHeroVal} numberOfLines={1}>
            {doneCount}/6
          </Text>
          <View style={styles.neatStepsTag}>
            <Zap size={11} color="#38BDF8" fill="#38BDF8" strokeWidth={2} />
            <Text style={styles.neatStepsTagText}>{stepPct}% steps</Text>
          </View>
        </View>

        <View style={styles.neatBatteryBarRow} pointerEvents="none">
          {NEAT_MICRO_BREAKS.map((slot) => {
            const lit = metabolicState.neatBreakIds.includes(slot.id);
            return (
              <View
                key={slot.id}
                style={[styles.neatBatteryCell, lit && styles.neatBatteryCellLit]}
              />
            );
          })}
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.neatEyebrow}>
            ~{neatKcalEstimate} NEAT kcal · Breaks sitting fog
          </Text>
          <Text style={styles.cardTitleSerif}>NEAT Spark</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.neatRoot, styles.neatExpandedRoot]}>
      <View style={styles.expandedHeaderRow}>
        <View>
          <Text style={styles.neatSmallHero}>
            {doneCount}/6 Sparks · {neatKcalEstimate} kcal
          </Text>
          <Text style={styles.neatSubNote}>
            {todaySteps.toLocaleString()} steps · {metabolicState.deskResetsCompleted} 90s reset
            {metabolicState.deskResetsCompleted === 1 ? '' : 's'}
          </Text>
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            setIsResetRunning((prev) => !prev);
          }}
          style={({ pressed }) => [
            styles.neatTimerPill,
            isResetRunning && styles.neatTimerPillLive,
            pressed && { opacity: 0.85 },
          ]}
        >
          {isResetRunning ? (
            <Pause size={11} color="#06121E" strokeWidth={2.6} />
          ) : (
            <Play size={11} color="#06121E" fill="#06121E" strokeWidth={2} />
          )}
          <Text style={styles.neatTimerPillText}>
            {isResetRunning ? `${resetSecondsLeft}s` : '90s Reset'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.neatGridWrap}>
        {NEAT_MICRO_BREAKS.map((slot) => {
          const picked = metabolicState.neatBreakIds.includes(slot.id);
          return (
            <Pressable
              key={slot.id}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onToggleNeatBreak(slot.id);
              }}
              style={[styles.neatTileBtn, picked && styles.neatTileBtnPicked]}
            >
              <Text
                style={[styles.neatTileTitle, picked && styles.neatTileTitlePicked]}
                numberOfLines={1}
              >
                {slot.label}
              </Text>
              <Text
                style={[styles.neatTileKcal, picked && styles.neatTileKcalPicked]}
              >
                +{slot.kcal} kcal
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.neatTipBanner}>
        <Text style={styles.neatTipText} numberOfLines={2}>
          {isResetRunning
            ? 'Stand tall: 30 soleus calf pumps + 4 deep nasal breaths.'
            : 'Short 2-min bursts reactivate LPL fat clearing and sharpen afternoon focus.'}
        </Text>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Metabolic Card 04: Energy Tide — Circadian Light & Crash Rescue            */
/* -------------------------------------------------------------------------- */

const ENERGY_STATE_META: Record<
  MetabolicEnergyLevel,
  {
    label: string;
    prescription: string;
  }
> = {
  sharp: {
    label: 'Sharp',
    prescription: 'Peak alertness — tackle hardest deep-focus or compound strength work now.',
  },
  steady: {
    label: 'Steady',
    prescription: 'Balanced curve — pair slow carbs + protein next meal to extend output.',
  },
  dipping: {
    label: 'Dipping',
    prescription: 'Ultradian trough: 5m outdoor sky gaze + 350ml salted water before caffeine.',
  },
  drained: {
    label: 'Drained',
    prescription: 'Skip high-intensity load: do 10m NSDR/eyes-closed rest + hydrate with electrolytes.',
  },
};

function buildEnergyArcPath(width: number, height: number, energyScorePct: number): string {
  const baseline = height * 0.84;
  const morningPeak = height * (0.26 - (energyScorePct / 100) * 0.14);
  const dipY = height * (0.64 - (energyScorePct / 100) * 0.16);
  const reboundY = height * (0.38 - (energyScorePct / 100) * 0.14);
  return (
    `M 0 ${baseline} ` +
    `C ${width * 0.16} ${baseline}, ${width * 0.22} ${morningPeak}, ${width * 0.34} ${morningPeak} ` +
    `C ${width * 0.45} ${morningPeak}, ${width * 0.5} ${dipY}, ${width * 0.6} ${dipY} ` +
    `C ${width * 0.72} ${dipY}, ${width * 0.78} ${reboundY}, ${width * 0.86} ${reboundY} ` +
    `S ${width * 0.96} ${baseline - 4}, ${width} ${baseline}`
  );
}

interface MetabolicEnergyTideProps {
  width: number;
  sleepMinutes: number;
  hydrationPct: number;
  isExpanded: boolean;
  metabolicState: DailyMetabolicState;
  onSelectEnergyLevel: (level: MetabolicEnergyLevel) => void;
  onToggleAnchor: (
    field: 'anchorMorningSun' | 'anchorElectrolytes' | 'anchorMiddayLight' | 'anchorScreenDim'
  ) => void;
}

export const MetabolicEnergyTideBody: React.FC<MetabolicEnergyTideProps> = ({
  width,
  sleepMinutes,
  hydrationPct,
  isExpanded,
  metabolicState,
  onSelectEnergyLevel,
  onToggleAnchor,
}) => {
  const glowSv = useSharedValue<number>(0);

  useEffect(() => {
    if (!isExpanded) {
      cancelAnimation(glowSv);
      glowSv.value = 0;
      return;
    }
    glowSv.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 2200, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
    return () => cancelAnimation(glowSv);
  }, [glowSv, isExpanded]);

  const pulseDotStyle = useAnimatedStyle(() => ({
    opacity: 0.55 + glowSv.value * 0.45,
    transform: [{ scale: 0.9 + glowSv.value * 0.25 }],
  }));

  const anchorsDone =
    (metabolicState.anchorMorningSun ? 1 : 0) +
    (metabolicState.anchorElectrolytes ? 1 : 0) +
    (metabolicState.anchorMiddayLight ? 1 : 0) +
    (metabolicState.anchorScreenDim ? 1 : 0);

  const sleepBase = sleepMinutes > 0 ? Math.min(40, Math.round((sleepMinutes / 480) * 40)) : 24;
  const hydroBase = Math.min(20, Math.round((Math.min(100, hydrationPct) / 100) * 20));
  const anchorPts = anchorsDone * 10;
  const energyScorePct = Math.min(100, sleepBase + hydroBase + anchorPts);

  const chartW = Math.max(196, width - 38);
  const chartH = isExpanded ? 40 : 54;
  const arcPath = buildEnergyArcPath(chartW, chartH, energyScorePct);

  const activeAudit = metabolicState.energyLevel
    ? ENERGY_STATE_META[metabolicState.energyLevel]
    : null;

  const rescueNote = activeAudit
    ? activeAudit.prescription
    : hydrationPct < 45
    ? 'Hydration is below 45% — drink 350ml water + electrolyte pinch for fast ATP lift.'
    : 'Lock in morning outdoor light within 30m of waking to raise peak afternoon tone.';

  if (!isExpanded) {
    return (
      <View style={styles.tideRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.tideHeroPct} numberOfLines={1}>
            {energyScorePct}%
          </Text>
          <View style={styles.tideSunBadge}>
            <Sun size={12} color="#FDE047" strokeWidth={2.3} />
            <Text style={styles.tideSunBadgeText}>{anchorsDone}/4</Text>
          </View>
        </View>

        <View pointerEvents="none" style={styles.svgCenterWrap}>
          <Svg width={chartW} height={chartH}>
            <Defs>
              <SvgLinearGradient id="energyArcGrad" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#FB923C" />
                <Stop offset="50%" stopColor="#FDE047" />
                <Stop offset="100%" stopColor="#FB923C" />
              </SvgLinearGradient>
            </Defs>
            <Path
              d={arcPath}
              stroke="url(#energyArcGrad)"
              strokeWidth={2.8}
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.tideEyebrow}>
            {activeAudit
              ? `Feeling ${activeAudit.label} · ${anchorsDone}/4 circadian anchors`
              : `${anchorsDone}/4 Circadian Anchors · Ultradian Wave`}
          </Text>
          <Text style={styles.cardTitleSerif}>Energy Tide</Text>
        </View>
      </View>
    );
  }

  const levels: MetabolicEnergyLevel[] = ['sharp', 'steady', 'dipping', 'drained'];
  const anchors: {
    field:
      | 'anchorMorningSun'
      | 'anchorElectrolytes'
      | 'anchorMiddayLight'
      | 'anchorScreenDim';
    title: string;
  }[] = [
    { field: 'anchorMorningSun', title: '10m AM Sunlight' },
    { field: 'anchorElectrolytes', title: 'Salted AM Water' },
    { field: 'anchorMiddayLight', title: 'Midday Sky Break' },
    { field: 'anchorScreenDim', title: 'Dim Lights PM' },
  ];

  return (
    <View style={[styles.tideRoot, styles.tideExpandedRoot]}>
      <View style={styles.expandedHeaderRow}>
        <View>
          <View style={styles.tideScoreRow}>
            <Text style={styles.tideSmallHero}>{energyScorePct}% Tide</Text>
            <Animated.View style={[styles.tideLiveBeacon, pulseDotStyle]} />
          </View>
          <Text style={styles.tideSubMeta}>
            {anchorsDone}/4 light anchors · Sleep {Math.round((sleepMinutes / 60) * 10) / 10}h
          </Text>
        </View>
      </View>

      <View style={styles.tideCheckRow}>
        {levels.map((lvl) => {
          const picked = metabolicState.energyLevel === lvl;
          return (
            <Pressable
              key={lvl}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onSelectEnergyLevel(lvl);
              }}
              style={[styles.tideLevelChip, picked && styles.tideLevelChipActive]}
            >
              <Text
                style={[
                  styles.tideLevelChipText,
                  picked && styles.tideLevelChipTextActive,
                ]}
              >
                {ENERGY_STATE_META[lvl].label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.tideAnchorsGrid}>
        {anchors.map((anc) => {
          const on = metabolicState[anc.field];
          return (
            <Pressable
              key={anc.field}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onToggleAnchor(anc.field);
              }}
              style={[styles.tideAnchorTile, on && styles.tideAnchorTileOn]}
            >
              <Text
                style={[styles.tideAnchorText, on && styles.tideAnchorTextOn]}
                numberOfLines={1}
              >
                {anc.title}
              </Text>
              <View style={[styles.tideCheckCircle, on && styles.tideCheckCircleOn]}>
                {on ? <Check size={9.5} color="#1B0E09" strokeWidth={3} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.tideRescueCard}>
        <Text style={styles.tideRescueEyebrow}>BIOLOGICAL RESCUE</Text>
        <Text style={styles.tideRescueText} numberOfLines={2}>
          {rescueNote}
        </Text>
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
  expandedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  svgCenterWrap: {
    alignItems: 'center',
    justifyContent: 'center',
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

  // Card 1: Mito Engine
  mitoRoot: {
    flex: 1,
    backgroundColor: '#120F0A',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  mitoExpandedRoot: {
    paddingBottom: 12,
  },
  mitoBigHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 70,
    lineHeight: 70,
    letterSpacing: -1.8,
    color: '#FFFBEB',
    maxWidth: '66%',
  },
  mitoPillBadge: {
    backgroundColor: 'rgba(251, 191, 36, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.34)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 4,
  },
  mitoPillBadgeText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    color: '#FDE68A',
  },
  mitoEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: '#FDE68A',
    marginBottom: 2,
  },
  mitoSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 31,
    lineHeight: 33,
    color: '#FFFBEB',
  },
  mitoSubNote: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#D6C8A8',
    marginTop: 1,
  },
  mitoIconResetBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mitoQuickAddRow: {
    flexDirection: 'row',
    gap: 6,
  },
  mitoAddBtn: {
    flex: 1,
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FDE68A',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  mitoAddBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11,
    color: '#120F0A',
  },
  mitoVo2Btn: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(251,191,36,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.36)',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
    flexShrink: 0,
  },
  mitoVo2BtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11,
    color: '#FDE68A',
  },
  mitoCompactCurveBox: {
    gap: 4,
  },
  mitoProgressTrack: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  mitoProgressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: '#4ADE80',
  },
  mitoPrimerCol: {
    gap: 5,
  },
  mitoPrimerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
  },
  mitoPrimerRowOn: {
    backgroundColor: '#D1FAE5',
  },
  mitoPrimerLabel: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 17.5,
    color: '#FFFBEB',
  },
  mitoPrimerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  mitoPrimerNote: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: 'rgba(255,251,235,0.62)',
  },
  mitoCheck: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    borderWidth: 1.4,
    borderColor: 'rgba(255,255,255,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mitoCheckOn: {
    backgroundColor: '#120F0A',
    borderColor: '#120F0A',
  },

  // Card 2: Caffeine Clock
  caffeineRoot: {
    flex: 1,
    backgroundColor: '#F2ECE1',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#DCD2C1',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  caffeineExpandedRoot: {
    paddingBottom: 12,
  },
  caffeineHeroVal: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 60,
    lineHeight: 62,
    letterSpacing: -1.4,
    color: '#181410',
    maxWidth: '64%',
  },
  caffeineAmChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(24, 20, 16, 0.08)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 4,
  },
  caffeineAmChipText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    color: '#181410',
  },
  caffeineEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 15.5,
    color: '#6B5C4D',
    marginBottom: 2,
  },
  caffeineHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#181410',
  },
  caffeineSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 31,
    lineHeight: 33,
    color: '#181410',
  },
  caffeineStatusLine: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    marginTop: 1,
  },
  caffeineUndoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(24, 20, 16, 0.09)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  caffeineUndoText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10.5,
    color: '#181410',
  },
  caffeineGraphBox: {
    gap: 2,
  },
  caffeineAxisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  caffeineAxisText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 9.5,
    color: '#7A6B5C',
  },
  caffeineQuickGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  caffeineDrinkTile: {
    flex: 1,
    backgroundColor: '#E5DDD0',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  caffeineDrinkLabel: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#181410',
  },
  caffeineDrinkMg: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 17,
    lineHeight: 19,
    color: '#7C2D12',
    marginTop: 1,
  },
  delay90mBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#E5DDD0',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  delay90mBtnOn: {
    backgroundColor: '#181410',
  },
  delay90mTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12,
    color: '#181410',
  },
  delay90mSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10,
    color: '#6B5C4D',
    marginTop: 1,
  },
  delay90mCheck: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: 'rgba(24,20,16,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  delay90mCheckOn: {
    backgroundColor: '#FDE68A',
    borderColor: '#FDE68A',
  },

  // Card 3: NEAT Spark
  neatRoot: {
    flex: 1,
    backgroundColor: '#0A111D',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  neatExpandedRoot: {
    paddingBottom: 12,
  },
  neatHeroVal: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 68,
    lineHeight: 68,
    letterSpacing: -1.8,
    color: '#F8FAFC',
  },
  neatStepsTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.34)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 4,
  },
  neatStepsTagText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    color: '#BAE6FD',
  },
  neatBatteryBarRow: {
    flexDirection: 'row',
    gap: 6,
    height: 22,
    alignItems: 'center',
  },
  neatBatteryCell: {
    flex: 1,
    height: 16,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  neatBatteryCellLit: {
    backgroundColor: '#38BDF8',
  },
  neatEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: '#BAE6FD',
    marginBottom: 2,
  },
  neatSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    lineHeight: 30,
    color: '#F8FAFC',
  },
  neatSubNote: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  neatTimerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#38BDF8',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
  },
  neatTimerPillLive: {
    backgroundColor: '#A3E635',
  },
  neatTimerPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11,
    color: '#06121E',
  },
  neatGridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  neatTileBtn: {
    width: '31%',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 11,
    paddingHorizontal: 6,
    paddingVertical: 8,
    alignItems: 'center',
  },
  neatTileBtnPicked: {
    backgroundColor: '#38BDF8',
  },
  neatTileTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#F8FAFC',
  },
  neatTileTitlePicked: {
    color: '#06121E',
  },
  neatTileKcal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9.5,
    color: '#7DD3FC',
    marginTop: 2,
  },
  neatTileKcalPicked: {
    color: 'rgba(6,18,30,0.78)',
  },
  neatTipBanner: {
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.22)',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  neatTipText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    lineHeight: 14,
    color: '#E0F2FE',
  },

  // Card 4: Energy Tide
  tideRoot: {
    flex: 1,
    backgroundColor: '#1B0E09',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  tideExpandedRoot: {
    paddingBottom: 12,
  },
  tideHeroPct: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 70,
    lineHeight: 70,
    letterSpacing: -1.8,
    color: '#FFF7ED',
  },
  tideSunBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(253, 224, 71, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(253, 224, 71, 0.34)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 4,
  },
  tideSunBadgeText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10.5,
    color: '#FEF08A',
  },
  tideEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 15.5,
    color: '#FDBA74',
    marginBottom: 2,
  },
  tideScoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tideSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 31,
    lineHeight: 33,
    color: '#FFF7ED',
  },
  tideLiveBeacon: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FDE047',
  },
  tideSubMeta: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#FED7AA',
    marginTop: 1,
  },
  tideCheckRow: {
    flexDirection: 'row',
    gap: 5,
  },
  tideLevelChip: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 10,
    paddingVertical: 6.5,
    alignItems: 'center',
  },
  tideLevelChipActive: {
    backgroundColor: '#FDBA74',
  },
  tideLevelChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#FFF7ED',
  },
  tideLevelChipTextActive: {
    color: '#1B0E09',
  },
  tideAnchorsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tideAnchorTile: {
    width: '48.8%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 7.5,
  },
  tideAnchorTileOn: {
    backgroundColor: '#FEF08A',
  },
  tideAnchorText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#FFF7ED',
    flex: 1,
    marginRight: 4,
  },
  tideAnchorTextOn: {
    color: '#1B0E09',
  },
  tideCheckCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.4,
    borderColor: 'rgba(255,255,255,0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tideCheckCircleOn: {
    backgroundColor: '#F59E0B',
    borderColor: '#F59E0B',
  },
  tideRescueCard: {
    backgroundColor: 'rgba(251, 146, 60, 0.14)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(251, 146, 60, 0.28)',
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  tideRescueEyebrow: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9.5,
    letterSpacing: 0.7,
    color: '#FDBA74',
    marginBottom: 2,
  },
  tideRescueText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    lineHeight: 15,
    color: '#FFF7ED',
  },
});

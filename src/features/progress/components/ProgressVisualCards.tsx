import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedProps,
  useSharedValue,
  withRepeat,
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
import {
  Activity,
  ArrowUpRight,
  ChevronRight,
  Coffee,
  Droplet,
  Dumbbell,
  FileText,
  Flame,
  Minus,
  Moon,
  Plus,
  Scale,
  ScanLine,
  Sun,
  TrendingDown,
  TrendingUp,
  Utensils,
  Zap,
} from 'lucide-react-native';
import { Typography } from '../../../theme/typography';
import { playWatchTickSound } from '../../../utils/watchTickSound';
import {
  formatMinutesAsHoursText,
  type ProgressAnalyticsBundle,
} from '../progressAnalytics';

const ROUTINE_ACTIVITY_BG = require('../../../../assets/images/routine_activity_bg.jpg');
const SLEEP_MOON_IMAGE = require('../../../../assets/images/sleep_moon.png');

const AnimatedPath = Animated.createAnimatedComponent(Path);

/* -------------------------------------------------------------------------- */
/* Shared Smooth Cubic Bezier Spline Helper                                   */
/* -------------------------------------------------------------------------- */

function buildSmoothSpline(
  values: number[],
  width: number,
  height: number,
  padX = 8,
  padY = 10,
  minSpanFloor = 1
): {
  linePath: string;
  areaPath: string;
  coords: { x: number; y: number; value: number }[];
} {
  if (values.length === 0) {
    return { linePath: '', areaPath: '', coords: [] };
  }
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = Math.max(minSpanFloor, rawMax - rawMin);
  const minVal = Math.max(0, rawMin - span * 0.16);
  const maxVal = rawMax + span * 0.16;

  const usableW = Math.max(12, width - padX * 2);
  const usableH = Math.max(12, height - padY * 2);

  const coords = values.map((val, idx) => {
    const x = padX + (idx / Math.max(1, values.length - 1)) * usableW;
    const norm = (val - minVal) / Math.max(0.01, maxVal - minVal);
    const y = padY + usableH * (1 - norm);
    return { x, y, value: val };
  });

  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(
      1
    )}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const last = coords[coords.length - 1];
  const first = coords[0];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height.toFixed(1)} L ${first.x.toFixed(
    1
  )} ${height.toFixed(1)} Z`;

  return { linePath, areaPath, coords };
}

/* -------------------------------------------------------------------------- */
/* Animated Ocean Wave Layer for Cellular Hydration Card                      */
/* -------------------------------------------------------------------------- */

function buildOceanWaveD(
  width: number,
  height: number,
  fillRatio: number,
  phaseClock: number,
  phaseSign: number,
  ampPx: number,
  yShift: number
): string {
  'worklet';
  const baseY = height * (1 - fillRatio) + yShift;
  const phase = phaseSign * phaseClock * Math.PI * 2;
  const dx = width * 0.11;
  const x1 = width * 0.25;
  const x2 = width * 0.5;
  const x3 = width * 0.75;
  const x4 = width;
  const y0 = Math.round(baseY + Math.sin(phase) * ampPx);
  const y1 = Math.round(baseY + Math.sin(phase + 1.57) * ampPx);
  const y2 = Math.round(baseY + Math.sin(phase + 3.14) * ampPx);
  const y3 = Math.round(baseY + Math.sin(phase + 4.71) * ampPx);
  return [
    `M 0 ${y0}`,
    `C ${Math.round(dx)} ${y0}, ${Math.round(x1 - dx)} ${y1}, ${Math.round(x1)} ${y1}`,
    `C ${Math.round(x1 + dx)} ${y1}, ${Math.round(x2 - dx)} ${y2}, ${Math.round(x2)} ${y2}`,
    `C ${Math.round(x2 + dx)} ${y2}, ${Math.round(x3 - dx)} ${y3}, ${Math.round(x3)} ${y3}`,
    `C ${Math.round(x3 + dx)} ${y3}, ${Math.round(x4 - dx)} ${y0}, ${Math.round(x4)} ${y0}`,
    `L ${Math.round(x4)} ${Math.round(height + 24)}`,
    `L 0 ${Math.round(height + 24)}`,
    'Z',
  ].join(' ');
}

const HydrationWaveBackdrop: React.FC<{
  width: number;
  height: number;
  pct: number;
}> = ({ width, height, pct }) => {
  const waveClock = useSharedValue(0);
  const fillAnim = useSharedValue(0);

  useEffect(() => {
    waveClock.set(
      withRepeat(
        withTiming(1, { duration: 2900, easing: Easing.linear }),
        -1,
        false
      )
    );
  }, [waveClock]);

  useEffect(() => {
    const targetFill = 0.24 + Math.min(100, Math.max(0, pct)) * 0.0056;
    fillAnim.set(withTiming(targetFill, { duration: 680, easing: Easing.out(Easing.cubic) }));
  }, [fillAnim, pct]);

  const backProps = useAnimatedProps(() => ({
    d: buildOceanWaveD(width, height, fillAnim.value, waveClock.value, 1, 5, 0),
  }), [height, width]);

  const frontProps = useAnimatedProps(() => ({
    d: buildOceanWaveD(width, height, fillAnim.value, waveClock.value, -1, 6, 4),
  }), [height, width]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <AnimatedPath animatedProps={backProps} fill="#0284C7" fillOpacity={0.34} />
        <AnimatedPath animatedProps={frontProps} fill="#0EA5E9" fillOpacity={0.44} />
      </Svg>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Structured Section Header                                                  */
/* -------------------------------------------------------------------------- */

export const ProgressSectionHeading: React.FC<{
  title: string;
  actionLabel?: string;
  onActionPress?: () => void;
}> = ({ title, actionLabel, onActionPress }) => (
  <View style={styles.sectionHeaderRow}>
    <Text style={styles.sectionTitle}>{title}</Text>
    {actionLabel && onActionPress ? (
      <Pressable
        onPress={onActionPress}
        hitSlop={8}
        style={({ pressed }) => [styles.sectionActionBtn, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.sectionActionText}>{actionLabel}</Text>
        <ChevronRight size={14} color="#EA580C" strokeWidth={2.3} />
      </Pressable>
    ) : null}
  </View>
);

/* -------------------------------------------------------------------------- */
/* 1. Hero Consistency & Streak Card (#FF5E1A Framed White Card)              */
/* -------------------------------------------------------------------------- */

export const HeroConsistencyCard: React.FC<{
  data: ProgressAnalyticsBundle;
  onAskCoach: () => void;
}> = ({ data, onAskCoach }) => {
  const { consistency } = data;
  const visibleDots = consistency.days.slice(-7);
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, visibleDots.length - 1));
  const focusedDay = visibleDots[selectedIdx] || visibleDots[visibleDots.length - 1];

  return (
    <View style={styles.cardShadowOuter}>
      <View style={styles.orangeHeroCard}>
        {/* Coral Signature Top Ribbon */}
        <View style={styles.orangeRibbonHeader}>
          <View style={styles.badgeRow}>
            <Flame size={15} color="#111111" fill="#111111" />
            <Text style={styles.orangeRibbonTitle}>Consistency &amp; Streak</Text>
          </View>
          <View style={styles.obsidianChip}>
            <Text style={styles.obsidianChipText}>
              {consistency.streakDays} Day{consistency.streakDays === 1 ? '' : 's'}
            </Text>
          </View>
        </View>

        <View style={styles.orangeHeroContent}>
          <View style={styles.heroSplitRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.heroHeadlineSerif}>
                {consistency.streakDays > 0
                  ? `${consistency.streakDays}-Day Momentum`
                  : 'Start Your Streak'}
              </Text>
              <Text style={styles.heroBodyCopy}>
                {consistency.streakDays > 0
                  ? `${consistency.activeDaysCount} active days in this ${data.horizon.days}d window · ${consistency.periodAvgPct}% avg adherence.`
                  : "Complete today's core sessions to lock in day one."}
              </Text>
            </View>

            <View style={styles.scoreSquareBadge}>
              <Text style={styles.scoreHeroNum} numberOfLines={1} adjustsFontSizeToFit>
                {consistency.todayPct}%
              </Text>
              <Text style={styles.scoreHeroLbl}>TODAY</Text>
            </View>
          </View>

          {/* 7-Day Adherence Bar & Coach Action Row */}
          <View style={styles.heroDotsFooter}>
            <View style={styles.dotsRowCompact}>
              {visibleDots.map((d, idx) => {
                const isSelected = idx === selectedIdx;
                const filled = d.pct > 0;
                return (
                  <Pressable
                    key={d.dateIso}
                    onPress={() => {
                      playWatchTickSound();
                      setSelectedIdx(idx);
                    }}
                    style={styles.dotTapCol}
                  >
                    <View
                      style={[
                        styles.orbDot,
                        filled && styles.orbDotFilled,
                        d.pct >= 80 && styles.orbDotStrong,
                        isSelected && styles.orbDotSelectedRing,
                      ]}
                    />
                    <Text style={[styles.orbLbl, isSelected && styles.orbLblActive]}>
                      {d.dayShort.slice(0, 1)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={onAskCoach}
              style={({ pressed }) => [
                styles.obsidianActionPill,
                pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
              ]}
            >
              <Text style={styles.obsidianActionText}>Coach Review</Text>
              <ArrowUpRight size={13} color="#FFFFFF" strokeWidth={2.4} />
            </Pressable>
          </View>

          <Text style={styles.focusedCaptionLight}>
            {focusedDay
              ? `${focusedDay.dateLabel} · ${focusedDay.completedCount}/${focusedDay.totalCount} sessions (${focusedDay.pct}%)`
              : `${consistency.todayDone}/${consistency.todayTotal} sessions completed today`}
          </Text>
        </View>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Activity & Burn Trajectory Card (Full-Bleed Obsidian + Glowing Spline)  */
/* -------------------------------------------------------------------------- */

export const ActivityTrendCard: React.FC<{
  cardWidth: number;
  data: ProgressAnalyticsBundle;
  onOpenDetailedLog: () => void;
}> = ({ cardWidth, data, onOpenDetailedLog }) => {
  const { activity } = data;
  const displaySeries = activity.series.slice(-14);
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, displaySeries.length - 1));
  const focusedPt = displaySeries[selectedIdx] || displaySeries[displaySeries.length - 1];

  const chartW = Math.max(240, cardWidth - 36);
  const chartH = 74;
  const { linePath, areaPath, coords } = buildSmoothSpline(
    displaySeries.map((s) => s.steps),
    chartW,
    chartH,
    6,
    8,
    400
  );

  return (
    <View style={styles.cardShadowOuter}>
      <View style={styles.darkPhotoCard}>
        <Image source={ROUTINE_ACTIVITY_BG} style={StyleSheet.absoluteFill} contentFit="cover" />
        <LinearGradient
          colors={['rgba(5,6,8,0.52)', 'rgba(5,6,8,0.74)', 'rgba(5,6,8,0.94)']}
          locations={[0, 0.42, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.darkHeaderRow}>
          <View>
            <Text style={styles.darkMetricHuge} numberOfLines={1} adjustsFontSizeToFit>
              {activity.todaySteps.toLocaleString()}
              <Text style={styles.darkMetricUnit}> today</Text>
            </Text>
            <Text style={styles.darkSubLine}>
              {activity.totalSteps.toLocaleString()} steps total · Avg {activity.avgSteps.toLocaleString()}/day
            </Text>
          </View>
          <View style={styles.coralDarkPill}>
            <Zap size={12} color="#FF7B3D" fill="#FF7B3D" />
            <Text style={styles.coralDarkPillText}>{activity.totalBurnKcal.toLocaleString()} kcal</Text>
          </View>
        </View>

        <View style={styles.chartCenterBox}>
          <Svg width={chartW} height={chartH}>
            <Defs>
              <SvgLinearGradient id="actStructGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#FF7B3D" stopOpacity="0.44" />
                <Stop offset="100%" stopColor="#FF7B3D" stopOpacity="0" />
              </SvgLinearGradient>
            </Defs>
            {areaPath ? <Path d={areaPath} fill="url(#actStructGrad)" /> : null}
            {linePath ? (
              <Path
                d={linePath}
                stroke="#FF7B3D"
                strokeWidth={2.8}
                strokeLinecap="round"
                fill="none"
              />
            ) : null}
            {coords.map((pt, idx) => {
              const isFocus = idx === Math.min(selectedIdx, coords.length - 1);
              if (!isFocus && idx !== coords.length - 1) return null;
              return (
                <SvgCircle
                  key={idx}
                  cx={pt.x}
                  cy={pt.y}
                  r={isFocus ? 4.8 : 3.2}
                  fill="#FFFFFF"
                  stroke="#FF7B3D"
                  strokeWidth={2}
                />
              );
            })}
          </Svg>
        </View>

        <View style={styles.darkBarsSelectorRow}>
          {displaySeries.slice(-7).map((pt, sIdx) => {
            const actualIdx = Math.max(0, displaySeries.length - 7) + sIdx;
            const isSel = actualIdx === selectedIdx;
            return (
              <Pressable
                key={pt.dateIso}
                onPress={() => {
                  playWatchTickSound();
                  setSelectedIdx(actualIdx);
                }}
                style={[styles.miniDayChipDark, isSel && styles.miniDayChipDarkActive]}
              >
                <Text style={[styles.miniDayChipText, isSel && styles.miniDayChipTextActive]}>
                  {pt.dayShort.slice(0, 2)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.cardBottomActionBar}>
          <Text style={styles.darkSubLine} numberOfLines={1}>
            {focusedPt
              ? `${focusedPt.dateLabel}: ${focusedPt.steps.toLocaleString()} steps · ${focusedPt.kcal} kcal`
              : `Peak ${activity.bestDaySteps.toLocaleString()} (${activity.bestDayLabel})`}
          </Text>
          <Pressable
            onPress={onOpenDetailedLog}
            style={({ pressed }) => [
              styles.whiteActionPill,
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={styles.whiteActionPillText}>Detailed Log</Text>
            <ArrowUpRight size={13} color="#050608" strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Nutrition & Macro Intelligence Card (Deep Botanical Emerald Card)       */
/* -------------------------------------------------------------------------- */

export const NutritionInsightsCard: React.FC<{
  data: ProgressAnalyticsBundle;
  onOpenDiary: () => void;
  onScanMeal: () => void;
}> = ({ data, onOpenDiary, onScanMeal }) => {
  const { nutrition } = data;
  const macroTotalG = Math.max(1, nutrition.avgProteinG + nutrition.avgCarbsG + nutrition.avgFatG);
  const pPct = Math.round((nutrition.avgProteinG / macroTotalG) * 100);
  const cPct = Math.round((nutrition.avgCarbsG / macroTotalG) * 100);
  const fPct = Math.max(0, 100 - pPct - cPct);

  return (
    <View style={styles.cardShadowOuter}>
      <LinearGradient
        colors={['#09140E', '#10241A', '#162F22']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.darkGradientCard}
      >
        <View style={styles.darkHeaderRow}>
          <View>
            <Text style={styles.darkMetricHuge} numberOfLines={1} adjustsFontSizeToFit>
              {nutrition.avgCalories.toLocaleString()}
              <Text style={styles.darkMetricUnit}> kcal/day</Text>
            </Text>
            <Text style={styles.darkSubLine}>
              {nutrition.daysTracked > 0
                ? `${nutrition.daysTracked} day${nutrition.daysTracked > 1 ? 's' : ''} verified in ${data.horizon.days}d window`
                : 'Log meals with AI scanner to unlock nutrition trends'}
            </Text>
          </View>
          <View style={styles.emeraldDarkPill}>
            <Utensils size={11} color="#86EFAC" />
            <Text style={styles.emeraldDarkPillText}>{nutrition.coveragePct}% Logged</Text>
          </View>
        </View>

        <View style={styles.macroTilesRow}>
          <View style={styles.macroTileBox}>
            <Text style={styles.macroTileVal}>{nutrition.avgCalories}</Text>
            <Text style={styles.macroTileLbl}>Avg kcal</Text>
          </View>
          <View style={styles.macroTileBox}>
            <Text style={[styles.macroTileVal, { color: '#FF7B3D' }]}>{nutrition.avgProteinG}g</Text>
            <Text style={styles.macroTileLbl}>Protein</Text>
          </View>
          <View style={styles.macroTileBox}>
            <Text style={[styles.macroTileVal, { color: '#FACC15' }]}>{nutrition.avgCarbsG}g</Text>
            <Text style={styles.macroTileLbl}>Carbs</Text>
          </View>
          <View style={styles.macroTileBox}>
            <Text style={[styles.macroTileVal, { color: '#86EFAC' }]}>{nutrition.avgFiberG}g</Text>
            <Text style={styles.macroTileLbl}>Fiber</Text>
          </View>
        </View>

        <View style={styles.macroSplitBar}>
          <View style={[styles.macroSegProtein, { flex: Math.max(8, pPct) }]} />
          <View style={[styles.macroSegCarb, { flex: Math.max(8, cPct) }]} />
          <View style={[styles.macroSegFat, { flex: Math.max(8, fPct) }]} />
        </View>

        <View style={styles.topFoodsPanel}>
          <Text style={styles.eyebrowItalicLight}>Top Logged Foods</Text>
          <Text style={styles.topFoodsLine} numberOfLines={2}>
            {nutrition.topFoods.length > 0
              ? nutrition.topFoods.map((f) => `${f.name} (${f.proteinG}g P)`).join(' · ')
              : 'No foods logged yet. Tap Scan Meal to log your first dish.'}
          </Text>
        </View>

        <View style={styles.cardBottomActionBar}>
          <Pressable
            onPress={onScanMeal}
            style={({ pressed }) => [
              styles.glassPillBtn,
              pressed && { opacity: 0.85 },
            ]}
          >
            <ScanLine size={13} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.glassPillBtnText}>Scan Meal</Text>
          </Pressable>

          <Pressable
            onPress={onOpenDiary}
            style={({ pressed }) => [
              styles.whiteActionPill,
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={styles.whiteActionPillText}>Food Diary</Text>
            <ArrowUpRight size={13} color="#050608" strokeWidth={2.4} />
          </Pressable>
        </View>
      </LinearGradient>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. 7-Night Sleep & Recovery Observatory Card (Midnight Moon Card)          */
/* -------------------------------------------------------------------------- */

export const SleepRecoveryCard: React.FC<{
  data: ProgressAnalyticsBundle;
  onStartSleep: () => void;
  onWakeUp: () => void;
  onOpenSleepStats: () => void;
}> = ({ data, onStartSleep, onWakeUp, onOpenSleepStats }) => {
  const { sleep } = data;
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, sleep.nights.length - 1));
  const focusedNight = sleep.nights[selectedIdx] || sleep.nights[sleep.nights.length - 1];

  return (
    <View style={styles.cardShadowOuter}>
      <LinearGradient
        colors={['#070B16', '#0E172A', '#131D33']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.darkGradientCard}
      >
        <Image source={SLEEP_MOON_IMAGE} style={styles.sleepMoonWatermark} contentFit="contain" />

        <View style={styles.darkHeaderRow}>
          <View>
            <Text style={styles.darkMetricHuge} numberOfLines={1} adjustsFontSizeToFit>
              {sleep.isSleeping
                ? 'Sleeping'
                : formatMinutesAsHoursText(sleep.lastNightDurationMin || sleep.avgDurationMin)}
            </Text>
            <Text style={styles.darkSubLine}>
              {sleep.isSleeping
                ? 'Active overnight tracking session'
                : `${sleep.avgRecoveryScore}% avg recovery · ${sleep.nightsLogged}/7 nights logged`}
            </Text>
          </View>
          <View style={styles.emeraldDarkPill}>
            <Moon size={11} color="#A7F3D0" />
            <Text style={styles.emeraldDarkPillText}>
              Avg {formatMinutesAsHoursText(sleep.avgDurationMin)}
            </Text>
          </View>
        </View>

        <View style={styles.sleepBarsRow}>
          {sleep.nights.map((n, idx) => {
            const isSel = idx === selectedIdx;
            const barH = n.recoveryScore > 0 ? Math.max(10, Math.round((n.recoveryScore / 100) * 56)) : 6;
            return (
              <Pressable
                key={n.dateIso}
                onPress={() => {
                  playWatchTickSound();
                  setSelectedIdx(idx);
                }}
                style={styles.sleepBarCol}
              >
                <View style={styles.sleepBarTrack}>
                  <View
                    style={[
                      styles.sleepBarFill,
                      {
                        height: barH,
                        opacity: n.durationMinutes > 0 ? (isSel ? 1 : 0.56) : 0.16,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.sleepBarDayLbl, isSel && styles.sleepBarDayLblActive]}>
                  {n.dayLabel.slice(0, 2)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.topFoodsPanel}>
          <Text style={styles.eyebrowItalicLight}>
            {focusedNight
              ? `${focusedNight.dayLabel} · ${focusedNight.qualityLabel}`
              : 'Circadian Window'}
          </Text>
          <Text style={styles.topFoodsLine} numberOfLines={1}>
            {focusedNight && focusedNight.durationMinutes > 0
              ? `${formatMinutesAsHoursText(focusedNight.durationMinutes)} · ${focusedNight.recoveryScore}% recovery · ${focusedNight.windowLabel}`
              : 'No sleep logged for this night yet.'}
          </Text>
        </View>

        <View style={styles.cardBottomActionBar}>
          <Pressable
            onPress={() => (sleep.isSleeping ? onWakeUp() : onStartSleep())}
            style={({ pressed }) => [
              styles.glassPillBtn,
              sleep.isSleeping && styles.awakeAmberPill,
              pressed && { opacity: 0.85 },
            ]}
          >
            {sleep.isSleeping ? (
              <Sun size={13} color="#111111" strokeWidth={2.4} />
            ) : (
              <Moon size={13} color="#FFFFFF" strokeWidth={2.2} />
            )}
            <Text style={[styles.glassPillBtnText, sleep.isSleeping && { color: '#111111' }]}>
              {sleep.isSleeping ? "I'm Awake" : 'Going to Sleep'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onOpenSleepStats}
            style={({ pressed }) => [
              styles.whiteActionPill,
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={styles.whiteActionPillText}>Sleep Stats</Text>
            <ArrowUpRight size={13} color="#050608" strokeWidth={2.4} />
          </Pressable>
        </View>
      </LinearGradient>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Weight Trajectory Card (Dark Slate Smooth Bezier Curve + Quick Log)     */
/* -------------------------------------------------------------------------- */

export const WeightTrendCard: React.FC<{
  cardWidth: number;
  data: ProgressAnalyticsBundle;
  onSaveWeightKg: (kg: number) => void;
}> = ({ cardWidth, data, onSaveWeightKg }) => {
  const { weight } = data;
  const [draftState, setDraftState] = useState<{ baseKg: number; value: number } | null>(null);
  const [savedFlag, setSavedFlag] = useState<boolean>(false);

  const draftWeight =
    draftState && draftState.baseKg === weight.currentKg
      ? draftState.value
      : weight.currentKg;

  const isUp = weight.deltaKg > 0.05;
  const isDown = weight.deltaKg < -0.05;
  const onTrack = (weight.isGainGoal && isUp) || (!weight.isGainGoal && isDown);
  const accent =
    Math.abs(weight.deltaKg) <= 0.05 ? '#EAB308' : onTrack ? '#4ADE80' : '#FB7185';
  const deltaLabel = `${weight.deltaKg > 0 ? '+' : ''}${weight.deltaKg.toFixed(1)} kg`;

  const chartW = Math.max(240, cardWidth - 36);
  const chartH = 68;
  const { linePath, areaPath, coords } = buildSmoothSpline(
    weight.points.map((p) => p.weightKg),
    chartW,
    chartH,
    6,
    8,
    0.8
  );

  const adjustWeight = (delta: number) => {
    playWatchTickSound();
    setSavedFlag(false);
    const nextVal = Math.max(
      25,
      Math.min(250, Math.round((draftWeight + delta) * 10) / 10)
    );
    setDraftState({ baseKg: weight.currentKg, value: nextVal });
  };

  return (
    <View style={styles.cardShadowOuter}>
      <View style={[styles.darkGradientCard, { backgroundColor: '#0B0F17' }]}>
        <View style={styles.darkHeaderRow}>
          <View>
            <Text style={styles.darkMetricHuge} numberOfLines={1} adjustsFontSizeToFit>
              {weight.currentKg.toFixed(1)}
              <Text style={styles.darkMetricUnit}> kg</Text>
            </Text>
            <Text style={styles.darkSubLine}>
              Start {weight.startKg.toFixed(1)} kg → Goal {weight.targetKg.toFixed(1)} kg · {weight.loggedCount} check-ins
            </Text>
          </View>
          <View style={[styles.coralDarkPill, { borderColor: `${accent}55`, backgroundColor: 'rgba(255,255,255,0.08)' }]}>
            {isUp ? (
              <TrendingUp size={12} color={accent} />
            ) : isDown ? (
              <TrendingDown size={12} color={accent} />
            ) : (
              <Scale size={12} color={accent} />
            )}
            <Text style={[styles.coralDarkPillText, { color: accent }]}>{deltaLabel}</Text>
          </View>
        </View>

        <View style={styles.chartCenterBox}>
          <Svg width={chartW} height={chartH}>
            <Defs>
              <SvgLinearGradient id="wtStructGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={accent} stopOpacity="0.38" />
                <Stop offset="100%" stopColor={accent} stopOpacity="0" />
              </SvgLinearGradient>
            </Defs>
            <Line
              x1={0}
              y1={chartH * 0.5}
              x2={chartW}
              y2={chartH * 0.5}
              stroke="rgba(255,255,255,0.12)"
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            {areaPath ? <Path d={areaPath} fill="url(#wtStructGrad)" /> : null}
            {linePath ? (
              <Path d={linePath} stroke={accent} strokeWidth={2.8} strokeLinecap="round" fill="none" />
            ) : null}
            {coords.length > 0 ? (
              <SvgCircle
                cx={coords[coords.length - 1].x}
                cy={coords[coords.length - 1].y}
                r={4.5}
                fill="#FFFFFF"
                stroke={accent}
                strokeWidth={2}
              />
            ) : null}
          </Svg>
        </View>

        <View style={styles.weightLogFooterRow}>
          <View style={styles.weightStepperPill}>
            <Pressable onPress={() => adjustWeight(-0.1)} style={styles.stepCircleBtn}>
              <Minus size={13} color="#FFFFFF" strokeWidth={2.5} />
            </Pressable>
            <Text style={styles.stepReadoutText}>{draftWeight.toFixed(1)} kg</Text>
            <Pressable onPress={() => adjustWeight(0.1)} style={styles.stepCircleBtn}>
              <Plus size={13} color="#FFFFFF" strokeWidth={2.5} />
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              playWatchTickSound();
              onSaveWeightKg(draftWeight);
              setSavedFlag(true);
            }}
            style={({ pressed }) => [
              styles.whiteActionPill,
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={styles.whiteActionPillText}>
              {savedFlag ? 'Saved ✓' : 'Log Today'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 6. Two-Column Biomarker Row (Animated Water Wave + Training/Caffeine Load) */
/* -------------------------------------------------------------------------- */

export const BiomarkerPairRow: React.FC<{
  halfCardWidth: number;
  data: ProgressAnalyticsBundle;
  onLogWater: (ml: number) => void;
  onOpenActivityDetail: () => void;
}> = ({ halfCardWidth, data, onLogWater, onOpenActivityDetail }) => {
  const { hydration, activity } = data;
  const tileHeight = 198;

  return (
    <View style={styles.twoColRow}>
      {/* Left: Cellular Hydration Card with Animated Wave */}
      <View style={[styles.halfCardWrap, { width: halfCardWidth, height: tileHeight }]}>
        <View style={styles.oceanHalfCard}>
          <HydrationWaveBackdrop
            width={halfCardWidth}
            height={tileHeight}
            pct={hydration.hydrationPct}
          />
          <LinearGradient
            colors={['rgba(5,6,8,0.58)', 'rgba(5,6,8,0.16)', 'rgba(5,6,8,0.62)']}
            style={StyleSheet.absoluteFill}
          />

          <View style={styles.halfCardTopRow}>
            <View style={styles.halfIconBadgeSky}>
              <Droplet size={15} color="#7DD3FC" fill="#7DD3FC" />
            </View>
            <Text style={styles.halfPctText}>{hydration.hydrationPct}%</Text>
          </View>

          <View>
            <Text style={styles.halfHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
              {hydration.todayLiters.toFixed(1)}
              <Text style={styles.halfUnitSerif}> L</Text>
            </Text>
            <Text style={styles.halfLabelTitle}>Hydration</Text>
            <Text style={styles.halfSubMuted} numberOfLines={1}>
              of {hydration.targetLiters.toFixed(1)} L goal
            </Text>
          </View>

          <Pressable
            onPress={() => {
              playWatchTickSound();
              onLogWater(250);
            }}
            style={({ pressed }) => [
              styles.halfActionPill,
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Plus size={12} color="#050608" strokeWidth={2.6} />
            <Text style={styles.halfActionPillText}>250 ml</Text>
          </Pressable>
        </View>
      </View>

      {/* Right: Training Sessions & Caffeine Load */}
      <View style={[styles.halfCardWrap, { width: halfCardWidth, height: tileHeight }]}>
        <LinearGradient
          colors={['#171310', '#211B16']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.espressoHalfCard}
        >
          <View style={styles.halfCardTopRow}>
            <View style={styles.halfIconBadgeAmber}>
              {hydration.totalCaffeineMg > 0 ? (
                <Coffee size={15} color="#FDE68A" />
              ) : (
                <Dumbbell size={15} color="#FDE68A" />
              )}
            </View>
            <Text style={[styles.halfPctText, { color: '#FDE68A' }]}>
              {activity.workoutsCompletedCount} Done
            </Text>
          </View>

          <View>
            <Text style={styles.halfHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
              {hydration.totalCaffeineMg > 0
                ? `${hydration.totalCaffeineMg}`
                : `${activity.activeMinutesTotal}`}
              <Text style={styles.halfUnitSerif}>
                {hydration.totalCaffeineMg > 0 ? ' mg' : ' min'}
              </Text>
            </Text>
            <Text style={styles.halfLabelTitle}>
              {hydration.totalCaffeineMg > 0 ? 'Caffeine Load' : 'Active Time'}
            </Text>
            <Text style={styles.halfSubMuted} numberOfLines={1}>
              {hydration.totalCaffeineMg > 0
                ? `${hydration.avgCaffeineMg}mg/day · ${activity.activeMinutesTotal}m active`
                : `${activity.workoutsCompletedCount} sessions in ${data.horizon.days}d`}
            </Text>
          </View>

          <Pressable
            onPress={onOpenActivityDetail}
            style={({ pressed }) => [
              styles.halfActionDarkPill,
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={styles.halfActionDarkPillText}>View Sessions</Text>
            <ArrowUpRight size={12} color="#FFFFFF" strokeWidth={2.3} />
          </Pressable>
        </LinearGradient>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 7. Medical & Lab Reports Ivory Banner (Porcelain Editorial Vault Card)     */
/* -------------------------------------------------------------------------- */

export const LabReportsVaultBanner: React.FC<{
  data: ProgressAnalyticsBundle;
  onOpenLabReports: () => void;
}> = ({ data, onOpenLabReports }) => {
  const { labs } = data;
  return (
    <View style={styles.cardShadowOuter}>
      <Pressable
        onPress={onOpenLabReports}
        style={({ pressed }) => [
          styles.ivoryBannerCard,
          pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
        ]}
      >
        <View style={styles.ivoryIconBadge}>
          <FileText size={19} color="#FF5E1A" strokeWidth={2.2} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.ivoryTitleRow}>
            <Text style={styles.ivoryTitleSerif}>Medical &amp; Lab Reports</Text>
            <View style={styles.ivoryGoalChip}>
              <Text style={styles.ivoryGoalChipText}>{labs.goalLabel}</Text>
            </View>
          </View>
          <Text style={styles.ivorySubtitle} numberOfLines={2}>
            HbA1c, Fasting Insulin, TSH &amp; Vitamin D interpretations · {labs.calorieTarget} kcal / {labs.proteinTargetG}g P goal
          </Text>
        </View>
        <Activity size={17} color="#111111" strokeWidth={2.1} />
      </Pressable>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Styles                                                                     */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 22,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 25,
    color: '#111111',
    letterSpacing: -0.2,
  },
  sectionActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionActionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#EA580C',
  },

  cardShadowOuter: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
    elevation: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  // 1. Orange Framed Hero Consistency Card
  orangeHeroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 4.5,
    borderColor: '#FF5E1A',
    overflow: 'hidden',
  },
  orangeRibbonHeader: {
    height: 38,
    backgroundColor: '#FF5E1A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  orangeRibbonTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14,
    color: '#111111',
  },
  obsidianChip: {
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  obsidianChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#FFFFFF',
  },
  orangeHeroContent: {
    padding: 16,
    gap: 14,
  },
  heroSplitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroHeadlineSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 27,
    lineHeight: 30,
    color: '#111111',
    letterSpacing: -0.3,
  },
  heroBodyCopy: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    lineHeight: 17,
    color: '#52525B',
    marginTop: 4,
  },
  scoreSquareBadge: {
    width: 78,
    height: 78,
    borderRadius: 20,
    backgroundColor: '#FFF5F0',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 94, 26, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  scoreHeroNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    color: '#111111',
  },
  scoreHeroLbl: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9,
    color: '#EA580C',
    letterSpacing: 0.7,
  },
  heroDotsFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dotsRowCompact: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingRight: 8,
  },
  dotTapCol: {
    alignItems: 'center',
    gap: 4,
  },
  orbDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#F4F4F5',
    borderWidth: 1.5,
    borderColor: '#E4E4E7',
  },
  orbDotFilled: {
    backgroundColor: '#FDBA74',
    borderColor: '#FF5E1A',
  },
  orbDotStrong: {
    backgroundColor: '#FF5E1A',
    borderColor: '#FF5E1A',
  },
  orbDotSelectedRing: {
    borderColor: '#111111',
    borderWidth: 2,
  },
  orbLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: '#71717A',
  },
  orbLblActive: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#111111',
  },
  obsidianActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  obsidianActionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },
  focusedCaptionLight: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#71717A',
    borderTopWidth: 1,
    borderTopColor: '#F4F4F5',
    paddingTop: 9,
  },

  // Dark Obsidian Cards (Activity / Nutrition / Sleep / Weight)
  darkPhotoCard: {
    backgroundColor: '#0A0D10',
    borderRadius: 24,
    overflow: 'hidden',
    padding: 16,
    gap: 12,
  },
  darkGradientCard: {
    borderRadius: 24,
    overflow: 'hidden',
    padding: 16,
    gap: 12,
  },
  darkHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    zIndex: 2,
  },
  darkMetricHuge: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 38,
    lineHeight: 41,
    letterSpacing: -0.8,
    color: '#FFFFFF',
  },
  darkMetricUnit: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 18,
    color: 'rgba(255, 255, 255, 0.72)',
  },
  darkSubLine: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: 'rgba(255, 255, 255, 0.72)',
    marginTop: 2,
    flexShrink: 1,
  },
  coralDarkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 123, 61, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 123, 61, 0.36)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  coralDarkPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#FDBA74',
  },
  emeraldDarkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(74, 222, 128, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.34)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  emeraldDarkPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#86EFAC',
  },
  chartCenterBox: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  darkBarsSelectorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    zIndex: 2,
  },
  miniDayChipDark: {
    flex: 1,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
  },
  miniDayChipDarkActive: {
    backgroundColor: '#FF7B3D',
  },
  miniDayChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: 'rgba(255, 255, 255, 0.68)',
  },
  miniDayChipTextActive: {
    color: '#111111',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  cardBottomActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    paddingTop: 10,
    zIndex: 2,
  },
  whiteActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
    flexShrink: 0,
  },
  whiteActionPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#050608',
  },
  glassPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  awakeAmberPill: {
    backgroundColor: '#FDE047',
    borderColor: '#FDE047',
  },
  glassPillBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  // Nutrition
  macroTilesRow: {
    flexDirection: 'row',
    gap: 7,
  },
  macroTileBox: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 14,
    paddingVertical: 9,
    alignItems: 'center',
  },
  macroTileVal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14.5,
    color: '#FFFFFF',
  },
  macroTileLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    color: 'rgba(255, 255, 255, 0.65)',
    marginTop: 2,
  },
  macroSplitBar: {
    height: 7,
    borderRadius: 4,
    flexDirection: 'row',
    overflow: 'hidden',
    gap: 2,
  },
  macroSegProtein: { backgroundColor: '#FF7B3D', borderRadius: 4 },
  macroSegCarb: { backgroundColor: '#FACC15', borderRadius: 4 },
  macroSegFat: { backgroundColor: '#86EFAC', borderRadius: 4 },
  topFoodsPanel: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
    zIndex: 2,
  },
  eyebrowItalicLight: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
    color: 'rgba(255, 255, 255, 0.72)',
  },
  topFoodsLine: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
    color: 'rgba(255, 255, 255, 0.88)',
  },

  // Sleep
  sleepMoonWatermark: {
    position: 'absolute',
    right: -12,
    top: 8,
    width: 102,
    height: 102,
    opacity: 0.25,
  },
  sleepBarsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 6,
    zIndex: 2,
  },
  sleepBarCol: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  sleepBarTrack: {
    width: 14,
    height: 58,
    borderRadius: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  sleepBarFill: {
    width: '100%',
    borderRadius: 7,
    backgroundColor: '#6EE7B7',
  },
  sleepBarDayLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: 'rgba(255, 255, 255, 0.56)',
  },
  sleepBarDayLblActive: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#FFFFFF',
  },

  // Weight Footer Stepper
  weightLogFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    paddingTop: 10,
  },
  weightStepperPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  stepCircleBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepReadoutText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
    minWidth: 54,
    textAlign: 'center',
  },

  // Two Column Grid Row (Hydration + Caffeine/Training)
  twoColRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  halfCardWrap: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },
  oceanHalfCard: {
    flex: 1,
    backgroundColor: '#050608',
    borderRadius: 22,
    overflow: 'hidden',
    padding: 14,
    justifyContent: 'space-between',
  },
  espressoHalfCard: {
    flex: 1,
    borderRadius: 22,
    overflow: 'hidden',
    padding: 14,
    justifyContent: 'space-between',
  },
  halfCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  halfIconBadgeSky: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(125, 211, 252, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfIconBadgeAmber: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(253, 230, 138, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfPctText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#BAE6FD',
  },
  halfHeroSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    lineHeight: 34,
    color: '#FFFFFF',
    zIndex: 2,
  },
  halfUnitSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.72)',
  },
  halfLabelTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#FFFFFF',
    marginTop: 2,
    zIndex: 2,
  },
  halfSubMuted: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: 'rgba(255, 255, 255, 0.68)',
    zIndex: 2,
  },
  halfActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingVertical: 7,
    zIndex: 2,
  },
  halfActionPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#050608',
  },
  halfActionDarkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 999,
    paddingVertical: 7,
  },
  halfActionDarkPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  // Ivory Medical Lab Vault Banner
  ivoryBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FAF7F2',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#E6DEC8',
    padding: 15,
  },
  ivoryIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6DEC8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ivoryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ivoryTitleSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 21,
    lineHeight: 24,
    color: '#111111',
  },
  ivoryGoalChip: {
    backgroundColor: '#EDE6D8',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  ivoryGoalChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: '#3F3F46',
  },
  ivorySubtitle: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#52525B',
    marginTop: 2,
  },
});

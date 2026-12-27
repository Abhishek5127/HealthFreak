import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  Extrapolation,
  SharedValue,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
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
  Coffee,
  Droplet,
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
/* Animated Ocean Tank Wave Layer for Hydration Card                          */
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
/* 1. Consistency & Streak Card (#FF5E1A Signature White-Framed Card)         */
/* -------------------------------------------------------------------------- */

export const ConsistencyProgressCard: React.FC<{
  data: ProgressAnalyticsBundle;
  isExpanded: boolean;
  onAskCoach: () => void;
}> = ({ data, isExpanded, onAskCoach }) => {
  const { consistency } = data;
  const visibleDots = consistency.days.slice(-7);
  const [selectedIdx, setSelectedIdx] = useState<number>(visibleDots.length - 1);
  const focusedDay = visibleDots[selectedIdx] || visibleDots[visibleDots.length - 1];

  return (
    <View style={styles.orangeFramedCard}>
      <View style={styles.orangeFramedHeader}>
        <View style={styles.headerBadgeRow}>
          <Flame size={15} color="#111111" fill="#111111" />
          <Text style={styles.orangeHeaderTitle}>Consistency</Text>
        </View>
        <View style={styles.darkChipOnOrange}>
          <Text style={styles.darkChipOnOrangeText}>
            {consistency.streakDays}d Streak
          </Text>
        </View>
      </View>

      {!isExpanded ? (
        <View style={styles.orangeBodyResting}>
          <View style={styles.orangeHeroBlock}>
            <Text style={styles.orangeHeroNum} numberOfLines={1} adjustsFontSizeToFit>
              {consistency.todayPct}%
            </Text>
            <Text style={styles.orangeSubCaption}>
              Today ({consistency.todayDone}/{consistency.todayTotal} sessions) · {consistency.periodAvgPct}% avg
            </Text>
          </View>

          <View style={styles.dotsStripRow}>
            {visibleDots.map((d) => {
              const active = d.pct > 0;
              return (
                <View key={d.dateIso} style={styles.dotCol}>
                  <View
                    style={[
                      styles.consistencyOrb,
                      active && styles.consistencyOrbActive,
                      d.pct >= 80 && styles.consistencyOrbFull,
                    ]}
                  />
                  <Text style={styles.dotColLabel}>{d.dayShort.slice(0, 1)}</Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : (
        <View style={styles.expandedWhiteInner}>
          <View style={styles.expandedMetricTopRow}>
            <View>
              <Text style={styles.lightEyebrow}>{data.horizon.subtitleTag}</Text>
              <Text style={styles.lightHeroSerif}>
                {consistency.periodAvgPct}% Average
              </Text>
            </View>
            <View style={styles.lightCountPill}>
              <Text style={styles.lightCountPillText}>
                {consistency.activeDaysCount}/{consistency.days.length} Active Days
              </Text>
            </View>
          </View>

          <View style={styles.interactiveDotsRow}>
            {visibleDots.map((d, idx) => {
              const active = idx === selectedIdx;
              const barH = Math.max(10, Math.round((d.pct / 100) * 52));
              return (
                <Pressable
                  key={d.dateIso}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    playWatchTickSound();
                    setSelectedIdx(idx);
                  }}
                  style={styles.interactiveDayCol}
                >
                  <View style={styles.dayBarTrackLight}>
                    <View
                      style={[
                        styles.dayBarFillOrange,
                        {
                          height: barH,
                          opacity: d.pct > 0 ? (active ? 1 : 0.65) : 0.16,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.dayBarLblLight,
                      active && styles.dayBarLblLightActive,
                    ]}
                  >
                    {d.dayShort.slice(0, 2)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.expandedFooterSplit}>
            <View style={{ flex: 1 }}>
              <Text style={styles.lightFocusedTitle}>
                {focusedDay ? `${focusedDay.dateLabel} · ${focusedDay.pct}%` : 'Today'}
              </Text>
              <Text style={styles.lightFocusedSub} numberOfLines={1}>
                {focusedDay?.completedCount || 0}/{focusedDay?.totalCount || 0} routine blocks completed
              </Text>
            </View>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                onAskCoach();
              }}
              style={({ pressed }) => [
                styles.obsidianActionPill,
                pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
              ]}
            >
              <Text style={styles.obsidianActionText}>Coach Review</Text>
              <ArrowUpRight size={13} color="#FFFFFF" strokeWidth={2.4} />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Activity & Steps Trajectory Card (Photo Card + Glowing Bezier Spline)   */
/* -------------------------------------------------------------------------- */

export const ActivityStepsProgressCard: React.FC<{
  width: number;
  data: ProgressAnalyticsBundle;
  isExpanded: boolean;
  onOpenDetailedLog: () => void;
}> = ({ width, data, isExpanded, onOpenDetailedLog }) => {
  const { activity } = data;
  const displaySeries = activity.series.slice(-14);
  const [selectedIdx, setSelectedIdx] = useState<number>(displaySeries.length - 1);
  const focusedPt = displaySeries[selectedIdx] || displaySeries[displaySeries.length - 1];

  const chartW = Math.max(196, width - 36);
  const chartH = isExpanded ? 74 : 58;
  const { linePath, areaPath, coords } = buildSmoothSpline(
    displaySeries.map((s) => s.steps),
    chartW,
    chartH,
    6,
    8,
    500
  );

  return (
    <View style={styles.obsidianCard}>
      <Image source={ROUTINE_ACTIVITY_BG} style={StyleSheet.absoluteFill} contentFit="cover" />
      <LinearGradient
        colors={['rgba(5,6,8,0.45)', 'rgba(5,6,8,0.68)', 'rgba(5,6,8,0.92)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.darkTopHeaderRow}>
        <View style={styles.headerBadgeRow}>
          <Zap size={14} color="#FF7B3D" fill="#FF7B3D" />
          <Text style={styles.darkCardLabel}>Activity Volume</Text>
        </View>
        <View style={styles.darkPillBadge}>
          <Text style={styles.darkPillText}>
            {activity.totalBurnKcal.toLocaleString()} kcal
          </Text>
        </View>
      </View>

      {!isExpanded ? (
        <View style={styles.darkBodyFill}>
          <View>
            <Text style={styles.darkHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
              {activity.avgSteps.toLocaleString()}
              <Text style={styles.darkHeroUnit}> /day</Text>
            </Text>
            <Text style={styles.darkSubMuted} numberOfLines={1}>
              {activity.totalSteps.toLocaleString()} steps · Peak {activity.bestDaySteps.toLocaleString()} ({activity.bestDayLabel})
            </Text>
          </View>

          <View pointerEvents="none" style={styles.svgWrapCenter}>
            <Svg width={chartW} height={chartH}>
              <Defs>
                <SvgLinearGradient id="actStepsGrad" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor="#FF7B3D" stopOpacity="0.44" />
                  <Stop offset="100%" stopColor="#FF7B3D" stopOpacity="0" />
                </SvgLinearGradient>
              </Defs>
              {areaPath ? <Path d={areaPath} fill="url(#actStepsGrad)" /> : null}
              {linePath ? (
                <Path
                  d={linePath}
                  stroke="#FF7B3D"
                  strokeWidth={2.8}
                  strokeLinecap="round"
                  fill="none"
                />
              ) : null}
              {coords.length > 0 ? (
                <SvgCircle
                  cx={coords[coords.length - 1].x}
                  cy={coords[coords.length - 1].y}
                  r={4.2}
                  fill="#FFFFFF"
                  stroke="#FF7B3D"
                  strokeWidth={2}
                />
              ) : null}
            </Svg>
          </View>
        </View>
      ) : (
        <View style={styles.darkExpandedBody}>
          <View style={styles.expandedMetricTopRow}>
            <View>
              <Text style={styles.darkEyebrow}>
                {focusedPt ? `${focusedPt.dateLabel} · ${focusedPt.dayShort}` : 'Today'}
              </Text>
              <Text style={styles.darkMediumSerif}>
                {(focusedPt?.steps || 0).toLocaleString()} steps
              </Text>
            </View>
            <View style={styles.darkStatChipRight}>
              <Text style={styles.darkStatChipLabel}>Period Total</Text>
              <Text style={styles.darkStatChipValue}>{activity.totalSteps.toLocaleString()}</Text>
            </View>
          </View>

          <View style={styles.barsStripDark}>
            {displaySeries.slice(-7).map((pt, sliceIdx) => {
              const actualIdx = Math.max(0, displaySeries.length - 7) + sliceIdx;
              const isSelected = actualIdx === selectedIdx;
              const pct = Math.min(100, Math.round((pt.steps / Math.max(1, activity.stepGoal)) * 100));
              const hPx = Math.max(10, Math.round((pct / 100) * 58));
              return (
                <Pressable
                  key={pt.dateIso}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    playWatchTickSound();
                    setSelectedIdx(actualIdx);
                  }}
                  style={styles.interactiveDayCol}
                >
                  <View style={styles.dayBarTrackDark}>
                    <View
                      style={[
                        styles.dayBarFillCoral,
                        {
                          height: hPx,
                          opacity: pt.steps > 0 ? (isSelected ? 1 : 0.6) : 0.16,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.dayBarLblDark, isSelected && styles.dayBarLblDarkActive]}>
                    {pt.dayShort.slice(0, 2)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.expandedFooterSplit}>
            <Text style={styles.darkSubMuted} numberOfLines={1}>
              {focusedPt?.kcal || 0} kcal burned · Goal {activity.stepGoal.toLocaleString()}
            </Text>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                onOpenDetailedLog();
              }}
              style={({ pressed }) => [
                styles.whiteActionPill,
                pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
              ]}
            >
              <Text style={styles.whiteActionPillText}>Detailed Log</Text>
              <ArrowUpRight size={13} color="#050608" strokeWidth={2.4} />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Sleep & Circadian Recovery Card (Midnight Observatory Card)             */
/* -------------------------------------------------------------------------- */

export const SleepProgressCard: React.FC<{
  data: ProgressAnalyticsBundle;
  isExpanded: boolean;
  onStartSleep: () => void;
  onWakeUp: () => void;
  onOpenSleepStats: () => void;
}> = ({ data, isExpanded, onStartSleep, onWakeUp, onOpenSleepStats }) => {
  const { sleep } = data;
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, sleep.nights.length - 1));
  const focusedNight = sleep.nights[selectedIdx] || sleep.nights[sleep.nights.length - 1];
  const heroDurText =
    sleep.lastNightDurationMin > 0
      ? formatMinutesAsHoursText(sleep.lastNightDurationMin)
      : formatMinutesAsHoursText(sleep.avgDurationMin);

  return (
    <LinearGradient
      colors={['#070B16', '#0E172A', '#131D33']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.obsidianCard}
    >
      <Image source={SLEEP_MOON_IMAGE} style={styles.sleepMoonArt} contentFit="contain" />

      <View style={styles.darkTopHeaderRow}>
        <View style={styles.headerBadgeRow}>
          <Moon size={14} color="#A7F3D0" />
          <Text style={styles.darkCardLabel}>Sleep &amp; Recovery</Text>
        </View>
        <View style={styles.emeraldPillBadge}>
          <Text style={styles.emeraldPillText}>
            {sleep.nightsLogged}/7 Nights
          </Text>
        </View>
      </View>

      {!isExpanded ? (
        <View style={styles.darkBodyFill}>
          <View>
            <Text style={styles.darkHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
              {sleep.isSleeping ? 'Sleeping' : heroDurText}
            </Text>
            <Text style={styles.darkSubMuted} numberOfLines={1}>
              {sleep.isSleeping
                ? 'Active overnight recovery session'
                : `${sleep.avgRecoveryScore}% avg recovery · Avg ${formatMinutesAsHoursText(sleep.avgDurationMin)}`}
            </Text>
          </View>

          <View style={styles.sleepBarsPreviewRow}>
            {sleep.nights.map((n) => {
              const barH = n.recoveryScore > 0 ? Math.max(8, Math.round((n.recoveryScore / 100) * 44)) : 6;
              return (
                <View key={n.dateIso} style={styles.dotCol}>
                  <View style={styles.sleepPreviewTrack}>
                    <View
                      style={[
                        styles.sleepPreviewFill,
                        {
                          height: barH,
                          opacity: n.durationMinutes > 0 ? 1 : 0.2,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.dayBarLblDark}>{n.dayLabel.slice(0, 1)}</Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : (
        <View style={styles.darkExpandedBody}>
          <View style={styles.expandedMetricTopRow}>
            <View>
              <Text style={styles.darkEyebrow}>
                {focusedNight ? `${focusedNight.dayLabel} · ${focusedNight.qualityLabel}` : 'Sleep'}
              </Text>
              <Text style={styles.darkMediumSerif}>
                {focusedNight && focusedNight.durationMinutes > 0
                  ? `${formatMinutesAsHoursText(focusedNight.durationMinutes)} · ${focusedNight.recoveryScore}%`
                  : 'No session logged'}
              </Text>
              <Text style={styles.darkSubMuted} numberOfLines={1}>
                {focusedNight?.windowLabel || 'Tap Going to Sleep to begin tracking'}
              </Text>
            </View>
          </View>

          <View style={styles.barsStripDark}>
            {sleep.nights.map((n, idx) => {
              const isSelected = idx === selectedIdx;
              const barH = n.recoveryScore > 0 ? Math.max(10, Math.round((n.recoveryScore / 100) * 52)) : 6;
              return (
                <Pressable
                  key={n.dateIso}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    playWatchTickSound();
                    setSelectedIdx(idx);
                  }}
                  style={styles.interactiveDayCol}
                >
                  <View style={styles.dayBarTrackDark}>
                    <View
                      style={[
                        styles.sleepBarFillMint,
                        {
                          height: barH,
                          opacity: n.durationMinutes > 0 ? (isSelected ? 1 : 0.55) : 0.16,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.dayBarLblDark, isSelected && styles.dayBarLblDarkActive]}>
                    {n.dayLabel.slice(0, 2)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.expandedFooterSplit}>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                if (sleep.isSleeping) onWakeUp();
                else onStartSleep();
              }}
              style={({ pressed }) => [
                styles.sleepTogglePill,
                sleep.isSleeping && styles.sleepTogglePillAwake,
                pressed && { opacity: 0.85 },
              ]}
            >
              {sleep.isSleeping ? (
                <Sun size={12} color="#111111" strokeWidth={2.5} />
              ) : (
                <Moon size={12} color="#FFFFFF" strokeWidth={2.3} />
              )}
              <Text
                style={[
                  styles.sleepToggleText,
                  sleep.isSleeping && { color: '#111111' },
                ]}
              >
                {sleep.isSleeping ? "I'm Awake" : 'Sleep Now'}
              </Text>
            </Pressable>

            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                onOpenSleepStats();
              }}
              style={({ pressed }) => [
                styles.whiteActionPill,
                pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
              ]}
            >
              <Text style={styles.whiteActionPillText}>Sleep Stats</Text>
              <ArrowUpRight size={13} color="#050608" strokeWidth={2.4} />
            </Pressable>
          </View>
        </View>
      )}
    </LinearGradient>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. Nutrition & Macro Intelligence Card (Botanical Deep Emerald Card)       */
/* -------------------------------------------------------------------------- */

export const NutritionProgressCard: React.FC<{
  data: ProgressAnalyticsBundle;
  isExpanded: boolean;
  onOpenDiary: () => void;
  onScanMeal: () => void;
}> = ({ data, isExpanded, onOpenDiary, onScanMeal }) => {
  const { nutrition } = data;
  const macroTotalG = Math.max(1, nutrition.avgProteinG + nutrition.avgCarbsG + nutrition.avgFatG);
  const pPct = Math.round((nutrition.avgProteinG / macroTotalG) * 100);
  const cPct = Math.round((nutrition.avgCarbsG / macroTotalG) * 100);
  const fPct = Math.max(0, 100 - pPct - cPct);

  return (
    <LinearGradient
      colors={['#09140E', '#10241A', '#162F22']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.obsidianCard}
    >
      <View style={styles.darkTopHeaderRow}>
        <View style={styles.headerBadgeRow}>
          <Utensils size={14} color="#86EFAC" />
          <Text style={styles.darkCardLabel}>Nutrition Intelligence</Text>
        </View>
        <View style={styles.emeraldPillBadge}>
          <Text style={styles.emeraldPillText}>{nutrition.coveragePct}% Logged</Text>
        </View>
      </View>

      {!isExpanded ? (
        <View style={styles.darkBodyFill}>
          <View>
            <Text style={styles.darkHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
              {nutrition.avgCalories.toLocaleString()}
              <Text style={styles.darkHeroUnit}> kcal</Text>
            </Text>
            <Text style={styles.darkSubMuted} numberOfLines={1}>
              {nutrition.daysTracked} tracked day{nutrition.daysTracked === 1 ? '' : 's'} · Protein {nutrition.avgProteinG}g / {nutrition.proteinTarget}g
            </Text>
          </View>

          <View style={styles.macroBarBlock}>
            <View style={styles.macroSplitBar}>
              <View style={[styles.macroSegProtein, { flex: Math.max(8, pPct) }]} />
              <View style={[styles.macroSegCarb, { flex: Math.max(8, cPct) }]} />
              <View style={[styles.macroSegFat, { flex: Math.max(8, fPct) }]} />
            </View>
            <View style={styles.macroLegendRow}>
              <Text style={styles.macroLegendText}>P {nutrition.avgProteinG}g</Text>
              <Text style={styles.macroLegendText}>C {nutrition.avgCarbsG}g</Text>
              <Text style={styles.macroLegendText}>F {nutrition.avgFatG}g</Text>
              <Text style={styles.macroLegendText}>Fib {nutrition.avgFiberG}g</Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.darkExpandedBody}>
          <View style={styles.macroStatGridDark}>
            <View style={styles.macroGridTileDark}>
              <Text style={styles.macroGridVal}>{nutrition.avgCalories}</Text>
              <Text style={styles.macroGridLbl}>Avg kcal</Text>
            </View>
            <View style={styles.macroGridTileDark}>
              <Text style={[styles.macroGridVal, { color: '#FF7B3D' }]}>
                {nutrition.avgProteinG}g
              </Text>
              <Text style={styles.macroGridLbl}>Protein</Text>
            </View>
            <View style={styles.macroGridTileDark}>
              <Text style={[styles.macroGridVal, { color: '#FACC15' }]}>
                {nutrition.avgCarbsG}g
              </Text>
              <Text style={styles.macroGridLbl}>Carbs</Text>
            </View>
            <View style={styles.macroGridTileDark}>
              <Text style={[styles.macroGridVal, { color: '#86EFAC' }]}>
                {nutrition.avgFiberG}g
              </Text>
              <Text style={styles.macroGridLbl}>Fiber</Text>
            </View>
          </View>

          <View style={styles.topFoodsBox}>
            <Text style={styles.darkEyebrow}>Top Logged Foods</Text>
            <Text style={styles.topFoodsText} numberOfLines={2}>
              {nutrition.topFoods.length > 0
                ? nutrition.topFoods.map((f) => `${f.name} (${f.proteinG}g P)`).join(' · ')
                : 'No meals logged yet — scan a meal with AI to unlock macro trends.'}
            </Text>
          </View>

          <View style={styles.expandedFooterSplit}>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                onScanMeal();
              }}
              style={({ pressed }) => [
                styles.sleepTogglePill,
                pressed && { opacity: 0.85 },
              ]}
            >
              <ScanLine size={12} color="#FFFFFF" strokeWidth={2.3} />
              <Text style={styles.sleepToggleText}>Scan Meal</Text>
            </Pressable>

            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                onOpenDiary();
              }}
              style={({ pressed }) => [
                styles.whiteActionPill,
                pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
              ]}
            >
              <Text style={styles.whiteActionPillText}>Food Diary</Text>
              <ArrowUpRight size={13} color="#050608" strokeWidth={2.4} />
            </Pressable>
          </View>
        </View>
      )}
    </LinearGradient>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Body Weight Trajectory Card (Dark Slate Editorial Bezier Curve)         */
/* -------------------------------------------------------------------------- */

export const WeightTrajectoryProgressCard: React.FC<{
  width: number;
  data: ProgressAnalyticsBundle;
  isExpanded: boolean;
  onSaveWeightKg: (kg: number) => void;
}> = ({ width, data, isExpanded, onSaveWeightKg }) => {
  const { weight } = data;
  const [draftState, setDraftState] = useState<{ baseKg: number; value: number } | null>(null);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);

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

  const chartW = Math.max(196, width - 36);
  const chartH = isExpanded ? 74 : 58;
  const { linePath, areaPath, coords } = buildSmoothSpline(
    weight.points.map((p) => p.weightKg),
    chartW,
    chartH,
    6,
    8,
    0.8
  );

  const handleAdjust = (delta: number) => {
    playWatchTickSound();
    setSavedNotice(false);
    const nextVal = Math.max(
      25,
      Math.min(250, Math.round((draftWeight + delta) * 10) / 10)
    );
    setDraftState({ baseKg: weight.currentKg, value: nextVal });
  };

  return (
    <View style={[styles.obsidianCard, { backgroundColor: '#0B0F17' }]}>
      <View style={styles.darkTopHeaderRow}>
        <View style={styles.headerBadgeRow}>
          <Scale size={14} color={accent} />
          <Text style={styles.darkCardLabel}>Weight Trajectory</Text>
        </View>
        <View style={[styles.darkPillBadge, { borderColor: `${accent}66` }]}>
          {isUp ? (
            <TrendingUp size={11} color={accent} />
          ) : isDown ? (
            <TrendingDown size={11} color={accent} />
          ) : null}
          <Text style={[styles.darkPillText, { color: accent }]}>{deltaLabel}</Text>
        </View>
      </View>

      {!isExpanded ? (
        <View style={styles.darkBodyFill}>
          <View>
            <Text style={styles.darkHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
              {weight.currentKg.toFixed(1)}
              <Text style={styles.darkHeroUnit}> kg</Text>
            </Text>
            <Text style={styles.darkSubMuted} numberOfLines={1}>
              Target {weight.targetKg.toFixed(1)} kg · {weight.loggedCount} check-in{weight.loggedCount === 1 ? '' : 's'}
            </Text>
          </View>

          <View pointerEvents="none" style={styles.svgWrapCenter}>
            <Svg width={chartW} height={chartH}>
              <Defs>
                <SvgLinearGradient id="wtProgGrad" x1="0" y1="0" x2="0" y2="1">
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
              {areaPath ? <Path d={areaPath} fill="url(#wtProgGrad)" /> : null}
              {linePath ? (
                <Path
                  d={linePath}
                  stroke={accent}
                  strokeWidth={2.8}
                  strokeLinecap="round"
                  fill="none"
                />
              ) : null}
              {coords.length > 0 ? (
                <SvgCircle
                  cx={coords[coords.length - 1].x}
                  cy={coords[coords.length - 1].y}
                  r={4.2}
                  fill="#FFFFFF"
                  stroke={accent}
                  strokeWidth={2}
                />
              ) : null}
            </Svg>
          </View>
        </View>
      ) : (
        <View style={styles.darkExpandedBody}>
          <View style={styles.expandedMetricTopRow}>
            <View>
              <Text style={styles.darkEyebrow}>Window Progression</Text>
              <Text style={styles.darkMediumSerif}>
                {weight.startKg.toFixed(1)} → {weight.currentKg.toFixed(1)} kg
              </Text>
              <Text style={styles.darkSubMuted}>Goal weight: {weight.targetKg.toFixed(1)} kg</Text>
            </View>
            <View style={styles.darkStatChipRight}>
              <Text style={styles.darkStatChipLabel}>Quick Weigh-In</Text>
              <Text style={styles.darkStatChipValue}>{draftWeight.toFixed(1)} kg</Text>
            </View>
          </View>

          <View style={styles.weightStepperRow}>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                handleAdjust(-0.5);
              }}
              style={styles.weightStepBtn}
            >
              <Text style={styles.weightStepBtnText}>-0.5</Text>
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                handleAdjust(-0.1);
              }}
              style={styles.weightStepIconBtn}
            >
              <Minus size={14} color="#FFFFFF" strokeWidth={2.4} />
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                handleAdjust(0.1);
              }}
              style={styles.weightStepIconBtn}
            >
              <Plus size={14} color="#FFFFFF" strokeWidth={2.4} />
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                handleAdjust(0.5);
              }}
              style={styles.weightStepBtn}
            >
              <Text style={styles.weightStepBtnText}>+0.5</Text>
            </Pressable>
          </View>

          <View style={styles.expandedFooterSplit}>
            <Text style={styles.darkSubMuted}>
              {savedNotice ? 'Saved to progress timeline ✓' : 'Synced across devices'}
            </Text>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onSaveWeightKg(draftWeight);
                setSavedNotice(true);
              }}
              style={({ pressed }) => [
                styles.whiteActionPill,
                pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
              ]}
            >
              <Text style={styles.whiteActionPillText}>
                {savedNotice ? 'Saved' : 'Log Today'}
              </Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 6. Hydration & Caffeine Load Card (Animated Rising Water Tank)             */
/* -------------------------------------------------------------------------- */

export const HydrationProgressCard: React.FC<{
  width: number;
  height: number;
  data: ProgressAnalyticsBundle;
  isExpanded: boolean;
  onLogWater: (amountMl: number) => void;
}> = ({ width, height, data, isExpanded, onLogWater }) => {
  const { hydration } = data;

  return (
    <View style={[styles.obsidianCard, { backgroundColor: '#050608' }]}>
      <HydrationWaveBackdrop width={width} height={height} pct={hydration.hydrationPct} />
      <LinearGradient
        colors={['rgba(5,6,8,0.55)', 'rgba(5,6,8,0.18)', 'rgba(5,6,8,0.52)']}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.darkTopHeaderRow}>
        <View style={styles.headerBadgeRow}>
          <Droplet size={14} color="#7DD3FC" fill="#7DD3FC" />
          <Text style={styles.darkCardLabel}>Hydration &amp; Caffeine</Text>
        </View>
        <View style={styles.skyPillBadge}>
          <Text style={styles.skyPillText}>{hydration.hydrationPct}% Goal</Text>
        </View>
      </View>

      {!isExpanded ? (
        <View style={styles.darkBodyFill}>
          <View>
            <Text style={styles.darkHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
              {hydration.todayLiters.toFixed(1)}
              <Text style={styles.darkHeroUnit}> L</Text>
            </Text>
            <Text style={styles.darkSubMuted} numberOfLines={1}>
              Target {hydration.targetLiters.toFixed(1)} L today
              {hydration.totalCaffeineMg > 0 ? ` · ${hydration.avgCaffeineMg}mg avg caffeine` : ''}
            </Text>
          </View>

          <View style={styles.waterQuickChipsRow}>
            <View style={styles.glassBadgeSoft}>
              <Coffee size={11} color="#FDE68A" />
              <Text style={styles.glassBadgeText}>
                {hydration.totalCaffeineMg > 0
                  ? `${hydration.totalCaffeineMg}mg in ${data.horizon.id}`
                  : 'Zero caffeine logged'}
              </Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.darkExpandedBody}>
          <View style={styles.expandedMetricTopRow}>
            <View>
              <Text style={styles.darkEyebrow}>Daily Cellular Fluid</Text>
              <Text style={styles.darkMediumSerif}>
                {hydration.waterLoggedMl.toLocaleString()} / {hydration.waterTargetMl.toLocaleString()} ml
              </Text>
              <Text style={styles.darkSubMuted}>
                {hydration.totalCaffeineMg > 0
                  ? `${hydration.totalCaffeineMg} mg caffeine across ${hydration.caffeineLoggedDays}d`
                  : 'No caffeine entries recorded in this window'}
              </Text>
            </View>
          </View>

          <View style={styles.expandedFooterSplit}>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onLogWater(250);
              }}
              style={({ pressed }) => [
                styles.sleepTogglePill,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Plus size={13} color="#FFFFFF" strokeWidth={2.5} />
              <Text style={styles.sleepToggleText}>250 ml</Text>
            </Pressable>

            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onLogWater(500);
              }}
              style={({ pressed }) => [
                styles.whiteActionPill,
                pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
              ]}
            >
              <Plus size={13} color="#050608" strokeWidth={2.5} />
              <Text style={styles.whiteActionPillText}>500 ml</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 7. Clinical & Lab Biomarkers Vault Card (Porcelain Ivory Editorial Card)   */
/* -------------------------------------------------------------------------- */

export const LabVaultProgressCard: React.FC<{
  data: ProgressAnalyticsBundle;
  isExpanded: boolean;
  onOpenLabReports: () => void;
}> = ({ data, isExpanded, onOpenLabReports }) => {
  const { labs } = data;
  const markers = ['HbA1c', 'Fasting Insulin', 'TSH', 'Vitamin D'];

  return (
    <View style={styles.ivoryVaultCard}>
      <View style={styles.ivoryHeaderRow}>
        <View style={styles.headerBadgeRow}>
          <FileText size={14} color="#FF5E1A" />
          <Text style={styles.ivoryCardLabel}>Medical &amp; Labs</Text>
        </View>
        <View style={styles.ivoryPill}>
          <Text style={styles.ivoryPillText}>{labs.goalLabel}</Text>
        </View>
      </View>

      {!isExpanded ? (
        <View style={styles.ivoryBodyResting}>
          <View>
            <Text style={styles.ivoryHeroSerif} numberOfLines={2}>
              Lab Reports Vault
            </Text>
            <Text style={styles.ivorySubText} numberOfLines={1}>
              AI clinical interpretations for bloodwork &amp; hormones
            </Text>
          </View>

          <View style={styles.biomarkerChipsWrap}>
            {markers.map((m) => (
              <View key={m} style={styles.biomarkerTagChip}>
                <Text style={styles.biomarkerTagText}>{m}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <View style={styles.ivoryExpandedBody}>
          <View style={styles.ivorySpecGrid}>
            <View style={styles.ivorySpecBox}>
              <Text style={styles.ivorySpecVal}>{labs.calorieTarget}</Text>
              <Text style={styles.ivorySpecLbl}>Target kcal</Text>
            </View>
            <View style={styles.ivorySpecBox}>
              <Text style={styles.ivorySpecVal}>{labs.proteinTargetG}g</Text>
              <Text style={styles.ivorySpecLbl}>Protein Goal</Text>
            </View>
            <View style={styles.ivorySpecBox}>
              <Text style={styles.ivorySpecVal} numberOfLines={1}>
                {labs.dietLabel}
              </Text>
              <Text style={styles.ivorySpecLbl}>Diet Pattern</Text>
            </View>
          </View>

          <Text style={styles.ivorySubText} numberOfLines={2}>
            {labs.conditionsList.length > 0
              ? `Tracked context: ${labs.conditionsList.join(', ')}`
              : `Skin profile: ${labs.skinTypeLabel} · Upload bloodwork PDF or labs for Coach Mack analysis.`}
          </Text>

          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              onOpenLabReports();
            }}
            style={({ pressed }) => [
              styles.obsidianActionPillFull,
              pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] },
            ]}
          >
            <Activity size={14} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.obsidianActionText}>Open Medical &amp; Lab Reports</Text>
            <ArrowUpRight size={14} color="#FFFFFF" strokeWidth={2.3} />
          </Pressable>
        </View>
      )}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Animated Tilted Card Wrapper (Mirroring Routine Deck Focus & Expand Feel)  */
/* -------------------------------------------------------------------------- */

interface AnimatedProgressDeckCardProps {
  index: number;
  tiltDeg: number;
  cardHeight: number;
  expandedHeight: number;
  expandedLiftY: number;
  cardStep: number;
  pushDownPx: number;
  scrollY: SharedValue<number>;
  expandProgress: SharedValue<number>;
  expandedAnchorSv: SharedValue<number>;
  isThisExpanded: boolean;
  onPress: () => void;
  children: React.ReactNode;
}

export const AnimatedProgressDeckCard: React.FC<AnimatedProgressDeckCardProps> = ({
  index,
  tiltDeg,
  cardHeight,
  expandedHeight,
  expandedLiftY,
  cardStep,
  pushDownPx,
  scrollY,
  expandProgress,
  expandedAnchorSv,
  isThisExpanded,
  onPress,
  children,
}) => {
  const slotStyle = useAnimatedStyle(() => ({
    height: cardStep,
    zIndex: isThisExpanded ? 40 : 1,
  }), [cardStep, isThisExpanded]);

  const cardWrapStyle = useAnimatedStyle(() => {
    const centerOffset = index * cardStep;
    const rel = (scrollY.value - centerOffset) / cardStep;

    const baseScale = interpolate(
      rel,
      [-1.35, -1, 0, 1, 1.35],
      [0.8, 0.87, 1.0, 0.89, 0.81],
      Extrapolation.CLAMP
    );
    const baseOpacity = interpolate(
      rel,
      [-1.5, -1, 0, 0.82, 1.15],
      [0.36, 0.96, 1.0, 0.42, 0.0],
      Extrapolation.CLAMP
    );
    const baseRotate = interpolate(
      rel,
      [-1, 0, 1],
      [-tiltDeg * 0.65, tiltDeg, tiltDeg * 0.35],
      Extrapolation.CLAMP
    );
    const baseTranslateY = interpolate(
      rel,
      [-1, 0, 1],
      [-12, 0, 16],
      Extrapolation.CLAMP
    );

    const p = expandProgress.value;
    const anchor = expandedAnchorSv.value;

    let scale = baseScale;
    let opacity = baseOpacity;
    let rotate = baseRotate;
    let translateY = baseTranslateY;
    let height = cardHeight;

    if (p > 0.001) {
      if (index === anchor) {
        scale = interpolate(p, [0, 1], [baseScale, 1.03], Extrapolation.CLAMP);
        rotate = interpolate(p, [0, 1], [baseRotate, 0], Extrapolation.CLAMP);
        translateY = interpolate(p, [0, 1], [baseTranslateY, expandedLiftY], Extrapolation.CLAMP);
        height = interpolate(p, [0, 1], [cardHeight, expandedHeight], Extrapolation.CLAMP);
        opacity = 1;
      } else if (index > anchor) {
        const extraPush = index === anchor + 1 ? pushDownPx : pushDownPx + 20;
        translateY = baseTranslateY + p * extraPush;
        scale = interpolate(p, [0, 1], [baseScale, Math.min(baseScale, 0.86)], Extrapolation.CLAMP);
        opacity = interpolate(p, [0, 1], [baseOpacity, Math.max(0.55, baseOpacity * 0.8)], Extrapolation.CLAMP);
      } else {
        translateY = baseTranslateY - p * 84;
        opacity = baseOpacity * (1 - p);
      }
    }

    return {
      height,
      opacity,
      transform: [
        { translateY },
        { scale },
        { rotate: `${rotate}deg` },
      ],
    };
  }, [cardHeight, cardStep, expandedHeight, expandedLiftY, index, pushDownPx, tiltDeg]);

  return (
    <Animated.View style={[styles.deckSlot, slotStyle]}>
      <Animated.View style={[styles.cardShadowFrame, cardWrapStyle]}>
        <Pressable onPress={onPress} style={styles.cardTapTarget}>
          {children}
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
};

/* -------------------------------------------------------------------------- */
/* Styles (Matching Routine Tactile Card Aesthetics)                          */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  deckSlot: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardShadowFrame: {
    width: '100%',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 10,
  },
  cardTapTarget: {
    flex: 1,
  },

  headerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  // Orange-framed Consistency Card
  orangeFramedCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 5,
    borderColor: '#FF5E1A',
    overflow: 'hidden',
  },
  orangeFramedHeader: {
    height: 40,
    backgroundColor: '#FF5E1A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  orangeHeaderTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14.5,
    color: '#111111',
  },
  darkChipOnOrange: {
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  darkChipOnOrangeText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#FFFFFF',
  },
  orangeBodyResting: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    justifyContent: 'space-between',
  },
  orangeHeroBlock: {
    alignItems: 'center',
  },
  orangeHeroNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 64,
    lineHeight: 66,
    letterSpacing: -1.5,
    color: '#111111',
  },
  orangeSubCaption: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11.5,
    color: '#6E7178',
    marginTop: 2,
    textAlign: 'center',
  },
  dotsStripRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  dotCol: {
    alignItems: 'center',
    gap: 4,
  },
  consistencyOrb: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#F3F4F6',
    borderWidth: 1.5,
    borderColor: '#E4E4E7',
  },
  consistencyOrbActive: {
    backgroundColor: '#FDBA74',
    borderColor: '#FF5E1A',
  },
  consistencyOrbFull: {
    backgroundColor: '#FF5E1A',
    borderColor: '#FF5E1A',
  },
  dotColLabel: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: '#71717A',
  },
  expandedWhiteInner: {
    flex: 1,
    paddingHorizontal: 15,
    paddingTop: 12,
    paddingBottom: 14,
    justifyContent: 'space-between',
  },
  expandedMetricTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  lightEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 14,
    color: '#71717A',
  },
  lightHeroSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 33,
    color: '#111111',
  },
  lightCountPill: {
    backgroundColor: '#FFF5F0',
    borderWidth: 1,
    borderColor: 'rgba(255, 94, 26, 0.28)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  lightCountPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#EA580C',
  },
  interactiveDotsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingVertical: 4,
  },
  interactiveDayCol: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  dayBarTrackLight: {
    width: 14,
    height: 54,
    borderRadius: 7,
    backgroundColor: '#F4F4F5',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  dayBarFillOrange: {
    width: '100%',
    borderRadius: 7,
    backgroundColor: '#FF5E1A',
  },
  dayBarLblLight: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: '#71717A',
  },
  dayBarLblLightActive: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#111111',
  },
  expandedFooterSplit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  lightFocusedTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12.5,
    color: '#111111',
  },
  lightFocusedSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: '#71717A',
  },
  obsidianActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
    flexShrink: 0,
  },
  obsidianActionPillFull: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  obsidianActionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  // Obsidian / Atmospheric Cards
  obsidianCard: {
    flex: 1,
    backgroundColor: '#0A0D10',
    borderRadius: 24,
    overflow: 'hidden',
    padding: 16,
    justifyContent: 'space-between',
  },
  darkTopHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  darkCardLabel: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  darkPillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  darkPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#FFFFFF',
  },
  emeraldPillBadge: {
    backgroundColor: 'rgba(74, 222, 128, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.34)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  emeraldPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#86EFAC',
  },
  skyPillBadge: {
    backgroundColor: 'rgba(125, 211, 252, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(125, 211, 252, 0.36)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  skyPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#BAE6FD',
  },
  darkBodyFill: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 10,
    zIndex: 2,
  },
  darkHeroSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 48,
    lineHeight: 50,
    letterSpacing: -1,
    color: '#FFFFFF',
  },
  darkHeroUnit: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 22,
    color: 'rgba(255, 255, 255, 0.72)',
  },
  darkSubMuted: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: 'rgba(255, 255, 255, 0.72)',
    marginTop: 2,
  },
  svgWrapCenter: {
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  darkExpandedBody: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 10,
    zIndex: 2,
  },
  darkEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.72)',
  },
  darkMediumSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    lineHeight: 31,
    color: '#FFFFFF',
  },
  darkStatChipRight: {
    alignItems: 'flex-end',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  darkStatChipLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    color: 'rgba(255, 255, 255, 0.65)',
  },
  darkStatChipValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12.5,
    color: '#FFFFFF',
  },
  barsStripDark: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingVertical: 4,
  },
  dayBarTrackDark: {
    width: 14,
    height: 58,
    borderRadius: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  dayBarFillCoral: {
    width: '100%',
    borderRadius: 7,
    backgroundColor: '#FF7B3D',
  },
  sleepBarFillMint: {
    width: '100%',
    borderRadius: 7,
    backgroundColor: '#6EE7B7',
  },
  dayBarLblDark: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: 'rgba(255, 255, 255, 0.56)',
  },
  dayBarLblDarkActive: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#FFFFFF',
  },
  whiteActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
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

  // Sleep Moon Card Extras
  sleepMoonArt: {
    position: 'absolute',
    right: -12,
    top: 26,
    width: 96,
    height: 96,
    opacity: 0.34,
  },
  sleepBarsPreviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 4,
  },
  sleepPreviewTrack: {
    width: 10,
    height: 46,
    borderRadius: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  sleepPreviewFill: {
    width: '100%',
    borderRadius: 5,
    backgroundColor: '#6EE7B7',
  },
  sleepTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  sleepTogglePillAwake: {
    backgroundColor: '#FDE047',
    borderColor: '#FDE047',
  },
  sleepToggleText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  // Nutrition Card Extras
  macroBarBlock: {
    gap: 7,
  },
  macroSplitBar: {
    height: 8,
    borderRadius: 4,
    flexDirection: 'row',
    overflow: 'hidden',
    gap: 2,
  },
  macroSegProtein: {
    backgroundColor: '#FF7B3D',
    borderRadius: 4,
  },
  macroSegCarb: {
    backgroundColor: '#FACC15',
    borderRadius: 4,
  },
  macroSegFat: {
    backgroundColor: '#86EFAC',
    borderRadius: 4,
  },
  macroLegendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  macroLegendText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  macroStatGridDark: {
    flexDirection: 'row',
    gap: 6,
  },
  macroGridTileDark: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    paddingVertical: 9,
    alignItems: 'center',
  },
  macroGridVal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14,
    color: '#FFFFFF',
  },
  macroGridLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    color: 'rgba(255, 255, 255, 0.65)',
    marginTop: 2,
  },
  topFoodsBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 12,
    padding: 10,
    gap: 3,
  },
  topFoodsText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
    color: 'rgba(255, 255, 255, 0.86)',
  },

  // Weight Stepper Extras
  weightStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  weightStepBtn: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 12,
    paddingVertical: 9,
    alignItems: 'center',
  },
  weightStepBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  weightStepIconBtn: {
    width: 44,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Water Extras
  waterQuickChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  glassBadgeSoft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  glassBadgeText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#FFFFFF',
  },

  // Ivory Vault Card (Medical & Labs)
  ivoryVaultCard: {
    flex: 1,
    backgroundColor: '#FAF7F2',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#E6DEC8',
    padding: 16,
    justifyContent: 'space-between',
  },
  ivoryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ivoryCardLabel: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#111111',
  },
  ivoryPill: {
    backgroundColor: '#EDE6D8',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  ivoryPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#3F3F46',
  },
  ivoryBodyResting: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 12,
  },
  ivoryHeroSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 37,
    letterSpacing: -0.5,
    color: '#111111',
  },
  ivorySubText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#52525B',
    marginTop: 4,
  },
  biomarkerChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  biomarkerTagChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E4DEC9',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  biomarkerTagText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#27272A',
  },
  ivoryExpandedBody: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 10,
  },
  ivorySpecGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  ivorySpecBox: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6DEC8',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  ivorySpecVal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#111111',
    textTransform: 'capitalize',
  },
  ivorySpecLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    color: '#71717A',
    marginTop: 2,
  },
});

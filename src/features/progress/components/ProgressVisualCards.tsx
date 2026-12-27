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
import type { ProgressThemePalette } from '../progressThemes';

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
  backColor: string;
  frontColor: string;
}> = ({ width, height, pct, backColor, frontColor }) => {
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
        <AnimatedPath animatedProps={backProps} fill={backColor} fillOpacity={0.34} />
        <AnimatedPath animatedProps={frontProps} fill={frontColor} fillOpacity={0.44} />
      </Svg>
    </View>
  );
};

function cardElevation(theme: ProgressThemePalette) {
  return {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: theme.cardShadowOpacity,
    shadowRadius: theme.cardShadowRadius,
    elevation: theme.isLightScreen ? 5 : 8,
  };
}

/* -------------------------------------------------------------------------- */
/* Structured Section Header                                                  */
/* -------------------------------------------------------------------------- */

export const ProgressSectionHeading: React.FC<{
  title: string;
  theme: ProgressThemePalette;
  actionLabel?: string;
  onActionPress?: () => void;
}> = ({ title, theme, actionLabel, onActionPress }) => (
  <View style={styles.sectionHeaderRow}>
    <Text style={[styles.sectionTitle, { color: theme.sectionTitleColor }]}>{title}</Text>
    {actionLabel && onActionPress ? (
      <Pressable
        onPress={onActionPress}
        hitSlop={8}
        style={({ pressed }) => [styles.sectionActionBtn, pressed && { opacity: 0.7 }]}
      >
        <Text style={[styles.sectionActionText, { color: theme.sectionActionColor }]}>
          {actionLabel}
        </Text>
        <ChevronRight size={14} color={theme.sectionActionColor} strokeWidth={2.3} />
      </Pressable>
    ) : null}
  </View>
);

/* -------------------------------------------------------------------------- */
/* 1. Hero Consistency & Streak Card                                          */
/* -------------------------------------------------------------------------- */

export const HeroConsistencyCard: React.FC<{
  data: ProgressAnalyticsBundle;
  theme: ProgressThemePalette;
  onAskCoach: () => void;
}> = ({ data, theme, onAskCoach }) => {
  const { consistency } = data;
  const visibleDots = consistency.days.slice(-7);
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, visibleDots.length - 1));
  const focusedDay = visibleDots[selectedIdx] || visibleDots[visibleDots.length - 1];

  const innerContent = (
    <View style={styles.orangeHeroContent}>
      {!theme.heroUseRibbon ? (
        <View style={styles.heroNonRibbonTopRow}>
          <View style={styles.badgeRow}>
            <Flame
              size={14}
              color={theme.id === 'botanical_green' ? '#FF715F' : '#FF5E1A'}
              fill={theme.id === 'botanical_green' ? '#FF715F' : '#FF5E1A'}
            />
            <Text style={[styles.nonRibbonEyebrow, { color: theme.heroBodyColor }]}>
              CONSISTENCY &amp; STREAK
            </Text>
          </View>
          <View style={[styles.obsidianChip, { backgroundColor: theme.heroBadgeBg, borderWidth: 1, borderColor: theme.heroBadgeBorder }]}>
            <Text style={[styles.obsidianChipText, { color: theme.heroBadgeNumColor }]}>
              {consistency.streakDays} Day{consistency.streakDays === 1 ? '' : 's'}
            </Text>
          </View>
        </View>
      ) : null}

      <View style={styles.heroSplitRow}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text style={[styles.heroHeadlineSerif, { color: theme.heroHeadlineColor }]}>
            {consistency.streakDays > 0
              ? `${consistency.streakDays}-Day Momentum`
              : 'Start Your Streak'}
          </Text>
          <Text style={[styles.heroBodyCopy, { color: theme.heroBodyColor }]}>
            {consistency.streakDays > 0
              ? `${consistency.activeDaysCount} active days in this ${data.horizon.days}d window · ${consistency.periodAvgPct}% avg adherence.`
              : "Complete today's core sessions to lock in day one."}
          </Text>
        </View>

        <View
          style={[
            styles.scoreSquareBadge,
            {
              backgroundColor: theme.heroBadgeBg,
              borderColor: theme.heroBadgeBorder,
            },
          ]}
        >
          <Text
            style={[styles.scoreHeroNum, { color: theme.heroBadgeNumColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {consistency.todayPct}%
          </Text>
          <Text style={[styles.scoreHeroLbl, { color: theme.heroBadgeLblColor }]}>TODAY</Text>
        </View>
      </View>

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
                    {
                      backgroundColor: filled
                        ? d.pct >= 80
                          ? theme.heroDotStrongBg
                          : theme.heroDotFilledBg
                        : theme.heroDotIdleBg,
                      borderColor: isSelected
                        ? theme.heroDotRingColor
                        : filled
                        ? theme.heroDotStrongBg
                        : theme.heroDotIdleBorder,
                      borderWidth: isSelected ? 2 : 1.5,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.orbLbl,
                    { color: theme.heroBodyColor },
                    isSelected && { fontFamily: Typography.fontFamilies.sansBold, color: theme.heroHeadlineColor },
                  ]}
                >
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
            { backgroundColor: theme.heroCtaBg },
            pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
          ]}
        >
          <Text style={[styles.obsidianActionText, { color: theme.heroCtaText }]}>Coach Review</Text>
          <ArrowUpRight size={13} color={theme.heroCtaText} strokeWidth={2.4} />
        </Pressable>
      </View>

      <Text style={[styles.focusedCaptionLight, { color: theme.heroBodyColor, borderTopColor: theme.heroFooterRuleColor }]}>
        {focusedDay
          ? `${focusedDay.dateLabel} · ${focusedDay.completedCount}/${focusedDay.totalCount} sessions (${focusedDay.pct}%)`
          : `${consistency.todayDone}/${consistency.todayTotal} sessions completed today`}
      </Text>
    </View>
  );

  return (
    <View style={cardElevation(theme)}>
      <View
        style={[
          styles.orangeHeroCard,
          {
            backgroundColor: theme.heroCardBg,
            borderColor: theme.heroBorderColor,
            borderWidth: theme.heroBorderWidth,
          },
        ]}
      >
        {theme.heroGradient ? (
          <LinearGradient
            colors={theme.heroGradient}
            start={{ x: 1, y: 1 }}
            end={{ x: 0, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}

        {theme.id === 'botanical_green' ? (
          <LinearGradient
            colors={['rgba(255, 113, 95, 0.20)', 'rgba(234, 214, 111, 0.08)', 'transparent']}
            start={{ x: 1, y: 1 }}
            end={{ x: 0.2, y: 0.1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}

        {theme.heroUseRibbon ? (
          <View style={[styles.orangeRibbonHeader, { backgroundColor: theme.heroRibbonBg }]}>
            <View style={styles.badgeRow}>
              <Flame
                size={15}
                color={theme.heroRibbonText}
                fill={theme.heroRibbonText}
              />
              <Text style={[styles.orangeRibbonTitle, { color: theme.heroRibbonText }]}>
                Consistency &amp; Streak
              </Text>
            </View>
            <View style={styles.obsidianChip}>
              <Text style={styles.obsidianChipText}>
                {consistency.streakDays} Day{consistency.streakDays === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
        ) : null}

        {innerContent}
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Activity & Burn Trajectory Card                                         */
/* -------------------------------------------------------------------------- */

export const ActivityTrendCard: React.FC<{
  cardWidth: number;
  data: ProgressAnalyticsBundle;
  theme: ProgressThemePalette;
  onOpenDetailedLog: () => void;
}> = ({ cardWidth, data, theme, onOpenDetailedLog }) => {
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
    <View style={cardElevation(theme)}>
      <View
        style={[
          styles.darkPhotoCard,
          {
            backgroundColor: theme.activityCardBg,
            borderColor: theme.activityBorderColor,
            borderWidth: theme.activityBorderWidth,
          },
        ]}
      >
        {theme.activityUsePhotoBg ? (
          <>
            <Image source={ROUTINE_ACTIVITY_BG} style={StyleSheet.absoluteFill} contentFit="cover" />
            <LinearGradient
              colors={['rgba(5,6,8,0.52)', 'rgba(5,6,8,0.74)', 'rgba(5,6,8,0.94)']}
              locations={[0, 0.42, 1]}
              style={StyleSheet.absoluteFill}
            />
          </>
        ) : null}

        <View style={styles.darkHeaderRow}>
          <View>
            <Text
              style={[styles.darkMetricHuge, { color: theme.activityTextPrimary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {activity.todaySteps.toLocaleString()}
              <Text style={[styles.darkMetricUnit, { color: theme.activityTextMuted }]}> today</Text>
            </Text>
            <Text style={[styles.darkSubLine, { color: theme.activityTextMuted }]}>
              {activity.totalSteps.toLocaleString()} steps total · Avg {activity.avgSteps.toLocaleString()}/day
            </Text>
          </View>
          <View
            style={[
              styles.coralDarkPill,
              {
                backgroundColor: theme.activityPillBg,
                borderColor: theme.activityPillBorder,
              },
            ]}
          >
            <Zap size={12} color={theme.activityStroke} fill={theme.activityStroke} />
            <Text style={[styles.coralDarkPillText, { color: theme.activityPillText }]}>
              {activity.totalBurnKcal.toLocaleString()} kcal
            </Text>
          </View>
        </View>

        <View style={styles.chartCenterBox}>
          <Svg width={chartW} height={chartH}>
            <Defs>
              <SvgLinearGradient id={`actStructGrad_${theme.id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={theme.activityStroke} stopOpacity="0.42" />
                <Stop offset="100%" stopColor={theme.activityStroke} stopOpacity="0" />
              </SvgLinearGradient>
            </Defs>
            {areaPath ? <Path d={areaPath} fill={`url(#actStructGrad_${theme.id})`} /> : null}
            {linePath ? (
              <Path
                d={linePath}
                stroke={theme.activityStroke}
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
                  stroke={theme.activityStroke}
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
                style={[
                  styles.miniDayChipDark,
                  { backgroundColor: isSel ? theme.activityChipActiveBg : theme.activityChipBg },
                ]}
              >
                <Text
                  style={[
                    styles.miniDayChipText,
                    {
                      color: isSel ? theme.activityChipActiveText : theme.activityChipText,
                      fontFamily: isSel
                        ? Typography.fontFamilies.sansBold
                        : Typography.fontFamilies.sansSemiBold,
                    },
                  ]}
                >
                  {pt.dayShort.slice(0, 2)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.cardBottomActionBar, { borderTopColor: theme.activityRuleColor }]}>
          <Text style={[styles.darkSubLine, { color: theme.activityTextMuted }]} numberOfLines={1}>
            {focusedPt
              ? `${focusedPt.dateLabel}: ${focusedPt.steps.toLocaleString()} steps · ${focusedPt.kcal} kcal`
              : `Peak ${activity.bestDaySteps.toLocaleString()} (${activity.bestDayLabel})`}
          </Text>
          <Pressable
            onPress={onOpenDetailedLog}
            style={({ pressed }) => [
              styles.whiteActionPill,
              { backgroundColor: theme.activityCtaBg },
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={[styles.whiteActionPillText, { color: theme.activityCtaText }]}>
              Detailed Log
            </Text>
            <ArrowUpRight size={13} color={theme.activityCtaText} strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Nutrition & Macro Intelligence Card                                     */
/* -------------------------------------------------------------------------- */

export const NutritionInsightsCard: React.FC<{
  data: ProgressAnalyticsBundle;
  theme: ProgressThemePalette;
  onOpenDiary: () => void;
  onScanMeal: () => void;
}> = ({ data, theme, onOpenDiary, onScanMeal }) => {
  const { nutrition } = data;
  const macroTotalG = Math.max(1, nutrition.avgProteinG + nutrition.avgCarbsG + nutrition.avgFatG);
  const pPct = Math.round((nutrition.avgProteinG / macroTotalG) * 100);
  const cPct = Math.round((nutrition.avgCarbsG / macroTotalG) * 100);
  const fPct = Math.max(0, 100 - pPct - cPct);

  const ruleColor = theme.id === 'swiss_print' ? '#E4E4E7' : 'rgba(255, 255, 255, 0.1)';
  const topFoodPanelBg =
    theme.id === 'swiss_print' ? '#F4F4F5' : 'rgba(255, 255, 255, 0.07)';

  return (
    <View style={cardElevation(theme)}>
      <LinearGradient
        colors={theme.nutritionGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.darkGradientCard,
          {
            borderColor: theme.nutritionBorderColor,
            borderWidth: theme.nutritionBorderWidth,
          },
        ]}
      >
        <View style={styles.darkHeaderRow}>
          <View>
            <Text
              style={[styles.darkMetricHuge, { color: theme.nutritionTextPrimary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {nutrition.avgCalories.toLocaleString()}
              <Text style={[styles.darkMetricUnit, { color: theme.nutritionTextMuted }]}>
                {' '}
                kcal/day
              </Text>
            </Text>
            <Text style={[styles.darkSubLine, { color: theme.nutritionTextMuted }]}>
              {nutrition.daysTracked > 0
                ? `${nutrition.daysTracked} day${nutrition.daysTracked > 1 ? 's' : ''} verified in ${data.horizon.days}d window`
                : 'Log meals with AI scanner to unlock nutrition trends'}
            </Text>
          </View>
          <View
            style={[
              styles.emeraldDarkPill,
              {
                backgroundColor: theme.nutritionBadgeBg,
                borderColor: theme.nutritionBadgeBorder,
              },
            ]}
          >
            <Utensils size={11} color={theme.nutritionBadgeText} />
            <Text style={[styles.emeraldDarkPillText, { color: theme.nutritionBadgeText }]}>
              {nutrition.coveragePct}% Logged
            </Text>
          </View>
        </View>

        <View style={styles.macroTilesRow}>
          <View
            style={[
              styles.macroTileBox,
              {
                backgroundColor: theme.nutritionTileBg,
                borderColor: theme.nutritionTileBorder,
                borderWidth: theme.nutritionTileBorder === 'transparent' ? 0 : 1,
              },
            ]}
          >
            <Text style={[styles.macroTileVal, { color: theme.nutritionTextPrimary }]}>
              {nutrition.avgCalories}
            </Text>
            <Text style={[styles.macroTileLbl, { color: theme.nutritionTextMuted }]}>Avg kcal</Text>
          </View>
          <View
            style={[
              styles.macroTileBox,
              {
                backgroundColor: theme.nutritionTileBg,
                borderColor: theme.nutritionTileBorder,
                borderWidth: theme.nutritionTileBorder === 'transparent' ? 0 : 1,
              },
            ]}
          >
            <Text style={[styles.macroTileVal, { color: theme.nutritionProteinColor }]}>
              {nutrition.avgProteinG}g
            </Text>
            <Text style={[styles.macroTileLbl, { color: theme.nutritionTextMuted }]}>Protein</Text>
          </View>
          <View
            style={[
              styles.macroTileBox,
              {
                backgroundColor: theme.nutritionTileBg,
                borderColor: theme.nutritionTileBorder,
                borderWidth: theme.nutritionTileBorder === 'transparent' ? 0 : 1,
              },
            ]}
          >
            <Text style={[styles.macroTileVal, { color: theme.nutritionCarbsColor }]}>
              {nutrition.avgCarbsG}g
            </Text>
            <Text style={[styles.macroTileLbl, { color: theme.nutritionTextMuted }]}>Carbs</Text>
          </View>
          <View
            style={[
              styles.macroTileBox,
              {
                backgroundColor: theme.nutritionTileBg,
                borderColor: theme.nutritionTileBorder,
                borderWidth: theme.nutritionTileBorder === 'transparent' ? 0 : 1,
              },
            ]}
          >
            <Text style={[styles.macroTileVal, { color: theme.nutritionFiberColor }]}>
              {nutrition.avgFiberG}g
            </Text>
            <Text style={[styles.macroTileLbl, { color: theme.nutritionTextMuted }]}>Fiber</Text>
          </View>
        </View>

        <View style={styles.macroSplitBar}>
          <View style={{ backgroundColor: theme.nutritionProteinColor, borderRadius: 4, flex: Math.max(8, pPct) }} />
          <View style={{ backgroundColor: theme.nutritionCarbsColor, borderRadius: 4, flex: Math.max(8, cPct) }} />
          <View style={{ backgroundColor: theme.nutritionFiberColor, borderRadius: 4, flex: Math.max(8, fPct) }} />
        </View>

        <View style={[styles.topFoodsPanel, { backgroundColor: topFoodPanelBg }]}>
          <Text style={[styles.eyebrowItalicLight, { color: theme.nutritionTextMuted }]}>
            Top Logged Foods
          </Text>
          <Text style={[styles.topFoodsLine, { color: theme.nutritionTextPrimary }]} numberOfLines={2}>
            {nutrition.topFoods.length > 0
              ? nutrition.topFoods.map((f) => `${f.name} (${f.proteinG}g P)`).join(' · ')
              : 'No foods logged yet. Tap Scan Meal to log your first dish.'}
          </Text>
        </View>

        <View style={[styles.cardBottomActionBar, { borderTopColor: ruleColor }]}>
          <Pressable
            onPress={onScanMeal}
            style={({ pressed }) => [
              styles.glassPillBtn,
              {
                backgroundColor: theme.nutritionSecondaryCtaBg,
                borderColor: theme.nutritionSecondaryCtaBorder,
              },
              pressed && { opacity: 0.85 },
            ]}
          >
            <ScanLine size={13} color={theme.nutritionSecondaryCtaText} strokeWidth={2.2} />
            <Text style={[styles.glassPillBtnText, { color: theme.nutritionSecondaryCtaText }]}>
              Scan Meal
            </Text>
          </Pressable>

          <Pressable
            onPress={onOpenDiary}
            style={({ pressed }) => [
              styles.whiteActionPill,
              { backgroundColor: theme.nutritionPrimaryCtaBg },
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={[styles.whiteActionPillText, { color: theme.nutritionPrimaryCtaText }]}>
              Food Diary
            </Text>
            <ArrowUpRight size={13} color={theme.nutritionPrimaryCtaText} strokeWidth={2.4} />
          </Pressable>
        </View>
      </LinearGradient>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. 7-Night Sleep & Recovery Observatory Card                               */
/* -------------------------------------------------------------------------- */

export const SleepRecoveryCard: React.FC<{
  data: ProgressAnalyticsBundle;
  theme: ProgressThemePalette;
  onStartSleep: () => void;
  onWakeUp: () => void;
  onOpenSleepStats: () => void;
}> = ({ data, theme, onStartSleep, onWakeUp, onOpenSleepStats }) => {
  const { sleep } = data;
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, sleep.nights.length - 1));
  const focusedNight = sleep.nights[selectedIdx] || sleep.nights[sleep.nights.length - 1];

  const ruleColor = theme.id === 'swiss_print' ? '#E2E8F0' : 'rgba(255, 255, 255, 0.1)';
  const panelBg = theme.id === 'swiss_print' ? '#F1F5F9' : 'rgba(255, 255, 255, 0.07)';

  return (
    <View style={cardElevation(theme)}>
      <LinearGradient
        colors={theme.sleepGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.darkGradientCard,
          {
            borderColor: theme.sleepBorderColor,
            borderWidth: theme.sleepBorderWidth,
          },
        ]}
      >
        {theme.sleepShowMoonWatermark ? (
          <Image source={SLEEP_MOON_IMAGE} style={styles.sleepMoonWatermark} contentFit="contain" />
        ) : null}

        <View style={styles.darkHeaderRow}>
          <View>
            <Text
              style={[styles.darkMetricHuge, { color: theme.sleepTextPrimary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {sleep.isSleeping
                ? 'Sleeping'
                : formatMinutesAsHoursText(sleep.lastNightDurationMin || sleep.avgDurationMin)}
            </Text>
            <Text style={[styles.darkSubLine, { color: theme.sleepTextMuted }]}>
              {sleep.isSleeping
                ? 'Active overnight tracking session'
                : `${sleep.avgRecoveryScore}% avg recovery · ${sleep.nightsLogged}/7 nights logged`}
            </Text>
          </View>
          <View
            style={[
              styles.emeraldDarkPill,
              {
                backgroundColor: theme.sleepBadgeBg,
                borderColor: theme.sleepBadgeBorder,
              },
            ]}
          >
            <Moon size={11} color={theme.sleepBadgeText} />
            <Text style={[styles.emeraldDarkPillText, { color: theme.sleepBadgeText }]}>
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
                <View style={[styles.sleepBarTrack, { backgroundColor: theme.sleepBarTrackBg }]}>
                  <View
                    style={[
                      styles.sleepBarFill,
                      {
                        backgroundColor: theme.sleepBarFillColor,
                        height: barH,
                        opacity: n.durationMinutes > 0 ? (isSel ? 1 : 0.56) : 0.16,
                      },
                    ]}
                  />
                </View>
                <Text
                  style={[
                    styles.sleepBarDayLbl,
                    { color: theme.sleepTextMuted },
                    isSel && {
                      fontFamily: Typography.fontFamilies.sansBold,
                      color: theme.sleepTextPrimary,
                    },
                  ]}
                >
                  {n.dayLabel.slice(0, 2)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.topFoodsPanel, { backgroundColor: panelBg }]}>
          <Text style={[styles.eyebrowItalicLight, { color: theme.sleepTextMuted }]}>
            {focusedNight
              ? `${focusedNight.dayLabel} · ${focusedNight.qualityLabel}`
              : 'Circadian Window'}
          </Text>
          <Text style={[styles.topFoodsLine, { color: theme.sleepTextPrimary }]} numberOfLines={1}>
            {focusedNight && focusedNight.durationMinutes > 0
              ? `${formatMinutesAsHoursText(focusedNight.durationMinutes)} · ${focusedNight.recoveryScore}% recovery · ${focusedNight.windowLabel}`
              : 'No sleep logged for this night yet.'}
          </Text>
        </View>

        <View style={[styles.cardBottomActionBar, { borderTopColor: ruleColor }]}>
          <Pressable
            onPress={() => (sleep.isSleeping ? onWakeUp() : onStartSleep())}
            style={({ pressed }) => [
              styles.glassPillBtn,
              {
                backgroundColor: sleep.isSleeping ? '#FDE047' : theme.sleepToggleBg,
                borderColor: sleep.isSleeping ? '#FDE047' : theme.sleepToggleBorder,
              },
              pressed && { opacity: 0.85 },
            ]}
          >
            {sleep.isSleeping ? (
              <Sun size={13} color="#111111" strokeWidth={2.4} />
            ) : (
              <Moon size={13} color={theme.sleepToggleText} strokeWidth={2.2} />
            )}
            <Text
              style={[
                styles.glassPillBtnText,
                { color: sleep.isSleeping ? '#111111' : theme.sleepToggleText },
              ]}
            >
              {sleep.isSleeping ? "I'm Awake" : 'Going to Sleep'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onOpenSleepStats}
            style={({ pressed }) => [
              styles.whiteActionPill,
              { backgroundColor: theme.sleepCtaBg },
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={[styles.whiteActionPillText, { color: theme.sleepCtaText }]}>
              Sleep Stats
            </Text>
            <ArrowUpRight size={13} color={theme.sleepCtaText} strokeWidth={2.4} />
          </Pressable>
        </View>
      </LinearGradient>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Weight Trajectory Card                                                  */
/* -------------------------------------------------------------------------- */

export const WeightTrendCard: React.FC<{
  cardWidth: number;
  data: ProgressAnalyticsBundle;
  theme: ProgressThemePalette;
  onSaveWeightKg: (kg: number) => void;
}> = ({ cardWidth, data, theme, onSaveWeightKg }) => {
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
    Math.abs(weight.deltaKg) <= 0.05
      ? theme.weightNeutralColor
      : onTrack
      ? theme.weightGoodColor
      : theme.weightWarnColor;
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
    const nextVal = Math.max(25, Math.min(250, Math.round((draftWeight + delta) * 10) / 10));
    setDraftState({ baseKg: weight.currentKg, value: nextVal });
  };

  const ruleColor = theme.id === 'swiss_print' ? '#E4E4E7' : 'rgba(255, 255, 255, 0.1)';

  return (
    <View style={cardElevation(theme)}>
      <View
        style={[
          styles.darkGradientCard,
          {
            backgroundColor: theme.weightCardBg,
            borderColor: theme.weightBorderColor,
            borderWidth: theme.weightBorderWidth,
          },
        ]}
      >
        <View style={styles.darkHeaderRow}>
          <View>
            <Text
              style={[styles.darkMetricHuge, { color: theme.weightTextPrimary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {weight.currentKg.toFixed(1)}
              <Text style={[styles.darkMetricUnit, { color: theme.weightTextMuted }]}> kg</Text>
            </Text>
            <Text style={[styles.darkSubLine, { color: theme.weightTextMuted }]}>
              Start {weight.startKg.toFixed(1)} kg → Goal {weight.targetKg.toFixed(1)} kg · {weight.loggedCount} check-ins
            </Text>
          </View>
          <View
            style={[
              styles.coralDarkPill,
              {
                borderColor: `${accent}66`,
                backgroundColor: theme.id === 'swiss_print' ? '#FFFFFF' : 'rgba(255,255,255,0.08)',
              },
            ]}
          >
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
              <SvgLinearGradient id={`wtStructGrad_${theme.id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={accent} stopOpacity="0.36" />
                <Stop offset="100%" stopColor={accent} stopOpacity="0" />
              </SvgLinearGradient>
            </Defs>
            <Line
              x1={0}
              y1={chartH * 0.5}
              x2={chartW}
              y2={chartH * 0.5}
              stroke={theme.weightGridLineColor}
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            {areaPath ? <Path d={areaPath} fill={`url(#wtStructGrad_${theme.id})`} /> : null}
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

        <View style={[styles.weightLogFooterRow, { borderTopColor: ruleColor }]}>
          <View style={[styles.weightStepperPill, { backgroundColor: theme.weightStepperBg }]}>
            <Pressable
              onPress={() => adjustWeight(-0.1)}
              style={[styles.stepCircleBtn, { backgroundColor: theme.weightStepBtnBg }]}
            >
              <Minus size={13} color={theme.weightTextPrimary} strokeWidth={2.5} />
            </Pressable>
            <Text style={[styles.stepReadoutText, { color: theme.weightTextPrimary }]}>
              {draftWeight.toFixed(1)} kg
            </Text>
            <Pressable
              onPress={() => adjustWeight(0.1)}
              style={[styles.stepCircleBtn, { backgroundColor: theme.weightStepBtnBg }]}
            >
              <Plus size={13} color={theme.weightTextPrimary} strokeWidth={2.5} />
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
              { backgroundColor: theme.weightCtaBg },
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={[styles.whiteActionPillText, { color: theme.weightCtaText }]}>
              {savedFlag ? 'Saved ✓' : 'Log Today'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 6. Two-Column Biomarker Row (Animated Hydration Wave + Training/Caffeine)  */
/* -------------------------------------------------------------------------- */

export const BiomarkerPairRow: React.FC<{
  halfCardWidth: number;
  data: ProgressAnalyticsBundle;
  theme: ProgressThemePalette;
  onLogWater: (ml: number) => void;
  onOpenActivityDetail: () => void;
}> = ({ halfCardWidth, data, theme, onLogWater, onOpenActivityDetail }) => {
  const { hydration, activity } = data;
  const tileHeight = 198;

  return (
    <View style={styles.twoColRow}>
      {/* Left: Hydration Card with Animated Wave */}
      <View style={[cardElevation(theme), { width: halfCardWidth, height: tileHeight }]}>
        <View
          style={[
            styles.oceanHalfCard,
            {
              backgroundColor: theme.hydrationBg,
              borderColor: theme.hydrationBorderColor,
              borderWidth: theme.hydrationBorderWidth,
            },
          ]}
        >
          <HydrationWaveBackdrop
            width={halfCardWidth}
            height={tileHeight}
            pct={hydration.hydrationPct}
            backColor={theme.hydrationWaveBack}
            frontColor={theme.hydrationWaveFront}
          />
          {theme.id !== 'swiss_print' ? (
            <LinearGradient
              colors={['rgba(5,6,8,0.52)', 'rgba(5,6,8,0.12)', 'rgba(5,6,8,0.55)']}
              style={StyleSheet.absoluteFill}
            />
          ) : null}

          <View style={styles.halfCardTopRow}>
            <View style={[styles.halfIconBadgeSky, { backgroundColor: theme.hydrationIconCircleBg }]}>
              <Droplet size={15} color={theme.hydrationIconColor} fill={theme.hydrationIconColor} />
            </View>
            <Text style={[styles.halfPctText, { color: theme.hydrationTextPrimary }]}>
              {hydration.hydrationPct}%
            </Text>
          </View>

          <View>
            <Text
              style={[styles.halfHeroSerif, { color: theme.hydrationTextPrimary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {hydration.todayLiters.toFixed(1)}
              <Text style={[styles.halfUnitSerif, { color: theme.hydrationTextMuted }]}> L</Text>
            </Text>
            <Text style={[styles.halfLabelTitle, { color: theme.hydrationTextPrimary }]}>
              Hydration
            </Text>
            <Text style={[styles.halfSubMuted, { color: theme.hydrationTextMuted }]} numberOfLines={1}>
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
              { backgroundColor: theme.hydrationCtaBg },
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Plus size={12} color={theme.hydrationCtaText} strokeWidth={2.6} />
            <Text style={[styles.halfActionPillText, { color: theme.hydrationCtaText }]}>
              250 ml
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Right: Training Sessions & Caffeine Load */}
      <View style={[cardElevation(theme), { width: halfCardWidth, height: tileHeight }]}>
        <LinearGradient
          colors={theme.caffeineGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.espressoHalfCard,
            {
              borderColor: theme.caffeineBorderColor,
              borderWidth: theme.caffeineBorderWidth,
            },
          ]}
        >
          <View style={styles.halfCardTopRow}>
            <View style={[styles.halfIconBadgeAmber, { backgroundColor: theme.caffeineIconCircleBg }]}>
              {hydration.totalCaffeineMg > 0 ? (
                <Coffee size={15} color={theme.caffeineIconColor} />
              ) : (
                <Dumbbell size={15} color={theme.caffeineIconColor} />
              )}
            </View>
            <Text style={[styles.halfPctText, { color: theme.caffeineBadgeText }]}>
              {activity.workoutsCompletedCount} Done
            </Text>
          </View>

          <View>
            <Text
              style={[styles.halfHeroSerif, { color: theme.caffeineTextPrimary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {hydration.totalCaffeineMg > 0
                ? `${hydration.totalCaffeineMg}`
                : `${activity.activeMinutesTotal}`}
              <Text style={[styles.halfUnitSerif, { color: theme.caffeineTextMuted }]}>
                {hydration.totalCaffeineMg > 0 ? ' mg' : ' min'}
              </Text>
            </Text>
            <Text style={[styles.halfLabelTitle, { color: theme.caffeineTextPrimary }]}>
              {hydration.totalCaffeineMg > 0 ? 'Caffeine Load' : 'Active Time'}
            </Text>
            <Text style={[styles.halfSubMuted, { color: theme.caffeineTextMuted }]} numberOfLines={1}>
              {hydration.totalCaffeineMg > 0
                ? `${hydration.avgCaffeineMg}mg/day · ${activity.activeMinutesTotal}m active`
                : `${activity.workoutsCompletedCount} sessions in ${data.horizon.days}d`}
            </Text>
          </View>

          <Pressable
            onPress={onOpenActivityDetail}
            style={({ pressed }) => [
              styles.halfActionDarkPill,
              {
                backgroundColor: theme.caffeineCtaBg,
                borderColor: theme.caffeineCtaBorder,
              },
              pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Text style={[styles.halfActionDarkPillText, { color: theme.caffeineCtaText }]}>
              View Sessions
            </Text>
            <ArrowUpRight size={12} color={theme.caffeineCtaText} strokeWidth={2.3} />
          </Pressable>
        </LinearGradient>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* 7. Medical & Lab Reports Vault Banner                                      */
/* -------------------------------------------------------------------------- */

export const LabReportsVaultBanner: React.FC<{
  data: ProgressAnalyticsBundle;
  theme: ProgressThemePalette;
  onOpenLabReports: () => void;
}> = ({ data, theme, onOpenLabReports }) => {
  const { labs } = data;
  return (
    <View style={cardElevation(theme)}>
      <Pressable
        onPress={onOpenLabReports}
        style={({ pressed }) => [
          styles.ivoryBannerCard,
          {
            backgroundColor: theme.labsCardBg,
            borderColor: theme.labsBorderColor,
            borderWidth: theme.labsBorderWidth,
          },
          pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
        ]}
      >
        <View
          style={[
            styles.ivoryIconBadge,
            {
              backgroundColor: theme.labsIconBg,
              borderColor: theme.labsIconBorder,
            },
          ]}
        >
          <FileText size={19} color={theme.labsIconColor} strokeWidth={2.2} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.ivoryTitleRow}>
            <Text style={[styles.ivoryTitleSerif, { color: theme.labsTitleColor }]}>
              Medical &amp; Lab Reports
            </Text>
            <View style={[styles.ivoryGoalChip, { backgroundColor: theme.labsChipBg }]}>
              <Text style={[styles.ivoryGoalChipText, { color: theme.labsChipText }]}>
                {labs.goalLabel}
              </Text>
            </View>
          </View>
          <Text style={[styles.ivorySubtitle, { color: theme.labsSubColor }]} numberOfLines={2}>
            HbA1c, Fasting Insulin, TSH &amp; Vitamin D interpretations · {labs.calorieTarget} kcal /{' '}
            {labs.proteinTargetG}g P goal
          </Text>
        </View>
        <Activity size={17} color={theme.labsChevronColor} strokeWidth={2.1} />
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
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  // 1. Hero Consistency Card
  orangeHeroCard: {
    borderRadius: 24,
    overflow: 'hidden',
  },
  orangeRibbonHeader: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  orangeRibbonTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14,
  },
  heroNonRibbonTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: -2,
  },
  nonRibbonEyebrow: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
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
    letterSpacing: -0.3,
  },
  heroBodyCopy: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  scoreSquareBadge: {
    width: 78,
    height: 78,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  scoreHeroNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
  },
  scoreHeroLbl: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9,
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
  },
  orbLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
  },
  obsidianActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  obsidianActionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
  },
  focusedCaptionLight: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    borderTopWidth: 1,
    paddingTop: 9,
  },

  // Generic Analytical Cards
  darkPhotoCard: {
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
  },
  darkMetricUnit: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 18,
  },
  darkSubLine: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    marginTop: 2,
    flexShrink: 1,
  },
  coralDarkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  coralDarkPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
  },
  emeraldDarkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  emeraldDarkPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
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
    alignItems: 'center',
  },
  miniDayChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
  },
  cardBottomActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    paddingTop: 10,
    zIndex: 2,
  },
  whiteActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
    flexShrink: 0,
  },
  whiteActionPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
  },
  glassPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  glassPillBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
  },

  // Nutrition
  macroTilesRow: {
    flexDirection: 'row',
    gap: 7,
  },
  macroTileBox: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 9,
    alignItems: 'center',
  },
  macroTileVal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14.5,
  },
  macroTileLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    marginTop: 2,
  },
  macroSplitBar: {
    height: 7,
    borderRadius: 4,
    flexDirection: 'row',
    overflow: 'hidden',
    gap: 2,
  },
  topFoodsPanel: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
    zIndex: 2,
  },
  eyebrowItalicLight: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
  },
  topFoodsLine: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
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
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  sleepBarFill: {
    width: '100%',
    borderRadius: 7,
  },
  sleepBarDayLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
  },

  // Weight
  weightLogFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 10,
  },
  weightStepperPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  stepCircleBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepReadoutText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13,
    minWidth: 54,
    textAlign: 'center',
  },

  // 2-Col Biomarker Pair
  twoColRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  oceanHalfCard: {
    flex: 1,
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfIconBadgeAmber: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfPctText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
  },
  halfHeroSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    lineHeight: 34,
    zIndex: 2,
  },
  halfUnitSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
  },
  halfLabelTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    marginTop: 2,
    zIndex: 2,
  },
  halfSubMuted: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    zIndex: 2,
  },
  halfActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 999,
    paddingVertical: 7,
    zIndex: 2,
  },
  halfActionPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
  },
  halfActionDarkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 7,
  },
  halfActionDarkPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
  },

  // Lab Vault Banner
  ivoryBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 22,
    padding: 15,
  },
  ivoryIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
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
  },
  ivoryGoalChip: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  ivoryGoalChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
  },
  ivorySubtitle: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
});

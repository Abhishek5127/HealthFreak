import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, {
  Circle as SvgCircle,
  Defs,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
} from 'react-native-svg';
import { Check, Minus, Plus, RotateCcw, Scale, TrendingDown, TrendingUp } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import { playWatchTickSound } from '../../utils/watchTickSound';
import {
  TenDayWeightPoint,
  WeekCalorieDayEntry,
} from '../../services/weightRoutineStorage';

/* -------------------------------------------------------------------------- */
/* Weight Card 01: 10-Day Smooth Weight Line Graph + Direct Weight Logger     */
/* -------------------------------------------------------------------------- */

function buildSmoothSplinePaths(
  points: TenDayWeightPoint[],
  width: number,
  height: number,
  padX: number,
  padY: number
): {
  linePath: string;
  areaPath: string;
  coords: { x: number; y: number; weightKg: number; isLogged: boolean; dayShort: string }[];
  minW: number;
  maxW: number;
} {
  const weights = points.map((p) => p.weightKg);
  const rawMin = Math.min(...weights);
  const rawMax = Math.max(...weights);
  const span = Math.max(0.8, rawMax - rawMin);
  const minW = rawMin - span * 0.22;
  const maxW = rawMax + span * 0.22;

  const usableW = Math.max(10, width - padX * 2);
  const usableH = Math.max(10, height - padY * 2);

  const coords = points.map((pt, idx) => {
    const x = padX + (idx / Math.max(1, points.length - 1)) * usableW;
    const norm = (pt.weightKg - minW) / Math.max(0.2, maxW - minW);
    const y = padY + usableH * (1 - norm);
    return {
      x,
      y,
      weightKg: pt.weightKg,
      isLogged: pt.isLogged,
      dayShort: pt.dayShort,
    };
  });

  if (coords.length === 0) {
    return { linePath: '', areaPath: '', coords: [], minW, maxW };
  }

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

    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(
      1
    )} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const last = coords[coords.length - 1];
  const first = coords[0];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height.toFixed(
    1
  )} L ${first.x.toFixed(1)} ${height.toFixed(1)} Z`;

  return { linePath, areaPath, coords, minW, maxW };
}

interface WeightTrackerCardProps {
  width: number;
  routineDateKey: string;
  isExpanded: boolean;
  isGainGoal: boolean;
  targetWeightKg: number;
  tenDayPoints: TenDayWeightPoint[];
  loggedWeightToday: number | null;
  onSaveWeightKg: (weightKg: number) => void;
  onInputFocusChange?: (focused: boolean) => void;
}

export const WeightTrackerCardBody: React.FC<WeightTrackerCardProps> = ({
  width,
  routineDateKey,
  isExpanded,
  isGainGoal,
  targetWeightKg,
  tenDayPoints,
  loggedWeightToday,
  onSaveWeightKg,
  onInputFocusChange,
}) => {
  const latestPoint = tenDayPoints[tenDayPoints.length - 1];
  const firstPoint = tenDayPoints[0];
  const displayWeight = loggedWeightToday ?? latestPoint?.weightKg ?? 70;
  const startWeight = firstPoint?.weightKg ?? displayWeight;
  const delta10d = Math.round((displayWeight - startWeight) * 10) / 10;

  const contextKey = `${routineDateKey}_${displayWeight.toFixed(1)}`;
  const [draftState, setDraftState] = useState<{ key: string; value: string } | null>(
    null
  );
  const [savedContextKey, setSavedContextKey] = useState<string | null>(null);

  const draftInput =
    draftState && draftState.key === contextKey
      ? draftState.value
      : displayWeight.toFixed(1);
  const justSaved = isExpanded && savedContextKey === routineDateKey;

  const parsedDraft = parseFloat(draftInput.replace(',', '.'));
  const isValidDraft =
    Number.isFinite(parsedDraft) && parsedDraft >= 25 && parsedDraft <= 250;

  const isTrendingUp = delta10d > 0.05;
  const isTrendingDown = delta10d < -0.05;
  const isOnGoalDirection =
    (isGainGoal && isTrendingUp) || (!isGainGoal && isTrendingDown);
  const strokeAccent =
    Math.abs(delta10d) <= 0.05
      ? '#EAB308'
      : isOnGoalDirection
      ? '#4ADE80'
      : '#FB7185';

  const chartW = Math.max(204, width - 34);
  const chartH = isExpanded ? 74 : 62;
  const { linePath, areaPath, coords } = buildSmoothSplinePaths(
    tenDayPoints,
    chartW,
    chartH,
    8,
    10
  );

  const handleStep = (delta: number) => {
    playWatchTickSound();
    const base = isValidDraft ? parsedDraft : displayWeight;
    const next = Math.max(25, Math.min(250, Math.round((base + delta) * 10) / 10));
    setDraftState({ key: contextKey, value: next.toFixed(1) });
    setSavedContextKey(null);
  };

  const handleCommit = () => {
    if (!isValidDraft) return;
    playWatchTickSound();
    const clean = Math.round(parsedDraft * 10) / 10;
    onSaveWeightKg(clean);
    setDraftState(null);
    setSavedContextKey(routineDateKey);
  };

  const diffToGoal =
    targetWeightKg > 20 ? Math.round((targetWeightKg - displayWeight) * 10) / 10 : 0;
  const deltaSign = delta10d > 0 ? `+${delta10d.toFixed(1)}` : delta10d.toFixed(1);

  if (!isExpanded) {
    return (
      <View style={styles.wtRoot}>
        <View style={styles.topHeaderRow}>
          <View>
            <Text style={styles.wtHeroNum} numberOfLines={1} adjustsFontSizeToFit>
              {displayWeight.toFixed(1)}
              <Text style={styles.wtHeroUnit}> kg</Text>
            </Text>
          </View>

          <View style={[styles.wtDeltaPill, { borderColor: `${strokeAccent}55` }]}>
            {isTrendingUp ? (
              <TrendingUp size={11} color={strokeAccent} strokeWidth={2.4} />
            ) : isTrendingDown ? (
              <TrendingDown size={11} color={strokeAccent} strokeWidth={2.4} />
            ) : (
              <Scale size={11} color={strokeAccent} strokeWidth={2.3} />
            )}
            <Text style={[styles.wtDeltaText, { color: strokeAccent }]}>
              {deltaSign} kg · 10d
            </Text>
          </View>
        </View>

        <View pointerEvents="none" style={styles.svgCenterWrap}>
          <Svg width={chartW} height={chartH}>
            <Defs>
              <SvgLinearGradient id="wtAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={strokeAccent} stopOpacity="0.34" />
                <Stop offset="100%" stopColor={strokeAccent} stopOpacity="0" />
              </SvgLinearGradient>
            </Defs>
            {areaPath ? <Path d={areaPath} fill="url(#wtAreaGrad)" /> : null}
            {linePath ? (
              <Path
                d={linePath}
                stroke={strokeAccent}
                strokeWidth={2.8}
                strokeLinecap="round"
                fill="none"
              />
            ) : null}
            {coords.map((pt, idx) => {
              const isLast = idx === coords.length - 1;
              if (!pt.isLogged && !isLast) return null;
              return (
                <SvgCircle
                  key={idx}
                  cx={pt.x}
                  cy={pt.y}
                  r={isLast ? 4.5 : 2.8}
                  fill={isLast ? '#FFFFFF' : strokeAccent}
                  stroke={isLast ? strokeAccent : 'none'}
                  strokeWidth={isLast ? 2 : 0}
                />
              );
            })}
          </Svg>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.wtEyebrow} numberOfLines={1}>
            {loggedWeightToday !== null
              ? `Target ${targetWeightKg.toFixed(1)} kg · ${diffToGoal >= 0 ? `+${diffToGoal}` : diffToGoal} kg left`
              : `10-day curve · Tap to log today's kg`}
          </Text>
          <Text style={styles.cardTitleSerif}>Weight Tracker</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.wtRoot, styles.wtExpandedRoot]}>
      <View style={styles.expandedHeaderRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.wtSmallHero}>
            {displayWeight.toFixed(1)} kg
          </Text>
          <Text style={styles.wtSubCaption} numberOfLines={1}>
            Last 10 days ({firstPoint?.dayShort} – {latestPoint?.dayShort}) · {deltaSign} kg
          </Text>
        </View>

        <View style={styles.wtGoalChip}>
          <Text style={styles.wtGoalChipText} numberOfLines={1}>
            Goal {targetWeightKg.toFixed(1)} kg
          </Text>
        </View>
      </View>

      <View pointerEvents="none" style={styles.wtChartFrame}>
        <Svg width={chartW} height={chartH}>
          <Defs>
            <SvgLinearGradient id="wtAreaExpanded" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={strokeAccent} stopOpacity="0.38" />
              <Stop offset="100%" stopColor={strokeAccent} stopOpacity="0" />
            </SvgLinearGradient>
          </Defs>
          <Line
            x1={6}
            y1={chartH - 4}
            x2={chartW - 6}
            y2={chartH - 4}
            stroke="rgba(255,255,255,0.1)"
            strokeWidth={1}
          />
          {areaPath ? <Path d={areaPath} fill="url(#wtAreaExpanded)" /> : null}
          {linePath ? (
            <Path
              d={linePath}
              stroke={strokeAccent}
              strokeWidth={3}
              strokeLinecap="round"
              fill="none"
            />
          ) : null}
          {coords.map((pt, idx) => {
            const isLast = idx === coords.length - 1;
            return (
              <SvgCircle
                key={idx}
                cx={pt.x}
                cy={pt.y}
                r={isLast ? 4.8 : pt.isLogged ? 3.2 : 1.8}
                fill={
                  isLast
                    ? '#FFFFFF'
                    : pt.isLogged
                    ? strokeAccent
                    : 'rgba(255,255,255,0.28)'
                }
                stroke={isLast ? strokeAccent : 'none'}
                strokeWidth={isLast ? 2 : 0}
              />
            );
          })}
        </Svg>
        <View style={styles.wtAxisRow}>
          <Text style={styles.wtAxisLabel}>{firstPoint?.dayShort}</Text>
          <Text style={styles.wtAxisLabel}>10-day progression</Text>
          <Text style={styles.wtAxisLabel}>Selected day</Text>
        </View>
      </View>

      <View style={styles.wtInputGroup}>
        <View style={styles.wtEntryBar}>
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              handleStep(-0.1);
            }}
            style={({ pressed }) => [styles.wtStepBtn, pressed && { opacity: 0.78 }]}
            accessibilityLabel="Decrease weight by 0.1 kg"
          >
            <Minus size={14} color="#F8FAFC" strokeWidth={2.4} />
          </Pressable>

          <View style={styles.wtTextInputWrap}>
            <TextInput
              style={styles.wtTextInput}
              value={draftInput}
              onChangeText={(txt) => {
                setDraftState({
                  key: contextKey,
                  value: txt.replace(/[^0-9.,]/g, ''),
                });
                setSavedContextKey(null);
              }}
              onFocus={() => onInputFocusChange?.(true)}
              onBlur={() => onInputFocusChange?.(false)}
              onSubmitEditing={handleCommit}
              keyboardType="decimal-pad"
              returnKeyType="done"
              maxLength={6}
              placeholder="00.0"
              placeholderTextColor="rgba(248,250,252,0.34)"
            />
            <Text style={styles.wtUnitSuffix}>kg</Text>
          </View>

          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              handleStep(0.1);
            }}
            style={({ pressed }) => [styles.wtStepBtn, pressed && { opacity: 0.78 }]}
            accessibilityLabel="Increase weight by 0.1 kg"
          >
            <Plus size={14} color="#F8FAFC" strokeWidth={2.4} />
          </Pressable>
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            handleCommit();
          }}
          disabled={!isValidDraft}
          style={({ pressed }) => [
            styles.wtSaveBtn,
            justSaved && styles.wtSaveBtnSaved,
            !isValidDraft && { opacity: 0.45 },
            pressed && { opacity: 0.88 },
          ]}
        >
          {justSaved ? <Check size={14} color="#061A0E" strokeWidth={2.8} /> : null}
          <Text
            style={[styles.wtSaveBtnText, justSaved && styles.wtSaveBtnTextSaved]}
            numberOfLines={1}
          >
            {justSaved ? 'Weight Saved' : "Log Today's Weight"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Weight Card 02: Weekly Calorie Bank (Mon–Sun Carryover & Rebalancer)       */
/* -------------------------------------------------------------------------- */

interface WeeklyCalorieBankProps {
  isExpanded: boolean;
  isGainGoal: boolean;
  bankedDeltaKcal: number;
  weeklyBudgetKcal: number;
  rebalancedDailyTargetKcal: number;
  days: WeekCalorieDayEntry[];
  routineDateKey: string;
  onAdjustDayCalories: (dateIso: string, deltaKcal: number) => void;
  onResetDayAdjustment: (dateIso: string) => void;
}

export const WeeklyCalorieBankCardBody: React.FC<WeeklyCalorieBankProps> = ({
  isExpanded,
  isGainGoal,
  bankedDeltaKcal,
  weeklyBudgetKcal,
  rebalancedDailyTargetKcal,
  days,
  routineDateKey,
  onAdjustDayCalories,
  onResetDayAdjustment,
}) => {
  const [pickedDay, setPickedDay] = useState<{ anchor: string; iso: string } | null>(
    null
  );
  const inspectIso =
    pickedDay && pickedDay.anchor === routineDateKey ? pickedDay.iso : routineDateKey;

  const activeDay = days.find((d) => d.dateIso === inspectIso) || days[0];
  const dailyGoal = activeDay?.targetKcal || 2000;
  const maxBarKcal = Math.max(dailyGoal * 1.35, ...days.map((d) => d.consumedKcal), 2200);

  const isPositiveBank = bankedDeltaKcal >= 0;
  const accentColor = isPositiveBank ? '#15803D' : '#C2410C';
  const heroSignedText =
    bankedDeltaKcal > 0
      ? `+${bankedDeltaKcal}`
      : bankedDeltaKcal < 0
      ? `${bankedDeltaKcal}`
      : '0';

  const statusSummary = isGainGoal
    ? isPositiveBank
      ? 'Surplus on track'
      : `${Math.abs(bankedDeltaKcal)} kcal surplus gap`
    : isPositiveBank
    ? `${bankedDeltaKcal} kcal cheat cushion`
    : `${Math.abs(bankedDeltaKcal)} kcal over budget`;

  if (!isExpanded) {
    return (
      <View style={styles.bankRoot}>
        <View style={styles.topHeaderRow}>
          <Text
            style={[styles.bankHeroNum, { color: accentColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {heroSignedText}
          </Text>
          <View style={styles.bankGoalPill}>
            <Text style={styles.bankGoalPillText}>
              {isGainGoal ? 'Surplus Bank' : 'Deficit Bank'}
            </Text>
          </View>
        </View>

        <View style={styles.bankMiniBarsRow} pointerEvents="none">
          {days.map((d) => {
            const pct =
              d.consumedKcal > 0
                ? Math.max(16, Math.min(100, Math.round((d.consumedKcal / maxBarKcal) * 100)))
                : 10;
            const isGood = isGainGoal
              ? d.consumedKcal >= d.targetKcal * 0.92
              : d.consumedKcal <= d.targetKcal * 1.05;
            const barBg =
              d.consumedKcal === 0
                ? 'rgba(17,26,20,0.12)'
                : isGood
                ? '#15803D'
                : '#C2410C';

            return (
              <View key={d.dateIso} style={styles.bankMiniBarCol}>
                <View style={styles.bankMiniBarTrack}>
                  <View
                    style={[
                      styles.bankMiniBarFill,
                      { height: `${pct}%`, backgroundColor: barBg },
                    ]}
                  />
                </View>
                <Text style={styles.bankMiniDayLbl}>{d.dayLetter}</Text>
              </View>
            );
          })}
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.bankEyebrow} numberOfLines={1}>
            {statusSummary} · {weeklyBudgetKcal.toLocaleString()} wk goal
          </Text>
          <Text style={styles.bankHeading}>Calorie Bank</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.bankRoot, styles.bankExpandedRoot]}>
      <View style={styles.expandedHeaderRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.bankSmallHero, { color: accentColor }]} numberOfLines={1}>
            {heroSignedText} kcal Bank
          </Text>
          <Text style={styles.bankSubCaption} numberOfLines={1}>
            Rebalanced remaining days: {rebalancedDailyTargetKcal.toLocaleString()} kcal/day
          </Text>
        </View>
      </View>

      {/* Interactive 7-Day Mon–Sun Selector Chart */}
      <View style={styles.bankChartBox}>
        {days.map((d) => {
          const isSelected = d.dateIso === activeDay?.dateIso;
          const pct =
            d.consumedKcal > 0
              ? Math.max(16, Math.min(100, Math.round((d.consumedKcal / maxBarKcal) * 100)))
              : 10;
          const isGood = isGainGoal
            ? d.consumedKcal >= d.targetKcal * 0.92
            : d.consumedKcal <= d.targetKcal * 1.05;
          const fill =
            d.consumedKcal === 0
              ? 'rgba(17,26,20,0.14)'
              : isGood
              ? '#15803D'
              : '#C2410C';

          return (
            <Pressable
              key={d.dateIso}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                setPickedDay({ anchor: routineDateKey, iso: d.dateIso });
              }}
              style={[
                styles.bankDayHitCol,
                isSelected && styles.bankDayHitColActive,
              ]}
            >
              <View style={styles.bankExpandedBarTrack}>
                <View
                  style={[
                    styles.bankExpandedBarFill,
                    { height: `${pct}%`, backgroundColor: fill },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.bankExpandedDayLbl,
                  isSelected && styles.bankExpandedDayLblActive,
                ]}
              >
                {d.dayLetter}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Selected Day Readout */}
      {activeDay ? (
        <View style={styles.bankSelectedDayCard}>
          <Text style={styles.bankDayTitle}>
            {activeDay.dayLabel} · {activeDay.consumedKcal.toLocaleString()} /{' '}
            {activeDay.targetKcal.toLocaleString()} kcal
          </Text>
          <Text style={styles.bankDayNote} numberOfLines={1}>
            {activeDay.adjustmentKcal !== 0
              ? `Manual bank adjustment: ${
                  activeDay.adjustmentKcal > 0
                    ? `+${activeDay.adjustmentKcal}`
                    : activeDay.adjustmentKcal
                } kcal`
              : 'Tap below to adjust cheat meal or extra calories'}
          </Text>
        </View>
      ) : null}

      {/* Spacious Non-Squished Action Controls */}
      <View style={styles.bankActionsRow}>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            if (!activeDay) return;
            playWatchTickSound();
            onAdjustDayCalories(activeDay.dateIso, -200);
          }}
          style={({ pressed }) => [styles.bankActionBtn, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.bankActionBtnText} numberOfLines={1}>
            -200 kcal
          </Text>
        </Pressable>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            if (!activeDay) return;
            playWatchTickSound();
            onAdjustDayCalories(activeDay.dateIso, 250);
          }}
          style={({ pressed }) => [styles.bankActionBtn, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.bankActionBtnText} numberOfLines={1}>
            +250 kcal
          </Text>
        </Pressable>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            if (!activeDay) return;
            playWatchTickSound();
            onResetDayAdjustment(activeDay.dateIso);
          }}
          style={({ pressed }) => [
            styles.bankResetPillBtn,
            pressed && { opacity: 0.8 },
          ]}
          accessibilityLabel="Reset selected day adjustment"
        >
          <RotateCcw size={13} color="#111B14" strokeWidth={2.3} />
          <Text style={styles.bankResetPillText} numberOfLines={1}>
            Reset
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  topHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    paddingRight: 44,
  },
  expandedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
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

  // Card 1: Weight Tracker
  wtRoot: {
    flex: 1,
    backgroundColor: '#111318',
    borderRadius: 24,
    paddingHorizontal: 17,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  wtExpandedRoot: {
    paddingBottom: 12,
  },
  wtHeroNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 62,
    lineHeight: 62,
    letterSpacing: -1.6,
    color: '#F8FAFC',
  },
  wtHeroUnit: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 28,
    color: '#94A3B8',
  },
  wtDeltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 5,
    flexShrink: 0,
  },
  wtDeltaText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10.5,
  },
  wtEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 15.5,
    color: '#94A3B8',
    marginBottom: 2,
  },
  wtSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    lineHeight: 34,
    color: '#F8FAFC',
  },
  wtSubCaption: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  wtGoalChip: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexShrink: 0,
  },
  wtGoalChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#E2E8F0',
  },
  wtChartFrame: {
    gap: 2,
  },
  wtAxisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  wtAxisLabel: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 9.5,
    color: '#64748B',
  },
  wtInputGroup: {
    gap: 8,
  },
  wtEntryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  wtStepBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  wtTextInputWrap: {
    flex: 1,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    gap: 5,
  },
  wtTextInput: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 23,
    lineHeight: 26,
    color: '#FFFFFF',
    textAlign: 'center',
    minWidth: 56,
    paddingVertical: 0,
  },
  wtUnitSuffix: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: '#94A3B8',
  },
  wtSaveBtn: {
    minHeight: 36,
    borderRadius: 999,
    backgroundColor: '#F8FAFC',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  wtSaveBtnSaved: {
    backgroundColor: '#4ADE80',
  },
  wtSaveBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12.5,
    color: '#0F172A',
  },
  wtSaveBtnTextSaved: {
    color: '#061A0E',
  },

  // Card 2: Weekly Calorie Bank
  bankRoot: {
    flex: 1,
    backgroundColor: '#EFF2EC',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#D5DCCE',
    paddingHorizontal: 17,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  bankExpandedRoot: {
    paddingBottom: 12,
  },
  bankHeroNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 64,
    lineHeight: 64,
    letterSpacing: -1.6,
  },
  bankGoalPill: {
    backgroundColor: 'rgba(17, 27, 20, 0.08)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 5,
    flexShrink: 0,
  },
  bankGoalPillText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    color: '#111B14',
  },
  bankMiniBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 54,
    paddingHorizontal: 6,
  },
  bankMiniBarCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  bankMiniBarTrack: {
    width: 11,
    height: 36,
    borderRadius: 5.5,
    backgroundColor: 'rgba(17, 27, 20, 0.08)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  bankMiniBarFill: {
    width: '100%',
    borderRadius: 5.5,
  },
  bankMiniDayLbl: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 9.5,
    color: '#5C6B5E',
  },
  bankEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 15.5,
    color: '#526155',
    marginBottom: 2,
  },
  bankHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#111B14',
  },
  bankSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 32,
  },
  bankSubCaption: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#4E5D51',
    marginTop: 1,
  },
  bankChartBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 4,
    paddingVertical: 4,
  },
  bankDayHitCol: {
    flex: 1,
    alignItems: 'center',
    borderRadius: 10,
    paddingVertical: 5,
    gap: 4,
  },
  bankDayHitColActive: {
    backgroundColor: 'rgba(17, 27, 20, 0.09)',
  },
  bankExpandedBarTrack: {
    width: 12,
    height: 44,
    borderRadius: 6,
    backgroundColor: 'rgba(17, 27, 20, 0.09)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  bankExpandedBarFill: {
    width: '100%',
    borderRadius: 6,
  },
  bankExpandedDayLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: '#5C6B5E',
  },
  bankExpandedDayLblActive: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#111B14',
  },
  bankSelectedDayCard: {
    backgroundColor: '#E3E8DE',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  bankDayTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12,
    color: '#111B14',
  },
  bankDayNote: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#4E5D51',
    marginTop: 1,
  },
  bankActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bankActionBtn: {
    flex: 1,
    minHeight: 34,
    borderRadius: 999,
    backgroundColor: '#111B14',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  bankActionBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#EFF2EC',
  },
  bankResetPillBtn: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 999,
    backgroundColor: '#DDE3D8',
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexShrink: 0,
  },
  bankResetPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#111B14',
  },
});

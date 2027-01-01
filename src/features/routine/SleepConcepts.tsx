import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Circle as SvgCircle,
  Defs,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { ArrowUpRight, CheckCircle2, Moon, Sun, X } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import {
  AutoSleepPrompt,
  SleepHistoryItem,
  SleepScheduleTarget,
  SleepSession,
} from '../../services/sleepService';

const SLEEP_MOON_IMAGE = require('../../../assets/images/sleep_moon.png');

export interface SleepRoutineCardProps {
  isExpanded: boolean;
  isViewingToday: boolean;
  routineDateKey: string;
  session: SleepSession;
  history: SleepHistoryItem[];
  schedule: SleepScheduleTarget;
  autoPrompt: AutoSleepPrompt | null;
  onStartSleep: () => void;
  onWakeUp: () => void;
  onConfirmAutoSleep: () => void;
  onDismissAutoSleep: () => void;
  onOpenSleepStats: () => void;
}

function formatDurationShort(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${m}m`;
}

function formatTime12Short(iso?: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatScheduleBedtime(hour: number, minute: number): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const SKY_SPARKLES = [
  { key: 'sp1', top: 18, right: 86, kind: 'dot' as const, size: 4, opacity: 0.75 },
  { key: 'sp2', top: 34, right: 108, kind: 'star' as const, size: 9, opacity: 0.85 },
  { key: 'sp3', top: 14, right: 26, kind: 'dot' as const, size: 3.5, opacity: 0.6 },
  { key: 'sp4', top: 68, right: 92, kind: 'dot' as const, size: 3, opacity: 0.5 },
  { key: 'sp5', top: 76, right: 20, kind: 'star' as const, size: 8, opacity: 0.7 },
];

export const SleepRoutineCardBody: React.FC<SleepRoutineCardProps> = ({
  isExpanded,
  isViewingToday,
  routineDateKey,
  session,
  history,
  schedule,
  autoPrompt,
  onStartSleep,
  onWakeUp,
  onConfirmAutoSleep,
  onDismissAutoSleep,
  onOpenSleepStats,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isSleepingToday = isViewingToday && session.isSleeping;

  useEffect(() => {
    if (!isSleepingToday) return;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => clearInterval(id);
  }, [isSleepingToday]);

  const targetMinutes = schedule.targetDurationMinutes || 480;
  const targetBedtimeStr = formatScheduleBedtime(
    schedule.bedtimeHour ?? 23,
    schedule.bedtimeMinute ?? 0
  );

  const selectedHistoryItem = useMemo(
    () => history.find((item) => item.date === routineDateKey) || null,
    [history, routineDateKey]
  );

  const hasPendingAutoPrompt =
    isViewingToday &&
    !session.isSleeping &&
    (session.durationMinutes || 0) === 0 &&
    Boolean(autoPrompt);

  // Resolve real metrics for whichever date is focused in Routine
  let durationMinutes = 0;
  let bedtimeText = targetBedtimeStr;
  let wakeText = formatDurationShort(targetMinutes);
  let recoveryScore = 0;
  let qualityLabel = 'Ready';
  let statusBadge: string | null = null;

  if (isViewingToday) {
    if (session.isSleeping && session.bedtimeIso) {
      const startMs = new Date(session.bedtimeIso).getTime();
      durationMinutes = Math.max(0, Math.round((nowMs - startMs) / 60000));
      bedtimeText = formatTime12Short(session.bedtimeIso);
      wakeText = 'In bed';
      recoveryScore = session.recoveryScore || 0;
      qualityLabel = 'Tracking';
      statusBadge = 'LIVE';
    } else if ((session.durationMinutes || 0) > 0) {
      durationMinutes = session.durationMinutes;
      bedtimeText = formatTime12Short(session.bedtimeIso);
      wakeText = formatTime12Short(session.wakeTimeIso);
      recoveryScore = session.recoveryScore || 0;
      qualityLabel = session.qualityLabel || 'Logged';
      statusBadge = 'LOGGED';
    } else if (autoPrompt) {
      durationMinutes = autoPrompt.durationMinutes;
      bedtimeText = autoPrompt.bedtimeFormatted;
      wakeText = autoPrompt.wakeTimeFormatted;
      recoveryScore = autoPrompt.estimatedRecoveryScore;
      qualityLabel = 'Auto-detected';
      statusBadge = 'DETECTED';
    } else {
      durationMinutes = 0;
      bedtimeText = targetBedtimeStr;
      wakeText = '--:--';
      qualityLabel = 'Goal ' + formatDurationShort(targetMinutes);
    }
  } else if (selectedHistoryItem && selectedHistoryItem.durationMinutes > 0) {
    durationMinutes = selectedHistoryItem.durationMinutes;
    bedtimeText = formatTime12Short(selectedHistoryItem.bedtimeIso);
    wakeText = formatTime12Short(selectedHistoryItem.wakeTimeIso);
    recoveryScore = selectedHistoryItem.recoveryScore;
    qualityLabel = selectedHistoryItem.qualityLabel || 'Logged';
    statusBadge = 'LOGGED';
  } else {
    durationMinutes = 0;
    bedtimeText = '--:--';
    wakeText = '--:--';
    qualityLabel = 'No log';
  }

  // Merge today's live/logged minutes into the 7-day trend array cleanly
  const normalizedWeek = useMemo(() => {
    const base = history && history.length > 0 ? history : [];
    return base.map((item) => {
      if (isViewingToday && item.date === routineDateKey && (session.durationMinutes > 0 || isSleepingToday)) {
        return {
          ...item,
          durationMinutes,
          recoveryScore,
        };
      }
      return item;
    });
  }, [durationMinutes, history, isSleepingToday, isViewingToday, recoveryScore, routineDateKey, session.durationMinutes]);

  const loggedNights = normalizedWeek.filter((d) => d.durationMinutes > 0);
  const avgWeekMinutes =
    loggedNights.length > 0
      ? Math.round(loggedNights.reduce((sum, d) => sum + d.durationMinutes, 0) / loggedNights.length)
      : 0;
  const maxWeekMinutes = Math.max(
    targetMinutes,
    ...normalizedWeek.map((d) => d.durationMinutes),
    480
  );

  const heroValueText =
    durationMinutes > 0
      ? formatDurationShort(durationMinutes)
      : isViewingToday
      ? '0h 0m'
      : '--';

  const hasWindowTimes =
    (isViewingToday &&
      (session.isSleeping || session.durationMinutes > 0 || Boolean(autoPrompt))) ||
    (!isViewingToday && Boolean(selectedHistoryItem && selectedHistoryItem.durationMinutes > 0));

  const restingWindowLine = hasWindowTimes
    ? `${bedtimeText} -> ${wakeText}`
    : isViewingToday
    ? `Goal ${targetBedtimeStr} · ${formatDurationShort(targetMinutes)}`
    : 'No sleep session logged';

  const restingSubLine = isSleepingToday
    ? 'Sleeping now · Tap to wake up or inspect'
    : hasPendingAutoPrompt && autoPrompt
    ? `~${autoPrompt.estimatedRecoveryScore}% recovery · Tap to confirm`
    : durationMinutes > 0
    ? `+${recoveryScore}% recovery · ${qualityLabel}`
    : isViewingToday
    ? 'Tap to track bedtime or view stats'
    : 'Tap to inspect 7-night sleep rhythm';

  if (!isExpanded) {
    return (
      <View style={styles.cardRoot}>
        <LinearGradient
          colors={['#070908', '#0A0E0C', '#050706']}
          locations={[0, 0.52, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        {/* Soft Lunar Radial Aura + Subtle Celestial Moon */}
        <View pointerEvents="none" style={styles.restingMoonCluster}>
          <Svg width={150} height={150} viewBox="0 0 150 150" style={styles.moonHaloSvg}>
            <Defs>
              <RadialGradient id="routineMoonGlow" cx="50%" cy="50%" rx="50%" ry="50%">
                <Stop offset="0%" stopColor="#E6F2EA" stopOpacity="0.28" />
                <Stop offset="55%" stopColor="#9BE0B0" stopOpacity="0.09" />
                <Stop offset="100%" stopColor="#060708" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="150" height="150" fill="url(#routineMoonGlow)" />
          </Svg>

          {SKY_SPARKLES.map((sp) => (
            <View
              key={sp.key}
              style={{
                position: 'absolute',
                top: sp.top,
                right: sp.right,
                opacity: sp.opacity,
              }}
            >
              {sp.kind === 'star' ? (
                <Svg width={sp.size} height={sp.size} viewBox="0 0 24 24">
                  <Path
                    d="M12 0 L14.4 9.6 L24 12 L14.4 14.4 L12 24 L9.6 14.4 L0 12 L9.6 9.6 Z"
                    fill="#E6F2EA"
                  />
                </Svg>
              ) : (
                <Svg width={sp.size * 2} height={sp.size * 2} viewBox="0 0 10 10">
                  <SvgCircle cx={5} cy={5} r={3} fill="#E6F2EA" />
                </Svg>
              )}
            </View>
          ))}

          <Image
            source={SLEEP_MOON_IMAGE}
            style={styles.restingMoonImg}
            contentFit="contain"
          />
        </View>

        {/* Top Header */}
        <View style={styles.topHeaderRow}>
          <View style={styles.badgeRow}>
            <Moon size={15} color="#9BE0B0" fill="#9BE0B0" strokeWidth={2} />
            <Text style={styles.cardTitleSans}>Sleep</Text>
          </View>

          {statusBadge ? (
            <View style={styles.statusChip}>
              <Text style={styles.statusChipText}>{statusBadge}</Text>
            </View>
          ) : null}
        </View>

        {/* Center Hero Value */}
        <View style={styles.restingCenter}>
          <Text style={styles.restingHeroDuration} numberOfLines={1} adjustsFontSizeToFit>
            {heroValueText}
          </Text>
        </View>

        {/* Bottom Editorial Window Readout */}
        <View style={styles.restingBottom}>
          <Text style={styles.restingWindowText} numberOfLines={1}>
            {restingWindowLine}
          </Text>
          <Text style={styles.restingSubText} numberOfLines={1}>
            {restingSubLine}
          </Text>
        </View>
      </View>
    );
  }

  // Expanded Interactive Sleep Tracker View
  return (
    <View style={styles.cardRoot}>
      <LinearGradient
        colors={['#070908', '#0B100D', '#050706']}
        locations={[0, 0.52, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Subtle watermark moon behind header */}
      <View pointerEvents="none" style={styles.expandedMoonBg}>
        <Image
          source={SLEEP_MOON_IMAGE}
          style={styles.expandedMoonImg}
          contentFit="contain"
        />
      </View>

      <View style={styles.expandedInner}>
        {/* 1. Header Row */}
        <View style={styles.expandedHeaderRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.badgeRow}>
              <Moon size={14} color="#9BE0B0" fill="#9BE0B0" strokeWidth={2} />
              <Text style={styles.expandedKicker}>
                {statusBadge ? `SLEEP · ${statusBadge}` : 'SLEEP TRACKER'}
              </Text>
            </View>
            <View style={styles.expandedHeroLine}>
              <Text
                style={styles.expandedHeroValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {heroValueText}
              </Text>
              {recoveryScore > 0 ? (
                <View style={styles.recoveryPill}>
                  <Text style={styles.recoveryPillText}>+{recoveryScore}% recovery</Text>
                </View>
              ) : null}
            </View>
          </View>

          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              onOpenSleepStats();
            }}
            hitSlop={8}
            style={({ pressed }) => [styles.statsJumpBtn, pressed && { opacity: 0.78 }]}
          >
            <Text style={styles.statsJumpBtnText}>Stats</Text>
            <ArrowUpRight size={13} color="#9BE0B0" strokeWidth={2.5} />
          </Pressable>
        </View>

        {/* 2. Pending Auto-Sleep Detection OR 7-Night Rhythm Spark Bars */}
        {hasPendingAutoPrompt && autoPrompt ? (
          <View style={styles.autoDetectedBanner}>
            <Text style={styles.autoDetectedQuestion} numberOfLines={1}>
              Asleep {autoPrompt.bedtimeFormatted} to {autoPrompt.wakeTimeFormatted}?
            </Text>
            <Text style={styles.autoDetectedMeta} numberOfLines={1}>
              {autoPrompt.durationFormatted} phone idle · ~{autoPrompt.estimatedRecoveryScore}% recovery
            </Text>
            <View style={styles.autoDetectedBtnRow}>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  onDismissAutoSleep();
                }}
                style={({ pressed }) => [styles.autoIgnoreBtn, pressed && { opacity: 0.78 }]}
              >
                <X size={12} color="#9CA89F" strokeWidth={2.4} />
                <Text style={styles.autoIgnoreText}>Ignore</Text>
              </Pressable>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  onConfirmAutoSleep();
                }}
                style={({ pressed }) => [styles.autoConfirmBtn, pressed && { opacity: 0.85 }]}
              >
                <CheckCircle2 size={13} color="#06140C" strokeWidth={2.4} />
                <Text style={styles.autoConfirmText}>
                  Confirm {autoPrompt.durationFormatted}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.weekChartBox}>
            <View style={styles.weekChartHeader}>
              <Text style={styles.weekChartTitle}>7-NIGHT RHYTHM</Text>
              <Text style={styles.weekChartAvg}>
                {avgWeekMinutes > 0
                  ? `Avg ${formatDurationShort(avgWeekMinutes)}`
                  : `Goal ${formatDurationShort(targetMinutes)}`}
              </Text>
            </View>

            <View style={styles.barsArea}>
              {normalizedWeek.map((item) => {
                const isFocusedDay = item.date === routineDateKey;
                const fillPct =
                  item.durationMinutes > 0
                    ? Math.max(14, Math.min(100, Math.round((item.durationMinutes / maxWeekMinutes) * 100)))
                    : 8;
                const metGoal = item.durationMinutes >= targetMinutes * 0.88;
                const barColor =
                  item.durationMinutes === 0
                    ? 'rgba(255, 255, 255, 0.12)'
                    : isFocusedDay
                    ? '#9BE0B0'
                    : metGoal
                    ? 'rgba(155, 224, 176, 0.68)'
                    : 'rgba(226, 232, 240, 0.42)';

                return (
                  <View key={item.date} style={styles.barColumn}>
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            height: `${fillPct}%`,
                            backgroundColor: barColor,
                          },
                        ]}
                      />
                    </View>
                    <Text
                      style={[
                        styles.barDayLabel,
                        isFocusedDay && styles.barDayLabelFocused,
                      ]}
                      numberOfLines={1}
                    >
                      {item.dayLabel.slice(0, 1)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* 3. Bedtime / Wake / Quality Strip */}
        <View style={styles.metaStrip}>
          <View style={styles.metaCell}>
            <Text style={styles.metaVal} numberOfLines={1}>
              {bedtimeText}
            </Text>
            <Text style={styles.metaLbl}>
              {hasWindowTimes ? 'BEDTIME' : 'TARGET BED'}
            </Text>
          </View>
          <View style={styles.metaDivider} />
          <View style={styles.metaCell}>
            <Text style={styles.metaVal} numberOfLines={1}>
              {wakeText}
            </Text>
            <Text style={styles.metaLbl}>WAKE UP</Text>
          </View>
          <View style={styles.metaDivider} />
          <View style={styles.metaCell}>
            <Text
              style={[
                styles.metaVal,
                recoveryScore > 0 && { color: '#9BE0B0' },
              ]}
              numberOfLines={1}
            >
              {qualityLabel}
            </Text>
            <Text style={styles.metaLbl}>STATUS</Text>
          </View>
        </View>

        {/* 4. Action Buttons */}
        {isViewingToday ? (
          isSleepingToday ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                onWakeUp();
              }}
              style={({ pressed }) => [styles.primaryWakeBtn, pressed && { opacity: 0.88 }]}
            >
              <Sun size={14} color="#06140C" strokeWidth={2.4} />
              <Text style={styles.primaryWakeBtnText}>Wake Up &amp; Log Sleep</Text>
            </Pressable>
          ) : (
            <View style={styles.actionRow}>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  onStartSleep();
                }}
                style={({ pressed }) => [styles.startSleepBtn, pressed && { opacity: 0.85 }]}
              >
                <Moon size={13} color="#F4F2EC" fill="#F4F2EC" strokeWidth={2} />
                <Text style={styles.startSleepBtnText}>Go to Sleep</Text>
              </Pressable>

              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  onOpenSleepStats();
                }}
                style={({ pressed }) => [styles.insightsBtn, pressed && { opacity: 0.85 }]}
              >
                <Text style={styles.insightsBtnText}>Weekly Stats</Text>
                <ArrowUpRight size={13} color="#9BE0B0" strokeWidth={2.4} />
              </Pressable>
            </View>
          )
        ) : (
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              onOpenSleepStats();
            }}
            style={({ pressed }) => [styles.insightsFullBtn, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.insightsBtnText}>Open Full Sleep Insights</Text>
            <ArrowUpRight size={13} color="#9BE0B0" strokeWidth={2.4} />
          </Pressable>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  cardRoot: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#060708',
    borderWidth: 1,
    borderColor: 'rgba(155, 224, 176, 0.16)',
  },
  restingMoonCluster: {
    position: 'absolute',
    top: -12,
    right: -14,
    width: 150,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moonHaloSvg: {
    position: 'absolute',
    top: 0,
    right: 0,
  },
  restingMoonImg: {
    width: 82,
    height: 82,
    opacity: 0.92,
    marginTop: 8,
    marginLeft: 12,
  },
  topHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 15,
    paddingLeft: 16,
    paddingRight: 58,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTitleSans: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 15.5,
    color: '#F4F2EC',
  },
  statusChip: {
    backgroundColor: 'rgba(155, 224, 176, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(155, 224, 176, 0.36)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  statusChipText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9,
    letterSpacing: 1,
    color: '#9BE0B0',
  },
  restingCenter: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  restingHeroDuration: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 54,
    lineHeight: 58,
    letterSpacing: -0.6,
    color: '#F4F2EC',
  },
  restingBottom: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  restingWindowText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13,
    color: '#F4F2EC',
  },
  restingSubText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: '#9BE0B0',
    marginTop: 2,
  },

  // Expanded State
  expandedMoonBg: {
    position: 'absolute',
    top: -10,
    right: -12,
    opacity: 0.24,
  },
  expandedMoonImg: {
    width: 96,
    height: 96,
  },
  expandedInner: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    justifyContent: 'space-between',
  },
  expandedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  expandedKicker: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    letterSpacing: 1.2,
    color: '#9BE0B0',
  },
  expandedHeroLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 3,
    minWidth: 0,
  },
  expandedHeroValue: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 33,
    lineHeight: 37,
    color: '#F4F2EC',
    flexShrink: 1,
  },
  recoveryPill: {
    backgroundColor: 'rgba(155, 224, 176, 0.14)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: 'rgba(155, 224, 176, 0.3)',
  },
  recoveryPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#9BE0B0',
  },
  statsJumpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  statsJumpBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#F4F2EC',
  },

  // Pending Auto-Sleep Detection Banner
  autoDetectedBanner: {
    backgroundColor: 'rgba(18, 28, 22, 0.92)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(155, 224, 176, 0.28)',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  autoDetectedQuestion: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13,
    color: '#F4F2EC',
  },
  autoDetectedMeta: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: '#9CA89F',
    marginTop: 2,
    marginBottom: 9,
  },
  autoDetectedBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  autoIgnoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  autoIgnoreText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11.5,
    color: '#9CA89F',
  },
  autoConfirmBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#9BE0B0',
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  autoConfirmText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#06140C',
  },

  // 7-Night Rhythm Spark Bars
  weekChartBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  weekChartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  weekChartTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9.5,
    letterSpacing: 1,
    color: '#88948B',
  },
  weekChartAvg: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#D5E0D7',
  },
  barsArea: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    position: 'relative',
    paddingHorizontal: 4,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
    justifyContent: 'flex-end',
  },
  barTrack: {
    width: 10,
    height: 36,
    borderRadius: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: 5,
  },
  barDayLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 9.5,
    color: '#737E77',
    marginTop: 4,
  },
  barDayLabelFocused: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#9BE0B0',
  },

  // Metadata Strip
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  metaCell: {
    flex: 1,
    alignItems: 'center',
  },
  metaDivider: {
    width: 1,
    height: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  metaVal: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 18,
    lineHeight: 22,
    color: '#F4F2EC',
  },
  metaLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 8.5,
    letterSpacing: 1,
    color: '#7C8880',
    marginTop: 2,
  },

  // Bottom Actions
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  startSleepBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 999,
    paddingVertical: 9,
  },
  startSleepBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#F4F2EC',
  },
  insightsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(155, 224, 176, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(155, 224, 176, 0.32)',
    borderRadius: 999,
    paddingVertical: 9,
  },
  insightsFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(155, 224, 176, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(155, 224, 176, 0.32)',
    borderRadius: 999,
    paddingVertical: 9,
  },
  insightsBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#9BE0B0',
  },
  primaryWakeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#9BE0B0',
    borderRadius: 999,
    paddingVertical: 10,
  },
  primaryWakeBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12.5,
    color: '#06140C',
  },
});

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
} from 'react-native';
import {
  Moon,
  Sparkles,
  ChevronRight,
  CheckCircle2,
  X,
  Bed,
  Plus,
  Sun,
} from 'lucide-react-native';
import Svg, { Path, Circle, Defs, LinearGradient as SvgLinearGradient, Stop } from 'react-native-svg';
import { Colors } from '../../../theme/colors';
import { Typography } from '../../../theme/typography';
import { Spacing } from '../../../theme/spacing';
import { SleepSession, AutoSleepPrompt } from '../../../services/sleepService';
import { requestPinWidget } from 'react-native-android-widget';

const ARC_WIDTH = 280;
const ARC_HEIGHT = 178;
const ARC_CX = 140;
const ARC_CY = 132;
const ARC_RADIUS = 102;
const INNER_DASH_RADIUS = 85;
const ARC_START_DEG = 160;
const ARC_SWEEP_DEG = 220;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArcFlag = endDeg - startDeg <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

interface SleepWidgetProps {
  session: SleepSession;
  autoPrompt: AutoSleepPrompt | null;
  onStartSleep: () => void;
  onWakeUp: () => void;
  onConfirmAutoSleep: () => void;
  onDismissAutoSleep: () => void;
  onNavigateToHistory: () => void;
}

export const SleepWidget: React.FC<SleepWidgetProps> = ({
  session,
  autoPrompt,
  onStartSleep,
  onWakeUp,
  onConfirmAutoSleep,
  onDismissAutoSleep,
  onNavigateToHistory,
}) => {
  const isSleeping = session.isSleeping;
  const hasLogged = session.durationMinutes > 0 && !isSleeping;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isSleeping) return;
    const interval = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(interval);
  }, [isSleeping]);

  // Format last night's duration (real recorded time, 0h 0m if unlogged)
  const hours = Math.floor(session.durationMinutes / 60);
  const minutes = session.durationMinutes % 60;
  const durationText = hasLogged
    ? hours > 0
      ? `${hours}h ${minutes}m`
      : `${minutes}m`
    : '0h 0m';

  // Real-time bedtime and wake-up formatting
  const bedtimeStr = session.bedtimeIso
    ? new Date(session.bedtimeIso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '--:--';

  const wakeTimeStr = session.wakeTimeIso
    ? new Date(session.wakeTimeIso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '--:--';

  // Active sleeping bedtime string (exact real-time when user pressed "Going to Bed")
  const activeBedtimeStr = session.bedtimeIso
    ? new Date(session.bedtimeIso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  // Bedtime date for calculating exact 8-hour target wake goal
  const bedtimeDate = session.bedtimeIso
    ? new Date(session.bedtimeIso)
    : null;

  // Dynamic 8-hour Wake Goal: Exactly 8 hours from bedtime (e.g. 12:00 AM -> 8:00 AM)
  const wakeGoalDisplay = bedtimeDate
    ? new Date(bedtimeDate.getTime() + 8 * 60 * 60 * 1000).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : '6:00 AM';

  const bedtimeDisplay = hasLogged && session.bedtimeIso
    ? bedtimeStr
    : (isSleeping ? activeBedtimeStr : '10:08 PM');

  const effectiveRecovery = hasLogged ? session.recoveryScore : 0;
  const effectiveQuality = hasLogged ? session.qualityLabel : 'Incomplete Rest';

  // Gauge progress (0..100)
  const sleepingElapsedMinutes = isSleeping && session.bedtimeIso
    ? Math.max(0, Math.round((nowMs - new Date(session.bedtimeIso).getTime()) / (1000 * 60)))
    : 0;
  const gaugeScore = isSleeping
    ? Math.min(100, Math.round((sleepingElapsedMinutes / 480) * 100))
    : hasLogged
      ? (effectiveRecovery > 0 ? effectiveRecovery : Math.min(100, Math.round((session.durationMinutes / 480) * 100)))
      : 0;
  const clampedProgress = Math.max(0, Math.min(1, gaugeScore / 100));
  const progressEndDeg = ARC_START_DEG + ARC_SWEEP_DEG * clampedProgress;

  const trackArcPath = describeArc(ARC_CX, ARC_CY, ARC_RADIUS, ARC_START_DEG, ARC_START_DEG + ARC_SWEEP_DEG);
  const innerDashedPath = describeArc(ARC_CX, ARC_CY, INNER_DASH_RADIUS, ARC_START_DEG, ARC_START_DEG + ARC_SWEEP_DEG);
  const progressArcPath = clampedProgress > 0.005
    ? describeArc(ARC_CX, ARC_CY, ARC_RADIUS, ARC_START_DEG, progressEndDeg)
    : null;
  const thumbPos = polarToCartesian(ARC_CX, ARC_CY, ARC_RADIUS, progressEndDeg);

  const scorePillText = isSleeping
    ? 'Sleeping · Tracking live'
    : hasLogged
      ? `Score ${effectiveRecovery} · ${effectiveQuality}`
      : 'Score 0 · Ready to track';

  const scheduleSummaryText = hasLogged && session.bedtimeIso && session.wakeTimeIso
    ? `${bedtimeStr} – ${wakeTimeStr} · ${durationText} in bed`
    : isSleeping && session.bedtimeIso
      ? `${activeBedtimeStr} – ${wakeGoalDisplay} · 8h 00m target`
      : `${bedtimeDisplay} – ${wakeGoalDisplay} · 8h 00m target`;

  const handlePinWidget = async () => {
    if (Platform.OS !== 'android') return;
    try {
      await requestPinWidget({ widgetName: 'SleepTrackingWidget' });
    } catch (e) {
      console.warn('[SleepWidget] Pin widget error:', e);
    }
  };

  return (
    <View style={styles.sectionContainer}>
      {/* 1. Inactivity Auto-Detection Prompt (Shown ONLY on 7-8h inactivity when no sleep has been recorded yet) */}
      {autoPrompt && !isSleeping && session.durationMinutes === 0 && (
        <View style={styles.autoPromptCard}>
          <View style={styles.autoPromptHeader}>
            <View style={styles.autoPromptBadge}>
              <Sparkles size={12} color={Colors.lightSage} style={{ marginRight: 4 }} />
              <Text style={styles.autoPromptBadgeText}>NIGHT IDLE SLEEP DETECTED</Text>
            </View>
            <Pressable
              onPress={onDismissAutoSleep}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.dismissBtn}
            >
              <X size={16} color={Colors.textMuted} />
            </Pressable>
          </View>

          <View style={styles.autoPromptBody}>
            <View style={styles.autoPromptIconWrap}>
              <Moon size={22} color={Colors.lightSage} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.autoPromptQuestion}>
                Were you asleep from {autoPrompt.bedtimeFormatted} to {autoPrompt.wakeTimeFormatted}?
              </Text>
              <Text style={styles.autoPromptSubtext}>
                {autoPrompt.durationFormatted} restful gap detected • ~{autoPrompt.estimatedRecoveryScore}% recovery
              </Text>
            </View>
          </View>

          <View style={styles.autoPromptActions}>
            <Pressable
              style={styles.autoDismissTextBtn}
              onPress={onDismissAutoSleep}
            >
              <Text style={styles.autoDismissText}>No, ignore</Text>
            </Pressable>

            <Pressable
              style={styles.autoConfirmBtn}
              onPress={onConfirmAutoSleep}
            >
              <CheckCircle2 size={15} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.autoConfirmBtnText}>Yes, Confirm & Log</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* 2. Section Header with Link to 7-Day Graph */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={styles.headerIconCircle}>
            <Moon size={16} color={Colors.lightSage} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.sectionTitle} numberOfLines={1}>Sleep &amp; Recovery</Text>
            <Text style={styles.sectionSubtitle} numberOfLines={1}>Last night&apos;s circadian metrics</Text>
          </View>
        </View>

        <View style={styles.headerRightActions}>
          {Platform.OS === 'android' && (
            <Pressable
              style={styles.pinWidgetBtn}
              onPress={handlePinWidget}
            >
              <Plus size={11} color="#7AE69E" style={{ marginRight: 3 }} />
              <Text style={styles.pinWidgetText}>Add Widget</Text>
            </Pressable>
          )}

          <Pressable
            style={styles.historyLinkPill}
            onPress={onNavigateToHistory}
          >
            <Text style={styles.historyLinkText}>7-Day History</Text>
            <ChevronRight size={13} color={Colors.lightSage} />
          </Pressable>
        </View>
      </View>

      {/* 3. Main Sleep Widget Card - Theme #1E2320 */}
      <View style={styles.sleepCard}>
        {/* Subtle night-hills & stars background */}
        <View style={styles.cardBgLayer} pointerEvents="none">
          <Svg width="100%" height="220" viewBox="0 0 360 220" preserveAspectRatio="none">
            <Defs>
              <SvgLinearGradient id="nightSkyGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#26322A" stopOpacity="0.65" />
                <Stop offset="1" stopColor="#1E2320" stopOpacity="0" />
              </SvgLinearGradient>
            </Defs>
            <Path d="M 0 0 L 360 0 L 360 220 L 0 220 Z" fill="url(#nightSkyGrad)" />
            <Circle cx="52" cy="34" r="1.1" fill="#C9D9CA" fillOpacity="0.22" />
            <Circle cx="118" cy="22" r="0.9" fill="#C9D9CA" fillOpacity="0.18" />
            <Circle cx="248" cy="28" r="1.2" fill="#C9D9CA" fillOpacity="0.24" />
            <Circle cx="308" cy="46" r="1" fill="#C9D9CA" fillOpacity="0.18" />
            <Circle cx="182" cy="18" r="0.8" fill="#C9D9CA" fillOpacity="0.16" />
            <Path
              d="M 0 135 Q 90 95 190 128 T 360 112 L 360 220 L 0 220 Z"
              fill="#222C25"
              fillOpacity="0.55"
            />
            <Path
              d="M 0 160 Q 120 125 235 152 T 360 142 L 360 220 L 0 220 Z"
              fill="#19201B"
              fillOpacity="0.7"
            />
          </Svg>
        </View>

        {/* Top row: Status pill */}
        <View style={styles.cardTopRow}>
          <View style={[styles.lastNightPill, isSleeping && styles.sleepingPill]}>
            {isSleeping ? (
              <Moon size={13} color="#F59E0B" style={{ marginRight: 6 }} />
            ) : (
              <Bed size={14} color="#7AE69E" style={{ marginRight: 6 }} />
            )}
            <Text style={[styles.lastNightPillText, isSleeping && styles.sleepingPillText]}>
              {isSleeping ? 'SLEEPING' : 'LAST NIGHT'}
            </Text>
          </View>
        </View>

        {/* Center Hero: Semicircular Arc Gauge */}
        <View style={styles.gaugeSection}>
          <View style={styles.gaugeContainer}>
            <Svg width={ARC_WIDTH} height={ARC_HEIGHT} viewBox={`0 0 ${ARC_WIDTH} ${ARC_HEIGHT}`}>
              <Defs>
                <SvgLinearGradient id="sleepArcGrad" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor={isSleeping ? '#D97706' : '#4B7761'} />
                  <Stop offset="1" stopColor={isSleeping ? '#FBBF24' : '#7AE69E'} />
                </SvgLinearGradient>
              </Defs>

              {/* Background Track */}
              <Path
                d={trackArcPath}
                stroke="#2A352E"
                strokeWidth={13}
                strokeLinecap="round"
                fill="none"
              />

              {/* Inner Concentric Dashed Arc */}
              <Path
                d={innerDashedPath}
                stroke="rgba(201, 217, 202, 0.16)"
                strokeWidth={1.1}
                strokeDasharray="3 5"
                fill="none"
              />

              {/* Progress Arc */}
              {progressArcPath && (
                <Path
                  d={progressArcPath}
                  stroke="url(#sleepArcGrad)"
                  strokeWidth={13}
                  strokeLinecap="round"
                  fill="none"
                />
              )}

              {/* Glowing Thumb Knob */}
              <Circle
                cx={thumbPos.x}
                cy={thumbPos.y}
                r={12}
                fill={isSleeping ? 'rgba(251, 191, 36, 0.28)' : 'rgba(122, 230, 158, 0.28)'}
              />
              <Circle
                cx={thumbPos.x}
                cy={thumbPos.y}
                r={7.5}
                fill={isSleeping ? '#FBBF24' : '#7AE69E'}
              />
              <Circle cx={thumbPos.x} cy={thumbPos.y} r={4.2} fill="#FFFFFF" />
            </Svg>

            {/* Centered Icon, Label, and Duration */}
            <View style={styles.gaugeCenterContent} pointerEvents="none">
              <View style={styles.gaugeMoonCircle}>
                <Moon size={16} color={isSleeping ? '#FBBF24' : '#7AE69E'} />
              </View>
              <Text style={styles.gaugeSubLabel}>
                {isSleeping ? 'SLEEPING NOW' : 'TOTAL SLEEP'}
              </Text>
              {isSleeping ? (
                <Text style={styles.gaugeRestingText}>Resting</Text>
              ) : (
                <View style={styles.gaugeDurationRow}>
                  <Text style={styles.gaugeDurationNum}>{hours}</Text>
                  <Text style={styles.gaugeDurationUnit}>h </Text>
                  <Text style={styles.gaugeDurationNum}>{minutes}</Text>
                  <Text style={styles.gaugeDurationUnit}>m</Text>
                </View>
              )}
            </View>

            {/* 0 and 100 Scale Markers */}
            <Text style={[styles.arcScaleLabel, styles.arcScaleLeft]}>0</Text>
            <Text style={[styles.arcScaleLabel, styles.arcScaleRight]}>100</Text>
          </View>

          {/* Score Pill & Schedule Summary */}
          <View style={[styles.scoreBadgePill, isSleeping && styles.scoreBadgePillSleeping]}>
            <Text
              style={[
                styles.scoreBadgeText,
                isSleeping && { color: '#FBBF24' },
                !hasLogged && !isSleeping && { color: '#9EB0A3' },
              ]}
            >
              {scorePillText}
            </Text>
          </View>

          <Text style={styles.scheduleSummaryText}>{scheduleSummaryText}</Text>
        </View>

        {/* Two Stat Cards: Bedtime & Wake Goal (8H Goal) */}
        <View style={styles.statCardsRow}>
          {/* Card 1: Bedtime */}
          <View style={styles.statCard}>
            <View style={styles.statCardIconCircle}>
              <Moon size={19} color="#34D399" />
            </View>
            <Text style={styles.statCardLabel}>BEDTIME</Text>
            <Text style={styles.statCardValue}>{bedtimeDisplay}</Text>
          </View>

          {/* Card 2: Wake Goal (Dynamic 8h Target) */}
          <View style={styles.statCard}>
            <View style={styles.statCardIconCircle}>
              <Sun size={19} color="#34D399" />
            </View>
            <Text style={styles.statCardLabel}>WAKE GOAL (8H)</Text>
            <Text style={styles.statCardValue}>{wakeGoalDisplay}</Text>
          </View>
        </View>

        {/* Bottom Action Button */}
        {isSleeping ? (
          <Pressable
            style={[styles.actionBtn, styles.actionBtnWakeUp]}
            onPress={onWakeUp}
          >
            <Sun size={18} color="#FBBF24" style={{ marginRight: 8 }} />
            <Text style={[styles.actionBtnText, { color: '#FBBF24' }]}>I Woke Up</Text>
          </Pressable>
        ) : (
          <Pressable
            style={styles.actionBtn}
            onPress={onStartSleep}
          >
            <Moon size={18} color="#22C55E" style={{ marginRight: 8 }} />
            <Text style={styles.actionBtnText}>Going to Bed</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionContainer: {
    marginBottom: Spacing.xl,
  },
  // Auto-detection prompt banner
  autoPromptCard: {
    backgroundColor: '#1E2320',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(75, 119, 97, 0.35)',
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  autoPromptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  autoPromptBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(75, 119, 97, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  autoPromptBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.lightSage,
    letterSpacing: 0.5,
  },
  dismissBtn: {
    padding: 2,
  },
  autoPromptBody: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  autoPromptIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(75, 119, 97, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  autoPromptQuestion: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textPrimary,
    lineHeight: 18,
  },
  autoPromptSubtext: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  autoPromptActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
  },
  autoDismissTextBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  autoDismissText: {
    fontSize: 13,
    color: Colors.textMuted,
    fontWeight: '600',
  },
  autoConfirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.forestGreenLight,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  autoConfirmBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // Section Header
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  headerIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(75, 119, 97, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    flexShrink: 0,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    letterSpacing: -0.2,
  },
  sectionSubtitle: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 5,
  },
  pinWidgetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(74, 184, 122, 0.12)',
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.3)',
  },
  pinWidgetText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#7AE69E',
  },
  historyLinkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  historyLinkText: {
    fontSize: 11,
    color: Colors.lightSage,
    fontWeight: '600',
    marginRight: 2,
  },

  // Main Card - App Theme #1E2320
  sleepCard: {
    backgroundColor: '#1E2320',
    borderRadius: 24,
    borderWidth: 1.2,
    borderColor: '#2F3C33',
    padding: 20,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 3,
  },
  cardBgLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 220,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lastNightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(20, 39, 29, 0.85)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#224D35',
  },
  lastNightPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#7AE69E',
    letterSpacing: 0.6,
  },
  sleepingPill: {
    backgroundColor: 'rgba(38, 31, 18, 0.9)',
    borderColor: '#4A3B1D',
  },
  sleepingPillText: {
    color: '#F59E0B',
  },

  // Semicircular Arc Gauge Section
  gaugeSection: {
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 18,
  },
  gaugeContainer: {
    width: ARC_WIDTH,
    height: ARC_HEIGHT + 12,
    alignItems: 'center',
    justifyContent: 'flex-start',
    position: 'relative',
  },
  gaugeCenterContent: {
    position: 'absolute',
    top: 46,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  gaugeMoonCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#242E28',
    borderWidth: 1,
    borderColor: '#334239',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  gaugeSubLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.6,
    color: '#8CA091',
    marginBottom: 2,
  },
  gaugeDurationRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
  },
  gaugeDurationNum: {
    fontSize: 44,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  gaugeDurationUnit: {
    fontSize: 22,
    fontWeight: '600',
    color: Colors.lightSage,
  },
  gaugeRestingText: {
    fontSize: 34,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.5,
    fontFamily: Typography.fontFamilies.sansBold,
    marginTop: 2,
  },
  arcScaleLabel: {
    position: 'absolute',
    bottom: 0,
    fontSize: 11,
    fontWeight: '600',
    color: '#6E7F73',
  },
  arcScaleLeft: {
    left: 36,
  },
  arcScaleRight: {
    right: 28,
  },
  scoreBadgePill: {
    backgroundColor: '#252F29',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#344239',
    marginTop: 4,
  },
  scoreBadgePillSleeping: {
    backgroundColor: '#261F12',
    borderColor: '#4A3B1D',
  },
  scoreBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#7AE69E',
  },
  scheduleSummaryText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#8CA091',
    marginTop: 10,
  },

  // Two Stat Cards (Bedtime & Wake Goal)
  statCardsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#151C17',
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#26352C',
  },
  statCardIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#12271C',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  statCardLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: '#8CA091',
    marginBottom: 6,
  },
  statCardValue: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },

  // Action Button
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#15291E',
    borderRadius: 18,
    height: 50,
    borderWidth: 1,
    borderColor: '#234C35',
  },
  actionBtnWakeUp: {
    backgroundColor: '#261F12',
    borderColor: '#4A3B1D',
  },
  actionBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#22C55E',
  },
});

import React from 'react';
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
  Activity,
  Bed,
  Plus,
  Clock,
  Sun,
} from 'lucide-react-native';
import { Colors } from '../../../theme/colors';
import { Typography } from '../../../theme/typography';
import { Spacing } from '../../../theme/spacing';
import { SleepSession, AutoSleepPrompt } from '../../../services/sleepService';
import { requestPinWidget } from 'react-native-android-widget';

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

  const scheduleText = hasLogged && session.bedtimeIso && session.wakeTimeIso
    ? `${bedtimeStr} → ${wakeTimeStr}`
    : (isSleeping && session.bedtimeIso ? `${activeBedtimeStr} → ${wakeGoalDisplay}` : `${bedtimeDisplay} → ${wakeGoalDisplay}`);

  const effectiveRecovery = hasLogged ? session.recoveryScore : 0;
  const effectiveQuality = hasLogged ? session.qualityLabel : 'Incomplete Rest';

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
              <Text style={styles.autoPromptBadgeText}>INACTIVITY DETECTED</Text>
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
                Did you sleep from {autoPrompt.bedtimeFormatted} to {autoPrompt.wakeTimeFormatted}?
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
          <View>
            <Text style={styles.sectionTitle}>Sleep & Recovery</Text>
            <Text style={styles.sectionSubtitle}>Last night&apos;s circadian metrics</Text>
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
        {/* Top row: Last night badge and Right-side stacked pills */}
        <View style={styles.cardTopRow}>
          <View style={[styles.lastNightPill, isSleeping && styles.sleepingPill]}>
            {isSleeping ? (
              <Moon size={14} color="#F59E0B" style={{ marginRight: 6 }} />
            ) : (
              <Bed size={15} color="#22C55E" style={{ marginRight: 6 }} />
            )}
            <Text style={[styles.lastNightPillText, isSleeping && styles.sleepingPillText]}>
              {isSleeping ? 'SLEEPING' : 'LAST NIGHT'}
            </Text>
          </View>

          <View style={styles.rightPillsCol}>
            <View style={styles.recoveryPill}>
              <Activity
                size={13}
                color={effectiveRecovery > 0 ? '#4ADE80' : '#8FA395'}
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.recoveryPillText, effectiveRecovery > 0 && { color: '#4ADE80' }]}>
                {isSleeping ? 'Tracking' : `${effectiveRecovery}% Recovery`}
              </Text>
            </View>

            <View style={styles.qualityPill}>
              <Text style={styles.qualityPillText}>
                {isSleeping ? 'Resting...' : effectiveQuality}
              </Text>
            </View>
          </View>
        </View>

        {/* Center Hero: Duration & Schedule */}
        <View style={styles.heroCenter}>
          <View style={styles.heroDurationRow}>
            <Text style={styles.heroDurationBig}>
              {isSleeping ? 'Resting' : durationText}
            </Text>
            <Text style={styles.heroDurationTarget}>/ 8h 00m</Text>
          </View>

          <View style={styles.schedulePill}>
            <Clock size={13} color="#8FA395" style={{ marginRight: 6 }} />
            <Text style={styles.schedulePillText}>{scheduleText}</Text>
          </View>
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
  },
  headerIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(75, 119, 97, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    letterSpacing: -0.2,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pinWidgetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(74, 184, 122, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.3)',
  },
  pinWidgetText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#7AE69E',
  },
  historyLinkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  historyLinkText: {
    fontSize: 12,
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
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 3,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  lastNightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#14271D',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#224D35',
  },
  lastNightPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#22C55E',
    letterSpacing: 0.6,
  },
  sleepingPill: {
    backgroundColor: '#261F12',
    borderColor: '#4A3B1D',
  },
  sleepingPillText: {
    color: '#F59E0B',
  },
  rightPillsCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  recoveryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#26302A',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#34423A',
  },
  recoveryPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9EB0A3',
  },
  qualityPill: {
    backgroundColor: '#26302A',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#34423A',
  },
  qualityPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9EB0A3',
  },

  // Center Hero Duration & Schedule
  heroCenter: {
    alignItems: 'center',
    marginTop: 18,
    marginBottom: 20,
  },
  heroDurationRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
  },
  heroDurationBig: {
    fontSize: 50,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  heroDurationTarget: {
    fontSize: 18,
    fontWeight: '600',
    color: '#7D9083',
    marginLeft: 6,
  },
  schedulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#252F29',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#334239',
    marginTop: 8,
  },
  schedulePillText: {
    color: '#A2B4A7',
    fontSize: 12,
    fontWeight: '600',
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

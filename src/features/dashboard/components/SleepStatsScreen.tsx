import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Modal,
  Platform,
  ScrollView,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Settings,
  Moon,
  Sun,
  X,
  Plus,
  BarChart3,
  Sparkles,
} from 'lucide-react-native';
import { requestPinWidget } from 'react-native-android-widget';
import { Colors } from '../../../theme/colors';
import { Typography } from '../../../theme/typography';
import { RemoteAssets } from '../../../constants/remoteAssets';
import { useMediaUri } from '../../../services/mediaCacheService';
import { useApp } from '../../../state/AppContext';
import { SleepScheduleTarget } from '../../../services/sleepService';

interface SleepStatsScreenProps {
  onClose: () => void;
  onNavigateToHistory?: () => void;
}

const BEDTIME_PRESETS: { label: string; hour: number; minute: number }[] = [
  { label: '9:30 PM', hour: 21, minute: 30 },
  { label: '10:00 PM', hour: 22, minute: 0 },
  { label: '10:30 PM', hour: 22, minute: 30 },
  { label: '11:00 PM', hour: 23, minute: 0 },
  { label: '11:30 PM', hour: 23, minute: 30 },
  { label: '12:00 AM', hour: 0, minute: 0 },
  { label: '12:30 AM', hour: 0, minute: 30 },
  { label: '1:00 AM', hour: 1, minute: 0 },
];

const DURATION_PRESETS = [420, 450, 480, 510, 540]; // 7h .. 9h

function formatTime24(iso?: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatTime12Short(iso?: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatHoursMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${m}m`;
}

function formatScheduleLabel(hour: number, minute: number): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const SleepStatsScreen: React.FC<SleepStatsScreenProps> = ({
  onClose,
  onNavigateToHistory,
}) => {
  const insets = useSafeAreaInsets();
  const {
    sleepSession,
    sleepHistory,
    sleepSchedule,
    startSleep,
    wakeUp,
    updateSleepSchedule,
  } = useApp();

  const statsHeroUri = useMediaUri('sleep.statsHero', RemoteAssets.sleep.statsHero);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [draftSchedule, setDraftSchedule] = useState<SleepScheduleTarget>(sleepSchedule);

  const safeHistory = sleepHistory && sleepHistory.length === 7 ? sleepHistory : [];
  const todayIdx = Math.max(0, safeHistory.length - 1);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(todayIdx);

  useEffect(() => {
    if (!sleepSession.isSleeping) return;
    const interval = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(interval);
  }, [sleepSession.isSleeping]);

  const isSleeping = sleepSession.isSleeping;
  const elapsedMinutes =
    isSleeping && sleepSession.bedtimeIso
      ? Math.max(0, Math.round((nowMs - new Date(sleepSession.bedtimeIso).getTime()) / 60000))
      : sleepSession.durationMinutes;

  const displayHours = Math.floor(elapsedMinutes / 60);
  const displayMinutes = elapsedMinutes % 60;

  // Weekly sleep aggregations from real 7-day history
  const normalizedWeek = safeHistory.map((item, idx) => {
    if (idx === todayIdx && sleepSession.durationMinutes > 0) {
      return {
        ...item,
        durationMinutes: sleepSession.durationMinutes,
        bedtimeIso: sleepSession.bedtimeIso || item.bedtimeIso,
        wakeTimeIso: sleepSession.wakeTimeIso || item.wakeTimeIso,
        recoveryScore: sleepSession.recoveryScore,
      };
    }
    return item;
  });

  const loggedDays = normalizedWeek.filter((d) => d.durationMinutes > 0);
  const totalWeekMinutes = loggedDays.reduce((sum, d) => sum + d.durationMinutes, 0);
  const avgWeekMinutes = loggedDays.length > 0 ? Math.round(totalWeekMinutes / loggedDays.length) : 0;
  const bestNightMinutes =
    loggedDays.length > 0 ? Math.max(...loggedDays.map((d) => d.durationMinutes)) : 0;
  const targetMinutes = sleepSchedule.targetDurationMinutes || 480;
  const maxBarScaleMinutes = Math.max(
    targetMinutes,
    bestNightMinutes,
    elapsedMinutes,
    480
  );

  // Comparison status line computed strictly from user's real history
  let statusLine = 'No sleep logged yet today';
  if (isSleeping) {
    statusLine = 'Active sleep session in progress';
  } else if (elapsedMinutes > 0) {
    const validPast = safeHistory.filter(
      (h, idx) =>
        idx !== todayIdx &&
        h.durationMinutes >= 30
    );
    if (validPast.length > 0) {
      const avgMin =
        validPast.reduce((acc, item) => acc + item.durationMinutes, 0) / validPast.length;
      const diff = elapsedMinutes - avgMin;
      if (diff >= 25) {
        statusLine = 'Longer sleep than usual';
      } else if (diff <= -25) {
        statusLine = 'Shorter sleep than usual';
      } else {
        statusLine = 'Right on your usual sleep rhythm';
      }
    } else {
      statusLine = sleepSession.qualityLabel || 'Sleep logged today';
    }
  } else {
    statusLine = `Target schedule: ${formatScheduleLabel(
      sleepSchedule.bedtimeHour,
      sleepSchedule.bedtimeMinute
    )} (${formatHoursMinutes(targetMinutes)})`;
  }

  // Real data insight narrative
  let weeklyInsightText =
    'Log your bedtime and wake-up times across the week to uncover sleep duration and recovery patterns.';
  if (loggedDays.length > 0) {
    const diffFromGoal = avgWeekMinutes - targetMinutes;
    if (diffFromGoal >= 15) {
      weeklyInsightText = `You averaged ${formatHoursMinutes(
        avgWeekMinutes
      )} across ${loggedDays.length} night${loggedDays.length > 1 ? 's' : ''}, exceeding your ${formatHoursMinutes(
        targetMinutes
      )} goal.`;
    } else if (diffFromGoal <= -30) {
      weeklyInsightText = `Your 7-day average is ${formatHoursMinutes(
        avgWeekMinutes
      )} (${formatHoursMinutes(Math.abs(diffFromGoal))} shy of your ${formatHoursMinutes(
        targetMinutes
      )} target). Aim for an earlier wind-down tonight.`;
    } else {
      weeklyInsightText = `Consistent weekly rhythm at ${formatHoursMinutes(
        avgWeekMinutes
      )} per night across ${loggedDays.length} logged night${loggedDays.length > 1 ? 's' : ''}.`;
    }
  }

  const sleepTimeText = formatTime24(sleepSession.bedtimeIso);
  const wakeTimeText = isSleeping ? '--:--' : formatTime24(sleepSession.wakeTimeIso);
  const selectedDay = normalizedWeek[selectedDayIdx] || normalizedWeek[todayIdx];

  const handleSaveSchedule = async () => {
    await updateSleepSchedule(draftSchedule);
    setShowSettingsModal(false);
  };

  const handlePinWidget = async () => {
    if (Platform.OS !== 'android') return;
    try {
      await requestPinWidget({ widgetName: 'SleepTrackingWidget' });
    } catch {}
  };

  return (
    <View style={[styles.screen, { paddingTop: Math.max(insets.top, 12) }]}>
      {/* Fixed Top Navigation Bar */}
      <View style={styles.topBar}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.backBtn}>
          <ChevronLeft size={24} color="#F4F7F4" />
        </Pressable>
        <Text style={styles.screenTitle}>Sleep Stats</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Top Hero Duration Summary + Settings Gear */}
        <View style={styles.heroSummaryRow}>
          <View style={styles.heroDurationCol}>
            <View style={styles.durationNumberRow}>
              <Text style={styles.durationNum}>{displayHours}</Text>
              <Text style={styles.durationUnit}> h  </Text>
              <Text style={styles.durationNum}>{displayMinutes}</Text>
              <Text style={styles.durationUnit}> m</Text>
            </View>

            <View style={styles.statusMetaRow}>
              <View style={styles.statusIconChip}>
                <Clock size={11} color="#111713" strokeWidth={2.6} />
              </View>
              <Text style={styles.statusText} numberOfLines={1}>
                {statusLine}
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() => {
              setDraftSchedule(sleepSchedule);
              setShowSettingsModal(true);
            }}
            style={({ pressed }) => [styles.gearBtn, pressed && { opacity: 0.8 }]}
            hitSlop={8}
          >
            <Settings size={19} color="#B8CCC0" />
          </Pressable>
        </View>

        {/* Center Transparent-Background Illustration */}
        <View style={styles.illustrationCanvas}>
          <Image
            source={{ uri: statsHeroUri }}
            style={styles.heroArtwork}
            contentFit="contain"
            cachePolicy="memory-disk"
            transition={220}
          />
        </View>

        {/* Rounded Bottom Sheet: More Info + Full Weekly Stats & Insights */}
        <View
          style={[
            styles.bottomSheet,
            { paddingBottom: Math.max(insets.bottom + 24, 34) },
          ]}
        >
          <View style={styles.sheetGrabber} />

          <View style={styles.sheetHeaderRow}>
            <Text style={styles.sheetTitle}>More Info</Text>
            <View style={styles.sheetDotsRow}>
              <View style={styles.sheetDotMuted} />
              <View style={styles.sheetDotMuted} />
              <View style={styles.sheetDotActive} />
            </View>
          </View>

          {/* Two Clean Sleep & Wake Time Cards */}
          <View style={styles.infoCardsRow}>
            <View style={styles.infoCard}>
              <View style={[styles.infoIconBox, styles.sleepIconBox]}>
                <Moon size={19} color="#34D399" />
              </View>
              <View style={styles.infoTextCol}>
                <Text style={styles.infoTimeValue}>{sleepTimeText}</Text>
                <Text style={styles.infoTimeLabel}>Start Sleeping</Text>
              </View>
            </View>

            <View style={styles.infoCard}>
              <View style={[styles.infoIconBox, styles.wakeIconBox]}>
                <Sun size={19} color="#7AE69E" />
              </View>
              <View style={styles.infoTextCol}>
                <Text style={styles.infoTimeValue}>{wakeTimeText}</Text>
                <Text style={styles.infoTimeLabel}>Wake Up</Text>
              </View>
            </View>
          </View>

          {/* Quick Sleep Session Toggle */}
          <View style={styles.actionsRow}>
            {isSleeping ? (
              <Pressable
                onPress={wakeUp}
                style={({ pressed }) => [styles.primarySleepBtn, styles.wakeBtn, pressed && { opacity: 0.9 }]}
              >
                <Sun size={17} color="#111713" />
                <Text style={[styles.primarySleepBtnText, { color: '#111713' }]}>I Woke Up</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={startSleep}
                style={({ pressed }) => [styles.primarySleepBtn, pressed && { opacity: 0.9 }]}
              >
                <Moon size={17} color="#FFFFFF" />
                <Text style={styles.primarySleepBtnText}>Going to Bed</Text>
              </Pressable>
            )}
          </View>

          {/* Entire Weekly Stats & Insights Section */}
          <View style={styles.weeklyDivider} />

          <View style={styles.weeklyHeaderRow}>
            <Text style={styles.weeklyTitle}>Weekly Sleep Stats</Text>
            <Text style={styles.weeklySubCount}>{loggedDays.length}/7 nights</Text>
          </View>

          {/* 3 Weekly KPI Summary Tiles */}
          <View style={styles.weeklyKpiRow}>
            <View style={styles.weeklyKpiTile}>
              <Text style={styles.weeklyKpiLabel}>WEEKLY AVG</Text>
              <Text style={styles.weeklyKpiVal}>
                {avgWeekMinutes > 0 ? formatHoursMinutes(avgWeekMinutes) : '0h 0m'}
              </Text>
            </View>

            <View style={styles.weeklyKpiTile}>
              <Text style={styles.weeklyKpiLabel}>BEST NIGHT</Text>
              <Text style={[styles.weeklyKpiVal, { color: '#7AE69E' }]}>
                {bestNightMinutes > 0 ? formatHoursMinutes(bestNightMinutes) : '0h 0m'}
              </Text>
            </View>

            <View style={styles.weeklyKpiTile}>
              <Text style={styles.weeklyKpiLabel}>GOAL</Text>
              <Text style={styles.weeklyKpiVal}>{formatHoursMinutes(targetMinutes)}</Text>
            </View>
          </View>

          {/* 7-Day Interactive Duration Bars */}
          <View style={styles.weeklyChartCard}>
            <View style={styles.barsRow}>
              {normalizedWeek.map((day, idx) => {
                const isSelected = idx === selectedDayIdx;
                const isToday = idx === todayIdx;
                const hasSleep = day.durationMinutes > 0;
                const heightPct = hasSleep
                  ? Math.max(14, Math.min(100, Math.round((day.durationMinutes / maxBarScaleMinutes) * 100)))
                  : 0;
                const hrsShort = hasSleep ? `${(day.durationMinutes / 60).toFixed(1)}h` : '–';

                return (
                  <Pressable
                    key={day.date || idx}
                    onPress={() => setSelectedDayIdx(idx)}
                    style={styles.barColumn}
                  >
                    <Text
                      style={[
                        styles.barHourLabel,
                        isSelected && styles.barHourLabelActive,
                        !hasSleep && { color: '#586A5E' },
                      ]}
                    >
                      {hrsShort}
                    </Text>

                    <View style={[styles.barTrack, isSelected && styles.barTrackSelected]}>
                      {hasSleep ? (
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: `${heightPct}%`,
                              backgroundColor:
                                day.durationMinutes >= targetMinutes
                                  ? '#22A85A'
                                  : day.durationMinutes >= 360
                                  ? '#4B7761'
                                  : '#7AE69E',
                            },
                          ]}
                        />
                      ) : (
                        <View style={styles.barEmptyPip} />
                      )}
                    </View>

                    <Text
                      style={[
                        styles.barDayText,
                        isToday && styles.barDayToday,
                        isSelected && styles.barDaySelected,
                      ]}
                    >
                      {day.dayLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Selected Day Sleep & Wake Breakdown */}
            {selectedDay && (
              <View style={styles.selectedDayDetails}>
                <Text style={styles.selectedDayHeadline}>
                  {selectedDay.dayLabel} ({selectedDay.date})
                </Text>
                <Text style={styles.selectedDaySummary}>
                  {selectedDay.durationMinutes > 0
                    ? `${formatHoursMinutes(selectedDay.durationMinutes)} · Slept ${formatTime12Short(
                        selectedDay.bedtimeIso
                      )} → Woke ${formatTime12Short(selectedDay.wakeTimeIso)}`
                    : 'No sleep logged for this night'}
                </Text>
              </View>
            )}
          </View>

          {/* Insight Banner */}
          <View style={styles.insightBox}>
            <Sparkles size={15} color="#7AE69E" style={{ marginTop: 1 }} />
            <Text style={styles.insightText}>{weeklyInsightText}</Text>
          </View>

          {onNavigateToHistory && (
            <Pressable
              onPress={onNavigateToHistory}
              style={({ pressed }) => [styles.fullInsightsBtn, pressed && { opacity: 0.85 }]}
            >
              <BarChart3 size={15} color="#7AE69E" />
              <Text style={styles.fullInsightsText}>Open Full Progress &amp; Insights</Text>
              <ChevronRight size={15} color="#7AE69E" />
            </Pressable>
          )}
        </View>
      </ScrollView>

      {/* Sleep Schedule Settings Modal (Triggered by Top-Right Gear Button) */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Sleep Schedule</Text>
              <Pressable onPress={() => setShowSettingsModal(false)} hitSlop={8}>
                <X size={20} color="#9BB0A3" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.modalSectionLabel}>Target Bedtime</Text>
              <View style={styles.presetGrid}>
                {BEDTIME_PRESETS.map((preset) => {
                  const selected =
                    draftSchedule.bedtimeHour === preset.hour &&
                    draftSchedule.bedtimeMinute === preset.minute;
                  return (
                    <Pressable
                      key={preset.label}
                      onPress={() =>
                        setDraftSchedule((prev) => ({
                          ...prev,
                          bedtimeHour: preset.hour,
                          bedtimeMinute: preset.minute,
                        }))
                      }
                      style={[styles.presetChip, selected && styles.presetChipActive]}
                    >
                      <Text style={[styles.presetChipText, selected && styles.presetChipTextActive]}>
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.modalSectionLabel, { marginTop: 16 }]}>Sleep Goal Duration</Text>
              <View style={styles.presetGrid}>
                {DURATION_PRESETS.map((mins) => {
                  const selected = draftSchedule.targetDurationMinutes === mins;
                  const hLabel = mins % 60 === 0 ? `${mins / 60}h` : `${(mins / 60).toFixed(1)}h`;
                  return (
                    <Pressable
                      key={mins}
                      onPress={() =>
                        setDraftSchedule((prev) => ({
                          ...prev,
                          targetDurationMinutes: mins,
                        }))
                      }
                      style={[styles.presetChip, selected && styles.presetChipActive]}
                    >
                      <Text style={[styles.presetChipText, selected && styles.presetChipTextActive]}>
                        {hLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {Platform.OS === 'android' && (
                <View style={styles.modalUtilityRow}>
                  <Pressable onPress={handlePinWidget} style={styles.modalUtilityBtn}>
                    <Plus size={14} color="#7AE69E" />
                    <Text style={styles.modalUtilityText}>Pin Home Widget</Text>
                  </Pressable>
                </View>
              )}
            </ScrollView>

            <Pressable onPress={handleSaveSchedule} style={styles.modalSaveBtn}>
              <Text style={styles.modalSaveText}>Save Schedule</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#111311',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  screenTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 20,
    color: '#F4F7F4',
    letterSpacing: -0.2,
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroSummaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 4,
  },
  heroDurationCol: {
    flex: 1,
    minWidth: 0,
    paddingRight: 12,
  },
  durationNumberRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  durationNum: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 44,
    lineHeight: 50,
    color: '#FFFFFF',
    letterSpacing: -1,
  },
  durationUnit: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 20,
    color: '#8EA295',
  },
  statusMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 8,
  },
  statusIconChip: {
    width: 18,
    height: 18,
    borderRadius: 5,
    backgroundColor: '#7AE69E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13.5,
    color: '#A7B8AC',
  },
  gearBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#1B241E',
    borderWidth: 1,
    borderColor: '#28362D',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  illustrationCanvas: {
    height: 226,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  heroArtwork: {
    width: '100%',
    maxWidth: 310,
    height: 210,
  },
  bottomSheet: {
    flex: 1,
    backgroundColor: '#19221C',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: '#27362C',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  sheetGrabber: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#314438',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 17,
    color: '#F4F7F4',
  },
  sheetDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sheetDotMuted: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#304437',
  },
  sheetDotActive: {
    width: 12,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#34D399',
  },
  infoCardsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  infoCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111613',
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#233128',
    gap: 12,
  },
  infoIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sleepIconBox: {
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
  },
  wakeIconBox: {
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
  },
  infoTextCol: {
    flex: 1,
    minWidth: 0,
  },
  infoTimeValue: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 17,
    color: '#F4F7F4',
  },
  infoTimeLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11.5,
    color: '#8EA295',
    marginTop: 2,
  },
  actionsRow: {
    marginTop: 2,
  },
  primarySleepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#22A85A',
    borderRadius: 14,
    paddingVertical: 13,
  },
  wakeBtn: {
    backgroundColor: '#7AE69E',
  },
  primarySleepBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14.5,
    color: '#FFFFFF',
  },
  weeklyDivider: {
    height: 1,
    backgroundColor: '#27362C',
    marginVertical: 20,
  },
  weeklyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  weeklyTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 16,
    color: '#F4F7F4',
  },
  weeklySubCount: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#7AE69E',
  },
  weeklyKpiRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  weeklyKpiTile: {
    flex: 1,
    backgroundColor: '#111613',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#233128',
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  weeklyKpiLabel: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9,
    letterSpacing: 0.5,
    color: '#7C9083',
  },
  weeklyKpiVal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 15,
    color: '#F4F7F4',
    marginTop: 4,
  },
  weeklyChartCard: {
    backgroundColor: '#111613',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#233128',
    padding: 14,
    marginBottom: 12,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 6,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
  },
  barHourLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: '#8EA295',
    marginBottom: 6,
  },
  barHourLabelActive: {
    color: '#7AE69E',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  barTrack: {
    width: 18,
    height: 82,
    borderRadius: 9,
    backgroundColor: '#1B241E',
    justifyContent: 'flex-end',
    alignItems: 'center',
    overflow: 'hidden',
    paddingBottom: 2,
  },
  barTrackSelected: {
    borderWidth: 1,
    borderColor: '#7AE69E',
  },
  barFill: {
    width: '100%',
    borderRadius: 8,
  },
  barEmptyPip: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#314237',
    marginBottom: 6,
  },
  barDayText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#7E9285',
    marginTop: 6,
  },
  barDayToday: {
    color: '#F4F7F4',
  },
  barDaySelected: {
    color: '#7AE69E',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  selectedDayDetails: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#212E25',
  },
  selectedDayHeadline: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#F4F7F4',
  },
  selectedDaySummary: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#95AA9C',
    marginTop: 2,
  },
  insightBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: 'rgba(34, 168, 90, 0.12)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.24)',
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginBottom: 12,
  },
  insightText: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#C9DED0',
  },
  fullInsightsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#111613',
    borderWidth: 1,
    borderColor: '#26362C',
    borderRadius: 13,
    paddingVertical: 11,
  },
  fullInsightsText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13,
    color: '#7AE69E',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  modalCard: {
    backgroundColor: '#19221C',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#29392E',
    maxHeight: '80%',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 18,
    color: '#F4F7F4',
  },
  modalSectionLabel: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#9DB2A4',
    marginBottom: 8,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    backgroundColor: '#111613',
    borderWidth: 1,
    borderColor: '#26342B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  presetChipActive: {
    backgroundColor: 'rgba(34, 168, 90, 0.22)',
    borderColor: '#22A85A',
  },
  presetChipText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
    color: '#B6C7BC',
  },
  presetChipTextActive: {
    color: '#7AE69E',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  modalUtilityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 18,
  },
  modalUtilityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#111613',
    borderWidth: 1,
    borderColor: '#27372D',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  modalUtilityText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: Colors.lightSage,
  },
  modalSaveBtn: {
    marginTop: 18,
    backgroundColor: '#22A85A',
    borderRadius: 13,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalSaveText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14,
    color: '#FFFFFF',
  },
});

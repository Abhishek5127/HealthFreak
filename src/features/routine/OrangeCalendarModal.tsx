import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import { StepSummary } from '../activity/types/pedometer.types';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const WEEKDAY_HEADERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export interface CalendarDayProgress {
  dateIso: string;
  progressPct: number;
  hasActivity: boolean;
}

interface OrangeCalendarModalProps {
  visible: boolean;
  todayIso: string;
  selectedDateIso: string;
  completionsByDate: Record<string, Record<string, boolean>>;
  stepHistoryByDate: Record<string, StepSummary>;
  totalHabitsCount: number;
  onSelectDate: (dateIso: string) => void;
  onClose: () => void;
}

interface MonthSpec {
  year: number;
  monthIndex: number; // 0..11
  title: string;
  cells: ({ day: number; dateIso: string } | null)[];
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function buildMonthSpec(year: number, monthIndex: number): MonthSpec {
  const firstDayWeekday = new Date(year, monthIndex, 1).getDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: ({ day: number; dateIso: string } | null)[] = [];

  for (let i = 0; i < firstDayWeekday; i++) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      dateIso: toIsoDate(year, monthIndex, d),
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  return {
    year,
    monthIndex,
    title: `${MONTHS_SHORT[monthIndex]} ${year}`,
    cells,
  };
}

export function formatRoutineDateTitle(dateIso: string): {
  headline: string;
  weekdayLabel: string;
} {
  const parts = dateIso.split('-').map((n) => parseInt(n, 10));
  const d =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0)
      : new Date();
  const day = d.getDate();
  const mon = MONTHS_SHORT[d.getMonth()] || 'Jan';
  const year = d.getFullYear();
  const weekdayLabel = d.toLocaleDateString('en-US', { weekday: 'long' });
  return {
    headline: `${day} - ${mon} ${year}`,
    weekdayLabel,
  };
}

export const OrangeCalendarModal: React.FC<OrangeCalendarModalProps> = ({
  visible,
  todayIso,
  selectedDateIso,
  completionsByDate,
  stepHistoryByDate,
  totalHabitsCount,
  onSelectDate,
  onClose,
}) => {
  const { width: winWidth } = useWindowDimensions();
  const cardWidth = Math.min(358, Math.max(296, winWidth - 28));
  const cardHeight = 432;
  const monthScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const todayDateObj = useMemo(() => {
    const parts = todayIso.split('-').map((n) => parseInt(n, 10));
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
    }
    return new Date();
  }, [todayIso]);

  const months = useMemo<MonthSpec[]>(() => {
    const curY = todayDateObj.getFullYear();
    const curM = todayDateObj.getMonth();
    const prevM = curM === 0 ? 11 : curM - 1;
    const prevY = curM === 0 ? curY - 1 : curY;
    return [buildMonthSpec(prevY, prevM), buildMonthSpec(curY, curM)];
  }, [todayDateObj]);

  const [activePage, setActivePage] = useState<number>(1);
  const shimmerProgress = useSharedValue<number>(0);

  // One-month historical window lower bound (approx 31 days before today)
  const earliestAllowedIso = useMemo(() => {
    const minDate = new Date(todayDateObj);
    minDate.setDate(todayDateObj.getDate() - 31);
    return toIsoDate(minDate.getFullYear(), minDate.getMonth(), minDate.getDate());
  }, [todayDateObj]);

  useEffect(() => {
    if (!visible) {
      cancelAnimation(shimmerProgress);
      return;
    }

    shimmerProgress.value = 0;
    shimmerProgress.value = withRepeat(
      withTiming(1, {
        duration: 5500,
        easing: Easing.linear,
      }),
      -1,
      false
    );

    // Jump horizontally to selected date's month (defaults to Today's Month = page 1)
    const selMonthPrefix = selectedDateIso.slice(0, 7);
    const prevMonthPrefix = `${months[0].year}-${String(months[0].monthIndex + 1).padStart(
      2,
      '0'
    )}`;
    const initialPage = selMonthPrefix === prevMonthPrefix ? 0 : 1;

    const timer = setTimeout(() => {
      setActivePage(initialPage);
      monthScrollRef.current?.scrollTo({
        x: initialPage * cardWidth,
        animated: false,
      });
    }, 30);

    return () => {
      clearTimeout(timer);
      cancelAnimation(shimmerProgress);
    };
  }, [cardWidth, months, selectedDateIso, shimmerProgress, visible]);

  const animatedGradientStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -shimmerProgress.value * cardWidth },
      { translateY: -shimmerProgress.value * cardHeight },
    ],
  }), [cardHeight, cardWidth]);

  const getProgressForDate = (dateIso: string): CalendarDayProgress => {
    if (dateIso > todayIso || dateIso < earliestAllowedIso) {
      return { dateIso, progressPct: 0, hasActivity: false };
    }
    const dayHabits = completionsByDate[dateIso] || {};
    const doneHabitCount = Object.values(dayHabits).filter(Boolean).length;
    const habitDenominator = Math.max(1, totalHabitsCount || 5);
    const habitRatio = Math.min(1, doneHabitCount / habitDenominator);

    const stepSummary = stepHistoryByDate[dateIso];
    const stepRatio =
      stepSummary && stepSummary.steps > 0
        ? Math.min(1, stepSummary.steps / Math.max(1000, stepSummary.stepGoal || 8000))
        : 0;

    const combined =
      doneHabitCount > 0 && stepRatio > 0
        ? Math.round((habitRatio * 0.65 + stepRatio * 0.35) * 100)
        : Math.round(Math.max(habitRatio, stepRatio) * 100);

    return {
      dateIso,
      progressPct: Math.min(100, combined),
      hasActivity: doneHabitCount > 0 || (stepSummary?.steps || 0) > 0,
    };
  };

  const scrollToMonthPage = (pageIdx: number) => {
    const safePage = Math.max(0, Math.min(1, pageIdx));
    setActivePage(safePage);
    monthScrollRef.current?.scrollTo({
      x: safePage * cardWidth,
      animated: true,
    });
  };

  const visibleMonth = months[activePage] || months[1];
  const selectedDayInfo = getProgressForDate(selectedDateIso);
  const selectedFormatted = formatRoutineDateTitle(selectedDateIso);

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <Animated.View
        entering={FadeIn.duration(200)}
        exiting={FadeOut.duration(160)}
        style={styles.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <Animated.View
          entering={FadeInDown.duration(340).easing(Easing.bezier(0.22, 1, 0.36, 1))}
          exiting={FadeOut.duration(180)}
          style={[styles.cardShell, { width: cardWidth, height: cardHeight }]}
        >
          <LinearGradient
            colors={['#271913', '#442416', '#8D3C19', '#CC5F26', '#E07233']}
            locations={[0, 0.25, 0.56, 0.84, 1]}
            start={{ x: 0.14, y: 0 }}
            end={{ x: 0.62, y: 1 }}
            style={styles.gradientCard}
          >
            {/* Flowing diagonal sheen matching Home Orange Card (bottom-right -> top-left) */}
            <View pointerEvents="none" style={styles.shimmerClip}>
              <Animated.View
                style={[
                  { width: cardWidth * 2, height: cardHeight * 2 },
                  animatedGradientStyle,
                ]}
              >
                <LinearGradient
                  colors={[
                    'rgba(255, 134, 64, 0.0)',
                    'rgba(255, 162, 92, 0.36)',
                    'rgba(255, 134, 64, 0.0)',
                    'rgba(255, 162, 92, 0.36)',
                    'rgba(255, 134, 64, 0.0)',
                  ]}
                  locations={[0, 0.25, 0.5, 0.75, 1]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.fullFill}
                />
              </Animated.View>
            </View>

            {/* Warm radial glow wash matching Home Orange Card */}
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
                <Defs>
                  <RadialGradient id="calWarmGlow" cx="56%" cy="88%" rx="65%" ry="55%">
                    <Stop offset="0%" stopColor="#FF8E47" stopOpacity="0.48" />
                    <Stop offset="55%" stopColor="#D8652B" stopOpacity="0.16" />
                    <Stop offset="100%" stopColor="#271913" stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="100" height="100" fill="url(#calWarmGlow)" />
              </Svg>
            </View>

            {/* Top Month Navigation Header */}
            <View style={styles.topHeader}>
              <View>
                <Text style={styles.eyebrowText}>Progress Archive</Text>
                <Text style={styles.monthTitleSerif}>{visibleMonth.title}</Text>
              </View>

              <View style={styles.headerControls}>
                <Pressable
                  onPress={() => scrollToMonthPage(activePage - 1)}
                  disabled={activePage === 0}
                  style={[styles.navArrowBtn, activePage === 0 && styles.navArrowDisabled]}
                  hitSlop={8}
                >
                  <ChevronLeft size={16} color="#FFFFFF" strokeWidth={2.3} />
                </Pressable>

                <Pressable
                  onPress={() => scrollToMonthPage(activePage + 1)}
                  disabled={activePage === 1}
                  style={[styles.navArrowBtn, activePage === 1 && styles.navArrowDisabled]}
                  hitSlop={8}
                >
                  <ChevronRight size={16} color="#FFFFFF" strokeWidth={2.3} />
                </Pressable>

                <Pressable
                  onPress={onClose}
                  style={styles.closeBtn}
                  hitSlop={8}
                >
                  <X size={15} color="#FFFFFF" strokeWidth={2.4} />
                </Pressable>
              </View>
            </View>

            {/* Month Pager Dots */}
            <View style={styles.monthDotsRow}>
              <View style={[styles.monthDot, activePage === 0 && styles.monthDotActive]} />
              <View style={[styles.monthDot, activePage === 1 && styles.monthDotActive]} />
            </View>

            {/* Horizontally Scrollable 2-Month Grid (Previous Month <-> Current Month) */}
            <ScrollView
              ref={monthScrollRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              scrollEventThrottle={16}
              onMomentumScrollEnd={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / cardWidth);
                setActivePage(Math.max(0, Math.min(1, idx)));
              }}
              onScroll={(e) => {
                if (Platform.OS === 'web') {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / cardWidth);
                  if (idx !== activePage && (idx === 0 || idx === 1)) {
                    setActivePage(idx);
                  }
                }
              }}
              style={styles.horizontalPager}
            >
              {months.map((m) => (
                <View key={m.title} style={[styles.monthPage, { width: cardWidth }]}>
                  <View style={styles.weekdayRow}>
                    {WEEKDAY_HEADERS.map((wd, wi) => (
                      <Text key={`${wd}_${wi}`} style={styles.weekdayColLabel}>
                        {wd}
                      </Text>
                    ))}
                  </View>

                  <View style={styles.daysGrid}>
                    {m.cells.map((cell, ci) => {
                      if (!cell) {
                        return <View key={`empty_${ci}`} style={styles.dayCellSlot} />;
                      }

                      const isSelected = cell.dateIso === selectedDateIso;
                      const isToday = cell.dateIso === todayIso;
                      const isDisabled =
                        cell.dateIso > todayIso || cell.dateIso < earliestAllowedIso;
                      const info = getProgressForDate(cell.dateIso);

                      return (
                        <Pressable
                          key={cell.dateIso}
                          disabled={isDisabled}
                          onPress={() => onSelectDate(cell.dateIso)}
                          style={({ pressed }) => [
                            styles.dayCellSlot,
                            pressed && !isDisabled && { opacity: 0.75 },
                          ]}
                        >
                          <View
                            style={[
                              styles.dayPill,
                              isToday && !isSelected && styles.dayPillTodayRing,
                              isSelected && styles.dayPillSelected,
                              isDisabled && styles.dayPillDisabled,
                            ]}
                          >
                            <Text
                              style={[
                                styles.dayNumText,
                                isSelected && styles.dayNumTextSelected,
                                isDisabled && styles.dayNumTextDisabled,
                              ]}
                            >
                              {cell.day}
                            </Text>
                            {info.hasActivity && !isDisabled ? (
                              <View
                                style={[
                                  styles.activityDot,
                                  isSelected && styles.activityDotSelected,
                                ]}
                              />
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </ScrollView>

            {/* Bottom Selected Day Quick Summary */}
            <View style={styles.footerBar}>
              <Text style={styles.footerDateLabel} numberOfLines={1}>
                {selectedFormatted.headline}
              </Text>
              <Text style={styles.footerPctLabel}>
                {selectedDayInfo.progressPct}% done
              </Text>
            </View>
          </LinearGradient>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 6, 5, 0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
  },
  cardShell: {
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.42,
    shadowRadius: 28,
    elevation: 16,
  },
  gradientCard: {
    flex: 1,
    paddingTop: 18,
    paddingBottom: 14,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  shimmerClip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  fullFill: {
    width: '100%',
    height: '100%',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  eyebrowText: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 15,
    color: 'rgba(255, 255, 255, 0.78)',
  },
  monthTitleSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    lineHeight: 35,
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  headerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  navArrowBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navArrowDisabled: {
    opacity: 0.35,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  monthDotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
    marginTop: 2,
    marginBottom: 4,
  },
  monthDot: {
    width: 14,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  monthDotActive: {
    width: 24,
    backgroundColor: '#FFFFFF',
  },
  horizontalPager: {
    flex: 1,
  },
  monthPage: {
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayColLabel: {
    flex: 1,
    textAlign: 'center',
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.62)',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCellSlot: {
    width: '14.2857%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dayPillTodayRing: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.55)',
  },
  dayPillSelected: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  dayPillDisabled: {
    opacity: 0.26,
  },
  dayNumText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 17,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  dayNumTextSelected: {
    color: '#271913',
  },
  dayNumTextDisabled: {
    color: 'rgba(255, 255, 255, 0.72)',
  },
  activityDot: {
    position: 'absolute',
    bottom: 2.5,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FDE68A',
  },
  activityDotSelected: {
    backgroundColor: '#CC5F26',
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.24)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  footerDateLabel: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 19,
    color: '#FFFFFF',
  },
  footerPctLabel: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.9)',
  },
});

import React, { useState, useMemo, useEffect, useRef, useCallback, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  ScrollView,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Platform,
  Image,
  Animated,
  Easing,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ExpoImage } from 'expo-image';
import {
  Send,
  Phone,
  Paperclip,
  ArrowUpRight,
  Calendar,
  Dumbbell,
  Play,
  Utensils,
  Moon,
  CheckCircle2,
} from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import { ChatMessage, WorkoutActivityData, MealClarificationData } from '../../types';
import { MealType } from '../../types/meal';
import { MealClarificationCard } from './components/MealClarificationCard';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { getCachedExerciseImageSource } from '../../services/exerciseMediaService';
import { GlassCard } from '../../components/common/GlassCard';
import { GlassButton } from '../../components/common/GlassButton';
import { IOSControlCenterGlassButton } from '../../components/common/IOSControlCenterGlassButton';
import { GRAIN_TEXTURE } from '../../utils/glassTheme';

interface ChatBubbleItemProps {
  msg: ChatMessage;
  onActionLink: (type: string, workout?: WorkoutActivityData) => void;
  onOpenWorkout: (workout: WorkoutActivityData) => void;
  onConfirmMealClarification: (
    messageId: string,
    clarification: MealClarificationData,
    mealCategory: MealType,
    items: Array<{
      name: string;
      quantity: number;
      gramsPerUnit: number;
      unitLabel?: string;
      per100g?: { calories: number; protein: number; carbs: number; fat: number; fiber: number };
    }>
  ) => Promise<void>;
}

interface ChartRow {
  dayLabel: string;
  shortLabel: string;
  detail: string;
}

function parseStructuredChart(text: string): {
  intro: string;
  rows: ChartRow[];
  outro: string;
} | null {
  if (!text) return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const dayRegex = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Day\s*\d+)\s*[:\-–]\s*(.+)$/i;

  const rows: ChartRow[] = [];
  const introLines: string[] = [];
  const outroLines: string[] = [];

  for (const line of lines) {
    const match = line.match(dayRegex);
    if (match) {
      const rawDay = match[1].trim();
      const shortLabel = rawDay.toLowerCase().startsWith('day')
        ? rawDay.toUpperCase()
        : rawDay.slice(0, 3).toUpperCase();
      rows.push({
        dayLabel: rawDay,
        shortLabel,
        detail: match[2].trim(),
      });
    } else if (rows.length === 0) {
      introLines.push(line);
    } else {
      outroLines.push(line);
    }
  }

  if (rows.length < 3) {
    // Fallback: parse inline weekday lists inside a paragraph (e.g. "Monday palak, Tuesday broccoli...")
    const inlineParts = text
      .split(/(?=\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b)/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const inlineDayRegex = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b[\s:,\-–]*(.+)$/i;
    const inlineRows: ChartRow[] = [];
    let inlineIntro = '';

    for (const part of inlineParts) {
      const m = part.match(inlineDayRegex);
      if (m) {
        const rawDay = m[1].trim();
        let detail = m[2].trim().replace(/(?:,|\band\b|\baur\b)\s*$/i, '').trim();
        if (detail) {
          inlineRows.push({
            dayLabel: rawDay,
            shortLabel: rawDay.slice(0, 3).toUpperCase(),
            detail,
          });
        }
      } else if (inlineRows.length === 0) {
        inlineIntro = inlineIntro ? `${inlineIntro} ${part}` : part;
      }
    }

    if (inlineRows.length >= 3) {
      return {
        intro: inlineIntro,
        rows: inlineRows,
        outro: '',
      };
    }
    return null;
  }
  return {
    intro: introLines.join(' '),
    rows,
    outro: outroLines.join(' '),
  };
}

const ChatBubbleItem = memo<ChatBubbleItemProps>(
  ({ msg, onActionLink, onOpenWorkout, onConfirmMealClarification }) => {
    const isUser = msg.sender === 'user';
    const parsedChart = !isUser && !msg.mealChart ? parseStructuredChart(msg.text) : null;
    const [mealChartExpanded, setMealChartExpanded] = useState(false);
    const [expandedMealDayIdx, setExpandedMealDayIdx] = useState<number | null>(0);

    return (
      <View
        style={[
          styles.messageRow,
          isUser ? styles.messageRowUser : styles.messageRowCoach,
        ]}
      >
        {!isUser && (
          <View style={styles.coachInlineHeader}>
            <View style={styles.bubbleMiniAvatar}>
              <Image
                source={COACH_ALEX_AVATAR}
                style={styles.bubbleMiniAvatarImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.coachInlineLabel}>Coach Mack</Text>
          </View>
        )}

        <View
          style={[
            styles.bubbleContainer,
            isUser ? styles.bubbleUser : styles.bubbleCoach,
          ]}
        >
          {parsedChart ? (
            <View>
              {parsedChart.intro ? (
                <Text style={[styles.messageText, styles.messageTextCoach, { marginBottom: 10 }]}>
                  {parsedChart.intro}
                </Text>
              ) : null}

              <View style={styles.chartCard}>
                <View style={styles.chartCardHeader}>
                  <Calendar size={14} color="#7AE69E" />
                  <Text style={styles.chartCardTitle}>
                    {parsedChart.rows.length}-DAY PERSONALIZED CHART
                  </Text>
                </View>

                <View style={styles.chartRowsList}>
                  {parsedChart.rows.map((row, idx) => (
                    <View key={`${row.dayLabel}_${idx}`} style={styles.chartRow}>
                      <View style={styles.chartDayPill}>
                        <Text style={styles.chartDayPillText}>{row.shortLabel}</Text>
                      </View>
                      <Text style={styles.chartRowDetail}>{row.detail}</Text>
                    </View>
                  ))}
                </View>
              </View>

              {parsedChart.outro ? (
                <Text style={[styles.messageText, styles.messageTextCoach, { marginTop: 10 }]}>
                  {parsedChart.outro}
                </Text>
              ) : null}
            </View>
          ) : (
            <Text
              style={[
                styles.messageText,
                isUser ? styles.messageTextUser : styles.messageTextCoach,
              ]}
            >
              {msg.text}
            </Text>
          )}

          {msg.workoutActivity && msg.workoutActivity.exercises?.length > 0 && (
            <GlassCard
              accentColor="#FFFFFF"
              borderRadius={22}
              style={styles.workoutCard}
              contentStyle={styles.workoutCardInner}
            >
              {/* Personalized Header */}
              <View style={styles.workoutCardHeader}>
                <View style={styles.workoutIconBadge}>
                  <Dumbbell size={15} color="#7AE69E" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.workoutTailoredTag}>TAILORED FOR YOU</Text>
                  <Text style={styles.workoutCardTitle} numberOfLines={1}>
                    {msg.workoutActivity.title}
                  </Text>
                </View>
                <View style={styles.workoutDurationChip}>
                  <Text style={styles.workoutDurationChipText}>
                    {msg.workoutActivity.totalDurationMin} min
                  </Text>
                </View>
              </View>

              {/* Compact Summary */}
              <Text style={styles.workoutCardMeta} numberOfLines={1}>
                {msg.workoutActivity.exercises.length} exercises •{' '}
                {msg.workoutActivity.location === 'gym' ? 'Gym' : 'Home'}
              </Text>

              {/* Clean Darker Exercise Preview Rows (Top 3) */}
              <View style={styles.workoutExercisePreviewList}>
                {msg.workoutActivity.exercises.slice(0, 3).map((ex, exIdx) => (
                  <View key={`${ex.sourceId}_${exIdx}`} style={styles.workoutExerciseRow}>
                    <ExpoImage
                      source={getCachedExerciseImageSource(
                        ex.thumbUrl,
                        ex.thumbPath,
                        ex.sourceId,
                        ex.name
                      )}
                      style={styles.workoutThumb}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.workoutExName} numberOfLines={1}>
                        {exIdx + 1}. {ex.name.replace(/\s*\((?:male|female)\)\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim()}
                      </Text>
                      <Text style={styles.workoutExMeta} numberOfLines={1}>
                        {ex.targetMuscle}
                      </Text>
                    </View>
                    <View style={styles.workoutSetsPill}>
                      <Text style={styles.workoutSetsPillText}>
                        {ex.sets}×{ex.reps ? ex.reps : `${ex.durationSeconds || 30}s`}
                      </Text>
                    </View>
                  </View>
                ))}
                {msg.workoutActivity.exercises.length > 3 && (
                  <Text style={styles.workoutMoreText}>
                    +{msg.workoutActivity.exercises.length - 3} more exercises in routine
                  </Text>
                )}
              </View>

              <IOSControlCenterGlassButton
                title="Start Guided Workout"
                variant="frostedEmerald"
                height={48}
                hideRightIndicator
                icon={<Play size={14} color="#7AE69E" fill="#7AE69E" />}
                onPress={() => onOpenWorkout(msg.workoutActivity!)}
                style={styles.workoutStartGlassBtn}
                textStyle={styles.workoutStartGlassBtnText}
              />
            </GlassCard>
          )}

          {msg.mealChart && msg.mealChart.days?.length > 0 && (
            <GlassCard
              accentColor="#FFFFFF"
              borderRadius={22}
              style={styles.workoutCard}
              contentStyle={styles.workoutCardInner}
            >
              <View style={styles.workoutCardHeader}>
                <View style={styles.workoutIconBadge}>
                  <Utensils size={15} color="#7AE69E" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.workoutTailoredTag}>TAILORED FOR YOU</Text>
                  <Text style={styles.workoutCardTitle} numberOfLines={1}>
                    {msg.mealChart.title}
                  </Text>
                </View>
                <View style={styles.workoutDurationChip}>
                  <Text style={styles.workoutDurationChipText}>
                    {msg.mealChart.days.length} days
                  </Text>
                </View>
              </View>

              <Text style={styles.workoutCardMeta} numberOfLines={1}>
                {msg.mealChart.subtitle || msg.mealChart.goalFocus}
              </Text>

              <View style={styles.workoutExercisePreviewList}>
                {(mealChartExpanded ? msg.mealChart.days : msg.mealChart.days.slice(0, 3)).map(
                  (dayItem, dayIdx) => {
                    const isDayOpen = mealChartExpanded || expandedMealDayIdx === dayIdx;
                    return (
                      <Pressable
                        key={`${dayItem.day}_${dayIdx}`}
                        onPress={() =>
                          setExpandedMealDayIdx((prev) => (prev === dayIdx ? null : dayIdx))
                        }
                        style={styles.mealChartDayRow}
                      >
                        <View style={styles.mealChartDayBadge}>
                          <Text style={styles.mealChartDayBadgeText}>
                            {dayItem.shortDay || dayItem.day.slice(0, 3).toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.workoutExName} numberOfLines={1}>
                            {dayIdx + 1}. {dayItem.day}
                            {dayItem.focusTag ? ` • ${dayItem.focusTag}` : ''}
                          </Text>
                          {isDayOpen ? (
                            <View style={styles.mealChartSlotsWrap}>
                              <Text style={styles.mealChartSlotText}>
                                <Text style={styles.mealChartSlotLabel}>Breakfast: </Text>
                                {dayItem.breakfast}
                              </Text>
                              <Text style={styles.mealChartSlotText}>
                                <Text style={styles.mealChartSlotLabel}>Lunch: </Text>
                                {dayItem.lunch}
                              </Text>
                              {dayItem.snacks ? (
                                <Text style={styles.mealChartSlotText}>
                                  <Text style={styles.mealChartSlotLabel}>Snacks: </Text>
                                  {dayItem.snacks}
                                </Text>
                              ) : null}
                              <Text style={styles.mealChartSlotText}>
                                <Text style={styles.mealChartSlotLabel}>Dinner: </Text>
                                {dayItem.dinner}
                              </Text>
                            </View>
                          ) : (
                            <Text style={styles.workoutExMeta} numberOfLines={1}>
                              {dayItem.lunch}
                            </Text>
                          )}
                        </View>
                        <View style={styles.workoutSetsPill}>
                          <Text style={styles.workoutSetsPillText}>
                            {dayItem.snacks ? '4 meals' : '3 meals'}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  }
                )}
                {!mealChartExpanded && msg.mealChart.days.length > 3 && (
                  <Text style={styles.workoutMoreText}>
                    +{msg.mealChart.days.length - 3} more days in chart
                  </Text>
                )}
              </View>

              <IOSControlCenterGlassButton
                title={
                  mealChartExpanded
                    ? 'Show Compact View'
                    : `View Full ${msg.mealChart.days.length}-Day Chart`
                }
                variant="frostedEmerald"
                height={48}
                hideRightIndicator
                icon={<Calendar size={14} color="#7AE69E" />}
                onPress={() => setMealChartExpanded((prev) => !prev)}
                style={styles.workoutStartGlassBtn}
                textStyle={styles.workoutStartGlassBtnText}
              />
            </GlassCard>
          )}

          {msg.mealClarification && (
            <MealClarificationCard
              messageId={msg.id}
              clarification={msg.mealClarification}
              loggedMeal={msg.loggedMeal}
              onConfirm={onConfirmMealClarification}
            />
          )}

          {msg.loggedMeal && !msg.mealClarification && (
            <View style={styles.inlineLogCard}>
              <View style={styles.inlineLogHeader}>
                <View style={styles.inlineLogBadgeIcon}>
                  <Utensils size={13} color="#7AE69E" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.inlineLogTag}>LOGGED TO FOOD DIARY</Text>
                  <Text style={styles.inlineLogTitle} numberOfLines={1}>
                    {msg.loggedMeal.mealName}
                  </Text>
                </View>
                <View style={styles.inlineLogCalChip}>
                  <Text style={styles.inlineLogCalText}>
                    +{msg.loggedMeal.totalNutrition.calories} kcal
                  </Text>
                </View>
              </View>
              <View style={styles.inlineLogFooter}>
                <CheckCircle2 size={13} color="#7AE69E" />
                <Text style={styles.inlineLogMeta}>
                  {msg.loggedMeal.totalNutrition.proteinGrams}g P ·{' '}
                  {msg.loggedMeal.totalNutrition.carbsGrams}g C ·{' '}
                  {msg.loggedMeal.totalNutrition.fatGrams}g F
                </Text>
              </View>
            </View>
          )}

          {msg.loggedSleep && (
            <View style={styles.inlineLogCard}>
              <View style={styles.inlineLogHeader}>
                <View style={styles.inlineLogBadgeIcon}>
                  <Moon size={13} color="#7AE69E" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.inlineLogTag}>SLEEP &amp; RECOVERY UPDATED</Text>
                  <Text style={styles.inlineLogTitle} numberOfLines={1}>
                    {msg.loggedSleep.bedtimeFormatted} – {msg.loggedSleep.wakeTimeFormatted}
                  </Text>
                </View>
                <View style={styles.inlineLogCalChip}>
                  <Text style={styles.inlineLogCalText}>
                    {Math.floor(msg.loggedSleep.durationMinutes / 60)}h{' '}
                    {msg.loggedSleep.durationMinutes % 60}m
                  </Text>
                </View>
              </View>
              <View style={styles.inlineLogFooter}>
                <CheckCircle2 size={13} color="#7AE69E" />
                <Text style={styles.inlineLogMeta}>
                  Recovery {msg.loggedSleep.recoveryScore}% · {msg.loggedSleep.qualityLabel}
                </Text>
              </View>
            </View>
          )}

          {msg.actionLink && !msg.workoutActivity && (
            <Pressable
              style={styles.actionLinkButton}
              onPress={() => onActionLink(msg.actionLink!.type, msg.workoutActivity)}
            >
              <Text style={styles.actionLinkLabel}>
                {msg.actionLink.label}
              </Text>
              <ArrowUpRight size={14} color={Colors.coralCTA} />
            </Pressable>
          )}

          <View style={styles.bubbleFooterRow}>
            <Text
              style={[
                styles.timestampText,
                isUser ? styles.timestampUser : styles.timestampCoach,
              ]}
            >
              {msg.timestamp}
            </Text>
          </View>
        </View>
      </View>
    );
  },
  (prev, next) => {
    return (
      prev.msg.id === next.msg.id &&
      prev.msg.text === next.msg.text &&
      prev.msg.timestamp === next.msg.timestamp &&
      prev.msg.workoutActivity?.id === next.msg.workoutActivity?.id &&
      prev.msg.workoutActivity?.exercises?.map((e) => `${e.sourceId}:${e.thumbUrl || ''}`).join(',') ===
        next.msg.workoutActivity?.exercises?.map((e) => `${e.sourceId}:${e.thumbUrl || ''}`).join(',') &&
      prev.msg.mealClarification?.id === next.msg.mealClarification?.id &&
      prev.msg.mealClarification?.status === next.msg.mealClarification?.status &&
      prev.msg.loggedMeal?.id === next.msg.loggedMeal?.id &&
      prev.msg.loggedSleep?.id === next.msg.loggedSleep?.id &&
      prev.msg.actionLink?.type === next.msg.actionLink?.type &&
      prev.msg.actionLink?.label === next.msg.actionLink?.label
    );
  }
);
ChatBubbleItem.displayName = 'ChatBubbleItem';

const COACH_ALEX_AVATAR = require('../../../assets/coach_alex.png');

const CHAT_INPUT_PROMPT_STORAGE_KEY = '@healthfreak_coach_input_prompt_idx_v1';

// Exact 10 sequential prompts selected by user: [2, 3, 7, 8, 16, 19, 21, 23, 24, 4]
const SEQUENTIAL_INPUT_PROMPTS: readonly string[] = [
  'Home sweat or gym today?',
  'Pick a muscle, let’s go!',
  'Sore somewhere? Tell me!',
  'Leg day or chill day?',
  'Check your macros today?',
  'Neck or back feeling tight?',
  'Low energy? Let’s fix it!',
  'Spill it, Mack’s listening!',
  'What’s the plan, champ?',
  'Need a quick stretch?',
];

const MAX_WAVE_WORDS = 8;

export const CoachChatScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {
    activeTab,
    chatMessages,
    isCoachTyping,
    sendChatMessage,
    confirmMealClarification,
    setActiveTab,
    setActiveModal,
    openScheduleCallModal,
    startCall,
    openWorkoutActivity,
  } = useApp();

  const [inputText, setInputText] = useState<string>('');
  const [keyboardHeight, setKeyboardHeight] = useState<number>(0);
  const [rootHeight, setRootHeight] = useState<number>(0);
  const [maxRootHeight, setMaxRootHeight] = useState<number>(0);
  const [promptIndex, setPromptIndex] = useState<number | null>(null);

  const wasChatOpenRef = useRef<boolean>(false);
  const [wordWaves] = useState<Animated.Value[]>(() =>
    Array.from({ length: MAX_WAVE_WORDS }, () => new Animated.Value(0))
  );

  const runSubtleUpwardWave = useCallback(
    (wordCount: number) => {
      const count = Math.min(MAX_WAVE_WORDS, Math.max(1, wordCount));
      for (let i = 0; i < MAX_WAVE_WORDS; i++) {
        wordWaves[i].stopAnimation();
        wordWaves[i].setValue(0);
      }

      const anims = Array.from({ length: count }, (_, idx) =>
        Animated.timing(wordWaves[idx], {
          toValue: 1,
          duration: 460,
          delay: idx * 45,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        })
      );
      Animated.parallel(anims).start();
    },
    [wordWaves]
  );

  // Advance strictly sequentially 1 -> 10 -> 1 each time the user opens the Coach chat
  useEffect(() => {
    const isChatOpen = activeTab === 'coach';
    if (isChatOpen && !wasChatOpenRef.current) {
      wasChatOpenRef.current = true;
      let cancelled = false;

      (async () => {
        let nextIdx = 0;
        try {
          const raw = await AsyncStorage.getItem(CHAT_INPUT_PROMPT_STORAGE_KEY);
          if (raw !== null) {
            const prevIdx = parseInt(raw, 10);
            if (!isNaN(prevIdx) && prevIdx >= 0) {
              nextIdx = (prevIdx + 1) % SEQUENTIAL_INPUT_PROMPTS.length;
            }
          }
          await AsyncStorage.setItem(CHAT_INPUT_PROMPT_STORAGE_KEY, String(nextIdx));
        } catch {
          nextIdx = 0;
        }

        if (!cancelled) {
          setPromptIndex(nextIdx);
          const words = SEQUENTIAL_INPUT_PROMPTS[nextIdx].split(' ');
          runSubtleUpwardWave(words.length);
        }
      })();

      return () => {
        cancelled = true;
      };
    }

    if (!isChatOpen) {
      wasChatOpenRef.current = false;
    }
  }, [activeTab, runSubtleUpwardWave]);

  const activePromptWords = useMemo(() => {
    if (promptIndex === null) return [];
    const prompt = SEQUENTIAL_INPUT_PROMPTS[promptIndex % SEQUENTIAL_INPUT_PROMPTS.length];
    return prompt.split(' ');
  }, [promptIndex]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener(hideEvt, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleRootLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h <= 0) return;
    setRootHeight(h);
    if (keyboardHeight === 0) {
      setMaxRootHeight((prev) => (h > prev ? h : prev));
    }
  };

  // On Android edge-to-edge, the OS may not shrink the window when the keyboard opens.
  // Subtract any OS window shrink so the input lifts cleanly above the keyboard without double-padding.
  const androidOsShrink =
    keyboardHeight > 0 && maxRootHeight > 0 && rootHeight > 0
      ? Math.max(0, maxRootHeight - rootHeight)
      : 0;
  const androidExtraLift =
    Platform.OS === 'android' && keyboardHeight > 0
      ? Math.max(0, keyboardHeight - androidOsShrink)
      : 0;
  const toolbarBottomGap =
    keyboardHeight > 0
      ? androidExtraLift + 8
      : Math.max(insets.bottom, 12) + Spacing.layout.tabBarHeight + 8;

  const invertedMessages = useMemo(() => {
    return [...chatMessages].reverse();
  }, [chatMessages]);

  const handleSend = () => {
    if (!inputText.trim()) return;
    sendChatMessage(inputText);
    setInputText('');
  };

  const handleActionLink = (type: string, workout?: WorkoutActivityData) => {
    if (type === 'open_workout' && workout) {
      openWorkoutActivity(workout, true);
    } else if (type === 'open_workout') {
      setActiveModal('activity_session');
    } else if (type === 'open_plan') {
      setActiveTab('plan');
    } else if (type === 'open_labs') {
      setActiveModal('lab_report');
    } else if (type === 'open_checkin') {
      setActiveModal('checkin');
    }
  };

  const renderItem = ({ item }: { item: ChatMessage }) => (
    <ChatBubbleItem
      msg={item}
      onActionLink={handleActionLink}
      onOpenWorkout={(workout) => openWorkoutActivity(workout, true)}
      onConfirmMealClarification={confirmMealClarification}
    />
  );

  const renderListHeader = () =>
    isCoachTyping ? (
      <View style={[styles.messageRow, styles.messageRowCoach]}>
        <View style={styles.coachInlineHeader}>
          <View style={styles.bubbleMiniAvatar}>
            <Image
              source={COACH_ALEX_AVATAR}
              style={styles.bubbleMiniAvatarImage}
              resizeMode="contain"
            />
          </View>
          <Text style={styles.coachInlineLabel}>Coach Mack</Text>
        </View>
        <View style={[styles.bubbleContainer, styles.bubbleCoach, styles.typingBubble]}>
          <View style={styles.typingDot} />
          <View style={[styles.typingDot, styles.typingDotDelay1]} />
          <View style={[styles.typingDot, styles.typingDotDelay2]} />
        </View>
      </View>
    ) : null;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: Colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      onLayout={handleRootLayout}
    >
      <LinearGradient
        colors={['#0B100D', '#101813', '#0B0E0C']}
        locations={[0, 0.48, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {/* 1. Frosted Glass Header with Coach Identity */}
      <View style={[styles.headerRow, { paddingTop: Math.max(insets.top, 14) }]}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <BlurView
            intensity={Platform.OS === 'ios' ? 58 : 42}
            tint="dark"
            style={StyleSheet.absoluteFill}
          />
          <View style={[StyleSheet.absoluteFill, styles.headerGlassTint]} />
          <ExpoImage
            source={GRAIN_TEXTURE}
            style={[StyleSheet.absoluteFill, styles.glassGrain]}
            contentFit="cover"
          />
        </View>
        <View style={styles.coachHeaderProfile}>
          <View style={styles.coachAvatar}>
            <Image
              source={COACH_ALEX_AVATAR}
              style={styles.coachAvatarImage}
              resizeMode="contain"
            />
          </View>
          <View>
            <View style={styles.coachNameRow}>
              <Text style={styles.coachName}>Coach Mack</Text>
              <View style={styles.activeDot} />
            </View>
            <Text style={styles.coachStatus}>HealthFreak AI Partner</Text>
          </View>
        </View>

        <View style={styles.headerRightActions}>
          <GlassButton
            title="Schedule"
            titleColor="#7AE69E"
            size="xs"
            borderRadius={18}
            icon={<Calendar size={12} color="#7AE69E" />}
            onPress={openScheduleCallModal}
            style={styles.scheduleGlassBtn}
          />
          <Pressable
            style={({ pressed }) => [
              styles.callButton,
              pressed && { opacity: 0.82, transform: [{ scale: 0.95 }] },
            ]}
            onPress={() => startCall()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Call Coach Mack"
          >
            <Phone size={17} color="#7AE69E" />
          </Pressable>
        </View>
      </View>

      {/* 2. Messages List */}
      {chatMessages.length === 0 ? (
        <ScrollView
          style={styles.messagesScrollView}
          contentContainerStyle={[styles.messagesContent, styles.messagesContentEmpty]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.emptyContainer}>
            <View style={styles.emptyAvatar}>
              <Image
                source={COACH_ALEX_AVATAR}
                style={styles.emptyAvatarImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.emptyTitle}>Chat with Coach Mack</Text>
            <Text style={styles.emptySubtitle}>
              Ask anything about your nutrition, workouts, macro targets, and recovery tips.
            </Text>
          </View>
        </ScrollView>
      ) : (
        <FlatList
          data={invertedMessages}
          inverted={true}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderListHeader}
          initialNumToRender={15}
          maxToRenderPerBatch={10}
          windowSize={11}
          removeClippedSubviews={Platform.OS === 'android'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.messagesScrollView}
          contentContainerStyle={[
            styles.messagesContent,
            {
              paddingTop: 14,
              paddingBottom: 14,
            },
          ]}
        />
      )}

      {/* 3. Input Toolbar kept directly above keyboard or bottom tab bar */}
      <View
        style={[
          styles.inputToolbar,
          { marginBottom: toolbarBottomGap },
        ]}
      >
        <Pressable
          style={styles.attachButton}
          onPress={() => setActiveModal('lab_report')}
          hitSlop={8}
        >
          <Paperclip size={18} color={Colors.textSecondary} />
        </Pressable>

        <View style={styles.textInputContainer}>
          {inputText.length === 0 && activePromptWords.length > 0 && (
            <View pointerEvents="none" style={styles.wavePlaceholderRow}>
              {activePromptWords.map((word, idx) => {
                const waveAnim = wordWaves[Math.min(idx, MAX_WAVE_WORDS - 1)];
                const translateY = waveAnim.interpolate({
                  inputRange: [0, 0.58, 1],
                  outputRange: [6, -2.2, 0],
                });
                const opacity = waveAnim.interpolate({
                  inputRange: [0, 0.35, 1],
                  outputRange: [0, 0.88, 1],
                });
                return (
                  <Animated.Text
                    key={`${promptIndex}_${idx}_${word}`}
                    style={[
                      styles.wavePlaceholderWord,
                      {
                        opacity,
                        transform: [{ translateY }],
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {word}
                  </Animated.Text>
                );
              })}
            </View>
          )}
          <TextInput
            style={styles.textInput}
            placeholder=""
            value={inputText}
            onChangeText={setInputText}
            multiline={false}
            returnKeyType="send"
            onSubmitEditing={handleSend}
          />
        </View>

        <Pressable
          style={[
            styles.sendButton,
            inputText.trim().length > 0 && styles.sendButtonActive,
          ]}
          onPress={handleSend}
          disabled={!inputText.trim()}
        >
          <Send
            size={18}
            color={inputText.trim().length > 0 ? '#FFFFFF' : Colors.textMuted}
          />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
  },
  headerGlassTint: {
    backgroundColor: Platform.OS === 'ios' ? 'rgba(13, 18, 15, 0.60)' : 'rgba(14, 19, 16, 0.86)',
  },
  glassGrain: {
    opacity: 0.04,
  },
  scheduleGlassBtn: {
    minWidth: 96,
  },
  coachHeaderProfile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  coachAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.35)',
    backgroundColor: 'rgba(122, 230, 158, 0.08)',
  },
  coachAvatarImage: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  coachNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  coachName: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Colors.success,
  },
  coachStatus: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs - 1,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  callButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.32)',
    borderTopColor: 'rgba(167, 245, 195, 0.60)',
  },
  messagesScrollView: {
    flex: 1,
  },
  messagesContent: {
    paddingHorizontal: 14,
    paddingTop: 16,
  },
  messagesContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 32,
    width: '100%',
  },
  emptyAvatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    overflow: 'hidden',
  },
  emptyAvatarImage: {
    width: 76,
    height: 76,
    borderRadius: 38,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontFamily: Typography.fontFamilies.sansBold,
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtitle: {
    color: '#8CA091',
    fontSize: 13,
    fontFamily: Typography.fontFamilies.sansRegular,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 8,
    maxWidth: 290,
  },
  messageRow: {
    flexDirection: 'column',
    marginBottom: 16,
  },
  messageRowUser: {
    alignItems: 'flex-end',
  },
  messageRowCoach: {
    alignItems: 'flex-start',
  },
  coachInlineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 6,
    paddingLeft: 2,
  },
  coachInlineLabel: {
    color: '#9CB3A3',
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    letterSpacing: 0.2,
  },
  bubbleMiniAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.30)',
  },
  bubbleMiniAvatarImage: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  bubbleContainer: {
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  bubbleUser: {
    maxWidth: '84%',
    backgroundColor: 'rgba(34, 54, 40, 0.86)',
    borderBottomRightRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.24)',
    borderTopColor: 'rgba(167, 245, 195, 0.42)',
  },
  bubbleCoach: {
    width: '100%',
    maxWidth: '100%',
    backgroundColor: 'rgba(20, 26, 22, 0.88)',
    borderTopLeftRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    borderTopColor: 'rgba(255, 255, 255, 0.22)',
  },
  messageText: {
    fontSize: Typography.fontSizes.sm + 0.5,
    lineHeight: 21,
  },
  messageTextUser: {
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  messageTextCoach: {
    color: '#EDEAE1',
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  actionLinkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 113, 95, 0.1)',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Spacing.borderRadius.round,
    marginTop: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 113, 95, 0.25)',
  },
  actionLinkLabel: {
    color: Colors.coralCTA,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  inlineLogCard: {
    marginTop: 10,
    backgroundColor: 'rgba(15, 25, 19, 0.9)',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.24)',
    gap: 8,
  },
  inlineLogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  inlineLogBadgeIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineLogTag: {
    fontSize: 9.5,
    letterSpacing: 0.6,
    color: '#7AE69E',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  inlineLogTitle: {
    fontSize: 13.5,
    color: '#F4F7F4',
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  inlineLogCalChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(122, 230, 158, 0.15)',
  },
  inlineLogCalText: {
    fontSize: 11.5,
    color: '#8EF0AF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  inlineLogFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineLogMeta: {
    fontSize: 12,
    color: '#CBE7D3',
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  bubbleFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    gap: 8,
  },
  timestampText: {
    fontSize: 10,
    alignSelf: 'flex-end',
  },
  timestampUser: {
    color: Colors.textMuted,
  },
  timestampCoach: {
    color: Colors.textMuted,
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 14,
    paddingHorizontal: 18,
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.lightSage,
    opacity: 0.6,
  },
  typingDotDelay1: {
    opacity: 0.8,
  },
  typingDotDelay2: {
    opacity: 1,
  },
  inputToolbar: {
    marginHorizontal: 20,
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.round,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#2D352E',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  attachButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInputContainer: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
  },
  wavePlaceholderRow: {
    position: 'absolute',
    left: 10,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 4.5,
    overflow: 'hidden',
  },
  wavePlaceholderWord: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  textInput: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansMedium,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#262D27',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonActive: {
    backgroundColor: Colors.coralCTA,
  },
  workoutCard: {
    marginTop: 12,
  },
  workoutCardInner: {
    padding: 14,
    backgroundColor: 'rgba(10, 14, 12, 0.45)',
  },
  workoutCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  workoutIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(12, 24, 17, 0.90)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  workoutTailoredTag: {
    color: '#7AE69E',
    fontSize: 9.5,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.8,
  },
  workoutCardTitle: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    marginTop: 1,
  },
  workoutDurationChip: {
    backgroundColor: 'rgba(8, 11, 9, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  workoutDurationChipText: {
    color: '#E2ECE5',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  workoutCardMeta: {
    color: '#9DB0A2',
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginBottom: 10,
  },
  workoutExercisePreviewList: {
    gap: 7,
    marginBottom: 12,
  },
  workoutExerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(8, 11, 9, 0.78)',
    borderRadius: 13,
    paddingVertical: 8,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderTopColor: 'rgba(255, 255, 255, 0.16)',
  },
  workoutThumb: {
    width: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#121814',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  workoutExName: {
    color: '#F4F8F5',
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    textTransform: 'capitalize',
  },
  workoutExMeta: {
    color: '#8EA294',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 1,
    textTransform: 'capitalize',
  },
  workoutSetsPill: {
    backgroundColor: 'rgba(10, 22, 15, 0.90)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.34)',
  },
  workoutSetsPillText: {
    color: '#7AE69E',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  workoutMoreText: {
    color: '#93A89A',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    textAlign: 'center',
    marginTop: 2,
  },
  workoutStartGlassBtn: {
    width: '100%',
  },
  workoutStartGlassBtnText: {
    fontSize: 13.5,
  },
  chartCard: {
    backgroundColor: '#161C18',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#28352C',
  },
  chartCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  chartCardTitle: {
    color: '#7AE69E',
    fontSize: 10.5,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.8,
  },
  chartRowsList: {
    gap: 7,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#1D2520',
    borderRadius: 11,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  chartDayPill: {
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    minWidth: 44,
    alignItems: 'center',
    marginTop: 1,
  },
  chartDayPillText: {
    color: '#7AE69E',
    fontSize: 10.5,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  chartRowDetail: {
    flex: 1,
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.xs + 1,
    lineHeight: 18,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  mealChartDayRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#1D2520',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  mealChartDayBadge: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealChartDayBadgeText: {
    color: '#7AE69E',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.4,
  },
  mealChartSlotsWrap: {
    marginTop: 4,
    gap: 2,
  },
  mealChartSlotText: {
    color: '#B8C7BD',
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  mealChartSlotLabel: {
    color: '#7AE69E',
    fontFamily: Typography.fontFamilies.sansBold,
  },
});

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
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ExpoImage } from 'expo-image';
import {
  Send,
  Phone,
  ArrowUpRight,
  Calendar,
  Dumbbell,
  Play,
  Utensils,
  Moon,
  CheckCircle2,
  Droplet,
  Sparkles,
  Check,
  X,
} from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import {
  ChatMessage,
  WorkoutActivityData,
  MealRecommendationItem,
  MealClarificationData,
  WaterClarificationPrompt,
  ProfileUpdatePrompt,
} from '../../types';
import { MealType } from '../../types/meal';
import { MealClarificationCard } from './components/MealClarificationCard';
import { MealRecommendationCard } from '../../components/cards/MealRecommendationCard';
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
  onActionLink: (
    actionLink: NonNullable<ChatMessage['actionLink']>,
    workout?: WorkoutActivityData
  ) => void;
  onOpenWorkout: (workout: WorkoutActivityData) => void;
  loggedRecommendedIds: string[];
  onLogRecommendedMeal: (meal: MealRecommendationItem) => Promise<void>;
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
  onConfirmWaterPrompt: (
    messageId: string,
    prompt: WaterClarificationPrompt,
    option: { label: string; amountMl: number }
  ) => Promise<void>;
  onRespondProfileUpdate: (
    messageId: string,
    prompt: ProfileUpdatePrompt,
    confirmed: boolean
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
  ({
    msg,
    onActionLink,
    onOpenWorkout,
    loggedRecommendedIds,
    onLogRecommendedMeal,
    onConfirmMealClarification,
    onConfirmWaterPrompt,
    onRespondProfileUpdate,
  }) => {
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

          {msg.mealRecommendation && msg.mealRecommendation.meals?.length > 0 && (
            <MealRecommendationCard
              recommendation={msg.mealRecommendation}
              loggedMealIds={loggedRecommendedIds}
              onLogMeal={onLogRecommendedMeal}
            />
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

          {msg.waterPrompt && (
            <View style={styles.inlineLogCard}>
              <View style={styles.inlineLogHeader}>
                <View style={[styles.inlineLogBadgeIcon, { backgroundColor: 'rgba(56, 189, 248, 0.16)' }]}>
                  <Droplet size={13} color="#38BDF8" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.inlineLogTag, { color: '#38BDF8' }]}>
                    {msg.waterPrompt.status === 'logged' ? 'HYDRATION LOGGED' : 'SELECT BOTTLE SIZE'}
                  </Text>
                  <Text style={styles.inlineLogTitle} numberOfLines={1}>
                    {msg.waterPrompt.title}
                  </Text>
                </View>
                {msg.waterPrompt.status === 'logged' && msg.waterPrompt.loggedMl ? (
                  <View style={[styles.inlineLogCalChip, { backgroundColor: 'rgba(56, 189, 248, 0.16)' }]}>
                    <Text style={[styles.inlineLogCalText, { color: '#7DD3FC' }]}>
                      +{msg.waterPrompt.loggedMl} ml
                    </Text>
                  </View>
                ) : null}
              </View>
              {msg.waterPrompt.status === 'logged' ? (
                <View style={styles.inlineLogFooter}>
                  <CheckCircle2 size={13} color="#38BDF8" />
                  <Text style={styles.inlineLogMeta}>
                    Logged {msg.waterPrompt.chosenLabel || `${msg.waterPrompt.loggedMl} ml`} to hydration tracker
                  </Text>
                </View>
              ) : (
                <View style={styles.promptButtonsWrap}>
                  {msg.waterPrompt.options.map((opt) => (
                    <Pressable
                      key={opt.amountMl}
                      onPress={() => onConfirmWaterPrompt(msg.id, msg.waterPrompt!, opt)}
                      style={({ pressed }) => [styles.waterPromptBtn, pressed && { opacity: 0.78 }]}
                    >
                      <Text style={styles.waterPromptBtnText}>Log {opt.label}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          )}

          {msg.profileUpdatePrompt && (
            <View style={styles.inlineLogCard}>
              <View style={styles.inlineLogHeader}>
                <View style={styles.inlineLogBadgeIcon}>
                  <Sparkles size={13} color="#7AE69E" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.inlineLogTag}>
                    {msg.profileUpdatePrompt.status === 'confirmed'
                      ? 'PROFILE UPDATED'
                      : msg.profileUpdatePrompt.status === 'declined'
                      ? 'KEPT CURRENT PROFILE'
                      : 'PROFILE PREFERENCE'}
                  </Text>
                  <Text style={styles.inlineLogTitle} numberOfLines={2}>
                    {msg.profileUpdatePrompt.title}
                  </Text>
                </View>
              </View>
              {msg.profileUpdatePrompt.status === 'pending' ? (
                <View style={styles.promptRowActions}>
                  <Pressable
                    onPress={() => onRespondProfileUpdate(msg.id, msg.profileUpdatePrompt!, true)}
                    style={({ pressed }) => [styles.profileYesBtn, pressed && { opacity: 0.82 }]}
                  >
                    <Check size={13} color="#0D1912" strokeWidth={2.7} />
                    <Text style={styles.profileYesText}>
                      {msg.profileUpdatePrompt.confirmLabel}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onRespondProfileUpdate(msg.id, msg.profileUpdatePrompt!, false)}
                    style={({ pressed }) => [styles.profileNoBtn, pressed && { opacity: 0.82 }]}
                  >
                    <X size={13} color="#C3D1C6" />
                    <Text style={styles.profileNoText}>
                      {msg.profileUpdatePrompt.declineLabel}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.inlineLogFooter}>
                  <CheckCircle2 size={13} color="#7AE69E" />
                  <Text style={styles.inlineLogMeta}>
                    {msg.profileUpdatePrompt.status === 'confirmed'
                      ? `Updated to ${msg.profileUpdatePrompt.proposedValue.replace(/_/g, ' ')}`
                      : 'Kept existing saved profile preference'}
                  </Text>
                </View>
              )}
            </View>
          )}

          {msg.removedMeal && (
            <View style={[styles.inlineLogCard, { borderColor: 'rgba(255, 113, 95, 0.28)' }]}>
              <View style={styles.inlineLogHeader}>
                <View style={[styles.inlineLogBadgeIcon, { backgroundColor: 'rgba(255, 113, 95, 0.16)' }]}>
                  <X size={13} color="#FF715F" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.inlineLogTag, { color: '#FF9A8B' }]}>REMOVED FROM FOOD DIARY</Text>
                  <Text style={styles.inlineLogTitle} numberOfLines={1}>
                    {msg.removedMeal.mealName}
                  </Text>
                </View>
                <View style={[styles.inlineLogCalChip, { backgroundColor: 'rgba(255, 113, 95, 0.14)' }]}>
                  <Text style={[styles.inlineLogCalText, { color: '#FF9A8B' }]}>
                    -{msg.removedMeal.calories} kcal
                  </Text>
                </View>
              </View>
            </View>
          )}

          {msg.actionLink && (!msg.workoutActivity || msg.actionLink.type === 'check_routine') && (
            <Pressable
              style={styles.actionLinkButton}
              onPress={() => onActionLink(msg.actionLink!, msg.workoutActivity)}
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
      prev.msg.waterPrompt?.id === next.msg.waterPrompt?.id &&
      prev.msg.waterPrompt?.status === next.msg.waterPrompt?.status &&
      prev.msg.profileUpdatePrompt?.id === next.msg.profileUpdatePrompt?.id &&
      prev.msg.profileUpdatePrompt?.status === next.msg.profileUpdatePrompt?.status &&
      prev.msg.removedMeal?.id === next.msg.removedMeal?.id &&
      prev.msg.actionLink?.type === next.msg.actionLink?.type &&
      prev.msg.actionLink?.targetDateIso === next.msg.actionLink?.targetDateIso &&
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

const WavingDotsIndicator: React.FC<{ dotColor?: string; size?: number }> = ({
  dotColor = '#7AE69E',
  size = 7,
}) => {
  const [dotAnims] = useState<Animated.Value[]>(() => [
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]);

  useEffect(() => {
    const loops = dotAnims.map((anim, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 140),
          Animated.timing(anim, {
            toValue: 1,
            duration: 300,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: 300,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.delay(Math.max(0, (2 - idx) * 140 + 120)),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => {
      loops.forEach((l) => l.stop());
    };
  }, [dotAnims]);

  return (
    <View style={styles.wavingDotsRow}>
      {dotAnims.map((anim, i) => {
        const translateY = anim.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -5],
        });
        const opacity = anim.interpolate({
          inputRange: [0, 1],
          outputRange: [0.42, 1],
        });
        return (
          <Animated.View
            key={i}
            style={{
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: dotColor,
              opacity,
              transform: [{ translateY }],
            }}
          />
        );
      })}
    </View>
  );
};

export const CoachChatScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const {
    activeTab,
    chatMessages,
    isCoachTyping,
    coachStatusLabel,
    postCallPlanStatus,
    refreshChatHistoryFromCloud,
    sendChatMessage,
    logRecommendedMeal,
    confirmMealClarification,
    confirmWaterPrompt,
    respondProfileUpdate,
    recentMeals,
    setActiveTab,
    setActiveModal,
    openRoutineOnDate,
    openScheduleCallModal,
    startCall,
    openWorkoutActivity,
    usageSnapshot,
    openPaywall,
  } = useApp();

  const loggedRecommendedIds = useMemo(() => {
    const ids: string[] = [];
    for (const m of recentMeals || []) {
      if (m.id?.startsWith('meal_')) {
        const parts = m.id.split('_');
        if (parts.length >= 3) {
          ids.push(parts.slice(1, -1).join('_'));
        }
      }
    }
    return ids;
  }, [recentMeals]);

  const [inputText, setInputText] = useState<string>('');
  const [keyboardHeight, setKeyboardHeight] = useState<number>(0);
  const [keyboardOverlapLift, setKeyboardOverlapLift] = useState<number>(0);
  const [rootHeight, setRootHeight] = useState<number>(0);
  const [promptIndex, setPromptIndex] = useState<number | null>(null);

  const rootViewRef = useRef<React.ComponentRef<typeof View>>(null);
  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const lastKeyboardEventRef = useRef<{ height: number; screenY: number }>({ height: 0, screenY: 0 });
  const maxRootHeightRef = useRef<number>(0);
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

  // Advance strictly sequentially 1 -> 10 -> 1 each time the user opens the Coach chat,
  // and sync latest persisted post-call plans / status whenever the chat opens.
  useEffect(() => {
    const isChatOpen = activeTab === 'coach';
    if (isChatOpen && !wasChatOpenRef.current) {
      wasChatOpenRef.current = true;
      refreshChatHistoryFromCloud().catch(() => {});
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
  }, [activeTab, refreshChatHistoryFromCloud, runSubtleUpwardWave]);

  const activePromptWords = useMemo(() => {
    if (promptIndex === null) return [];
    const prompt = SEQUENTIAL_INPUT_PROMPTS[promptIndex % SEQUENTIAL_INPUT_PROMPTS.length];
    return prompt.split(' ');
  }, [promptIndex]);

  const recomputeAndroidKeyboardLift = useCallback(
    (kbH: number, kbScreenY: number, currentWinH?: number) => {
      if (kbH <= 0) {
        setKeyboardOverlapLift(0);
        return;
      }
      if (Platform.OS !== 'android') {
        setKeyboardOverlapLift(kbH);
        return;
      }

      const applyMeasure = (containerBottom: number, measuredH: number) => {
        const baselineMax = Math.max(maxRootHeightRef.current, windowHeight, measuredH);
        const osShrink = measuredH > 0 && baselineMax > 0 ? Math.max(0, baselineMax - measuredH) : 0;
        // Android ReactRootView subtracts barInsets.bottom (navigation bar) from endCoordinates.height
        const fullImeFromScreenBottom = kbH + Math.max(insets.bottom, 0);
        const overlapFromScreenY = kbScreenY > 0 && containerBottom > 0 ? Math.max(0, containerBottom - kbScreenY) : 0;

        let computed = overlapFromScreenY;
        if (osShrink >= kbH * 0.5) {
          // OS adjusted window height for the keyboard; avoid double lifting beyond leftover inset gap
          computed = Math.max(0, containerBottom > 0 && kbScreenY > 0 ? containerBottom - kbScreenY : 0);
        } else {
          // Edge-to-edge or non-shrunk window: ensure lift clears keyboard + bottom nav/gesture inset
          computed = Math.max(overlapFromScreenY, fullImeFromScreenBottom);
        }
        setKeyboardOverlapLift(Math.max(0, Math.round(computed)));
      };

      const node = rootViewRef.current as (React.ComponentRef<typeof View> & {
        measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
      }) | null;
      if (node && typeof node.measureInWindow === 'function') {
        node.measureInWindow((_x: number, winY: number, _w: number, winH: number) => {
          applyMeasure(winY + winH, winH || currentWinH || rootHeight);
        });
      } else {
        const fallbackH = currentWinH || rootHeight || windowHeight;
        applyMeasure(fallbackH, fallbackH);
      }
    },
    [insets.bottom, rootHeight, windowHeight]
  );

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const frameEvt = Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidChangeFrame';

    const onShow = (e: any) => {
      const h = e?.endCoordinates?.height || 0;
      const sy = e?.endCoordinates?.screenY || 0;
      lastKeyboardEventRef.current = { height: h, screenY: sy };
      setKeyboardHeight(h);
      recomputeAndroidKeyboardLift(h, sy);
      setTimeout(() => {
        recomputeAndroidKeyboardLift(h, sy);
        flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
      }, 60);
    };

    const onHide = () => {
      lastKeyboardEventRef.current = { height: 0, screenY: 0 };
      setKeyboardHeight(0);
      setKeyboardOverlapLift(0);
    };

    const showSub = Keyboard.addListener(showEvt, onShow);
    const frameSub = Keyboard.addListener(frameEvt, (e: any) => {
      const h = e?.endCoordinates?.height || 0;
      if (h > 0) {
        onShow(e);
      }
    });
    const hideSub = Keyboard.addListener(hideEvt, onHide);
    return () => {
      showSub.remove();
      frameSub.remove();
      hideSub.remove();
    };
  }, [recomputeAndroidKeyboardLift]);

  const handleRootLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h <= 0) return;
    setRootHeight(h);
    if (keyboardHeight === 0) {
      if (h > maxRootHeightRef.current) {
        maxRootHeightRef.current = h;
      }
    } else if (lastKeyboardEventRef.current.height > 0) {
      recomputeAndroidKeyboardLift(lastKeyboardEventRef.current.height, lastKeyboardEventRef.current.screenY, h);
    }
  };

  const toolbarBottomGap =
    keyboardHeight > 0
      ? Platform.OS === 'ios'
        ? 8
        : keyboardOverlapLift + 10
      : Math.max(insets.bottom, 12) + Spacing.layout.tabBarHeight + 8;

  const invertedMessages = useMemo(() => {
    return [...chatMessages].reverse();
  }, [chatMessages]);

  const handleSend = () => {
    if (!inputText.trim()) return;
    sendChatMessage(inputText);
    setInputText('');
  };

  const handleActionLink = (
    actionLink: NonNullable<ChatMessage['actionLink']>,
    workout?: WorkoutActivityData
  ) => {
    const type = actionLink.type;
    if (type === 'check_routine') {
      openRoutineOnDate(actionLink.targetDateIso, actionLink.cardKind);
    } else if (type === 'open_workout' && workout) {
      openWorkoutActivity(workout, true);
    } else if (type === 'open_workout') {
      setActiveModal('activity_session');
    } else if (type === 'open_plan') {
      setActiveTab('plan');
    } else if (type === 'open_checkin') {
      setActiveModal('checkin');
    }
  };

  const renderItem = ({ item }: { item: ChatMessage }) => (
    <ChatBubbleItem
      msg={item}
      onActionLink={handleActionLink}
      onOpenWorkout={(workout) => openWorkoutActivity(workout, true)}
      loggedRecommendedIds={loggedRecommendedIds}
      onLogRecommendedMeal={logRecommendedMeal}
      onConfirmMealClarification={confirmMealClarification}
      onConfirmWaterPrompt={confirmWaterPrompt}
      onRespondProfileUpdate={respondProfileUpdate}
    />
  );

  const isGeneratingPostCallPlan = postCallPlanStatus.status === 'generating';
  const activeGeneratingLabel =
    (isGeneratingPostCallPlan && (postCallPlanStatus.label || 'Generating personalized plan')) ||
    (isCoachTyping && coachStatusLabel) ||
    '';

  const renderListHeader = () =>
    isGeneratingPostCallPlan || isCoachTyping ? (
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
          <WavingDotsIndicator dotColor="#7AE69E" size={6.5} />
          {activeGeneratingLabel ? (
            <Text style={styles.generatingLabelText}>
              {activeGeneratingLabel.endsWith('...') ? activeGeneratingLabel : `${activeGeneratingLabel}...`}
            </Text>
          ) : null}
        </View>
      </View>
    ) : null;

  return (
    <View
      ref={rootViewRef}
      style={[styles.root, { backgroundColor: Colors.background }]}
      onLayout={handleRootLayout}
    >
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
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
          <Pressable
            onPress={() => openPaywall(null)}
            style={styles.plansMiniPill}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="View Plans and Usage"
          >
            <Sparkles size={12} color="#FFD166" />
            <Text style={styles.plansMiniPillText}>
              {usageSnapshot?.planTier && usageSnapshot.planTier !== 'free'
                ? usageSnapshot.planTier.toUpperCase()
                : 'Plans'}
            </Text>
          </Pressable>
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
            {isGeneratingPostCallPlan ? (
              <View style={[styles.bubbleContainer, styles.bubbleCoach, styles.typingBubble, { marginTop: 18 }]}>
                <WavingDotsIndicator dotColor="#7AE69E" size={6.5} />
                <Text style={styles.generatingLabelText}>
                  {postCallPlanStatus.label || 'Generating personalized plan'}...
                </Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
      ) : (
        <FlatList
          ref={flatListRef}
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
            onFocus={() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true })}
            blurOnSubmit={false}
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
    </View>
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
  plansMiniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(242, 100, 48, 0.16)',
    borderColor: 'rgba(242, 100, 48, 0.5)',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  plansMiniPillText: {
    color: '#FFD166',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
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
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  wavingDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 16,
  },
  generatingLabelText: {
    color: '#CBEFD7',
    fontSize: Typography.fontSizes.xs + 0.5,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    letterSpacing: 0.15,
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
  promptButtonsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  waterPromptBtn: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.42)',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  waterPromptBtnText: {
    color: '#E0F2FE',
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  promptRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  profileYesBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#7AE69E',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  profileYesText: {
    color: '#0D1912',
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  profileNoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 11,
  },
  profileNoText: {
    color: '#C3D1C6',
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
});

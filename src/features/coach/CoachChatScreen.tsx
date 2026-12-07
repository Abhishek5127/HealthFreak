import React, { useState, useMemo, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  ScrollView,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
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
} from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import { ChatMessage, WorkoutActivityData } from '../../types';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { getCachedExerciseImageSource } from '../../services/exerciseMediaService';
import { GlassCard } from '../../components/common/GlassCard';
import { GlassButton } from '../../components/common/GlassButton';
import { GRAIN_TEXTURE } from '../../utils/glassTheme';

interface ChatBubbleItemProps {
  msg: ChatMessage;
  onActionLink: (type: string, workout?: WorkoutActivityData) => void;
  onOpenWorkout: (workout: WorkoutActivityData) => void;
}

const ChatBubbleItem = memo<ChatBubbleItemProps>(
  ({ msg, onActionLink, onOpenWorkout }) => {
    const isUser = msg.sender === 'user';

    return (
      <View
        style={[
          styles.messageRow,
          isUser ? styles.messageRowUser : styles.messageRowCoach,
        ]}
      >
        {!isUser && (
          <View style={styles.bubbleMiniAvatar}>
            <Image
              source={COACH_ALEX_AVATAR}
              style={styles.bubbleMiniAvatarImage}
              resizeMode="contain"
            />
          </View>
        )}

        <View
          style={[
            styles.bubbleContainer,
            isUser ? styles.bubbleUser : styles.bubbleCoach,
          ]}
        >
          <Text
            style={[
              styles.messageText,
              isUser ? styles.messageTextUser : styles.messageTextCoach,
            ]}
          >
            {msg.text}
          </Text>

          {msg.workoutActivity && msg.workoutActivity.exercises?.length > 0 && (
            <GlassCard
              accentColor="#7AE69E"
              borderRadius={20}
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

              {/* Clean Minimal Exercise Preview (Top 3) */}
              <View style={styles.workoutExercisePreviewList}>
                {msg.workoutActivity.exercises.slice(0, 3).map((ex, exIdx) => (
                  <View key={`${ex.sourceId}_${exIdx}`} style={styles.workoutExerciseRow}>
                    <ExpoImage
                      source={getCachedExerciseImageSource(ex.thumbUrl, ex.thumbPath)}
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

              <GlassButton
                title="Start Guided Workout"
                titleColor="#7AE69E"
                size="sm"
                borderRadius={14}
                icon={<Play size={13} color="#7AE69E" fill="#7AE69E" />}
                onPress={() => onOpenWorkout(msg.workoutActivity!)}
                style={styles.workoutStartGlassBtn}
              />
            </GlassCard>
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
      prev.msg.workoutActivity?.exercises?.map((e) => e.sourceId).join(',') ===
        next.msg.workoutActivity?.exercises?.map((e) => e.sourceId).join(',') &&
      prev.msg.actionLink?.type === next.msg.actionLink?.type &&
      prev.msg.actionLink?.label === next.msg.actionLink?.label
    );
  }
);
ChatBubbleItem.displayName = 'ChatBubbleItem';

const COACH_ALEX_AVATAR = require('../../../assets/coach_alex.png');

export const CoachChatScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {
    chatMessages,
    isCoachTyping,
    sendChatMessage,
    setActiveTab,
    setActiveModal,
    openScheduleCallModal,
    startCall,
    openWorkoutActivity,
  } = useApp();

  const [inputText, setInputText] = useState<string>('');

  const invertedMessages = useMemo(() => {
    return [...chatMessages].reverse();
  }, [chatMessages]);

  const handleSend = () => {
    if (!inputText.trim()) return;
    sendChatMessage(inputText);
    setInputText('');
  };

  const handleSuggestionPress = (prompt: string) => {
    if (prompt.toLowerCase() === 'start guided workout') {
      const latestWithWorkout = [...chatMessages].reverse().find((m) => Boolean(m.workoutActivity?.exercises?.length));
      if (latestWithWorkout?.workoutActivity) {
        openWorkoutActivity(latestWithWorkout.workoutActivity, true);
        return;
      }
      setActiveModal('activity_session');
      return;
    }
    sendChatMessage(prompt);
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
    />
  );

  const renderListHeader = () => (
    <View>
      {/* Animated Typing Indicator */}
      {isCoachTyping && (
        <View style={[styles.messageRow, styles.messageRowCoach]}>
          <View style={styles.bubbleMiniAvatar}>
            <Image
              source={COACH_ALEX_AVATAR}
              style={styles.bubbleMiniAvatarImage}
              resizeMode="contain"
            />
          </View>
          <View style={[styles.bubbleContainer, styles.bubbleCoach, styles.typingBubble]}>
            <View style={styles.typingDot} />
            <View style={[styles.typingDot, styles.typingDotDelay1]} />
            <View style={[styles.typingDot, styles.typingDotDelay2]} />
          </View>
        </View>
      )}

      {/* Suggested Quick Reply Chips (Rendered as header in inverted list, so visually at bottom) */}
      {chatMessages.length > 0 &&
        chatMessages[chatMessages.length - 1].suggestions && (
          <View style={styles.suggestionsContainer}>
            <Text style={styles.suggestionsTitle}>Suggested Prompts</Text>
            <View style={styles.chipsRow}>
              {chatMessages[chatMessages.length - 1].suggestions!.map((prompt, idx) => (
                <Pressable
                  key={idx}
                  style={styles.suggestionChip}
                  onPress={() => handleSuggestionPress(prompt)}
                >
                  <Text style={styles.chipText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: Colors.background }]}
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
          contentContainerStyle={[
            styles.messagesContent,
            styles.messagesContentEmpty,
            { paddingBottom: Spacing.layout.tabBarHeight + 70 },
          ]}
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
            <View style={styles.startersWrapper}>
              {[
                'How should I plan my nutrition today?',
                'Suggest a 20-minute movement routine',
                'What are healthy snacks for afternoon energy?',
              ].map((starter, idx) => (
                <Pressable
                  key={idx}
                  style={styles.starterChip}
                  onPress={() => sendChatMessage(starter)}
                >
                  <Text style={styles.starterChipText}>{starter}</Text>
                </Pressable>
              ))}
            </View>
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
          showsVerticalScrollIndicator={false}
          style={styles.messagesScrollView}
          contentContainerStyle={[
            styles.messagesContent,
            {
              paddingTop: Spacing.layout.tabBarHeight + 70,
              paddingBottom: 16,
            },
          ]}
        />
      )}

      {/* 3. Frosted Glass Input Toolbar anchored above bottom tab bar */}
      <View
        style={[
          styles.inputToolbarShadow,
          { bottom: Math.max(insets.bottom, 12) + Spacing.layout.tabBarHeight + 8 },
        ]}
      >
        <View style={styles.inputToolbar}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.inputGlassBackdrop]}>
            <BlurView
              intensity={Platform.OS === 'ios' ? 68 : 48}
              tint="dark"
              style={StyleSheet.absoluteFill}
            />
            <View style={[StyleSheet.absoluteFill, styles.inputGlassTint]} />
            <ExpoImage
              source={GRAIN_TEXTURE}
              style={[StyleSheet.absoluteFill, styles.glassGrain]}
              contentFit="cover"
            />
          </View>
          <View pointerEvents="none" style={styles.inputTopSheen} />

          <Pressable
            style={styles.attachButton}
            onPress={() => setActiveModal('lab_report')}
            hitSlop={8}
          >
            <Paperclip size={18} color={Colors.textSecondary} />
          </Pressable>

          <TextInput
            style={styles.textInput}
            placeholder="Ask Coach Mack about nutrition, labs, routines..."
            placeholderTextColor={Colors.textMuted}
            value={inputText}
            onChangeText={setInputText}
            multiline={false}
            returnKeyType="send"
            onSubmitEditing={handleSend}
          />

          <Pressable
            style={({ pressed }) => [
              styles.sendButton,
              inputText.trim().length > 0 && styles.sendButtonActive,
              pressed && inputText.trim().length > 0 && { transform: [{ scale: 0.94 }] },
            ]}
            onPress={handleSend}
            disabled={!inputText.trim()}
          >
            <Send
              size={17}
              color={inputText.trim().length > 0 ? '#FFFFFF' : Colors.textMuted}
            />
          </Pressable>
        </View>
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
    paddingHorizontal: 20,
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
    marginBottom: 24,
    maxWidth: 290,
  },
  startersWrapper: {
    width: '100%',
    gap: 10,
  },
  starterChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.055)',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderTopColor: 'rgba(255, 255, 255, 0.28)',
  },
  starterChipText: {
    color: '#DCE8DE',
    fontSize: 13,
    fontFamily: Typography.fontFamilies.sansMedium,
    textAlign: 'center',
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowCoach: {
    justifyContent: 'flex-start',
  },
  bubbleMiniAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginTop: 4,
    overflow: 'hidden',
  },
  bubbleMiniAvatarImage: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  bubbleContainer: {
    maxWidth: '84%',
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  bubbleUser: {
    backgroundColor: 'rgba(34, 54, 40, 0.82)',
    borderBottomRightRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.22)',
    borderTopColor: 'rgba(167, 245, 195, 0.42)',
  },
  bubbleCoach: {
    backgroundColor: 'rgba(24, 30, 26, 0.78)',
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    borderTopColor: 'rgba(255, 255, 255, 0.20)',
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
  suggestionsContainer: {
    marginTop: 8,
    marginBottom: 12,
  },
  suggestionsTitle: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs - 1,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'uppercase',
    letterSpacing: Typography.letterSpacing.wider,
    marginBottom: 8,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  suggestionChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: Spacing.borderRadius.round,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderTopColor: 'rgba(255, 255, 255, 0.28)',
  },
  chipText: {
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  inputToolbarShadow: {
    position: 'absolute',
    left: 18,
    right: 18,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 10,
    zIndex: 9998,
  },
  inputToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Spacing.borderRadius.round,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderTopColor: 'rgba(255, 255, 255, 0.36)',
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
  },
  inputGlassBackdrop: {
    borderRadius: Spacing.borderRadius.round,
    overflow: 'hidden',
  },
  inputGlassTint: {
    backgroundColor: Platform.OS === 'ios' ? 'rgba(14, 18, 16, 0.56)' : 'rgba(18, 24, 20, 0.84)',
  },
  inputTopSheen: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
  },
  attachButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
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
    backgroundColor: 'rgba(122, 230, 158, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.32)',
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
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    marginTop: 1,
  },
  workoutDurationChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  workoutDurationChipText: {
    color: Colors.lightSage,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  workoutCardMeta: {
    color: Colors.textSecondary,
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
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderRadius: 13,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderTopColor: 'rgba(255, 255, 255, 0.16)',
  },
  workoutThumb: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  workoutExName: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    textTransform: 'capitalize',
  },
  workoutExMeta: {
    color: Colors.textMuted,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 1,
    textTransform: 'capitalize',
  },
  workoutSetsPill: {
    backgroundColor: 'rgba(122, 230, 158, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.30)',
  },
  workoutSetsPillText: {
    color: '#7AE69E',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  workoutMoreText: {
    color: Colors.textMuted,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    textAlign: 'center',
    marginTop: 2,
  },
  workoutStartGlassBtn: {
    width: '100%',
  },
});

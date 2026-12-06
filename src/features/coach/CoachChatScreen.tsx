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
            <View style={styles.workoutCard}>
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
                  <View key={ex.sourceId} style={styles.workoutExerciseRow}>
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

              <Pressable
                style={styles.workoutStartBtn}
                onPress={() => onOpenWorkout(msg.workoutActivity!)}
              >
                <Play size={14} color="#0E1610" />
                <Text style={styles.workoutStartBtnText}>Start Guided Workout</Text>
              </Pressable>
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
      {/* 1. Header with Coach Identity */}
      <View style={[styles.headerRow, { paddingTop: Math.max(insets.top, 14) }]}>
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
            style={styles.scheduleHeaderBtn}
            onPress={openScheduleCallModal}
            hitSlop={8}
          >
            <Calendar size={13} color="#4AB87A" />
            <Text style={styles.scheduleHeaderBtnText}>Schedule</Text>
          </Pressable>
          {/* Direct AI Call Button */}
          <Pressable
            style={styles.callButton}
            onPress={() => startCall()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Call Coach Mack"
          >
            <Phone size={18} color="#4AB87A" />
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

      {/* 3. Input Toolbar anchored above bottom tab bar */}
      <View
        style={[
          styles.inputToolbar,
          { bottom: Math.max(insets.bottom, 12) + Spacing.layout.tabBarHeight + 6 },
        ]}
      >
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
    borderBottomColor: '#202621',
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
  scheduleHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(74, 184, 122, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Spacing.borderRadius.round,
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.28)',
  },
  scheduleHeaderBtnText: {
    color: '#4AB87A',
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  callButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(74, 184, 122, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(74, 184, 122, 0.35)',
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
    backgroundColor: '#152218',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#243527',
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
    maxWidth: '82%',
    borderRadius: Spacing.borderRadius.lg,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  bubbleUser: {
    backgroundColor: '#26332A',
    borderBottomRightRadius: 4,
    borderWidth: 1,
    borderColor: '#37483B',
  },
  bubbleCoach: {
    backgroundColor: '#1E2320',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#282F2A',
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
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.round,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#2A302B',
  },
  chipText: {
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  inputToolbar: {
    position: 'absolute',
    left: 20,
    right: 20,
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
    zIndex: 9998,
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
    marginTop: 10,
    backgroundColor: '#161C18',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#28352C',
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
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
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
    backgroundColor: '#222D25',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2F3F34',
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
    gap: 6,
    marginBottom: 12,
  },
  workoutExerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1D2520',
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 8,
  },
  workoutThumb: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: '#242E28',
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
    backgroundColor: 'rgba(122, 230, 158, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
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
  workoutStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#7AE69E',
    borderRadius: 13,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  workoutStartBtnText: {
    color: '#0E1610',
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
});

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
import {
  Send,
  Phone,
  Paperclip,
  ArrowUpRight,
  Calendar,
} from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import { ChatMessage } from '../../types';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { voiceClient } from '../../services/voiceClient';

interface ChatBubbleItemProps {
  msg: ChatMessage;
  onActionLink: (type: string) => void;
}

const ChatBubbleItem = memo<ChatBubbleItemProps>(
  ({ msg, onActionLink }) => {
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

          {msg.actionLink && (
            <Pressable
              style={styles.actionLinkButton}
              onPress={() => onActionLink(msg.actionLink!.type)}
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
    sendChatMessage(prompt);
  };

  const handleActionLink = (type: string) => {
    if (type === 'open_plan') {
      setActiveTab('plan');
    } else if (type === 'open_labs') {
      setActiveModal('lab_report');
    } else if (type === 'open_checkin') {
      setActiveModal('checkin');
    }
  };

  const renderItem = ({ item }: { item: ChatMessage }) => (
    <ChatBubbleItem msg={item} onActionLink={handleActionLink} />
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
});

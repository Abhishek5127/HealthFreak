import React from 'react';
import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import { Moon, Sparkles, CheckCircle2, X } from 'lucide-react-native';
import { Colors } from '../../../theme/colors';
import { AutoSleepPrompt } from '../../../services/sleepService';

interface AutoSleepPromptModalProps {
  visible: boolean;
  prompt: AutoSleepPrompt | null;
  onConfirm: () => void;
  onDismiss: () => void;
}

export const AutoSleepPromptModal: React.FC<AutoSleepPromptModalProps> = ({
  visible,
  prompt,
  onConfirm,
  onDismiss,
}) => {
  if (!prompt || !visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.badge}>
              <Sparkles size={12} color={Colors.lightSage} style={{ marginRight: 5 }} />
              <Text style={styles.badgeText}>SLEEP AUTO-DETECTED</Text>
            </View>
            <Pressable
              onPress={onDismiss}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.closeBtn}
            >
              <X size={18} color={Colors.textMuted} />
            </Pressable>
          </View>

          <View style={styles.iconCircle}>
            <Moon size={28} color="#7AE69E" />
          </View>

          <Text style={styles.title}>
            Were you asleep from {prompt.bedtimeFormatted} to {prompt.wakeTimeFormatted}?
          </Text>

          <Text style={styles.subtitle}>
            Your phone stayed completely idle overnight ({prompt.durationFormatted}). Confirm to log this session to your Sleep &amp; Recovery dashboard.
          </Text>

          <View style={styles.metricPill}>
            <Text style={styles.metricText}>
              {prompt.durationFormatted} detected  ·  ~{prompt.estimatedRecoveryScore}% recovery
            </Text>
          </View>

          <View style={styles.actionsRow}>
            <Pressable style={styles.dismissBtn} onPress={onDismiss}>
              <Text style={styles.dismissBtnText}>No, Ignore</Text>
            </Pressable>

            <Pressable style={styles.confirmBtn} onPress={onConfirm}>
              <CheckCircle2 size={16} color="#FFFFFF" style={{ marginRight: 7 }} />
              <Text style={styles.confirmBtnText}>Yes, I Was Asleep</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 10, 8, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: '100%',
    maxWidth: 390,
    backgroundColor: '#131A16',
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.25)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.45,
    shadowRadius: 26,
    elevation: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: Colors.lightSage,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.28)',
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
    lineHeight: 26,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 14,
  },
  metricPill: {
    alignSelf: 'center',
    backgroundColor: '#1B251F',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.2)',
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 14,
    marginBottom: 20,
  },
  metricText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#7AE69E',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dismissBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  confirmBtn: {
    flex: 1.5,
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: Colors.forestGreenLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});

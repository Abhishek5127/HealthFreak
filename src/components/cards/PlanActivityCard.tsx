import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import {
  Check,
  Clock,
  Flame,
  Dumbbell,
  Utensils,
  Sun,
  Moon,
  ChevronRight,
  Lock,
} from 'lucide-react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { DailyActivityItem } from '../../types';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { GlassCard } from '../common/GlassCard';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface PlanActivityCardProps {
  activity: DailyActivityItem;
  onToggleComplete: () => void;
  onPressDetails?: () => void;
  readOnly?: boolean;
  isFuture?: boolean;
}

export const PlanActivityCard: React.FC<PlanActivityCardProps> = ({
  activity,
  onToggleComplete,
  onPressDetails,
  readOnly = false,
  isFuture = false,
}) => {
  const effectiveCompleted = !isFuture && activity.completed;
  const isToggleDisabled = readOnly || isFuture;
  const scale = useSharedValue(1);

  const handlePressIn = () => {
    scale.value = withSpring(0.98, { damping: 14 });
  };

  const handlePressOut = () => {
    scale.value = withSpring(1, { damping: 14 });
  };

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const renderCategoryIcon = () => {
    switch (activity.iconName) {
      case 'Dumbbell':
        return <Dumbbell size={18} color={effectiveCompleted ? Colors.success : Colors.coralCTA} />;
      case 'Utensils':
      case 'Salad':
        return <Utensils size={18} color={effectiveCompleted ? Colors.success : Colors.softYellow} />;
      case 'Sun':
        return <Sun size={18} color={effectiveCompleted ? Colors.success : '#FFA940'} />;
      case 'Moon':
        return <Moon size={18} color={effectiveCompleted ? Colors.success : '#8F7CEE'} />;
      default:
        return <Dumbbell size={18} color={Colors.textSecondary} />;
    }
  };

  const accentColor = effectiveCompleted
    ? '#7AE69E'
    : activity.category === 'movement'
    ? '#7AE69E'
    : '#FFFFFF';

  return (
    <AnimatedPressable
      onPress={onPressDetails || (!isToggleDisabled ? onToggleComplete : undefined)}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[
        styles.cardWrap,
        effectiveCompleted && styles.cardCompleted,
        isFuture && styles.cardFuture,
        animatedStyle,
      ]}
    >
      <GlassCard accentColor={accentColor} borderRadius={20} contentStyle={styles.cardInner}>
        <View style={styles.topRow}>
          {/* Category Icon Badge */}
          <View
            style={[
              styles.iconBadge,
              effectiveCompleted && styles.iconBadgeCompleted,
            ]}
          >
            {renderCategoryIcon()}
          </View>

          {/* Title and Time info */}
          <View style={styles.contentColumn}>
            <Text
              style={[
                styles.title,
                effectiveCompleted && styles.titleCompleted,
              ]}
              numberOfLines={1}
            >
              {activity.title}
            </Text>

            <View style={styles.metaRow}>
              <View style={styles.metaItem}>
                <Clock size={12} color={Colors.textMuted} />
                <Text style={styles.metaText}>{activity.time}</Text>
              </View>

              {activity.duration && (
                <Text style={styles.metaBullet}>• {activity.duration}</Text>
              )}

              {activity.calories && (
                <View style={styles.metaItem}>
                  <Flame size={12} color={Colors.coralCTA} />
                  <Text style={styles.metaText}>{activity.calories} kcal</Text>
                </View>
              )}
            </View>
          </View>

          {/* Completion Check Circle button */}
          <Pressable
            onPress={() => {
              if (!isToggleDisabled) {
                onToggleComplete();
              }
            }}
            disabled={isToggleDisabled}
            hitSlop={10}
            style={[
              styles.checkCircle,
              effectiveCompleted && styles.checkCircleCompleted,
              isToggleDisabled && !effectiveCompleted && styles.checkCircleDisabled,
              readOnly && effectiveCompleted && styles.checkCircleReadOnlyCompleted,
            ]}
          >
            {effectiveCompleted ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : isToggleDisabled ? (
              <Lock size={11} color="#6D7A71" />
            ) : null}
          </Pressable>
        </View>

        {/* Pill tags */}
        {activity.tags && activity.tags.length > 0 && (
          <View style={styles.tagsRow}>
            {activity.tags.map((tag, idx) => (
              <View key={idx} style={styles.tagPill}>
                <Text style={styles.tagText}>{tag}</Text>
              </View>
            ))}
            {onPressDetails && (
              <View style={styles.detailsPrompt}>
                <Text style={styles.detailsText}>View details</Text>
                <ChevronRight size={12} color={Colors.textSecondary} />
              </View>
            )}
          </View>
        )}
      </GlassCard>
    </AnimatedPressable>
  );
};

const styles = StyleSheet.create({
  cardWrap: {
    marginBottom: 12,
  },
  cardInner: {
    padding: 16,
  },
  cardCompleted: {
    opacity: 0.88,
  },
  cardFuture: {
    opacity: 0.55,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  iconBadgeCompleted: {
    backgroundColor: 'rgba(122, 230, 158, 0.16)',
    borderColor: 'rgba(122, 230, 158, 0.30)',
  },
  contentColumn: {
    flex: 1,
    marginRight: 8,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.sansSemiBold,
    marginBottom: 4,
  },
  titleCompleted: {
    textDecorationLine: 'line-through',
    color: Colors.textSecondary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  metaBullet: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
  },
  checkCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#3D463F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleCompleted: {
    backgroundColor: Colors.success,
    borderColor: Colors.success,
  },
  checkCircleDisabled: {
    borderColor: '#2D352F',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
  },
  checkCircleReadOnlyCompleted: {
    opacity: 0.78,
  },
  tagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  tagPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.055)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: Spacing.borderRadius.round,
  },
  tagText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs - 1,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  detailsPrompt: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  detailsText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
});


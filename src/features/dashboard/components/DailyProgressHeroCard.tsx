import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Sliders } from 'lucide-react-native';
import { Typography } from '../../../theme/typography';

interface DailyProgressHeroCardProps {
  progressPercent: number;
  caloriesBurned: number;
  exerciseMinutes: number;
  goalTitle?: string;
  goalSub?: string;
  goalBadge?: string;
  proteinTarget?: number;
  carbsTarget?: number;
  fatTarget?: number;
  waterTargetL?: number | string;
  dateLabel?: string;
  onPress?: () => void;
  onEditGoal?: () => void;
}

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDefaultDate(): string {
  const now = new Date();
  return `${DAYS_SHORT[now.getDay()]}, ${now.getDate()} ${MONTHS_SHORT[now.getMonth()]}`;
}

const TOTAL_TICKS = 38;

export const DailyProgressHeroCard: React.FC<DailyProgressHeroCardProps> = ({
  progressPercent,
  caloriesBurned,
  exerciseMinutes,
  goalTitle,
  goalSub,
  goalBadge,
  proteinTarget = 0,
  carbsTarget = 0,
  fatTarget = 0,
  waterTargetL = 0,
  dateLabel,
  onPress,
  onEditGoal,
}) => {
  const clampedPct = Math.max(0, Math.min(100, Number.isFinite(progressPercent) ? progressPercent : 0));
  const formattedPct = clampedPct.toFixed(1);
  const activeTickIdx =
    clampedPct <= 0 ? 0 : Math.min(TOTAL_TICKS - 1, Math.round((clampedPct / 100) * (TOTAL_TICKS - 1)));
  const resolvedDate = dateLabel || formatDefaultDate();
  const hasGoalSection = Boolean(goalTitle || proteinTarget || carbsTarget || fatTarget || waterTargetL);

  const [cardSize, setCardSize] = useState<{ width: number; height: number }>({
    width: 360,
    height: 280,
  });
  const cardWidthSv = useSharedValue<number>(360);
  const cardHeightSv = useSharedValue<number>(280);
  const shimmerProgress = useSharedValue<number>(0);

  useEffect(() => {
    cancelAnimation(shimmerProgress);
    shimmerProgress.value = 0;
    shimmerProgress.value = withRepeat(
      withTiming(1, {
        duration: 5500,
        easing: Easing.linear,
      }),
      -1,
      false
    );
    return () => {
      cancelAnimation(shimmerProgress);
    };
  }, [shimmerProgress]);

  const animatedGradientStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -shimmerProgress.value * cardWidthSv.value },
      { translateY: -shimmerProgress.value * cardHeightSv.value },
    ],
  }));

  const handleCardLayout = (event: LayoutChangeEvent) => {
    const measuredWidth = Math.round(event.nativeEvent.layout.width);
    const measuredHeight = Math.round(event.nativeEvent.layout.height);
    if (
      measuredWidth > 0 &&
      measuredHeight > 0 &&
      (Math.abs(measuredWidth - cardSize.width) > 2 ||
        Math.abs(measuredHeight - cardSize.height) > 2)
    ) {
      cardWidthSv.value = measuredWidth;
      cardHeightSv.value = measuredHeight;
      setCardSize({ width: measuredWidth, height: measuredHeight });
    }
  };

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      onLayout={handleCardLayout}
      style={({ pressed }) => [styles.outerWrap, pressed && onPress && styles.pressed]}
    >
      <LinearGradient
        colors={['#271913', '#442416', '#8D3C19', '#CC5F26', '#E07233']}
        locations={[0, 0.25, 0.56, 0.84, 1]}
        start={{ x: 0.14, y: 0 }}
        end={{ x: 0.62, y: 1 }}
        style={styles.card}
      >
        {/* Seamless diagonally flowing terracotta-amber sheen (bottom-right -> top-left) */}
        <View pointerEvents="none" style={styles.animatedGradientClip}>
          <Animated.View
            style={[
              { width: cardSize.width * 2, height: cardSize.height * 2 },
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

        {/* Soft warm glow wash centered near lower third */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id="warmGlow" cx="56%" cy="88%" rx="65%" ry="55%">
                <Stop offset="0%" stopColor="#FF8E47" stopOpacity="0.48" />
                <Stop offset="55%" stopColor="#D8652B" stopOpacity="0.16" />
                <Stop offset="100%" stopColor="#271913" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#warmGlow)" />
          </Svg>
        </View>

        {/* Top Header Row (clean serif title on left, Edit Goal action pill on right) */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text style={styles.cardTitle}>Daily Progress</Text>
            <Text style={styles.metaSubtitle} numberOfLines={1}>
              {resolvedDate}
              {goalBadge ? `  ·  ${goalBadge}` : ''}
            </Text>
          </View>

          {onEditGoal ? (
            <Pressable
              onPress={(e) => {
                e?.stopPropagation?.();
                onEditGoal();
              }}
              hitSlop={8}
              style={({ pressed }) => [styles.editGoalPill, pressed && styles.editGoalPillPressed]}
            >
              <Sliders size={12} color="#FFFFFF" />
              <Text style={styles.editGoalText}>Edit Goal</Text>
            </Pressable>
          ) : (
            <View style={styles.datePill}>
              <Text style={styles.datePillText}>{resolvedDate}</Text>
            </View>
          )}
        </View>

        {/* Center Hero Percentage Readout in Editorial Serif */}
        <View style={styles.centerRow}>
          <Text style={styles.heroPercentValue}>{formattedPct}</Text>
          <Text style={styles.percentSign}>%</Text>
        </View>

        {/* Activity Stats Row */}
        <View style={styles.statsRow}>
          <View style={styles.statLeft}>
            <Text style={styles.statValueLine}>
              {Math.max(0, Math.round(caloriesBurned)).toLocaleString()}{' '}
              <Text style={styles.statUnit}>kcal</Text>
            </Text>
            <Text style={styles.statLabel}>Calories burned</Text>
          </View>

          <View style={styles.statRight}>
            <Text style={styles.statValueLine}>
              {Math.max(0, Math.round(exerciseMinutes))}{' '}
              <Text style={styles.statUnit}>min</Text>
            </Text>
            <Text style={styles.statLabel}>Exercise time</Text>
          </View>
        </View>

        {/* Segmented Tick Progress Bar */}
        <View style={styles.ticksRow}>
          {Array.from({ length: TOTAL_TICKS }).map((_, idx) => {
            const isMarker = idx === activeTickIdx;
            const isFilled = clampedPct > 0 && idx < activeTickIdx;
            if (isMarker) {
              return (
                <View
                  key={idx}
                  style={[
                    styles.tickMarker,
                    clampedPct <= 0 && styles.tickMarkerZero,
                  ]}
                />
              );
            }
            return (
              <View
                key={idx}
                style={[
                  styles.tick,
                  isFilled ? styles.tickFilled : styles.tickEmpty,
                ]}
              />
            );
          })}
        </View>

        {/* Merged Goal Summary & Daily Targets Footer Tray */}
        {hasGoalSection && (
          <View style={styles.goalFooterTray}>
            {goalTitle ? (
              <View style={styles.goalSummaryRow}>
                <Text style={styles.goalTitleText} numberOfLines={1}>
                  {goalTitle}
                </Text>
                {goalSub ? (
                  <Text style={styles.goalSubText} numberOfLines={1}>
                    {goalSub}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <View style={styles.targetsRow}>
              <View style={styles.targetCol}>
                <Text style={styles.targetColLabel}>PROTEIN</Text>
                <Text style={styles.targetColVal}>{proteinTarget}g</Text>
              </View>
              <View style={styles.targetDivider} />
              <View style={styles.targetCol}>
                <Text style={styles.targetColLabel}>CARBS</Text>
                <Text style={styles.targetColVal}>{carbsTarget}g</Text>
              </View>
              <View style={styles.targetDivider} />
              <View style={styles.targetCol}>
                <Text style={styles.targetColLabel}>FATS</Text>
                <Text style={styles.targetColVal}>{fatTarget}g</Text>
              </View>
              <View style={styles.targetDivider} />
              <View style={styles.targetCol}>
                <Text style={styles.targetColLabel}>WATER</Text>
                <Text style={styles.targetColVal}>{waterTargetL}L</Text>
              </View>
            </View>
          </View>
        )}
      </LinearGradient>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    borderRadius: 26,
    marginBottom: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 6,
  },
  pressed: {
    opacity: 0.94,
    transform: [{ scale: 0.99 }],
  },
  card: {
    borderRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 198, 162, 0.16)',
  },
  animatedGradientClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  fullFill: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    fontFamily: Typography.fontFamilies.serif,
    fontSize: 23,
    lineHeight: 27,
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  metaSubtitle: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11.5,
    color: 'rgba(255, 255, 255, 0.72)',
    marginTop: 2,
  },
  editGoalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  editGoalPillPressed: {
    opacity: 0.8,
  },
  editGoalText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  datePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  datePillText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.92)',
  },
  centerRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    marginTop: 10,
    marginBottom: 12,
  },
  heroPercentValue: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 66,
    lineHeight: 72,
    color: '#FFFFFF',
    letterSpacing: -1.4,
    includeFontPadding: false,
    textShadowColor: 'rgba(20, 6, 0, 0.25)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  percentSign: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 28,
    color: 'rgba(255, 255, 255, 0.86)',
    marginLeft: 4,
    includeFontPadding: false,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 11,
  },
  statLeft: {
    alignItems: 'flex-start',
  },
  statRight: {
    alignItems: 'flex-end',
  },
  statValueLine: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 19,
    lineHeight: 23,
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  statUnit: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.84)',
  },
  statLabel: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: 'rgba(255, 255, 255, 0.72)',
    marginTop: 2,
  },
  ticksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 24,
  },
  tick: {
    width: 3,
    height: 18,
    borderRadius: 1.5,
  },
  tickFilled: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  tickEmpty: {
    backgroundColor: 'rgba(42, 16, 6, 0.34)',
  },
  tickMarker: {
    width: 8,
    height: 23,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  tickMarkerZero: {
    backgroundColor: 'rgba(255, 255, 255, 0.5)',
  },
  goalFooterTray: {
    marginTop: 14,
    backgroundColor: 'rgba(18, 7, 3, 0.28)',
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  goalSummaryRow: {
    marginBottom: 9,
    paddingBottom: 9,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.10)',
  },
  goalTitleText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13.5,
    lineHeight: 18,
    color: '#FFFFFF',
    letterSpacing: -0.1,
  },
  goalSubText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.72)',
    marginTop: 2,
  },
  targetsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  targetCol: {
    flex: 1,
    alignItems: 'center',
  },
  targetDivider: {
    width: 1,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  targetColLabel: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 9,
    letterSpacing: 0.6,
    color: 'rgba(255, 255, 255, 0.64)',
  },
  targetColVal: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#FFFFFF',
    marginTop: 2,
  },
});

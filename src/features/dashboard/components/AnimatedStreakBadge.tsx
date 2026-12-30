import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Typography } from '../../../theme/typography';

interface AnimatedStreakBadgeProps {
  streakDays: number;
  onPress: () => void;
}

export const AnimatedStreakBadge: React.FC<AnimatedStreakBadgeProps> = ({
  streakDays,
  onPress,
}) => {
  const prevStreakRef = useRef<number>(streakDays);
  const bobY = useSharedValue(0);
  const scale = useSharedValue(1);
  const tilt = useSharedValue(0);

  const tier =
    streakDays <= 0 ? 'sad' : streakDays === 1 ? 'happy' : streakDays < 5 ? 'excited' : 'blazing';

  useEffect(() => {
    if (tier === 'sad') {
      // Gentle slow sighing bob
      bobY.value = withRepeat(
        withSequence(
          withTiming(1.5, { duration: 1400, easing: Easing.inOut(Easing.ease) }),
          withTiming(0, { duration: 1400, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        false
      );
      tilt.value = withTiming(-4, { duration: 400 });
    } else if (tier === 'happy') {
      bobY.value = withRepeat(
        withSequence(
          withTiming(-2.2, { duration: 700, easing: Easing.out(Easing.ease) }),
          withTiming(0, { duration: 700, easing: Easing.in(Easing.ease) })
        ),
        -1,
        false
      );
      tilt.value = withRepeat(
        withSequence(
          withTiming(4, { duration: 600 }),
          withTiming(-4, { duration: 600 })
        ),
        -1,
        true
      );
    } else {
      // Excited / Blazing energetic bounce
      bobY.value = withRepeat(
        withSequence(
          withTiming(-3.2, { duration: 450, easing: Easing.out(Easing.ease) }),
          withTiming(0.5, { duration: 450, easing: Easing.in(Easing.ease) })
        ),
        -1,
        false
      );
      tilt.value = withRepeat(
        withSequence(
          withTiming(7, { duration: 420 }),
          withTiming(-7, { duration: 420 })
        ),
        -1,
        true
      );
    }
  }, [tier, bobY, tilt]);

  // Celebration pop whenever streak increases
  useEffect(() => {
    if (streakDays > prevStreakRef.current) {
      scale.value = withSequence(
        withSpring(1.26, { damping: 8, stiffness: 260 }),
        withSpring(1, { damping: 12, stiffness: 220 })
      );
    }
    prevStreakRef.current = streakDays;
  }, [streakDays, scale]);

  const iconAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: bobY.value },
      { rotate: `${tilt.value}deg` },
    ],
  }));

  const pillAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const pillColors =
    tier === 'sad'
      ? { bg: '#1B201E', border: '#2D3531', text: '#94A099' }
      : tier === 'happy'
      ? { bg: 'rgba(255, 184, 77, 0.14)', border: 'rgba(255, 184, 77, 0.42)', text: '#FFD166' }
      : tier === 'excited'
      ? { bg: 'rgba(255, 125, 67, 0.18)', border: 'rgba(255, 125, 67, 0.52)', text: '#FFB36B' }
      : { bg: 'rgba(122, 230, 158, 0.18)', border: 'rgba(122, 230, 158, 0.55)', text: '#7AE69E' };

  return (
    <Animated.View style={pillAnimStyle}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.pill,
          {
            backgroundColor: pillColors.bg,
            borderColor: pillColors.border,
          },
          pressed && { opacity: 0.85, transform: [{ scale: 0.95 }] },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${streakDays} day streak`}
      >
        <Animated.View style={[styles.mascotWrap, iconAnimStyle]}>
          <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
            {/* Flame / Mascot Body */}
            <Path
              d="M12 2.5C12 2.5 17.5 7.2 17.5 13.2C17.5 17.2 15.1 20.5 12 20.5C8.9 20.5 6.5 17.2 6.5 13.2C6.5 10.6 7.9 8.2 9.2 6.8C9.4 8.3 10.3 9.2 10.3 9.2C10.3 9.2 10.4 5.5 12 2.5Z"
              fill={
                tier === 'sad'
                  ? '#5B6660'
                  : tier === 'happy'
                  ? '#FFB84D'
                  : tier === 'excited'
                  ? '#FF7D43'
                  : '#7AE69E'
              }
              stroke={tier === 'sad' ? '#7E8B84' : '#FFF4D6'}
              strokeWidth={1.1}
              strokeLinejoin="round"
            />

            {tier === 'sad' ? (
              <>
                {/* Droopy sad eyes + frown */}
                <Path d="M9.4 13.2L10.7 13.8" stroke="#18201B" strokeWidth={1.4} strokeLinecap="round" />
                <Path d="M14.6 13.2L13.3 13.8" stroke="#18201B" strokeWidth={1.4} strokeLinecap="round" />
                <Path
                  d="M10.3 17.1C11 16.3 13 16.3 13.7 17.1"
                  stroke="#18201B"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                />
              </>
            ) : tier === 'happy' ? (
              <>
                {/* Happy eyes + warm smile */}
                <Circle cx="10.2" cy="13.6" r="1" fill="#18201B" />
                <Circle cx="13.8" cy="13.6" r="1" fill="#18201B" />
                <Path
                  d="M10.1 16.1C11 17.2 13 17.2 13.9 16.1"
                  stroke="#18201B"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                {/* Extra happy/excited ^ ^ eyes, rosy cheeks, big grin */}
                <Path
                  d="M9.3 13.8C9.7 12.9 10.6 12.9 11 13.8"
                  stroke="#18201B"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                />
                <Path
                  d="M13 13.8C13.4 12.9 14.3 12.9 14.7 13.8"
                  stroke="#18201B"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                />
                <Circle cx="8.8" cy="15.2" r="0.85" fill="#FF6B6B" opacity={0.75} />
                <Circle cx="15.2" cy="15.2" r="0.85" fill="#FF6B6B" opacity={0.75} />
                <Path
                  d="M9.8 15.8C10.8 17.6 13.2 17.6 14.2 15.8Z"
                  fill="#18201B"
                />
              </>
            )}
          </Svg>
        </Animated.View>

        <View style={styles.countWrap}>
          <Text style={[styles.countText, { color: pillColors.text }]}>
            {streakDays}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 19,
    borderWidth: 1,
  },
  mascotWrap: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countWrap: {
    justifyContent: 'center',
  },
  countText: {
    fontSize: 13.5,
    fontFamily: Typography.fontFamilies.sansBold,
  },
});

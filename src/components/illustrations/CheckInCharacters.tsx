import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
} from 'react-native-reanimated';
import { CheckInMood } from '../../types';
import { RemoteAssets } from '../../constants/remoteAssets';

export const MOOD_IMAGES: Record<CheckInMood, any> = {
  energized: require('../../../assets/userMood/Electrified Goat Power Pose.png'),
  lowEnergy: require('../../../assets/userMood/Exhausted Sloth on Yellow Beanbag.png'),
  balanced: require('../../../assets/userMood/Laughing Horse Balancing a Barbell.png'),
  calm: require('../../../assets/userMood/Mystic Black Cat Meditation Pose.png'),
  tense: require('../../../assets/userMood/Stressed-Out Squirrel Sticker.png'),
};

interface CharacterProps {
  size?: number;
  animate?: boolean;
}

export const MoodCharacterImage: React.FC<{
  mood: CheckInMood;
  size?: number;
  animate?: boolean;
}> = ({ mood, size = 160, animate = true }) => {
  const translateY = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!animate) return;

    translateY.value = withRepeat(
      withSequence(
        withTiming(-7, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 1100, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );

    scale.value = withRepeat(
      withSequence(
        withTiming(1.025, { duration: 1300, easing: Easing.inOut(Easing.ease) }),
        withTiming(1.0, { duration: 1300, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );
  }, [animate]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const source = MOOD_IMAGES[mood] || MOOD_IMAGES.energized;

  if (!animate) {
    return (
      <View style={[styles.container, { width: size, height: size }]}>
        <Image
          source={source}
          style={{ width: size, height: size }}
          contentFit="contain"
          transition={200}
        />
      </View>
    );
  }

  return (
    <Animated.View style={[styles.container, { width: size, height: size }, animatedStyle]}>
      <Image
        source={source}
        style={{ width: size, height: size }}
        contentFit="contain"
        transition={250}
      />
    </Animated.View>
  );
};

// 1. Energized: Electrified Goat Power Pose
export const EnergizedSunCharacter: React.FC<CharacterProps> = ({
  size = 140,
  animate = true,
}) => <MoodCharacterImage mood="energized" size={size} animate={animate} />;

// 2. Calm: Mystic Black Cat Meditation Pose
export const CalmHexagonCharacter: React.FC<CharacterProps> = ({
  size = 140,
  animate = true,
}) => <MoodCharacterImage mood="calm" size={size} animate={animate} />;

// 3. Balanced: Laughing Horse Balancing a Barbell
export const BalancedTreeCharacter: React.FC<CharacterProps> = ({
  size = 140,
  animate = true,
}) => <MoodCharacterImage mood="balanced" size={size} animate={animate} />;

// 4. Low Energy: Exhausted Sloth on Yellow Beanbag
export const LowEnergyCharacter: React.FC<CharacterProps> = ({
  size = 140,
  animate = true,
}) => <MoodCharacterImage mood="lowEnergy" size={size} animate={animate} />;

// 5. Tense: Stressed-Out Squirrel Sticker
export const TenseCharacter: React.FC<CharacterProps> = ({
  size = 140,
  animate = true,
}) => <MoodCharacterImage mood="tense" size={size} animate={animate} />;

// Character Switcher by Mood
export const CheckInCharacterView: React.FC<{
  mood: CheckInMood;
  size?: number;
  animate?: boolean;
}> = ({ mood, size = 150, animate = true }) => {
  return <MoodCharacterImage mood={mood} size={size} animate={animate} />;
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

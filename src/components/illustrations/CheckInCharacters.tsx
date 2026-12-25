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
import { useMediaUri } from '../../services/mediaCacheService';

export const MOOD_IMAGES: Record<CheckInMood, { uri: string }> = {
  energized: { uri: RemoteAssets.userMood.energized },
  lowEnergy: { uri: RemoteAssets.userMood.lowEnergy },
  balanced: { uri: RemoteAssets.userMood.balanced },
  calm: { uri: RemoteAssets.userMood.calm },
  tense: { uri: RemoteAssets.userMood.tense },
};

const MOOD_ASSET_KEYS: Record<CheckInMood, string> = {
  energized: 'mood.energized',
  lowEnergy: 'mood.lowEnergy',
  balanced: 'mood.balanced',
  calm: 'mood.calm',
  tense: 'mood.tense',
};

interface CharacterProps {
  size?: number;
  animate?: boolean;
}

export const MoodThumbnailImage: React.FC<{
  mood: CheckInMood;
  style?: any;
}> = ({ mood, style }) => {
  const resolvedUri = useMediaUri(
    MOOD_ASSET_KEYS[mood] || 'mood.energized',
    (MOOD_IMAGES[mood] || MOOD_IMAGES.energized).uri
  );

  return (
    <Image
      source={{ uri: resolvedUri }}
      style={style}
      contentFit="contain"
      cachePolicy="memory-disk"
    />
  );
};

export const MoodCharacterImage: React.FC<{
  mood: CheckInMood;
  size?: number;
  width?: number;
  height?: number;
  animate?: boolean;
  contentFit?: 'contain' | 'cover';
  borderRadius?: number;
}> = ({
  mood,
  size = 160,
  width,
  height,
  animate = true,
  contentFit = 'contain',
  borderRadius = 0,
}) => {
  const w = width ?? size;
  const h = height ?? size;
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

  const resolvedUri = useMediaUri(
    MOOD_ASSET_KEYS[mood] || 'mood.energized',
    (MOOD_IMAGES[mood] || MOOD_IMAGES.energized).uri
  );

  if (!animate) {
    return (
      <View
        style={[
          styles.container,
          { width: w, height: h, borderRadius, overflow: borderRadius > 0 ? 'hidden' : 'visible' },
        ]}
      >
        <Image
          source={{ uri: resolvedUri }}
          style={{ width: w, height: h }}
          contentFit={contentFit}
          cachePolicy="memory-disk"
          transition={200}
        />
      </View>
    );
  }

  return (
    <Animated.View
      style={[
        styles.container,
        { width: w, height: h, borderRadius, overflow: borderRadius > 0 ? 'hidden' : 'visible' },
        animatedStyle,
      ]}
    >
      <Image
        source={{ uri: resolvedUri }}
        style={{ width: w, height: h }}
        contentFit={contentFit}
        cachePolicy="memory-disk"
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

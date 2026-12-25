import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronRight } from 'lucide-react-native';
import { MoodCharacterImage } from '../../../components/illustrations/CheckInCharacters';
import { Colors } from '../../../theme/colors';
import { Typography } from '../../../theme/typography';
import { CheckInMood } from '../../../types';

interface EnergyReadinessCardProps {
  mood: CheckInMood;
  lastCheckInTime?: string;
  onPress: () => void;
}

const MOOD_COPY: Record<CheckInMood, { label: string; subtitle: string }> = {
  energized: {
    label: 'Energized',
    subtitle: 'Workout intensity tuned to peak readiness',
  },
  balanced: {
    label: 'Balanced',
    subtitle: 'Steady cadence locked for today’s session',
  },
  calm: {
    label: 'Calm',
    subtitle: 'Controlled pacing aligned to mindful recovery',
  },
  lowEnergy: {
    label: 'Low Energy',
    subtitle: 'Lighter effort recommended to restore capacity',
  },
  tense: {
    label: 'Tense',
    subtitle: 'Decompression & steady movement prioritized',
  },
};

export const EnergyReadinessCard: React.FC<EnergyReadinessCardProps> = ({
  mood,
  lastCheckInTime,
  onPress,
}) => {
  const meta = MOOD_COPY[mood] || MOOD_COPY.energized;
  const overline = lastCheckInTime ? `Current Rhythm · ${lastCheckInTime}` : 'Current Rhythm';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.artRight}>
        <MoodCharacterImage
          mood={mood}
          width={168}
          height={156}
          contentFit="cover"
          animate={false}
        />
      </View>

      <LinearGradient
        colors={['#171C19', '#171C19', 'rgba(23, 28, 25, 0.72)', 'rgba(23, 28, 25, 0.08)']}
        locations={[0, 0.44, 0.66, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.overlay}
      >
        <View style={styles.textWrap}>
          <Text style={styles.overline} numberOfLines={1}>
            {overline}
          </Text>
          <Text style={styles.title} numberOfLines={1}>
            {meta.label}
          </Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            {meta.subtitle}
          </Text>
          <View style={styles.actionRow}>
            <Text style={styles.actionText}>Recalibrate mood</Text>
            <ChevronRight size={14} color={Colors.coralCTA} />
          </View>
        </View>
      </LinearGradient>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    height: 156,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#2A332D',
    backgroundColor: '#171C19',
    marginBottom: 14,
    position: 'relative',
  },
  pressed: {
    opacity: 0.92,
    transform: [{ scale: 0.99 }],
  },
  artRight: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 168,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  textWrap: {
    maxWidth: '64%',
  },
  overline: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: Colors.textSecondary,
    letterSpacing: 0.2,
    marginBottom: 2,
  },
  title: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    lineHeight: 36,
    color: Colors.textPrimary,
  },
  subtitle: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    lineHeight: 16.5,
    color: '#B8BDB6',
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 12,
  },
  actionText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: Colors.coralCTA,
  },
});

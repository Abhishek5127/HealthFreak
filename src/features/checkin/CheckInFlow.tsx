import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ArrowRight } from 'lucide-react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { useApp } from '../../state/AppContext';
import { CheckInMood } from '../../types';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { Image } from 'expo-image';
import { CheckInCharacterView, MOOD_IMAGES } from '../../components/illustrations/CheckInCharacters';
import { PrimaryButton } from '../../components/common/PrimaryButton';

interface MoodOption {
  id: CheckInMood;
  label: string;
  bgColor: string;
  cardBg: string;
  accentColor: string;
  description: string;
  recommendedActivity: string;
}

const MOODS: MoodOption[] = [
  {
    id: 'lowEnergy',
    label: 'Low energy',
    bgColor: '#24342C', // Deep Restorative Eucalyptus Sage
    cardBg: '#1C2923', // Dark Forest Moss
    accentColor: '#EAA23A', // Golden Beanbag Amber
    description: 'Gentle recovery mode. Prioritizing restorative stretching and nervous-system calming.',
    recommendedActivity: 'Restorative Yin Yoga & Breathwork',
  },
  {
    id: 'tense',
    label: 'Tense',
    bgColor: '#441C2C', // Deep High-Tension Mulberry Wine
    cardBg: '#331320', // Dark Velvet Burgundy
    accentColor: '#FF8A4C', // Fiery Coral Tension
    description: 'Releasing built-up physical tension and decompressing the spine and neck.',
    recommendedActivity: 'Deep Fascial Release & Calming Pranayama',
  },
  {
    id: 'calm',
    label: 'Calm',
    bgColor: '#2A4E46', // Serene Luminous Mystic Teal
    cardBg: '#1E3A34', // Deep Zen Pine
    accentColor: '#DAAF54', // Mystic Golden Glow
    description: 'You feel relaxed and grounded. Looking for mindful, steady movement.',
    recommendedActivity: 'Gentle Vinyasa & Core Alignment',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    bgColor: '#1C304A', // Deep Grounded Steel Navy
    cardBg: '#152438', // Midnight Oceanic Slate
    accentColor: '#F2CC8E', // Solid Barbell Gold
    description: 'You feel focused. A good moment for controlled, full-body training.',
    recommendedActivity: 'Hatha Flow & Posture Strengthening',
  },
  {
    id: 'energized',
    label: 'Energized',
    bgColor: '#562062', // Deep Electric Violet Plum
    cardBg: '#42164D', // Midnight Voltage Purple
    accentColor: '#F5C542', // Electric Lightning Gold
    description: 'You feel active. Time for dynamic workouts and higher intensity.',
    recommendedActivity: 'Strength & Sweat Yoga',
  },
];

export const CheckInFlow: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { userProfile, setUserMood, setActiveModal } = useApp();

  const initialIndex = MOODS.findIndex((m) => m.id === userProfile.currentMood);
  const [selectedMood, setSelectedMood] = useState<CheckInMood>(
    initialIndex >= 0 ? userProfile.currentMood : 'energized'
  );

  const activeMoodConfig = MOODS.find((m) => m.id === selectedMood) || MOODS[4];

  // Character transition shared value
  const characterScale = useSharedValue(1);

  const handleSelectMood = (mood: CheckInMood) => {
    characterScale.value = withSequenceAnimation();
    setSelectedMood(mood);
  };

  const withSequenceAnimation = () => {
    return withSpring(1.08, { damping: 10 }, () => {
      characterScale.value = withSpring(1, { damping: 14 });
    });
  };

  const scrollViewRef = useRef<any>(null);

  const handleNextMood = () => {
    const currentIndex = MOODS.findIndex((m) => m.id === selectedMood);
    const nextIndex = (currentIndex + 1) % MOODS.length;
    handleSelectMood(MOODS[nextIndex].id);
    scrollViewRef.current?.scrollTo({ x: nextIndex * 75, animated: true });
  };

  const handleConfirm = () => {
    setUserMood(selectedMood);
    // Transition smoothly into matched workout session screen!
    setActiveModal('activity_session');
  };

  const animatedCharacterStyle = useAnimatedStyle(() => ({
    transform: [{ scale: characterScale.value }],
  }));

  const firstName = userProfile.name?.trim() ? userProfile.name.trim().split(' ')[0] : '';

  return (
    <View style={[styles.root, { backgroundColor: Colors.background }]}>
      {/* Top Header bar */}
      <View style={[styles.headerRow, { paddingTop: Math.max(insets.top, 16) }]}>
        <Pressable
          style={styles.backButtonCircle}
          onPress={() => setActiveModal(null)}
          hitSlop={10}
        >
          <ChevronLeft size={22} color={Colors.textPrimary} />
        </Pressable>

        <Text style={styles.headerTitle}>{"Today's energy level"}</Text>

        <View style={styles.headerRightSpacer} />
      </View>

      {/* Main Dynamic Canvas Card */}
      <View
        style={[
          styles.cardCanvas,
          { backgroundColor: activeMoodConfig.bgColor },
        ]}
      >
        {/* Editorial Question */}
        <View style={styles.questionContainer}>
          <Text style={styles.questionText}>
            {firstName ? `${firstName}, how do you ` : 'How do you '}
            <Text style={styles.questionItalic}>feel right</Text>
            {'\n'}now?
          </Text>
        </View>

        {/* Big Central Character with idle motion */}
        <Animated.View style={[styles.characterCenter, animatedCharacterStyle]}>
          <CheckInCharacterView mood={selectedMood} size={210} animate={true} />
        </Animated.View>

        {/* Horizontal Mood Selector Row */}
        <View style={styles.selectorWrapper}>
          <ScrollView
            ref={scrollViewRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.selectorScroll}
          >
            {MOODS.map((mood) => {
              const isSelected = selectedMood === mood.id;
              const source = MOOD_IMAGES[mood.id];

              return (
                <Pressable
                  key={mood.id}
                  onPress={() => handleSelectMood(mood.id)}
                  style={[
                    styles.moodOptionItem,
                    isSelected && styles.moodOptionItemSelected,
                  ]}
                >
                  <View
                    style={[
                      styles.moodOptionAvatarWrap,
                      isSelected
                        ? {
                            borderColor: mood.accentColor,
                            backgroundColor: 'rgba(255, 255, 255, 0.22)',
                            shadowColor: mood.accentColor,
                            shadowOffset: { width: 0, height: 2 },
                            shadowOpacity: 0.45,
                            shadowRadius: 6,
                            elevation: 4,
                          }
                        : null,
                    ]}
                  >
                    <Image
                      source={source}
                      style={styles.moodOptionAvatarImg}
                      contentFit="contain"
                    />
                  </View>
                  <Text
                    style={[
                      styles.moodOptionText,
                      isSelected && styles.moodOptionTextSelected,
                    ]}
                  >
                    {mood.label}
                  </Text>
                  {isSelected && (
                    <View style={[styles.selectedUnderlinePill, { backgroundColor: mood.accentColor }]} />
                  )}
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Quick Round Floating Next Button */}
          <Pressable
            style={styles.roundCoralFAB}
            onPress={handleNextMood}
            accessibilityLabel="Next mood"
          >
            <ArrowRight size={20} color="#FFFFFF" strokeWidth={2.6} />
          </Pressable>
        </View>

        {/* Contextual Description Box */}
        <View style={styles.captionContainer}>
          <Text style={styles.captionText}>
            {activeMoodConfig.description}
          </Text>
        </View>
      </View>

      {/* Bottom Action Section */}
      <View style={[styles.bottomActionContainer, { paddingBottom: Math.max(insets.bottom, 18) }]}>
        <PrimaryButton
          title="Let's find workout"
          variant="coral"
          size="lg"
          onPress={handleConfirm}
          style={styles.fullWidthBtn}
        />
      </View>
    </View>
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
  },
  backButtonCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1E2320',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2A302B',
  },
  headerTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
  },
  headerRightSpacer: {
    width: 40,
  },
  cardCanvas: {
    flex: 1,
    marginHorizontal: 16,
    borderRadius: Spacing.borderRadius.xl,
    padding: 24,
    justifyContent: 'space-between',
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 8,
  },
  questionContainer: {
    marginTop: 4,
  },
  questionText: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes['2xl'],
    lineHeight: 34,
    fontFamily: Typography.fontFamilies.serif,
    letterSpacing: Typography.letterSpacing.tight,
  },
  questionItalic: {
    fontFamily: Typography.fontFamilies.serifItalic,
  },
  characterCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 18,
  },
  selectorWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  selectorScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 10,
    gap: 16,
  },
  moodOptionItem: {
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
    minWidth: 64,
  },
  moodOptionItemSelected: {},
  moodOptionAvatarWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    borderWidth: 1.5,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  moodOptionAvatarWrapSelected: {
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    transform: [{ scale: 1.08 }],
  },
  moodOptionAvatarImg: {
    width: 38,
    height: 38,
  },
  moodOptionText: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
  },
  moodOptionTextSelected: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.serifItalic,
    fontSize: Typography.fontSizes.md,
  },
  selectedUnderlinePill: {
    width: 24,
    height: 2,
    backgroundColor: '#FFFFFF',
    borderRadius: 1,
    marginTop: 4,
  },
  roundCoralFAB: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.coralCTA,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.coralCTA,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
    marginLeft: 6,
  },
  captionContainer: {
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
    borderRadius: Spacing.borderRadius.md,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: 12,
  },
  captionText: {
    color: '#F4F2EC',
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 19,
    textAlign: 'center',
  },
  bottomActionContainer: {
    paddingHorizontal: 20,
    paddingTop: 16,
    backgroundColor: Colors.background,
  },
  fullWidthBtn: {
    width: '100%',
  },
});


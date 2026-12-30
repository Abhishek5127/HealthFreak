import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowUpRight,
  Camera,
  Check,
  Droplet,
  Flame,
  Globe,
  HeartPulse,
  LogOut,
  Scale,
  ShieldCheck,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react-native';
import { useApp } from '../../state/AppContext';
import { useAuth } from '../../state/AuthContext';
import { Typography } from '../../theme/typography';
import { LanguagePreference } from '../../types';
import {
  AvatarPreset,
  normalizePresetAvatarId,
  useAvatarsCatalog,
} from '../../constants/avatars';
import { AppAvatar } from '../../components/common/AppAvatar';
import { APP_GREEN_THEME } from '../progress/progressThemes';

export const ProfileScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { width: winWidth } = useWindowDimensions();

  const {
    userProfile,
    updateUserProfile,
    todaysNutrition,
    waterTargetMl,
    routineSyncBundle,
    setActiveModal,
    triggerHaptic,
    usageSnapshot,
    openPaywall,
  } = useApp();
  const { signOut, profile: authProfile, user } = useAuth();
  const { avatars, loading: avatarsLoading, refresh: refreshAvatars } = useAvatarsCatalog();
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState<boolean>(false);

  const theme = APP_GREEN_THEME;
  const containerWidth = Math.min(480, winWidth);
  const horizontalPad = 18;
  const contentWidth = Math.max(280, containerWidth - horizontalPad * 2);
  const halfCardWidth = Math.floor((contentWidth - 12) / 2);

  const displayName = authProfile?.name || userProfile.name || 'HealthFreak Member';
  const displayEmail = authProfile?.email || user?.email || 'member@healthfreak.app';
  const currentAvatarId = userProfile.avatarUrl || authProfile?.avatarUrl || 'avatar_1';
  const normalizedCurrentId = normalizePresetAvatarId(currentAvatarId);

  const survey = userProfile.surveyAssessment;
  const dailyKcalTarget =
    survey?.calculatedPlan?.dailyCalories || todaysNutrition.caloriesTarget || 2000;
  const proteinGoalG =
    survey?.calculatedPlan?.proteinGrams || todaysNutrition.proteinTarget || 90;
  const currentWeightKg =
    survey?.currentWeightKg || routineSyncBundle?.profile?.weight_kg || null;
  const targetWeightKg = survey?.targetWeightKg || null;
  const dietPattern = String(
    routineSyncBundle?.profile?.diet_type ||
      survey?.dietaryPreference ||
      'balanced'
  ).replace(/_/g, ' ');
  const skinType = String(
    routineSyncBundle?.profile?.skin_type ||
      survey?.skinType ||
      'balanced'
  ).replace(/_/g, ' ');
  const waterGoalLiters = (Math.max(1000, waterTargetMl || 2500) / 1000).toFixed(1);

  const streakDays = userProfile.streakDays || 0;
  const languages: LanguagePreference[] = ['English', 'Hindi', 'Hinglish'];

  const handleLanguageSelect = (lang: LanguagePreference) => {
    triggerHaptic('selection');
    updateUserProfile({ language: lang });
  };

  const handleSelectAvatar = (avatar: AvatarPreset) => {
    triggerHaptic('impact');
    updateUserProfile({ avatarUrl: avatar.id });
    setIsAvatarPickerOpen(false);
  };

  const handleSignOut = async () => {
    triggerHaptic('impact');
    await signOut();
  };

  return (
    <View
      style={[
        styles.screenRoot,
        { backgroundColor: theme.screenBg, paddingTop: Math.max(insets.top, 8) },
      ]}
    >
      <StatusBar style={theme.statusBarStyle} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            width: containerWidth,
            alignSelf: 'center',
            paddingHorizontal: horizontalPad,
            paddingBottom: Math.max(insets.bottom, 16) + 106,
          },
        ]}
      >
        {/* Editorial Header Matching App Green Progress Screen */}
        <View style={styles.headerRow}>
          <View style={styles.headerTitleCol}>
            <Text style={[styles.pageTitle, { color: theme.pageTitleColor }]}>
              Profile
            </Text>
            <Text style={[styles.pageSubtitle, { color: theme.pageSubtitleColor }]} numberOfLines={1}>
              Identity, coach voice &amp; clinical profile
            </Text>
          </View>

          <View
            style={[
              styles.headerStreakPill,
              {
                backgroundColor: theme.rangeTrackBg,
                borderColor: theme.rangeTrackBorder,
              },
            ]}
          >
            <Flame size={13} color="#FF715F" fill="#FF715F" />
            <Text style={styles.headerStreakText}>
              {streakDays}d Streak
            </Text>
          </View>
        </View>

        {/* 1. Botanical Canopy Hero Identity Card (Matching HeroConsistencyCard Aesthetics) */}
        <View style={styles.cardShadow}>
          <View
            style={[
              styles.heroCardFrame,
              {
                backgroundColor: theme.heroCardBg,
                borderColor: theme.heroBorderColor,
                borderWidth: theme.heroBorderWidth,
              },
            ]}
          >
            <LinearGradient
              colors={theme.heroGradient}
              start={{ x: 1, y: 1 }}
              end={{ x: 0, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={['rgba(255, 113, 95, 0.20)', 'rgba(234, 214, 111, 0.08)', 'transparent']}
              start={{ x: 1, y: 1 }}
              end={{ x: 0.2, y: 0.1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />

            <View style={styles.heroInnerPad}>
              <View style={styles.heroTopRow}>
                <Text style={styles.heroEyebrowCaps}>MEMBER PROFILE</Text>
                <View style={styles.goalTagPill}>
                  <Text style={styles.goalTagText} numberOfLines={1}>
                    {userProfile.goalLabel || 'Wellness'}
                  </Text>
                </View>
              </View>

              <View style={styles.identityRow}>
                <Pressable
                  onPress={() => {
                    triggerHaptic('selection');
                    setIsAvatarPickerOpen(true);
                  }}
                  hitSlop={8}
                  style={styles.avatarTapBox}
                >
                  <AppAvatar
                    avatarId={currentAvatarId}
                    size={76}
                    borderWidth={2}
                    borderColor="#7AE69E"
                  />
                  <View style={styles.cameraCornerBadge}>
                    <Camera size={12} color="#111311" strokeWidth={2.5} />
                  </View>
                </Pressable>

                <View style={styles.identityTextCol}>
                  <Text style={styles.identityNameSerif} numberOfLines={1} adjustsFontSizeToFit>
                    {displayName}
                  </Text>
                  <Text style={styles.identityEmailText} numberOfLines={1}>
                    {displayEmail}
                  </Text>

                  <Pressable
                    onPress={() => {
                      triggerHaptic('selection');
                      setIsAvatarPickerOpen(true);
                    }}
                    style={({ pressed }) => [
                      styles.changePortraitPill,
                      pressed && { opacity: 0.84, transform: [{ scale: 0.97 }] },
                    ]}
                  >
                    <Text style={styles.changePortraitText}>Change Portrait</Text>
                    <ArrowUpRight size={12} color="#111311" strokeWidth={2.4} />
                  </Pressable>
                </View>
              </View>

              {/* 3-Metric Biometric Target Strip */}
              <View style={styles.heroMetricsStrip}>
                <View style={styles.heroStatCell}>
                  <Text style={styles.heroStatValue}>{dailyKcalTarget}</Text>
                  <Text style={styles.heroStatLabel}>KCAL GOAL</Text>
                </View>
                <View style={styles.heroStatDivider} />
                <View style={styles.heroStatCell}>
                  <Text style={[styles.heroStatValue, { color: '#FF715F' }]}>
                    {proteinGoalG}g
                  </Text>
                  <Text style={styles.heroStatLabel}>PROTEIN</Text>
                </View>
                <View style={styles.heroStatDivider} />
                <View style={styles.heroStatCell}>
                  <Text style={[styles.heroStatValue, { color: '#7AE69E' }]}>
                    {currentWeightKg ? `${currentWeightKg}kg` : `${waterGoalLiters}L`}
                  </Text>
                  <Text style={styles.heroStatLabel}>
                    {currentWeightKg ? 'WEIGHT' : 'WATER'}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* 1B. Plans & Subscription Banner (Immediately visible near top of Profile) */}
        <Text style={[styles.sectionTitle, { color: theme.sectionTitleColor }]}>
          Plans &amp; Usage
        </Text>

        <View style={styles.menuStackGap}>
          <View style={styles.cardShadow}>
            <Pressable
              onPress={() => openPaywall(null)}
              style={({ pressed }) => [
                styles.actionBannerCard,
                {
                  backgroundColor: '#162019',
                  borderColor: '#2F4635',
                  borderWidth: 1,
                },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
              ]}
            >
              <View style={[styles.bannerIconBox, { backgroundColor: 'rgba(122, 230, 158, 0.14)', borderColor: 'rgba(122, 230, 158, 0.35)' }]}>
                <Sparkles size={18} color="#7AE69E" strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.bannerTitleRow}>
                  <Text style={styles.bannerTitleSerif} numberOfLines={1}>
                    {usageSnapshot?.planTier && usageSnapshot.planTier !== 'free'
                      ? `${usageSnapshot.planTier.charAt(0).toUpperCase() + usageSnapshot.planTier.slice(1)} Plan`
                      : 'Membership & Plans'}
                  </Text>
                  <View style={styles.moodMicroChip}>
                    <Text style={styles.moodMicroText} numberOfLines={1}>
                      {usageSnapshot
                        ? `${usageSnapshot.calls.remainingMinutes}m calls • ${usageSnapshot.scans.remainingToday} scans`
                        : 'Manage'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.bannerSubtitle} numberOfLines={1}>
                  Upgrade tier, buy +30 min top-up, restore or manage Google Play
                </Text>
              </View>
              <View style={styles.bannerArrowPill}>
                <ArrowUpRight size={15} color="#7AE69E" strokeWidth={2.3} />
              </View>
            </Pressable>
          </View>
        </View>

        {/* 2. Coach Voice & Language Card */}
        <Text style={[styles.sectionTitle, { color: theme.sectionTitleColor }]}>
          Coach Mack Voice
        </Text>
        <View style={styles.cardShadow}>
          <LinearGradient
            colors={theme.nutritionGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.botanicalSectionCard,
              {
                borderColor: theme.nutritionBorderColor,
                borderWidth: theme.nutritionBorderWidth,
              },
            ]}
          >
            <View style={styles.cardTopMetaRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.cardSerifHeading}>{userProfile.language}</Text>
                <Text style={styles.cardMutedCopy}>
                  Preferred response tone for chat, guidance &amp; voice calls
                </Text>
              </View>
              <View style={styles.sageCircleBadge}>
                <Globe size={15} color="#7AE69E" />
              </View>
            </View>

            <View style={styles.languagePillTrack}>
              {languages.map((lang) => {
                const isSelected = userProfile.language === lang;
                return (
                  <Pressable
                    key={lang}
                    onPress={() => handleLanguageSelect(lang)}
                    style={({ pressed }) => [
                      styles.languageSegmentBtn,
                      isSelected && styles.languageSegmentBtnActive,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.languageSegmentText,
                        isSelected && styles.languageSegmentTextActive,
                      ]}
                    >
                      {lang}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </LinearGradient>
        </View>

        {/* 3. Two-Column Dietary & Body Spec Row (Matching BiomarkerPairRow Geometry) */}
        <Text style={[styles.sectionTitle, { color: theme.sectionTitleColor }]}>
          Biometrics &amp; Preferences
        </Text>
        <View style={styles.twoColRow}>
          <View style={[styles.cardShadow, { width: halfCardWidth }]}>
            <View
              style={[
                styles.halfSpecTile,
                {
                  backgroundColor: theme.hydrationBg,
                  borderColor: theme.hydrationBorderColor,
                  borderWidth: theme.hydrationBorderWidth,
                },
              ]}
            >
              <View style={styles.halfTileHeader}>
                <View style={styles.halfIconCircleSage}>
                  <Utensils size={14} color="#7AE69E" />
                </View>
                <View style={styles.halfGoalMicroPill}>
                  <Droplet size={10} color="#7DD3FC" fill="#7DD3FC" />
                  <Text style={styles.halfMicroText}>{waterGoalLiters}L</Text>
                </View>
              </View>

              <View>
                <Text style={styles.halfHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
                  {dietPattern}
                </Text>
                <Text style={styles.halfSubMuted} numberOfLines={1}>
                  Diet preference · Hydration goal
                </Text>
              </View>
            </View>
          </View>

          <View style={[styles.cardShadow, { width: halfCardWidth }]}>
            <LinearGradient
              colors={theme.caffeineGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[
                styles.halfSpecTile,
                {
                  borderColor: theme.caffeineBorderColor,
                  borderWidth: theme.caffeineBorderWidth,
                },
              ]}
            >
              <View style={styles.halfTileHeader}>
                <View style={styles.halfIconCircleAmber}>
                  <Scale size={14} color="#EAD66F" />
                </View>
                <Text style={[styles.halfMicroText, { color: '#EAD66F' }]} numberOfLines={1}>
                  {skinType} skin
                </Text>
              </View>

              <View>
                <Text style={styles.halfHeroSerif} numberOfLines={1} adjustsFontSizeToFit>
                  {targetWeightKg ? `${targetWeightKg} kg` : 'Active'}
                </Text>
                <Text style={styles.halfSubMuted} numberOfLines={1}>
                  {userProfile.healthConditions.length > 0
                    ? `${userProfile.healthConditions.length} condition${userProfile.healthConditions.length > 1 ? 's' : ''} tracked`
                    : 'Target weight & skin type'}
                </Text>
              </View>
            </LinearGradient>
          </View>
        </View>

        {/* 4. Daily Check-In */}
        <Text style={[styles.sectionTitle, { color: theme.sectionTitleColor }]}>
          Daily Check-In
        </Text>

        <View style={styles.menuStackGap}>
          <View style={styles.cardShadow}>
            <Pressable
              onPress={() => setActiveModal('checkin')}
              style={({ pressed }) => [
                styles.actionBannerCard,
                {
                  backgroundColor: '#18211C',
                  borderColor: '#2E3C33',
                  borderWidth: 1,
                },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
              ]}
            >
              <View style={[styles.bannerIconBox, { backgroundColor: 'rgba(234, 214, 111, 0.14)', borderColor: 'rgba(234, 214, 111, 0.32)' }]}>
                <Sparkles size={18} color="#EAD66F" strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.bannerTitleRow}>
                  <Text style={styles.bannerTitleSerif} numberOfLines={1}>Energy &amp; Mood Check-In</Text>
                  <View style={styles.moodMicroChip}>
                    <HeartPulse size={10} color="#7AE69E" />
                    <Text style={styles.moodMicroText} numberOfLines={1}>{userProfile.currentMood}</Text>
                  </View>
                </View>
                <Text style={styles.bannerSubtitle} numberOfLines={1}>
                  Update today&apos;s mental clarity and physical energy
                </Text>
              </View>
              <View style={styles.bannerArrowPill}>
                <ArrowUpRight size={15} color="#C9D9CA" strokeWidth={2.3} />
              </View>
            </Pressable>
          </View>
        </View>

        {/* 5. Privacy & Sign Out */}
        <View style={styles.privacyBox}>
          <View style={styles.privacyHeader}>
            <ShieldCheck size={15} color="#4E9A6F" />
            <Text style={styles.privacyTitle}>Clinical Privacy Commitment</Text>
          </View>
          <Text style={styles.privacyText}>
            Your health assessments and profile records remain private and encrypted under HealthFreak clinical guidelines.
          </Text>
        </View>

        <Pressable
          onPress={handleSignOut}
          style={({ pressed }) => [
            styles.signOutCardBtn,
            pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
          ]}
        >
          <LogOut size={16} color="#FF715F" strokeWidth={2.2} />
          <Text style={styles.signOutBtnText}>Sign Out</Text>
        </Pressable>
      </ScrollView>

      {/* Botanical Styled Avatar Selection Modal */}
      <Modal
        visible={isAvatarPickerOpen}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsAvatarPickerOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setIsAvatarPickerOpen(false)}
          />
          <View style={styles.bottomSheetContainer}>
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitleSerif}>Choose Your Portrait</Text>
                <Text style={styles.sheetSub}>Select from 6 studio wellness avatars</Text>
              </View>
              <Pressable
                style={styles.closeBtn}
                onPress={() => setIsAvatarPickerOpen(false)}
                hitSlop={10}
              >
                <X size={18} color="#C9D9CA" />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.avatarGridContainer}
              showsVerticalScrollIndicator={false}
            >
              {avatarsLoading && avatars.length === 0 ? (
                <View style={styles.avatarLoadingState}>
                  <ActivityIndicator size="small" color="#7AE69E" />
                  <Text style={styles.avatarLoadingText}>Loading portraits from database...</Text>
                </View>
              ) : avatars.length === 0 ? (
                <Pressable style={styles.avatarLoadingState} onPress={() => refreshAvatars()}>
                  <Text style={styles.avatarLoadingText}>Tap to reload portraits from database</Text>
                </Pressable>
              ) : (
                <View style={styles.avatarGrid}>
                  {avatars.slice(0, 6).map((avatar) => {
                    const isSelected =
                      currentAvatarId === avatar.imageUrl ||
                      currentAvatarId === avatar.id ||
                      (!String(currentAvatarId).startsWith('http') &&
                        normalizedCurrentId === avatar.id);
                    return (
                      <Pressable
                        key={avatar.id}
                        style={[
                          styles.avatarCard,
                          isSelected && styles.avatarCardSelected,
                        ]}
                        onPress={() => handleSelectAvatar(avatar)}
                      >
                        <View style={styles.avatarFrame}>
                          <AppAvatar
                            avatarId={avatar.imageUrl || avatar.id}
                            size={62}
                            bgColor="#151D18"
                          />
                          {isSelected ? (
                            <View style={styles.selectedCheckBadge}>
                              <Check size={11} color="#111311" strokeWidth={3} />
                            </View>
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.avatarCardName,
                            isSelected && styles.avatarCardNameSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {avatar.name}
                        </Text>
                        <View style={styles.avatarTagPill}>
                          <Text style={styles.avatarTagText}>{avatar.tag}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 10,
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  pageTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 33,
    letterSpacing: -0.3,
  },
  pageSubtitle: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
    lineHeight: 17,
    marginTop: 1,
  },
  headerStreakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  headerStreakText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#F4F2EC',
  },

  cardShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 8,
  },

  // Hero Identity Card
  heroCardFrame: {
    borderRadius: 24,
    overflow: 'hidden',
  },
  heroInnerPad: {
    padding: 16,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroEyebrowCaps: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
    color: '#C9D9CA',
  },
  goalTagPill: {
    backgroundColor: 'rgba(17, 19, 17, 0.42)',
    borderWidth: 1,
    borderColor: 'rgba(201, 217, 202, 0.3)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    maxWidth: 160,
  },
  goalTagText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#7AE69E',
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarTapBox: {
    position: 'relative',
  },
  cameraCornerBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#7AE69E',
    borderWidth: 2,
    borderColor: '#1E2F26',
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityTextCol: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  identityNameSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    lineHeight: 31,
    color: '#F4F2EC',
    letterSpacing: -0.2,
  },
  identityEmailText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#C9D9CA',
    marginTop: 2,
    marginBottom: 8,
  },
  changePortraitPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F4F2EC',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  changePortraitText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11,
    color: '#111311',
  },
  heroMetricsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(201, 217, 202, 0.16)',
    paddingTop: 12,
  },
  heroStatCell: {
    flex: 1,
    alignItems: 'center',
  },
  heroStatValue: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 24,
    lineHeight: 26,
    color: '#F4F2EC',
  },
  heroStatLabel: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 9,
    letterSpacing: 0.7,
    color: '#A3A69F',
    marginTop: 2,
  },
  heroStatDivider: {
    width: 1,
    height: 26,
    backgroundColor: 'rgba(201, 217, 202, 0.16)',
  },

  sectionTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 22,
    lineHeight: 25,
    letterSpacing: -0.2,
    marginTop: 22,
    marginBottom: 10,
    paddingHorizontal: 2,
  },

  // Language Card
  botanicalSectionCard: {
    borderRadius: 24,
    padding: 16,
    gap: 14,
  },
  cardTopMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardSerifHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 26,
    lineHeight: 29,
    color: '#F4F2EC',
  },
  cardMutedCopy: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: '#A3A69F',
    marginTop: 2,
  },
  sageCircleBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  languagePillTrack: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: 'rgba(17, 19, 17, 0.45)',
    borderRadius: 16,
    padding: 5,
    borderWidth: 1,
    borderColor: 'rgba(201, 217, 202, 0.12)',
  },
  languageSegmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  languageSegmentBtnActive: {
    backgroundColor: '#385D4B',
  },
  languageSegmentText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#A3A69F',
  },
  languageSegmentTextActive: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#F4F2EC',
  },

  // 2-Col Biometrics Grid
  twoColRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  halfSpecTile: {
    height: 132,
    borderRadius: 22,
    padding: 14,
    justifyContent: 'space-between',
  },
  halfTileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  halfIconCircleSage: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(122, 230, 158, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfIconCircleAmber: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(234, 214, 111, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfGoalMicroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  halfMicroText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11,
    color: '#7DD3FC',
    textTransform: 'capitalize',
  },
  halfHeroSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 25,
    lineHeight: 28,
    color: '#F4F2EC',
    textTransform: 'capitalize',
  },
  halfSubMuted: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#A3A69F',
    marginTop: 2,
  },

  // Vault & Tools Stack
  menuStackGap: {
    gap: 11,
  },
  actionBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 22,
    padding: 15,
  },
  bannerIconBox: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    rowGap: 4,
  },
  bannerTitleSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 20,
    lineHeight: 23,
    color: '#F4F2EC',
    flexShrink: 1,
  },
  moodMicroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#27332B',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexShrink: 0,
  },
  moodMicroText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 9.5,
    color: '#C9D9CA',
    textTransform: 'capitalize',
  },
  bannerSubtitle: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: '#A3A69F',
    marginTop: 2,
  },
  bannerArrowPill: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(201, 217, 202, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  // Privacy & Logout
  privacyBox: {
    backgroundColor: '#161C18',
    borderRadius: 18,
    padding: 14,
    marginTop: 18,
    borderWidth: 1,
    borderColor: '#253129',
  },
  privacyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  privacyTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#C9D9CA',
  },
  privacyText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    lineHeight: 16,
    color: '#848A83',
  },
  signOutCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 113, 95, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 113, 95, 0.34)',
    borderRadius: 18,
    paddingVertical: 14,
    marginTop: 12,
  },
  signOutBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#FF715F',
  },

  // Bottom Sheet Modal (Botanical Dark Theme)
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  bottomSheetContainer: {
    backgroundColor: '#141A16',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1.2,
    borderColor: '#2D3C32',
    borderBottomWidth: 0,
    paddingTop: 12,
    paddingBottom: 28,
    paddingHorizontal: 20,
    maxHeight: '80%',
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#385D4B',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  sheetTitleSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 24,
    color: '#F4F2EC',
  },
  sheetSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#A3A69F',
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#1E2721',
    borderWidth: 1,
    borderColor: '#2E3D33',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarGridContainer: {
    paddingBottom: 20,
  },
  avatarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  avatarCard: {
    width: '31%',
    alignItems: 'center',
    backgroundColor: '#1B231E',
    borderRadius: 18,
    padding: 10,
    borderWidth: 1.2,
    borderColor: '#2B382F',
    marginBottom: 2,
  },
  avatarCardSelected: {
    borderColor: '#7AE69E',
    backgroundColor: '#223128',
    shadowColor: '#7AE69E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5,
  },
  avatarFrame: {
    width: 62,
    height: 62,
    borderRadius: 31,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedCheckBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#7AE69E',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#141A16',
  },
  avatarCardName: {
    color: '#F4F2EC',
    fontSize: 10.5,
    fontFamily: Typography.fontFamilies.sansBold,
    textAlign: 'center',
    marginBottom: 4,
  },
  avatarCardNameSelected: {
    color: '#7AE69E',
  },
  avatarTagPill: {
    backgroundColor: '#26342B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#34473A',
  },
  avatarTagText: {
    color: '#C9D9CA',
    fontSize: 8.5,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  avatarLoadingState: {
    paddingVertical: 36,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  avatarLoadingText: {
    color: '#A3A69F',
    fontSize: 12,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
});

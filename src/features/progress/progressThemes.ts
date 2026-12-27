export interface ProgressThemePalette {
  id: 'botanical_green';
  statusBarStyle: 'light';
  screenBg: string;
  isLightScreen: false;

  // Header & section styling
  pageTitleColor: string;
  pageSubtitleColor: string;
  sectionTitleColor: string;
  sectionActionColor: string;
  rangeTrackBg: string;
  rangeTrackBorder: string;
  rangeActiveBg: string;
  rangeActiveText: string;
  rangeInactiveText: string;

  // Card elevations & shadows
  cardShadowOpacity: number;
  cardShadowRadius: number;

  // Hero Consistency Card
  heroCardBg: string;
  heroBorderColor: string;
  heroBorderWidth: number;
  heroGradient: [string, string, string];
  heroHeadlineColor: string;
  heroBodyColor: string;
  heroBadgeBg: string;
  heroBadgeBorder: string;
  heroBadgeNumColor: string;
  heroBadgeLblColor: string;
  heroDotIdleBg: string;
  heroDotIdleBorder: string;
  heroDotFilledBg: string;
  heroDotStrongBg: string;
  heroDotRingColor: string;
  heroCtaBg: string;
  heroCtaText: string;
  heroFooterRuleColor: string;

  // Activity Card
  activityCardBg: string;
  activityBorderColor: string;
  activityBorderWidth: number;
  activityStroke: string;
  activityPillBg: string;
  activityPillBorder: string;
  activityPillText: string;
  activityTextPrimary: string;
  activityTextMuted: string;
  activityChipBg: string;
  activityChipActiveBg: string;
  activityChipText: string;
  activityChipActiveText: string;
  activityCtaBg: string;
  activityCtaText: string;
  activityRuleColor: string;

  // Nutrition Card
  nutritionGradient: [string, string, string];
  nutritionBorderColor: string;
  nutritionBorderWidth: number;
  nutritionTextPrimary: string;
  nutritionTextMuted: string;
  nutritionTileBg: string;
  nutritionTileBorder: string;
  nutritionProteinColor: string;
  nutritionCarbsColor: string;
  nutritionFiberColor: string;
  nutritionBadgeBg: string;
  nutritionBadgeBorder: string;
  nutritionBadgeText: string;
  nutritionSecondaryCtaBg: string;
  nutritionSecondaryCtaBorder: string;
  nutritionSecondaryCtaText: string;
  nutritionPrimaryCtaBg: string;
  nutritionPrimaryCtaText: string;

  // Sleep Card
  sleepGradient: [string, string, string];
  sleepBorderColor: string;
  sleepBorderWidth: number;
  sleepTextPrimary: string;
  sleepTextMuted: string;
  sleepBarTrackBg: string;
  sleepBarFillColor: string;
  sleepBadgeBg: string;
  sleepBadgeBorder: string;
  sleepBadgeText: string;
  sleepToggleBg: string;
  sleepToggleBorder: string;
  sleepToggleText: string;
  sleepCtaBg: string;
  sleepCtaText: string;

  // Weight Card
  weightCardBg: string;
  weightBorderColor: string;
  weightBorderWidth: number;
  weightTextPrimary: string;
  weightTextMuted: string;
  weightGridLineColor: string;
  weightGoodColor: string;
  weightWarnColor: string;
  weightNeutralColor: string;
  weightStepperBg: string;
  weightStepBtnBg: string;
  weightCtaBg: string;
  weightCtaText: string;

  // Biomarker 2-Col Pair
  hydrationBg: string;
  hydrationBorderColor: string;
  hydrationBorderWidth: number;
  hydrationWaveBack: string;
  hydrationWaveFront: string;
  hydrationIconColor: string;
  hydrationIconCircleBg: string;
  hydrationTextPrimary: string;
  hydrationTextMuted: string;
  hydrationCtaBg: string;
  hydrationCtaText: string;

  caffeineGradient: [string, string];
  caffeineBorderColor: string;
  caffeineBorderWidth: number;
  caffeineIconColor: string;
  caffeineIconCircleBg: string;
  caffeineTextPrimary: string;
  caffeineTextMuted: string;
  caffeineBadgeText: string;
  caffeineCtaBg: string;
  caffeineCtaBorder: string;
  caffeineCtaText: string;

  // Labs Vault Card
  labsCardBg: string;
  labsBorderColor: string;
  labsBorderWidth: number;
  labsIconBg: string;
  labsIconBorder: string;
  labsIconColor: string;
  labsTitleColor: string;
  labsSubColor: string;
  labsChipBg: string;
  labsChipText: string;
  labsChevronColor: string;
}

export const APP_GREEN_THEME: ProgressThemePalette = {
  id: 'botanical_green',
  statusBarStyle: 'light',
  screenBg: '#111311',
  isLightScreen: false,
  pageTitleColor: '#F4F2EC',
  pageSubtitleColor: '#A3A69F',
  sectionTitleColor: '#F4F2EC',
  sectionActionColor: '#7AE69E',
  rangeTrackBg: '#1D241F',
  rangeTrackBorder: '#2D3830',
  rangeActiveBg: '#385D4B',
  rangeActiveText: '#F4F2EC',
  rangeInactiveText: '#A3A69F',
  cardShadowOpacity: 0.28,
  cardShadowRadius: 16,

  heroCardBg: '#294436',
  heroBorderColor: '#4B7761',
  heroBorderWidth: 1.2,
  heroGradient: ['#1E2F26', '#294436', '#355544'],
  heroHeadlineColor: '#F4F2EC',
  heroBodyColor: '#C9D9CA',
  heroBadgeBg: 'rgba(17, 19, 17, 0.42)',
  heroBadgeBorder: 'rgba(201, 217, 202, 0.32)',
  heroBadgeNumColor: '#7AE69E',
  heroBadgeLblColor: '#C9D9CA',
  heroDotIdleBg: 'rgba(17, 19, 17, 0.36)',
  heroDotIdleBorder: 'rgba(201, 217, 202, 0.22)',
  heroDotFilledBg: '#4E9A6F',
  heroDotStrongBg: '#7AE69E',
  heroDotRingColor: '#F4F2EC',
  heroCtaBg: '#F4F2EC',
  heroCtaText: '#111311',
  heroFooterRuleColor: 'rgba(201, 217, 202, 0.16)',

  activityCardBg: '#1A221D',
  activityBorderColor: '#2E3B33',
  activityBorderWidth: 1,
  activityStroke: '#7AE69E',
  activityPillBg: 'rgba(78, 154, 111, 0.2)',
  activityPillBorder: 'rgba(122, 230, 158, 0.38)',
  activityPillText: '#C9D9CA',
  activityTextPrimary: '#F4F2EC',
  activityTextMuted: '#A3A69F',
  activityChipBg: 'rgba(255, 255, 255, 0.06)',
  activityChipActiveBg: '#7AE69E',
  activityChipText: '#A3A69F',
  activityChipActiveText: '#111311',
  activityCtaBg: '#C9D9CA',
  activityCtaText: '#111311',
  activityRuleColor: '#2A362E',

  nutritionGradient: ['#19211C', '#1E2A23', '#233229'],
  nutritionBorderColor: '#2E3C33',
  nutritionBorderWidth: 1,
  nutritionTextPrimary: '#F4F2EC',
  nutritionTextMuted: '#A3A69F',
  nutritionTileBg: 'rgba(17, 19, 17, 0.42)',
  nutritionTileBorder: 'rgba(201, 217, 202, 0.1)',
  nutritionProteinColor: '#FF715F',
  nutritionCarbsColor: '#EAD66F',
  nutritionFiberColor: '#7AE69E',
  nutritionBadgeBg: 'rgba(78, 154, 111, 0.18)',
  nutritionBadgeBorder: 'rgba(122, 230, 158, 0.32)',
  nutritionBadgeText: '#C9D9CA',
  nutritionSecondaryCtaBg: 'rgba(201, 217, 202, 0.1)',
  nutritionSecondaryCtaBorder: 'rgba(201, 217, 202, 0.24)',
  nutritionSecondaryCtaText: '#F4F2EC',
  nutritionPrimaryCtaBg: '#4E9A6F',
  nutritionPrimaryCtaText: '#FFFFFF',

  sleepGradient: ['#131C18', '#1A2721', '#21342B'],
  sleepBorderColor: '#2D3E34',
  sleepBorderWidth: 1,
  sleepTextPrimary: '#F4F2EC',
  sleepTextMuted: '#A3A69F',
  sleepBarTrackBg: 'rgba(255, 255, 255, 0.08)',
  sleepBarFillColor: '#7AE69E',
  sleepBadgeBg: 'rgba(78, 154, 111, 0.2)',
  sleepBadgeBorder: 'rgba(122, 230, 158, 0.32)',
  sleepBadgeText: '#C9D9CA',
  sleepToggleBg: 'rgba(255, 255, 255, 0.09)',
  sleepToggleBorder: 'rgba(201, 217, 202, 0.24)',
  sleepToggleText: '#F4F2EC',
  sleepCtaBg: '#C9D9CA',
  sleepCtaText: '#111311',

  weightCardBg: '#19211C',
  weightBorderColor: '#2C3931',
  weightBorderWidth: 1,
  weightTextPrimary: '#F4F2EC',
  weightTextMuted: '#A3A69F',
  weightGridLineColor: 'rgba(201, 217, 202, 0.14)',
  weightGoodColor: '#7AE69E',
  weightWarnColor: '#FF715F',
  weightNeutralColor: '#EAD66F',
  weightStepperBg: 'rgba(17, 19, 17, 0.45)',
  weightStepBtnBg: 'rgba(201, 217, 202, 0.16)',
  weightCtaBg: '#F4F2EC',
  weightCtaText: '#111311',

  hydrationBg: '#15201D',
  hydrationBorderColor: '#273C38',
  hydrationBorderWidth: 1,
  hydrationWaveBack: '#296E85',
  hydrationWaveFront: '#4FA3E2',
  hydrationIconColor: '#7DD3FC',
  hydrationIconCircleBg: 'rgba(79, 163, 226, 0.2)',
  hydrationTextPrimary: '#F4F2EC',
  hydrationTextMuted: '#A3B8B2',
  hydrationCtaBg: '#C9D9CA',
  hydrationCtaText: '#111311',

  caffeineGradient: ['#1C221D', '#242D26'],
  caffeineBorderColor: '#2F3B32',
  caffeineBorderWidth: 1,
  caffeineIconColor: '#EAD66F',
  caffeineIconCircleBg: 'rgba(234, 214, 111, 0.15)',
  caffeineTextPrimary: '#F4F2EC',
  caffeineTextMuted: '#A3A69F',
  caffeineBadgeText: '#EAD66F',
  caffeineCtaBg: 'rgba(201, 217, 202, 0.12)',
  caffeineCtaBorder: 'rgba(201, 217, 202, 0.24)',
  caffeineCtaText: '#F4F2EC',

  labsCardBg: '#1D2520',
  labsBorderColor: '#324137',
  labsBorderWidth: 1,
  labsIconBg: '#27332B',
  labsIconBorder: '#3B4D41',
  labsIconColor: '#FF715F',
  labsTitleColor: '#F4F2EC',
  labsSubColor: '#A3A69F',
  labsChipBg: '#2A382F',
  labsChipText: '#C9D9CA',
  labsChevronColor: '#C9D9CA',
};


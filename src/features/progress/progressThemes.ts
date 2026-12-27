export type ProgressUiStyleId =
  | 'editorial'
  | 'botanical_green'
  | 'swiss_print'
  | 'nocturne_glass';

export interface ProgressStyleOption {
  id: ProgressUiStyleId;
  shortLabel: string;
  badge: string;
}

export const PROGRESS_UI_STYLES: ProgressStyleOption[] = [
  { id: 'editorial', shortLabel: '1 · Stone', badge: 'Current' },
  { id: 'botanical_green', shortLabel: '2 · App Green', badge: 'Green Theme' },
  { id: 'swiss_print', shortLabel: '3 · Swiss Ink', badge: 'Minimal Light' },
  { id: 'nocturne_glass', shortLabel: '4 · Glass Dark', badge: 'Obsidian' },
];

export interface ProgressThemePalette {
  id: ProgressUiStyleId;
  statusBarStyle: 'dark' | 'light';
  screenBg: string;
  isLightScreen: boolean;

  // Header & switcher bar
  pageTitleColor: string;
  pageSubtitleColor: string;
  sectionTitleColor: string;
  sectionActionColor: string;
  rangeTrackBg: string;
  rangeTrackBorder: string;
  rangeActiveBg: string;
  rangeActiveText: string;
  rangeInactiveText: string;
  debugBarBg: string;
  debugBarBorder: string;

  // Card elevations & shadows
  cardShadowOpacity: number;
  cardShadowRadius: number;

  // Hero Consistency Card
  heroCardBg: string;
  heroBorderColor: string;
  heroBorderWidth: number;
  heroUseRibbon: boolean;
  heroRibbonBg: string;
  heroRibbonText: string;
  heroGradient?: [string, string, string];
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
  activityUsePhotoBg: boolean;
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
  sleepShowMoonWatermark: boolean;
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

const PALETTES: Record<ProgressUiStyleId, ProgressThemePalette> = {
  // 1. Current Warm Stone + Routine-Inspired Contrast Cards
  editorial: {
    id: 'editorial',
    statusBarStyle: 'dark',
    screenBg: '#F6F6F4',
    isLightScreen: true,
    pageTitleColor: '#111111',
    pageSubtitleColor: '#71717A',
    sectionTitleColor: '#111111',
    sectionActionColor: '#EA580C',
    rangeTrackBg: '#E8E8E4',
    rangeTrackBorder: 'transparent',
    rangeActiveBg: '#111111',
    rangeActiveText: '#FFFFFF',
    rangeInactiveText: '#52525B',
    debugBarBg: '#ECECE8',
    debugBarBorder: '#DFDFDA',
    cardShadowOpacity: 0.1,
    cardShadowRadius: 18,

    heroCardBg: '#FFFFFF',
    heroBorderColor: '#FF5E1A',
    heroBorderWidth: 4.5,
    heroUseRibbon: true,
    heroRibbonBg: '#FF5E1A',
    heroRibbonText: '#111111',
    heroHeadlineColor: '#111111',
    heroBodyColor: '#52525B',
    heroBadgeBg: '#FFF5F0',
    heroBadgeBorder: 'rgba(255, 94, 26, 0.28)',
    heroBadgeNumColor: '#111111',
    heroBadgeLblColor: '#EA580C',
    heroDotIdleBg: '#F4F4F5',
    heroDotIdleBorder: '#E4E4E7',
    heroDotFilledBg: '#FDBA74',
    heroDotStrongBg: '#FF5E1A',
    heroDotRingColor: '#111111',
    heroCtaBg: '#111111',
    heroCtaText: '#FFFFFF',
    heroFooterRuleColor: '#F4F4F5',

    activityUsePhotoBg: true,
    activityCardBg: '#0A0D10',
    activityBorderColor: 'transparent',
    activityBorderWidth: 0,
    activityStroke: '#FF7B3D',
    activityPillBg: 'rgba(255, 123, 61, 0.16)',
    activityPillBorder: 'rgba(255, 123, 61, 0.36)',
    activityPillText: '#FDBA74',
    activityTextPrimary: '#FFFFFF',
    activityTextMuted: 'rgba(255, 255, 255, 0.72)',
    activityChipBg: 'rgba(255, 255, 255, 0.08)',
    activityChipActiveBg: '#FF7B3D',
    activityChipText: 'rgba(255, 255, 255, 0.68)',
    activityChipActiveText: '#111111',
    activityCtaBg: '#FFFFFF',
    activityCtaText: '#050608',
    activityRuleColor: 'rgba(255, 255, 255, 0.1)',

    nutritionGradient: ['#09140E', '#10241A', '#162F22'],
    nutritionBorderColor: 'transparent',
    nutritionBorderWidth: 0,
    nutritionTextPrimary: '#FFFFFF',
    nutritionTextMuted: 'rgba(255, 255, 255, 0.72)',
    nutritionTileBg: 'rgba(255, 255, 255, 0.08)',
    nutritionTileBorder: 'transparent',
    nutritionProteinColor: '#FF7B3D',
    nutritionCarbsColor: '#FACC15',
    nutritionFiberColor: '#86EFAC',
    nutritionBadgeBg: 'rgba(74, 222, 128, 0.15)',
    nutritionBadgeBorder: 'rgba(74, 222, 128, 0.34)',
    nutritionBadgeText: '#86EFAC',
    nutritionSecondaryCtaBg: 'rgba(255, 255, 255, 0.14)',
    nutritionSecondaryCtaBorder: 'rgba(255, 255, 255, 0.22)',
    nutritionSecondaryCtaText: '#FFFFFF',
    nutritionPrimaryCtaBg: '#FFFFFF',
    nutritionPrimaryCtaText: '#050608',

    sleepGradient: ['#070B16', '#0E172A', '#131D33'],
    sleepBorderColor: 'transparent',
    sleepBorderWidth: 0,
    sleepShowMoonWatermark: true,
    sleepTextPrimary: '#FFFFFF',
    sleepTextMuted: 'rgba(255, 255, 255, 0.72)',
    sleepBarTrackBg: 'rgba(255, 255, 255, 0.1)',
    sleepBarFillColor: '#6EE7B7',
    sleepBadgeBg: 'rgba(74, 222, 128, 0.15)',
    sleepBadgeBorder: 'rgba(74, 222, 128, 0.34)',
    sleepBadgeText: '#86EFAC',
    sleepToggleBg: 'rgba(255, 255, 255, 0.14)',
    sleepToggleBorder: 'rgba(255, 255, 255, 0.22)',
    sleepToggleText: '#FFFFFF',
    sleepCtaBg: '#FFFFFF',
    sleepCtaText: '#050608',

    weightCardBg: '#0B0F17',
    weightBorderColor: 'transparent',
    weightBorderWidth: 0,
    weightTextPrimary: '#FFFFFF',
    weightTextMuted: 'rgba(255, 255, 255, 0.72)',
    weightGridLineColor: 'rgba(255,255,255,0.12)',
    weightGoodColor: '#4ADE80',
    weightWarnColor: '#FB7185',
    weightNeutralColor: '#EAB308',
    weightStepperBg: 'rgba(255, 255, 255, 0.1)',
    weightStepBtnBg: 'rgba(255, 255, 255, 0.16)',
    weightCtaBg: '#FFFFFF',
    weightCtaText: '#050608',

    hydrationBg: '#050608',
    hydrationBorderColor: 'transparent',
    hydrationBorderWidth: 0,
    hydrationWaveBack: '#0284C7',
    hydrationWaveFront: '#0EA5E9',
    hydrationIconColor: '#7DD3FC',
    hydrationIconCircleBg: 'rgba(125, 211, 252, 0.18)',
    hydrationTextPrimary: '#FFFFFF',
    hydrationTextMuted: 'rgba(255, 255, 255, 0.68)',
    hydrationCtaBg: '#FFFFFF',
    hydrationCtaText: '#050608',

    caffeineGradient: ['#171310', '#211B16'],
    caffeineBorderColor: 'transparent',
    caffeineBorderWidth: 0,
    caffeineIconColor: '#FDE68A',
    caffeineIconCircleBg: 'rgba(253, 230, 138, 0.16)',
    caffeineTextPrimary: '#FFFFFF',
    caffeineTextMuted: 'rgba(255, 255, 255, 0.68)',
    caffeineBadgeText: '#FDE68A',
    caffeineCtaBg: 'rgba(255, 255, 255, 0.14)',
    caffeineCtaBorder: 'rgba(255, 255, 255, 0.2)',
    caffeineCtaText: '#FFFFFF',

    labsCardBg: '#FAF7F2',
    labsBorderColor: '#E6DEC8',
    labsBorderWidth: 1.5,
    labsIconBg: '#FFFFFF',
    labsIconBorder: '#E6DEC8',
    labsIconColor: '#FF5E1A',
    labsTitleColor: '#111111',
    labsSubColor: '#52525B',
    labsChipBg: '#EDE6D8',
    labsChipText: '#3F3F46',
    labsChevronColor: '#111111',
  },

  // 2. HealthFreak App Green Theme (Forest Canopy, Sage Mist, Warm Coral & Soft Gold)
  botanical_green: {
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
    debugBarBg: '#19201B',
    debugBarBorder: '#2A352D',
    cardShadowOpacity: 0.28,
    cardShadowRadius: 16,

    heroCardBg: '#294436',
    heroBorderColor: '#4B7761',
    heroBorderWidth: 1.2,
    heroUseRibbon: false,
    heroRibbonBg: '#385D4B',
    heroRibbonText: '#F4F2EC',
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

    activityUsePhotoBg: false,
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
    sleepShowMoonWatermark: true,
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
  },

  // 3. Swiss Editorial Paper & Ink (Crisp Bright Light Grid, High-Contrast Black & Orange Ink)
  swiss_print: {
    id: 'swiss_print',
    statusBarStyle: 'dark',
    screenBg: '#FFFFFF',
    isLightScreen: true,
    pageTitleColor: '#09090B',
    pageSubtitleColor: '#71717A',
    sectionTitleColor: '#09090B',
    sectionActionColor: '#FF5E1A',
    rangeTrackBg: '#F4F4F5',
    rangeTrackBorder: '#E4E4E7',
    rangeActiveBg: '#09090B',
    rangeActiveText: '#FFFFFF',
    rangeInactiveText: '#52525B',
    debugBarBg: '#FAFAFA',
    debugBarBorder: '#E4E4E7',
    cardShadowOpacity: 0.04,
    cardShadowRadius: 8,

    heroCardBg: '#FFFFFF',
    heroBorderColor: '#18181B',
    heroBorderWidth: 1.5,
    heroUseRibbon: true,
    heroRibbonBg: '#18181B',
    heroRibbonText: '#FFFFFF',
    heroHeadlineColor: '#09090B',
    heroBodyColor: '#52525B',
    heroBadgeBg: '#FFF5F0',
    heroBadgeBorder: '#FF5E1A',
    heroBadgeNumColor: '#FF5E1A',
    heroBadgeLblColor: '#09090B',
    heroDotIdleBg: '#F4F4F5',
    heroDotIdleBorder: '#D4D4D8',
    heroDotFilledBg: '#FB923C',
    heroDotStrongBg: '#FF5E1A',
    heroDotRingColor: '#09090B',
    heroCtaBg: '#09090B',
    heroCtaText: '#FFFFFF',
    heroFooterRuleColor: '#E4E4E7',

    activityUsePhotoBg: false,
    activityCardBg: '#FAFAF8',
    activityBorderColor: '#D4D4D8',
    activityBorderWidth: 1.2,
    activityStroke: '#FF5E1A',
    activityPillBg: '#FFFFFF',
    activityPillBorder: '#D4D4D8',
    activityPillText: '#18181B',
    activityTextPrimary: '#09090B',
    activityTextMuted: '#52525B',
    activityChipBg: '#ECECE8',
    activityChipActiveBg: '#09090B',
    activityChipText: '#52525B',
    activityChipActiveText: '#FFFFFF',
    activityCtaBg: '#09090B',
    activityCtaText: '#FFFFFF',
    activityRuleColor: '#E4E4E7',

    nutritionGradient: ['#F4FAF6', '#F8FCFA', '#FFFFFF'],
    nutritionBorderColor: '#BBF7D0',
    nutritionBorderWidth: 1.2,
    nutritionTextPrimary: '#09090B',
    nutritionTextMuted: '#3F3F46',
    nutritionTileBg: '#FFFFFF',
    nutritionTileBorder: '#E4E4E7',
    nutritionProteinColor: '#EA580C',
    nutritionCarbsColor: '#CA8A04',
    nutritionFiberColor: '#15803D',
    nutritionBadgeBg: '#DCFCE7',
    nutritionBadgeBorder: '#86EFAC',
    nutritionBadgeText: '#166534',
    nutritionSecondaryCtaBg: '#FFFFFF',
    nutritionSecondaryCtaBorder: '#D4D4D8',
    nutritionSecondaryCtaText: '#09090B',
    nutritionPrimaryCtaBg: '#09090B',
    nutritionPrimaryCtaText: '#FFFFFF',

    sleepGradient: ['#F5F7FC', '#F8FAFF', '#FFFFFF'],
    sleepBorderColor: '#CBD5E1',
    sleepBorderWidth: 1.2,
    sleepShowMoonWatermark: false,
    sleepTextPrimary: '#09090B',
    sleepTextMuted: '#475569',
    sleepBarTrackBg: '#E2E8F0',
    sleepBarFillColor: '#0F172A',
    sleepBadgeBg: '#E2E8F0',
    sleepBadgeBorder: '#CBD5E1',
    sleepBadgeText: '#0F172A',
    sleepToggleBg: '#FFFFFF',
    sleepToggleBorder: '#CBD5E1',
    sleepToggleText: '#09090B',
    sleepCtaBg: '#09090B',
    sleepCtaText: '#FFFFFF',

    weightCardBg: '#FAFAF8',
    weightBorderColor: '#D4D4D8',
    weightBorderWidth: 1.2,
    weightTextPrimary: '#09090B',
    weightTextMuted: '#52525B',
    weightGridLineColor: '#D4D4D8',
    weightGoodColor: '#16A34A',
    weightWarnColor: '#E11D48',
    weightNeutralColor: '#CA8A04',
    weightStepperBg: '#FFFFFF',
    weightStepBtnBg: '#F4F4F5',
    weightCtaBg: '#09090B',
    weightCtaText: '#FFFFFF',

    hydrationBg: '#F0F9FF',
    hydrationBorderColor: '#BAE6FD',
    hydrationBorderWidth: 1.2,
    hydrationWaveBack: '#7DD3FC',
    hydrationWaveFront: '#38BDF8',
    hydrationIconColor: '#0284C7',
    hydrationIconCircleBg: '#FFFFFF',
    hydrationTextPrimary: '#0C4A6E',
    hydrationTextMuted: '#0369A1',
    hydrationCtaBg: '#0C4A6E',
    hydrationCtaText: '#FFFFFF',

    caffeineGradient: ['#FFFBEB', '#FEF3C7'],
    caffeineBorderColor: '#FDE68A',
    caffeineBorderWidth: 1.2,
    caffeineIconColor: '#B45309',
    caffeineIconCircleBg: '#FFFFFF',
    caffeineTextPrimary: '#451A03',
    caffeineTextMuted: '#78350F',
    caffeineBadgeText: '#B45309',
    caffeineCtaBg: '#FFFFFF',
    caffeineCtaBorder: '#FCD34D',
    caffeineCtaText: '#451A03',

    labsCardBg: '#FFFFFF',
    labsBorderColor: '#18181B',
    labsBorderWidth: 1.5,
    labsIconBg: '#FFF5F0',
    labsIconBorder: '#FDBA74',
    labsIconColor: '#FF5E1A',
    labsTitleColor: '#09090B',
    labsSubColor: '#52525B',
    labsChipBg: '#F4F4F5',
    labsChipText: '#18181B',
    labsChevronColor: '#09090B',
  },

  // 4. Obsidian Nocturne Glass (AMOLED Smoked Glass & Neon Telemetry)
  nocturne_glass: {
    id: 'nocturne_glass',
    statusBarStyle: 'light',
    screenBg: '#050608',
    isLightScreen: false,
    pageTitleColor: '#FFFFFF',
    pageSubtitleColor: '#A1A1AA',
    sectionTitleColor: '#FFFFFF',
    sectionActionColor: '#FF7B3D',
    rangeTrackBg: '#12151C',
    rangeTrackBorder: 'rgba(255,255,255,0.1)',
    rangeActiveBg: '#FFFFFF',
    rangeActiveText: '#050608',
    rangeInactiveText: '#A1A1AA',
    debugBarBg: '#0E1117',
    debugBarBorder: 'rgba(255,255,255,0.12)',
    cardShadowOpacity: 0.4,
    cardShadowRadius: 20,

    heroCardBg: '#0D1017',
    heroBorderColor: 'rgba(255, 94, 26, 0.55)',
    heroBorderWidth: 1.4,
    heroUseRibbon: false,
    heroRibbonBg: '#FF5E1A',
    heroRibbonText: '#FFFFFF',
    heroGradient: ['#12151E', '#0D1017', '#181214'],
    heroHeadlineColor: '#FFFFFF',
    heroBodyColor: '#A1A1AA',
    heroBadgeBg: 'rgba(255, 94, 26, 0.14)',
    heroBadgeBorder: 'rgba(255, 94, 26, 0.42)',
    heroBadgeNumColor: '#FF7B3D',
    heroBadgeLblColor: '#FDBA74',
    heroDotIdleBg: 'rgba(255, 255, 255, 0.08)',
    heroDotIdleBorder: 'rgba(255, 255, 255, 0.14)',
    heroDotFilledBg: '#FB923C',
    heroDotStrongBg: '#FF5E1A',
    heroDotRingColor: '#FFFFFF',
    heroCtaBg: '#FF5E1A',
    heroCtaText: '#FFFFFF',
    heroFooterRuleColor: 'rgba(255,255,255,0.1)',

    activityUsePhotoBg: true,
    activityCardBg: '#0C0F16',
    activityBorderColor: 'rgba(255, 255, 255, 0.12)',
    activityBorderWidth: 1,
    activityStroke: '#38BDF8',
    activityPillBg: 'rgba(56, 189, 248, 0.15)',
    activityPillBorder: 'rgba(56, 189, 248, 0.38)',
    activityPillText: '#7DD3FC',
    activityTextPrimary: '#FFFFFF',
    activityTextMuted: '#A1A1AA',
    activityChipBg: 'rgba(255, 255, 255, 0.07)',
    activityChipActiveBg: '#38BDF8',
    activityChipText: '#A1A1AA',
    activityChipActiveText: '#050608',
    activityCtaBg: '#FFFFFF',
    activityCtaText: '#050608',
    activityRuleColor: 'rgba(255,255,255,0.1)',

    nutritionGradient: ['#0B1114', '#0E151B', '#111A21'],
    nutritionBorderColor: 'rgba(52, 211, 153, 0.24)',
    nutritionBorderWidth: 1,
    nutritionTextPrimary: '#FFFFFF',
    nutritionTextMuted: '#A1A1AA',
    nutritionTileBg: 'rgba(255, 255, 255, 0.05)',
    nutritionTileBorder: 'rgba(255, 255, 255, 0.09)',
    nutritionProteinColor: '#FF7B3D',
    nutritionCarbsColor: '#FACC15',
    nutritionFiberColor: '#34D399',
    nutritionBadgeBg: 'rgba(52, 211, 153, 0.14)',
    nutritionBadgeBorder: 'rgba(52, 211, 153, 0.34)',
    nutritionBadgeText: '#6EE7B7',
    nutritionSecondaryCtaBg: 'rgba(255,255,255,0.08)',
    nutritionSecondaryCtaBorder: 'rgba(255,255,255,0.16)',
    nutritionSecondaryCtaText: '#FFFFFF',
    nutritionPrimaryCtaBg: '#34D399',
    nutritionPrimaryCtaText: '#052E16',

    sleepGradient: ['#0A0D16', '#0F1524', '#131A2D'],
    sleepBorderColor: 'rgba(167, 139, 250, 0.28)',
    sleepBorderWidth: 1,
    sleepShowMoonWatermark: true,
    sleepTextPrimary: '#FFFFFF',
    sleepTextMuted: '#A1A1AA',
    sleepBarTrackBg: 'rgba(255,255,255,0.08)',
    sleepBarFillColor: '#A78BFA',
    sleepBadgeBg: 'rgba(167, 139, 250, 0.16)',
    sleepBadgeBorder: 'rgba(167, 139, 250, 0.36)',
    sleepBadgeText: '#DDD6FE',
    sleepToggleBg: 'rgba(255,255,255,0.08)',
    sleepToggleBorder: 'rgba(255,255,255,0.18)',
    sleepToggleText: '#FFFFFF',
    sleepCtaBg: '#FFFFFF',
    sleepCtaText: '#050608',

    weightCardBg: '#0D1017',
    weightBorderColor: 'rgba(255, 255, 255, 0.12)',
    weightBorderWidth: 1,
    weightTextPrimary: '#FFFFFF',
    weightTextMuted: '#A1A1AA',
    weightGridLineColor: 'rgba(255,255,255,0.12)',
    weightGoodColor: '#A3E635',
    weightWarnColor: '#FB7185',
    weightNeutralColor: '#FBBF24',
    weightStepperBg: 'rgba(255,255,255,0.07)',
    weightStepBtnBg: 'rgba(255,255,255,0.14)',
    weightCtaBg: '#FFFFFF',
    weightCtaText: '#050608',

    hydrationBg: '#070C14',
    hydrationBorderColor: 'rgba(56, 189, 248, 0.3)',
    hydrationBorderWidth: 1,
    hydrationWaveBack: '#0369A1',
    hydrationWaveFront: '#38BDF8',
    hydrationIconColor: '#7DD3FC',
    hydrationIconCircleBg: 'rgba(56, 189, 248, 0.16)',
    hydrationTextPrimary: '#FFFFFF',
    hydrationTextMuted: '#94A3B8',
    hydrationCtaBg: '#38BDF8',
    hydrationCtaText: '#050608',

    caffeineGradient: ['#11121A', '#181A24'],
    caffeineBorderColor: 'rgba(251, 191, 36, 0.25)',
    caffeineBorderWidth: 1,
    caffeineIconColor: '#FBBF24',
    caffeineIconCircleBg: 'rgba(251, 191, 36, 0.16)',
    caffeineTextPrimary: '#FFFFFF',
    caffeineTextMuted: '#A1A1AA',
    caffeineBadgeText: '#FBBF24',
    caffeineCtaBg: 'rgba(255,255,255,0.08)',
    caffeineCtaBorder: 'rgba(255,255,255,0.16)',
    caffeineCtaText: '#FFFFFF',

    labsCardBg: '#0E1118',
    labsBorderColor: 'rgba(255,255,255,0.14)',
    labsBorderWidth: 1,
    labsIconBg: 'rgba(255, 94, 26, 0.14)',
    labsIconBorder: 'rgba(255, 94, 26, 0.35)',
    labsIconColor: '#FF7B3D',
    labsTitleColor: '#FFFFFF',
    labsSubColor: '#A1A1AA',
    labsChipBg: 'rgba(255,255,255,0.08)',
    labsChipText: '#E4E4E7',
    labsChevronColor: '#FFFFFF',
  },
};

export function getProgressThemePalette(id: ProgressUiStyleId): ProgressThemePalette {
  return PALETTES[id] || PALETTES.editorial;
}

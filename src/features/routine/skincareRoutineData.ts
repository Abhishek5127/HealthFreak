import type { ImageSource } from 'expo-image';
import { SkinType, UserProfile } from '../../types';

const CLEANSER_IMG = require('../../../assets/images/skincare/skincare_cleanser.jpg');
const SERUM_IMG = require('../../../assets/images/skincare/skincare_serum.jpg');
const CREAM_IMG = require('../../../assets/images/skincare/skincare_cream.jpg');
const SPF_IMG = require('../../../assets/images/skincare/skincare_spf.jpg');

export type SkincarePhase = 'AM' | 'PM';

export interface SkincareStepItem {
  id: string;
  phase: SkincarePhase;
  stepNumber: string;
  shortTitle: string;
  fullTitle: string;
  activeIngredient: string;
  waitSeconds: string;
  howToApply: string;
  whyForYou: string;
  image: ImageSource | number;
}

const SKIN_TYPE_DISPLAY: Record<SkinType, string> = {
  oily: 'Oily Skin',
  dry: 'Dry Skin',
  combination: 'Combination',
  sensitive: 'Sensitive Skin',
  normal: 'Balanced Skin',
};

export function getSkinTypeDisplayLabel(userProfile: UserProfile): string {
  const skinType = userProfile.surveyAssessment?.skinType || 'combination';
  return SKIN_TYPE_DISPLAY[skinType] || 'Balanced Skin';
}

export function getDefaultSkincarePhase(): SkincarePhase {
  return new Date().getHours() < 17 ? 'AM' : 'PM';
}

export function getPersonalizedSkincareSteps(
  userProfile: UserProfile,
  phase: SkincarePhase
): SkincareStepItem[] {
  const skinType = userProfile.surveyAssessment?.skinType || 'combination';
  const concerns = (userProfile.surveyAssessment?.skinConcerns || []).map((c) =>
    c.toLowerCase()
  );
  const goal = userProfile.selectedGoal;

  const hasAcne =
    goal === 'acne_control' ||
    concerns.some((c) => c.includes('acne') || c.includes('breakout') || c.includes('pore'));
  const hasGlow =
    goal === 'skincare_glow' ||
    concerns.some((c) => c.includes('dull') || c.includes('pigment') || c.includes('tone'));

  if (phase === 'AM') {
    const cleanserIngredient =
      skinType === 'dry' || skinType === 'sensitive'
        ? 'Ceramide Milk Wash'
        : hasAcne
        ? 'Gentle Salicylic Gel'
        : 'Amino Foam Cleanse';

    const amSerumName = hasAcne
      ? 'Niacinamide + Zinc'
      : hasGlow
      ? 'Vitamin C 15%'
      : skinType === 'dry'
      ? 'Hyaluronic B5'
      : 'Peptide Serum';

    const moisturizerText =
      skinType === 'oily'
        ? 'Oil-Free Gel Cream'
        : skinType === 'dry'
        ? 'Rich Ceramide Balm'
        : 'Cloud Barrier Cream';

    return [
      {
        id: 'am_cleanse',
        phase: 'AM',
        stepNumber: '01',
        shortTitle: 'Cleanse',
        fullTitle: cleanserIngredient,
        activeIngredient: cleanserIngredient,
        waitSeconds: '45s lukewarm',
        howToApply: 'Massage gently across damp skin for 30s, rinse cool, pat dry softly.',
        whyForYou: `Calibrated for ${SKIN_TYPE_DISPLAY[skinType].toLowerCase()} without stripping natural lipids.`,
        image: CLEANSER_IMG,
      },
      {
        id: 'am_serum',
        phase: 'AM',
        stepNumber: '02',
        shortTitle: amSerumName,
        fullTitle: amSerumName,
        activeIngredient: amSerumName,
        waitSeconds: '60s absorb',
        howToApply: 'Press 3 drops into slightly damp cheeks and T-zone before sealing.',
        whyForYou: hasAcne
          ? 'Balances sebum output and calms visible redness during the day.'
          : 'Boosts surface luminosity and antioxidant defense.',
        image: SERUM_IMG,
      },
      {
        id: 'am_moisturize',
        phase: 'AM',
        stepNumber: '03',
        shortTitle: 'Hydrate',
        fullTitle: moisturizerText,
        activeIngredient: moisturizerText,
        waitSeconds: '45s set',
        howToApply: 'Smooth a pea-sized layer outward from cheeks to neck.',
        whyForYou: 'Locks in hydration and cushions your skin barrier prior to sunscreen.',
        image: CREAM_IMG,
      },
      {
        id: 'am_spf',
        phase: 'AM',
        stepNumber: '04',
        shortTitle: 'SPF 50+',
        fullTitle: 'Broad-Spectrum Fluid',
        activeIngredient: 'SPF 50+ PA++++',
        waitSeconds: '2 finger lengths',
        howToApply: 'Spread two full finger lengths over face, ears, and jawline 15m before sun.',
        whyForYou: 'Prevents UV dark marks, collagen breakdown, and post-blemish spots.',
        image: SPF_IMG,
      },
    ];
  }

  // PM Night Recovery Ritual
  const pmActive =
    hasAcne && skinType !== 'sensitive'
      ? 'BHA / Azelaic 10%'
      : skinType === 'sensitive'
      ? 'Centella Soothing Drops'
      : 'Bakuchiol + Peptides';

  const pmCream =
    skinType === 'oily'
      ? 'Water-Gel Recovery'
      : 'Cica Ceramide Cocoon';

  return [
    {
      id: 'pm_cleanse',
      phase: 'PM',
      stepNumber: '01',
      shortTitle: 'Reset Cleanse',
      fullTitle: 'Deep Evening Cleanse',
      activeIngredient: 'pH 5.5 Barrier Cleanser',
      waitSeconds: '60s cleanse',
      howToApply: 'Dissolve sunscreen, sweat, and dust for a full 60s before lukewarm rinse.',
      whyForYou: 'Clears clogged pores so overnight actives penetrate cleanly.',
      image: CLEANSER_IMG,
    },
    {
      id: 'pm_treat',
      phase: 'PM',
      stepNumber: '02',
      shortTitle: pmActive,
      fullTitle: pmActive,
      activeIngredient: pmActive,
      waitSeconds: '2 min absorb',
      howToApply: 'Apply an even thin veil on completely dry skin, avoiding lip & eye corners.',
      whyForYou: hasAcne
        ? 'Targets congested pores and post-acne texture while you sleep.'
        : 'Supports overnight cellular turnover without harsh morning sun sensitivity.',
      image: SERUM_IMG,
    },
    {
      id: 'pm_seal',
      phase: 'PM',
      stepNumber: '03',
      shortTitle: 'Night Cream',
      fullTitle: pmCream,
      activeIngredient: pmCream,
      waitSeconds: 'Overnight seal',
      howToApply: 'Warm a hazelnut scoop between fingertips and press gently over cheeks.',
      whyForYou: `Prevents overnight transepidermal water loss for ${SKIN_TYPE_DISPLAY[skinType].toLowerCase()}.`,
      image: CREAM_IMG,
    },
    {
      id: 'pm_lip',
      phase: 'PM',
      stepNumber: '04',
      shortTitle: 'Barrier Shield',
      fullTitle: 'Eye & Lip Recovery',
      activeIngredient: 'Squalane + Panthenol',
      waitSeconds: 'Night lock',
      howToApply: 'Tap along orbital bone and seal lips last so moisture stays trapped till morning.',
      whyForYou: 'Protects thinnest skin zones against dry bedroom air.',
      image: SPF_IMG,
    },
  ];
}

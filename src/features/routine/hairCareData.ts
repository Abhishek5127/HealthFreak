import type { ImageSource } from 'expo-image';
import { UserProfile } from '../../types';
import { HairRitualMode } from '../../services/hairCareStorage';

const MASSAGE_OIL_IMG = require('../../../assets/images/hair/hair_massage.jpg');
const DROPS_SERUM_IMG = require('../../../assets/images/hair/hair_drops.jpg');
const CLEANSER_WASH_IMG = require('../../../assets/images/hair/hair_wash.jpg');
const NUTRIENTS_FUEL_IMG = require('../../../assets/images/foods/food_oats_banana.jpg');

export interface HairRitualStep {
  id: string;
  mode: HairRitualMode;
  stepNumber: string;
  shortTitle: string;
  fullTitle: string;
  timingLabel: string;
  technique: string;
  scienceReason: string;
  image: ImageSource | number;
}

export function getHairFocusDisplayLabel(userProfile: UserProfile): string {
  const concerns = userProfile.surveyAssessment?.hairConcerns || [];
  if (concerns.length > 0 && concerns[0].trim()) {
    return concerns[0].trim();
  }
  return 'Growth & Anti-Shed';
}

export function getPersonalizedHairSteps(
  userProfile: UserProfile,
  mode: HairRitualMode
): HairRitualStep[] {
  const concerns = (userProfile.surveyAssessment?.hairConcerns || []).map((c) =>
    c.toLowerCase()
  );
  const hasDandruff = concerns.some(
    (c) => c.includes('dandruff') || c.includes('flak') || c.includes('itch')
  );
  const hasHairline = concerns.some(
    (c) => c.includes('hairline') || c.includes('reced') || c.includes('crown') || c.includes('thin')
  );

  if (mode === 'wash_day') {
    const washTitle = hasDandruff
      ? 'Ketoconazole / Tea Tree Cleanse'
      : 'Sulfate-Free Scalp Cleanse';

    return [
      {
        id: 'hair_wash_oil',
        mode: 'wash_day',
        stepNumber: '01',
        shortTitle: 'Pre-Wash Oil',
        fullTitle: 'Rosemary & Pumpkin Seed Soak',
        timingLabel: '45m pre-wash',
        technique: 'Warm 5 drops between palms, massage lightly into scalp 45 minutes before shower.',
        scienceReason: 'Reduces wet hygral swelling breakage while supporting follicular DHT balance.',
        image: MASSAGE_OIL_IMG,
      },
      {
        id: 'hair_wash_cleanse',
        mode: 'wash_day',
        stepNumber: '02',
        shortTitle: 'Scalp Cleanse',
        fullTitle: washTitle,
        timingLabel: '2m root lather',
        technique: 'Froth shampoo in hands first; massage scalp skin cleanly using finger pads, lukewarm water.',
        scienceReason: hasDandruff
          ? 'Clears Malassezia buildup and follicular inflammation that accelerates telogen fall.'
          : 'Unclogs oxidized sebum around follicle openings without stripping shaft lipids.',
        image: CLEANSER_WASH_IMG,
      },
      {
        id: 'hair_wash_seal',
        mode: 'wash_day',
        stepNumber: '03',
        shortTitle: 'Microfiber Dry',
        fullTitle: 'No-Rub Towel & Cool Air',
        timingLabel: 'Zero heat friction',
        technique: 'Squeeze excess water gently in cotton/microfiber wrap; detangle bottom-up only when damp.',
        scienceReason: 'Wet disulfide bonds snap 3x easier — preventing mechanical mid-shaft breakage.',
        image: DROPS_SERUM_IMG,
      },
      {
        id: 'hair_wash_fuel',
        mode: 'wash_day',
        stepNumber: '04',
        shortTitle: 'Follicle Meal',
        fullTitle: 'Protein + Biotin & Zinc Bowl',
        timingLabel: '30g+ protein',
        technique: 'Pair protein-rich whole grains, pumpkin seeds, or eggs to hit amino acid thresholds.',
        scienceReason: 'Hair follicles are non-essential tissue and shed first when daily protein drops.',
        image: NUTRIENTS_FUEL_IMG,
      },
    ];
  }

  // Leave-In / Growth Peptide Day
  const serumTitle = hasHairline
    ? 'Redensyl + Procapil Density Drops'
    : 'Peptide & Rosemary Scalp Serum';

  return [
    {
      id: 'hair_daily_massage',
      mode: 'leave_in',
      stepNumber: '01',
      shortTitle: 'Scalp Stretch',
      fullTitle: 'Fingertip Sub-Dermal Knead',
      timingLabel: '4m circulation',
      technique: 'Place pads firm against skin and move the scalp — never slide friction across dry strands.',
      scienceReason: 'Boosts oxygen delivery to dermal papilla cells cleanly for thicker anagen diameter.',
      image: MASSAGE_OIL_IMG,
    },
    {
      id: 'hair_daily_drops',
      mode: 'leave_in',
      stepNumber: '02',
      shortTitle: 'Growth Drops',
      fullTitle: serumTitle,
      timingLabel: '1 ml crown & front',
      technique: 'Part hairline every 2cm cleanly and tap serum onto skin, focusing on thinning zones.',
      scienceReason: hasHairline
        ? 'Extends active anagen phase at vulnerable temples and crown vertex.'
        : 'Delivers water-based peptides straight to follicles with zero greasy buildup.',
      image: DROPS_SERUM_IMG,
    },
    {
      id: 'hair_daily_protect',
      mode: 'leave_in',
      stepNumber: '03',
      shortTitle: 'Zero Tension',
      fullTitle: 'Loose Crown & Silk Rest',
      timingLabel: 'Friction shield',
      technique: 'Switch parting slightly to prevent follicle memory stress; avoid tight wet ties.',
      scienceReason: 'Eliminates chronic traction tension that permanently weakens marginal follicles.',
      image: CLEANSER_WASH_IMG,
    },
    {
      id: 'hair_daily_fuel',
      mode: 'leave_in',
      stepNumber: '04',
      shortTitle: 'Iron & Protein',
      fullTitle: 'Ferritin + Zinc Root Fuel',
      timingLabel: '80g daily target',
      technique: 'Include bioavailable protein, pumpkin seeds, almonds, or vitamin C for iron uptake.',
      scienceReason: 'Sustains keratin synthesis — low ferritin (<50 ng/mL) is the top hidden shed cause.',
      image: NUTRIENTS_FUEL_IMG,
    },
  ];
}

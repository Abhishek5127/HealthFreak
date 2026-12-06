import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image, ImageSource } from 'expo-image';

export type MuscleRegionId =
  | 'neck'
  | 'chest'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'abs'
  | 'obliques'
  | 'traps'
  | 'lats'
  | 'upper_back'
  | 'lower_back'
  | 'glutes'
  | 'quads'
  | 'adductors'
  | 'hamstrings'
  | 'calves';

export interface MuscleAnatomy3DProps {
  primaryMuscles?: string[];
  secondaryMuscles?: string[];
  /** Height of each 3D anatomical figure */
  height?: number;
  /** Optional single or dual view */
  mode?: 'dual' | 'front' | 'back';
}

const REGION_KEYWORDS: { match: RegExp; regions: MuscleRegionId[] }[] = [
  { match: /\b(pectoral|pectorals|pec|pecs|chest)\b/i, regions: ['chest'] },
  { match: /\b(serratus)\b/i, regions: ['obliques', 'chest'] },
  { match: /\b(delt|delts|deltoid|shoulder|shoulders)\b/i, regions: ['shoulders'] },
  { match: /\b(bicep|biceps)\b/i, regions: ['biceps'] },
  { match: /\b(tricep|triceps)\b/i, regions: ['triceps'] },
  { match: /\b(upper arm|upper arms|arm|arms)\b/i, regions: ['biceps', 'triceps'] },
  { match: /\b(forearm|forearms|lower arm|lower arms|wrist)\b/i, regions: ['forearms'] },
  { match: /\b(ab|abs|abdominal|abdominals|waist|core|stomach)\b/i, regions: ['abs', 'obliques'] },
  { match: /\b(oblique|obliques)\b/i, regions: ['obliques'] },
  { match: /\b(trap|traps|trapezius)\b/i, regions: ['traps'] },
  { match: /\b(lat|lats|latissimus)\b/i, regions: ['lats'] },
  { match: /\b(upper back|rhomboid|rhomboids|mid back)\b/i, regions: ['upper_back', 'lats'] },
  { match: /\b(back)\b/i, regions: ['lats', 'upper_back', 'lower_back'] },
  { match: /\b(spine|lower back|erector|lumbar)\b/i, regions: ['lower_back'] },
  { match: /\b(neck|levator scapulae|cervical)\b/i, regions: ['neck', 'traps'] },
  { match: /\b(glute|glutes|gluteus|abductor|abductors|hip)\b/i, regions: ['glutes'] },
  { match: /\b(quad|quads|quadricep|quadriceps)\b/i, regions: ['quads'] },
  { match: /\b(adductor|adductors)\b/i, regions: ['adductors'] },
  { match: /\b(hamstring|hamstrings)\b/i, regions: ['hamstrings'] },
  { match: /\b(upper leg|upper legs|thigh|thighs|leg|legs)\b/i, regions: ['quads', 'hamstrings', 'glutes'] },
  { match: /\b(calf|calves|lower leg|lower legs|soleus|gastroc)\b/i, regions: ['calves'] },
  {
    match: /\b(cardio|cardiovascular|full body|whole body)\b/i,
    regions: ['quads', 'calves', 'abs', 'shoulders'],
  },
];

export function resolveMuscleRegions(names: string[] = []): Set<MuscleRegionId> {
  const out = new Set<MuscleRegionId>();
  for (const raw of names) {
    const clean = String(raw || '').replace(/_/g, ' ').trim();
    if (!clean) continue;
    for (const entry of REGION_KEYWORDS) {
      if (entry.match.test(clean)) {
        for (const r of entry.regions) out.add(r);
      }
    }
  }
  return out;
}

const FIGURE_ASPECT = 400 / 760;

const FRONT_BASE = require('../../../../assets/images/anatomy_3d_front.png') as ImageSource;
const BACK_BASE = require('../../../../assets/images/anatomy_3d_back.png') as ImageSource;

const FRONT_MUSCLE_OVERLAYS: { region: MuscleRegionId; source: ImageSource }[] = [
  { region: 'neck', source: require('../../../../assets/images/muscles/front_neck.png') as ImageSource },
  { region: 'traps', source: require('../../../../assets/images/muscles/front_traps.png') as ImageSource },
  { region: 'chest', source: require('../../../../assets/images/muscles/front_chest.png') as ImageSource },
  { region: 'shoulders', source: require('../../../../assets/images/muscles/front_shoulders.png') as ImageSource },
  { region: 'biceps', source: require('../../../../assets/images/muscles/front_biceps.png') as ImageSource },
  { region: 'forearms', source: require('../../../../assets/images/muscles/front_forearms.png') as ImageSource },
  { region: 'abs', source: require('../../../../assets/images/muscles/front_abs.png') as ImageSource },
  { region: 'obliques', source: require('../../../../assets/images/muscles/front_obliques.png') as ImageSource },
  { region: 'quads', source: require('../../../../assets/images/muscles/front_quads.png') as ImageSource },
  { region: 'adductors', source: require('../../../../assets/images/muscles/front_adductors.png') as ImageSource },
  { region: 'calves', source: require('../../../../assets/images/muscles/front_calves.png') as ImageSource },
];

const BACK_MUSCLE_OVERLAYS: { region: MuscleRegionId; source: ImageSource }[] = [
  { region: 'neck', source: require('../../../../assets/images/muscles/back_neck.png') as ImageSource },
  { region: 'traps', source: require('../../../../assets/images/muscles/back_traps.png') as ImageSource },
  { region: 'shoulders', source: require('../../../../assets/images/muscles/back_shoulders.png') as ImageSource },
  { region: 'upper_back', source: require('../../../../assets/images/muscles/back_upper_back.png') as ImageSource },
  { region: 'lats', source: require('../../../../assets/images/muscles/back_lats.png') as ImageSource },
  { region: 'lower_back', source: require('../../../../assets/images/muscles/back_lower_back.png') as ImageSource },
  { region: 'triceps', source: require('../../../../assets/images/muscles/back_triceps.png') as ImageSource },
  { region: 'forearms', source: require('../../../../assets/images/muscles/back_forearms.png') as ImageSource },
  { region: 'glutes', source: require('../../../../assets/images/muscles/back_glutes.png') as ImageSource },
  { region: 'hamstrings', source: require('../../../../assets/images/muscles/back_hamstrings.png') as ImageSource },
  { region: 'calves', source: require('../../../../assets/images/muscles/back_calves.png') as ImageSource },
];

interface FigureLayerProps {
  baseSource: ImageSource;
  overlays: { region: MuscleRegionId; source: ImageSource }[];
  primarySet: Set<MuscleRegionId>;
  secondarySet: Set<MuscleRegionId>;
  width: number;
  height: number;
}

const RealisticFigure: React.FC<FigureLayerProps> = ({
  baseSource,
  overlays,
  primarySet,
  secondarySet,
  width,
  height,
}) => {
  // Render secondary highlights first, then primary highlights so dominant movers pop brightly.
  const activeSecondary = overlays.filter(
    ({ region }) => secondarySet.has(region) && !primarySet.has(region)
  );
  const activePrimary = overlays.filter(({ region }) => primarySet.has(region));

  return (
    <View style={[styles.figureBox, { width, height }]} pointerEvents="none">
      <Image
        source={baseSource}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        cachePolicy="memory"
        transition={0}
      />
      {activeSecondary.map(({ region, source }) => (
        <Image
          key={`sec-${region}`}
          source={source}
          style={[StyleSheet.absoluteFill, styles.secondaryOverlay]}
          contentFit="contain"
          cachePolicy="memory"
          transition={0}
        />
      ))}
      {activePrimary.map(({ region, source }) => (
        <Image
          key={`pri-${region}`}
          source={source}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          cachePolicy="memory"
          transition={0}
        />
      ))}
    </View>
  );
};

export const MuscleAnatomy3D: React.FC<MuscleAnatomy3DProps> = ({
  primaryMuscles = [],
  secondaryMuscles = [],
  height = 148,
  mode = 'dual',
}) => {
  const { primarySet, secondarySet } = useMemo(() => {
    const p = resolveMuscleRegions(primaryMuscles);
    const s = resolveMuscleRegions(secondaryMuscles);
    return { primarySet: p, secondarySet: s };
  }, [primaryMuscles, secondaryMuscles]);

  const figureWidth = Math.max(40, Math.round(height * FIGURE_ASPECT));

  return (
    <View style={[styles.container, mode !== 'dual' && styles.singleContainer]}>
      {(mode === 'dual' || mode === 'front') && (
        <RealisticFigure
          baseSource={FRONT_BASE}
          overlays={FRONT_MUSCLE_OVERLAYS}
          primarySet={primarySet}
          secondarySet={secondarySet}
          width={figureWidth}
          height={height}
        />
      )}
      {(mode === 'dual' || mode === 'back') && (
        <RealisticFigure
          baseSource={BACK_BASE}
          overlays={BACK_MUSCLE_OVERLAYS}
          primarySet={primarySet}
          secondarySet={secondarySet}
          width={figureWidth}
          height={height}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  singleContainer: {
    gap: 0,
  },
  figureBox: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryOverlay: {
    opacity: 0.48,
  },
});

export default MuscleAnatomy3D;

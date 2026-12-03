export interface SearchAliasSeed {
  alias: string;
  canonical_term: string;
  term_type: 'muscle' | 'body_part' | 'equipment' | 'machine';
}

export const SEARCH_ALIAS_SEEDS: SearchAliasSeed[] = [
  // Muscles (singular/plural/slang/everyday terms)
  { alias: 'bicep', canonical_term: 'biceps', term_type: 'muscle' },
  { alias: 'biceps', canonical_term: 'biceps', term_type: 'muscle' },
  { alias: 'bicepts', canonical_term: 'biceps', term_type: 'muscle' },
  { alias: 'bi', canonical_term: 'biceps', term_type: 'muscle' },

  { alias: 'tricep', canonical_term: 'triceps', term_type: 'muscle' },
  { alias: 'triceps', canonical_term: 'triceps', term_type: 'muscle' },
  { alias: 'tri', canonical_term: 'triceps', term_type: 'muscle' },

  { alias: 'abs', canonical_term: 'abs', term_type: 'muscle' },
  { alias: 'ab', canonical_term: 'abs', term_type: 'muscle' },
  { alias: 'stomach', canonical_term: 'abs', term_type: 'muscle' },
  { alias: 'belly', canonical_term: 'abs', term_type: 'muscle' },
  { alias: 'tummy', canonical_term: 'abs', term_type: 'muscle' },
  { alias: 'core', canonical_term: 'abs', term_type: 'muscle' },
  { alias: 'six pack', canonical_term: 'abs', term_type: 'muscle' },
  { alias: 'obliques', canonical_term: 'abs', term_type: 'muscle' },

  { alias: 'chest', canonical_term: 'pectorals', term_type: 'muscle' },
  { alias: 'pecs', canonical_term: 'pectorals', term_type: 'muscle' },
  { alias: 'pec', canonical_term: 'pectorals', term_type: 'muscle' },
  { alias: 'pectoral', canonical_term: 'pectorals', term_type: 'muscle' },
  { alias: 'pectorals', canonical_term: 'pectorals', term_type: 'muscle' },

  { alias: 'shoulders', canonical_term: 'delts', term_type: 'muscle' },
  { alias: 'shoulder', canonical_term: 'delts', term_type: 'muscle' },
  { alias: 'delts', canonical_term: 'delts', term_type: 'muscle' },
  { alias: 'delt', canonical_term: 'delts', term_type: 'muscle' },
  { alias: 'deltoid', canonical_term: 'delts', term_type: 'muscle' },
  { alias: 'deltoids', canonical_term: 'delts', term_type: 'muscle' },

  { alias: 'thighs', canonical_term: 'quads', term_type: 'muscle' },
  { alias: 'thigh', canonical_term: 'quads', term_type: 'muscle' },
  { alias: 'quads', canonical_term: 'quads', term_type: 'muscle' },
  { alias: 'quad', canonical_term: 'quads', term_type: 'muscle' },
  { alias: 'quadriceps', canonical_term: 'quads', term_type: 'muscle' },

  { alias: 'hamstring', canonical_term: 'hamstrings', term_type: 'muscle' },
  { alias: 'hamstrings', canonical_term: 'hamstrings', term_type: 'muscle' },
  { alias: 'hams', canonical_term: 'hamstrings', term_type: 'muscle' },

  { alias: 'butt', canonical_term: 'glutes', term_type: 'muscle' },
  { alias: 'glutes', canonical_term: 'glutes', term_type: 'muscle' },
  { alias: 'glute', canonical_term: 'glutes', term_type: 'muscle' },
  { alias: 'gluteus', canonical_term: 'glutes', term_type: 'muscle' },
  { alias: 'booty', canonical_term: 'glutes', term_type: 'muscle' },
  { alias: 'hips', canonical_term: 'glutes', term_type: 'muscle' },

  { alias: 'lats', canonical_term: 'lats', term_type: 'muscle' },
  { alias: 'lat', canonical_term: 'lats', term_type: 'muscle' },
  { alias: 'latissimus', canonical_term: 'lats', term_type: 'muscle' },
  { alias: 'back', canonical_term: 'lats', term_type: 'muscle' },
  { alias: 'upper back', canonical_term: 'upper back', term_type: 'muscle' },
  { alias: 'lower back', canonical_term: 'spine', term_type: 'muscle' },
  { alias: 'spine', canonical_term: 'spine', term_type: 'muscle' },

  { alias: 'calf', canonical_term: 'calves', term_type: 'muscle' },
  { alias: 'calves', canonical_term: 'calves', term_type: 'muscle' },
  { alias: 'forearm', canonical_term: 'forearms', term_type: 'muscle' },
  { alias: 'forearms', canonical_term: 'forearms', term_type: 'muscle' },
  { alias: 'trap', canonical_term: 'traps', term_type: 'muscle' },
  { alias: 'traps', canonical_term: 'traps', term_type: 'muscle' },
  { alias: 'trapezius', canonical_term: 'traps', term_type: 'muscle' },
  { alias: 'adductor', canonical_term: 'adductors', term_type: 'muscle' },
  { alias: 'adductors', canonical_term: 'adductors', term_type: 'muscle' },
  { alias: 'abductor', canonical_term: 'abductors', term_type: 'muscle' },
  { alias: 'abductors', canonical_term: 'abductors', term_type: 'muscle' },
  { alias: 'cardio', canonical_term: 'cardiovascular system', term_type: 'muscle' },
  { alias: 'cardiovascular', canonical_term: 'cardiovascular system', term_type: 'muscle' },

  // Body parts
  { alias: 'chest', canonical_term: 'chest', term_type: 'body_part' },
  { alias: 'back', canonical_term: 'back', term_type: 'body_part' },
  { alias: 'shoulders', canonical_term: 'shoulders', term_type: 'body_part' },
  { alias: 'shoulder', canonical_term: 'shoulders', term_type: 'body_part' },
  { alias: 'waist', canonical_term: 'waist', term_type: 'body_part' },
  { alias: 'neck', canonical_term: 'neck', term_type: 'body_part' },
  { alias: 'legs', canonical_term: 'upper legs', term_type: 'body_part' },
  { alias: 'leg', canonical_term: 'upper legs', term_type: 'body_part' },
  { alias: 'lower legs', canonical_term: 'lower legs', term_type: 'body_part' },
  { alias: 'upper legs', canonical_term: 'upper legs', term_type: 'body_part' },
  { alias: 'upper arms', canonical_term: 'upper arms', term_type: 'body_part' },
  { alias: 'forearms', canonical_term: 'lower arms', term_type: 'body_part' },
  { alias: 'cardio', canonical_term: 'cardio', term_type: 'body_part' },

  // Equipment (typos, abbreviations, everyday words)
  { alias: 'dumbbell', canonical_term: 'dumbbell', term_type: 'equipment' },
  { alias: 'dumbbells', canonical_term: 'dumbbell', term_type: 'equipment' },
  { alias: 'dumbell', canonical_term: 'dumbbell', term_type: 'equipment' },
  { alias: 'dumbel', canonical_term: 'dumbbell', term_type: 'equipment' },
  { alias: 'dumble', canonical_term: 'dumbbell', term_type: 'equipment' },
  { alias: 'db', canonical_term: 'dumbbell', term_type: 'equipment' },

  { alias: 'barbell', canonical_term: 'barbell', term_type: 'equipment' },
  { alias: 'barbells', canonical_term: 'barbell', term_type: 'equipment' },
  { alias: 'barbel', canonical_term: 'barbell', term_type: 'equipment' },
  { alias: 'bb', canonical_term: 'barbell', term_type: 'equipment' },

  { alias: 'ez bar', canonical_term: 'ez barbell', term_type: 'equipment' },
  { alias: 'ez barbell', canonical_term: 'ez barbell', term_type: 'equipment' },
  { alias: 'kettlebell', canonical_term: 'kettlebell', term_type: 'equipment' },
  { alias: 'kettlebells', canonical_term: 'kettlebell', term_type: 'equipment' },
  { alias: 'kb', canonical_term: 'kettlebell', term_type: 'equipment' },

  { alias: 'band', canonical_term: 'band', term_type: 'equipment' },
  { alias: 'bands', canonical_term: 'band', term_type: 'equipment' },
  { alias: 'resistance band', canonical_term: 'resistance band', term_type: 'equipment' },

  { alias: 'bodyweight', canonical_term: 'body weight', term_type: 'equipment' },
  { alias: 'body weight', canonical_term: 'body weight', term_type: 'equipment' },
  { alias: 'bw', canonical_term: 'body weight', term_type: 'equipment' },

  { alias: 'stability ball', canonical_term: 'stability ball', term_type: 'equipment' },
  { alias: 'swiss ball', canonical_term: 'stability ball', term_type: 'equipment' },
  { alias: 'exercise ball', canonical_term: 'stability ball', term_type: 'equipment' },
  { alias: 'medicine ball', canonical_term: 'medicine ball', term_type: 'equipment' },
  { alias: 'med ball', canonical_term: 'medicine ball', term_type: 'equipment' },
  { alias: 'foam roller', canonical_term: 'roller', term_type: 'equipment' },
  { alias: 'ab wheel', canonical_term: 'wheel roller', term_type: 'equipment' },
  { alias: 'cable', canonical_term: 'cable', term_type: 'equipment' },
  { alias: 'cables', canonical_term: 'cable', term_type: 'equipment' },

  // Machines
  { alias: 'leg press', canonical_term: 'leg press', term_type: 'machine' },
  { alias: 'lat pulldown', canonical_term: 'lat pulldown', term_type: 'machine' },
  { alias: 'pulldown', canonical_term: 'lat pulldown', term_type: 'machine' },
  { alias: 'smith', canonical_term: 'smith machine', term_type: 'machine' },
  { alias: 'smith machine', canonical_term: 'smith machine', term_type: 'machine' },
  { alias: 'cable', canonical_term: 'cable', term_type: 'machine' },
  { alias: 'pec deck', canonical_term: 'pec deck', term_type: 'machine' },
  { alias: 'chest press', canonical_term: 'chest press', term_type: 'machine' },
  { alias: 'hack squat', canonical_term: 'hack squat', term_type: 'machine' },
  { alias: 'seated row', canonical_term: 'cable row', term_type: 'machine' },
  { alias: 'stationary bike', canonical_term: 'stationary bike', term_type: 'machine' },
  { alias: 'elliptical', canonical_term: 'elliptical', term_type: 'machine' },
  { alias: 'stepmill', canonical_term: 'stepmill', term_type: 'machine' },
  { alias: 'skierg', canonical_term: 'skierg', term_type: 'machine' },
];

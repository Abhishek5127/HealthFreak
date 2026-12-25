import curated250Raw from './curated250Catalog.json';

export type PropMode =
  | 'none'
  | 'barbell'
  | 'ez_bar'
  | 'dumbbells'
  | 'bench'
  | 'bench_barbell'
  | 'bench_ez_bar'
  | 'bench_dumbbells'
  | 'bench_dumbbell_single'
  | 'smith_bench'
  | 'lever_chest'
  | 'lever_fly'
  | 'pullup_bar'
  | 'dip_bars'
  | 'row_pole'
  | 'cable_high'
  | 'cable_mid'
  | 'cable_low';

export type ExerciseArchetype =
  | 'pushup'
  | 'bench_press_bar'
  | 'bench_press_db'
  | 'bench_fly'
  | 'pullover'
  | 'cable_fly'
  | 'chest_dip'
  | 'pullup'
  | 'inverted_row'
  | 'lat_pulldown'
  | 'bent_row_bar'
  | 'bent_row_db'
  | 'seated_row'
  | 'back_extension'
  | 'shrug'
  | 'overhead_press'
  | 'lateral_raise'
  | 'front_raise'
  | 'rear_delt_fly'
  | 'upright_row'
  | 'bicep_curl'
  | 'preacher_curl'
  | 'tricep_pushdown'
  | 'tricep_overhead'
  | 'skull_crusher'
  | 'tricep_kickback'
  | 'wrist_curl'
  | 'squat'
  | 'split_squat'
  | 'lunge'
  | 'deadlift'
  | 'glute_bridge'
  | 'leg_press'
  | 'leg_extension'
  | 'leg_curl'
  | 'hip_abduction'
  | 'calf_raise_standing'
  | 'calf_raise_seated'
  | 'crunch'
  | 'reverse_crunch'
  | 'russian_twist'
  | 'plank'
  | 'side_plank'
  | 'hanging_leg_raise'
  | 'cable_crunch'
  | 'side_bend'
  | 'burpee'
  | 'mountain_climber'
  | 'bear_crawl'
  | 'jumping_jack'
  | 'skater_hop'
  | 'treadmill_walk'
  | 'elliptical'
  | 'neck_stretch'
  | 'downward_dog'
  | 'cat_cow'
  | 'childs_pose'
  | 'warrior_pose'
  | 'tree_pose'
  | 'triangle_pose'
  | 'crescent_lunge'
  | 'seated_twist'
  | 'pigeon_pose'
  | 'garland_squat'
  | 'vajrasana'
  | 'seated_meditation'
  | 'legs_up_wall'
  | 'forward_fold'
  | 'butterfly_stretch'
  | 'knee_to_chest'
  | 'chest_opener'
  | 'thread_needle'
  | 'quad_stretch'
  | 'athletic_drill'
  | 'balance_reach'
  | 'worlds_greatest_stretch';

export interface CuratedCatalogEntry {
  sourceId: string;
  name: string;
  bodyPart: string;
  targetMuscle: string;
  secondaryMuscles: string[];
  equipment: string;
  supportEquipment: string[];
  requiresEquipment: boolean;
  location: 'home' | 'gym' | 'both';
  mechanic: string;
  movementPattern: string;
  position: string;
  isUnilateral: boolean;
}

export interface ExerciseMotionSpec {
  sourceId: string;
  name: string;
  archetype: ExerciseArchetype;
  propMode: PropMode;
  /** Backrest angle in radians: 0 = flat, ~0.58 = incline, -0.26 = decline, ~1.18 = seated upright */
  benchTiltRad: number;
  /** Hand half-width in meters */
  gripHalfWidth: number;
  /** Alternates left/right arms or single-arm isolation */
  alternating: boolean;
  /** Standing vs kneeling/lying disambiguation */
  standing: boolean;
  /** Seated vs standing */
  seated: boolean;
  /** Kneeling base posture */
  kneeling: boolean;
  /** Side-lying floor posture */
  sideLying: boolean;
  /** Narrow / reverse / neutral grip hint */
  reverseGrip: boolean;
  /** Special variant flags parsed from exercise name */
  variant:
    | 'default'
    | 'wide'
    | 'close'
    | 'archer'
    | 'tap'
    | 'clock'
    | 'scapula'
    | 'plus'
    | 'hindu'
    | 'reverse_pushup'
    | 'press'
    | 'low'
    | 'mid'
    | 'standing'
    | 'front'
    | 'overhead'
    | 'sumo'
    | 'pistol'
    | 'donkey'
    | 'bicycle'
    | 'dead_bug'
    | 'lsit'
    | 'vsit'
    | 'jackknife'
    | 'heel_touch'
    | 'arnold'
    | 'reverse'
    | 'twist'
    | 'sphinx'
    | 'updog'
    | 'march'
    | 'farmers'
    | 'forearm'
    | 'curtsey'
    | 'jump'
    | 'single_leg'
    | 'ghr'
    | 'extension'
    | 'adduction'
    | 'abduction'
    | 'single'
    | 'grip'
    | 'preacher'
    | 'spider'
    | 'concentration'
    | 'oblique'
    | 'tuck'
    | 'arms_chest'
    | 'situp'
    | 'star'
    | 'scissor'
    | 'high_knee'
    | 'side_push'
    | 'tbar'
    | 'high_row'
    | 'cuban'
    | 'flutter'
    | 'goblet'
    | 'warrior_1'
    | 'warrior_2'
    | 'sukhasana'
    | 'padmasana'
    | 'anulom_vilom'
    | 'box_breathing'
    | 'anjali_mudra'
    | 'a_skip'
    | 'lateral_shuffle'
    | 'butt_kicks';
  tempoSec: number;
}

const CATALOG_ENTRIES = curated250Raw as CuratedCatalogEntry[];

function detectEquipFlags(eqRaw: string, name: string) {
  const eq = eqRaw.toLowerCase();
  const isEz = eq.includes('ez') || /\bez[-\s]?bar\b/i.test(name);
  const isBar =
    !isEz && (eq.includes('barbell') || eq.includes('smith') || /\bsmith\b|\bbarbell\b/i.test(name));
  const isDb = eq.includes('dumbbell') || /\bdumbbell\b|\bwaiter\b|\bfarmers\b/i.test(name);
  const isCable = eq.includes('cable') || /\bcable\b/i.test(name);
  const isMachine = eq.includes('leverage') || /\blever\b|\bmachine\b/i.test(name);
  return { isEz, isBar, isDb, isCable, isMachine };
}

function classifyExercise(
  sourceId: string,
  nameRaw: string,
  eqRaw = '',
  supRaw: string[] = [],
  posRaw = '',
  isUniFlag = false
): ExerciseMotionSpec {
  const name = nameRaw.toLowerCase().trim();
  const sup = supRaw.map((s) => s.toLowerCase());
  const pos = posRaw.toLowerCase();
  const { isEz, isBar, isDb, isCable, isMachine } = detectEquipFlags(eqRaw, name);

  const isIncline = /\bincline\b/i.test(name) || sup.includes('incline bench');
  const isDecline = /\bdecline\b/i.test(name) || sup.includes('decline bench');
  const isStanding = pos === 'standing' || /\bstanding\b/i.test(name);
  const isSeated =
    !isStanding &&
    (pos === 'seated' || /\bseated\b|\bsitted\b|\bpreacher\b|\bconcentration\b/i.test(name));
  const isSideLying = /side lying|side-lying/i.test(name);
  const isLying = !isStanding && !isSeated && (pos === 'lying' || /\blying\b|\bskull|\bsupine\b|\bfloor\b/i.test(name));
  const isKneeling = !isStanding && (pos === 'kneeling' || /\bkneeling\b|\bon knees\b/i.test(name));
  const hasBench =
    sup.includes('bench') ||
    sup.includes('incline bench') ||
    sup.includes('decline bench') ||
    sup.includes('preacher bench') ||
    /\bbench\b|\bpreacher\b/i.test(name);

  const isWide = /\bwide\b/i.test(name);
  const isClose = /\bclose[-\s]?grip\b|\bnarrow\b|\bdiamond\b|\binner\b/i.test(name);
  const alternating =
    isUniFlag || /\balternate\b|\balternating\b|\bone arm\b|\bsingle arm\b|\bsingle leg\b|\bone leg\b/i.test(name);
  const reverseGrip = /\breverse\b|\bunderhand\b/i.test(name);

  const benchTiltRad = isDecline ? -0.26 : isIncline ? 0.58 : isSeated ? 1.15 : 0;

  const mk = (
    archetype: ExerciseArchetype,
    propMode: PropMode,
    overrides: Partial<ExerciseMotionSpec> = {}
  ): ExerciseMotionSpec => ({
    sourceId,
    name: nameRaw,
    archetype,
    propMode,
    benchTiltRad,
    gripHalfWidth: isWide ? 0.37 : isClose ? 0.16 : 0.29,
    alternating,
    standing: isStanding,
    seated: isSeated,
    kneeling: isKneeling,
    sideLying: isSideLying,
    reverseGrip,
    variant: 'default',
    tempoSec: 3.0,
    ...overrides,
  });

  // 1. NECK
  if (/neck|levator/i.test(name)) {
    return mk('neck_stretch', 'none', {
      variant: /side push/i.test(name) ? 'side_push' : 'default',
      tempoSec: 3.6,
    });
  }

  // 1b. YOGA, MEDITATION, STRETCHING & ATHLETIC DRILLS
  if (/downward.*dog|adho mukha/i.test(name)) {
    return mk('downward_dog', 'none', { tempoSec: 3.6 });
  }
  if (/cat[\s-]?cow|marjaryasana|bitilasana/i.test(name)) {
    return mk('cat_cow', 'none', { kneeling: true, tempoSec: 3.8 });
  }
  if (/child'?s?\s*pose|balasana/i.test(name)) {
    return mk('childs_pose', 'none', { kneeling: true, tempoSec: 4.2 });
  }
  if (/warrior\s*(?:ii|2)|virabhadrasana\s*(?:ii|2)/i.test(name)) {
    return mk('warrior_pose', 'none', { standing: true, variant: 'warrior_2', tempoSec: 4.0 });
  }
  if (/warrior|virabhadrasana/i.test(name)) {
    return mk('warrior_pose', 'none', { standing: true, variant: 'warrior_1', tempoSec: 4.0 });
  }
  if (/tree pose|vrikshasana/i.test(name)) {
    return mk('tree_pose', 'none', { standing: true, tempoSec: 4.4 });
  }
  if (/triangle pose|trikonasana/i.test(name)) {
    return mk('triangle_pose', 'none', { standing: true, tempoSec: 4.0 });
  }
  if (/crescent|anjaneyasana|low lunge/i.test(name)) {
    return mk('crescent_lunge', 'none', { kneeling: true, tempoSec: 3.8 });
  }
  if (/seated spinal twist|ardha matsyendrasana/i.test(name)) {
    return mk('seated_twist', 'none', { seated: true, tempoSec: 3.8 });
  }
  if (/pigeon|kapotasana/i.test(name)) {
    return mk('pigeon_pose', 'none', { tempoSec: 4.0 });
  }
  if (/garland|malasana/i.test(name)) {
    return mk('garland_squat', 'none', { standing: true, tempoSec: 4.0 });
  }
  if (/vajrasana|thunderbolt/i.test(name)) {
    return mk('vajrasana', 'none', { kneeling: true, tempoSec: 4.6 });
  }
  if (/anulom|vilom|nadi shodhana|alternate nostril/i.test(name)) {
    return mk('seated_meditation', 'none', { seated: true, variant: 'anulom_vilom', tempoSec: 5.2 });
  }
  if (/box breathing|sama vritti/i.test(name)) {
    return mk('seated_meditation', 'none', { seated: true, variant: 'box_breathing', tempoSec: 6.0 });
  }
  if (/anjali mudra|gratitude breath|prayer meditation/i.test(name)) {
    return mk('seated_meditation', 'none', { seated: true, variant: 'anjali_mudra', tempoSec: 4.8 });
  }
  if (/padmasana|lotus/i.test(name)) {
    return mk('seated_meditation', 'none', { seated: true, variant: 'padmasana', tempoSec: 5.0 });
  }
  if (/sukhasana|meditation|pranayama|mindful.*breath/i.test(name)) {
    return mk('seated_meditation', 'none', { seated: true, variant: 'sukhasana', tempoSec: 5.0 });
  }
  if (/legs up the wall|viparita karani/i.test(name)) {
    return mk('legs_up_wall', 'none', { tempoSec: 4.8 });
  }
  if (/seated forward fold|paschimottanasana/i.test(name)) {
    return mk('forward_fold', 'none', { seated: true, standing: false, tempoSec: 4.0 });
  }
  if (/standing forward fold|uttanasana|hamstring stretch/i.test(name)) {
    return mk('forward_fold', 'none', { standing: true, seated: false, tempoSec: 4.0 });
  }
  if (/butterfly|baddha konasana|inner thigh stretch/i.test(name)) {
    return mk('butterfly_stretch', 'none', { seated: true, tempoSec: 3.4 });
  }
  if (/knee to chest|apanasana|pawanmuktasana/i.test(name)) {
    return mk('knee_to_chest', 'none', { alternating: true, tempoSec: 3.4 });
  }
  if (/chest opener|clasp stretch/i.test(name)) {
    return mk('chest_opener', 'none', { standing: true, tempoSec: 3.8 });
  }
  if (/thread the needle|parsva balasana|thoracic stretch/i.test(name)) {
    return mk('thread_needle', 'none', { kneeling: true, tempoSec: 3.8 });
  }
  if (/standing quad stretch|\bquad stretch\b/i.test(name)) {
    return mk('quad_stretch', 'none', { standing: true, tempoSec: 4.0 });
  }
  if (/a[-\s]?skip/i.test(name)) {
    return mk('athletic_drill', 'none', { standing: true, variant: 'a_skip', tempoSec: 1.8 });
  }
  if (/lateral shuffle|side shuffle/i.test(name)) {
    return mk('athletic_drill', 'none', { standing: true, variant: 'lateral_shuffle', tempoSec: 2.2 });
  }
  if (/butt kick/i.test(name)) {
    return mk('athletic_drill', 'none', { standing: true, variant: 'butt_kicks', tempoSec: 1.5 });
  }
  if (/single leg balance|airplane/i.test(name)) {
    return mk('balance_reach', 'none', { standing: true, tempoSec: 3.8 });
  }
  if (/world'?s? greatest stretch/i.test(name)) {
    return mk('worlds_greatest_stretch', 'none', { standing: true, tempoSec: 4.0 });
  }

  // 2. CARDIO & LOCOMOTION
  if (/burpee/i.test(name)) {
    return mk('burpee', isDb ? 'dumbbells' : 'none', { tempoSec: 2.6 });
  }
  if (/mountain climber/i.test(name)) {
    return mk('mountain_climber', 'none', { tempoSec: 1.5 });
  }
  if (/bear crawl/i.test(name)) {
    return mk('bear_crawl', 'none', { tempoSec: 1.8 });
  }
  if (/(jack jump|star jump|scissor jump|astride jump|jumping jack)/i.test(name)) {
    return mk('jumping_jack', 'none', {
      variant: /star/i.test(name) ? 'star' : /scissor/i.test(name) ? 'scissor' : 'default',
      tempoSec: 2.4,
    });
  }
  if (/(skater|walking high knees)/i.test(name)) {
    return mk('skater_hop', 'none', {
      variant: /high knee/i.test(name) ? 'high_knee' : 'default',
      tempoSec: 1.6,
    });
  }
  if (/treadmill/i.test(name)) {
    return mk('treadmill_walk', 'none', { tempoSec: 1.4 });
  }
  if (/cycle cross trainer|elliptical|\bstationary bike\b/i.test(name)) {
    return mk('elliptical', 'none', { tempoSec: 1.5 });
  }

  // 3. CHIN-UPS / PULL-UPS / INVERTED ROWS / DIPS / HANGING LEG RAISES
  if (/hanging|leg raise.*parallel/i.test(name) && !/lying/i.test(name)) {
    return mk('hanging_leg_raise', 'pullup_bar', { tempoSec: 2.8 });
  }
  if (/\b(?:chest )?dip\b|triceps dip/i.test(name)) {
    return mk('chest_dip', 'dip_bars', {
      variant: /tricep/i.test(name) ? 'close' : isWide ? 'wide' : 'default',
      tempoSec: 2.8,
    });
  }
  if (/inverted row/i.test(name)) {
    return mk('inverted_row', 'pullup_bar', { benchTiltRad: 0, tempoSec: 2.9 });
  }
  if (/pull[-\s]?up|chin[-\s]?up/i.test(name)) {
    return mk('pullup', 'pullup_bar', {
      reverseGrip: /chin|reverse|biceps/i.test(name),
      variant: /scapular/i.test(name) ? 'scapula' : isWide ? 'wide' : isClose ? 'close' : 'default',
      gripHalfWidth: isWide ? 0.42 : isClose ? 0.13 : 0.28,
      tempoSec: 3.1,
    });
  }

  // 4. PUSH-UPS
  if (/push[-\s]?up/i.test(name) && !/reverse push[-\s]?up/i.test(name)) {
    const variant = /diamond/i.test(name)
      ? 'close'
      : isClose
      ? 'close'
      : isWide
      ? 'wide'
      : /archer/i.test(name)
      ? 'archer'
      : /clock/i.test(name)
      ? 'clock'
      : /shoulder push[-\s]?up|shoulder tap/i.test(name)
      ? 'tap'
      : /plus/i.test(name)
      ? 'plus'
      : /scapula/i.test(name)
      ? 'scapula'
      : /hindu/i.test(name)
      ? 'hindu'
      : /lower arms|forearm/i.test(name)
      ? 'forearm'
      : 'default';
    return mk('pushup', 'none', {
      variant,
      gripHalfWidth:
        variant === 'close'
          ? 0.08
          : variant === 'wide'
          ? 0.43
          : variant === 'archer'
          ? 0.47
          : 0.27,
      tempoSec: variant === 'clock' ? 24.0 : variant === 'hindu' ? 3.8 : variant === 'plus' ? 3.4 : 2.9,
    });
  }
  if (/elbow lift - reverse push-up/i.test(name)) {
    return mk('back_extension', 'none', {
      variant: 'reverse_pushup',
      tempoSec: 2.9,
    });
  }
  if (/lower back curl|\bsphinx\b|upward facing dog|back extension/i.test(name)) {
    const variant = /sphinx/i.test(name)
      ? 'sphinx'
      : /upward facing dog/i.test(name)
      ? 'updog'
      : 'default';
    return mk('back_extension', isMachine ? 'bench' : 'none', {
      variant,
      seated: isMachine,
      tempoSec: 3.0,
    });
  }

  // 5. FOREARMS / WRIST CURLS
  if (/wrist|gripper/i.test(name) && !/shoulder/i.test(name)) {
    const p: PropMode = isCable
      ? 'cable_low'
      : isBar
      ? hasBench
        ? 'bench_barbell'
        : 'barbell'
      : isDb
      ? hasBench
        ? 'bench_dumbbells'
        : 'dumbbells'
      : 'none';
    return mk('wrist_curl', p, {
      benchTiltRad: 1.48,
      variant: /gripper/i.test(name) ? 'grip' : reverseGrip ? 'reverse' : 'default',
      tempoSec: 2.2,
    });
  }

  // 6. BICEPS & TRICEPS ISOLATIONS
  if (/(preacher|spider curl|concentration curl|scott)/i.test(name)) {
    const isOneArmCurl = /\b(one[\s-]arm|single[\s-]arm|concentration)\b/i.test(name);
    const isSpider = /spider/i.test(name);
    const p: PropMode = isCable
      ? 'cable_low'
      : isEz
      ? 'bench_ez_bar'
      : isBar
      ? 'bench_barbell'
      : isDb
      ? isStanding
        ? 'dumbbells'
        : 'bench_dumbbells'
      : 'bench';
    return mk(isStanding || isSpider ? 'bicep_curl' : 'preacher_curl', p, {
      seated: !isStanding && !isSpider,
      alternating: isOneArmCurl ? false : alternating,
      benchTiltRad: isSpider ? 0.58 : 1.32,
      variant: isSpider
        ? 'spider'
        : /concentration/i.test(name)
        ? 'concentration'
        : 'preacher',
      tempoSec: 2.7,
    });
  }
  if (/\bcurl\b/i.test(name) && !/leg curl|wrist curl|back curl/i.test(name)) {
    const isOneArmCurl = /\b(one[\s-]arm|single[\s-]arm)\b/i.test(name);
    const isZottman = /zottman/i.test(name);
    const isDrag = /\bdrag\b/i.test(name);
    const v = isZottman ? 'twist' : isDrag ? 'reverse' : isOneArmCurl ? 'single' : 'default';
    if (isCable) return mk('bicep_curl', 'cable_low', { alternating: isOneArmCurl ? false : alternating, seated: isSeated, benchTiltRad: isSeated ? 1.35 : 0, variant: v, tempoSec: 2.7 });
    if (isEz) return mk('bicep_curl', hasBench ? 'bench_ez_bar' : 'ez_bar', { benchTiltRad: isIncline ? 0.65 : 1.18, variant: v, tempoSec: 2.8 });
    if (isMachine) return mk('preacher_curl', 'bench', { seated: true, benchTiltRad: 1.35, variant: 'preacher', tempoSec: 2.8 });
    if (isBar) return mk('bicep_curl', hasBench ? 'bench_barbell' : 'barbell', { benchTiltRad: isIncline ? 0.65 : 1.18, variant: v, tempoSec: 2.8 });
    return mk('bicep_curl', hasBench ? 'bench_dumbbells' : 'dumbbells', {
      alternating: isOneArmCurl ? false : alternating,
      benchTiltRad: isIncline ? 0.65 : 1.25,
      variant: v,
      tempoSec: 2.7,
    });
  }
  if (/pushdown/i.test(name)) {
    return mk('tricep_pushdown', 'cable_high', { variant: /v[-\s]?bar/i.test(name) ? 'close' : 'default', tempoSec: 2.4 });
  }
  if (/kickback/i.test(name)) {
    return mk('tricep_kickback', isCable ? 'cable_low' : 'dumbbells', { tempoSec: 2.5 });
  }
  if (/skull|lying.*tricep|lying.*extension|french press|tricep.*extension|overhead.*tricep|seated triceps/i.test(name)) {
    if (isLying && !isSeated) {
      return mk('skull_crusher', isEz ? 'bench_ez_bar' : isBar ? 'bench_barbell' : 'bench_dumbbells', {
        benchTiltRad: isDecline ? -0.24 : 0,
        tempoSec: 2.9,
      });
    }
    return mk(
      'tricep_overhead',
      isCable
        ? 'cable_high'
        : isMachine
        ? 'bench'
        : isEz
        ? hasBench
          ? 'bench_ez_bar'
          : 'ez_bar'
        : isBar
        ? hasBench
          ? 'bench_barbell'
          : 'barbell'
        : isDb
        ? hasBench
          ? 'bench_dumbbells'
          : 'dumbbells'
        : 'none',
      {
        kneeling: isKneeling,
        seated: isSeated || isMachine,
        benchTiltRad: isMachine ? 1.32 : 1.22,
        tempoSec: 2.8,
      }
    );
  }

  // 6b. OVERHEAD / SHOULDER PRESSES (before generic incline/decline chest press match)
  if (/shoulder press|military press|overhead press|arnold press/i.test(name)) {
    const isOneArmPress = /\b(one[\s-]arm|single[\s-]arm)\b/i.test(name);
    const p: PropMode = isCable
      ? 'cable_low'
      : isBar
      ? hasBench || isSeated
        ? 'bench_barbell'
        : 'barbell'
      : hasBench || isSeated
      ? 'bench_dumbbells'
      : 'dumbbells';
    return mk('overhead_press', p, {
      benchTiltRad: 1.22,
      alternating: isOneArmPress ? false : alternating,
      variant: /arnold/i.test(name) ? 'arnold' : isOneArmPress ? 'single' : isWide ? 'wide' : 'default',
      tempoSec: 2.9,
    });
  }

  // 7. CHEST PRESS / FLY / PULLOVER / CABLE FLY
  if (/pullover/i.test(name)) {
    return mk(
      'pullover',
      isBar ? 'bench_barbell' : isEz ? 'bench_ez_bar' : 'bench_dumbbell_single',
      { benchTiltRad: 0, tempoSec: 3.1 }
    );
  }
  if (/cable.*(fly|crossover|cross-over)/i.test(name) && !/rear|revers/i.test(name)) {
    const isLowFly = isDecline || /low/i.test(name);
    const isMidFly = /middle/i.test(name);
    return mk('cable_fly', isLowFly ? 'cable_low' : 'cable_mid', {
      variant: isLowFly ? 'low' : isMidFly ? 'mid' : 'standing',
      tempoSec: 2.9,
    });
  }
  if (/\bfly\b/i.test(name) && !/rear|reverse|revers/i.test(name)) {
    if (isMachine) {
      return mk('bench_fly', 'lever_fly', {
        alternating: /one arm|single arm|alternate/i.test(name),
        seated: true,
        benchTiltRad: 1.18,
        tempoSec: 3.0,
      });
    }
    return mk('bench_fly', 'bench_dumbbells', {
      alternating: /one arm|single arm|alternate/i.test(name),
      seated: isSeated,
      benchTiltRad: isSeated ? 1.18 : isIncline ? 0.56 : 0,
      tempoSec: 3.0,
    });
  }
  if (/(bench press|chest press|close[-\s]?grip press|wide bench press|floor fly|(?:incline|decline|flat).*\bpress\b)/i.test(name)) {
    if (isCable) return mk('cable_fly', 'cable_mid', { variant: 'press', tempoSec: 2.8 });
    if (isMachine) {
      return mk('bench_press_db', 'lever_chest', {
        seated: isSeated || !isIncline,
        benchTiltRad: isIncline ? 0.58 : 1.15,
        tempoSec: 3.0,
      });
    }
    if (/\bsmith\b/i.test(name) || /\bsmith\b/i.test(eqRaw)) {
      return mk('bench_press_bar', 'smith_bench', {
        benchTiltRad: isDecline ? -0.26 : isIncline ? 0.58 : 0,
        tempoSec: 3.1,
      });
    }
    if (isDb) {
      return mk('bench_press_db', 'bench_dumbbells', { benchTiltRad: isDecline ? -0.24 : isIncline ? 0.58 : 0, tempoSec: 3.0 });
    }
    return mk('bench_press_bar', isEz ? 'bench_ez_bar' : 'bench_barbell', {
      benchTiltRad: isDecline ? -0.26 : isIncline ? 0.58 : 0,
      tempoSec: 3.1,
    });
  }

  // 8. BACK ROWS & PULLDOWNS & SHRUGS
  if (/pulldown/i.test(name)) {
    const isVBar = /v[-\s]?bar|close/i.test(name);
    return mk('lat_pulldown', 'cable_high', {
      variant: /straight arm/i.test(name) ? 'front' : isVBar ? 'close' : isWide ? 'wide' : 'default',
      standing: isStanding || /straight arm/i.test(name),
      gripHalfWidth: isVBar ? 0.075 : isWide ? 0.38 : 0.28,
      benchTiltRad: 0,
      tempoSec: 2.9,
    });
  }
  if (/shrug/i.test(name)) {
    return mk('shrug', isBar ? 'barbell' : isCable ? 'cable_low' : 'dumbbells', { tempoSec: 2.3 });
  }
  if (/seated.*row|low seated row|t bar row|t-bar row|lever.*row|cable.*high row/i.test(name) && !/rear delt|upright/i.test(name)) {
    const isTBar = /t[\s-]bar/i.test(name);
    const isHighRow = /high row/i.test(name);
    return mk('seated_row', 'cable_mid', {
      benchTiltRad: 0,
      gripHalfWidth: isWide ? 0.34 : 0.12,
      variant: isTBar ? 'tbar' : isHighRow ? 'high_row' : isWide ? 'wide' : 'default',
      tempoSec: 2.8,
    });
  }
  if (/\brow\b/i.test(name) && !/upright|rear delt/i.test(name)) {
    const isOneArmRow = /\b(one[\s-]arm|single[\s-]arm)\b/i.test(name);
    const isRotationalRow = /rotational|palm/i.test(name);
    if (isCable) return mk('seated_row', 'cable_mid', { benchTiltRad: 0, tempoSec: 2.8 });
    if (isBar) {
      return mk('bent_row_bar', hasBench && isIncline ? 'bench_barbell' : 'barbell', {
        benchTiltRad: isIncline ? 0.58 : 0,
        variant: /pendlay/i.test(name) ? 'low' : 'default',
        tempoSec: 2.8,
      });
    }
    if (isDb) {
      return mk('bent_row_db', hasBench ? 'bench_dumbbells' : 'dumbbells', {
        benchTiltRad: isIncline ? 0.58 : 0,
        variant: isOneArmRow ? 'single' : isRotationalRow ? 'twist' : 'default',
        tempoSec: 2.7,
      });
    }
    return mk('bent_row_db', 'row_pole', {
      standing: true,
      gripHalfWidth: isClose ? 0.042 : 0.25,
      tempoSec: 2.7,
    });
  }

  // 9. SHOULDERS: PRESSES, LATERAL/FRONT/REAR RAISES, UPRIGHT ROW
  if (/cuban press/i.test(name)) {
    return mk('overhead_press', isBar ? 'barbell' : 'dumbbells', {
      variant: 'cuban',
      tempoSec: 3.4,
    });
  }
  if (/shoulder press|military press|overhead press|arnold press/i.test(name)) {
    const isOneArmPress = /\b(one[\s-]arm|single[\s-]arm)\b/i.test(name);
    const p: PropMode = isCable
      ? 'cable_low'
      : isBar
      ? hasBench || isSeated
        ? 'bench_barbell'
        : 'barbell'
      : hasBench || isSeated
      ? 'bench_dumbbells'
      : 'dumbbells';
    return mk('overhead_press', p, {
      benchTiltRad: 1.22,
      alternating: isOneArmPress ? false : alternating,
      variant: /arnold/i.test(name) ? 'arnold' : isOneArmPress ? 'single' : isWide ? 'wide' : 'default',
      tempoSec: 2.9,
    });
  }
  if (/rear.*(fly|raise|row|delt)|reverse.*fly|revers.*fly/i.test(name)) {
    return mk('rear_delt_fly', isCable ? 'cable_mid' : isBar ? 'barbell' : hasBench ? 'bench_dumbbells' : 'dumbbells', {
      seated: isSeated || isMachine,
      standing: isCable,
      gripHalfWidth: isWide || isBar ? 0.38 : 0.24,
      benchTiltRad: isSeated || isMachine ? 1.18 : 0.65,
      tempoSec: 2.7,
    });
  }
  if (/upright row/i.test(name)) {
    return mk('upright_row', isCable ? 'cable_low' : isBar ? 'barbell' : 'dumbbells', { tempoSec: 2.6 });
  }
  if (/lateral raise/i.test(name)) {
    return mk('lateral_raise', isCable ? 'cable_low' : isMachine ? 'bench' : hasBench || isSeated ? 'bench_dumbbells' : 'dumbbells', {
      seated: isMachine || isSeated,
      benchTiltRad: 1.15,
      tempoSec: 2.6,
    });
  }
  if (/front raise/i.test(name)) {
    return mk('front_raise', isCable ? 'cable_low' : isBar ? 'barbell' : hasBench || isSeated ? 'bench_dumbbells' : 'dumbbells', {
      seated: isSeated,
      benchTiltRad: 1.15,
      tempoSec: 2.6,
    });
  }

  // 10. LEGS: SQUAT, LUNGE, DEADLIFT, BRIDGE, LEG PRESS/EXT/CURL, HIP, CALVES
  if (/side plank|side bridge/i.test(name)) {
    return mk('side_plank', 'none', {
      variant: /hip abduction|hip adduction/i.test(name) ? 'abduction' : 'default',
      tempoSec: 3.0,
    });
  }
  if (/leg press/i.test(name)) {
    return mk('leg_press', 'bench', { benchTiltRad: 0.85, tempoSec: 3.1 });
  }
  if (/leg extension/i.test(name)) {
    return mk('leg_extension', 'bench', { benchTiltRad: 1.48, tempoSec: 2.7 });
  }
  if (/leg curl|glute-ham/i.test(name)) {
    const isGhr = /glute-ham|inverse leg curl/i.test(name);
    return mk('leg_curl', isSeated ? 'bench' : 'none', {
      benchTiltRad: 1.48,
      variant: isGhr ? 'ghr' : 'default',
      tempoSec: 2.8,
    });
  }
  if (/calf|calves/i.test(name)) {
    if (isSeated) {
      return mk('calf_raise_seated', isDb ? 'bench_dumbbells' : 'bench', { benchTiltRad: 1.48, tempoSec: 2.2 });
    }
    return mk(
      'calf_raise_standing',
      isBar ? 'barbell' : isDb ? 'dumbbells' : isCable ? 'cable_low' : 'none',
      {
        variant: /donkey/i.test(name)
          ? 'donkey'
          : /single leg|one leg|standing leg calf/i.test(name)
          ? 'single'
          : 'default',
        tempoSec: 2.2,
      }
    );
  }
  if (/hip abduction|hip adduction|hip extension/i.test(name)) {
    return mk('hip_abduction', isCable ? 'cable_low' : isSeated ? 'bench' : 'none', {
      benchTiltRad: 1.48,
      variant: /extension/i.test(name)
        ? 'extension'
        : /adduction/i.test(name)
        ? 'adduction'
        : 'abduction',
      tempoSec: 2.5,
    });
  }
  if (/flutter kick/i.test(name)) {
    return mk('reverse_crunch', 'none', { variant: 'flutter', tempoSec: 2.0 });
  }
  if (/reverse crunch|butt-?ups|leg-hip raise/i.test(name)) {
    return mk('reverse_crunch', 'none', { tempoSec: 2.6 });
  }
  if (/glute bridge|bridge|hip raise|pelvic tilt/i.test(name)) {
    return mk('glute_bridge', isBar ? 'barbell' : 'none', {
      variant: /march|outstretched|single leg/i.test(name) ? 'march' : 'default',
      tempoSec: 2.8,
    });
  }
  if (/deadlift|good morning|rack pull/i.test(name)) {
    return mk('deadlift', isBar ? 'barbell' : isDb ? 'dumbbells' : 'none', {
      variant: /sumo/i.test(name) ? 'sumo' : /single leg|one leg/i.test(name) ? 'single_leg' : 'default',
      tempoSec: 3.3,
    });
  }
  if (/split squat|one leg squat|pistol|single leg squat/i.test(name)) {
    const isPistol = /pistol|one leg squat|single leg squat/i.test(name);
    return mk('split_squat', isBar ? 'barbell' : isDb ? 'dumbbells' : 'none', {
      variant: isPistol ? 'pistol' : 'default',
      alternating: isPistol ? false : alternating,
      tempoSec: 3.0,
    });
  }
  if (/lunge|curtsey/i.test(name)) {
    return mk('lunge', isBar ? 'barbell' : isDb ? 'dumbbells' : 'none', {
      variant: /curtsey/i.test(name) ? 'curtsey' : /jump/i.test(name) ? 'jump' : 'default',
      tempoSec: 2.9,
    });
  }
  if (/farmers walk/i.test(name)) {
    return mk('squat', 'dumbbells', { variant: 'farmers', tempoSec: 2.0 });
  }
  if (/squat/i.test(name)) {
    const isGoblet = /goblet/i.test(name);
    return mk('squat', isBar ? 'barbell' : isDb || isGoblet ? 'dumbbells' : 'none', {
      variant: /front/i.test(name) ? 'front' : /overhead/i.test(name) ? 'overhead' : isGoblet ? 'goblet' : 'default',
      tempoSec: 3.1,
    });
  }

  // 11. CORE / ABS
  if (/side plank/i.test(name)) {
    return mk('side_plank', 'none', { tempoSec: 3.2 });
  }
  if (/plank|shoulder tap|reverse plank/i.test(name)) {
    const variant = /reverse/i.test(name)
      ? 'reverse'
      : /tap/i.test(name)
      ? 'tap'
      : /twist/i.test(name)
      ? 'twist'
      : 'default';
    return mk('plank', 'none', {
      variant,
      tempoSec: 2.4,
    });
  }
  if (/russian twist|cable twist/i.test(name)) {
    return mk('russian_twist', isCable ? 'cable_mid' : 'none', {
      standing: isStanding || isCable,
      tempoSec: 2.2,
    });
  }
  if (/side bend/i.test(name)) {
    return mk('side_bend', isDb ? 'dumbbells' : 'none', { tempoSec: 2.6 });
  }
  if (/flutter kick/i.test(name)) {
    return mk('reverse_crunch', 'none', { variant: 'flutter', tempoSec: 2.0 });
  }
  if (/reverse crunch|butt-?ups|leg-hip raise/i.test(name)) {
    return mk('reverse_crunch', 'none', { tempoSec: 2.6 });
  }
  if (/(cable.*crunch|kneeling crunch|lever seated crunch)/i.test(name)) {
    return mk('cable_crunch', isMachine ? 'bench' : 'cable_high', {
      benchTiltRad: 1.15,
      standing: isStanding,
      tempoSec: 2.7,
    });
  }
  if (/crunch|sit[-\s]?up|air bike|dead bug|heel toucher|jackknife|l-sit|v-sit/i.test(name)) {
    const variant = /air bike/i.test(name)
      ? 'bicycle'
      : /dead bug/i.test(name)
      ? 'dead_bug'
      : /l-sit/i.test(name)
      ? 'lsit'
      : /v-sit/i.test(name)
      ? 'vsit'
      : /jackknife/i.test(name)
      ? 'jackknife'
      : /heel toucher/i.test(name)
      ? 'heel_touch'
      : /hands overhead/i.test(name)
      ? 'overhead'
      : /cross body|oblique/i.test(name)
      ? 'oblique'
      : /tuck/i.test(name)
      ? 'tuck'
      : /arms on chest/i.test(name)
      ? 'arms_chest'
      : /sit[-\s]?up/i.test(name)
      ? 'situp'
      : 'default';
    return mk('crunch', isDecline ? 'bench' : 'none', {
      benchTiltRad: isDecline ? -0.28 : 0,
      seated: variant === 'lsit' || variant === 'vsit' ? false : isSeated,
      variant,
      tempoSec: 2.6,
    });
  }

  // Fallback by movement pattern / body part (ensures zero unmapped entries)
  return mk('squat', isBar ? 'barbell' : isDb ? 'dumbbells' : 'none');
}

const SPEC_BY_SOURCE_ID = new Map<string, ExerciseMotionSpec>();
const SPEC_BY_NAME = new Map<string, ExerciseMotionSpec>();

for (const row of CATALOG_ENTRIES) {
  const spec = classifyExercise(
    row.sourceId,
    row.name,
    row.equipment,
    row.supportEquipment,
    row.position,
    row.isUnilateral
  );
  SPEC_BY_SOURCE_ID.set(row.sourceId.toLowerCase(), spec);
  SPEC_BY_NAME.set(row.name.toLowerCase(), spec);
}

// Preserve explicit 3d_* showcase IDs cleanly
SPEC_BY_SOURCE_ID.set('3d_pushups', classifyExercise('0662', 'push-up', 'body weight', [], 'lying'));
SPEC_BY_SOURCE_ID.set(
  '3d_diamond_pushups',
  classifyExercise('0283', 'diamond push-up', 'body weight', [], 'lying')
);
SPEC_BY_SOURCE_ID.set(
  '3d_bench_press',
  classifyExercise('0025', 'barbell bench press', 'barbell', ['bench', 'squat rack'], 'lying')
);
SPEC_BY_SOURCE_ID.set(
  '3d_squats',
  classifyExercise('1685', 'squat to overhead reach', 'body weight', [], 'standing')
);

export function getAllCuratedMotionSpecs(): ExerciseMotionSpec[] {
  return CATALOG_ENTRIES.map((r) => SPEC_BY_SOURCE_ID.get(r.sourceId.toLowerCase())!);
}

export function resolveExerciseMotionSpec(title?: string, sourceId?: string): ExerciseMotionSpec {
  const id = (sourceId || '').trim().toLowerCase();
  if (id && SPEC_BY_SOURCE_ID.has(id)) {
    return SPEC_BY_SOURCE_ID.get(id)!;
  }
  const cleanTitle = (title || '').trim().toLowerCase();
  if (cleanTitle && SPEC_BY_NAME.has(cleanTitle)) {
    return SPEC_BY_NAME.get(cleanTitle)!;
  }
  // Fuzzy title match into catalog before generic rule classification
  for (const row of CATALOG_ENTRIES) {
    if (cleanTitle && (cleanTitle === row.name.toLowerCase() || cleanTitle.includes(row.name.toLowerCase()))) {
      return SPEC_BY_SOURCE_ID.get(row.sourceId.toLowerCase())!;
    }
  }
  if (!cleanTitle) {
    return SPEC_BY_SOURCE_ID.get('1685')!;
  }
  return classifyExercise(id || 'custom', title || 'Squats');
}

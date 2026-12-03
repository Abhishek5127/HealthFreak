import fs from 'fs';
import path from 'path';

export const DEFAULT_DATASET_ROOT = 'C:\\Users\\itzab\\Desktop\\HealthFreakExcercises\\exercises-dataset';

export const ALLOWED_GOALS = [
  'weight_gain',
  'weight_loss',
  'weight_management',
  'metabolic_fitness',
  'energy_vitality',
] as const;
export type AllowedGoal = (typeof ALLOWED_GOALS)[number];

export const ALLOWED_MOODS = [
  'Low Energy',
  'Tense',
  'Calm',
  'Balanced',
  'Energized',
] as const;
export type AllowedMood = (typeof ALLOWED_MOODS)[number];

export const ALLOWED_CAUTION_AREAS = [
  'neck',
  'shoulder',
  'elbow',
  'wrist',
  'lower_back',
  'hip',
  'knee',
  'ankle',
] as const;
export type CautionArea = (typeof ALLOWED_CAUTION_AREAS)[number];

export interface RawExerciseRecord {
  id: string;
  name: string;
  category: string;
  body_part: string;
  equipment: string;
  instructions: Record<string, string>;
  instruction_steps: Record<string, string[]>;
  muscle_group: string;
  secondary_muscles: string[];
  target: string;
  media_id: string;
  image: string;
  gif_url: string;
  attribution: string;
  created_at: string;
}

export interface DatasetValidationReport {
  totalRecords: number;
  missingGifs: Array<{ id: string; gif_url: string }>;
  orphanGifs: string[];
  missingImages: Array<{ id: string; image: string }>;
  orphanImages: string[];
  duplicateIds: string[];
  duplicateNames: Array<{ name: string; ids: string[] }>;
}

export function loadAndValidateDataset(datasetRoot = DEFAULT_DATASET_ROOT): {
  records: RawExerciseRecord[];
  report: DatasetValidationReport;
} {
  const jsonPath = path.join(datasetRoot, 'data', 'exercises.json');
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Missing exercises.json at ${jsonPath}`);
  }
  const records = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as RawExerciseRecord[];
  const videosDir = path.join(datasetRoot, 'videos');
  const imagesDir = path.join(datasetRoot, 'images');

  const gifFiles = new Set(fs.existsSync(videosDir) ? fs.readdirSync(videosDir) : []);
  const imgFiles = new Set(fs.existsSync(imagesDir) ? fs.readdirSync(imagesDir) : []);

  const refGifs = new Set<string>();
  const refImgs = new Set<string>();
  const missingGifs: Array<{ id: string; gif_url: string }> = [];
  const missingImages: Array<{ id: string; image: string }> = [];
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const nameToIds = new Map<string, string[]>();

  for (const r of records) {
    if (seenIds.has(r.id)) duplicateIds.push(r.id);
    seenIds.add(r.id);

    const normName = String(r.name || '').trim().toLowerCase();
    nameToIds.set(normName, [...(nameToIds.get(normName) || []), r.id]);

    const gifBase = path.basename(r.gif_url || '');
    if (!gifBase || !gifFiles.has(gifBase)) {
      missingGifs.push({ id: r.id, gif_url: r.gif_url });
    } else {
      refGifs.add(gifBase);
    }

    const imgBase = path.basename(r.image || '');
    if (!imgBase || !imgFiles.has(imgBase)) {
      missingImages.push({ id: r.id, image: r.image });
    } else {
      refImgs.add(imgBase);
    }
  }

  const orphanGifs = [...gifFiles].filter((f) => !refGifs.has(f));
  const orphanImages = [...imgFiles].filter((f) => !refImgs.has(f));
  const duplicateNames = [...nameToIds.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([name, ids]) => ({ name, ids }));

  return {
    records,
    report: {
      totalRecords: records.length,
      missingGifs,
      orphanGifs,
      missingImages,
      orphanImages,
      duplicateIds,
      duplicateNames,
    },
  };
}

export function slugifyName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

export function buildSlugMap(records: RawExerciseRecord[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const r of records) {
    const base = slugifyName(r.name);
    counts.set(base, (counts.get(base) || 0) + 1);
  }
  const map = new Map<string, string>();
  const used = new Set<string>();
  for (const r of records) {
    const base = slugifyName(r.name);
    let slug = (counts.get(base) || 0) > 1 ? `${base}-${r.id}` : base;
    if (used.has(slug)) {
      slug = `${base}-${r.id}`;
    }
    used.add(slug);
    map.set(r.id, slug);
  }
  return map;
}

export interface DeterministicEquipmentRuleResult {
  requires_equipment: boolean;
  support_equipment: string[];
  machine_name: string | null;
  location: 'home' | 'gym' | 'both';
  rule_needs_review: boolean;
  rule_review_reason: string | null;
}

const GYM_MACHINES = new Set([
  'cable',
  'leverage machine',
  'smith machine',
  'sled machine',
  'upper body ergometer',
  'skierg machine',
  'stationary bike',
  'elliptical machine',
  'stepmill machine',
]);

const GYM_FREE_WEIGHTS_AND_HEAVY = new Set([
  'barbell',
  'ez barbell',
  'olympic barbell',
  'trap bar',
  'hammer',
  'tire',
]);

const HOME_AND_GYM_EQUIPMENT = new Set([
  'dumbbell',
  'band',
  'resistance band',
  'kettlebell',
  'stability ball',
  'medicine ball',
  'roller',
  'wheel roller',
  'bosu ball',
]);

// Equipment that does NOT require equipment beyond floor/wall when used alone
const NO_EQUIPMENT_SURFACES = new Set(['floor', 'wall', 'mat']);

export function detectMachineName(rec: RawExerciseRecord): string | null {
  const eq = rec.equipment.toLowerCase().trim();
  const n = rec.name.toLowerCase();

  if (eq === 'stationary bike') return 'stationary bike';
  if (eq === 'elliptical machine') return 'elliptical';
  if (eq === 'stepmill machine') return 'stepmill';
  if (eq === 'skierg machine') return 'skierg';
  if (eq === 'upper body ergometer') return 'upper body ergometer';

  const machinePatterns: Array<[RegExp, string]> = [
    [/\bleg press\b/i, 'leg press'],
    [/\blat pull[- ]?down\b|\bpulldown\b/i, 'lat pulldown'],
    [/\bpec deck\b|\bbutterfly\b/i, 'pec deck'],
    [/\bsmith\b/i, 'smith machine'],
    [/\bhack squat\b/i, 'hack squat'],
    [/\bchest press\b/i, 'chest press'],
    [/\bshoulder press\b|\bmilitary press\b/i, 'shoulder press machine'],
    [/\bleg extension\b/i, 'leg extension machine'],
    [/\bleg curl\b/i, 'leg curl machine'],
    [/\bcalf raise\b/i, 'calf raise machine'],
    [/\bseated row\b|\blow row\b|\bhigh row\b/i, 'cable row'],
    [/\bcable crossover\b/i, 'cable crossover'],
    [/\bpreacher curl\b/i, 'preacher curl'],
    [/\btriceps (extension|pushdown|pressdown|dip)\b/i, 'cable pushdown'],
    [/\bhip (abduction|adduction)\b/i, 'hip abduction/adduction machine'],
    [/\bhyperextension\b|\bback extension\b/i, 'hyperextension bench'],
    [/\bassisted\b.*\b(dip|pull|chin)\b/i, 'assisted pull-up/dip machine'],
  ];

  if (GYM_MACHINES.has(eq) || eq === 'assisted') {
    for (const [re, label] of machinePatterns) {
      if (re.test(n)) return label;
    }
    if (eq === 'cable') return 'cable station';
    if (eq === 'leverage machine') return 'leverage machine';
    if (eq === 'smith machine') return 'smith machine';
    if (eq === 'sled machine') return 'sled machine';
  }

  return null;
}

export function detectSupportEquipment(rec: RawExerciseRecord): string[] {
  const eq = rec.equipment.toLowerCase().trim();
  const n = rec.name.toLowerCase();
  const steps = (rec.instruction_steps?.en || []).join(' ').toLowerCase();
  const text = `${n} ${steps}`;
  const support = new Set<string>();

  // Hanging / pull-up / chin-up bar clues (for bodyweight / weighted / assisted / band)
  if (
    /\b(pull[- ]?up|chin[- ]?up|pullup|chinup|muscle[- ]?up|hanging\b|toes[- ]to[- ]bar|windshield wiper|skin the cat|front lever|back lever|iron cross)\b/i.test(n) ||
    /\b(pull[- ]?up bar|chin[- ]?up bar|overhead bar|grab the bar|hang from (?:a |the )?bar)\b/i.test(steps)
  ) {
    if (!/\b(band|dumbbell|barbell|cable|lever|smith)\b/i.test(n) || /\b(pull[- ]?up|chin[- ]?up|hanging)\b/i.test(n)) {
      support.add('pull-up bar');
    }
  }

  // Parallel bars / dip station / captain's chair / glute-ham / roman chair
  if (/\b(parallel bar|dip bar|dip station|dip cage|captain'?s chair|roman chair|power tower|vertical knee raise)\b/i.test(text) || /\bdips?\b/i.test(n)) {
    if (/\bbench dip\b/i.test(n)) {
      support.add('bench');
    } else if (!/\bfloor\b|\bpush[- ]?up\b/i.test(n) && /\b(dip|dips)\b/i.test(n)) {
      support.add('dip bars');
    }
  }

  // Weight bench / flat bench / incline bench / preacher bench
  if (
    (/\bbench\b/i.test(n) && !/\bbenchmark\b/i.test(n)) ||
    /\b(on (?:a |an |the )?(?:flat |incline |decline |weight |preacher )?bench|lie on (?:a |the )?bench|sit on (?:a |the )?bench)\b/i.test(steps)
  ) {
    support.add('bench');
  }

  // Chair
  if (/\bchair\b/i.test(n) || /\b(on (?:a |the )?(?:sturdy )?chair|sit on (?:a |the )?chair|hands on (?:a |the )?chair)\b/i.test(steps)) {
    support.add('chair');
  }

  // Box / elevated step / platform (exclude walking steps or step forward/back cues)
  if (
    /\b(box jump|step[- ]?up|onto (?:a |the )?(?:box|step|platform)|plyo box|aerobic step|elevated platform)\b/i.test(text) ||
    (/\bbox\b/i.test(n) && !/\bshadow box/i.test(n))
  ) {
    support.add('box');
  }

  // Suspension trainer / gymnastics rings
  if (/\b(trx|suspension trainer|gymnastic rings|rings)\b/i.test(text)) {
    support.add('suspension straps');
  }

  // Towel
  if (/\btowel\b/i.test(text)) {
    support.add('towel');
  }

  // Wall (does NOT trigger requires_equipment = true per Fix 1, but helpful support metadata)
  if (/\bwall\b/i.test(n) || /\bagainst (?:a |the )?wall\b/i.test(steps)) {
    support.add('wall');
  }

  // Squat rack / barbell rack
  if (GYM_FREE_WEIGHTS_AND_HEAVY.has(eq) && /\b(rack|squat)\b/i.test(text) && /\b(squat|bench press|military press|rack pull)\b/i.test(n)) {
    support.add('squat rack');
  }

  return [...support];
}

export function applyDeterministicRules(rec: RawExerciseRecord): DeterministicEquipmentRuleResult {
  const eq = rec.equipment.toLowerCase().trim();
  const n = rec.name.toLowerCase();
  const steps = (rec.instruction_steps?.en || []).join(' ').toLowerCase();
  const support = detectSupportEquipment(rec);
  const machineName = detectMachineName(rec);

  let location: 'home' | 'gym' | 'both' = 'both';
  let requiresEquipment = true;
  let needsReview = false;
  let reviewReason: string | null = null;

  if (eq === 'body weight') {
    const nonFloorSupport = support.filter((s) => !NO_EQUIPMENT_SURFACES.has(s));
    requiresEquipment = nonFloorSupport.length > 0;
    if (
      support.includes('dip bars') ||
      /\b(roman chair|glute[- ]?ham|hyperextension|dip cage|gymnastic)\b/i.test(`${n} ${steps}`)
    ) {
      location = 'gym';
    } else {
      location = 'both';
    }
  } else if (HOME_AND_GYM_EQUIPMENT.has(eq)) {
    requiresEquipment = true;
    // Heavy gym bench/rack combos with dumbbell/kettlebell stay 'both' unless explicitly needing gym-only machine
    location = /\b(preacher bench|smith|cable)\b/i.test(`${n} ${steps}`) ? 'gym' : 'both';
  } else if (GYM_MACHINES.has(eq) || GYM_FREE_WEIGHTS_AND_HEAVY.has(eq)) {
    requiresEquipment = true;
    location = 'gym';
  } else if (eq === 'weighted') {
    requiresEquipment = true;
    if (
      support.includes('dip bars') ||
      support.includes('bench') ||
      /\b(barbell|plate|belt|dip cage|hyperextension)\b/i.test(`${n} ${steps}`)
    ) {
      location = 'gym';
    } else {
      location = 'both';
    }
  } else if (eq === 'assisted') {
    if (/\b(machine|leverage|pin|weight stack|lever|pulldown|dip|chin|pull[- ]?up)\b/i.test(`${n} ${steps}`)) {
      requiresEquipment = true;
      location = 'gym';
    } else if (/\b(towel|band|chair|bench|ball)\b/i.test(`${n} ${steps}`)) {
      requiresEquipment = true;
      location = 'both';
    } else if (/\bpartner\b/i.test(`${n} ${steps}`)) {
      requiresEquipment = true; // needs partner beyond floor/wall
      support.push('partner');
      location = 'both';
    } else {
      requiresEquipment = true;
      location = 'gym';
      needsReview = true;
      reviewReason = 'Assisted exercise equipment/setting ambiguous';
    }
  } else if (eq === 'rope') {
    requiresEquipment = true;
    if (/\bbattling rope/i.test(`${n} ${steps}`)) {
      location = 'gym';
    } else {
      location = 'both';
    }
  } else {
    requiresEquipment = true;
    location = 'both';
    needsReview = true;
    reviewReason = `Unrecognized source equipment: ${rec.equipment}`;
  }

  return {
    requires_equipment: requiresEquipment,
    support_equipment: [...new Set(support)],
    machine_name: machineName,
    location,
    rule_needs_review: needsReview,
    rule_review_reason: reviewReason,
  };
}

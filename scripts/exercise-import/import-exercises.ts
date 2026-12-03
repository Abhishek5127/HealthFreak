import fs from 'fs';
import path from 'path';
import { Pool, createClient, loadServerEnv } from './deps';
import {
  DEFAULT_DATASET_ROOT,
  RawExerciseRecord,
  applyDeterministicRules,
  buildSlugMap,
  loadAndValidateDataset,
} from './rules';
import { SEARCH_ALIAS_SEEDS } from './search-aliases';
import {
  AiExerciseTag,
  loadTagCache,
  loadUsageLedger,
  tagExercisesWithGemini,
} from './ai-tagger';

const BUCKET_NAME = 'exercise-media';
const LOGS_DIR = path.resolve(__dirname, 'logs');
const NEEDS_REVIEW_CSV_PATH = path.join(LOGS_DIR, 'needs_review.csv');
const UPLOAD_ERROR_LOG_PATH = path.join(LOGS_DIR, 'upload-errors.log');

interface CliOptions {
  dryRun: boolean;
  limit: number | null;
  pilot: boolean;
  skipAi: boolean;
  forceRetag: boolean;
  skipMedia: boolean;
  exportReviewCsv: boolean;
  concurrency: number;
  datasetRoot: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    dryRun: false,
    limit: null,
    pilot: false,
    skipAi: false,
    forceRetag: false,
    skipMedia: false,
    exportReviewCsv: false,
    concurrency: 8,
    datasetRoot: DEFAULT_DATASET_ROOT,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--pilot') opts.pilot = true;
    else if (a === '--skip-ai') opts.skipAi = true;
    else if (a === '--force-retag') opts.forceRetag = true;
    else if (a === '--skip-media') opts.skipMedia = true;
    else if (a === '--export-review-csv') opts.exportReviewCsv = true;
    else if (a === '--limit' && argv[i + 1]) opts.limit = parseInt(argv[++i], 10);
    else if (a === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, parseInt(argv[++i], 10));
    else if (a === '--dataset' && argv[i + 1]) opts.datasetRoot = argv[++i];
  }
  return opts;
}

/**
 * Selects a balanced 30-exercise pilot spanning diverse body_parts, equipment,
 * machines, bodyweight-floor/wall vs bodyweight-with-support (pull-ups, dips, bench).
 */
export function selectPilotRecords(records: RawExerciseRecord[]): RawExerciseRecord[] {
  const chosen = new Map<string, RawExerciseRecord>();
  const addMatch = (predicate: (r: RawExerciseRecord) => boolean) => {
    const match = records.find((r) => !chosen.has(r.id) && predicate(r));
    if (match) chosen.set(match.id, match);
  };

  // Explicit edge-case checks first
  addMatch((r) => /pull[- ]?up/i.test(r.name) && r.equipment === 'body weight');
  addMatch((r) => /chin[- ]?up/i.test(r.name) && r.equipment === 'body weight');
  addMatch((r) => /bench dip/i.test(r.name) && r.equipment === 'body weight');
  addMatch((r) => /wall/i.test(r.name) && r.equipment === 'body weight');
  addMatch((r) => /push-up/i.test(r.name) && r.equipment === 'body weight' && !/wall|bench|ball/i.test(r.name));
  addMatch((r) => r.target === 'biceps' && r.equipment === 'dumbbell');
  addMatch((r) => r.target === 'triceps' && r.equipment === 'dumbbell');
  addMatch((r) => /leg press/i.test(r.name));
  addMatch((r) => /lat pulldown|lat pull[- ]?down/i.test(r.name));
  addMatch((r) => r.equipment === 'smith machine');
  addMatch((r) => r.equipment === 'cable' && r.body_part === 'chest');
  addMatch((r) => r.equipment === 'barbell' && /squat/i.test(r.name));
  addMatch((r) => r.equipment === 'barbell' && /deadlift/i.test(r.name));
  addMatch((r) => r.equipment === 'kettlebell');
  addMatch((r) => r.equipment === 'band');
  addMatch((r) => r.equipment === 'stability ball');
  addMatch((r) => r.equipment === 'leverage machine');
  addMatch((r) => r.equipment === 'assisted');
  addMatch((r) => r.equipment === 'weighted');
  addMatch((r) => r.equipment === 'medicine ball');
  addMatch((r) => r.equipment === 'stationary bike');
  addMatch((r) => r.body_part === 'neck');
  addMatch((r) => r.body_part === 'cardio' && r.equipment === 'body weight');
  addMatch((r) => r.body_part === 'waist' && r.equipment === 'body weight');
  addMatch((r) => r.body_part === 'lower legs');
  addMatch((r) => r.body_part === 'lower arms');
  addMatch((r) => r.body_part === 'shoulders' && r.equipment === 'dumbbell');
  addMatch((r) => r.body_part === 'upper legs' && r.equipment === 'body weight');
  addMatch((r) => /jump/i.test(r.name) && r.equipment === 'body weight');
  addMatch((r) => r.equipment === 'rope');

  // Top up to 30 if any criterion matched fewer
  for (const r of records) {
    if (chosen.size >= 30) break;
    if (!chosen.has(r.id)) chosen.set(r.id, r);
  }
  return [...chosen.values()].slice(0, 30);
}

const FLOOR_OR_WALL = new Set(['floor', 'wall', 'mat']);

export function mergeRuleAndAiRecord(
  rec: RawExerciseRecord,
  slug: string,
  tag: AiExerciseTag
) {
  const rule = applyDeterministicRules(rec);
  const primaryEq = rec.equipment.toLowerCase().trim();
  const combinedSupport = [
    ...new Set([
      ...rule.support_equipment,
      ...(tag.support_equipment_extra || [])
        .map((s: string) => s.toLowerCase().trim())
        .filter((s: string) => Boolean(s) && s !== primaryEq),
    ]),
  ];

  // Fix 1: requires_equipment = true whenever an exercise needs anything beyond floor or wall
  const hasNonFloorSupport = combinedSupport.some((s) => !FLOOR_OR_WALL.has(s));
  const nameNeedsExtra =
    /\b(pull[- ]?up|chin[- ]?up|bench|chair|box|towel)\b/i.test(rec.name) &&
    !/\bshadow box\b/i.test(rec.name) &&
    !/\bwall\b/i.test(rec.name);
  const requiresEquipment =
    rule.requires_equipment ||
    hasNonFloorSupport ||
    nameNeedsExtra;

  let location = rule.location;
  if (combinedSupport.includes('dip bars') || combinedSupport.includes('squat rack')) {
    location = 'gym';
  }

  const machineName = rule.machine_name || tag.machine_name_hint || null;
  const needsReview = Boolean(tag.needs_review || rule.rule_needs_review);
  const reviewReason =
    tag.review_reason ||
    rule.rule_review_reason ||
    (needsReview ? 'Flagged for review' : null);

  return {
    source_id: rec.id,
    name: rec.name,
    slug,
    body_part: rec.body_part,
    target_muscle: rec.target,
    muscle_group: rec.muscle_group || null,
    secondary_muscles: (rec.secondary_muscles || []).map((m) => m.toLowerCase().trim()),
    equipment: rec.equipment,
    instructions_en: rec.instructions?.en || (rec.instruction_steps?.en || []).join(' '),
    instructions_hi: rec.instructions?.hi || (rec.instruction_steps?.hi || []).join(' '),
    steps_en: rec.instruction_steps?.en || [],
    steps_hi: rec.instruction_steps?.hi || [],
    gif_path: rec.gif_url,     // e.g. videos/0001-2gPfomN.gif
    thumb_path: rec.image,     // e.g. images/0001-2gPfomN.jpg
    attribution: rec.attribution || '© Gym visual — https://gymvisual.com/',
    requires_equipment: requiresEquipment,
    support_equipment: combinedSupport,
    machine_name: machineName,
    location,
    difficulty: tag.difficulty,
    exercise_type: tag.exercise_type,
    mechanic: tag.mechanic,
    movement_pattern: tag.movement_pattern,
    position: tag.position,
    is_unilateral: tag.is_unilateral,
    impact_level: tag.impact_level,
    intensity: tag.intensity,
    space_needed: tag.space_needed,
    is_quiet: tag.is_quiet,
    goal_tags: tag.goal_tags,
    mood_tags: tag.mood_tags,
    caution_areas: tag.caution_areas,
    default_sets: tag.default_sets,
    default_reps: tag.default_reps,
    default_duration_sec: tag.default_duration_sec,
    rest_sec: tag.rest_sec,
    met_estimate: tag.met_estimate,
    tag_source: 'ai',
    needs_review: needsReview,
    review_reason: reviewReason,
    // Skip exercises flagged needs_review from active user flows
    is_active: !needsReview,
  };
}

async function listAllBucketFolderFiles(
  supabase: any,
  folder: string
): Promise<Set<string>> {
  const existing = new Set<string>();
  let offset = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabase.storage.from(BUCKET_NAME).list(folder, {
      limit: pageSize,
      offset,
    });
    if (error) throw new Error(`Failed listing ${BUCKET_NAME}/${folder}: ${error.message}`);
    if (!data || data.length === 0) break;
    for (const item of data) {
      if (item.name) existing.add(`${folder}/${item.name}`);
    }
    if (data.length < pageSize) break;
    offset += pageSize;
  }
  return existing;
}

async function uploadMediaWithConcurrency(params: {
  supabase: any;
  datasetRoot: string;
  records: RawExerciseRecord[];
  concurrency: number;
}): Promise<{ uploaded: number; skipped: number; failed: number }> {
  const { supabase, datasetRoot, records, concurrency } = params;
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  // Ensure private bucket exists
  const { data: buckets, error: listErr } = await supabase.storage.listBuckets();
  if (listErr) throw listErr;
  if (!(buckets || []).some((b: any) => b.name === BUCKET_NAME)) {
    const { error } = await supabase.storage.createBucket(BUCKET_NAME, {
      public: false,
      fileSizeLimit: 5242880,
      allowedMimeTypes: ['image/gif', 'image/jpeg', 'image/png', 'image/webp'],
    });
    if (error) throw error;
  }

  const existingVideos = await listAllBucketFolderFiles(supabase, 'videos');
  const existingImages = await listAllBucketFolderFiles(supabase, 'images');
  const existingSet = new Set([...existingVideos, ...existingImages]);

  const tasks: Array<{ storagePath: string; localPath: string; contentType: string }> = [];
  let skipped = 0;
  for (const rec of records) {
    const gifStoragePath = rec.gif_url.replace(/^\/+/, '');
    const imgStoragePath = rec.image.replace(/^\/+/, '');
    if (existingSet.has(gifStoragePath)) skipped++;
    else {
      tasks.push({
        storagePath: gifStoragePath,
        localPath: path.join(datasetRoot, gifStoragePath),
        contentType: 'image/gif',
      });
    }
    if (existingSet.has(imgStoragePath)) skipped++;
    else {
      tasks.push({
        storagePath: imgStoragePath,
        localPath: path.join(datasetRoot, imgStoragePath),
        contentType: 'image/jpeg',
      });
    }
  }

  console.log(
    `[upload] Media queue: ${tasks.length} to upload, ${skipped} already in ${BUCKET_NAME} (resumable)`
  );

  let uploaded = 0;
  let failed = 0;
  let cursor = 0;
  const errors: string[] = [];

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= tasks.length) break;
      const item = tasks[idx];
      const buf = fs.readFileSync(item.localPath);

      let ok = false;
      let lastMsg = '';
      for (let attempt = 1; attempt <= 5; attempt++) {
        const { error } = await supabase.storage
          .from(BUCKET_NAME)
          .upload(item.storagePath, buf, {
            contentType: item.contentType,
            cacheControl: '31536000',
            upsert: false,
          });
        if (!error || /already exists|duplicate/i.test(error.message)) {
          ok = true;
          break;
        }
        lastMsg = error.message;
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }

      if (ok) {
        uploaded++;
      } else {
        failed++;
        const line = `[${new Date().toISOString()}] ${item.storagePath}: ${lastMsg}`;
        errors.push(line);
        fs.appendFileSync(UPLOAD_ERROR_LOG_PATH, line + '\n');
      }

      if ((uploaded + failed) % 100 === 0 || uploaded + failed === tasks.length) {
        console.log(
          `[upload] Progress: ${uploaded + failed}/${tasks.length} (uploaded=${uploaded}, failed=${failed})`
        );
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { uploaded, skipped, failed };
}

function csvEscape(v: unknown): string {
  const s = Array.isArray(v) ? v.join('|') : v == null ? '' : String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function exportNeedsReviewCsv(pool: InstanceType<typeof Pool>): Promise<{
  count: number;
  csvPath: string;
}> {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const res = await pool.query(`
    SELECT
      source_id, name, body_part, target_muscle, equipment, location,
      requires_equipment, support_equipment, machine_name,
      difficulty, exercise_type, impact_level, intensity,
      caution_areas, goal_tags, review_reason
    FROM public.exercises
    WHERE needs_review = TRUE
    ORDER BY source_id ASC
  `);

  const headers = [
    'source_id',
    'name',
    'body_part',
    'target_muscle',
    'equipment',
    'location',
    'requires_equipment',
    'support_equipment',
    'machine_name',
    'difficulty',
    'exercise_type',
    'impact_level',
    'intensity',
    'caution_areas',
    'goal_tags',
    'review_reason',
  ];
  const lines = [headers.join(',')];
  for (const row of res.rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  fs.writeFileSync(NEEDS_REVIEW_CSV_PATH, lines.join('\n'), 'utf8');
  return { count: res.rows.length, csvPath: NEEDS_REVIEW_CSV_PATH };
}

async function seedAliases(pool: InstanceType<typeof Pool>): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const s of SEARCH_ALIAS_SEEDS) {
      await client.query(
        `INSERT INTO public.search_aliases (alias, canonical_term, term_type)
         VALUES ($1, $2, $3)
         ON CONFLICT (alias, term_type) DO UPDATE
           SET canonical_term = EXCLUDED.canonical_term`,
        [s.alias.toLowerCase(), s.canonical_term.toLowerCase(), s.term_type]
      );
    }
    await client.query('COMMIT');
    return SEARCH_ALIAS_SEEDS.length;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function upsertExercises(
  pool: InstanceType<typeof Pool>,
  rows: Array<ReturnType<typeof mergeRuleAndAiRecord>>
): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      for (const row of chunk) {
        await client.query(
          `INSERT INTO public.exercises (
            source_id, name, slug, body_part, target_muscle, muscle_group, secondary_muscles,
            equipment, instructions_en, instructions_hi, steps_en, steps_hi, gif_path, thumb_path, attribution,
            requires_equipment, support_equipment, machine_name, location,
            difficulty, exercise_type, mechanic, movement_pattern, "position",
            is_unilateral, impact_level, intensity, space_needed, is_quiet,
            goal_tags, mood_tags, caution_areas,
            default_sets, default_reps, default_duration_sec, rest_sec, met_estimate,
            tag_source, needs_review, review_reason, is_active, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12, $13, $14, $15,
            $16, $17, $18, $19,
            $20, $21, $22, $23, $24,
            $25, $26, $27, $28, $29,
            $30, $31, $32,
            $33, $34, $35, $36, $37,
            $38, $39, $40, $41, NOW()
          )
          ON CONFLICT (source_id) DO UPDATE SET
            name = EXCLUDED.name,
            slug = EXCLUDED.slug,
            body_part = EXCLUDED.body_part,
            target_muscle = EXCLUDED.target_muscle,
            muscle_group = EXCLUDED.muscle_group,
            secondary_muscles = EXCLUDED.secondary_muscles,
            equipment = EXCLUDED.equipment,
            instructions_en = EXCLUDED.instructions_en,
            instructions_hi = EXCLUDED.instructions_hi,
            steps_en = EXCLUDED.steps_en,
            steps_hi = EXCLUDED.steps_hi,
            gif_path = EXCLUDED.gif_path,
            thumb_path = EXCLUDED.thumb_path,
            attribution = EXCLUDED.attribution,
            requires_equipment = EXCLUDED.requires_equipment,
            support_equipment = EXCLUDED.support_equipment,
            machine_name = EXCLUDED.machine_name,
            location = EXCLUDED.location,
            difficulty = EXCLUDED.difficulty,
            exercise_type = EXCLUDED.exercise_type,
            mechanic = EXCLUDED.mechanic,
            movement_pattern = EXCLUDED.movement_pattern,
            "position" = EXCLUDED."position",
            is_unilateral = EXCLUDED.is_unilateral,
            impact_level = EXCLUDED.impact_level,
            intensity = EXCLUDED.intensity,
            space_needed = EXCLUDED.space_needed,
            is_quiet = EXCLUDED.is_quiet,
            goal_tags = EXCLUDED.goal_tags,
            mood_tags = EXCLUDED.mood_tags,
            caution_areas = EXCLUDED.caution_areas,
            default_sets = EXCLUDED.default_sets,
            default_reps = EXCLUDED.default_reps,
            default_duration_sec = EXCLUDED.default_duration_sec,
            rest_sec = EXCLUDED.rest_sec,
            met_estimate = EXCLUDED.met_estimate,
            tag_source = EXCLUDED.tag_source,
            needs_review = EXCLUDED.needs_review,
            review_reason = EXCLUDED.review_reason,
            is_active = EXCLUDED.is_active,
            updated_at = NOW()`,
          [
            row.source_id,
            row.name,
            row.slug,
            row.body_part,
            row.target_muscle,
            row.muscle_group,
            row.secondary_muscles,
            row.equipment,
            row.instructions_en,
            row.instructions_hi,
            row.steps_en,
            row.steps_hi,
            row.gif_path,
            row.thumb_path,
            row.attribution,
            row.requires_equipment,
            row.support_equipment,
            row.machine_name,
            row.location,
            row.difficulty,
            row.exercise_type,
            row.mechanic,
            row.movement_pattern,
            row.position,
            row.is_unilateral,
            row.impact_level,
            row.intensity,
            row.space_needed,
            row.is_quiet,
            row.goal_tags,
            row.mood_tags,
            row.caution_areas,
            row.default_sets,
            row.default_reps,
            row.default_duration_sec,
            row.rest_sec,
            row.met_estimate,
            row.tag_source,
            row.needs_review,
            row.review_reason,
            row.is_active,
          ]
        );
      }
    }

    // Link clear easier/harder progression pairs (e.g. assisted machine <-> bodyweight pull-up/dip)
    await client.query(`
      UPDATE public.exercises a
      SET easier_variant_id = b.id
      FROM public.exercises b
      WHERE a.name = regexp_replace(b.name, '^assisted ', '')
        AND b.name LIKE 'assisted %'
        AND a.easier_variant_id IS NULL
    `);
    await client.query(`
      UPDATE public.exercises b
      SET harder_variant_id = a.id
      FROM public.exercises a
      WHERE b.name LIKE 'assisted %'
        AND a.name = regexp_replace(b.name, '^assisted ', '')
        AND b.harder_variant_id IS NULL
    `);

    await client.query('COMMIT');
    return rows.length;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function main() {
  loadServerEnv();
  const opts = parseCliArgs(process.argv.slice(2));
  const { records, report } = loadAndValidateDataset(opts.datasetRoot);

  console.log('[dataset] Validated:', {
    totalRecords: report.totalRecords,
    missingGifs: report.missingGifs.length,
    orphanGifs: report.orphanGifs.length,
    missingImages: report.missingImages.length,
    orphanImages: report.orphanImages.length,
    duplicateIds: report.duplicateIds.length,
    duplicateNames: report.duplicateNames.length,
  });

  if (report.missingGifs.length > 0 || report.missingImages.length > 0) {
    throw new Error('Dataset has missing media files; aborting.');
  }

  const slugMap = buildSlugMap(records);
  let targetRecords = opts.pilot ? selectPilotRecords(records) : records;
  if (opts.limit && opts.limit > 0) {
    targetRecords = targetRecords.slice(0, opts.limit);
  }
  console.log(`[import] Processing ${targetRecords.length} record(s) (pilot=${opts.pilot}, dryRun=${opts.dryRun})`);

  // Storage capacity check before media upload
  let totalBytes = 0;
  for (const r of targetRecords) {
    totalBytes += fs.statSync(path.join(opts.datasetRoot, r.gif_url)).size;
    totalBytes += fs.statSync(path.join(opts.datasetRoot, r.image)).size;
  }
  const mb = totalBytes / (1024 * 1024);
  console.log(`[storage] Selected media size: ${mb.toFixed(2)} MiB`);
  if (mb > 850) {
    throw new Error(`Media size (${mb.toFixed(2)} MiB) risks exceeding 1 GB Supabase Free storage limit!`);
  }

  // AI Tagging
  const geminiKey = process.env.GEMINI_API_KEY || '';
  let tagsById: Record<string, AiExerciseTag>;
  let ledger = loadUsageLedger();
  if (opts.skipAi) {
    tagsById = loadTagCache();
  } else {
    if (!geminiKey) throw new Error('Missing GEMINI_API_KEY in server/.env');
    const res = await tagExercisesWithGemini({
      records: targetRecords,
      apiKey: geminiKey,
      batchSize: 25,
      forceRetag: opts.forceRetag,
    });
    tagsById = res.tagsById;
    ledger = res.ledger;
    console.log('[ai-tagger] Ledger summary:', ledger);
  }

  const mergedRows = targetRecords.map((rec) => {
    const tag = tagsById[rec.id];
    if (!tag) {
      throw new Error(`Missing AI tag in cache for source_id=${rec.id}`);
    }
    return mergeRuleAndAiRecord(rec, slugMap.get(rec.id)!, tag);
  });

  // Self-check invariants before writing
  for (const row of mergedRows) {
    if (/\b(pull[- ]?up|chin[- ]?up)\b/i.test(row.name) && !row.requires_equipment) {
      throw new Error(`Rule invariant failed: ${row.source_id} ${row.name} must have requires_equipment=true`);
    }
  }

  if (opts.dryRun) {
    console.log('[dry-run] Skipping DB writes and storage uploads. Sample rows:', mergedRows.slice(0, 3));
    return;
  }

  const dbUrl = process.env.DATABASE_URL;
  const supaUrl = process.env.SUPABASE_URL;
  const supaServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!dbUrl || !supaUrl || !supaServiceKey) {
    throw new Error('Missing DATABASE_URL, SUPABASE_URL, or SUPABASE_SERVICE_ROLE_KEY');
  }

  const pool = new Pool({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  const supabase = createClient(supaUrl, supaServiceKey);

  try {
    if (!opts.skipMedia) {
      const uploadRes = await uploadMediaWithConcurrency({
        supabase,
        datasetRoot: opts.datasetRoot,
        records: targetRecords,
        concurrency: opts.concurrency,
      });
      console.log('[upload] Completed:', uploadRes);
      if (uploadRes.failed > 0) {
        throw new Error(`${uploadRes.failed} media file uploads failed. See ${UPLOAD_ERROR_LOG_PATH}`);
      }
    }

    const aliasCount = await seedAliases(pool);
    console.log(`[db] Seeded ${aliasCount} search aliases.`);

    const upsertedCount = await upsertExercises(pool, mergedRows);
    console.log(`[db] Upserted ${upsertedCount} exercises.`);

    const totalRes = await pool.query('SELECT count(*)::int AS cnt FROM public.exercises');
    console.log(`[db] Total rows in public.exercises: ${totalRes.rows[0].cnt}`);

    if (opts.exportReviewCsv || !opts.pilot) {
      const csv = await exportNeedsReviewCsv(pool);
      console.log(`[csv] Exported ${csv.count} needs_review=true rows to ${csv.csvPath}`);
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[import-exercises] FATAL:', err);
    process.exit(1);
  });
}

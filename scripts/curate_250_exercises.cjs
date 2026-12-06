#!/usr/bin/env node
/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');
const { Pool } = require(path.resolve(__dirname, '../server/node_modules/pg'));
const { createClient } = require(path.resolve(__dirname, '../server/node_modules/@supabase/supabase-js'));
const dotenv = require(path.resolve(__dirname, '../server/node_modules/dotenv'));

dotenv.config({ path: path.resolve(__dirname, '../server/.env') });

// Exactly 250 curated, real-world exercises spanning Home Bodyweight (no-gear),
// Home/Gym Dumbbells & Bar, and Gym Barbell / EZ-Bar / Cable / Leverage Machine / Smith Machine.
// Zero gimmick equipment (no stability/bosu/medicine balls, resistance bands, stairs, chairs, walls, towels, etc.).
const CURATED_SOURCE_IDS = [
  // === CHEST (28) ===
  '0662', // push-up
  '1311', // wide hand push up
  '3211', // kneeling push-up (male)
  '3294', // archer push up
  '0258', // clock push-up
  '0699', // shoulder tap push-up
  '3145', // push-up plus
  '3021', // scapula push-up
  '3217', // modified hindu push-up (male)
  '0251', // chest dip
  '2363', // wide-grip chest dip on high parallel bars
  '0289', // dumbbell bench press
  '0314', // dumbbell incline bench press
  '0301', // dumbbell decline bench press
  '0308', // dumbbell fly
  '0319', // dumbbell incline fly
  '0375', // dumbbell pullover
  '0025', // barbell bench press
  '0047', // barbell incline bench press
  '0033', // barbell decline bench press
  '0227', // cable standing fly
  '0188', // cable middle fly
  '0179', // cable low fly
  '0151', // cable bench press
  '0577', // lever chest press
  '1299', // lever incline chest press
  '0596', // lever seated fly
  '0748', // smith bench press
  '0757', // smith incline bench press

  // === BACK (34) ===
  '1772', // elbow lift - reverse push-up
  '1352', // lower back curl
  '1362', // sphinx
  '1366', // upward facing dog
  '3166', // bodyweight standing row
  '3158', // bodyweight standing close-grip row
  '0652', // pull-up
  '1326', // chin-up
  '1429', // wide grip pull-up
  '1327', // close grip chin-up
  '0651', // pull up (neutral grip)
  '0688', // scapular pull-up
  '2300', // inverted row bent knees
  '0293', // dumbbell bent over row
  '0292', // dumbbell one arm bent-over row
  '0406', // dumbbell shrug
  '1329', // dumbbell palm rotational bent over row
  '0327', // dumbbell incline row
  '0027', // barbell bent over row
  '3017', // barbell pendlay row
  '0118', // barbell reverse grip bent over row
  '0095', // barbell shrug
  '0073', // barbell pullover
  '0198', // cable pulldown
  '0245', // cable underhand pulldown
  '2616', // cable lateral pulldown with v-bar
  '0238', // cable straight arm pulldown
  '0861', // cable seated row
  '0218', // cable seated wide-grip row
  '0579', // lever front pulldown
  '1350', // lever seated row
  '0606', // lever t bar row
  '0581', // lever high row
  '0573', // lever back extension
  '1359', // smith bent over row
  '0767', // smith shrug

  // === SHOULDERS (27) ===
  '0426', // dumbbell standing overhead press
  '0414', // dumbbell standing alternate overhead press
  '0334', // dumbbell lateral raise
  '0310', // dumbbell front raise
  '0378', // dumbbell rear fly
  '0380', // dumbbell rear lateral raise
  '0437', // dumbbell upright row
  '2137', // dumbbell arnold press
  '0405', // dumbbell seated shoulder press
  '0396', // dumbbell seated lateral raise
  '0392', // dumbbell seated front raise
  '0361', // dumbbell one arm shoulder press
  '0299', // dumbbell cuban press
  '0091', // barbell seated overhead press
  '1457', // barbell standing wide military press
  '0041', // barbell front raise
  '0120', // barbell upright row
  '0076', // barbell rear delt row
  '0219', // cable shoulder press
  '0178', // cable lateral raise
  '0162', // cable front raise
  '0154', // cable cross-over revers fly
  '0246', // cable upright row
  '0603', // lever shoulder press
  '0584', // lever lateral raise
  '0602', // lever seated reverse fly
  '0774', // smith standing military press
  '0765', // smith seated shoulder press

  // === UPPER ARMS (38) ===
  '0283', // diamond push-up
  '0259', // close-grip push-up
  '2398', // close-grip push-up (on knees)
  '1771', // bodyweight kneeling triceps extension
  '0814', // triceps dip
  '0140', // biceps pull-up
  '0294', // dumbbell biceps curl
  '0285', // dumbbell alternate biceps curl
  '0418', // dumbbell standing concentration curl
  '0333', // dumbbell kickback
  '0430', // dumbbell standing triceps extension
  '0429', // dumbbell standing reverse curl
  '0439', // dumbbell zottman curl
  '0318', // dumbbell incline curl
  '0372', // dumbbell preacher curl
  '0351', // dumbbell lying triceps extension
  '2188', // dumbbell seated triceps extension
  '1731', // dumbbell close grip press
  '0031', // barbell curl
  '0030', // barbell close-grip bench press
  '0060', // barbell lying triceps extension skull crusher
  '0070', // barbell preacher curl
  '0080', // barbell reverse curl
  '0038', // barbell drag curl
  '0447', // ez barbell curl
  '0446', // ez barbell close-grip curl
  '2432', // ez-bar close-grip bench press
  '0454', // ez barbell spider curl
  '1749', // ez bar standing french press
  '1748', // ez bar lying close grip triceps extension behind head
  '0868', // cable curl
  '0201', // cable pushdown
  '0241', // cable triceps pushdown (v-bar)
  '0207', // cable reverse-grip pushdown
  '1722', // cable high pulley overhead tricep extension
  '0860', // cable kickback
  '0190', // cable one arm curl
  '1642', // cable seated one arm concentration curl
  '0575', // lever bicep curl
  '0607', // lever triceps extension

  // === LOWER ARMS / FOREARMS (8) ===
  '1428', // wrist circles
  '1421', // modified push up to lower arms
  '0401', // dumbbell seated palms up wrist curl
  '0385', // dumbbell reverse wrist curl
  '0126', // barbell wrist curl
  '0082', // barbell reverse wrist curl
  '0247', // cable wrist curl
  '2288', // lever gripper hands

  // === UPPER LEGS (51: rich quads, hamstrings, glutes, adductors/abductors) ===
  '1685', // squat to overhead reach (quads)
  '0514', // jump squat
  '1476', // one leg squat
  '1759', // single leg squat (pistol) male
  '3769', // curtsey squat
  '2368', // split squats (quads)
  '3470', // forward lunge (male)
  '1460', // walking lunge
  '3582', // lunge with jump
  '3013', // low glute bridge on floor
  '3561', // glute bridge march
  '3645', // single leg bridge with outstretched leg
  '0459', // flutter kicks
  '0795', // standing single leg curl (hamstrings)
  '0696', // self assisted inverse leg curl (on floor) (hamstrings)
  '3193', // glute-ham raise (hamstrings)
  '0710', // side hip abduction
  '3667', // side lying hip adduction (male)
  '1774', // side bridge hip abduction
  '1775', // side plank hip adduction
  '1760', // dumbbell goblet squat (quads)
  '2803', // dumbbell supported squat (quads)
  '0413', // dumbbell squat
  '0336', // dumbbell lunge
  '0381', // dumbbell rear lunge
  '1459', // dumbbell romanian deadlift
  '0300', // dumbbell deadlift
  '0432', // dumbbell stiff leg deadlift
  '1757', // dumbbell single leg deadlift
  '0410', // dumbbell single leg split squat (quads)
  '2133', // farmers walk (quads)
  '0043', // barbell full squat
  '0042', // barbell front squat
  '0024', // barbell bench front squat (quads)
  '0068', // barbell one leg squat (quads)
  '0069', // barbell overhead squat (quads)
  '0032', // barbell deadlift
  '0085', // barbell romanian deadlift
  '0117', // barbell sumo deadlift
  '0116', // barbell straight leg deadlift (hamstrings)
  '0044', // barbell good morning (hamstrings)
  '0054', // barbell lunge
  '1409', // barbell glute bridge
  '0585', // lever leg extension (quads)
  '0586', // lever lying leg curl (hamstrings)
  '0599', // lever seated leg curl (hamstrings)
  '2287', // lever alternate leg press (quads)
  '0597', // lever seated hip abduction
  '0598', // lever seated hip adduction
  '0770', // smith squat
  '0760', // smith leg press
  '0752', // smith deadlift
  '0228', // cable standing hip extension
  '0168', // cable hip adduction

  // === LOWER LEGS / CALVES (11) ===
  '1373', // bodyweight standing calf raise
  '1387', // one leg floor calf raise
  '1386', // one leg donkey calf raise
  '0417', // dumbbell standing calf raise
  '0409', // dumbbell single leg calf raise
  '1379', // dumbbell seated calf raise
  '1372', // barbell standing calf raise
  '1375', // cable standing calf raise
  '0605', // lever standing calf raise
  '0594', // lever seated calf raise
  '0773', // smith standing leg calf raise

  // === WAIST / CORE (29) ===
  '0274', // crunch floor
  '0267', // crunch (hands overhead)
  '0262', // cross body crunch
  '0635', // oblique crunches floor
  '0872', // reverse crunch
  '0871', // tuck crunch
  '0003', // air bike
  '0276', // dead bug
  '0006', // alternate heel touchers
  '0870', // butt-ups
  '0865', // lying leg-hip raise
  '0687', // russian twist
  '0507', // jackknife sit-up
  '0456', // flexion leg sit up (bent knee)
  '3679', // sit-up with arms on chest
  '0464', // front plank with twist
  '3544', // bodyweight incline side plank
  '3699', // shoulder tap
  '3663', // reverse plank with leg lift
  '3419', // l-sit on floor
  '3420', // v-sit on floor
  '3147', // pelvic tilt
  '0472', // hanging leg raise
  '0475', // hanging straight leg raise
  '1761', // hanging oblique knee raise
  '0277', // decline crunch
  '0407', // dumbbell side bend
  '0175', // cable kneeling crunch
  '0226', // cable standing crunch
  '0243', // cable twist

  // === CARDIO (12) ===
  '1160', // burpee
  '0501', // jack burpee
  '0630', // mountain climber
  '3360', // bear crawl
  '3224', // jack jump (male)
  '3223', // star jump (male)
  '3219', // scissor jumps (male)
  '3361', // skater hops
  '3655', // walking high knees lunge
  '1201', // dumbbell burpee
  '2331', // cycle cross trainer
  '3666', // walking on incline treadmill

  // === NECK (2) ===
  '1403', // neck side stretch
  '0716', // side push neck stretch
];

const GYM_ONLY_EQUIP = new Set([
  'barbell',
  'ez barbell',
  'cable',
  'leverage machine',
  'smith machine',
  'olympic barbell',
  'trap bar',
  'sled machine',
  'assisted',
]);
const GYM_SUPPORT = new Set([
  'bench',
  'incline bench',
  'decline bench',
  'preacher bench',
  'squat rack',
  'dip bars',
  'hyperextension bench',
  'step',
  'weight plate',
]);

function classifyRow(row) {
  const eq = String(row.equipment || '').toLowerCase().trim();
  const nameLower = String(row.name || '').toLowerCase();
  const sup = Array.isArray(row.support_equipment)
    ? row.support_equipment.map((s) => String(s || '').toLowerCase().trim()).filter(Boolean)
    : [];

  const usesMachineOrHeavyBar =
    GYM_ONLY_EQUIP.has(eq) || sup.some((s) => GYM_SUPPORT.has(s));
  const requiresEquipment =
    eq !== 'body weight' ||
    sup.some((s) => !['', 'floor', 'mat'].includes(s));

  const isHomeFloorSpecific =
    !usesMachineOrHeavyBar &&
    eq === 'body weight' &&
    /\b(on floor|floor|kneeling|reverse push-up|bodyweight standing row|wrist circles|neck side stretch|side push neck|pelvic tilt|sphinx|upward facing dog|lower back curl)\b/i.test(
      nameLower
    );

  // Strictly 'gym' for all machines, cables, barbells, ez barbells, smith & bench exercises.
  // Strictly 'home' for floor/home-only bodyweight alternatives.
  // 'both' for universal bodyweight staples & portable dumbbells / pull-up bars.
  const location = usesMachineOrHeavyBar ? 'gym' : isHomeFloorSpecific ? 'home' : 'both';
  return { location, requiresEquipment };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const deleteStorage = !process.argv.includes('--keep-storage');
  const uniqueIds = [...new Set(CURATED_SOURCE_IDS)];

  console.log(`Configured curated IDs: raw=${CURATED_SOURCE_IDS.length}, unique=${uniqueIds.length}`);
  if (uniqueIds.length !== 250) {
    console.warn(`WARNING: Expected exactly 250 unique curated IDs, got ${uniqueIds.length}.`);
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });

  try {
    const { rows: allRows } = await pool.query(`
      SELECT id, source_id, name, body_part, target_muscle, secondary_muscles,
             equipment, support_equipment, machine_name, requires_equipment, location,
             difficulty, exercise_type, mechanic, movement_pattern, position,
             is_unilateral, thumb_path, gif_path
      FROM public.exercises
      ORDER BY source_id
    `);
    const bySource = new Map(allRows.map((r) => [String(r.source_id), r]));
    const missing = uniqueIds.filter((id) => !bySource.has(id));
    if (missing.length > 0) {
      throw new Error(`Missing source_ids in DB: ${missing.join(', ')}`);
    }

    const curated = uniqueIds.map((id) => {
      const row = bySource.get(id);
      const cls = classifyRow(row);
      return { ...row, new_location: cls.location, new_requires_equipment: cls.requiresEquipment };
    });

    const toDelete = allRows.filter((r) => !uniqueIds.includes(String(r.source_id)));
    console.log(`Curated: ${curated.length} | Non-curated GIF exercises to delete: ${toDelete.length}`);
    console.log(
      'Location breakdown:',
      curated.reduce((acc, r) => ((acc[r.new_location] = (acc[r.new_location] || 0) + 1), acc), {})
    );
    console.log(
      'requires_equipment breakdown:',
      curated.reduce((acc, r) => ((acc[String(r.new_requires_equipment)] = (acc[String(r.new_requires_equipment)] || 0) + 1), acc), {})
    );

    // Verify ZERO heavy machine/barbell in home/both
    const badHome = curated.filter(
      (r) =>
        r.new_location !== 'gym' &&
        (GYM_ONLY_EQUIP.has(String(r.equipment).toLowerCase()) ||
          /machine|barbell|cable|smith/i.test(r.name))
    );
    if (badHome.length > 0) {
      throw new Error(`Heavy machine leaked into non-gym location: ${badHome.map((r) => r.name).join(', ')}`);
    }

    // Save frontend 3D catalog JSON immediately
    const catalogJson = curated.map((r) => ({
      sourceId: String(r.source_id),
      name: r.name,
      bodyPart: r.body_part,
      targetMuscle: r.target_muscle,
      secondaryMuscles: r.secondary_muscles || [],
      equipment: r.equipment,
      supportEquipment: r.support_equipment || [],
      requiresEquipment: r.new_requires_equipment,
      location: r.new_location,
      mechanic: r.mechanic,
      movementPattern: r.movement_pattern,
      position: r.position,
      isUnilateral: Boolean(r.is_unilateral),
    }));
    const catalogOut = path.resolve(
      __dirname,
      '../src/features/activity/components/anatomy3d/curated250Catalog.json'
    );
    fs.writeFileSync(catalogOut, JSON.stringify(catalogJson, null, 2));
    console.log(`Saved ${catalogJson.length} curated exercises to ${catalogOut}`);

    if (!apply) {
      console.log('DRY RUN complete. Pass --apply to mutate DB and clean GIFs.');
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Remap any user_main_lift_pins pointing to deleted exercises so active pins are preserved
      const { rows: pins } = await client.query(`
        SELECT user_id, muscle_group, exercise_id, source_id, exercise_name
        FROM public.user_main_lift_pins
      `);
      const curatedByMuscle = new Map();
      for (const c of curated) {
        const k = String(c.target_muscle).toLowerCase();
        if (!curatedByMuscle.has(k)) curatedByMuscle.set(k, []);
        curatedByMuscle.get(k).push(c);
      }
      for (const pin of pins) {
        if (uniqueIds.includes(String(pin.source_id))) continue;
        const poolForMuscle = curatedByMuscle.get(String(pin.muscle_group).toLowerCase()) || curated;
        const replacement = poolForMuscle[0];
        await client.query(
          `UPDATE public.user_main_lift_pins
           SET exercise_id = $1, source_id = $2, exercise_name = $3
           WHERE user_id = $4 AND muscle_group = $5`,
          [replacement.id, replacement.source_id, replacement.name, pin.user_id, pin.muscle_group]
        );
        console.log(`Remapped pin (${pin.user_id}, ${pin.muscle_group}): ${pin.exercise_name} -> ${replacement.name}`);
      }

      // 2. Apply strict location, requires_equipment, and clear gif_path on kept 250 rows
      for (const c of curated) {
        await client.query(
          `UPDATE public.exercises
           SET location = $1,
               requires_equipment = $2,
               gif_path = '',
               is_active = TRUE,
               needs_review = FALSE,
               updated_at = NOW()
           WHERE id = $3`,
          [c.new_location, c.new_requires_equipment, c.id]
        );
      }

      // 3. Delete all non-curated GIF exercises from public.exercises
      const delRes = await client.query(
        `DELETE FROM public.exercises WHERE NOT (source_id = ANY($1::text[]))`,
        [uniqueIds]
      );
      console.log(`Deleted ${delRes.rowCount} non-curated GIF exercises from public.exercises.`);

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    // 4. Clean GIF files from Supabase Storage exercise-media/videos/ (keep images/ thumbnails for the 250)
    if (deleteStorage && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
      const { data: videoFiles, error: listErr } = await sb.storage
        .from('exercise-media')
        .list('videos', { limit: 2000 });
      if (!listErr && Array.isArray(videoFiles) && videoFiles.length > 0) {
        let removedGifs = 0;
        const paths = videoFiles.map((f) => `videos/${f.name}`);
        for (let i = 0; i < paths.length; i += 100) {
          const chunk = paths.slice(i, i + 100);
          const { error: rmErr } = await sb.storage.from('exercise-media').remove(chunk);
          if (!rmErr) removedGifs += chunk.length;
        }
        console.log(`Removed ${removedGifs} GIF files from exercise-media/videos/.`);
      }
      // Also prune orphaned images not belonging to curated 250
      const keepThumbs = new Set(curated.map((c) => String(c.thumb_path || '').replace(/^\/+/, '')));
      const { data: imageFiles } = await sb.storage
        .from('exercise-media')
        .list('images', { limit: 2000 });
      if (Array.isArray(imageFiles) && imageFiles.length > 0) {
        const orphanImgs = imageFiles
          .map((f) => `images/${f.name}`)
          .filter((p) => !keepThumbs.has(p));
        let removedImgs = 0;
        for (let i = 0; i < orphanImgs.length; i += 100) {
          const chunk = orphanImgs.slice(i, i + 100);
          const { error: rmErr } = await sb.storage.from('exercise-media').remove(chunk);
          if (!rmErr) removedImgs += chunk.length;
        }
        console.log(`Removed ${removedImgs} orphaned thumbnail files from exercise-media/images/ (kept ${keepThumbs.size}).`);
      }
    }

    const { rows: post } = await pool.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE is_active)::int AS active,
        COUNT(*) FILTER (WHERE gif_path <> '')::int AS remaining_gif_paths,
        COUNT(*) FILTER (WHERE location = 'both' AND requires_equipment = FALSE)::int AS home_nogear,
        COUNT(*) FILTER (WHERE location = 'both' AND requires_equipment = TRUE)::int AS both_gear,
        COUNT(*) FILTER (WHERE location = 'gym')::int AS gym_only
      FROM public.exercises
    `);
    console.log('Post-curation DB verification:', post[0]);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

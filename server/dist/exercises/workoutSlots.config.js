"use strict";
/**
 * Unified Workout Slot & Prescription Configuration
 * -------------------------------------------------
 * Single config-driven definition for:
 *  - Request parsing (all 10 body_part values, target_muscle values, splits, combinations, equipment/place overrides, swap/variation intents)
 *  - Movement-pattern / angle-based workout slots (including warm-up and finisher where suitable)
 *  - Goal + mood modulation rules affecting actual sets, reps, rest seconds, and intensity
 *
 * Strictly zero hardcoded exercise IDs or per-body-part exercise lists.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.FOCUS_SLOT_TEMPLATES = exports.EQUIPMENT_ALIAS_MAP = exports.COMMERCIAL_GYM_EQUIPMENT = exports.ALL_TARGET_MUSCLES = exports.ALL_BODY_PARTS = void 0;
exports.parseWorkoutRequest = parseWorkoutRequest;
exports.buildSlotsForFocusKeys = buildSlotsForFocusKeys;
exports.normalizeMoodValue = normalizeMoodValue;
exports.extractMoodFromText = extractMoodFromText;
exports.computePrescriptionForSlot = computePrescriptionForSlot;
exports.ALL_BODY_PARTS = [
    'chest',
    'back',
    'shoulders',
    'upper arms',
    'lower arms',
    'upper legs',
    'lower legs',
    'waist',
    'cardio',
    'neck',
];
exports.ALL_TARGET_MUSCLES = [
    'pectorals',
    'lats',
    'upper back',
    'traps',
    'spine',
    'delts',
    'biceps',
    'triceps',
    'forearms',
    'quads',
    'hamstrings',
    'glutes',
    'calves',
    'abs',
    'cardiovascular system',
    'levator scapulae',
];
exports.COMMERCIAL_GYM_EQUIPMENT = [
    // Curated 250 3D equipment values in public.exercises (zero gimmick/ball/band/stair items)
    'body weight',
    'dumbbell',
    'cable',
    'barbell',
    'leverage machine',
    'smith machine',
    'ez barbell',
    // Commercial gym support equipment values in public.exercises
    'bench',
    'incline bench',
    'decline bench',
    'preacher bench',
    'hyperextension bench',
    'pull-up bar',
    'squat rack',
    'dip bars',
    'weight plate',
    'step',
];
/** Maps common gym/home equipment words in requests to canonical DB equipment values */
exports.EQUIPMENT_ALIAS_MAP = {
    dumbbell: ['dumbbell'],
    dumbbells: ['dumbbell'],
    dumbell: ['dumbbell'],
    db: ['dumbbell'],
    barbell: ['barbell', 'ez barbell', 'olympic barbell', 'trap bar'],
    kettlebell: ['kettlebell'],
    kettlebells: ['kettlebell'],
    kb: ['kettlebell'],
    band: ['band', 'resistance band'],
    bands: ['band', 'resistance band'],
    'resistance band': ['band', 'resistance band'],
    cable: ['cable'],
    cables: ['cable'],
    machine: ['leverage machine', 'smith machine', 'sled machine', 'cable', 'assisted'],
    smith: ['smith machine'],
    'stability ball': ['stability ball', 'exercise ball'],
    'medicine ball': ['medicine ball'],
    bodyweight: ['body weight'],
    'body weight': ['body weight'],
};
/**
 * Single source of truth defining slot structures for every body part, target muscle, and training split.
 */
exports.FOCUS_SLOT_TEMPLATES = {
    // === 10 BODY PARTS ===
    chest: {
        key: 'chest',
        kind: 'body_part',
        displayName: 'Chest',
        targetCount: 5,
        slots: [
            {
                slotKey: 'chest_warmup',
                label: 'Chest & Shoulder Warm-Up',
                role: 'warmup',
                bodyParts: ['chest', 'shoulders'],
                movementPatterns: ['push', 'rotation', 'other'],
                allowMobilityOrStretch: true,
                muscleGroup: 'chest',
                optional: true,
            },
            {
                slotKey: 'chest_main_press',
                label: 'Main Chest Press',
                role: 'main',
                bodyParts: ['chest'],
                targetMuscles: ['pectorals'],
                movementPatterns: ['push'],
                preferMechanic: 'compound',
                angleRegex: '(press|bench press|floor press|push-up|push up|chest press)',
                isMainLift: true,
                muscleGroup: 'pectorals',
            },
            {
                slotKey: 'chest_incline_decline',
                label: 'Upper / Lower Chest Angle',
                role: 'angle',
                bodyParts: ['chest'],
                targetMuscles: ['pectorals'],
                movementPatterns: ['push'],
                angleRegex: '(incline|decline|dip|overhead|wide|narrow)',
                muscleGroup: 'pectorals',
            },
            {
                slotKey: 'chest_fly_iso',
                label: 'Chest Fly / Adduction Isolation',
                role: 'isolation',
                bodyParts: ['chest'],
                targetMuscles: ['pectorals'],
                preferMechanic: 'isolation',
                angleRegex: '(fly|flye|crossover|pec deck|pullover|squeeze)',
                muscleGroup: 'pectorals',
            },
            {
                slotKey: 'chest_finisher',
                label: 'Chest Burnout / Stretch Finisher',
                role: 'finisher',
                bodyParts: ['chest'],
                movementPatterns: ['push', 'core', 'other'],
                allowMobilityOrStretch: true,
                muscleGroup: 'pectorals',
                optional: true,
            },
        ],
    },
    back: {
        key: 'back',
        kind: 'body_part',
        displayName: 'Back',
        targetCount: 5,
        slots: [
            {
                slotKey: 'back_warmup',
                label: 'Upper Back & Spine Activation',
                role: 'warmup',
                bodyParts: ['back'],
                movementPatterns: ['pull', 'core', 'rotation', 'other'],
                allowMobilityOrStretch: true,
                muscleGroup: 'back',
                optional: true,
            },
            {
                slotKey: 'back_vertical_pull',
                label: 'Vertical Pull (Lats)',
                role: 'main',
                bodyParts: ['back'],
                targetMuscles: ['lats'],
                movementPatterns: ['pull'],
                preferMechanic: 'compound',
                angleRegex: '(pulldown|pull-up|pull up|chin-up|chin up|pullover)',
                isMainLift: true,
                muscleGroup: 'lats',
            },
            {
                slotKey: 'back_horizontal_pull',
                label: 'Horizontal Row (Upper Back)',
                role: 'compound',
                bodyParts: ['back'],
                targetMuscles: ['upper back', 'lats'],
                movementPatterns: ['pull'],
                preferMechanic: 'compound',
                angleRegex: '(row|inverted|face pull|seal|t-bar)',
                muscleGroup: 'upper back',
            },
            {
                slotKey: 'back_detail_hinge',
                label: 'Trap / Spine / Pull Isolation',
                role: 'isolation',
                bodyParts: ['back'],
                targetMuscles: ['upper back', 'traps', 'spine', 'lats'],
                movementPatterns: ['pull', 'hinge'],
                muscleGroup: 'back',
            },
            {
                slotKey: 'back_finisher',
                label: 'Back Finisher / Stretch',
                role: 'finisher',
                bodyParts: ['back'],
                allowMobilityOrStretch: true,
                muscleGroup: 'back',
                optional: true,
            },
        ],
    },
    shoulders: {
        key: 'shoulders',
        kind: 'body_part',
        displayName: 'Shoulders',
        targetCount: 5,
        slots: [
            {
                slotKey: 'shoulders_warmup',
                label: 'Rotator & Delt Warm-Up',
                role: 'warmup',
                bodyParts: ['shoulders'],
                movementPatterns: ['rotation', 'pull', 'other'],
                allowMobilityOrStretch: true,
                muscleGroup: 'delts',
                optional: true,
            },
            {
                slotKey: 'shoulders_overhead_press',
                label: 'Overhead Shoulder Press',
                role: 'main',
                bodyParts: ['shoulders'],
                targetMuscles: ['delts'],
                movementPatterns: ['push'],
                preferMechanic: 'compound',
                angleRegex: '(press|arnold|pike|push press)',
                isMainLift: true,
                muscleGroup: 'delts',
            },
            {
                slotKey: 'shoulders_lateral',
                label: 'Lateral Raise / Abduction',
                role: 'isolation',
                bodyParts: ['shoulders'],
                targetMuscles: ['delts'],
                movementPatterns: ['pull', 'push'],
                preferMechanic: 'isolation',
                angleRegex: '(lateral|side raise|upright)',
                muscleGroup: 'delts',
            },
            {
                slotKey: 'shoulders_rear_front',
                label: 'Rear / Front Delt Isolation',
                role: 'angle',
                bodyParts: ['shoulders'],
                targetMuscles: ['delts'],
                movementPatterns: ['pull', 'push'],
                angleRegex: '(rear|reverse|bent|front raise|face)',
                muscleGroup: 'delts',
            },
            {
                slotKey: 'shoulders_finisher',
                label: 'Shoulder Endurance Finisher',
                role: 'finisher',
                bodyParts: ['shoulders'],
                allowMobilityOrStretch: true,
                muscleGroup: 'delts',
                optional: true,
            },
        ],
    },
    'upper arms': {
        key: 'upper arms',
        kind: 'body_part',
        displayName: 'Upper Arms',
        targetCount: 5,
        slots: [
            {
                slotKey: 'arms_biceps_main',
                label: 'Main Biceps Curl',
                role: 'main',
                bodyParts: ['upper arms'],
                targetMuscles: ['biceps'],
                movementPatterns: ['pull'],
                isMainLift: true,
                muscleGroup: 'biceps',
            },
            {
                slotKey: 'arms_triceps_main',
                label: 'Main Triceps Press / Extension',
                role: 'main',
                bodyParts: ['upper arms'],
                targetMuscles: ['triceps'],
                movementPatterns: ['push'],
                isMainLift: true,
                muscleGroup: 'triceps',
            },
            {
                slotKey: 'arms_biceps_angle',
                label: 'Biceps Angle / Peak Variant',
                role: 'angle',
                bodyParts: ['upper arms'],
                targetMuscles: ['biceps'],
                angleRegex: '(hammer|incline|preacher|concentration|reverse|cable)',
                muscleGroup: 'biceps',
            },
            {
                slotKey: 'arms_triceps_angle',
                label: 'Triceps Overhead / Pushdown',
                role: 'angle',
                bodyParts: ['upper arms'],
                targetMuscles: ['triceps'],
                angleRegex: '(pushdown|overhead|kickback|skull|dip|close)',
                muscleGroup: 'triceps',
            },
            {
                slotKey: 'arms_finisher',
                label: 'Arm Superset Finisher',
                role: 'finisher',
                bodyParts: ['upper arms'],
                targetMuscles: ['biceps', 'triceps'],
                muscleGroup: 'upper arms',
                optional: true,
            },
        ],
    },
    'lower arms': {
        key: 'lower arms',
        kind: 'body_part',
        displayName: 'Forearms & Grip',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'forearms_flexion_main',
                label: 'Main Wrist & Forearm Flexion',
                role: 'main',
                bodyParts: ['lower arms'],
                targetMuscles: ['forearms'],
                isMainLift: true,
                muscleGroup: 'forearms',
            },
            {
                slotKey: 'forearms_extension',
                label: 'Reverse / Extensor Work',
                role: 'angle',
                bodyParts: ['lower arms'],
                targetMuscles: ['forearms'],
                angleRegex: '(reverse|extension|radial|ulnar)',
                muscleGroup: 'forearms',
            },
            {
                slotKey: 'forearms_grip_iso',
                label: 'Grip / Brachioradialis Variant',
                role: 'isolation',
                bodyParts: ['lower arms'],
                targetMuscles: ['forearms'],
                muscleGroup: 'forearms',
            },
            {
                slotKey: 'forearms_finisher',
                label: 'Forearm Roller / Stretch Finisher',
                role: 'finisher',
                bodyParts: ['lower arms'],
                targetMuscles: ['forearms'],
                allowMobilityOrStretch: true,
                muscleGroup: 'forearms',
                optional: true,
            },
        ],
    },
    'upper legs': {
        key: 'upper legs',
        kind: 'body_part',
        displayName: 'Upper Legs & Glutes',
        targetCount: 5,
        slots: [
            {
                slotKey: 'legs_warmup',
                label: 'Hip & Quad Mobility Warm-Up',
                role: 'warmup',
                bodyParts: ['upper legs'],
                movementPatterns: ['core', 'other', 'squat'],
                allowMobilityOrStretch: true,
                muscleGroup: 'upper legs',
                optional: true,
            },
            {
                slotKey: 'legs_squat_main',
                label: 'Squat / Knee-Dominant Main',
                role: 'main',
                bodyParts: ['upper legs'],
                targetMuscles: ['quads', 'glutes'],
                movementPatterns: ['squat', 'push'],
                preferMechanic: 'compound',
                isMainLift: true,
                muscleGroup: 'quads',
            },
            {
                slotKey: 'legs_hinge',
                label: 'Hip Hinge (Hamstrings / Glutes)',
                role: 'compound',
                bodyParts: ['upper legs'],
                targetMuscles: ['hamstrings', 'glutes'],
                movementPatterns: ['hinge'],
                preferMechanic: 'compound',
                muscleGroup: 'hamstrings',
            },
            {
                slotKey: 'legs_lunge',
                label: 'Unilateral / Lunge Pattern',
                role: 'angle',
                bodyParts: ['upper legs'],
                movementPatterns: ['lunge'],
                preferUnilateral: true,
                muscleGroup: 'glutes',
            },
            {
                slotKey: 'legs_iso_finisher',
                label: 'Quad / Hamstring / Glute Isolation',
                role: 'isolation',
                bodyParts: ['upper legs'],
                targetMuscles: ['quads', 'hamstrings', 'glutes', 'adductors', 'abductors'],
                preferMechanic: 'isolation',
                muscleGroup: 'upper legs',
                optional: true,
            },
        ],
    },
    'lower legs': {
        key: 'lower legs',
        kind: 'body_part',
        displayName: 'Lower Legs & Calves',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'calves_standing_main',
                label: 'Standing Calf Raise',
                role: 'main',
                bodyParts: ['lower legs'],
                targetMuscles: ['calves'],
                preferPosition: 'standing',
                isMainLift: true,
                muscleGroup: 'calves',
            },
            {
                slotKey: 'calves_angle_variant',
                label: 'Seated / Bent-Knee Calf Variant',
                role: 'angle',
                bodyParts: ['lower legs'],
                targetMuscles: ['calves'],
                angleRegex: '(seated|donkey|bent|single|one leg)',
                muscleGroup: 'calves',
            },
            {
                slotKey: 'calves_unilateral',
                label: 'Single-Leg / Ankle Stability',
                role: 'isolation',
                bodyParts: ['lower legs'],
                targetMuscles: ['calves'],
                preferUnilateral: true,
                muscleGroup: 'calves',
            },
            {
                slotKey: 'calves_finisher',
                label: 'Calf Stretch / Finisher',
                role: 'finisher',
                bodyParts: ['lower legs'],
                targetMuscles: ['calves'],
                allowMobilityOrStretch: true,
                muscleGroup: 'calves',
                optional: true,
            },
        ],
    },
    waist: {
        key: 'waist',
        kind: 'body_part',
        displayName: 'Core & Waist',
        targetCount: 5,
        slots: [
            {
                slotKey: 'core_warmup',
                label: 'Core Activation & Breathing',
                role: 'warmup',
                bodyParts: ['waist'],
                movementPatterns: ['core', 'other'],
                allowMobilityOrStretch: true,
                muscleGroup: 'abs',
                optional: true,
            },
            {
                slotKey: 'core_anti_extension',
                label: 'Anti-Extension Stability Main',
                role: 'main',
                bodyParts: ['waist'],
                targetMuscles: ['abs'],
                movementPatterns: ['core'],
                angleRegex: '(plank|hollow|dead bug|rollout|wheel|bridge|leg raise)',
                isMainLift: true,
                muscleGroup: 'abs',
            },
            {
                slotKey: 'core_flexion',
                label: 'Abdominal Flexion / Lower Abs',
                role: 'compound',
                bodyParts: ['waist'],
                targetMuscles: ['abs'],
                movementPatterns: ['core'],
                angleRegex: '(crunch|tuck|pike|sit-up|v-up|reverse|knee)',
                muscleGroup: 'abs',
            },
            {
                slotKey: 'core_rotation',
                label: 'Rotational / Oblique Pattern',
                role: 'angle',
                bodyParts: ['waist'],
                targetMuscles: ['abs'],
                movementPatterns: ['rotation', 'core'],
                angleRegex: '(twist|oblique|side|chop|rotation|wiper|bicycle|windmill)',
                muscleGroup: 'abs',
            },
            {
                slotKey: 'core_finisher',
                label: 'Core Isometric Finisher',
                role: 'finisher',
                bodyParts: ['waist'],
                targetMuscles: ['abs'],
                allowMobilityOrStretch: true,
                muscleGroup: 'abs',
                optional: true,
            },
        ],
    },
    cardio: {
        key: 'cardio',
        kind: 'body_part',
        displayName: 'Cardio & Conditioning',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'cardio_warmup',
                label: 'Cardio Pulse-Raiser Warm-Up',
                role: 'warmup',
                bodyParts: ['cardio'],
                targetMuscles: ['cardiovascular system'],
                muscleGroup: 'cardio',
                optional: true,
            },
            {
                slotKey: 'cardio_main_engine',
                label: 'Primary Conditioning Drill',
                role: 'main',
                bodyParts: ['cardio'],
                targetMuscles: ['cardiovascular system'],
                movementPatterns: ['squat', 'lunge', 'other', 'push'],
                isMainLift: true,
                muscleGroup: 'cardiovascular system',
            },
            {
                slotKey: 'cardio_interval_2',
                label: 'Secondary Conditioning Pattern',
                role: 'angle',
                bodyParts: ['cardio'],
                targetMuscles: ['cardiovascular system'],
                muscleGroup: 'cardiovascular system',
            },
            {
                slotKey: 'cardio_finisher',
                label: 'Steady Conditioning Finisher',
                role: 'finisher',
                bodyParts: ['cardio'],
                targetMuscles: ['cardiovascular system'],
                muscleGroup: 'cardiovascular system',
                optional: true,
            },
        ],
    },
    neck: {
        key: 'neck',
        kind: 'body_part',
        displayName: 'Neck & Upper Traps',
        targetCount: 2,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'neck_primary',
                label: 'Gentle Neck Mobility / Strength',
                role: 'main',
                bodyParts: ['neck'],
                targetMuscles: ['levator scapulae'],
                muscleGroup: 'levator scapulae',
            },
            {
                slotKey: 'neck_secondary',
                label: 'Complementary Neck Control',
                role: 'angle',
                bodyParts: ['neck'],
                targetMuscles: ['levator scapulae'],
                muscleGroup: 'levator scapulae',
                optional: true,
            },
        ],
    },
    // === SPECIFIC TARGET MUSCLES ===
    pectorals: {
        key: 'pectorals',
        kind: 'target_muscle',
        displayName: 'Pectorals (Chest)',
        targetCount: 5,
        slots: [
            { slotKey: 'pecs_main', label: 'Primary Horizontal Press', role: 'main', targetMuscles: ['pectorals'], movementPatterns: ['push'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'pectorals' },
            { slotKey: 'pecs_incline', label: 'Incline Press Angle', role: 'angle', targetMuscles: ['pectorals'], movementPatterns: ['push'], angleRegex: '(incline|upper|overhead)', muscleGroup: 'pectorals' },
            { slotKey: 'pecs_decline', label: 'Decline / Dip Angle', role: 'angle', targetMuscles: ['pectorals'], movementPatterns: ['push'], angleRegex: '(decline|dip|low|wide)', muscleGroup: 'pectorals' },
            { slotKey: 'pecs_fly', label: 'Pec Fly Isolation', role: 'isolation', targetMuscles: ['pectorals'], preferMechanic: 'isolation', angleRegex: '(fly|flye|crossover|pec|pullover)', muscleGroup: 'pectorals' },
            { slotKey: 'pecs_finisher', label: 'Pectoral Burnout Finisher', role: 'finisher', targetMuscles: ['pectorals'], allowMobilityOrStretch: true, muscleGroup: 'pectorals', optional: true },
        ],
    },
    lats: {
        key: 'lats',
        kind: 'target_muscle',
        displayName: 'Lats (Back Width)',
        targetCount: 5,
        slots: [
            { slotKey: 'lats_vert_main', label: 'Primary Vertical Lat Pull', role: 'main', targetMuscles: ['lats'], movementPatterns: ['pull'], angleRegex: '(pulldown|pull-up|pull up|chin-up)', isMainLift: true, muscleGroup: 'lats' },
            { slotKey: 'lats_row', label: 'Lat-Biased Row', role: 'compound', targetMuscles: ['lats'], movementPatterns: ['pull'], angleRegex: '(row|one arm|close|neutral)', muscleGroup: 'lats' },
            { slotKey: 'lats_pullover', label: 'Pullover / Straight-Arm Isolation', role: 'isolation', targetMuscles: ['lats'], angleRegex: '(pullover|straight arm|pushdown|extension)', muscleGroup: 'lats' },
            { slotKey: 'lats_unilateral', label: 'Unilateral Lat Focus', role: 'angle', targetMuscles: ['lats'], preferUnilateral: true, muscleGroup: 'lats' },
            { slotKey: 'lats_finisher', label: 'Lat Stretch / Finisher', role: 'finisher', targetMuscles: ['lats'], allowMobilityOrStretch: true, muscleGroup: 'lats', optional: true },
        ],
    },
    'upper back': {
        key: 'upper back',
        kind: 'target_muscle',
        displayName: 'Upper Back & Rhomboids',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'ub_row_main', label: 'Primary Upper-Back Row', role: 'main', targetMuscles: ['upper back'], movementPatterns: ['pull'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'upper back' },
            { slotKey: 'ub_wide_row', label: 'Wide / Chest-Supported Row', role: 'compound', targetMuscles: ['upper back'], movementPatterns: ['pull'], angleRegex: '(wide|chest supported|incline|t-bar|inverted)', muscleGroup: 'upper back' },
            { slotKey: 'ub_retraction', label: 'Scapular Retraction / Face Pull', role: 'isolation', targetMuscles: ['upper back'], angleRegex: '(face|pull apart|reverse|scapula|retraction)', muscleGroup: 'upper back' },
            { slotKey: 'ub_unilateral', label: 'Single-Arm Row Finisher', role: 'finisher', targetMuscles: ['upper back'], preferUnilateral: true, muscleGroup: 'upper back', optional: true },
        ],
    },
    traps: {
        key: 'traps',
        kind: 'target_muscle',
        displayName: 'Trapezius',
        targetCount: 3,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'traps_main', label: 'Primary Trap Shrug / Pull', role: 'main', targetMuscles: ['traps'], isMainLift: true, muscleGroup: 'traps' },
            { slotKey: 'traps_angle', label: 'Incline / Behind-Back Trap Variant', role: 'angle', targetMuscles: ['traps'], muscleGroup: 'traps' },
            { slotKey: 'traps_finisher', label: 'Upper Trap Finisher', role: 'finisher', targetMuscles: ['traps'], muscleGroup: 'traps', optional: true },
        ],
    },
    spine: {
        key: 'spine',
        kind: 'target_muscle',
        displayName: 'Spinal Erectors & Posture',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'spine_main', label: 'Spinal Extension / Hinge', role: 'main', targetMuscles: ['spine'], movementPatterns: ['hinge'], isMainLift: true, muscleGroup: 'spine' },
            { slotKey: 'spine_core', label: 'Postural Core Hold', role: 'compound', targetMuscles: ['spine'], movementPatterns: ['core', 'other'], muscleGroup: 'spine' },
            { slotKey: 'spine_mobility', label: 'Spinal Mobility & Stretch', role: 'finisher', targetMuscles: ['spine'], allowMobilityOrStretch: true, muscleGroup: 'spine', optional: true },
        ],
    },
    delts: {
        key: 'delts',
        kind: 'target_muscle',
        displayName: 'Deltoids',
        targetCount: 5,
        slots: [
            { slotKey: 'delts_press_main', label: 'Overhead Delt Press', role: 'main', targetMuscles: ['delts'], movementPatterns: ['push'], preferMechanic: 'compound', angleRegex: '(press|arnold|pike)', isMainLift: true, muscleGroup: 'delts' },
            { slotKey: 'delts_lateral', label: 'Side / Lateral Raise', role: 'isolation', targetMuscles: ['delts'], angleRegex: '(lateral|side|upright)', muscleGroup: 'delts' },
            { slotKey: 'delts_rear', label: 'Rear Delt Raise / Pull', role: 'angle', targetMuscles: ['delts'], movementPatterns: ['pull', 'rotation'], angleRegex: '(rear|reverse|bent)', muscleGroup: 'delts' },
            { slotKey: 'delts_front', label: 'Front Delt Raise', role: 'isolation', targetMuscles: ['delts'], angleRegex: '(front|anterior)', muscleGroup: 'delts' },
            { slotKey: 'delts_finisher', label: 'Shoulder Stability Finisher', role: 'finisher', targetMuscles: ['delts'], allowMobilityOrStretch: true, muscleGroup: 'delts', optional: true },
        ],
    },
    biceps: {
        key: 'biceps',
        kind: 'target_muscle',
        displayName: 'Biceps',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'biceps_main', label: 'Primary Biceps Curl', role: 'main', targetMuscles: ['biceps'], movementPatterns: ['pull'], isMainLift: true, muscleGroup: 'biceps' },
            { slotKey: 'biceps_incline_stretch', label: 'Incline / Stretched-Position Curl', role: 'angle', targetMuscles: ['biceps'], angleRegex: '(incline|preacher|cable|drag|bayesian)', muscleGroup: 'biceps' },
            { slotKey: 'biceps_brachialis', label: 'Hammer / Cross-Body Curl', role: 'isolation', targetMuscles: ['biceps'], angleRegex: '(hammer|cross|zottman|reverse|concentration)', muscleGroup: 'biceps' },
            { slotKey: 'biceps_finisher', label: 'Unilateral / Pump Finisher', role: 'finisher', targetMuscles: ['biceps'], preferUnilateral: true, muscleGroup: 'biceps', optional: true },
        ],
    },
    triceps: {
        key: 'triceps',
        kind: 'target_muscle',
        displayName: 'Triceps',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'triceps_main', label: 'Primary Triceps Compound / Extension', role: 'main', targetMuscles: ['triceps'], movementPatterns: ['push'], isMainLift: true, muscleGroup: 'triceps' },
            { slotKey: 'triceps_overhead', label: 'Overhead Long-Head Extension', role: 'angle', targetMuscles: ['triceps'], angleRegex: '(overhead|french|lying|skull|one arm)', muscleGroup: 'triceps' },
            { slotKey: 'triceps_pushdown', label: 'Pushdown / Kickback Isolation', role: 'isolation', targetMuscles: ['triceps'], angleRegex: '(pushdown|kickback|rope|reverse)', muscleGroup: 'triceps' },
            { slotKey: 'triceps_finisher', label: 'Bodyweight / Lockout Finisher', role: 'finisher', targetMuscles: ['triceps'], muscleGroup: 'triceps', optional: true },
        ],
    },
    forearms: {
        key: 'forearms',
        kind: 'target_muscle',
        displayName: 'Forearms',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'forearms_flex', label: 'Wrist Flexion Curl', role: 'main', targetMuscles: ['forearms'], isMainLift: true, muscleGroup: 'forearms' },
            { slotKey: 'forearms_rev', label: 'Reverse Wrist Extension', role: 'angle', targetMuscles: ['forearms'], angleRegex: '(reverse|extension|overhand)', muscleGroup: 'forearms' },
            { slotKey: 'forearms_grip', label: 'Radial / Grip Endurance', role: 'isolation', targetMuscles: ['forearms'], muscleGroup: 'forearms' },
            { slotKey: 'forearms_finisher', label: 'Forearm Burnout Finisher', role: 'finisher', targetMuscles: ['forearms'], muscleGroup: 'forearms', optional: true },
        ],
    },
    quads: {
        key: 'quads',
        kind: 'target_muscle',
        displayName: 'Quadriceps',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'quads_squat_main', label: 'Primary Squat / Leg Press', role: 'main', targetMuscles: ['quads'], movementPatterns: ['squat', 'push'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'quads' },
            { slotKey: 'quads_lunge', label: 'Unilateral Split Squat / Lunge', role: 'angle', targetMuscles: ['quads'], movementPatterns: ['lunge', 'squat'], preferUnilateral: true, muscleGroup: 'quads' },
            { slotKey: 'quads_iso', label: 'Quad Isolation / Extension', role: 'isolation', targetMuscles: ['quads'], angleRegex: '(extension|sissy|spanish|wall sit|step)', muscleGroup: 'quads' },
            { slotKey: 'quads_finisher', label: 'Quad Finisher / Mobility', role: 'finisher', targetMuscles: ['quads'], allowMobilityOrStretch: true, muscleGroup: 'quads', optional: true },
        ],
    },
    hamstrings: {
        key: 'hamstrings',
        kind: 'target_muscle',
        displayName: 'Hamstrings',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'hams_hinge_main', label: 'Primary Hip Hinge (RDL / Good Morning)', role: 'main', targetMuscles: ['hamstrings'], movementPatterns: ['hinge'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'hamstrings' },
            { slotKey: 'hams_curl', label: 'Knee-Flexion Leg Curl', role: 'isolation', targetMuscles: ['hamstrings'], angleRegex: '(curl|nordic|slider|glute-ham)', muscleGroup: 'hamstrings' },
            { slotKey: 'hams_unilateral', label: 'Single-Leg Hinge / Lunge', role: 'angle', targetMuscles: ['hamstrings'], preferUnilateral: true, muscleGroup: 'hamstrings' },
            { slotKey: 'hams_finisher', label: 'Hamstring Stretch / Finisher', role: 'finisher', targetMuscles: ['hamstrings'], allowMobilityOrStretch: true, muscleGroup: 'hamstrings', optional: true },
        ],
    },
    glutes: {
        key: 'glutes',
        kind: 'target_muscle',
        displayName: 'Glutes',
        targetCount: 5,
        slots: [
            { slotKey: 'glutes_warmup', label: 'Glute Activation Warm-Up', role: 'warmup', targetMuscles: ['glutes'], allowMobilityOrStretch: true, muscleGroup: 'glutes', optional: true },
            { slotKey: 'glutes_hinge_main', label: 'Hip Thrust / Bridge / Hinge Main', role: 'main', targetMuscles: ['glutes'], movementPatterns: ['hinge'], angleRegex: '(thrust|bridge|deadlift|pull through|swing)', isMainLift: true, muscleGroup: 'glutes' },
            { slotKey: 'glutes_squat', label: 'Deep Squat Pattern', role: 'compound', targetMuscles: ['glutes'], movementPatterns: ['squat'], muscleGroup: 'glutes' },
            { slotKey: 'glutes_lunge', label: 'Step-Up / Split Squat / Kickback', role: 'angle', targetMuscles: ['glutes'], movementPatterns: ['lunge', 'push'], preferUnilateral: true, muscleGroup: 'glutes' },
            { slotKey: 'glutes_abduction', label: 'Glute Medius / Burnout Finisher', role: 'finisher', targetMuscles: ['glutes', 'abductors'], angleRegex: '(kickback|abduct|clamshell|fire hydrant|monster|band)', muscleGroup: 'glutes', optional: true },
        ],
    },
    calves: {
        key: 'calves',
        kind: 'target_muscle',
        displayName: 'Calves',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'calves_main', label: 'Standing Calf Raise', role: 'main', targetMuscles: ['calves'], preferPosition: 'standing', isMainLift: true, muscleGroup: 'calves' },
            { slotKey: 'calves_seated', label: 'Seated / Bent-Knee Raise', role: 'angle', targetMuscles: ['calves'], angleRegex: '(seated|donkey|bent)', muscleGroup: 'calves' },
            { slotKey: 'calves_single', label: 'Unilateral Calf Raise', role: 'isolation', targetMuscles: ['calves'], preferUnilateral: true, muscleGroup: 'calves' },
            { slotKey: 'calves_stretch', label: 'Calf Finisher / Stretch', role: 'finisher', targetMuscles: ['calves'], allowMobilityOrStretch: true, muscleGroup: 'calves', optional: true },
        ],
    },
    abs: {
        key: 'abs',
        kind: 'target_muscle',
        displayName: 'Abdominals',
        targetCount: 5,
        slots: [
            { slotKey: 'abs_warmup', label: 'Core Activation', role: 'warmup', targetMuscles: ['abs'], allowMobilityOrStretch: true, muscleGroup: 'abs', optional: true },
            { slotKey: 'abs_main', label: 'Anti-Extension Core Main', role: 'main', targetMuscles: ['abs'], movementPatterns: ['core'], isMainLift: true, muscleGroup: 'abs' },
            { slotKey: 'abs_flexion', label: 'Upper & Lower Ab Flexion', role: 'compound', targetMuscles: ['abs'], movementPatterns: ['core'], muscleGroup: 'abs' },
            { slotKey: 'abs_rotation', label: 'Obliques & Rotation', role: 'angle', targetMuscles: ['abs'], movementPatterns: ['rotation', 'core'], angleRegex: '(twist|side|oblique|rotation|chop|wiper)', muscleGroup: 'abs' },
            { slotKey: 'abs_finisher', label: 'Plank / Hold Finisher', role: 'finisher', targetMuscles: ['abs'], allowMobilityOrStretch: true, muscleGroup: 'abs', optional: true },
        ],
    },
    'cardiovascular system': {
        key: 'cardiovascular system',
        kind: 'target_muscle',
        displayName: 'Cardiovascular Endurance',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'cvs_warmup', label: 'Cardio Warm-Up', role: 'warmup', targetMuscles: ['cardiovascular system'], muscleGroup: 'cardiovascular system', optional: true },
            { slotKey: 'cvs_main', label: 'Main Conditioning Work', role: 'main', targetMuscles: ['cardiovascular system'], isMainLift: true, muscleGroup: 'cardiovascular system' },
            { slotKey: 'cvs_var', label: 'Interval Variation', role: 'angle', targetMuscles: ['cardiovascular system'], muscleGroup: 'cardiovascular system' },
            { slotKey: 'cvs_finish', label: 'Cooldown Cardio Finisher', role: 'finisher', targetMuscles: ['cardiovascular system'], muscleGroup: 'cardiovascular system', optional: true },
        ],
    },
    'levator scapulae': {
        key: 'levator scapulae',
        kind: 'target_muscle',
        displayName: 'Neck (Levator Scapulae)',
        targetCount: 2,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'neck_ls_1', label: 'Primary Neck Release / Control', role: 'main', targetMuscles: ['levator scapulae'], muscleGroup: 'levator scapulae' },
            { slotKey: 'neck_ls_2', label: 'Secondary Neck Stretch / Control', role: 'angle', targetMuscles: ['levator scapulae'], muscleGroup: 'levator scapulae', optional: true },
        ],
    },
    // === SPLITS ===
    push: {
        key: 'push',
        kind: 'split',
        displayName: 'Push Day (Chest, Shoulders & Triceps)',
        targetCount: 6,
        slots: [
            { slotKey: 'push_warmup', label: 'Upper Push Warm-Up', role: 'warmup', bodyParts: ['chest', 'shoulders'], allowMobilityOrStretch: true, muscleGroup: 'chest', optional: true },
            { slotKey: 'push_chest_main', label: 'Main Chest Press', role: 'main', bodyParts: ['chest'], targetMuscles: ['pectorals'], movementPatterns: ['push'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'pectorals' },
            { slotKey: 'push_shoulder_main', label: 'Overhead Shoulder Press', role: 'main', bodyParts: ['shoulders'], targetMuscles: ['delts'], movementPatterns: ['push'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'delts' },
            { slotKey: 'push_chest_angle', label: 'Incline Press / Chest Fly', role: 'angle', bodyParts: ['chest'], targetMuscles: ['pectorals'], muscleGroup: 'pectorals' },
            { slotKey: 'push_lateral_delt', label: 'Lateral / Anterior Delt Isolation', role: 'isolation', bodyParts: ['shoulders'], targetMuscles: ['delts'], angleRegex: '(lateral|front|side raise)', muscleGroup: 'delts' },
            { slotKey: 'push_triceps_finisher', label: 'Triceps Extension / Lockout', role: 'finisher', bodyParts: ['upper arms'], targetMuscles: ['triceps'], movementPatterns: ['push'], isMainLift: true, muscleGroup: 'triceps' },
        ],
    },
    pull: {
        key: 'pull',
        kind: 'split',
        displayName: 'Pull Day (Back, Rear Delts & Biceps)',
        targetCount: 6,
        slots: [
            { slotKey: 'pull_warmup', label: 'Upper Back & Scapular Warm-Up', role: 'warmup', bodyParts: ['back', 'shoulders'], targetMuscles: ['delts', 'upper back', 'lats'], allowMobilityOrStretch: true, muscleGroup: 'upper back', optional: true },
            { slotKey: 'pull_vertical_main', label: 'Vertical Lat Pull', role: 'main', bodyParts: ['back'], targetMuscles: ['lats'], movementPatterns: ['pull'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'lats' },
            { slotKey: 'pull_row_main', label: 'Horizontal Row (Upper Back)', role: 'compound', bodyParts: ['back'], targetMuscles: ['upper back', 'lats'], movementPatterns: ['pull'], preferMechanic: 'compound', muscleGroup: 'upper back' },
            { slotKey: 'pull_rear_delt', label: 'Rear Delt / Upper Back Pull', role: 'angle', bodyParts: ['shoulders', 'back'], targetMuscles: ['delts', 'upper back', 'traps'], movementPatterns: ['pull', 'rotation'], angleRegex: '(rear|face|reverse|shrug|pull apart)', muscleGroup: 'delts' },
            { slotKey: 'pull_biceps_main', label: 'Main Biceps Curl', role: 'main', bodyParts: ['upper arms'], targetMuscles: ['biceps'], movementPatterns: ['pull'], isMainLift: true, muscleGroup: 'biceps' },
            { slotKey: 'pull_forearm_finisher', label: 'Hammer Curl / Grip Finisher', role: 'finisher', bodyParts: ['upper arms', 'lower arms'], targetMuscles: ['biceps', 'forearms'], muscleGroup: 'forearms', optional: true },
        ],
    },
    legs: {
        key: 'legs',
        kind: 'split',
        displayName: 'Leg Day (Quads, Hamstrings, Glutes & Calves)',
        targetCount: 6,
        slots: [
            { slotKey: 'legs_day_warmup', label: 'Lower-Body Mobility Warm-Up', role: 'warmup', bodyParts: ['upper legs', 'waist'], allowMobilityOrStretch: true, muscleGroup: 'upper legs', optional: true },
            { slotKey: 'legs_day_squat', label: 'Squat Main Pattern', role: 'main', bodyParts: ['upper legs'], targetMuscles: ['quads', 'glutes'], movementPatterns: ['squat', 'push'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'quads' },
            { slotKey: 'legs_day_hinge', label: 'Posterior Hinge (Hamstrings / Glutes)', role: 'main', bodyParts: ['upper legs'], targetMuscles: ['hamstrings', 'glutes'], movementPatterns: ['hinge'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'hamstrings' },
            { slotKey: 'legs_day_lunge', label: 'Unilateral Lunge / Split Squat', role: 'angle', bodyParts: ['upper legs'], movementPatterns: ['lunge'], preferUnilateral: true, muscleGroup: 'glutes' },
            { slotKey: 'legs_day_iso', label: 'Leg Isolation Accessory', role: 'isolation', bodyParts: ['upper legs'], preferMechanic: 'isolation', muscleGroup: 'upper legs' },
            { slotKey: 'legs_day_calves', label: 'Calves Finisher', role: 'finisher', bodyParts: ['lower legs'], targetMuscles: ['calves'], isMainLift: true, muscleGroup: 'calves', optional: true },
        ],
    },
    upper_body: {
        key: 'upper_body',
        kind: 'split',
        displayName: 'Upper Body Strength',
        targetCount: 6,
        slots: [
            { slotKey: 'upper_warmup', label: 'Shoulder & Chest Warm-Up', role: 'warmup', bodyParts: ['shoulders', 'chest'], targetMuscles: ['delts', 'pectorals'], allowMobilityOrStretch: true, muscleGroup: 'shoulders', optional: true },
            { slotKey: 'upper_push_main', label: 'Horizontal Chest Press', role: 'main', bodyParts: ['chest'], targetMuscles: ['pectorals'], movementPatterns: ['push'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'pectorals' },
            { slotKey: 'upper_pull_main', label: 'Back Pull / Row', role: 'main', bodyParts: ['back'], targetMuscles: ['lats', 'upper back'], movementPatterns: ['pull'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'lats' },
            { slotKey: 'upper_shoulders', label: 'Shoulder Press / Raise', role: 'compound', bodyParts: ['shoulders'], targetMuscles: ['delts'], isMainLift: true, muscleGroup: 'delts' },
            { slotKey: 'upper_biceps', label: 'Biceps Curl', role: 'isolation', bodyParts: ['upper arms'], targetMuscles: ['biceps'], isMainLift: true, muscleGroup: 'biceps' },
            { slotKey: 'upper_triceps_core', label: 'Triceps / Core Finisher', role: 'finisher', bodyParts: ['upper arms', 'waist'], targetMuscles: ['triceps', 'abs'], isMainLift: true, muscleGroup: 'triceps', optional: true },
        ],
    },
    arms: {
        key: 'arms',
        kind: 'split',
        displayName: 'Arms (Biceps, Triceps & Forearms)',
        targetCount: 5,
        slots: [
            { slotKey: 'arm_bi_1', label: 'Primary Biceps Curl', role: 'main', bodyParts: ['upper arms'], targetMuscles: ['biceps'], isMainLift: true, muscleGroup: 'biceps' },
            { slotKey: 'arm_tri_1', label: 'Primary Triceps Press / Extension', role: 'main', bodyParts: ['upper arms'], targetMuscles: ['triceps'], isMainLift: true, muscleGroup: 'triceps' },
            { slotKey: 'arm_bi_2', label: 'Incline / Hammer Biceps Variant', role: 'angle', bodyParts: ['upper arms'], targetMuscles: ['biceps'], muscleGroup: 'biceps' },
            { slotKey: 'arm_tri_2', label: 'Triceps Isolation Variant', role: 'angle', bodyParts: ['upper arms'], targetMuscles: ['triceps'], muscleGroup: 'triceps' },
            { slotKey: 'arm_forearm_finisher', label: 'Forearms & Grip Finisher', role: 'finisher', bodyParts: ['lower arms'], targetMuscles: ['forearms'], muscleGroup: 'forearms', optional: true },
        ],
    },
    full_body: {
        key: 'full_body',
        kind: 'split',
        displayName: 'Full Body Functional Workout',
        targetCount: 6,
        slots: [
            { slotKey: 'fb_warmup', label: 'Dynamic Full-Body Warm-Up', role: 'warmup', allowMobilityOrStretch: true, muscleGroup: 'mobility', optional: true },
            { slotKey: 'fb_lower_squat', label: 'Lower-Body Squat / Lunge', role: 'main', bodyParts: ['upper legs'], targetMuscles: ['quads', 'glutes'], movementPatterns: ['squat', 'lunge'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'quads' },
            { slotKey: 'fb_push', label: 'Upper Push (Chest / Shoulders)', role: 'main', bodyParts: ['chest', 'shoulders'], targetMuscles: ['pectorals', 'delts'], movementPatterns: ['push'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'pectorals' },
            { slotKey: 'fb_pull', label: 'Upper Pull (Lats / Upper Back)', role: 'main', bodyParts: ['back'], targetMuscles: ['lats', 'upper back'], movementPatterns: ['pull'], preferMechanic: 'compound', isMainLift: true, muscleGroup: 'lats' },
            { slotKey: 'fb_hinge', label: 'Posterior Hinge / Glutes', role: 'compound', bodyParts: ['upper legs', 'back'], targetMuscles: ['hamstrings', 'glutes'], movementPatterns: ['hinge'], isMainLift: true, muscleGroup: 'hamstrings' },
            { slotKey: 'fb_core_finisher', label: 'Core & Conditioning Finisher', role: 'finisher', bodyParts: ['waist', 'cardio'], targetMuscles: ['abs', 'cardiovascular system'], muscleGroup: 'abs', optional: true },
        ],
    },
    mobility: {
        key: 'mobility',
        kind: 'split',
        displayName: 'Mobility & Recovery Flow',
        targetCount: 5,
        allowPoolShortening: true,
        slots: [
            { slotKey: 'mob_upper', label: 'Upper Body Mobility / Stretch', role: 'warmup', bodyParts: ['chest', 'shoulders', 'back', 'neck'], allowMobilityOrStretch: true, allowedExerciseTypes: ['stretch', 'mobility'], muscleGroup: 'upper_mobility' },
            { slotKey: 'mob_spine', label: 'Spine & Core Decompression', role: 'angle', bodyParts: ['back', 'waist'], allowMobilityOrStretch: true, allowedExerciseTypes: ['stretch', 'mobility'], muscleGroup: 'spine' },
            { slotKey: 'mob_hips', label: 'Hip & Posterior Chain Release', role: 'angle', bodyParts: ['upper legs'], allowMobilityOrStretch: true, allowedExerciseTypes: ['stretch', 'mobility'], muscleGroup: 'glutes' },
            { slotKey: 'mob_lower', label: 'Lower Leg & Ankle Mobility', role: 'finisher', bodyParts: ['lower legs', 'upper legs'], allowMobilityOrStretch: true, allowedExerciseTypes: ['stretch', 'mobility'], muscleGroup: 'calves', optional: true },
        ],
    },
    yoga: {
        key: 'yoga',
        kind: 'split',
        displayName: 'Yoga & Mindful Asana Flow',
        targetCount: 5,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'yoga_warmup',
                label: 'Spine & Grounding Warm-Up',
                role: 'warmup',
                bodyParts: ['back', 'upper legs'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'cat cow|childs pose|downward facing dog|upward facing dog|seated spinal twist|vajrasana',
                muscleGroup: 'spine',
            },
            {
                slotKey: 'yoga_standing_power',
                label: 'Standing Warrior / Balance Asana',
                role: 'main',
                bodyParts: ['upper legs', 'waist'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'warrior|tree pose|triangle pose|garland yogic|low lunge',
                muscleGroup: 'quads',
            },
            {
                slotKey: 'yoga_flow_hinge',
                label: 'Inversion / Side Angle Flow',
                role: 'angle',
                bodyParts: ['back', 'waist', 'upper legs'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'downward facing dog|triangle pose|low lunge|world greatest|upward facing dog',
                muscleGroup: 'hamstrings',
            },
            {
                slotKey: 'yoga_hip_open',
                label: 'Hip & Pelvic Opener',
                role: 'angle',
                bodyParts: ['upper legs', 'back'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'pigeon|garland|butterfly|low lunge|seated forward fold',
                muscleGroup: 'glutes',
            },
            {
                slotKey: 'yoga_cooldown',
                label: 'Seated / Restorative Cool-Down',
                role: 'finisher',
                bodyParts: ['back', 'upper legs', 'waist'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'childs pose|seated spinal twist|legs up the wall|sukhasana|padmasana|vajrasana|seated forward fold',
                muscleGroup: 'spine',
                optional: true,
            },
        ],
    },
    meditation: {
        key: 'meditation',
        kind: 'split',
        displayName: 'Meditation & Pranayama Breathwork',
        targetCount: 4,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'med_posture',
                label: 'Grounded Meditation Seat',
                role: 'warmup',
                bodyParts: ['back', 'upper legs'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'sukhasana|padmasana|vajrasana|anjali mudra',
                muscleGroup: 'spine',
            },
            {
                slotKey: 'med_pranayama',
                label: 'Pranayama & Breath Regulation',
                role: 'angle',
                bodyParts: ['waist', 'back'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'anulom vilom|box breathing|anjali mudra|breathing',
                muscleGroup: 'abs',
            },
            {
                slotKey: 'med_calm',
                label: 'Mindful Calm & Neck/Spine Release',
                role: 'angle',
                bodyParts: ['back', 'neck', 'upper legs'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'childs pose|vajrasana|sukhasana|padmasana|seated spinal twist|neck side stretch|side push neck stretch',
                muscleGroup: 'spine',
            },
            {
                slotKey: 'med_restorative',
                label: 'Restorative Winding Down',
                role: 'finisher',
                bodyParts: ['upper legs', 'back'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'legs up the wall|childs pose|supine knee to chest|seated spinal twist',
                muscleGroup: 'hamstrings',
                optional: true,
            },
        ],
    },
    stretching: {
        key: 'stretching',
        kind: 'split',
        displayName: 'Full-Body Stretching & Flexibility',
        targetCount: 5,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'str_upper_neck',
                label: 'Chest, Thoracic & Neck Opening',
                role: 'warmup',
                bodyParts: ['chest', 'back', 'neck'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'chest opener|thread the needle|cat cow|neck side|side push neck|upward facing dog',
                muscleGroup: 'pectorals',
            },
            {
                slotKey: 'str_hamstring',
                label: 'Hamstring & Posterior Chain Stretch',
                role: 'angle',
                bodyParts: ['upper legs', 'back'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'seated forward fold|standing forward fold|downward facing dog|legs up the wall|triangle pose',
                muscleGroup: 'hamstrings',
            },
            {
                slotKey: 'str_hips',
                label: 'Hips, Groin & Glute Stretch',
                role: 'angle',
                bodyParts: ['upper legs', 'back'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'butterfly|pigeon|supine knee to chest|low lunge|world greatest',
                muscleGroup: 'adductors',
            },
            {
                slotKey: 'str_quad_lunge',
                label: 'Quad & Hip Flexor Stretch',
                role: 'angle',
                bodyParts: ['upper legs'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'standing quad|low lunge|world greatest',
                muscleGroup: 'quads',
            },
            {
                slotKey: 'str_spine_calm',
                label: 'Spine Decompression Cool-Down',
                role: 'finisher',
                bodyParts: ['back', 'upper legs'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'childs pose|seated spinal twist|supine knee to chest|thread the needle',
                muscleGroup: 'spine',
                optional: true,
            },
        ],
    },
    athletic: {
        key: 'athletic',
        kind: 'split',
        displayName: 'Athletic Training, Agility & Mobility',
        targetCount: 5,
        allowPoolShortening: true,
        slots: [
            {
                slotKey: 'ath_prep',
                label: 'Dynamic Mobility Warm-Up',
                role: 'warmup',
                bodyParts: ['upper legs', 'back'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['mobility', 'stretch'],
                requireAngleMatch: true,
                angleRegex: 'world greatest stretch|low lunge|downward facing dog|cat cow',
                muscleGroup: 'glutes',
            },
            {
                slotKey: 'ath_speed',
                label: 'Speed & Footwork Drill',
                role: 'main',
                bodyParts: ['cardio'],
                allowedExerciseTypes: ['cardio', 'plyometric'],
                requireAngleMatch: true,
                angleRegex: 'a-skip|butt kicks|high knees|mountain climber',
                muscleGroup: 'cardiovascular system',
            },
            {
                slotKey: 'ath_agility',
                label: 'Lateral Agility Drill',
                role: 'compound',
                bodyParts: ['cardio'],
                allowedExerciseTypes: ['cardio', 'plyometric'],
                requireAngleMatch: true,
                angleRegex: 'lateral shuffle|skater hops|scissor jumps|star jump',
                muscleGroup: 'cardiovascular system',
            },
            {
                slotKey: 'ath_balance',
                label: 'Single-Leg Stability & Power',
                role: 'angle',
                bodyParts: ['upper legs', 'cardio'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['mobility', 'plyometric', 'cardio', 'strength'],
                requireAngleMatch: true,
                angleRegex: 'single leg balance|lunge|skater|garland|warrior',
                muscleGroup: 'hamstrings',
            },
            {
                slotKey: 'ath_cooldown',
                label: 'Post-Drill Athletic Recovery Stretch',
                role: 'finisher',
                bodyParts: ['upper legs', 'back'],
                allowMobilityOrStretch: true,
                allowedExerciseTypes: ['stretch', 'mobility'],
                requireAngleMatch: true,
                angleRegex: 'standing quad|standing forward fold|downward facing dog|pigeon',
                muscleGroup: 'quads',
                optional: true,
            },
        ],
    },
};
const KEYWORD_MATCHERS = [
    // Specific target muscles first (high specificity)
    { key: 'pectorals', regex: /\b(pectorals?|pecs?)\b/i, kind: 'target_muscle' },
    { key: 'lats', regex: /\b(lats?|latissimus|v[- ]?taper)\b/i, kind: 'target_muscle' },
    { key: 'upper back', regex: /\b(upper[- ]?back|rhomboids?|mid[- ]?back)\b/i, kind: 'target_muscle' },
    { key: 'traps', regex: /\b(traps?|trapezius)\b/i, kind: 'target_muscle' },
    { key: 'spine', regex: /\b(erector(s| spinae)?)\b/i, kind: 'target_muscle' },
    { key: 'delts', regex: /\b(delts?|deltoids?|rear delt|side delt|front delt)\b/i, kind: 'target_muscle' },
    { key: 'biceps', regex: /\b(biceps?)\b/i, kind: 'target_muscle' },
    { key: 'triceps', regex: /\b(triceps?)\b/i, kind: 'target_muscle' },
    { key: 'forearms', regex: /\b(fore[- ]?arms?|forarms?|wrists?|grip(?: strength)?|brachioradialis)\b/i, kind: 'target_muscle' },
    { key: 'quads', regex: /\b(quads?|quadriceps?|front thigh)\b/i, kind: 'target_muscle' },
    { key: 'hamstrings', regex: /\b(hamstrings?)\b/i, kind: 'target_muscle' },
    { key: 'glutes', regex: /\b(glutes?|glute|booty|butt(?:ocks)?)\b/i, kind: 'target_muscle' },
    { key: 'calves', regex: /\b(calves|calf)\b/i, kind: 'target_muscle' },
    { key: 'abs', regex: /\b(abs|abdominals?|six[- ]?pack|obliques?|stomach)\b/i, kind: 'target_muscle' },
    { key: 'cardiovascular system', regex: /\b(cardiovascular( system)?)\b/i, kind: 'target_muscle' },
    { key: 'levator scapulae', regex: /\b(levator scapulae)\b/i, kind: 'target_muscle' },
    // Body parts
    { key: 'chest', regex: /\b(chest|chhati|seena)\b/i, kind: 'body_part' },
    { key: 'back', regex: /\b(back|kamar|peeth)\b/i, kind: 'body_part' },
    { key: 'shoulders', regex: /\b(shoulders?|kandhe)\b/i, kind: 'body_part' },
    { key: 'upper arms', regex: /\b(upper arms?)\b/i, kind: 'body_part' },
    { key: 'lower arms', regex: /\b(lower arms?)\b/i, kind: 'body_part' },
    { key: 'upper legs', regex: /\b(upper legs?|thighs?)\b/i, kind: 'body_part' },
    { key: 'lower legs', regex: /\b(lower legs?|shins?)\b/i, kind: 'body_part' },
    { key: 'waist', regex: /\b(waist|core|pet|tummy|belly)\b/i, kind: 'body_part' },
    { key: 'cardio', regex: /\b(cardio|hiit|stamina|endurance|conditioning|fat burn)\b/i, kind: 'body_part' },
    { key: 'neck', regex: /\b(neck|gardan)\b/i, kind: 'body_part' },
    // Wellness, Mindful Meditation, Yoga, Stretching & Athletic modalities before generic splits
    { key: 'meditation', regex: /\b(meditat\w*|pranayam\w*|breath(?:ing|work)?|mindful\w*|anulom(?:\s+vilom)?|box breathing|sukhasana|padmasana|anjali mudra|calm(?:ing)?\s+(?:session|plan|routine)|relaxation)\b/i, kind: 'split' },
    { key: 'yoga', regex: /\b(yoga|asana|surya|vinyasa|warrior\s*(?:i|ii|1|2)?|downward(?:\s+facing)?\s+dog|child'?s?\s+pose|pigeon\s+pose|tree\s+pose|triangle\s+pose|cat[- ]?cow|garland\s+squat|malasana|vajrasana|padmasana)\b/i, kind: 'split' },
    { key: 'stretching', regex: /\b(stretch(?:ing)?|flexib(?:ility|le)|posture\s+stretch|forward\s+fold|butterfly\s+stretch|quad\s+stretch|thread\s+the\s+needle|chest\s+opener|cooldown\s+stretch)\b/i, kind: 'split' },
    { key: 'athletic', regex: /\b(athletic(?:\s+training)?|agility|plyo\w*|a-?skip|lateral\s+shuffle|butt\s+kicks?|single\s+leg\s+balance|world'?s?\s+greatest\s+stretch|speed\s+drill|footwork)\b/i, kind: 'split' },
    // Training splits
    { key: 'push', regex: /\b(push day|push workout|\bpush\b)\b/i, kind: 'split' },
    { key: 'pull', regex: /\b(pull day|pull workout|\bpull\b)\b/i, kind: 'split' },
    { key: 'legs', regex: /\b(legs?|leg day|lower[- ]?body)\b/i, kind: 'split' },
    { key: 'upper_body', regex: /\b(upper[- ]?body|upper day)\b/i, kind: 'split' },
    { key: 'arms', regex: /\b(\barms?\b|arm day)\b/i, kind: 'split' },
    { key: 'full_body', regex: /\b(full[- ]?body|whole[- ]?body|total[- ]?body)\b/i, kind: 'split' },
    { key: 'mobility', regex: /\b(mobility|recovery flow|warm[- ]?up)\b/i, kind: 'split' },
];
/**
 * Strips negated / injury contexts before matching focus keywords so
 * "chest workout avoiding shoulder pain" or "leg injury, avoid legs" doesn't misread "shoulder"/"leg" as a requested focus.
 */
function stripPainAndAvoidanceClauses(rawText) {
    return rawText
        // Strip source/old workout focus in replacement phrasings ("change my chest workout to triceps", "replace chest with triceps", "switch from chest to triceps")
        .replace(/\b(?:change|switch|replace|convert|turn|update|modify|swap)\s+(?:my\s+|this\s+|the\s+|today['’]?s?\s+|tomorrow['’]?s?\s+|tommorow['’]?s?\s+|tomorow['’]?s?\s+)?(?:current\s+|old\s+|previous\s+)?(?:(?:upper|lower|full)\s+)?(?:[a-z]+\s+){0,2}?(?:chest|back|legs?|arms?|biceps?|triceps?|shoulders?|abs?|core|cardio|glutes?|quads?|hamstrings?|calves?|full\s*body|upper\s*body|lower\s*body|push|pull|ppl)\s*(?:workout|plan|routine|session|day|focus|exercises?)?\s+(?:to|into|with|for)\b/gi, ' ')
        .replace(/\bfrom\s+(?:a\s+|an\s+|the\s+|my\s+)?(?:(?:upper|lower|full)\s+)?(?:[a-z]+\s+)?(?:chest|back|legs?|arms?|biceps?|triceps?|shoulders?|abs?|core|cardio|glutes?|quads?|hamstrings?|calves?|full\s*body|upper\s*body|lower\s*body|push|pull|ppl)\s*(?:workout|plan|routine|session|day|focus|exercises?)?\s+(?:to|into)\b/gi, ' ')
        // Strip complaint phrasing ("it still shows chest", "still chest workout") so the unwanted muscle isn't selected
        .replace(/\b(?:still\s+(?:shows?|showing|has|having|stuck\s+on|is)|currently\s+(?:shows?|showing|is))\s+(?:a\s+|an\s+|the\s+|my\s+)?(?:(?:upper|lower|full)\s+)?(?:[a-z]+\s+)?(?:workout|plan|routine|session|day|chest|back|legs?|arms?|biceps?|triceps?|shoulders?|abs?|core|cardio|glutes?|quads?|hamstrings?|calves?|push|pull)(?:\s+(?:workout|plan|routine|session|day))?\b/gi, ' ')
        // Strip short avoidance/exclusion clauses without bleeding past commas or into the next positive target
        .replace(/\b(?:avoid|avoiding|without|no pressure on|bad|hurt|hurting|injured|injury|pain in|painful|sore|strain(?:ed)?|issue with|problem in|not|no|except|skip|instead of|rather than|don'?t want|remove|drop)\s+(?:a\s+|an\s+|the\s+|my\s+)?(?:(?:upper|lower|full)\s+)?[a-z]+(?:\s+[a-z]+)?(?:\s+(?:workout|plan|routine|session|day|pain|injury|hurt|ache|sore|strain|issue|problem))?/gi, ' ')
        .replace(/\b(?:my\s+)?(knee|leg|ankle|hip|shoulder|neck|elbow|wrist|back|lower back|upper back)\s+(pain|injury|hurt|hurts|ache|sore|soreness|strain|issue|problem)\b/gi, ' ');
}
function parseWorkoutRequest(message) {
    const raw = String(message || '').trim();
    const cleanForFocus = stripPainAndAvoidanceClauses(raw);
    // Swap vs variation detection
    const replaceAll = /\b(something different|completely different|another workout|new workout|fresh workout|make another|another one|regenerate|try again|change (?:everything|all|the workout)|different routine|variety|mix it up)\b/i.test(raw);
    const explicitSingleSlotWords = /\b(exercises?|movements?|moves?|slots?|items?|number|#\s*\d+|first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\b/i.test(raw);
    const wholeWorkoutWords = /\b(workout|plan|routine|session|day)\b/i.test(raw);
    const looksLikeReplaceWithTarget = /\b(?:replace|change|switch|turn|convert)\b/i.test(raw) &&
        !explicitSingleSlotWords &&
        /\b(?:to|into|with|for)\b/i.test(raw);
    const swapSingle = !replaceAll &&
        !wholeWorkoutWords &&
        !looksLikeReplaceWithTarget &&
        /\b(swap(?:\s+this|\s+out|\s+exercise|\s+it)?|replace(?:\s+this|\s+one|\s+it)?|change\s+(?:this|one|exercise)|alternative\s+(?:for|to))\b/i.test(raw);
    let swapTargetHint = null;
    if (swapSingle) {
        const numMatch = raw.match(/\b(?:exercise|number|slot|#)\s*(\d+)\b/i) || raw.match(/\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\b/i);
        if (numMatch) {
            swapTargetHint = numMatch[1];
        }
        else {
            const namedMatch = raw.match(/(?:swap|replace|alternative\s+(?:for|to))\s+(?:the\s+)?(.{3,45})$/i);
            if (namedMatch && !/^(this|it|one|exercise|an exercise|this exercise)$/i.test(namedMatch[1].trim())) {
                swapTargetHint = namedMatch[1].trim();
            }
        }
    }
    // Place overrides
    let locationOverride = null;
    if (/\b(at home|home workout|for home|ghar par|ghar pe|\bhome\b)\b/i.test(raw)) {
        locationOverride = 'home';
    }
    else if (/\b(at gym|at the gym|gym workout|for gym|\bgym\b)\b/i.test(raw)) {
        locationOverride = 'gym';
    }
    // Equipment overrides
    const noEquipmentRequested = /\b(no[- ]?equipment|without equipment|no gear|no weights|body[- ]?weight only|only body[- ]?weight|bina equipment)\b/i.test(raw);
    let equipmentOverride = null;
    let strictEquipmentOnly = false;
    if (noEquipmentRequested) {
        equipmentOverride = [];
        strictEquipmentOnly = true;
    }
    else {
        const matchedEquip = new Set();
        const hasOnly = /\b(only|just|sirf)\b/i.test(raw);
        for (const [kw, canonicalList] of Object.entries(exports.EQUIPMENT_ALIAS_MAP)) {
            const re = new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'i');
            if (re.test(raw)) {
                for (const item of canonicalList)
                    matchedEquip.add(item);
            }
        }
        if (matchedEquip.size > 0) {
            equipmentOverride = [...matchedEquip];
            // Treat specific mentions like "dumbbell workout" / "dumbbell only" / "kettlebell workout" as strict if asked with "only" or explicit equipment focus
            strictEquipmentOnly = hasOnly || /\b(dumbbell|kettlebell|resistance band|band|barbell|cable)\s+(only|workout|session|routine|exercises?)\b/i.test(raw);
        }
    }
    // Focus keys extraction from cleaned message
    const matched = [];
    const seenKeys = new Set();
    for (const m of KEYWORD_MATCHERS) {
        if (m.regex.test(cleanForFocus)) {
            if (seenKeys.has(m.key))
                continue;
            // Avoid double-matching 'back' if 'upper back' already matched unless user explicitly said back & something else
            if (m.key === 'back' && seenKeys.has('upper back'))
                continue;
            if (m.key === 'legs' && (seenKeys.has('upper legs') || seenKeys.has('lower legs') || seenKeys.has('quads') || seenKeys.has('hamstrings') || seenKeys.has('glutes') || seenKeys.has('calves')))
                continue;
            if (m.key === 'arms' && (seenKeys.has('upper arms') || seenKeys.has('lower arms') || seenKeys.has('biceps') || seenKeys.has('triceps') || seenKeys.has('forearms')))
                continue;
            if (m.key === 'waist' && seenKeys.has('abs'))
                continue;
            if ((m.key === 'full_body' || m.key === 'upper_body') && seenKeys.size > 0)
                continue;
            seenKeys.add(m.key);
            matched.push({ key: m.key, kind: m.kind });
        }
    }
    // Remove overly broad split keys when specific body parts are combined (e.g. "chest + triceps" shouldn't pull "arms" unless arms was explicit, which was filtered above)
    const focusKeys = matched.map((m) => m.key);
    let requestKind = 'open';
    if (swapSingle) {
        requestKind = 'swap';
    }
    else if (replaceAll) {
        requestKind = 'variation';
    }
    else if (focusKeys.length > 1) {
        requestKind = 'combination';
    }
    else if (focusKeys.length === 1) {
        requestKind = matched[0].kind;
    }
    else {
        requestKind = 'open';
    }
    return {
        requestKind,
        focusKeys,
        equipmentOverride,
        strictEquipmentOnly,
        noEquipmentRequested,
        locationOverride,
        replaceAll,
        swapSingle,
        swapTargetHint,
    };
}
/**
 * Composes slot list dynamically for any single focus or combination (e.g., ['chest', 'triceps'])
 * using FOCUS_SLOT_TEMPLATES with zero hardcoded exercise lists.
 */
function buildSlotsForFocusKeys(focusKeys) {
    const keys = focusKeys.filter((k) => Boolean(exports.FOCUS_SLOT_TEMPLATES[k]));
    if (keys.length === 0) {
        const fb = exports.FOCUS_SLOT_TEMPLATES.full_body;
        return {
            displayName: fb.displayName,
            targetCount: fb.targetCount,
            allowPoolShortening: Boolean(fb.allowPoolShortening),
            slots: [...fb.slots],
        };
    }
    if (keys.length === 1) {
        const t = exports.FOCUS_SLOT_TEMPLATES[keys[0]];
        return {
            displayName: t.displayName,
            targetCount: t.targetCount,
            allowPoolShortening: Boolean(t.allowPoolShortening),
            slots: [...t.slots],
        };
    }
    // Combination (e.g. chest + triceps, back + biceps, shoulders + abs):
    // Take warmup from primary focus (if any), main+angle slots proportionally across focuses, total ~6 slots
    const templates = keys.map((k) => exports.FOCUS_SLOT_TEMPLATES[k]);
    const combinedSlots = [];
    const primarySlots = templates[0].slots;
    const firstWarmup = primarySlots.find((s) => s.role === 'warmup');
    if (firstWarmup)
        combinedSlots.push({ ...firstWarmup, optional: true });
    const perFocusBudget = keys.length === 2 ? 3 : 2;
    for (const tpl of templates) {
        const nonWarmup = tpl.slots.filter((s) => s.role !== 'warmup' && s.role !== 'finisher');
        for (const s of nonWarmup.slice(0, perFocusBudget)) {
            combinedSlots.push(s);
        }
    }
    const lastFinisher = templates[templates.length - 1].slots.find((s) => s.role === 'finisher');
    if (lastFinisher && combinedSlots.length < 6) {
        combinedSlots.push({ ...lastFinisher, optional: true });
    }
    return {
        displayName: templates.map((t) => t.displayName).join(' + '),
        targetCount: Math.min(6, Math.max(4, combinedSlots.length)),
        allowPoolShortening: templates.some((t) => t.allowPoolShortening),
        slots: combinedSlots,
    };
}
const GOAL_PRESCRIPTION = {
    weight_gain: { setsBase: 4, repsMin: 6, repsMax: 10, restSec: 90, intensity: 4 },
    weight_loss: { setsBase: 3, repsMin: 12, repsMax: 16, restSec: 35, intensity: 3 },
    weight_management: { setsBase: 3, repsMin: 10, repsMax: 12, restSec: 55, intensity: 3 },
    metabolic_fitness: { setsBase: 3, repsMin: 10, repsMax: 14, restSec: 45, intensity: 3 },
    energy_vitality: { setsBase: 3, repsMin: 10, repsMax: 12, restSec: 50, intensity: 2 },
    pcos_pcod: { setsBase: 3, repsMin: 10, repsMax: 12, restSec: 60, intensity: 3 },
    thyroid_health: { setsBase: 3, repsMin: 10, repsMax: 12, restSec: 60, intensity: 2 },
};
const MOOD_ADJUSTMENTS = {
    'Low Energy': {
        setsDelta: -1,
        repsDelta: -2,
        restDeltaSec: 20,
        intensityDelta: -1,
        intensityCap: 2,
        durationDeltaSec: -5,
        note: 'Lighter volume with longer recovery for low energy',
    },
    Tense: {
        setsDelta: 0,
        repsDelta: -2,
        restDeltaSec: 15,
        intensityDelta: -1,
        intensityCap: 3,
        durationDeltaSec: 0,
        note: 'Controlled tempo & extra rest to unwind tension',
    },
    Calm: {
        setsDelta: 0,
        repsDelta: 0,
        restDeltaSec: 10,
        intensityDelta: 0,
        intensityCap: 3,
        durationDeltaSec: 0,
        note: 'Steady mindful pacing',
    },
    Balanced: {
        setsDelta: 0,
        repsDelta: 0,
        restDeltaSec: 0,
        intensityDelta: 0,
        intensityCap: 4,
        durationDeltaSec: 0,
        note: 'Balanced volume and intensity',
    },
    Energized: {
        setsDelta: 1,
        repsDelta: 2,
        restDeltaSec: -10,
        intensityDelta: 1,
        intensityCap: 5,
        durationDeltaSec: 10,
        note: 'Boosted volume & shorter rest for high energy',
    },
};
function normalizeMoodValue(raw) {
    const clean = String(raw || 'Balanced').toLowerCase().replace(/[^a-z]/g, '');
    if (clean === 'lowenergy' || clean === 'tired' || clean === 'exhausted' || clean === 'fatigued')
        return 'Low Energy';
    if (clean === 'tense' || clean === 'stressed' || clean === 'anxious')
        return 'Tense';
    if (clean === 'calm' || clean === 'relaxed' || clean === 'peaceful')
        return 'Calm';
    if (clean === 'energized' || clean === 'energetic' || clean === 'pumped' || clean === 'hyped')
        return 'Energized';
    return 'Balanced';
}
function extractMoodFromText(text) {
    const t = String(text || '').toLowerCase();
    if (!t)
        return null;
    if (/\b(low energy|tired|exhausted|fatigued|sleepy|drained|sluggish|thaka)\b/i.test(t))
        return 'Low Energy';
    if (/\b(tense|stressed|stress|anxious|tight|stiff|overwhelmed)\b/i.test(t))
        return 'Tense';
    if (/\b(calm|relaxed|peaceful|chill|gentle mood)\b/i.test(t))
        return 'Calm';
    if (/\b(energized|energetic|pumped|hyped|fired up|high energy|fresh|strong today)\b/i.test(t))
        return 'Energized';
    return null;
}
function computePrescriptionForSlot(params) {
    const goalKey = String(params.goal || 'metabolic_fitness').toLowerCase().trim();
    const gRule = GOAL_PRESCRIPTION[goalKey] || GOAL_PRESCRIPTION.metabolic_fitness;
    const mAdj = MOOD_ADJUSTMENTS[params.mood] || MOOD_ADJUSTMENTS.Balanced;
    let safetyIntensityCap = 5;
    if (params.clearancePending)
        safetyIntensityCap = 2;
    else if (params.isPregnant || params.conservativeMode)
        safetyIntensityCap = 3;
    const maxAllowedIntensity = Math.min(mAdj.intensityCap, safetyIntensityCap);
    const rawIntensity = Math.max(1, Math.min(maxAllowedIntensity, gRule.intensity + mAdj.intensityDelta));
    const targetIntensity = Math.round(rawIntensity);
    // Sets calculation (warmup gets fewer sets; dedicated single-set breathwork/meditation stays 1 set)
    const isMindfulSingleSet = params.defaultSets === 1 && (params.defaultDurationSec || 0) >= 60 && ['stretch', 'mobility'].includes(params.exerciseType);
    let sets = isMindfulSingleSet ? 1 : gRule.setsBase + mAdj.setsDelta;
    if (!isMindfulSingleSet) {
        if (params.role === 'warmup' || params.role === 'finisher') {
            sets = Math.max(1, Math.min(sets, params.role === 'warmup' ? 2 : 3));
        }
        else if (params.role !== 'main' && sets > 3 && goalKey !== 'weight_gain') {
            sets = Math.min(sets, 4);
        }
        if (params.isPregnant || params.clearancePending) {
            sets = Math.min(sets, 2);
        }
        sets = Math.max(2, Math.min(sets, 5));
        if (params.role === 'warmup')
            sets = Math.min(sets, 2);
    }
    // Rest calculation
    let restSeconds = gRule.restSec + mAdj.restDeltaSec;
    if (params.role === 'warmup' || params.role === 'finisher') {
        restSeconds = Math.max(20, restSeconds - 15);
    }
    if (params.role === 'main' && goalKey === 'weight_gain') {
        restSeconds += 15;
    }
    restSeconds = Math.max(15, Math.min(120, Math.round(restSeconds / 5) * 5));
    // Timed vs rep-based
    const isTimed = params.exerciseType === 'stretch' ||
        params.exerciseType === 'mobility' ||
        params.exerciseType === 'cardio' ||
        (params.defaultDurationSec != null && params.defaultReps == null);
    if (isTimed) {
        const baseDur = params.defaultDurationSec || (params.exerciseType === 'cardio' ? 40 : 30);
        let dur = baseDur + mAdj.durationDeltaSec;
        if (goalKey === 'weight_loss' && params.exerciseType === 'cardio')
            dur += 10;
        if ((params.isPregnant || params.conservativeMode) && !isMindfulSingleSet)
            dur = Math.min(dur, 40);
        const maxDur = params.defaultDurationSec && params.defaultDurationSec >= 90 ? 120 : 90;
        dur = Math.max(20, Math.min(maxDur, Math.round(dur / 5) * 5));
        return {
            sets,
            reps: null,
            durationSeconds: dur,
            restSeconds,
            targetIntensity,
            moodNote: mAdj.note,
        };
    }
    // Rep-based
    const midGoalReps = Math.round((gRule.repsMin + gRule.repsMax) / 2);
    let reps = midGoalReps + mAdj.repsDelta;
    if (params.role === 'main' && goalKey === 'weight_gain') {
        reps = Math.max(5, reps - 2);
    }
    else if (params.role === 'isolation' || params.role === 'finisher') {
        reps += 2;
    }
    if (params.isPregnant)
        reps = Math.min(reps, 12);
    reps = Math.max(6, Math.min(20, reps));
    return {
        sets,
        reps,
        durationSeconds: null,
        restSeconds,
        targetIntensity,
        moodNote: mAdj.note,
    };
}

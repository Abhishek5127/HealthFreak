"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EXERCISE_CATALOG = void 0;
exports.getSuggestedExercises = getSuggestedExercises;
exports.EXERCISE_CATALOG = [
    // Shoulders (Verified 3D Animated Catalog)
    {
        id: '0334',
        name: 'dumbbell lateral raise',
        body_part: 'shoulders',
        sets: 3,
        reps_or_seconds: '12 reps',
        rest_seconds: 45,
        cues: ['Raise arms out to shoulder height with soft elbows', 'Pause cleanly at the top and lower with control'],
        avoid_if: ['shoulder_impingement', 'shoulder_strain', 'shoulder_pain'],
    },
    {
        id: '0426',
        name: 'dumbbell standing overhead press',
        body_part: 'shoulders',
        sets: 3,
        reps_or_seconds: '10 reps',
        rest_seconds: 60,
        cues: ['Press overhead without arching lower back', 'Lower smoothly back to shoulder height'],
        avoid_if: ['shoulder_pain', 'shoulder_strain', 'shoulder_injury', 'neck_strain'],
    },
    {
        id: '1403',
        name: 'neck side stretch',
        body_part: 'shoulders',
        sets: 2,
        reps_or_seconds: '30 seconds',
        rest_seconds: 30,
        cues: ['Gently cradle crown to guide lateral neck stretch', 'Keep opposite shoulder relaxed down'],
        avoid_if: [],
    },
    // Chest (Verified 3D Animated Catalog)
    {
        id: '3211',
        name: 'kneeling push-up (male)',
        body_part: 'chest',
        sets: 3,
        reps_or_seconds: '10-12 reps',
        rest_seconds: 60,
        cues: ['Keep knees grounded and body straight from knees to head', 'Lower chest cleanly and press back up'],
        avoid_if: ['wrist_pain'],
    },
    {
        id: '0662',
        name: 'push-up',
        body_part: 'chest',
        sets: 3,
        reps_or_seconds: '10-12 reps',
        rest_seconds: 60,
        cues: ['Hands just outside shoulders, body in straight plank', 'Lower chest toward floor and press back strongly'],
        avoid_if: ['wrist_pain', 'shoulder_pain'],
    },
    {
        id: '3145',
        name: 'push-up plus',
        body_part: 'chest',
        sets: 3,
        reps_or_seconds: '10 reps',
        rest_seconds: 60,
        cues: ['At top of plank, protract shoulder blades gently upward', 'Keep core braced throughout'],
        avoid_if: ['wrist_pain', 'shoulder_pain'],
    },
    {
        id: '0699',
        name: 'shoulder tap push-up',
        body_part: 'chest',
        sets: 3,
        reps_or_seconds: '10 reps',
        rest_seconds: 60,
        cues: ['Hold stable high plank and alternate tapping opposite front shoulder', 'Keep hips level without twisting'],
        avoid_if: ['wrist_pain', 'shoulder_pain'],
    },
    // Back (Verified 3D Animated Catalog)
    {
        id: '3166',
        name: 'bodyweight standing row',
        body_part: 'back',
        sets: 3,
        reps_or_seconds: '12 reps',
        rest_seconds: 45,
        cues: ['Hinge slightly forward at hips with flat back', 'Pull elbows cleanly back squeezing shoulder blades'],
        avoid_if: [],
    },
    {
        id: '1362',
        name: 'sphinx',
        body_part: 'back',
        sets: 2,
        reps_or_seconds: '30 seconds',
        rest_seconds: 30,
        cues: ['Prop gently on forearms while lengthening chest forward', 'Relax shoulders away from ears'],
        avoid_if: ['severe_lower_back_pain'],
    },
    {
        id: '1352',
        name: 'lower back curl',
        body_part: 'back',
        sets: 3,
        reps_or_seconds: '10 reps',
        rest_seconds: 45,
        cues: ['Lie prone on mat and lift chest smoothly using upper/lower back', 'Lower with full control'],
        avoid_if: ['severe_lower_back_pain'],
    },
    // Legs & Glutes (Verified 3D Animated Catalog)
    {
        id: '3013',
        name: 'low glute bridge on floor',
        body_part: 'legs',
        sets: 3,
        reps_or_seconds: '12-15 reps',
        rest_seconds: 45,
        cues: ['Feet flat on floor, drive through heels to lift hips', 'Squeeze glutes at top for 1 full second'],
        avoid_if: [],
    },
    {
        id: '1685',
        name: 'squat to overhead reach',
        body_part: 'legs',
        sets: 3,
        reps_or_seconds: '12 reps',
        rest_seconds: 60,
        cues: ['Feet shoulder-width, lower hips back into a clean squat', 'Stand tall reaching arms overhead'],
        avoid_if: ['knee_pain', 'knee_injury'],
    },
    {
        id: '3470',
        name: 'forward lunge (male)',
        body_part: 'legs',
        sets: 3,
        reps_or_seconds: '10 reps',
        rest_seconds: 60,
        cues: ['Step forward and lower back knee smoothly toward mat', 'Drive through front foot to return upright'],
        avoid_if: ['knee_pain', 'knee_injury'],
    },
    {
        id: '1373',
        name: 'bodyweight standing calf raise',
        body_part: 'legs',
        sets: 3,
        reps_or_seconds: '15 reps',
        rest_seconds: 30,
        cues: ['Rise smoothly onto balls of feet and pause at peak', 'Lower heels slowly with control'],
        avoid_if: [],
    },
    // Core / Abs (Verified 3D Animated Catalog)
    {
        id: '3699',
        name: 'shoulder tap',
        body_part: 'core',
        sets: 3,
        reps_or_seconds: '30 seconds',
        rest_seconds: 45,
        cues: ['Hold steady plank and tap opposite front shoulder gently', 'Keep torso braced and quiet'],
        avoid_if: ['wrist_pain', 'shoulder_pain'],
    },
    {
        id: '0276',
        name: 'dead bug',
        body_part: 'core',
        sets: 3,
        reps_or_seconds: '10 reps',
        rest_seconds: 45,
        cues: ['Press lower back gently into floor', 'Extend opposite arm and leg smoothly under control'],
        avoid_if: [],
    },
    {
        id: '3147',
        name: 'pelvic tilt',
        body_part: 'core',
        sets: 3,
        reps_or_seconds: '30 seconds',
        rest_seconds: 45,
        cues: ['Tilt pelvis subtly upward engaging deep core', 'Breathe steadily without tension in neck'],
        avoid_if: [],
    },
    {
        id: '0274',
        name: 'crunch floor',
        body_part: 'core',
        sets: 3,
        reps_or_seconds: '12 reps',
        rest_seconds: 45,
        cues: ['Curl shoulder blades cleanly off mat using abs', 'Avoid pulling on your neck'],
        avoid_if: ['neck_strain', 'lower_back_pain'],
    },
    {
        id: '0687',
        name: 'russian twist',
        body_part: 'core',
        sets: 3,
        reps_or_seconds: '12 reps',
        rest_seconds: 45,
        cues: ['Lean torso back gently with chest tall', 'Rotate ribcage smoothly side to side'],
        avoid_if: ['lower_back_pain'],
    },
    // Mobility & Flow (Verified 3D Animated Catalog)
    {
        id: '1366',
        name: 'upward facing dog',
        body_part: 'yoga',
        sets: 2,
        reps_or_seconds: '30 seconds',
        rest_seconds: 30,
        cues: ['Press palms cleanly beneath shoulders opening chest forward', 'Keep neck long and relaxed'],
        avoid_if: ['severe_lower_back_pain', 'wrist_pain'],
    },
    {
        id: '0716',
        name: 'side push neck stretch',
        body_part: 'yoga',
        sets: 2,
        reps_or_seconds: '30 seconds',
        rest_seconds: 30,
        cues: ['Rest fingertips gently at temple during side neck tilt', 'Breathe slowly without forcing'],
        avoid_if: [],
    },
];
/**
 * Filter exercises from catalog by body part, open issues, and conditions.
 */
function getSuggestedExercises(params) {
    const { body_part, userIssues = [], conditions = [], equipment, limit = 4 } = params;
    // Build a set of contraindication keywords
    const contraindications = new Set();
    const addContraFromText = (text) => {
        const t = text.toLowerCase();
        if (t.includes('shoulder') || t.includes('neck')) {
            contraindications.add('shoulder_pain');
            contraindications.add('shoulder_strain');
            contraindications.add('shoulder_injury');
            contraindications.add('shoulder_impingement');
            contraindications.add('shoulder/neck strain');
            contraindications.add('neck_strain');
        }
        if (t.includes('knee') || t.includes('joint')) {
            contraindications.add('knee_pain');
            contraindications.add('knee_injury');
        }
        if (t.includes('back')) {
            contraindications.add('lower_back_pain');
            contraindications.add('severe_lower_back_pain');
        }
        if (t.includes('wrist')) {
            contraindications.add('wrist_pain');
        }
    };
    userIssues.forEach((i) => addContraFromText(i.title));
    conditions.forEach((c) => addContraFromText(c));
    const hasDumbbellOrBand = Array.isArray(equipment)
        ? equipment.some((e) => /dumbbell|band|weight|kettlebell|bottle/i.test(e))
        : true;
    let filtered = exports.EXERCISE_CATALOG.filter((ex) => {
        // 0. Respect home equipment availability when explicitly empty
        if (Array.isArray(equipment) && equipment.length === 0 && !hasDumbbellOrBand) {
            if (/\bdumbbell\b/i.test(ex.name) && !/bodyweight|bottle/i.test(ex.name)) {
                return false;
            }
        }
        // 1. Body part matching if requested
        if (body_part && body_part !== 'full_body') {
            const bp = body_part.toLowerCase();
            if (bp.includes('shoulder') && ex.body_part !== 'shoulders')
                return false;
            if (bp.includes('chest') && ex.body_part !== 'chest')
                return false;
            if (bp.includes('back') && ex.body_part !== 'back')
                return false;
            if ((bp.includes('leg') || bp.includes('quad') || bp.includes('glute')) && ex.body_part !== 'legs')
                return false;
            if ((bp.includes('core') || bp.includes('abs') || bp.includes('ab')) && ex.body_part !== 'core')
                return false;
            if ((bp.includes('yoga') || bp.includes('stretch') || bp.includes('mobility')) && ex.body_part !== 'yoga')
                return false;
        }
        // 2. Filter out contraindications
        for (const tag of ex.avoid_if) {
            if (contraindications.has(tag.toLowerCase())) {
                return false;
            }
        }
        return true;
    });
    return filtered.slice(0, limit);
}

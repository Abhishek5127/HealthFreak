"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CURATED_3D_NAMES_BY_PART = exports.ALLOWED_3D_SOURCE_IDS = void 0;
exports.getAllowed3DExerciseCatalogPromptSnippet = getAllowed3DExerciseCatalogPromptSnippet;
/** Curated exercises with verified 3D animations and preview photos (strength, cardio, yoga, meditation, stretching, and athletic drills). */
exports.ALLOWED_3D_SOURCE_IDS = new Set(["0662", "1311", "3211", "3294", "0258", "0699", "3145", "3021", "3217", "0251", "2363", "0289", "0314", "0301", "0308", "0319", "0375", "0025", "0047", "0033", "0227", "0188", "0179", "0151", "0577", "1299", "0596", "0748", "0757", "1772", "1352", "1362", "1366", "3166", "3158", "0652", "1326", "1429", "1327", "0651", "0688", "2300", "0293", "0292", "0406", "1329", "0327", "0027", "3017", "0118", "0095", "0073", "0198", "0245", "2616", "0238", "0861", "0218", "0579", "1350", "0606", "0581", "0573", "1359", "0767", "0426", "0414", "0334", "0310", "0378", "0380", "0437", "2137", "0405", "0396", "0392", "0361", "0299", "0091", "1457", "0041", "0120", "0076", "0219", "0178", "0162", "0154", "0246", "0603", "0584", "0602", "0774", "0765", "0283", "0259", "2398", "1771", "0814", "0140", "0294", "0285", "0418", "0333", "0430", "0429", "0439", "0318", "0372", "0351", "2188", "1731", "0031", "0030", "0060", "0070", "0080", "0038", "0447", "0446", "2432", "0454", "1749", "1748", "0868", "0201", "0241", "0207", "1722", "0860", "0190", "1642", "0575", "0607", "1428", "1421", "0401", "0385", "0126", "0082", "0247", "2288", "1685", "0514", "1476", "1759", "3769", "2368", "3470", "1460", "3582", "3013", "3561", "3645", "0459", "0795", "0696", "3193", "0710", "3667", "1774", "1775", "1760", "2803", "0413", "0336", "0381", "1459", "0300", "0432", "1757", "0410", "2133", "0043", "0042", "0024", "0068", "0069", "0032", "0085", "0117", "0116", "0044", "0054", "1409", "0585", "0586", "0599", "2287", "0597", "0598", "0770", "0760", "0752", "0228", "0168", "1373", "1387", "1386", "0417", "0409", "1379", "1372", "1375", "0605", "0594", "0773", "0274", "0267", "0262", "0635", "0872", "0871", "0003", "0276", "0006", "0870", "0865", "0687", "0507", "0456", "3679", "0464", "3544", "3699", "3663", "3419", "3420", "3147", "0472", "0475", "1761", "0277", "0407", "0175", "0226", "0243", "1160", "0501", "0630", "3360", "3224", "3223", "3219", "3361", "3655", "1201", "2331", "3666", "1403", "0716", "9001", "9002", "9003", "9004", "9005", "9006", "9007", "9008", "9009", "9010", "9011", "9012", "9013", "9014", "9015", "9016", "9017", "9018", "9019", "9020", "9021", "9022", "9023", "9024", "9025", "9026", "9027", "9028", "9029", "9030"]);
exports.CURATED_3D_NAMES_BY_PART = {
    "chest": [
        "push-up",
        "wide hand push up",
        "kneeling push-up",
        "archer push up",
        "clock push-up",
        "shoulder tap push-up",
        "push-up plus",
        "scapula push-up",
        "modified hindu push-up",
        "chest dip",
        "wide-grip chest dip on high parallel bars",
        "dumbbell bench press",
        "dumbbell incline bench press",
        "dumbbell decline bench press",
        "dumbbell fly",
        "dumbbell incline fly",
        "dumbbell pullover",
        "barbell bench press",
        "barbell incline bench press",
        "barbell decline bench press",
        "cable standing fly",
        "cable middle fly",
        "cable low fly",
        "cable bench press",
        "lever chest press",
        "lever incline chest press",
        "lever seated fly",
        "smith bench press",
        "smith incline bench press"
    ],
    "back": [
        "elbow lift - reverse push-up",
        "lower back curl",
        "sphinx",
        "upward facing dog",
        "bodyweight standing row",
        "bodyweight standing close-grip row",
        "pull-up",
        "chin-up",
        "wide grip pull-up",
        "close grip chin-up",
        "pull up (neutral grip)",
        "scapular pull-up",
        "inverted row bent knees",
        "dumbbell bent over row",
        "dumbbell one arm bent-over row",
        "dumbbell shrug",
        "dumbbell palm rotational bent over row",
        "dumbbell incline row",
        "barbell bent over row",
        "barbell pendlay row",
        "barbell reverse grip bent over row",
        "barbell shrug",
        "barbell pullover",
        "cable pulldown",
        "cable underhand pulldown",
        "cable lateral pulldown with v-bar",
        "cable straight arm pulldown",
        "cable seated row",
        "cable seated wide-grip row",
        "lever front pulldown",
        "lever seated row",
        "lever t bar row",
        "lever high row",
        "lever back extension",
        "smith bent over row",
        "smith shrug"
    ],
    "shoulders": [
        "dumbbell standing overhead press",
        "dumbbell standing alternate overhead press",
        "dumbbell lateral raise",
        "dumbbell front raise",
        "dumbbell rear fly",
        "dumbbell rear lateral raise",
        "dumbbell upright row",
        "dumbbell arnold press",
        "dumbbell seated shoulder press",
        "dumbbell seated lateral raise",
        "dumbbell seated front raise",
        "dumbbell one arm shoulder press",
        "dumbbell cuban press",
        "barbell seated overhead press",
        "barbell standing wide military press",
        "barbell front raise",
        "barbell upright row",
        "barbell rear delt row",
        "cable shoulder press",
        "cable lateral raise",
        "cable front raise",
        "cable cross-over revers fly",
        "cable upright row",
        "lever shoulder press",
        "lever lateral raise",
        "lever seated reverse fly",
        "smith standing military press",
        "smith seated shoulder press"
    ],
    "upper arms": [
        "diamond push-up",
        "close-grip push-up",
        "close-grip push-up (on knees)",
        "bodyweight kneeling triceps extension",
        "triceps dip",
        "biceps pull-up",
        "dumbbell biceps curl",
        "dumbbell alternate biceps curl",
        "dumbbell standing concentration curl",
        "dumbbell kickback",
        "dumbbell standing triceps extension",
        "dumbbell standing reverse curl",
        "dumbbell zottman curl",
        "dumbbell incline curl",
        "dumbbell preacher curl",
        "dumbbell lying triceps extension",
        "dumbbell seated triceps extension",
        "dumbbell close grip press",
        "barbell curl",
        "barbell close-grip bench press",
        "barbell lying triceps extension skull crusher",
        "barbell preacher curl",
        "barbell reverse curl",
        "barbell drag curl",
        "ez barbell curl",
        "ez barbell close-grip curl",
        "ez-bar close-grip bench press",
        "ez barbell spider curl",
        "ez bar standing french press",
        "ez bar lying close grip triceps extension behind head",
        "cable curl",
        "cable pushdown",
        "cable triceps pushdown (v-bar)",
        "cable reverse-grip pushdown",
        "cable high pulley overhead tricep extension",
        "cable kickback",
        "cable one arm curl",
        "cable seated one arm concentration curl",
        "lever bicep curl",
        "lever triceps extension"
    ],
    "lower arms": [
        "wrist circles",
        "modified push up to lower arms",
        "dumbbell seated palms up wrist curl",
        "dumbbell reverse wrist curl",
        "barbell wrist curl",
        "barbell reverse wrist curl",
        "cable wrist curl",
        "lever gripper hands"
    ],
    "upper legs": [
        "squat to overhead reach",
        "jump squat",
        "one leg squat",
        "single leg squat (pistol) male",
        "curtsey squat",
        "split squats",
        "forward lunge",
        "walking lunge",
        "lunge with jump",
        "low glute bridge on floor",
        "glute bridge march",
        "single leg bridge with outstretched leg",
        "flutter kicks",
        "standing single leg curl",
        "self assisted inverse leg curl (on floor)",
        "glute-ham raise",
        "side hip abduction",
        "side lying hip adduction",
        "side bridge hip abduction",
        "side plank hip adduction",
        "dumbbell goblet squat",
        "dumbbell supported squat",
        "dumbbell squat",
        "dumbbell lunge",
        "dumbbell rear lunge",
        "dumbbell romanian deadlift",
        "dumbbell deadlift",
        "dumbbell stiff leg deadlift",
        "dumbbell single leg deadlift",
        "dumbbell single leg split squat",
        "farmers walk",
        "barbell full squat",
        "barbell front squat",
        "barbell bench front squat",
        "barbell one leg squat",
        "barbell overhead squat",
        "barbell deadlift",
        "barbell romanian deadlift",
        "barbell sumo deadlift",
        "barbell straight leg deadlift",
        "barbell good morning",
        "barbell lunge",
        "barbell glute bridge",
        "lever leg extension",
        "lever lying leg curl",
        "lever seated leg curl",
        "lever alternate leg press",
        "lever seated hip abduction",
        "lever seated hip adduction",
        "smith squat",
        "smith leg press",
        "smith deadlift",
        "cable standing hip extension",
        "cable hip adduction"
    ],
    "lower legs": [
        "bodyweight standing calf raise",
        "one leg floor calf raise",
        "one leg donkey calf raise",
        "dumbbell standing calf raise",
        "dumbbell single leg calf raise",
        "dumbbell seated calf raise",
        "barbell standing calf raise",
        "cable standing calf raise",
        "lever standing calf raise",
        "lever seated calf raise",
        "smith standing leg calf raise"
    ],
    "waist": [
        "crunch floor",
        "crunch (hands overhead)",
        "cross body crunch",
        "oblique crunches floor",
        "reverse crunch",
        "tuck crunch",
        "air bike",
        "dead bug",
        "alternate heel touchers",
        "butt-ups",
        "lying leg-hip raise",
        "russian twist",
        "jackknife sit-up",
        "flexion leg sit up (bent knee)",
        "sit-up with arms on chest",
        "front plank with twist",
        "bodyweight incline side plank",
        "shoulder tap",
        "reverse plank with leg lift",
        "l-sit on floor",
        "v-sit on floor",
        "pelvic tilt",
        "hanging leg raise",
        "hanging straight leg raise",
        "hanging oblique knee raise",
        "decline crunch",
        "dumbbell side bend",
        "cable kneeling crunch",
        "cable standing crunch",
        "cable twist"
    ],
    "cardio": [
        "burpee",
        "jack burpee",
        "mountain climber",
        "bear crawl",
        "jack jump",
        "star jump",
        "scissor jumps",
        "skater hops",
        "walking high knees lunge",
        "dumbbell burpee",
        "cycle cross trainer",
        "walking on incline treadmill",
        "athletic a-skip march",
        "lateral shuffle athletic drill",
        "butt kicks athletic drill"
    ],
    "neck": [
        "neck side stretch",
        "side push neck stretch"
    ],
    "yoga": [
        "downward facing dog",
        "cat cow pose",
        "childs pose",
        "warrior i pose",
        "warrior ii pose",
        "tree pose",
        "triangle pose",
        "low lunge crescent twist",
        "seated spinal twist",
        "pigeon pose",
        "garland yogic squat",
        "vajrasana thunderbolt pose",
        "upward facing dog",
        "world greatest stretch flow"
    ],
    "meditation": [
        "sukhasana easy meditation pose",
        "padmasana lotus meditation pose",
        "anulom vilom alternate nostril breathing",
        "box breathing seated calm",
        "anjali mudra gratitude breath",
        "legs up the wall restorative pose",
        "childs pose",
        "vajrasana thunderbolt pose"
    ],
    "stretching": [
        "seated forward fold",
        "standing forward fold hamstring stretch",
        "butterfly inner thigh stretch",
        "supine knee to chest stretch",
        "chest opener clasp stretch",
        "thread the needle thoracic stretch",
        "standing quad stretch",
        "neck side stretch",
        "side push neck stretch",
        "world greatest stretch flow"
    ],
    "athletic": [
        "athletic a-skip march",
        "lateral shuffle athletic drill",
        "single leg balance reach",
        "world greatest stretch flow",
        "butt kicks athletic drill",
        "skater hops",
        "mountain climber",
        "bear crawl",
        "walking high knees lunge",
        "burpee"
    ]
};
function getAllowed3DExerciseCatalogPromptSnippet(userMessage = '') {
    const m = String(userMessage || '').toLowerCase();
    if (m.trim() &&
        !/\b(workout|exercise|exercises|routine|gym|stretch\w*|mobility|yoga|asana|meditat\w*|pranayam\w*|breath(?:ing|work)?|mindful\w*|flexib\w*|athletic\w*|agility|posture|pose|balance|drill|squat|pushup|push-up|pullup|pull-up|plank|dip|curl|press|row|fly|fore[- ]?arms?|forarms?|wrist|biceps?|triceps?|chest|back|shoulders?|legs?|abs|core|glutes?|calves|hamstrings?|quads?|neck|pain|dard|injury|knee|shoulder|kसरत|कसरत)\b/i.test(m)) {
        return 'not needed for this topic (direct user to Workouts section in app; never invent exercises)';
    }
    const isHomeOnly = /\b(home|no equipment|bodyweight|without equipment|ghar)\b/i.test(m);
    const partFilter = [];
    if (/\b(chest|pectorals?|push[- ]?up)\b/i.test(m))
        partFilter.push('chest');
    if (/\b(back|lats?|pull[- ]?up|row|spine)\b/i.test(m))
        partFilter.push('back');
    if (/\b(shoulder|delts?)\b/i.test(m))
        partFilter.push('shoulders');
    if (/\b(fore[- ]?arms?|forarms?|wrist|grip)\b/i.test(m))
        partFilter.push('lower arms', 'upper arms');
    if (/\b(biceps?|triceps?|arms?)\b/i.test(m))
        partFilter.push('upper arms', 'lower arms');
    if (/\b(legs?|thighs?|quads?|hamstrings?|glutes?|squat|knee)\b/i.test(m))
        partFilter.push('upper legs', 'lower legs');
    if (/\b(calves?|ankle)\b/i.test(m))
        partFilter.push('lower legs');
    if (/\b(abs|core|belly|waist|plank|crunch)\b/i.test(m))
        partFilter.push('waist');
    if (/\b(neck)\b/i.test(m))
        partFilter.push('neck');
    if (/\b(cardio|fat|weight|hiit|stamina|run|walk)\b/i.test(m))
        partFilter.push('cardio');
    if (/\b(yoga|asana|surya|vinyasa|warrior|downward|childs pose|pigeon|tree pose|triangle pose|cat cow|garland|vajrasana)\b/i.test(m)) {
        partFilter.push('yoga');
    }
    if (/\b(meditat\w*|pranayam\w*|breath(?:ing|work)?|mindful\w*|anulom|sukhasana|padmasana|anjali|mudra|calm|relax\w*)\b/i.test(m)) {
        partFilter.push('meditation');
    }
    if (/\b(stretch\w*|flexib\w*|mobility|posture|hamstring|quad|thoracic|butterfly|forward fold|warm[- ]?up)\b/i.test(m)) {
        partFilter.push('stretching', 'yoga');
    }
    if (/\b(athletic\w*|agility|plyo\w*|drill|a-?skip|shuffle|butt kicks?|balance reach)\b/i.test(m)) {
        partFilter.push('athletic', 'cardio');
    }
    const entries = partFilter.length > 0
        ? Object.entries(exports.CURATED_3D_NAMES_BY_PART).filter(([bp]) => partFilter.includes(bp))
        : Object.entries(exports.CURATED_3D_NAMES_BY_PART);
    const parts = entries
        .map(([bp, names]) => {
        const subset = isHomeOnly
            ? names.filter((n) => !/\b(barbell|ez[\s-]?bar|smith|cable|lever|machine)\b/i.test(n))
            : names;
        if (subset.length === 0)
            return '';
        return bp + ': ' + subset.join(', ');
    })
        .filter(Boolean);
    return parts.join(' | ');
}

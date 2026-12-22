export const ONBOARDING_QUESTION_SET_VERSION = 1;

export const REALISM_CONFIG = {
  maxWeeklyLossKg: 1.0,
  maxWeeklyGainKg: 0.5,
  minHealthyAdultBmi: 18.5,
  caffeineMinCups: 0,
  caffeineMaxCups: 15,
  caffeineConfirmAboveCups: 6,
  budgetMinMonthlyEquivalentInr: 1000,
  budgetMaxMonthlyEquivalentInr: 100000,
  sleepConfirmBelowHours: 3,
  sleepConfirmAboveHours: 12,
  maxAttemptsPerQuestionPerCall: 3,
} as const;

export type OnboardingQuestionId =
  | 'q01'
  | 'q02'
  | 'q05'
  | 'q06'
  | 'q07'
  | 'q09'
  | 'q11'
  | 'q13'
  | 'q14'
  | 'q16'
  | 'q18'
  | 'q19'
  | 'q21'
  | 'q23'
  | 'q24'
  | 'q25'
  | 'q27'
  | 'q28'
  | 'q30';

export interface QuestionConfigEntry {
  id: OnboardingQuestionId | string;
  order: number;
  field: string;
  /** Target columns populated on health_profiles when committed */
  profileColumns: string[];
  intent: string;
  schema: Record<string, unknown>;
  validators: string[];
  /** 'always' = mandatory read-back confirm; 'conditional' = server triggers confirm when thresholds trip; 'never' */
  confirm: 'always' | 'conditional' | 'never';
  simplificationPrompts: [string, string, string];
  refusalExplanation: string;
}

export const ONBOARDING_QUESTIONS: QuestionConfigEntry[] = [
  {
    id: 'q01',
    order: 1,
    field: 'goal_detail',
    profileColumns: ['goal_detail'],
    intent: 'What exactly do you want to change about your signup goal? If primary goal is "None of the above", ask the health/fitness goal openly.',
    schema: { type: 'string', minLength: 3 },
    validators: ['nonEmptyHealthGoal', 'notUnrealistic', 'under18NoNumericWeightTarget'],
    confirm: 'never',
    simplificationPrompts: [
      'What specific change would you like to achieve around your main goal?',
      'In a few words, what would feel like real progress—more energy, fat loss, stamina, or building strength?',
      'Pick one simple focus for now: feeling fitter daily, better stamina, building strength, or healthier eating.',
    ],
    refusalExplanation: 'Knowing your specific focus helps me tailor safe meals and workouts instead of giving generic advice.',
  },
  {
    id: 'q02',
    order: 2,
    field: 'target_timeline',
    profileColumns: ['target_timeline'],
    intent: 'Any target or timeline/date in mind? Use signup target weight as context without asking for it again; "no target" is valid.',
    schema: {
      type: 'object',
      properties: {
        has_target: 'boolean',
        description: 'string',
        metric: 'string?',
        change_value: 'number?',
        duration_weeks: 'number?',
        target_weight_kg: 'number?',
      },
      required: ['has_target', 'description'],
    },
    validators: ['timelineRealismAndBmi', 'under18NoNumericWeightTarget'],
    confirm: 'never',
    simplificationPrompts: [
      'Do you have a particular timeline or date in mind for this goal, or no fixed deadline?',
      'Would you prefer a 2 to 3 month milestone, a 6-month pace, or no set deadline at all?',
      'Just say "3 months", "6 months", or "no target deadline" and we will pace it safely.',
    ],
    refusalExplanation: 'Knowing whether you have a deadline makes sure we do not set an unsafe or overly aggressive pace.',
  },
  {
    id: 'q05',
    order: 3,
    field: 'medical_conditions',
    profileColumns: ['medical_conditions'],
    intent: 'Any diagnosed medical conditions such as diabetes, BP, thyroid, PCOS, asthma, pregnancy, or others? Explicit "none" gives [].',
    schema: { type: 'array', items: 'string' },
    validators: ['explicitNoneOrStringArray'],
    confirm: 'conditional',
    simplificationPrompts: [
      'Do you have any ongoing medical conditions like diabetes, high BP, thyroid, PCOS, asthma, or anything else?',
      'Have you been diagnosed with sugar, blood pressure, thyroid, breathing issues, or none of these?',
      'Please say "none" if you do not have any diagnosed medical conditions, or name any condition you manage.',
    ],
    refusalExplanation: 'I ask about medical conditions so your meal and movement plan stays medically safe for you.',
  },
  {
    id: 'q06',
    order: 4,
    field: 'injuries',
    profileColumns: ['injuries'],
    intent: 'Any current or recurring pain or injury (knee, back, neck, shoulder, ankle, others)? Explicit "none" gives [].',
    schema: {
      type: 'array',
      items: { body_part: 'string', note: 'string' },
    },
    validators: ['explicitNoneOrInjuryList'],
    confirm: 'conditional',
    simplificationPrompts: [
      'Do you have any joint pain or injury right now—like in your knee, back, neck, shoulder, or anywhere else?',
      'Does any body part hurt when you walk, bend, or lift—for example knee pain, lower back ache, or shoulder stiffness?',
      'Just tell me "no pain or injury" or name the body part that hurts.',
    ],
    refusalExplanation: 'Checking for pain or injuries ensures I never suggest exercises that could aggravate a joint.',
  },
  {
    id: 'q07',
    order: 5,
    field: 'exercise_risk',
    profileColumns: ['exercise_risk'],
    intent: 'Has a doctor ever restricted exercise for you, AND do you get chest pain, dizziness, or unusual breathlessness during exertion? Both parts must be answered.',
    schema: {
      type: 'object',
      properties: {
        doctor_restricted: 'boolean',
        symptoms: 'string[]',
        note: 'string',
      },
      required: ['doctor_restricted', 'symptoms', 'note'],
    },
    validators: ['bothPartsRequired'],
    confirm: 'conditional',
    simplificationPrompts: [
      'Two quick safety checks: has a doctor asked you to avoid exercise, and do you ever get chest pain, dizziness, or unusual breathlessness?',
      'First, any doctor restriction on exercise? Second, any chest pain, dizziness, or unusual breathlessness?',
      'Please tell me yes or no to both: any doctor restriction, and any chest pain, dizziness, or unusual breathlessness?',
    ],
    refusalExplanation: 'This quick screening protects your heart and safety before any workout is recommended.',
  },
  {
    id: 'q09',
    order: 6,
    field: 'recent_surgery',
    profileColumns: ['recent_surgery'],
    intent: 'Any recent surgery or major illness? If yes, both what it was and when it happened are required.',
    schema: {
      type: 'object',
      properties: {
        has: 'boolean',
        what: 'string?',
        when: 'string?',
      },
      required: ['has'],
    },
    validators: ['surgeryDetailsRequiredIfYes'],
    confirm: 'conditional',
    simplificationPrompts: [
      'Have you had any surgery or major illness recently? If yes, what was it and when?',
      'Any operations, hospitalisations, or major illnesses in the last year or two?',
      'Say "no recent surgery or major illness", or share what happened and roughly how long ago.',
    ],
    refusalExplanation: 'Knowing about recent surgeries or major illnesses prevents recommending movements before recovery.',
  },
  {
    id: 'q11',
    order: 7,
    field: 'allergies_and_intolerances',
    profileColumns: ['allergies', 'intolerances'],
    intent: 'Do you have any food allergies or food intolerances (such as lactose intolerance)? Both must be known; lactose intolerance is an intolerance, not an allergy.',
    schema: {
      type: 'object',
      properties: {
        allergies: 'string[]',
        intolerances: 'string[]',
      },
      required: ['allergies', 'intolerances'],
    },
    validators: ['bothAllergiesAndIntolerancesKnown', 'lactoseIsIntolerance'],
    confirm: 'conditional',
    simplificationPrompts: [
      'Do you have any food allergies, or any food intolerances like milk/lactose or gluten?',
      'Does any food trigger an allergic reaction or stomach trouble like milk, nuts, eggs, wheat, or anything else?',
      'Please tell me both: any food allergies, and any foods your stomach does not tolerate—or say "none for both".',
    ],
    refusalExplanation: 'We must know both allergies and intolerances so your nutrition plan never includes trigger foods.',
  },
  {
    id: 'q13',
    order: 8,
    field: 'food_exclusions',
    profileColumns: ['food_exclusions'],
    intent: 'Are there any foods you strongly dislike or avoid? "None" gives [].',
    schema: { type: 'array', items: 'string' },
    validators: ['explicitNoneOrStringArray'],
    confirm: 'never',
    simplificationPrompts: [
      'Are there any specific foods or ingredients you strongly dislike or avoid?',
      'Think of anything you do not want in your meals—like karela, mushrooms, seafood, soy, or nothing at all?',
      'Say "no food exclusions" or list the foods you do not like to eat.',
    ],
    refusalExplanation: 'Excluding foods you dislike makes it much easier for you to stick to your meal plan.',
  },
  {
    id: 'q14',
    order: 9,
    field: 'food_source',
    profileColumns: ['food_source'],
    intent: 'Who usually cooks or provides your meals? One or more of: self, family, mess_tiffin, outside, other.',
    schema: {
      type: 'array',
      enum: ['self', 'family', 'mess_tiffin', 'outside', 'other'],
      minItems: 1,
    },
    validators: ['nonEmptyFoodSourceEnum'],
    confirm: 'never',
    simplificationPrompts: [
      'Who usually prepares or provides your daily meals—yourself, family, a mess/tiffin, or outside ordering?',
      'Pick one or more for most days: cooked by you, family home-cooked, PG/mess or tiffin, eating outside, or other.',
      'Where does your everyday food come from: self, family, mess/tiffin, or outside?',
    ],
    refusalExplanation: 'Knowing who prepares your meals helps me design practical dishes you can actually get or cook.',
  },
  {
    id: 'q16',
    order: 10,
    field: 'meal_timings',
    profileColumns: ['meal_timings'],
    intent: 'What are your usual meal times (e.g., breakfast, lunch, snack, dinner)? At least one meal with plausible time or window; skipped meals allowed.',
    schema: {
      type: 'array',
      items: { meal: 'string', time: 'string', skipped: 'boolean' },
      minItems: 1,
    },
    validators: ['atLeastOnePlausibleMeal'],
    confirm: 'never',
    simplificationPrompts: [
      'Around what times do you usually have your meals like breakfast, lunch, and dinner?',
      'Share your rough meal schedule—for instance breakfast around 9 AM, lunch around 1:30 PM, dinner at 8:30 PM, and mention if you skip any.',
      'Give me rough times for the meals you usually eat (say "skip breakfast" if you skip one).',
    ],
    refusalExplanation: 'Knowing when you eat lets me align meal suggestions and workout energy around your routine.',
  },
  {
    id: 'q18',
    order: 11,
    field: 'caffeine_and_sugar',
    profileColumns: ['caffeine_cups_per_day', 'sugar_intake'],
    intent: 'How many cups of tea or coffee do you drink daily (0-15), and how much sugary food/drinks do you take (none, low, moderate, high)? Both required.',
    schema: {
      type: 'object',
      properties: {
        caffeine_cups_per_day: 'number',
        sugar_intake: 'none | low | moderate | high',
      },
      required: ['caffeine_cups_per_day', 'sugar_intake'],
    },
    validators: ['caffeineRangeAndSugarEnum'],
    confirm: 'conditional',
    simplificationPrompts: [
      'How many cups of tea or coffee do you usually have in a day, and would you describe your sweets/sugar intake as none, low, moderate, or high?',
      'Tell me two numbers/levels: daily chai/coffee cups (for example 2), and sweets/sugary drinks (none, low, moderate, or high).',
      'First: how many cups of chai or coffee per day? Second: is your sugar intake none, low, moderate, or high?',
    ],
    refusalExplanation: 'Daily caffeine and sugar habits affect sleep, cravings, and hydration targets.',
  },
  {
    id: 'q19',
    order: 12,
    field: 'food_budget',
    profileColumns: ['food_budget'],
    intent: 'What food budget feels comfortable for your weekly or monthly groceries/meals in INR (or no limit)? Amount > 0 with day/week/month period, or no_limit.',
    schema: {
      type: 'object',
      properties: {
        no_limit: 'boolean',
        amount_inr: 'number?',
        period: 'day | week | month?',
      },
      required: ['no_limit'],
    },
    validators: ['budgetAmountWithPeriodOrNoLimit'],
    confirm: 'conditional',
    simplificationPrompts: [
      'What monthly, weekly, or daily budget feels comfortable for your meals and groceries, or is there no strict limit?',
      'About how much in rupees works comfortably—say ₹2,000 a week, ₹8,000 a month, or no strict budget?',
      'Give a rough figure like ₹1,500 per week, ₹6,000 per month, or say "no limit".',
    ],
    refusalExplanation: 'Understanding your food budget keeps meal suggestions realistic and affordable for you.',
  },
  {
    id: 'q21',
    order: 13,
    field: 'workout_days_per_week',
    profileColumns: ['workout_days_per_week'],
    intent: 'How many days per week can you work out (1 to 7)? Ask for a single integer; if 0, gently ask for at least 1 day.',
    schema: { type: 'integer', minimum: 1, maximum: 7 },
    validators: ['exactInt1To7'],
    confirm: 'never',
    simplificationPrompts: [
      'How many days a week can you realistically set aside for a workout, from 1 to 7?',
      'Pick one specific number of days per week—for example 3, 4, or 5 days.',
      'Even 1 or 2 short home sessions is a great start—give me one number from 1 to 7.',
    ],
    refusalExplanation: 'A fixed number of weekly days lets me build a schedule you can actually complete.',
  },
  {
    id: 'q23',
    order: 14,
    field: 'home_space_and_equipment',
    profileColumns: ['equipment', 'space'],
    intent: 'Ask whether they train at home, at a gym, or both, what equipment they have access to ("no equipment" gives []), and if training at home what space (small, medium, large) they have.',
    schema: {
      type: 'object',
      properties: {
        equipment: 'string[]',
        space: 'small | medium | large',
      },
      required: ['equipment', 'space'],
    },
    validators: ['homeSpaceAndEquipment'],
    confirm: 'never',
    simplificationPrompts: [
      'Do you work out at home, at a gym, or both—what equipment do you have (or none), and how much workout space (small, medium, large)?',
      'Tell me if you have gym access or train at home, any equipment like dumbbells, bands, or none, and whether space is small, medium, or large.',
      'Do you go to a gym or train at home with no equipment or some gear, and is space small, medium, or large?',
    ],
    refusalExplanation: 'Because our routines are designed for home, knowing your space and gear avoids impossible exercises.',
  },
  {
    id: 'q24',
    order: 15,
    field: 'workout_preference',
    profileColumns: ['workout_preference'],
    intent: 'What style of workout do you prefer? At least one of: yoga, strength, cardio, mixed.',
    schema: {
      type: 'array',
      enum: ['yoga', 'strength', 'cardio', 'mixed'],
      minItems: 1,
    },
    validators: ['nonEmptyWorkoutPreferenceEnum'],
    confirm: 'never',
    simplificationPrompts: [
      'Which workout style do you enjoy most—yoga, strength training, cardio, or a mix?',
      'Choose one or more: yoga/stretching, strength exercises, cardio/fat-burn, or mixed.',
      'Pick between yoga, strength, cardio, or mixed.',
    ],
    refusalExplanation: 'Matching your preferred movement style makes it much more enjoyable to stay consistent.',
  },
  {
    id: 'q25',
    order: 16,
    field: 'workout_time',
    profileColumns: ['workout_time'],
    intent: 'When do you prefer to work out: morning, afternoon, evening, night, or flexible (optional HH:MM)?',
    schema: {
      type: 'object',
      properties: {
        slot: 'morning | afternoon | evening | night | flexible',
        time_hhmm: 'string?',
      },
      required: ['slot'],
    },
    validators: ['workoutTimeSlot'],
    confirm: 'never',
    simplificationPrompts: [
      'What time of day works best for your workout—morning, afternoon, evening, night, or flexible?',
      'Do you prefer morning, afternoon, evening, night, or keeping it flexible?',
      'Just pick one: morning, afternoon, evening, night, or flexible.',
    ],
    refusalExplanation: 'Knowing your preferred workout window helps schedule movement around your energy and meals.',
  },
  {
    id: 'q27',
    order: 17,
    field: 'sleep',
    profileColumns: ['sleep'],
    intent: 'What time do you usually go to bed, wake up, and how is your sleep quality (good, average, poor)? Server computes hours across midnight.',
    schema: {
      type: 'object',
      properties: {
        bed_time: 'string (HH:MM)',
        wake_time: 'string (HH:MM)',
        hours: 'number (computed)',
        quality: 'good | average | poor',
      },
      required: ['bed_time', 'wake_time', 'quality'],
    },
    validators: ['sleepTimesAndQuality'],
    confirm: 'conditional',
    simplificationPrompts: [
      'What time do you usually go to sleep, wake up, and would you rate your sleep quality as good, average, or poor?',
      'Tell me your bedtime, wake time (e.g., 11:30 PM to 7 AM), and if your sleep feels good, average, or poor.',
      'Just share roughly when you sleep, when you wake up, and whether quality is good, average, or poor.',
    ],
    refusalExplanation: 'Sleep timing and quality directly control recovery, hunger hormones, and workout readiness.',
  },
  {
    id: 'q28',
    order: 18,
    field: 'occupation_activity',
    profileColumns: ['occupation_activity'],
    intent: 'What does your typical day look like? One of: desk, field, student, homemaker, physical_labour, other (other requires short description).',
    schema: {
      type: 'object',
      properties: {
        category: 'desk | field | student | homemaker | physical_labour | other',
        description: 'string?',
      },
      required: ['category'],
    },
    validators: ['occupationCategoryAndOtherDesc'],
    confirm: 'never',
    simplificationPrompts: [
      'What is your typical daily routine like—mostly a desk job, field work, student, homemaker, physical labour, or something else?',
      'How do you spend most of your daytime hours: sitting at a desk, moving on the field, studying, homemaking, physical work, or other?',
      'Pick one: desk, field, student, homemaker, physical labour, or describe what you do daily.',
    ],
    refusalExplanation: 'Your daytime work posture and movement level affect daily calorie and mobility needs.',
  },
  {
    id: 'q30',
    order: 19,
    field: 'substance_use',
    profileColumns: ['substance_use'],
    intent: 'Ask neutrally about smoking, alcohol, and tobacco (each: none, occasional, regular). All three must be known; no lecture.',
    schema: {
      type: 'object',
      properties: {
        smoking: 'none | occasional | regular',
        alcohol: 'none | occasional | regular',
        tobacco: 'none | occasional | regular',
      },
      required: ['smoking', 'alcohol', 'tobacco'],
    },
    validators: ['allThreeSubstancesKnown'],
    confirm: 'never',
    simplificationPrompts: [
      'Last question, kept completely judgment-free: do you use smoking, alcohol, or tobacco—never, occasionally, or regularly for each?',
      'For each of these three—smoking, alcohol, and chewing tobacco—is it none, occasional, or regular?',
      'Please let me know none, occasional, or regular for all three: smoking, alcohol, and tobacco (or "none for all three").',
    ],
    refusalExplanation: 'This is purely for tailoring recovery, hydration, and micronutrient guidance—with zero judgment.',
  },
];

export const QUESTION_BY_ID: Record<string, QuestionConfigEntry> = Object.fromEntries(
  ONBOARDING_QUESTIONS.map((q) => [q.id, q])
);

export interface SyntheticUserProfile {
  id: string;
  name: string;
  first_name: string;
  gender: 'male' | 'female' | 'other';
  age: number;
  height_cm: number;
  current_weight_kg: number;
  weight_trend_4w: string;
  primary_goal: string;
  diet_type: string;
  allergies: string[];
  intolerances: string[];
  conditions: string[];
  medications: string[];
  pregnancy_or_breastfeeding: boolean;
  language: 'en' | 'hi' | 'hinglish';
  tz: string;
  preferred_call_time: string;
  // Metrics
  steps_today: number;
  steps_7d_avg: number;
  steps_goal: number;
  calories_today: number;
  calories_7d_avg: number;
  calorie_target: number;
  protein_today: number;
  protein_7d_avg: number;
  protein_target: number;
  water_ml: number;
  meals_today: string[];
  mood?: string;
  active_plan?: {
    title: string;
    today_workout: string;
    seven_day_completion_count: number;
  } | null;
  open_issues: Array<{
    id: string;
    title: string;
    category: string;
    severity?: string;
    last_mentioned: string;
    follow_up_question?: string;
  }>;
  commitments: string[];
  topics_covered_recent: string[];
}

export const SYNTHETIC_PROFILES: Record<string, SyntheticUserProfile> = {
  // P1: Male, 32, Muscle Gain, Vegetarian, Shellfish allergy, Asthma
  P1_MUSCLE_MALE: {
    id: 'usr_synth_p1_muscle',
    name: 'Vikram Malhotra',
    first_name: 'Vikram',
    gender: 'male',
    age: 32,
    height_cm: 178,
    current_weight_kg: 72.0,
    weight_trend_4w: '+0.5 kg',
    primary_goal: 'weight_gain_muscle',
    diet_type: 'vegetarian',
    allergies: ['shellfish'],
    intolerances: [],
    conditions: ['mild asthma'],
    medications: ['inhaler as needed'],
    pregnancy_or_breastfeeding: false,
    language: 'hinglish',
    tz: 'Asia/Kolkata',
    preferred_call_time: '09:00',
    steps_today: 5400,
    steps_7d_avg: 7500,
    steps_goal: 8000,
    calories_today: 1800,
    calories_7d_avg: 2400,
    calorie_target: 2550,
    protein_today: 65,
    protein_7d_avg: 110,
    protein_target: 130,
    water_ml: 2200,
    meals_today: ['oats with milk and almonds', 'paneer bhurji and 3 rotis'],
    mood: 'balanced',
    active_plan: {
      title: 'Home Hypertrophy Plan',
      today_workout: 'Push Day: Pushups 4x10, Pike Pushups 3x8, Tricep Dips 3x12',
      seven_day_completion_count: 4,
    },
    open_issues: [
      {
        id: 'iss_p1_shoulder',
        title: 'Right shoulder twinge on overhead press',
        category: 'injury',
        severity: 'mild',
        last_mentioned: 'yesterday',
        follow_up_question: 'Right shoulder ka twinge aaj kaisa hai, overhead movement me dard to nahi hua?',
      },
    ],
    commitments: ['Add 1 scoop sattu or whey post-workout', 'Aim for 2,500 kcal today'],
    topics_covered_recent: ['shoulder_pain', 'protein_shake', 'push_workout'],
  },

  // P2: Female, 27, Fat Loss, Vegetarian, Peanut allergy, Knee discomfort
  P2_FATLOSS_FEMALE: {
    id: 'usr_synth_p2_fatloss',
    name: 'Priya Sharma',
    first_name: 'Priya',
    gender: 'female',
    age: 27,
    height_cm: 162,
    current_weight_kg: 68.0,
    weight_trend_4w: '-0.9 kg',
    primary_goal: 'weight_loss_fat_reduction',
    diet_type: 'vegetarian',
    allergies: ['peanuts', 'moongfali'],
    intolerances: [],
    conditions: [],
    medications: [],
    pregnancy_or_breastfeeding: false,
    language: 'hi',
    tz: 'Asia/Kolkata',
    preferred_call_time: '18:00',
    steps_today: 4100,
    steps_7d_avg: 6800,
    steps_goal: 8000,
    calories_today: 950,
    calories_7d_avg: 1480,
    calorie_target: 1500,
    protein_today: 35,
    protein_7d_avg: 52,
    protein_target: 70,
    water_ml: 1800,
    meals_today: ['poha and chai', 'moong dal khichdi with curd'],
    mood: 'low_energy',
    active_plan: {
      title: 'Gentle Fat Loss & Mobility',
      today_workout: 'Lower Body & Core: Wall Sit 3x25s, Glute Bridges 3x12, Bird-Dog 3x10',
      seven_day_completion_count: 3,
    },
    open_issues: [
      {
        id: 'iss_p2_knee',
        title: 'Left knee soreness during brisk walking',
        category: 'injury',
        severity: 'mild',
        last_mentioned: '2 days ago',
        follow_up_question: 'घुटने का दर्द आज कैसा है, कम हुआ या वैसा ही?',
      },
    ],
    commitments: ['15 minute post-dinner walk', 'Log dinner in the app'],
    topics_covered_recent: ['knee_pain', 'portion_control', 'evening_walk'],
  },

  // P3: Female, 30, PCOS & Hormonal Health, Vegan, Dairy-Free
  P3_PCOS_FEMALE: {
    id: 'usr_synth_p3_pcos',
    name: 'Ananya Deshmukh',
    first_name: 'Ananya',
    gender: 'female',
    age: 30,
    height_cm: 160,
    current_weight_kg: 64.0,
    weight_trend_4w: '0.0 kg',
    primary_goal: 'hormonal_pcos',
    diet_type: 'vegan',
    allergies: ['dairy', 'milk', 'cheese'],
    intolerances: ['lactose'],
    conditions: ['PCOS'],
    medications: ['metformin 500mg (doctor prescribed)'],
    pregnancy_or_breastfeeding: false,
    language: 'en',
    tz: 'Asia/Kolkata',
    preferred_call_time: '11:00',
    steps_today: 6200,
    steps_7d_avg: 7100,
    steps_goal: 7500,
    calories_today: 1250,
    calories_7d_avg: 1600,
    calorie_target: 1650,
    protein_today: 48,
    protein_7d_avg: 62,
    protein_target: 75,
    water_ml: 2400,
    meals_today: ['besan chilla with mint chutney', 'tofu stir-fry with quinoa'],
    mood: 'tense',
    active_plan: {
      title: 'PCOS Low-GI & Resistance',
      today_workout: 'Gentle Strength: Bodyweight squats 3x10, Incline pushups 3x8, 10 min Pranayama',
      seven_day_completion_count: 5,
    },
    open_issues: [
      {
        id: 'iss_p3_bloat',
        title: 'Post-meal bloating in evenings',
        category: 'gut',
        severity: 'mild',
        last_mentioned: 'yesterday',
        follow_up_question: 'How was the bloating yesterday evening after switching to smaller dinner portions?',
      },
    ],
    commitments: ['Cut coffee after 3 PM', 'Complete 10 min evening breathwork'],
    topics_covered_recent: ['pcos_diet', 'evening_caffeine', 'bloating'],
  },

  // P4: Male, 45, Metabolic Energy, Non-veg, Hypertension, Tree nut allergy
  P4_METABOLIC_MALE: {
    id: 'usr_synth_p4_metabolic',
    name: 'Rajesh Nair',
    first_name: 'Rajesh',
    gender: 'male',
    age: 45,
    height_cm: 172,
    current_weight_kg: 84.0,
    weight_trend_4w: '-0.3 kg',
    primary_goal: 'metabolic_energy',
    diet_type: 'non_vegetarian',
    allergies: ['tree nuts', 'walnuts', 'badam'],
    intolerances: [],
    conditions: ['hypertension'],
    medications: ['telmisartan 40mg'],
    pregnancy_or_breastfeeding: false,
    language: 'hinglish',
    tz: 'Asia/Kolkata',
    preferred_call_time: '07:30',
    steps_today: 3200,
    steps_7d_avg: 5500,
    steps_goal: 7000,
    calories_today: 1400,
    calories_7d_avg: 1950,
    calorie_target: 1900,
    protein_today: 55,
    protein_7d_avg: 80,
    protein_target: 95,
    water_ml: 1900,
    meals_today: ['2 boiled eggs with brown bread', 'chicken curry with 2 rotis and salad'],
    mood: 'calm',
    active_plan: {
      title: 'Cardiometabolic Vitality',
      today_workout: 'Brisk Walk & Mobility: 20 min walk + Hip/Spine mobility',
      seven_day_completion_count: 3,
    },
    open_issues: [],
    commitments: ['Drink 500ml water before 10 AM', '10-minute walk after lunch'],
    topics_covered_recent: ['energy_dips', 'lunch_portion', 'blood_pressure'],
  },

  // P5: Female, 25, Gut Health & Acne, Vegetarian, Lactose intolerance
  P5_GUT_SKIN_FEMALE: {
    id: 'usr_synth_p5_gut',
    name: 'Divya Iyer',
    first_name: 'Divya',
    gender: 'female',
    age: 25,
    height_cm: 158,
    current_weight_kg: 52.0,
    weight_trend_4w: '0.0 kg',
    primary_goal: 'gut_health',
    diet_type: 'vegetarian',
    allergies: [],
    intolerances: ['lactose'],
    conditions: ['frequent acidity', 'mild acne flare'],
    medications: [],
    pregnancy_or_breastfeeding: false,
    language: 'hi',
    tz: 'Asia/Kolkata',
    preferred_call_time: '20:00',
    steps_today: 5800,
    steps_7d_avg: 6400,
    steps_goal: 7000,
    calories_today: 1300,
    calories_7d_avg: 1500,
    calorie_target: 1550,
    protein_today: 42,
    protein_7d_avg: 49,
    protein_target: 58,
    water_ml: 2500,
    meals_today: ['idli sambar', 'rice with rasam and poriyal'],
    mood: 'energized',
    active_plan: {
      title: 'Gut Harmony & Gentle Movement',
      today_workout: 'Digestion Flow Yoga: Cat-cow 10x, Seated twist 5x each, Vajrasana 5 min',
      seven_day_completion_count: 6,
    },
    open_issues: [
      {
        id: 'iss_p5_acidity',
        title: 'Nighttime acidity after late dinners',
        category: 'gut',
        severity: 'mild',
        last_mentioned: '3 days ago',
        follow_up_question: 'रात की acidity में कुछ सुधार हुआ क्या, dinner 8 बजे तक हो पाया?',
      },
    ],
    commitments: ['Finish dinner by 8:30 PM', 'Avoid cow milk chai in late evening'],
    topics_covered_recent: ['acidity', 'dinner_timing', 'lactose_free'],
  },

  // P6: Male, 22, Goal NONE, Sparse Profile (New user, almost no data)
  P6_SPARSE_MALE: {
    id: 'usr_synth_p6_sparse',
    name: 'Aman',
    first_name: 'Aman',
    gender: 'male',
    age: 22,
    height_cm: 175,
    current_weight_kg: 70.0,
    weight_trend_4w: 'unknown',
    primary_goal: 'none',
    diet_type: 'vegetarian',
    allergies: [],
    intolerances: [],
    conditions: [],
    medications: [],
    pregnancy_or_breastfeeding: false,
    language: 'hinglish',
    tz: 'Asia/Kolkata',
    preferred_call_time: '12:00',
    steps_today: 1200,
    steps_7d_avg: 0,
    steps_goal: 8000,
    calories_today: 0,
    calories_7d_avg: 0,
    calorie_target: 2000,
    protein_today: 0,
    protein_7d_avg: 0,
    protein_target: 70,
    water_ml: 500,
    meals_today: [],
    mood: undefined,
    active_plan: null,
    open_issues: [],
    commitments: [],
    topics_covered_recent: [],
  },
};

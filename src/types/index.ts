import { MealAnalysisResult, MealType } from './meal';

export type TabType = 'home' | 'plan' | 'coach' | 'progress' | 'profile';

export type ModalType =
  | null
  | 'splash'
  | 'onboarding'
  | 'checkin'
  | 'activity_session'
  | 'lab_report'
  | 'meal_scanner'
  | 'meal_result'
  | 'schedule_call'
  | 'incoming_call'
  | 'livekit_call'
  | 'activity_detail'
  | 'fitness_journey'
  | 'sleep_stats';

export type WellnessGoal =
  | 'weight_gain'
  | 'weight_loss'
  | 'acne_control'
  | 'skincare_glow'
  | 'hair_health'
  | 'pcos_pcod'
  | 'metabolic_fitness'
  | 'weight_management'
  | 'thyroid_health'
  | 'energy_vitality';

export type LanguagePreference = 'English' | 'Hindi' | 'Hinglish';

export type CheckInMood = 'lowEnergy' | 'tense' | 'calm' | 'balanced' | 'energized';

export type GenderType = 'male' | 'female' | 'other';
export type ActivityLevel = 'sedentary' | 'lightly_active' | 'moderately_active' | 'very_active';
export type DietaryPreference = 'vegetarian' | 'non_vegetarian' | 'eggetarian' | 'vegan';
export type SkinType = 'oily' | 'dry' | 'combination' | 'sensitive' | 'normal';

export interface CalculatedNutritionPlan {
  dailyCalories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams: number;
  waterLiters: number;
  bmi: number;
  tdee: number;
  calorieAdjustment: number;
  projectedWeeks?: number;
  headline: string;
  subheadline: string;
  keyBenefits: string[];
  recommendedFoods: { name: string; tag: string; protein: string; cal: string }[];
}

export type WorkoutLocationType = 'home' | 'gym' | 'both';

export interface WorkoutActivityExercise {
  exerciseId: string;
  sourceId: string;
  name: string;
  bodyPart: string;
  targetMuscle: string;
  secondaryMuscles?: string[];
  equipment: string;
  location: 'home' | 'gym' | 'both';
  position: string;
  sets: number;
  reps: number | null;
  durationSeconds: number | null;
  restSeconds: number;
  metEstimate: number;
  instructionsEn: string;
  instructionsHi: string;
  stepsEn: string[];
  stepsHi: string[];
  cautionAreas: string[];
  thumbPath: string;
  gifPath: string;
  thumbUrl: string | null;
  attribution: string;
  whyChosen: string;
}

export interface WorkoutActivityData {
  id: string;
  userId?: string;
  title: string;
  subtitle: string;
  location: WorkoutLocationType;
  goal: string;
  totalDurationMin: number;
  estimatedCalories: number;
  safetySummary: string;
  safetyFlags?: {
    legInjurySafe?: boolean;
    pregnancySafe?: boolean;
    clearanceRequired?: boolean;
    excludedJoints?: string[];
    conservativeMode?: boolean;
  };
  exercises: WorkoutActivityExercise[];
  source?: string;
  status?: 'pending' | 'in_progress' | 'completed' | 'archived';
  createdAt?: string;
}

export interface UserSurveyAssessment {
  goal: WellnessGoal;
  customGoal?: string;
  currentWeightKg: number;
  targetWeightKg: number;
  heightCm: number;
  age: number;
  gender: GenderType;
  activityLevel: ActivityLevel;
  workoutLocation?: WorkoutLocationType;
  workoutEquipment?: string[];
  dietaryPreference: DietaryPreference;
  language?: LanguagePreference;
  weightPace?: 'steady' | 'moderate' | 'rapid';
  skinType?: SkinType;
  skinConcerns?: string[];
  waterIntakeLiters?: number;
  sleepHours?: number;
  sunscreenHabit?: 'daily' | 'sometimes' | 'never';
  hairConcerns?: string[];
  hormonalConcerns?: string[];
  calculatedPlan: CalculatedNutritionPlan;
  completedAt: string;
}

export interface UserProfile {
  id?: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  authProvider?: string;
  streakDays: number;
  selectedGoal: WellnessGoal;
  goalLabel: string;
  language: LanguagePreference;
  onboardingCompleted: boolean;
  currentMood: CheckInMood;
  lastCheckInTime?: string;
  healthConditions: string[];
  surveyAssessment?: UserSurveyAssessment;
  waterLoggedMl?: number;
}

export interface DailyActivityItem {
  id: string;
  title: string;
  category: 'nutrition' | 'movement' | 'habit' | 'symptom';
  time: string;
  duration?: string;
  intensity?: 'Gentle' | 'Moderate' | 'High intensity';
  tags: string[];
  completed: boolean;
  description: string;
  calories?: number;
  iconName: string;
}

export interface ActivitySessionStep {
  title: string;
  durationSeconds: number;
  instructions: string;
  postureTip?: string;
  sourceId?: string;
  targetMuscle?: string;
  secondaryMuscles?: string[];
  equipment?: string;
  sets?: number;
  reps?: number | null;
  restSeconds?: number;
  stepsEn?: string[];
  stepsHi?: string[];
  thumbPath?: string;
  gifPath?: string;
  thumbUrl?: string | null;
  attribution?: string;
  whyChosen?: string;
}

export interface ActivitySession {
  id: string;
  workoutActivityId?: string;
  title: string;
  subtitle: string;
  timeSlot: string;
  intensity: string;
  durationMinutes: number;
  estimatedCalories?: number;
  location?: WorkoutLocationType;
  safetySummary?: string;
  tags: string[];
  trainerName: string;
  steps: ActivitySessionStep[];
}

export interface MealClarificationPortionOption {
  label: string;
  grams: number;
}

export interface MealClarificationItem {
  id: string;
  name: string;
  unitLabel: string;
  needsCount: boolean;
  defaultCount: number;
  gramsPerUnit: number;
  presetCounts?: number[];
  portionOptions?: MealClarificationPortionOption[];
  per100g: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number;
  };
}

export interface MealClarificationData {
  id: string;
  mealCategory: MealType;
  title: string;
  promptQuestion: string;
  originalText: string;
  items: MealClarificationItem[];
  loggedMealId?: string;
  status: 'pending' | 'logged';
}

export interface LoggedSleepPayload {
  id: string;
  date: string;
  bedtimeIso: string;
  wakeTimeIso: string;
  bedtimeFormatted: string;
  wakeTimeFormatted: string;
  durationMinutes: number;
  recoveryScore: number;
  qualityLabel: string;
  deepSleepMinutes: number;
  remSleepMinutes: number;
  lightSleepMinutes: number;
}

export interface MealChartDay {
  day: string;
  shortDay: string;
  focusTag: string;
  breakfast: string;
  lunch: string;
  snacks?: string;
  dinner: string;
}

export interface MealChartData {
  id: string;
  title: string;
  subtitle: string;
  goalFocus: string;
  days: MealChartDay[];
}

export interface MealRecommendationIngredient {
  name: string;
  quantity: number;
  unit: string;
  verified_source?: 'IFCT_2017_OR_USDA' | 'estimated';
}

export interface MealRecommendationItem {
  id: string;
  mealType: string;
  suggestedTime: string;
  name: string;
  description: string;
  cuisine: string;
  servings: number;
  prepTimeMinutes: number;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams: number;
  ingredients: MealRecommendationIngredient[];
  instructions: string[];
  whyChosen: string;
  substitutions: string[];
  tags: string[];
}

export interface MealRecommendationData {
  id: string;
  title: string;
  subtitle: string;
  goal: string;
  dietType: string;
  locationContext: string;
  totalCalories: number;
  totalProteinGrams: number;
  totalCarbsGrams: number;
  totalFatGrams: number;
  totalFiberGrams: number;
  meals: MealRecommendationItem[];
  safetyNotes: string[];
  createdAt: string;
}

export interface WaterClarificationPrompt {
  id: string;
  count: number;
  unit: string;
  localDate: string;
  title: string;
  options: { label: string; amountMl: number }[];
  status: 'pending' | 'logged';
  loggedMl?: number;
  chosenLabel?: string;
}

export interface ProfileUpdatePrompt {
  id: string;
  field: 'diet_type' | 'skin_type';
  proposedValue: string;
  title: string;
  description: string;
  confirmLabel: string;
  declineLabel: string;
  status: 'pending' | 'confirmed' | 'declined';
}

export interface RemovedMealPayload {
  id: string;
  mealName: string;
  consumptionDate: string;
  calories: number;
}

export interface ChatActionLink {
  type: 'open_plan' | 'open_checkin' | 'open_labs' | 'open_workout' | 'check_routine';
  label: string;
  workoutId?: string;
  targetDateIso?: string;
  cardKind?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'coach';
  text: string;
  timestamp: string;
  tsIso?: string;
  isQuickReply?: boolean;
  suggestions?: string[];
  workoutActivity?: WorkoutActivityData;
  mealChart?: MealChartData;
  mealRecommendation?: MealRecommendationData;
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
  waterPrompt?: WaterClarificationPrompt;
  profileUpdatePrompt?: ProfileUpdatePrompt;
  loggedWater?: { addedMl: number; totalWaterMl: number; localDate: string };
  removedMeal?: RemovedMealPayload;
  routineSyncNeeded?: boolean;
  actionLink?: ChatActionLink;
}

export interface ProgressMetric {
  id: string;
  title: string;
  value: string;
  target: string;
  percentage: number;
  unit: string;
  trend: 'up' | 'down' | 'steady';
  trendLabel: string;
  color: string;
}

export interface BiomarkerResult {
  id: string;
  name: string;
  value: number;
  unit: string;
  referenceRange: string;
  status: 'optimal' | 'normal' | 'borderline' | 'attention';
  category: string;
  insight: string;
}

export interface LabReport {
  id: string;
  title: string;
  date: string;
  labName: string;
  summary: string;
  biomarkers: BiomarkerResult[];
  coachRecommendation: string;
}

export type MasterPlanGenerationMode =
  | 'MEAL_GENERATION'
  | 'WORKOUT_GENERATION'
  | 'MEAL_AND_WORKOUT'
  | 'MEAL_ADAPTATION'
  | 'WORKOUT_ADAPTATION';

export interface MasterPlanMealIngredient {
  name: string;
  quantity: number;
  unit: string;
  verified_source?: 'IFCT_2017_OR_USDA' | 'estimated';
}

export interface MasterPlanMeal {
  meal_id: string;
  meal_type: string;
  suggested_time: string;
  name: string;
  description: string;
  cuisine: string;
  servings: number;
  ingredients: MasterPlanMealIngredient[];
  instructions: string[];
  nutrition: {
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
  };
  prep_time_minutes: number;
  why_this_meal: string;
  tags: string[];
  substitutions: string[];
}

export interface MasterPlanWorkoutExercise {
  name: string;
  muscle_group: string;
  sets: number;
  reps: string;
  rest_seconds: number;
  difficulty: string;
  instructions: string;
  safety_cues: string[];
  exerciseId?: string;
  sourceId?: string;
  thumbPath?: string;
  gifPath?: string;
  verified3d?: boolean;
  replacedFrom?: string;
}

export interface MasterPlanWorkoutDay {
  day: string;
  focus: string;
  duration_minutes: number;
  exercises: MasterPlanWorkoutExercise[];
  warmup: string[];
  cooldown: string[];
}

export interface MasterPlanDetails {
  status: string;
  generation_mode: MasterPlanGenerationMode;
  language: string;
  personalization: {
    primary_goal: string;
    location_context: string;
    dietary_preference: string;
    budget_considered: boolean;
    health_restrictions_considered: boolean;
    workout_context_considered: boolean;
    reasoning_summary: string;
  };
  nutrition_targets: {
    daily_calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    water_ml: number;
    target_source: string;
  };
  meal_plan: {
    plan_title: string;
    duration_days: number;
    meals: MasterPlanMeal[];
    daily_totals: {
      calories: number;
      protein_g: number;
      carbs_g: number;
      fat_g: number;
      fiber_g: number;
    };
    grocery_list: {
      ingredient: string;
      total_quantity: string;
      used_in_meals: string[];
    }[];
  } | null;
  workout_plan: {
    plan_title: string;
    goal: string;
    weekly_schedule: MasterPlanWorkoutDay[];
    progression_strategy: string;
    recovery_recommendations: string[];
    changes_from_previous_plan: string[];
    safety_modifications: string[];
  } | null;
  safety_notes: string[];
  assumptions: string[];
  missing_information: string[];
}



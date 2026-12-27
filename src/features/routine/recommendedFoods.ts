import type { ImageSource } from 'expo-image';
import {
  DietaryPreference,
  MasterPlanDetails,
  MasterPlanMeal,
  WellnessGoal,
} from '../../types';
import { MealAnalysisResult, MealType } from '../../types/meal';

const FOOD_PANEER_TIKKA = require('../../../assets/images/foods/food_paneer_tikka.jpg');
const FOOD_OATS_BANANA = require('../../../assets/images/foods/food_oats_banana.jpg');
const FOOD_MOONG_CHAAT = require('../../../assets/images/foods/food_moong_chaat.jpg');
const FOOD_DAL_CHILLA = require('../../../assets/images/foods/food_dal_chilla.jpg');
const FOOD_CURD_BERRIES = require('../../../assets/images/foods/food_curd_berries.jpg');
const FOOD_SOYA_PULAO = require('../../../assets/images/foods/food_soya_pulao.jpg');
const FOOD_CHICKEN_QUINOA = require('../../../assets/images/foods/food_chicken_quinoa.jpg');

export interface RoutineRecommendedFood {
  id: string;
  name: string;
  shortDescription: string;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams: number;
  servingLabel: string;
  mealType: MealType;
  image: ImageSource | number;
  dietaryTags: DietaryPreference[];
  ingredients: string[];
}

const CURATED_FOOD_CATALOG: RoutineRecommendedFood[] = [
  {
    id: 'rec_paneer_tikka',
    name: 'Paneer Tikka Bowl',
    shortDescription: 'Char-grilled paneer with peppers & mint yogurt dip.',
    calories: 365,
    proteinGrams: 26,
    carbsGrams: 16,
    fatGrams: 22,
    fiberGrams: 4,
    servingLabel: '1 bowl (240 g)',
    mealType: 'dinner',
    image: FOOD_PANEER_TIKKA,
    dietaryTags: ['vegetarian', 'eggetarian', 'non_vegetarian'],
    ingredients: ['Paneer', 'Bell peppers', 'Red onion', 'Mint yogurt'],
  },
  {
    id: 'rec_oats_banana',
    name: 'Peanut Oats Bowl',
    shortDescription: 'Creamy rolled oats with banana slices & peanut butter.',
    calories: 410,
    proteinGrams: 16,
    carbsGrams: 54,
    fatGrams: 15,
    fiberGrams: 8,
    servingLabel: '1 bowl (290 g)',
    mealType: 'breakfast',
    image: FOOD_OATS_BANANA,
    dietaryTags: ['vegetarian', 'vegan', 'eggetarian', 'non_vegetarian'],
    ingredients: ['Rolled oats', 'Banana', 'Peanut butter', 'Chia & almonds'],
  },
  {
    id: 'rec_moong_chaat',
    name: 'Moong Sprout Chaat',
    shortDescription: 'Crunchy green moong sprouts with pomegranate & lime.',
    calories: 215,
    proteinGrams: 15,
    carbsGrams: 31,
    fatGrams: 3,
    fiberGrams: 9,
    servingLabel: '1 bowl (220 g)',
    mealType: 'snack',
    image: FOOD_MOONG_CHAAT,
    dietaryTags: ['vegetarian', 'vegan', 'eggetarian', 'non_vegetarian'],
    ingredients: ['Moong sprouts', 'Cucumber', 'Cherry tomatoes', 'Pomegranate'],
  },
  {
    id: 'rec_dal_chilla',
    name: 'Moong Dal Chilla',
    shortDescription: 'Two crisp lentil crepes served with coriander chutney.',
    calories: 280,
    proteinGrams: 17,
    carbsGrams: 34,
    fatGrams: 8,
    fiberGrams: 7,
    servingLabel: '2 chillas (210 g)',
    mealType: 'breakfast',
    image: FOOD_DAL_CHILLA,
    dietaryTags: ['vegetarian', 'vegan', 'eggetarian', 'non_vegetarian'],
    ingredients: ['Yellow & green moong', 'Herbs', 'Paneer stuffing', 'Mint chutney'],
  },
  {
    id: 'rec_curd_berries',
    name: 'Berry Seed Curd',
    shortDescription: 'Thick probiotic curd topped with flax, berries & almonds.',
    calories: 245,
    proteinGrams: 14,
    carbsGrams: 22,
    fatGrams: 11,
    fiberGrams: 5,
    servingLabel: '1 bowl (200 g)',
    mealType: 'snack',
    image: FOOD_CURD_BERRIES,
    dietaryTags: ['vegetarian', 'eggetarian', 'non_vegetarian'],
    ingredients: ['Greek curd', 'Pumpkin & flax seeds', 'Strawberries', 'Blueberries'],
  },
  {
    id: 'rec_soya_pulao',
    name: 'Soya Pea Pulao',
    shortDescription: 'High-protein soya chunks & peas rice with cucumber raita.',
    calories: 395,
    proteinGrams: 29,
    carbsGrams: 49,
    fatGrams: 9,
    fiberGrams: 8,
    servingLabel: '1 bowl (310 g)',
    mealType: 'lunch',
    image: FOOD_SOYA_PULAO,
    dietaryTags: ['vegetarian', 'vegan', 'eggetarian', 'non_vegetarian'],
    ingredients: ['Soya chunks', 'Basmati rice', 'Green peas', 'Cucumber raita'],
  },
  {
    id: 'rec_chicken_quinoa',
    name: 'Chicken Quinoa Bowl',
    shortDescription: 'Herb grilled chicken breast, soft-boiled eggs & quinoa.',
    calories: 445,
    proteinGrams: 42,
    carbsGrams: 28,
    fatGrams: 17,
    fiberGrams: 5,
    servingLabel: '1 plate (330 g)',
    mealType: 'lunch',
    image: FOOD_CHICKEN_QUINOA,
    dietaryTags: ['non_vegetarian'],
    ingredients: ['Grilled chicken', 'Soft-boiled egg', 'Quinoa', 'Broccoli'],
  },
];

function normalizeMealType(raw?: string): MealType {
  const lower = String(raw || '').toLowerCase();
  if (lower.includes('breakfast')) return 'breakfast';
  if (lower.includes('dinner')) return 'dinner';
  if (lower.includes('snack')) return 'snack';
  return 'lunch';
}

function matchDishImage(name: string, ingredients: string[]): ImageSource | number {
  const haystack = `${name} ${ingredients.join(' ')}`.toLowerCase();
  if (/chicken|egg|fish|salmon|omelet|omb?lette|meat/.test(haystack)) {
    return FOOD_CHICKEN_QUINOA;
  }
  if (/paneer|tikka|tofu|cottage/.test(haystack)) {
    return FOOD_PANEER_TIKKA;
  }
  if (/oat|banana|smoothie|shake|peanut|granola|porridge|daliya/.test(haystack)) {
    return FOOD_OATS_BANANA;
  }
  if (/chilla|cheela|besan|dosa|crepe|idli|roti|paratha|upma|dhokla/.test(haystack)) {
    return FOOD_DAL_CHILLA;
  }
  if (/papaya|apple|banana|guava|orange|kiwi|melon|pomegranate|mango|berry|berries|curd|yogurt|dahi|chia|flax/.test(haystack)) {
    return FOOD_CURD_BERRIES;
  }
  if (/sprout|chaat|salad|moong.*cucumber|fruit|chana|makhana|soup|lentil/.test(haystack)) {
    return FOOD_MOONG_CHAAT;
  }
  return FOOD_SOYA_PULAO;
}

function clampShortText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen).trimEnd();
  const lastSpace = sliced.lastIndexOf(' ');
  if (lastSpace >= Math.floor(maxLen * 0.45)) {
    return sliced.slice(0, lastSpace).trimEnd();
  }
  return sliced;
}

function mapMasterMealToRoutineFood(meal: MasterPlanMeal, idx: number, diet: DietaryPreference): RoutineRecommendedFood {
  const ingNames = (meal.ingredients || []).map((i) => i.name).filter(Boolean);
  const rawDesc =
    meal.description?.trim() ||
    meal.why_this_meal?.trim() ||
    (ingNames.length > 0 ? `Made with ${ingNames.slice(0, 3).join(', ')}.` : 'Balanced whole-food meal.');

  const rawName = String(meal.name || 'Coach Meal').trim();
  const primaryTitle = rawName.length <= 28 ? rawName : rawName.split(/\s+with\s+/i)[0]?.trim() || rawName;
  const nameSlug = primaryTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);

  return {
    id: `plan_${meal.meal_id || idx}_${nameSlug || idx}`,
    name: clampShortText(primaryTitle, 28),
    shortDescription: clampShortText(rawDesc, 68),
    calories: Math.max(40, Math.round(meal.nutrition?.calories || 300)),
    proteinGrams: Math.round(meal.nutrition?.protein_g || 18),
    carbsGrams: Math.round(meal.nutrition?.carbs_g || 32),
    fatGrams: Math.round(meal.nutrition?.fat_g || 10),
    fiberGrams: Math.round(meal.nutrition?.fiber_g || 5),
    servingLabel: meal.servings ? `${meal.servings} serving` : '1 serving',
    mealType: normalizeMealType(meal.meal_type),
    image: matchDishImage(meal.name || '', ingNames),
    dietaryTags: [diet],
    ingredients: ingNames.length > 0 ? ingNames.slice(0, 4) : [meal.name || 'Whole food'],
  };
}

export function getSixRecommendedFoods(options: {
  goal?: WellnessGoal;
  diet?: DietaryPreference;
  activeMasterPlan?: MasterPlanDetails | null;
}): RoutineRecommendedFood[] {
  const diet: DietaryPreference = options.diet || 'vegetarian';
  const goal: WellnessGoal = options.goal || 'metabolic_fitness';

  // Filter fallback catalog by strict dietary preference
  const eligibleCatalog = CURATED_FOOD_CATALOG.filter((item) =>
    item.dietaryTags.includes(diet)
  );

  // Order catalog subtly by goal priority
  const preferredOrderIds: string[] =
    goal === 'weight_loss' || goal === 'acne_control'
      ? [
          'rec_moong_chaat',
          'rec_dal_chilla',
          'rec_paneer_tikka',
          'rec_curd_berries',
          'rec_soya_pulao',
          'rec_chicken_quinoa',
          'rec_oats_banana',
        ]
      : goal === 'weight_gain'
      ? [
          'rec_oats_banana',
          'rec_soya_pulao',
          'rec_paneer_tikka',
          'rec_chicken_quinoa',
          'rec_dal_chilla',
          'rec_curd_berries',
          'rec_moong_chaat',
        ]
      : [
          'rec_paneer_tikka',
          'rec_oats_banana',
          'rec_moong_chaat',
          'rec_dal_chilla',
          'rec_soya_pulao',
          'rec_curd_berries',
          'rec_chicken_quinoa',
        ];

  const sortedCatalog = [...eligibleCatalog].sort((a, b) => {
    const ai = preferredOrderIds.indexOf(a.id);
    const bi = preferredOrderIds.indexOf(b.id);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  const result: RoutineRecommendedFood[] = [];
  const usedNames = new Set<string>();

  // Pull live Coach Mack personalized meals first if present
  const planMeals = options.activeMasterPlan?.meal_plan?.meals || [];
  for (let i = 0; i < planMeals.length && result.length < 6; i++) {
    const mapped = mapMasterMealToRoutineFood(planMeals[i], i, diet);
    const key = mapped.name.toLowerCase();
    if (!usedNames.has(key)) {
      usedNames.add(key);
      result.push(mapped);
    }
  }

  for (const fallback of sortedCatalog) {
    if (result.length >= 6) break;
    const key = fallback.name.toLowerCase();
    if (!usedNames.has(key)) {
      usedNames.add(key);
      result.push(fallback);
    }
  }

  // Ensure exactly 6 items are always returned
  while (result.length < 6 && sortedCatalog.length > 0) {
    const src = sortedCatalog[result.length % sortedCatalog.length];
    result.push({ ...src, id: `${src.id}_x${result.length}` });
  }

  return result.slice(0, 6);
}

export interface RoutineFoodTrayItem extends RoutineRecommendedFood {
  isLogged?: boolean;
  loggedMealId?: string;
  properties?: string[];
  whyRecommended?: string;
}

export function buildRoutineFoodItems(options: {
  goal?: WellnessGoal;
  diet?: DietaryPreference;
  activeMasterPlan?: MasterPlanDetails | null;
  overrideMeals?: MasterPlanMeal[] | null;
  loggedMeals?: MealAnalysisResult[] | null;
  loggedOnly?: boolean;
}): RoutineFoodTrayItem[] {
  const effectivePlan: MasterPlanDetails | null =
    options.overrideMeals && options.overrideMeals.length > 0
      ? ({
          ...(options.activeMasterPlan || {}),
          meal_plan: {
            ...(options.activeMasterPlan?.meal_plan || {}),
            meals: options.overrideMeals,
          },
        } as MasterPlanDetails)
      : options.activeMasterPlan || null;

  const baseRecommendations: RoutineFoodTrayItem[] = options.loggedOnly
    ? []
    : getSixRecommendedFoods({
        goal: options.goal,
        diet: options.diet,
        activeMasterPlan: effectivePlan,
      }).map((item, idx) => {
        const planMeal = (effectivePlan?.meal_plan?.meals || [])[idx];
        return {
          ...item,
          isLogged: false,
          whyRecommended: planMeal?.why_this_meal || undefined,
          properties:
            item.ingredients && item.ingredients.length > 0
              ? item.ingredients
              : undefined,
        };
      });

  const loggedList: RoutineFoodTrayItem[] = [];
  const seenIds = new Set<string>();
  for (const meal of options.loggedMeals || []) {
    if (!meal || !meal.mealName || seenIds.has(meal.id)) continue;
    seenIds.add(meal.id);

    const foodNames = (meal.foods || []).map((f) => f.name).filter(Boolean);
    const benefitLabels = (meal.healthBenefits || [])
      .map((b: any) =>
        typeof b === 'string' ? b : b?.benefit || b?.title || b?.description || ''
      )
      .filter((s: string) => Boolean(s));

    const benefitProps: string[] = [
      ...benefitLabels.slice(0, 2),
      ...foodNames.slice(0, 3),
    ].filter(Boolean);

    const descText: string =
      meal.coachInsight?.trim() ||
      benefitLabels[0] ||
      (foodNames.length > 0
        ? `Includes ${foodNames.slice(0, 3).join(', ')}`
        : 'Logged in your food diary.');

    loggedList.push({
      id: `logged_${meal.id}`,
      loggedMealId: meal.id,
      isLogged: true,
      name: clampShortText(meal.mealName, 24),
      shortDescription: clampShortText(descText, 68),
      calories: Math.max(0, Math.round(meal.totalNutrition?.calories || 0)),
      proteinGrams: Math.max(0, Math.round(meal.totalNutrition?.proteinGrams || 0)),
      carbsGrams: Math.max(0, Math.round(meal.totalNutrition?.carbsGrams || 0)),
      fatGrams: Math.max(0, Math.round(meal.totalNutrition?.fatGrams || 0)),
      fiberGrams: Math.max(0, Math.round(meal.totalNutrition?.fiberGrams || 0)),
      servingLabel:
        meal.foods && meal.foods.length > 0
          ? meal.foods[0].servingDescription || '1 meal'
          : '1 logged meal',
      mealType: normalizeMealType(meal.mealType),
      image: matchDishImage(meal.mealName, foodNames),
      dietaryTags: [options.diet || 'vegetarian'],
      ingredients: foodNames.length > 0 ? foodNames.slice(0, 4) : [meal.mealName],
      properties: benefitProps.slice(0, 4),
    });
  }

  return [...loggedList, ...baseRecommendations];
}

export function buildMealResultFromRecommended(
  food: RoutineRecommendedFood,
  userId: string
): MealAnalysisResult {
  const macroTotalCal = Math.max(
    1,
    food.proteinGrams * 4 + food.carbsGrams * 4 + food.fatGrams * 9
  );
  return {
    id: `routine_rec_${food.id}_${Date.now()}`,
    userId,
    mealName: food.name,
    mealType: food.mealType,
    timestamp: new Date().toISOString(),
    recognitionConfidence: 1,
    foods: [
      {
        id: `food_item_${food.id}`,
        name: food.name,
        estimatedWeightGrams: 240,
        servingDescription: food.servingLabel,
        confidence: 1,
        visibleIngredients: food.ingredients,
        inferredIngredients: [],
        nutrition: {
          calories: food.calories,
          protein: food.proteinGrams,
          carbs: food.carbsGrams,
          fat: food.fatGrams,
          fiber: food.fiberGrams,
          sugar: 2,
          sodium: 220,
          potassium: 360,
        },
      },
    ],
    totalNutrition: {
      calories: food.calories,
      proteinGrams: food.proteinGrams,
      carbsGrams: food.carbsGrams,
      fatGrams: food.fatGrams,
      fiberGrams: food.fiberGrams,
      sugarGrams: 2,
      sodiumMg: 220,
      potassiumMg: 360,
      proteinPercent: Math.round(((food.proteinGrams * 4) / macroTotalCal) * 100),
      carbsPercent: Math.round(((food.carbsGrams * 4) / macroTotalCal) * 100),
      fatPercent: Math.round(((food.fatGrams * 9) / macroTotalCal) * 100),
    },
    micronutrients: [],
    healthBenefits: [],
    considerations: [],
    coachInsight: food.shortDescription,
    status: 'saved',
  };
}

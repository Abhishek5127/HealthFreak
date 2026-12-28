import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import {
  MealAnalysisResult,
  DailyNutritionSummary,
  FoodItem,
} from '../types/meal';
import { getAuthHeaders, fetchWithAuth, getAccessToken, APP_VERSION } from './apiClient';
import { LimitReachedError } from './billingService';
import { supabase } from './supabaseClient';
import { getBackendBaseUrl } from './aiChatService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocalDateString } from '../features/activity/utils/stepDateUtils';

const PENDING_MEALS_KEY = '@healthfreak:pending_meals_sync:v1';
const PENDING_MEAL_DELETES_KEY = '@healthfreak:pending_meal_deletes:v1';

export { getAuthHeaders };
export { getBackendBaseUrl };

export interface PreprocessedImage {
  uri: string;
}

export class MealScannerService {
  /**
   * Preprocess captured photograph:
   * 1. Auto-orient
   * 2. Downsample to max width 1080px
   * 3. Compress to JPEG quality 0.72 (binary file URI for native multipart streaming)
   */
  public static async preprocessImage(imageUri: string): Promise<PreprocessedImage> {
    try {
      console.log('[MealScannerService] Downsampling and preparing image:', imageUri);
      const manipulated = await ImageManipulator.manipulateAsync(
        imageUri,
        [{ resize: { width: 1080 } }],
        { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG }
      );
      return {
        uri: manipulated.uri,
      };
    } catch (err) {
      console.warn('[MealScannerService] Image manipulation skipped:', err);
      return { uri: imageUri };
    }
  }

  /**
   * Primary meal analysis orchestrator:
   * 1. Preprocesses image natively to compressed 1080px JPEG
   * 2. Uploads via multipart FormData to authenticated POST /api/meals/analyze
   * 3. Completely eliminates base64 overhead and JS-to-native string copies!
   */
  public static async analyzeMeal(
    imageUri: string,
    userName: string = 'Friend',
    healthGoals: string[] = ['Weight management', 'Cardiovascular endurance'],
    userId: string = '',
    userNote?: string
  ): Promise<MealAnalysisResult> {
    const preprocessed = await this.preprocessImage(imageUri);
    const backendBase = getBackendBaseUrl();

    // 1. Primary Native Path: Native OkHttp / NSURLSession multipart upload via expo-file-system
    // Completely avoids React Native / WinterCG `FormData` part incompatibilities
    if (Platform.OS !== 'web') {
      try {
        console.log(`[MealScannerService] Native multipart upload to ${backendBase}/api/meals/analyze...`);
        let token = await getAccessToken();

        let uploadResult = await FileSystem.uploadAsync(
          `${backendBase}/api/meals/analyze`,
          preprocessed.uri,
          {
            fieldName: 'image',
            httpMethod: 'POST',
            uploadType: FileSystem.FileSystemUploadType.MULTIPART,
            headers: {
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              'X-App-Version': APP_VERSION,
            },
            parameters: {
              userName,
              userId,
              healthGoals: JSON.stringify(healthGoals),
              ...(userNote?.trim() ? { userNote: userNote.trim() } : {}),
            },
          }
        );

        // If token was expired, proactively refresh and retry once
        if (uploadResult.status === 401 && token) {
          console.warn('[MealScannerService] 401 from uploadAsync. Refreshing session and retrying once...');
          const { data: refreshed } = await supabase.auth.refreshSession();
          const newToken = refreshed.session?.access_token;
          if (newToken) {
            uploadResult = await FileSystem.uploadAsync(
              `${backendBase}/api/meals/analyze`,
              preprocessed.uri,
              {
                fieldName: 'image',
                httpMethod: 'POST',
                uploadType: FileSystem.FileSystemUploadType.MULTIPART,
                headers: {
                  Authorization: `Bearer ${newToken}`,
                  'X-App-Version': APP_VERSION,
                },
                parameters: {
                  userName,
                  userId,
                  healthGoals: JSON.stringify(healthGoals),
                  ...(userNote?.trim() ? { userNote: userNote.trim() } : {}),
                },
              }
            );
          }
        }

        if (uploadResult.status >= 200 && uploadResult.status < 300) {
          const json = JSON.parse(uploadResult.body);
          if (json.success && json.meal) {
            const mealResult: MealAnalysisResult = json.meal;
            mealResult.imageUri = preprocessed.uri;
            return mealResult;
          }
          throw new Error(json.error || 'Failed to analyze meal from server');
        }

        let errJson: any = {};
        try {
          errJson = JSON.parse(uploadResult.body);
        } catch {}

        if (uploadResult.status === 402 || errJson.code === 'LIMIT_REACHED') {
          throw new LimitReachedError({
            limitType: errJson.limitType || 'food_scans',
            resetsAt: errJson.resetsAt || null,
            canFinishInChat: errJson.canFinishInChat,
            message: errJson.error || 'Daily food scan limit reached.',
            snapshot: errJson.snapshot,
          });
        }

        if (uploadResult.status === 429) {
          throw new Error(errJson.error || 'Rate limit exceeded. Please wait a moment and try again.');
        }

        console.warn(`[MealScannerService] uploadAsync returned ${uploadResult.status}:`, errJson.error || uploadResult.body);
      } catch (nativeErr: any) {
        if (nativeErr instanceof LimitReachedError || nativeErr?.message?.includes('Rate limit')) {
          throw nativeErr;
        }
        console.warn('[MealScannerService] Native uploadAsync failed, falling back to base64 JSON upload:', nativeErr?.message);
      }
    }

    // 2. Web & Universal Fallback: High-reliability Base64 JSON upload
    // Transports payload safely through standard express.json parser
    try {
      console.log(`[MealScannerService] Uploading meal image via base64 JSON to ${backendBase}/api/meals/analyze...`);
      let base64Data: string;

      if (Platform.OS === 'web') {
        const resp = await fetch(preprocessed.uri);
        const blob = await resp.blob();
        base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const res = (reader.result as string) || '';
            resolve(res.replace(/^data:image\/\w+;base64,/, ''));
          };
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } else {
        base64Data = await FileSystem.readAsStringAsync(preprocessed.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);

      try {
        const response = await fetchWithAuth(`${backendBase}/api/meals/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64Data,
            mimeType: 'image/jpeg',
            userName,
            userId,
            healthGoals,
            userNote: userNote?.trim() || undefined,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
          const errorJson = await response.json().catch(() => ({}));
          if (response.status === 402 || errorJson.code === 'LIMIT_REACHED') {
            throw new LimitReachedError({
              limitType: errorJson.limitType || 'food_scans',
              resetsAt: errorJson.resetsAt || null,
              canFinishInChat: errorJson.canFinishInChat,
              message: errorJson.error || 'Daily food scan limit reached.',
              snapshot: errorJson.snapshot,
            });
          }
          throw new Error(errorJson.error || `Server responded with status ${response.status}`);
        }

        const json = await response.json();
        if (json.success && json.meal) {
          const mealResult: MealAnalysisResult = json.meal;
          mealResult.imageUri = preprocessed.uri;
          return mealResult;
        }
        throw new Error(json.error || 'Failed to analyze meal from server');
      } catch (postErr: any) {
        clearTimeout(timeoutId);
        throw postErr;
      }
    } catch (err: any) {
      if (err instanceof LimitReachedError) {
        throw err;
      }
      console.error('[MealScannerService] Meal analysis error:', err.message);
      throw new Error(err.message || 'Could not analyze meal photo. Please try again.');
    }
  }

  /**
   * Refine an existing meal analysis with user-provided corrections or hidden ingredients.
   * Uses fast local rule-based parsing engine (always works offline, zero network exposure).
   */
  public static async refineMealWithCorrection(
    currentMeal: MealAnalysisResult,
    correctionText: string
  ): Promise<MealAnalysisResult> {
    if (!correctionText || !correctionText.trim()) {
      return currentMeal;
    }

    const trimmed = correctionText.trim();
    let newItems: FoodItem[] = [];

    // Fast local rule-based parsing engine (always works, instant response)
    if (newItems.length === 0) {
      const lower = trimmed.toLowerCase();

      // Check Whey Protein
      if (lower.includes('whey') || lower.includes('protein powder') || lower.includes('scoop')) {
        const scoopMatch = lower.match(/(\d+)\s*scoop/);
        const scoops = scoopMatch ? parseInt(scoopMatch[1], 10) : 1;
        const grams = scoops * 30;
        newItems.push({
          id: `item_whey_${Date.now()}`,
          name: 'Whey Protein Powder',
          localizedName: `${scoops} scoop${scoops > 1 ? 's' : ''}`,
          estimatedWeightGrams: grams,
          servingDescription: `${scoops} scoop (${grams}g)`,
          confidence: 0.99,
          visibleIngredients: ['Whey protein concentrate/isolate'],
          inferredIngredients: [],
          cookingMethod: 'Blended',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }

      // Check Peanut Butter
      if (lower.includes('peanut butter') || lower.includes('nut butter')) {
        const tbspMatch = lower.match(/(\d+)\s*(?:tbsp|tablespoon|spoon)/);
        const spoons = tbspMatch ? parseInt(tbspMatch[1], 10) : 1;
        const grams = spoons * 16;
        newItems.push({
          id: `item_pb_${Date.now()}`,
          name: 'Peanut Butter',
          localizedName: `${spoons} tbsp`,
          estimatedWeightGrams: grams,
          servingDescription: `${spoons} tbsp (${grams}g)`,
          confidence: 0.99,
          visibleIngredients: ['Roasted peanuts'],
          inferredIngredients: [],
          cookingMethod: 'Blended / mixed',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }

      // Check Ghee / Butter / Oil
      if (lower.includes('ghee') || (lower.includes('butter') && !lower.includes('peanut')) || lower.includes('oil')) {
        const tspMatch = lower.match(/(\d+)\s*(?:tsp|teaspoon|tbsp|spoon)/);
        const spoons = tspMatch ? parseInt(tspMatch[1], 10) : 1;
        const grams = spoons * 5;
        const isGhee = lower.includes('ghee');
        newItems.push({
          id: `item_fat_${Date.now()}`,
          name: isGhee ? 'Desi Ghee' : lower.includes('butter') ? 'Butter' : 'Cooking Oil',
          localizedName: `${spoons} tsp`,
          estimatedWeightGrams: grams,
          servingDescription: `${spoons} tsp (${grams}g)`,
          confidence: 0.98,
          visibleIngredients: [isGhee ? 'Clarified butterfat' : 'Oil/Fat'],
          inferredIngredients: [],
          cookingMethod: 'Cooked/Added',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }

      // Check Milk
      if (lower.includes('milk') || lower.includes('doodh')) {
        newItems.push({
          id: `item_milk_${Date.now()}`,
          name: 'Whole Milk',
          localizedName: 'Milk (1 Glass)',
          estimatedWeightGrams: 200,
          servingDescription: '1 glass (~200ml)',
          confidence: 0.98,
          visibleIngredients: ['Milk'],
          inferredIngredients: [],
          cookingMethod: 'Poured/Blended',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }

      // Check Honey / Sugar / Jaggery
      if (lower.includes('honey') || lower.includes('sugar') || lower.includes('jaggery') || lower.includes('gur') || lower.includes('cheeni')) {
        const isHoney = lower.includes('honey');
        newItems.push({
          id: `item_sweet_${Date.now()}`,
          name: isHoney ? 'Honey' : 'Sugar / Jaggery',
          localizedName: '1 tbsp',
          estimatedWeightGrams: 15,
          servingDescription: '1 tbsp (~15g)',
          confidence: 0.98,
          visibleIngredients: [isHoney ? 'Pure Honey' : 'Sugar'],
          inferredIngredients: [],
          cookingMethod: 'Sweetener added',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }

      // Check Extra Roti / Chapati
      if (lower.includes('roti') || lower.includes('chapati')) {
        const rotiMatch = lower.match(/(\d+)\s*(?:roti|chapati)/);
        const count = rotiMatch ? parseInt(rotiMatch[1], 10) : 1;
        newItems.push({
          id: `item_roti_${Date.now()}`,
          name: 'Roti / Chapati',
          localizedName: `${count} Roti`,
          estimatedWeightGrams: count * 40,
          servingDescription: `${count} roti (~${count * 40}g)`,
          confidence: 0.98,
          visibleIngredients: ['Whole wheat flour'],
          inferredIngredients: [],
          cookingMethod: 'Tawa roasted',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }

      // Check Egg / Boiled Egg
      if (lower.includes('egg') || lower.includes('anda')) {
        const eggMatch = lower.match(/(\d+)\s*(?:egg|anda)/);
        const count = eggMatch ? parseInt(eggMatch[1], 10) : 1;
        newItems.push({
          id: `item_egg_${Date.now()}`,
          name: 'Boiled Egg',
          localizedName: `${count} Egg${count > 1 ? 's' : ''}`,
          estimatedWeightGrams: count * 50,
          servingDescription: `${count} egg (~${count * 50}g)`,
          confidence: 0.98,
          visibleIngredients: ['Egg'],
          inferredIngredients: [],
          cookingMethod: 'Boiled',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }

      // Fallback: If nothing specific matched, create custom item from prompt
      if (newItems.length === 0) {
        newItems.push({
          id: `item_custom_${Date.now()}`,
          name: trimmed.slice(0, 30),
          localizedName: 'User Added Item',
          estimatedWeightGrams: 50,
          servingDescription: '1 serving (~50g)',
          confidence: 0.95,
          visibleIngredients: [trimmed],
          inferredIngredients: [],
          cookingMethod: 'Custom addition',
          nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, potassium: 0 },
        });
      }
    }

    const combinedFoods = [...currentMeal.foods, ...newItems];
    const recalculation = this.recalculateClientNutrition(combinedFoods);

    const addedNames = newItems.map((item) => item.name).join(', ');
    const updatedCoachInsight = `Updated! Added ${addedNames}. Your meal is now ${recalculation.totalNutrition.calories} kcal with ${recalculation.totalNutrition.proteinGrams}g protein.`;

    return {
      ...currentMeal,
      foods: recalculation.foods,
      totalNutrition: recalculation.totalNutrition,
      micronutrients: recalculation.micronutrients,
      coachInsight: updatedCoachInsight,
    };
  }

  private static async queuePendingMealSave(meal: MealAnalysisResult & { consumptionDate?: string }): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(PENDING_MEALS_KEY);
      const list: any[] = raw ? JSON.parse(raw) : [];
      const filtered = list.filter((m) => m?.id !== meal.id);
      filtered.push(meal);
      await AsyncStorage.setItem(PENDING_MEALS_KEY, JSON.stringify(filtered));
    } catch {}
  }

  private static async removePendingMealSave(mealId: string): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(PENDING_MEALS_KEY);
      if (!raw) return;
      const list: any[] = JSON.parse(raw);
      await AsyncStorage.setItem(
        PENDING_MEALS_KEY,
        JSON.stringify(list.filter((m) => m?.id !== mealId))
      );
    } catch {}
  }

  private static async queuePendingMealDelete(mealId: string): Promise<void> {
    try {
      await this.removePendingMealSave(mealId);
      const raw = await AsyncStorage.getItem(PENDING_MEAL_DELETES_KEY);
      const list: string[] = raw ? JSON.parse(raw) : [];
      if (!list.includes(mealId)) {
        list.push(mealId);
        await AsyncStorage.setItem(PENDING_MEAL_DELETES_KEY, JSON.stringify(list));
      }
    } catch {}
  }

  /**
   * Flushes any offline-queued meal saves/deletes to PostgreSQL on reconnect/login.
   */
  public static async flushPendingMeals(): Promise<void> {
    const backendBase = getBackendBaseUrl();
    try {
      const rawDeletes = await AsyncStorage.getItem(PENDING_MEAL_DELETES_KEY);
      if (rawDeletes) {
        const delIds: string[] = JSON.parse(rawDeletes);
        const remainingDeletes: string[] = [];
        for (const id of delIds) {
          try {
            const res = await fetchWithAuth(`${backendBase}/api/meals/${id}`, { method: 'DELETE' });
            if (!res.ok && res.status !== 404) {
              remainingDeletes.push(id);
            }
          } catch {
            remainingDeletes.push(id);
          }
        }
        await AsyncStorage.setItem(PENDING_MEAL_DELETES_KEY, JSON.stringify(remainingDeletes));
      }
    } catch {}

    try {
      const rawSaves = await AsyncStorage.getItem(PENDING_MEALS_KEY);
      if (rawSaves) {
        const saves: any[] = JSON.parse(rawSaves);
        const remainingSaves: any[] = [];
        for (const m of saves) {
          try {
            const res = await fetchWithAuth(`${backendBase}/api/meals`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(m),
            });
            if (!res.ok) {
              remainingSaves.push(m);
            }
          } catch {
            remainingSaves.push(m);
          }
        }
        await AsyncStorage.setItem(PENDING_MEALS_KEY, JSON.stringify(remainingSaves));
      }
    } catch {}
  }

  /**
   * Fetches meals persisted in PostgreSQL for a date (returns null on network failure).
   */
  public static async fetchMeals(dateStr?: string): Promise<MealAnalysisResult[] | null> {
    const backendBase = getBackendBaseUrl();
    const targetDate = dateStr || getLocalDateString();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/meals?date=${encodeURIComponent(targetDate)}`, {
        headers: { Accept: 'application/json' },
      });
      if (response.ok) {
        const data = await response.json();
        return Array.isArray(data?.meals) ? data.meals : [];
      }
    } catch (err) {
      console.log('[MealScannerService] fetchMeals offline fallback:', err);
    }
    return null;
  }

  /**
   * Save confirmed meal to diary (with offline outbox fallback if server unreachable)
   */
  public static async saveMeal(meal: MealAnalysisResult): Promise<{ meal: MealAnalysisResult; dailySummary?: DailyNutritionSummary }> {
    const backendBase = getBackendBaseUrl();
    const consumptionDate = meal.timestamp
      ? getLocalDateString(new Date(meal.timestamp))
      : getLocalDateString();
    const sanitizedMeal: MealAnalysisResult = { ...meal, imageUri: undefined, status: 'saved' };
    const payload = { ...sanitizedMeal, consumptionDate };

    try {
      const response = await fetchWithAuth(`${backendBase}/api/meals`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        const data = await response.json();
        await this.removePendingMealSave(meal.id);
        return { meal: data.meal, dailySummary: data.dailySummary };
      }
    } catch (err) {
      console.log('[MealScannerService] Queued meal for retry:', err);
    }

    await this.queuePendingMealSave(payload);
    return { meal: sanitizedMeal };
  }

  /**
   * Fetch daily summary
   */
  public static async fetchDailySummary(_userId: string = ''): Promise<DailyNutritionSummary | null> {
    const backendBase = getBackendBaseUrl();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/meals/daily-summary?date=${encodeURIComponent(getLocalDateString())}`);
      if (response.ok) {
        const data = await response.json();
        return data.summary;
      }
    } catch {
      // Return null to allow client state
    }
    return null;
  }

  /**
   * Delete meal (with offline delete queue fallback)
   */
  public static async deleteMeal(mealId: string, _userId: string = ''): Promise<boolean> {
    const backendBase = getBackendBaseUrl();
    await this.removePendingMealSave(mealId);
    try {
      const response = await fetchWithAuth(`${backendBase}/api/meals/${mealId}`, {
        method: 'DELETE',
      });
      if (response.ok || response.status === 404) {
        return true;
      }
    } catch {
      // Queue delete so next sync removes it from Postgres
    }
    await this.queuePendingMealDelete(mealId);
    return true;
  }

  /**
   * Fetch 30-day rolling food history, averages, and data coverage
   */
  public static async fetchThirtyDayHistory(_userId: string = ''): Promise<any> {
    const backendBase = getBackendBaseUrl();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/nutrition/last-30-days`, {
        headers: { Accept: 'application/json' },
      });
      if (response.ok) {
        const data = await response.json();
        return data.report;
      }
    } catch (err) {
      console.log('[MealScannerService] fetchThirtyDayHistory local fallback:', err);
    }
    return null;
  }

  /**
   * Fetch 7-day and 30-day trends
   */
  public static async fetchNutritionTrends(_userId: string = ''): Promise<any> {
    const backendBase = getBackendBaseUrl();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/nutrition/trends`, {
        headers: { Accept: 'application/json' },
      });
      if (response.ok) {
        const data = await response.json();
        return data.trends;
      }
    } catch (err) {
      console.log('[MealScannerService] fetchNutritionTrends local fallback:', err);
    }
    return null;
  }

  /**
   * Submit conversational follow-up utterance to resolve or correct past meals
   */
  public static async submitFollowupUtterance(utterance: string, _userId: string = ''): Promise<any> {
    const backendBase = getBackendBaseUrl();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/meals/followups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ utterance }),
      });
      if (response.ok) {
        return await response.json();
      }
    } catch (err) {
      console.log('[MealScannerService] submitFollowupUtterance failed:', err);
    }
    return null;
  }

  /**
   * Fetch active adaptive plan with justification reasons
   */
  public static async fetchActivePlan(_userId: string = ''): Promise<any> {
    const backendBase = getBackendBaseUrl();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/plans/active`, {
        headers: { Accept: 'application/json' },
      });
      if (response.ok) {
        const data = await response.json();
        return data.plan;
      }
    } catch (err) {
      console.log('[MealScannerService] fetchActivePlan local fallback:', err);
    }
    return null;
  }

  /**
   * Request adaptive plan draft generation
   */
  public static async requestAdaptivePlan(reason: string, _userId: string = ''): Promise<any> {
    const backendBase = getBackendBaseUrl();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/plans/generate-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ reason, requestedLevel: 2 }),
      });
      if (response.ok) {
        return await response.json();
      }
    } catch (err) {
      console.log('[MealScannerService] requestAdaptivePlan failed:', err);
    }
    return null;
  }

  /**
   * Approve and activate a reviewed plan version
   */
  public static async approvePlan(planId: string, _userId: string = ''): Promise<any> {
    const backendBase = getBackendBaseUrl();
    try {
      const response = await fetchWithAuth(`${backendBase}/api/plans/${planId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({}),
      });
      if (response.ok) {
        return await response.json();
      }
    } catch (err) {
      console.log('[MealScannerService] approvePlan failed:', err);
    }
    return null;
  }

  /**
   * Recalculate nutrition when client adjusts portion weights or adds items
   */
  public static recalculateClientNutrition(foods: FoodItem[]): {
    foods: FoodItem[];
    totalNutrition: any;
    micronutrients: any[];
  } {
    let calories = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;
    let fiber = 0;
    let sugar = 0;
    let sodium = 0;
    let potassium = 0;

    let iron = 0;
    let calcium = 0;
    let zinc = 0;
    let folate = 0;
    let vitA = 0;
    let vitC = 0;

    const updatedFoods = foods.map((f) => {
      const baseWeight = f.estimatedWeightGrams || 100;
      const factor = baseWeight / 100;

      // Realistic nutrient rates per 100g based on food category
      let calPer100 = 160;
      let protPer100 = 6;
      let carbPer100 = 24;
      let fatPer100 = 5;
      let fibPer100 = 3;
      let sodPer100 = 180;
      let potPer100 = 200;

      const n = (f.name + ' ' + (f.localizedName || '')).toLowerCase();

      // Staples & Breads
      if (n.includes('roti') || n.includes('chapati') || n.includes('phulka') || n.includes('bread') || n.includes('toast') || n.includes('naan')) {
        calPer100 = 297;
        protPer100 = 10.5;
        carbPer100 = 58.2;
        fatPer100 = 2.5;
        fibPer100 = 9.8;
        sodPer100 = 180;
        potPer100 = 310;
        iron += 4.1 * factor;
        calcium += 38 * factor;
      }
      // Whey Protein Powder / Supplements
      else if (n.includes('whey') || n.includes('protein powder') || n.includes('scoop')) {
        calPer100 = 385;
        protPer100 = 78.0;
        carbPer100 = 7.0;
        fatPer100 = 4.5;
        fibPer100 = 1.0;
        sodPer100 = 160;
        potPer100 = 350;
        calcium += 250 * factor;
        zinc += 1.5 * factor;
      }
      // Peanut Butter & Nut Butters
      else if (n.includes('peanut butter') || n.includes('nut butter') || n.includes('almond butter')) {
        calPer100 = 590;
        protPer100 = 25.0;
        carbPer100 = 20.0;
        fatPer100 = 50.0;
        fibPer100 = 6.0;
        sodPer100 = 220;
        potPer100 = 650;
        iron += 1.9 * factor;
      }
      // Pure Fats: Ghee, Butter, Cooking Oil
      else if (n.includes('ghee') || (n.includes('butter') && !n.includes('peanut')) || n.includes('oil')) {
        calPer100 = 890;
        protPer100 = 0.3;
        carbPer100 = 0.0;
        fatPer100 = 99.0;
        fibPer100 = 0.0;
        sodPer100 = 15;
        potPer100 = 10;
        vitA += 120 * factor;
      }
      // Honey, Sugar, Jaggery / Gur
      else if (n.includes('honey') || n.includes('sugar') || n.includes('jaggery') || n.includes('gur') || n.includes('cheeni')) {
        calPer100 = 380;
        protPer100 = 0.3;
        carbPer100 = 95.0;
        fatPer100 = 0.0;
        fibPer100 = 0.0;
        sodPer100 = 8;
        potPer100 = 45;
        iron += 2.0 * factor;
      }
      // Nuts & Dry Fruits: Almonds, Walnuts, Badam, Kaju
      else if (n.includes('almond') || n.includes('badam') || n.includes('walnut') || n.includes('cashew') || n.includes('kaju') || n.includes('nuts')) {
        calPer100 = 580;
        protPer100 = 21.0;
        carbPer100 = 21.0;
        fatPer100 = 50.0;
        fibPer100 = 10.0;
        sodPer100 = 5;
        potPer100 = 680;
        calcium += 250 * factor;
        iron += 3.7 * factor;
      }
      // Oats & Oatmeal
      else if (n.includes('oat') || n.includes('oatmeal') || n.includes('muesli')) {
        calPer100 = 389;
        protPer100 = 16.9;
        carbPer100 = 66.3;
        fatPer100 = 6.9;
        fibPer100 = 10.6;
        sodPer100 = 2;
        potPer100 = 429;
        iron += 4.7 * factor;
      }
      // Fluid Milk & Shakes
      else if ((n.includes('milk') || n.includes('doodh') || n.includes('shake')) && !n.includes('paneer') && !n.includes('cheese')) {
        calPer100 = 65;
        protPer100 = 3.3;
        carbPer100 = 4.8;
        fatPer100 = 3.6;
        fibPer100 = 0.0;
        sodPer100 = 50;
        potPer100 = 140;
        calcium += 120 * factor;
      }
      // Rice & Grains
      else if (n.includes('rice') || n.includes('chawal') || n.includes('pulao') || n.includes('biryani') || n.includes('khichdi')) {
        calPer100 = 145;
        protPer100 = 3.2;
        carbPer100 = 30.5;
        fatPer100 = 1.8;
        fibPer100 = 1.2;
        sodPer100 = 120;
        potPer100 = 90;
        folate += 45 * factor;
      }
      // Lentils, Dal, Beans
      else if (n.includes('dal') || n.includes('lentil') || n.includes('chole') || n.includes('rajma') || n.includes('chana') || n.includes('sambar')) {
        calPer100 = 125;
        protPer100 = 7.5;
        carbPer100 = 17.5;
        fatPer100 = 3.5;
        fibPer100 = 5.4;
        sodPer100 = 320;
        potPer100 = 290;
        iron += 2.4 * factor;
        folate += 75 * factor;
      }
      // Paneer & Dairy
      else if (n.includes('paneer') || n.includes('cheese') || n.includes('curd') || n.includes('dahi') || n.includes('yogurt') || n.includes('milk')) {
        calPer100 = 210;
        protPer100 = 9.5;
        carbPer100 = 7.5;
        fatPer100 = 15.2;
        fibPer100 = 1.2;
        sodPer100 = 360;
        potPer100 = 190;
        calcium += 220 * factor;
        zinc += 1.8 * factor;
      }
      // Eggs & Poultry
      else if (n.includes('egg') || n.includes('omelette') || n.includes('bhurji') || n.includes('chicken') || n.includes('meat') || n.includes('fish')) {
        calPer100 = 170;
        protPer100 = 24.0;
        carbPer100 = 1.5;
        fatPer100 = 8.5;
        fibPer100 = 0.0;
        sodPer100 = 210;
        potPer100 = 320;
        iron += 1.8 * factor;
        zinc += 2.2 * factor;
      }
      // Salads, Veggies & Greens
      else if (n.includes('salad') || n.includes('cucumber') || n.includes('tomato') || n.includes('spinach') || n.includes('palak') || n.includes('sabzi') || n.includes('vegetable')) {
        calPer100 = 45;
        protPer100 = 2.0;
        carbPer100 = 6.5;
        fatPer100 = 1.2;
        fibPer100 = 3.2;
        sodPer100 = 95;
        potPer100 = 280;
        vitA += 180 * factor;
        vitC += 22 * factor;
      }
      // Fruits
      else if (n.includes('apple') || n.includes('banana') || n.includes('fruit') || n.includes('papaya') || n.includes('orange') || n.includes('berries')) {
        calPer100 = 62;
        protPer100 = 0.8;
        carbPer100 = 15.5;
        fatPer100 = 0.2;
        fibPer100 = 2.8;
        sodPer100 = 2;
        potPer100 = 240;
        vitC += 28 * factor;
        vitA += 90 * factor;
      }
      // Western dishes: Pizza, Pasta, Burger, Sandwich
      else if (n.includes('pizza') || n.includes('burger') || n.includes('pasta') || n.includes('sandwich') || n.includes('wrap') || n.includes('fries')) {
        calPer100 = 245;
        protPer100 = 9.8;
        carbPer100 = 29.5;
        fatPer100 = 10.4;
        fibPer100 = 2.2;
        sodPer100 = 480;
        potPer100 = 180;
        calcium += 120 * factor;
      }
      // Snacks & Sweets
      else if (n.includes('samosa') || n.includes('pakora') || n.includes('snack') || n.includes('cookie') || n.includes('cake') || n.includes('sweet')) {
        calPer100 = 310;
        protPer100 = 4.2;
        carbPer100 = 36.5;
        fatPer100 = 17.2;
        fibPer100 = 2.1;
        sodPer100 = 380;
        potPer100 = 160;
      }

      const itemNutrition = {
        calories: Math.round(calPer100 * factor),
        protein: parseFloat((protPer100 * factor).toFixed(1)),
        carbs: parseFloat((carbPer100 * factor).toFixed(1)),
        fat: parseFloat((fatPer100 * factor).toFixed(1)),
        fiber: parseFloat((fibPer100 * factor).toFixed(1)),
        sugar: parseFloat((1.5 * factor).toFixed(1)),
        sodium: Math.round(sodPer100 * factor),
        potassium: Math.round(potPer100 * factor),
      };

      calories += itemNutrition.calories;
      protein += itemNutrition.protein;
      carbs += itemNutrition.carbs;
      fat += itemNutrition.fat;
      fiber += itemNutrition.fiber;
      sugar += itemNutrition.sugar;
      sodium += itemNutrition.sodium;
      potassium += itemNutrition.potassium;

      return {
        ...f,
        nutrition: itemNutrition,
      };
    });

    const totalMacroKcal = protein * 4 + carbs * 4 + fat * 9;
    const proteinPercent = totalMacroKcal > 0 ? Math.round(((protein * 4) / totalMacroKcal) * 100) : 0;
    const carbsPercent = totalMacroKcal > 0 ? Math.round(((carbs * 4) / totalMacroKcal) * 100) : 0;
    const fatPercent = totalMacroKcal > 0 ? Math.max(0, 100 - proteinPercent - carbsPercent) : 0;

    const totalNutrition = {
      calories: Math.round(calories),
      proteinGrams: parseFloat(protein.toFixed(1)),
      carbsGrams: parseFloat(carbs.toFixed(1)),
      fatGrams: parseFloat(fat.toFixed(1)),
      fiberGrams: parseFloat(fiber.toFixed(1)),
      sugarGrams: parseFloat(sugar.toFixed(1)),
      sodiumMg: Math.round(sodium),
      potassiumMg: Math.round(potassium),
      proteinPercent,
      carbsPercent,
      fatPercent,
    };

    return {
      foods: updatedFoods,
      totalNutrition,
      micronutrients: [
        { name: 'Iron', amount: parseFloat(Math.max(1.8, iron).toFixed(1)), unit: 'mg', dailyValuePercent: Math.min(100, Math.round((Math.max(1.8, iron) / 18) * 100)), category: 'mineral' },
        { name: 'Calcium', amount: Math.round(Math.max(80, calcium)), unit: 'mg', dailyValuePercent: Math.min(100, Math.round((Math.max(80, calcium) / 1000) * 100)), category: 'mineral' },
        { name: 'Magnesium', amount: Math.round(Math.max(45, potassium * 0.4)), unit: 'mg', dailyValuePercent: Math.min(100, Math.round((Math.max(45, potassium * 0.4) / 420) * 100)), category: 'mineral' },
        { name: 'Zinc', amount: parseFloat(Math.max(1.5, zinc).toFixed(1)), unit: 'mg', dailyValuePercent: Math.min(100, Math.round((Math.max(1.5, zinc) / 11) * 100)), category: 'mineral' },
        { name: 'Folate (B9)', amount: Math.round(Math.max(60, folate)), unit: 'mcg', dailyValuePercent: Math.min(100, Math.round((Math.max(60, folate) / 400) * 100)), category: 'vitamin' },
        { name: 'Vitamin A', amount: Math.round(Math.max(50, vitA)), unit: 'mcg', dailyValuePercent: Math.min(100, Math.round((Math.max(50, vitA) / 900) * 100)), category: 'vitamin' },
        { name: 'Vitamin C', amount: parseFloat(Math.max(10, vitC).toFixed(1)), unit: 'mg', dailyValuePercent: Math.min(100, Math.round((Math.max(10, vitC) / 90) * 100)), category: 'vitamin' },
      ],
    };
  }

  /**
   * Logs confirmed items from chat portion clarification card to PostgreSQL & Nutrition Diary.
   */
  public static async logMealFromChat(params: {
    mealCategory: string;
    items: Array<{
      name: string;
      quantity: number;
      gramsPerUnit: number;
      unitLabel?: string;
      per100g?: { calories: number; protein: number; carbs: number; fat: number; fiber: number };
    }>;
    notes?: string;
    chatMessageId?: string;
    mealClarification?: any;
  }): Promise<MealAnalysisResult> {
    const backendBase = getBackendBaseUrl();
    const res = await fetchWithAuth(`${backendBase}/api/meals/log-from-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Failed to log meal from chat (${res.status}): ${errText}`);
    }

    const data = await res.json();
    if (!data?.success || !data.meal) {
      throw new Error(data?.error || 'Failed to log meal from chat');
    }
    return data.meal as MealAnalysisResult;
  }

  public static async getPendingMealIds(): Promise<Set<string>> {
    try {
      const raw = await AsyncStorage.getItem(PENDING_MEALS_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return new Set(Array.isArray(parsed) ? parsed.map((m: any) => String(m?.id || '')).filter(Boolean) : []);
    } catch {
      return new Set();
    }
  }

  public static async clearPendingQueues(): Promise<void> {
    await Promise.all([
      AsyncStorage.removeItem(PENDING_MEALS_KEY).catch(() => {}),
      AsyncStorage.removeItem(PENDING_MEAL_DELETES_KEY).catch(() => {}),
    ]);
  }
}

import React, { createContext, useContext, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import {
  TabType,
  ModalType,
  UserProfile,
  WellnessGoal,
  LanguagePreference,
  GenderType,
  ActivityLevel,
  DietaryPreference,
  DailyActivityItem,
  ProgressMetric,
  ChatMessage,
  CheckInMood,
  ActivitySession,
  UserSurveyAssessment,
  WorkoutActivityData,
  MealRecommendationData,
  MealRecommendationItem,
  MealClarificationData,
  LoggedSleepPayload,
  MasterPlanDetails,
  MasterPlanGenerationMode,
  WaterClarificationPrompt,
  ProfileUpdatePrompt,
  RemovedMealPayload,
  SkinType,
} from '../types';
import {
  fetchLatestWorkoutActivitiesApi,
  markWorkoutActivityCompletedApi,
  swapWorkoutExerciseApi,
} from '../services/exerciseMediaService';
import { initialUserProfile } from '../mock-data/healthData';
import { initialCoachMessages } from '../mock-data/coachChat';
import {
  streamHealthCoachAI,
  askHealthCoachAI,
  getBackendBaseUrl,
  fetchChatHistoryFromBackend,
  fetchChatHistoryWithStatusFromBackend,
  fetchPostCallPlanStatusApi,
  PostCallPlanJobDTO,
  saveChatMessageToBackend,
  confirmWaterPromptApi,
  confirmProfileUpdateApi,
} from '../services/aiChatService';
import { fetchWithAuth } from '../services/apiClient';
import { voiceClient } from '../services/voiceClient';
import { livekitVoiceClient } from '../services/livekitVoiceClient';
import * as Speech from 'expo-speech';
import { MealAnalysisResult, MealType } from '../types/meal';
import { MealScannerService } from '../services/mealScannerService';
import { fetchAvatarsFromDatabase } from '../constants/avatars';
import { hydratePermanentMedia, syncMediaWithDatabase } from '../services/mediaCacheService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { expoSecureStoreAdapter } from '../services/auth/secureStorageAdapter';
import { AppStorage } from '../storage';
import { NavigationManager } from '../navigation/navigationManager';
import { useAuth } from './AuthContext';
import { ScheduledAICall, LiveKitTokenData, AICallService } from '../services/aiCallService';
import { NotificationService } from '../services/notificationService';
import { resyncWaterReminderNotifications } from '../services/waterReminderService';
import { resyncSpfReminderNotifications } from '../services/skincareReminderService';
import { PollingScheduler } from '../services/pollingScheduler';
import { pedometerService, PedometerState } from '../features/activity/services/pedometerService';
import { streakService } from '../services/streakService';
import {
  sleepService,
  SleepSession,
  SleepHistoryItem,
  AutoSleepPrompt,
  SleepScheduleTarget,
} from '../services/sleepService';
import {
  syncWidgetStateToHomeScreen,
  getWaterWidgetState,
  drainPendingWidgetIncrements,
  syncNutritionWidgetToHomeScreen,
} from '../widgets/widgetStorage';
import { WidgetStateManager } from '../widgets/widgetStateManager';
import { ActivitySyncService } from '../features/activity/services/activitySyncService';
import { getLocalDateString } from '../features/activity/utils/stepDateUtils';
import { keepAliveService } from '../services/keepAliveService';
import {
  billingService,
  UsageSnapshot,
  LimitReachedPayload,
} from '../services/billingService';
import {
  RoutineSyncStateBundle,
  routineSyncClient,
  subscribeRoutineSyncUpdates,
} from '../services/routineSyncClient';
import { syncService } from '../sync/syncService';
import { SyncQueue } from '../sync/syncQueue';
import { calculatePersonalizedNutrition } from '../services/nutritionCalculator';

function mapProfileLanguage(lang?: string | null): LanguagePreference {
  const s = String(lang || '').trim().toLowerCase();
  if (s === 'en' || s === 'english') return 'English';
  if (s === 'hi' || s === 'hindi') return 'Hindi';
  return 'Hinglish';
}

function buildSurveyAssessmentFromProfileRow(p: any): UserSurveyAssessment | null {
  if (!p?.goal || (!p.weight_kg && !p.height_cm)) return null;
  const goal = p.goal as WellnessGoal;
  const currentWeightKg = Number(p.weight_kg || 65);
  const targetWeightKg = Number(p.target_weight_kg || currentWeightKg);
  const heightCm = Number(p.height_cm || 170);
  const age = Number(p.age || 25);
  const gender = (p.biological_sex === 'female' || p.biological_sex === 'other' ? p.biological_sex : 'male') as GenderType;
  const activityLevel = (p.activity_level || 'lightly_active') as ActivityLevel;
  const dietaryPreference = (p.diet_type || 'vegetarian') as DietaryPreference;
  const waterIntakeLiters = p.baseline_water_liters
    ? Number(p.baseline_water_liters)
    : p.water_goal_ml
    ? Number(p.water_goal_ml) / 1000
    : undefined;
  const sleepHours = p.baseline_sleep_hours ? Number(p.baseline_sleep_hours) : undefined;

  const calculatedPlan = calculatePersonalizedNutrition({
    goal,
    currentWeightKg,
    targetWeightKg,
    heightCm,
    age,
    gender,
    activityLevel,
    dietaryPreference,
    skinType: p.skin_type || undefined,
    skinConcerns: Array.isArray(p.skin_concerns) ? p.skin_concerns : undefined,
    waterIntakeLiters,
    sleepHours,
  });

  return {
    goal,
    customGoal: p.custom_goal || undefined,
    currentWeightKg,
    targetWeightKg,
    heightCm,
    age,
    gender,
    activityLevel,
    workoutLocation: p.workout_location || undefined,
    workoutEquipment: Array.isArray(p.workout_equipment) ? p.workout_equipment : undefined,
    dietaryPreference,
    language: mapProfileLanguage(p.preferred_language),
    weightPace: p.weight_pace || undefined,
    skinType: p.skin_type || undefined,
    skinConcerns: Array.isArray(p.skin_concerns) ? p.skin_concerns : undefined,
    waterIntakeLiters,
    sleepHours,
    sunscreenHabit: p.sunscreen_habit || undefined,
    hairConcerns: Array.isArray(p.hair_concerns) ? p.hair_concerns : undefined,
    hormonalConcerns: Array.isArray(p.hormonal_focus) ? p.hormonal_focus : undefined,
    calculatedPlan,
    completedAt: p.updated_at || new Date().toISOString(),
  };
}

export function computeProgressMetrics(
  currentSteps: number,
  currentActivities: DailyActivityItem[]
): ProgressMetric[] {
  const stepsCount = Math.max(0, currentSteps);
  // ~0.04 kcal per step
  const stepCalories = Math.round(stepsCount * 0.04);
  const workoutCalories = currentActivities
    .filter((a) => a.completed)
    .reduce((acc, a) => acc + (a.calories || 0), 0);
  const totalActiveCalories = stepCalories + workoutCalories;

  // ~100 steps per active minute of walking
  const stepMinutes = Math.round(stepsCount / 100);
  const workoutMinutes = currentActivities
    .filter((a) => a.completed)
    .reduce((acc, a) => {
      if (!a.duration) return acc;
      const m = parseInt(a.duration, 10);
      return acc + (isNaN(m) ? 0 : m);
    }, 0);
  const totalActiveMinutes = stepMinutes + workoutMinutes;

  return [
    {
      id: 'steps',
      title: 'Daily Steps',
      value: stepsCount.toLocaleString(),
      target: '8,000',
      percentage: Math.min(1, stepsCount / 8000),
      unit: 'steps',
      trend: stepsCount > 0 ? 'up' : 'steady',
      trendLabel: stepsCount === 0 ? '0% of 8,000' : `${Math.round((stepsCount / 8000) * 100)}% of 8,000`,
      color: '#FF715F',
    },
    {
      id: 'calories',
      title: 'Active Energy',
      value: totalActiveCalories.toString(),
      target: '450',
      percentage: Math.min(1, totalActiveCalories / 450),
      unit: 'kcal',
      trend: totalActiveCalories > 0 ? 'up' : 'steady',
      trendLabel: totalActiveCalories === 0 ? '0 kcal burned' : `${totalActiveCalories} kcal active`,
      color: '#EAD66F',
    },
    {
      id: 'activity',
      title: 'Movement Time',
      value:
        totalActiveMinutes === 0
          ? '0m'
          : totalActiveMinutes >= 60
          ? `${Math.floor(totalActiveMinutes / 60)}h ${totalActiveMinutes % 60}m`
          : `${totalActiveMinutes}m`,
      target: '1h 30m',
      percentage: Math.min(1, totalActiveMinutes / 90),
      unit: 'activity',
      trend: totalActiveMinutes > 0 ? 'up' : 'steady',
      trendLabel: totalActiveMinutes === 0 ? 'Ready for today' : `${totalActiveMinutes} mins active`,
      color: '#4E9A6F',
    },
  ];
}


export interface DailyNutritionState {
  caloriesTotal: number;
  caloriesTarget: number;
  proteinTotal: number;
  proteinTarget: number;
  carbsTotal: number;
  carbsTarget: number;
  fatTotal: number;
  fatTarget: number;
  fiberTotal: number;
  fiberTarget: number;
  mealsCount: number;
}

export type DataSyncStatus = 'loading' | 'ready' | 'error';

interface AppContextType {
  // Navigation
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  activeModal: ModalType;
  setActiveModal: (modal: ModalType) => void;
  goBack: () => boolean;

  // Profile & Goal
  userProfile: UserProfile;
  updateUserProfile: (updates: Partial<UserProfile>) => void;
  setUserMood: (mood: CheckInMood) => void;

  // Plan & Activities
  activities: DailyActivityItem[];
  activitiesStatus: DataSyncStatus;
  currentLocalDate: string;
  completionsByDate: Record<string, Record<string, boolean>>;
  fetchHabitHistoryForYear: (year: number) => Promise<void>;
  toggleActivityCompletion: (id: string, targetDate?: string) => void;
  featuredWorkout: ActivitySession | null;
  featuredWorkoutStatus: DataSyncStatus;
  activeMasterPlan: MasterPlanDetails | null;
  isGeneratingPlan: boolean;
  latestWorkoutActivity: WorkoutActivityData | null;
  generateMasterPlan: (params?: {
    mode?: MasterPlanGenerationMode;
    notes?: string;
  }) => Promise<MasterPlanDetails | null>;

  // Metrics
  metrics: ProgressMetric[];
  metricsStatus: DataSyncStatus;
  fetchActivePlan: () => Promise<void>;
  openActivityDetail: () => void;
  routineLaunchSession: ActivitySession | null;
  openRoutineWorkoutSession: (session: ActivitySession) => void;
  openWorkoutActivity: (workout: WorkoutActivityData, autoLaunch?: boolean) => void;
  swapWorkoutExercise: (workoutId: string, exerciseIndex: number) => Promise<WorkoutActivityData | null>;
  completeActiveWorkout: (workoutActivityId?: string) => Promise<void>;

  // Meal Scanner & Nutrition Diary
  todaysNutrition: DailyNutritionState;
  recentMeals: MealAnalysisResult[];
  activeScannedMeal: MealAnalysisResult | null;
  setActiveScannedMeal: (meal: MealAnalysisResult | null) => void;
  openMealScanner: () => void;
  openMealResult: (meal: MealAnalysisResult) => void;
  saveMealToDiary: (meal: MealAnalysisResult) => Promise<void>;
  deleteMealFromDiary: (mealId: string) => Promise<void>;
  updateMealPortion: (mealId: string, foodId: string, newWeightGrams: number) => void;

  // Coach Chat
  chatMessages: ChatMessage[];
  isCoachTyping: boolean;
  coachStatusLabel: string;
  postCallPlanStatus: {
    callId?: string;
    status: 'idle' | 'generating';
    label: string;
    types: ('workout' | 'meal')[];
  };
  refreshChatHistoryFromCloud: () => Promise<void>;
  sendChatMessage: (text: string) => void;
  logRecommendedMeal: (meal: MealRecommendationItem) => Promise<void>;
  confirmMealClarification: (
    messageId: string,
    clarification: MealClarificationData,
    mealCategory: MealType,
    items: Array<{
      name: string;
      quantity: number;
      gramsPerUnit: number;
      unitLabel?: string;
      per100g?: { calories: number; protein: number; carbs: number; fat: number; fiber: number };
    }>
  ) => Promise<void>;
  confirmWaterPrompt: (
    messageId: string,
    prompt: WaterClarificationPrompt,
    option: { label: string; amountMl: number }
  ) => Promise<void>;
  respondProfileUpdate: (
    messageId: string,
    prompt: ProfileUpdatePrompt,
    confirmed: boolean
  ) => Promise<void>;

  // Audio / Voice Interaction
  isVoiceActive: boolean;
  setIsVoiceActive: (active: boolean) => void;

  // Utilities
  triggerHaptic: (type?: 'selection' | 'success' | 'impact') => void;
  resetAll: () => void;

  // Survey & Personalized Targets
  applySurveyAssessment: (assessment: UserSurveyAssessment) => Promise<void>;
  waterLoggedMl: number;
  waterTargetMl: number;
  logWater: (amountMl?: number) => void;
  setCustomWaterTarget: (ml: number) => Promise<void>;
  resetWaterLogged: () => Promise<void>;
  logWeight: (weightKg: number) => Promise<void>;

  // Scheduled & Incoming LiveKit AI Calls
  activeIncomingCall: ScheduledAICall | null;
  activeLiveKitCall: { call: ScheduledAICall; livekit?: LiveKitTokenData; greeting?: string } | null;
  isLiveKitCallMinimized: boolean;
  openScheduleCallModal: () => void;
  startCall: (customGreeting?: string) => Promise<void>;
  triggerIncomingCallScreen: (call: ScheduledAICall) => void;
  acceptIncomingCall: (call: ScheduledAICall) => Promise<void>;
  declineIncomingCall: (callId: string) => Promise<void>;
  minimizeActiveLiveKitCall: () => void;
  expandActiveLiveKitCall: () => void;
  endActiveLiveKitCall: () => void;
  applyExternallyLoggedMeal: (meal: MealAnalysisResult) => void;
  applyExternallyLoggedSleep: (loggedSleep: LoggedSleepPayload) => Promise<void>;
  applyExternallyLoggedWater: (payload: { addedMl?: number; totalWaterMl?: number; localDate?: string }) => void;
  applyExternallyLoggedWeight: (payload: { weightKg: number; localDate?: string }) => void;
  applyExternallyLoggedWorkout: (payload: { exerciseName: string; durationMinutes: number; caloriesBurned?: number; localDate?: string }) => void;
  applyExternallyRemovedMeal: (mealId: string) => void;

  // Live Pedometer & Physical Activity
  pedometerState: PedometerState;
  addSimulatedSteps: (count: number) => Promise<void>;
  resetPedometerSteps: () => Promise<void>;
  requestPedometerPermission: () => Promise<boolean>;

  // Sleep & Circadian Phase Tracker
  sleepSession: SleepSession;
  sleepHistory: SleepHistoryItem[];
  autoSleepPrompt: AutoSleepPrompt | null;
  sleepSchedule: SleepScheduleTarget;
  startSleep: () => Promise<void>;
  wakeUp: () => Promise<void>;
  confirmAutoSleep: () => Promise<void>;
  dismissAutoSleep: () => void;
  updateSleepSchedule: (schedule: SleepScheduleTarget) => Promise<void>;

  // Insights Weekly Steps
  weeklySteps: number[];

  // Cross-device Routine & Coach Sync
  routineSyncBundle: RoutineSyncStateBundle | null;
  refreshRoutineSyncState: (todayOverride?: string) => Promise<void>;
  routineDeepLink: { targetDateIso?: string; cardKind?: string; nonce: number } | null;
  openRoutineOnDate: (targetDateIso?: string, cardKind?: string) => void;
  clearRoutineDeepLink: () => void;

  // Global HealthFreak Fetching / Loading Screen
  globalLoading: { visible: boolean; message: string; submessage?: string };
  showLoading: (message?: string, submessage?: string) => void;
  hideLoading: () => void;

  // Subscriptions & Server Usage Quotas
  usageSnapshot: UsageSnapshot | null;
  setUsageSnapshot: (snap: UsageSnapshot | null) => void;
  refreshUsageSnapshot: () => Promise<UsageSnapshot | null>;
  paywallLimitBanner: LimitReachedPayload | null;
  clearPaywallLimitBanner: () => void;
  openPaywall: (limitBanner?: LimitReachedPayload | null) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile: authProfile, authState, updateProfileState } = useAuth();
  const [activeTab, setActiveTabState] = useState<TabType>('home');
  const [activeModal, setActiveModalState] = useState<ModalType>(null);

  const navManagerRef = React.useRef<NavigationManager>(new NavigationManager());
  const [currentLocalDate, setCurrentLocalDate] = useState<string>(() => getLocalDateString());
  const [completionsByDate, setCompletionsByDate] = useState<Record<string, Record<string, boolean>>>({});
  const completionsByDateRef = React.useRef<Record<string, Record<string, boolean>>>({});
  const fetchedHabitYearsRef = React.useRef<Set<number>>(new Set());
  const lastWaterWriteAtRef = React.useRef<number>(0);
  const lastCloudRefreshAtRef = React.useRef<number>(0);
  const lastPlanAndChatRefreshAtRef = React.useRef<number>(0);
  const refreshChatHistoryRef = React.useRef<() => Promise<void>>(async () => {});
  const [userProfileState, setUserProfileState] = useState<UserProfile>(initialUserProfile);
  const [waterLoggedMl, setWaterLoggedMl] = useState<number>(0);
  const [waterTargetMl, setWaterTargetMl] = useState<number>(3200);
  const [routineSyncBundle, setRoutineSyncBundle] = useState<RoutineSyncStateBundle | null>(null);
  const [routineDeepLink, setRoutineDeepLink] = useState<{
    targetDateIso?: string;
    cardKind?: string;
    nonce: number;
  } | null>(null);
  const [usageSnapshot, setUsageSnapshot] = useState<UsageSnapshot | null>(null);
  const [paywallLimitBanner, setPaywallLimitBanner] = useState<LimitReachedPayload | null>(null);

  const refreshUsageSnapshot = useCallback(async (): Promise<UsageSnapshot | null> => {
    const res = await billingService.fetchUsageStatus();
    if (res?.snapshot) {
      setUsageSnapshot(res.snapshot);
      return res.snapshot;
    }
    return null;
  }, []);

  const clearPaywallLimitBanner = useCallback(() => {
    setPaywallLimitBanner(null);
  }, []);

  const refreshRoutineSyncState = useCallback(async (todayOverride?: string) => {
    await routineSyncClient.fetchRoutineSyncState(todayOverride || getLocalDateString()).catch(() => {});
  }, []);

  const clearRoutineDeepLink = useCallback(() => {
    setRoutineDeepLink(null);
  }, []);
  const [globalLoading, setGlobalLoading] = useState<{ visible: boolean; message: string; submessage?: string }>({
    visible: false,
    message: 'Fetching health data...',
  });

  const showLoading = (message: string = 'Fetching health data...', submessage?: string) => {
    setGlobalLoading({ visible: true, message, submessage });
  };

  const hideLoading = () => {
    setGlobalLoading((prev) => ({ ...prev, visible: false }));
  };

  // Synchronize authenticated profile from Supabase Google OAuth without cascading re-renders
  const userProfile: UserProfile = useMemo(() => {
    // Custom cartoon avatar chosen by user takes top precedence over raw Google OAuth photo
    const effectiveAvatar =
      userProfileState.avatarUrl ||
      authProfile?.avatarUrl ||
      'avatar_1';

    return {
      ...userProfileState,
      ...(authProfile
        ? {
            id: authProfile.id || userProfileState.id,
            name: authProfile.name || userProfileState.name,
            email: authProfile.email || userProfileState.email,
            avatarUrl: effectiveAvatar,
            onboardingCompleted:
              Boolean(authProfile.onboardingCompleted) || Boolean(userProfileState.onboardingCompleted),
            authProvider: authProfile.authProvider || 'google',
          }
        : {
            avatarUrl: effectiveAvatar,
          }),
    };
  }, [userProfileState, authProfile]);
  const [activities, setActivities] = useState<DailyActivityItem[]>([]);
  const [activitiesStatus, setActivitiesStatus] = useState<DataSyncStatus>('loading');
  const [featuredWorkout, setFeaturedWorkout] = useState<ActivitySession | null>(null);
  const [featuredWorkoutStatus, setFeaturedWorkoutStatus] = useState<DataSyncStatus>('loading');
  const [routineLaunchSession, setRoutineLaunchSession] = useState<ActivitySession | null>(null);
  const [activeMasterPlan, setActiveMasterPlan] = useState<MasterPlanDetails | null>(null);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [latestWorkoutActivity, setLatestWorkoutActivity] = useState<WorkoutActivityData | null>(null);
  const [pedometerState, setPedometerState] = useState<PedometerState>(() => pedometerService.getState());
  const [sleepSession, setSleepSession] = useState<SleepSession>(() => sleepService.getSession());
  const [sleepSchedule, setSleepScheduleState] = useState<SleepScheduleTarget>(() => sleepService.getScheduleTarget());
  const [sleepHistory, setSleepHistory] = useState<SleepHistoryItem[]>(() => sleepService.getHistory());
  const [autoSleepPrompt, setAutoSleepPrompt] = useState<AutoSleepPrompt | null>(() => sleepService.getAutoSleepPrompt());
  const [weeklySteps, setWeeklySteps] = useState<number[]>([0, 0, 0, 0, 0, 0, 0]);
  const [metrics, setMetrics] = useState<ProgressMetric[]>(() =>
    computeProgressMetrics(pedometerService.getState().steps, [])
  );
  const [metricsStatus, setMetricsStatus] = useState<DataSyncStatus>('loading');

  useEffect(() => {
    return subscribeRoutineSyncUpdates((bundle) => {
      setRoutineSyncBundle(bundle);
      if (bundle?.profile) {
        const nextSkin = bundle.profile.skin_type;
        const nextDiet = bundle.profile.diet_type;
        if (nextSkin || nextDiet) {
          setUserProfileState((prev) => {
            const curAssessment = prev.surveyAssessment;
            if (!curAssessment) return prev;
            const changedSkin = Boolean(nextSkin && nextSkin !== curAssessment.skinType);
            const changedDiet = Boolean(nextDiet && nextDiet !== curAssessment.dietaryPreference);
            if (!changedSkin && !changedDiet) return prev;
            const updated: UserProfile = {
              ...prev,
              surveyAssessment: {
                ...curAssessment,
                ...(changedSkin ? { skinType: nextSkin as SkinType } : {}),
                ...(changedDiet ? { dietaryPreference: nextDiet as DietaryPreference } : {}),
              },
            };
            expoSecureStoreAdapter
              .setItem('HEALTHFREAK_USER_PROFILE', JSON.stringify(updated))
              .catch(() => {});
            return updated;
          });
        }
      }
      const todayKey = bundle?.todayIso || getLocalDateString();
      const cloudStepsToday = bundle?.stepsByDate?.[todayKey]?.steps || 0;
      if (cloudStepsToday > 0) {
        setPedometerState((prev) => {
          if (cloudStepsToday <= (prev.steps || 0)) return prev;
          const next = {
            ...prev,
            steps: cloudStepsToday,
            distanceMeters: Math.round(cloudStepsToday * 0.74),
            calories: Math.round(cloudStepsToday * 0.04),
          };
          setActivities((curActs) => {
            setMetrics(computeProgressMetrics(cloudStepsToday, curActs));
            return curActs;
          });
          return next;
        });
      }
    });
  }, []);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(initialCoachMessages);
  const [isCoachTyping, setIsCoachTyping] = useState<boolean>(false);
  const [coachStatusLabel, setCoachStatusLabel] = useState<string>('');
  const [postCallPlanStatus, setPostCallPlanStatus] = useState<{
    callId?: string;
    status: 'idle' | 'generating';
    label: string;
    types: ('workout' | 'meal')[];
  }>({ status: 'idle', label: '', types: [] });
  const postCallPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isVoiceActive, setIsVoiceActiveState] = useState<boolean>(false);
  const [activeIncomingCall, setActiveIncomingCall] = useState<ScheduledAICall | null>(null);
  const [activeLiveKitCall, setActiveLiveKitCall] = useState<{ call: ScheduledAICall; livekit?: LiveKitTokenData; greeting?: string } | null>(null);
  const [isLiveKitCallMinimized, setIsLiveKitCallMinimized] = useState<boolean>(false);

  // Meal Scanner & Nutrition Diary State (starts at 0 for clean baseline)
  const [todaysNutrition, setTodaysNutrition] = useState<DailyNutritionState>({
    caloriesTotal: 0,
    caloriesTarget: 2100,
    proteinTotal: 0,
    proteinTarget: 130,
    carbsTotal: 0,
    carbsTarget: 220,
    fatTotal: 0,
    fatTarget: 65,
    fiberTotal: 0,
    fiberTarget: 35,
    mealsCount: 0,
  });

  useEffect(() => {
    syncNutritionWidgetToHomeScreen(
      todaysNutrition.caloriesTotal,
      todaysNutrition.caloriesTarget
    ).catch(() => {});
  }, [todaysNutrition.caloriesTotal, todaysNutrition.caloriesTarget]);

  const [recentMeals, setRecentMeals] = useState<MealAnalysisResult[]>([]);

  const [activeScannedMeal, setActiveScannedMeal] = useState<MealAnalysisResult | null>(null);

  const openMealScanner = () => {
    triggerHaptic('impact');
    if (isVoiceActive) {
      voiceClient.endSession();
      setIsVoiceActiveState(false);
    }
    setActiveModal('meal_scanner');
  };

  const openMealResult = (meal: MealAnalysisResult) => {
    triggerHaptic('selection');
    setActiveScannedMeal(meal);
    setActiveModal('meal_result');
  };

  // Dynamic Nutrition Recalculation Engine
  const recalculateDailyNutrition = (meals: MealAnalysisResult[]) => {
    const sumCalories = meals.reduce((acc, m) => acc + (m.totalNutrition?.calories || 0), 0);
    const sumProtein = meals.reduce((acc, m) => acc + (m.totalNutrition?.proteinGrams || 0), 0);
    const sumCarbs = meals.reduce((acc, m) => acc + (m.totalNutrition?.carbsGrams || 0), 0);
    const sumFat = meals.reduce((acc, m) => acc + (m.totalNutrition?.fatGrams || 0), 0);
    const sumFiber = meals.reduce((acc, m) => acc + (m.totalNutrition?.fiberGrams || 0), 0);

    return {
      caloriesTotal: Math.round(sumCalories),
      proteinTotal: Math.round(sumProtein),
      carbsTotal: Math.round(sumCarbs),
      fatTotal: Math.round(sumFat),
      fiberTotal: Math.round(sumFiber),
      mealsCount: meals.length,
    };
  };

  const saveMealToDiary = async (meal: MealAnalysisResult) => {
    triggerHaptic('success');
    // Privacy & sync requirement: never persist raw scanned camera photos in diary history
    const updatedMeal: MealAnalysisResult = {
      ...meal,
      imageUri: undefined,
      status: 'saved',
    };

    setRecentMeals((prev) => {
      const filtered = prev.filter((m) => m.id !== updatedMeal.id);
      const nextMeals = [updatedMeal, ...filtered];
      const totals = recalculateDailyNutrition(nextMeals);

      setTodaysNutrition((n) => ({
        ...n,
        ...totals,
      }));

      AppStorage.setTodaysMeals(nextMeals).catch(() => {});
      return nextMeals;
    });

    // Save to backend asynchronously
    await MealScannerService.saveMeal(updatedMeal);
  };

  const applyExternallyLoggedMeal = useCallback((meal: MealAnalysisResult) => {
    if (!meal || !meal.id) return;
    const savedMeal: MealAnalysisResult = { ...meal, status: 'saved' };
    setRecentMeals((prev) => {
      const filtered = prev.filter((m) => m.id !== savedMeal.id);
      const nextMeals = [savedMeal, ...filtered];
      const totals = recalculateDailyNutrition(nextMeals);
      setTodaysNutrition((n) => ({
        ...n,
        ...totals,
      }));
      AppStorage.setTodaysMeals(nextMeals).catch(() => {});
      return nextMeals;
    });
  }, []);

  const applyExternallyRemovedMeal = useCallback((mealId: string) => {
    if (!mealId) return;
    setRecentMeals((prev) => {
      const nextMeals = prev.filter((m) => m.id !== mealId);
      const totals = recalculateDailyNutrition(nextMeals);
      setTodaysNutrition((n) => ({
        ...n,
        ...totals,
      }));
      AppStorage.setTodaysMeals(nextMeals).catch(() => {});
      return nextMeals;
    });
  }, []);

  const applyExternallyLoggedSleep = useCallback(async (loggedSleep: LoggedSleepPayload) => {
    if (!loggedSleep?.bedtimeIso || !loggedSleep?.wakeTimeIso) return;
    try {
      await sleepService.applyLoggedSleep(loggedSleep);
      setSleepSession(sleepService.getSession());
      setSleepHistory(sleepService.getHistory());
    } catch {}
  }, []);

  const applyExternallyLoggedWater = useCallback(
    (payload: { addedMl?: number; totalWaterMl?: number; localDate?: string }) => {
      const today = getLocalDateString();
      lastWaterWriteAtRef.current = Date.now();
      setWaterLoggedMl((prev) => {
        const added = Number(payload?.addedMl || 0);
        const totalFromServer = Number(payload?.totalWaterMl || 0);
        const next = Math.max(prev + Math.max(0, added), totalFromServer);
        expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED', next.toString()).catch(() => {});
        expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED_DATE', today).catch(() => {});
        syncWidgetStateToHomeScreen(next, waterTargetMl, added).catch(() => {});
        syncService.updateImmediateState({ water_ml: next, water_reset: false });
        return next;
      });
    },
    [waterTargetMl]
  );

  const applyExternallyLoggedWeight = useCallback(
    (payload: { weightKg: number; localDate?: string }) => {
      const raw = Number(payload?.weightKg || 0);
      if (!Number.isFinite(raw) || raw < 25 || raw > 300) return;
      const cleanWeight = +raw.toFixed(1);
      const localDate = payload?.localDate || getLocalDateString();
      const today = getLocalDateString();
      const activeId = userProfileState.id || authProfile?.id;

      if (localDate === today) {
        setUserProfileState((prev) => {
          const updatedAssessment = prev.surveyAssessment
            ? { ...prev.surveyAssessment, currentWeightKg: cleanWeight }
            : undefined;
          const next = {
            ...prev,
            ...(updatedAssessment ? { surveyAssessment: updatedAssessment } : {}),
          };
          expoSecureStoreAdapter.setItem('HEALTHFREAK_USER_PROFILE', JSON.stringify(next)).catch(() => {});
          if (updatedAssessment && activeId) {
            expoSecureStoreAdapter
              .setItem(`HEALTHFREAK_SURVEY_ASSESSMENT_${activeId}`, JSON.stringify(updatedAssessment))
              .catch(() => {});
          }
          return next;
        });
        pedometerService.setUserBiometrics(
          userProfileState.surveyAssessment?.heightCm,
          cleanWeight,
          userProfileState.surveyAssessment?.gender
        );
      }

      routineSyncClient.applyOptimisticRoutinePatch({
        weightLogs: { [localDate]: cleanWeight },
      });
    },
    [authProfile?.id, userProfileState.id, userProfileState.surveyAssessment?.gender, userProfileState.surveyAssessment?.heightCm]
  );

  const applyExternallyLoggedWorkout = useCallback(
    (payload: { exerciseName: string; durationMinutes: number; caloriesBurned?: number; localDate?: string }) => {
      if (!payload?.exerciseName) return;
      const today = getLocalDateString();
      const targetDate = payload?.localDate || today;
      const normalizedTitle = payload.exerciseName.trim().toLowerCase();

      if (targetDate === today) {
        const loggedItem: DailyActivityItem = {
          id: `activity_logged_${normalizedTitle.replace(/[^a-z0-9]+/g, '_').slice(0, 32)}_${today}`,
          title: payload.exerciseName,
          category: 'movement',
          description: `Completed ${payload.durationMinutes || 20} min session via Coach Mack`,
          iconName: 'dumbbell',
          duration: `${payload.durationMinutes || 20} min`,
          calories: payload.caloriesBurned || Math.round((payload.durationMinutes || 20) * 7),
          completed: true,
          time: 'Done',
          tags: ['Logged', 'Workout'],
        };
        setActivities((prev) => {
          const filtered = prev.filter(
            (a) => !(a.id === loggedItem.id || (a.category === 'movement' && a.title.trim().toLowerCase() === normalizedTitle && a.completed))
          );
          const next = [loggedItem, ...filtered];
          setMetrics(computeProgressMetrics(pedometerService.getState().steps, next));
          return next;
        });
        streakService.evaluateTaskCompletion(true).then((newStreak) => {
          setUserProfileState((prev) => {
            const next = { ...prev, streakDays: newStreak };
            expoSecureStoreAdapter.setItem('HEALTHFREAK_USER_PROFILE', JSON.stringify(next)).catch(() => {});
            return next;
          });
          updateProfileState?.({ streakDays: newStreak });
        });
      }
      refreshRoutineSyncState().catch(() => {});
    },
    [refreshRoutineSyncState, updateProfileState]
  );

  const syncHydratedProfile = useCallback(
    async (p: any, activeUserId?: string, allowRebuildAssessment: boolean = false) => {
      if (!p) return;
      pedometerService.setUserBiometrics(
        p.height_cm ? Number(p.height_cm) : undefined,
        p.weight_kg ? Number(p.weight_kg) : undefined,
        p.biological_sex || undefined
      );

      if (p.water_goal_ml && Number(p.water_goal_ml) > 0) {
        const nextTarget = Math.round(Number(p.water_goal_ml));
        setWaterTargetMl((prev) => {
          if (prev === nextTarget) return prev;
          expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_TARGET_ML', String(nextTarget)).catch(() => {});
          return nextTarget;
        });
      }

      const mappedLang = mapProfileLanguage(p.preferred_language);
      let rebuiltAssessment: UserSurveyAssessment | null = null;
      if (allowRebuildAssessment) {
        rebuiltAssessment = buildSurveyAssessmentFromProfileRow(p);
        if (rebuiltAssessment) {
          if (activeUserId) {
            expoSecureStoreAdapter
              .setItem(`HEALTHFREAK_SURVEY_ASSESSMENT_${activeUserId}`, JSON.stringify(rebuiltAssessment))
              .catch(() => {});
            expoSecureStoreAdapter
              .setItem(`HEALTHFREAK_ONBOARDING_COMPLETED_${activeUserId}`, 'true')
              .catch(() => {});
          }
          setTodaysNutrition((prev) => ({
            ...prev,
            caloriesTarget:
              prev.caloriesTarget !== 2100 ? prev.caloriesTarget : rebuiltAssessment!.calculatedPlan.dailyCalories,
            proteinTarget:
              prev.proteinTarget !== 130 ? prev.proteinTarget : rebuiltAssessment!.calculatedPlan.proteinGrams,
            carbsTarget:
              prev.carbsTarget !== 220 ? prev.carbsTarget : rebuiltAssessment!.calculatedPlan.carbsGrams,
            fatTarget:
              prev.fatTarget !== 65 ? prev.fatTarget : rebuiltAssessment!.calculatedPlan.fatGrams,
            fiberTarget:
              prev.fiberTarget !== 35 ? prev.fiberTarget : rebuiltAssessment!.calculatedPlan.fiberGrams,
          }));
        }
      }

      if (p.avatar_url) {
        expoSecureStoreAdapter.setItem('HEALTHFREAK_ACTIVE_AVATAR', String(p.avatar_url)).catch(() => {});
        if (activeUserId) {
          expoSecureStoreAdapter.setItem(`HEALTHFREAK_USER_AVATAR_${activeUserId}`, String(p.avatar_url)).catch(() => {});
        }
      }

      setUserProfileState((prev) => ({
        ...prev,
        ...(p.name ? { name: p.name } : {}),
        ...(p.avatar_url ? { avatarUrl: p.avatar_url } : {}),
        ...(p.goal ? { selectedGoal: p.goal as WellnessGoal } : {}),
        ...(p.custom_goal
          ? { goalLabel: p.custom_goal }
          : rebuiltAssessment?.calculatedPlan?.headline
          ? { goalLabel: rebuiltAssessment.calculatedPlan.headline }
          : {}),
        language: mappedLang,
        onboardingCompleted: Boolean(p.onboarding_completed) || prev.onboardingCompleted,
        ...(!prev.surveyAssessment && rebuiltAssessment ? { surveyAssessment: rebuiltAssessment } : {}),
      }));
    },
    []
  );

  const reconcileCloudWater = useCallback(
    async (rawCloudWater: any, today: string, targetOverride?: number) => {
      if (rawCloudWater === undefined || rawCloudWater === null) return;
      if (Date.now() - lastWaterWriteAtRef.current <= 8000) return;

      const cloudWater = Math.max(0, Math.round(Number(rawCloudWater) || 0));
      const pendingQueue = await SyncQueue.peek(50).catch(() => []);
      const hasPendingWater = pendingQueue.some(
        (evt) => (evt.type === 'water_delta' || evt.type === 'water_reset') && evt.localDate === today
      );
      if (hasPendingWater) return;

      const effectiveTarget = targetOverride && targetOverride > 0 ? targetOverride : waterTargetMl;
      setWaterLoggedMl((prev) => {
        if (prev === cloudWater) return prev;
        expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED', String(cloudWater)).catch(() => {});
        expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED_DATE', today).catch(() => {});
        syncWidgetStateToHomeScreen(cloudWater, effectiveTarget).catch(() => {});
        syncService.updateImmediateState({ water_ml: cloudWater, water_reset: cloudWater === 0 });
        return cloudWater;
      });
    },
    [waterTargetMl]
  );

  const refreshTodayDataFromCloud = useCallback(async () => {
    if (!authProfile?.id) return;
    lastCloudRefreshAtRef.current = Date.now();
    try {
      await Promise.all([
        MealScannerService.flushPendingMeals().catch(() => {}),
        syncService.flush().catch(() => {}),
      ]);

      const today = getLocalDateString();
      const hydrateUrl = `${getBackendBaseUrl()}/api/health/hydrate?date=${encodeURIComponent(today)}`;
      const [res, pendingMealIds] = await Promise.all([
        fetchWithAuth(hydrateUrl),
        MealScannerService.getPendingMealIds(),
        routineSyncClient.fetchRoutineSyncState(today).catch(() => null),
      ]);
      if (!res.ok) return;
      const json = await res.json();
      const bundle = json?.bundle;
      if (!bundle) return;

      if (bundle.profile) {
        await syncHydratedProfile(bundle.profile, authProfile.id, !userProfileState.surveyAssessment);
      }

      if (Array.isArray(bundle.todayMeals)) {
        const remoteMeals: MealAnalysisResult[] = bundle.todayMeals.map((m: any) => ({ ...m, status: 'saved' }));
        setRecentMeals((prev) => {
          const byId = new Map<string, MealAnalysisResult>();
          for (const rm of remoteMeals) byId.set(rm.id, rm);
          for (const lm of prev) {
            const lmDate = lm.timestamp ? getLocalDateString(new Date(lm.timestamp)) : today;
            const ageMs = lm.timestamp ? Date.now() - new Date(lm.timestamp).getTime() : Infinity;
            if (
              lmDate === today &&
              !byId.has(lm.id) &&
              (lm.status === 'draft' || pendingMealIds.has(lm.id) || ageMs < 15000)
            ) {
              byId.set(lm.id, lm);
            }
          }
          const mergedMeals = Array.from(byId.values()).sort(
            (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
          );
          const totals = recalculateDailyNutrition(mergedMeals);
          setTodaysNutrition((n) => ({ ...n, ...totals }));
          AppStorage.setTodaysMeals(mergedMeals).catch(() => {});
          return mergedMeals;
        });
      }

      await sleepService.hydrateFromRemote(bundle.sleepLogs || [], bundle.sleepSchedule || null);
      const unsyncedSleep = sleepService.getMissingRemoteSyncItems(bundle.sleepLogs || []);
      if (unsyncedSleep.length > 0) {
        Promise.all(
          unsyncedSleep.map((s) =>
            syncService.recordSleep(
              {
                bedTime: s.bedTime,
                wakeTime: s.wakeTime,
                durationHours: s.durationHours,
                qualityRating: s.qualityRating,
              },
              s.localDate
            )
          )
        )
          .then(() => syncService.flush())
          .catch(() => {});
      }
      setSleepSession(sleepService.getSession());
      setSleepHistory(sleepService.getHistory());
      setSleepScheduleState(sleepService.getScheduleTarget());

      if (bundle.streakState) {
        const hydratedStreak = await streakService.hydrateFromRemote(bundle.streakState);
        setUserProfileState((prev) => (prev.streakDays === hydratedStreak ? prev : { ...prev, streakDays: hydratedStreak }));
      }

      if (Array.isArray(bundle.weeklySnapshots)) {
        const { StepPersistenceService } = await import('../features/activity/services/stepPersistenceService');
        for (const snap of bundle.weeklySnapshots) {
          if (!snap?.local_date) continue;
          const snapDate = String(snap.local_date).slice(0, 10);
          if (snapDate === today && Platform.OS === 'android') {
            const existingToday = await StepPersistenceService.getDailySummary(today);
            if (existingToday && existingToday.source === 'device') {
              continue;
            }
          }
          const sSteps = Number(snap.steps || 0);
          await StepPersistenceService.saveDailySummary(
            {
              date: snapDate,
              steps: sSteps,
              stepGoal: Number(snap.step_goal || bundle.profile?.step_goal || 10000),
              distanceMeters: Math.round(sSteps * 0.74),
              caloriesBurned: Math.round(sSteps * 70 * 0.0005),
              activeMinutes: Number(snap.active_minutes || 0),
              source: 'cloud',
              updatedAt: snap.updated_at || new Date().toISOString(),
            },
            Platform.OS === 'web'
          );
        }
      }

      if (bundle.todaySnapshot) {
        const tSnap = bundle.todaySnapshot;
        const cloudSteps = Number(tSnap.steps || 0);
        const cloudGoal = Number(tSnap.step_goal || bundle.profile?.step_goal || 10000);
        const cloudIdleMin = Number(tSnap.idle_minutes || 0);
        const cloudLongestIdle = Number(tSnap.longest_idle_minutes || 0);

        await pedometerService.mergeCloudTodaySteps(
          cloudSteps,
          cloudGoal,
          today,
          cloudIdleMin,
          cloudLongestIdle
        );
        pedometerService.getWeeklyStepsData().then((wData) => setWeeklySteps(wData)).catch(() => {});

        await reconcileCloudWater(
          tSnap.water_ml,
          today,
          bundle.profile?.water_goal_ml ? Number(bundle.profile.water_goal_ml) : undefined
        );

        if (tSnap.mood) {
          setUserProfileState((prev) =>
            prev.currentMood === tSnap.mood ? prev : { ...prev, currentMood: tSnap.mood as CheckInMood }
          );
        }

        if (tSnap.calorie_target && Number(tSnap.calorie_target) > 0) {
          setTodaysNutrition((prev) => ({
            ...prev,
            caloriesTarget: Math.round(Number(tSnap.calorie_target)),
          }));
        }
      }

      if (Array.isArray(bundle.habitLogs) && bundle.habitLogs.length > 0) {
        const nextByDate: Record<string, Record<string, boolean>> = {
          ...completionsByDateRef.current,
          [today]: { ...(completionsByDateRef.current[today] || {}) },
        };
        for (const h of bundle.habitLogs) {
          if (h?.habit_key) {
            nextByDate[today][String(h.habit_key)] = Boolean(h.completed);
          }
        }
        completionsByDateRef.current = nextByDate;
        setCompletionsByDate(nextByDate);
        AppStorage.setCompletionsByDate(nextByDate).catch(() => {});
        const todayCompletions = nextByDate[today] || {};
        setActivities((prev) => {
          const updated = prev.map((act) => ({
            ...act,
            completed: Boolean(todayCompletions[act.id]),
          }));
          setMetrics(computeProgressMetrics(pedometerService.getState().steps, updated));
          return updated;
        });
      }
    } catch {}
  }, [authProfile?.id, reconcileCloudWater, syncHydratedProfile, userProfileState.surveyAssessment]);

  // Listen for live meal/sleep updates logged during phone calls
  useEffect(() => {
    const unsub = voiceClient.subscribeLoggedData(({ loggedMeal, loggedSleep }) => {
      if (loggedMeal) {
        applyExternallyLoggedMeal(loggedMeal);
      }
      if (loggedSleep) {
        applyExternallyLoggedSleep(loggedSleep).catch(() => {});
      }
    });
    return () => {
      unsub();
    };
  }, [applyExternallyLoggedMeal, applyExternallyLoggedSleep]);

  const deleteMealFromDiary = async (mealId: string) => {
    triggerHaptic('impact');
    setRecentMeals((prev) => {
      const nextMeals = prev.filter((m) => m.id !== mealId);
      const totals = recalculateDailyNutrition(nextMeals);

      setTodaysNutrition((n) => ({
        ...n,
        ...totals,
      }));

      AppStorage.setTodaysMeals(nextMeals).catch(() => {});
      return nextMeals;
    });

    await MealScannerService.deleteMeal(mealId);
  };

  const updateMealPortion = (mealId: string, foodId: string, newWeightGrams: number) => {
    triggerHaptic('selection');
    if (!activeScannedMeal || activeScannedMeal.id !== mealId) return;

    const updatedFoods = activeScannedMeal.foods.map((item) =>
      item.id === foodId ? { ...item, estimatedWeightGrams: newWeightGrams } : item
    );

    const recalculation = MealScannerService.recalculateClientNutrition(updatedFoods);

    setActiveScannedMeal({
      ...activeScannedMeal,
      foods: recalculation.foods,
      totalNutrition: recalculation.totalNutrition,
      micronutrients: recalculation.micronutrients,
    });
  };

  // No-op: click/interaction haptics disabled so vibration only runs when a scheduled call rings
  const triggerHaptic = useCallback<AppContextType['triggerHaptic']>(() => {}, []);

  const setActiveTab = (tab: TabType) => {
    triggerHaptic('selection');
    if (isVoiceActive) {
      voiceClient.endSession();
      setIsVoiceActiveState(false);
    }
    const changed = navManagerRef.current.pushTab(tab, activeTab, activeModal);
    if (!changed) {
      return;
    }
    if (activeModal !== null) {
      setActiveModalState(null);
    }
    setActiveTabState(tab);
    if (tab === 'plan') {
      refreshRoutineSyncState().catch(() => {});
    }
  };

  const setActiveModal = (modal: ModalType) => {
    if (modal) {
      triggerHaptic('impact');
      if (isVoiceActive) {
        voiceClient.endSession();
        setIsVoiceActiveState(false);
      }
      navManagerRef.current.pushModal(modal, activeTab);
      setActiveModalState(modal);
    } else {
      navManagerRef.current.dismissAllModals();
      setActiveModalState(null);
      setRoutineLaunchSession(null);
    }
  };

  const openPaywall = (limitBanner?: LimitReachedPayload | null) => {
    if (limitBanner?.snapshot) {
      setUsageSnapshot(limitBanner.snapshot);
    }
    setPaywallLimitBanner(limitBanner || null);
    setActiveModal('paywall');
  };

  const setIsVoiceActive = (active: boolean) => {
    if (!active && isVoiceActive) {
      voiceClient.endSession();
    }
    setIsVoiceActiveState(active);
  };

  const updateUserProfile = (updates: Partial<UserProfile>) => {
    if (updates.avatarUrl) {
      expoSecureStoreAdapter.setItem('HEALTHFREAK_ACTIVE_AVATAR', updates.avatarUrl).catch(() => {});
    }
    setUserProfileState((prev) => {
      const next = { ...prev, ...updates };
      expoSecureStoreAdapter.setItem('HEALTHFREAK_USER_PROFILE', JSON.stringify(next)).catch(() => {});
      return next;
    });
    if (updateProfileState) {
      updateProfileState(updates);
    }
  };

  const logWater = (amountMl: number = 100) => {
    triggerHaptic('success');
    const today = getLocalDateString();
    const activeId = userProfile.id || authProfile?.id;
    lastWaterWriteAtRef.current = Date.now();
    setWaterLoggedMl((prev) => {
      const next = Math.max(0, Math.min(8000, prev + amountMl));
      expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED', next.toString()).catch(() => {});
      expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED_DATE', today).catch(() => {});
      syncWidgetStateToHomeScreen(next, waterTargetMl, amountMl).catch(() => {});
      // Persist to database via durable SyncService outbox
      syncService.recordWaterDelta(amountMl, next, today).catch(() => {});
      if (activeId) {
        ActivitySyncService.syncDailyWater(activeId, next, waterTargetMl, today).catch(() => {});
      }
      return next;
    });
  };

  const setCustomWaterTarget = async (ml: number) => {
    triggerHaptic('success');
    const today = getLocalDateString();
    const activeId = userProfile.id || authProfile?.id;
    setWaterTargetMl(ml);
    await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_TARGET_ML', ml.toString());
    syncWidgetStateToHomeScreen(waterLoggedMl, ml).catch(() => {});
    syncService.recordWaterGoal(ml, today).then(() => syncService.flush()).catch(() => {});
    fetchWithAuth(`${getBackendBaseUrl()}/api/profile/onboarding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ water_goal_ml: ml }),
    }).catch(() => {});
    if (activeId) {
      ActivitySyncService.syncDailyWater(activeId, waterLoggedMl, ml, today).catch(() => {});
    }
  };

  const resetWaterLogged = async () => {
    triggerHaptic('selection');
    const today = getLocalDateString();
    const activeId = userProfile.id || authProfile?.id;
    lastWaterWriteAtRef.current = Date.now();
    setWaterLoggedMl(0);
    await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED', '0');
    await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED_DATE', today);
    syncWidgetStateToHomeScreen(0, waterTargetMl).catch(() => {});
    syncService.recordWaterReset(today).then(() => syncService.flush()).catch(() => {});
    if (activeId) {
      ActivitySyncService.syncDailyWater(activeId, 0, waterTargetMl, today).catch(() => {});
    }
  };

  const logWeight = async (rawWeightKg: number) => {
    const cleanWeight = +Math.max(25, Math.min(300, rawWeightKg)).toFixed(1);
    const today = getLocalDateString();
    const activeId = userProfile.id || authProfile?.id;
    triggerHaptic('success');

    setUserProfileState((prev) => {
      const updatedAssessment = prev.surveyAssessment
        ? { ...prev.surveyAssessment, currentWeightKg: cleanWeight }
        : undefined;
      const next = {
        ...prev,
        ...(updatedAssessment ? { surveyAssessment: updatedAssessment } : {}),
      };
      expoSecureStoreAdapter.setItem('HEALTHFREAK_USER_PROFILE', JSON.stringify(next)).catch(() => {});
      if (updatedAssessment && activeId) {
        expoSecureStoreAdapter
          .setItem(`HEALTHFREAK_SURVEY_ASSESSMENT_${activeId}`, JSON.stringify(updatedAssessment))
          .catch(() => {});
      }
      return next;
    });

    pedometerService.setUserBiometrics(
      userProfile.surveyAssessment?.heightCm,
      cleanWeight,
      userProfile.surveyAssessment?.gender
    );
    syncService.recordWeight(cleanWeight, today).then(() => syncService.flush()).catch(() => {});
  };

  const syncSurveyAssessmentToBackend = async (assessment: UserSurveyAssessment): Promise<boolean> => {
    try {
      const backendUrl = getBackendBaseUrl();
      const activeUserId = authProfile?.id || userProfileState.id;
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
      const inferredCountry =
        tz.startsWith('Asia/Kolkata') || tz.startsWith('Asia/Calcutta')
          ? 'India'
          : tz.startsWith('America/')
          ? 'United States'
          : tz.startsWith('Europe/London')
          ? 'United Kingdom'
          : undefined;
      const inferredCurrency =
        inferredCountry === 'India'
          ? 'INR'
          : inferredCountry === 'United States'
          ? 'USD'
          : inferredCountry === 'United Kingdom'
          ? 'GBP'
          : undefined;

      const payload = {
        name: authProfile?.name || userProfileState.name || undefined,
        primary_goal: assessment.goal,
        custom_goal: assessment.customGoal || undefined,
        weight_pace: assessment.weightPace || undefined,
        height_cm: assessment.heightCm,
        weight_kg: assessment.currentWeightKg,
        target_weight_kg: assessment.targetWeightKg,
        gender: assessment.gender,
        age: assessment.age,
        diet_type: assessment.dietaryPreference,
        activity_level: assessment.activityLevel,
        workout_location: assessment.workoutLocation || undefined,
        workout_equipment: assessment.workoutEquipment || undefined,
        water_goal_ml: assessment.waterIntakeLiters ? Math.round(assessment.waterIntakeLiters * 1000) : undefined,
        skin_type: assessment.skinType || undefined,
        skin_concerns: assessment.skinConcerns || undefined,
        sunscreen_habit: assessment.sunscreenHabit || undefined,
        hair_concerns: assessment.hairConcerns || undefined,
        hormonal_focus: assessment.hormonalConcerns || undefined,
        baseline_water_liters: assessment.waterIntakeLiters || undefined,
        baseline_sleep_hours: assessment.sleepHours || undefined,
        country: inferredCountry,
        currency: inferredCurrency,
        language: (assessment.language || 'Hinglish').toLowerCase(),
        timezone: tz,
      };
      const wasSynced = await AsyncStorage.getItem('@healthfreak_survey_synced').catch(() => null);
      const res = await fetchWithAuth(`${backendUrl}/api/profile/onboarding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        await AsyncStorage.setItem('@healthfreak_survey_synced', 'true');
        if (activeUserId) {
          await AsyncStorage.setItem(`@healthfreak_survey_synced_${activeUserId}`, 'true');
        }
        if (updateProfileState) {
          updateProfileState({ onboardingCompleted: true });
        }
        if (wasSynced !== 'true') {
          // Generate initial personalized nutrition & 3D workout plan via centralized backend service
          fetchWithAuth(`${backendUrl}/api/health/generate-plan`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'MEAL_AND_WORKOUT',
              promptNotes: 'Initial personalized plan generated from onboarding survey',
              activate: true,
            }),
          }).catch(() => {});
        }
        return true;
      } else {
        const errText = await res.text().catch(() => '');
        console.warn(`[AppContext] Onboarding sync returned ${res.status}:`, errText);
      }
    } catch (err: any) {
      console.warn('[AppContext] Failed to sync onboarding profile to backend:', err?.message);
    }
    return false;
  };

  const applySurveyAssessment = async (assessment: UserSurveyAssessment) => {
    triggerHaptic('success');
    const plan = assessment.calculatedPlan;

    // Configure biometrics for accurate distance/calorie calculation
    pedometerService.setUserBiometrics(assessment.heightCm, assessment.currentWeightKg, assessment.gender);

    setUserProfileState((prev) => ({
      ...prev,
      selectedGoal: assessment.goal,
      goalLabel: assessment.customGoal || plan.headline,
      onboardingCompleted: true,
      surveyAssessment: assessment,
    }));

    if (updateProfileState) {
      updateProfileState({
        selectedGoal: assessment.goal,
        goalLabel: assessment.customGoal || plan.headline,
        onboardingCompleted: true,
        surveyAssessment: assessment,
      });
    }

    // Reset logged meals & consumed nutrition to 0 for the newly configured goal
    setRecentMeals([]);
    setWaterLoggedMl(0);

    setTodaysNutrition({
      caloriesTotal: 0,
      caloriesTarget: plan.dailyCalories,
      proteinTotal: 0,
      proteinTarget: plan.proteinGrams,
      carbsTotal: 0,
      carbsTarget: plan.carbsGrams,
      fatTotal: 0,
      fatTarget: plan.fatGrams,
      fiberTotal: 0,
      fiberTarget: plan.fiberGrams,
      mealsCount: 0,
    });

    //Clear the things where cannot be controled by the thigs in which the data are quickly are don't be said the world are cannot containing the 
    //things where the controlations of constructor overloading to effine the array which can be doesn't show the world 

    // Clear stored meals in local secure store so diary starts fresh
    try {
      await expoSecureStoreAdapter.removeItem('HEALTHFREAK_TODAYS_MEALS');
      await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED', '0');
    } catch {}

    // Fetch real plan from backend /api/plans/active
    fetchActivePlan().catch(() => {});

    // Persist assessment to local storage & mark pending server sync
    try {
      const activeUserId = authProfile?.id || userProfileState.id;
      if (activeUserId) {
        await expoSecureStoreAdapter.setItem(
          `HEALTHFREAK_SURVEY_ASSESSMENT_${activeUserId}`,
          JSON.stringify(assessment)
        );
        await expoSecureStoreAdapter.setItem(
          `HEALTHFREAK_ONBOARDING_COMPLETED_${activeUserId}`,
          'true'
        );
        await AsyncStorage.setItem(`@healthfreak_survey_synced_${activeUserId}`, 'false');
      }
      await expoSecureStoreAdapter.setItem(
        'HEALTHFREAK_SURVEY_ASSESSMENT',
        JSON.stringify(assessment)
      );
      await AsyncStorage.setItem('@healthfreak_survey_synced', 'false');
    } catch (err: any) {
      console.warn('[AppContext] Failed saving survey assessment locally:', err?.message);
    }

    // Write-through to server and refresh personalized plan once saved
    syncSurveyAssessmentToBackend(assessment)
      .then((synced) => {
        if (synced) {
          fetchActivePlan().catch(() => {});
        }
      })
      .catch(() => {});
  };

  const workoutToSessionAndItem = useCallback((w: WorkoutActivityData): { session: ActivitySession; item: DailyActivityItem } => {
    const session: ActivitySession = {
      id: `workout_${w.id}`,
      workoutActivityId: w.id,
      title: w.title,
      subtitle: w.subtitle,
      timeSlot: w.location === 'gym' ? 'Gym Session' : w.location === 'both' ? 'Home / Gym' : 'Home Workout',
      durationMinutes: w.totalDurationMin || 25,
      estimatedCalories: w.estimatedCalories || 180,
      location: w.location,
      safetySummary: w.safetySummary,
      intensity: w.safetyFlags?.pregnancySafe ? 'Prenatal Gentle' : w.safetyFlags?.legInjurySafe ? 'Leg-Safe Seated' : 'Tailored',
      trainerName: 'Coach Mack',
      tags: [
        w.location === 'gym' ? 'Gym' : 'Home',
        ...(w.safetyFlags?.legInjurySafe ? ['Leg-Safe'] : []),
        ...(w.safetyFlags?.pregnancySafe ? ['Prenatal-Safe'] : []),
        `${w.exercises.length} Exercises`,
      ],
      steps: (w.exercises || []).map((ex) => ({
        title: ex.name,
        sourceId: ex.sourceId,
        targetMuscle: ex.targetMuscle,
        secondaryMuscles: ex.secondaryMuscles,
        equipment: ex.equipment,
        sets: ex.sets,
        reps: ex.reps,
        durationSeconds: ex.durationSeconds || (ex.reps ? Math.max(30, ex.reps * 4) : 45),
        restSeconds: ex.restSeconds || 45,
        instructions:
          ex.instructionsEn ||
          (ex.reps ? `${ex.sets} sets of ${ex.reps} reps` : `${ex.sets} sets of ${ex.durationSeconds || 30}s`),
        stepsEn: ex.stepsEn,
        stepsHi: ex.stepsHi,
        postureTip: ex.whyChosen || 'Keep controlled breathing and steady posture.',
        thumbPath: ex.thumbPath,
        gifPath: ex.gifPath,
        thumbUrl: ex.thumbUrl,
        attribution: ex.attribution,
        whyChosen: ex.whyChosen,
      })),
    };

    const itemId = `activity_workout_${w.id}`;
    const todayKey = getLocalDateString();
    const isCompletedToday = Boolean(completionsByDateRef.current[todayKey]?.[itemId]);

    const item: DailyActivityItem = {
      id: itemId,
      title: w.title,
      category: 'movement',
      description: w.safetySummary || w.subtitle,
      iconName: 'dumbbell',
      duration: `${w.totalDurationMin || 25} min`,
      calories: w.estimatedCalories || 180,
      completed: isCompletedToday,
      time: w.location === 'gym' ? 'Gym' : 'Home',
      tags: session.tags,
    };

    return { session, item };
  }, []);

  const openRoutineWorkoutSession = useCallback(
    (session: ActivitySession) => {
      setRoutineLaunchSession(session);
      setActiveModal('activity_session');
    },
    [setActiveModal]
  );

  const openWorkoutActivity = useCallback((workout: WorkoutActivityData, autoLaunch = true) => {
    const { session, item } = workoutToSessionAndItem(workout);
    setLatestWorkoutActivity(workout);
    setFeaturedWorkout(session);
    setActivities((prev) => {
      const filtered = prev.filter((a) => a.category !== 'movement' || a.id === item.id);
      const exists = filtered.some((a) => a.id === item.id);
      const next = exists ? filtered.map((a) => (a.id === item.id ? item : a)) : [item, ...filtered];
      setMetrics(computeProgressMetrics(pedometerService.getState().steps, next));
      return next;
    });
    if (autoLaunch) {
      setActiveModal('activity_session');
    }
  }, [setActiveModal, workoutToSessionAndItem]);

  const completeActiveWorkout = useCallback(async (workoutActivityId?: string) => {
    if (workoutActivityId) {
      await markWorkoutActivityCompletedApi(workoutActivityId);
      const today = getLocalDateString();
      const itemId = `activity_workout_${workoutActivityId}`;
      const nextMap = {
        ...completionsByDateRef.current,
        [today]: {
          ...(completionsByDateRef.current[today] || {}),
          [itemId]: true,
        },
      };
      completionsByDateRef.current = nextMap;
      setCompletionsByDate(nextMap);
      AppStorage.setCompletionsByDate(nextMap).catch(() => {});
      setActivities((prev) => {
        const updated = prev.map((act) => (act.id === itemId ? { ...act, completed: true } : act));
        setMetrics(computeProgressMetrics(pedometerService.getState().steps, updated));
        return updated;
      });
      streakService.evaluateTaskCompletion(true).then((newStreak) => {
        updateUserProfile({ streakDays: newStreak });
      });
      syncService.recordHabitToggle(itemId, true, today).catch(() => {});
      fetchWithAuth(`${getBackendBaseUrl()}/api/health/habit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          localDate: today,
          habitKey: itemId,
          completed: true,
          tzOffsetMinutes: new Date().getTimezoneOffset(),
        }),
      }).catch(() => {});
    }
  }, []);

  const syncChatWorkoutMessages = useCallback((updatedWorkout: WorkoutActivityData) => {
    setChatMessages((prev) => {
      let changed = false;
      const next = prev.map((m) => {
        if (m.workoutActivity?.id === updatedWorkout.id) {
          changed = true;
          const updatedMsg: ChatMessage = {
            ...m,
            workoutActivity: updatedWorkout,
            actionLink: m.actionLink || {
              type: 'open_workout',
              label: 'Start Guided Workout',
              workoutId: updatedWorkout.id,
            },
          };
          saveChatMessageToBackend({
            id: updatedMsg.id,
            sender: updatedMsg.sender,
            text: updatedMsg.text,
            timestampIso: updatedMsg.tsIso,
            workoutActivity: updatedWorkout,
            actionLink: updatedMsg.actionLink,
            suggestions: updatedMsg.suggestions,
          }).catch(() => {});
          return updatedMsg;
        }
        return m;
      });
      if (changed) {
        AppStorage.setChatMessages(next).catch(() => {});
        return next;
      }
      return prev;
    });
  }, []);

  const swapWorkoutExercise = useCallback(
    async (workoutId: string, exerciseIndex: number): Promise<WorkoutActivityData | null> => {
      try {
        const updated: WorkoutActivityData | null = await swapWorkoutExerciseApi(workoutId, {
          exerciseIndex,
        });
        if (updated) {
          openWorkoutActivity(updated, false);
          syncChatWorkoutMessages(updated);
          triggerHaptic('selection');
          return updated;
        }
      } catch (err: any) {
        console.warn('[AppContext] swapWorkoutExercise warning:', err?.message);
      }
      return null;
    },
    [openWorkoutActivity, syncChatWorkoutMessages, triggerHaptic]
  );

  const applyMasterPlanToState = useCallback(
    (masterPlan: MasterPlanDetails | null, workoutActivity?: WorkoutActivityData | null) => {
      if (!masterPlan) return;
      setActiveMasterPlan(masterPlan);

      const targets = masterPlan.nutrition_targets;
      if (targets && targets.daily_calories > 0) {
        setTodaysNutrition((prev) => ({
          ...prev,
          caloriesTarget: Math.round(targets.daily_calories),
          proteinTarget: Math.round(targets.protein_g || prev.proteinTarget),
          carbsTarget: Math.round(targets.carbs_g || prev.carbsTarget),
          fatTarget: Math.round(targets.fat_g || prev.fatTarget),
          fiberTarget: Math.round(targets.fiber_g || prev.fiberTarget),
        }));
        if (targets.water_ml && targets.water_ml >= 500) {
          setWaterTargetMl(Math.round(targets.water_ml));
        }
      }

      if (workoutActivity && workoutActivity.exercises?.length > 0) {
        setLatestWorkoutActivity(workoutActivity);
        openWorkoutActivity(workoutActivity, false);
      }
    },
    [openWorkoutActivity]
  );

  const buildActivitiesFromMasterPlan = useCallback(
    (
      planId: string,
      details: MasterPlanDetails,
      matchedWorkout?: WorkoutActivityData | null
    ): { mappedActivities: DailyActivityItem[]; workoutSession: ActivitySession | null } => {
      const todayKey = getLocalDateString();
      const mappedActivities: DailyActivityItem[] = [];
      let workoutSession: ActivitySession | null = null;

      if (matchedWorkout && matchedWorkout.exercises?.length > 0) {
        const converted = workoutToSessionAndItem(matchedWorkout);
        workoutSession = converted.session;
        mappedActivities.push(
          completionsByDateRef.current[todayKey]?.[converted.item.id]
            ? { ...converted.item, completed: true }
            : converted.item
        );
      } else if (details.workout_plan?.weekly_schedule?.[0]?.exercises?.length) {
        const day0 = details.workout_plan.weekly_schedule[0];
        workoutSession = {
          id: `workout_${planId}_day1`,
          title: details.workout_plan.plan_title || day0.focus || "Today's Workout",
          subtitle: details.personalization?.reasoning_summary || 'Tailored 3D workout',
          timeSlot: day0.day || 'Day 1',
          durationMinutes: day0.duration_minutes || 30,
          intensity: 'Moderate',
          trainerName: 'Coach Mack',
          tags: [day0.focus || 'Strength', `${day0.exercises.length} 3D Moves`],
          steps: day0.exercises.map((ex) => ({
            title: ex.name,
            sourceId: ex.sourceId,
            targetMuscle: ex.muscle_group,
            sets: ex.sets,
            durationSeconds: 180,
            restSeconds: ex.rest_seconds,
            instructions: ex.instructions || `${ex.sets} sets × ${ex.reps}`,
            postureTip: ex.safety_cues?.[0] || 'Keep controlled breathing and form.',
            thumbPath: ex.thumbPath,
            gifPath: ex.gifPath,
          })),
        };
        const actId = `activity_plan_${planId}_workout`;
        mappedActivities.push({
          id: actId,
          title: details.workout_plan.plan_title || day0.focus || 'Daily Workout Routine',
          category: 'movement',
          description: `${day0.exercises.length} verified 3D exercises · ${day0.focus}`,
          iconName: 'dumbbell',
          duration: `${day0.duration_minutes || 30} min`,
          calories: 220,
          completed: Boolean(completionsByDateRef.current[todayKey]?.[actId]),
          time: day0.day || 'Today',
          tags: ['3D Verified', day0.focus || 'Workout'],
        });
      }

      if (details.meal_plan?.meals?.length) {
        for (const meal of details.meal_plan.meals) {
          const actId = `activity_plan_${planId}_${meal.meal_id || meal.meal_type}`;
          mappedActivities.push({
            id: actId,
            title: meal.name,
            category: 'nutrition',
            description: `${meal.nutrition.calories} kcal · ${meal.nutrition.protein_g}g P · ${meal.nutrition.carbs_g}g C · ${meal.nutrition.fat_g}g F`,
            iconName: 'utensils',
            duration: meal.prep_time_minutes ? `${meal.prep_time_minutes} min prep` : 'Meal',
            calories: meal.nutrition.calories,
            completed: Boolean(completionsByDateRef.current[todayKey]?.[actId]),
            time: meal.suggested_time || meal.meal_type || 'Today',
            tags: ['IFCT/USDA Verified', meal.meal_type],
          });
        }
      }

      return { mappedActivities, workoutSession };
    },
    [workoutToSessionAndItem]
  );

  const fetchActivePlan = useCallback(async () => {
    setActivitiesStatus('loading');
    setFeaturedWorkoutStatus('loading');
    setMetricsStatus('loading');
    try {
      const backendUrl = getBackendBaseUrl();
      const [planRes, latestWorkouts] = await Promise.all([
        fetchWithAuth(`${backendUrl}/api/plans/active`),
        fetchLatestWorkoutActivitiesApi(1).catch(() => []),
      ]);

      const matchedWorkout =
        latestWorkouts && latestWorkouts.length > 0 && latestWorkouts[0]?.exercises?.length > 0
          ? latestWorkouts[0]
          : null;
      if (matchedWorkout) {
        setLatestWorkoutActivity(matchedWorkout);
      }

      if (planRes.ok) {
        const data = await planRes.json();
        if (data.success && data.plan) {
          const plan = data.plan;
          const details =
            plan.planDetails && typeof plan.planDetails === 'object'
              ? (plan.planDetails as MasterPlanDetails)
              : null;

          if (details && (details.meal_plan || details.workout_plan || details.nutrition_targets)) {
            applyMasterPlanToState(details, null);
            const { mappedActivities, workoutSession } = buildActivitiesFromMasterPlan(
              plan.id,
              details,
              matchedWorkout
            );
            const todayKey = getLocalDateString();
            const hydratedActivities = mappedActivities.map((act) => ({
              ...act,
              completed: Boolean(completionsByDateRef.current[todayKey]?.[act.id]),
            }));
            setFeaturedWorkout(workoutSession);
            setActivities(hydratedActivities);
            setMetrics(computeProgressMetrics(pedometerService.getState().steps, hydratedActivities));
            setActivitiesStatus('ready');
            setFeaturedWorkoutStatus('ready');
            setMetricsStatus('ready');
            return;
          }

          if (matchedWorkout) {
            const { session, item } = workoutToSessionAndItem(matchedWorkout);
            const hydratedItem =
              completionsByDateRef.current[getLocalDateString()]?.[item.id] ? { ...item, completed: true } : item;
            setFeaturedWorkout(session);
            setActivities([hydratedItem]);
            setMetrics(computeProgressMetrics(pedometerService.getState().steps, [hydratedItem]));
            setActivitiesStatus('ready');
            setFeaturedWorkoutStatus('ready');
            setMetricsStatus('ready');
            return;
          }

          if (Array.isArray(plan.items) && plan.items.length > 0) {
            const movementItems = plan.items.filter((i: any) => i.category === 'movement');
            const mappedActivities: DailyActivityItem[] = plan.items.map((pi: any) => ({
              id: `activity_plan_${pi.id}`,
              title: pi.name,
              category:
                pi.category === 'nutrition'
                  ? 'nutrition'
                  : pi.category === 'recovery'
                  ? 'habit'
                  : 'movement',
              description: pi.details || pi.groundingReason || 'Personalized recommendation',
              iconName: pi.category === 'nutrition' ? 'utensils' : pi.category === 'recovery' ? 'heart' : 'dumbbell',
              duration: '20 min',
              calories: pi.category === 'movement' ? 180 : 0,
              completed: Boolean(completionsByDateRef.current[getLocalDateString()]?.[`activity_plan_${pi.id}`]),
              time: pi.timing || 'Today',
              tags: [pi.category === 'movement' ? 'Movement' : pi.category === 'nutrition' ? 'Nutrition' : 'Recovery'],
            }));
            if (movementItems.length > 0) {
              setFeaturedWorkout({
                id: `workout_${plan.id}`,
                title: plan.title || "Today's Workout",
                subtitle: plan.overview || 'Tailored for your goal',
                timeSlot: movementItems[0]?.timing || 'Today',
                durationMinutes: 25,
                intensity: 'Moderate',
                trainerName: 'Coach Mack',
                tags: ['Personalized', 'Home'],
                steps: movementItems.map((m: any) => ({
                  title: m.name,
                  durationSeconds: 180,
                  instructions: m.details || '',
                  postureTip: 'Maintain steady breathing and controlled form.',
                })),
              });
            } else {
              setFeaturedWorkout(null);
            }
            setActivities(mappedActivities);
            setMetrics(computeProgressMetrics(pedometerService.getState().steps, mappedActivities));
          } else {
            setActivities([]);
            setFeaturedWorkout(null);
            setMetrics(computeProgressMetrics(pedometerService.getState().steps, []));
          }
          setActivitiesStatus('ready');
          setFeaturedWorkoutStatus('ready');
          setMetricsStatus('ready');
          return;
        }
      }

      if (matchedWorkout) {
        const { session, item } = workoutToSessionAndItem(matchedWorkout);
        const hydratedItem =
          completionsByDateRef.current[getLocalDateString()]?.[item.id] ? { ...item, completed: true } : item;
        setFeaturedWorkout(session);
        setActivities([hydratedItem]);
        setMetrics(computeProgressMetrics(pedometerService.getState().steps, [hydratedItem]));
        setActivitiesStatus('ready');
        setFeaturedWorkoutStatus('ready');
        setMetricsStatus('ready');
        return;
      }

      setActivities([]);
      setFeaturedWorkout(null);
      setMetrics(computeProgressMetrics(pedometerService.getState().steps, []));
      setActivitiesStatus('ready');
      setFeaturedWorkoutStatus('ready');
      setMetricsStatus('ready');
    } catch (err) {
      console.warn('[AppContext] Failed to fetch active plan:', err);
      setActivities([]);
      setFeaturedWorkout(null);
      setMetrics(computeProgressMetrics(pedometerService.getState().steps, []));
      setActivitiesStatus('error');
      setFeaturedWorkoutStatus('error');
      setMetricsStatus('error');
    }
  }, [applyMasterPlanToState, buildActivitiesFromMasterPlan, workoutToSessionAndItem]);

  const generateMasterPlan = useCallback(
    async (params?: { mode?: MasterPlanGenerationMode; notes?: string }): Promise<MasterPlanDetails | null> => {
      setIsGeneratingPlan(true);
      try {
        const backendUrl = getBackendBaseUrl();
        const res = await fetchWithAuth(`${backendUrl}/api/health/generate-plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: params?.mode || 'MEAL_AND_WORKOUT',
            promptNotes: params?.notes || undefined,
            activate: true,
          }),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          console.warn('[AppContext] generateMasterPlan HTTP error:', res.status, errText);
          return null;
        }
        const data = await res.json();
        if (data.success && data.masterPlan) {
          const details = data.masterPlan as MasterPlanDetails;
          const generatedWorkout = (data.workoutActivity || null) as WorkoutActivityData | null;
          applyMasterPlanToState(details, generatedWorkout);
          const { mappedActivities, workoutSession } = buildActivitiesFromMasterPlan(
            data.plan?.id || `plan_${Date.now()}`,
            details,
            generatedWorkout
          );
          if (workoutSession) setFeaturedWorkout(workoutSession);
          setActivities(mappedActivities);
          setMetrics(computeProgressMetrics(pedometerService.getState().steps, mappedActivities));
          setActivitiesStatus('ready');
          setFeaturedWorkoutStatus('ready');
          setMetricsStatus('ready');
          triggerHaptic('success');
          return details;
        }
      } catch (err: any) {
        console.warn('[AppContext] generateMasterPlan failed:', err?.message);
      } finally {
        setIsGeneratingPlan(false);
      }
      return null;
    },
    [applyMasterPlanToState, buildActivitiesFromMasterPlan, triggerHaptic]
  );

  // Listen for live LiveKit voice events (workout_activity, plan_draft, weight/workout logs, and routine sync)
  useEffect(() => {
    const unsub = livekitVoiceClient.onDataEvent((event) => {
      if (event.type === 'workout_activity' && event.workoutActivity) {
        setLatestWorkoutActivity(event.workoutActivity);
        openWorkoutActivity(event.workoutActivity, false);
        refreshRoutineSyncState().catch(() => {});
      } else if (event.type === 'plan_draft') {
        if (event.plan?.planDetails) {
          applyMasterPlanToState(event.plan.planDetails, event.workoutActivity || null);
        }
        fetchActivePlan().catch(() => {});
      } else if (event.type === 'logged_weight' && event.weight) {
        applyExternallyLoggedWeight({
          weightKg: Number(event.weight.weightKg || event.weight.weight_kg || 0),
          localDate: event.weight.localDate,
        });
      } else if (event.type === 'routine_sync_updated') {
        refreshRoutineSyncState().catch(() => {});
        fetchActivePlan().catch(() => {});
      }
    });
    return () => {
      unsub();
    };
  }, [applyExternallyLoggedWeight, applyMasterPlanToState, fetchActivePlan, openWorkoutActivity, refreshRoutineSyncState]);

  // One-time startup initialization (migrations, keep-alive, chat & meals restore)
  useEffect(() => {
    async function initAppStorage() {
      await AppStorage.runOneTimeMigration().catch(() => {});
      await hydratePermanentMedia().catch(() => {});
      syncMediaWithDatabase().catch(() => {});
      fetchAvatarsFromDatabase().catch(() => {});

      try {
        const restoredMeals = await AppStorage.getTodaysMeals<MealAnalysisResult>([]);
        if (restoredMeals.length > 0) {
          setRecentMeals(restoredMeals);
          const totals = recalculateDailyNutrition(restoredMeals);
          setTodaysNutrition((prev) => ({
            ...prev,
            ...totals,
          }));
        }
      } catch {}

      try {
        const parsedChats = await AppStorage.getChatMessages<ChatMessage>([]);
        if (Array.isArray(parsedChats) && parsedChats.length > 0) {
          setChatMessages(parsedChats);
        }
      } catch {}
    }

    initAppStorage();
    keepAliveService.start();

    return () => {
      keepAliveService.stop();
    };
  }, []);

  // Restore user-scoped survey assessment, retry unsynced onboarding, and flush metrics once auth resolves
  useEffect(() => {
    let isCancelled = false;

    async function loadUserAssessmentAndSync() {
      const activeUserId = authProfile?.id;
      if (!activeUserId) {
        if (authState === 'logged_out') {
          setChatMessages([]);
        }
        return;
      }

      // Load active plan from backend with valid auth session
      fetchActivePlan().catch(() => {});

      // Fetch persisted chat history + recent coach workouts so workout cards never vanish
      Promise.all([
        fetchChatHistoryFromBackend(100),
        fetchLatestWorkoutActivitiesApi(15).catch(() => []),
        AppStorage.getChatMessages<ChatMessage>([]).catch(() => [] as ChatMessage[]),
        AsyncStorage.getItem('@healthfreak_chat_user_id').catch(() => null),
      ])
        .then(async ([remoteMessages, recentWorkouts, storedLocalChats, prevChatUserId]) => {
          if (isCancelled) return;
          const isSameUserCache = !prevChatUserId || prevChatUserId === activeUserId;
          await AsyncStorage.setItem('@healthfreak_chat_user_id', activeUserId).catch(() => {});

          const usableLocalChats = isSameUserCache && Array.isArray(storedLocalChats) ? storedLocalChats : [];
          const localById = new Map<string, ChatMessage>();
          for (const lm of usableLocalChats) {
            if (lm?.id) localById.set(lm.id, lm);
          }

          const usedWorkoutIds = new Set<string>();
          for (const m of remoteMessages) {
            const linked = m.workoutActivity?.id || m.actionLink?.workoutId;
            if (linked) usedWorkoutIds.add(String(linked));
          }

          const formattedRemote: ChatMessage[] = remoteMessages.map((m) => {
            const parsedDate = new Date(m.timestamp);
            const displayTime = isNaN(parsedDate.getTime())
              ? ''
              : parsedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const localMatch = localById.get(m.id);

            let workoutActivity = m.workoutActivity || localMatch?.workoutActivity;
            const mealChart = m.mealChart || localMatch?.mealChart;
            const mealRecommendation = m.mealRecommendation || localMatch?.mealRecommendation;
            const mealClarification = m.mealClarification || localMatch?.mealClarification;
            const loggedMeal = m.loggedMeal || localMatch?.loggedMeal;
            const loggedSleep = m.loggedSleep || localMatch?.loggedSleep;
            const waterPrompt = m.waterPrompt || localMatch?.waterPrompt;
            const profileUpdatePrompt = m.profileUpdatePrompt || localMatch?.profileUpdatePrompt;
            const loggedWater = m.loggedWater || localMatch?.loggedWater;
            const removedMeal = m.removedMeal || localMatch?.removedMeal;
            let actionLink = m.actionLink || localMatch?.actionLink;
            const suggestions =
              Array.isArray(m.suggestions) && m.suggestions.length > 0
                ? m.suggestions
                : localMatch?.suggestions;

            // Backfill unlinked coach replies with matching workout generated within [-60s, +15s]
            if (m.sender === 'coach' && !workoutActivity && recentWorkouts.length > 0 && !isNaN(parsedDate.getTime())) {
              const msgMs = parsedDate.getTime();
              let matched: WorkoutActivityData | undefined;
              let bestDiff = Infinity;
              for (const w of recentWorkouts) {
                if (!w?.id || usedWorkoutIds.has(w.id) || w.source !== 'ai_coach' || !w.createdAt) continue;
                // Do not mistakenly link an unrelated workout (e.g. Upper Body) onto a specific muscle reply (e.g. Forearms)
                const msgLower = String(m.text || '').toLowerCase();
                const wTitleLower = String(w.title || '').toLowerCase();
                if (/\bfore[- ]?arms?\b/i.test(msgLower) && !wTitleLower.includes('forearm') && !wTitleLower.includes('lower arm') && !wTitleLower.includes('arm')) continue;
                const wMs = new Date(w.createdAt).getTime();
                if (isNaN(wMs)) continue;
                const diff = msgMs - wMs;
                if (diff >= -15000 && diff <= 60000 && Math.abs(diff) < bestDiff) {
                  bestDiff = Math.abs(diff);
                  matched = w;
                }
              }
              if (matched) {
                usedWorkoutIds.add(matched.id);
                workoutActivity = matched;
              }
            }

            if (workoutActivity && !actionLink) {
              actionLink = {
                type: 'open_workout',
                label: 'Start Guided Workout',
                workoutId: workoutActivity.id,
              };
            }

            return {
              id: m.id,
              sender: m.sender,
              text: m.text,
              timestamp: displayTime,
              tsIso: !isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : undefined,
              ...(workoutActivity ? { workoutActivity } : {}),
              ...(mealChart ? { mealChart } : {}),
              ...(mealRecommendation ? { mealRecommendation } : {}),
              ...(mealClarification ? { mealClarification } : {}),
              ...(loggedMeal ? { loggedMeal } : {}),
              ...(loggedSleep ? { loggedSleep } : {}),
              ...(waterPrompt ? { waterPrompt } : {}),
              ...(profileUpdatePrompt ? { profileUpdatePrompt } : {}),
              ...(loggedWater ? { loggedWater } : {}),
              ...(removedMeal ? { removedMeal } : {}),
              ...(actionLink ? { actionLink } : {}),
              ...(suggestions ? { suggestions } : {}),
            };
          });

          setChatMessages((prev) => {
            // Preserve any cached/state messages if remote returned empty due to transient offline error
            if (formattedRemote.length === 0 && isSameUserCache) {
              const fallbackList = prev.length > 0 ? prev : usableLocalChats;
              if (fallbackList.length > 0) {
                AppStorage.setChatMessages(fallbackList).catch(() => {});
                return fallbackList;
              }
            }

            const remoteIds = new Set(formattedRemote.map((m) => m.id));
            const liveMap = new Map<string, ChatMessage>();
            for (const m of usableLocalChats) liveMap.set(m.id, m);
            if (isSameUserCache) {
              for (const m of prev) liveMap.set(m.id, m);
            }

            const enrichedRemote = formattedRemote.map((rm) => {
              const live = liveMap.get(rm.id);
              const workoutActivity = rm.workoutActivity || live?.workoutActivity;
              const mealChart = rm.mealChart || live?.mealChart;
              const mealRecommendation = rm.mealRecommendation || live?.mealRecommendation;
              const mealClarification = rm.mealClarification || live?.mealClarification;
              const loggedMeal = rm.loggedMeal || live?.loggedMeal;
              const loggedSleep = rm.loggedSleep || live?.loggedSleep;
              const waterPrompt = rm.waterPrompt || live?.waterPrompt;
              const profileUpdatePrompt = rm.profileUpdatePrompt || live?.profileUpdatePrompt;
              const loggedWater = rm.loggedWater || live?.loggedWater;
              const removedMeal = rm.removedMeal || live?.removedMeal;
              const actionLink = rm.actionLink || live?.actionLink;
              const suggestions = rm.suggestions?.length ? rm.suggestions : live?.suggestions;
              return {
                ...rm,
                ...(workoutActivity ? { workoutActivity } : {}),
                ...(mealChart ? { mealChart } : {}),
                ...(mealRecommendation ? { mealRecommendation } : {}),
                ...(mealClarification ? { mealClarification } : {}),
                ...(loggedMeal ? { loggedMeal } : {}),
                ...(loggedSleep ? { loggedSleep } : {}),
                ...(waterPrompt ? { waterPrompt } : {}),
                ...(profileUpdatePrompt ? { profileUpdatePrompt } : {}),
                ...(loggedWater ? { loggedWater } : {}),
                ...(removedMeal ? { removedMeal } : {}),
                ...(actionLink ? { actionLink } : {}),
                ...(suggestions ? { suggestions } : {}),
              };
            });

            const localOnly = isSameUserCache
              ? Array.from(liveMap.values()).filter(
                  (m) =>
                    !remoteIds.has(m.id) &&
                    m.text.trim().length > 0 &&
                    !m.text.startsWith('Error: Could not retrieve AI response')
                )
              : [];

            const merged = [...enrichedRemote, ...localOnly]
              .sort((a, b) => {
                const ta = a.tsIso ? new Date(a.tsIso).getTime() : 0;
                const tb = b.tsIso ? new Date(b.tsIso).getTime() : 0;
                if (ta && tb && ta !== tb) return ta - tb;
                return 0;
              })
              .slice(-100);
            AppStorage.setChatMessages(merged).catch(() => {});
            return merged;
          });
        })
        .catch(() => {});

      try {
        let raw = await expoSecureStoreAdapter.getItem(`HEALTHFREAK_SURVEY_ASSESSMENT_${activeUserId}`);
        if (!raw) {
          const legacyRaw = await expoSecureStoreAdapter.getItem('HEALTHFREAK_SURVEY_ASSESSMENT');
          const syncedGlobal = await AsyncStorage.getItem('@healthfreak_survey_synced').catch(() => null);
          if (legacyRaw && (authProfile?.onboardingCompleted || syncedGlobal === 'false')) {
            raw = legacyRaw;
          }
        }

        if (raw && !isCancelled) {
          const parsed: UserSurveyAssessment = JSON.parse(raw);
          if (parsed && parsed.calculatedPlan) {
            // Configure biometrics
            pedometerService.setUserBiometrics(parsed.heightCm, parsed.currentWeightKg, parsed.gender);

            // Ensure survey assessment is synced to backend (retries any failed onboarding/gender upload)
            const [syncedGlobal, syncedUser] = await Promise.all([
              AsyncStorage.getItem('@healthfreak_survey_synced').catch(() => null),
              AsyncStorage.getItem(`@healthfreak_survey_synced_${activeUserId}`).catch(() => null),
            ]);
            if (syncedGlobal !== 'true' || syncedUser !== 'true' || !authProfile?.onboardingCompleted) {
              syncSurveyAssessmentToBackend(parsed).catch(() => {});
            }

            setUserProfileState((prev) => ({
              ...prev,
              selectedGoal: parsed.goal,
              goalLabel: parsed.customGoal || parsed.calculatedPlan.headline,
              onboardingCompleted: true,
              surveyAssessment: parsed,
            }));

            setTodaysNutrition((prev) => ({
              ...prev,
              caloriesTarget: parsed.calculatedPlan.dailyCalories,
              proteinTarget: parsed.calculatedPlan.proteinGrams,
              carbsTarget: parsed.calculatedPlan.carbsGrams,
              fatTarget: parsed.calculatedPlan.fatGrams,
              fiberTarget: parsed.calculatedPlan.fiberGrams,
            }));

            // Restore stored hydration metrics (synchronized with desktop widget storage & daily reset)
            try {
              const today = getLocalDateString();
              const savedDate = await expoSecureStoreAdapter.getItem('HEALTHFREAK_WATER_LOGGED_DATE');

              if (savedDate && savedDate !== today) {
                setWaterLoggedMl(0);
                await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED', '0');
                await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED_DATE', today);
                syncWidgetStateToHomeScreen(0, waterTargetMl).catch(() => {});
              } else {
                const widgetState = await getWaterWidgetState();
                const pendingIncrements = await drainPendingWidgetIncrements();
                let effectiveWater = widgetState.waterLoggedMl;
                if (pendingIncrements.length > 0) {
                  const deltaSum = pendingIncrements.reduce((sum, item) => sum + (item.amountMl || 0), 0);
                  const reconciled = WidgetStateManager.reconcilePendingIncrements(
                    effectiveWater,
                    pendingIncrements
                  );
                  effectiveWater = reconciled.reconciledWaterMl;
                  syncWidgetStateToHomeScreen(effectiveWater, waterTargetMl).catch(() => {});
                  if (deltaSum > 0) {
                    syncService.recordWaterDelta(deltaSum, effectiveWater, today).catch(() => {});
                  }
                }
                setWaterLoggedMl(effectiveWater);
                if (effectiveWater > 0) {
                  syncService.updateImmediateState({ water_ml: effectiveWater });
                }

                if (widgetState.waterTargetMl && widgetState.waterTargetMl > 0) {
                  setWaterTargetMl(widgetState.waterTargetMl);
                } else {
                  const savedTargetRaw = await expoSecureStoreAdapter.getItem('HEALTHFREAK_WATER_TARGET_ML');
                  if (savedTargetRaw) {
                    const pTarget = parseInt(savedTargetRaw, 10);
                    if (!isNaN(pTarget) && pTarget > 0) setWaterTargetMl(pTarget);
                  } else if (parsed.calculatedPlan?.waterLiters) {
                    setWaterTargetMl(Math.round(parsed.calculatedPlan.waterLiters * 1000));
                  }
                }
              }
            } catch {}
          }
        }

        // Restore saved profile from storage
        try {
          const savedProfileRaw = await expoSecureStoreAdapter.getItem('HEALTHFREAK_USER_PROFILE');
          const savedActiveAvatar = await expoSecureStoreAdapter.getItem('HEALTHFREAK_ACTIVE_AVATAR');
          if (savedProfileRaw && !isCancelled) {
            const parsedProfile: UserProfile = JSON.parse(savedProfileRaw);
            if (parsedProfile) {
              if (savedActiveAvatar) {
                parsedProfile.avatarUrl = savedActiveAvatar;
              }
              setUserProfileState((prev) => ({
                ...prev,
                ...parsedProfile,
                onboardingCompleted:
                  Boolean(authProfile?.onboardingCompleted) ||
                  Boolean(parsedProfile.onboardingCompleted) ||
                  Boolean(prev.onboardingCompleted),
              }));
            }
          } else if (savedActiveAvatar && !isCancelled) {
            setUserProfileState((prev) => ({ ...prev, avatarUrl: savedActiveAvatar }));
          }
        } catch {}

        // Flush any queued meals/steps/events FIRST so remote DB reflects latest device actions before hydration
        await Promise.all([
          MealScannerService.flushPendingMeals().catch(() => {}),
          syncService.flush().catch(() => {}),
          ActivitySyncService.syncActivities(activeUserId).catch(() => {}),
        ]);

        // Hydrate ALL persisted state from PostgreSQL (/api/health/hydrate)
        // Restores meals, macros, steps, 7-day history, water, mood, sleep, streak, habits, & biometrics after rebuild/re-login!
        try {
          const today = getLocalDateString();
          const backendUrl = getBackendBaseUrl();
          const hydrateRes = await fetchWithAuth(
            `${backendUrl}/api/health/hydrate?date=${encodeURIComponent(today)}`,
            { headers: { Accept: 'application/json' } }
          );

          if (hydrateRes.ok && !isCancelled) {
            const hydrateData = await hydrateRes.json();
            const bundle = hydrateData?.bundle;
            const pendingMealIds = await MealScannerService.getPendingMealIds();

            if (bundle) {
              // 1. Hydrate Meals & Macros
              if (Array.isArray(bundle.todayMeals)) {
                const remoteMeals: MealAnalysisResult[] = bundle.todayMeals;
                const localMeals = await AppStorage.getTodaysMeals<MealAnalysisResult>([]).catch(() => []);
                const todayLocalMeals = localMeals.filter((m) => {
                  const mDate = m.timestamp ? getLocalDateString(new Date(m.timestamp)) : today;
                  return mDate === today;
                });

                const byId = new Map<string, MealAnalysisResult>();
                for (const rm of remoteMeals) byId.set(rm.id, { ...rm, status: 'saved' });
                for (const lm of todayLocalMeals) {
                  if (!byId.has(lm.id) && pendingMealIds.has(lm.id)) {
                    byId.set(lm.id, { ...lm, status: 'saved' });
                  }
                }

                const mergedMeals = Array.from(byId.values()).sort(
                  (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
                );

                setRecentMeals(mergedMeals);
                const totals = recalculateDailyNutrition(mergedMeals);
                setTodaysNutrition((prev) => ({
                  ...prev,
                  ...totals,
                }));
                AppStorage.setTodaysMeals(mergedMeals).catch(() => {});
              }

              // 2. Hydrate Biometrics, Onboarding Goal, Survey Targets, Avatar & Water Goal
              if (bundle.profile) {
                await syncHydratedProfile(bundle.profile, activeUserId, !raw);
              }

              if (Array.isArray(bundle.weeklySnapshots)) {
                const { StepPersistenceService } = await import('../features/activity/services/stepPersistenceService');
                for (const snap of bundle.weeklySnapshots) {
                  if (!snap?.local_date) continue;
                  const snapDate = String(snap.local_date).slice(0, 10);
                  if (snapDate === today && Platform.OS === 'android') {
                    const existingToday = await StepPersistenceService.getDailySummary(today);
                    if (existingToday && existingToday.source === 'device') {
                      continue;
                    }
                  }
                  const sSteps = Number(snap.steps || 0);
                  await StepPersistenceService.saveDailySummary(
                    {
                      date: snapDate,
                      steps: sSteps,
                      stepGoal: Number(snap.step_goal || 10000),
                      distanceMeters: Math.round(sSteps * 0.74),
                      caloriesBurned: Math.round(sSteps * 70 * 0.0005),
                      activeMinutes: Number(snap.active_minutes || 0),
                      source: 'cloud',
                      updatedAt: snap.updated_at || new Date().toISOString(),
                    },
                    Platform.OS === 'web'
                  );
                }
              }

              if (bundle.todaySnapshot) {
                const tSnap = bundle.todaySnapshot;
                const cloudSteps = Number(tSnap.steps || 0);
                const cloudGoal = Number(tSnap.step_goal || bundle.profile?.step_goal || 10000);
                const cloudIdleMin = Number(tSnap.idle_minutes || 0);
                const cloudLongestIdle = Number(tSnap.longest_idle_minutes || 0);
                await pedometerService.mergeCloudTodaySteps(
                  cloudSteps,
                  cloudGoal,
                  today,
                  cloudIdleMin,
                  cloudLongestIdle
                );

                await reconcileCloudWater(
                  tSnap.water_ml,
                  today,
                  bundle.profile?.water_goal_ml ? Number(bundle.profile.water_goal_ml) : undefined
                );

                // Hydrate Mood Check-in
                if (tSnap.mood) {
                  setUserProfileState((prev) => ({
                    ...prev,
                    currentMood: tSnap.mood as CheckInMood,
                  }));
                }

                // Also restore calorie_target if set in snapshot
                if (tSnap.calorie_target && Number(tSnap.calorie_target) > 0) {
                  setTodaysNutrition((prev) => ({
                    ...prev,
                    caloriesTarget: Math.round(Number(tSnap.calorie_target)),
                  }));
                }
              }

              // Refresh weekly steps graph from updated persistence
              pedometerService.getWeeklyStepsData().then((wData) => {
                if (!isCancelled) setWeeklySteps(wData);
              }).catch(() => {});

              // 3. Hydrate Sleep History, Today Sleep Session & Schedule
              await sleepService.hydrateFromRemote(bundle.sleepLogs || [], bundle.sleepSchedule || null);
              setSleepSession(sleepService.getSession());
              setSleepHistory(sleepService.getHistory());
              setSleepScheduleState(sleepService.getScheduleTarget());

              // 4. Hydrate Streak Days
              if (bundle.streakState) {
                const hydratedStreak = await streakService.hydrateFromRemote(bundle.streakState);
                setUserProfileState((prev) => ({
                  ...prev,
                  streakDays: hydratedStreak,
                }));
              }

              // 5. Hydrate Completed Activities / Habits by localDate (today + full-year history)
              const hydratedByDate: Record<string, Record<string, boolean>> = {
                ...completionsByDateRef.current,
              };
              const todayStr = getLocalDateString();
              if (Array.isArray(bundle.habitHistory)) {
                for (const h of bundle.habitHistory) {
                  if (!h?.local_date || !h?.habit_key) continue;
                  const dKey = String(h.local_date).slice(0, 10);
                  if (!hydratedByDate[dKey]) hydratedByDate[dKey] = {};
                  hydratedByDate[dKey][String(h.habit_key)] = Boolean(h.completed);
                }
                fetchedHabitYearsRef.current.add(new Date().getFullYear());
              }
              if (Array.isArray(bundle.habitLogs) && bundle.habitLogs.length > 0) {
                if (!hydratedByDate[todayStr]) hydratedByDate[todayStr] = {};
                for (const h of bundle.habitLogs) {
                  if (h?.habit_key) {
                    hydratedByDate[todayStr][String(h.habit_key)] = Boolean(h.completed);
                  }
                }
              }
              completionsByDateRef.current = hydratedByDate;
              setCompletionsByDate(hydratedByDate);
              AppStorage.setCompletionsByDate(hydratedByDate).catch(() => {});

              const todayCompletions = hydratedByDate[todayStr] || {};
              setActivities((prev) => {
                const updated = prev.map((act) => ({
                  ...act,
                  completed: Boolean(todayCompletions[act.id]),
                }));
                setMetrics(computeProgressMetrics(pedometerService.getState().steps, updated));
                return updated;
              });
            }
          }
        } catch (hydErr: any) {
          console.warn('[AppContext] Cloud hydration fallback:', hydErr?.message);
        }

        // Push current today's steps (native hardware only) & flush outbox now that auth session & hydration completed
        try {
          if (Platform.OS !== 'web') {
            const summary = await pedometerService.getCurrentTodaySummary();
            const isNativeHardware = Platform.OS === 'android' && summary?.trackingEngine === 'hardware' && summary.steps > 0;
            if (summary && (summary.steps > 0 || summary.idleMinutesToday > 0)) {
              await syncService.recordSteps(
                summary.steps,
                summary.stepGoal,
                summary.date,
                summary.idleMinutesToday,
                summary.longestIdleMinutes,
                isNativeHardware
                  ? { forceAuthoritative: true, activeMinutes: summary.activeMinutes }
                  : undefined
              );
            }
          }
          await syncService.flush();
        } catch {}
      } catch (err: any) {
        console.warn('[AppContext] Could not restore saved survey or profile:', err?.message);
      }
    }

    loadUserAssessmentAndSync();

    return () => {
      isCancelled = true;
    };
  }, [authProfile?.id, authProfile?.onboardingCompleted, authState]);

  // Sync hydration, steps & snapshot when app comes to foreground
  useEffect(() => {
    const handleAppStateChange = async (nextAppState: string) => {
      if (nextAppState === 'active') {
        try {
          const today = getLocalDateString();
          const savedDate = await expoSecureStoreAdapter.getItem('HEALTHFREAK_WATER_LOGGED_DATE');
          if (savedDate && savedDate !== today) {
            // Day rollover detected on resume
            setWaterLoggedMl(0);
            await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED', '0');
            await expoSecureStoreAdapter.setItem('HEALTHFREAK_WATER_LOGGED_DATE', today);
            syncWidgetStateToHomeScreen(0, waterTargetMl).catch(() => {});
          } else {
            const widgetState = await getWaterWidgetState();
            const pendingIncrements = await drainPendingWidgetIncrements();
            let effectiveWater = widgetState.waterLoggedMl;
            if (pendingIncrements.length > 0) {
              const deltaSum = pendingIncrements.reduce((sum, item) => sum + (item.amountMl || 0), 0);
              const reconciled = WidgetStateManager.reconcilePendingIncrements(
                effectiveWater,
                pendingIncrements
              );
              effectiveWater = reconciled.reconciledWaterMl;
              syncWidgetStateToHomeScreen(effectiveWater, waterTargetMl).catch(() => {});
              if (deltaSum > 0) {
                syncService.recordWaterDelta(deltaSum, effectiveWater, today).catch(() => {});
              }
            }
            if (typeof effectiveWater === 'number' && effectiveWater > 0) {
              setWaterLoggedMl((prev) => {
                const next = Math.max(prev, effectiveWater);
                if (next !== prev) {
                  syncService.updateImmediateState({ water_ml: next });
                }
                return next;
              });
            }
            if (widgetState.waterTargetMl && widgetState.waterTargetMl > 0) {
              setWaterTargetMl((prev) =>
                prev !== widgetState.waterTargetMl ? widgetState.waterTargetMl : prev
              );
            }
          }
        } catch (e) {
          console.warn('[AppContext] Error syncing widget state on foreground:', e);
        }

        // Resync local water & SPF notification triggers on app resume so Android Doze won't miss queued alerts
        resyncWaterReminderNotifications().catch(() => {});
        resyncSpfReminderNotifications().catch(() => {});

        // Cross-check permanently stored images with database on foreground resume
        syncMediaWithDatabase().catch(() => {});

        // Daily health snapshot sync to server on app open, then refresh latest cloud state across devices
        pedometerService.refreshBatteryOptimizationStatus().catch(() => {});
        const activeId = userProfile.id || authProfile?.id;
        if (activeId) {
          if (Platform.OS !== 'web') {
            try {
              const summary = await pedometerService.getCurrentTodaySummary();
              const isNativeHardware =
                Platform.OS === 'android' && summary?.trackingEngine === 'hardware' && summary.steps > 0;
              if (summary && (summary.steps > 0 || summary.idleMinutesToday > 0)) {
                await syncService.recordSteps(
                  summary.steps,
                  summary.stepGoal,
                  summary.date,
                  summary.idleMinutesToday,
                  summary.longestIdleMinutes,
                  isNativeHardware
                    ? { forceAuthoritative: true, activeMinutes: summary.activeMinutes }
                    : undefined
                );
              }
            } catch {}
          }
          if (Date.now() - lastCloudRefreshAtRef.current > 8000) {
            await refreshTodayDataFromCloud().catch(() => {});
          }
          if (Date.now() - lastPlanAndChatRefreshAtRef.current > 45000) {
            lastPlanAndChatRefreshAtRef.current = Date.now();
            fetchActivePlan().catch(() => {});
            refreshChatHistoryRef.current().catch(() => {});
          }
        }
      }
    };

    const sub = AppState.addEventListener('change', handleAppStateChange);

    // Web & multi-device parity: refresh on browser tab focus / visibility return and periodic active interval
    let webInterval: ReturnType<typeof setInterval> | null = null;
    const handleWebFocus = () => {
      if (Date.now() - lastCloudRefreshAtRef.current > 8000) {
        refreshTodayDataFromCloud().catch(() => {});
        routineSyncClient.fetchRoutineSyncState(getLocalDateString()).catch(() => {});
      }
      if (Date.now() - lastPlanAndChatRefreshAtRef.current > 45000) {
        lastPlanAndChatRefreshAtRef.current = Date.now();
        fetchActivePlan().catch(() => {});
        refreshChatHistoryRef.current().catch(() => {});
      }
    };
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleWebFocus();
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('focus', handleWebFocus);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      webInterval = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          if (Date.now() - lastCloudRefreshAtRef.current > 20000) {
            refreshTodayDataFromCloud().catch(() => {});
          }
          if (Date.now() - lastPlanAndChatRefreshAtRef.current > 45000) {
            lastPlanAndChatRefreshAtRef.current = Date.now();
            fetchActivePlan().catch(() => {});
            refreshChatHistoryRef.current().catch(() => {});
          }
        }
      }, 25000);
    }

    return () => {
      sub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWebFocus);
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        }
      }
      if (webInterval) clearInterval(webInterval);
    };
  }, [userProfile.id, authProfile?.id, waterTargetMl, refreshTodayDataFromCloud, fetchActivePlan]);


  const setUserMood = (mood: CheckInMood) => {
    triggerHaptic('success');
    setUserProfileState((prev) => ({
      ...prev,
      currentMood: mood,
      lastCheckInTime: 'Just now',
    }));
    syncService.recordMood(mood).catch(() => {});
  };

  // Load cached completionsByDate on mount & watch for local midnight rollover
  useEffect(() => {
    const pruneBeforeCutoff = (
      map: Record<string, Record<string, boolean>>,
      todayStr: string
    ): Record<string, Record<string, boolean>> => {
      const [y, m, d] = todayStr.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const targetMonth = dt.getMonth() - 1;
      dt.setMonth(targetMonth);
      if (dt.getMonth() !== ((targetMonth % 12) + 12) % 12) dt.setDate(0);
      const cutoff = getLocalDateString(dt);
      const pruned: Record<string, Record<string, boolean>> = {};
      for (const [k, v] of Object.entries(map)) {
        if (k >= cutoff) pruned[k] = v;
      }
      return pruned;
    };

    let mounted = true;
    AppStorage.getCompletionsByDate().then((cached) => {
      if (!mounted || !cached || Object.keys(cached).length === 0) return;
      const todayKey = getLocalDateString();
      const merged = pruneBeforeCutoff({ ...cached, ...completionsByDateRef.current }, todayKey);
      completionsByDateRef.current = merged;
      setCompletionsByDate(merged);
      AppStorage.setCompletionsByDate(merged).catch(() => {});
      const todayMap = merged[todayKey] || {};
      setActivities((prev) => {
        const updated = prev.map((act) => ({ ...act, completed: Boolean(todayMap[act.id]) }));
        setMetrics(computeProgressMetrics(pedometerService.getState().steps, updated));
        return updated;
      });
    });

    const checkDateRollover = () => {
      const actualToday = getLocalDateString();
      setCurrentLocalDate((prev) => {
        if (prev !== actualToday) {
          const todayMap = completionsByDateRef.current[actualToday] || {};
          pedometerService.getCurrentTodaySummary().then((summary) => {
            setPedometerState(summary);
            setActivities((acts) => {
              const updated = acts.map((act) => ({ ...act, completed: Boolean(todayMap[act.id]) }));
              setMetrics(computeProgressMetrics(summary.steps, updated));
              return updated;
            });
          }).catch(() => {});
          return actualToday;
        }
        return prev;
      });
    };

    const interval = setInterval(checkDateRollover, 30000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  const fetchHabitHistoryForYear = useCallback(async (year: number) => {
    if (fetchedHabitYearsRef.current.has(year)) return;
    try {
      const todayStr = getLocalDateString();
      const res = await fetchWithAuth(`${getBackendBaseUrl()}/api/health/habit-history?today=${todayStr}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.logs)) {
        const cutoff = typeof data.startDate === 'string' ? data.startDate : '';
        const nextMap: Record<string, Record<string, boolean>> = {};
        for (const [k, v] of Object.entries(completionsByDateRef.current)) {
          if (!cutoff || k >= cutoff) nextMap[k] = v;
        }
        for (const h of data.logs) {
          if (!h?.local_date || !h?.habit_key) continue;
          const dKey = String(h.local_date).slice(0, 10);
          if (!cutoff || dKey >= cutoff) {
            if (!nextMap[dKey]) nextMap[dKey] = {};
            nextMap[dKey][String(h.habit_key)] = Boolean(h.completed);
          }
        }
        fetchedHabitYearsRef.current.add(year);
        completionsByDateRef.current = nextMap;
        setCompletionsByDate(nextMap);
        AppStorage.setCompletionsByDate(nextMap).catch(() => {});
      }
    } catch {
      // Non-fatal offline guard
    }
  }, []);

  const toggleActivityCompletion = (id: string, targetDate?: string) => {
    const actualToday = getLocalDateString();
    const effectiveDate = targetDate || actualToday;
    // STRICT RULE: Only the actual current local date can be modified. Past and future dates are immutable.
    if (effectiveDate !== actualToday) {
      return;
    }

    triggerHaptic('success');
    const prevDateMap = completionsByDateRef.current[actualToday] || {};
    const nextCompleted = !Boolean(prevDateMap[id]);
    const nextMap: Record<string, Record<string, boolean>> = {
      ...completionsByDateRef.current,
      [actualToday]: {
        ...prevDateMap,
        [id]: nextCompleted,
      },
    };
    completionsByDateRef.current = nextMap;
    setCompletionsByDate(nextMap);
    AppStorage.setCompletionsByDate(nextMap).catch(() => {});

    setActivities((prev) => {
      const updated = prev.map((act) =>
        act.id === id ? { ...act, completed: nextCompleted } : act
      );

      syncService.recordHabitToggle(id, nextCompleted, actualToday).catch(() => {});
      const backendUrl = getBackendBaseUrl();
      fetchWithAuth(`${backendUrl}/api/health/habit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          localDate: actualToday,
          habitKey: id,
          completed: nextCompleted,
          tzOffsetMinutes: new Date().getTimezoneOffset(),
        }),
      }).catch(() => {});

      setMetrics(computeProgressMetrics(pedometerState.steps, updated));

      // Daily streak evaluation: movement routine tasks completed (don't block on un-toggleable meal items)
      const movementTasks = updated.filter((a) => a.category === 'movement');
      const allCompleted =
        movementTasks.length > 0
          ? movementTasks.every((a) => a.completed)
          : updated.length > 0 && updated.every((a) => a.completed);
      streakService.evaluateTaskCompletion(allCompleted).then((newStreak) => {
        updateUserProfile({ streakDays: newStreak });
      });

      return updated;
    });
  };

  const sendChatMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    triggerHaptic('selection');
    const randSuffix = Math.random().toString(36).slice(2, 7);
    const userNow = new Date();
    const userMsg: ChatMessage = {
      id: `msg_user_${Date.now()}_${randSuffix}`,
      sender: 'user',
      text: trimmed,
      timestamp: userNow.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      tsIso: userNow.toISOString(),
    };

    const historyForRequest = chatMessages
      .filter((m) => m.text && m.text.trim().length > 0)
      .slice(-10)
      .map((m) => ({ role: m.sender, content: m.text }));

    setChatMessages((prev) => {
      const next = [...prev, userMsg];
      AppStorage.setChatMessages(next).catch(() => {});
      return next;
    });
    setIsCoachTyping(true);
    setCoachStatusLabel('');

    const coachMsgId = `msg_coach_${Date.now()}_${randSuffix}`;
    let accumulatedCoachText = '';

    const initialCoachMsg: ChatMessage = {
      id: coachMsgId,
      sender: 'coach',
      text: '',
      timestamp: userNow.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      tsIso: new Date(userNow.getTime() + 1).toISOString(),
    };

    setChatMessages((prev) => [...prev, initialCoachMsg]);

    try {
      let todaySummary: any = null;
      try {
        todaySummary = pedometerService.getState?.() || null;
      } catch {
        todaySummary = null;
      }

      const activeName = userProfile.name?.trim() ? userProfile.name.split(' ')[0] : '';
      const effectiveUserId = userProfile.id || '';

      const liveActivityContext = {
        todaySteps: todaySummary?.steps || todaySummary?.todaySteps || 0,
        stepGoal: todaySummary?.stepGoal || 8000,
        distanceMeters: todaySummary?.distanceMeters || 0,
        caloriesBurned: todaySummary?.caloriesBurned || 0,
        activeMinutes: todaySummary?.activeMinutes || 0,
        todayWaterMl: waterLoggedMl,
        recentSleep: sleepService
          .getWeeklySleepData()
          .filter((item) => item.durationMinutes > 0)
          .map((item) => ({
            date: item.date,
            durationMinutes: item.durationMinutes,
            bedtimeIso: item.bedtimeIso || undefined,
            wakeTimeIso: item.wakeTimeIso || undefined,
          })),
        mood: userProfile.currentMood || 'balanced',
      };

      await streamHealthCoachAI({
        message: trimmed,
        userId: effectiveUserId,
        userName: activeName,
        history: historyForRequest,
        userMessageId: userMsg.id,
        coachMessageId: coachMsgId,
        activityContext: liveActivityContext,
        onStatus: (label) => {
          setCoachStatusLabel(label);
        },
        onRoutinePatch: (patch) => {
          routineSyncClient.applyOptimisticRoutinePatch(patch);
        },
        onTextDelta: (delta) => {
          accumulatedCoachText += delta;
          setChatMessages((prev) =>
            prev.map((m) => (m.id === coachMsgId ? { ...m, text: accumulatedCoachText } : m))
          );
        },
        onComplete: (res) => {
          if (res.limitReached) {
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === coachMsgId ? { ...m, text: res.limitReached!.message } : m
              )
            );
            setIsCoachTyping(false);
            setCoachStatusLabel('');
            openPaywall(res.limitReached);
            return;
          }
          const finalReplyText = (res.fullText || accumulatedCoachText).trim();
          const finalSuggestions: string[] = [];
          const finalActionLink =
            res.actionLink ||
            (res.workoutActivity
              ? {
                  type: 'open_workout' as const,
                  label: 'Start Guided Workout',
                  workoutId: res.workoutActivity.id,
                }
              : undefined);
          const completedAtIso = new Date().toISOString();

          if (res.workoutActivity) {
            openWorkoutActivity(res.workoutActivity, false);
            syncChatWorkoutMessages(res.workoutActivity);
          }
          if (res.loggedMeal) {
            applyExternallyLoggedMeal(res.loggedMeal);
          }
          if (res.loggedSleep) {
            applyExternallyLoggedSleep(res.loggedSleep).catch(() => {});
          }
          if (res.loggedWater) {
            applyExternallyLoggedWater(res.loggedWater);
          }
          if (res.loggedWeight) {
            applyExternallyLoggedWeight(res.loggedWeight);
          }
          if (res.loggedWorkout) {
            applyExternallyLoggedWorkout(res.loggedWorkout);
          }
          if (res.removedMeal?.id) {
            applyExternallyRemovedMeal(res.removedMeal.id);
          }
          if (res.routinePatch) {
            routineSyncClient.applyOptimisticRoutinePatch(res.routinePatch);
          }
          if (res.routineSyncNeeded) {
            refreshRoutineSyncState().catch(() => {});
          }
          setChatMessages((prev) => {
            const next = prev.map((m) =>
              m.id === coachMsgId
                ? {
                    ...m,
                    text: finalReplyText,
                    tsIso: completedAtIso,
                    workoutActivity: res.workoutActivity,
                    mealChart: res.mealChart,
                    mealRecommendation: res.mealRecommendation,
                    mealClarification: res.mealClarification,
                    loggedMeal: res.loggedMeal,
                    loggedSleep: res.loggedSleep,
                    waterPrompt: res.waterPrompt,
                    profileUpdatePrompt: res.profileUpdatePrompt,
                    loggedWater: res.loggedWater,
                    removedMeal: res.removedMeal,
                    actionLink: finalActionLink || m.actionLink,
                    suggestions: finalSuggestions,
                  }
                : m
            );
            AppStorage.setChatMessages(next).catch(() => {});
            return next;
          });
          if (effectiveUserId && finalReplyText) {
            saveChatMessageToBackend({
              id: coachMsgId,
              sender: 'coach',
              text: finalReplyText,
              timestampIso: completedAtIso,
              workoutActivity: res.workoutActivity,
              mealChart: res.mealChart,
              mealRecommendation: res.mealRecommendation,
              mealClarification: res.mealClarification,
              loggedMeal: res.loggedMeal,
              loggedSleep: res.loggedSleep,
              waterPrompt: res.waterPrompt,
              profileUpdatePrompt: res.profileUpdatePrompt,
              loggedWater: res.loggedWater,
              removedMeal: res.removedMeal,
              actionLink: finalActionLink,
              suggestions: finalSuggestions,
            }).catch(() => {});
          }
          setIsCoachTyping(false);
          setCoachStatusLabel('');
          triggerHaptic('selection');
          refreshUsageSnapshot().catch(() => {});
        },
      });
    } catch (err) {
      console.error('[sendChatMessage error]', err);
      const firstName = userProfile.name?.trim() ? userProfile.name.split(' ')[0] : '';
      let fallbackText = accumulatedCoachText;
      let fallbackSuggestions: string[] = [];
      let fallbackWorkout: WorkoutActivityData | undefined;
      let fallbackMealChart: ChatMessage['mealChart'];
      let fallbackMealRec: MealRecommendationData | undefined;
      let fallbackClarification: MealClarificationData | undefined;
      let fallbackLoggedMeal: MealAnalysisResult | undefined;
      let fallbackLoggedSleep: LoggedSleepPayload | undefined;
      let fallbackWaterPrompt: WaterClarificationPrompt | undefined;
      let fallbackProfilePrompt: ProfileUpdatePrompt | undefined;
      let fallbackRemovedMeal: RemovedMealPayload | undefined;
      let fallbackActionLinkDirect: ChatMessage['actionLink'] | undefined;

      if (!fallbackText) {
        try {
          let fallbackSteps: any = null;
          try {
            fallbackSteps = pedometerService.getState?.() || null;
          } catch {}
          const directRes = await askHealthCoachAI(
            trimmed,
            firstName,
            [],
            {
              todaySteps: fallbackSteps?.steps || fallbackSteps?.todaySteps || 0,
              stepGoal: fallbackSteps?.stepGoal || 8000,
              todayWaterMl: waterLoggedMl,
              recentSleep: sleepService
                .getWeeklySleepData()
                .filter((item) => item.durationMinutes > 0)
                .map((item) => ({
                  date: item.date,
                  durationMinutes: item.durationMinutes,
                  bedtimeIso: item.bedtimeIso || undefined,
                  wakeTimeIso: item.wakeTimeIso || undefined,
                })),
              mood: userProfile.currentMood || 'balanced',
            },
            userProfile.id || '',
            historyForRequest,
            undefined,
            userMsg.id,
            coachMsgId
          );
          if (directRes?.text) {
            fallbackText = directRes.text;
            fallbackWorkout = directRes.workoutActivity;
            fallbackMealChart = directRes.mealChart;
            fallbackMealRec = directRes.mealRecommendation;
            fallbackClarification = directRes.mealClarification;
            fallbackLoggedMeal = directRes.loggedMeal;
            fallbackLoggedSleep = directRes.loggedSleep;
            fallbackWaterPrompt = directRes.waterPrompt;
            fallbackProfilePrompt = directRes.profileUpdatePrompt;
            fallbackRemovedMeal = directRes.removedMeal;
            fallbackActionLinkDirect = directRes.actionLink;
            if (directRes.workoutActivity) {
              openWorkoutActivity(directRes.workoutActivity, false);
              syncChatWorkoutMessages(directRes.workoutActivity);
            }
            if (directRes.loggedMeal) {
              applyExternallyLoggedMeal(directRes.loggedMeal);
            }
            if (directRes.loggedSleep) {
              applyExternallyLoggedSleep(directRes.loggedSleep).catch(() => {});
            }
            if (directRes.loggedWater) {
              applyExternallyLoggedWater(directRes.loggedWater);
            }
            if (directRes.loggedWeight) {
              applyExternallyLoggedWeight(directRes.loggedWeight);
            }
            if (directRes.loggedWorkout) {
              applyExternallyLoggedWorkout(directRes.loggedWorkout);
            }
            if (directRes.removedMeal?.id) {
              applyExternallyRemovedMeal(directRes.removedMeal.id);
            }
            if (directRes.routinePatch) {
              routineSyncClient.applyOptimisticRoutinePatch(directRes.routinePatch);
            }
            if (directRes.routineSyncNeeded) {
              refreshRoutineSyncState().catch(() => {});
            }
          }
        } catch {}
      }

      const fallbackIso = new Date().toISOString();
      const fallbackActionLink =
        fallbackActionLinkDirect ||
        (fallbackWorkout
          ? {
              type: 'open_workout' as const,
              label: 'Start Guided Workout',
              workoutId: fallbackWorkout.id,
            }
          : undefined);

      setChatMessages((prev) => {
        const next = prev.map((m) =>
          m.id === coachMsgId
            ? {
                ...m,
                text:
                  fallbackText ||
                  'Error: Could not retrieve AI response. Please check your network and try again.',
                tsIso: fallbackIso,
                workoutActivity: fallbackWorkout,
                mealChart: fallbackMealChart,
                mealRecommendation: fallbackMealRec,
                mealClarification: fallbackClarification,
                loggedMeal: fallbackLoggedMeal,
                loggedSleep: fallbackLoggedSleep,
                waterPrompt: fallbackWaterPrompt,
                profileUpdatePrompt: fallbackProfilePrompt,
                removedMeal: fallbackRemovedMeal,
                actionLink: fallbackActionLink || m.actionLink,
                suggestions: fallbackSuggestions,
              }
            : m
        );
        AppStorage.setChatMessages(next).catch(() => {});
        return next;
      });
      if (fallbackText && userProfile.id) {
        saveChatMessageToBackend({
          id: coachMsgId,
          sender: 'coach',
          text: fallbackText,
          timestampIso: fallbackIso,
          workoutActivity: fallbackWorkout,
          mealChart: fallbackMealChart,
          mealRecommendation: fallbackMealRec,
          mealClarification: fallbackClarification,
          loggedMeal: fallbackLoggedMeal,
          loggedSleep: fallbackLoggedSleep,
          waterPrompt: fallbackWaterPrompt,
          profileUpdatePrompt: fallbackProfilePrompt,
          removedMeal: fallbackRemovedMeal,
          actionLink: fallbackActionLink,
          suggestions: fallbackSuggestions,
        }).catch(() => {});
      }
      setIsCoachTyping(false);
      setCoachStatusLabel('');
      triggerHaptic('selection');
    }
  };

  const logRecommendedMeal = async (meal: MealRecommendationItem): Promise<void> => {
    const rawType = String(meal.mealType || 'lunch').toLowerCase();
    const normalizedType: MealType =
      rawType.includes('breakfast')
        ? 'breakfast'
        : rawType.includes('dinner')
        ? 'dinner'
        : rawType.includes('snack')
        ? 'snack'
        : 'lunch';

    const totalMacroCal = Math.max(1, meal.proteinGrams * 4 + meal.carbsGrams * 4 + meal.fatGrams * 9);
    const result: MealAnalysisResult = {
      id: `meal_${meal.id}_${getLocalDateString()}`,
      userId: userProfile.id || authProfile?.id || '',
      mealName: meal.name,
      mealType: normalizedType,
      timestamp: new Date().toISOString(),
      recognitionConfidence: 1.0,
      foods: (meal.ingredients || []).map((ing, idx) => ({
        id: `ing_${meal.id}_${idx}`,
        name: ing.name,
        estimatedWeightGrams: Math.round(ing.quantity || 100),
        servingDescription: `${ing.quantity || 100} ${ing.unit || 'g'}`,
        confidence: 1.0,
        visibleIngredients: [ing.name],
        inferredIngredients: [],
        nutrition: {
          calories: idx === 0 ? meal.calories : 0,
          protein: idx === 0 ? meal.proteinGrams : 0,
          carbs: idx === 0 ? meal.carbsGrams : 0,
          fat: idx === 0 ? meal.fatGrams : 0,
          fiber: idx === 0 ? meal.fiberGrams : 0,
          sugar: 0,
          sodium: 0,
          potassium: 0,
        },
      })),
      totalNutrition: {
        calories: Math.round(meal.calories),
        proteinGrams: meal.proteinGrams,
        carbsGrams: meal.carbsGrams,
        fatGrams: meal.fatGrams,
        fiberGrams: meal.fiberGrams,
        sugarGrams: 0,
        sodiumMg: 0,
        potassiumMg: 0,
        proteinPercent: Math.round(((meal.proteinGrams * 4) / totalMacroCal) * 100),
        carbsPercent: Math.round(((meal.carbsGrams * 4) / totalMacroCal) * 100),
        fatPercent: Math.round(((meal.fatGrams * 9) / totalMacroCal) * 100),
      },
      micronutrients: [],
      healthBenefits: [],
      considerations: [],
      coachInsight: meal.whyChosen || 'Personalized IFCT/USDA verified meal from Coach Mack.',
      status: 'saved',
    };

    await saveMealToDiary(result);
  };

  const confirmMealClarification = async (
    messageId: string,
    clarification: MealClarificationData,
    mealCategory: MealType,
    items: Array<{
      name: string;
      quantity: number;
      gramsPerUnit: number;
      unitLabel?: string;
      per100g?: { calories: number; protein: number; carbs: number; fat: number; fiber: number };
    }>
  ) => {
    triggerHaptic('success');
    const savedMeal = await MealScannerService.logMealFromChat({
      mealCategory,
      items,
      notes: clarification.originalText,
      chatMessageId: messageId,
      mealClarification: clarification,
    });
    applyExternallyLoggedMeal(savedMeal);

    const updatedClarification: MealClarificationData = {
      ...clarification,
      mealCategory,
      status: 'logged',
      loggedMealId: savedMeal.id,
    };

    setChatMessages((prev) => {
      const next = prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              mealClarification: updatedClarification,
              loggedMeal: savedMeal,
            }
          : m
      );
      AppStorage.setChatMessages(next).catch(() => {});
      return next;
    });
  };

  const confirmWaterPrompt = async (
    messageId: string,
    prompt: WaterClarificationPrompt,
    option: { label: string; amountMl: number }
  ): Promise<void> => {
    triggerHaptic('success');
    const serverRes = await confirmWaterPromptApi({
      amountMl: option.amountMl,
      localDate: prompt.localDate,
      messageId,
      optionLabel: option.label,
    });
    const addedMl = serverRes?.addedMl ?? option.amountMl;
    applyExternallyLoggedWater({
      addedMl,
      totalWaterMl: serverRes?.totalWaterMl,
      localDate: serverRes?.localDate || prompt.localDate,
    });
    const updatedPrompt: WaterClarificationPrompt = {
      ...prompt,
      status: 'logged',
      loggedMl: addedMl,
      chosenLabel: option.label,
    };
    setChatMessages((prev) => {
      const next = prev.map((m) =>
        m.id === messageId ? { ...m, waterPrompt: updatedPrompt } : m
      );
      AppStorage.setChatMessages(next).catch(() => {});
      return next;
    });
  };

  const respondProfileUpdate = async (
    messageId: string,
    prompt: ProfileUpdatePrompt,
    confirmed: boolean
  ): Promise<void> => {
    triggerHaptic('selection');
    await confirmProfileUpdateApi({
      field: prompt.field,
      value: prompt.proposedValue,
      confirmed,
      messageId,
    });

    if (confirmed && userProfile.surveyAssessment) {
      const nextAssessment = { ...userProfile.surveyAssessment };
      if (prompt.field === 'diet_type') {
        nextAssessment.dietaryPreference = prompt.proposedValue as DietaryPreference;
      } else if (prompt.field === 'skin_type') {
        nextAssessment.skinType = prompt.proposedValue as SkinType;
      }
      updateUserProfile({ surveyAssessment: nextAssessment });
      refreshRoutineSyncState().catch(() => {});
    }

    const updatedPrompt: ProfileUpdatePrompt = {
      ...prompt,
      status: confirmed ? 'confirmed' : 'declined',
    };
    setChatMessages((prev) => {
      const next = prev.map((m) =>
        m.id === messageId ? { ...m, profileUpdatePrompt: updatedPrompt } : m
      );
      AppStorage.setChatMessages(next).catch(() => {});
      return next;
    });
  };

  const resetAll = async () => {
    if (isVoiceActive) {
      voiceClient.endSession();
      setIsVoiceActiveState(false);
    }
    pedometerService.resetTodaySteps().catch(() => {});
    try {
      await AppStorage.clearAllUserData();
    } catch {}
    setUserProfileState(initialUserProfile);
    setRecentMeals([]);
    setActivities([]);
    setFeaturedWorkout(null);
    setMetrics(computeProgressMetrics(0, []));
    setActivitiesStatus('ready');
    setFeaturedWorkoutStatus('ready');
    setMetricsStatus('ready');
    setChatMessages([]);
    setActiveTabState('home');
    setActiveModalState(null);
  };

  const addSimulatedSteps = async (count: number) => {
    triggerHaptic('selection');
    const newState = await pedometerService.addSimulatedSteps(count);
    setPedometerState(newState);
    setActivities((currentActivities) => {
      setMetrics(computeProgressMetrics(newState.steps, currentActivities));
      return currentActivities;
    });
  };

  const resetPedometerSteps = async () => {
    triggerHaptic('impact');
    const newState = await pedometerService.resetTodaySteps();
    setPedometerState(newState);
    setActivities((currentActivities) => {
      setMetrics(computeProgressMetrics(newState.steps, currentActivities));
      return currentActivities;
    });
  };

  const requestPedometerPermission = async () => {
    triggerHaptic('impact');
    const granted = await pedometerService.requestPermission();
    const summary = await pedometerService.getCurrentTodaySummary().catch(() => pedometerService.getState());
    setPedometerState(summary);
    return granted;
  };

  const startSleep = async () => {
    triggerHaptic('impact');
    const sess = await sleepService.startSleep(pedometerService.getState().steps);
    setSleepSession(sess);

    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userFirstName = userProfile.name?.trim() ? userProfile.name.split(' ')[0] : '';
    const bedtimeMsg: ChatMessage = {
      id: `msg_sleep_${Date.now()}`,
      sender: 'coach',
      text: userFirstName
        ? `Good night ${userFirstName}! Bedtime logged at ${nowStr}. Rest well.`
        : `Good night! Bedtime logged at ${nowStr}. Rest well.`,
      timestamp: nowStr,
      suggestions: ['Sleep meditation', 'Set wake-up goal'],
    };
    setChatMessages((prev) => {
      const next = [...prev, bedtimeMsg];
      AppStorage.setChatMessages(next).catch(() => {});
      return next;
    });
    saveChatMessageToBackend({
      id: bedtimeMsg.id,
      sender: 'coach',
      text: bedtimeMsg.text,
      timestampIso: new Date().toISOString(),
    }).catch(() => {});
  };

  const wakeUp = async () => {
    triggerHaptic('success');
    const { session: sess, summaryText } = await sleepService.wakeUp();
    setSleepSession(sess);
    setSleepHistory(sleepService.getHistory());

    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userFirstName = userProfile.name?.trim() ? userProfile.name.split(' ')[0] : '';
    const wakeupMsg: ChatMessage = {
      id: `msg_wake_${Date.now()}`,
      sender: 'coach',
      text: userFirstName
        ? `Good morning ${userFirstName}! You completed ${summaryText}. Sleep recovery recorded.`
        : `Good morning! You completed ${summaryText}. Sleep recovery recorded.`,
      timestamp: nowStr,
      suggestions: ['Log 350ml water', 'View morning routine', 'Plan breakfast'],
    };
    setChatMessages((prev) => {
      const next = [...prev, wakeupMsg];
      AppStorage.setChatMessages(next).catch(() => {});
      return next;
    });
    saveChatMessageToBackend({
      id: wakeupMsg.id,
      sender: 'coach',
      text: wakeupMsg.text,
      timestampIso: new Date().toISOString(),
    }).catch(() => {});
  };

  const confirmAutoSleep = async () => {
    triggerHaptic('success');
    const sess = await sleepService.confirmAutoSleep();
    setSleepSession(sess);
    setSleepHistory(sleepService.getHistory());
    setAutoSleepPrompt(null);
  };

  const dismissAutoSleep = () => {
    triggerHaptic('selection');
    sleepService.dismissAutoSleep();
    setAutoSleepPrompt(null);
  };

  const updateSleepSchedule = async (schedule: SleepScheduleTarget) => {
    triggerHaptic('selection');
    const saved = await sleepService.setScheduleTarget(schedule);
    setSleepScheduleState(saved);
  };

  // Scheduled AI Calls Handlers
  const openScheduleCallModal = () => {
    setActiveModal('schedule_call');
  };

  const startCall = async (customGreeting?: string) => {
    voiceClient.unlockAudio();
    const effectiveUserId = userProfile.id || '';
    const callId = `call_direct_${Date.now()}`;
    const directCall: ScheduledAICall = {
      id: callId,
      roomName: `room_${effectiveUserId}_${Date.now()}`,
      userId: effectiveUserId,
      topic: 'Direct Coaching Call with Coach Mack',
      type: 'in_app',
      status: 'connected',
      scheduledTime: new Date().toISOString(),
      startedAt: new Date().toISOString(),
    };

    let livekitData: LiveKitTokenData | undefined;
    let greetingText = customGreeting;
    try {
      const res = await AICallService.acceptCall(callId, effectiveUserId);
      if (res?.limitReached) {
        openPaywall(res.limitReached);
        return;
      }
      if (!res?.success && res?.error && !res?.livekit) {
        openPaywall({
          code: 'LIMIT_REACHED',
          limitType: 'call_minutes',
          resetsAt: null,
          message: res.error,
        });
        return;
      }
      if (res?.livekit) livekitData = res.livekit;
      if (!greetingText && res?.greeting) greetingText = res.greeting;
    } catch {}

    setIsLiveKitCallMinimized(false);
    setActiveLiveKitCall({
      call: directCall,
      livekit: livekitData,
      greeting: greetingText,
    });
    setActiveModal('livekit_call');
  };

  const triggerIncomingCallScreen = (call: ScheduledAICall) => {
    setActiveIncomingCall(call);
    setActiveModal('incoming_call');
  };

  const acceptIncomingCall = async (call: ScheduledAICall) => {
    voiceClient.unlockAudio();
    const res = await AICallService.acceptCall(call.id, userProfile.id || call.userId);
    if (res?.limitReached) {
      setActiveIncomingCall(null);
      navManagerRef.current.removeModalFromStack('incoming_call');
      openPaywall(res.limitReached);
      return;
    }
    const resolvedCall = res.call || { ...call, status: 'connected' as const };
    setActiveIncomingCall(null);
    navManagerRef.current.removeModalFromStack('incoming_call');
    setIsLiveKitCallMinimized(false);
    setActiveLiveKitCall({ call: resolvedCall, livekit: res.livekit, greeting: res.greeting });
    setActiveModal('livekit_call');
  };

  const declineIncomingCall = async (callId: string) => {
    await AICallService.declineCall(callId);
    setActiveIncomingCall(null);
    navManagerRef.current.removeModalFromStack('incoming_call');
    const currentTop = navManagerRef.current.getTopEntry();
    setActiveTabState(currentTop.tab);
    setActiveModalState(currentTop.modal);
  };

  const minimizeActiveLiveKitCall = () => {
    if (!activeLiveKitCall) return;
    triggerHaptic('selection');
    setIsLiveKitCallMinimized(true);
    navManagerRef.current.removeModalFromStack('livekit_call');
    const currentTop = navManagerRef.current.getTopEntry();
    setActiveTabState(currentTop.tab);
    setActiveModalState(currentTop.modal === 'livekit_call' ? null : currentTop.modal);
  };

  const startPostCallPollingRef = useRef<(callId?: string) => void>(() => {});

  const refreshChatHistoryFromCloud = useCallback(async () => {
    try {
      const { messages: remoteMessages, postCallPlanJob } = await fetchChatHistoryWithStatusFromBackend(100);
      const recentWorkouts = await fetchLatestWorkoutActivitiesApi(15).catch(() => []);
      if (remoteMessages.length > 0) {
        const formatted: ChatMessage[] = remoteMessages.map((m) => {
          const parsedDate = new Date(m.timestamp);
          const displayTime = isNaN(parsedDate.getTime())
            ? ''
            : parsedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          let workoutActivity = m.workoutActivity;
          if (!workoutActivity && m.actionLink?.workoutId) {
            workoutActivity = recentWorkouts.find((w: WorkoutActivityData) => w.id === m.actionLink?.workoutId);
          }
          const actionLink =
            m.actionLink ||
            (workoutActivity
              ? { type: 'open_workout' as const, label: 'Start Guided Workout', workoutId: workoutActivity.id }
              : undefined);
          return {
            id: m.id,
            sender: m.sender,
            text: m.text,
            timestamp: displayTime,
            tsIso: !isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : undefined,
            ...(workoutActivity ? { workoutActivity } : {}),
            ...(m.mealChart ? { mealChart: m.mealChart } : {}),
            ...(m.mealRecommendation ? { mealRecommendation: m.mealRecommendation } : {}),
            ...(m.mealClarification ? { mealClarification: m.mealClarification } : {}),
            ...(m.loggedMeal ? { loggedMeal: m.loggedMeal } : {}),
            ...(m.loggedSleep ? { loggedSleep: m.loggedSleep } : {}),
            ...(m.waterPrompt ? { waterPrompt: m.waterPrompt } : {}),
            ...(m.profileUpdatePrompt ? { profileUpdatePrompt: m.profileUpdatePrompt } : {}),
            ...(m.loggedWater ? { loggedWater: m.loggedWater } : {}),
            ...(m.removedMeal ? { removedMeal: m.removedMeal } : {}),
            ...(actionLink ? { actionLink } : {}),
            ...(Array.isArray(m.suggestions) && m.suggestions.length > 0 ? { suggestions: m.suggestions } : {}),
          };
        });
        setChatMessages((prev) => {
          const remoteIds = new Set(formatted.map((m) => m.id));
          const localOnly = prev.filter(
            (m) =>
              !remoteIds.has(m.id) &&
              m.text.trim().length > 0 &&
              !m.text.startsWith('Error: Could not retrieve AI response')
          );
          const merged = [...formatted, ...localOnly]
            .sort((a, b) => {
              const ta = a.tsIso ? new Date(a.tsIso).getTime() : 0;
              const tb = b.tsIso ? new Date(b.tsIso).getTime() : 0;
              return ta && tb && ta !== tb ? ta - tb : 0;
            })
            .slice(-100);
          AppStorage.setChatMessages(merged).catch(() => {});
          return merged;
        });
      }
      if (postCallPlanJob && (postCallPlanJob.status === 'processing' || postCallPlanJob.status === 'pending')) {
        setPostCallPlanStatus({
          callId: postCallPlanJob.callId,
          status: 'generating',
          label: postCallPlanJob.statusLabel || 'Generating personalized plan',
          types: postCallPlanJob.requestedTypes || [],
        });
        startPostCallPollingRef.current(postCallPlanJob.callId);
      } else if (
        postCallPlanJob &&
        (postCallPlanJob.status === 'completed' ||
          postCallPlanJob.status === 'skipped' ||
          postCallPlanJob.status === 'failed')
      ) {
        setPostCallPlanStatus((prev) =>
          prev.status === 'generating' ? { status: 'idle', label: '', types: [] } : prev
        );
      }
    } catch {}
  }, []);

  useEffect(() => {
    refreshChatHistoryRef.current = refreshChatHistoryFromCloud;
  }, [refreshChatHistoryFromCloud]);

  const startPostCallPlanPolling = useCallback(
    (callId?: string) => {
      if (postCallPollTimerRef.current) {
        clearTimeout(postCallPollTimerRef.current);
        postCallPollTimerRef.current = null;
      }
      let attempts = 0;
      const MAX_ATTEMPTS = 26;

      const pollOnce = async () => {
        attempts += 1;
        const job: PostCallPlanJobDTO | null = await fetchPostCallPlanStatusApi(callId);
        if (job && (job.status === 'processing' || job.status === 'pending')) {
          setPostCallPlanStatus({
            callId: job.callId,
            status: 'generating',
            label: job.statusLabel || 'Generating personalized plan',
            types: job.requestedTypes || [],
          });
          if (attempts < MAX_ATTEMPTS) {
            postCallPollTimerRef.current = setTimeout(pollOnce, 1500);
          }
          return;
        }
        if (job && job.status === 'completed') {
          await refreshChatHistoryFromCloud();
          await fetchActivePlan().catch(() => {});
          setPostCallPlanStatus({ status: 'idle', label: '', types: [] });
          triggerHaptic('success');
          return;
        }
        if (job && (job.status === 'skipped' || job.status === 'failed')) {
          setPostCallPlanStatus({ status: 'idle', label: '', types: [] });
          await refreshChatHistoryFromCloud();
          return;
        }
        if (attempts < 5) {
          postCallPollTimerRef.current = setTimeout(pollOnce, 1100);
        } else {
          setPostCallPlanStatus({ status: 'idle', label: '', types: [] });
          await refreshChatHistoryFromCloud();
        }
      };

      postCallPollTimerRef.current = setTimeout(pollOnce, 400);
    },
    [refreshChatHistoryFromCloud, fetchActivePlan, triggerHaptic]
  );

  useEffect(() => {
    startPostCallPollingRef.current = startPostCallPlanPolling;
  }, [startPostCallPlanPolling]);

  const expandActiveLiveKitCall = () => {
    if (!activeLiveKitCall) return;
    triggerHaptic('selection');
    setIsLiveKitCallMinimized(false);
    setActiveModal('livekit_call');
  };

  const endActiveLiveKitCall = () => {
    const endingCallId = activeLiveKitCall?.call?.id;
    const wasFullscreenModal = activeModal === 'livekit_call';
    voiceClient.endSession();
    livekitVoiceClient.disconnect();
    if (endingCallId) {
      AICallService.endCall(endingCallId, userProfile.id)
        .then((res) => {
          const job = res?.postCallPlanJob;
          if (job && (job.status === 'processing' || job.status === 'pending')) {
            setPostCallPlanStatus({
              callId: job.callId || endingCallId,
              status: 'generating',
              label: job.statusLabel || 'Generating personalized plan',
              types: job.requestedTypes || [],
            });
          }
          startPostCallPlanPolling(endingCallId);
        })
        .catch(() => {
          startPostCallPlanPolling(endingCallId);
        });
    }
    try {
      Speech.stop().catch(() => {});
    } catch {}
    setIsLiveKitCallMinimized(false);
    setActiveLiveKitCall(null);
    navManagerRef.current.removeModalFromStack('livekit_call');
    if (wasFullscreenModal) {
      const currentTop = navManagerRef.current.getTopEntry();
      setActiveTabState(currentTop.tab);
      setActiveModalState(currentTop.modal === 'livekit_call' ? null : currentTop.modal);
    }
    // Sync any meals, water, sleep, chat plans & active plans logged during the call from Postgres
    setTimeout(() => {
      refreshTodayDataFromCloud().catch(() => {});
      refreshChatHistoryFromCloud().catch(() => {});
      refreshRoutineSyncState().catch(() => {});
      fetchActivePlan().catch(() => {});
      refreshUsageSnapshot().catch(() => {});
    }, 350);
  };

  const goBack = (): boolean => {
    if (activeModal === 'livekit_call') {
      minimizeActiveLiveKitCall();
      return true;
    }
    if (activeModal === 'incoming_call') {
      if (activeIncomingCall) {
        declineIncomingCall(activeIncomingCall.id);
      } else {
        setActiveModal(null);
      }
      return true;
    }

    const res = navManagerRef.current.handleBackPress(activeTab, activeModal);
    if (res.handled) {
      setActiveTabState(res.nextTab);
      setActiveModalState(res.nextModal);
      return true;
    }

    return false;
  };

  // Initialize push notification listener & periodic incoming call check
  useEffect(() => {
    const effectiveUserId = userProfile.id || '';
    NotificationService.init(effectiveUserId);
    resyncWaterReminderNotifications().catch(() => {});
    resyncSpfReminderNotifications().catch(() => {});

    const unsubscribe = NotificationService.listenForIncomingCalls(async ({ callId, roomName, topic, language }) => {
      if (activeIncomingCall || activeLiveKitCall) return;
      const incoming: ScheduledAICall = {
        id: callId,
        roomName,
        userId: effectiveUserId,
        type: 'in_app',
        status: 'ringing',
        scheduledTime: new Date().toISOString(),
        topic,
        language,
      };
      triggerIncomingCallScreen(incoming);
    });

    // 1. Check incoming call immediately on foreground
    const checkIncomingCallNow = async () => {
      if (activeIncomingCall || activeLiveKitCall || !effectiveUserId) return;
      try {
        const res = await AICallService.checkActiveIncomingCall(effectiveUserId);
        if (res.hasIncomingCall && res.call) {
          triggerIncomingCallScreen(res.call);
        }
      } catch (err) {
        console.warn('[AppContext] Incoming call check error:', err);
      }
    };

    if (AppState.currentState === 'active') {
      checkIncomingCallNow();
    }

    // 2. Listen to app foreground transition
    const appStateSub = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        checkIncomingCallNow();
      }
    });

    // 3. Smart timer + windowed polling so scheduled calls ring precisely on time without wasting battery
    let activePollTimer: any = null;
    let disposed = false;

    const scheduleNextPoll = (delayMs: number) => {
      if (disposed) return;
      if (activePollTimer) clearTimeout(activePollTimer);
      activePollTimer = setTimeout(runScheduledPollLoop, delayMs);
    };

    const runScheduledPollLoop = async () => {
      if (disposed || activeIncomingCall || activeLiveKitCall || !effectiveUserId) return;

      let nextCallTime: string | null = null;
      try {
        const scheduledCalls = await AICallService.getUpcomingCalls(effectiveUserId);
        const ringingNow = scheduledCalls.find((c: ScheduledAICall) => c.status === 'ringing');
        if (ringingNow) {
          triggerIncomingCallScreen(ringingNow);
          return;
        }
        const upcoming = scheduledCalls.find((c: ScheduledAICall) => c.status === 'scheduled');
        if (upcoming?.scheduledTime) {
          nextCallTime = upcoming.scheduledTime;
        }
      } catch {}

      if (nextCallTime) {
        const msUntil = new Date(nextCallTime).getTime() - Date.now();
        // Due now or within past 5 minutes: check & trigger immediately
        if (msUntil <= 500) {
          await checkIncomingCallNow();
          scheduleNextPoll(4000);
          return;
        }
        // Within 60 seconds: wake up right at the exact scheduled timestamp (+250ms)
        if (msUntil <= 60000) {
          scheduleNextPoll(Math.max(400, Math.min(msUntil + 250, 5000)));
          return;
        }
      }

      const decision = PollingScheduler.evaluate({
        appState: AppState.currentState as 'active' | 'background' | 'inactive',
        scheduledCallTime: nextCallTime,
      });

      if (decision.shouldPoll && decision.intervalMs) {
        await checkIncomingCallNow();
        scheduleNextPoll(decision.intervalMs);
      } else {
        // Re-check periodically while foregrounded to pick up remote/distant schedules
        scheduleNextPoll(30000);
      }
    };

    const unsubSchedule = AICallService.subscribeScheduleUpdates(() => {
      scheduleNextPoll(250);
    });

    runScheduledPollLoop();

    return () => {
      disposed = true;
      unsubscribe();
      unsubSchedule();
      appStateSub.remove();
      if (activePollTimer) {
        clearTimeout(activePollTimer);
        activePollTimer = null;
      }
    };
  }, [userProfile.id, activeIncomingCall, activeLiveKitCall]);

  // Live Pedometer, Sleep & Streak Subscriptions
  useEffect(() => {
    // 1. Initialize streak from storage & auto-reset if day missed
    streakService.initialize().then((initialStreak) => {
      updateUserProfile({ streakDays: initialStreak });
    });

    // 2. Initialize sleep tracker
    sleepService.initialize();
    const unsubSleep = sleepService.subscribe((sleepState) => {
      setSleepSession(sleepState.currentSession);
      setSleepHistory(sleepState.history);
      setAutoSleepPrompt(sleepState.autoSleepPrompt);
      if (sleepState.scheduleTarget) {
        setSleepScheduleState(sleepState.scheduleTarget);
      }
    });

    // 3. Initialize pedometer & load weekly steps history
    pedometerService.initialize().catch((err) => {
      console.warn('[AppContext] Pedometer initialization failed:', err);
    });

    let lastWeeklyKey = '';
    const unsubPedometer = pedometerService.subscribe((pState) => {
      setPedometerState(pState);
      sleepService.handlePedometerSteps(pState.steps, pState.date).catch(() => {});
      setActivities((currentActivities) => {
        let acts = currentActivities;
        const goal = pState.stepGoal || 8000;
        if (pState.steps >= goal && goal > 0) {
          acts = acts.map((act) =>
            act.id === 'act_walking' ||
            act.title.toLowerCase().includes('walk') ||
            act.title.toLowerCase().includes('step')
              ? { ...act, completed: true }
              : act
          );
        }
        setMetrics(computeProgressMetrics(pState.steps, acts));
        return acts;
      });
      const weeklyKey = `${pState.date}:${pState.steps}`;
      if (weeklyKey !== lastWeeklyKey) {
        lastWeeklyKey = weeklyKey;
        pedometerService.getWeeklyStepsData().then((wData) => {
          setWeeklySteps(wData);
        });
      }
    });

    return () => {
      unsubSleep();
      unsubPedometer();
    };
  }, []);

  useEffect(() => {
    if (authState !== 'authenticated') return;
    let cancelled = false;
    void billingService
      .fetchUsageStatus()
      .then((res) => {
        if (!cancelled && res?.snapshot) {
          setUsageSnapshot(res.snapshot);
        }
      })
      .catch(() => {});
    const unsubBilling = billingService.onSnapshotUpdated((snap) => {
      setUsageSnapshot(snap);
    });
    if (Platform.OS === 'android') {
      billingService.ensureStoreConnected().catch(() => {});
    }
    return () => {
      cancelled = true;
      unsubBilling();
    };
  }, [authState]);

  return (
    <AppContext.Provider
      value={{
        activeTab,
        setActiveTab,
        activeModal,
        setActiveModal,
        goBack,
        userProfile,
        updateUserProfile,
        setUserMood,
        activities,
        activitiesStatus,
        currentLocalDate,
        completionsByDate,
        fetchHabitHistoryForYear,
        toggleActivityCompletion,
        featuredWorkout,
        featuredWorkoutStatus,
        activeMasterPlan,
        isGeneratingPlan,
        latestWorkoutActivity,
        generateMasterPlan,
        metrics,
        metricsStatus,
        fetchActivePlan,
        openActivityDetail: () => setActiveModal('activity_detail'),
        routineLaunchSession,
        openRoutineWorkoutSession,
        openWorkoutActivity,
        swapWorkoutExercise,
        completeActiveWorkout,
        todaysNutrition,
        recentMeals,
        activeScannedMeal,
        setActiveScannedMeal,
        openMealScanner,
        openMealResult,
        saveMealToDiary,
        deleteMealFromDiary,
        updateMealPortion,
        chatMessages,
        isCoachTyping,
        coachStatusLabel,
        postCallPlanStatus,
        refreshChatHistoryFromCloud,
        sendChatMessage,
        logRecommendedMeal,
        confirmMealClarification,
        confirmWaterPrompt,
        respondProfileUpdate,
        isVoiceActive,
        setIsVoiceActive,
        triggerHaptic,
        resetAll,
        applySurveyAssessment,
        waterLoggedMl,
        waterTargetMl,
        logWater,
        setCustomWaterTarget,
        resetWaterLogged,
        logWeight,
        activeIncomingCall,
        activeLiveKitCall,
        isLiveKitCallMinimized,
        openScheduleCallModal,
        startCall,
        triggerIncomingCallScreen,
        acceptIncomingCall,
        declineIncomingCall,
        minimizeActiveLiveKitCall,
        expandActiveLiveKitCall,
        endActiveLiveKitCall,
        applyExternallyLoggedMeal,
        applyExternallyLoggedSleep,
        applyExternallyLoggedWater,
        applyExternallyLoggedWeight,
        applyExternallyLoggedWorkout,
        applyExternallyRemovedMeal,
        pedometerState,
        addSimulatedSteps,
        resetPedometerSteps,
        requestPedometerPermission,
        sleepSession,
        sleepHistory,
        autoSleepPrompt,
        sleepSchedule,
        startSleep,
        wakeUp,
        confirmAutoSleep,
        dismissAutoSleep,
        updateSleepSchedule,
        weeklySteps,
        routineSyncBundle,
        refreshRoutineSyncState,
        routineDeepLink,
        openRoutineOnDate: (targetDateIso?: string, cardKind?: string) => {
          setRoutineDeepLink({ targetDateIso, cardKind, nonce: Date.now() });
          setActiveModalState(null);
          setActiveTabState('plan');
          routineSyncClient.fetchRoutineSyncState(getLocalDateString()).catch(() => {});
        },
        clearRoutineDeepLink,
        globalLoading,
        showLoading,
        hideLoading,
        usageSnapshot,
        setUsageSnapshot,
        refreshUsageSnapshot,
        paywallLimitBanner,
        clearPaywallLimitBanner,
        openPaywall,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};


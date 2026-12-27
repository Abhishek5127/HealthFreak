import { Platform, AppState, AppStateStatus, PermissionsAndroid } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Pedometer, Accelerometer } from 'expo-sensors';
import * as NativeStepCounter from '../../../../modules/healthfreak-step-counter/src';
import {
  PedometerPermissionState,
  StepSummary,
  PedometerTrackingSession,
  PedometerState,
} from '../types/pedometer.types';
import { StepPersistenceService } from './stepPersistenceService';
import {
  getLocalDateString,
  getStartOfDay,
  getEndOfDay,
} from '../utils/stepDateUtils';
import {
  calculateDistanceMeters,
  calculateActiveCalories,
  calculateActiveMinutes,
} from '../utils/activityCalculations';
import { syncService } from '../../../sync/syncService';
import { getBackendBaseUrl } from '../../../services/aiChatService';

export type StepUpdateListener = (summary: PedometerState) => void;
export type PedometerListener = StepUpdateListener;
export type { PedometerState } from '../types/pedometer.types';

export class PedometerService {
  private static instance: PedometerService;
  private isAvailable: boolean | null = null;
  private permissionState: PedometerPermissionState = 'unknown';
  private subscription: { remove: () => void } | null = null;
  private accelSubscription: { remove: () => void } | null = null;
  private nativeListenerSubscription: { remove: () => void } | null = null;
  private listeners: Set<StepUpdateListener> = new Set();
  private currentSession: PedometerTrackingSession | null = null;
  private isTrackingActive: boolean = false;
  private trackingEngine: 'hardware' | 'motion' | 'idle' = 'idle';
  private appStateSubscription: { remove: () => void } | null = null;
  // Rule #9: JS Accelerometer fallback OFF by default
  private stepFallbackAccelEnabled: boolean = process.env.EXPO_PUBLIC_STEP_FALLBACK_ACCEL === 'true';

  // Accelerometer step detector state
  private lastStepTimestamp: number = 0;
  private inValley: boolean = true;
  private lastHardwareTimestamp: number = 0;
  private persistTimer: any = null;
  private isInitialized: boolean = false;
  private initPromise: Promise<PedometerState> | null = null;
  private startPromise: Promise<boolean> | null = null;
  private batteryPromptAttemptedThisSession: boolean = false;
  private maxStepsSeenToday: number = 0;
  private isNativeTrackingActive: boolean = false;
  private manualSimulatedDate: string | null = null;
  private manualSimulatedSteps: number = 0;
  private idleMinutesToday: number = 0;
  private currentIdleMinutes: number = 0;
  private longestIdleMinutes: number = 0;
  private backgroundServiceActive: boolean = false;
  private batteryOptimizationIgnored: boolean = Platform.OS !== 'android';

  // User biometrics: null/undefined when unset by user (never invent body data)
  private userHeightCm?: number;
  private userWeightKg?: number;
  private userSex?: string;

  private constructor() {
    this.setupAppStateListener();
  }

  public static getInstance(): PedometerService {
    if (!PedometerService.instance) {
      PedometerService.instance = new PedometerService();
    }
    return PedometerService.instance;
  }

  /**
   * Initializes the pedometer service, loads today's session, and begins tracking.
   */
  public async initialize(): Promise<PedometerState> {
    if (this.isInitialized) {
      return this.getState();
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = (async () => {
      try {
        await this.fetchRemoteCoachConfig().catch(() => {});
        this.currentSession = await StepPersistenceService.getOrCreateTodaySession();

        if (Platform.OS === 'web') {
          this.isAvailable = false;
          this.trackingEngine = 'idle';
          this.isInitialized = true;
          this.notifyListeners(await this.getCurrentTodaySummary());
          return this.getState();
        }

        await this.startTracking();
        this.isInitialized = true;
        const todaySummary = await this.getCurrentTodaySummary();
        if (todaySummary.steps > 0 || todaySummary.idleMinutesToday > 0) {
          syncService
            .recordSteps(
              todaySummary.steps,
              todaySummary.stepGoal,
              todaySummary.date,
              todaySummary.idleMinutesToday,
              todaySummary.longestIdleMinutes,
              this.isNativeTrackingActive && todaySummary.steps > 0
                ? { forceAuthoritative: true, activeMinutes: todaySummary.activeMinutes }
                : undefined
            )
            .catch(() => {});
        }
        return this.getState();
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  public async refreshBatteryOptimizationStatus(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      this.batteryOptimizationIgnored = true;
      return true;
    }
    const ignored = await NativeStepCounter.isBatteryOptimizationIgnored();
    const changed = ignored !== this.batteryOptimizationIgnored;
    this.batteryOptimizationIgnored = ignored;
    if (changed) {
      const summary = await this.getCurrentTodaySummary();
      this.notifyListeners(summary);
    }
    return ignored;
  }

  public async ensureAndroidBackgroundPermissions(): Promise<void> {
    if (Platform.OS !== 'android') return;

    // 1. Ensure POST_NOTIFICATIONS is granted on Android 13+ so OEMs do not suppress the 24/7 FGS notification
    try {
      if (typeof Platform.Version === 'number' && Platform.Version >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
        const hasPost = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (!hasPost) {
          await Notifications.requestPermissionsAsync().catch(() => {});
        }
      }
    } catch {}

    // 2. Prompt once gently for battery-optimization exemption so ColorOS/MIUI/OneUI/Doze cannot kill step service
    try {
      const ignored = await this.refreshBatteryOptimizationStatus();
      if (!ignored && !this.batteryPromptAttemptedThisSession) {
        this.batteryPromptAttemptedThisSession = true;
        const alreadyPrompted = await AsyncStorage.getItem('@healthfreak:battery_prompted_v1').catch(() => null);
        if (!alreadyPrompted) {
          await AsyncStorage.setItem('@healthfreak:battery_prompted_v1', '1').catch(() => {});
          await this.requestBatteryOptimizationExemption();
        }
      }
    } catch {}
  }

  public async requestBatteryOptimizationExemption(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;
    await NativeStepCounter.requestIgnoreBatteryOptimization();
    const ignored = await this.refreshBatteryOptimizationStatus();
    const summary = await this.getCurrentTodaySummary();
    this.notifyListeners(summary);
    return ignored;
  }

  private async refreshNativeIdleAndBackgroundState(): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      const [idleStats, bgRunning, batteryIgnored] = await Promise.all([
        NativeStepCounter.getIdleStats(),
        NativeStepCounter.isBackgroundServiceRunning(),
        NativeStepCounter.isBatteryOptimizationIgnored(),
      ]);
      this.idleMinutesToday = Math.max(this.idleMinutesToday, Math.round(idleStats.idleMinutesToday || 0));
      this.currentIdleMinutes = Math.max(0, Math.round(idleStats.currentIdleMinutes || 0));
      this.longestIdleMinutes = Math.max(
        this.longestIdleMinutes,
        Math.round(idleStats.longestIdleMinutes || 0)
      );
      this.backgroundServiceActive = bgRunning;
      this.batteryOptimizationIgnored = batteryIgnored;
    } catch {}
  }

  /**
   * Returns current synchronous snapshot of PedometerState.
   */
  public getState(): PedometerState {
    const today = getLocalDateString();
    if (this.currentSession && this.currentSession.date !== today) {
      this.maxStepsSeenToday = 0;
      this.idleMinutesToday = 0;
      this.currentIdleMinutes = 0;
      this.longestIdleMinutes = 0;
      this.currentSession = {
        date: today,
        accumulatedSteps: 0,
        sessionSteps: 0,
        lastUpdated: new Date().toISOString(),
      };
    }
    const rawTotal = this.currentSession
      ? (this.currentSession.accumulatedSteps || 0) + (this.currentSession.sessionSteps || 0)
      : 0;
    this.maxStepsSeenToday = Math.max(this.maxStepsSeenToday, rawTotal);
    const totalSteps = this.maxStepsSeenToday;
    const distance = calculateDistanceMeters(totalSteps, this.userHeightCm, this.userSex);
    const calories = calculateActiveCalories(totalSteps, this.userWeightKg) || 0;
    const activeMins = calculateActiveMinutes(totalSteps);

    return {
      todaySteps: totalSteps,
      steps: totalSteps,
      stepGoal: 8000,
      distanceMeters: distance,
      caloriesBurned: calories,
      calories: calories,
      activeMinutes: activeMins,
      idleMinutes: this.idleMinutesToday,
      idleMinutesToday: this.idleMinutesToday,
      currentIdleMinutes: this.currentIdleMinutes,
      longestIdleMinutes: this.longestIdleMinutes,
      backgroundServiceActive: this.backgroundServiceActive,
      batteryOptimizationIgnored: this.batteryOptimizationIgnored,
      permissionStatus: this.permissionState,
      hasPermission: this.permissionState === 'granted',
      isAvailable: this.isAvailable ?? (Platform.OS !== 'web'),
      isSensorSupported: (this.isAvailable !== false && Platform.OS !== 'web') || this.stepFallbackAccelEnabled,
      isTracking: this.isTrackingActive,
      trackingEngine: this.trackingEngine,
      history: [],
      lastSyncedAt: null,
      lastUpdated: new Date().toISOString(),
      date: getLocalDateString(),
      source: 'device',
      updatedAt: new Date().toISOString(),
    };
  }

  public isStepFallbackAccelEnabled(): boolean {
    return this.stepFallbackAccelEnabled;
  }

  public setStepFallbackAccelEnabled(enabled: boolean): void {
    this.stepFallbackAccelEnabled = enabled;
  }

  public async logManualSteps(count: number): Promise<PedometerState> {
    return this.addSimulatedSteps(count);
  }

  /**
   * Configures user biometrics for accurate distance and calorie estimates.
   */
  public setUserBiometrics(heightCm?: number, weightKg?: number, sex?: string): void {
    if (heightCm && heightCm > 50) this.userHeightCm = heightCm;
    if (weightKg && weightKg > 20) this.userWeightKg = weightKg;
    if (sex) this.userSex = sex;
  }

  /**
   * Checks whether hardware pedometer motion sensing is supported on this device.
   */
  public async checkAvailability(): Promise<boolean> {
    if (Platform.OS === 'web') {
      this.isAvailable = false;
      this.permissionState = 'unavailable';
      return false;
    }

    try {
      const available = await Pedometer.isAvailableAsync();
      this.isAvailable = available;
      if (!available) {
        this.permissionState = 'unavailable';
      }
      return available;
    } catch (err) {
      console.warn('[PedometerService] Availability check failed:', err);
      this.isAvailable = false;
      this.permissionState = 'unavailable';
      return false;
    }
  }

  /**
   * Checks current permission status without prompting the user.
   */
  public async getPermissionStatus(): Promise<PedometerPermissionState> {
    if (Platform.OS === 'web') {
      this.permissionState = 'unavailable';
      return 'unavailable';
    }

    try {
      const isAvail = await this.checkAvailability();
      if (!isAvail) {
        this.permissionState = 'unavailable';
        return 'unavailable';
      }

      const response = await Pedometer.getPermissionsAsync();
      this.permissionState = this.mapPermissionStatus(response.status);
      return this.permissionState;
    } catch (err) {
      console.warn('[PedometerService] Permission status check failed:', err);
      return 'unknown';
    }
  }

  /**
   * Prompts the user for Activity Recognition (Android) or Motion (iOS) permission.
   */
  public async requestPermissions(): Promise<PedometerPermissionState> {
    if (Platform.OS === 'web') {
      this.permissionState = 'unavailable';
      return 'unavailable';
    }

    try {
      const response = await Pedometer.requestPermissionsAsync();
      this.permissionState = this.mapPermissionStatus(response.status);
      if (this.permissionState === 'granted') {
        await this.ensureAndroidBackgroundPermissions();
        await this.startTracking();
      }
      return this.permissionState;
    } catch (err) {
      console.warn('[PedometerService] Request permission failed:', err);
      this.permissionState = 'denied';
      return 'denied';
    }
  }

  /**
   * Boolean wrapper for permission requests.
   */
  public async requestPermission(): Promise<boolean> {
    const res = await this.requestPermissions();
    return res === 'granted';
  }

  /**
   * Starts tracking steps. Reconnects hardware listener, accelerometer fallback, and loads persistent state.
   */
  public async startTracking(): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    if (this.startPromise) {
      return this.startPromise;
    }
    this.startPromise = (async () => {
      try {
        const perm = await this.getPermissionStatus();
        if (perm !== 'granted') {
          const requested = await Pedometer.requestPermissionsAsync()
            .then((r) => this.mapPermissionStatus(r.status))
            .catch(() => 'denied' as PedometerPermissionState);
          this.permissionState = requested;
          if (requested !== 'granted') {
            // Fallback to accelerometer only if explicitly enabled (Rule #9)
            if (this.stepFallbackAccelEnabled) {
              this.startAccelerometerTracking();
            }
            return false;
          }
        }

        if (Platform.OS === 'android') {
          await this.ensureAndroidBackgroundPermissions();
        }

        this.currentSession = await StepPersistenceService.getOrCreateTodaySession();
        this.isTrackingActive = true;

    // iOS: Query authoritative hardware steps since start of today
    if (Platform.OS === 'ios') {
      await this.syncIosStepsToday();
    }

    // Reconcile with native hardware step counter (accounts for any steps walked while app was closed!)
    let nativeActive = false;
    if (Platform.OS === 'android') {
      try {
        const available = await NativeStepCounter.isSensorAvailable();
        if (available) {
          const nativeSteps = await NativeStepCounter.getTodaySteps();
          this.isNativeTrackingActive = true;
          this.trackingEngine = 'hardware';
          if (this.currentSession) {
            await this.reconcileAuthoritativeNativeSteps(this.currentSession, nativeSteps, true);
          }
          await NativeStepCounter.startBackgroundService();
          await this.refreshNativeIdleAndBackgroundState();
          nativeActive = true;
        }
      } catch (err) {
        console.warn('[PedometerService] Native step catch-up error:', err);
      }

      // Attach native step listener for live updates from foreground service
      if (!this.nativeListenerSubscription) {
        this.nativeListenerSubscription = NativeStepCounter.addStepListener(async (event) => {
          if (typeof event.idleMinutesToday === 'number') {
            this.idleMinutesToday = Math.max(this.idleMinutesToday, Math.round(event.idleMinutesToday));
          }
          if (typeof event.currentIdleMinutes === 'number') {
            this.currentIdleMinutes = Math.max(0, Math.round(event.currentIdleMinutes));
          }
          if (typeof event.longestIdleMinutes === 'number') {
            this.longestIdleMinutes = Math.max(this.longestIdleMinutes, Math.round(event.longestIdleMinutes));
          }
          if (this.currentSession && typeof event.steps === 'number') {
            await this.reconcileAuthoritativeNativeSteps(this.currentSession, event.steps, false);
          }
        });
      }
    }

    // Start periodic foreground hardware sync watchdog
    this.startForegroundSync();

    // Only register expo-sensors hardware/accelerometer listener if native foreground service is NOT active
    // (This eliminates the erratic oscillation bug between NativeStepCounter total steps and watchStepCount delta steps!)
    if (!nativeActive) {
      this.registerHardwareListener();
      if (this.stepFallbackAccelEnabled) {
        this.startAccelerometerTracking();
      }
    }

    // Broadcast current state to all subscribers
    const currentSummary = await this.getCurrentTodaySummary();
    this.notifyListeners(currentSummary);

    return true;
      } finally {
        this.startPromise = null;
      }
    })();
    return this.startPromise;
  }

  /**
   * Stops tracking steps and commits accumulated steps to disk.
   */
  public async stopTracking(): Promise<void> {
    this.isTrackingActive = false;
    this.isNativeTrackingActive = false;
    this.trackingEngine = 'idle';
    this.stopForegroundSync();

    if (this.subscription) {
      try {
        this.subscription.remove();
      } catch {}
      this.subscription = null;
    }

    if (this.accelSubscription) {
      try {
        this.accelSubscription.remove();
      } catch {}
      this.accelSubscription = null;
    }

    if (this.nativeListenerSubscription) {
      try {
        this.nativeListenerSubscription.remove();
      } catch {}
      this.nativeListenerSubscription = null;
    }

    await this.persistCurrentState();
  }

  /**
   * Returns current day's active step summary with unified fields.
   */
  public async getCurrentTodaySummary(): Promise<PedometerState> {
    const today = getLocalDateString();
    if (!this.currentSession || this.currentSession.date !== today) {
      this.maxStepsSeenToday = 0;
      this.idleMinutesToday = 0;
      this.currentIdleMinutes = 0;
      this.longestIdleMinutes = 0;
      this.currentSession = await StepPersistenceService.getOrCreateTodaySession();
    }

    const rawTotal =
      (this.currentSession.accumulatedSteps || 0) + (this.currentSession.sessionSteps || 0);
    this.maxStepsSeenToday = Math.max(this.maxStepsSeenToday, rawTotal);
    const totalSteps = this.maxStepsSeenToday;
    const goal = await StepPersistenceService.getStepGoal();

    const distance = calculateDistanceMeters(totalSteps, this.userHeightCm, this.userSex);
    const calories = calculateActiveCalories(totalSteps, this.userWeightKg) || 0;
    const activeMins = calculateActiveMinutes(totalSteps);

    return {
      date: today,
      steps: totalSteps,
      todaySteps: totalSteps,
      stepGoal: goal,
      distanceMeters: distance,
      caloriesBurned: calories,
      calories: calories,
      activeMinutes: activeMins,
      idleMinutes: this.idleMinutesToday,
      idleMinutesToday: this.idleMinutesToday,
      currentIdleMinutes: this.currentIdleMinutes,
      longestIdleMinutes: this.longestIdleMinutes,
      backgroundServiceActive: this.backgroundServiceActive,
      batteryOptimizationIgnored: this.batteryOptimizationIgnored,
      source: 'device',
      isTracking: this.isTrackingActive,
      trackingEngine: this.trackingEngine,
      hasPermission: this.permissionState === 'granted',
      permissionStatus: this.permissionState,
      isAvailable: this.isAvailable ?? (Platform.OS !== 'web'),
      isSensorSupported: (this.isAvailable !== false && Platform.OS !== 'web') || this.stepFallbackAccelEnabled,
      history: [],
      lastSyncedAt: null,
      updatedAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString(),
    };
  }

  /**
   * Subscribes to live step updates. Returns an unsubscribe function.
   */
  public subscribe(listener: StepUpdateListener): () => void {
    this.listeners.add(listener);
    // Send immediate initial state
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Queries historical step count for past dates.
   * On iOS, queries Core Motion CMPedometer directly for past 7 days.
   * On Android, reads persisted local history records.
   */
  public async getHistory(daysCount: number = 7): Promise<StepSummary[]> {
    if (Platform.OS === 'ios') {
      return await this.fetchIosHistoricalSteps(daysCount);
    }
    return await StepPersistenceService.getRecentHistory(daysCount);
  }

  /**
   * Returns steps array for current week [Mon, Tue, Wed, Thu, Fri, Sat, Sun].
   * Unwalked / past unrecorded days return 0.
   */
  public async getWeeklyStepsData(): Promise<number[]> {
    const now = new Date();
    const currentDayIdx = (now.getDay() + 6) % 7; // Mon = 0, Sun = 6
    const monday = new Date(now);
    monday.setDate(now.getDate() - currentDayIdx);

    const history = await this.getHistory(7);
    const historyMap: Record<string, number> = {};
    history.forEach((h) => {
      historyMap[h.date] = h.steps;
    });

    const todayKey = getLocalDateString();
    const currentSteps = this.getState().steps;
    const weeklyData: number[] = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const yr = d.getFullYear();
      const mo = String(d.getMonth() + 1).padStart(2, '0');
      const da = String(d.getDate()).padStart(2, '0');
      const dateKey = `${yr}-${mo}-${da}`;

      if (dateKey === todayKey) {
        weeklyData.push(currentSteps);
      } else if (historyMap[dateKey] !== undefined) {
        weeklyData.push(historyMap[dateKey]);
      } else {
        weeklyData.push(0);
      }
    }

    return weeklyData;
  }

  public async fetchRemoteCoachConfig(): Promise<void> {
    try {
      const backendUrl = getBackendBaseUrl();
      if (!backendUrl) return;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`${backendUrl}/api/config/coach`, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.step_fallback_accel === 'boolean') {
          this.stepFallbackAccelEnabled = data.step_fallback_accel;
        }
      }
    } catch {
      // Non-blocking fallback to local default
    }
  }

  /**
   * Merges cloud-persisted today's steps and step goal into the local pedometer session
   * (restores steps after app reinstall, new APK build, or switching/re-logging in devices).
   */
  public async mergeCloudTodaySteps(
    cloudSteps: number,
    cloudStepGoal?: number,
    dateStr?: string,
    cloudIdleMinutes?: number,
    cloudLongestIdleMinutes?: number
  ): Promise<PedometerState> {
    const today = getLocalDateString();
    if (dateStr && dateStr !== today) {
      return this.getState();
    }

    if (typeof cloudIdleMinutes === 'number' && cloudIdleMinutes > this.idleMinutesToday) {
      this.idleMinutesToday = Math.round(cloudIdleMinutes);
    }
    if (typeof cloudLongestIdleMinutes === 'number' && cloudLongestIdleMinutes > this.longestIdleMinutes) {
      this.longestIdleMinutes = Math.round(cloudLongestIdleMinutes);
    }

    if (cloudStepGoal && cloudStepGoal >= 1000) {
      await StepPersistenceService.setStepGoal(cloudStepGoal);
    }

    if (!this.currentSession || this.currentSession.date !== today) {
      this.currentSession = await StepPersistenceService.getOrCreateTodaySession();
    }

    const safeCloud = Math.max(0, Math.round(cloudSteps || 0));
    const currentTotal = Math.max(
      this.maxStepsSeenToday,
      (this.currentSession.accumulatedSteps || 0) + (this.currentSession.sessionSteps || 0)
    );

    // If Android native hardware sensor is actively tracking > 0 steps on this device,
    // hardware is the source of truth: refuse inflated cloud values and push authoritative count back.
    if (Platform.OS === 'android' && this.isNativeTrackingActive && currentTotal > 0) {
      if (safeCloud > currentTotal) {
        const goal = await StepPersistenceService.getStepGoal();
        const summary = await this.getCurrentTodaySummary();
        await StepPersistenceService.saveDailySummary(
          { ...summary, source: 'device', forceAuthoritative: true },
          true
        );
        syncService
          .recordSteps(
            currentTotal,
            goal,
            today,
            this.idleMinutesToday,
            this.longestIdleMinutes,
            { forceAuthoritative: true, activeMinutes: summary.activeMinutes }
          )
          .catch(() => {});
        syncService.flush().catch(() => {});
      }
      if (cloudStepGoal && cloudStepGoal >= 1000) {
        const summary = await this.getCurrentTodaySummary();
        this.notifyListeners(summary);
      }
      return this.getState();
    }

    const cloudChangedOnWeb = Platform.OS === 'web' && safeCloud !== currentTotal;
    if (safeCloud > currentTotal || cloudChangedOnWeb) {
      this.maxStepsSeenToday = safeCloud;
      this.currentSession.accumulatedSteps = safeCloud;
      this.currentSession.sessionSteps = 0;
      this.currentSession.lastUpdated = new Date().toISOString();
      await StepPersistenceService.saveCurrentSession(this.currentSession);

      const summary = await this.getCurrentTodaySummary();
      await StepPersistenceService.saveDailySummary({ ...summary, source: 'cloud' }, cloudChangedOnWeb);
      this.notifyListeners(summary);
    } else if (cloudStepGoal && cloudStepGoal >= 1000) {
      const summary = await this.getCurrentTodaySummary();
      this.notifyListeners(summary);
    }

    return this.getState();
  }

  /**
   * Adds simulated steps for manual testing, emulator testing, or quick verification.
   */
  public async addSimulatedSteps(count: number): Promise<PedometerState> {
    const today = getLocalDateString();
    if (!this.currentSession || this.currentSession.date !== today) {
      this.currentSession = await StepPersistenceService.getOrCreateTodaySession();
    }
    if (this.manualSimulatedDate !== today) {
      this.manualSimulatedDate = today;
      this.manualSimulatedSteps = 0;
    }
    this.manualSimulatedSteps = Math.max(0, this.manualSimulatedSteps + count);
    this.currentSession.accumulatedSteps = Math.max(
      0,
      (this.currentSession.accumulatedSteps || 0) + count
    );
    this.maxStepsSeenToday = Math.max(0, this.currentSession.accumulatedSteps + (this.currentSession.sessionSteps || 0));
    this.currentSession.lastUpdated = new Date().toISOString();
    await StepPersistenceService.saveCurrentSession(this.currentSession);

    const summary = await this.getCurrentTodaySummary();
    await StepPersistenceService.saveDailySummary(summary);
    this.notifyListeners(summary);
    return this.getState();
  }

  /**
   * Resets today's steps to zero.
   */
  public async resetTodaySteps(): Promise<PedometerState> {
    const today = getLocalDateString();
    if (!this.currentSession || this.currentSession.date !== today) {
      this.currentSession = await StepPersistenceService.getOrCreateTodaySession();
    }
    this.maxStepsSeenToday = 0;
    this.manualSimulatedSteps = 0;
    this.manualSimulatedDate = today;
    this.currentSession.accumulatedSteps = 0;
    this.currentSession.sessionSteps = 0;
    this.currentSession.lastUpdated = new Date().toISOString();
    await StepPersistenceService.saveCurrentSession(this.currentSession);

    try {
      await NativeStepCounter.resetTodaySteps();
    } catch {}

    const summary = await this.getCurrentTodaySummary();
    await StepPersistenceService.saveDailySummary(summary);
    this.notifyListeners(summary);
    return this.getState();
  }

  /**
   * Starts the native persistent background step tracking service (Foreground Service on Android).
   */
  public async startBackgroundService(): Promise<boolean> {
    return await NativeStepCounter.startBackgroundService();
  }

  /**
   * Stops the native persistent background step tracking service.
   */
  public async stopBackgroundService(): Promise<boolean> {
    return await NativeStepCounter.stopBackgroundService();
  }

  /**
   * Checks whether the native background step service is currently active.
   */
  public async isBackgroundServiceRunning(): Promise<boolean> {
    return await NativeStepCounter.isBackgroundServiceRunning();
  }

  // ================= PRIVATE ENGINE METHODS =================

  private mapPermissionStatus(status: string): PedometerPermissionState {
    switch (status) {
      case 'granted':
        return 'granted';
      case 'denied':
        return 'denied';
      case 'restricted':
        return 'restricted';
      default:
        return 'unknown';
    }
  }

  private registerHardwareListener(): void {
    if (this.subscription) {
      try {
        this.subscription.remove();
      } catch {}
      this.subscription = null;
    }

    try {
      this.subscription = Pedometer.watchStepCount(async (result) => {
        if (!this.isTrackingActive) return;

        this.lastHardwareTimestamp = Date.now();
        this.trackingEngine = 'hardware';

        // Check for midnight rollover
        const today = getLocalDateString();
        if (this.currentSession && this.currentSession.date !== today) {
          await this.handleMidnightRollover();
        }

        if (this.currentSession) {
          // result.steps is the step count delta since listener registered
          this.currentSession.sessionSteps = Math.max(0, Math.round(result.steps));
          this.currentSession.lastUpdated = new Date().toISOString();

          // Broadcast live update
          const summary = await this.getCurrentTodaySummary();
          this.notifyListeners(summary);

          // Debounced / periodic persistence
          this.persistDebounced(this.currentSession, summary);
        }
      });
    } catch (err) {
      console.warn('[PedometerService] Failed to register watchStepCount:', err);
    }
  }

  private startAccelerometerTracking(): void {
    // Rule #9: JS Accelerometer fallback OFF by default
    if (!this.stepFallbackAccelEnabled) {
      return;
    }

    // Rule #9: Foreground only
    if (AppState.currentState !== 'active') {
      return;
    }

    if (this.accelSubscription) {
      try {
        this.accelSubscription.remove();
      } catch {}
      this.accelSubscription = null;
    }

    try {
      // Rule #9: At most 10 Hz sampling rate (100ms interval)
      Accelerometer.setUpdateInterval(100);

      this.accelSubscription = Accelerometer.addListener(async ({ x, y, z }) => {
        if (!this.isTrackingActive) return;

        // If hardware sensor fired within the last 4 seconds, prioritize hardware to prevent double-counting
        if (Date.now() - this.lastHardwareTimestamp < 4000) {
          return;
        }

        // Calculate 3D acceleration magnitude (earth gravity is ~1.0g at rest)
        const magnitude = Math.sqrt(x * x + y * y + z * z);
        const now = Date.now();

        // Walking Step Algorithm:
        // A human walking step produces an acceleration peak (>1.16g) followed by a valley (<0.96g).
        // Max human cadence is ~3.5 steps/sec (refractory window >= 260ms).
        if (magnitude > 1.16 && this.inValley && (now - this.lastStepTimestamp > 260)) {
          this.lastStepTimestamp = now;
          this.inValley = false;
          this.trackingEngine = 'motion';

          if (this.currentSession) {
            this.currentSession.sessionSteps = (this.currentSession.sessionSteps || 0) + 1;
            this.currentSession.lastUpdated = new Date().toISOString();

            const summary = await this.getCurrentTodaySummary();
            this.notifyListeners(summary);

            this.persistDebounced(this.currentSession, summary);
          }
        } else if (magnitude < 0.96) {
          this.inValley = true;
        }
      });
    } catch (err) {
      console.warn('[PedometerService] Failed to start Accelerometer listener:', err);
    }
  }

  private persistDebounced(session: PedometerTrackingSession, summary: StepSummary): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(async () => {
      await StepPersistenceService.saveCurrentSession(session);
      await StepPersistenceService.saveDailySummary(summary);
      // Synchronize with durable SyncService outbox
      syncService.recordSteps(summary.steps, summary.stepGoal, summary.date).catch(() => {});
    }, 1500);
  }

  /**
   * iOS CMPedometer query for today's authoritative steps.
   */
  private async syncIosStepsToday(): Promise<void> {
    try {
      const startOfDay = getStartOfDay(new Date());
      const now = new Date();
      const result = await Pedometer.getStepCountAsync(startOfDay, now);
      if (result && typeof result.steps === 'number') {
        const goal = await StepPersistenceService.getStepGoal();
        const summary: StepSummary = {
          date: getLocalDateString(),
          steps: result.steps,
          stepGoal: goal,
          distanceMeters: calculateDistanceMeters(result.steps, this.userHeightCm, this.userSex),
          caloriesBurned: calculateActiveCalories(result.steps, this.userWeightKg) || 0,
          activeMinutes: calculateActiveMinutes(result.steps),
          source: 'device',
          updatedAt: new Date().toISOString(),
        };

        if (this.currentSession) {
          this.currentSession.accumulatedSteps = result.steps;
          this.currentSession.sessionSteps = 0;
          await StepPersistenceService.saveCurrentSession(this.currentSession);
        }
        await StepPersistenceService.saveDailySummary(summary);
        syncService.recordSteps(result.steps, goal, summary.date).catch(() => {});
      }
    } catch (err) {
      console.warn('[PedometerService] iOS getStepCountAsync error:', err);
    }
  }

  /**
   * iOS CMPedometer query for the last 7 calendar days.
   */
  private async fetchIosHistoricalSteps(daysCount: number): Promise<StepSummary[]> {
    const history: StepSummary[] = [];
    const goal = await StepPersistenceService.getStepGoal();
    const today = new Date();

    for (let i = daysCount - 1; i >= 0; i--) {
      const dayDate = new Date(today);
      dayDate.setDate(today.getDate() - i);
      const dateStr = getLocalDateString(dayDate);

      // Today is handled by current live session
      if (i === 0) {
        const todaySummary = await this.getCurrentTodaySummary();
        history.push(todaySummary);
        continue;
      }

      // Past days: query CMPedometer
      try {
        const start = getStartOfDay(dayDate);
        const end = getEndOfDay(dayDate);
        const res = await Pedometer.getStepCountAsync(start, end);
        const steps = res && typeof res.steps === 'number' ? res.steps : 0;
        const summary: StepSummary = {
          date: dateStr,
          steps,
          stepGoal: goal,
          distanceMeters: calculateDistanceMeters(steps, this.userHeightCm, this.userSex),
          caloriesBurned: calculateActiveCalories(steps, this.userWeightKg) || 0,
          activeMinutes: calculateActiveMinutes(steps),
          source: 'device',
          updatedAt: new Date().toISOString(),
        };
        await StepPersistenceService.saveDailySummary(summary);
        history.push(summary);
      } catch {
        // Fallback to local stored history if Core Motion query fails
        const stored = await StepPersistenceService.getDailySummary(dateStr);
        if (stored) {
          history.push(stored);
        } else {
          history.push({
            date: dateStr,
            steps: 0,
            stepGoal: goal,
            distanceMeters: 0,
            caloriesBurned: 0,
            activeMinutes: 0,
            source: 'device',
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }

    return history;
  }

  private async healRolloverCarryOverIfDetected(
    session: PedometerTrackingSession,
    nativeSteps: number
  ): Promise<void> {
    try {
      const todayStepsStored = session.accumulatedSteps || 0;
      if (todayStepsStored <= 500 || nativeSteps >= 50) return;

      const d = new Date();
      d.setDate(d.getDate() - 1);
      const yesterdayStr = getLocalDateString(d);
      const yesterdaySummary = await StepPersistenceService.getDailySummary(yesterdayStr);

      if (yesterdaySummary && yesterdaySummary.steps === todayStepsStored) {
        const cleanNative = Math.max(0, Math.round(nativeSteps));
        this.maxStepsSeenToday = cleanNative;
        session.accumulatedSteps = cleanNative;
        session.sessionSteps = 0;
        session.lastUpdated = new Date().toISOString();
        await StepPersistenceService.saveCurrentSession(session);
        const goal = await StepPersistenceService.getStepGoal();
        await StepPersistenceService.saveDailySummary(
          {
            date: session.date,
            steps: cleanNative,
            stepGoal: goal,
            distanceMeters: calculateDistanceMeters(cleanNative, this.userHeightCm, this.userSex),
            caloriesBurned: calculateActiveCalories(cleanNative, this.userWeightKg) || 0,
            activeMinutes: calculateActiveMinutes(cleanNative),
            source: 'device',
            forceAuthoritative: true,
            updatedAt: new Date().toISOString(),
          },
          true
        );
      }
    } catch {}
  }

  private getManualSimulatedStepsToday(): number {
    const today = getLocalDateString();
    if (this.manualSimulatedDate !== today) {
      this.manualSimulatedDate = today;
      this.manualSimulatedSteps = 0;
    }
    return this.manualSimulatedSteps;
  }

  /**
   * Reconciles Android native StepStorage hardware step count against JS/cached state.
   * When native hardware steps > 0, hardware is authoritative and heals any inflated stale values (e.g. 4176 -> 1285).
   */
  private async reconcileAuthoritativeNativeSteps(
    session: PedometerTrackingSession,
    nativeStepsRaw: number,
    immediatePersist: boolean
  ): Promise<void> {
    const cleanNative = Math.max(0, Math.round(nativeStepsRaw || 0));
    await this.healRolloverCarryOverIfDetected(session, cleanNative);

    if (cleanNative <= 0) {
      return;
    }

    const authoritativeSteps = cleanNative + this.getManualSimulatedStepsToday();
    const prevSessionTotal = (session.accumulatedSteps || 0) + (session.sessionSteps || 0);
    const existingSummary = await StepPersistenceService.getDailySummary(session.date);
    const wasInflated =
      this.maxStepsSeenToday > authoritativeSteps ||
      prevSessionTotal > authoritativeSteps ||
      (existingSummary ? existingSummary.steps > authoritativeSteps : false);

    const changed =
      this.maxStepsSeenToday !== authoritativeSteps ||
      (session.accumulatedSteps || 0) !== authoritativeSteps ||
      (session.sessionSteps || 0) !== 0 ||
      wasInflated;

    this.maxStepsSeenToday = authoritativeSteps;
    session.accumulatedSteps = authoritativeSteps;
    session.sessionSteps = 0;
    session.lastUpdated = new Date().toISOString();

    const summary = await this.getCurrentTodaySummary();
    if (changed) {
      this.notifyListeners(summary);
    }

    if (wasInflated || immediatePersist) {
      await StepPersistenceService.saveCurrentSession(session);
      const persistSummary: StepSummary = wasInflated
        ? { ...summary, source: 'device', forceAuthoritative: true }
        : summary;
      await StepPersistenceService.saveDailySummary(persistSummary, wasInflated);
      syncService
        .recordSteps(
          authoritativeSteps,
          summary.stepGoal,
          session.date,
          this.idleMinutesToday,
          this.longestIdleMinutes,
          wasInflated ? { forceAuthoritative: true, activeMinutes: summary.activeMinutes } : undefined
        )
        .catch(() => {});
      if (wasInflated) {
        syncService.flush().catch(() => {});
      }
    } else if (changed) {
      this.persistDebounced(session, summary);
    }
  }

  private async handleMidnightRollover(): Promise<void> {
    const prevDate = this.currentSession?.date;
    const prevSteps = this.maxStepsSeenToday;
    await this.persistCurrentState();

    // Flush previous day's steps before resetting counter
    if (prevDate && prevSteps > 0) {
      const goal = await StepPersistenceService.getStepGoal();
      syncService.recordSteps(prevSteps, goal, prevDate).catch(() => {});
      syncService.flush().catch(() => {});
    }

    this.maxStepsSeenToday = 0;
    this.idleMinutesToday = 0;
    this.currentIdleMinutes = 0;
    this.longestIdleMinutes = 0;
    this.currentSession = await StepPersistenceService.getOrCreateTodaySession();
    // Only restart hardware listener if not on Android native service
    if (!this.isNativeTrackingActive && Platform.OS !== 'android') {
      this.registerHardwareListener();
    }
  }

  private async persistCurrentState(): Promise<void> {
    if (this.currentSession) {
      this.maxStepsSeenToday = Math.max(
        this.maxStepsSeenToday,
        (this.currentSession.accumulatedSteps || 0) + (this.currentSession.sessionSteps || 0)
      );
      this.currentSession.accumulatedSteps = this.maxStepsSeenToday;
      this.currentSession.sessionSteps = 0;
      await StepPersistenceService.saveCurrentSession(this.currentSession);

      const summary = await this.getCurrentTodaySummary();
      await StepPersistenceService.saveDailySummary(summary);
    }
  }

  private foregroundSyncTimer: any = null;

  private startForegroundSync(): void {
    if (this.foregroundSyncTimer) clearInterval(this.foregroundSyncTimer);
    this.foregroundSyncTimer = setInterval(async () => {
      if (AppState.currentState !== 'background' && this.isTrackingActive && Platform.OS === 'android') {
        try {
          const today = getLocalDateString();
          if (this.currentSession && this.currentSession.date !== today) {
            await this.handleMidnightRollover();
          }
          const liveSteps = await NativeStepCounter.getTodaySteps();
          await this.refreshNativeIdleAndBackgroundState();
          // Self-heal foreground service if OEM stopped it while app was running or minimized
          if (!this.backgroundServiceActive && this.permissionState === 'granted') {
            await NativeStepCounter.startBackgroundService();
            await this.refreshNativeIdleAndBackgroundState();
          }
          if (this.currentSession && liveSteps > 0) {
            await this.reconcileAuthoritativeNativeSteps(this.currentSession, liveSteps, false);
          } else {
            const summary = await this.getCurrentTodaySummary();
            this.notifyListeners(summary);
          }
        } catch {}
      }
    }, 10000);
  }

  private stopForegroundSync(): void {
    if (this.foregroundSyncTimer) {
      clearInterval(this.foregroundSyncTimer);
      this.foregroundSyncTimer = null;
    }
  }

  private setupAppStateListener(): void {
    this.appStateSubscription = AppState.addEventListener(
      'change',
      async (nextAppState: AppStateStatus) => {
        if (nextAppState === 'active') {
          // Self-heal permission & tracking even if tracking wasn't active when app initially booted
          if (!this.isTrackingActive && Platform.OS !== 'web') {
            const perm = await this.getPermissionStatus();
            if (perm === 'granted') {
              await this.startTracking();
            }
          }
          if (!this.isTrackingActive) {
            return;
          }

          this.startForegroundSync();

          // App came back to foreground: check date and sync steps
          const today = getLocalDateString();
          if (this.currentSession && this.currentSession.date !== today) {
            await this.handleMidnightRollover();
          } else if (Platform.OS === 'ios') {
            await this.syncIosStepsToday();
          }

          // Authoritative hardware catch-up: credit all steps taken while app was closed/backgrounded!
          if (Platform.OS === 'android') {
            try {
              const closedSteps = await NativeStepCounter.getTodaySteps();
              if (this.currentSession) {
                await this.reconcileAuthoritativeNativeSteps(this.currentSession, closedSteps, true);
              }
              // Ensure persistent background service & watchdog are alive whenever app resumes
              await NativeStepCounter.startBackgroundService();
              await this.refreshNativeIdleAndBackgroundState();
            } catch (err) {
              console.warn('[PedometerService] AppState active native catch-up error:', err);
            }
          }

          const summary = await this.getCurrentTodaySummary();
          this.notifyListeners(summary);

          // Resume foreground-only accelerometer if fallback is active
          if (this.stepFallbackAccelEnabled && this.isTrackingActive && this.trackingEngine === 'motion') {
            this.startAccelerometerTracking();
          }
        } else if (nextAppState === 'background' || nextAppState === 'inactive') {
          this.stopForegroundSync();

          // App backgrounded: rule #9 requires accelerometer to be foreground-only
          if (this.accelSubscription) {
            try {
              this.accelSubscription.remove();
            } catch {}
            this.accelSubscription = null;
          }
          // Commit accumulated session steps
          await this.persistCurrentState();
        }
      }
    );
  }

  private notifyListeners(summary: PedometerState): void {
    this.listeners.forEach((listener) => {
      try {
        listener(summary);
      } catch (err) {
        console.error('[PedometerService] Error in listener callback:', err);
      }
    });
  }

  public async resetForSignOut(): Promise<void> {
    this.maxStepsSeenToday = 0;
    this.manualSimulatedSteps = 0;
    this.manualSimulatedDate = null;
    this.idleMinutesToday = 0;
    this.currentIdleMinutes = 0;
    this.longestIdleMinutes = 0;
    this.currentSession = {
      date: getLocalDateString(),
      accumulatedSteps: 0,
      sessionSteps: 0,
      lastUpdated: new Date().toISOString(),
    };
    await StepPersistenceService.clearAll();
    const summary = await this.getCurrentTodaySummary();
    this.notifyListeners(summary);
  }
}

export const pedometerService = PedometerService.getInstance();

import { AppState, AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { expoSecureStoreAdapter } from './auth/secureStorageAdapter';
import { syncSleepWidgetToHomeScreen } from '../widgets/widgetStorage';
import { syncService } from '../sync/syncService';
import * as NativeStepCounter from '../../modules/healthfreak-step-counter/src';

export interface SleepSession {
  isSleeping: boolean;
  bedtimeIso: string | null;
  wakeTimeIso: string | null;
  durationMinutes: number;
  recoveryScore: number;
  qualityLabel: string;
  deepSleepMinutes: number;
  remSleepMinutes: number;
  lightSleepMinutes: number;
  bedtimeSteps?: number;
  bedtimeDateStr?: string;
}

export interface SleepHistoryItem {
  id: string;
  date: string; // YYYY-MM-DD
  dayLabel: string; // Mon, Tue, Wed, Thu, Fri, Sat, Sun
  bedtimeIso: string;
  wakeTimeIso: string;
  durationMinutes: number;
  recoveryScore: number;
  qualityLabel: string;
  deepSleepMinutes: number;
  remSleepMinutes: number;
  lightSleepMinutes: number;
  source: 'manual' | 'auto_inactivity' | 'historical';
}

export interface AutoSleepPrompt {
  id: string;
  bedtimeIso: string;
  wakeTimeIso: string;
  bedtimeFormatted: string; // "10:30 PM"
  wakeTimeFormatted: string; // "7:00 AM"
  durationMinutes: number;
  durationFormatted: string; // "8h 30m"
  estimatedRecoveryScore: number;
}

export interface SleepScheduleTarget {
  bedtimeHour: number; // 0..23
  bedtimeMinute: number; // 0..59
  targetDurationMinutes: number; // e.g. 480 (8h)
}

export interface SleepState {
  currentSession: SleepSession;
  history: SleepHistoryItem[];
  autoSleepPrompt: AutoSleepPrompt | null;
  scheduleTarget?: SleepScheduleTarget;
}

const STORAGE_SESSION_KEY = 'HEALTHFREAK_SLEEP_SESSION_V2';
const STORAGE_HISTORY_KEY = 'HEALTHFREAK_SLEEP_HISTORY_V2';
const STORAGE_LAST_ACTIVE_KEY = 'HEALTHFREAK_LAST_ACTIVE_TIMESTAMP';
const STORAGE_PROMPT_DISMISSED_KEY = 'HEALTHFREAK_PROMPT_DISMISSED_DATE';
const STORAGE_SCHEDULE_KEY = 'HEALTHFREAK_SLEEP_SCHEDULE_V1';

const DEFAULT_SCHEDULE_TARGET: SleepScheduleTarget = {
  bedtimeHour: 23,
  bedtimeMinute: 0,
  targetDurationMinutes: 480,
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_REALISTIC_SLEEP_MINUTES = 14 * 60; // 14 hours hard cap
const DEFAULT_FORGOTTEN_SLEEP_MINUTES = 8 * 60; // 8 hours fallback if forgotten
const MIN_SLEEP_BEFORE_PEDOMETER_WAKE_MINUTES = 90; // 1.5h minimum before step auto-wake
const PEDOMETER_WAKE_STEP_THRESHOLD = 120; // ~1 min walking confirms user is awake

function getLocalDateStr(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export class SleepService {
  private static instance: SleepService;

  private state: SleepState = {
    currentSession: {
      isSleeping: false,
      bedtimeIso: null,
      wakeTimeIso: null,
      durationMinutes: 0,
      recoveryScore: 0,
      qualityLabel: 'No sleep logged',
      deepSleepMinutes: 0,
      remSleepMinutes: 0,
      lightSleepMinutes: 0,
    },
    history: [],
    autoSleepPrompt: null,
    scheduleTarget: { ...DEFAULT_SCHEDULE_TARGET },
  };

  private listeners: Set<(state: SleepState) => void> = new Set();
  private isInitialized: boolean = false;
  private appStateSubscription: any = null;

  private constructor() {
    this.state.history = [];
  }

  public static getInstance(): SleepService {
    if (!SleepService.instance) {
      SleepService.instance = new SleepService();
    }
    return SleepService.instance;
  }

  public getState(): SleepState {
    if (this.rolloverStaleDayIfNeeded()) {
      this.persist().catch(() => {});
    }
    return {
      currentSession: { ...this.state.currentSession },
      history: this.getWeeklySleepData(),
      autoSleepPrompt: this.state.autoSleepPrompt ? { ...this.state.autoSleepPrompt } : null,
      scheduleTarget: this.getScheduleTarget(),
    };
  }

  public getScheduleTarget(): SleepScheduleTarget {
    return { ...(this.state.scheduleTarget || DEFAULT_SCHEDULE_TARGET) };
  }

  public async setScheduleTarget(next: SleepScheduleTarget): Promise<SleepScheduleTarget> {
    const clean: SleepScheduleTarget = {
      bedtimeHour: Math.max(0, Math.min(23, Math.round(next.bedtimeHour))),
      bedtimeMinute: Math.max(0, Math.min(59, Math.round(next.bedtimeMinute))),
      targetDurationMinutes: Math.max(240, Math.min(720, Math.round(next.targetDurationMinutes))),
    };
    this.state.scheduleTarget = clean;
    try {
      const json = JSON.stringify(clean);
      await Promise.all([
        expoSecureStoreAdapter.setItem(STORAGE_SCHEDULE_KEY, json),
        AsyncStorage.setItem(STORAGE_SCHEDULE_KEY, json),
      ]);
    } catch {}
    syncService.recordSleepSchedule(clean).then(() => syncService.flush()).catch(() => {});
    this.notify();
    return clean;
  }

  public getSession(): SleepSession {
    if (this.rolloverStaleDayIfNeeded()) {
      this.persist().catch(() => {});
    }
    return { ...this.state.currentSession };
  }

  public getHistory(): SleepHistoryItem[] {
    return this.getWeeklySleepData();
  }

  public getAutoSleepPrompt(): AutoSleepPrompt | null {
    return this.state.autoSleepPrompt ? { ...this.state.autoSleepPrompt } : null;
  }

  public subscribe(listener: (state: SleepState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const s = this.getState();
    this.listeners.forEach((l) => {
      try {
        l(s);
      } catch (e) {
        console.warn('[SleepService] listener error:', e);
      }
    });
  }

  public async initialize(): Promise<SleepState> {
    if (this.isInitialized) return this.getState();
    this.isInitialized = true;

    try {
      // 0. Load customizable bedtime/wake schedule target
      let rawSchedule = await AsyncStorage.getItem(STORAGE_SCHEDULE_KEY);
      if (!rawSchedule) {
        rawSchedule = await expoSecureStoreAdapter.getItem(STORAGE_SCHEDULE_KEY);
      }
      if (rawSchedule) {
        const parsedSched = JSON.parse(rawSchedule);
        if (
          parsedSched &&
          typeof parsedSched.bedtimeHour === 'number' &&
          typeof parsedSched.bedtimeMinute === 'number'
        ) {
          this.state.scheduleTarget = {
            bedtimeHour: Math.max(0, Math.min(23, Math.round(parsedSched.bedtimeHour))),
            bedtimeMinute: Math.max(0, Math.min(59, Math.round(parsedSched.bedtimeMinute))),
            targetDurationMinutes: Math.max(
              240,
              Math.min(720, Math.round(parsedSched.targetDurationMinutes || 480))
            ),
          };
        }
      }

      // 1. Load session (Checks AsyncStorage first to sync any widget actions taken outside the app)
      let rawSession = await AsyncStorage.getItem(STORAGE_SESSION_KEY);
      if (!rawSession) {
        rawSession = await expoSecureStoreAdapter.getItem(STORAGE_SESSION_KEY);
      }
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed) {
          // If stored session is the old demo 460m (7h 40m) and not currently sleeping, reset to 0
          if (parsed.durationMinutes === 460 && !parsed.isSleeping) {
            this.state.currentSession = {
              isSleeping: false,
              bedtimeIso: null,
              wakeTimeIso: null,
              durationMinutes: 0,
              recoveryScore: 0,
              qualityLabel: 'No sleep logged',
              deepSleepMinutes: 0,
              remSleepMinutes: 0,
              lightSleepMinutes: 0,
            };
          } else {
            this.state.currentSession = {
              ...this.state.currentSession,
              ...parsed,
            };
            // Enforce 0% recovery if duration is under 30 minutes
            if (this.state.currentSession.durationMinutes < 30 && !this.state.currentSession.isSleeping) {
              this.state.currentSession.recoveryScore = 0;
              if (this.state.currentSession.durationMinutes > 0) {
                this.state.currentSession.qualityLabel = 'Incomplete Rest';
              }
            }
          }
        }
      }

      // 2. Load history (Strictly real data only, discard dummy entries)
      let rawHistory = await AsyncStorage.getItem(STORAGE_HISTORY_KEY);
      if (!rawHistory) {
        rawHistory = await expoSecureStoreAdapter.getItem(STORAGE_HISTORY_KEY);
      }
      if (rawHistory) {
        const parsedHist = JSON.parse(rawHistory);
        if (Array.isArray(parsedHist) && parsedHist.length > 0) {
          this.state.history = parsedHist
            .filter(
              (item: SleepHistoryItem) =>
                item.source !== 'historical' && !item.id?.startsWith('hist_sleep_')
            )
            .map((item: SleepHistoryItem) => {
              // Sanitize legacy entries under 30 minutes to 0% recovery
              if (item.durationMinutes < 30) {
                return {
                  ...item,
                  recoveryScore: 0,
                  qualityLabel: item.durationMinutes > 0 ? 'Incomplete Rest' : item.qualityLabel,
                };
              }
              return item;
            });
        }
      }
      await this.resolveStaleSleepingSessionIfNeeded();
      this.rolloverStaleDayIfNeeded();
      await this.persist();
      NativeStepCounter.setSleepingState(Boolean(this.state.currentSession.isSleeping)).catch(() => {});

      // 3. Setup app state listener for inactivity tracking & widget sync
      this.setupAppStateListener();

      // 4. Check for inactivity auto-detection (night phone-off / inactivity gap)
      await this.checkForInactivitySleep();
      await expoSecureStoreAdapter.setItem(STORAGE_LAST_ACTIVE_KEY, Date.now().toString()).catch(() => {});
      NativeStepCounter.markPhoneActiveNow().catch(() => {});
    } catch (e) {
      console.warn('[SleepService] error initializing sleep service:', e);
    }

    this.notify();
    return this.getState();
  }

  /**
   * Monitor app background/foreground transitions to track inactivity & sync widget actions
   */
  private setupAppStateListener(): void {
    if (this.appStateSubscription) return;

    this.appStateSubscription = AppState.addEventListener('change', async (nextState: AppStateStatus) => {
      const now = Date.now();
      if (nextState === 'background' || nextState === 'inactive') {
        try {
          await expoSecureStoreAdapter.setItem(STORAGE_LAST_ACTIVE_KEY, now.toString());
        } catch {}
      } else if (nextState === 'active') {
        // App resumed: check if user started or ended sleep on the home screen widget while app was closed
        try {
          const latestWidgetRaw = await AsyncStorage.getItem(STORAGE_SESSION_KEY);
          if (latestWidgetRaw) {
            const parsedWidget = JSON.parse(latestWidgetRaw);
            if (
              parsedWidget &&
              (parsedWidget.isSleeping !== this.state.currentSession.isSleeping ||
                parsedWidget.bedtimeIso !== this.state.currentSession.bedtimeIso ||
                parsedWidget.wakeTimeIso !== this.state.currentSession.wakeTimeIso ||
                parsedWidget.durationMinutes !== this.state.currentSession.durationMinutes)
            ) {
              const prevWakeIso = this.state.currentSession.wakeTimeIso;
              this.state.currentSession = {
                ...this.state.currentSession,
                ...parsedWidget,
              };
              if (this.state.currentSession.durationMinutes < 30 && !this.state.currentSession.isSleeping) {
                this.state.currentSession.recoveryScore = 0;
                if (this.state.currentSession.durationMinutes > 0) {
                  this.state.currentSession.qualityLabel = 'Incomplete Rest';
                }
              }

              // Also sync 7-day history if wakeUpFromWidget logged a new entry
              const latestHistRaw = await AsyncStorage.getItem(STORAGE_HISTORY_KEY);
              if (latestHistRaw) {
                try {
                  const parsedHist = JSON.parse(latestHistRaw);
                  if (Array.isArray(parsedHist)) {
                    this.state.history = parsedHist;
                  }
                } catch {}
              }

              // Keep SecureStore in sync with widget updates
              await Promise.all([
                expoSecureStoreAdapter.setItem(STORAGE_SESSION_KEY, JSON.stringify(this.state.currentSession)),
                expoSecureStoreAdapter.setItem(STORAGE_HISTORY_KEY, JSON.stringify(this.state.history)),
              ]).catch(() => {});

              // Sync completed widget sleep session to backend if newly woken
              if (
                !this.state.currentSession.isSleeping &&
                this.state.currentSession.bedtimeIso &&
                this.state.currentSession.wakeTimeIso &&
                this.state.currentSession.wakeTimeIso !== prevWakeIso &&
                this.state.currentSession.durationMinutes > 0
              ) {
                const wakeDate = new Date(this.state.currentSession.wakeTimeIso);
                const durationHours = +(this.state.currentSession.durationMinutes / 60).toFixed(2);
                const qualityRating = this.state.currentSession.recoveryScore > 0
                  ? Math.max(1, Math.min(5, Math.round(this.state.currentSession.recoveryScore / 20)))
                  : undefined;
                syncService.recordSleep(
                  {
                    bedTime: this.state.currentSession.bedtimeIso,
                    wakeTime: this.state.currentSession.wakeTimeIso,
                    durationHours,
                    qualityRating,
                  },
                  getLocalDateStr(wakeDate)
                ).then(() => syncService.flush()).catch(() => {});
              }

              this.notify();
            }
          }
        } catch (err) {
          console.warn('[SleepService] widget resume sync note:', err);
        }

        await this.resolveStaleSleepingSessionIfNeeded();
        if (this.rolloverStaleDayIfNeeded()) {
          await this.persist();
          this.notify();
        }
        await this.checkForInactivitySleep();
        try {
          await expoSecureStoreAdapter.setItem(STORAGE_LAST_ACTIVE_KEY, now.toString());
        } catch {}
        NativeStepCounter.markPhoneActiveNow().catch(() => {});
      }
    });
  }

  /**
   * Check if phone was off/idle overnight (4-14h) and prompt
   * "Were you asleep from X PM/AM to Y AM/PM?"
   * ONLY triggers on true overnight gaps when no sleep has been logged yet today.
   */
  public async checkForInactivitySleep(): Promise<void> {
    try {
      const now = new Date();
      const todayStr = getLocalDateStr(now);

      if (this.rolloverStaleDayIfNeeded()) {
        await this.persist();
        this.notify();
      }

      // 1. If a meaningful sleep (>= 30m) is already recorded for today or user is currently sleeping, DO NOT prompt
      if (this.state.currentSession.isSleeping || this.state.currentSession.durationMinutes >= 30) {
        this.state.autoSleepPrompt = null;
        return;
      }

      // Check if today already has a logged sleep session (>= 30m) in history
      const alreadyLoggedToday = this.state.history.some(
        (h) => h.date === todayStr && h.durationMinutes >= 30
      );
      if (alreadyLoggedToday) {
        this.state.autoSleepPrompt = null;
        return;
      }

      // 2. Check if already dismissed today
      const dismissedDate = await expoSecureStoreAdapter.getItem(STORAGE_PROMPT_DISMISSED_KEY);
      if (dismissedDate === todayStr) {
        this.state.autoSleepPrompt = null;
        return;
      }

      let bedtime: Date | null = null;
      let wakeTime: Date | null = null;
      let durationMinutes = 0;

      // 3A. Primary signal (Android): native 24/7 background service tracking screen-off + 0-step idleness
      const nativeDetected = await NativeStepCounter.getDetectedNightSleep();
      if (nativeDetected && nativeDetected.durationMinutes >= 210 && nativeDetected.durationMinutes <= 840) {
        bedtime = new Date(nativeDetected.bedtimeMs);
        wakeTime = new Date(nativeDetected.wakeTimeMs);
        durationMinutes = Math.round(nativeDetected.durationMinutes);
      } else {
        // 3B. Fallback signal: app inactivity timestamp (iOS / newly granted permissions / late morning rest)
        const lastActiveRaw = await expoSecureStoreAdapter.getItem(STORAGE_LAST_ACTIVE_KEY);
        if (!lastActiveRaw) {
          await expoSecureStoreAdapter.setItem(STORAGE_LAST_ACTIVE_KEY, now.getTime().toString());
          this.state.autoSleepPrompt = null;
          return;
        }

        const lastActiveTime = parseInt(lastActiveRaw, 10);
        const gapMs = now.getTime() - lastActiveTime;
        const gapMinutes = Math.round(gapMs / (1000 * 60));

        if (gapMinutes >= 210 && gapMinutes <= 840) {
          const candidateBed = new Date(lastActiveTime);
          const candidateWake = now;
          const bedHour = candidateBed.getHours();
          const wakeHour = candidateWake.getHours();
          const isNightBedtime = bedHour >= 20 || bedHour <= 7;
          const isMorningWake = wakeHour >= 4 && wakeHour <= 16;
          if (isNightBedtime && isMorningWake) {
            bedtime = candidateBed;
            wakeTime = candidateWake;
            durationMinutes = gapMinutes;
          }
        }
      }

      if (!bedtime || !wakeTime || durationMinutes < 210) {
        this.state.autoSleepPrompt = null;
        return;
      }

      const bedtimeFormatted = this.formatTime12(bedtime);
      const wakeTimeFormatted = this.formatTime12(wakeTime);
      const hours = Math.floor(durationMinutes / 60);
      const mins = durationMinutes % 60;
      const durationFormatted = mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;

      const score = this.calculateRecoveryScore(durationMinutes);

      this.state.autoSleepPrompt = {
        id: `prompt_${Date.now()}`,
        bedtimeIso: bedtime.toISOString(),
        wakeTimeIso: wakeTime.toISOString(),
        bedtimeFormatted,
        wakeTimeFormatted,
        durationMinutes,
        durationFormatted,
        estimatedRecoveryScore: score.recoveryScore,
      };

      this.notify();
    } catch (err) {
      console.warn('[SleepService] checkForInactivitySleep error:', err);
    }
  }

  /**
   * User confirms the auto-detected sleep prompt: "Did you sleep from 9PM to 7AM?" -> Yes
   */
  public async confirmAutoSleep(): Promise<SleepSession> {
    const prompt = this.state.autoSleepPrompt;
    const now = new Date();
    const todayStr = getLocalDateStr(now);

    const bedtimeIso = prompt?.bedtimeIso || new Date(now.getTime() - 8.5 * 3600 * 1000).toISOString();
    const wakeTimeIso = prompt?.wakeTimeIso || now.toISOString();
    const durationMinutes = prompt?.durationMinutes || 510;

    const { recoveryScore, qualityLabel } = this.calculateRecoveryScore(durationMinutes);

    const deepSleepMinutes = Math.round(durationMinutes * 0.24);
    const remSleepMinutes = Math.round(durationMinutes * 0.22);
    const lightSleepMinutes = durationMinutes - deepSleepMinutes - remSleepMinutes;

    const newSession: SleepSession = {
      isSleeping: false,
      bedtimeIso,
      wakeTimeIso,
      durationMinutes,
      recoveryScore,
      qualityLabel,
      deepSleepMinutes,
      remSleepMinutes,
      lightSleepMinutes,
    };

    this.state.currentSession = newSession;

    // Add to 7-day history for today
    this.addOrUpdateTodayHistory({
      id: `sleep_${Date.now()}`,
      date: todayStr,
      dayLabel: DAY_NAMES[now.getDay()],
      bedtimeIso,
      wakeTimeIso,
      durationMinutes,
      recoveryScore,
      qualityLabel,
      deepSleepMinutes,
      remSleepMinutes,
      lightSleepMinutes,
      source: 'auto_inactivity',
    });

    this.state.autoSleepPrompt = null;
    await expoSecureStoreAdapter.setItem(STORAGE_PROMPT_DISMISSED_KEY, todayStr);
    await this.persist();
    NativeStepCounter.setSleepingState(false).catch(() => {});
    NativeStepCounter.clearDetectedNightSleep(true).catch(() => {});
    syncService.recordSleep(
      {
        bedTime: bedtimeIso,
        wakeTime: wakeTimeIso,
        durationHours: +(durationMinutes / 60).toFixed(2),
        qualityRating: recoveryScore > 0 ? Math.max(1, Math.min(5, Math.round(recoveryScore / 20))) : undefined,
      },
      todayStr
    ).then(() => syncService.flush()).catch(() => {});
    this.notify();
    return newSession;
  }

  /**
   * User dismisses auto-detected sleep prompt
   */
  public async dismissAutoSleep(): Promise<void> {
    const todayStr = getLocalDateStr(new Date());
    this.state.autoSleepPrompt = null;
    await expoSecureStoreAdapter.setItem(STORAGE_PROMPT_DISMISSED_KEY, todayStr);
    NativeStepCounter.clearDetectedNightSleep(true).catch(() => {});
    this.notify();
  }

  /**
   * Applies a sleep session logged conversationally via Coach chat or voice call
   * so Dashboard Sleep & Recovery updates immediately without waiting for re-hydration.
   */
  public async applyLoggedSleep(logged: {
    id?: string;
    date?: string;
    bedtimeIso: string;
    wakeTimeIso: string;
    durationMinutes: number;
    recoveryScore: number;
    qualityLabel: string;
    deepSleepMinutes: number;
    remSleepMinutes: number;
    lightSleepMinutes: number;
  }): Promise<SleepSession> {
    const wakeDate = new Date(logged.wakeTimeIso || Date.now());
    const dateStr = logged.date || getLocalDateStr(wakeDate);
    const todayStr = getLocalDateStr(new Date());

    const session: SleepSession = {
      isSleeping: false,
      bedtimeIso: logged.bedtimeIso,
      wakeTimeIso: logged.wakeTimeIso,
      durationMinutes: logged.durationMinutes,
      recoveryScore: logged.recoveryScore,
      qualityLabel: logged.qualityLabel,
      deepSleepMinutes: logged.deepSleepMinutes,
      remSleepMinutes: logged.remSleepMinutes,
      lightSleepMinutes: logged.lightSleepMinutes,
    };

    if (dateStr === todayStr) {
      this.state.currentSession = session;
      this.state.autoSleepPrompt = null;
      await expoSecureStoreAdapter.setItem(STORAGE_PROMPT_DISMISSED_KEY, todayStr).catch(() => {});
      NativeStepCounter.setSleepingState(false).catch(() => {});
      NativeStepCounter.clearDetectedNightSleep(true).catch(() => {});
    }

    this.addOrUpdateTodayHistory({
      id: logged.id || `sleep_conv_${Date.now()}`,
      date: dateStr,
      dayLabel: DAY_NAMES[isNaN(wakeDate.getDay()) ? new Date().getDay() : wakeDate.getDay()],
      bedtimeIso: logged.bedtimeIso,
      wakeTimeIso: logged.wakeTimeIso,
      durationMinutes: logged.durationMinutes,
      recoveryScore: logged.recoveryScore,
      qualityLabel: logged.qualityLabel,
      deepSleepMinutes: logged.deepSleepMinutes,
      remSleepMinutes: logged.remSleepMinutes,
      lightSleepMinutes: logged.lightSleepMinutes,
      source: 'manual',
    });

    await this.persist();
    this.notify();
    return session;
  }

  /**
   * Manual bedtime tap: "Going to Bed"
   */
  public async startSleep(currentSteps?: number): Promise<SleepSession> {
    const now = new Date();
    const nowIso = now.toISOString();
    this.state.currentSession = {
      ...this.state.currentSession,
      isSleeping: true,
      bedtimeIso: nowIso,
      wakeTimeIso: null,
      durationMinutes: 0,
      recoveryScore: 0,
      qualityLabel: 'Sleeping...',
      bedtimeSteps: typeof currentSteps === 'number' ? currentSteps : 0,
      bedtimeDateStr: getLocalDateStr(now),
    };
    await this.persist();
    NativeStepCounter.setSleepingState(true).catch(() => {});
    this.notify();
    return this.state.currentSession;
  }

  /**
   * Automatically resolves a sleeping session if the user forgot to tap "I Woke Up"
   * for more than 14 hours (e.g., 3-4 days later) so it never logs 30h+ sleep.
   */
  public async resolveStaleSleepingSessionIfNeeded(): Promise<boolean> {
    if (!this.state.currentSession.isSleeping || !this.state.currentSession.bedtimeIso) {
      return false;
    }

    const now = new Date();
    const bedtime = new Date(this.state.currentSession.bedtimeIso);
    const elapsedMinutes = Math.round((now.getTime() - bedtime.getTime()) / (1000 * 60));

    if (elapsedMinutes <= MAX_REALISTIC_SLEEP_MINUTES) {
      return false;
    }

    const effectiveWake = new Date(bedtime.getTime() + DEFAULT_FORGOTTEN_SLEEP_MINUTES * 60000);
    const wakeTimeIso = effectiveWake.toISOString();
    const wakeDateStr = getLocalDateStr(effectiveWake);
    const todayStr = getLocalDateStr(now);
    const diffMinutes = DEFAULT_FORGOTTEN_SLEEP_MINUTES;
    const { recoveryScore, qualityLabel } = this.calculateRecoveryScore(diffMinutes);
    const deepSleepMinutes = Math.round(diffMinutes * 0.25);
    const remSleepMinutes = Math.round(diffMinutes * 0.22);
    const lightSleepMinutes = Math.max(0, diffMinutes - deepSleepMinutes - remSleepMinutes);

    this.addOrUpdateTodayHistory({
      id: `sleep_${Date.now()}`,
      date: wakeDateStr,
      dayLabel: DAY_NAMES[effectiveWake.getDay()],
      bedtimeIso: bedtime.toISOString(),
      wakeTimeIso,
      durationMinutes: diffMinutes,
      recoveryScore,
      qualityLabel,
      deepSleepMinutes,
      remSleepMinutes,
      lightSleepMinutes,
      source: 'manual',
    });

    if (wakeDateStr === todayStr) {
      this.state.currentSession = {
        isSleeping: false,
        bedtimeIso: bedtime.toISOString(),
        wakeTimeIso,
        durationMinutes: diffMinutes,
        recoveryScore,
        qualityLabel,
        deepSleepMinutes,
        remSleepMinutes,
        lightSleepMinutes,
      };
    } else {
      // Forgotten session from days ago: reset today cleanly instead of showing stale sleep
      this.state.currentSession = {
        isSleeping: false,
        bedtimeIso: null,
        wakeTimeIso: null,
        durationMinutes: 0,
        recoveryScore: 0,
        qualityLabel: 'No sleep logged',
        deepSleepMinutes: 0,
        remSleepMinutes: 0,
        lightSleepMinutes: 0,
      };
    }

    await this.persist();
    this.notify();
    return true;
  }

  /**
   * Pedometer-based automatic wake-up detection:
   * If the user is marked as sleeping for >= 90 mins and walks >= 120 steps,
   * automatically end sleep and log their real wake-up time.
   */
  public async handlePedometerSteps(
    currentSteps: number,
    currentDateStr?: string
  ): Promise<{ autoWokeUp: boolean; summaryText?: string }> {
    if (!this.state.currentSession.isSleeping || !this.state.currentSession.bedtimeIso) {
      return { autoWokeUp: false };
    }

    const now = new Date();
    const bedtime = new Date(this.state.currentSession.bedtimeIso);
    const elapsedMinutes = Math.round((now.getTime() - bedtime.getTime()) / (1000 * 60));

    if (elapsedMinutes > MAX_REALISTIC_SLEEP_MINUTES) {
      await this.resolveStaleSleepingSessionIfNeeded();
      return { autoWokeUp: true };
    }

    if (elapsedMinutes < MIN_SLEEP_BEFORE_PEDOMETER_WAKE_MINUTES) {
      return { autoWokeUp: false };
    }

    const todayLocal = currentDateStr || getLocalDateStr(now);
    const bedtimeDateStr = this.state.currentSession.bedtimeDateStr || getLocalDateStr(bedtime);
    const stepDelta =
      bedtimeDateStr !== todayLocal
        ? currentSteps
        : currentSteps - (this.state.currentSession.bedtimeSteps ?? 0);

    if (stepDelta >= PEDOMETER_WAKE_STEP_THRESHOLD) {
      const { summaryText } = await this.wakeUp();
      return { autoWokeUp: true, summaryText };
    }

    return { autoWokeUp: false };
  }

  /**
   * Manual wake-up tap: "I Woke Up"
   */
  public async wakeUp(): Promise<{ session: SleepSession; summaryText: string }> {
    const now = new Date();
    const bedtime = this.state.currentSession.bedtimeIso
      ? new Date(this.state.currentSession.bedtimeIso)
      : new Date(now.getTime() - DEFAULT_FORGOTTEN_SLEEP_MINUTES * 60000);

    const rawDiffMinutes = Math.max(1, Math.round((now.getTime() - bedtime.getTime()) / (1000 * 60)));
    const isStaleSession = rawDiffMinutes > MAX_REALISTIC_SLEEP_MINUTES;
    const diffMinutes = isStaleSession ? DEFAULT_FORGOTTEN_SLEEP_MINUTES : rawDiffMinutes;
    const effectiveWakeDate = isStaleSession
      ? new Date(bedtime.getTime() + DEFAULT_FORGOTTEN_SLEEP_MINUTES * 60000)
      : now;
    const wakeTimeIso = effectiveWakeDate.toISOString();
    const { recoveryScore, qualityLabel } = this.calculateRecoveryScore(diffMinutes);

    // If under 30 minutes, true sleep stages (deep/REM) haven't occurred yet
    const deepSleepMinutes = diffMinutes >= 30 ? Math.round(diffMinutes * 0.25) : 0;
    const remSleepMinutes = diffMinutes >= 30 ? Math.round(diffMinutes * 0.22) : 0;
    const lightSleepMinutes = Math.max(0, diffMinutes - deepSleepMinutes - remSleepMinutes);

    const hours = Math.floor(diffMinutes / 60);
    const mins = diffMinutes % 60;
    const summaryText = hours > 0 ? `${hours}h ${mins}m (${recoveryScore}% recovery)` : `${mins}m (${recoveryScore}% recovery)`;

    const updatedSession: SleepSession = {
      isSleeping: false,
      bedtimeIso: bedtime.toISOString(),
      wakeTimeIso,
      durationMinutes: diffMinutes,
      recoveryScore,
      qualityLabel,
      deepSleepMinutes,
      remSleepMinutes,
      lightSleepMinutes,
    };

    this.state.currentSession = updatedSession;

    // Add to 7-day history under the effective wake date
    const wakeDateStr = getLocalDateStr(effectiveWakeDate);
    this.addOrUpdateTodayHistory({
      id: `sleep_${Date.now()}`,
      date: wakeDateStr,
      dayLabel: DAY_NAMES[effectiveWakeDate.getDay()],
      bedtimeIso: bedtime.toISOString(),
      wakeTimeIso,
      durationMinutes: diffMinutes,
      recoveryScore,
      qualityLabel,
      deepSleepMinutes,
      remSleepMinutes,
      lightSleepMinutes,
      source: 'manual',
    });

    await this.persist();
    NativeStepCounter.setSleepingState(false).catch(() => {});
    syncService.recordSleep(
      {
        bedTime: bedtime.toISOString(),
        wakeTime: wakeTimeIso,
        durationHours: +(diffMinutes / 60).toFixed(2),
        qualityRating: recoveryScore > 0 ? Math.max(1, Math.min(5, Math.round(recoveryScore / 20))) : undefined,
      },
      wakeDateStr
    ).then(() => syncService.flush()).catch(() => {});
    this.notify();
    return { session: updatedSession, summaryText };
  }

  /**
   * Archives and resets a completed sleep session if it belongs to a previous calendar day,
   * so today starts cleanly at 0h 0m and auto-sleep detection is never blocked by yesterday.
   */
  private rolloverStaleDayIfNeeded(): boolean {
    const s = this.state.currentSession;
    if (s.isSleeping) return false;

    const refIso = s.wakeTimeIso || s.bedtimeIso;
    if (!refIso && s.durationMinutes === 0) return false;

    const todayStr = getLocalDateStr(new Date());
    const sessionDateStr = refIso ? getLocalDateStr(new Date(refIso)) : null;

    if (!sessionDateStr || sessionDateStr === todayStr) {
      return false;
    }

    if (s.durationMinutes > 0) {
      const existing = this.state.history.find((h) => h.date === sessionDateStr);
      if (!existing || s.durationMinutes > existing.durationMinutes) {
        const refDate = new Date(refIso!);
        this.addOrUpdateTodayHistory({
          id: existing?.id || `sleep_roll_${sessionDateStr}`,
          date: sessionDateStr,
          dayLabel: DAY_NAMES[isNaN(refDate.getDay()) ? 0 : refDate.getDay()],
          bedtimeIso: s.bedtimeIso || '',
          wakeTimeIso: s.wakeTimeIso || '',
          durationMinutes: s.durationMinutes,
          recoveryScore: s.recoveryScore,
          qualityLabel: s.qualityLabel,
          deepSleepMinutes: s.deepSleepMinutes,
          remSleepMinutes: s.remSleepMinutes,
          lightSleepMinutes: s.lightSleepMinutes,
          source: existing?.source || 'manual',
        });
      }
    }

    this.state.currentSession = {
      isSleeping: false,
      bedtimeIso: null,
      wakeTimeIso: null,
      durationMinutes: 0,
      recoveryScore: 0,
      qualityLabel: 'No sleep logged',
      deepSleepMinutes: 0,
      remSleepMinutes: 0,
      lightSleepMinutes: 0,
    };
    return true;
  }

  private addOrUpdateTodayHistory(item: SleepHistoryItem): void {
    const history = this.state.history.filter(
      (h) => h.source !== 'historical' && !h.id.startsWith('hist_sleep_')
    );
    const existingIdx = history.findIndex((h) => h.date === item.date);

    if (existingIdx >= 0) {
      history[existingIdx] = item;
    } else {
      history.push(item);
    }

    history.sort((a, b) => a.date.localeCompare(b.date));
    // Rolling 7-day FIFO window: keeps the latest 7 entries, drops older than 7 days
    this.state.history = history.slice(-7);
  }

  /**
   * Hydrates sleep session, 7-day history, and sleep schedule from PostgreSQL on login/rebuild/refresh.
   */
  public async hydrateFromRemote(
    remoteLogs: any[],
    remoteSchedule?: Partial<SleepScheduleTarget> | null
  ): Promise<void> {
    let changed = this.rolloverStaleDayIfNeeded();

    if (
      remoteSchedule &&
      typeof remoteSchedule.bedtimeHour === 'number' &&
      typeof remoteSchedule.bedtimeMinute === 'number' &&
      typeof remoteSchedule.targetDurationMinutes === 'number'
    ) {
      const normalized: SleepScheduleTarget = {
        bedtimeHour: Math.max(0, Math.min(23, Math.round(remoteSchedule.bedtimeHour))),
        bedtimeMinute: Math.max(0, Math.min(59, Math.round(remoteSchedule.bedtimeMinute))),
        targetDurationMinutes: Math.max(240, Math.min(720, Math.round(remoteSchedule.targetDurationMinutes))),
      };
      const curSched = this.getScheduleTarget();
      if (
        normalized.bedtimeHour !== curSched.bedtimeHour ||
        normalized.bedtimeMinute !== curSched.bedtimeMinute ||
        normalized.targetDurationMinutes !== curSched.targetDurationMinutes
      ) {
        this.state.scheduleTarget = normalized;
        try {
          const json = JSON.stringify(normalized);
          await Promise.all([
            expoSecureStoreAdapter.setItem(STORAGE_SCHEDULE_KEY, json),
            AsyncStorage.setItem(STORAGE_SCHEDULE_KEY, json),
          ]);
        } catch {}
        changed = true;
      }
    }

    if (!Array.isArray(remoteLogs) || remoteLogs.length === 0) {
      if (changed) {
        await this.persist();
        this.notify();
      }
      return;
    }

    const todayStr = getLocalDateStr(new Date());

    const bestByDate = new Map<
      string,
      {
        id: string;
        durationMin: number;
        bedtimeIso: string;
        wakeTimeIso: string;
        wakeDateObj: Date;
      }
    >();

    for (const row of remoteLogs) {
      const dateStr =
        typeof row.local_date === 'string'
          ? row.local_date.slice(0, 10)
          : row.wake_time
          ? getLocalDateStr(new Date(row.wake_time))
          : null;
      if (!dateStr) continue;

      const durationMin = Math.max(
        1,
        Math.round(Number(row.duration_hours || 0) * 60)
      );
      const bedtimeIso = row.bed_time ? new Date(row.bed_time).toISOString() : '';
      const wakeTimeIso = row.wake_time ? new Date(row.wake_time).toISOString() : '';
      const wakeDateObj = row.wake_time ? new Date(row.wake_time) : new Date(`${dateStr}T07:00:00`);
      const id = String(row.id || `sleep_cloud_${dateStr}`);

      const prev = bestByDate.get(dateStr);
      if (!prev) {
        bestByDate.set(dateStr, { id, durationMin, bedtimeIso, wakeTimeIso, wakeDateObj });
      } else {
        const prevValid = prev.durationMin >= 30;
        const nextValid = durationMin >= 30;
        const takeNext =
          (!prevValid && nextValid) ||
          (prevValid === nextValid &&
            (durationMin > prev.durationMin ||
              (durationMin === prev.durationMin && wakeTimeIso > prev.wakeTimeIso)));
        if (takeNext) {
          bestByDate.set(dateStr, { id, durationMin, bedtimeIso, wakeTimeIso, wakeDateObj });
        }
      }
    }

    for (const [dateStr, best] of bestByDate.entries()) {
      const { recoveryScore, qualityLabel } = this.calculateRecoveryScore(best.durationMin);
      const deepSleepMinutes = best.durationMin >= 30 ? Math.round(best.durationMin * 0.25) : 0;
      const remSleepMinutes = best.durationMin >= 30 ? Math.round(best.durationMin * 0.22) : 0;
      const lightSleepMinutes = Math.max(0, best.durationMin - deepSleepMinutes - remSleepMinutes);

      const existing = this.state.history.find((h) => h.date === dateStr);
      const shouldUpdateHistory =
        !existing ||
        (best.durationMin >= 30 && existing.durationMinutes < 30) ||
        best.durationMin > existing.durationMinutes ||
        (best.durationMin >= 30 &&
          Boolean(best.wakeTimeIso) &&
          best.wakeTimeIso > (existing.wakeTimeIso || ''));

      if (shouldUpdateHistory) {
        this.addOrUpdateTodayHistory({
          id: best.id,
          date: dateStr,
          dayLabel: DAY_NAMES[isNaN(best.wakeDateObj.getDay()) ? 0 : best.wakeDateObj.getDay()],
          bedtimeIso: best.bedtimeIso,
          wakeTimeIso: best.wakeTimeIso,
          durationMinutes: best.durationMin,
          recoveryScore,
          qualityLabel,
          deepSleepMinutes,
          remSleepMinutes,
          lightSleepMinutes,
          source: 'manual',
        });
        changed = true;
      }

      if (dateStr === todayStr && !this.state.currentSession.isSleeping) {
        const cur = this.state.currentSession;
        const shouldUpdateSession =
          cur.durationMinutes === 0 ||
          (best.durationMin >= 30 && cur.durationMinutes < 30) ||
          best.durationMin > cur.durationMinutes ||
          (best.durationMin >= 30 &&
            Boolean(best.wakeTimeIso) &&
            cur.wakeTimeIso !== best.wakeTimeIso &&
            best.wakeTimeIso > (cur.wakeTimeIso || ''));

        if (shouldUpdateSession) {
          this.state.currentSession = {
            isSleeping: false,
            bedtimeIso: best.bedtimeIso || null,
            wakeTimeIso: best.wakeTimeIso || null,
            durationMinutes: best.durationMin,
            recoveryScore,
            qualityLabel,
            deepSleepMinutes,
            remSleepMinutes,
            lightSleepMinutes,
          };
          if (best.durationMin >= 30) {
            this.state.autoSleepPrompt = null;
          }
          changed = true;
        }
      }
    }

    if (changed) {
      await this.persist();
      this.notify();
    }
  }

  /**
   * Returns any real local sleep nights missing from remote Postgres `sleep_logs`
   * so widget, offline, or prior-device sessions automatically reconcile upward.
   */
  public getMissingRemoteSyncItems(remoteLogs: any[]): {
    localDate: string;
    bedTime: string;
    wakeTime: string;
    durationHours: number;
    qualityRating?: number;
  }[] {
    const remoteDateMaxHours = new Map<string, number>();
    for (const r of remoteLogs || []) {
      const dStr =
        typeof r?.local_date === 'string'
          ? r.local_date.slice(0, 10)
          : r?.wake_time
          ? getLocalDateStr(new Date(r.wake_time))
          : '';
      const hrs = Number(r?.duration_hours || 0);
      if (dStr && hrs > 0) {
        remoteDateMaxHours.set(dStr, Math.max(remoteDateMaxHours.get(dStr) || 0, hrs));
      }
    }

    const candidates: SleepHistoryItem[] = [...this.state.history];
    const todayStr = getLocalDateStr(new Date());
    const cs = this.state.currentSession;
    if (!cs.isSleeping && cs.durationMinutes > 0 && cs.bedtimeIso && cs.wakeTimeIso) {
      if (!candidates.some((c) => c.date === todayStr && c.durationMinutes >= cs.durationMinutes)) {
        candidates.push({
          id: `sleep_cur_${todayStr}`,
          date: todayStr,
          dayLabel: DAY_NAMES[new Date().getDay()],
          bedtimeIso: cs.bedtimeIso,
          wakeTimeIso: cs.wakeTimeIso,
          durationMinutes: cs.durationMinutes,
          recoveryScore: cs.recoveryScore,
          qualityLabel: cs.qualityLabel,
          deepSleepMinutes: cs.deepSleepMinutes,
          remSleepMinutes: cs.remSleepMinutes,
          lightSleepMinutes: cs.lightSleepMinutes,
          source: 'manual',
        });
      }
    }

    const missing: {
      localDate: string;
      bedTime: string;
      wakeTime: string;
      durationHours: number;
      qualityRating?: number;
    }[] = [];

    for (const item of candidates) {
      if (
        !item?.date ||
        item.durationMinutes <= 0 ||
        item.source === 'historical' ||
        item.id?.startsWith('hist_sleep_') ||
        item.id?.startsWith('empty_')
      ) {
        continue;
      }
      const durationHours = +(item.durationMinutes / 60).toFixed(2);
      const existingRemoteHours = remoteDateMaxHours.get(item.date) || 0;
      if (durationHours > existingRemoteHours + 0.05 && item.bedtimeIso && item.wakeTimeIso) {
        missing.push({
          localDate: item.date,
          bedTime: item.bedtimeIso,
          wakeTime: item.wakeTimeIso,
          durationHours,
          qualityRating:
            item.recoveryScore > 0
              ? Math.max(1, Math.min(5, Math.round(item.recoveryScore / 20)))
              : undefined,
        });
      }
    }

    return missing;
  }

  /**
   * Returns a rolling 7-day window ending today (FIFO):
   * Day 1 (today - 6 days) to Day 7 (today).
   * When day 8 arrives, it becomes Day 7, Day 7 becomes Day 6, Day 2 becomes Day 1, and Day 1 is removed.
   */
  public getWeeklySleepData(): SleepHistoryItem[] {
    const now = new Date();
    const startDate = new Date(now);
    startDate.setDate(now.getDate() - 6);

    const historyMap: Record<string, SleepHistoryItem> = {};
    this.state.history.forEach((h) => {
      if (h.source !== 'historical' && !h.id.startsWith('hist_sleep_')) {
        historyMap[h.date] = h;
      }
    });

    const todayDateStr = getLocalDateStr(now);
    const weeklyItems: SleepHistoryItem[] = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      const yr = d.getFullYear();
      const mo = String(d.getMonth() + 1).padStart(2, '0');
      const da = String(d.getDate()).padStart(2, '0');
      const dateKey = `${yr}-${mo}-${da}`;
      const dayLabel = DAY_NAMES[d.getDay()];

      if (dateKey === todayDateStr && this.state.currentSession.durationMinutes > 0) {
        weeklyItems.push({
          id: `sleep_today_${dateKey}`,
          date: dateKey,
          dayLabel,
          bedtimeIso: this.state.currentSession.bedtimeIso || '',
          wakeTimeIso: this.state.currentSession.wakeTimeIso || '',
          durationMinutes: this.state.currentSession.durationMinutes,
          recoveryScore: this.state.currentSession.recoveryScore,
          qualityLabel: this.state.currentSession.qualityLabel,
          deepSleepMinutes: this.state.currentSession.deepSleepMinutes,
          remSleepMinutes: this.state.currentSession.remSleepMinutes,
          lightSleepMinutes: this.state.currentSession.lightSleepMinutes,
          source: 'manual',
        });
      } else if (historyMap[dateKey]) {
        weeklyItems.push(historyMap[dateKey]);
      } else {
        weeklyItems.push({
          id: `empty_${dateKey}`,
          date: dateKey,
          dayLabel,
          bedtimeIso: '',
          wakeTimeIso: '',
          durationMinutes: 0,
          recoveryScore: 0,
          qualityLabel: 'No sleep logged',
          deepSleepMinutes: 0,
          remSleepMinutes: 0,
          lightSleepMinutes: 0,
          source: 'manual',
        });
      }
    }

    return weeklyItems;
  }

  private calculateRecoveryScore(minutes: number): { recoveryScore: number; qualityLabel: string } {
    if (minutes < 30) {
      // Under 30 minutes shows 0% recovery (prevents showing fake recovery on 1-2 min test taps)
      return { recoveryScore: 0, qualityLabel: 'Incomplete Rest' };
    } else if (minutes >= 480) {
      // 8+ hours
      const score = Math.min(100, Math.round(92 + Math.min(7, (minutes - 480) / 15)));
      return { recoveryScore: score, qualityLabel: 'Optimal Deep Recovery' };
    } else if (minutes >= 420) {
      // 7-8 hours
      const score = Math.round(84 + ((minutes - 420) / 60) * 8);
      return { recoveryScore: score, qualityLabel: 'Restored Balance' };
    } else if (minutes >= 360) {
      // 6-7 hours
      const score = Math.round(72 + ((minutes - 360) / 60) * 12);
      return { recoveryScore: score, qualityLabel: 'Moderate Rest' };
    } else if (minutes >= 300) {
      // 5-6 hours
      const score = Math.round(58 + ((minutes - 300) / 60) * 14);
      return { recoveryScore: score, qualityLabel: 'Light Sleep' };
    } else {
      // 30 min to 300 min (5 hours): scale recovery smoothly from 10% to 58%
      const score = Math.round(10 + ((minutes - 30) / (300 - 30)) * 48);
      return { recoveryScore: Math.min(58, Math.max(10, score)), qualityLabel: 'Minimal Rest' };
    }
  }

  private formatTime12(d: Date): string {
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const minStr = minutes < 10 ? `0${minutes}` : minutes;
    return `${hours}:${minStr} ${ampm}`;
  }

  private async persist(): Promise<void> {
    try {
      const sessStr = JSON.stringify(this.state.currentSession);
      const histStr = JSON.stringify(this.state.history);
      await Promise.all([
        expoSecureStoreAdapter.setItem(STORAGE_SESSION_KEY, sessStr),
        expoSecureStoreAdapter.setItem(STORAGE_HISTORY_KEY, histStr),
        AsyncStorage.setItem(STORAGE_SESSION_KEY, sessStr),
        AsyncStorage.setItem(STORAGE_HISTORY_KEY, histStr),
      ]);
      syncSleepWidgetToHomeScreen(this.state.currentSession).catch(() => {});
    } catch (e) {
      console.warn('[SleepService] error saving sleep state:', e);
    }
  }

  public async clearForSignOut(): Promise<void> {
    this.state = {
      currentSession: {
        isSleeping: false,
        bedtimeIso: null,
        wakeTimeIso: null,
        durationMinutes: 0,
        recoveryScore: 0,
        qualityLabel: 'No sleep logged',
        deepSleepMinutes: 0,
        remSleepMinutes: 0,
        lightSleepMinutes: 0,
      },
      history: [],
      autoSleepPrompt: null,
      scheduleTarget: { ...DEFAULT_SCHEDULE_TARGET },
    };
    const keys = [
      STORAGE_SESSION_KEY,
      STORAGE_HISTORY_KEY,
      STORAGE_LAST_ACTIVE_KEY,
      STORAGE_PROMPT_DISMISSED_KEY,
      STORAGE_SCHEDULE_KEY,
    ];
    await Promise.all(
      keys.flatMap((k) => [
        AsyncStorage.removeItem(k).catch(() => {}),
        expoSecureStoreAdapter.removeItem(k).catch(() => {}),
      ])
    );
    syncSleepWidgetToHomeScreen(this.state.currentSession).catch(() => {});
    this.notify();
  }
}

export const sleepService = SleepService.getInstance();

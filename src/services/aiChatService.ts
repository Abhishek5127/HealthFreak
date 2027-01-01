import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { fetchWithAuth, getAuthHeaders } from './apiClient';
import { PROMPT_VERSION } from '../constants/version';
import {
  ChatMessage,
  WorkoutActivityData,
  MealChartData,
  MealRecommendationData,
  MealClarificationData,
  LoggedSleepPayload,
  WaterClarificationPrompt,
  ProfileUpdatePrompt,
  RemovedMealPayload,
  ChatActionLink,
} from '../types';
import { MealAnalysisResult } from '../types/meal';
import { LimitReachedPayload } from './billingService';

export interface AudioChunkPayload {
  sequence: number;
  text: string;
  audioBase64?: string;
  mimeType?: string;
  sampleRate?: number;
}

const OPENER_INTERJECTIONS = [
  'arre', 'are', 'arey', 'arrey', 'oye', 'hey', 'oh', 'wah', 'namaste', 'hello', 'hi',
  'अरे', 'ओह', 'वाह', 'अरे वाह', 'ओए', 'नमस्ते', 'हैलो', 'हाय'
];

export function stripFormulaicOpener(text: string, userName?: string): string {
  if (!text) return '';
  let cleaned = text.trim();

  const cleanName = userName && userName !== 'Friend' ? userName.trim() : '';
  const escapedName = cleanName ? cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  const honorific = '(?:\\s+(?:ji|जी))?';

  for (const inter of OPENER_INTERJECTIONS) {
    const escInter = inter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escapedName) {
      const compRegex = new RegExp(`^(${escInter}\\s+${escapedName}${honorific}\\s*[,!:-]?\\s*)`, 'i');
      const match = cleaned.match(compRegex);
      if (match) {
        cleaned = cleaned.slice(match[1].length).trim();
        return cleaned.length > 0 ? (cleaned.charAt(0).toUpperCase() + cleaned.slice(1)) : '';
      }
    }
    const interRegex = new RegExp(`^(${escInter}\\s*[,!:-]?\\s*)`, 'i');
    const matchInter = cleaned.match(interRegex);
    if (matchInter) {
      cleaned = cleaned.slice(matchInter[1].length).trim();
      return cleaned.length > 0 ? (cleaned.charAt(0).toUpperCase() + cleaned.slice(1)) : '';
    }
  }

  if (escapedName) {
    const nameRegex = new RegExp(`^(${escapedName}${honorific}\\s*[,!:-]?\\s*)`, 'i');
    const matchName = cleaned.match(nameRegex);
    if (matchName) {
      cleaned = cleaned.slice(matchName[1].length).trim();
      return cleaned.length > 0 ? (cleaned.charAt(0).toUpperCase() + cleaned.slice(1)) : '';
    }
  }

  return cleaned;
}

function getExplicitLocalBackendUrl(): string | null {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname || 'localhost';
    const isLocalHost =
      host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.');
    if (!isLocalHost) return null;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('local_backend') === '1' || process.env.EXPO_PUBLIC_USE_LOCAL_BACKEND === 'true') {
        return `http://${host}:3001`;
      }
    } catch {}
    return null;
  }

  if (__DEV__ && process.env.EXPO_PUBLIC_USE_LOCAL_BACKEND === 'true') {
    const hostUri = Constants.expoConfig?.hostUri || (Constants as any).manifest2?.extra?.expoClient?.hostUri;
    if (hostUri) {
      const devHost = hostUri.split(':')[0];
      if (devHost && devHost !== 'localhost' && devHost !== '127.0.0.1') {
        return `http://${devHost}:3001`;
      }
    }
    if (Platform.OS === 'android') {
      return 'http://10.0.2.2:3001';
    }
    if (Platform.OS === 'ios') {
      return 'http://localhost:3001';
    }
  }

  return null;
}

export function getBackendBaseUrl(): string {
  // Explicit opt-in for running against a local Express server (?local_backend=1 or EXPO_PUBLIC_USE_LOCAL_BACKEND=true)
  const explicitLocal = getExplicitLocalBackendUrl();
  if (explicitLocal) {
    return explicitLocal;
  }

  // Unified cloud backend from EXPO_PUBLIC_BACKEND_URL across mobile APK, Expo Go, and --web
  const envUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
  if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl.replace(/\/$/, '');
  }

  // Fallback to local server only when no cloud URL is configured
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname || 'localhost';
    if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.')) {
      return `http://${host}:3001`;
    }
  }

  // Standalone APK and mobile devices connect directly to live Render deployment
  return 'https://healthfreak-1.onrender.com';
}

export async function askHealthCoachAI(
  message: string,
  userName = 'Friend',
  conditions: string[] = [],
  activityContext?: {
    todaySteps?: number;
    stepGoal?: number;
    distanceMeters?: number;
    caloriesBurned?: number;
    activeMinutes?: number;
    todayWaterMl?: number;
    recentSleep?: {
      date: string;
      durationMinutes: number;
      bedtimeIso?: string;
      wakeTimeIso?: string;
    }[];
    mood?: string;
  },
  userId: string = '',
  history?: { role: string; content?: string; text?: string }[],
  sessionId?: string,
  userMessageId?: string,
  coachMessageId?: string,
  callId?: string
): Promise<{
  text: string;
  suggestions: string[];
  audioBase64?: string;
  audioMime?: string;
  audioUrl?: string;
  isError?: boolean;
  end?: boolean;
  signupIncomplete?: boolean;
  workoutActivity?: WorkoutActivityData;
  mealChart?: MealChartData;
  mealRecommendation?: MealRecommendationData;
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
  waterPrompt?: WaterClarificationPrompt;
  profileUpdatePrompt?: ProfileUpdatePrompt;
  loggedWater?: { addedMl: number; totalWaterMl: number; localDate: string };
  loggedWeight?: { weightKg: number; localDate: string };
  loggedWorkout?: { exerciseName: string; durationMinutes: number; caloriesBurned?: number; localDate?: string };
  removedMeal?: RemovedMealPayload;
  routineSyncNeeded?: boolean;
  routinePatch?: any;
  actionLink?: ChatActionLink;
  limitReached?: LimitReachedPayload;
}> {
  const backendUrl = getBackendBaseUrl();

  if (__DEV__) {
    console.log('[aiChatService] Hitting backend /api/voice/chat at:', backendUrl, 'Version:', PROMPT_VERSION);
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    const res = await fetchWithAuth(`${backendUrl}/api/voice/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        userId: userId || '',
        userName,
        activityContext,
        history,
        sessionId,
        callId,
        userMessageId,
        coachMessageId,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data.text || data.end) {
        return {
          text: data.text || '',
          suggestions: data.suggestions || [
            'Log my meal',
            'Check my workout plan',
            'How is my hydration today?',
          ],
          audioBase64: data.audioBase64,
          audioMime: data.audioMime,
          audioUrl: data.audioUrl,
          end: Boolean(data.end),
          signupIncomplete: Boolean(data.signupIncomplete),
          workoutActivity: data.workoutActivity || undefined,
          mealChart: data.mealChart || undefined,
          mealRecommendation: data.mealRecommendation || undefined,
          mealClarification: data.mealClarification || undefined,
          loggedMeal: data.loggedMeal || undefined,
          loggedSleep: data.loggedSleep || undefined,
          waterPrompt: data.waterPrompt || undefined,
          profileUpdatePrompt: data.profileUpdatePrompt || undefined,
          loggedWater: data.loggedWater || undefined,
          loggedWeight: data.loggedWeight || undefined,
          loggedWorkout: data.loggedWorkout || undefined,
          removedMeal: data.removedMeal || undefined,
          routineSyncNeeded: Boolean(data.routineSyncNeeded),
          routinePatch: data.routinePatch || undefined,
          actionLink: data.actionLink || undefined,
        };
      }
    } else if (res.status === 402) {
      const errData = await res.json().catch(() => ({}));
      return {
        text: errData.error || 'Daily Coach Mack chat limit reached.',
        suggestions: ['Upgrade plan'],
        isError: true,
        limitReached: {
          code: 'LIMIT_REACHED',
          limitType: errData.limitType || 'coach_chats',
          resetsAt: errData.resetsAt || null,
          canFinishInChat: Boolean(errData.canFinishInChat),
          message: errData.error || 'Daily Coach Mack chat limit reached.',
          snapshot: errData.snapshot,
        },
      };
    } else if (res.status === 401) {
      return {
        text: 'Session expired or sign-in required. Please sign in to chat with Coach Mack.',
        suggestions: ['Sign in again'],
        isError: true,
      };
    }
  } catch (err: any) {
    if (__DEV__) {
      console.warn('[aiChatService] Backend request failed:', err?.message || err);
    }
  }

  // When backend server is unreachable, strictly return error with retry suggestions — never call a client AI provider
  return {
    text: 'Coach Mack is temporarily unreachable. Please check your network connection and try again.',
    suggestions: ['Try asking again', 'Check connection'],
    isError: true,
  };
}

interface SseCallbacks {
  onTranscript?: (data: { userTranscript: string; isEcho?: boolean }) => void;
  onTextDelta?: (delta: string) => void;
  onAudioChunk?: (chunk: AudioChunkPayload) => void;
  onEvent?: (data: any) => void;
}

/**
 * Shared incremental SSE transport across Web ReadableStream and React Native XMLHttpRequest.
 * Delivers partial text_delta and audio_chunk events as they stream rather than awaiting res.text().
 */
async function executeIncrementalSse(params: {
  url: string;
  body: Record<string, any>;
  signal?: AbortSignal;
  callbacks: SseCallbacks;
}): Promise<{ ok: boolean; status: number; events: any[]; errorJson?: any }> {
  const { url, body, signal, callbacks } = params;
  const events: any[] = [];

  const handleSseLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    try {
      const data = JSON.parse(dataStr);
      events.push(data);
      if (typeof data.userTranscript === 'string' && !data.fullText && !data.durationMs) {
        callbacks.onTranscript?.({ userTranscript: data.userTranscript, isEcho: data.isEcho });
      }
      if (data.delta) {
        callbacks.onTextDelta?.(data.delta);
      }
      if (data.audioBase64) {
        callbacks.onAudioChunk?.({
          sequence: data.sequence,
          text: data.text,
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/mp3',
          sampleRate: data.sampleRate || 22050,
        });
      }
      callbacks.onEvent?.(data);
    } catch {}
  };

  // Native / React Native: XMLHttpRequest delivers progressive responseText chunks live!
  if (typeof XMLHttpRequest !== 'undefined' && (Platform.OS !== 'web' || typeof ReadableStream === 'undefined')) {
    const headers = await getAuthHeaders({ Accept: 'text/event-stream' });
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        resolve({ ok: false, status: 0, events });
        return;
      }

      const xhr = new XMLHttpRequest();
      let processedLen = 0;
      let lineRemainder = '';
      let settled = false;

      const drainBuffer = (flushRemainder: boolean) => {
        if (signal?.aborted) return;
        const fullText = xhr.responseText || '';
        if (fullText.length <= processedLen && !flushRemainder) return;
        const newChunk = fullText.slice(processedLen);
        processedLen = fullText.length;
        const combined = lineRemainder + newChunk;
        const lines = combined.split('\n');
        lineRemainder = flushRemainder ? '' : (lines.pop() || '');
        for (const line of lines) {
          handleSseLine(line);
        }
        if (flushRemainder && lineRemainder.trim()) {
          handleSseLine(lineRemainder);
          lineRemainder = '';
        }
      };

      const onAbort = () => {
        try { xhr.abort(); } catch {}
        if (!settled) {
          settled = true;
          resolve({ ok: false, status: 0, events });
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      xhr.open('POST', url, true);
      for (const [k, v] of Object.entries(headers)) {
        xhr.setRequestHeader(k, v);
      }

      xhr.onprogress = () => {
        drainBuffer(false);
      };

      xhr.onreadystatechange = () => {
        if (xhr.readyState >= 3) {
          drainBuffer(xhr.readyState === 4);
        }
        if (xhr.readyState === 4 && !settled) {
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          let parsedErr: any = undefined;
          if (xhr.status < 200 || xhr.status >= 300) {
            try {
              parsedErr = JSON.parse(xhr.responseText || '{}');
            } catch {}
          }
          resolve({
            ok: xhr.status >= 200 && xhr.status < 300,
            status: xhr.status,
            events,
            errorJson: parsedErr,
          });
        }
      };

      xhr.onerror = () => {
        if (!settled) {
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          reject(new Error(`XHR SSE error (status ${xhr.status})`));
        }
      };

      xhr.send(JSON.stringify(body));
    });
  }

  // Web ReadableStream progressive reader
  const res = await fetchWithAuth(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errorJson = await res.json().catch(() => undefined);
    return { ok: false, status: res.status, events, errorJson };
  }

  if (res.body && typeof (res.body as any).getReader === 'function') {
    const reader = (res.body as any).getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) handleSseLine(line);
    }
    if (buffer.trim()) handleSseLine(buffer);
    return { ok: true, status: res.status, events };
  }

  const rawText = await res.text();
  for (const line of rawText.split('\n')) {
    if (signal?.aborted) break;
    handleSseLine(line);
  }
  return { ok: true, status: res.status, events };
}

/**
 * Genuine SSE streaming client for Coach Mack.
 * Streams token deltas to UI and emits chunked audio events for instant playback.
 */
export async function streamHealthCoachAI(params: {
  message: string;
  userId?: string;
  userName?: string;
  activityContext?: any;
  history?: { role: string; content?: string; text?: string }[];
  sessionId?: string;
  callId?: string;
  userMessageId?: string;
  coachMessageId?: string;
  onTextDelta?: (delta: string) => void;
  onAudioChunk?: (chunk: AudioChunkPayload) => void;
  onComplete?: (result: {
    fullText: string;
    suggestions: string[];
    end?: boolean;
    signupIncomplete?: boolean;
    completed?: boolean;
    callMode?: string;
    onboardingProgress?: {
      answeredCount: number;
      totalQuestions: number;
      remainingCount: number;
      completed: boolean;
    };
    workoutActivity?: WorkoutActivityData;
    mealChart?: MealChartData;
    mealRecommendation?: MealRecommendationData;
    mealClarification?: MealClarificationData;
    loggedMeal?: MealAnalysisResult;
    loggedSleep?: LoggedSleepPayload;
    waterPrompt?: WaterClarificationPrompt;
    profileUpdatePrompt?: ProfileUpdatePrompt;
    loggedWater?: { addedMl: number; totalWaterMl: number; localDate: string };
    loggedWeight?: { weightKg: number; localDate: string };
    loggedWorkout?: { exerciseName: string; durationMinutes: number; caloriesBurned?: number; localDate?: string };
    removedMeal?: RemovedMealPayload;
    routineSyncNeeded?: boolean;
    routinePatch?: any;
    actionLink?: ChatActionLink;
    limitReached?: LimitReachedPayload;
  }) => void;
  onRoutinePatch?: (patch: any) => void;
  onStatus?: (label: string) => void;
  signal?: AbortSignal;
}): Promise<{
  text: string;
  suggestions: string[];
  workoutActivity?: WorkoutActivityData;
  mealChart?: MealChartData;
  mealRecommendation?: MealRecommendationData;
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
  waterPrompt?: WaterClarificationPrompt;
  profileUpdatePrompt?: ProfileUpdatePrompt;
  loggedWater?: { addedMl: number; totalWaterMl: number; localDate: string };
  loggedWeight?: { weightKg: number; localDate: string };
  loggedWorkout?: { exerciseName: string; durationMinutes: number; caloriesBurned?: number; localDate?: string };
  removedMeal?: RemovedMealPayload;
  routineSyncNeeded?: boolean;
  routinePatch?: any;
  actionLink?: ChatActionLink;
  limitReached?: LimitReachedPayload;
}> {
  const backendUrl = getBackendBaseUrl();
  const { message, userId = '', userName, activityContext, history, sessionId, callId, userMessageId, coachMessageId, onTextDelta, onAudioChunk, onRoutinePatch, onStatus, onComplete, signal } = params;

  try {
    let accumulatedText = '';
    let finalSuggestions: string[] = [];
    let serverEnd = false;
    let serverSignupIncomplete = false;
    let serverCompleted = false;
    let serverCallMode: string | undefined;
    let onboardingProgress:
      | { answeredCount: number; totalQuestions: number; remainingCount: number; completed: boolean }
      | undefined;
    let workoutActivity: WorkoutActivityData | undefined;
    let mealChart: MealChartData | undefined;
    let mealRecommendation: MealRecommendationData | undefined;
    let mealClarification: MealClarificationData | undefined;
    let loggedMeal: MealAnalysisResult | undefined;
    let loggedSleep: LoggedSleepPayload | undefined;
    let waterPrompt: WaterClarificationPrompt | undefined;
    let profileUpdatePrompt: ProfileUpdatePrompt | undefined;
    let loggedWater: { addedMl: number; totalWaterMl: number; localDate: string } | undefined;
    let loggedWeight: { weightKg: number; localDate: string } | undefined;
    let loggedWorkout: { exerciseName: string; durationMinutes: number; caloriesBurned?: number; localDate?: string } | undefined;
    let removedMeal: RemovedMealPayload | undefined;
    let routineSyncNeeded = false;
    let routinePatch: any;
    let actionLink: ChatActionLink | undefined;

    const sseRes = await executeIncrementalSse({
      url: `${backendUrl}/api/voice/chat/stream`,
      body: { message, userId, userName, activityContext, history, sessionId, callId, userMessageId, coachMessageId },
      signal,
      callbacks: {
        onTextDelta: (delta) => {
          accumulatedText += delta;
          if (!signal?.aborted) onTextDelta?.(delta);
        },
        onAudioChunk: (chunk) => {
          if (!signal?.aborted) onAudioChunk?.(chunk);
        },
        onEvent: (data) => {
          if (typeof data.label === 'string' && !data.fullText) {
            onStatus?.(data.label);
          }
          if (data.fullText) {
            accumulatedText = data.fullText;
            finalSuggestions = data.suggestions || [];
          }
          if (data.workoutActivity) workoutActivity = data.workoutActivity;
          if (data.mealChart) mealChart = data.mealChart;
          if (data.mealRecommendation) mealRecommendation = data.mealRecommendation;
          if (data.mealClarification) mealClarification = data.mealClarification;
          if (data.loggedMeal) loggedMeal = data.loggedMeal;
          if (data.loggedSleep) loggedSleep = data.loggedSleep;
          if (data.waterPrompt) waterPrompt = data.waterPrompt;
          if (data.profileUpdatePrompt) profileUpdatePrompt = data.profileUpdatePrompt;
          if (data.loggedWater) loggedWater = data.loggedWater;
          if (data.loggedWeight) loggedWeight = data.loggedWeight;
          if (data.loggedWorkout) loggedWorkout = data.loggedWorkout;
          if (data.removedMeal) removedMeal = data.removedMeal;
          if (data.routinePatch) {
            routinePatch = data.routinePatch;
            onRoutinePatch?.(data.routinePatch);
          }
          if (data.routineSyncNeeded) routineSyncNeeded = true;
          if (data.actionLink) actionLink = data.actionLink;
          if (data.end) serverEnd = true;
          if (data.signupIncomplete) serverSignupIncomplete = true;
          if (typeof data.completed === 'boolean') serverCompleted = data.completed;
          if (typeof data.mode === 'string') serverCallMode = data.mode;
          if (data.onboardingProgress) onboardingProgress = data.onboardingProgress;
        },
      },
    });

    if (signal?.aborted) {
      return { text: '', suggestions: [] };
    }

    if (sseRes.ok && (accumulatedText.trim() || serverEnd || serverSignupIncomplete)) {
      const suggestions = finalSuggestions.length > 0 ? finalSuggestions : ['Check my active plan', 'Hydration target', 'Log my workout'];
      onComplete?.({
        fullText: accumulatedText.trim(),
        suggestions,
        end: serverEnd,
        signupIncomplete: serverSignupIncomplete,
        completed: serverCompleted,
        callMode: serverCallMode,
        onboardingProgress,
        workoutActivity,
        mealChart,
        mealRecommendation,
        mealClarification,
        loggedMeal,
        loggedSleep,
        waterPrompt,
        profileUpdatePrompt,
        loggedWater,
        loggedWeight,
        loggedWorkout,
        removedMeal,
        routineSyncNeeded,
        routinePatch,
        actionLink,
      });
      return {
        text: accumulatedText.trim(),
        suggestions,
        workoutActivity,
        mealChart,
        mealRecommendation,
        mealClarification,
        loggedMeal,
        loggedSleep,
        waterPrompt,
        profileUpdatePrompt,
        loggedWater,
        loggedWeight,
        loggedWorkout,
        removedMeal,
        routineSyncNeeded,
        routinePatch,
        actionLink,
      };
    } else if (!sseRes.ok) {
      if (sseRes.status === 402 || sseRes.errorJson?.code === 'LIMIT_REACHED') {
        const ej = sseRes.errorJson || {};
        const payload: LimitReachedPayload = {
          code: 'LIMIT_REACHED',
          limitType: ej.limitType || 'coach_chats',
          resetsAt: ej.resetsAt || null,
          canFinishInChat: Boolean(ej.canFinishInChat),
          message: ej.error || 'Daily Coach Mack chat limit reached.',
          snapshot: ej.snapshot,
        };
        onComplete?.({
          fullText: payload.message,
          suggestions: ['Upgrade plan'],
          limitReached: payload,
        });
        return { text: payload.message, suggestions: ['Upgrade plan'], limitReached: payload };
      }
      if (sseRes.status === 401) {
        const authMsg = 'Session expired or sign-in required. Please sign in to chat with Coach Mack.';
        onComplete?.({ fullText: authMsg, suggestions: ['Sign in again'] });
        return { text: authMsg, suggestions: ['Sign in again'] };
      }
      if (sseRes.status === 428) {
        onComplete?.({ fullText: '', suggestions: [], end: true, signupIncomplete: true });
        return { text: '', suggestions: [] };
      }
      if (sseRes.status === 409) {
        onComplete?.({ fullText: '', suggestions: [], end: true });
        return { text: '', suggestions: [] };
      }
    }

    const fallback = await askHealthCoachAI(message, userName || 'Abhishek', [], activityContext, userId, history, sessionId, userMessageId, coachMessageId, callId);
    if (signal?.aborted) return { text: '', suggestions: [] };
    onComplete?.({
      fullText: fallback.text,
      suggestions: fallback.suggestions,
      end: fallback.end,
      signupIncomplete: fallback.signupIncomplete,
      workoutActivity: fallback.workoutActivity,
      mealChart: fallback.mealChart,
      mealRecommendation: fallback.mealRecommendation,
      mealClarification: fallback.mealClarification,
      loggedMeal: fallback.loggedMeal,
      loggedSleep: fallback.loggedSleep,
      waterPrompt: fallback.waterPrompt,
      profileUpdatePrompt: fallback.profileUpdatePrompt,
      loggedWater: fallback.loggedWater,
      loggedWeight: fallback.loggedWeight,
      loggedWorkout: fallback.loggedWorkout,
      removedMeal: fallback.removedMeal,
      routineSyncNeeded: fallback.routineSyncNeeded,
      routinePatch: fallback.routinePatch,
      actionLink: fallback.actionLink,
    });
    if (fallback.routinePatch) {
      onRoutinePatch?.(fallback.routinePatch);
    }
    return fallback;
  } catch (err: any) {
    if (signal?.aborted || err?.name === 'AbortError') {
      return { text: '', suggestions: [] };
    }
    console.warn('[streamHealthCoachAI] Stream error, falling back to askHealthCoachAI:', err?.message || err);
    try {
      const fallback = await askHealthCoachAI(message, userName || 'Abhishek', [], activityContext, userId, history, sessionId, userMessageId, coachMessageId);
      if (signal?.aborted) return { text: '', suggestions: [] };
      onComplete?.({
        fullText: fallback.text,
        suggestions: fallback.suggestions,
        workoutActivity: fallback.workoutActivity,
        mealChart: fallback.mealChart,
        mealRecommendation: fallback.mealRecommendation,
        mealClarification: fallback.mealClarification,
        loggedMeal: fallback.loggedMeal,
        loggedSleep: fallback.loggedSleep,
      });
      return fallback;
    } catch {
      const errorMsg = 'Coach Mack is temporarily unreachable. Please check your network and try again.';
      onComplete?.({ fullText: errorMsg, suggestions: ['Try asking again', 'Check connection'] });
      return { text: errorMsg, suggestions: ['Try asking again'] };
    }
  }
}

export function isSelfEcho(userText: string, coachText: string): boolean {
  if (!userText || !coachText) return false;

  const cleanUser = userText
    .toLowerCase()
    .replace(/[^\w\s\u0900-\u097F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanCoach = coachText
    .toLowerCase()
    .replace(/[^\w\s\u0900-\u097F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanUser || !cleanCoach) return false;

  if (cleanUser.includes('(speaker echo') || cleanUser.includes('speaker feedback')) {
    return true;
  }

  const coachIdentityPhrases = [
    'main mack bol raha hoon',
    'main mack bol raha',
    'main mack hoon',
    'mack bol raha hoon',
    'coach mack here',
    'aapki ai health coach',
    'aapki health coach',
    'healthfreak voice coach',
    'healthfreak coach',
  ];

  for (const phrase of coachIdentityPhrases) {
    if (cleanUser.includes(phrase)) {
      return true;
    }
  }

  if (cleanUser.length >= 10 && cleanCoach.includes(cleanUser)) {
    return true;
  }

  return false;
}

export function cleanCoachReplyOnly(text: string): string {
  if (!text) return '';
  let cleaned = text.trim();

  if (cleaned.includes('"coachReply"') || cleaned.includes('"userTranscript"')) {
    const coachMatch =
      cleaned.match(/"coachReply"\s*:\s*"([\s\S]*?)(?:""|",|"\s*}|"\s*$|$)/i) ||
      cleaned.match(/"coachReply"\s*:\s*"([\s\S]*?)"/i);
    if (coachMatch && coachMatch[1]) {
      cleaned = coachMatch[1];
    }
  }

  cleaned = cleaned
    .replace(/^\{[\s\S]*?"coachReply"\s*:\s*"/i, '')
    .replace(/^[{\[\s"]+|["}\]\s]+$/g, '')
    .replace(/"userTranscript"[\s\S]*$/gi, '')
    .trim();

  return cleaned;
}

export interface AudioTurnResponse {
  userTranscript: string;
  coachReply: string;
  audioBase64?: string;
  audioMime?: string;
  audioUrl?: string;
  isEcho?: boolean;
  wrap_up?: boolean;
  end?: boolean;
  completed?: boolean;
  callMode?: string;
  onboardingProgress?: {
    answeredCount: number;
    totalQuestions: number;
    remainingCount: number;
    completed: boolean;
  };
  signupIncomplete?: boolean;
  staleCall?: boolean;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
}

export async function transcribeAndReplyAudio(
  base64Audio: string,
  mimeType = 'audio/webm',
  userName = 'Friend',
  conditions: string[] = [],
  lastCoachReply = '',
  userId = '',
  callId = '',
  isCrisis = false
): Promise<AudioTurnResponse> {
  const backendUrl = getBackendBaseUrl();

  try {
    const controller = new AbortController();
    // Allow up to 35 seconds for end-to-end Sarvam STT -> 105B LLM -> Bulbul TTS generation
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    const res = await fetchWithAuth(`${backendUrl}/api/voice/audio-turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64: base64Audio,
        mimeType,
        userName,
        lastCoachReply,
        callId,
        isCrisis,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      return {
        userTranscript: (data.userTranscript || '').trim(),
        coachReply: (data.coachReply || '').trim(),
        audioBase64: data.audioBase64,
        audioMime: data.audioMime,
        audioUrl: data.audioUrl,
        isEcho: data.isEcho || false,
        wrap_up: Boolean(data.wrap_up),
        end: Boolean(data.end),
        completed: Boolean(data.completed),
        callMode: typeof data.mode === 'string' ? data.mode : undefined,
        onboardingProgress: data.onboardingProgress,
        loggedMeal: data.loggedMeal,
        loggedSleep: data.loggedSleep,
      };
    } else if (res.status === 402) {
      const data = await res.json().catch(() => ({}));
      return {
        userTranscript: '',
        coachReply: data.error || 'Call minutes limit reached.',
        isEcho: false,
        wrap_up: true,
        end: true,
        limitReached: {
          code: 'LIMIT_REACHED',
          limitType: data.limitType || 'call_minutes',
          resetsAt: data.resetsAt || null,
          canFinishInChat: Boolean(data.canFinishInChat),
          message: data.error || 'Call minutes limit reached.',
          snapshot: data.snapshot,
        },
      } as any;
    } else if (res.status === 410 || res.status === 409 || res.status === 428) {
      const data = await res.json().catch(() => ({}));
      return {
        userTranscript: '',
        coachReply: data.coachReply || '',
        isEcho: false,
        wrap_up: true,
        end: true,
        signupIncomplete: res.status === 428 || data.code === 'SIGNUP_INCOMPLETE',
        staleCall: res.status === 409 || Boolean(data.staleCall),
      };
    }
  } catch (err: any) {
    console.warn('[transcribeAndReplyAudio] Turn request error:', err?.message || err);
  }

  return {
    userTranscript: '',
    coachReply: '',
    isEcho: false,
    wrap_up: false,
    end: false,
  };
}

/**
 * Streaming SSE audio turn client (HTTP voice fallback):
 * streams transcript, LLM tokens, and sentence-chunked Bulbul WS audio as they generate.
 */
export async function streamAudioTurn(params: {
  base64Audio: string;
  mimeType?: string;
  userName?: string;
  lastCoachReply?: string;
  callId?: string;
  isCrisis?: boolean;
  signal?: AbortSignal;
  onTranscript?: (data: { userTranscript: string; isEcho?: boolean }) => void;
  onTextDelta?: (delta: string) => void;
  onAudioChunk?: (chunk: AudioChunkPayload) => void;
}): Promise<AudioTurnResponse & { streamed?: boolean; metrics?: Record<string, any> }> {
  const backendUrl = getBackendBaseUrl();
  const { base64Audio, mimeType = 'audio/mp4', userName = 'Friend', lastCoachReply = '', callId = '', isCrisis = false, signal } = params;

  let userTranscript = '';
  let coachReply = '';
  let isEcho = false;
  let wrap_up = false;
  let end = false;
  let signupIncomplete = false;
  let staleCall = false;
  let loggedMeal: MealAnalysisResult | undefined;
  let loggedSleep: LoggedSleepPayload | undefined;
  let callMode: string | undefined;
  let onboardingProgress: AudioTurnResponse['onboardingProgress'];
  let serverCompleted = false;
  let metrics: Record<string, any> | undefined;
  let completed = false;

  try {
    const sseRes = await executeIncrementalSse({
      url: `${backendUrl}/api/voice/audio-turn-stream`,
      body: { audioBase64: base64Audio, mimeType, userName, lastCoachReply, callId, isCrisis },
      signal,
      callbacks: {
        onTranscript: (t) => {
          userTranscript = t.userTranscript || '';
          isEcho = Boolean(t.isEcho);
          params.onTranscript?.(t);
        },
        onTextDelta: (delta) => {
          coachReply += delta;
          params.onTextDelta?.(delta);
        },
        onAudioChunk: (chunk) => {
          params.onAudioChunk?.(chunk);
        },
        onEvent: (data) => {
          if (typeof data.userTranscript === 'string') userTranscript = data.userTranscript;
          if (typeof data.fullText === 'string') coachReply = data.fullText;
          if (typeof data.isEcho === 'boolean') isEcho = data.isEcho;
          if (typeof data.wrap_up === 'boolean') wrap_up = data.wrap_up;
          if (typeof data.end === 'boolean') end = data.end;
          if (typeof data.completed === 'boolean') serverCompleted = data.completed;
          if (typeof data.mode === 'string') callMode = data.mode;
          if (data.onboardingProgress) onboardingProgress = data.onboardingProgress;
          if (data.signupIncomplete) signupIncomplete = true;
          if (data.staleCall) staleCall = true;
          if (data.loggedMeal) loggedMeal = data.loggedMeal;
          if (data.loggedSleep) loggedSleep = data.loggedSleep;
          if (data.metrics) metrics = data.metrics;
          if (typeof data.durationMs === 'number') completed = true;
        },
      },
    });

    if (signal?.aborted) {
      return { userTranscript, coachReply, isEcho, wrap_up: false, end: false, streamed: true };
    }

    if (sseRes.status === 402 || sseRes.errorJson?.code === 'LIMIT_REACHED') {
      const ej = sseRes.errorJson || {};
      return {
        userTranscript: '',
        coachReply: ej.error || 'Call minutes limit reached.',
        isEcho: false,
        wrap_up: true,
        end: true,
        streamed: true,
        limitReached: {
          code: 'LIMIT_REACHED',
          limitType: ej.limitType || 'call_minutes',
          resetsAt: ej.resetsAt || null,
          canFinishInChat: Boolean(ej.canFinishInChat),
          message: ej.error || 'Call minutes limit reached.',
          snapshot: ej.snapshot,
        },
      } as any;
    }

    if (sseRes.status === 410 || sseRes.status === 409 || sseRes.status === 428) {
      return {
        userTranscript: '',
        coachReply: '',
        isEcho: false,
        wrap_up: true,
        end: true,
        signupIncomplete: sseRes.status === 428,
        staleCall: sseRes.status === 409,
        streamed: true,
      };
    }

    if (sseRes.ok && (completed || coachReply.trim() || isEcho || !userTranscript)) {
      return {
        userTranscript: userTranscript.trim(),
        coachReply: coachReply.trim(),
        isEcho,
        wrap_up,
        end,
        completed: serverCompleted,
        callMode,
        onboardingProgress,
        signupIncomplete,
        staleCall,
        loggedMeal,
        loggedSleep,
        metrics,
        streamed: true,
      };
    }
  } catch (err: any) {
    if (signal?.aborted) {
      return { userTranscript: '', coachReply: '', isEcho: false, wrap_up: false, end: false, streamed: true };
    }
    console.warn('[streamAudioTurn] SSE fallback to JSON /audio-turn:', err?.message || err);
  }

  // Fallback to legacy JSON /api/voice/audio-turn only on transport failure
  return transcribeAndReplyAudio(base64Audio, mimeType, userName, [], lastCoachReply, '', callId, isCrisis);
}

export interface PostCallPlanJobDTO {
  callId: string;
  userId: string;
  status: 'pending' | 'processing' | 'completed' | 'skipped' | 'failed';
  requestedTypes: ('workout' | 'meal')[];
  statusLabel: string;
  requestSummary?: string;
  workoutMessageId?: string;
  mealMessageId?: string;
}

export interface RemoteChatMessageDTO {
  id: string;
  sessionId: string;
  sender: 'user' | 'coach';
  text: string;
  timestamp: string;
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
  actionLink?: ChatMessage['actionLink'];
  suggestions?: string[];
}

/**
 * Fetches persisted chat messages + any active post-call generation status from PostgreSQL.
 */
export async function fetchChatHistoryWithStatusFromBackend(
  limit: number = 100
): Promise<{ messages: RemoteChatMessageDTO[]; postCallPlanJob: PostCallPlanJobDTO | null }> {
  const backendUrl = getBackendBaseUrl();
  try {
    const res = await fetchWithAuth(`${backendUrl}/api/voice/chat/history?limit=${limit}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.success && Array.isArray(data.messages)) {
        return {
          messages: data.messages,
          postCallPlanJob: data.postCallPlanJob || null,
        };
      }
    }
  } catch (err: any) {
    if (__DEV__) {
      console.warn('[aiChatService] fetchChatHistoryFromBackend error:', err?.message || err);
    }
  }
  return { messages: [], postCallPlanJob: null };
}

export async function fetchChatHistoryFromBackend(limit: number = 100): Promise<RemoteChatMessageDTO[]> {
  const { messages } = await fetchChatHistoryWithStatusFromBackend(limit);
  return messages;
}

export async function fetchPostCallPlanStatusApi(callId?: string): Promise<PostCallPlanJobDTO | null> {
  const backendUrl = getBackendBaseUrl();
  try {
    const qs = callId ? `?callId=${encodeURIComponent(callId)}` : '';
    const res = await fetchWithAuth(`${backendUrl}/api/voice/post-call-status${qs}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.success) {
        return data.job || null;
      }
    }
  } catch {}
  return null;
}

/**
 * Persists a single chat message (including optional workout / meal card metadata) to PostgreSQL immediately.
 */
export async function saveChatMessageToBackend(params: {
  id: string;
  sender: 'user' | 'coach';
  text: string;
  timestampIso?: string;
  sessionId?: string;
  workoutActivity?: WorkoutActivityData;
  mealChart?: MealChartData;
  mealRecommendation?: MealRecommendationData;
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
  waterPrompt?: WaterClarificationPrompt;
  profileUpdatePrompt?: ProfileUpdatePrompt;
  loggedWater?: { addedMl: number; totalWaterMl: number; localDate: string };
  loggedWeight?: { weightKg: number; localDate: string };
  loggedWorkout?: { exerciseName: string; durationMinutes: number; caloriesBurned?: number; localDate?: string };
  removedMeal?: RemovedMealPayload;
  routineSyncNeeded?: boolean;
  actionLink?: ChatActionLink;
  suggestions?: string[];
}): Promise<boolean> {
  const backendUrl = getBackendBaseUrl();
  try {
    const res = await fetchWithAuth(`${backendUrl}/api/voice/chat/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: params.id,
        speaker: params.sender,
        sender: params.sender,
        text: params.text,
        timestamp: params.timestampIso,
        sessionId: params.sessionId,
        ...(params.workoutActivity ? { workoutActivity: params.workoutActivity } : {}),
        ...(params.mealChart ? { mealChart: params.mealChart } : {}),
        ...(params.mealRecommendation ? { mealRecommendation: params.mealRecommendation } : {}),
        ...(params.mealClarification ? { mealClarification: params.mealClarification } : {}),
        ...(params.loggedMeal ? { loggedMeal: params.loggedMeal } : {}),
        ...(params.loggedSleep ? { loggedSleep: params.loggedSleep } : {}),
        ...(params.waterPrompt ? { waterPrompt: params.waterPrompt } : {}),
        ...(params.profileUpdatePrompt ? { profileUpdatePrompt: params.profileUpdatePrompt } : {}),
        ...(params.loggedWater ? { loggedWater: params.loggedWater } : {}),
        ...(params.loggedWeight ? { loggedWeight: params.loggedWeight } : {}),
        ...(params.loggedWorkout ? { loggedWorkout: params.loggedWorkout } : {}),
        ...(params.removedMeal ? { removedMeal: params.removedMeal } : {}),
        ...(params.routineSyncNeeded ? { routineSyncNeeded: true } : {}),
        ...(params.actionLink ? { actionLink: params.actionLink } : {}),
        ...(params.suggestions?.length ? { suggestions: params.suggestions } : {}),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function confirmWaterPromptApi(params: {
  amountMl: number;
  localDate?: string;
  messageId?: string;
  optionLabel?: string;
}): Promise<{ addedMl: number; totalWaterMl: number; localDate: string } | null> {
  const backendUrl = getBackendBaseUrl();
  try {
    const res = await fetchWithAuth(`${backendUrl}/api/voice/confirm-water-prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.success) {
        return {
          addedMl: Number(json.addedMl || params.amountMl),
          totalWaterMl: Number(json.totalWaterMl || params.amountMl),
          localDate: String(json.localDate || params.localDate || ''),
        };
      }
    }
  } catch {}
  return null;
}

export async function confirmProfileUpdateApi(params: {
  field: 'diet_type' | 'skin_type';
  value: string;
  confirmed: boolean;
  messageId?: string;
}): Promise<boolean> {
  const backendUrl = getBackendBaseUrl();
  try {
    const res = await fetchWithAuth(`${backendUrl}/api/voice/confirm-profile-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return res.ok;
  } catch {
    return false;
  }
}

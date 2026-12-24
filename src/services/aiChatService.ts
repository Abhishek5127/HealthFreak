import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { fetchWithAuth } from './apiClient';
import { PROMPT_VERSION } from '../constants/version';
import { LabReportService } from './labReportService';
import {
  ChatMessage,
  WorkoutActivityData,
  MealChartData,
  MealClarificationData,
  LoggedSleepPayload,
} from '../types';
import { MealAnalysisResult } from '../types/meal';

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

export function getBackendBaseUrl(): string {
  // If running in browser on localhost or local IP, prioritize local dev server
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname || 'localhost';
    if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.')) {
      return `http://${host}:3001`;
    }
  }

  // In development with Expo (physical phone or emulator connected to Metro), connect to host machine backend
  if (__DEV__) {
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

  const envUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
  if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl.replace(/\/$/, '');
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
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
}> {
  const backendUrl = getBackendBaseUrl();

  if (__DEV__) {
    console.log('[aiChatService] Hitting backend /api/voice/chat at:', backendUrl, 'Version:', PROMPT_VERSION);
  }

  try {
    const localLabReports = await LabReportService.getLocalReports().catch(() => []);
    const enrichedActivityContext = {
      ...(activityContext || {}),
      labReports: localLabReports.slice(0, 3),
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    const res = await fetchWithAuth(`${backendUrl}/api/voice/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        userId: userId || '',
        userName,
        activityContext: enrichedActivityContext,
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
          mealClarification: data.mealClarification || undefined,
          loggedMeal: data.loggedMeal || undefined,
          loggedSleep: data.loggedSleep || undefined,
        };
      }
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
    workoutActivity?: WorkoutActivityData;
    mealChart?: MealChartData;
    mealClarification?: MealClarificationData;
    loggedMeal?: MealAnalysisResult;
    loggedSleep?: LoggedSleepPayload;
  }) => void;
  signal?: AbortSignal;
}): Promise<{
  text: string;
  suggestions: string[];
  workoutActivity?: WorkoutActivityData;
  mealChart?: MealChartData;
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
}> {
  const backendUrl = getBackendBaseUrl();
  const { message, userId = '', userName, activityContext, history, sessionId, callId, userMessageId, coachMessageId, onTextDelta, onAudioChunk, onComplete, signal } = params;

  try {
    const localLabReports = await LabReportService.getLocalReports().catch(() => []);
    const enrichedActivityContext = {
      ...(activityContext || {}),
      labReports: localLabReports.slice(0, 3),
    };

    const res = await fetchWithAuth(`${backendUrl}/api/voice/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, userId, userName, activityContext: enrichedActivityContext, history, sessionId, callId, userMessageId, coachMessageId }),
      signal,
    });

    if (res.ok && res.body && typeof (res.body as any).getReader === 'function') {
      const reader = (res.body as any).getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let accumulatedText = '';
      let finalSuggestions: string[] = [];
      let serverEnd = false;
      let serverSignupIncomplete = false;
      let workoutActivity: WorkoutActivityData | undefined;
      let mealChart: MealChartData | undefined;
      let mealClarification: MealClarificationData | undefined;
      let loggedMeal: MealAnalysisResult | undefined;
      let loggedSleep: LoggedSleepPayload | undefined;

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

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();

          try {
            const data = JSON.parse(dataStr);
            if (data.delta) {
              accumulatedText += data.delta;
              onTextDelta?.(data.delta);
            }
            if (data.audioBase64) {
              onAudioChunk?.({
                sequence: data.sequence,
                text: data.text,
                audioBase64: data.audioBase64,
                mimeType: data.mimeType || 'audio/wav',
                sampleRate: data.sampleRate || 22050,
              });
            }
            if (data.fullText) {
              accumulatedText = data.fullText;
              finalSuggestions = data.suggestions || [];
            }
            if (data.workoutActivity) workoutActivity = data.workoutActivity;
            if (data.mealChart) mealChart = data.mealChart;
            if (data.mealClarification) mealClarification = data.mealClarification;
            if (data.loggedMeal) loggedMeal = data.loggedMeal;
            if (data.loggedSleep) loggedSleep = data.loggedSleep;
            if (data.end) serverEnd = true;
            if (data.signupIncomplete) serverSignupIncomplete = true;
          } catch {}
        }
      }

      if (accumulatedText.trim() || serverEnd || serverSignupIncomplete) {
        const suggestions = finalSuggestions.length > 0 ? finalSuggestions : ['Check my active plan', 'Hydration target', 'Log my workout'];
        onComplete?.({
          fullText: accumulatedText.trim(),
          suggestions,
          end: serverEnd,
          signupIncomplete: serverSignupIncomplete,
          workoutActivity,
          mealChart,
          mealClarification,
          loggedMeal,
          loggedSleep,
        });
        return {
          text: accumulatedText.trim(),
          suggestions,
          workoutActivity,
          mealChart,
          mealClarification,
          loggedMeal,
          loggedSleep,
        };
      }
    } else if (res.ok) {
      if (signal?.aborted) {
        return { text: '', suggestions: [] };
      }
      // React Native (iOS / Android) standard text response handling
      const rawText = await res.text();
      if (signal?.aborted) {
        return { text: '', suggestions: [] };
      }
      let accumulatedText = '';
      let finalSuggestions: string[] = [];
      let serverEnd = false;
      let serverSignupIncomplete = false;
      let workoutActivity: WorkoutActivityData | undefined;
      let mealChart: MealChartData | undefined;
      let mealClarification: MealClarificationData | undefined;
      let loggedMeal: MealAnalysisResult | undefined;
      let loggedSleep: LoggedSleepPayload | undefined;

      const lines = rawText.split('\n');
      for (const line of lines) {
        if (signal?.aborted) {
          return { text: '', suggestions: [] };
        }
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        try {
          const data = JSON.parse(dataStr);
          if (data.delta) {
            accumulatedText += data.delta;
            if (!signal?.aborted) onTextDelta?.(data.delta);
          }
          if (data.audioBase64) {
            if (!signal?.aborted) {
              onAudioChunk?.({
                sequence: data.sequence,
                text: data.text,
                audioBase64: data.audioBase64,
                mimeType: data.mimeType || 'audio/wav',
                sampleRate: data.sampleRate || 22050,
              });
            }
          }
          if (data.fullText) {
            accumulatedText = data.fullText;
            finalSuggestions = data.suggestions || [];
          }
          if (data.workoutActivity) workoutActivity = data.workoutActivity;
          if (data.mealChart) mealChart = data.mealChart;
          if (data.mealClarification) mealClarification = data.mealClarification;
          if (data.loggedMeal) loggedMeal = data.loggedMeal;
          if (data.loggedSleep) loggedSleep = data.loggedSleep;
          if (data.end) serverEnd = true;
          if (data.signupIncomplete) serverSignupIncomplete = true;
        } catch {}
      }

      if (signal?.aborted) {
        return { text: '', suggestions: [] };
      }

      if (accumulatedText.trim() || serverEnd || serverSignupIncomplete) {
        const suggestions = finalSuggestions.length > 0 ? finalSuggestions : ['Check my active plan', 'Hydration target', 'Log my workout'];
        onComplete?.({
          fullText: accumulatedText.trim(),
          suggestions,
          end: serverEnd,
          signupIncomplete: serverSignupIncomplete,
          workoutActivity,
          mealChart,
          mealClarification,
          loggedMeal,
          loggedSleep,
        });
        return {
          text: accumulatedText.trim(),
          suggestions,
          workoutActivity,
          mealChart,
          mealClarification,
          loggedMeal,
          loggedSleep,
        };
      } else {
        const fallback = await askHealthCoachAI(message, userName || 'Abhishek', [], activityContext, userId, history, sessionId, userMessageId, coachMessageId, callId);
        if (signal?.aborted) return { text: '', suggestions: [] };
        onComplete?.({
          fullText: fallback.text,
          suggestions: fallback.suggestions,
          end: fallback.end,
          signupIncomplete: fallback.signupIncomplete,
          workoutActivity: fallback.workoutActivity,
          mealChart: fallback.mealChart,
          mealClarification: fallback.mealClarification,
          loggedMeal: fallback.loggedMeal,
          loggedSleep: fallback.loggedSleep,
        });
        return fallback;
      }
    } else {
      if (res.status === 401) {
        const authMsg = 'Session expired or sign-in required. Please sign in to chat with Coach Mack.';
        onComplete?.({ fullText: authMsg, suggestions: ['Sign in again'] });
        return { text: authMsg, suggestions: ['Sign in again'] };
      }
      if (res.status === 428) {
        onComplete?.({ fullText: '', suggestions: [], end: true, signupIncomplete: true });
        return { text: '', suggestions: [] };
      }
      if (res.status === 409) {
        onComplete?.({ fullText: '', suggestions: [], end: true });
        return { text: '', suggestions: [] };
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
        mealClarification: fallback.mealClarification,
        loggedMeal: fallback.loggedMeal,
        loggedSleep: fallback.loggedSleep,
      });
      return fallback;
    }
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

  return { text: '', suggestions: [] };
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
        loggedMeal: data.loggedMeal,
        loggedSleep: data.loggedSleep,
      };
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

export interface RemoteChatMessageDTO {
  id: string;
  sessionId: string;
  sender: 'user' | 'coach';
  text: string;
  timestamp: string;
  workoutActivity?: WorkoutActivityData;
  mealChart?: MealChartData;
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
  actionLink?: ChatMessage['actionLink'];
  suggestions?: string[];
}

/**
 * Fetches persisted chat messages from PostgreSQL for the authenticated user.
 */
export async function fetchChatHistoryFromBackend(limit: number = 100): Promise<RemoteChatMessageDTO[]> {
  const backendUrl = getBackendBaseUrl();
  try {
    const res = await fetchWithAuth(`${backendUrl}/api/voice/chat/history?limit=${limit}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.success && Array.isArray(data.messages)) {
        return data.messages;
      }
    }
  } catch (err: any) {
    if (__DEV__) {
      console.warn('[aiChatService] fetchChatHistoryFromBackend error:', err?.message || err);
    }
  }
  return [];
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
  mealClarification?: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  loggedSleep?: LoggedSleepPayload;
  actionLink?: ChatMessage['actionLink'];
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
        ...(params.mealClarification ? { mealClarification: params.mealClarification } : {}),
        ...(params.loggedMeal ? { loggedMeal: params.loggedMeal } : {}),
        ...(params.loggedSleep ? { loggedSleep: params.loggedSleep } : {}),
        ...(params.actionLink ? { actionLink: params.actionLink } : {}),
        ...(params.suggestions?.length ? { suggestions: params.suggestions } : {}),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

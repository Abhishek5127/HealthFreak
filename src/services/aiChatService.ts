import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { fetchWithAuth } from './apiClient';
import { PROMPT_VERSION } from '../constants/version';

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

/**
 * Direct client-side Gemini fallback.
 * Guarantees Coach Mack answers dynamically and intelligently in warm Hinglish
 * even when the local backend server is not running or unreachable from the phone.
 */
export async function askGeminiDirect(
  message: string,
  userName = 'Friend',
  history?: { role: string; content?: string; text?: string }[]
): Promise<{ text: string; suggestions: string[] }> {
  const apiKey = (process.env.EXPO_PUBLIC_GEMINI_API_KEY || '').trim();

  if (apiKey) {
    try {
      const model = (process.env.EXPO_PUBLIC_GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const systemPrompt = `You are Coach Mack, an elite AI Health and Wellness Coach at HealthFreak.
Rules:
1. Start directly with the answer. A very short natural interjection or the user's first name may open a reply only rarely, and never in two replies in a row. Recently used openers (vary, reuse rarely): none.
2. Length & style: Keep ordinary conversation short (2 to 3 sentences). When user asks for an exercise, routine, or what to do, give a concrete prescription immediately: 3 to 4 exercises with sets and reps or duration, plus rest, home-only (up to 5 short sentences allowed).
3. Safety: Urgent-care advice ONLY for red flags (chest pain, breathlessness, fainting, numbness or tingling spreading down an arm or leg, sudden severe pain, trauma). For mild muscle strain or soreness, give safe mobility and strengthening guidance.
4. Language: Mirror the user. Hindi/Hinglish gets warm conversational Hinglish. English gets clear English.
5. Suggest 3 short relevant follow-up actions (under 4 words each).
6. No markdown, asterisks, hashtags, or emojis. Plain conversational text only.
7. Provide strict JSON output: { "text": "...", "suggestions": ["...", "...", "..."] }`;

      const cleanHistory = history && Array.isArray(history) && history.length > 0
        ? history.slice(-10).map((h) => {
            const raw = (h.content || h.text || '').trim();
            const text = h.role === 'assistant' || h.role === 'coach' ? stripFormulaicOpener(raw, userName) : raw;
            return {
              role: h.role === 'assistant' || h.role === 'coach' ? 'model' : 'user',
              parts: [{ text }],
            };
          }).filter((h) => h.parts[0].text.length > 0)
        : [];

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            ...cleanHistory,
            {
              role: 'user',
              parts: [{ text: `${systemPrompt}\n\nUser says: ${message}` }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.6,
            maxOutputTokens: 400,
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (rawText) {
          const parsed = JSON.parse(rawText);
          if (parsed.text) {
            return {
              text: stripFormulaicOpener(parsed.text.trim(), userName),
              suggestions: Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0
                ? parsed.suggestions
                : ['Check my workout plan', 'Hydration target', 'Log today meal'],
            };
          }
        }
      }
    } catch (err) {
      console.warn('[askGeminiDirect] Direct Gemini notice:', err);
    }
  }

  return {
    text: 'Coach Mack is temporarily unreachable. Please check your network connection or try again shortly.',
    suggestions: ['Try asking again', 'Check connection'],
  };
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
  },
  userId: string = '',
  history?: { role: string; content?: string; text?: string }[],
  sessionId?: string
): Promise<{ text: string; suggestions: string[]; audioBase64?: string; audioMime?: string; audioUrl?: string }> {
  const backendUrl = getBackendBaseUrl();

  if (__DEV__) {
    console.log('[aiChatService] Hitting backend /api/voice/chat at:', backendUrl, 'Version:', PROMPT_VERSION);
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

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
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data.text) {
        return {
          text: data.text,
          suggestions: data.suggestions || [
            'Log my meal',
            'Check my workout plan',
            'How is my hydration today?',
          ],
          audioBase64: data.audioBase64,
          audioMime: data.audioMime,
          audioUrl: data.audioUrl,
        };
      }
    }
  } catch (err: any) {
    if (__DEV__) {
      console.warn('[aiChatService] Backend request failed, falling back to direct Gemini:', err?.message || err);
    }
  }

  // Graceful direct client fallback ensures user never experiences a broken chat
  const directFallback = await askGeminiDirect(message, userName, history);
  return directFallback;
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
  onTextDelta?: (delta: string) => void;
  onAudioChunk?: (chunk: AudioChunkPayload) => void;
  onComplete?: (result: { fullText: string; suggestions: string[] }) => void;
  signal?: AbortSignal;
}): Promise<{ text: string; suggestions: string[] }> {
  const backendUrl = getBackendBaseUrl();
  const { message, userId = '', userName, activityContext, history, sessionId, onTextDelta, onAudioChunk, onComplete, signal } = params;

  try {
    const res = await fetchWithAuth(`${backendUrl}/api/voice/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, userId, userName, activityContext, history, sessionId }),
      signal,
    });

    if (res.ok && res.body && typeof (res.body as any).getReader === 'function') {
      const reader = (res.body as any).getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let accumulatedText = '';
      let finalSuggestions: string[] = [];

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
          } catch {}
        }
      }

      if (accumulatedText.trim()) {
        const suggestions = finalSuggestions.length > 0 ? finalSuggestions : ['Check my active plan', 'Hydration target', 'Log my workout'];
        onComplete?.({ fullText: accumulatedText.trim(), suggestions });
        return {
          text: accumulatedText.trim(),
          suggestions,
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
        } catch {}
      }

      if (signal?.aborted) {
        return { text: '', suggestions: [] };
      }

      if (accumulatedText.trim()) {
        const suggestions = finalSuggestions.length > 0 ? finalSuggestions : ['Check my active plan', 'Hydration target', 'Log my workout'];
        onComplete?.({ fullText: accumulatedText.trim(), suggestions });
        return {
          text: accumulatedText.trim(),
          suggestions,
        };
      }
    }
  } catch (err: any) {
    if (signal?.aborted || err?.name === 'AbortError') {
      return { text: '', suggestions: [] };
    }
    console.warn('[streamHealthCoachAI] Stream error, falling back to askHealthCoachAI:', err?.message || err);
    try {
      const fallback = await askHealthCoachAI(message, userName || 'Abhishek', [], activityContext, userId);
      if (signal?.aborted) return { text: '', suggestions: [] };
      onComplete?.({ fullText: fallback.text, suggestions: fallback.suggestions });
      return fallback;
    } catch {
      return { text: '', suggestions: [] };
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

export async function transcribeAndReplyAudio(
  base64Audio: string,
  mimeType = 'audio/webm',
  userName = 'Friend',
  conditions: string[] = [],
  lastCoachReply = '',
  userId = ''
): Promise<{ userTranscript: string; coachReply: string; audioBase64?: string; audioMime?: string; audioUrl?: string; isEcho?: boolean }> {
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
      };
    }
  } catch (err: any) {
    console.warn('[transcribeAndReplyAudio] Turn request error:', err?.message || err);
  }

  return {
    userTranscript: '',
    coachReply: '',
    isEcho: false,
  };
}

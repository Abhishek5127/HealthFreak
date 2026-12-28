import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { fetchWithAuth } from './apiClient';
import {
  AudioModule,
  setAudioModeAsync,
  requestRecordingPermissionsAsync,
  getRecordingPermissionsAsync,
  createAudioPlayer,
  RecordingPresets,
  type AudioRecorder,
  type AudioPlayer,
} from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import {
  streamHealthCoachAI,
  streamAudioTurn,
  type AudioChunkPayload,
  getBackendBaseUrl,
  isSelfEcho,
  cleanCoachReplyOnly,
} from './aiChatService';
import { syncService } from '../sync/syncService';
import { LimitReachedPayload } from './billingService';

export type VoiceConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'listening'
  | 'speaking'
  | 'interrupted'
  | 'disconnected'
  | 'error';

export interface VoiceSessionState {
  status: VoiceConnectionStatus;
  isMuted: boolean;
  coachTranscript: string;
  userTranscript: string;
  callDuration: number;
  errorMessage: string | null;
  provider: 'sarvam' | 'livekit' | 'gemini' | 'openai';
  isSynthetic: boolean;
  hasAudioPermission: boolean;
  audioLevel: number;
  isHandsFree: boolean;
  signupIncomplete?: boolean;
  limitReached?: LimitReachedPayload | null;
  callEndedByServer?: boolean;
  callMode?: string;
  onboardingProgress?: {
    answeredCount: number;
    totalQuestions: number;
    remainingCount: number;
    completed: boolean;
  } | null;
}

export class VoiceClientService {
  private status: VoiceConnectionStatus = 'idle';
  private isMuted: boolean = false;
  private callId: string | null = null;
  private timer: any = null;
  private durationSeconds: number = 0;
  private listeners: Set<(state: VoiceSessionState) => void> = new Set();
  private loggedDataListeners: Set<(payload: { loggedMeal?: any; loggedSleep?: any }) => void> = new Set();
  private coachTranscript: string = '';
  private userTranscript: string = '';
  private errorMessage: string | null = null;
  private provider: 'sarvam' | 'livekit' | 'gemini' | 'openai' = 'sarvam';
  private isSynthetic: boolean = true;
  private hasAudioPermission: boolean = false;
  private signupIncomplete: boolean = false;
  private limitReached: LimitReachedPayload | null = null;
  private callEndedByServer: boolean = false;
  private callMode: string = 'normal';
  private onboardingProgress: VoiceSessionState['onboardingProgress'] = null;
  private currentUserId: string = '';
  private currentUserName: string = 'Abhishek';
  private audioLevel: number = 0;
  private isHandsFree: boolean = true;
  private consolePollTimer: any = null;
  private lastEventTimestamp: number = 0;

  // Web Speech Recognition
  private recognition: any = null;
  private isRecognitionActive: boolean = false;
  private silenceTimer: any = null;
  private currentSpeechText: string = '';

  // Web MediaRecorder & VAD
  private mediaStream: any = null;
  private mediaRecorder: any = null;
  private audioChunks: any[] = [];
  private audioContext: any = null;
  private analyser: any = null;
  private animFrameId: any = null;
  private isUserSpeakingVAD: boolean = false;
  private vadSilenceStart: number = 0;
  private isProcessingTurn: boolean = false;

  // Native Mobile Recording (iOS / Android via expo-audio)
  private nativeRecorder: AudioRecorder | null = null;
  private nativeInterval: any = null;
  private currentPlayer: AudioPlayer | null = null;
  private currentWebAudio: any = null;
  private cachedIndianVoices: { hindi?: string; indianEnglish?: string } = {};
  private lastCoachReply: string = '';

  // Streaming Audio Chunk Queue + Barge-In & Session Epoch Guards
  private audioChunkQueue: AudioChunkPayload[] = [];
  private isPlayingChunkQueue: boolean = false;
  private currentStreamAbortController: AbortController | null = null;
  private playbackEpoch: number = 0;
  private sessionEpoch: number = 0;
  private resumeListenTimer: any = null;
  private interruptResumeTimer: any = null;
  private turnSpeechEndAt: number = 0;
  private turnFirstPlaybackRecorded: boolean = false;

  // Half-Duplex Audio & Idle Silence Monitoring
  private halfDuplexEnabled: boolean = true;
  private idleSilenceTimer: any = null;
  private consecutiveIdleSilences: number = 0;
  private idleSilenceDurationMs: number = 20000;

  public setHalfDuplexEnabled(enabled: boolean): void {
    this.halfDuplexEnabled = enabled;
  }

  public isHalfDuplexEnabled(): boolean {
    return this.halfDuplexEnabled;
  }

  private resetIdleSilenceTimer(): void {
    if (this.idleSilenceTimer) {
      clearTimeout(this.idleSilenceTimer);
      this.idleSilenceTimer = null;
    }
    if (this.isDisconnected() || this.status !== 'listening' || this.isMuted) return;

    this.idleSilenceTimer = setTimeout(async () => {
      if (this.isDisconnected() || this.status !== 'listening' || this.isMuted) return;

      this.consecutiveIdleSilences++;
      if (this.consecutiveIdleSilences === 1) {
        console.log('[VoiceClient] Idle silence detected (~20s). Prompting user once.');
        const promptText = 'Kya aap sun rahe hain? Main yahan hoon agar aapko koi sawaal poochna ho.';
        this.status = 'speaking';
        this.notify();
        this.speakAloud(promptText, () => {
          if (!this.isDisconnected()) {
            this.status = 'listening';
            this.notify();
            this.startListening();
          }
        });
      } else if (this.consecutiveIdleSilences >= 2) {
        console.log('[VoiceClient] Second idle silence detected (~20s). Ending call.');
        const goodbyeText = 'Lagta hai aap busy hain. Main call end kar raha hoon, take care!';
        this.status = 'speaking';
        this.notify();
        this.speakAloud(goodbyeText, () => {
          this.endSession();
        });
      }
    }, this.idleSilenceDurationMs);
  }

  private clearIdleSilenceTimer(): void {
    if (this.idleSilenceTimer) {
      clearTimeout(this.idleSilenceTimer);
      this.idleSilenceTimer = null;
    }
  }

  constructor() {
    this.initAvailableVoices();
  }

  public async initAvailableVoices(): Promise<void> {
    // Authentic neural voice (Sarvam Bulbul Shubh) is used exclusively.
    // Robotic operating system voice scanning is completely disabled.
  }

  public subscribe(listener: (state: VoiceSessionState) => void) {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeLoggedData(listener: (payload: { loggedMeal?: any; loggedSleep?: any }) => void) {
    this.loggedDataListeners.add(listener);
    return () => {
      this.loggedDataListeners.delete(listener);
    };
  }

  private emitLoggedData(payload: { loggedMeal?: any; loggedSleep?: any }) {
    if (!payload.loggedMeal && !payload.loggedSleep) return;
    this.loggedDataListeners.forEach((l) => {
      try {
        l(payload);
      } catch {}
    });
  }

  private notify() {
    const s = this.getState();
    this.listeners.forEach((l) => l(s));
  }

  private isDisconnected(): boolean {
    const s = this.status as VoiceConnectionStatus;
    return s === 'disconnected' || s === 'idle';
  }

  public getState(): VoiceSessionState {
    return {
      status: this.status,
      isMuted: this.isMuted,
      coachTranscript: this.coachTranscript,
      userTranscript: this.userTranscript,
      callDuration: this.durationSeconds,
      errorMessage: this.errorMessage,
      provider: this.provider,
      isSynthetic: this.isSynthetic,
      hasAudioPermission: this.hasAudioPermission,
      audioLevel: this.audioLevel,
      isHandsFree: this.isHandsFree,
      signupIncomplete: this.signupIncomplete,
      limitReached: this.limitReached,
      callEndedByServer: this.callEndedByServer,
      callMode: this.callMode,
      onboardingProgress: this.onboardingProgress,
    };
  }

  /**
   * Unlock browser audio context and speech synthesis on user touch.
   */
  public unlockAudio() {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch {
        // Ignored
      }
    }
    if (this.audioContext && this.audioContext.state === 'suspended') {
      try {
        this.audioContext.resume();
      } catch {
        // Ignored
      }
    }
  }

  /**
   * Enqueues an incremental audio chunk emitted by the streaming backend.
   * Immediately plays chunk 0 upon arrival, while sequentially chaining subsequent chunks.
   */
  public enqueueAudioChunk(chunk: AudioChunkPayload, epoch?: number): void {
    if (this.isDisconnected()) return;
    if (typeof epoch === 'number' && epoch !== this.playbackEpoch) return;
    if (this.currentStreamAbortController?.signal.aborted) return;
    this.audioChunkQueue.push(chunk);
    this.audioChunkQueue.sort((a, b) => a.sequence - b.sequence);

    if (!this.isPlayingChunkQueue) {
      this.playChunkQueue(this.playbackEpoch);
    }
  }

  private async playChunkQueue(expectedEpoch: number): Promise<void> {
    if (this.isPlayingChunkQueue || this.isDisconnected()) {
      this.audioChunkQueue = [];
      return;
    }
    this.isPlayingChunkQueue = true;

    try {
      while (this.audioChunkQueue.length > 0) {
        if (
          this.isDisconnected() ||
          expectedEpoch !== this.playbackEpoch ||
          this.currentStreamAbortController?.signal.aborted
        ) {
          this.audioChunkQueue = [];
          break;
        }

        const nextChunk = this.audioChunkQueue.shift();
        if (nextChunk && (nextChunk.audioBase64 || nextChunk.text)) {
          if (this.isDisconnected() || expectedEpoch !== this.playbackEpoch) break;
          this.status = 'speaking';
          this.notify();
          await this.playGeneratedAudio(
            nextChunk.audioBase64,
            nextChunk.mimeType || 'audio/mp3',
            nextChunk.text,
            undefined,
            false
          );
        }
      }
    } finally {
      this.isPlayingChunkQueue = false;
      if (!this.isDisconnected() && expectedEpoch === this.playbackEpoch) {
        this.finishTurnSpeaking();
      }
    }
  }

  public finishTurnSpeaking(): void {
    if (this.isDisconnected()) return;
    if (!this.isPlayingChunkQueue && this.audioChunkQueue.length === 0) {
      this.isProcessingTurn = false;
      if (this.callEndedByServer) {
        this.endSession();
        return;
      }
      if (this.status === 'speaking' || this.status === 'connecting') {
        this.status = 'listening';
        this.notify();
        if (this.halfDuplexEnabled) {
          // Half-duplex: resume microphone ~450ms after playback ends to prevent tail-echo capture
          if (this.resumeListenTimer) clearTimeout(this.resumeListenTimer);
          const mySession = this.sessionEpoch;
          this.resumeListenTimer = setTimeout(() => {
            this.resumeListenTimer = null;
            if (mySession === this.sessionEpoch && this.status === 'listening' && !this.isDisconnected()) {
              this.startListening();
            }
          }, 450);
        } else {
          this.startListening();
        }
      }
    }
  }

  /**
   * Plays high-fidelity human speech synthesized directly by Sarvam Bulbul neural voice
   * with authentic Indian accent and natural intonation.
   * Resolves when the audio has completely finished playing.
   */
  public playGeneratedAudio(
    audioBase64?: string,
    audioMime = 'audio/wav',
    fallbackText = '',
    audioUrl?: string,
    autoListenOnFinish = true,
    onPlaybackFinished?: () => void
  ): Promise<void> {
    if (this.status === 'disconnected' || this.status === 'idle') {
      if (onPlaybackFinished) onPlaybackFinished();
      return Promise.resolve();
    }
    this.status = 'speaking';
    if (fallbackText) {
      this.lastCoachReply = fallbackText;
    }
    this.notify();

    return new Promise<void>(async (resolve) => {
      let isDone = false;
      const onFinished = () => {
        if (isDone) return;
        isDone = true;
        if (this.status !== 'disconnected' && this.status !== 'idle') {
          if (autoListenOnFinish && !this.isPlayingChunkQueue && this.audioChunkQueue.length === 0) {
            this.finishTurnSpeaking();
          }
        }
        if (onPlaybackFinished) onPlaybackFinished();
        resolve();
      };

      // 1. Web HTML5 Audio
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          if (this.currentWebAudio) {
            try {
              this.currentWebAudio.onended = null;
              this.currentWebAudio.onerror = null;
              this.currentWebAudio.pause();
              this.currentWebAudio.src = '';
            } catch {}
            this.currentWebAudio = null;
          }

          let webSrc = '';
          if (audioUrl) {
            webSrc = audioUrl.startsWith('http') ? audioUrl : `${getBackendBaseUrl()}${audioUrl}`;
          } else if (audioBase64) {
            webSrc = `data:${audioMime};base64,${audioBase64}`;
          }

          if (webSrc) {
            const myEpoch = this.playbackEpoch;
            const mySession = this.sessionEpoch;
            if (this.isDisconnected()) {
              onFinished();
              return;
            }
            const audio = new Audio(webSrc);
            this.currentWebAudio = audio;

            const wordCount = (fallbackText || '').split(/\s+/).length;
            const watchdogMs = Math.max(4000, wordCount * 550 + 2000);
            const watchdog = setTimeout(() => {
              if (this.currentWebAudio === audio) {
                try {
                  audio.onended = null;
                  audio.onerror = null;
                  audio.pause();
                  audio.src = '';
                } catch {}
                this.currentWebAudio = null;
                onFinished();
              }
            }, watchdogMs);

            audio.onended = () => {
              clearTimeout(watchdog);
              if (this.currentWebAudio === audio) {
                this.currentWebAudio = null;
              }
              onFinished();
            };

            audio.onerror = (e) => {
              clearTimeout(watchdog);
              console.warn('[VoiceClient] Web audio error:', e);
              if (this.currentWebAudio === audio) {
                this.currentWebAudio = null;
              }
              if (myEpoch === this.playbackEpoch && mySession === this.sessionEpoch && !this.isDisconnected()) {
                this.speakAloud(fallbackText, onFinished);
              } else {
                onFinished();
              }
            };

            if (myEpoch !== this.playbackEpoch || mySession !== this.sessionEpoch || this.isDisconnected()) {
              clearTimeout(watchdog);
              this.currentWebAudio = null;
              onFinished();
              return;
            }
            if (!this.turnFirstPlaybackRecorded && this.turnSpeechEndAt > 0) {
              this.turnFirstPlaybackRecorded = true;
              const ttfaMs = Date.now() - this.turnSpeechEndAt;
              console.log(`[VoiceClient/Latency] ttfa_ms=${ttfaMs} source=web_audio`);
            }
            await audio.play();
            return;
          }
        } catch (err) {
          console.warn('[VoiceClient] Web audio play error:', err);
        }
      }

      // 2. Native Mobile (iOS / Android via expo-audio & expo-file-system)
      try {
        if (this.currentPlayer) {
          try {
            this.currentPlayer.pause();
            this.currentPlayer.release?.();
            this.currentPlayer.remove?.();
          } catch {}
          this.currentPlayer = null;
        }

        // Disengage recording mode so Android routes audio through
        // the device loudspeaker with full volume and fidelity
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
          interruptionMode: 'duckOthers',
          shouldRouteThroughEarpiece: false,
        });

        let playerSource: any = null;

        if (audioUrl) {
          const fullUrl = audioUrl.startsWith('http') ? audioUrl : `${getBackendBaseUrl()}${audioUrl}`;
          playerSource = fullUrl;
        } else if (audioBase64) {
          const ext = audioMime.toLowerCase().includes('mp3') || audioMime.toLowerCase().includes('mpeg') ? 'mp3' : 'wav';
          const speechPath = `${FileSystem.cacheDirectory || ''}healthfreak_speech_${Date.now()}.${ext}`;
          try {
            await FileSystem.writeAsStringAsync(speechPath, audioBase64, {
              encoding: FileSystem.EncodingType.Base64,
            });
            playerSource = speechPath;
          } catch (writeErr) {
            console.warn('[VoiceClient] Cache audio write notice:', writeErr);
          }
        }

        if (playerSource) {
          if (this.isDisconnected()) {
            onFinished();
            return;
          }
          const player = createAudioPlayer(playerSource);
          this.currentPlayer = player;
          try { player.volume = 1.0; } catch {}
          if (!this.turnFirstPlaybackRecorded && this.turnSpeechEndAt > 0) {
            this.turnFirstPlaybackRecorded = true;
            const ttfaMs = Date.now() - this.turnSpeechEndAt;
            console.log(`[VoiceClient/Latency] ttfa_ms=${ttfaMs} source=${playerSource.endsWith('.mp3') ? 'ws_mp3' : 'wav'}`);
          }

          const wordCount = (fallbackText || '').split(/\s+/).length;
          const watchdogMs = Math.max(5000, wordCount * 650 + 3000);
          const watchdog = setTimeout(() => {
            if (this.currentPlayer === player) {
              this.currentPlayer = null;
              try {
                player.release?.();
                player.remove?.();
              } catch {}
              onFinished();
            }
          }, watchdogMs);

          player.addListener('playbackStatusUpdate', (status: any) => {
            if (this.isDisconnected()) {
              clearTimeout(watchdog);
              if (this.currentPlayer === player) {
                this.currentPlayer = null;
                try {
                  player.pause();
                  player.release?.();
                  player.remove?.();
                } catch {}
              }
              onFinished();
              return;
            }
            if (status?.error) {
              console.warn('[VoiceClient] Player playback status error:', status.error);
              clearTimeout(watchdog);
              if (this.currentPlayer === player) {
                this.currentPlayer = null;
                onFinished();
              }
            } else if (status?.didJustFinish) {
              clearTimeout(watchdog);
              if (this.currentPlayer === player) {
                this.currentPlayer = null;
                try {
                  player.release?.();
                  player.remove?.();
                } catch {}
                onFinished();
              }
            }
          });

          player.play();
          return;
        }
      } catch (err) {
        console.warn('[VoiceClient] Native player error, falling back to TTS:', err);
      }

      // If audio playback failed or no source, finish cleanly without robotic voice
      onFinished();
    });
  }

  /**
   * Speaks text aloud through authentic neural audio (Sarvam Bulbul Shubh).
   * Robotic operating system / browser TTS is completely disabled.
   */
  public async speakAloud(text: string, onEnd?: () => void) {
    if (this.isDisconnected()) {
      if (onEnd) onEnd();
      return;
    }
    if (!text || !text.trim()) {
      if (onEnd) onEnd();
      return;
    }

    const mySession = this.sessionEpoch;
    const myEpoch = this.playbackEpoch;
    this.status = 'speaking';
    this.lastCoachReply = text;
    this.notify();

    // Request genuine neural TTS audio from backend
    try {
      const backendUrl = getBackendBaseUrl();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(`${backendUrl}/api/voice/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, speaker: 'shubh' }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (mySession !== this.sessionEpoch || myEpoch !== this.playbackEpoch || this.isDisconnected()) {
        if (onEnd) onEnd();
        return;
      }

      if (res.ok) {
        const data = await res.json();
        if (data.audioBase64) {
          if (mySession !== this.sessionEpoch || myEpoch !== this.playbackEpoch || this.isDisconnected()) {
            if (onEnd) onEnd();
            return;
          }
          await this.playGeneratedAudio(data.audioBase64, 'audio/wav', text, undefined, false, onEnd);
          return;
        }
      }
    } catch (err) {
      console.warn('[VoiceClient] Neural TTS synthesis notice:', err);
    }

    if (mySession !== this.sessionEpoch || myEpoch !== this.playbackEpoch || this.isDisconnected()) {
      if (onEnd) onEnd();
      return;
    }

    // High-reliability local device speech synthesis fallback (expo-speech)
    // Ensures Coach Mack is never completely silent even when cloud TTS is slow or offline
    try {
      Speech.speak(text, {
        language: 'hi-IN',
        pitch: 1.0,
        rate: 0.95,
        onDone: () => {
          if (mySession === this.sessionEpoch && myEpoch === this.playbackEpoch && this.status === 'speaking') {
            this.status = 'listening';
            this.notify();
            this.startListening();
          }
          if (onEnd) onEnd();
        },
        onError: () => {
          if (mySession === this.sessionEpoch && myEpoch === this.playbackEpoch && this.status === 'speaking') {
            this.status = 'listening';
            this.notify();
            this.startListening();
          }
          if (onEnd) onEnd();
        },
      });
      return;
    } catch {
      // Gracefully transition to listening if local speech synthesis fails
    }

    setTimeout(() => {
      if (mySession === this.sessionEpoch && myEpoch === this.playbackEpoch && this.status === 'speaking') {
        this.status = 'listening';
        this.notify();
        this.startListening();
      }
      if (onEnd) onEnd();
    }, 1200);
  }

  /**
   * Explicitly requests microphone permissions on Native Mobile and Web platforms.
   */
  public async requestPermission(): Promise<boolean> {
    if (Platform.OS !== 'web') {
      try {
        const { granted } = await requestRecordingPermissionsAsync();
        this.hasAudioPermission = granted;
        if (granted) {
          await setAudioModeAsync({
            allowsRecording: true,
            playsInSilentMode: true,
            interruptionMode: 'duckOthers',
            shouldRouteThroughEarpiece: false,
          });
        }
        this.notify();
        return granted;
      } catch (err: any) {
        console.error('[VoiceClient] requestPermission error:', err?.message || err);
        return false;
      }
    } else {
      await this.initMicrophone();
      return this.hasAudioPermission;
    }
  }

  /**
   * Initializes microphone capture on BOTH Native Mobile and Web platforms.
   */
  public async initMicrophone(): Promise<void> {
    // -------------------------------------------------------------
    // A. Native Mobile (Expo Go on iOS / Android via expo-audio)
    // -------------------------------------------------------------
    if (Platform.OS !== 'web') {
      try {
        const current = await getRecordingPermissionsAsync();
        if (current.granted) {
          this.hasAudioPermission = true;
        } else {
          const req = await requestRecordingPermissionsAsync();
          this.hasAudioPermission = req.granted;
        }
        this.notify();

        if (this.hasAudioPermission) {
          await setAudioModeAsync({
            allowsRecording: true,
            playsInSilentMode: true,
            interruptionMode: 'duckOthers',
            shouldRouteThroughEarpiece: false,
          });
        } else {
          console.warn('[VoiceClient] Mobile microphone permission was denied by user.');
        }
      } catch (err: any) {
        console.error('[VoiceClient] Mobile audio permission error:', err?.message || err);
      }
      return;
    }

    // -------------------------------------------------------------
    // B. Web Platform (Chrome, Edge, Safari, Firefox)
    // -------------------------------------------------------------
    if (typeof window === 'undefined') return;

    const initSession = this.sessionEpoch;
    if (navigator?.mediaDevices?.getUserMedia && !this.mediaStream) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        // If call was hung up while awaiting permission prompt, immediately stop acquired tracks!
        if (initSession !== this.sessionEpoch || this.isDisconnected()) {
          try {
            stream.getTracks().forEach((t: any) => t.stop());
          } catch {}
          return;
        }
        this.mediaStream = stream;
        this.hasAudioPermission = true;
        this.setupAudioAnalyser(stream);
        this.setupMediaRecorder(stream);
        this.notify();
      } catch (err: any) {
        console.warn('[VoiceClient] Web microphone stream error/denied:', err?.message || err);
        this.hasAudioPermission = false;
        this.notify();
      }
    }

    // Web Speech Recognition
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRec && !this.recognition) {
      try {
        this.recognition = new SpeechRec();
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.lang = 'en-IN';

        this.recognition.onresult = (event: any) => {
          // Ignore speech recognition feedback while Coach is speaking
          if (this.status === 'speaking') {
            return;
          }

          let interimTranscript = '';
          let finalTranscript = '';

          for (let i = event.resultIndex; i < event.results.length; i++) {
            const transcript = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              finalTranscript += transcript + ' ';
            } else {
              interimTranscript += transcript;
            }
          }

          const currentText = (finalTranscript || interimTranscript).trim();
          if (currentText) {
            this.currentSpeechText = currentText;
            this.userTranscript = currentText;
            this.status = 'listening';
            this.notify();

            if (this.silenceTimer) clearTimeout(this.silenceTimer);

            const waitMs = finalTranscript.trim() ? 350 : 680;
            this.silenceTimer = setTimeout(() => {
              if (this.currentSpeechText.trim() && !this.isProcessingTurn) {
                const phrase = this.currentSpeechText.trim();
                this.currentSpeechText = '';
                this.handleUserSpokenInput(phrase);
              }
            }, waitMs);
          }
        };

        this.recognition.onerror = (event: any) => {
          if (event.error !== 'no-speech' && event.error !== 'aborted') {
            console.log('[VoiceClient] Web SpeechRecognition:', event.error);
          }
        };

        const recSession = this.sessionEpoch;
        this.recognition.onend = () => {
          this.isRecognitionActive = false;
          if (recSession === this.sessionEpoch && this.status === 'listening' && !this.isMuted && !this.isDisconnected()) {
            try {
              this.recognition?.start();
              this.isRecognitionActive = true;
            } catch {
              // Ignore
            }
          }
        };
      } catch (e) {
        console.log('[VoiceClient] SpeechRecognition init:', e);
      }
    }
  }

  private setupAudioAnalyser(stream: any) {
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.audioContext = new AudioCtx();
        const source = this.audioContext.createMediaStreamSource(stream);
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 64;
        source.connect(this.analyser);
        this.startContinuousVADMonitor();
      }
    } catch (e) {
      console.log('[VoiceClient] Analyser setup:', e);
    }
  }

  private setupMediaRecorder(stream: any) {
    try {
      const mimeType =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const rec = new MediaRecorder(stream, { mimeType });
      this.mediaRecorder = rec;
      const recSession = this.sessionEpoch;

      rec.ondataavailable = (e: any) => {
        if (recSession !== this.sessionEpoch || this.isDisconnected()) return;
        if (e.data && e.data.size > 0) {
          this.audioChunks.push(e.data);
        }
      };

      rec.onstop = async () => {
        if (recSession !== this.sessionEpoch || this.isDisconnected()) {
          this.audioChunks = [];
          return;
        }
        if (this.audioChunks.length === 0 || this.isProcessingTurn) return;

        const blob = new Blob(this.audioChunks, { type: rec.mimeType || 'audio/webm' });
        this.audioChunks = [];

        if (blob.size < 400) return;

        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = async () => {
          if (recSession !== this.sessionEpoch || this.isDisconnected()) return;
          const result = reader.result as string;
          const base64Data = result.split(',')[1];
          // On Web: if Web Speech Recognition is active, avoid double-submitting duplicate raw audio turns
          if (base64Data && !this.isProcessingTurn && !this.isRecognitionActive) {
            await this.processRecordedAudioTurn(base64Data, blob.type);
          }
        };
      };
    } catch (e) {
      console.log('[VoiceClient] MediaRecorder setup:', e);
    }
  }

  private startContinuousVADMonitor() {
    if (!this.analyser) return;

    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const monitorSession = this.sessionEpoch;

    const checkAudioFrame = () => {
      if (monitorSession !== this.sessionEpoch || this.isDisconnected() || !this.analyser || !this.audioContext) {
        this.animFrameId = null;
        return;
      }

      this.analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < bufferLength; i++) {
        sum += dataArray[i];
      }
      const avg = sum / bufferLength;
      this.audioLevel = Math.min(100, Math.round((avg / 128) * 100));

      const isSpeakingNow = this.audioLevel > 18;

      // Continuous VAD Turn Detection on Web
      if (this.status === 'listening' && !this.isMuted) {
        if (isSpeakingNow) {
          if (!this.isUserSpeakingVAD) {
            this.isUserSpeakingVAD = true;
            this.vadSilenceStart = 0;
            if (this.mediaRecorder && this.mediaRecorder.state === 'inactive') {
              this.audioChunks = [];
              try {
                this.mediaRecorder.start(200);
              } catch {
                // Ignored
              }
            }
          }
        } else if (this.isUserSpeakingVAD) {
          const now = Date.now();
          if (this.vadSilenceStart === 0) {
            this.vadSilenceStart = now;
          } else if (now - this.vadSilenceStart > 750) {
            this.isUserSpeakingVAD = false;
            this.vadSilenceStart = 0;
            if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
              try {
                this.mediaRecorder.stop();
              } catch {
                // Ignored
              }
            }
          }
        }
      }

      this.notify();
      if (monitorSession === this.sessionEpoch && !this.isDisconnected()) {
        this.animFrameId = requestAnimationFrame(checkAudioFrame);
      } else {
        this.animFrameId = null;
      }
    };

    checkAudioFrame();
  }

  private async processRecordedAudioTurn(base64Data: string, mimeType: string) {
    if (this.isProcessingTurn) return;
    this.isProcessingTurn = true;
    this.status = 'connecting';
    this.audioChunkQueue = [];
    this.isPlayingChunkQueue = false;
    this.playbackEpoch += 1;
    const turnEpoch = this.playbackEpoch;
    this.currentStreamAbortController = new AbortController();
    this.turnSpeechEndAt = Date.now();
    this.turnFirstPlaybackRecorded = false;
    this.notify();

    let receivedStreamAudio = false;

    try {
      const result = await streamAudioTurn({
        base64Audio: base64Data,
        mimeType,
        userName: this.currentUserName || 'Abhishek',
        lastCoachReply: this.lastCoachReply,
        callId: this.callId || '',
        signal: this.currentStreamAbortController.signal,
        onTranscript: (t) => {
          if (turnEpoch !== this.playbackEpoch || this.isDisconnected()) return;
          if (!t.isEcho && t.userTranscript) {
            this.userTranscript = t.userTranscript;
            this.coachTranscript = '';
            this.notify();
          }
        },
        onTextDelta: (delta) => {
          if (turnEpoch !== this.playbackEpoch || this.isDisconnected()) return;
          this.status = 'speaking';
          this.coachTranscript += delta;
          this.notify();
        },
        onAudioChunk: (chunk) => {
          if (turnEpoch !== this.playbackEpoch || this.isDisconnected()) return;
          if (chunk.audioBase64) receivedStreamAudio = true;
          this.enqueueAudioChunk(chunk, turnEpoch);
        },
      });

      if (turnEpoch !== this.playbackEpoch || this.currentStreamAbortController?.signal.aborted || this.isDisconnected()) {
        return;
      }

      const completeLatencyMs = Date.now() - this.turnSpeechEndAt;
      console.log(
        `[VoiceClient/Latency] turn_complete_ms=${completeLatencyMs} streamed=${Boolean(result.streamed)} server_metrics=${JSON.stringify(result.metrics || {})}`
      );

      if ((result as any).limitReached) {
        this.limitReached = (result as any).limitReached;
        this.callEndedByServer = true;
        this.errorMessage = this.limitReached?.message || 'Call minutes limit reached.';
        this.isProcessingTurn = false;
        this.endSession();
        return;
      }

      if (result.signupIncomplete) {
        this.signupIncomplete = true;
        this.errorMessage = 'Please complete your signup profile first.';
        this.isProcessingTurn = false;
        this.endSession();
        return;
      }

      if (result.callMode) {
        this.callMode = result.callMode;
      }
      if (result.onboardingProgress) {
        this.onboardingProgress = result.onboardingProgress;
      }

      if (result.end) {
        console.log('[VoiceClient] Server signaled call end (end: true)');
        this.callEndedByServer = true;
        const cleanReply = cleanCoachReplyOnly(result.coachReply);
        this.lastCoachReply = cleanReply;
        this.userTranscript = result.userTranscript;
        this.coachTranscript = cleanReply;
        this.status = 'speaking';
        this.isProcessingTurn = false;
        this.notify();

        if (receivedStreamAudio) {
          return;
        }
        if (cleanReply) {
          if (result.audioUrl || result.audioBase64) {
            await this.playGeneratedAudio(
              result.audioBase64,
              result.audioMime || 'audio/mp3',
              cleanReply,
              result.audioUrl,
              false,
              () => {
                this.endSession();
              }
            );
          } else {
            this.speakAloud(cleanReply, () => {
              this.endSession();
            });
          }
        } else {
          this.endSession();
        }
        return;
      }

      if (
        result.isEcho ||
        !result.coachReply?.trim() ||
        isSelfEcho(result.userTranscript, this.lastCoachReply)
      ) {
        console.log(`[VoiceClient] Speaker echo suppressed ("${result.userTranscript}"). Waiting for user.`);
        this.isProcessingTurn = false;
        this.status = 'listening';
        this.notify();
        this.startListening();
        return;
      }

      const cleanReply = cleanCoachReplyOnly(result.coachReply);
      this.lastCoachReply = cleanReply;
      this.userTranscript = result.userTranscript;
      this.coachTranscript = cleanReply;
      this.isProcessingTurn = false;
      this.emitLoggedData({ loggedMeal: result.loggedMeal, loggedSleep: result.loggedSleep });

      if (receivedStreamAudio) {
        this.finishTurnSpeaking();
        return;
      }

      this.status = 'speaking';
      this.notify();
      if (result.audioUrl || result.audioBase64) {
        await this.playGeneratedAudio(result.audioBase64, result.audioMime || 'audio/mp3', cleanReply, result.audioUrl);
      } else {
        this.speakAloud(cleanReply);
      }
    } catch (err) {
      if (turnEpoch !== this.playbackEpoch || this.isDisconnected()) return;
      console.error('[VoiceClient] Audio turn error:', err);
      this.isProcessingTurn = false;
      this.coachTranscript = 'Error: Voice turn failed. Please try speaking again.';
      this.status = 'listening';
      this.notify();
      this.startListening();
    }
  }

  /**
   * Starts listening to user's microphone across Mobile and Web.
   */
  public async startListening() {
    if (this.isDisconnected()) {
      return;
    }
    this.status = 'listening';
    this.notify();
    this.resetIdleSilenceTimer();

    if (this.isMuted) return;

    // 1. Native Mobile (iOS / Android) Recording Start with Automatic Voice Activity Detection (VAD) via expo-audio
    if (Platform.OS !== 'web') {
      try {
        if (this.nativeRecorder) {
          try {
            await this.nativeRecorder.stop();
          } catch {
            // Ignored
          }
          this.nativeRecorder = null;
        }
        if (this.nativeInterval) {
          clearInterval(this.nativeInterval);
          this.nativeInterval = null;
        }

        if (!this.hasAudioPermission) {
          const granted = await this.requestPermission();
          if (!granted) {
            console.warn('[VoiceClient] Cannot record without audio permission');
            return;
          }
        }

        await setAudioModeAsync({
          allowsRecording: true, // Keep full-duplex active
          playsInSilentMode: true,
          interruptionMode: 'duckOthers',
          shouldRouteThroughEarpiece: false, // Prevents switching to earpiece ("voice mode")!
        });

        const isAndroid = Platform.OS === 'android';
        const isIOS = Platform.OS === 'ios';

        const platformOptions = isAndroid
          ? {
              extension: '.m4a',
              sampleRate: 44100,
              numberOfChannels: 1,
              bitRate: 64000,
              isMeteringEnabled: true,
              outputFormat: 'mpeg4',
              audioEncoder: 'aac',
              audioSource: 'voice_communication', // Enables hardware DSP Acoustic Echo Cancellation (AEC)
            }
          : isIOS
          ? {
              extension: '.m4a',
              sampleRate: 44100,
              numberOfChannels: 1,
              bitRate: 64000,
              isMeteringEnabled: true,
              outputFormat: 'aac ',
              audioQuality: 127,
              linearPCMBitDepth: 16,
              linearPCMIsBigEndian: false,
              linearPCMIsFloat: false,
            }
          : {
              extension: '.webm',
              sampleRate: 44100,
              numberOfChannels: 1,
              bitRate: 64000,
              isMeteringEnabled: true,
            };

        const AudioRecorderConstructor = (AudioModule as any).AudioRecorder;
        const recorder: AudioRecorder = new AudioRecorderConstructor(platformOptions);

        await recorder.prepareToRecordAsync({
          ...RecordingPresets.HIGH_QUALITY,
          sampleRate: 44100,
          numberOfChannels: 1,
          bitRate: 64000,
          isMeteringEnabled: true,
          android: {
            outputFormat: 'mpeg4',
            audioEncoder: 'aac',
            audioSource: 'voice_communication' as any, // Hardware DSP AEC on Android
          },
          ios: {
            outputFormat: 'aac ',
            audioQuality: 127,
          },
        });
        recorder.record();
        this.nativeRecorder = recorder;
        this.hasAudioPermission = true;
        this.notify();

        let speechDetected = false;
        let speechDurationMs = 0;
        let silenceDurationMs = 0;
        let peakVoiceDb = -100;
        let consecutiveSpeechFrames = 0;
        const turnStartTime = Date.now();

        this.nativeInterval = setInterval(() => {
          if (this.status === 'disconnected' || this.status === 'idle' || !this.nativeRecorder || this.isProcessingTurn) return;

          const status = this.nativeRecorder.getStatus();
          if (!status.isRecording) return;

          // Metering on Android/iOS: range -160 dB to 0 dB
          const metering = typeof status.metering === 'number' && !isNaN(status.metering)
            ? status.metering
            : -100;

          // Normalized 0 to 100 level for fluid visual pulsing
          const level = Math.min(100, Math.max(0, Math.round(((metering + 60) / 50) * 100)));
          this.audioLevel = level;
          this.notify();

          const now = Date.now();
          const totalElapsed = now - turnStartTime;

          // While Coach is speaking, let them complete the entire sentence without auto-stopping!
          if (this.status === 'speaking') {
            return;
          }

          // Active Turn Silence Detection
          if (this.status === 'listening' && !this.isMuted) {
            // Threshold filtering ambient room hum while catching natural speech
            const isSpeechFrame = metering >= -46;
            if (isSpeechFrame) {
              consecutiveSpeechFrames++;
              // 3 consecutive frames (~240ms) confirms real speech rather than brief ambient bumps
              if (consecutiveSpeechFrames >= 3) {
                if (!speechDetected) {
                  speechDetected = true;
                  speechDurationMs = 0;
                }
                if (metering > peakVoiceDb) {
                  peakVoiceDb = metering;
                }
                speechDurationMs += 80;
                silenceDurationMs = 0; // Reset silence counter while user continues speaking
              }
            } else {
              consecutiveSpeechFrames = 0;
              if (speechDetected) {
                // User spoke, and volume has now dropped below the voice peak or quiet threshold
                const silenceThreshold = Math.max(-50, peakVoiceDb - 14);
                const isQuietNow = metering <= silenceThreshold;

                if (isQuietNow) {
                  silenceDurationMs += 80;

                  // Dynamic endpointing (~560-720ms) for faster HTTP turn handoff without clipping mid-sentence
                  const requiredSilenceMs = speechDurationMs >= 600 ? 560 : 720;

                  if (silenceDurationMs >= requiredSilenceMs) {
                    if (speechDurationMs < 400) {
                      // Too short to be real speech — reset buffer quietly instead of submitting noise
                      speechDetected = false;
                      silenceDurationMs = 0;
                      this.startListening();
                      return;
                    }
                    console.log(`[VoiceClient] End of user speech detected (${speechDurationMs}ms speech, ${silenceDurationMs}ms silence). Submitting turn...`);
                    speechDetected = false;
                    silenceDurationMs = 0;
                    this.stopListening();
                    return;
                  }
                }
              }
            }

            // Safety Guard 1: Max 12 seconds of speech per utterance
            if (speechDetected && totalElapsed > 12000) {
              console.log('[VoiceClient] Max utterance time reached, finishing turn');
              speechDetected = false;
              this.stopListening();
              return;
            }

            // Safety Guard 2: Inactivity timeout if quiet for 15s without speaking - roll over buffer
            if (!speechDetected && totalElapsed > 15000) {
              console.log('[VoiceClient] Inactivity timeout, refreshing audio buffer');
              this.startListening();
              return;
            }
          }
        }, 80);
      } catch (err) {
        console.warn('[VoiceClient] Native recording start error:', err);
      }
      return;
    }

    // 2. Web Speech Recognition Start
    if (this.recognition && !this.isRecognitionActive) {
      try {
        this.recognition.start();
        this.isRecognitionActive = true;
      } catch {
        // Ignored
      }
    }

    // 3. Web MediaRecorder Start
    if (this.mediaRecorder && this.mediaRecorder.state === 'inactive' && !this.isUserSpeakingVAD) {
      this.audioChunks = [];
      try {
        this.mediaRecorder.start(250);
      } catch {
        // Ignored
      }
    }
  }

  /**
   * Stops listening to microphone and triggers processing immediately.
   */
  public async stopListening() {
    this.clearIdleSilenceTimer();
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    // A. Native Mobile (iOS / Android) Stop & Send via expo-audio & expo-file-system
    if (Platform.OS !== 'web' && this.nativeRecorder) {
      try {
        if (this.nativeInterval) {
          clearInterval(this.nativeInterval);
          this.nativeInterval = null;
        }
        const rec = this.nativeRecorder;
        this.nativeRecorder = null;
        await rec.stop();
        const uri = rec.uri || (rec.getStatus ? rec.getStatus()?.url : null);
        console.log('[VoiceClient] Native recording completed, uri:', uri);

        if (uri) {
          let base64Data = '';
          try {
            base64Data = await FileSystem.readAsStringAsync(uri, {
              encoding: FileSystem.EncodingType.Base64,
            });
          } catch (err: any) {
            console.warn('[VoiceClient] FileSystem.readAsStringAsync error:', err?.message || err);
            try {
              const response = await fetch(uri);
              const blob = await response.blob();
              base64Data = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => {
                  const res = reader.result as string;
                  resolve(res.includes(',') ? res.split(',')[1] : res);
                };
                reader.onerror = reject;
                reader.readAsDataURL(blob);
              });
            } catch (blobErr) {
              console.warn('[VoiceClient] Fallback blob read error:', blobErr);
            }
          }

          if (this.isDisconnected()) return;
          if (base64Data && base64Data.length > 300 && !this.isProcessingTurn) {
            console.log('[VoiceClient] Submitting turn, base64 length:', base64Data.length);
            await this.processRecordedAudioTurn(base64Data, 'audio/mp4');
          } else if (!this.isProcessingTurn && !this.isDisconnected()) {
            console.warn('[VoiceClient] Audio turn was too short/empty, restarting listening');
            this.startListening();
          }
        }
      } catch (err) {
        console.warn('[VoiceClient] Native recording stop error:', err);
      }
      return;
    }

    // B. Web Speech Recognition Text Process
    if (this.currentSpeechText.trim() && !this.isProcessingTurn) {
      const phrase = this.currentSpeechText.trim();
      this.currentSpeechText = '';
      this.handleUserSpokenInput(phrase);
      return;
    }

    // C. Web MediaRecorder Stop & Send
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // Ignored
      }
    }
  }

  /**
   * Handles user spoken text, streams response tokens and incremental audio chunks.
   */
  public async handleUserSpokenInput(text: string) {
    if (!text || !text.trim()) return;

    if (this.isProcessingTurn) {
      console.log('[VoiceClient] Turn already processing, ignoring secondary trigger');
      return;
    }

    // Anti-Echo Check: If spoken text matches Coach's own reply, suppress it!
    if (this.lastCoachReply && isSelfEcho(text, this.lastCoachReply)) {
      console.log(`[VoiceClient] Suppressed echo in user input: "${text}"`);
      this.status = 'listening';
      this.notify();
      this.startListening();
      return;
    }

    this.isProcessingTurn = true;

    // Cancel any previous audio playback
    if (this.currentWebAudio) {
      try { this.currentWebAudio.pause(); } catch {}
      this.currentWebAudio = null;
    }
    if (this.currentPlayer) {
      try { this.currentPlayer.pause(); } catch {}
      this.currentPlayer = null;
    }

    // Stop microphone recording while AI generates and speaks to prevent acoustic self-interruption
    this.stopListening();

    if (this.status === 'disconnected' || this.status === 'idle') return;

    this.audioChunkQueue = [];
    this.isPlayingChunkQueue = false;
    this.playbackEpoch += 1;
    const turnEpoch = this.playbackEpoch;
    this.turnSpeechEndAt = Date.now();
    this.turnFirstPlaybackRecorded = false;
    this.currentStreamAbortController = new AbortController();

    this.userTranscript = text;
    this.coachTranscript = '';
    this.status = 'connecting';
    this.notify();

    try {
      await streamHealthCoachAI({
        message: text,
        userId: this.currentUserId,
        userName: this.currentUserName || 'Abhishek',
        callId: this.callId || undefined,
        signal: this.currentStreamAbortController.signal,
        onTextDelta: (delta) => {
          if (turnEpoch !== this.playbackEpoch || this.status === 'disconnected' || this.status === 'idle') return;
          this.status = 'speaking';
          this.coachTranscript += delta;
          this.notify();
        },
        onAudioChunk: (chunk) => {
          if (turnEpoch !== this.playbackEpoch || this.status === 'disconnected' || this.status === 'idle') return;
          this.enqueueAudioChunk(chunk, turnEpoch);
        },
        onComplete: (result) => {
          if (turnEpoch !== this.playbackEpoch || this.isDisconnected()) return;
          const totalMs = this.turnSpeechEndAt > 0 ? Date.now() - this.turnSpeechEndAt : 0;
          console.log(`[VoiceClient/Latency] speech_turn_complete_ms=${totalMs}`);
          if ((result as any).limitReached) {
        this.limitReached = (result as any).limitReached;
        this.callEndedByServer = true;
        this.errorMessage = this.limitReached?.message || 'Call minutes limit reached.';
        this.isProcessingTurn = false;
        this.endSession();
        return;
      }

      if (result.signupIncomplete) {
            this.signupIncomplete = true;
            this.errorMessage = 'Please complete your signup profile first.';
            this.endSession();
            return;
          }
          if (result.callMode) {
            this.callMode = result.callMode;
          }
          if (result.onboardingProgress) {
            this.onboardingProgress = result.onboardingProgress;
          }
          if (result.end) {
            this.callEndedByServer = true;
          }
          this.lastCoachReply = result.fullText;
          this.coachTranscript = result.fullText;
          this.emitLoggedData({ loggedMeal: result.loggedMeal, loggedSleep: result.loggedSleep });
          this.notify();
          this.finishTurnSpeaking();
        },
      });
    } catch (err: any) {
      if (this.isDisconnected() || this.currentStreamAbortController?.signal.aborted) {
        return;
      }
      console.error('[VoiceClient] Streaming turn error:', err);
      this.isProcessingTurn = false;
      this.coachTranscript = 'Error: Coach Mack could not connect. Please try speaking again.';
      this.status = 'listening';
      this.notify();
      this.startListening();
    } finally {
      if (!this.isDisconnected()) {
        this.finishTurnSpeaking();
      }
    }
  }

  /**
   * Starts a live hands-free voice session.
   */
  public async startSession(
    userId = '',
    customGreeting?: string,
    userName = 'Abhishek',
    callId?: string
  ): Promise<void> {
    if (callId && this.callId === callId && this.status !== 'idle' && this.status !== 'disconnected') {
      console.log(`[VoiceClient] Session for call ${callId} is already active (${this.status}). Skipping duplicate startSession.`);
      return;
    }
    if (!callId && this.status !== 'idle' && this.status !== 'disconnected') {
      console.log(`[VoiceClient] Session is already active (${this.status}). Skipping duplicate startSession.`);
      return;
    }

    this.sessionEpoch += 1;
    const mySession = this.sessionEpoch;
    this.playbackEpoch += 1;

    this.currentUserId = userId;
    this.currentUserName = userName;
    if (callId) {
      this.callId = callId;
    }
    this.status = 'connecting';
    this.errorMessage = null;
    this.signupIncomplete = false;
    this.limitReached = null;
    this.callEndedByServer = false;
    this.callMode = 'normal';
    this.onboardingProgress = null;
    this.durationSeconds = 0;
    this.provider = 'sarvam';
    const defaultGreeting =
      customGreeting ||
      `Coach Mack is ready. Ask anything about your fitness, nutrition, or recovery.`;
    this.coachTranscript = defaultGreeting;
    this.userTranscript = '';
    this.currentSpeechText = '';
    this.isProcessingTurn = false;
    this.lastEventTimestamp = Date.now() / 1000 - 1;
    this.notify();

    this.unlockAudio();
    await this.initMicrophone();
    if (mySession !== this.sessionEpoch || this.isDisconnected()) return;
    await this.initAvailableVoices();
    if (mySession !== this.sessionEpoch || this.isDisconnected()) return;

    const backendUrl = getBackendBaseUrl();
    const isLocalhostOnNative =
      Platform.OS !== 'web' &&
      (backendUrl.includes('localhost') || backendUrl.includes('127.0.0.1'));

    if (!isLocalhostOnNative) {
      // Query server coach configuration (half-duplex, idle silence prompt timing) with short timeout
      try {
        const configController = new AbortController();
        const configTimeout = setTimeout(() => configController.abort(), 2000);
        const configRes = await fetch(`${backendUrl}/api/config/coach`, {
          signal: configController.signal,
        });
        clearTimeout(configTimeout);
        if (mySession !== this.sessionEpoch || this.isDisconnected()) return;
        if (configRes.ok) {
          const cfg = await configRes.json();
          if (typeof cfg.half_duplex_enabled === 'boolean') {
            this.halfDuplexEnabled = cfg.half_duplex_enabled;
          }
          if (typeof cfg.idle_prompt_seconds === 'number' && cfg.idle_prompt_seconds > 0) {
            this.idleSilenceDurationMs = cfg.idle_prompt_seconds * 1000;
          }
        }
      } catch {}

      if (mySession !== this.sessionEpoch || this.isDisconnected()) return;

      try {
        // Pre-call flush (3s timeout) to ensure server context has today's metrics
        await syncService.flushPreCall(3000).catch(() => {});
        if (mySession !== this.sessionEpoch || this.isDisconnected()) return;
        const clientState = syncService.getImmediateState();

        const res = await fetchWithAuth(`${backendUrl}/api/voice/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userName, client_state: clientState }),
        });
        if (mySession !== this.sessionEpoch || this.isDisconnected()) return;

        if (res.ok) {
          const data = await res.json();
          this.callId = data.callId;
          this.provider = data.provider || 'sarvam';
          this.isSynthetic = data.isSynthetic ?? true;
          if (data.callMode) this.callMode = data.callMode;
          if (data.onboardingProgress) this.onboardingProgress = data.onboardingProgress;
        } else if (res.status === 402) {
          const data = await res.json().catch(() => ({}));
          this.limitReached = {
            code: 'LIMIT_REACHED',
            limitType: data.limitType || 'call_minutes',
            resetsAt: data.resetsAt || null,
            canFinishInChat: Boolean(data.canFinishInChat),
            message: data.error || 'Call minutes limit reached.',
            snapshot: data.snapshot,
          };
          this.errorMessage = this.limitReached.message;
          this.callEndedByServer = true;
          this.endSession();
          return;
        } else if (res.status === 428) {
          const data = await res.json().catch(() => ({}));
          this.signupIncomplete = true;
          this.errorMessage = data.error || 'Please finish your signup profile before starting a call.';
          this.endSession();
          return;
        } else if (res.status === 401) {
          console.warn('[VoiceClient] 401 on /api/voice/session: User authentication required.');
        }
      } catch (err: any) {
        console.warn('[VoiceClient] Notice establishing backend session:', err?.message || err);
      }
    }

    if (mySession !== this.sessionEpoch || this.isDisconnected()) return;

    this.status = 'connected';
    this.notify();

    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (mySession !== this.sessionEpoch || this.isDisconnected()) return;
      this.durationSeconds++;
      this.notify();
    }, 1000);

    // Dynamic greeting based on time of day, or custom scheduled call greeting
    let greeting = defaultGreeting;

    // Fetch dynamic greeting and synthesized neural audio from backend if reachable
    if (!isLocalhostOnNative) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 25000);
        const greetRes = await fetchWithAuth(`${backendUrl}/api/voice/greeting`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, userName }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (mySession !== this.sessionEpoch || this.isDisconnected()) return;

        if (greetRes.ok) {
          const greetData = await greetRes.json();
          if (mySession !== this.sessionEpoch || this.isDisconnected()) return;
          if (greetData.signupIncomplete || greetData.mode === 'signup_incomplete') {
            this.signupIncomplete = true;
            this.errorMessage = 'Please finish your signup profile before starting a call.';
            this.endSession();
            return;
          }
          if (greetData.mode) {
            this.callMode = greetData.mode;
          }
          if (greetData.onboardingProgress) {
            this.onboardingProgress = greetData.onboardingProgress;
          }
          if (!customGreeting && greetData.greeting) {
            greeting = greetData.greeting;
          }
          this.coachTranscript = greeting;
          if (greetData.audioUrl || greetData.audioBase64) {
            await this.playGeneratedAudio(
              greetData.audioBase64,
              greetData.audioMime || 'audio/wav',
              greeting,
              greetData.audioUrl,
              true // auto-listen on finish
            );
            return;
          }
        }
      } catch (greetErr) {
        console.warn('[VoiceClient] Backend greeting fetch notice:', greetErr);
      }
    }

    if (mySession !== this.sessionEpoch || this.isDisconnected()) return;

    // High-reliability speech fallback: always speak the greeting aloud!
    // Ensures Coach Mack speaks immediately upon answering, never leaving the user in dead silence.
    this.coachTranscript = greeting;
    this.speakAloud(greeting);
  }

  public toggleMute(): void {
    this.isMuted = !this.isMuted;
    if (this.mediaStream) {
      try {
        this.mediaStream.getAudioTracks().forEach((track: any) => {
          track.enabled = !this.isMuted;
        });
      } catch {}
    }
    if (this.isMuted) {
      this.stopListening();
      if (this.recognition && this.isRecognitionActive) {
        try {
          this.recognition.stop();
        } catch {}
      }
    } else if (this.status === 'listening') {
      this.startListening();
    }
    this.notify();
  }

  /**
   * Instant interruption (barge-in): stops playback, clears queued chunks,
   * invalidates playback epoch, and aborts active SSE/WebSocket TTS stream.
   */
  public interrupt(): void {
    this.playbackEpoch += 1;
    if (this.currentStreamAbortController) {
      try {
        this.currentStreamAbortController.abort();
      } catch {}
      this.currentStreamAbortController = null;
    }
    this.audioChunkQueue = [];
    this.isPlayingChunkQueue = false;
    this.isProcessingTurn = false;

    try {
      Speech.stop().catch(() => {});
    } catch {}

    if (this.currentPlayer) {
      try {
        this.currentPlayer.pause();
        this.currentPlayer.release?.();
        this.currentPlayer.remove?.();
      } catch {}
      this.currentPlayer = null;
    }
    if (this.currentWebAudio) {
      try {
        this.currentWebAudio.pause();
      } catch {}
      this.currentWebAudio = null;
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    this.status = 'interrupted';
    this.notify();

    if (this.interruptResumeTimer) clearTimeout(this.interruptResumeTimer);
    const mySession = this.sessionEpoch;
    this.interruptResumeTimer = setTimeout(() => {
      this.interruptResumeTimer = null;
      if (mySession === this.sessionEpoch && !this.isDisconnected()) {
        this.startListening();
      }
    }, 100);
  }

  public async replayLastReply(): Promise<void> {
    if (!this.lastCoachReply) return;
    this.unlockAudio();
    this.status = 'speaking';
    this.notify();
    await this.speakAloud(this.lastCoachReply);
  }

  public simulateUserUtterance(text: string): void {
    this.unlockAudio();
    this.isProcessingTurn = false;
    this.handleUserSpokenInput(text);
  }

  public endSession(): void {
    this.sessionEpoch += 1;
    this.playbackEpoch += 1;
    this.clearIdleSilenceTimer();
    this.consecutiveIdleSilences = 0;
    this.isUserSpeakingVAD = false;
    this.vadSilenceStart = 0;
    if (this.resumeListenTimer) {
      clearTimeout(this.resumeListenTimer);
      this.resumeListenTimer = null;
    }
    if (this.interruptResumeTimer) {
      clearTimeout(this.interruptResumeTimer);
      this.interruptResumeTimer = null;
    }
    this.status = 'disconnected';
    this.isProcessingTurn = false;
    this.isPlayingChunkQueue = false;
    this.audioChunkQueue = [];

    // Abort active stream immediately so no more tokens/chunks arrive
    if (this.currentStreamAbortController) {
      try {
        this.currentStreamAbortController.abort();
      } catch {}
      this.currentStreamAbortController = null;
    }

    // Stop native speech synthesis (expo-speech) immediately
    try {
      Speech.stop().catch(() => {});
    } catch {}

    // Conclude call session on backend (Rule H4: marks status=completed and enqueues extraction)
    if (this.callId) {
      const cId = this.callId;
      this.callId = null;
      try {
        const backendUrl = getBackendBaseUrl();
        fetchWithAuth(`${backendUrl}/api/voice/session/end`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ callId: cId, reason: 'client_ended' }),
        }).catch(() => {});
      } catch {}
    }

    // Stop console transcript polling and host agent process (Development only)
    if (__DEV__) {
      if (this.consolePollTimer) {
        clearInterval(this.consolePollTimer);
        this.consolePollTimer = null;
      }
      try {
        const backendUrl = getBackendBaseUrl();
        fetch(`${backendUrl}/api/voice/console/stop`, {
          method: 'POST',
        }).catch(() => {});
      } catch {}
    }

    // 1. Stop native recorder interval & recorder instance
    if (this.nativeInterval) {
      clearInterval(this.nativeInterval);
      this.nativeInterval = null;
    }
    if (this.nativeRecorder) {
      try {
        this.nativeRecorder.stop();
      } catch {
        // Ignored
      }
      this.nativeRecorder = null;
    }

    // 2. Stop audio player
    if (this.currentPlayer) {
      try {
        this.currentPlayer.pause();
        this.currentPlayer.release?.();
        this.currentPlayer.remove?.();
      } catch {}
      this.currentPlayer = null;
    }

    // 3. Stop web audio & cancel browser speech synthesis completely
    if (this.currentWebAudio) {
      try {
        this.currentWebAudio.onended = null;
        this.currentWebAudio.onerror = null;
        this.currentWebAudio.pause();
        this.currentWebAudio.src = '';
      } catch {}
      this.currentWebAudio = null;
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    // 4. Stop Web MediaRecorder cleanly WITHOUT triggering onstop upload
    if (this.mediaRecorder) {
      try {
        this.mediaRecorder.ondataavailable = null;
        this.mediaRecorder.onstop = null;
        if (this.mediaRecorder.state !== 'inactive') {
          this.mediaRecorder.stop();
        }
      } catch {}
      this.mediaRecorder = null;
      this.audioChunks = [];
    }

    // 5. CRITICAL: Close Web AudioContext & Analyser so browser releases hardware graph!
    if (this.audioContext) {
      try {
        this.audioContext.close?.().catch?.(() => {});
      } catch {}
      this.audioContext = null;
      this.analyser = null;
    }

    // 6. CRITICAL: Stop and release all browser microphone tracks!
    if (this.mediaStream) {
      try {
        this.mediaStream.getTracks().forEach((track: any) => {
          try { track.enabled = false; } catch {}
          try { track.stop(); } catch {}
        });
      } catch {}
      this.mediaStream = null;
    }

    // 7. CRITICAL: Detach handlers and stop Web SpeechRecognition completely without auto-restarting!
    if (this.recognition) {
      try {
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
        this.recognition.stop?.();
      } catch {}
      this.recognition = null;
      this.isRecognitionActive = false;
    }

    // 8. CRITICAL: Turn OFF native microphone recording session in mobile OS!
    if (Platform.OS !== 'web') {
      setAudioModeAsync({
        allowsRecording: false, // Releases the OS microphone hardware cleanly
        playsInSilentMode: false,
        interruptionMode: 'mixWithOthers',
        shouldRouteThroughEarpiece: false,
      }).catch(() => {});
    }

    // 9. Clear timers and visual frames
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }

    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    this.currentSpeechText = '';
    this.audioLevel = 0;
    this.notify();
  }
}

export const voiceClient = new VoiceClientService();

import { Platform } from 'react-native';
import { Room, RoomEvent, Track, RemoteParticipant, RemoteTrackPublication } from 'livekit-client';

export type LiveKitCallStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export interface LiveKitCallState {
  status: LiveKitCallStatus;
  isMuted: boolean;
  isSpeakerOn: boolean;
  durationSeconds: number;
  errorMessage: string | null;
  audioLevel: number; // 0 - 100 for waveform
  isAISpeaking: boolean;
  roomName: string | null;
  participantCount: number;
  connectedWebRTC: boolean;
  endedByRemote: boolean;
  endReason: string | null;
  fallbackReason?: string;
}

export interface LiveKitDataEvent {
  type: string;
  [key: string]: any;
}

export class LiveKitVoiceClient {
  private static instance: LiveKitVoiceClient;
  private room: Room | null = null;
  private state: LiveKitCallState = {
    status: 'idle',
    isMuted: false,
    isSpeakerOn: true,
    durationSeconds: 0,
    errorMessage: null,
    audioLevel: 0,
    isAISpeaking: false,
    roomName: null,
    participantCount: 0,
    connectedWebRTC: false,
    endedByRemote: false,
    endReason: null,
  };

  private timerId: any = null;
  private levelIntervalId: any = null;
  private remoteLeftTimerId: any = null;
  private intentionalDisconnect: boolean = false;
  private listeners: Set<(state: LiveKitCallState) => void> = new Set();
  private dataListeners: Set<(event: LiveKitDataEvent) => void> = new Set();
  private attachedAudioElements: any[] = [];
  private usingNativeAudioSession = false;

  public onDataEvent(listener: (event: LiveKitDataEvent) => void): () => void {
    this.dataListeners.add(listener);
    return () => this.dataListeners.delete(listener);
  }

  public isWebRTCAvailable(): boolean {
    try {
      if (Platform.OS === 'web') {
        return typeof window !== 'undefined' && 'RTCPeerConnection' in window;
      }
      return typeof (globalThis as any).RTCPeerConnection !== 'undefined';
    } catch {
      return false;
    }
  }

  public static getInstance(): LiveKitVoiceClient {
    if (!LiveKitVoiceClient.instance) {
      LiveKitVoiceClient.instance = new LiveKitVoiceClient();
    }
    return LiveKitVoiceClient.instance;
  }

  public getState(): LiveKitCallState {
    return { ...this.state };
  }

  public subscribe(listener: (state: LiveKitCallState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  private emitState(): void {
    const s = this.getState();
    for (const listener of this.listeners) {
      listener(s);
    }
  }

  /**
   * Connects to a LiveKit Room using the server-generated token and URL.
   * Returns { connectedWebRTC: true } only when genuine WebRTC room + agent are active;
   * returns { connectedWebRTC: false, reason } when Expo Go / missing token / unreachable
   * so caller falls back immediately to Phase 2 HTTP SSE/WS streaming.
   */
  public async connect(params: {
    serverUrl: string;
    token: string;
    roomName: string;
    agentWaitTimeoutMs?: number;
  }): Promise<{ connectedWebRTC: boolean; reason?: string }> {
    try {
      this.disconnect();

      if (!params.token || !params.serverUrl) {
        return { connectedWebRTC: false, reason: 'missing_livekit_token' };
      }
      if (!this.isWebRTCAvailable()) {
        console.log('[LiveKitVoiceClient] Native WebRTC driver unavailable (Expo Go). Using HTTP SSE/WS fallback.');
        return { connectedWebRTC: false, reason: 'webrtc_unavailable' };
      }

      this.state.status = 'connecting';
      this.state.roomName = params.roomName;
      this.state.errorMessage = null;
      this.state.durationSeconds = 0;
      this.state.isMuted = false;
      this.state.connectedWebRTC = false;
      this.state.endedByRemote = false;
      this.state.endReason = null;
      this.state.fallbackReason = undefined;
      this.intentionalDisconnect = false;
      this.emitState();

      console.log(`[LiveKitVoiceClient] Connecting via genuine WebRTC to ${params.serverUrl} (Room: ${params.roomName})...`);

      if (Platform.OS !== 'web') {
        try {
          const lk = require('@livekit/react-native');
          if (lk?.AudioSession) {
            await lk.AudioSession.configureAudio({
              android: {
                preferredOutputList: ['bluetooth', 'headset', 'speaker'],
                audioTypeOptions: lk.AndroidAudioTypePresets?.communication || {
                  manageAudioFocus: true,
                  audioMode: 'inCommunication',
                  audioFocusMode: 'gain',
                  audioAttributesUsageType: 'voiceCommunication',
                  audioAttributesContentType: 'speech',
                },
              },
              ios: {
                defaultOutput: 'speaker',
              },
            }).catch(() => {});
            await lk.AudioSession.startAudioSession();
            this.usingNativeAudioSession = true;
            await lk.AudioSession.selectAudioOutput('speaker').catch(() => {});
          }
        } catch (audioSessErr: any) {
          console.warn('[LiveKitVoiceClient] AudioSession warning:', audioSessErr?.message);
        }
      }

      this.room = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      this.setupRoomEvents();
      await this.room.connect(params.serverUrl, params.token);

      try {
        await this.room.localParticipant.setMicrophoneEnabled(true);
      } catch (micErr: any) {
        console.warn('[LiveKitVoiceClient] Microphone enable warning:', micErr?.message);
      }

      // Ensure an agent participant is present or joins within timeout; otherwise fall back cleanly
      const agentJoined = await this.waitForRemoteParticipant(params.agentWaitTimeoutMs ?? 5500);
      if (!agentJoined) {
        console.warn('[LiveKitVoiceClient] Remote coach agent did not join within timeout; falling back cleanly.');
        this.disconnect();
        this.state.fallbackReason = 'agent_join_timeout';
        return { connectedWebRTC: false, reason: 'agent_join_timeout' };
      }

      this.state.participantCount = (this.room?.remoteParticipants.size ?? 0) + 1;
      this.state.connectedWebRTC = true;
      this.state.status = 'connected';
      this.emitState();

      this.startDurationTimer();
      this.startAudioLevelSimulation();

      return { connectedWebRTC: true };
    } catch (err: any) {
      console.warn('[LiveKitVoiceClient] WebRTC connection failed, falling back cleanly:', err?.message || err);
      this.disconnect();
      this.state.fallbackReason = err?.message || 'webrtc_connect_failed';
      return { connectedWebRTC: false, reason: this.state.fallbackReason };
    }
  }

  private waitForRemoteParticipant(timeoutMs: number): Promise<boolean> {
    if (!this.room) return Promise.resolve(false);
    if (this.room.remoteParticipants.size > 0) return Promise.resolve(true);

    return new Promise((resolve) => {
      let settled = false;
      const onJoined = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.room?.off(RoomEvent.ParticipantConnected, onJoined);
        resolve(true);
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.room?.off(RoomEvent.ParticipantConnected, onJoined);
        resolve(Boolean(this.room && this.room.remoteParticipants.size > 0));
      }, timeoutMs);

      this.room?.on(RoomEvent.ParticipantConnected, onJoined);
    });
  }

  private setupRoomEvents(): void {
    if (!this.room) return;

    this.room.on(RoomEvent.Connected, () => {
      console.log('[LiveKitVoiceClient] Room connected successfully.');
      this.state.status = 'connected';
      this.emitState();
    });

    this.room.on(RoomEvent.Disconnected, () => {
      console.log('[LiveKitVoiceClient] Room disconnected.');
      const remoteEnded = !this.intentionalDisconnect && (this.state.connectedWebRTC || this.state.endedByRemote);
      this.state.status = 'disconnected';
      this.state.connectedWebRTC = false;
      if (remoteEnded) {
        this.state.endedByRemote = true;
        this.state.endReason = this.state.endReason || 'room_disconnected';
      }
      this.cleanup();
      this.emitState();
    });

    this.room.on(RoomEvent.Reconnecting, () => {
      this.state.status = 'reconnecting';
      this.emitState();
    });

    this.room.on(RoomEvent.Reconnected, () => {
      if (this.remoteLeftTimerId) {
        clearTimeout(this.remoteLeftTimerId);
        this.remoteLeftTimerId = null;
      }
      this.state.status = 'connected';
      this.emitState();
    });

    this.room.on(RoomEvent.ParticipantConnected, () => {
      if (this.remoteLeftTimerId) {
        clearTimeout(this.remoteLeftTimerId);
        this.remoteLeftTimerId = null;
      }
      if (this.room) {
        this.state.participantCount = this.room.remoteParticipants.size + 1;
        this.emitState();
      }
    });

    this.room.on(RoomEvent.ParticipantDisconnected, () => {
      if (this.room) {
        this.state.participantCount = this.room.remoteParticipants.size + 1;
        this.emitState();
        if (
          this.state.connectedWebRTC &&
          !this.intentionalDisconnect &&
          this.room.remoteParticipants.size === 0
        ) {
          if (this.remoteLeftTimerId) clearTimeout(this.remoteLeftTimerId);
          this.remoteLeftTimerId = setTimeout(() => {
            if (
              this.room &&
              this.room.remoteParticipants.size === 0 &&
              this.state.connectedWebRTC &&
              !this.intentionalDisconnect
            ) {
              this.state.endedByRemote = true;
              this.state.endReason = this.state.endReason || 'agent_disconnected';
              for (const listener of this.dataListeners) {
                try {
                  listener({ type: 'call_ended', reason: this.state.endReason });
                } catch {}
              }
              this.emitState();
            }
          }, 1200);
        }
      }
    });

    this.room.on(
      RoomEvent.TrackSubscribed,
      (track: Track, _publication: RemoteTrackPublication, _participant: RemoteParticipant) => {
        if (track.kind === Track.Kind.Audio) {
          console.log('[LiveKitVoiceClient] Subscribed to incoming AI audio track');
          const trackWithDelay = track as Track & { setPlayoutDelay?: (delayInSeconds: number) => void };
          if (typeof trackWithDelay.setPlayoutDelay === 'function') {
            // Target ~60ms WebRTC NetEq playout delay on Web (down from ~280-390ms default)
            trackWithDelay.setPlayoutDelay(0.06);
          }
          this.state.isAISpeaking = true;
          this.emitState();

          if (Platform.OS === 'web') {
            const el = track.attach();
            this.attachedAudioElements.push(el);
          }
        }
      }
    );

    this.room.on(
      RoomEvent.TrackUnsubscribed,
      (track: Track, _publication: RemoteTrackPublication, _participant: RemoteParticipant) => {
        if (track.kind === Track.Kind.Audio) {
          this.state.isAISpeaking = false;
          this.emitState();
          if (Platform.OS === 'web') {
            track.detach();
          }
        }
      }
    );

    this.room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      if (!this.room) return;
      const localId = this.room.localParticipant.identity;
      const remoteSpeaking = speakers.some((s) => s.identity !== localId);
      const localSpeaker = speakers.find((s) => s.identity === localId);
      this.state.isAISpeaking = remoteSpeaking;
      if (localSpeaker && typeof localSpeaker.audioLevel === 'number') {
        this.state.audioLevel = Math.min(100, Math.round(localSpeaker.audioLevel * 100));
      } else if (remoteSpeaking) {
        this.state.audioLevel = 48;
      } else {
        this.state.audioLevel = this.state.isMuted ? 0 : 10;
      }
      this.emitState();
    });

    this.room.on(RoomEvent.DataReceived, (payload: Uint8Array, _participant, _kind, topic?: string) => {
      if (topic && topic !== 'healthfreak_events') return;
      try {
        const text = typeof TextDecoder !== 'undefined'
          ? new TextDecoder().decode(payload)
          : String.fromCharCode(...Array.from(payload));
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed.type === 'string') {
          if (parsed.type === 'call_ended') {
            this.state.endedByRemote = true;
            this.state.endReason = parsed.reason || 'agent_ended';
            this.emitState();
          }
          for (const listener of this.dataListeners) {
            try {
              listener(parsed);
            } catch {}
          }
        }
      } catch {}
    });
  }

  /**
   * Toggles microphone mute state.
   */
  public async toggleMute(): Promise<boolean> {
    if (!this.room) return false;
    const newMute = !this.state.isMuted;
    await this.room.localParticipant.setMicrophoneEnabled(!newMute);
    this.state.isMuted = newMute;
    this.emitState();
    return newMute;
  }

  /**
   * Toggles speaker/remote audio mute state cleanly.
   */
  public async setSpeakerMuted(muted: boolean): Promise<boolean> {
    this.state.isSpeakerOn = !muted;
    if (Platform.OS !== 'web' && this.usingNativeAudioSession) {
      try {
        const lk = require('@livekit/react-native');
        await lk?.AudioSession?.setDefaultRemoteAudioTrackVolume?.(muted ? 0.0 : 1.0);
      } catch {}
    }
    this.emitState();
    return this.state.isSpeakerOn;
  }

  public toggleSpeaker(): boolean {
    const nextMuted = this.state.isSpeakerOn;
    this.setSpeakerMuted(nextMuted).catch(() => {});
    return !nextMuted;
  }

  private startDurationTimer(): void {
    this.stopDurationTimer();
    this.timerId = setInterval(() => {
      this.state.durationSeconds += 1;
      this.emitState();
    }, 1000);
  }

  private stopDurationTimer(): void {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private startAudioLevelSimulation(): void {
    if (this.levelIntervalId) clearInterval(this.levelIntervalId);
    this.levelIntervalId = setInterval(() => {
      if (this.state.status === 'connected') {
        // Dynamic audio amplitude for smooth reactive waveform visuals
        const base = this.state.isMuted ? 0 : 25;
        const jitter = Math.random() * 45;
        this.state.audioLevel = Math.round(base + jitter);
        this.emitState();
      }
    }, 200);
  }

  /**
   * Disconnects from the active room and releases resources.
   */
  public disconnect(): void {
    this.intentionalDisconnect = true;
    this.cleanup();
    if (this.room) {
      try {
        this.room.localParticipant?.setMicrophoneEnabled?.(false)?.catch?.(() => {});
      } catch {}
      try {
        this.room.localParticipant?.audioTrackPublications?.forEach((pub: any) => {
          try { pub.track?.stop?.(); } catch {}
        });
      } catch {}
      try {
        this.room.remoteParticipants?.forEach((rp: any) => {
          rp.audioTrackPublications?.forEach((pub: any) => {
            try {
              const detached = pub.track?.detach?.();
              if (Array.isArray(detached)) {
                detached.forEach((el: any) => {
                  try { el.pause?.(); el.srcObject = null; el.remove?.(); } catch {}
                });
              }
            } catch {}
          });
        });
      } catch {}
      try {
        this.room.disconnect(true);
      } catch {}
      this.room = null;
    }
    this.state.status = 'idle';
    this.state.audioLevel = 0;
    this.state.isAISpeaking = false;
    this.state.connectedWebRTC = false;
    this.state.endedByRemote = false;
    this.state.endReason = null;
    if (Platform.OS !== 'web' && this.usingNativeAudioSession) {
      this.usingNativeAudioSession = false;
      try {
        const lk = require('@livekit/react-native');
        lk?.AudioSession?.stopAudioSession?.().catch?.(() => {});
      } catch {}
    }
    this.emitState();
  }

  private cleanup(): void {
    this.stopDurationTimer();
    if (this.levelIntervalId) {
      clearInterval(this.levelIntervalId);
      this.levelIntervalId = null;
    }
    if (this.remoteLeftTimerId) {
      clearTimeout(this.remoteLeftTimerId);
      this.remoteLeftTimerId = null;
    }
    if (Platform.OS === 'web') {
      for (const el of this.attachedAudioElements) {
        try {
          el.pause?.();
          el.srcObject = null;
          el.remove();
        } catch {}
      }
      this.attachedAudioElements = [];
    }
  }
}

export const livekitVoiceClient = LiveKitVoiceClient.getInstance();


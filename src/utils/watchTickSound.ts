import { Platform } from 'react-native';
import { AudioPlayer, createAudioPlayer } from 'expo-audio';

const WATCH_TICK_ASSET = require('../../assets/sounds/watch_tick.wav');

let webAudioCtx: AudioContext | null = null;
let nativeTickPlayer: AudioPlayer | null = null;
let lastTickAtMs = 0;

function getWebAudioContext(): AudioContext | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!webAudioCtx) {
    webAudioCtx = new AudioCtx();
  }
  if (webAudioCtx.state === 'suspended') {
    webAudioCtx.resume().catch(() => {});
  }
  return webAudioCtx;
}

export function warmUpWatchTickAudio(): void {
  if (Platform.OS === 'web') {
    getWebAudioContext();
    return;
  }
  if (!nativeTickPlayer) {
    try {
      nativeTickPlayer = createAudioPlayer(WATCH_TICK_ASSET);
      nativeTickPlayer.volume = 0.55;
    } catch {
      nativeTickPlayer = null;
    }
  }
}

export function playWatchTickSound(clockwise = true): void {
  const nowMs = Date.now();
  if (nowMs - lastTickAtMs < 18) return;
  lastTickAtMs = nowMs;

  if (Platform.OS === 'web') {
    const ctx = getWebAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const startFreq = clockwise ? 2250 : 1850;
      const endFreq = clockwise ? 820 : 660;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.015);

      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.02);
    } catch {
      // Ignore browser autoplay block errors silently
    }
    return;
  }

  try {
    if (!nativeTickPlayer) {
      warmUpWatchTickAudio();
    }
    if (nativeTickPlayer) {
      void nativeTickPlayer
        .seekTo(0)
        .then(() => {
          nativeTickPlayer?.play();
        })
        .catch(() => {});
    }
  } catch {
    // Non-fatal audio playback guard
  }
}

import fs from 'fs';
import path from 'path';

export async function runVoiceReachabilityTests(): Promise<{ passed: boolean; details: string }> {
  const rootDir = path.resolve(__dirname, '../../');
  const voiceOverlayPath = path.join(rootDir, 'src/features/coach/VoiceOverlay.tsx');
  const liveKitCallPath = path.join(rootDir, 'src/features/coach/LiveKitVoiceCallScreen.tsx');
  const appPath = path.join(rootDir, 'App.tsx');
  const appContextPath = path.join(rootDir, 'src/state/AppContext.tsx');
  const typesPath = path.join(rootDir, 'src/types/index.ts');

  // 1. VoiceOverlay.tsx must be completely deleted
  if (fs.existsSync(voiceOverlayPath)) {
    return { passed: false, details: 'VoiceOverlay.tsx still exists on disk' };
  }

  // 2. LiveKitVoiceCallScreen.tsx must exist
  if (!fs.existsSync(liveKitCallPath)) {
    return { passed: false, details: 'LiveKitVoiceCallScreen.tsx is missing' };
  }

  // 3. App.tsx must import LiveKitVoiceCallScreen and not VoiceOverlay
  const appContent = fs.readFileSync(appPath, 'utf8');
  if (appContent.includes('VoiceOverlay')) {
    return { passed: false, details: 'App.tsx still contains references to VoiceOverlay' };
  }
  if (!appContent.includes('LiveKitVoiceCallScreen')) {
    return { passed: false, details: 'App.tsx does not mount LiveKitVoiceCallScreen' };
  }

  // 4. AppContext.tsx and types must not reference voice_overlay
  const appContextContent = fs.readFileSync(appContextPath, 'utf8');
  if (appContextContent.includes('voice_overlay')) {
    return { passed: false, details: 'AppContext.tsx still contains voice_overlay modal handler' };
  }

  const typesContent = fs.readFileSync(typesPath, 'utf8');
  if (typesContent.includes('voice_overlay')) {
    return { passed: false, details: 'ModalType in types/index.ts still includes voice_overlay' };
  }

  // 5. Verify call triggers rout to livekit_call
  const hasLiveKitCallTransition =
    appContextContent.includes("setActiveModal('livekit_call')") &&
    appContextContent.includes("activeModal === 'livekit_call'");

  if (!hasLiveKitCallTransition) {
    return { passed: false, details: 'AppContext does not route calls to livekit_call modal' };
  }

  return {
    passed: true,
    details: 'VoiceOverlay provably removed; LiveKitVoiceCallScreen consolidated as sole voice screen',
  };
}

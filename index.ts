import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Platform } from 'react-native';

// Safely register LiveKit WebRTC native globals when running in a dev/EAS native build.
// Guarded with try/catch so Expo Go continues running using the SSE/WebSocket fallback cleanly.
if (Platform.OS !== 'web') {
  try {
    const lk = require('@livekit/react-native');
    if (typeof lk?.registerGlobals === 'function') {
      lk.registerGlobals();
    }
  } catch (err) {
    console.warn('[LiveKit] Native WebRTC globals unavailable (using HTTP SSE/WS fallback):', err);
  }
}

import App from './App';

registerRootComponent(App);

// Register the Native Android Home Screen Widget Task Handler on Android only
if (Platform.OS === 'android') {
  try {
    const { registerWidgetTaskHandler } = require('react-native-android-widget');
    const { widgetTaskHandler } = require('./src/widgets/widgetTaskHandler');
    registerWidgetTaskHandler(widgetTaskHandler);
  } catch (e) {
    console.warn('[Widget] Failed to register Android widget task handler:', e);
  }
}

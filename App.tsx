import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, StyleSheet, BackHandler, Keyboard, Platform } from 'react-native';
import * as Linking from 'expo-linking';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
} from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  DMSerifDisplay_400Regular,
  DMSerifDisplay_400Regular_Italic,
} from '@expo-google-fonts/dm-serif-display';
import {
  InstrumentSerif_400Regular,
  InstrumentSerif_400Regular_Italic,
} from '@expo-google-fonts/instrument-serif';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
} from '@expo-google-fonts/manrope';

import { AppProvider, useApp } from './src/state/AppContext';
import { AuthProvider, useAuth } from './src/state/AuthContext';
import { Colors } from './src/theme/colors';
import { BottomTabBar } from './src/components/navigation/BottomTabBar';

import { SplashScreen } from './src/features/splash/SplashScreen';
import { PROMPT_VERSION } from './src/constants/version';
import { LoginScreen } from './src/features/auth/LoginScreen';
import { DashboardScreen } from './src/features/dashboard/DashboardScreen';
import { CoachChatScreen } from './src/features/coach/CoachChatScreen';
import { ProgressScreen } from './src/features/progress/ProgressScreen';
import { ProfileScreen } from './src/features/profile/ProfileScreen';

import { CheckInFlow } from './src/features/checkin/CheckInFlow';
import { ActivityDetailScreen } from './src/features/activity/ActivityDetailScreen';
import { ActivityScreen } from './src/features/activity/ActivityScreen';
import { FitnessJourneyScreen } from './src/features/activity/FitnessJourneyScreen';
import { OnboardingFlow } from './src/features/onboarding/OnboardingFlow';
import { CameraScannerScreen } from './src/features/scanner/CameraScannerScreen';
import { NutritionResultScreen } from './src/features/scanner/NutritionResultScreen';
import { ScheduleCallModal } from './src/features/coach/ScheduleCallModal';
import { IncomingCallModal } from './src/features/coach/IncomingCallModal';
import { LiveKitVoiceCallScreen } from './src/features/coach/LiveKitVoiceCallScreen';
import { MinimizedCallBanner } from './src/features/coach/MinimizedCallBanner';
import { LoadingOverlay } from './src/components/common/LoadingScreen';
import { AutoSleepPromptModal } from './src/features/dashboard/components/AutoSleepPromptModal';
import { SleepStatsScreen } from './src/features/dashboard/components/SleepStatsScreen';
import { TodaysRoutineScreen } from './src/features/routine/TodaysRoutineScreen';
import { PaywallModal } from './src/features/subscription/PaywallModal';

const MainAppContent: React.FC = () => {
  const {
    userProfile,
    activeTab,
    setActiveTab,
    activeModal,
    setActiveModal,
    activeIncomingCall,
    activeLiveKitCall,
    isLiveKitCallMinimized,
    triggerIncomingCallScreen,
    acceptIncomingCall,
    declineIncomingCall,
    minimizeActiveLiveKitCall,
    expandActiveLiveKitCall,
    endActiveLiveKitCall,
    globalLoading,
    goBack,
    openMealScanner,
    sleepSession,
    autoSleepPrompt,
    confirmAutoSleep,
    dismissAutoSleep,
    usageSnapshot,
    setUsageSnapshot,
    paywallLimitBanner,
    clearPaywallLimitBanner,
  } = useApp();
  const { user, session } = useAuth();
  const currentUserId = user?.id || session?.user?.id;
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, () => setIsKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvt, () => setIsKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const resolvedIncomingCall = useMemo(() => {
    if (!activeIncomingCall) return null;
    return {
      ...activeIncomingCall,
      userId: activeIncomingCall.userId || currentUserId || '',
    };
  }, [activeIncomingCall?.id, activeIncomingCall?.userId, currentUserId]);

  const resolvedLiveKitCall = useMemo(() => {
    if (!activeLiveKitCall?.call) return null;
    return {
      ...activeLiveKitCall.call,
      userId: activeLiveKitCall.call.userId || currentUserId || '',
    };
  }, [activeLiveKitCall?.call?.id, activeLiveKitCall?.call?.userId, currentUserId]);

  // Global Android hardware back button handler
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      return goBack();
    });
    return () => sub.remove();
  }, [goBack]);

  // Deep link handler for Home Screen widgets (e.g. healthfreak://meal-scanner)
  const openMealScannerRef = useRef(openMealScanner);
  useEffect(() => {
    openMealScannerRef.current = openMealScanner;
  }, [openMealScanner]);

  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url) return;
      if (url.includes('meal-scanner')) {
        openMealScannerRef.current();
      }
    };

    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, []);

  const renderActiveScreen = () => {
    switch (activeTab) {
      case 'home':
        return <DashboardScreen />;
      case 'plan':
        return <TodaysRoutineScreen onClose={() => setActiveTab('home')} />;
      case 'coach':
        return <CoachChatScreen />;
      case 'progress':
        return <ProgressScreen />;
      case 'profile':
        return <ProfileScreen />;
      default:
        return <DashboardScreen />;
    }
  };

  // Mandatory Onboarding Gate: If user has not completed onboarding survey, lock app until filled
  if (!userProfile?.onboardingCompleted) {
    return (
      <View style={styles.appContainer}>
        <StatusBar style="light" />
        <OnboardingFlow />
        <LoadingOverlay
          visible={globalLoading.visible}
          message={globalLoading.message}
          submessage={globalLoading.submessage}
        />
      </View>
    );
  }

  return (
    <View style={styles.appContainer}>
      <StatusBar style="light" />

      {/* Primary Tab Screen */}
      <View style={styles.screenWrapper}>{renderActiveScreen()}</View>

      {/* Persistent Bottom Tab Bar */}
      {!activeModal && !isKeyboardVisible && activeTab !== 'plan' && (
        <BottomTabBar
          activeTab={activeTab}
          onTabPress={(tab) => setActiveTab(tab)}
        />
      )}

      {/* Full-Screen Interactive Modals (Universal Overlay) */}
      {activeModal === 'checkin' && (
        <View style={styles.modalOverlay}>
          <CheckInFlow />
        </View>
      )}

      {activeModal === 'activity_session' && (
        <View style={styles.modalOverlay}>
          <ActivityDetailScreen />
        </View>
      )}

      {activeModal === 'onboarding' && (
        <View style={styles.modalOverlay}>
          <OnboardingFlow />
        </View>
      )}

      {activeModal === 'meal_scanner' && (
        <View style={styles.modalOverlay}>
          <CameraScannerScreen />
        </View>
      )}

      {activeModal === 'meal_result' && (
        <View style={styles.modalOverlay}>
          <NutritionResultScreen />
        </View>
      )}

      {activeModal === 'schedule_call' && (
        <View style={styles.modalOverlay}>
          <ScheduleCallModal
            onClose={() => setActiveModal(null)}
            onCallTriggered={(call) => triggerIncomingCallScreen(call)}
          />
        </View>
      )}

      {activeModal === 'incoming_call' && resolvedIncomingCall && (
        <View style={styles.modalOverlay}>
          <IncomingCallModal
            call={resolvedIncomingCall}
            onAccept={(call) => acceptIncomingCall(call)}
            onDecline={(callId) => declineIncomingCall(callId)}
          />
        </View>
      )}

      {/* Persistent LiveKit Call Host: stays mounted when minimized so WebRTC audio never drops */}
      {resolvedLiveKitCall && (
        <View
          style={isLiveKitCallMinimized ? styles.minimizedCallHost : styles.modalOverlay}
          pointerEvents={isLiveKitCallMinimized ? 'none' : 'auto'}
        >
          <LiveKitVoiceCallScreen
            call={resolvedLiveKitCall}
            livekitData={activeLiveKitCall?.livekit}
            greeting={activeLiveKitCall?.greeting}
            isMinimized={isLiveKitCallMinimized}
            onMinimize={minimizeActiveLiveKitCall}
            onCallEnded={endActiveLiveKitCall}
          />
        </View>
      )}

      {/* WhatsApp-style Top Active Call Bar when minimized */}
      {resolvedLiveKitCall && isLiveKitCallMinimized && (
        <MinimizedCallBanner
          call={resolvedLiveKitCall}
          livekitData={activeLiveKitCall?.livekit}
          onExpand={expandActiveLiveKitCall}
          onEndCall={endActiveLiveKitCall}
        />
      )}

      {activeModal === 'activity_detail' && (
        <View style={styles.modalOverlay}>
          <ActivityScreen />
        </View>
      )}

      {activeModal === 'fitness_journey' && (
        <View style={styles.modalOverlay}>
          <FitnessJourneyScreen
            onClose={() => setActiveModal(null)}
            onNavigateToProgress={() => {
              setActiveModal(null);
              setActiveTab('progress');
            }}
          />
        </View>
      )}

      {activeModal === 'sleep_stats' && (
        <View style={styles.modalOverlay}>
          <SleepStatsScreen
            onClose={() => setActiveModal(null)}
            onNavigateToHistory={() => {
              setActiveModal(null);
              setActiveTab('progress');
            }}
          />
        </View>
      )}

      {activeModal === 'paywall' && (
        <View style={styles.modalOverlay}>
          <PaywallModal
            visible={true}
            userId={currentUserId || userProfile.id}
            initialSnapshot={usageSnapshot}
            limitBanner={paywallLimitBanner}
            onClose={() => {
              clearPaywallLimitBanner();
              setActiveModal(null);
            }}
            onSnapshotUpdated={(snap) => setUsageSnapshot(snap)}
            onFinishOnboardingInChat={() => {
              clearPaywallLimitBanner();
              setActiveModal(null);
              setActiveTab('coach');
            }}
          />
        </View>
      )}

      {/* Global App-Open Night Idleness Sleep Detection Popup */}
      <AutoSleepPromptModal
        visible={
          Boolean(autoSleepPrompt) &&
          !sleepSession.isSleeping &&
          sleepSession.durationMinutes === 0 &&
          !activeModal &&
          !activeIncomingCall &&
          !activeLiveKitCall
        }
        prompt={autoSleepPrompt}
        onConfirm={confirmAutoSleep}
        onDismiss={dismissAutoSleep}
      />

      {/* Global HealthFreak Fetching / Loading Screen */}
      <LoadingOverlay
        visible={globalLoading.visible}
        message={globalLoading.message}
        submessage={globalLoading.submessage}
      />
    </View>
  );
};

const AnimatedAppEntrance: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.96);
  const translateY = useSharedValue(14);

  useEffect(() => {
    opacity.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });
    scale.value = withSpring(1, { damping: 16, stiffness: 100 });
    translateY.value = withSpring(0, { damping: 16, stiffness: 100 });
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    flex: 1,
    opacity: opacity.value,
    transform: [{ scale: scale.value }, { translateY: translateY.value }],
  }));

  return <Animated.View style={animatedStyle}>{children}</Animated.View>;
};

const NavigationRoot: React.FC = () => {
  const { authState, session } = useAuth();
  const [showSplash, setShowSplash] = useState<boolean>(true);

  // Show splash screen while initializing or during splash duration
  if (showSplash || authState === 'initializing') {
    return <SplashScreen onFinish={() => setShowSplash(false)} />;
  }

  // Route Protection: Unauthenticated -> LoginScreen
  if (authState === 'logged_out' || (!session && (authState === 'authenticating' || authState === 'error'))) {
    return <LoginScreen />;
  }

  return (
    <AnimatedAppEntrance>
      <MainAppContent />
    </AnimatedAppEntrance>
  );
};

export default function App() {
  useEffect(() => {
    if (__DEV__) {
      console.log('[HealthFreak App] Startup - PROMPT_VERSION:', PROMPT_VERSION);
    }
  }, []);

  const [fontsLoaded] = useFonts({
    DMSerifDisplay_400Regular,
    DMSerifDisplay_400Regular_Italic,
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
  });

  if (!fontsLoaded) {
    return <SplashScreen onFinish={() => {}} />;
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AuthProvider>
          <AppProvider>
            <NavigationRoot />
          </AppProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  appContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  screenWrapper: {
    flex: 1,
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 99999,
    backgroundColor: Colors.background,
  },
  minimizedCallHost: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    opacity: 0,
    overflow: 'hidden',
  },
});

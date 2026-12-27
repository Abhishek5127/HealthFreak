import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { Session, User, AuthChangeEvent } from '@supabase/supabase-js';
import { supabase } from '../services/supabaseClient';
import {
  signInWithGoogle as initiateGoogleSignIn,
  processOAuthCallbackUrl,
  signOutFromSupabase,
} from '../services/auth/googleAuth';
import { UserProfile, WellnessGoal, LanguagePreference } from '../types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { voiceClient } from '../services/voiceClient';
import { expoSecureStoreAdapter } from '../services/auth/secureStorageAdapter';
import { getBackendBaseUrl } from '../services/aiChatService';
import { AppStorage } from '../storage';
import { sleepService } from '../services/sleepService';
import { streakService } from '../services/streakService';
import { pedometerService } from '../features/activity/services/pedometerService';
import { syncService } from '../sync/syncService';
import { MealScannerService } from '../services/mealScannerService';

function mapBackendLanguage(lang?: string | null): LanguagePreference {
  const s = String(lang || '').trim().toLowerCase();
  if (s === 'en' || s === 'english') return 'English';
  if (s === 'hi' || s === 'hindi') return 'Hindi';
  return 'Hinglish';
}

export type AuthState =
  | 'initializing'
  | 'logged_out'
  | 'authenticating'
  | 'authenticated'
  | 'session_refreshing'
  | 'error';

interface AuthContextType {
  authState: AuthState;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  error: string | null;
  signInWithGoogle: () => Promise<{ success: boolean; error?: string; cancelled?: boolean }>;
  signOut: () => Promise<void>;
  clearError: () => void;
  updateProfileState: (updates: Partial<UserProfile>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const getBackendUrl = (): string => getBackendBaseUrl();

const DEMO_SESSION_KEY = 'HEALTHFREAK_DEMO_SESSION_ACTIVE';
const DEMO_PROFILE_KEY = 'HEALTHFREAK_DEMO_USER_PROFILE';

export async function getLocalDemoSession(): Promise<{
  demoUser: User;
  demoSession: Session;
  demoProfile: UserProfile;
}> {
  let savedDemoProfile: Partial<UserProfile> = {};
  let savedActiveAvatar: string | null = null;
  try {
    const raw = await expoSecureStoreAdapter.getItem(DEMO_PROFILE_KEY);
    if (raw) savedDemoProfile = JSON.parse(raw);
    savedActiveAvatar = await expoSecureStoreAdapter.getItem('HEALTHFREAK_ACTIVE_AVATAR');
  } catch {}

  const guestId = savedDemoProfile.id || `usr_guest_${Date.now()}`;

  const demoUser = {
    id: guestId,
    app_metadata: { provider: 'guest' },
    user_metadata: { full_name: 'Guest' },
    aud: 'authenticated',
    created_at: new Date().toISOString(),
    email: '',
  } as any;

  const demoSession = {
    access_token: `guest_token_${guestId}`,
    token_type: 'bearer',
    user: demoUser,
    expires_in: 3600,
    refresh_token: 'guest_refresh_token',
  } as any;

  const demoProfile: UserProfile = {
    id: guestId,
    name: '',
    email: '',
    avatarUrl: savedDemoProfile.avatarUrl || savedActiveAvatar || 'avatar_1',
    streakDays: 0,
    selectedGoal: 'metabolic_fitness',
    goalLabel: 'Metabolic Fitness & Energy',
    language: 'English',
    onboardingCompleted: false,
    currentMood: 'energized',
    healthConditions: [],
    authProvider: 'guest',
    ...savedDemoProfile,
  };

  return { demoUser, demoSession, demoProfile };
}

/**
 * Clean up any legacy guest/demo artifacts on device
 */
async function purgeLegacyGuestStorage(): Promise<void> {
  const keys = [
    'HEALTHFREAK_DEMO_SESSION_ACTIVE',
    'HEALTHFREAK_DEMO_USER_PROFILE',
    'healthfreak_demo_session_active',
    'healthfreak_demo_profile',
    '@healthfreak_guest',
    '@guest_session',
    '@demo_profile',
    '@healthfreak_user_local',
  ];
  for (const k of keys) {
    await expoSecureStoreAdapter.removeItem(k).catch(() => {});
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authState, setAuthState] = useState<AuthState>('initializing');
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Guard against duplicate concurrent OAuth requests
  const isAuthenticatingRef = useRef<boolean>(false);

  /**
   * Syncs user profile with the backend / database idempotently
   */
  const syncProfileWithBackend = useCallback(async (currentSession: Session, preferredAvatar?: string | null): Promise<UserProfile | null> => {
    try {
      const token = currentSession.access_token;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      const avatarToSend =
        preferredAvatar ||
        currentSession.user?.user_metadata?.custom_avatar ||
        (currentSession.user?.user_metadata?.avatar_url?.startsWith?.('avatar_') ? currentSession.user.user_metadata.avatar_url : null) ||
        currentSession.user?.user_metadata?.avatar_url ||
        currentSession.user?.user_metadata?.picture;

      const response = await fetch(`${getBackendUrl()}/api/auth/sync-profile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: currentSession.user?.user_metadata?.full_name || currentSession.user?.email?.split('@')[0],
          email: currentSession.user?.email,
          avatarUrl: avatarToSend,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const json = await response.json();
        if (json.success && json.profile) {
          const storedOnboarding = await expoSecureStoreAdapter
            .getItem(`HEALTHFREAK_ONBOARDING_COMPLETED_${json.profile.id}`)
            .catch(() => null);
          const isComplete = Boolean(json.profile.onboardingCompleted) || storedOnboarding === 'true';
          if (isComplete) {
            expoSecureStoreAdapter
              .setItem(`HEALTHFREAK_ONBOARDING_COMPLETED_${json.profile.id}`, 'true')
              .catch(() => {});
          }

          const synced: UserProfile = {
            id: json.profile.id,
            name: json.profile.name,
            email: json.profile.email,
            avatarUrl: json.profile.avatarUrl || preferredAvatar || avatarToSend,
            streakDays: 0,
            selectedGoal: (json.profile.goal as WellnessGoal) || 'metabolic_fitness',
            goalLabel: json.profile.customGoal || 'Metabolic Fitness & Energy',
            language: mapBackendLanguage(json.profile.preferredLanguage),
            onboardingCompleted: isComplete,
            currentMood: 'balanced',
            healthConditions: ['sedentary_desk_job'],
            authProvider: 'google',
          };
          return synced;
        }
      }
    } catch (err: any) {
      // Backend server optional during offline or web dev mode; fallback gracefully
      if (__DEV__) {
        console.log('[AuthContext] Backend profile sync offline, using local session profile:', err?.message || err);
      }
    }

    // Local fallback profile based on Google OAuth metadata
    const fallbackProfile: UserProfile = {
      id: currentSession.user.id,
      name:
        currentSession.user.user_metadata?.full_name ||
        currentSession.user.email?.split('@')[0] ||
        'HealthFreak Member',
      email: currentSession.user.email,
      avatarUrl:
        preferredAvatar ||
        currentSession.user.user_metadata?.custom_avatar ||
        (currentSession.user.user_metadata?.avatar_url?.startsWith?.('avatar_') ? currentSession.user.user_metadata.avatar_url : null) ||
        currentSession.user.user_metadata?.avatar_url ||
        currentSession.user.user_metadata?.picture ||
        'avatar_1',
      streakDays: 0,
      selectedGoal: 'metabolic_fitness',
      goalLabel: 'Metabolic Fitness & Energy',
      language: 'Hinglish',
      onboardingCompleted: false,
      currentMood: 'balanced',
      healthConditions: [],
      authProvider: 'google',
    };
    return fallbackProfile;
  }, []);

  /**
   * Central session handler — unlocks UI immediately, syncs profile concurrently
   */
  const handleSessionEstablished = useCallback(
    async (newSession: Session) => {
      setSession(newSession);
      setUser(newSession.user);
      setError(null);

      // Check persistent custom avatar (persists across app kills and sign-outs)
      const storedAvatar =
        (await expoSecureStoreAdapter.getItem(`HEALTHFREAK_USER_AVATAR_${newSession.user.id}`).catch(() => null)) ||
        (newSession.user.email ? await expoSecureStoreAdapter.getItem(`HEALTHFREAK_USER_AVATAR_${newSession.user.email}`).catch(() => null) : null) ||
        (await expoSecureStoreAdapter.getItem('HEALTHFREAK_ACTIVE_AVATAR').catch(() => null));

      const customAvatar =
        storedAvatar ||
        newSession.user.user_metadata?.custom_avatar ||
        (newSession.user.user_metadata?.avatar_url?.startsWith?.('avatar_') ? newSession.user.user_metadata.avatar_url : null);

      const effectiveAvatar =
        customAvatar ||
        newSession.user.user_metadata?.avatar_url ||
        newSession.user.user_metadata?.picture ||
        'avatar_1';

      if (customAvatar) {
        expoSecureStoreAdapter.setItem('HEALTHFREAK_ACTIVE_AVATAR', customAvatar).catch(() => {});
        expoSecureStoreAdapter.setItem(`HEALTHFREAK_USER_AVATAR_${newSession.user.id}`, customAvatar).catch(() => {});
      }

      // Check if this specific user has previously completed onboarding locally
      const storedOnboarding = await expoSecureStoreAdapter
        .getItem(`HEALTHFREAK_ONBOARDING_COMPLETED_${newSession.user.id}`)
        .catch(() => null);
      const isLocallyCompleted = storedOnboarding === 'true';

      // Instant optimistic profile with preserved custom avatar
      const initialProfile: UserProfile = {
        id: newSession.user.id,
        name:
          newSession.user.user_metadata?.full_name ||
          newSession.user.email?.split('@')[0] ||
          'HealthFreak Member',
        email: newSession.user.email,
        avatarUrl: effectiveAvatar,
        streakDays: 0,
        selectedGoal: 'metabolic_fitness',
        goalLabel: 'Metabolic Fitness & Energy',
        language: 'Hinglish',
        onboardingCompleted: isLocallyCompleted,
        currentMood: 'balanced',
        healthConditions: [],
        authProvider: 'google',
      };

      setProfile(initialProfile);
      setAuthState('authenticated');

      // Sync with database profile in the background
      syncProfileWithBackend(newSession, customAvatar)
        .then((synced) => {
          if (synced) {
            const finalAvatar = synced.avatarUrl || customAvatar || effectiveAvatar;
            setProfile({
              ...synced,
              avatarUrl: finalAvatar,
            });
            if (finalAvatar) {
              expoSecureStoreAdapter.setItem('HEALTHFREAK_ACTIVE_AVATAR', finalAvatar).catch(() => {});
              expoSecureStoreAdapter.setItem(`HEALTHFREAK_USER_AVATAR_${newSession.user.id}`, finalAvatar).catch(() => {});
            }
          }
        })
        .catch(() => {});
    },
    [syncProfileWithBackend]
  );

  /**
   * 1. Application Startup: Restore and verify session from SecureStore
   */
  useEffect(() => {
    let isMounted = true;

    async function initializeAuth() {
      try {
        // One-time startup purge of leftover guest/demo session keys
        await purgeLegacyGuestStorage();

        // Enforce a strict 2.5 second timeout on Supabase session lookup to prevent hanging on mobile
        const sessionPromise = supabase.auth.getSession();
        const timeoutPromise = new Promise<{ data: { session: null }; error: null }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null }, error: null }), 2500)
        );

        const { data, error: sessionError } = await Promise.race([sessionPromise, timeoutPromise]);

        if (sessionError) {
          console.warn('[AuthContext] Error restoring session:', sessionError.message);
          if (isMounted) {
            setAuthState('logged_out');
          }
          return;
        }

        if (data?.session && isMounted) {
          await handleSessionEstablished(data.session);
        } else if (isMounted) {
          setAuthState('logged_out');
        }
      } catch (err: any) {
        if (isMounted) {
          console.warn('[AuthContext] Unexpected session initialization error:', err.message);
          setAuthState('logged_out');
        }
      }
    }

    // Safety fallback: if anything hangs, force unlock to logged_out after 3.2s
    const fallbackTimer = setTimeout(() => {
      if (isMounted) {
        setAuthState((current) => (current === 'initializing' ? 'logged_out' : current));
      }
    }, 3200);

    initializeAuth();

    // 2. Subscribe to Supabase Auth State Changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event: AuthChangeEvent, updatedSession: Session | null) => {
      if (!isMounted) return;

      switch (event) {
        case 'SIGNED_IN':
        case 'INITIAL_SESSION':
          if (updatedSession) {
            await handleSessionEstablished(updatedSession);
          }
          break;

        case 'TOKEN_REFRESHED':
          if (updatedSession) {
            setSession(updatedSession);
            setUser(updatedSession.user);
          }
          break;

        case 'USER_UPDATED':
          if (updatedSession) {
            setUser(updatedSession.user);
            setSession(updatedSession);
          }
          break;

        case 'SIGNED_OUT':
          setSession(null);
          setUser(null);
          setProfile(null);
          setAuthState('logged_out');
          break;

        default:
          break;
      }
    });

    // 3. Deep Link Handlers (Cold Start & In-App Link Redirects)
    const handleDeepLink = async (event: { url: string }) => {
      if (
        event.url.includes('auth/callback') ||
        event.url.includes('#access_token') ||
        event.url.includes('access_token=') ||
        event.url.includes('code=')
      ) {
        setAuthState('authenticating');
        const res = await processOAuthCallbackUrl(event.url);
        if (res.success && res.session) {
          await handleSessionEstablished(res.session);
          if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history?.replaceState && typeof document !== 'undefined') {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        } else if (res.error) {
          setError(res.error);
          setAuthState('error');
        }
      }
    };

    const linkSubscription = Linking.addEventListener('url', handleDeepLink);

    Linking.getInitialURL().then((initialUrl) => {
      const urlToCheck = initialUrl || (Platform.OS === 'web' && typeof window !== 'undefined' && window.location ? window.location.href : null);
      if (
        urlToCheck &&
        (urlToCheck.includes('auth/callback') ||
          urlToCheck.includes('access_token=') ||
          urlToCheck.includes('code='))
      ) {
        handleDeepLink({ url: urlToCheck });
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(fallbackTimer);
      subscription.unsubscribe();
      linkSubscription.remove();
    };
  }, [handleSessionEstablished]);

  /**
   * Google Sign-In Trigger
   */
  const signInWithGoogle = async (): Promise<{ success: boolean; error?: string; cancelled?: boolean }> => {
    if (isAuthenticatingRef.current) {
      return { success: false, error: 'Sign-in already in progress' };
    }

    try {
      isAuthenticatingRef.current = true;
      setAuthState('authenticating');
      setError(null);

      const result = await initiateGoogleSignIn();

      if (result.cancelled) {
        setAuthState('logged_out');
        isAuthenticatingRef.current = false;
        return { success: false, cancelled: true };
      }

      if (!result.success || !result.session) {
        const errorMsg = result.error || 'Failed to authenticate with Google.';
        setError(errorMsg);
        setAuthState('error');
        isAuthenticatingRef.current = false;
        return { success: false, error: errorMsg };
      }

      await handleSessionEstablished(result.session);
      isAuthenticatingRef.current = false;
      return { success: true };
    } catch (err: any) {
      const errorMsg = err?.message || 'Google authentication error';
      setError(errorMsg);
      setAuthState('error');
      isAuthenticatingRef.current = false;
      return { success: false, error: errorMsg };
    }
  };

  /**
   * Account Sign Out
   */
  const signOut = async (): Promise<void> => {
    try {
      setAuthState('initializing');
      const signedOutUserId = user?.id || profile?.id;
      const signedOutEmail = user?.email || profile?.email;

      // 1. Terminate any active LiveKit voice session
      try {
        voiceClient.endSession();
      } catch (voiceErr: any) {
        console.warn('[AuthContext] Voice disconnect error:', voiceErr.message);
      }

      // 1b. Clean up guest session residue, sync outboxes, sleep/step/streak caches, and survey data
      await purgeLegacyGuestStorage();
      await Promise.all([
        syncService.resetForSignOut().catch(() => {}),
        sleepService.clearForSignOut().catch(() => {}),
        streakService.clearForSignOut().catch(() => {}),
        pedometerService.resetForSignOut().catch(() => {}),
        MealScannerService.clearPendingQueues().catch(() => {}),
        AppStorage.clearAllUserData().catch(() => {}),
        AsyncStorage.removeItem('@healthfreak_chat_user_id').catch(() => {}),
        expoSecureStoreAdapter.removeItem('HEALTHFREAK_SURVEY_ASSESSMENT').catch(() => {}),
        AsyncStorage.removeItem('@healthfreak_survey_synced').catch(() => {}),
      ]);
      if (signedOutUserId) {
        await Promise.all([
          expoSecureStoreAdapter.removeItem(`HEALTHFREAK_USER_AVATAR_${signedOutUserId}`).catch(() => {}),
          expoSecureStoreAdapter.removeItem(`HEALTHFREAK_SURVEY_ASSESSMENT_${signedOutUserId}`).catch(() => {}),
          expoSecureStoreAdapter.removeItem(`HEALTHFREAK_ONBOARDING_COMPLETED_${signedOutUserId}`).catch(() => {}),
          AsyncStorage.removeItem(`@healthfreak_survey_synced_${signedOutUserId}`).catch(() => {}),
        ]);
      }
      if (signedOutEmail) {
        await expoSecureStoreAdapter.removeItem(`HEALTHFREAK_USER_AVATAR_${signedOutEmail}`).catch(() => {});
      }

      // 2. Clear remote Supabase session
      await signOutFromSupabase();

      // 3. Purge local state
      setSession(null);
      setUser(null);
      setProfile(null);
      setError(null);
      setAuthState('logged_out');
    } catch (err: any) {
      console.warn('[AuthContext] Sign out warning:', err.message);
      setAuthState('logged_out');
    }
  };

  const clearError = () => {
    setError(null);
    if (authState === 'error') {
      setAuthState(session ? 'authenticated' : 'logged_out');
    }
  };

  const updateProfileState = (updates: Partial<UserProfile>) => {
    setProfile((prev) => {
      if (!prev) return null;
      return { ...prev, ...updates };
    });

    if (typeof updates.onboardingCompleted === 'boolean') {
      const activeId = user?.id || profile?.id;
      if (activeId) {
        if (updates.onboardingCompleted) {
          expoSecureStoreAdapter.setItem(`HEALTHFREAK_ONBOARDING_COMPLETED_${activeId}`, 'true').catch(() => {});
        } else {
          expoSecureStoreAdapter.removeItem(`HEALTHFREAK_ONBOARDING_COMPLETED_${activeId}`).catch(() => {});
        }
      }
    }

    if (updates.avatarUrl) {
      const avatarUrl = updates.avatarUrl;

      // 1. Save locally in SecureStore (persists across background app-kill and signouts)
      expoSecureStoreAdapter.setItem('HEALTHFREAK_ACTIVE_AVATAR', avatarUrl).catch(() => {});
      if (user?.id) {
        expoSecureStoreAdapter.setItem(`HEALTHFREAK_USER_AVATAR_${user.id}`, avatarUrl).catch(() => {});
      }
      if (user?.email) {
        expoSecureStoreAdapter.setItem(`HEALTHFREAK_USER_AVATAR_${user.email}`, avatarUrl).catch(() => {});
      }

      // 2. Persist to Supabase Auth user metadata (ensures future OAuth sign-ins return this avatar)
      if (user && user.id && user.id !== 'demo-user-123') {
        supabase.auth
          .updateUser({
            data: {
              avatar_url: avatarUrl,
              custom_avatar: avatarUrl,
            },
          })
          .catch((err) => {
            console.warn('[AuthContext] Supabase updateUser avatar error:', err?.message);
          });

        // 3. Persist directly to Supabase `profiles` table
        Promise.resolve(
          supabase
            .from('profiles')
            .update({
              avatar_url: avatarUrl,
              updated_at: new Date().toISOString(),
            })
            .eq('id', user.id)
        )
          .then((res: any) => {
            if (res?.error) {
              console.warn('[AuthContext] Supabase profiles update avatar note:', res.error.message);
            }
          })
          .catch(() => {});
      }

      // 4. Notify backend server
      if (session?.access_token) {
        fetch(`${getBackendUrl()}/api/auth/update-avatar`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ avatarUrl }),
        }).catch(() => {});
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        authState,
        session,
        user,
        profile,
        error,
        signInWithGoogle,
        signOut,
        clearError,
        updateProfileState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

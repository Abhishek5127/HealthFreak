import { AccessToken, AgentDispatchClient } from 'livekit-server-sdk';
import { config } from '../config/index.js';
import { db, User } from '../db/index.js';
import { SupabaseDb } from '../db/supabaseClient.js';
import { CallService } from '../services/callService.js';
import { OnboardingSessionService } from '../onboarding/sessionService.js';

export interface TokenRequestParams {
  userId: string;
  callType?: 'in_app';
  providerOverride?: 'sarvam' | 'gemini' | 'openai';
  roomNameOverride?: string;
  callIdOverride?: string;
  purpose?: 'checkin' | 'scheduled' | 'plan' | 'adhoc';
  scheduledCallId?: string;
  dispatchAgent?: boolean;
}

export interface TokenResponse {
  token: string;
  roomName: string;
  serverUrl: string;
  participantIdentity: string;
  callId: string;
  provider: string;
  maxDurationSeconds: number;
  isSynthetic: boolean;
  callMode?: 'normal' | 'onboarding_new' | 'onboarding_resume' | 'signup_incomplete';
  onboardingProgress?: {
    answeredCount: number;
    totalQuestions: number;
    remainingCount: number;
    completed: boolean;
  };
}

let callInsertFailureCounter = 0;

export class LiveKitTokenService {
  public static getCallInsertFailureCount(): number {
    return callInsertFailureCounter;
  }

  public static resetCallInsertFailureCount(): void {
    callInsertFailureCounter = 0;
  }

  /**
   * Generates a short-lived LiveKit token with admission control and concurrency checks.
   */
  public static async createCallSessionAndToken(params: TokenRequestParams): Promise<{
    success: boolean;
    data?: TokenResponse;
    errorCode?:
      | 'USER_NOT_FOUND'
      | 'CONCURRENCY_LIMIT'
      | 'DAILY_QUOTA_EXCEEDED'
      | 'NO_CONSENT'
      | 'CALL_RECORD_CREATION_FAILED'
      | 'SIGNUP_INCOMPLETE';
    errorMessage?: string;
  }> {
    let user = db.getUser(params.userId);
    if (!user) {
      // Auto-provision user record so that all authenticated or dynamic users can make calls
      const newUser: User = {
        id: params.userId,
        name: 'HealthFreak Member',
        phone: '+919876543210',
        languagePreference: 'en',
        callingConsent: true,
        consentTimestamp: new Date().toISOString(),
        optedOut: false,
        preferredCallHourIST: 10,
        healthGoals: ['Daily wellness', 'Active lifestyle'],
        knownConditions: [],
        currentEnergyLevel: 'moderate',
      };
      db.saveUser(newUser);
      user = newUser;
    }

    // 0. Server-determined call mode (client cannot force a mode)
    const isLegacySyntheticInMem =
      (!SupabaseDb.isTestPool() && config.privacy.syntheticDataMode && params.userId.startsWith('usr_')) ||
      (!SupabaseDb.getPool() && config.privacy.syntheticDataMode);

    let resolvedMode: 'normal' | 'onboarding_new' | 'onboarding_resume' = 'normal';
    let onboardingMaxDurationSeconds = config.callingLimits.maxDurationSeconds;

    if (!isLegacySyntheticInMem) {
      const resolution = await OnboardingSessionService.resolveCallMode(params.userId);
      if (resolution.mode === 'signup_incomplete') {
        return {
          success: false,
          errorCode: 'SIGNUP_INCOMPLETE',
          errorMessage: 'Signup is incomplete (missing age or profile details). Please complete signup first.',
        };
      }
      resolvedMode = resolution.mode;
      if (resolvedMode === 'onboarding_new' || resolvedMode === 'onboarding_resume') {
        onboardingMaxDurationSeconds = parseInt(process.env.CALL_FIRST_HARD_END_SECONDS || '720', 10);
      }
    }

    // 1. Admission Control: Check Global Concurrency Limits
    const currentActiveCalls = db.getActiveCallsCount();
    if (currentActiveCalls >= config.callingLimits.maxConcurrentCalls) {
      return {
        success: false,
        errorCode: 'CONCURRENCY_LIMIT',
        errorMessage: `Max concurrent active calls (${config.callingLimits.maxConcurrentCalls}) reached. Free-tier admission control engaged.`,
      };
    }

    // 2. User Daily Quota Check (never block an onboarding resume or initial onboarding call)
    const userTodayCalls = db.getUserCallsToday(params.userId);
    if (resolvedMode === 'normal' && userTodayCalls >= config.callingLimits.dailyQuotaPerUser) {
      return {
        success: false,
        errorCode: 'DAILY_QUOTA_EXCEEDED',
        errorMessage: `Daily call quota of ${config.callingLimits.dailyQuotaPerUser} exceeded for user ${params.userId}.`,
      };
    }

    // 3. In-app calls never dial cellular phone numbers (NO_CONSENT retained only if explicitly opted out of app calls)

    // 4. Generate or use specified room name and call ID
    const callId = params.callIdOverride || `call_${params.userId}_${Date.now()}`;
    const roomName = params.roomNameOverride || `room_${params.userId}_${Date.now()}`;
    const participantIdentity = `user_${params.userId}`;
    const provider = params.providerOverride || config.voiceProvider;

    // Acquire or take over onboarding session lock atomically when starting/resuming onboarding
    if (!isLegacySyntheticInMem && (resolvedMode === 'onboarding_new' || resolvedMode === 'onboarding_resume')) {
      await OnboardingSessionService.startOrResumeSession(params.userId, callId);
    }

    const effectivePurpose = params.purpose || 'checkin';

    const dispatchMetadata = JSON.stringify({
      user_id: user.id,
      call_id: callId,
      purpose: effectivePurpose,
      call_mode: resolvedMode,
      scheduled_call_id: params.scheduledCallId || null,
    });

    // 5. Generate LiveKit AccessToken and Dispatch Agent only when COACH_LIVEKIT_ENABLED is true
    let jwtToken = '';
    if (config.coach.livekitEnabled && config.livekit.apiKey && config.livekit.apiSecret) {
      const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
        identity: participantIdentity,
        name: user.name,
        ttl: `${config.callingLimits.maxDurationSeconds}s`,
        metadata: JSON.stringify({
          userId: user.id,
          callId,
          callType: params.callType || 'in_app',
          purpose: params.purpose || 'checkin',
          scheduledCallId: params.scheduledCallId || null,
          provider,
          syntheticMode: config.privacy.syntheticDataMode,
        }),
      });

      at.addGrant({
        roomJoin: true,
        room: roomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      });

      jwtToken = await at.toJwt();

      // 5b. Explicit Agent Dispatch with server-minted metadata
      const shouldDispatch = params.dispatchAgent === true;
      if (shouldDispatch && config.coach.explicitDispatchEnabled) {
        try {
          const hostUrl = config.livekit.url.replace(/^ws/, 'http');
          const dispatchClient = new AgentDispatchClient(hostUrl, config.livekit.apiKey, config.livekit.apiSecret);
          await dispatchClient.createDispatch(roomName, config.coach.agentName, {
            metadata: dispatchMetadata,
          });
          console.log(`[LiveKitTokenService] Explicit agent dispatch created for '${config.coach.agentName}' in room '${roomName}'`);
        } catch (err: any) {
          console.warn(`[LiveKitTokenService] Explicit agent dispatch notice (dev/fallback active):`, err.message);
        }
      }
    }

    // 6. Record or update session in DB
    const existing = db.getCallSession(callId);
    if (existing) {
      db.updateCallSession(callId, {
        roomName,
        status: 'initiating',
        startedAt: existing.startedAt || new Date().toISOString(),
      });
    } else {
      db.createCallSession({
        id: callId,
        roomName,
        userId: user.id,
        type: 'in_app',
        status: 'initiating',
        provider: provider as 'gemini' | 'openai',
        startedAt: new Date().toISOString(),
        transcript: [],
        attemptNumber: 1,
      });
    }

    // Record call via shared CallService (Rule H4: decouple call recording from LiveKit)
    const callRes = await CallService.createOrGetCall({
      callId,
      userId: user.id,
      channel: 'app',
      purpose: effectivePurpose,
      callMode: resolvedMode,
      scheduledCallId: params.scheduledCallId || null,
    });

    if (!callRes.success) {
      callInsertFailureCounter++;
      console.error(`[CRITICAL TokenService] Call record creation failed (missing tables?), proceeding with session: ${callRes.error}`);
    }

    let onboardingProgress: TokenResponse['onboardingProgress'] | undefined;
    if (!isLegacySyntheticInMem && (resolvedMode === 'onboarding_new' || resolvedMode === 'onboarding_resume')) {
      const pubState = await OnboardingSessionService.getPublicState(params.userId);
      onboardingProgress = {
        answeredCount: pubState.answeredCount,
        totalQuestions: pubState.totalQuestions,
        remainingCount: pubState.completed ? 0 : Math.max(0, pubState.totalQuestions - pubState.answeredCount),
        completed: pubState.completed,
      };
    }

    return {
      success: true,
      data: {
        token: jwtToken,
        roomName,
        serverUrl: config.livekit.url,
        participantIdentity,
        callId,
        provider,
        maxDurationSeconds: onboardingMaxDurationSeconds,
        isSynthetic: config.privacy.syntheticDataMode,
        callMode: resolvedMode,
        ...(onboardingProgress ? { onboardingProgress } : {}),
      },
    };
  }
}

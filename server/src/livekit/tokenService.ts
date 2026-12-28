import { AccessToken, AgentDispatchClient } from 'livekit-server-sdk';
import { config } from '../config/index.js';
import { db, User } from '../db/index.js';
import { SupabaseDb } from '../db/supabaseClient.js';
import { CallService } from '../services/callService.js';
import { OnboardingSessionService } from '../onboarding/sessionService.js';
import { SubscriptionService, UsageSnapshot, LimitType } from '../services/subscriptionService.js';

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
  remainingSeconds?: number;
  isSynthetic: boolean;
  callMode?: 'normal' | 'onboarding_new' | 'onboarding_resume' | 'signup_incomplete';
  onboardingProgress?: {
    answeredCount: number;
    totalQuestions: number;
    remainingCount: number;
    completed: boolean;
  };
  subscriptionSnapshot?: UsageSnapshot;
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
      | 'LIMIT_REACHED'
      | 'NO_CONSENT'
      | 'CALL_RECORD_CREATION_FAILED'
      | 'SIGNUP_INCOMPLETE';
    errorMessage?: string;
    limitType?: LimitType;
    resetsAt?: string | null;
    canFinishInChat?: boolean;
    snapshot?: UsageSnapshot;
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

    // 2. Finalize any dangling open calls for this user first so remaining minutes reflect spent time
    const callId = params.callIdOverride || `call_${params.userId}_${Date.now()}`;
    const isOnboarding =
      resolvedMode === 'onboarding_new' || resolvedMode === 'onboarding_resume';
    await CallService.finalizeOpenUserCalls(params.userId, callId, 'superseded_new_call');

    // 3. Authoritative server-side minutes / onboarding 5-min budget check BEFORE token & dispatch
    const authz = await SubscriptionService.authorizeCall(params.userId, { isOnboarding });
    if (!authz.allowed) {
      return {
        success: false,
        errorCode: 'LIMIT_REACHED',
        errorMessage: authz.message || 'Call minutes limit reached.',
        limitType: authz.limitType,
        resetsAt: authz.resetsAt,
        canFinishInChat: authz.canFinishInChat,
        snapshot: authz.snapshot,
      };
    }

    onboardingMaxDurationSeconds = authz.maxCallSeconds;

    // 4. Generate or use specified room name and identity
    const roomName = params.roomNameOverride || `room_${params.userId}_${Date.now()}`;
    const participantIdentity = `user_${params.userId}`;
    const provider = params.providerOverride || config.voiceProvider;

    // Acquire or take over onboarding session lock atomically when starting/resuming onboarding
    if (!isLegacySyntheticInMem && isOnboarding) {
      await OnboardingSessionService.startOrResumeSession(params.userId, callId);
    }

    const effectivePurpose = params.purpose || 'checkin';

    const dispatchMetadata = JSON.stringify({
      user_id: user.id,
      call_id: callId,
      purpose: effectivePurpose,
      call_mode: resolvedMode,
      scheduled_call_id: params.scheduledCallId || null,
      remaining_seconds: authz.remainingSeconds,
      max_call_seconds: authz.maxCallSeconds,
      is_onboarding: authz.isOnboarding,
      plan_tier: authz.snapshot.planTier,
    });

    // 5. Generate LiveKit AccessToken and Dispatch Agent only when COACH_LIVEKIT_ENABLED is true
    let jwtToken = '';
    if (config.coach.livekitEnabled && config.livekit.apiKey && config.livekit.apiSecret) {
      const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
        identity: participantIdentity,
        name: user.name,
        ttl: `${Math.max(60, authz.maxCallSeconds + 60)}s`,
        metadata: JSON.stringify({
          userId: user.id,
          callId,
          callType: params.callType || 'in_app',
          purpose: params.purpose || 'checkin',
          scheduledCallId: params.scheduledCallId || null,
          provider,
          syntheticMode: config.privacy.syntheticDataMode,
          maxCallSeconds: authz.maxCallSeconds,
          remainingSeconds: authz.remainingSeconds,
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
        remainingSeconds: authz.remainingSeconds,
        isSynthetic: config.privacy.syntheticDataMode,
        callMode: resolvedMode,
        ...(onboardingProgress ? { onboardingProgress } : {}),
        subscriptionSnapshot: authz.snapshot,
      },
    };
  }
}

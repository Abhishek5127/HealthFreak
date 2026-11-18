import { AccessToken, AgentDispatchClient } from 'livekit-server-sdk';
import { config } from '../config/index.js';
import { db, User } from '../db/index.js';
import { SupabaseDb } from '../db/supabaseClient.js';

export interface TokenRequestParams {
  userId: string;
  callType: 'in_app' | 'pstn_outbound';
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
    errorCode?: 'USER_NOT_FOUND' | 'CONCURRENCY_LIMIT' | 'DAILY_QUOTA_EXCEEDED' | 'NO_CONSENT' | 'CALL_RECORD_CREATION_FAILED';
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

    // 1. Admission Control: Check Global Concurrency Limits
    const currentActiveCalls = db.getActiveCallsCount();
    if (currentActiveCalls >= config.callingLimits.maxConcurrentCalls) {
      return {
        success: false,
        errorCode: 'CONCURRENCY_LIMIT',
        errorMessage: `Max concurrent active calls (${config.callingLimits.maxConcurrentCalls}) reached. Free-tier admission control engaged.`,
      };
    }

    // 2. User Daily Quota Check
    const userTodayCalls = db.getUserCallsToday(params.userId);
    if (userTodayCalls >= config.callingLimits.dailyQuotaPerUser) {
      return {
        success: false,
        errorCode: 'DAILY_QUOTA_EXCEEDED',
        errorMessage: `Daily call quota of ${config.callingLimits.dailyQuotaPerUser} exceeded for user ${params.userId}.`,
      };
    }

    // 3. For PSTN calls, ensure explicit calling consent
    if (params.callType === 'pstn_outbound') {
      if (!user.callingConsent || user.optedOut) {
        return {
          success: false,
          errorCode: 'NO_CONSENT',
          errorMessage: 'User has not given active consent or has opted out of outbound PSTN phone calls.',
        };
      }
    }

    // 4. Generate or use specified room name and call ID
    const callId = params.callIdOverride || `call_${params.userId}_${Date.now()}`;
    const roomName = params.roomNameOverride || `room_${params.userId}_${Date.now()}`;
    const participantIdentity = `user_${params.userId}`;
    const provider = params.providerOverride || config.voiceProvider;

    const dispatchMetadata = JSON.stringify({
      user_id: user.id,
      call_id: callId,
      purpose: params.purpose || 'checkin',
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
          callType: params.callType,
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
        type: params.callType,
        status: 'initiating',
        provider: provider as 'gemini' | 'openai',
        startedAt: new Date().toISOString(),
        transcript: [],
        attemptNumber: 1,
      });
    }

    // Sync to PostgreSQL calls table (ensuring profile exists idempotently)
    // NEVER write synthetic test fixtures to production database
    const isSynthetic = user.id.startsWith('usr_syn') || config.privacy.syntheticDataMode || Boolean((user as any).isSynthetic);
    const pool = isSynthetic ? null : SupabaseDb.getPool();
    if (pool) {
      try {
        // 1. Ensure profile exists idempotently so calls_user_id_fkey is satisfied without fabricating body data
        await pool.query(
          `INSERT INTO profiles (id, height_cm)
           VALUES ($1, NULL)
           ON CONFLICT (id) DO NOTHING;`,
          [user.id]
        );

        // 2. Insert call record
        await pool.query(
          `INSERT INTO calls (id, user_id, channel, purpose, scheduled_call_id, status, started_at)
           VALUES ($1, $2, $3, $4, $5, 'initiating', NOW())
           ON CONFLICT (id) DO UPDATE SET status = 'initiating', updated_at = NOW();`,
          [
            callId,
            user.id,
            params.callType === 'pstn_outbound' ? 'phone' : 'app',
            params.purpose || 'checkin',
            params.scheduledCallId || null,
          ]
        );
      } catch (err: any) {
        callInsertFailureCounter++;
        console.error(
          `[LiveKitTokenService] Call insert failure #${callInsertFailureCounter} (callId: ${callId}, code: ${err.code || 'UNKNOWN'}): ${err.message}`
        );
        return {
          success: false,
          errorCode: 'CALL_RECORD_CREATION_FAILED',
          errorMessage: 'Failed to record call session in database',
        };
      }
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
        maxDurationSeconds: config.callingLimits.maxDurationSeconds,
        isSynthetic: config.privacy.syntheticDataMode,
      },
    };
  }
}

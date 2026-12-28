"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LiveKitTokenService = void 0;
const livekit_server_sdk_1 = require("livekit-server-sdk");
const index_js_1 = require("../config/index.js");
const index_js_2 = require("../db/index.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const callService_js_1 = require("../services/callService.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const subscriptionService_js_1 = require("../services/subscriptionService.js");
let callInsertFailureCounter = 0;
class LiveKitTokenService {
    static getCallInsertFailureCount() {
        return callInsertFailureCounter;
    }
    static resetCallInsertFailureCount() {
        callInsertFailureCounter = 0;
    }
    /**
     * Generates a short-lived LiveKit token with admission control and concurrency checks.
     */
    static async createCallSessionAndToken(params) {
        let user = index_js_2.db.getUser(params.userId);
        if (!user) {
            // Auto-provision user record so that all authenticated or dynamic users can make calls
            const newUser = {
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
            index_js_2.db.saveUser(newUser);
            user = newUser;
        }
        // 0. Server-determined call mode (client cannot force a mode)
        const isLegacySyntheticInMem = (!supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_1.config.privacy.syntheticDataMode && params.userId.startsWith('usr_')) ||
            (!supabaseClient_js_1.SupabaseDb.getPool() && index_js_1.config.privacy.syntheticDataMode);
        let resolvedMode = 'normal';
        let onboardingMaxDurationSeconds = index_js_1.config.callingLimits.maxDurationSeconds;
        if (!isLegacySyntheticInMem) {
            const resolution = await sessionService_js_1.OnboardingSessionService.resolveCallMode(params.userId);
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
        const currentActiveCalls = index_js_2.db.getActiveCallsCount();
        if (currentActiveCalls >= index_js_1.config.callingLimits.maxConcurrentCalls) {
            return {
                success: false,
                errorCode: 'CONCURRENCY_LIMIT',
                errorMessage: `Max concurrent active calls (${index_js_1.config.callingLimits.maxConcurrentCalls}) reached. Free-tier admission control engaged.`,
            };
        }
        // 2. Finalize any dangling open calls for this user first so remaining minutes reflect spent time
        const callId = params.callIdOverride || `call_${params.userId}_${Date.now()}`;
        const isOnboarding = resolvedMode === 'onboarding_new' || resolvedMode === 'onboarding_resume';
        await callService_js_1.CallService.finalizeOpenUserCalls(params.userId, callId, 'superseded_new_call');
        // 3. Authoritative server-side minutes / onboarding 5-min budget check BEFORE token & dispatch
        const authz = await subscriptionService_js_1.SubscriptionService.authorizeCall(params.userId, { isOnboarding });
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
        const provider = params.providerOverride || index_js_1.config.voiceProvider;
        // Acquire or take over onboarding session lock atomically when starting/resuming onboarding
        if (!isLegacySyntheticInMem && isOnboarding) {
            await sessionService_js_1.OnboardingSessionService.startOrResumeSession(params.userId, callId);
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
        if (index_js_1.config.coach.livekitEnabled && index_js_1.config.livekit.apiKey && index_js_1.config.livekit.apiSecret) {
            const at = new livekit_server_sdk_1.AccessToken(index_js_1.config.livekit.apiKey, index_js_1.config.livekit.apiSecret, {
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
                    syntheticMode: index_js_1.config.privacy.syntheticDataMode,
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
            if (shouldDispatch && index_js_1.config.coach.explicitDispatchEnabled) {
                try {
                    const hostUrl = index_js_1.config.livekit.url.replace(/^ws/, 'http');
                    const dispatchClient = new livekit_server_sdk_1.AgentDispatchClient(hostUrl, index_js_1.config.livekit.apiKey, index_js_1.config.livekit.apiSecret);
                    await dispatchClient.createDispatch(roomName, index_js_1.config.coach.agentName, {
                        metadata: dispatchMetadata,
                    });
                    console.log(`[LiveKitTokenService] Explicit agent dispatch created for '${index_js_1.config.coach.agentName}' in room '${roomName}'`);
                }
                catch (err) {
                    console.warn(`[LiveKitTokenService] Explicit agent dispatch notice (dev/fallback active):`, err.message);
                }
            }
        }
        // 6. Record or update session in DB
        const existing = index_js_2.db.getCallSession(callId);
        if (existing) {
            index_js_2.db.updateCallSession(callId, {
                roomName,
                status: 'initiating',
                startedAt: existing.startedAt || new Date().toISOString(),
            });
        }
        else {
            index_js_2.db.createCallSession({
                id: callId,
                roomName,
                userId: user.id,
                type: 'in_app',
                status: 'initiating',
                provider: provider,
                startedAt: new Date().toISOString(),
                transcript: [],
                attemptNumber: 1,
            });
        }
        // Record call via shared CallService (Rule H4: decouple call recording from LiveKit)
        const callRes = await callService_js_1.CallService.createOrGetCall({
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
        let onboardingProgress;
        if (!isLegacySyntheticInMem && (resolvedMode === 'onboarding_new' || resolvedMode === 'onboarding_resume')) {
            const pubState = await sessionService_js_1.OnboardingSessionService.getPublicState(params.userId);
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
                serverUrl: index_js_1.config.livekit.url,
                participantIdentity,
                callId,
                provider,
                maxDurationSeconds: onboardingMaxDurationSeconds,
                remainingSeconds: authz.remainingSeconds,
                isSynthetic: index_js_1.config.privacy.syntheticDataMode,
                callMode: resolvedMode,
                ...(onboardingProgress ? { onboardingProgress } : {}),
                subscriptionSnapshot: authz.snapshot,
            },
        };
    }
}
exports.LiveKitTokenService = LiveKitTokenService;

import { Router, Request, Response } from 'express';
import { db, CallSession } from '../db/index.js';
import { LiveKitTokenService } from '../livekit/tokenService.js';
import { OpenAIRealtimeBridge } from '../agent/openaiRealtimeBridge.js';
import { AICallScheduler } from '../queue/aiCallScheduler.js';
import { config } from '../config/index.js';
import { SarvamService } from '../services/sarvamService.js';
import { CallService } from '../services/callService.js';
import { PostCallPlanService } from '../coach/postCallPlanService.js';
import { HealthMemoryEngine } from '../services/healthMemoryEngine.js';
import { OnboardingSessionService } from '../onboarding/sessionService.js';
import { buildOnboardingGreeting } from '../onboarding/onboardingCoach.js';
import { ChatPersistenceService } from '../services/chatPersistenceService.js';

export const aiCallRouter = Router();

/**
 * 1. POST /api/ai-calls/schedule
 * Schedules an AI voice call for a specific future timestamp.
 */
aiCallRouter.post('/schedule', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      userId = (req as any).userId,
      callId: requestedCallId,
      scheduledTime, // ISO string or unix ms
      topic = 'General Wellness & Nutrition Check-in',
      language = 'English',
    } = req.body;

    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }

    if (!scheduledTime) {
      res.status(400).json({ error: 'scheduledTime is required' });
      return;
    }

    const scheduledDate = new Date(scheduledTime);
    if (isNaN(scheduledDate.getTime())) {
      res.status(400).json({ error: 'Invalid scheduledTime format' });
      return;
    }

    const callId = typeof requestedCallId === 'string' && requestedCallId.trim()
      ? requestedCallId.trim()
      : `call_${userId}_${Date.now()}`;
    const roomName = `room_${userId}_${Date.now()}`;

    const session: CallSession = {
      id: callId,
      roomName,
      userId,
      type: 'in_app',
      status: 'scheduled',
      provider: config.voiceProvider as 'sarvam' | 'gemini' | 'openai',
      transcript: [],
      attemptNumber: 0,
      summary: `Scheduled call: ${topic} (${language})`,
    };

    // Attach scheduling metadata
    (session as any).scheduledTime = scheduledDate.toISOString();
    (session as any).topic = topic;
    (session as any).language = language;

    db.createCallSession(session);
    const dbId = await AICallScheduler.persistScheduledCall({
      callId,
      roomName,
      userId,
      scheduledTime: scheduledDate.toISOString(),
      topic,
      language,
    });
    if (dbId) {
      (session as any).scheduledCallDbId = dbId;
    }
    console.log(`[AICallRoutes] Scheduled in-app call ${callId} for ${scheduledDate.toISOString()}`);

    res.json({
      success: true,
      message: 'AI call scheduled successfully',
      call: session,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to schedule call' });
  }
});

/**
 * 2. GET /api/ai-calls/upcoming
 * Fetches upcoming scheduled calls for the user.
 */
aiCallRouter.get('/upcoming', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req.query.userId as string) || (req as any).userId;
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }
    const list = await AICallScheduler.getUpcomingCallsForUser(userId);
    res.json({ success: true, upcoming: list });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 3. GET /api/ai-calls/active-incoming
 * Checks if there is an active ringing incoming call for the user.
 */
aiCallRouter.get('/active-incoming', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req.query.userId as string) || (req as any).userId;
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }
    const ringingCall = await AICallScheduler.getActiveRingingCall(userId);

    if (ringingCall) {
      res.json({ success: true, hasIncomingCall: true, call: ringingCall });
    } else {
      res.json({ success: true, hasIncomingCall: false });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 4. POST /api/ai-calls/token
 * Generates a secure LiveKit access token for joining the voice room.
 */
aiCallRouter.post('/token', async (req: Request, res: Response): Promise<void> => {
  try {
    const authResolved = await ChatPersistenceService.resolveUserId(req, req.body?.userId);
    const userId = authResolved || req.body?.userId || (req as any).userId;
    const { callId, roomName } = req.body;
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }

    const result = await LiveKitTokenService.createCallSessionAndToken({
      userId,
      callType: 'in_app',
      providerOverride: 'gemini',
      callIdOverride: callId,
      roomNameOverride: roomName,
      dispatchAgent: true,
    });

    if (!result.success) {
      const status =
        result.errorCode === 'LIMIT_REACHED'
          ? 402
          : result.errorCode === 'SIGNUP_INCOMPLETE'
          ? 428
          : 400;
      res.status(status).json({
        error: result.errorMessage,
        code: result.errorCode,
        limitType: result.limitType,
        resetsAt: result.resetsAt,
        canFinishInChat: result.canFinishInChat,
        currentPlan: result.snapshot?.planTier,
        snapshot: result.snapshot,
        mode: result.errorCode === 'SIGNUP_INCOMPLETE' ? 'signup_incomplete' : undefined,
      });
      return;
    }

    res.json(result.data);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Token generation failed' });
  }
});

/**
 * 5. POST /api/ai-calls/:id/accept
 * Called when user answers an incoming/scheduled call:
 * Sets up the call record, connects session/LiveKit tokens, preloads context, and returns personalized greeting.
 */
aiCallRouter.post('/:id/accept', async (req: Request, res: Response): Promise<void> => {
  try {
    const callId = req.params.id;
    let session = db.getCallSession(callId);
    const dbMeta = await AICallScheduler.resolveScheduledMetadata(callId);

    if (!session) {
      const userId = dbMeta?.userId || (req.body?.userId as string) || (req.query?.userId as string) || (req as any).userId;
      if (!userId) {
        res.status(400).json({ error: 'userId is required' });
        return;
      }
      const roomName = dbMeta?.roomName || `room_${userId}_${Date.now()}`;
      session = {
        id: callId,
        roomName,
        userId,
        type: 'in_app',
        status: 'connected',
        provider: config.voiceProvider as 'sarvam' | 'gemini' | 'openai',
        transcript: [],
        attemptNumber: 0,
        summary: dbMeta ? `Scheduled call: ${dbMeta.topic}` : 'Direct Coaching Call',
      };
      if (dbMeta) {
        (session as any).topic = dbMeta.topic;
        (session as any).language = dbMeta.language;
        (session as any).scheduledCallDbId = dbMeta.dbId;
      }
      db.createCallSession(session);
    }

    AICallScheduler.clearRinging(callId);

    const startedAt = new Date().toISOString();
    db.updateCallSession(callId, {
      status: 'connected',
      startedAt,
    });

    // Authorize LiveKit token & billing minutes BEFORE recording/dispatching a call session
    const scheduledCallDbId = (session as any).scheduledCallDbId || dbMeta?.dbId || null;
    const tokenResult = await LiveKitTokenService.createCallSessionAndToken({
      userId: session.userId,
      callType: 'in_app',
      callIdOverride: session.id,
      roomNameOverride: session.roomName,
      purpose: scheduledCallDbId ? 'scheduled' : 'checkin',
      scheduledCallId: scheduledCallDbId || undefined,
      dispatchAgent: true,
    });

    if (!tokenResult.success && tokenResult.errorCode === 'LIMIT_REACHED') {
      res.status(402).json({
        error: tokenResult.errorMessage,
        code: 'LIMIT_REACHED',
        limitType: tokenResult.limitType,
        resetsAt: tokenResult.resetsAt,
        canFinishInChat: tokenResult.canFinishInChat,
        currentPlan: tokenResult.snapshot?.planTier,
        snapshot: tokenResult.snapshot,
      });
      return;
    }

    if (!tokenResult.success && tokenResult.errorCode === 'SIGNUP_INCOMPLETE') {
      res.status(428).json({
        error: tokenResult.errorMessage,
        code: 'SIGNUP_INCOMPLETE',
        mode: 'signup_incomplete',
      });
      return;
    }

    const callRecordPromise = CallService.createOrGetCall({
      callId: session.id,
      userId: session.userId,
      channel: 'app',
      purpose: scheduledCallDbId ? 'scheduled' : 'checkin',
      scheduledCallId: scheduledCallDbId,
    }).then(async () => {
      if (scheduledCallDbId || dbMeta) {
        await AICallScheduler.updateScheduledCallOutcome(callId, 'completed', session.id);
      }
    });

    const realtimeBridgePromise =
      config.voiceProvider === 'openai' && config.openai.apiKey
        ? OpenAIRealtimeBridge.startSession({
            callId: session.id,
            userId: session.userId,
            roomName: session.roomName,
            onError: (err) => {
              console.warn(`[AICallRoutes] Realtime bridge error on ${callId}:`, err);
            },
          })
        : Promise.resolve();

    // Preload health context AND prewarm Bulbul v3 WebSocket + Sarvam chat TLS in parallel before Turn 1 starts
    SarvamService.prewarmTtsSocket('shubh');
    SarvamService.prewarmChatConnection();
    const [, , resolvedCtx] = await Promise.all([
      callRecordPromise,
      realtimeBridgePromise,
      HealthMemoryEngine.getRelevantContext(session.userId, '').catch(() => null),
    ]);

    const user = db.getUser(session.userId) || { name: 'there' };
    const contextFirstName = resolvedCtx?.contextPack?.profile?.first_name?.trim();
    const firstName = contextFirstName || (user.name ? user.name.split(' ')[0] : 'there');
    const lang = (session as any).language || dbMeta?.language || 'English';

    let onboardingProgress = tokenResult.data?.onboardingProgress;
    let greeting = `Hello ${firstName}! Coach Mack here. How is your energy and body feeling today?`;
    if (tokenResult.data?.callMode === 'onboarding_new' || tokenResult.data?.callMode === 'onboarding_resume') {
      const [resolution, state] = await Promise.all([
        OnboardingSessionService.resolveCallMode(session.userId),
        OnboardingSessionService.getPublicState(session.userId),
      ]);
      onboardingProgress = {
        answeredCount: state.answeredCount,
        totalQuestions: state.totalQuestions,
        remainingCount: state.completed ? 0 : Math.max(0, state.totalQuestions - state.answeredCount),
        completed: state.completed,
      };
      greeting = buildOnboardingGreeting({
        name: resolution.signupProfile?.name || firstName,
        mode: tokenResult.data.callMode,
        signupProfile: resolution.signupProfile,
        state,
        preferredLanguage: lang,
      });
    } else if (lang === 'Hinglish') {
      greeting = `Namaste ${firstName}! Coach Mack here. Aaj aap kaisa feel kar rahe hain?`;
    } else if (lang === 'Hindi') {
      greeting = `नमस्ते ${firstName}! मैं Coach Mack हूँ। आज आप कैसा महसूस कर रहे हैं?`;
    }

    await CallService.recordTurn({
      callId: session.id,
      userId: session.userId,
      role: 'agent',
      text: greeting,
    });

    res.json({
      success: true,
      message: 'Call accepted and connected',
      call: db.getCallSession(callId),
      livekit: tokenResult.data ? { ...tokenResult.data, ...(onboardingProgress ? { onboardingProgress } : {}) } : undefined,
      greeting,
      ...(onboardingProgress ? { onboardingProgress } : {}),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Generates an empathetic, concise AI coach response powered directly by Sarvam AI:
 * 1. Sarvam AI Chat / LiveKit Voice Coach
 * 2. Smart Contextual Clinical Fallback (Dinner, hairfall, knee pain, sleep, recovery)
 */
async function generateCoachVoiceReply(params: {
  message: string;
  user: any;
  memoryFacts: any;
  transcript: { speaker: 'coach' | 'user'; text: string }[];
}): Promise<string> {
  const { message, user, memoryFacts } = params;
  const firstName = user?.name ? user.name.split(' ')[0] : 'friend';

  if (SarvamService.isConfigured()) {
    try {
      const result = await SarvamService.generateChatReply({
        message,
        userName: firstName,
        conditions: user?.knownConditions || [],
        memorySnippet: Array.isArray(memoryFacts) ? memoryFacts.map((f: any) => f.fact || f).join('; ') : '',
        synthesizeVoice: false,
      });
      if (result?.text) {
        return result.text;
      }
    } catch (err: any) {
      console.warn('[AICallRoutes] Sarvam generation notice:', err?.message || err);
    }
  }

  // Return explicit error text if AI model is unreachable — no canned fallback strings
  return 'Error: Coach Mack could not generate a response. Please check your network and try again.';
}

/**
 * 5b. POST /api/ai-calls/:id/user-message
 * User speaks or messages during the active voice call.
 */
aiCallRouter.post('/:id/user-message', async (req: Request, res: Response): Promise<void> => {
  try {
    const callId = req.params.id;
    const { message } = req.body;
    if (!message) {
      res.status(400).json({ error: 'message is required' });
      return;
    }

    const session = db.getCallSession(callId);
    if (!session) {
      res.status(404).json({ error: 'Call session not found' });
      return;
    }

    db.appendTranscript(callId, 'user', message);
    OpenAIRealtimeBridge.sendTextMessage(callId, message);

    const user = db.getUser(session.userId) || {
      id: session.userId,
      name: 'Alex',
      phone: '+919876543210',
      languagePreference: 'en' as const,
      callingConsent: true,
      consentTimestamp: new Date().toISOString(),
      optedOut: false,
      preferredCallHourIST: 10,
      healthGoals: ['Weight management'],
      knownConditions: [],
      currentEnergyLevel: 'moderate',
    };
    const memoryFacts = db.getUserMemory(session.userId);

    const coachReply = await generateCoachVoiceReply({
      message,
      user,
      memoryFacts,
      transcript: session.transcript,
    });

    db.appendTranscript(callId, 'coach', coachReply);

    res.json({
      success: true,
      coachReply,
      transcript: db.getCallSession(callId)?.transcript || [],
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 6. POST /api/ai-calls/:id/decline
 * Declines an incoming call.
 */
aiCallRouter.post('/:id/decline', async (req: Request, res: Response): Promise<void> => {
  try {
    const callId = req.params.id;
    AICallScheduler.clearRinging(callId);
    OpenAIRealtimeBridge.closeSession(callId);

    const updated = db.updateCallSession(callId, {
      status: 'rejected',
      endedAt: new Date().toISOString(),
    });
    await AICallScheduler.updateScheduledCallOutcome(callId, 'cancelled');

    res.json({ success: true, message: 'Call declined', call: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 7. POST /api/ai-calls/:id/end
 * Gracefully terminates an active call, records duration, and triggers post-call extraction.
 */
aiCallRouter.post('/:id/end', async (req: Request, res: Response): Promise<void> => {
  try {
    const callId = req.params.id;
    AICallScheduler.clearRinging(callId);
    OpenAIRealtimeBridge.closeSession(callId);

    const session = db.getCallSession(callId);
    const bodyUserId = typeof req.body?.userId === 'string' ? req.body.userId : undefined;
    const resolvedUserId = session?.userId || bodyUserId || (req as any).userId || '';
    const clientDuration =
      typeof req.body?.durationSeconds === 'number' && req.body.durationSeconds >= 0
        ? Math.min(480, Math.round(req.body.durationSeconds))
        : undefined;
    await CallService.endCall({
      callId,
      userId: resolvedUserId || undefined,
      reason: 'client_ended',
      durationSecondsOverride: clientDuration,
    });

    const postCallPlanJob = await PostCallPlanService.preScanAndTrigger(callId, resolvedUserId || undefined).catch(
      () => null
    );

    if (!session) {
      res.json({ success: true, message: 'Call ended cleanly', postCallPlanJob });
      return;
    }

    const endedAt = new Date().toISOString();
    let durationSeconds = 0;
    if (session.startedAt) {
      durationSeconds = Math.max(1, Math.round((Date.now() - new Date(session.startedAt).getTime()) / 1000));
    }

    const updated = db.updateCallSession(callId, {
      status: 'completed',
      endedAt,
      durationSeconds,
    });

    res.json({
      success: true,
      message: 'Call ended successfully',
      call: updated,
      postCallPlanJob,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 8. GET /api/ai-calls/history
 * Fetches call history for the user.
 */
aiCallRouter.get('/history', (req: Request, res: Response): void => {
  try {
    const userId = (req.query.userId as string) || (req as any).userId;
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }
    const list: any[] = [];

    for (const session of (db as any).callSessions.values()) {
      if (session.userId === userId && ['completed', 'rejected', 'unanswered', 'failed'].includes(session.status)) {
        list.push(session);
      }
    }

    list.sort((a, b) => new Date(b.startedAt || b.endedAt || 0).getTime() - new Date(a.startedAt || a.endedAt || 0).getTime());

    res.json({ success: true, history: list });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 9. POST /api/ai-calls/push-token
 * Registers an Expo push token for receiving incoming call notifications.
 */
aiCallRouter.post('/push-token', (req: Request, res: Response): void => {
  try {
    const { userId = (req as any).userId, token, platform } = req.body;
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }
    if (!token) {
      res.status(400).json({ error: 'Push token is required' });
      return;
    }

    AICallScheduler.registerPushToken(userId, token, platform);
    res.json({ success: true, message: 'Push token registered successfully' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 10. POST /api/ai-calls/trigger-test
 * Instantly triggers an incoming call simulation for the user (for quick testing).
 */
aiCallRouter.post('/trigger-test', async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId = (req as any).userId, callId: reqCallId, delaySeconds = 0, topic, language } = req.body;
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }
    const callId = typeof reqCallId === 'string' && reqCallId.trim() ? reqCallId.trim() : `call_${userId}_${Date.now()}`;
    const roomName = `room_${userId}_${Date.now()}`;

    const session: CallSession = {
      id: callId,
      roomName,
      userId,
      type: 'in_app',
      status: 'scheduled',
      provider: config.voiceProvider as 'sarvam' | 'gemini' | 'openai',
      transcript: [],
      attemptNumber: 0,
      summary: topic || 'Immediate Test Incoming Call',
    };
    (session as any).scheduledTime = new Date(Date.now() + delaySeconds * 1000).toISOString();
    if (topic) (session as any).topic = topic;
    if (language) (session as any).language = language;

    db.createCallSession(session);

    if (delaySeconds <= 0) {
      await AICallScheduler.triggerIncomingCall(callId);
    }

    res.json({
      success: true,
      message: `Incoming call test triggered (delay: ${delaySeconds}s)`,
      callId,
      roomName,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});


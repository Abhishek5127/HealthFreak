"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AICallScheduler = void 0;
const index_js_1 = require("../db/index.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const index_js_2 = require("../config/index.js");
function parseScheduledReason(raw, fallbackCallId, userId) {
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                return {
                    callId: String(parsed.callId || fallbackCallId),
                    roomName: String(parsed.roomName || `room_${userId}_${Date.now()}`),
                    topic: String(parsed.topic || 'Scheduled Wellness Check-in'),
                    language: String(parsed.language || 'English + Hinglish'),
                };
            }
        }
        catch { }
    }
    return {
        callId: fallbackCallId,
        roomName: `room_${userId}_${Date.now()}`,
        topic: raw || 'Scheduled Wellness Check-in',
        language: 'English + Hinglish',
    };
}
class AICallScheduler {
    static pushTokens = new Map();
    static intervalId = null;
    static ringingCalls = new Map();
    /**
     * Initializes background polling to trigger scheduled calls when due.
     */
    static init() {
        if (this.intervalId)
            return;
        this.intervalId = setInterval(() => {
            this.checkAndTriggerDueCalls();
        }, 5000); // Check every 5 seconds
        console.log('[AICallScheduler] Initialized background scheduled call runner');
    }
    /**
     * Registers or updates an Expo push token for a user.
     */
    static registerPushToken(userId, token, platform) {
        this.pushTokens.set(userId, {
            userId,
            token,
            platform,
            updatedAt: new Date().toISOString(),
        });
        console.log(`[AICallScheduler] Registered push token for ${userId}: ${token.slice(0, 16)}...`);
    }
    static getPushToken(userId) {
        return this.pushTokens.get(userId)?.token;
    }
    /**
     * Persists an in-app scheduled call to PostgreSQL `scheduled_calls` so it survives server restarts.
     */
    static async persistScheduledCall(params) {
        const isSynthetic = !supabaseClient_js_1.SupabaseDb.isTestPool() && (params.userId.startsWith('usr_syn') || index_js_2.config.privacy.syntheticDataMode);
        const pool = isSynthetic ? null : supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return null;
        try {
            await pool.query(`INSERT INTO profiles (id, height_cm) VALUES ($1, NULL) ON CONFLICT (id) DO NOTHING;`, [params.userId]);
            const payloadJson = JSON.stringify({
                callId: params.callId,
                roomName: params.roomName,
                topic: params.topic,
                language: params.language,
            });
            const res = await pool.query(`INSERT INTO scheduled_calls (user_id, scheduled_for, user_tz, channel, status, reason, created_by, dedupe_key)
         VALUES ($1, $2::timestamptz, 'Asia/Kolkata', 'app', 'pending', $3, 'user', $4)
         ON CONFLICT (user_id, scheduled_for) DO UPDATE SET
           status = 'pending',
           reason = EXCLUDED.reason,
           dedupe_key = EXCLUDED.dedupe_key,
           updated_at = NOW()
         RETURNING id::text AS db_id;`, [params.userId, params.scheduledTime, payloadJson, params.callId]);
            return res.rows[0]?.db_id || null;
        }
        catch (err) {
            console.warn('[AICallScheduler] Failed to persist scheduled_call in Postgres:', err?.message);
            return null;
        }
    }
    /**
     * Loads upcoming scheduled/ringing calls for a user from PostgreSQL + memory.
     */
    static async getUpcomingCallsForUser(userId) {
        const map = new Map();
        for (const session of index_js_1.db.callSessions.values()) {
            if (session.userId === userId && (session.status === 'scheduled' || session.status === 'ringing')) {
                map.set(session.id, session);
            }
        }
        const isSynthetic = !supabaseClient_js_1.SupabaseDb.isTestPool() && (userId.startsWith('usr_syn') || index_js_2.config.privacy.syntheticDataMode);
        const pool = isSynthetic ? null : supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            try {
                const res = await pool.query(`SELECT id::text AS db_id, user_id, scheduled_for, status, reason, dedupe_key
           FROM scheduled_calls
           WHERE user_id = $1
             AND channel = 'app'
             AND status IN ('pending', 'notified', 'dialing')
             AND scheduled_for >= NOW() - INTERVAL '2 hours'
           ORDER BY scheduled_for ASC;`, [userId]);
                for (const row of res.rows) {
                    const meta = parseScheduledReason(row.reason, row.dedupe_key || row.db_id, userId);
                    if (!map.has(meta.callId)) {
                        map.set(meta.callId, {
                            id: meta.callId,
                            scheduledCallDbId: row.db_id,
                            roomName: meta.roomName,
                            userId,
                            type: 'in_app',
                            status: row.status === 'notified' || row.status === 'dialing' ? 'ringing' : 'scheduled',
                            scheduledTime: new Date(row.scheduled_for).toISOString(),
                            topic: meta.topic,
                            language: meta.language,
                        });
                    }
                }
            }
            catch (err) {
                console.warn('[AICallScheduler] Failed to load upcoming scheduled_calls:', err?.message);
            }
        }
        return Array.from(map.values()).sort((a, b) => new Date(a.scheduledTime || 0).getTime() - new Date(b.scheduledTime || 0).getTime());
    }
    /**
     * Hydrates & promotes any due PostgreSQL scheduled_calls row to 'ringing' on demand.
     */
    static async promoteDueScheduledCalls(filterUserId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return;
        try {
            const res = filterUserId
                ? await pool.query(`SELECT id::text AS db_id, user_id, scheduled_for, status, reason, dedupe_key
             FROM scheduled_calls
             WHERE user_id = $1
               AND channel = 'app'
               AND status = 'pending'
               AND scheduled_for <= NOW()
               AND scheduled_for >= NOW() - INTERVAL '5 minutes';`, [filterUserId])
                : await pool.query(`SELECT id::text AS db_id, user_id, scheduled_for, status, reason, dedupe_key
             FROM scheduled_calls
             WHERE channel = 'app'
               AND status = 'pending'
               AND scheduled_for <= NOW()
               AND scheduled_for >= NOW() - INTERVAL '5 minutes';`);
            for (const row of res.rows) {
                const meta = parseScheduledReason(row.reason, row.dedupe_key || row.db_id, row.user_id);
                let session = index_js_1.db.getCallSession(meta.callId);
                if (!session) {
                    session = {
                        id: meta.callId,
                        roomName: meta.roomName,
                        userId: row.user_id,
                        type: 'in_app',
                        status: 'scheduled',
                        provider: index_js_2.config.voiceProvider,
                        transcript: [],
                        attemptNumber: 0,
                        summary: `Scheduled call: ${meta.topic} (${meta.language})`,
                    };
                    session.scheduledTime = new Date(row.scheduled_for).toISOString();
                    session.topic = meta.topic;
                    session.language = meta.language;
                    session.scheduledCallDbId = row.db_id;
                    index_js_1.db.createCallSession(session);
                }
                await pool
                    .query(`UPDATE scheduled_calls SET status = 'notified', attempts = attempts + 1, last_attempt_at = NOW(), updated_at = NOW() WHERE id = $1::uuid;`, [row.db_id])
                    .catch(() => { });
                await this.triggerIncomingCall(meta.callId);
            }
        }
        catch (err) {
            console.warn('[AICallScheduler] promoteDueScheduledCalls warning:', err?.message);
        }
    }
    /**
     * Checks for scheduled calls whose scheduledTime <= Date.now() and status is 'scheduled'.
     */
    static async checkAndTriggerDueCalls() {
        const now = Date.now();
        // 1. Scan all in-memory call sessions
        for (const session of index_js_1.db.callSessions.values()) {
            if (session.status === 'scheduled' && session.scheduledTime) {
                const scheduledTime = new Date(session.scheduledTime).getTime();
                if (scheduledTime <= now) {
                    await this.triggerIncomingCall(session.id);
                }
            }
        }
        // 2. Scan persisted PostgreSQL scheduled_calls so restarts never lose scheduled rings
        await this.promoteDueScheduledCalls();
        // 3. Auto-timeout ringing calls after 90 seconds if not accepted
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        for (const [callId, data] of this.ringingCalls.entries()) {
            if (now - data.ringStartedAt > 90000) {
                index_js_1.db.updateCallSession(callId, { status: 'unanswered', endedAt: new Date().toISOString() });
                this.ringingCalls.delete(callId);
                if (pool) {
                    await pool
                        .query(`UPDATE scheduled_calls SET status = 'missed', updated_at = NOW() WHERE (dedupe_key = $1 OR id::text = $1) AND status IN ('pending', 'notified', 'dialing');`, [callId])
                        .catch(() => { });
                }
                console.log(`[AICallScheduler] Call ${callId} timed out (unanswered).`);
            }
        }
    }
    /**
     * Triggers an incoming call immediately (for scheduled time or testing).
     */
    static async triggerIncomingCall(callId) {
        const session = index_js_1.db.getCallSession(callId);
        if (!session)
            return false;
        const updated = index_js_1.db.updateCallSession(callId, { status: 'ringing' });
        if (!updated)
            return false;
        this.ringingCalls.set(callId, { call: updated, ringStartedAt: Date.now() });
        console.log(`[AICallScheduler] Incoming call triggered for user ${session.userId} (CallId: ${callId})`);
        // Send Expo Push Notification if token exists
        const pushToken = this.getPushToken(session.userId);
        if (pushToken && pushToken.startsWith('ExponentPushToken')) {
            await this.sendExpoPushNotification(pushToken, {
                title: 'HealthFreak AI',
                body: '📞 Incoming scheduled wellness call from your AI Health Coach...',
                data: {
                    type: 'incoming_ai_call',
                    callId: session.id,
                    roomName: session.roomName,
                },
            });
        }
        return true;
    }
    /**
     * Dispatches push notification via Expo Push API.
     */
    static async sendExpoPushNotification(expoPushToken, message) {
        try {
            const response = await fetch('https://exp.host/--/api/v2/push/send', {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Accept-encoding': 'gzip, deflate',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    to: expoPushToken,
                    sound: 'default',
                    title: message.title,
                    body: message.body,
                    data: message.data,
                    priority: 'high',
                    channelId: 'incoming-calls',
                }),
            });
            const result = await response.json();
            console.log('[AICallScheduler] Push notification sent:', result);
        }
        catch (err) {
            console.warn('[AICallScheduler] Failed to send push notification:', err.message);
        }
    }
    /**
     * Checks if there is any active ringing call for this user (promoting due DB rows if needed).
     */
    static async getActiveRingingCall(userId) {
        await this.promoteDueScheduledCalls(userId);
        for (const [callId] of this.ringingCalls.entries()) {
            const live = index_js_1.db.getCallSession(callId);
            if (live && live.userId === userId && live.status === 'ringing') {
                return live;
            }
        }
        return undefined;
    }
    /**
     * Resolves stored metadata for a scheduled call from PostgreSQL if server restarted before user answered.
     */
    static async resolveScheduledMetadata(callId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return null;
        try {
            const res = await pool.query(`SELECT id::text AS db_id, user_id, reason, dedupe_key
         FROM scheduled_calls
         WHERE dedupe_key = $1 OR id::text = $1
         LIMIT 1;`, [callId]);
            if (!res.rows[0])
                return null;
            const row = res.rows[0];
            const meta = parseScheduledReason(row.reason, callId, row.user_id);
            return {
                dbId: row.db_id,
                userId: row.user_id,
                roomName: meta.roomName,
                topic: meta.topic,
                language: meta.language,
            };
        }
        catch {
            return null;
        }
    }
    /**
     * Updates PostgreSQL scheduled_calls status when user answers or declines.
     */
    static async updateScheduledCallOutcome(callId, status, linkedCallId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return;
        try {
            await pool.query(`UPDATE scheduled_calls
         SET status = $2,
             call_id = COALESCE($3, call_id),
             updated_at = NOW()
         WHERE dedupe_key = $1 OR id::text = $1;`, [callId, status, linkedCallId || null]);
        }
        catch (err) {
            console.warn('[AICallScheduler] updateScheduledCallOutcome warning:', err?.message);
        }
    }
    /**
     * Clears ringing status on accept or decline.
     */
    static clearRinging(callId) {
        this.ringingCalls.delete(callId);
    }
}
exports.AICallScheduler = AICallScheduler;

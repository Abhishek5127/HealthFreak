"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatPersistenceService = void 0;
const crypto_1 = require("crypto");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
class ChatPersistenceService {
    /**
     * Canonical persistent chat session ID for a user unless an explicit chat session is passed.
     */
    static resolveSessionId(userId, providedSessionId) {
        const trimmed = providedSessionId?.trim();
        if (trimmed && trimmed !== 'default') {
            return trimmed;
        }
        return `chat_${userId}`;
    }
    /**
     * Resolves canonical Supabase user ID from Bearer token in Authorization header if present,
     * falling back to explicit body userId only when no auth header contradicts it.
     */
    static async resolveUserId(req, bodyUserId) {
        if (req?.userId) {
            return req.userId;
        }
        const authHeader = req?.headers?.authorization;
        if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
            const token = authHeader.split(' ')[1];
            if (token && supabaseClient_js_1.SupabaseDb.isConfigured()) {
                try {
                    const { data } = await supabaseClient_js_1.SupabaseDb.getClient().auth.getUser(token);
                    if (data?.user?.id) {
                        return data.user.id;
                    }
                }
                catch { }
            }
        }
        return bodyUserId?.trim() || '';
    }
    /**
     * Ensures profile and chat session rows exist, then idempotently persists a single chat message.
     */
    static async saveMessage(params) {
        const { userId, speaker, text, messageId, sessionId: rawSessionId, provider = 'sarvam', timestamp } = params;
        const cleanText = (text || '').trim();
        if (!userId || !cleanText) {
            return null;
        }
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            return null;
        }
        const sessionId = this.resolveSessionId(userId, rawSessionId);
        const id = messageId?.trim() || `msg_${speaker}_${Date.now()}_${(0, crypto_1.randomUUID)().slice(0, 8)}`;
        const tsDate = timestamp ? new Date(timestamp) : new Date();
        const validTs = isNaN(tsDate.getTime()) ? new Date() : tsDate;
        try {
            await pool.query(`INSERT INTO profiles (id, name, created_at, updated_at)
         VALUES ($1, $2, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`, [userId, 'Member']);
            await pool.query(`INSERT INTO conversation_sessions (id, user_id, type, status, started_at, provider)
         VALUES ($1, $2, 'chat', 'active', NOW(), $3)
         ON CONFLICT (id) DO NOTHING;`, [sessionId, userId, provider]);
            const insertRes = await pool.query(`INSERT INTO conversation_messages (id, session_id, user_id, speaker, text, timestamp)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE SET
           text = CASE WHEN LENGTH(conversation_messages.text) = 0 THEN EXCLUDED.text ELSE conversation_messages.text END
         RETURNING id, session_id, speaker, text, timestamp;`, [id, sessionId, userId, speaker, cleanText, validTs]);
            const row = insertRes.rows[0];
            if (!row)
                return null;
            return {
                id: row.id,
                sessionId: row.session_id,
                sender: row.speaker === 'user' ? 'user' : 'coach',
                text: row.text,
                timestamp: row.timestamp instanceof Date ? row.timestamp.toISOString() : String(row.timestamp),
            };
        }
        catch (err) {
            console.warn('[ChatPersistenceService] Failed saving chat message:', err?.message || err);
            return null;
        }
    }
    /**
     * Fetches chronological chat history for a user across their text chat sessions.
     */
    static async getChatHistory(userId, limit = 100) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool || !userId) {
            return [];
        }
        const safeLimit = Math.max(1, Math.min(200, limit));
        try {
            const res = await pool.query(`SELECT cm.id, cm.session_id, cm.speaker, cm.text, cm.timestamp
         FROM conversation_messages cm
         JOIN conversation_sessions cs ON cs.id = cm.session_id
         WHERE cm.user_id = $1 AND cs.type = 'chat'
         ORDER BY cm.timestamp DESC
         LIMIT $2;`, [userId, safeLimit]);
            return res.rows
                .reverse()
                .map((row) => ({
                id: row.id,
                sessionId: row.session_id,
                sender: row.speaker === 'user' ? 'user' : 'coach',
                text: row.text,
                timestamp: row.timestamp instanceof Date ? row.timestamp.toISOString() : String(row.timestamp),
            }));
        }
        catch (err) {
            console.warn('[ChatPersistenceService] Failed fetching chat history:', err?.message || err);
            return [];
        }
    }
}
exports.ChatPersistenceService = ChatPersistenceService;

"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.oauthNonceRelay = exports.OAuthNonceRelayStore = void 0;
const crypto_1 = __importDefault(require("crypto"));
class OAuthNonceRelayStore {
    entries = new Map();
    ipRateLimitStore = new Map();
    defaultTtlMs;
    maxPollsPerMinutePerIp;
    constructor(defaultTtlMs = 120000, maxPollsPerMinutePerIp = 60) {
        this.defaultTtlMs = defaultTtlMs;
        this.maxPollsPerMinutePerIp = maxPollsPerMinutePerIp;
    }
    /**
     * Hashes a raw nonce using SHA-256 to ensure raw nonces are never stored or exposed as keys.
     */
    hashNonce(nonce) {
        return crypto_1.default.createHash('sha256').update(nonce).digest('hex');
    }
    /**
     * Stores OAuth payload keyed by SHA-256(nonce) with TTL.
     */
    store(nonce, payload, now = Date.now(), ttlMs = this.defaultTtlMs) {
        if (!nonce || typeof nonce !== 'string' || nonce.trim().length < 16) {
            return false;
        }
        if (!payload || (!payload.access_token && !payload.code)) {
            return false;
        }
        this.cleanupExpired(now);
        const hashedKey = this.hashNonce(nonce.trim());
        this.entries.set(hashedKey, {
            payload: {
                access_token: payload.access_token,
                refresh_token: payload.refresh_token,
                code: payload.code,
            },
            expiresAt: now + ttlMs,
        });
        return true;
    }
    /**
     * Consumes the payload keyed by SHA-256(nonce).
     * Ensures single-use: deletes the entry immediately upon successful retrieval.
     * Returns null if missing or expired.
     */
    consume(nonce, now = Date.now()) {
        if (!nonce || typeof nonce !== 'string') {
            return null;
        }
        this.cleanupExpired(now);
        const hashedKey = this.hashNonce(nonce.trim());
        const entry = this.entries.get(hashedKey);
        if (!entry) {
            return null;
        }
        // Immediately remove from entries to prevent replay attacks / secondary reads
        this.entries.delete(hashedKey);
        if (now >= entry.expiresAt) {
            return null;
        }
        return entry.payload;
    }
    /**
     * Checks and increments rate limit for an IP address.
     * Returns true if allowed, false if limit exceeded.
     */
    checkRateLimit(ip, now = Date.now()) {
        const key = ip || 'unknown_ip';
        const record = this.ipRateLimitStore.get(key);
        if (!record || now >= record.resetAt) {
            this.ipRateLimitStore.set(key, { count: 1, resetAt: now + 60000 });
            return true;
        }
        if (record.count >= this.maxPollsPerMinutePerIp) {
            return false;
        }
        record.count++;
        return true;
    }
    /**
     * Purges expired entries from memory.
     */
    cleanupExpired(now = Date.now()) {
        for (const [key, entry] of this.entries.entries()) {
            if (now >= entry.expiresAt) {
                this.entries.delete(key);
            }
        }
        for (const [ip, record] of this.ipRateLimitStore.entries()) {
            if (now >= record.resetAt) {
                this.ipRateLimitStore.delete(ip);
            }
        }
    }
    /**
     * Clear all records (useful for testing).
     */
    clear() {
        this.entries.clear();
        this.ipRateLimitStore.clear();
    }
    size() {
        return this.entries.size;
    }
}
exports.OAuthNonceRelayStore = OAuthNonceRelayStore;
exports.oauthNonceRelay = new OAuthNonceRelayStore();

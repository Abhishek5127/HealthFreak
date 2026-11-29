import crypto from 'crypto';

export interface OAuthPayload {
  access_token?: string;
  refresh_token?: string;
  code?: string;
}

interface StoredRelayEntry {
  payload: OAuthPayload;
  expiresAt: number;
}

export class OAuthNonceRelayStore {
  private entries: Map<string, StoredRelayEntry> = new Map();
  private ipRateLimitStore: Map<string, { count: number; resetAt: number }> = new Map();
  private defaultTtlMs: number;
  private maxPollsPerMinutePerIp: number;

  constructor(defaultTtlMs = 120000, maxPollsPerMinutePerIp = 60) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxPollsPerMinutePerIp = maxPollsPerMinutePerIp;
  }

  /**
   * Hashes a raw nonce using SHA-256 to ensure raw nonces are never stored or exposed as keys.
   */
  public hashNonce(nonce: string): string {
    return crypto.createHash('sha256').update(nonce).digest('hex');
  }

  /**
   * Stores OAuth payload keyed by SHA-256(nonce) with TTL.
   */
  public store(
    nonce: string,
    payload: OAuthPayload,
    now: number = Date.now(),
    ttlMs: number = this.defaultTtlMs
  ): boolean {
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
  public consume(nonce: string, now: number = Date.now()): OAuthPayload | null {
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
  public checkRateLimit(ip: string, now: number = Date.now()): boolean {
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
  public cleanupExpired(now: number = Date.now()): void {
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
  public clear(): void {
    this.entries.clear();
    this.ipRateLimitStore.clear();
  }

  public size(): number {
    return this.entries.size;
  }
}

export const oauthNonceRelay = new OAuthNonceRelayStore();

export interface RateLimitStatus {
  allowed: boolean;
  remaining: number;
  resetMs: number;
}

export class MealAnalysisLimiter {
  private maxConcurrent: number;
  private maxPerMinutePerUser: number;
  private currentActive: number = 0;
  private userRequestWindows: Map<string, number[]> = new Map();

  constructor(maxConcurrent = 3, maxPerMinutePerUser = 10) {
    this.maxConcurrent = maxConcurrent;
    this.maxPerMinutePerUser = maxPerMinutePerUser;
  }

  /**
   * Attempts to acquire a concurrency slot for a meal analysis request.
   * Returns true if slot acquired, false if concurrency cap is reached.
   */
  public acquireConcurrencySlot(): boolean {
    if (this.currentActive >= this.maxConcurrent) {
      return false;
    }
    this.currentActive++;
    return true;
  }

  /**
   * Releases an acquired concurrency slot.
   */
  public releaseConcurrencySlot(): void {
    if (this.currentActive > 0) {
      this.currentActive--;
    }
  }

  /**
   * Checks whether the user has exceeded their per-minute rate limit.
   */
  public checkUserRateLimit(userId: string, now: number = Date.now()): RateLimitStatus {
    const key = userId || 'anonymous_user';
    const windowMs = 60000;
    const timestamps = (this.userRequestWindows.get(key) || []).filter((t) => now - t < windowMs);

    if (timestamps.length >= this.maxPerMinutePerUser) {
      const oldest = timestamps[0];
      const resetMs = Math.max(0, windowMs - (now - oldest));
      return { allowed: false, remaining: 0, resetMs };
    }

    timestamps.push(now);
    this.userRequestWindows.set(key, timestamps);
    return {
      allowed: true,
      remaining: this.maxPerMinutePerUser - timestamps.length,
      resetMs: windowMs,
    };
  }

  public getActiveCount(): number {
    return this.currentActive;
  }

  public getActiveConcurrentCount(): number {
    return this.currentActive;
  }

  public clear(): void {
    this.currentActive = 0;
    this.userRequestWindows.clear();
  }

  public reset(): void {
    this.clear();
  }
}

export const mealAnalysisLimiter = new MealAnalysisLimiter(3, 10);

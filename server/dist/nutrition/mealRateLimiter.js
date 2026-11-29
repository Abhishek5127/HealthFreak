"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mealAnalysisLimiter = exports.MealAnalysisLimiter = void 0;
class MealAnalysisLimiter {
    maxConcurrent;
    maxPerMinutePerUser;
    currentActive = 0;
    userRequestWindows = new Map();
    constructor(maxConcurrent = 3, maxPerMinutePerUser = 10) {
        this.maxConcurrent = maxConcurrent;
        this.maxPerMinutePerUser = maxPerMinutePerUser;
    }
    /**
     * Attempts to acquire a concurrency slot for a meal analysis request.
     * Returns true if slot acquired, false if concurrency cap is reached.
     */
    acquireConcurrencySlot() {
        if (this.currentActive >= this.maxConcurrent) {
            return false;
        }
        this.currentActive++;
        return true;
    }
    /**
     * Releases an acquired concurrency slot.
     */
    releaseConcurrencySlot() {
        if (this.currentActive > 0) {
            this.currentActive--;
        }
    }
    /**
     * Checks whether the user has exceeded their per-minute rate limit.
     */
    checkUserRateLimit(userId, now = Date.now()) {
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
    getActiveCount() {
        return this.currentActive;
    }
    getActiveConcurrentCount() {
        return this.currentActive;
    }
    clear() {
        this.currentActive = 0;
        this.userRequestWindows.clear();
    }
    reset() {
        this.clear();
    }
}
exports.MealAnalysisLimiter = MealAnalysisLimiter;
exports.mealAnalysisLimiter = new MealAnalysisLimiter(3, 10);

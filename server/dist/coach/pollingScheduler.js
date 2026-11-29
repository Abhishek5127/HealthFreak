"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PollingScheduler = void 0;
class PollingScheduler {
    /**
     * Evaluates incoming call polling frequency based on app lifecycle and scheduled call window.
     * Pure function accepting injected clock `now`.
     *
     * Rules:
     * 1. Never poll in background.
     * 2. 10s short poll only in [-2m, +3m] window around scheduled call.
     * 3. 30s slow poll if scheduled call is within 10 min ([-10m, -2m]).
     * 4. Otherwise, zero polling.
     */
    static evaluate(params) {
        const { appState, scheduledCallTime } = params;
        const now = params.now || new Date();
        // Rule 1: Never poll in background
        if (appState !== 'active') {
            return {
                action: 'none',
                intervalMs: null,
                shouldPoll: false,
                reason: 'App is not in foreground (background/inactive). Polling disabled.',
            };
        }
        // No scheduled call: zero polling
        if (!scheduledCallTime) {
            return {
                action: 'none',
                intervalMs: null,
                shouldPoll: false,
                reason: 'No scheduled call configured. Polling disabled.',
            };
        }
        const scheduledDate = typeof scheduledCallTime === 'string'
            ? new Date(scheduledCallTime)
            : scheduledCallTime;
        const diffSeconds = (scheduledDate.getTime() - now.getTime()) / 1000;
        // Window 1: [-2m, +3m] window around call (-180s to +120s from call time)
        // - diffSeconds between -180s (3m late) and +120s (2m before)
        if (diffSeconds >= -180 && diffSeconds <= 120) {
            return {
                action: 'short_poll',
                intervalMs: 10000,
                shouldPoll: true,
                reason: 'Within [-2m, +3m] window of scheduled call. 10s short poll active.',
            };
        }
        // Window 2: Within 10 minutes before call (+120s to +600s)
        if (diffSeconds > 120 && diffSeconds <= 600) {
            return {
                action: 'slow_poll',
                intervalMs: 30000,
                shouldPoll: true,
                reason: 'Within 10m of scheduled call. 30s slow poll active.',
            };
        }
        // Outside windows
        return {
            action: 'none',
            intervalMs: null,
            shouldPoll: false,
            reason: diffSeconds > 600
                ? 'Scheduled call is more than 10 minutes away. Polling disabled.'
                : 'Scheduled call is more than 3 minutes past. Polling disabled.',
        };
    }
}
exports.PollingScheduler = PollingScheduler;

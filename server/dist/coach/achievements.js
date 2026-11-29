"use strict";
/**
 * Pure Achievements & Gaps Engine for Coach Mack
 *
 * Deterministic, pure functions that analyze real snapshots and period summaries
 * to produce at most 2 wins and 1 gap for coach personalization.
 * Never fabricates numbers. If data is insufficient, returns empty lists.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.AchievementsEngine = void 0;
class AchievementsEngine {
    /**
     * Evaluates metrics and returns at most 2 wins and at most 1 gap.
     */
    static evaluate(input) {
        const wins = [];
        const gaps = [];
        const snapshots = [...(input.snapshots || [])].sort((a, b) => b.local_date.localeCompare(a.local_date));
        const defaultStepGoal = input.stepGoal || 10000;
        const defaultWaterGoal = input.waterGoalMl || 2500;
        if (snapshots.length === 0) {
            return { wins, gaps };
        }
        // 1. Step Goal Streak (2+ consecutive days)
        let stepStreak = 0;
        for (const snap of snapshots) {
            const goal = snap.step_goal || defaultStepGoal;
            const steps = snap.steps || 0;
            if (steps >= goal) {
                stepStreak++;
            }
            else {
                break;
            }
        }
        if (stepStreak >= 2) {
            wins.push(`Step goal achieved ${stepStreak} days in a row (${stepStreak}d streak)`);
        }
        // 2. Weekly Best Step Day (within last 7 days)
        const last7 = snapshots.slice(0, 7);
        if (last7.length >= 2) {
            let bestSteps = 0;
            let bestDate = '';
            for (const s of last7) {
                if ((s.steps || 0) > bestSteps) {
                    bestSteps = s.steps || 0;
                    bestDate = s.local_date;
                }
            }
            if (bestSteps >= defaultStepGoal) {
                wins.push(`Weekly best: ${bestSteps.toLocaleString()} steps on ${bestDate}`);
            }
        }
        // 3. Week-over-Week (WoW) Step Improvement (>= 10%)
        if (last7.length >= 4 && snapshots.length >= 8) {
            const prev7 = snapshots.slice(7, 14);
            if (prev7.length >= 3) {
                const curAvg = last7.reduce((sum, s) => sum + (s.steps || 0), 0) / last7.length;
                const prevAvg = prev7.reduce((sum, s) => sum + (s.steps || 0), 0) / prev7.length;
                if (prevAvg > 0 && curAvg >= prevAvg * 1.1) {
                    const pctGain = Math.round(((curAvg - prevAvg) / prevAvg) * 100);
                    wins.push(`Step average improved by +${pctGain}% compared to previous week`);
                }
            }
        }
        // 4. Hydration Goal Streak (2+ consecutive days)
        let waterStreak = 0;
        for (const snap of snapshots) {
            const water = snap.water_ml || 0;
            if (water >= defaultWaterGoal) {
                waterStreak++;
            }
            else {
                break;
            }
        }
        if (waterStreak >= 2) {
            wins.push(`Hydration goal (${(defaultWaterGoal / 1000).toFixed(1)}L) hit ${waterStreak} days in a row`);
        }
        // 5. Workout Consistency (count of workouts in last 7 days)
        const totalWorkoutsLast7 = last7.reduce((sum, s) => sum + (s.workouts_done || 0), 0);
        if (totalWorkoutsLast7 >= 3) {
            wins.push(`Completed ${totalWorkoutsLast7} workout sessions this week`);
        }
        // 6. Weight progress towards target
        if (typeof input.currentWeightKg === 'number' &&
            typeof input.targetWeightKg === 'number' &&
            input.currentWeightKg > 0 &&
            input.targetWeightKg > 0) {
            const weightDiff = input.currentWeightKg - input.targetWeightKg;
            // Weight loss goal
            if (input.primaryGoal?.includes('weight_loss') || input.primaryGoal?.includes('fat')) {
                if (weightDiff > 0 && snapshots.length >= 7) {
                    const oldestWithWeight = [...snapshots].reverse().find((s) => typeof s.weight_kg === 'number' && s.weight_kg > 0);
                    if (oldestWithWeight && oldestWithWeight.weight_kg > input.currentWeightKg) {
                        const lost = (oldestWithWeight.weight_kg - input.currentWeightKg).toFixed(1);
                        if (parseFloat(lost) >= 0.5) {
                            wins.push(`Down ${lost}kg from ${oldestWithWeight.local_date} towards goal weight`);
                        }
                    }
                }
            }
        }
        // --- IDENTIFY GAPS (At most 1 gap) ---
        // Gap A: Significant step shortfall over last 3 days
        const last3 = snapshots.slice(0, 3);
        if (last3.length >= 2) {
            const avg3 = last3.reduce((sum, s) => sum + (s.steps || 0), 0) / last3.length;
            if (avg3 < defaultStepGoal * 0.5) {
                gaps.push(`Steps averaged ${Math.round(avg3).toLocaleString()} over the last ${last3.length} days (short of ${defaultStepGoal.toLocaleString()} goal)`);
            }
        }
        // Gap B: Missed workouts (0 workouts in 5+ active days)
        if (gaps.length === 0 && last7.length >= 5) {
            const workouts = last7.reduce((sum, s) => sum + (s.workouts_done || 0), 0);
            if (workouts === 0) {
                gaps.push('No exercise or workout sessions logged in the last 7 days');
            }
        }
        // Gap C: Low hydration (< 40% of target)
        if (gaps.length === 0 && last3.length >= 2) {
            const avgWater = last3.reduce((sum, s) => sum + (s.water_ml || 0), 0) / last3.length;
            if (avgWater < defaultWaterGoal * 0.4) {
                gaps.push(`Water intake averaged only ${Math.round(avgWater)}ml vs ${(defaultWaterGoal / 1000).toFixed(1)}L target`);
            }
        }
        // Bounded output: at most 2 wins, at most 1 gap
        return {
            wins: wins.slice(0, 2),
            gaps: gaps.slice(0, 1),
        };
    }
}
exports.AchievementsEngine = AchievementsEngine;

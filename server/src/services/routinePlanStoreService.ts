import { randomUUID } from 'crypto';
import { SupabaseDb } from '../db/supabaseClient.js';
import { BulkSyncService } from './bulkSyncService.js';
import { CoachContextService } from './coachContextService.js';

export type MealSlotKey = 'breakfast' | 'lunch' | 'snack' | 'dinner';

export interface RoutineDailyPlanRow {
  local_date: string;
  meal_slots: Record<string, any>;
  recommended_meals: any[];
  workout_override: any | null;
  source: string;
  generation_reason?: string | null;
  updated_at?: string;
}

export interface RoutineCardStateRow {
  user_id: string;
  layout_config: Record<string, any>;
  pcos_cycle_meta: Record<string, any>;
  microbiome_swaps: Record<string, any>;
  daily_cards_by_date: Record<string, any>;
  calorie_bank_adj: Record<string, number>;
  water_reminder_config: Record<string, any>;
  spf_timer_config: Record<string, any>;
  updated_at?: string;
}

export class PastPlanImmutableError extends Error {
  public readonly code = 'PAST_PLAN_IMMUTABLE';
  public readonly targetDate: string;
  public readonly todayDate: string;

  constructor(targetDate: string, todayDate: string, message?: string) {
    super(
      message ||
        `Plans for past dates (${targetDate}) cannot be modified or regenerated — only today (${todayDate}) and upcoming days can have their workout or meal recommendations changed. Logged meals, weight, sleep, and activity data for ${targetDate} can still be updated.`
    );
    this.targetDate = targetDate;
    this.todayDate = todayDate;
  }
}

export class RoutinePlanStoreService {
  private static memDailyPlans = new Map<string, Map<string, RoutineDailyPlanRow>>();
  private static memCardStates = new Map<string, RoutineCardStateRow>();
  private static memWeightLogs = new Map<string, Map<string, number>>();
  private static memCaffeineLogs = new Map<string, any[]>();

  public static addDaysToIso(baseIso: string, deltaDays: number): string {
    const parts = baseIso.split('-').map((n) => parseInt(n, 10));
    const d =
      parts.length === 3 && parts.every((n) => Number.isFinite(n))
        ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0))
        : new Date();
    d.setUTCDate(d.getUTCDate() + deltaDays);
    return d.toISOString().slice(0, 10);
  }

  public static async resolveUserTimezone(userId: string, overrideTz?: string): Promise<string> {
    if (overrideTz && overrideTz.includes('/')) return overrideTz;
    const pool = SupabaseDb.getPool();
    if (pool && userId) {
      try {
        const res = await pool.query(`SELECT timezone FROM profiles WHERE id = $1 LIMIT 1;`, [userId]);
        if (res.rows[0]?.timezone) return String(res.rows[0].timezone);
      } catch {}
    }
    return 'Asia/Kolkata';
  }

  /**
   * Resolves natural-language dates ("today", "tomorrow", "yesterday", "aaj", "kal", weekday, or YYYY-MM-DD / "28 Dec").
   * Defaults strictly to today in the user's timezone when unspecified (#19).
   */
  public static resolveTargetDateIso(
    dateHint: string | undefined | null,
    todayIso: string,
    preferPastForKal: boolean = false
  ): string {
    const raw = String(dateHint || '').trim();
    if (!raw) return todayIso;

    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return raw;
    }

    const lower = raw.toLowerCase();
    if (/\b(today|aaj|tonight|right now|now)(?:'?s|’s)?\b/.test(lower)) {
      return todayIso;
    }
    if (/\b(tomorrow|tmrw|tommorow|tomorow|next day)(?:'?s|’s)?\b/.test(lower)) {
      return this.addDaysToIso(todayIso, 1);
    }
    if (/\b(yesterday|yday|last night)(?:'?s|’s)?\b/.test(lower)) {
      return this.addDaysToIso(todayIso, -1);
    }
    if (/\bday\s+before\s+yesterday|parso\b/.test(lower) && /\b(was|ate|had|slept|logged|walked|ran)\b/.test(lower)) {
      return this.addDaysToIso(todayIso, -2);
    }
    if (/\bday\s+after\s+tomorrow|parso\b/.test(lower)) {
      return this.addDaysToIso(todayIso, 2);
    }
    if (/\bkal(?:'?s|’s)?\b/.test(lower)) {
      return this.addDaysToIso(todayIso, preferPastForKal ? -1 : 1);
    }

    const weekdayMap: Record<string, number> = {
      sunday: 0, sun: 0,
      monday: 1, mon: 1,
      tuesday: 2, tue: 2, tues: 2,
      wednesday: 3, wed: 3,
      thursday: 4, thu: 4, thurs: 4,
      friday: 5, fri: 5,
      saturday: 6, sat: 6,
    };

    for (const [name, targetWd] of Object.entries(weekdayMap)) {
      if (new RegExp(`\\b${name}(?:'?s|’s)?\\b`, 'i').test(lower)) {
        const todayDate = new Date(`${todayIso}T12:00:00Z`);
        const currentWd = todayDate.getUTCDay();
        let diff = (targetWd - currentWd + 7) % 7;
        if (/\blast\b/i.test(lower)) {
          diff = diff === 0 ? -7 : diff - 7;
        } else if (diff === 0 && /\bnext\b/i.test(lower)) {
          diff = 7;
        }
        return this.addDaysToIso(todayIso, diff);
      }
    }

    const months: Record<string, number> = {
      jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
      apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
      aug: 7, august: 7, sep: 8, sept: 8, september: 8,
      oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
    };
    const mMatch = lower.match(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s+([a-z]{3,9})(?:\s+(\d{4}))?\b/);
    if (mMatch && months[mMatch[2]] !== undefined) {
      const day = Math.min(31, Math.max(1, parseInt(mMatch[1], 10)));
      const month = months[mMatch[2]];
      const year = mMatch[3] ? parseInt(mMatch[3], 10) : parseInt(todayIso.slice(0, 4), 10);
      return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    const revMatch = lower.match(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/);
    if (revMatch && months[revMatch[1]] !== undefined) {
      const day = Math.min(31, Math.max(1, parseInt(revMatch[2], 10)));
      const month = months[revMatch[1]];
      const year = revMatch[3] ? parseInt(revMatch[3], 10) : parseInt(todayIso.slice(0, 4), 10);
      return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }

    return todayIso;
  }

  public static isPastDate(targetDateIso: string, todayIso: string): boolean {
    return targetDateIso < todayIso;
  }

  public static assertEditablePlanDate(targetDateIso: string, todayIso: string): void {
    if (this.isPastDate(targetDateIso, todayIso)) {
      throw new PastPlanImmutableError(targetDateIso, todayIso);
    }
  }

  private static async ensureProfileExists(pool: any, userId: string): Promise<void> {
    if (!pool) return;
    await pool.query(
      `INSERT INTO profiles (id, name, height_cm, created_at, updated_at)
       VALUES ($1, $2, NULL, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [userId, userId.replace('usr_', '') || 'Member']
    );
  }

  public static async getDailyRoutinePlan(
    userId: string,
    localDate: string
  ): Promise<RoutineDailyPlanRow | null> {
    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      try {
        const res = await pool.query(
          `SELECT * FROM public.user_daily_routine_plans
           WHERE user_id = $1 AND local_date = $2 LIMIT 1;`,
          [userId, localDate]
        );
        if (res.rows[0]) {
          const r = res.rows[0];
          return {
            local_date: String(r.local_date).slice(0, 10),
            meal_slots: r.meal_slots || {},
            recommended_meals: Array.isArray(r.recommended_meals) ? r.recommended_meals : [],
            workout_override: r.workout_override || null,
            source: r.source || 'coach',
            generation_reason: r.generation_reason || null,
            updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
          };
        }
      } catch (err: any) {
        console.warn('[RoutinePlanStore.getDailyRoutinePlan] DB warning:', err.message);
      }
    }
    return this.memDailyPlans.get(userId)?.get(localDate) || null;
  }

  public static async saveDailyMealOverride(options: {
    userId: string;
    localDate: string;
    todayIso: string;
    mode: 'all_day' | 'single_slot' | 'merge_items';
    slot?: MealSlotKey;
    meals: any[];
    reason?: string;
    source?: string;
  }): Promise<RoutineDailyPlanRow> {
    const { userId, localDate, todayIso, mode, slot, meals, reason, source = 'coach' } = options;
    this.assertEditablePlanDate(localDate, todayIso);

    let existing = await this.getDailyRoutinePlan(userId, localDate);
    let baseSlots: Record<string, any> = { ...(existing?.meal_slots || {}) };
    let baseRecommended: any[] = Array.isArray(existing?.recommended_meals)
      ? [...existing!.recommended_meals]
      : [];

    // Seed non-edited slots from active health_plans when partially modifying a day (#3 or additive fruit/dish merge)
    const poolForSeed = SupabaseDb.getPool();
    if ((mode === 'single_slot' || mode === 'merge_items') && baseRecommended.length === 0 && poolForSeed) {
      try {
        const hpRes = await poolForSeed.query(
          `SELECT plan_details FROM public.health_plans
           WHERE user_id = $1 AND status = 'active'
           ORDER BY version_number DESC LIMIT 1;`,
          [userId]
        );
        const masterMeals = hpRes.rows[0]?.plan_details?.meal_plan?.meals;
        if (Array.isArray(masterMeals) && masterMeals.length > 0) {
          baseRecommended = [...masterMeals];
          for (const mm of masterMeals) {
            const mt = String(mm?.meal_type || '').toLowerCase();
            if (mt && !baseSlots[mt]) {
              baseSlots[mt] = mm;
            }
          }
        }
      } catch {}
    }

    let nextSlots: Record<string, any> = baseSlots;
    let nextRecommended: any[] = baseRecommended;

    if (mode === 'merge_items' && meals.length > 0) {
      const additions = meals.slice(0, 6);
      const seenNames = new Set(
        additions.map((m) => String(m?.name || '').trim().toLowerCase()).filter(Boolean)
      );
      const preserved = baseRecommended.filter((m) => {
        const nm = String(m?.name || '').trim().toLowerCase();
        return nm && !seenNames.has(nm);
      });
      nextRecommended = [...additions, ...preserved].slice(0, 6);
      for (const m of additions) {
        const mt = String(m?.meal_type || 'snack').toLowerCase();
        nextSlots[mt] = m;
      }
    } else if (mode === 'single_slot' && slot && meals.length > 0) {
      const replacementMeals = meals.map((m) => ({ ...m, meal_type: m.meal_type || slot }));
      nextSlots[slot] = replacementMeals[0];
      const replacementNames = new Set(
        replacementMeals.map((m) => String(m?.name || '').trim().toLowerCase()).filter(Boolean)
      );
      // Place newly requested slot dish(es) first so they are immediately visible in the 6-card tray,
      // while keeping other non-conflicting daily slots behind them.
      const remaining = baseRecommended.filter((m) => {
        const mt = String(m?.meal_type || '').toLowerCase();
        const nm = String(m?.name || '').trim().toLowerCase();
        return mt !== slot && nm && !replacementNames.has(nm);
      });
      nextRecommended = [...replacementMeals, ...remaining].slice(0, 6);
    } else {
      nextSlots = {};
      nextRecommended = (meals || []).slice(0, 6);
      for (const m of nextRecommended) {
        const mt = String(m?.meal_type || 'meal').toLowerCase();
        if (!nextSlots[mt]) {
          nextSlots[mt] = m;
        }
      }
    }

    const row: RoutineDailyPlanRow = {
      local_date: localDate,
      meal_slots: nextSlots,
      recommended_meals: nextRecommended,
      workout_override: existing?.workout_override || null,
      source,
      generation_reason: reason || existing?.generation_reason || null,
      updated_at: new Date().toISOString(),
    };

    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      await this.ensureProfileExists(pool, userId);
      await pool.query(
        `INSERT INTO public.user_daily_routine_plans (
           id, user_id, local_date, meal_slots, recommended_meals, workout_override, source, generation_reason, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           meal_slots = EXCLUDED.meal_slots,
           recommended_meals = EXCLUDED.recommended_meals,
           source = EXCLUDED.source,
           generation_reason = COALESCE(EXCLUDED.generation_reason, public.user_daily_routine_plans.generation_reason),
           updated_at = NOW();`,
        [
          `drp_${userId}_${localDate}`,
          userId,
          localDate,
          JSON.stringify(row.meal_slots),
          JSON.stringify(row.recommended_meals),
          row.workout_override ? JSON.stringify(row.workout_override) : null,
          source,
          row.generation_reason || null,
        ]
      );
    }

    if (!this.memDailyPlans.has(userId)) this.memDailyPlans.set(userId, new Map());
    this.memDailyPlans.get(userId)!.set(localDate, row);
    CoachContextService.invalidateUserCache(userId);
    return row;
  }

  public static async saveDailyWorkoutOverride(options: {
    userId: string;
    localDate: string;
    todayIso: string;
    workoutOverride: any;
    reason?: string;
    source?: string;
  }): Promise<RoutineDailyPlanRow> {
    const { userId, localDate, todayIso, workoutOverride, reason, source = 'coach' } = options;
    this.assertEditablePlanDate(localDate, todayIso);

    const existing = await this.getDailyRoutinePlan(userId, localDate);
    const row: RoutineDailyPlanRow = {
      local_date: localDate,
      meal_slots: existing?.meal_slots || {},
      recommended_meals: existing?.recommended_meals || [],
      workout_override: workoutOverride,
      source,
      generation_reason: reason || existing?.generation_reason || null,
      updated_at: new Date().toISOString(),
    };

    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      await this.ensureProfileExists(pool, userId);
      await pool.query(
        `INSERT INTO public.user_daily_routine_plans (
           id, user_id, local_date, meal_slots, recommended_meals, workout_override, source, generation_reason, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           workout_override = EXCLUDED.workout_override,
           source = EXCLUDED.source,
           generation_reason = COALESCE(EXCLUDED.generation_reason, public.user_daily_routine_plans.generation_reason),
           updated_at = NOW();`,
        [
          `drp_${userId}_${localDate}`,
          userId,
          localDate,
          JSON.stringify(row.meal_slots),
          JSON.stringify(row.recommended_meals),
          JSON.stringify(row.workout_override),
          source,
          row.generation_reason || null,
        ]
      );
    }

    if (!this.memDailyPlans.has(userId)) this.memDailyPlans.set(userId, new Map());
    this.memDailyPlans.get(userId)!.set(localDate, row);
    CoachContextService.invalidateUserCache(userId);
    return row;
  }

  public static async getCardState(userId: string): Promise<RoutineCardStateRow> {
    const empty: RoutineCardStateRow = {
      user_id: userId,
      layout_config: {},
      pcos_cycle_meta: {},
      microbiome_swaps: {},
      daily_cards_by_date: {},
      calorie_bank_adj: {},
      water_reminder_config: {},
      spf_timer_config: {},
    };

    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      try {
        const res = await pool.query(
          `SELECT * FROM public.user_routine_card_states WHERE user_id = $1 LIMIT 1;`,
          [userId]
        );
        if (res.rows[0]) {
          const r = res.rows[0];
          return {
            user_id: userId,
            layout_config: r.layout_config || {},
            pcos_cycle_meta: r.pcos_cycle_meta || {},
            microbiome_swaps: r.microbiome_swaps || {},
            daily_cards_by_date: r.daily_cards_by_date || {},
            calorie_bank_adj: r.calorie_bank_adj || {},
            water_reminder_config: r.water_reminder_config || {},
            spf_timer_config: r.spf_timer_config || {},
            updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
          };
        }
      } catch {}
    }

    return this.memCardStates.get(userId) || empty;
  }

  public static async mergeCardState(
    userId: string,
    patch: Partial<{
      layoutConfig: Record<string, any>;
      pcosCycleMeta: Record<string, any>;
      microbiomeSwaps: Record<string, any>;
      dailyCardsByDate: Record<string, any>;
      calorieBankAdj: Record<string, number>;
      waterReminderConfig: Record<string, any>;
      spfTimerConfig: Record<string, any>;
    }>
  ): Promise<RoutineCardStateRow> {
    const current = await this.getCardState(userId);
    const mergedDaily = { ...current.daily_cards_by_date };
    if (patch.dailyCardsByDate) {
      for (const [dKey, val] of Object.entries(patch.dailyCardsByDate)) {
        mergedDaily[dKey] = {
          ...(mergedDaily[dKey] || {}),
          ...(val && typeof val === 'object' ? val : {}),
        };
      }
      // Keep rolling 45-day cap so JSONB stays compact
      const sortedDates = Object.keys(mergedDaily).sort();
      if (sortedDates.length > 45) {
        for (const oldKey of sortedDates.slice(0, sortedDates.length - 45)) {
          delete mergedDaily[oldKey];
        }
      }
    }

    const next: RoutineCardStateRow = {
      user_id: userId,
      layout_config: patch.layoutConfig ? { ...current.layout_config, ...patch.layoutConfig } : current.layout_config,
      pcos_cycle_meta: patch.pcosCycleMeta ? { ...current.pcos_cycle_meta, ...patch.pcosCycleMeta } : current.pcos_cycle_meta,
      microbiome_swaps: patch.microbiomeSwaps ? { ...current.microbiome_swaps, ...patch.microbiomeSwaps } : current.microbiome_swaps,
      daily_cards_by_date: mergedDaily,
      calorie_bank_adj: patch.calorieBankAdj ? { ...current.calorie_bank_adj, ...patch.calorieBankAdj } : current.calorie_bank_adj,
      water_reminder_config: patch.waterReminderConfig ? { ...current.water_reminder_config, ...patch.waterReminderConfig } : current.water_reminder_config,
      spf_timer_config: patch.spfTimerConfig ? { ...current.spf_timer_config, ...patch.spfTimerConfig } : current.spf_timer_config,
      updated_at: new Date().toISOString(),
    };

    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      await this.ensureProfileExists(pool, userId);
      await pool.query(
        `INSERT INTO public.user_routine_card_states (
           user_id, layout_config, pcos_cycle_meta, microbiome_swaps, daily_cards_by_date,
           calorie_bank_adj, water_reminder_config, spf_timer_config, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           layout_config = EXCLUDED.layout_config,
           pcos_cycle_meta = EXCLUDED.pcos_cycle_meta,
           microbiome_swaps = EXCLUDED.microbiome_swaps,
           daily_cards_by_date = EXCLUDED.daily_cards_by_date,
           calorie_bank_adj = EXCLUDED.calorie_bank_adj,
           water_reminder_config = EXCLUDED.water_reminder_config,
           spf_timer_config = EXCLUDED.spf_timer_config,
           updated_at = NOW();`,
        [
          userId,
          JSON.stringify(next.layout_config),
          JSON.stringify(next.pcos_cycle_meta),
          JSON.stringify(next.microbiome_swaps),
          JSON.stringify(next.daily_cards_by_date),
          JSON.stringify(next.calorie_bank_adj),
          JSON.stringify(next.water_reminder_config),
          JSON.stringify(next.spf_timer_config),
        ]
      );
    }

    this.memCardStates.set(userId, next);
    CoachContextService.invalidateUserCache(userId);
    return next;
  }

  public static async logWeightForDate(
    userId: string,
    localDate: string,
    weightKg: number,
    source: string = 'user'
  ): Promise<{ localDate: string; weightKg: number }> {
    const cleanWeight = Math.round(Math.max(25, Math.min(300, weightKg)) * 10) / 10;
    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      await this.ensureProfileExists(pool, userId);
      await pool.query(
        `INSERT INTO public.weight_logs (id, user_id, local_date, weight_kg, source, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           weight_kg = EXCLUDED.weight_kg,
           source = EXCLUDED.source,
           updated_at = NOW();`,
        [`wlog_${userId}_${localDate}`, userId, localDate, cleanWeight, source]
      );
      await pool.query(
        `INSERT INTO public.daily_health_snapshots (user_id, local_date, weight_kg, synced_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           weight_kg = EXCLUDED.weight_kg,
           synced_at = NOW(),
           updated_at = NOW();`,
        [userId, localDate, cleanWeight]
      );
      await pool.query(
        `UPDATE public.profiles SET weight_kg = $1, updated_at = NOW() WHERE id = $2;`,
        [cleanWeight, userId]
      );
    }

    if (!this.memWeightLogs.has(userId)) this.memWeightLogs.set(userId, new Map());
    this.memWeightLogs.get(userId)!.set(localDate, cleanWeight);
    CoachContextService.invalidateUserCache(userId);
    return { localDate, weightKg: cleanWeight };
  }

  public static async logCaffeineForDate(options: {
    userId: string;
    localDate: string;
    label: string;
    mg: number;
    calories: number;
    source?: string;
    loggedAtIso?: string;
  }): Promise<any> {
    const id = `caf_${Date.now()}_${randomUUID().slice(0, 6)}`;
    const loggedAtIso = options.loggedAtIso || `${options.localDate}T09:00:00.000Z`;
    const cleanMg = Math.max(5, Math.min(600, Math.round(options.mg)));
    const cleanCals = Math.max(0, Math.min(800, Math.round(options.calories)));

    const entry = {
      id,
      user_id: options.userId,
      local_date: options.localDate,
      label: options.label || 'Coffee',
      mg: cleanMg,
      calories: cleanCals,
      loggedAtIso,
      logged_at: loggedAtIso,
      source: options.source || 'user',
    };

    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      await this.ensureProfileExists(pool, options.userId);
      await pool.query(
        `INSERT INTO public.caffeine_logs (id, user_id, local_date, label, mg, calories, logged_at, source, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (id) DO NOTHING;`,
        [id, options.userId, options.localDate, entry.label, cleanMg, cleanCals, loggedAtIso, entry.source]
      );
    }

    const list = this.memCaffeineLogs.get(options.userId) || [];
    list.unshift(entry);
    this.memCaffeineLogs.set(options.userId, list.slice(0, 120));
    CoachContextService.invalidateUserCache(options.userId);
    return entry;
  }

  public static async backfillCaffeineWeek(options: {
    userId: string;
    endDateIso: string;
    days?: number;
    cupsPerDay?: number;
    mgPerCup?: number;
    caloriesPerCup?: number;
    label?: string;
    alsoLogCalories?: boolean;
  }): Promise<{ datesUpdated: string[]; totalMgPerDay: number; totalCaloriesPerDay: number }> {
    const days = Math.max(1, Math.min(30, options.days || 7));
    const cupsPerDay = Math.max(1, Math.min(6, options.cupsPerDay || 1));
    const mgPerCup = Math.max(15, Math.min(300, options.mgPerCup || 120));
    const caloriesPerCup = Math.max(0, Math.min(400, options.caloriesPerCup ?? 60));
    const label = options.label || 'Coffee';

    const pool = SupabaseDb.getPool();
    const datesUpdated: string[] = [];

    for (let i = 0; i < days; i++) {
      const dateIso = this.addDaysToIso(options.endDateIso, -i);
      datesUpdated.push(dateIso);

      // Avoid duplicating automatic backfill for a date that already has a coach_backfill caffeine entry
      let alreadyBackfilled = false;
      if (pool) {
        await SupabaseDb.ensureRoutineSyncTables();
        const chk = await pool.query(
          `SELECT id FROM public.caffeine_logs
           WHERE user_id = $1 AND local_date = $2 AND source = 'coach_backfill' LIMIT 1;`,
          [options.userId, dateIso]
        ).catch(() => ({ rows: [] }));
        alreadyBackfilled = (chk.rows?.length || 0) > 0;
      }

      if (!alreadyBackfilled) {
        await this.logCaffeineForDate({
          userId: options.userId,
          localDate: dateIso,
          label: cupsPerDay > 1 ? `${cupsPerDay}x ${label}` : label,
          mg: mgPerCup * cupsPerDay,
          calories: caloriesPerCup * cupsPerDay,
          source: 'coach_backfill',
          loggedAtIso: `${dateIso}T09:30:00.000Z`,
        });

        if (options.alsoLogCalories !== false && caloriesPerCup * cupsPerDay > 0 && pool) {
          const totalCals = caloriesPerCup * cupsPerDay;
          await pool.query(
            `INSERT INTO public.daily_health_snapshots (user_id, local_date, calories_in, carbs_g, fat_g, protein_g, synced_at, updated_at)
             VALUES ($1, $2, $3, 6, 2, 2, NOW(), NOW())
             ON CONFLICT (user_id, local_date) DO UPDATE SET
               calories_in = COALESCE(daily_health_snapshots.calories_in, 0) + EXCLUDED.calories_in,
               carbs_g = COALESCE(daily_health_snapshots.carbs_g, 0) + EXCLUDED.carbs_g,
               fat_g = COALESCE(daily_health_snapshots.fat_g, 0) + EXCLUDED.fat_g,
               protein_g = COALESCE(daily_health_snapshots.protein_g, 0) + EXCLUDED.protein_g,
               synced_at = NOW(),
               updated_at = NOW();`,
            [options.userId, dateIso, totalCals]
          );
        }
      }
    }

    CoachContextService.invalidateUserCache(options.userId);
    return {
      datesUpdated: datesUpdated.sort(),
      totalMgPerDay: mgPerCup * cupsPerDay,
      totalCaloriesPerDay: caloriesPerCup * cupsPerDay,
    };
  }

  public static async logDistanceAsSteps(options: {
    userId: string;
    localDate: string;
    distanceKm: number;
    isRunning?: boolean;
  }): Promise<{ localDate: string; addedSteps: number; totalSteps: number; caloriesBurned: number }> {
    const cleanKm = Math.max(0.1, Math.min(100, options.distanceKm));
    const pool = SupabaseDb.getPool();
    let heightCm = 170;
    if (pool) {
      try {
        const res = await pool.query(`SELECT height_cm FROM public.profiles WHERE id = $1 LIMIT 1;`, [options.userId]);
        if (res.rows[0]?.height_cm) {
          heightCm = Math.max(120, Math.min(220, Number(res.rows[0].height_cm)));
        }
      } catch {}
    }

    // Standard step stride formula (~0.415 * height for walking, ~0.58 * height for running)
    const strideMeters = (heightCm / 100) * (options.isRunning ? 0.56 : 0.415);
    const addedSteps = Math.max(100, Math.round((cleanKm * 1000) / Math.max(0.55, strideMeters)));
    const activeMinutes = Math.max(5, Math.round(cleanKm * (options.isRunning ? 6.5 : 12)));
    const caloriesBurned = Math.round(addedSteps * 0.042);

    let totalSteps = addedSteps;
    if (pool) {
      await this.ensureProfileExists(pool, options.userId);
      const snapRes = await pool.query(
        `INSERT INTO public.daily_health_snapshots (user_id, local_date, steps, active_minutes, source, synced_at, updated_at)
         VALUES ($1, $2, $3, $4, 'coach_distance', NOW(), NOW())
         ON CONFLICT (user_id, local_date) DO UPDATE SET
           steps = COALESCE(daily_health_snapshots.steps, 0) + EXCLUDED.steps,
           active_minutes = COALESCE(daily_health_snapshots.active_minutes, 0) + EXCLUDED.active_minutes,
           synced_at = NOW(),
           updated_at = NOW()
         RETURNING steps;`,
        [options.userId, options.localDate, addedSteps, activeMinutes]
      );
      if (snapRes.rows[0]?.steps !== undefined) {
        totalSteps = Number(snapRes.rows[0].steps);
      }
      await pool.query(
        `INSERT INTO public.activity_logs (id, user_id, local_date, activity_type, duration_minutes, intensity, calories_burned, notes, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (id) DO NOTHING;`,
        [
          `act_dist_${Date.now()}_${randomUUID().slice(0, 5)}`,
          options.userId,
          options.localDate,
          options.isRunning ? 'running' : 'walking',
          activeMinutes,
          options.isRunning ? 'high' : 'moderate',
          caloriesBurned,
          `Coach logged ${cleanKm} km (${addedSteps} steps)`,
        ]
      );
    }

    CoachContextService.invalidateUserCache(options.userId);
    return { localDate: options.localDate, addedSteps, totalSteps, caloriesBurned };
  }

  public static async swapMicrobiomeFood(options: {
    userId: string;
    originalFood: string;
    replacementFood: string;
    reason?: string;
  }): Promise<Record<string, any>> {
    const cleanOrig = String(options.originalFood || '').trim();
    const cleanRepl = String(options.replacementFood || '').trim();
    const origKey = cleanOrig.toLowerCase();

    // Map known Microbiome 30 chip IDs as well as raw labels
    let plantId = 'pl_custom';
    if (origKey.includes('walnut')) plantId = 'pl_walnut';
    else if (origKey.includes('flax') || origKey.includes('chia')) plantId = 'pl_flax';
    else if (origKey.includes('curd') || origKey.includes('dahi')) plantId = 'pl_curd';
    else if (origKey.includes('kanji') || origKey.includes('kefir')) plantId = 'pl_kanji';
    else if (origKey.includes('kiwi')) plantId = 'pl_kiwi';
    else if (origKey.includes('berr')) plantId = 'pl_berries';
    else if (origKey.includes('moong')) plantId = 'pl_moong';
    else if (origKey.includes('pomegranate')) plantId = 'pl_pomegranate';
    else if (origKey.includes('oat') || origKey.includes('millet')) plantId = 'pl_oats';

    const swapEntry = {
      plantId,
      originalFood: cleanOrig,
      replacementFood: cleanRepl,
      reason: options.reason || `Swapped ${cleanOrig} -> ${cleanRepl}`,
      updatedAt: new Date().toISOString(),
    };

    const state = await this.mergeCardState(options.userId, {
      microbiomeSwaps: {
        [plantId]: swapEntry,
      },
    });
    return state.microbiome_swaps;
  }

  public static async recordPeriodStartDate(options: {
    userId: string;
    localDate: string;
    symptoms?: string[];
  }): Promise<{ cycleStartIso: string; updatedAt: string }> {
    const current = await this.getCardState(options.userId);
    const existingLogs = Array.isArray(current.pcos_cycle_meta?.periodLogs)
      ? current.pcos_cycle_meta.periodLogs
      : [];
    const nextLogs = Array.from(new Set([...existingLogs, options.localDate])).sort().slice(-12);

    const updated = await this.mergeCardState(options.userId, {
      pcosCycleMeta: {
        cycleStartIso: options.localDate,
        typicalCycleDays: current.pcos_cycle_meta?.typicalCycleDays || 34,
        periodLogs: nextLogs,
      },
      ...(options.symptoms && options.symptoms.length > 0
        ? {
            dailyCardsByDate: {
              [options.localDate]: {
                pcosSymptoms: options.symptoms,
              },
            },
          }
        : {}),
    });

    return {
      cycleStartIso: updated.pcos_cycle_meta.cycleStartIso,
      updatedAt: updated.updated_at || new Date().toISOString(),
    };
  }

  public static async updateUserProfileAttributes(
    userId: string,
    patch: {
      diet_type?: string;
      skin_type?: string;
      primary_goal?: string;
      remove_allergies_or_intolerances?: string[];
      add_allergies_or_intolerances?: string[];
      clear_allergies?: boolean;
      clear_intolerances?: boolean;
    }
  ): Promise<{
    diet_type?: string | null;
    skin_type?: string | null;
    goal?: string | null;
    allergies?: string[];
    intolerances?: string[];
  }> {
    const { OnboardingSessionService } = await import('../onboarding/sessionService.js');
    const pool = SupabaseDb.getPool();
    if (pool) {
      await SupabaseDb.ensureMasterPlanColumns();
      const setClauses: string[] = [];
      const vals: any[] = [userId];
      if (patch.diet_type) {
        vals.push(patch.diet_type);
        setClauses.push(`diet_type = $${vals.length}`);
      }
      if (patch.skin_type) {
        vals.push(patch.skin_type);
        setClauses.push(`skin_type = $${vals.length}`);
      }
      if (patch.primary_goal) {
        vals.push(patch.primary_goal);
        setClauses.push(`goal = $${vals.length}`);
      }
      if (setClauses.length > 0) {
        setClauses.push(`updated_at = NOW()`);
        await pool.query(
          `UPDATE public.profiles SET ${setClauses.join(', ')} WHERE id = $1;`,
          vals
        );
      }
    }

    let allergyRes: { allergies: string[]; intolerances: string[] } | undefined;
    if (
      patch.remove_allergies_or_intolerances?.length ||
      patch.add_allergies_or_intolerances?.length ||
      patch.clear_allergies ||
      patch.clear_intolerances
    ) {
      allergyRes = await OnboardingSessionService.updateHealthProfilePreferences(userId, {
        removeAllergies: patch.remove_allergies_or_intolerances,
        removeIntolerances: patch.remove_allergies_or_intolerances,
        addAllergies: patch.add_allergies_or_intolerances,
        addIntolerances: patch.add_allergies_or_intolerances,
        clearAllAllergies: patch.clear_allergies,
        clearAllIntolerances: patch.clear_intolerances,
      });
    }

    CoachContextService.invalidateUserCache(userId);
    return {
      ...(patch.diet_type ? { diet_type: patch.diet_type } : {}),
      ...(patch.skin_type ? { skin_type: patch.skin_type } : {}),
      ...(patch.primary_goal ? { goal: patch.primary_goal } : {}),
      ...(allergyRes ? { allergies: allergyRes.allergies, intolerances: allergyRes.intolerances } : {}),
    };
  }

  /**
   * Returns complete routine sync state for Android & Web parity across multi-day window.
   */
  public static async getRoutineSyncState(
    userId: string,
    todayIso: string,
    lookbackDays: number = 32,
    forwardDays: number = 7,
    timezone?: string
  ): Promise<{
    todayIso: string;
    dailyPlans: Record<string, RoutineDailyPlanRow>;
    cardState: RoutineCardStateRow;
    weightLogs: Record<string, number>;
    caffeineByDate: Record<string, any[]>;
    stepsByDate: Record<string, { steps: number; caloriesBurned: number; activeMinutes: number }>;
    mealsByDate: Record<string, any[]>;
    completedWorkoutsByDate: Record<string, any[]>;
    profile?: {
      diet_type?: string | null;
      skin_type?: string | null;
      goal?: string | null;
      weight_kg?: number | null;
      allergies?: string[];
      intolerances?: string[];
    };
  }> {
    const { OnboardingSessionService } = await import('../onboarding/sessionService.js');
    const resolvedTz = await this.resolveUserTimezone(userId, timezone);
    const startDate = this.addDaysToIso(todayIso, -lookbackDays);
    const endDate = this.addDaysToIso(todayIso, forwardDays);
    const dailyPlans: Record<string, RoutineDailyPlanRow> = {};
    const weightLogs: Record<string, number> = {};
    const caffeineByDate: Record<string, any[]> = {};
    const stepsByDate: Record<string, { steps: number; caloriesBurned: number; activeMinutes: number }> = {};
    const mealsByDate: Record<string, any[]> = {};
    const completedWorkoutsByDate: Record<string, any[]> = {};
    let profileAttr:
      | {
          diet_type?: string | null;
          skin_type?: string | null;
          goal?: string | null;
          weight_kg?: number | null;
          allergies?: string[];
          intolerances?: string[];
        }
      | undefined;

    const cardState = await this.getCardState(userId);
    const hp = await OnboardingSessionService.getHealthProfile(userId).catch(() => null);
    const pool = SupabaseDb.getPool();

    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      const [plansRes, weightsRes, cafRes, snapsRes, recentMeals, profRes, completedWorkoutsRes] =
        await Promise.all([
          pool
            .query(
              `SELECT * FROM public.user_daily_routine_plans
               WHERE user_id = $1 AND local_date BETWEEN $2 AND $3
               ORDER BY local_date ASC;`,
              [userId, startDate, endDate]
            )
            .catch(() => ({ rows: [] })),
          pool
            .query(
              `SELECT local_date, weight_kg FROM public.weight_logs
               WHERE user_id = $1 AND local_date BETWEEN $2 AND $3
               ORDER BY local_date ASC;`,
              [userId, startDate, todayIso]
            )
            .catch(() => ({ rows: [] })),
          pool
            .query(
              `SELECT id, local_date, label, mg, calories, logged_at FROM public.caffeine_logs
               WHERE user_id = $1 AND local_date BETWEEN $2 AND $3
               ORDER BY logged_at DESC;`,
              [userId, startDate, todayIso]
            )
            .catch(() => ({ rows: [] })),
          pool
            .query(
              `SELECT local_date, steps, active_minutes, weight_kg
               FROM public.daily_health_snapshots
               WHERE user_id = $1 AND local_date BETWEEN $2 AND $3;`,
              [userId, startDate, todayIso]
            )
            .catch(() => ({ rows: [] })),
          SupabaseDb.getMealsByUser(userId, undefined, lookbackDays).catch(() => []),
          pool
            .query(
              `SELECT diet_type, skin_type, goal, weight_kg FROM public.profiles WHERE id = $1 LIMIT 1;`,
              [userId]
            )
            .catch(() => ({ rows: [] })),
          pool
            .query(
              `SELECT id, title, subtitle, location, goal, total_duration_min, estimated_calories, exercises, completed_at, updated_at, created_at
               FROM public.workout_activities
               WHERE user_id = $1
                 AND status = 'completed'
                 AND COALESCE(completed_at, updated_at, created_at) >= ($2::date - INTERVAL '1 day')::timestamptz
               ORDER BY COALESCE(completed_at, updated_at, created_at) DESC
               LIMIT 60;`,
              [userId, startDate]
            )
            .catch(() => ({ rows: [] })),
        ]);

      if (profRes.rows[0] || hp) {
        profileAttr = {
          diet_type: profRes.rows[0]?.diet_type || null,
          skin_type: profRes.rows[0]?.skin_type || null,
          goal: profRes.rows[0]?.goal || null,
          weight_kg:
            profRes.rows[0]?.weight_kg !== null && profRes.rows[0]?.weight_kg !== undefined
              ? Number(profRes.rows[0].weight_kg)
              : null,
          ...(hp ? { allergies: hp.allergies || [], intolerances: hp.intolerances || [] } : {}),
        };
      }

      for (const r of plansRes.rows) {
        const dKey = String(r.local_date).slice(0, 10);
        dailyPlans[dKey] = {
          local_date: dKey,
          meal_slots: r.meal_slots || {},
          recommended_meals: Array.isArray(r.recommended_meals) ? r.recommended_meals : [],
          workout_override: r.workout_override || null,
          source: r.source || 'coach',
          generation_reason: r.generation_reason || null,
          updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
        };
      }

      for (const s of snapsRes.rows) {
        const dKey = String(s.local_date).slice(0, 10);
        const steps = Math.max(0, Number(s.steps || 0));
        stepsByDate[dKey] = {
          steps,
          caloriesBurned: Math.round(steps * 0.04),
          activeMinutes: Math.max(0, Number(s.active_minutes || 0)),
        };
        if (s.weight_kg && !weightLogs[dKey]) {
          weightLogs[dKey] = Number(s.weight_kg);
        }
      }

      for (const w of weightsRes.rows) {
        const dKey = String(w.local_date).slice(0, 10);
        weightLogs[dKey] = Number(w.weight_kg);
      }

      for (const c of cafRes.rows) {
        const dKey = String(c.local_date).slice(0, 10);
        if (!caffeineByDate[dKey]) caffeineByDate[dKey] = [];
        caffeineByDate[dKey].push({
          id: c.id,
          label: c.label || 'Coffee',
          mg: Number(c.mg || 120),
          calories: Number(c.calories || 60),
          loggedAtIso: c.logged_at ? new Date(c.logged_at).toISOString() : `${dKey}T09:00:00.000Z`,
        });
      }

      for (const m of recentMeals || []) {
        const dKey = String(m.consumptionDate || m.timestamp || '').slice(0, 10);
        if (!dKey) continue;
        if (!mealsByDate[dKey]) mealsByDate[dKey] = [];
        mealsByDate[dKey].push(m);
      }

      const dateFmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: resolvedTz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      for (const wk of completedWorkoutsRes.rows || []) {
        const tsVal = wk.completed_at || wk.updated_at || wk.created_at;
        if (!tsVal) continue;
        let dKey = '';
        try {
          dKey = dateFmt.format(new Date(tsVal));
        } catch {
          dKey = String(tsVal).slice(0, 10);
        }
        if (!dKey || !/^\d{4}-\d{2}-\d{2}$/.test(dKey)) continue;
        if (!completedWorkoutsByDate[dKey]) completedWorkoutsByDate[dKey] = [];
        completedWorkoutsByDate[dKey].push({
          id: wk.id,
          title: wk.title,
          subtitle: wk.subtitle,
          location: wk.location,
          goal: wk.goal,
          totalDurationMin: Number(wk.total_duration_min || 25),
          estimatedCalories: Number(wk.estimated_calories || 0),
          exercises: Array.isArray(wk.exercises) ? wk.exercises : [],
          status: 'completed',
          completedAt: wk.completed_at ? new Date(wk.completed_at).toISOString() : undefined,
        });
      }
    } else {
      const memPlans = this.memDailyPlans.get(userId);
      if (memPlans) {
        for (const [k, v] of memPlans.entries()) dailyPlans[k] = v;
      }
      const memWeights = this.memWeightLogs.get(userId);
      if (memWeights) {
        for (const [k, v] of memWeights.entries()) weightLogs[k] = v;
      }
      for (const c of this.memCaffeineLogs.get(userId) || []) {
        if (!caffeineByDate[c.local_date]) caffeineByDate[c.local_date] = [];
        caffeineByDate[c.local_date].push(c);
      }
      if (hp) {
        profileAttr = {
          allergies: hp.allergies || [],
          intolerances: hp.intolerances || [],
        };
      }
    }

    return {
      todayIso,
      dailyPlans,
      cardState,
      weightLogs,
      caffeineByDate,
      stepsByDate,
      mealsByDate,
      completedWorkoutsByDate,
      ...(profileAttr ? { profile: profileAttr } : {}),
    };
  }
}

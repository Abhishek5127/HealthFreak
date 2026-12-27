import { SupabaseDb } from '../db/supabaseClient.js';
import { FollowUpGenerator } from '../coach/memory/followupGenerator.js';
import { HealthSnapshotService, DailySnapshotRecord } from './healthSnapshotService.js';
import { AchievementsEngine } from '../coach/achievements.js';
import { config } from '../config/index.js';
import { SYNTHETIC_USER_ALEX_ID } from '../fixtures/syntheticUsers.js';
import { OnboardingSessionService, HealthProfileRecord, isExerciseClearancePending, onOnboardingProfileMutated } from '../onboarding/sessionService.js';

export interface CoachContextPack {
  profile: {
    first_name: string;
    language: 'en' | 'hi' | 'hinglish';
    goal: string;
    tz: string;
    preferred_call_time: string;
    gender?: string | null;
    age?: number | null;
    height_cm?: number | null;
    weight_kg?: number | null;
    target_weight_kg?: number | null;
    diet_type?: string | null;
    activity_level?: string | null;
    workout_location?: 'home' | 'gym' | 'both' | null;
    workout_equipment?: string[];
    step_goal?: number;
    water_goal_ml?: number;
  };
  metrics: {
    today: {
      steps: number;
      step_goal: number;
      calories_in: number;
      calorie_target: number;
      protein_g: number;
      water_ml: number;
      workouts_done?: number;
      active_minutes?: number;
      mood?: string | null;
      weight_kg?: number | null;
      sleep_hours?: number | null;
    };
    yesterday: {
      steps: number;
      step_goal: number;
      calories_in: number;
      protein_g: number;
    } | null;
    seven_day_summary: {
      avg_steps: number;
      steps_goal_hit_count: number;
      avg_calories: number;
      avg_protein_g: number;
      adherence_rate_pct: number;
      avg_sleep_hours?: number | null;
      sleep_nights_logged?: number;
    };
    recent_sleep?: Array<{
      date: string;
      duration_hours: number;
      bed_time?: string | null;
      wake_time?: string | null;
      quality_rating?: number | null;
    }>;
  };
  achievements?: {
    wins: string[];
    gaps: string[];
  };
  active_plan: {
    title: string;
    today_workout: string;
    seven_day_completion_count: number;
  } | null;
  open_issues: Array<{
    id: string;
    title: string;
    category: string;
    severity?: string;
    last_mentioned: string;
    follow_up_question?: string;
  }>;
  last_call: {
    topics_covered: string[];
    commitments: string[];
    date?: string;
  } | null;
  next_call: {
    scheduled_for: string;
    channel: 'app' | 'phone';
    reason?: string;
  } | null;
  health_profile?: HealthProfileRecord | null;
}

interface CachedOrdinaryContext {
  profile: CoachContextPack['profile'];
  yesterday: CoachContextPack['metrics']['yesterday'];
  seven_day_summary: CoachContextPack['metrics']['seven_day_summary'];
  today_baseline?: CoachContextPack['metrics']['today'];
  achievements: CoachContextPack['achievements'];
  active_plan: CoachContextPack['active_plan'];
  last_call_raw: {
    topics_covered: string[];
    commitments: string[];
    raw_commitments: string[];
    date?: string;
  } | null;
  next_call: CoachContextPack['next_call'];
  cachedAt: number;
}

const ORDINARY_CACHE_TTL_MS = 45_000;
const cacheInvalidationListeners = new Set<(userId: string) => void>();

export function onCoachContextCacheInvalidated(cb: (userId: string) => void): () => void {
  cacheInvalidationListeners.add(cb);
  return () => cacheInvalidationListeners.delete(cb);
}

export class CoachContextService {
  // Strictly isolated per userId; holds ONLY ordinary slow-changing context.
  // Safety-critical health constraints (allergies, intolerances, injuries, medical_conditions,
  // exercise_clearance_required, and active user_issues) are ALWAYS loaded fresh on every turn.
  private static ordinaryCache: Map<string, CachedOrdinaryContext> = new Map();
  private static listenerRegistered = (() => {
    onOnboardingProfileMutated((uid) => {
      CoachContextService.invalidateUserCache(uid);
    });
    return true;
  })();

  public static invalidateUserCache(userId: string): void {
    if (userId) {
      this.ordinaryCache.delete(userId);
      for (const cb of cacheInvalidationListeners) {
        try { cb(userId); } catch {}
      }
    }
  }

  public static clearAllCachesForTests(): void {
    this.ordinaryCache.clear();
  }

  /**
   * Builds the compact context pack for the voice coach (under ~1,000 tokens).
   */
  public static async buildContextPack(userId: string, now: Date = new Date()): Promise<CoachContextPack> {
    const pool = SupabaseDb.getPool();
    const isSyntheticAlex =
      process.env.NODE_ENV !== 'production' &&
      (process.env.SYNTHETIC_DATA_MODE === 'true' || config.privacy.syntheticDataMode) &&
      userId === SYNTHETIC_USER_ALEX_ID;

    if (isSyntheticAlex) {
      return this.buildSyntheticAlexPack();
    }

    const cachedOrdinary = pool ? this.ordinaryCache.get(userId) : undefined;
    const isCacheFresh = Boolean(cachedOrdinary && Date.now() - cachedOrdinary.cachedAt < ORDINARY_CACHE_TTL_MS);

    if (pool && isCacheFresh && cachedOrdinary) {
      // Cache hit for ordinary context: STILL fetch safety-critical health profile, open issues,
      // sleep logs, and today's live metrics fresh in 1 parallel RTT.
      const [freshTodaySnapshots, freshIssuesRes, freshHealthProfile, freshSleepRes] = await Promise.all([
        HealthSnapshotService.getRecentSnapshots(userId, 1).catch(() => [] as DailySnapshotRecord[]),
        pool
          .query(
            `SELECT id, title, category, severity, last_mentioned_at
             FROM user_issues
             WHERE user_id = $1 AND status IN ('open', 'improving')
             ORDER BY follow_up_due_at ASC NULLS LAST, last_mentioned_at DESC
             LIMIT 3;`,
            [userId]
          )
          .catch(() => ({ rows: [] as any[] })),
        OnboardingSessionService.getHealthProfile(userId).catch(() => null),
        pool
          .query(
            `SELECT COALESCE(local_date::text, (wake_time AT TIME ZONE COALESCE($2, 'Asia/Kolkata'))::date::text) AS local_date,
                    duration_hours, bed_time, wake_time, quality_rating
             FROM sleep_logs
             WHERE user_id = $1
             ORDER BY wake_time DESC NULLS LAST, local_date DESC
             LIMIT 14;`,
            [userId, cachedOrdinary.profile.tz || 'Asia/Kolkata']
          )
          .catch(() => ({ rows: [] as any[] })),
      ]);

      const cachedSleepParsed = this.summarizeSleepRows(
        freshSleepRes.rows || [],
        cachedOrdinary.profile.tz || 'Asia/Kolkata'
      );

      const todayRow = freshTodaySnapshots[0] || cachedOrdinary.today_baseline || {
        steps: 0,
        step_goal: cachedOrdinary.profile.step_goal || 10000,
        calories_in: 0,
        calorie_target: 2000,
        protein_g: 0,
        water_ml: 0,
      };

      const openIssues: CoachContextPack['open_issues'] = freshIssuesRes.rows.map((r: any, idx: number) => ({
        id: r.id,
        title: r.title,
        category: r.category,
        severity: r.severity,
        last_mentioned: r.last_mentioned_at ? new Date(r.last_mentioned_at).toLocaleDateString() : 'recently',
        follow_up_question: FollowUpGenerator.generateQuestion(
          r,
          cachedOrdinary.profile.language || 'hinglish',
          idx
        ),
      }));

      const liveIssueTitles = openIssues.map((i) => i.title.toLowerCase());
      const lastCall: CoachContextPack['last_call'] = cachedOrdinary.last_call_raw
        ? (() => {
            const validCommitments = cachedOrdinary.last_call_raw.raw_commitments.filter((note) => {
              const noteLower = note.toLowerCase();
              const mentionsPurged =
                !liveIssueTitles.some((t) => noteLower.includes(t)) &&
                (noteLower.includes('pain') || noteLower.includes('knee') || noteLower.includes('dard') || noteLower.includes('shoulder'));
              return !mentionsPurged;
            });
            return cachedOrdinary.last_call_raw.topics_covered.length > 0 || validCommitments.length > 0
              ? {
                  topics_covered: [...cachedOrdinary.last_call_raw.topics_covered],
                  commitments: validCommitments.slice(0, 2),
                  date: cachedOrdinary.last_call_raw.date,
                }
              : null;
          })()
        : null;

      return {
        profile: { ...cachedOrdinary.profile },
        metrics: {
          today: {
            steps: todayRow.steps,
            step_goal: todayRow.step_goal,
            calories_in: Math.round(todayRow.calories_in),
            calorie_target: Math.round(todayRow.calorie_target),
            protein_g: Math.round(todayRow.protein_g),
            water_ml: todayRow.water_ml,
            workouts_done: (todayRow as any).workouts_done || 0,
            active_minutes: (todayRow as any).active_minutes || 0,
            mood: (todayRow as any).mood || null,
            weight_kg: (todayRow as any).weight_kg || null,
            sleep_hours: cachedSleepParsed.latestSleepHours,
          },
          yesterday: cachedOrdinary.yesterday ? { ...cachedOrdinary.yesterday } : null,
          seven_day_summary: {
            ...cachedOrdinary.seven_day_summary,
            avg_sleep_hours: cachedSleepParsed.avgSleepHours,
            sleep_nights_logged: cachedSleepParsed.nightsLogged,
          },
          recent_sleep: cachedSleepParsed.recentSleep,
        },
        achievements: cachedOrdinary.achievements
          ? {
              wins: [...cachedOrdinary.achievements.wins],
              gaps: [...cachedOrdinary.achievements.gaps],
            }
          : undefined,
        active_plan: cachedOrdinary.active_plan ? { ...cachedOrdinary.active_plan } : null,
        open_issues: openIssues,
        last_call: lastCall,
        next_call: cachedOrdinary.next_call ? { ...cachedOrdinary.next_call } : null,
        health_profile: freshHealthProfile,
      };
    }

    // Cache miss or no Postgres pool: execute all independent DB reads in ONE Promise.all
    let profileData: CoachContextPack['profile'] = {
      first_name: 'Friend',
      language: 'hinglish' as 'en' | 'hi' | 'hinglish',
      goal: 'General fitness and strength',
      tz: 'Asia/Kolkata',
      preferred_call_time: '10:00',
      gender: null,
      age: null,
      height_cm: null,
      weight_kg: null,
      target_weight_kg: null,
      diet_type: null,
      activity_level: null,
      step_goal: 10000,
      water_goal_ml: 2500,
    };

    const [
      profRes,
      snapshots,
      planRes,
      issuesRes,
      callNotesRes,
      nextCallRes,
      healthProfile,
      sleepLogsRes,
    ] = await Promise.all([
      pool
        ? pool
            .query(
              `SELECT name, preferred_language, timezone, preferred_call_time, goal,
                      height_cm, weight_kg, target_weight_kg, biological_sex, age,
                      diet_type, activity_level, workout_location, workout_equipment, step_goal, water_goal_ml
               FROM profiles WHERE id = $1 LIMIT 1;`,
              [userId]
            )
            .catch((err: any) => {
              console.warn('[CoachContextService] Profile query warning:', err.message);
              return { rows: [] as any[] };
            })
        : Promise.resolve({ rows: [] as any[] }),
      HealthSnapshotService.getRecentSnapshots(userId, 7).catch(() => [] as DailySnapshotRecord[]),
      pool
        ? pool
            .query(
              `SELECT title, plan_json FROM exercise_plans
               WHERE user_id = $1 AND status = 'active'
               LIMIT 1;`,
              [userId]
            )
            .catch((err: any) => {
              console.warn('[CoachContextService] Plan query warning:', err.message);
              return { rows: [] as any[] };
            })
        : Promise.resolve({ rows: [] as any[] }),
      pool
        ? pool
            .query(
              `SELECT id, title, category, severity, last_mentioned_at
               FROM user_issues
               WHERE user_id = $1 AND status IN ('open', 'improving')
               ORDER BY follow_up_due_at ASC NULLS LAST, last_mentioned_at DESC
               LIMIT 3;`,
              [userId]
            )
            .catch((err: any) => {
              console.warn('[CoachContextService] Issues query warning:', err.message);
              return { rows: [] as any[] };
            })
        : Promise.resolve({ rows: [] as any[] }),
      pool
        ? pool
            .query(
              `WITH last_call AS (
                 SELECT id, ended_at FROM calls
                 WHERE user_id = $1 AND status IN ('completed', 'ended')
                 ORDER BY started_at DESC LIMIT 1
               )
               SELECT lc.id AS call_id, lc.ended_at, cn.note, cn.checkpoint_type, cn.data
               FROM last_call lc
               LEFT JOIN call_notes cn ON cn.call_id = lc.id
               ORDER BY cn.created_at ASC;`,
              [userId]
            )
            .catch((err: any) => {
              console.warn('[CoachContextService] Call query warning:', err.message);
              return { rows: [] as any[] };
            })
        : Promise.resolve({ rows: [] as any[] }),
      pool
        ? pool
            .query(
              `SELECT scheduled_for, channel, reason FROM scheduled_calls
               WHERE user_id = $1 AND status = 'pending' AND scheduled_for > NOW()
               ORDER BY scheduled_for ASC LIMIT 1;`,
              [userId]
            )
            .catch((err: any) => {
              console.warn('[CoachContextService] Next call query warning:', err.message);
              return { rows: [] as any[] };
            })
        : Promise.resolve({ rows: [] as any[] }),
      OnboardingSessionService.getHealthProfile(userId).catch(() => null),
      pool
        ? pool
            .query(
              `SELECT COALESCE(local_date::text, (wake_time AT TIME ZONE 'Asia/Kolkata')::date::text) AS local_date,
                      duration_hours, bed_time, wake_time, quality_rating
               FROM sleep_logs
               WHERE user_id = $1
               ORDER BY wake_time DESC NULLS LAST, local_date DESC
               LIMIT 14;`,
              [userId]
            )
            .catch(() => ({ rows: [] as any[] }))
        : Promise.resolve({ rows: [] as any[] }),
    ]);

    if (profRes.rows[0]) {
      const row = profRes.rows[0];
      profileData = {
        first_name: row.name ? row.name.split(' ')[0] : 'Friend',
        language: (row.preferred_language || 'hinglish') as any,
        goal: row.goal || 'General fitness and strength',
        tz: row.timezone || 'Asia/Kolkata',
        preferred_call_time: row.preferred_call_time || '10:00',
        gender: row.biological_sex || null,
        age: row.age ? parseInt(row.age, 10) : null,
        height_cm: row.height_cm ? parseFloat(row.height_cm) : null,
        weight_kg: row.weight_kg ? parseFloat(row.weight_kg) : null,
        target_weight_kg: row.target_weight_kg ? parseFloat(row.target_weight_kg) : null,
        diet_type: row.diet_type || null,
        activity_level: row.activity_level || null,
        workout_location: row.workout_location || null,
        workout_equipment: Array.isArray(row.workout_equipment) ? row.workout_equipment : [],
        step_goal: row.step_goal ? parseInt(row.step_goal, 10) : 10000,
        water_goal_ml: row.water_goal_ml ? parseInt(row.water_goal_ml, 10) : 2500,
      };
    }

    const today = snapshots[0] || {
      steps: 0,
      step_goal: 10000,
      calories_in: 0,
      calorie_target: 2000,
      protein_g: 0,
      water_ml: 0,
    };

    const yesterday = snapshots[1]
      ? {
          steps: snapshots[1].steps,
          step_goal: snapshots[1].step_goal,
          calories_in: Math.round(snapshots[1].calories_in),
          protein_g: Math.round(snapshots[1].protein_g),
        }
      : null;

    let totalSteps = 0;
    let hitCount = 0;
    let totalCals = 0;
    let totalProtein = 0;
    const count = snapshots.length;

    if (count > 0) {
      for (const s of snapshots) {
        totalSteps += s.steps;
        if (s.steps >= (s.step_goal || 10000)) hitCount++;
        totalCals += s.calories_in;
        totalProtein += s.protein_g;
      }
    }

    const sleepSummary = this.summarizeSleepRows(
      sleepLogsRes.rows || [],
      profileData.tz || 'Asia/Kolkata'
    );

    const metrics = {
      today: {
        steps: today.steps,
        step_goal: today.step_goal,
        calories_in: Math.round(today.calories_in),
        calorie_target: Math.round(today.calorie_target),
        protein_g: Math.round(today.protein_g),
        water_ml: today.water_ml,
        workouts_done: (today as any).workouts_done || 0,
        active_minutes: (today as any).active_minutes || 0,
        mood: (today as any).mood || null,
        weight_kg: (today as any).weight_kg || null,
        sleep_hours: sleepSummary.latestSleepHours,
      },
      yesterday,
      seven_day_summary: {
        avg_steps: count > 0 ? Math.round(totalSteps / count) : 0,
        steps_goal_hit_count: hitCount,
        avg_calories: count > 0 ? Math.round(totalCals / count) : 0,
        avg_protein_g: count > 0 ? Math.round(totalProtein / count) : 0,
        adherence_rate_pct: count > 0 ? Math.min(100, Math.round((hitCount / count) * 100)) : 0,
        avg_sleep_hours: sleepSummary.avgSleepHours,
        sleep_nights_logged: sleepSummary.nightsLogged,
      },
      recent_sleep: sleepSummary.recentSleep,
    };

    const achievements = AchievementsEngine.evaluate({
      snapshots,
      stepGoal: profileData.step_goal,
      waterGoalMl: profileData.water_goal_ml,
      primaryGoal: profileData.goal,
      currentWeightKg: profileData.weight_kg,
      targetWeightKg: profileData.target_weight_kg,
    });

    let activePlan: CoachContextPack['active_plan'] = null;
    if (planRes.rows[0]) {
      const row = planRes.rows[0];
      activePlan = {
        title: row.title || 'Personalized Fitness Plan',
        today_workout: row.plan_json?.today_workout || 'Active recovery & gentle mobility',
        seven_day_completion_count: row.plan_json?.seven_day_completion_count || 0,
      };
    }

    const openIssues: CoachContextPack['open_issues'] = (issuesRes.rows || []).map((r: any, idx: number) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      severity: r.severity,
      last_mentioned: r.last_mentioned_at ? new Date(r.last_mentioned_at).toLocaleDateString() : 'recently',
      follow_up_question: FollowUpGenerator.generateQuestion(
        r,
        profileData.language || 'hinglish',
        idx
      ),
    }));

    let lastCall: CoachContextPack['last_call'] = null;
    let lastCallRaw: CachedOrdinaryContext['last_call_raw'] = null;
    if (callNotesRes.rows.length > 0) {
      const topics = new Set<string>();
      const liveIssueTitles = openIssues.map((i) => i.title.toLowerCase());
      const rawCommitments: string[] = [];
      const validCommitments: string[] = [];
      const endedAtRaw = callNotesRes.rows[0].ended_at;

      for (const row of callNotesRes.rows) {
        if (row.checkpoint_type === 'topic_discussed' && row.data?.topic) {
          topics.add(String(row.data.topic));
        }
        if (row.checkpoint_type === 'commitment_made' && row.note) {
          rawCommitments.push(row.note);
          const noteLower = row.note.toLowerCase();
          const mentionsPurged =
            !liveIssueTitles.some((t) => noteLower.includes(t)) &&
            (noteLower.includes('pain') || noteLower.includes('knee') || noteLower.includes('dard') || noteLower.includes('shoulder'));
          if (!mentionsPurged) {
            validCommitments.push(row.note);
          }
        }
      }

      const dateStr = endedAtRaw ? new Date(endedAtRaw).toLocaleDateString() : undefined;
      if (topics.size > 0 || rawCommitments.length > 0) {
        lastCallRaw = {
          topics_covered: Array.from(topics),
          commitments: validCommitments.slice(0, 2),
          raw_commitments: rawCommitments,
          date: dateStr,
        };
      }
      if (topics.size > 0 || validCommitments.length > 0) {
        lastCall = {
          topics_covered: Array.from(topics),
          commitments: validCommitments.slice(0, 2),
          date: dateStr,
        };
      }
    }

    let nextCall: CoachContextPack['next_call'] = null;
    if (nextCallRes.rows[0]) {
      const r = nextCallRes.rows[0];
      nextCall = {
        scheduled_for: new Date(r.scheduled_for).toLocaleString([], {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
        channel: r.channel || 'app',
        reason: r.reason || undefined,
      };
    }

    if (pool) {
      this.ordinaryCache.set(userId, {
        profile: { ...profileData },
        yesterday: yesterday ? { ...yesterday } : null,
        seven_day_summary: { ...metrics.seven_day_summary },
        today_baseline: today,
        achievements: achievements
          ? { wins: [...achievements.wins], gaps: [...achievements.gaps] }
          : undefined,
        active_plan: activePlan ? { ...activePlan } : null,
        last_call_raw: lastCallRaw,
        next_call: nextCall ? { ...nextCall } : null,
        cachedAt: Date.now(),
      });
    }

    return {
      profile: profileData,
      metrics,
      achievements,
      active_plan: activePlan,
      open_issues: openIssues,
      last_call: lastCall,
      next_call: nextCall,
      health_profile: healthProfile,
    };
  }

  private static buildSyntheticAlexPack(): CoachContextPack {
    const profileData: CoachContextPack['profile'] = {
      first_name: 'Alex',
      language: 'hinglish',
      goal: 'Weight management and consistent daily energy',
      tz: 'Asia/Kolkata',
      preferred_call_time: '10:00',
      gender: null,
      age: null,
      height_cm: null,
      weight_kg: null,
      target_weight_kg: null,
      diet_type: null,
      activity_level: null,
      step_goal: 10000,
      water_goal_ml: 2500,
    };
    const today = {
      local_date: new Date().toISOString().slice(0, 10),
      steps: 8240,
      step_goal: 10000,
      calories_in: 1950,
      calorie_target: 2100,
      protein_g: 112,
      water_ml: 2600,
    };
    const yesterday = {
      steps: 9500,
      step_goal: 10000,
      calories_in: 2050,
      protein_g: 120,
    };
    return {
      profile: profileData,
      metrics: {
        today: { ...today, workouts_done: 0, active_minutes: 0, mood: null, weight_kg: null },
        yesterday,
        seven_day_summary: {
          avg_steps: 8240,
          steps_goal_hit_count: 0,
          avg_calories: 1950,
          avg_protein_g: 112,
          adherence_rate_pct: 0,
        },
      },
      achievements: AchievementsEngine.evaluate({
        snapshots: [today],
        stepGoal: profileData.step_goal,
        waterGoalMl: profileData.water_goal_ml,
        primaryGoal: profileData.goal,
        currentWeightKg: profileData.weight_kg,
        targetWeightKg: profileData.target_weight_kg,
      }),
      active_plan: {
        title: '4-Week Metabolic Reboot',
        today_workout: 'Lower body mobility and 25-min brisk interval walking',
        seven_day_completion_count: 5,
      },
      open_issues: [
        {
          id: 'issue_knee_01',
          title: 'Right knee soreness after plyometrics',
          category: 'pain',
          severity: 'mild-to-moderate',
          last_mentioned: '2 days ago',
          follow_up_question: 'Aapke right knee ka pain ab kaisa hai?',
        },
      ],
      last_call: {
        topics_covered: ['hydration', 'daily_movement'],
        commitments: ['Drink minimum 2.5L water daily'],
        date: '2 days ago',
      },
      next_call: {
        scheduled_for: 'Tomorrow 10:00 AM',
        channel: 'app',
        reason: 'Mid-week recovery check-in',
      },
      health_profile: null,
    };
  }

  /**
   * Compact text rendering for LLM instructions.
   * Target: ~300 to 500 words (~400 to 700 tokens), guaranteed under 1,000 token budget.
   */
  public static renderInstructionBlock(pack: CoachContextPack): string {
    const lines: string[] = [];
    lines.push('[USER CONTEXT PACK]');
    lines.push(
      `User Profile: Language: ${pack.profile.language} | Timezone: ${pack.profile.tz} | Goal: ${pack.profile.goal} | Gender: ${pack.profile.gender || 'unknown'} | Age: ${pack.profile.age || 'unknown'} | Height: ${pack.profile.height_cm ? `${pack.profile.height_cm}cm` : 'unknown'} | Weight: ${pack.profile.weight_kg ? `${pack.profile.weight_kg}kg` : 'unknown'} | Diet: ${pack.profile.diet_type || 'unknown'}`
    );

    lines.push('Daily Health & Activity:');
    lines.push(
      `- Today: ${pack.metrics.today.steps.toLocaleString()} / ${pack.metrics.today.step_goal.toLocaleString()} steps | ${pack.metrics.today.calories_in} kcal (target ${pack.metrics.today.calorie_target}) | ${pack.metrics.today.protein_g}g protein | ${pack.metrics.today.water_ml} ml water | Workouts: ${pack.metrics.today.workouts_done || 0} | Mood: ${pack.metrics.today.mood || 'none'}.`
    );
    if (pack.metrics.yesterday) {
      lines.push(
        `- Yesterday: ${pack.metrics.yesterday.steps.toLocaleString()} steps | ${pack.metrics.yesterday.calories_in} kcal | ${pack.metrics.yesterday.protein_g}g protein.`
      );
    }
    if (pack.metrics.seven_day_summary && (pack.metrics.seven_day_summary.avg_steps > 0 || (pack.metrics.seven_day_summary.sleep_nights_logged || 0) > 0)) {
      const sleepPart =
        pack.metrics.seven_day_summary.avg_sleep_hours !== null &&
        pack.metrics.seven_day_summary.avg_sleep_hours !== undefined
          ? ` | Avg sleep ${pack.metrics.seven_day_summary.avg_sleep_hours}h across ${pack.metrics.seven_day_summary.sleep_nights_logged || 0} nights`
          : '';
      lines.push(
        `- 7-Day Trend: Avg ${pack.metrics.seven_day_summary.avg_steps.toLocaleString()} steps/day (${pack.metrics.seven_day_summary.steps_goal_hit_count}/7 hit goal) | Nutrition adherence ${pack.metrics.seven_day_summary.adherence_rate_pct}%${sleepPart}.`
      );
    }
    if (pack.metrics.recent_sleep && pack.metrics.recent_sleep.length > 0) {
      const nightStrs = pack.metrics.recent_sleep
        .slice(0, 7)
        .map((s) => `${s.date}: ${s.duration_hours}h${s.bed_time ? ` (bed ${s.bed_time})` : ''}`);
      lines.push(`- Recent Sleep Nights: ${nightStrs.join('; ')}`);
    }

    if (pack.achievements?.wins && pack.achievements.wins.length > 0) {
      lines.push(`Recent Achievements / Wins: ${pack.achievements.wins.join('; ')}`);
    }
    if (pack.achievements?.gaps && pack.achievements.gaps.length > 0) {
      lines.push(`Focus Gap: ${pack.achievements.gaps.join('; ')}`);
    }

    if (pack.active_plan) {
      lines.push(
        `Active Plan: "${pack.active_plan.title}" | Today: ${pack.active_plan.today_workout} | Completed: ${pack.active_plan.seven_day_completion_count} sessions this week.`
      );
    } else {
      lines.push('Active Plan: none. Offer to build one when relevant.');
    }

    if (pack.open_issues && pack.open_issues.length > 0) {
      lines.push('Open Issues (Priority Order):');
      pack.open_issues.forEach((issue, idx) => {
        const followUp = issue.follow_up_question ? ` -> Follow-up opener: "${issue.follow_up_question}"` : '';
        lines.push(`${idx + 1}. [id:${issue.id.slice(0, 8)}] [${issue.category.toUpperCase()}] ${issue.title} (${issue.severity || 'mild'}, reported ${issue.last_mentioned})${followUp}`);
      });
    }

    if (pack.last_call) {
      lines.push('Last Call:');
      if (pack.last_call.topics_covered && pack.last_call.topics_covered.length > 0) {
        lines.push(`- Topics Discussed: ${pack.last_call.topics_covered.join(', ')}`);
      }
      if (pack.last_call.commitments && pack.last_call.commitments.length > 0) {
        lines.push(`- User Commitments: ${pack.last_call.commitments.join('; ')}`);
      }
    }

    if (pack.next_call) {
      lines.push(`Next Scheduled Call: ${pack.next_call.scheduled_for} via ${pack.next_call.channel.toUpperCase()}${pack.next_call.reason ? ` (${pack.next_call.reason})` : ''}`);
    }

    if (pack.health_profile) {
      const hp = pack.health_profile;
      const clearancePending = isExerciseClearancePending(hp);
      lines.push('Committed Health Profile Constraints (NORMAL CALL MODE):');
      lines.push(`- Detailed Goal: ${hp.goal_detail} | Target Timeline: ${JSON.stringify(hp.target_timeline)}`);
      if (hp.allergies?.length) lines.push(`- Allergies (NEVER suggest): ${hp.allergies.join(', ')}`);
      if (hp.intolerances?.length) lines.push(`- Intolerances (NEVER trigger): ${hp.intolerances.join(', ')}`);
      if (hp.medical_conditions?.length) {
        lines.push(`- Medical Conditions: ${hp.medical_conditions.join(', ')}`);
      }
      if (clearancePending) {
        lines.push('- SAFETY GATE ACTIVE: exercise_clearance_required=true and unconfirmed. WITHHOLD ALL WORKOUTS and remind user to confirm doctor clearance in Plan screen. Meal plans are still safe.');
      }
      // TODO: Build dedicated profile update confirmation flow if user mentions a new allergy, injury, or condition during a normal call. Never silently overwrite health_profiles here.
      lines.push('- Normal Call Rule: Never restart onboarding or run a checkup questionnaire. If user mentions a new allergy/injury/condition, respect it for the rest of this call without silently changing the saved profile.');
    }

    return lines.join('\n');
  }

  /**
   * Approximate token count for budgeting (1 token ~ 4 characters).
   */
  public static estimateTokens(text: string): number {
    return Math.ceil(text.length / 3.8);
  }

  private static summarizeSleepRows(
    rows: any[],
    tz: string = 'Asia/Kolkata'
  ): {
    latestSleepHours: number | null;
    avgSleepHours: number | null;
    nightsLogged: number;
    recentSleep: Array<{
      date: string;
      duration_hours: number;
      bed_time?: string | null;
      wake_time?: string | null;
      quality_rating?: number | null;
    }>;
  } {
    const byDate = new Map<
      string,
      {
        date: string;
        duration_hours: number;
        bed_time?: string | null;
        wake_time?: string | null;
        quality_rating?: number | null;
      }
    >();

    const formatClock = (raw: any): string | null => {
      if (!raw) return null;
      const d = new Date(raw);
      if (isNaN(d.getTime())) return null;
      try {
        return new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        }).format(d);
      } catch {
        return null;
      }
    };

    for (const r of rows) {
      const dateStr = String(r.local_date || '').slice(0, 10);
      const hrs = Number(r.duration_hours || 0);
      if (!dateStr || !Number.isFinite(hrs) || hrs <= 0) continue;
      const prev = byDate.get(dateStr);
      if (!prev || hrs > prev.duration_hours) {
        byDate.set(dateStr, {
          date: dateStr,
          duration_hours: Math.round(hrs * 10) / 10,
          bed_time: formatClock(r.bed_time),
          wake_time: formatClock(r.wake_time),
          quality_rating: r.quality_rating !== undefined && r.quality_rating !== null ? Number(r.quality_rating) : null,
        });
      }
    }

    const recentSleep = Array.from(byDate.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 7);

    if (recentSleep.length === 0) {
      return { latestSleepHours: null, avgSleepHours: null, nightsLogged: 0, recentSleep: [] };
    }

    const avgSleepHours =
      Math.round((recentSleep.reduce((s, x) => s + x.duration_hours, 0) / recentSleep.length) * 10) / 10;

    return {
      latestSleepHours: recentSleep[0].duration_hours,
      avgSleepHours,
      nightsLogged: recentSleep.length,
      recentSleep,
    };
  }
}

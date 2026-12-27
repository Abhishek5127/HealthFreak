import 'dotenv/config';
import assert from 'node:assert/strict';
import express from 'express';
import crypto from 'node:crypto';
import { voiceRouter } from '../src/routes/voiceRoutes.js';
import { coachRouter } from '../src/routes/coachRoutes.js';
import { routineRouter } from '../src/routes/routineRoutes.js';
import { SupabaseDb } from '../src/db/supabaseClient.js';
import { CoachContextService } from '../src/services/coachContextService.js';
import { CoachActionService } from '../src/services/coachActionService.js';
import { RoutinePlanStoreService, PastPlanImmutableError } from '../src/services/routinePlanStoreService.js';
import { ConversationalLoggingService } from '../src/services/conversationalLoggingService.js';
import { BulkSyncService } from '../src/services/bulkSyncService.js';
import { PromptFragmentsBuilder } from '../src/coach/promptFragments.js';
import { PostCallPlanService } from '../src/coach/postCallPlanService.js';
import { MealRecommendationService } from '../src/nutrition/mealRecommendationService.js';
import { ChatPersistenceService } from '../src/services/chatPersistenceService.js';
import { db } from '../src/db/index.js';
import { getCoachHmacSecret } from '../src/config/secrets.js';

interface SseParsedResult {
  fullText: string;
  actionLink?: any;
  workoutActivity?: any;
  mealChart?: any;
  mealRecommendation?: any;
  mealClarification?: any;
  loggedMeal?: any;
  loggedSleep?: any;
  waterPrompt?: any;
  profileUpdatePrompt?: any;
  loggedWater?: any;
  removedMeal?: any;
  routineSyncNeeded?: boolean;
  routinePatch?: any;
}

async function callChatStream(
  baseUrl: string,
  body: Record<string, unknown>
): Promise<SseParsedResult> {
  const res = await fetch(`${baseUrl}/api/voice/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200, `Expected 200 from /chat/stream, got ${res.status}`);
  const raw = await res.text();
  const blocks = raw.split('\n\n').filter((b) => b.trim().length > 0);
  let textCompletePayload: any = null;
  let deltaText = '';
  for (const blk of blocks) {
    const lines = blk.split('\n');
    let evtName = '';
    let dataLine = '';
    for (const l of lines) {
      if (l.startsWith('event:')) evtName = l.slice(6).trim();
      if (l.startsWith('data:')) dataLine += l.slice(5).trim();
    }
    if (!dataLine) continue;
    try {
      const parsed = JSON.parse(dataLine);
      if (evtName === 'text_delta' && typeof parsed.delta === 'string') {
        deltaText += parsed.delta;
      }
      if (evtName === 'text_complete') {
        textCompletePayload = parsed;
      }
    } catch {}
  }
  assert.ok(textCompletePayload, `Expected text_complete SSE event. Raw preview: ${raw.slice(0, 300)}`);
  return {
    fullText: String(textCompletePayload.fullText || deltaText || '').trim(),
    actionLink: textCompletePayload.actionLink,
    workoutActivity: textCompletePayload.workoutActivity,
    mealChart: textCompletePayload.mealChart,
    mealRecommendation: textCompletePayload.mealRecommendation,
    mealClarification: textCompletePayload.mealClarification,
    loggedMeal: textCompletePayload.loggedMeal,
    loggedSleep: textCompletePayload.loggedSleep,
    waterPrompt: textCompletePayload.waterPrompt,
    profileUpdatePrompt: textCompletePayload.profileUpdatePrompt,
    loggedWater: textCompletePayload.loggedWater,
    removedMeal: textCompletePayload.removedMeal,
    routineSyncNeeded: textCompletePayload.routineSyncNeeded,
    routinePatch: textCompletePayload.routinePatch,
  };
}

function signCoachHeaders(method: string, reqPath: string, callId: string, bodyObj: any): Record<string, string> {
  const bodyStr = JSON.stringify(bodyObj);
  const ts = String(Math.floor(Date.now() / 1000));
  const bodySha256 = crypto.createHash('sha256').update(Buffer.from(bodyStr, 'utf8')).digest('hex');
  const canonical = `${ts}\n${method.toUpperCase()}\n${reqPath}\n${bodySha256}\n${callId}`;
  const sig = crypto.createHmac('sha256', getCoachHmacSecret()).update(canonical).digest('hex');
  return {
    'Content-Type': 'application/json',
    'x-coach-call-id': callId,
    'x-coach-timestamp': ts,
    'x-coach-signature': sig,
  };
}

async function main() {
  const testUserId = `usr_e2e_test_${Date.now()}`;
  const testUserFallbackId = `usr_e2e_fallback_${Date.now()}`;
  const testCallId = `call_e2e_${Date.now()}`;
  const tz = 'Asia/Kolkata';
  const todayIso = BulkSyncService.getTodayInTimezone(tz);
  const tomorrowIso = RoutinePlanStoreService.addDaysToIso(todayIso, 1);
  const yesterdayIso = RoutinePlanStoreService.addDaysToIso(todayIso, -1);

  const pool = SupabaseDb.getPool();
  const app = express();
  app.use(express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  }));
  app.use('/api/voice', voiceRouter);
  app.use('/api/coach', coachRouter);
  app.use('/api/routine', routineRouter);

  const server = app.listen(0);
  const addr: any = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    if (pool) {
      await SupabaseDb.ensureRoutineSyncTables();
      await SupabaseDb.ensureMasterPlanColumns();
      await pool.query(
        `INSERT INTO public.profiles (
           id, name, preferred_language, timezone, goal, biological_sex, age,
           height_cm, weight_kg, target_weight_kg, diet_type, skin_type, step_goal, water_goal_ml, onboarding_completed, created_at, updated_at
         ) VALUES ($1, 'Aarav', 'en', $2, 'weight_loss', 'male', 25, 175, 74.2, 69, 'vegetarian', 'combination', 8000, 2500, TRUE, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET diet_type = 'vegetarian', skin_type = 'combination', updated_at = NOW();`,
        [testUserId, tz]
      );
      await pool.query(
        `INSERT INTO public.profiles (
           id, name, preferred_language, timezone, goal, biological_sex, age,
           height_cm, weight_kg, diet_type, step_goal, water_goal_ml, onboarding_completed, created_at, updated_at
         ) VALUES ($1, 'Aarav', 'en', $2, 'weight_loss', 'male', 25, 175, 74.2, 'vegetarian', 8000, 2500, TRUE, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`,
        [testUserFallbackId, tz]
      );

      // Seed 4 nights of real sleep matching screenshot (~4h 19m avg, last night ~5.1h 3:39 AM - 8:46 AM)
      const nights = [
        { offset: -3, hours: 5.5 },
        { offset: -2, hours: 2.3 },
        { offset: -1, hours: 4.3 },
        { offset: 0, hours: 5.12 },
      ];
      for (const n of nights) {
        const dIso = RoutinePlanStoreService.addDaysToIso(todayIso, n.offset);
        const wakeDate = new Date(`${dIso}T08:46:00+05:30`);
        const bedDate = new Date(wakeDate.getTime() - n.hours * 3600_000);
        await pool.query(
          `INSERT INTO public.sleep_logs (id, user_id, local_date, bed_time, wake_time, duration_hours, quality_rating)
           VALUES ($1, $2, $3, $4, $5, $6, 3)
           ON CONFLICT (id) DO UPDATE SET duration_hours = EXCLUDED.duration_hours;`,
          [`sl_e2e_${testUserId}_${dIso}`, testUserId, dIso, bedDate, wakeDate, n.hours]
        );
      }

      // Seed weight progression over last 7 days (73.0 -> 74.2 kg => +1.2 kg gain)
      const dMinus5 = RoutinePlanStoreService.addDaysToIso(todayIso, -5);
      await RoutinePlanStoreService.logWeightForDate(testUserId, dMinus5, 73.0, 'e2e');
      await RoutinePlanStoreService.logWeightForDate(testUserId, todayIso, 74.2, 'e2e');
    }

    db.createCallSession({
      id: testCallId,
      roomName: `room_e2e_${Date.now()}`,
      userId: testUserId,
      type: 'in_app',
      status: 'connected',
      provider: 'sarvam',
      transcript: [
        { speaker: 'user', text: 'Change my workout plan for tomorrow to focus on abs', timestamp: new Date().toISOString() },
        { speaker: 'coach', text: 'Done, I updated your workout routine for tomorrow to abs.', timestamp: new Date().toISOString() },
        { speaker: 'user', text: 'I walked 3 km today without my phone', timestamp: new Date().toISOString() },
      ] as any,
      attemptNumber: 0,
    });
    if (pool) {
      await pool.query(
        `INSERT INTO public.calls (id, user_id, channel, purpose, status, started_at)
         VALUES ($1, $2, 'app', 'checkin', 'connected', NOW()) ON CONFLICT (id) DO NOTHING;`,
        [testCallId, testUserId]
      );
    }

    console.log('--- 0a. Sleep ContextPack + Screenshot 2 exact phrasing via /chat/stream & /chat ---');
    CoachContextService.clearAllCachesForTests();
    const pack = await CoachContextService.buildContextPack(testUserId);
    assert.ok(pack.metrics.recent_sleep && pack.metrics.recent_sleep.length >= 4, 'CoachContextPack must load sleep_logs from Postgres');
    assert.ok(pack.metrics.seven_day_summary.avg_sleep_hours && pack.metrics.seven_day_summary.avg_sleep_hours > 0, 'CoachContextPack must compute avg_sleep_hours');
    const sharedPrompt = PromptFragmentsBuilder.buildSharedPrompt(
      PromptFragmentsBuilder.fromCoachContextPack(pack),
      { channel: 'chat', lang: 'en', userMessage: 'what would you like to say about my last few days of sleep' }
    );
    assert.ok(!sharedPrompt.includes('Recent sleep history: none logged'), 'Shared prompt must contain real recent sleep history');

    const sleepChatRes = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'what would you like to say about my last few days of sleep',
      history: [],
    });
    console.log('SLEEP STREAM REPLY:', sleepChatRes.fullText);
    assert.ok(sleepChatRes.fullText.length > 20);
    assert.ok(
      !/nahi\s+dikh\s+raha|not\s+logged|no\s+sleep\s+(?:data|sessions?)\s+(?:logged|recorded)/i.test(sleepChatRes.fullText),
      `Coach must NOT claim sleep is missing! Got: ${sleepChatRes.fullText}`
    );
    assert.ok(
      /\d(?:\.\d)?\s*(?:h|hours?|ghante)\b|\bsleep|neend\b/i.test(sleepChatRes.fullText),
      `Coach reply must analyze real sleep hours: ${sleepChatRes.fullText}`
    );

    console.log('--- 0b. Sleep Fallback via activityContext.recentSleep (even when sleep_logs empty in DB) ---');
    const sleepFallbackRes = await callChatStream(baseUrl, {
      userId: testUserFallbackId,
      userName: 'Aarav',
      message: 'what would you like to say about my last few days of sleep',
      history: [],
      activityContext: {
        recentSleep: [
          {
            date: todayIso,
            durationMinutes: 307,
            bedtimeIso: `${todayIso}T03:39:00+05:30`,
            wakeTimeIso: `${todayIso}T08:46:00+05:30`,
          },
          {
            date: yesterdayIso,
            durationMinutes: 258,
            bedtimeIso: `${yesterdayIso}T04:10:00+05:30`,
            wakeTimeIso: `${yesterdayIso}T08:28:00+05:30`,
          },
        ],
      },
    });
    console.log('SLEEP FALLBACK REPLY:', sleepFallbackRes.fullText);
    assert.ok(
      !/nahi\s+dikh\s+raha|no\s+sleep\s+(?:data|sessions?)\s+(?:logged|recorded)/i.test(sleepFallbackRes.fullText),
      `Fallback recentSleep must work when DB has no rows yet: ${sleepFallbackRes.fullText}`
    );

    console.log('--- 0c. Verify /chat JSON endpoint & LiveKit /api/coach/query-progress ---');
    const chatJsonRes = await fetch(`${baseUrl}/api/voice/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: testUserId,
        userName: 'Aarav',
        message: 'what would you like to say about my last few days of sleep',
        history: [],
      }),
    });
    const chatJson: any = await chatJsonRes.json();
    assert.equal(chatJsonRes.status, 200);
    console.log('SLEEP /chat JSON REPLY:', chatJson.text);
    assert.ok(!/nahi\s+dikh\s+raha|not\s+logged/i.test(String(chatJson.text || '')));

    const qpBody = { period: 'week', focus: 'sleep' };
    const qpRes = await fetch(`${baseUrl}/api/coach/query-progress`, {
      method: 'POST',
      headers: signCoachHeaders('POST', '/api/coach/query-progress', testCallId, qpBody),
      body: JSON.stringify(qpBody),
    });
    const qpJson: any = await qpRes.json();
    assert.equal(qpRes.status, 200);
    assert.ok(qpJson.summary?.sleepSummary?.nightsLogged >= 4, 'query-progress must return sleepSummary nightsLogged');

    // Also verify LiveKit /api/coach/routine-action HMAC tool route works end-to-end
    const raBody = { action_type: 'update_skin_type', skin_type: 'oily' };
    const raRes = await fetch(`${baseUrl}/api/coach/routine-action`, {
      method: 'POST',
      headers: signCoachHeaders('POST', '/api/coach/routine-action', testCallId, raBody),
      body: JSON.stringify(raBody),
    });
    const raJson: any = await raRes.json();
    assert.equal(raRes.status, 200);
    assert.equal(raJson.handled, true);
    assert.equal(raJson.actionLink?.cardKind, 'skincare_1');
    const syncAfterRa = await RoutinePlanStoreService.getRoutineSyncState(testUserId, todayIso);
    assert.equal(syncAfterRa.profile?.skin_type, 'oily');

    console.log('--- 1. Testing #1: Tomorrow abs workout + Check out routine link ---');
    const r1 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'change my workout plan for tommorow to be mainly focus on abs.',
      history: [],
    });
    console.log('REPLY #1:', r1.fullText);
    assert.equal(r1.actionLink?.type, 'check_routine');
    assert.equal(r1.actionLink?.label, 'Check out routine');
    assert.equal(r1.actionLink?.targetDateIso, tomorrowIso);
    assert.equal(r1.actionLink?.cardKind, 'workout');
    const tomorrowPlan = await RoutinePlanStoreService.getDailyRoutinePlan(testUserId, tomorrowIso);
    assert.ok(tomorrowPlan?.workout_override?.exercises?.length > 0);

    console.log('--- 2. Testing #2: Change meal recommandation for today ---');
    const r2 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'change my meal recommandation for today',
      history: [],
    });
    console.log('REPLY #2:', r2.fullText);
    assert.equal(r2.actionLink?.cardKind, 'food');
    assert.equal(r2.actionLink?.targetDateIso, todayIso);
    assert.ok(!r2.mealRecommendation && !r2.mealChart, 'Food update must update Routine card without dumping a chat plan card');
    assert.ok((r2.routinePatch?.dailyPlans?.[todayIso]?.recommended_meals || []).length >= 1);

    console.log('--- 3. Testing #3: Change ONLY breakfast recommandation ---');
    await RoutinePlanStoreService.saveDailyMealOverride({
      userId: testUserId,
      localDate: todayIso,
      todayIso,
      mode: 'all_day',
      meals: [
        { meal_type: 'breakfast', name: 'Poha Bowl' },
        { meal_type: 'lunch', name: 'Rajma Bowl' },
        { meal_type: 'dinner', name: 'Paneer Tikka' },
      ],
    });
    const r3 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'change my breakfast recommandation',
      history: [],
    });
    console.log('REPLY #3:', r3.fullText);
    assert.ok(!/Workouts?\s+section/i.test(r3.fullText), `Breakfast update must not send user to Workouts section: ${r3.fullText}`);
    const todayAfterBreakfast = await RoutinePlanStoreService.getDailyRoutinePlan(testUserId, todayIso);
    assert.notEqual(todayAfterBreakfast?.meal_slots?.breakfast?.name, 'Poha Bowl');
    assert.equal(todayAfterBreakfast?.meal_slots?.lunch?.name, 'Rajma Bowl');
    assert.equal(todayAfterBreakfast?.meal_slots?.dinner?.name, 'Paneer Tikka');

    console.log('--- 4. Testing #4: Complete new weekly plan ---');
    const r4 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'generate me a complete new plan for entire week',
      history: [],
    });
    console.log('REPLY #4:', r4.fullText);
    assert.equal(r4.routineSyncNeeded, true);
    const day3Iso = RoutinePlanStoreService.addDaysToIso(todayIso, 3);
    const day3Plan = await RoutinePlanStoreService.getDailyRoutinePlan(testUserId, day3Iso);
    assert.ok(day3Plan?.workout_override?.exercises?.length > 0);

    console.log('--- 5. Testing #5: Non vegiterian diet + profile update prompt + Yes ---');
    const r5 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'give me a non vegiterian diet plan',
      history: [],
    });
    console.log('REPLY #5:', r5.fullText);
    assert.ok(r5.profileUpdatePrompt);
    assert.equal(r5.profileUpdatePrompt?.proposedValue, 'non_vegetarian');
    const r5Yes = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'yes please update my profile',
      history: [{ role: 'assistant', content: r5.fullText }],
    });
    console.log('REPLY #5 yes:', r5Yes.fullText);
    assert.equal(r5Yes.routineSyncNeeded, true);
    const syncAfterDiet = await RoutinePlanStoreService.getRoutineSyncState(testUserId, todayIso);
    assert.equal(syncAfterDiet.profile?.diet_type, 'non_vegetarian');

    console.log('--- 6 & 7. Testing #6 Today abs workout + #7 increase streangth ---');
    const r6 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'change my workout plan for today to be mainly focus on abs',
      history: [],
    });
    console.log('REPLY #6:', r6.fullText);
    assert.equal(r6.actionLink?.targetDateIso, todayIso);
    const beforeBoost = await RoutinePlanStoreService.getDailyRoutinePlan(testUserId, todayIso);
    const prevSets = Number(beforeBoost?.workout_override?.exercises?.[0]?.sets || 3);
    const r7 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: "increase the streangth of today's workout",
      history: [],
    });
    console.log('REPLY #7:', r7.fullText);
    assert.equal(r7.routineSyncNeeded, true);
    const afterBoost = await RoutinePlanStoreService.getDailyRoutinePlan(testUserId, todayIso);
    const nextSets = Number(afterBoost?.workout_override?.exercises?.[0]?.sets || 0);
    assert.ok(nextSets > prevSets || nextSets >= 4);

    console.log('--- 8. Testing #8 Auto-log food + Unlog ("didn\'t meant") + Non-auto-add ---');
    const r8Ate = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'I ate 2 bananas today but forget to log it',
      history: [],
    });
    console.log('REPLY #8 ate:', r8Ate.fullText);
    assert.ok(r8Ate.loggedMeal);
    assert.equal(r8Ate.loggedMeal?.imageUri, undefined);

    const r8Unlog = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: "sorry i didn't meant to log it",
      history: [],
    });
    console.log('REPLY #8 unlog:', r8Unlog.fullText);
    assert.ok(r8Unlog.removedMeal?.id);

    const voiceRecGuard = await ConversationalLoggingService.logMealFromVoiceTool({
      userId: testUserId,
      foodText: 'suggest me a high protein lunch diet plan I have not eaten anything yet',
    });
    assert.ok(voiceRecGuard.rejectedReason);

    console.log('--- 9. Testing #9 Past-date plan immutability vs past data logging allowed ---');
    const r9PastWk = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'change my workout plan for yesterday to abs',
      history: [],
    });
    console.log('REPLY #9 past blocked:', r9PastWk.fullText);
    assert.match(r9PastWk.fullText, /past|yesterday|kal|beeta|beete|purani|cannot|unable|nahi\s+badal|nahi\s+kar|alter|change|pichle/i);
    await assert.rejects(
      () =>
        RoutinePlanStoreService.saveDailyMealOverride({
          userId: testUserId,
          localDate: yesterdayIso,
          todayIso,
          mode: 'all_day',
          meals: [{ name: 'Bad Past Override' }],
        }),
      (err: any) => err instanceof PastPlanImmutableError
    );
    const pastWeightRes = await RoutinePlanStoreService.logWeightForDate(testUserId, yesterdayIso, 73.5, 'e2e');
    assert.equal(pastWeightRes.weightKg, 73.5);

    console.log('--- 11. Testing #11 Ambiguous 2 bottles water prompt ---');
    const r11 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'I drank 2 bottle of water today',
      history: [],
    });
    console.log('REPLY #11:', r11.fullText);
    assert.ok(r11.waterPrompt && r11.waterPrompt.options?.length === 3);

    console.log('--- 12. Testing #12 Monthly summary + sleep logged ONLY when asked ---');
    const r12Month = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'give me a monthly summary of my progress',
      history: [],
    });
    console.log('REPLY #12 monthly:', r12Month.fullText);
    assert.ok(r12Month.fullText.length > 20);
    assert.ok(!/sirf\s+(?:last\s+)?7\s*days|only\s+have\s+7\s+days|monthly\s+summary\s+abhi\s+nahi/i.test(r12Month.fullText), `Monthly summary must not say it lacks 30-day access: ${r12Month.fullText}`);
    const r12SleepLog = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'log my sleep 11 PM to 7 AM',
      history: [],
    });
    console.log('REPLY #12 sleep log:', r12SleepLog.fullText);
    assert.ok(r12SleepLog.loggedSleep && r12SleepLog.loggedSleep.durationMinutes === 480);

    console.log('--- 14. Testing #14 Distance 2 km without phone (both "walked" and "rant") ---');
    const r14 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'i walked 2 km without my phone',
      history: [],
    });
    console.log('REPLY #14:', r14.fullText);
    assert.equal(r14.actionLink?.cardKind, 'activity');
    const r14Typo = await CoachActionService.tryHandleChatMessage({
      userId: testUserId,
      message: 'i rant 2 km without my phone',
      cleanHistory: [],
    });
    assert.equal(r14Typo?.handled, true);
    assert.equal(r14Typo?.actionLink?.cardKind, 'activity');

    console.log('--- 15. Testing #15 Coffee backfill for last week ---');
    const r15 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'I have been also drinking coffee from last week',
      history: [],
    });
    console.log('REPLY #15:', r15.fullText);
    assert.equal(r15.actionLink?.cardKind, 'metabolic_2');
    const syncAfterCoffee = await RoutinePlanStoreService.getRoutineSyncState(testUserId, todayIso);
    assert.ok(Object.keys(syncAfterCoffee.caffeineByDate).length >= 7);

    console.log('--- 16. Testing #16 Weight gain last week query ---');
    const r16 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'how much weight did i gain in the last week?',
      history: [],
    });
    console.log('REPLY #16 weight:', r16.fullText);
    assert.match(r16.fullText, /73|74\.2|1\.2|0\.7|0\.5|kg|kilo|weight|vajan|wazan/i);

    console.log('--- 17. Testing #17 Walnut alternative recommendation + auto swap + user follow-up ---');
    const r17 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'i do not have walnuts can you recommend me something else',
      history: [],
    });
    console.log('REPLY #17:', r17.fullText);
    assert.equal(r17.actionLink?.cardKind, 'gut_2');
    const r17Follow = await CoachActionService.tryHandleChatMessage({
      userId: testUserId,
      message: 'use pumpkin seeds instead',
      cleanHistory: [],
    });
    assert.equal(r17Follow?.handled, true);
    const syncAfterSwap = await RoutinePlanStoreService.getRoutineSyncState(testUserId, todayIso);
    assert.equal(syncAfterSwap.cardState?.microbiome_swaps?.pl_walnut?.replacementFood, 'pumpkin seeds');

    console.log('--- 18. Testing #18 Track active period -> PCOS Cycle Compass Day 1 ---');
    const r18 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'its my period going on today',
      history: [],
    });
    console.log('REPLY #18:', r18.fullText);
    assert.equal(r18.actionLink?.cardKind, 'pcos_2');
    const syncAfterPeriod = await RoutinePlanStoreService.getRoutineSyncState(testUserId, todayIso);
    assert.equal(syncAfterPeriod.cardState?.pcos_cycle_meta?.cycleStartIso, todayIso);

    console.log('--- 19. Testing #19 Date resolution default=today vs explicit dates ---');
    assert.equal(RoutinePlanStoreService.resolveTargetDateIso('', todayIso), todayIso);
    assert.equal(RoutinePlanStoreService.resolveTargetDateIso('yesterday', todayIso, true), yesterdayIso);
    assert.equal(RoutinePlanStoreService.resolveTargetDateIso('tommorow', todayIso), tomorrowIso);

    console.log('--- 20. Testing #20 Dry skin update -> Postgres skin_type + /api/routine/state profile ---');
    const r20 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'I have dry skin',
      history: [],
    });
    console.log('REPLY #20:', r20.fullText);
    assert.equal(r20.actionLink?.cardKind, 'skincare_1');
    const syncAfterSkin = await RoutinePlanStoreService.getRoutineSyncState(testUserId, todayIso);
    assert.equal(syncAfterSkin.profile?.skin_type, 'dry');

    console.log('--- Testing Live User Failure Phrasings: Back Tomorrow Isolated, Fruit Today, Update It In Routine, Weeks\'s Sleep ---');
    // Reset todayIso & tomorrowIso cleanly before isolated checks
    if (pool) {
      await pool.query(`DELETE FROM public.user_daily_routine_plans WHERE user_id = $1;`, [testUserId]);
    }
    const wkBeforeCountRes = pool
      ? await pool.query(`SELECT COUNT(*)::int AS c FROM public.workout_activities WHERE user_id = $1;`, [testUserId])
      : { rows: [{ c: 0 }] };
    const wkCountBefore = Number(wkBeforeCountRes.rows[0]?.c || 0);

    // Exact phrase: "turn my tommorow's workout to back focused" -> ONLY tomorrow updated, NO today workout_activities leak
    const rBack1 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: "turn my tommorow's workout to back focused",
      history: [],
    });
    console.log('REPLY Back1:', rBack1.fullText);
    assert.equal(rBack1.actionLink?.type, 'check_routine');
    assert.equal(rBack1.actionLink?.targetDateIso, tomorrowIso);
    assert.ok(!rBack1.workoutActivity, 'Tomorrow workout override must NOT emit a global/today workoutActivity');
    assert.ok(rBack1.routinePatch?.dailyPlans?.[tomorrowIso]?.workout_override, 'Must return instant routinePatch for tomorrow');
    const wkAfterCountRes = pool
      ? await pool.query(`SELECT COUNT(*)::int AS c FROM public.workout_activities WHERE user_id = $1;`, [testUserId])
      : { rows: [{ c: 0 }] };
    assert.equal(Number(wkAfterCountRes.rows[0]?.c || 0), wkCountBefore, 'Tomorrow workout must NOT insert into today workout_activities table');

    // Exact phrase: "plan my tommorow's workout to be back focused in routine section"
    const rBack2 = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: "plan my tommorow's workout to be back focused in routine section",
      history: [],
    });
    console.log('REPLY Back2:', rBack2.fullText);
    assert.equal(rBack2.actionLink?.targetDateIso, tomorrowIso);
    assert.ok(rBack2.routinePatch?.dailyPlans?.[tomorrowIso]?.workout_override);

    const syncIsoCheck = await RoutinePlanStoreService.getRoutineSyncState(testUserId, todayIso);
    assert.ok(syncIsoCheck.dailyPlans[tomorrowIso]?.workout_override, 'Tomorrow must have back workout override');
    assert.ok(!syncIsoCheck.dailyPlans[todayIso]?.workout_override, 'Today workout must NOT be altered when updating tomorrow');

    // Exact phrase from screenshot 1: "Meal plan to gain muscle" -> must update Today Routine Food card (NO 7-day chat chart or chat mealRecommendation)
    const rMuscleMeal = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'Meal plan to gain muscle',
      history: [],
    });
    console.log('REPLY MuscleMeal:', rMuscleMeal.fullText);
    assert.ok(!rMuscleMeal.mealChart && !rMuscleMeal.mealRecommendation && !rMuscleMeal.workoutActivity, 'Meal plan to gain muscle must update Routine only without chat plan cards');
    assert.equal(rMuscleMeal.actionLink?.type, 'check_routine');
    assert.equal(rMuscleMeal.actionLink?.targetDateIso, todayIso);
    assert.equal(rMuscleMeal.actionLink?.cardKind, 'food');
    assert.ok((rMuscleMeal.routinePatch?.dailyPlans?.[todayIso]?.recommended_meals || []).length >= 2);

    // Exact phrase: "suggest me some fruits in my today's meal plan routine" -> Today Food card updated (NO 7-day static chart & NO chat card)
    const rFruitToday = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: "suggest me some fruits in my today's meal plan routine",
      history: [],
    });
    console.log('REPLY FruitToday:', rFruitToday.fullText);
    assert.ok(!rFruitToday.mealChart && !rFruitToday.mealRecommendation, 'Must NOT return a 7-day static chart or chat card when adding fruits to today meal plan routine');
    assert.equal(rFruitToday.actionLink?.targetDateIso, todayIso);
    assert.equal(rFruitToday.actionLink?.cardKind, 'food');
    assert.ok(
      (rFruitToday.routinePatch?.dailyPlans?.[todayIso]?.recommended_meals || []).length > 0,
      'Today routinePatch must immediately include updated Food card meals'
    );

    // Exact phrases from user screenshots ("add some heigh protien non veg diets into the weekly plan" & "add the diets to my routine plan")
    const rWeeklyDiets = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'add some heigh protien non veg diets into the weekly plan',
      history: [],
    });
    console.log('REPLY WeeklyDiets:', rWeeklyDiets.fullText);
    assert.ok(!rWeeklyDiets.workoutActivity && !rWeeklyDiets.mealChart && !rWeeklyDiets.mealRecommendation, 'Weekly diets ask must update Routine Food cards only (no workout/chart cards)');
    assert.equal(rWeeklyDiets.actionLink?.cardKind, 'food');
    assert.ok((rWeeklyDiets.routinePatch?.dailyPlans?.[todayIso]?.recommended_meals || []).length >= 2);
    assert.ok((rWeeklyDiets.routinePatch?.dailyPlans?.[tomorrowIso]?.recommended_meals || []).length >= 2);

    const rAddDiets = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'add the diets to my routine plan',
      history: [
        { role: 'user', content: 'add some high protein non veg diets' },
        { role: 'assistant', content: 'Routine me high protein non veg dishes set kar diya hai.' },
      ],
    });
    console.log('REPLY AddDiets:', rAddDiets.fullText);
    assert.ok(!rAddDiets.workoutActivity && !rAddDiets.mealChart && !rAddDiets.mealRecommendation, 'add the diets to my routine plan must NEVER generate a workoutActivity or chat chart');
    assert.equal(rAddDiets.actionLink?.type, 'check_routine');
    assert.equal(rAddDiets.actionLink?.cardKind, 'food');
    assert.ok((rAddDiets.routinePatch?.dailyPlans?.[todayIso]?.recommended_meals || []).length >= 4);

    // Exact phrase: "update it in routine" after coach suggested papaya / apple in history
    const rUpdateIt = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: 'update it in routine',
      history: [
        { role: 'user', content: "suggest me some fruits in my today's meal plan routine" },
        { role: 'assistant', content: 'Aaj ke meal plan me ek katori papaya ya ek apple zaroor shamil kar lijiye.' },
      ],
    });
    console.log('REPLY UpdateIt:', rUpdateIt.fullText);
    assert.ok(!rUpdateIt.mealChart && !rUpdateIt.mealRecommendation, 'Follow-up "update it in routine" must update routine card instead of generating chat plan card');
    assert.equal(rUpdateIt.actionLink?.targetDateIso, todayIso);
    assert.ok((rUpdateIt.routinePatch?.dailyPlans?.[todayIso]?.recommended_meals || []).length > 0);

    // Exact typo phrasing: "what would you like to say about my this weeks's sleep"
    const rWeeksSleep = await callChatStream(baseUrl, {
      userId: testUserId,
      userName: 'Aarav',
      message: "what would you like to say about my this weeks's sleep",
      history: [],
    });
    console.log('REPLY WeeksSleep:', rWeeksSleep.fullText);
    assert.ok(
      !/nahi\s+hai|nahi\s+dikh\s+raha|no\s+sleep/i.test(rWeeksSleep.fullText),
      `this weeks's sleep must use logged sleep data, got: ${rWeeksSleep.fullText}`
    );

    console.log('--- Testing Meal Variety + PostCallPlanService ---');
    const mealVariety = await MealRecommendationService.generateMealRecommendation({
      userId: testUserId,
      userMessage: 'suggest high protein lunch',
    });
    assert.ok(mealVariety.meals.length > 0 && mealVariety.subtitle.length > 10);

    const pcRes = await PostCallPlanService.processEndedCall(testCallId, testUserId);
    assert.ok(pcRes, 'PostCallPlanService must complete');
    const savedHistory = await ChatPersistenceService.getChatHistory(testUserId, 20);
    assert.ok(savedHistory.some((m) => m.actionLink?.targetDateIso === tomorrowIso), 'Post-call must save tomorrow routine actionLink to chat history');

    console.log('ALL_E2E_SLEEP_AND_20_TESTS_PASSED');
  } finally {
    if (pool) {
      await pool.query(`DELETE FROM public.conversation_messages WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.caffeine_logs WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.weight_logs WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.sleep_logs WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.meals WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.activity_logs WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.workout_activities WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.daily_health_snapshots WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.user_daily_routine_plans WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.user_routine_card_states WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.post_call_plan_jobs WHERE user_id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
      await pool.query(`DELETE FROM public.calls WHERE id = $1;`, [testCallId]).catch(() => {});
      await pool.query(`DELETE FROM public.profiles WHERE id = ANY($1::text[]);`, [[testUserId, testUserFallbackId]]).catch(() => {});
    }
    server.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('E2E_TEST_FAILED:', err);
    process.exit(1);
  });

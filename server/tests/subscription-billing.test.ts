import assert from 'assert';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { fileURLToPath } from 'url';
import { SupabaseDb } from '../src/db/supabaseClient.js';
import { config } from '../src/config/index.js';
import {
  SubscriptionService,
  clearInMemorySubscriptionState,
  getIstDateString,
  getNextIstMidnightIso,
  TOPUP_GRANT_SECONDS,
} from '../src/services/subscriptionService.js';
import { GooglePlayService, PlayClientAdapter } from '../src/services/googlePlayService.js';
import { LiveKitTokenService } from '../src/livekit/tokenService.js';
import { CallService } from '../src/services/callService.js';
import { CallLimitEnforcer } from '../src/coach/callLimitEnforcer.js';
import {
  OnboardingSessionService,
  clearInMemoryOnboardingState,
} from '../src/onboarding/sessionService.js';
import { billingRouter } from '../src/routes/billingRoutes.js';
import { aiCallRouter } from '../src/routes/aiCallRoutes.js';
import { voiceRouter } from '../src/routes/voiceRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function setupDisposablePostgresWith025(): Promise<PGlite> {
  const pg = new PGlite();
  await pg.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY,
      email TEXT,
      raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
      raw_app_meta_data JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
    $$ LANGUAGE sql;
    DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `);

  const migrationsDir = path.resolve(__dirname, '../src/db/migrations');
  const ordered = [
    '001_health_memory_and_food_diary.sql',
    '002_daily_activity.sql',
    '003_google_auth_and_rls.sql',
    '004_coach_memory_and_daily_snapshots.sql',
    '005_call_transcripts_and_extraction.sql',
    '006_issue_history_and_memory_hygiene.sql',
    '007_remove_synthetic_alex_rls_backdoor.sql',
    '008_structured_user_commitments.sql',
    '009_relax_profile_constraints.sql',
    '010_enable_rls_all_public_tables.sql',
    '011_daily_sync_v2_and_period_summaries.sql',
    '013_onboarding_sessions_and_health_profiles.sql',
    '023_trim_onboarding_to_four_questions.sql',
    '025_subscriptions_and_usage_limits.sql',
  ];

  for (const file of ordered) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await pg.exec(sql);
  }

  return pg;
}

export async function runSubscriptionBillingTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   SUBSCRIPTIONS, GOOGLE PLAY BILLING & USAGE LIMITS SUITE');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name} ->`, err?.stack || err?.message || err);
    }
  }

  const pg = await setupDisposablePostgresWith025();
  const prevSynth = config.privacy.syntheticDataMode;
  config.privacy.syntheticDataMode = false;
  SupabaseDb.setPoolForTesting(pg);
  clearInMemorySubscriptionState();
  clearInMemoryOnboardingState();

  const acknowledgedTokens: string[] = [];
  const consumedTokens: string[] = [];
  const mockSubStates = new Map<string, any>();
  const mockProductStates = new Map<string, any>();

  const mockAdapter: PlayClientAdapter = {
    async verifySubscriptionV2(_pkg, token) {
      const s = mockSubStates.get(token);
      if (!s) throw new Error(`Mock Play token not found: ${token}`);
      return s;
    },
    async acknowledgeSubscription(_pkg, _subId, token) {
      acknowledgedTokens.push(token);
    },
    async verifyOneTimeProduct(_pkg, _prodId, token) {
      const p = mockProductStates.get(token);
      if (!p) throw new Error(`Mock Play product token not found: ${token}`);
      return p;
    },
    async consumeOneTimeProduct(_pkg, _prodId, token) {
      consumedTokens.push(token);
    },
    async verifyRtdnPush({ queryToken }) {
      return queryToken === 'test_rtdn_secret';
    },
  };
  GooglePlayService.setAdapterForTesting(mockAdapter);

  try {
    // 1. Strict RLS check: read-only SELECT for owners, backend-only default deny for billing events & platform metrics
    await test('1. Migration 025 enforces strict read-only RLS for users & zero client access on internal tables', async () => {
      const res = await pg.query(`
        SELECT tablename, policyname, cmd
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN (
            'user_subscriptions', 'user_usage_balances', 'call_usage_charges',
            'daily_usage_metrics', 'play_billing_events', 'monthly_platform_usage', 'system_alerts'
          );
      `);
      const rows = res.rows as Array<{ tablename: string; policyname: string; cmd: string }>;
      for (const tbl of ['user_subscriptions', 'user_usage_balances', 'call_usage_charges', 'daily_usage_metrics']) {
        const tablePolicies = rows.filter((r) => r.tablename === tbl);
        assert.ok(tablePolicies.length === 1, `Expected 1 read policy on ${tbl}`);
        assert.strictEqual(tablePolicies[0].cmd, 'SELECT', `Policy on ${tbl} must strictly be SELECT`);
      }
      for (const privTbl of ['play_billing_events', 'monthly_platform_usage', 'system_alerts']) {
        const tablePolicies = rows.filter((r) => r.tablename === privTbl);
        assert.strictEqual(tablePolicies.length, 0, `Internal table ${privTbl} must have 0 client policies`);
      }
    });

    // 2. Plan Limits: Free (0 regular call min, 5 min total onboarding, 1 scan/day, 5 chats/day)
    const freeUser = 'user_free_001';
    const day1Midday = new Date('2026-12-28T06:30:00.000Z'); // 12:00 IST Dec 28
    await test('2. Free plan limits: 1 scan/day, 5 chats/day, 0 regular call minutes, 300s onboarding total', async () => {
      const s1 = await SubscriptionService.reserveFoodScan(freeUser, day1Midday);
      assert.strictEqual(s1.allowed, true);
      const s2 = await SubscriptionService.reserveFoodScan(freeUser, day1Midday);
      assert.strictEqual(s2.allowed, false);
      assert.strictEqual(s2.limitType, 'food_scans');

      for (let i = 0; i < 5; i++) {
        const c = await SubscriptionService.reserveCoachChat(freeUser, { now: day1Midday });
        assert.strictEqual(c.allowed, true);
      }
      const c6 = await SubscriptionService.reserveCoachChat(freeUser, { now: day1Midday });
      assert.strictEqual(c6.allowed, false);
      assert.strictEqual(c6.limitType, 'coach_chats');

      const normCallAuth = await SubscriptionService.authorizeCall(freeUser, { isOnboarding: false, now: day1Midday });
      assert.strictEqual(normCallAuth.allowed, false);
      assert.strictEqual(normCallAuth.limitType, 'call_minutes');

      const onbCallAuth = await SubscriptionService.authorizeCall(freeUser, { isOnboarding: true, now: day1Midday });
      assert.strictEqual(onbCallAuth.allowed, true);
      assert.strictEqual(onbCallAuth.remainingSeconds, 300);
      assert.strictEqual(onbCallAuth.maxCallSeconds, 300);
    });

    // 3. IST Midnight Reset + Failed AI Refund
    await test('3. IST midnight reset (23:59 IST -> 00:01 IST) & AI failure refund preserves quota', async () => {
      const refundUser = 'user_refund_quota_001';
      const beforeMidnightUtc = new Date('2026-12-28T18:29:30.000Z'); // 23:59:30 IST Dec 28
      const afterMidnightUtc = new Date('2026-12-28T18:30:30.000Z'); // 00:00:30 IST Dec 29

      assert.strictEqual(getIstDateString(beforeMidnightUtc), '2026-12-28');
      assert.strictEqual(getIstDateString(afterMidnightUtc), '2026-12-29');

      // Reserve scan then fail AI -> refunded
      const r1 = await SubscriptionService.reserveFoodScan(refundUser, beforeMidnightUtc);
      assert.strictEqual(r1.allowed, true);
      await SubscriptionService.refundFoodScan(refundUser, r1.usageDateIst, beforeMidnightUtc);
      const afterRefundSnap = await SubscriptionService.getUsageSnapshot(refundUser, beforeMidnightUtc);
      assert.strictEqual(afterRefundSnap.scans.remainingToday, 1, 'Failed AI request must refund scan');

      // Spend the 1 free scan on Dec 28 IST
      const spend = await SubscriptionService.reserveFoodScan(refundUser, beforeMidnightUtc);
      assert.strictEqual(spend.allowed, true);
      const blocked = await SubscriptionService.reserveFoodScan(refundUser, beforeMidnightUtc);
      assert.strictEqual(blocked.allowed, false);
      assert.strictEqual(blocked.resetsAt, getNextIstMidnightIso(beforeMidnightUtc));

      // Cross midnight IST -> resets!
      const nextDay = await SubscriptionService.reserveFoodScan(refundUser, afterMidnightUtc);
      assert.strictEqual(nextDay.allowed, true);
    });

    // 4. Parallel atomic requests never exceed quota
    await test('4. Parallel atomic requests cannot exceed daily scan or chat quotas', async () => {
      const parallelUser = 'user_parallel_race_001';
      const tokenTok = 'tok_plus_parallel';
      const tNow = new Date('2026-12-28T07:00:00.000Z');
      mockSubStates.set(tokenTok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: tNow.toISOString(),
        latestOrderId: 'GPA.PLUS.PAR.1',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
        lineItems: [
          {
            productId: 'hf_plus',
            expiryTime: new Date(tNow.getTime() + 30 * 86400_000).toISOString(),
            autoRenewingPlan: { autoRenewEnabled: true },
            offerDetails: { basePlanId: 'plus-monthly' },
          },
        ],
      });
      await SubscriptionService.verifyAndApplyPlaySubscription({
        userId: parallelUser,
        purchaseToken: tokenTok,
        now: tNow,
      });

      const scanAttempts = await Promise.all(
        Array.from({ length: 12 }, () => SubscriptionService.reserveFoodScan(parallelUser, tNow))
      );
      const scanAllowedCount = scanAttempts.filter((r) => r.allowed).length;
      assert.strictEqual(scanAllowedCount, 5, 'Plus tier must allow strictly 5 scans even under 12 parallel requests');

      const chatAttempts = await Promise.all(
        Array.from({ length: 28 }, () => SubscriptionService.reserveCoachChat(parallelUser, { now: tNow }))
      );
      const chatAllowedCount = chatAttempts.filter((r) => r.allowed).length;
      assert.strictEqual(chatAllowedCount, 20, 'Plus tier must allow strictly 20 chats even under 28 parallel requests');
    });

    // 5. Starter 3-day offer rules: daily non-carryover, onboarding exempt, auto-renewal -> Plus, repeated Starter blocked
    await test('5. Starter ₹39 3-day offer: non-carryover, onboarding exempt, Starter->Plus renewal, repeat Starter blocked', async () => {
      const starterUser = 'user_starter_001';
      const tStart = new Date('2026-12-28T04:00:00.000Z'); // 09:30 IST
      const starterTok = 'tok_starter_001';
      mockSubStates.set(starterTok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: tStart.toISOString(),
        latestOrderId: 'GPA.START.001',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
        lineItems: [
          {
            productId: 'hf_plus',
            expiryTime: new Date(tStart.getTime() + 3 * 86400_000).toISOString(),
            autoRenewingPlan: { autoRenewEnabled: true },
            offerDetails: { basePlanId: 'plus-monthly', offerId: 'starter-intro-3d' },
          },
        ],
      });

      const resStarter = await SubscriptionService.verifyAndApplyPlaySubscription({
        userId: starterUser,
        purchaseToken: starterTok,
        now: tStart,
      });
      assert.strictEqual(resStarter.success, true);
      assert.strictEqual(resStarter.snapshot.planTier, 'starter');
      assert.strictEqual(resStarter.snapshot.calls.dailyLimitSeconds, 300);
      assert.strictEqual(resStarter.snapshot.scans.limitPerDay, 5);
      assert.strictEqual(resStarter.snapshot.chats.limitPerDay, 15);
      assert.ok(acknowledgedTokens.includes(starterTok), 'Server must acknowledge Play subscription');

      // Top-up must be blocked on Starter
      const topupAttempt = await SubscriptionService.verifyAndApplyPlayTopup({
        userId: starterUser,
        productId: 'hf_topup_30m',
        purchaseToken: 'tok_topup_blocked',
        now: tStart,
      });
      assert.strictEqual(topupAttempt.success, false);
      assert.strictEqual(topupAttempt.errorCode, 'TOPUP_REQUIRES_PLUS_OR_PRO');

      // Onboarding call must NOT consume Starter's daily 300s
      await SubscriptionService.finalizeCallCharge({
        callId: 'call_onb_starter_1',
        userId: starterUser,
        isOnboarding: true,
        durationSecondsOverride: 180,
        now: tStart,
      });
      const afterOnbSnap = await SubscriptionService.getUsageSnapshot(starterUser, tStart);
      assert.strictEqual(afterOnbSnap.calls.remainingSeconds, 300, 'Onboarding must NOT deduct Starter daily minutes');
      assert.strictEqual(afterOnbSnap.calls.onboardingUsedSeconds, 180);

      // Use 100s on Day 1 -> 200s unused; move to Day 2 IST -> unused 200s does NOT carry over, gets fresh 300s!
      await SubscriptionService.finalizeCallCharge({
        callId: 'call_starter_d1',
        userId: starterUser,
        isOnboarding: false,
        durationSecondsOverride: 100,
        now: tStart,
      });
      const tDay2 = new Date('2026-12-29T04:00:00.000Z');
      const d2Snap = await SubscriptionService.getUsageSnapshot(starterUser, tDay2);
      assert.strictEqual(d2Snap.calls.remainingSeconds, 300, 'Unused Starter minutes must not carry over');

      // Day 4: Google Play auto-renews Starter into Plus Monthly (30 days)
      const tRenew = new Date(tStart.getTime() + 3 * 86400_000 + 60_000);
      mockSubStates.set(starterTok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: tStart.toISOString(),
        latestOrderId: 'GPA.START.001..0',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
        lineItems: [
          {
            productId: 'hf_plus',
            expiryTime: new Date(tRenew.getTime() + 30 * 86400_000).toISOString(),
            autoRenewingPlan: { autoRenewEnabled: true },
            offerDetails: { basePlanId: 'plus-monthly', offerId: 'starter-intro-3d' },
          },
        ],
      });
      await SubscriptionService.handleRtdnNotification({
        messageId: 'msg_renew_starter_to_plus',
        dataBase64: Buffer.from(
          JSON.stringify({
            subscriptionNotification: {
              notificationType: 2,
              purchaseToken: starterTok,
              subscriptionId: 'hf_plus',
            },
          })
        ).toString('base64'),
        now: tRenew,
      });
      const plusSnap = await SubscriptionService.getUsageSnapshot(starterUser, tRenew);
      assert.strictEqual(plusSnap.planTier, 'plus');
      assert.strictEqual(plusSnap.calls.monthlyRemainingSeconds, 1500);
      assert.strictEqual(plusSnap.eligibleForStarter, false);

      // Even after expiry, repeated Starter purchase attempt must be rejected server-side
      const repeatTok = 'tok_starter_repeat_attempt';
      const tLater = new Date(tRenew.getTime() + 40 * 86400_000);
      mockSubStates.set(repeatTok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: tLater.toISOString(),
        latestOrderId: 'GPA.START.REPEAT',
        lineItems: [
          {
            productId: 'hf_plus',
            expiryTime: new Date(tLater.getTime() + 3 * 86400_000).toISOString(),
            autoRenewingPlan: { autoRenewEnabled: true },
            offerDetails: { basePlanId: 'plus-monthly', offerId: 'starter-intro-3d' },
          },
        ],
      });
      const repeatRes = await SubscriptionService.verifyAndApplyPlaySubscription({
        userId: starterUser,
        purchaseToken: repeatTok,
        now: tLater,
      });
      assert.strictEqual(repeatRes.success, false);
      assert.strictEqual(repeatRes.errorCode, 'STARTER_ALREADY_USED');
    });

    // 6. Yearly Plan Monthly Reset (Jan 31 anchor) + Top-Up consumed AFTER monthly & carries over + Plan Change Pro
    await test('6. Plus Yearly monthly billing-date reset + Top-up order-of-use + carry-over + Pro upgrade', async () => {
      const yearlyUser = 'user_yearly_001';
      const jan31 = new Date('2027-01-31T08:00:00.000Z');
      const yrTok = 'tok_plus_yearly_01';

      mockSubStates.set(yrTok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: jan31.toISOString(),
        latestOrderId: 'GPA.YR.1',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
        lineItems: [
          {
            productId: 'hf_plus',
            expiryTime: new Date('2028-01-31T08:00:00.000Z').toISOString(),
            autoRenewingPlan: { autoRenewEnabled: true },
            offerDetails: { basePlanId: 'plus-yearly' },
          },
        ],
      });
      const subRes = await SubscriptionService.verifyAndApplyPlaySubscription({
        userId: yearlyUser,
        purchaseToken: yrTok,
        now: jan31,
      });
      assert.strictEqual(subRes.snapshot.planTier, 'plus');
      assert.strictEqual(subRes.snapshot.billingCycle, 'yearly');
      assert.strictEqual(subRes.snapshot.calls.monthlyRemainingSeconds, 1500);

      // Buy +30 min topup
      const topTok = 'tok_topup_yr_1';
      mockProductStates.set(topTok, { purchaseState: 0, consumptionState: 0, orderId: 'GPA.TOPUP.1' });
      const topRes = await SubscriptionService.verifyAndApplyPlayTopup({
        userId: yearlyUser,
        productId: 'hf_topup_30m',
        purchaseToken: topTok,
        now: jan31,
      });
      assert.strictEqual(topRes.success, true);
      assert.ok(consumedTokens.includes(topTok), 'Server must consume Play consumable top-up');
      assert.strictEqual(topRes.snapshot.calls.topupRemainingSeconds, TOPUP_GRANT_SECONDS);

      // Spend 2000s (uses all 1500s monthly FIRST, then 500s top-up -> 1300s top-up left)
      const charge = await SubscriptionService.finalizeCallCharge({
        callId: 'call_yr_heavy',
        userId: yearlyUser,
        isOnboarding: false,
        durationSecondsOverride: 2000,
        now: jan31,
      });
      assert.strictEqual(charge.monthlySecondsDeducted, 1500);
      assert.strictEqual(charge.topupSecondsDeducted, 500);
      assert.strictEqual(charge.snapshot.calls.monthlyRemainingSeconds, 0);
      assert.strictEqual(charge.snapshot.calls.topupRemainingSeconds, 1300);

      // Advance to Mar 01 (past Feb 28 monthly anchor!) -> monthly resets to 1500s, topup 1300s carries over!
      const mar1 = new Date('2027-03-01T09:00:00.000Z');
      const marSnap = await SubscriptionService.getUsageSnapshot(yearlyUser, mar1);
      assert.strictEqual(marSnap.calls.monthlyRemainingSeconds, 1500);
      assert.strictEqual(marSnap.calls.topupRemainingSeconds, 1300);
      assert.strictEqual(marSnap.calls.remainingSeconds, 2800);

      // Upgrade to Pro Monthly with linkedPurchaseToken -> 4500s + 1300s topup preserved
      const proTok = 'tok_pro_upgrade_01';
      mockSubStates.set(proTok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: mar1.toISOString(),
        latestOrderId: 'GPA.PRO.1',
        linkedPurchaseToken: yrTok,
        lineItems: [
          {
            productId: 'hf_pro',
            expiryTime: new Date('2027-04-01T09:00:00.000Z').toISOString(),
            autoRenewingPlan: { autoRenewEnabled: true },
            offerDetails: { basePlanId: 'pro-monthly' },
          },
        ],
      });
      const upgRes = await SubscriptionService.verifyAndApplyPlaySubscription({
        userId: yearlyUser,
        purchaseToken: proTok,
        now: mar1,
      });
      assert.strictEqual(upgRes.snapshot.planTier, 'pro');
      assert.strictEqual(upgRes.snapshot.calls.monthlyRemainingSeconds, 4500);
      assert.strictEqual(upgRes.snapshot.scans.limitPerDay, 10);
      assert.strictEqual(upgRes.snapshot.chats.limitPerDay, 30);
      assert.strictEqual(upgRes.snapshot.calls.topupRemainingSeconds, 1300);
    });

    // 7. Cancel keeps until period end; Grace keeps; Hold pauses; Expired removes; Refund removes immediately
    await test('7. RTDN transitions: cancel keeps until expiry, grace, on hold, expiry, and refund removes access immediately', async () => {
      const lifeUser = 'user_rtdn_life_001';
      const t0 = new Date('2026-12-28T05:00:00.000Z');
      const exp = new Date(t0.getTime() + 10 * 86400_000);
      const tok = 'tok_life_sub_001';

      mockSubStates.set(tok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: t0.toISOString(),
        latestOrderId: 'GPA.LIFE.1',
        lineItems: [{ productId: 'hf_plus', expiryTime: exp.toISOString(), offerDetails: { basePlanId: 'plus-monthly' } }],
      });
      await SubscriptionService.verifyAndApplyPlaySubscription({ userId: lifeUser, purchaseToken: tok, now: t0 });

      // Cancel (notificationType 3): keep access until exp!
      mockSubStates.set(tok, {
        subscriptionState: 'SUBSCRIPTION_STATE_CANCELED',
        startTime: t0.toISOString(),
        latestOrderId: 'GPA.LIFE.1',
        canceledStateContext: { userInitiatedCancellation: {} },
        lineItems: [{ productId: 'hf_plus', expiryTime: exp.toISOString(), autoRenewingPlan: { autoRenewEnabled: false }, offerDetails: { basePlanId: 'plus-monthly' } }],
      });
      await SubscriptionService.handleRtdnNotification({
        messageId: 'rtdn_cancel_1',
        dataBase64: Buffer.from(JSON.stringify({ subscriptionNotification: { notificationType: 3, purchaseToken: tok, subscriptionId: 'hf_plus' } })).toString('base64'),
        now: new Date(t0.getTime() + 3600_000),
      });
      let snap = await SubscriptionService.getUsageSnapshot(lifeUser, new Date(t0.getTime() + 3600_000));
      assert.strictEqual(snap.planTier, 'plus', 'Canceled subscription must keep access until paid period ends');
      assert.strictEqual(snap.subscriptionStatus, 'canceled');
      assert.strictEqual(snap.autoRenewing, false);

      // In grace period (notificationType 6): keep access + billingIssue flag
      mockSubStates.set(tok, {
        subscriptionState: 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
        startTime: t0.toISOString(),
        latestOrderId: 'GPA.LIFE.1',
        lineItems: [{ productId: 'hf_plus', expiryTime: exp.toISOString(), offerDetails: { basePlanId: 'plus-monthly' } }],
      });
      await SubscriptionService.handleRtdnNotification({
        messageId: 'rtdn_grace_1',
        dataBase64: Buffer.from(JSON.stringify({ subscriptionNotification: { notificationType: 6, purchaseToken: tok, subscriptionId: 'hf_plus' } })).toString('base64'),
        now: new Date(t0.getTime() + 7200_000),
      });
      snap = await SubscriptionService.getUsageSnapshot(lifeUser, new Date(t0.getTime() + 7200_000));
      assert.strictEqual(snap.planTier, 'plus');
      assert.strictEqual(snap.billingIssue, true);

      // On hold (notificationType 5): access suspended
      mockSubStates.set(tok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD',
        startTime: t0.toISOString(),
        latestOrderId: 'GPA.LIFE.1',
        lineItems: [{ productId: 'hf_plus', expiryTime: exp.toISOString(), offerDetails: { basePlanId: 'plus-monthly' } }],
      });
      await SubscriptionService.handleRtdnNotification({
        messageId: 'rtdn_hold_1',
        dataBase64: Buffer.from(JSON.stringify({ subscriptionNotification: { notificationType: 5, purchaseToken: tok, subscriptionId: 'hf_plus' } })).toString('base64'),
        now: new Date(t0.getTime() + 10_000_000),
      });
      snap = await SubscriptionService.getUsageSnapshot(lifeUser, new Date(t0.getTime() + 10_000_000));
      assert.strictEqual(snap.planTier, 'free', 'On-hold subscription must pause paid access');

      // Recover back active, then Voided/Refunded -> removes immediately!
      mockSubStates.set(tok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: t0.toISOString(),
        latestOrderId: 'GPA.LIFE.1',
        lineItems: [{ productId: 'hf_plus', expiryTime: exp.toISOString(), offerDetails: { basePlanId: 'plus-monthly' } }],
      });
      await SubscriptionService.verifyAndApplyPlaySubscription({ userId: lifeUser, purchaseToken: tok, now: t0 });
      await SubscriptionService.handleRtdnNotification({
        messageId: 'rtdn_void_refund_1',
        dataBase64: Buffer.from(JSON.stringify({ voidedPurchaseNotification: { purchaseToken: tok, orderId: 'GPA.LIFE.1', productType: 1 } })).toString('base64'),
        now: new Date(t0.getTime() + 20_000_000),
      });
      snap = await SubscriptionService.getUsageSnapshot(lifeUser, new Date(t0.getTime() + 20_000_000));
      assert.strictEqual(snap.planTier, 'free', 'Refund / voided purchase must remove access immediately');
      assert.strictEqual(snap.calls.remainingSeconds, 0);

      // Expired clock check
      const expUser = 'user_expired_001';
      const expTok = 'tok_exp_001';
      const shortExp = new Date(t0.getTime() + 5000);
      mockSubStates.set(expTok, {
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        startTime: t0.toISOString(),
        latestOrderId: 'GPA.EXP.1',
        lineItems: [{ productId: 'hf_plus', expiryTime: shortExp.toISOString(), offerDetails: { basePlanId: 'plus-monthly' } }],
      });
      await SubscriptionService.verifyAndApplyPlaySubscription({ userId: expUser, purchaseToken: expTok, now: t0 });
      const afterExpSnap = await SubscriptionService.getUsageSnapshot(expUser, new Date(t0.getTime() + 60_000));
      assert.strictEqual(afterExpSnap.planTier, 'free', 'Expired plan must automatically downgrade to Free');
    });

    // 8. Onboarding 5-min total across dropped calls + refused at 0 + text fallback finishes onboarding even when chats exhausted
    await test('8. Onboarding 5-min total across dropped calls, refusal on exhaustion, idempotent single billing, & text finish fallback', async () => {
      const onbUser = 'user_onb_5m_001';
      await pg.query(
        `INSERT INTO public.profiles (id, name, age, goal) VALUES ($1, 'Riya', 26, 'Fat loss') ON CONFLICT (id) DO NOTHING;`,
        [onbUser]
      );

      // Call 1 (180s) drops without /end -> resumed Call 2 reconciles/tracks remaining 120s
      const tok1 = await LiveKitTokenService.createCallSessionAndToken({ userId: onbUser, callIdOverride: 'onb_call_1' });
      assert.strictEqual(tok1.success, true);
      assert.strictEqual(tok1.data?.maxDurationSeconds, 300);

      // End Call 1 explicitly at 180s twice (second time must NOT double-bill!)
      await CallService.endCall({ callId: 'onb_call_1', userId: onbUser, reason: 'client_ended', durationSecondsOverride: 180 });
      await CallService.endCall({ callId: 'onb_call_1', userId: onbUser, reason: 'reconciled', durationSecondsOverride: 180 });

      const tok2 = await LiveKitTokenService.createCallSessionAndToken({ userId: onbUser, callIdOverride: 'onb_call_2' });
      assert.strictEqual(tok2.success, true);
      assert.strictEqual(tok2.data?.maxDurationSeconds, 120, 'Resumed onboarding call gets remaining 120s out of 300s total');

      // Exhaust remaining 120s on Call 2
      await CallService.endCall({ callId: 'onb_call_2', userId: onbUser, reason: 'hard_limit', durationSecondsOverride: 120 });

      // Call 3 must be REFUSED with LIMIT_REACHED + canFinishInChat: true BEFORE token creation
      const tok3 = await LiveKitTokenService.createCallSessionAndToken({ userId: onbUser, callIdOverride: 'onb_call_3' });
      assert.strictEqual(tok3.success, false);
      assert.strictEqual(tok3.errorCode, 'LIMIT_REACHED');
      assert.strictEqual(tok3.limitType, 'onboarding_minutes');
      assert.strictEqual(tok3.canFinishInChat, true);

      // Exhaust Free user's 5 normal chats too — onboarding text fallback MUST STILL allow answering remaining onboarding questions!
      for (let i = 0; i < 5; i++) {
        await SubscriptionService.reserveCoachChat(onbUser);
      }
      const normalBlocked = await SubscriptionService.reserveCoachChat(onbUser);
      assert.strictEqual(normalBlocked.allowed, false);

      const app = express();
      app.use(express.json());
      app.use('/api/voice', voiceRouter);
      const server = await new Promise<any>((resolve) => {
        const s = app.listen(0, () => resolve(s));
      });
      const base = `http://127.0.0.1:${server.address().port}`;
      try {
        const chatRes = await fetch(`${base}/api/voice/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: onbUser,
            message: 'My goal is fat loss and stamina',
          }),
        });
        assert.strictEqual(chatRes.status, 200, 'Onboarding text fallback must let user finish remaining questions in chat');
        const json = await chatRes.json();
        assert.ok(json.onboardingProgress, 'Chat onboarding fallback must return onboardingProgress');
      } finally {
        server.close();
      }
    });

    // 9. Call Cut-off (8 min cap + 1-min warning), HTTP voice fallback enforcement, & 2000-min/month alert
    await test('9. Call cut-off (CallLimitEnforcer + max 8m), HTTP /audio-turn 402 check, & 2,000-min LiveKit alert', async () => {
      const tStart = new Date('2026-12-28T05:00:00.000Z');
      // Warn at 120s (1 min before 180s) & cut off at 180s
      const warnDec = CallLimitEnforcer.evaluateLimits({
        callStartedAt: tStart,
        now: new Date(tStart.getTime() + 125_000),
        callMode: 'normal',
        maxAllowedDurationSeconds: 180,
      });
      assert.strictEqual(warnDec.wrap_up, true);
      assert.strictEqual(warnDec.end, false);

      const endDec = CallLimitEnforcer.evaluateLimits({
        callStartedAt: tStart,
        now: new Date(tStart.getTime() + 180_000),
        callMode: 'normal',
        maxAllowedDurationSeconds: 180,
      });
      assert.strictEqual(endDec.end, true);

      // Even with 4500s remaining on Pro, single call stays capped at 480s (8 min)
      const capDec = CallLimitEnforcer.evaluateLimits({
        callStartedAt: tStart,
        now: new Date(tStart.getTime() + 480_000),
        callMode: 'normal',
        maxAllowedDurationSeconds: 4500,
      });
      assert.strictEqual(capDec.hardLimitSeconds, 480);
      assert.strictEqual(capDec.end, true);

      // Trigger 2,000-minute/month platform alert in Dec 2026
      const proBulkUser = 'user_alert_2000m';
      await SubscriptionService.finalizeCallCharge({
        callId: 'call_platform_bulk_1',
        userId: proBulkUser,
        isOnboarding: false,
        durationSecondsOverride: 118_500,
        now: tStart,
      });
      let plat = await SubscriptionService.getPlatformMonthlyUsage(tStart);
      assert.strictEqual(plat.alertTriggered, false, 'Under 2,000 min must not trigger alert');

      const crossing = await SubscriptionService.finalizeCallCharge({
        callId: 'call_platform_bulk_2',
        userId: proBulkUser,
        isOnboarding: false,
        durationSecondsOverride: 2_000, // crosses 120,000s (2,000 min)
        now: tStart,
      });
      assert.strictEqual(crossing.alertTriggeredThisCall, true);

      plat = await SubscriptionService.getPlatformMonthlyUsage(tStart);
      assert.strictEqual(plat.alertTriggered, true);
      assert.ok(plat.totalCallMinutes >= 2000);
      assert.ok(plat.alerts.some((a: any) => a.alert_type === 'livekit_monthly_minutes_threshold'));

      // Check per-user daily metrics table populated cleanly
      const dailyRows = await SubscriptionService.getDailyMetricsForUser(proBulkUser);
      assert.ok(dailyRows.length >= 1 && dailyRows[0].call_seconds >= 120500);

      // Express HTTP billing routes check (catalog + RTDN webhook auth & handling)
      const app = express();
      app.use(express.json());
      app.use('/api/billing', billingRouter);
      app.use('/api/ai-calls', aiCallRouter);
      const srv = await new Promise<any>((resolve) => {
        const s = app.listen(0, () => resolve(s));
      });
      const base = `http://127.0.0.1:${srv.address().port}`;
      try {
        const catRes = await fetch(`${base}/api/billing/catalog`);
        assert.strictEqual(catRes.status, 200);
        const catJson = await catRes.json();
        assert.ok(catJson.catalog.starterDisclosure.includes('39 INR for 3 days'));
        assert.ok(
          Array.isArray(catJson.catalog.plans) &&
            catJson.catalog.plans.every((p: any) => p.tier !== 'free'),
          'Catalog must not contain Free plan card'
        );

        const badRtdn = await fetch(`${base}/api/billing/rtdn`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { data: Buffer.from('{}').toString('base64') } }),
        });
        assert.strictEqual(badRtdn.status, 401, 'Unauthenticated RTDN push must return 401');

        const okRtdn = await fetch(`${base}/api/billing/rtdn?token=test_rtdn_secret`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              messageId: 'test_msg_1',
              data: Buffer.from(JSON.stringify({ testNotification: { version: '1.0' } })).toString('base64'),
            },
          }),
        });
        assert.strictEqual(okRtdn.status, 200);

        // /api/ai-calls/token on Free user with exhausted onboarding refuses with 402!
        const tokenDenied = await fetch(`${base}/api/ai-calls/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: 'user_onb_5m_001' }),
        });
        assert.strictEqual(tokenDenied.status, 402);
        const denyJson = await tokenDenied.json();
        assert.strictEqual(denyJson.code, 'LIMIT_REACHED');
      } finally {
        srv.close();
      }
    });

    // 10. Default config does NOT auto-comp accounts (enables Google Play License Testing), while explicit COMPED_PRO_EMAILS still works
    await test('10. Comped Pro override is disabled by default for license testing and honors explicit COMPED_PRO_EMAILS config', async () => {
      const testerUserId = 'user_abhishek_license_test_01';
      await pg.query(
        `INSERT INTO public.profiles (id, name, email) VALUES ($1, 'Abhishek', 'itzabhishek5127@gmail.com')
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;`,
        [testerUserId]
      );

      // With default empty compedProEmails, account stays unsubscribed so Play license testing can purchase & verify
      const defaultSnap = await SubscriptionService.getUsageSnapshot(testerUserId);
      assert.strictEqual(defaultSnap.planTier, 'free');

      // When explicitly configured via COMPED_PRO_EMAILS, matching email resolves as active Pro paid member
      const prevComped = [...config.billing.compedProEmails];
      config.billing.compedProEmails = ['comped-tester@example.com'];
      try {
        const compedUserId = 'user_explicit_comped_01';
        await pg.query(
          `INSERT INTO public.profiles (id, name, email) VALUES ($1, 'Comped Tester', 'comped-tester@example.com')
           ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;`,
          [compedUserId]
        );

        const compedSnap = await SubscriptionService.getUsageSnapshot(compedUserId);
        assert.strictEqual(compedSnap.planTier, 'pro');
        assert.strictEqual(compedSnap.calls.remainingSeconds, 4500);
        assert.strictEqual(compedSnap.scans.limitPerDay, 10);
        assert.strictEqual(compedSnap.chats.limitPerDay, 30);
        assert.strictEqual(compedSnap.canPurchaseTopup, true);

        const normalCall = await SubscriptionService.authorizeCall(compedUserId, { isOnboarding: false });
        assert.strictEqual(normalCall.allowed, true);
        assert.strictEqual(normalCall.maxCallSeconds, 480);

        const scanOk = await SubscriptionService.reserveFoodScan(compedUserId);
        assert.strictEqual(scanOk.allowed, true);
        assert.strictEqual(scanOk.snapshot.scans.remainingToday, 9);

        // Non-comped user still cannot spoof Pro
        const nonCompedSnap = await SubscriptionService.getUsageSnapshot(testerUserId);
        assert.strictEqual(nonCompedSnap.planTier, 'free');
      } finally {
        config.billing.compedProEmails = prevComped;
      }
    });
  } finally {
    GooglePlayService.setAdapterForTesting(null);
    SupabaseDb.setPoolForTesting(null as any);
    config.privacy.syntheticDataMode = prevSynth;
    await pg.close().catch(() => {});
  }

  console.log(`\nSubscription & Billing Tests Summary: ${passed}/${total} passed\n`);
  return passed === total;
}

if (process.argv[1]?.includes('subscription-billing.test')) {
  runSubscriptionBillingTests()
    .then((ok) => process.exit(ok ? 0 : 1))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

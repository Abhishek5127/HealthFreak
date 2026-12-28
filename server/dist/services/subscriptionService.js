"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SubscriptionService = exports.PLAN_SPECS = exports.STARTER_INTRO_WINDOW_MS = exports.TOPUP_GRANT_SECONDS = exports.MAX_SINGLE_CALL_SECONDS = exports.ONBOARDING_TOTAL_SECONDS = void 0;
exports.clearInMemorySubscriptionState = clearInMemorySubscriptionState;
exports.getIstDateString = getIstDateString;
exports.getIstMonthKey = getIstMonthKey;
exports.getNextIstMidnightIso = getNextIstMidnightIso;
exports.addCalendarMonthsPreservingDay = addCalendarMonthsPreservingDay;
const crypto_1 = __importDefault(require("crypto"));
const index_js_1 = require("../config/index.js");
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const googlePlayService_js_1 = require("./googlePlayService.js");
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
exports.ONBOARDING_TOTAL_SECONDS = 5 * 60; // 300s TOTAL across calls
exports.MAX_SINGLE_CALL_SECONDS = 8 * 60; // 480s cap stays 8 minutes
exports.TOPUP_GRANT_SECONDS = 30 * 60; // 1800s (+30 call minutes)
exports.STARTER_INTRO_WINDOW_MS = 4.5 * DAY_MS; // Distinguishes 3-day intro period vs post-renewal 1-month period
exports.PLAN_SPECS = {
    free: {
        tier: 'free',
        name: 'Free',
        callSecondsPerDay: 0,
        callSecondsPerMonth: null,
        onboardingSecondsTotal: exports.ONBOARDING_TOTAL_SECONDS,
        maxSingleCallSeconds: exports.MAX_SINGLE_CALL_SECONDS,
        foodScansPerDay: 1,
        coachChatsPerDay: 5,
        topupEligible: false,
    },
    starter: {
        tier: 'starter',
        name: 'Starter',
        callSecondsPerDay: 5 * 60, // 300s/day, unused does NOT carry over
        callSecondsPerMonth: null,
        onboardingSecondsTotal: exports.ONBOARDING_TOTAL_SECONDS,
        maxSingleCallSeconds: exports.MAX_SINGLE_CALL_SECONDS,
        foodScansPerDay: 5,
        coachChatsPerDay: 15,
        topupEligible: false,
    },
    plus: {
        tier: 'plus',
        name: 'Plus',
        callSecondsPerDay: null,
        callSecondsPerMonth: 25 * 60, // 1500s/month
        onboardingSecondsTotal: exports.ONBOARDING_TOTAL_SECONDS,
        maxSingleCallSeconds: exports.MAX_SINGLE_CALL_SECONDS,
        foodScansPerDay: 5,
        coachChatsPerDay: 20,
        topupEligible: true,
    },
    pro: {
        tier: 'pro',
        name: 'Pro',
        callSecondsPerDay: null,
        callSecondsPerMonth: 75 * 60, // 4500s/month
        onboardingSecondsTotal: exports.ONBOARDING_TOTAL_SECONDS,
        maxSingleCallSeconds: exports.MAX_SINGLE_CALL_SECONDS,
        foodScansPerDay: 10,
        coachChatsPerDay: 30,
        topupEligible: true,
    },
};
// Per-user mutex serializing both in-memory store updates and single-connection (PGlite) runs
const userLocks = new Map();
const memBalances = new Map();
const memSubscriptionsById = new Map();
const memSubIdByToken = new Map();
const memCallCharges = new Map();
const memBillingEvents = new Map();
const memDailyMetrics = new Map();
const memPlatformMonths = new Map();
const memAlerts = [];
const verifiedEmailByUserId = new Map();
let warnedMissingTables = false;
function clearInMemorySubscriptionState() {
    memBalances.clear();
    memSubscriptionsById.clear();
    memSubIdByToken.clear();
    memCallCharges.clear();
    memBillingEvents.clear();
    memDailyMetrics.clear();
    memPlatformMonths.clear();
    verifiedEmailByUserId.clear();
    memAlerts.length = 0;
    warnedMissingTables = false;
}
async function withUserLock(key, fn) {
    const prev = userLocks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((res) => {
        release = res;
    });
    userLocks.set(key, prev.then(() => gate));
    await prev;
    try {
        return await fn();
    }
    finally {
        release();
    }
}
function getIstDateString(now = new Date()) {
    return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
function getIstMonthKey(now = new Date()) {
    return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);
}
function getNextIstMidnightIso(now = new Date()) {
    const istStr = getIstDateString(now);
    const [year, month, day] = istStr.split('-').map((n) => parseInt(n, 10));
    const istMidnightUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
    return new Date(istMidnightUtcMs + DAY_MS).toISOString();
}
function addCalendarMonthsPreservingDay(anchorIso, monthsToAdd = 1) {
    const anchor = typeof anchorIso === 'string' ? new Date(anchorIso) : anchorIso;
    const targetYear = anchor.getUTCFullYear();
    const targetMonthIndex = anchor.getUTCMonth() + monthsToAdd;
    const normalizedYear = targetYear + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const daysInMonth = new Date(Date.UTC(normalizedYear, normalizedMonth + 1, 0)).getUTCDate();
    const day = Math.min(anchor.getUTCDate(), daysInMonth);
    return new Date(Date.UTC(normalizedYear, normalizedMonth, day, anchor.getUTCHours(), anchor.getUTCMinutes(), anchor.getUTCSeconds(), anchor.getUTCMilliseconds()));
}
function advanceMonthlyResetCursor(anchorDate, currentResetDate, periodEnd, now) {
    let cursor = currentResetDate
        ? new Date(currentResetDate)
        : addCalendarMonthsPreservingDay(anchorDate, 1);
    let didRoll = false;
    // Walk month steps from anchor so Jan 31 -> Feb 28 -> Mar 31 never drifts to 28th permanently
    let stepOffset = 1;
    while (cursor.getTime() <= anchorDate.getTime()) {
        stepOffset++;
        cursor = addCalendarMonthsPreservingDay(anchorDate, stepOffset);
    }
    // Approximate step offset near currentResetDate cleanly before advancing past `now`
    while (cursor.getTime() < (currentResetDate?.getTime() || 0)) {
        stepOffset++;
        cursor = addCalendarMonthsPreservingDay(anchorDate, stepOffset);
    }
    while (cursor.getTime() <= now.getTime() && now.getTime() < periodEnd.getTime()) {
        didRoll = true;
        stepOffset++;
        cursor = addCalendarMonthsPreservingDay(anchorDate, stepOffset);
        if (stepOffset > 240)
            break; // Defensive bound (20 years)
    }
    return { nextResetAt: cursor, didRoll };
}
function statusGrantsAccess(status) {
    return status === 'active' || status === 'canceled' || status === 'in_grace_period';
}
function resolveTierFromPlayLineItem(params) {
    const { products } = index_js_1.config.billing;
    const prod = params.productId;
    const basePlan = (params.basePlanId || '').toLowerCase();
    const offer = (params.offerId || '').toLowerCase();
    if (prod === products.proSubscriptionId || basePlan.includes('pro')) {
        const isYearly = prod === products.proYearlyBasePlanId || basePlan.includes('year');
        return {
            planTier: 'pro',
            billingCycle: isYearly ? 'yearly' : 'monthly',
            isStarterIntro: false,
        };
    }
    // Distinguish 3-day Starter intro offer on Plus Monthly vs renewed/regular Plus Monthly or Yearly
    const isStarterOfferId = Boolean(offer && offer === products.starterOfferId.toLowerCase());
    const spanMs = Math.max(0, params.expiryTimeMs - params.startTimeMs);
    const isStillInsideIntroSpan = spanMs > 0 && spanMs <= exports.STARTER_INTRO_WINDOW_MS;
    const isExplicitRenewal = params.notificationType === 2; // SUBSCRIPTION_RENEWED
    const isYearly = prod === products.plusYearlyBasePlanId || basePlan.includes('year');
    if (!isYearly && isStarterOfferId && isStillInsideIntroSpan && !isExplicitRenewal && params.nowMs <= params.startTimeMs + exports.STARTER_INTRO_WINDOW_MS) {
        return {
            planTier: 'starter',
            billingCycle: 'starter_3d',
            isStarterIntro: true,
        };
    }
    return {
        planTier: 'plus',
        billingCycle: isYearly ? 'yearly' : 'monthly',
        isStarterIntro: false,
    };
}
function mapPlayStateToStatus(playState, canceledContext) {
    switch (playState) {
        case 'SUBSCRIPTION_STATE_ACTIVE':
            return canceledContext ? 'canceled' : 'active';
        case 'SUBSCRIPTION_STATE_CANCELED':
            return 'canceled';
        case 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD':
            return 'in_grace_period';
        case 'SUBSCRIPTION_STATE_ON_HOLD':
            return 'on_hold';
        case 'SUBSCRIPTION_STATE_PAUSED':
            return 'paused';
        case 'SUBSCRIPTION_STATE_EXPIRED':
            return 'expired';
        case 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED':
            return 'revoked';
        default:
            return 'active';
    }
}
class SubscriptionService {
    static cacheVerifiedUserEmail(userId, email) {
        if (!userId || !email)
            return;
        verifiedEmailByUserId.set(userId, email.trim().toLowerCase());
    }
    static async resolveCompedPro(runner, userId) {
        const allowlist = index_js_1.config.billing.compedProEmails || [];
        if (allowlist.length === 0)
            return false;
        let email = verifiedEmailByUserId.get(userId) || '';
        if (!email && runner) {
            try {
                const res = await runner.query(`SELECT email FROM public.profiles WHERE id = $1 LIMIT 1;`, [userId]);
                if (res.rows[0]?.email) {
                    email = String(res.rows[0].email).trim().toLowerCase();
                    verifiedEmailByUserId.set(userId, email);
                }
            }
            catch { }
        }
        if (!email && !supabaseClient_js_1.SupabaseDb.isTestPool() && index_js_1.config.supabase.url && index_js_1.config.supabase.serviceRoleKey) {
            try {
                const { data } = await supabaseClient_js_1.SupabaseDb.getClient().auth.admin.getUserById(userId);
                if (data?.user?.email) {
                    email = data.user.email.trim().toLowerCase();
                    verifiedEmailByUserId.set(userId, email);
                }
            }
            catch { }
        }
        return Boolean(email && allowlist.includes(email));
    }
    static getCatalog() {
        const { products, packageName } = index_js_1.config.billing;
        return {
            packageName,
            currency: 'INR',
            starterDisclosure: '39 INR for 3 days, then 249 INR/month. Cancel anytime in Google Play.',
            plans: [
                {
                    id: 'starter',
                    name: 'Starter (3-Day Intro)',
                    tier: 'starter',
                    productId: products.plusSubscriptionId,
                    basePlanId: products.plusMonthlyBasePlanId,
                    offerId: products.starterOfferId,
                    type: 'subs',
                    fallbackDisplayPrice: '₹39',
                    disclosureText: '39 INR for 3 days, then 249 INR/month. Cancel anytime in Google Play.',
                    callMinutesLabel: '5 call min / day',
                    scansLabel: '5 scans / day',
                    chatsLabel: '15 chats / day',
                },
                {
                    id: 'plus_monthly',
                    name: 'Plus Monthly',
                    tier: 'plus',
                    billingCycle: 'monthly',
                    productId: products.plusSubscriptionId,
                    basePlanId: products.plusMonthlyBasePlanId,
                    offerId: null,
                    type: 'subs',
                    fallbackDisplayPrice: '₹249',
                    callMinutesLabel: '25 call min / month',
                    scansLabel: '5 scans / day',
                    chatsLabel: '20 chats / day',
                },
                {
                    id: 'plus_yearly',
                    name: 'Plus Yearly',
                    tier: 'plus',
                    billingCycle: 'yearly',
                    productId: products.plusSubscriptionId,
                    basePlanId: products.plusYearlyBasePlanId,
                    offerId: null,
                    type: 'subs',
                    fallbackDisplayPrice: '₹1,999',
                    callMinutesLabel: '25 call min / month',
                    scansLabel: '5 scans / day',
                    chatsLabel: '20 chats / day',
                },
                {
                    id: 'pro_monthly',
                    name: 'Pro Monthly',
                    tier: 'pro',
                    billingCycle: 'monthly',
                    productId: products.proSubscriptionId,
                    basePlanId: products.proMonthlyBasePlanId,
                    offerId: null,
                    type: 'subs',
                    fallbackDisplayPrice: '₹499',
                    callMinutesLabel: '75 call min / month',
                    scansLabel: '10 scans / day',
                    chatsLabel: '30 chats / day',
                },
                {
                    id: 'pro_yearly',
                    name: 'Pro Yearly',
                    tier: 'pro',
                    billingCycle: 'yearly',
                    productId: products.proSubscriptionId,
                    basePlanId: products.proYearlyBasePlanId,
                    offerId: null,
                    type: 'subs',
                    fallbackDisplayPrice: '₹3,999',
                    callMinutesLabel: '75 call min / month',
                    scansLabel: '10 scans / day',
                    chatsLabel: '30 chats / day',
                },
            ],
            topup: {
                id: 'topup_30m',
                name: '+30 Call Minutes Top-Up',
                productId: products.topupProductId,
                type: 'in-app',
                minutes: 30,
                seconds: exports.TOPUP_GRANT_SECONDS,
                fallbackDisplayPrice: '₹179',
                eligibleTiers: ['plus', 'pro'],
            },
            skuListSubs: Array.from(new Set([products.plusSubscriptionId, products.proSubscriptionId])),
            skuListInApp: [products.topupProductId],
        };
    }
    static isMissingTableError(err) {
        return (err?.code === '42P01' ||
            /relation .* does not exist/i.test(String(err?.message || '')));
    }
    static buildSnapshot(params) {
        const { userId, balance, sub, now } = params;
        const tier = balance.effective_tier || 'free';
        const spec = exports.PLAN_SPECS[tier];
        const nextMidnightIst = getNextIstMidnightIso(now);
        const onboardingUsed = Math.min(exports.ONBOARDING_TOTAL_SECONDS, Math.max(0, Number(balance.onboarding_call_seconds_used || 0)));
        const onboardingRemaining = Math.max(0, exports.ONBOARDING_TOTAL_SECONDS - onboardingUsed);
        let callRemainingSec = 0;
        let callsResetsAt = null;
        const dailyCallUsed = Number(balance.daily_call_seconds_used || 0);
        const monthlyRemaining = Number(balance.monthly_call_seconds_remaining || 0);
        const topupRemaining = Number(balance.topup_call_seconds_remaining || 0);
        if (tier === 'starter') {
            callRemainingSec = Math.max(0, (spec.callSecondsPerDay || 0) - dailyCallUsed);
            callsResetsAt = nextMidnightIst;
        }
        else if (tier === 'plus' || tier === 'pro') {
            callRemainingSec = Math.max(0, monthlyRemaining) + Math.max(0, topupRemaining);
            callsResetsAt = balance.monthly_reset_at || sub?.current_period_end || null;
        }
        else {
            callRemainingSec = 0;
            callsResetsAt = null;
        }
        const scansUsed = Number(balance.daily_food_scans_used || 0);
        const chatsUsed = Number(balance.daily_coach_chats_used || 0);
        const subStatus = sub?.status || (tier === 'free' ? 'free' : 'active');
        return {
            userId,
            planTier: tier,
            billingCycle: balance.billing_cycle || 'none',
            subscriptionStatus: subStatus,
            autoRenewing: sub ? Boolean(sub.auto_renewing) : false,
            hasUsedStarter: Boolean(balance.has_used_starter),
            eligibleForStarter: !balance.has_used_starter && !balance.has_ever_subscribed,
            canPurchaseTopup: tier === 'plus' || tier === 'pro',
            currentPeriodStart: sub?.current_period_start || null,
            currentPeriodEnd: sub?.current_period_end || null,
            monthlyResetAt: balance.monthly_reset_at || sub?.monthly_reset_at || null,
            calls: {
                remainingSeconds: callRemainingSec,
                remainingMinutes: Math.round((callRemainingSec / 60) * 10) / 10,
                maxSingleCallSeconds: exports.MAX_SINGLE_CALL_SECONDS,
                dailyLimitSeconds: spec.callSecondsPerDay,
                dailyUsedSeconds: dailyCallUsed,
                monthlyLimitSeconds: spec.callSecondsPerMonth,
                monthlyRemainingSeconds: tier === 'plus' || tier === 'pro' ? monthlyRemaining : 0,
                topupRemainingSeconds: topupRemaining,
                onboardingTotalSeconds: exports.ONBOARDING_TOTAL_SECONDS,
                onboardingUsedSeconds: onboardingUsed,
                onboardingRemainingSeconds: onboardingRemaining,
                resetsAt: callsResetsAt,
            },
            scans: {
                usedToday: scansUsed,
                limitPerDay: spec.foodScansPerDay,
                remainingToday: Math.max(0, spec.foodScansPerDay - scansUsed),
                resetsAt: nextMidnightIst,
            },
            chats: {
                usedToday: chatsUsed,
                limitPerDay: spec.coachChatsPerDay,
                remainingToday: Math.max(0, spec.coachChatsPerDay - chatsUsed),
                resetsAt: nextMidnightIst,
            },
            billingIssue: subStatus === 'in_grace_period' || subStatus === 'on_hold',
        };
    }
    static async ensureProfileExists(runner, userId) {
        await runner.query(`INSERT INTO public.profiles (id, name)
       VALUES ($1, 'Member')
       ON CONFLICT (id) DO NOTHING;`, [userId]);
    }
    static async runWithUserTx(userId, fn) {
        return withUserLock(userId, async () => {
            const pool = supabaseClient_js_1.SupabaseDb.getPool();
            if (!pool) {
                return fn({ pool: null });
            }
            if (typeof pool.connect === 'function') {
                const client = await pool.connect();
                try {
                    await client.query('BEGIN');
                    const res = await fn({ pool: client });
                    await client.query('COMMIT');
                    return res;
                }
                catch (err) {
                    await client.query('ROLLBACK').catch(() => { });
                    throw err;
                }
                finally {
                    client.release();
                }
            }
            // Single-connection DB wrapper (e.g. PGlite)
            await pool.query('BEGIN');
            try {
                const res = await fn({ pool });
                await pool.query('COMMIT');
                return res;
            }
            catch (err) {
                await pool.query('ROLLBACK').catch(() => { });
                throw err;
            }
        });
    }
    static async lockAndSyncUserState(runner, userId, now) {
        const todayIst = getIstDateString(now);
        if (!runner) {
            let balance = memBalances.get(userId);
            if (!balance) {
                balance = {
                    user_id: userId,
                    effective_tier: 'free',
                    billing_cycle: 'none',
                    active_subscription_id: null,
                    has_used_starter: false,
                    has_ever_subscribed: false,
                    onboarding_call_seconds_used: 0,
                    daily_date_ist: todayIst,
                    daily_food_scans_used: 0,
                    daily_coach_chats_used: 0,
                    daily_call_seconds_used: 0,
                    monthly_call_seconds_remaining: 0,
                    monthly_reset_at: null,
                    topup_call_seconds_remaining: 0,
                };
                memBalances.set(userId, balance);
            }
            let sub = balance.active_subscription_id
                ? memSubscriptionsById.get(balance.active_subscription_id) || null
                : null;
            const isCompedPro = await this.resolveCompedPro(null, userId);
            this.applyRolloversInPlace(balance, sub, now, todayIst, isCompedPro);
            return { balance, sub };
        }
        await this.ensureProfileExists(runner, userId);
        await runner.query(`INSERT INTO public.user_usage_balances (user_id, daily_date_ist)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO NOTHING;`, [userId, todayIst]);
        const balRes = await runner.query(`SELECT * FROM public.user_usage_balances WHERE user_id = $1 FOR UPDATE;`, [userId]);
        const rawBal = balRes.rows[0];
        const balance = {
            user_id: rawBal.user_id,
            effective_tier: rawBal.effective_tier,
            billing_cycle: rawBal.billing_cycle,
            active_subscription_id: rawBal.active_subscription_id,
            has_used_starter: Boolean(rawBal.has_used_starter),
            has_ever_subscribed: Boolean(rawBal.has_ever_subscribed),
            onboarding_call_seconds_used: Number(rawBal.onboarding_call_seconds_used || 0),
            daily_date_ist: rawBal.daily_date_ist,
            daily_food_scans_used: Number(rawBal.daily_food_scans_used || 0),
            daily_coach_chats_used: Number(rawBal.daily_coach_chats_used || 0),
            daily_call_seconds_used: Number(rawBal.daily_call_seconds_used || 0),
            monthly_call_seconds_remaining: Number(rawBal.monthly_call_seconds_remaining || 0),
            monthly_reset_at: rawBal.monthly_reset_at ? new Date(rawBal.monthly_reset_at).toISOString() : null,
            topup_call_seconds_remaining: Number(rawBal.topup_call_seconds_remaining || 0),
        };
        let sub = null;
        if (balance.active_subscription_id) {
            const subRes = await runner.query(`SELECT * FROM public.user_subscriptions WHERE id = $1 LIMIT 1;`, [balance.active_subscription_id]);
            if (subRes.rows[0]) {
                const s = subRes.rows[0];
                sub = {
                    ...s,
                    start_time: new Date(s.start_time).toISOString(),
                    current_period_start: new Date(s.current_period_start).toISOString(),
                    current_period_end: new Date(s.current_period_end).toISOString(),
                    billing_anchor_at: new Date(s.billing_anchor_at).toISOString(),
                    monthly_reset_at: s.monthly_reset_at ? new Date(s.monthly_reset_at).toISOString() : null,
                    canceled_at: s.canceled_at ? new Date(s.canceled_at).toISOString() : null,
                    revoked_at: s.revoked_at ? new Date(s.revoked_at).toISOString() : null,
                    updated_at: new Date(s.updated_at).toISOString(),
                };
            }
        }
        const isCompedPro = await this.resolveCompedPro(runner, userId);
        const { changedBal, changedSub } = this.applyRolloversInPlace(balance, sub, now, todayIst, isCompedPro);
        if (changedSub && sub) {
            await runner.query(`UPDATE public.user_subscriptions
         SET status = $1, monthly_reset_at = $2, updated_at = NOW()
         WHERE id = $3;`, [sub.status, sub.monthly_reset_at, sub.id]);
        }
        if (changedBal) {
            await runner.query(`UPDATE public.user_usage_balances
         SET effective_tier = $1,
             billing_cycle = $2,
             active_subscription_id = $3,
             daily_date_ist = $4,
             daily_food_scans_used = $5,
             daily_coach_chats_used = $6,
             daily_call_seconds_used = $7,
             monthly_call_seconds_remaining = $8,
             monthly_reset_at = $9,
             updated_at = NOW()
         WHERE user_id = $10;`, [
                balance.effective_tier,
                balance.billing_cycle,
                balance.active_subscription_id,
                balance.daily_date_ist,
                balance.daily_food_scans_used,
                balance.daily_coach_chats_used,
                balance.daily_call_seconds_used,
                balance.monthly_call_seconds_remaining,
                balance.monthly_reset_at,
                userId,
            ]);
        }
        return { balance, sub };
    }
    static applyRolloversInPlace(balance, sub, now, todayIst, isCompedPro = false) {
        let changedBal = false;
        let changedSub = false;
        // 0. Comped Pro member (e.g. developer test account): keep active Pro monthly without needing a Play receipt
        if (isCompedPro && !sub) {
            const nextReset = addCalendarMonthsPreservingDay(now, 1);
            if (balance.effective_tier !== 'pro') {
                balance.effective_tier = 'pro';
                balance.billing_cycle = 'monthly';
                balance.has_ever_subscribed = true;
                balance.monthly_call_seconds_remaining = exports.PLAN_SPECS.pro.callSecondsPerMonth || 4500;
                balance.monthly_reset_at = nextReset.toISOString();
                changedBal = true;
            }
            else if (balance.monthly_reset_at && now.getTime() >= new Date(balance.monthly_reset_at).getTime()) {
                balance.monthly_call_seconds_remaining = exports.PLAN_SPECS.pro.callSecondsPerMonth || 4500;
                balance.monthly_reset_at = nextReset.toISOString();
                changedBal = true;
            }
            else if (!balance.monthly_reset_at) {
                balance.monthly_reset_at = nextReset.toISOString();
                changedBal = true;
            }
            if (balance.daily_date_ist !== todayIst) {
                balance.daily_date_ist = todayIst;
                balance.daily_food_scans_used = 0;
                balance.daily_coach_chats_used = 0;
                balance.daily_call_seconds_used = 0;
                changedBal = true;
            }
            return { changedBal, changedSub };
        }
        // 1. Check period expiration (unless Play still says in_grace_period within its expiryTime)
        if (sub) {
            const periodEnd = new Date(sub.current_period_end);
            if (statusGrantsAccess(sub.status) && now.getTime() >= periodEnd.getTime()) {
                sub.status = 'expired';
                changedSub = true;
                balance.effective_tier = 'free';
                balance.billing_cycle = 'none';
                balance.monthly_call_seconds_remaining = 0;
                balance.monthly_reset_at = null;
                changedBal = true;
            }
            else if (!statusGrantsAccess(sub.status) && balance.effective_tier !== 'free') {
                balance.effective_tier = 'free';
                balance.billing_cycle = 'none';
                balance.monthly_call_seconds_remaining = 0;
                balance.monthly_reset_at = null;
                changedBal = true;
            }
            else if (statusGrantsAccess(sub.status) &&
                (balance.effective_tier === 'plus' || balance.effective_tier === 'pro')) {
                const anchorDate = new Date(sub.billing_anchor_at || sub.start_time || sub.current_period_start);
                const currentReset = balance.monthly_reset_at ? new Date(balance.monthly_reset_at) : null;
                const { nextResetAt, didRoll } = advanceMonthlyResetCursor(anchorDate, currentReset, periodEnd, now);
                if (didRoll) {
                    balance.monthly_call_seconds_remaining = exports.PLAN_SPECS[balance.effective_tier].callSecondsPerMonth || 0;
                    balance.monthly_reset_at = nextResetAt.toISOString();
                    sub.monthly_reset_at = balance.monthly_reset_at;
                    changedBal = true;
                    changedSub = true;
                }
                else if (!balance.monthly_reset_at) {
                    balance.monthly_reset_at = nextResetAt.toISOString();
                    sub.monthly_reset_at = balance.monthly_reset_at;
                    changedBal = true;
                    changedSub = true;
                }
            }
        }
        else if (balance.effective_tier !== 'free') {
            balance.effective_tier = 'free';
            balance.billing_cycle = 'none';
            balance.monthly_call_seconds_remaining = 0;
            balance.monthly_reset_at = null;
            changedBal = true;
        }
        // 2. IST Midnight daily counter reset
        if (balance.daily_date_ist !== todayIst) {
            balance.daily_date_ist = todayIst;
            balance.daily_food_scans_used = 0;
            balance.daily_coach_chats_used = 0;
            balance.daily_call_seconds_used = 0;
            changedBal = true;
        }
        return { changedBal, changedSub };
    }
    static async recordDailyAndPlatformUsage(runner, userId, usageDateIst, monthKeyIst, delta) {
        const dCalls = delta.callSeconds || 0;
        const dScans = delta.foodScans || 0;
        const dChats = delta.coachChats || 0;
        if (!runner) {
            const dmKey = `${userId}:${usageDateIst}`;
            const existingDm = memDailyMetrics.get(dmKey) || {
                user_id: userId,
                usage_date_ist: usageDateIst,
                call_seconds: 0,
                call_minutes: 0,
                food_scans: 0,
                coach_chats: 0,
            };
            existingDm.call_seconds = Math.max(0, existingDm.call_seconds + dCalls);
            existingDm.call_minutes = Math.round((existingDm.call_seconds / 60) * 100) / 100;
            existingDm.food_scans = Math.max(0, existingDm.food_scans + dScans);
            existingDm.coach_chats = Math.max(0, existingDm.coach_chats + dChats);
            memDailyMetrics.set(dmKey, existingDm);
            const pm = memPlatformMonths.get(monthKeyIst) || {
                month_key_ist: monthKeyIst,
                total_call_seconds: 0,
                total_food_scans: 0,
                total_coach_chats: 0,
                alert_2000m_sent_at: null,
            };
            pm.total_call_seconds = Math.max(0, pm.total_call_seconds + dCalls);
            pm.total_food_scans = Math.max(0, pm.total_food_scans + dScans);
            pm.total_coach_chats = Math.max(0, pm.total_coach_chats + dChats);
            const thresholdSeconds = index_js_1.config.billing.monthlyCallAlertMinutesThreshold * 60;
            let alertTriggered = false;
            if (pm.total_call_seconds >= thresholdSeconds && !pm.alert_2000m_sent_at) {
                pm.alert_2000m_sent_at = new Date().toISOString();
                alertTriggered = true;
                const alertObj = {
                    id: `alert_lk_${monthKeyIst}`,
                    alert_type: 'livekit_monthly_minutes_threshold',
                    month_key_ist: monthKeyIst,
                    severity: 'warning',
                    message: `Monthly LiveKit call volume reached ${Math.round((pm.total_call_seconds / 60) * 10) / 10} minutes (threshold ${index_js_1.config.billing.monthlyCallAlertMinutesThreshold} min). Free LiveKit tier is ~2,500 min/month.`,
                    created_at: pm.alert_2000m_sent_at,
                };
                memAlerts.push(alertObj);
                this.emitPlatformAlert(alertObj);
            }
            memPlatformMonths.set(monthKeyIst, pm);
            return {
                alertTriggered,
                monthlyTotalMinutes: Math.round((pm.total_call_seconds / 60) * 100) / 100,
            };
        }
        await runner.query(`INSERT INTO public.daily_usage_metrics (user_id, usage_date_ist, call_seconds, call_minutes, food_scans, coach_chats)
       VALUES ($1, $2::date, GREATEST(0, $3), ROUND((GREATEST(0, $3)::numeric / 60.0), 2), GREATEST(0, $4), GREATEST(0, $5))
       ON CONFLICT (user_id, usage_date_ist) DO UPDATE SET
         call_seconds = GREATEST(0, public.daily_usage_metrics.call_seconds + $3),
         call_minutes = ROUND((GREATEST(0, public.daily_usage_metrics.call_seconds + $3)::numeric / 60.0), 2),
         food_scans = GREATEST(0, public.daily_usage_metrics.food_scans + $4),
         coach_chats = GREATEST(0, public.daily_usage_metrics.coach_chats + $5),
         updated_at = NOW();`, [userId, usageDateIst, dCalls, dScans, dChats]);
        const pmRes = await runner.query(`INSERT INTO public.monthly_platform_usage (month_key_ist, total_call_seconds, total_food_scans, total_coach_chats)
       VALUES ($1, GREATEST(0, $2), GREATEST(0, $3), GREATEST(0, $4))
       ON CONFLICT (month_key_ist) DO UPDATE SET
         total_call_seconds = GREATEST(0, public.monthly_platform_usage.total_call_seconds + $2),
         total_food_scans = GREATEST(0, public.monthly_platform_usage.total_food_scans + $3),
         total_coach_chats = GREATEST(0, public.monthly_platform_usage.total_coach_chats + $4),
         updated_at = NOW()
       RETURNING total_call_seconds, alert_2000m_sent_at;`, [monthKeyIst, dCalls, dScans, dChats]);
        const totalSec = Number(pmRes.rows[0]?.total_call_seconds || 0);
        const thresholdSec = index_js_1.config.billing.monthlyCallAlertMinutesThreshold * 60;
        let alertTriggered = false;
        if (totalSec >= thresholdSec && !pmRes.rows[0]?.alert_2000m_sent_at) {
            const claimRes = await runner.query(`UPDATE public.monthly_platform_usage
         SET alert_2000m_sent_at = NOW()
         WHERE month_key_ist = $1 AND alert_2000m_sent_at IS NULL
         RETURNING total_call_seconds, alert_2000m_sent_at;`, [monthKeyIst]);
            if (claimRes.rows.length > 0) {
                alertTriggered = true;
                const mins = Math.round((totalSec / 60) * 10) / 10;
                const message = `Monthly LiveKit call usage reached ${mins} minutes in ${monthKeyIst} (threshold ${index_js_1.config.billing.monthlyCallAlertMinutesThreshold} min; LiveKit free tier is ~2,500 min/month).`;
                await runner.query(`INSERT INTO public.system_alerts (id, alert_type, month_key_ist, severity, message, metadata)
           VALUES ($1, 'livekit_monthly_minutes_threshold', $2, 'warning', $3, $4::jsonb)
           ON CONFLICT (id) DO NOTHING;`, [
                    `alert_lk_${monthKeyIst}`,
                    monthKeyIst,
                    message,
                    JSON.stringify({ totalCallSeconds: totalSec, totalCallMinutes: mins }),
                ]);
                this.emitPlatformAlert({
                    id: `alert_lk_${monthKeyIst}`,
                    alert_type: 'livekit_monthly_minutes_threshold',
                    month_key_ist: monthKeyIst,
                    message,
                    totalCallMinutes: mins,
                });
            }
        }
        return {
            alertTriggered,
            monthlyTotalMinutes: Math.round((totalSec / 60) * 100) / 100,
        };
    }
    static emitPlatformAlert(alert) {
        console.warn(`[USAGE ALERT] ⚠️ ${alert.message}`);
        const webhookUrl = index_js_1.config.billing.alertWebhookUrl.trim();
        if (webhookUrl) {
            fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(alert),
            }).catch(() => { });
        }
    }
    static async getUsageSnapshot(userId, now = new Date()) {
        try {
            return await this.runWithUserTx(userId, async ({ pool }) => {
                const { balance, sub } = await this.lockAndSyncUserState(pool, userId, now);
                return this.buildSnapshot({ userId, balance, sub, now });
            });
        }
        catch (err) {
            if (this.isMissingTableError(err)) {
                if (!warnedMissingTables) {
                    warnedMissingTables = true;
                    console.warn('[SubscriptionService] Billing tables (migration 025) not yet applied; serving safe defaults.');
                }
                const isCompedPro = await this.resolveCompedPro(supabaseClient_js_1.SupabaseDb.getPool(), userId).catch(() => false);
                const { balance, sub } = await this.lockAndSyncUserState(null, userId, now);
                if (isCompedPro) {
                    this.applyRolloversInPlace(balance, sub, now, getIstDateString(now), true);
                }
                return this.buildSnapshot({ userId, balance, sub, now });
            }
            throw err;
        }
    }
    static async reserveFoodScan(userId, now = new Date()) {
        try {
            return await this.runWithUserTx(userId, async ({ pool }) => {
                const { balance, sub } = await this.lockAndSyncUserState(pool, userId, now);
                const spec = exports.PLAN_SPECS[balance.effective_tier];
                const todayIst = balance.daily_date_ist;
                const monthKeyIst = getIstMonthKey(now);
                if (balance.daily_food_scans_used >= spec.foodScansPerDay) {
                    const snapshot = this.buildSnapshot({ userId, balance, sub, now });
                    return {
                        allowed: false,
                        limitType: 'food_scans',
                        resetsAt: snapshot.scans.resetsAt,
                        message: `Daily food scan limit (${spec.foodScansPerDay}/day) reached for your ${spec.name} plan. Resets at midnight IST.`,
                        snapshot,
                        usageDateIst: todayIst,
                    };
                }
                balance.daily_food_scans_used += 1;
                if (pool) {
                    await pool.query(`UPDATE public.user_usage_balances
             SET daily_food_scans_used = $1, updated_at = NOW()
             WHERE user_id = $2;`, [balance.daily_food_scans_used, userId]);
                }
                await this.recordDailyAndPlatformUsage(pool, userId, todayIst, monthKeyIst, { foodScans: 1 });
                const snapshot = this.buildSnapshot({ userId, balance, sub, now });
                return { allowed: true, snapshot, usageDateIst: todayIst };
            });
        }
        catch (err) {
            if (this.isMissingTableError(err)) {
                const snapshot = await this.getUsageSnapshot(userId, now);
                return { allowed: true, snapshot, usageDateIst: getIstDateString(now) };
            }
            throw err;
        }
    }
    static async refundFoodScan(userId, usageDateIst, now = new Date()) {
        try {
            await this.runWithUserTx(userId, async ({ pool }) => {
                const { balance } = await this.lockAndSyncUserState(pool, userId, now);
                const targetDate = usageDateIst || balance.daily_date_ist;
                if (balance.daily_date_ist === targetDate && balance.daily_food_scans_used > 0) {
                    balance.daily_food_scans_used -= 1;
                    if (pool) {
                        await pool.query(`UPDATE public.user_usage_balances
               SET daily_food_scans_used = GREATEST(0, daily_food_scans_used - 1), updated_at = NOW()
               WHERE user_id = $1;`, [userId]);
                    }
                }
                await this.recordDailyAndPlatformUsage(pool, userId, targetDate, targetDate.slice(0, 7), {
                    foodScans: -1,
                });
            });
        }
        catch (err) {
            if (!this.isMissingTableError(err)) {
                console.warn('[SubscriptionService.refundFoodScan] warning:', err.message);
            }
        }
    }
    static async reserveCoachChat(userId, options = {}) {
        const now = options.now || new Date();
        try {
            return await this.runWithUserTx(userId, async ({ pool }) => {
                const { balance, sub } = await this.lockAndSyncUserState(pool, userId, now);
                const todayIst = balance.daily_date_ist;
                const monthKeyIst = getIstMonthKey(now);
                if (options.isOnboardingTextFallback) {
                    const snapshot = this.buildSnapshot({ userId, balance, sub, now });
                    return { allowed: true, snapshot, usageDateIst: todayIst };
                }
                const spec = exports.PLAN_SPECS[balance.effective_tier];
                if (balance.daily_coach_chats_used >= spec.coachChatsPerDay) {
                    const snapshot = this.buildSnapshot({ userId, balance, sub, now });
                    return {
                        allowed: false,
                        limitType: 'coach_chats',
                        resetsAt: snapshot.chats.resetsAt,
                        message: `Daily Coach Mack chat limit (${spec.coachChatsPerDay}/day) reached for your ${spec.name} plan. Resets at midnight IST.`,
                        snapshot,
                        usageDateIst: todayIst,
                    };
                }
                balance.daily_coach_chats_used += 1;
                if (pool) {
                    await pool.query(`UPDATE public.user_usage_balances
             SET daily_coach_chats_used = $1, updated_at = NOW()
             WHERE user_id = $2;`, [balance.daily_coach_chats_used, userId]);
                }
                await this.recordDailyAndPlatformUsage(pool, userId, todayIst, monthKeyIst, { coachChats: 1 });
                const snapshot = this.buildSnapshot({ userId, balance, sub, now });
                return { allowed: true, snapshot, usageDateIst: todayIst };
            });
        }
        catch (err) {
            if (this.isMissingTableError(err)) {
                const snapshot = await this.getUsageSnapshot(userId, now);
                return { allowed: true, snapshot, usageDateIst: getIstDateString(now) };
            }
            throw err;
        }
    }
    static async refundCoachChat(userId, usageDateIst, now = new Date()) {
        try {
            await this.runWithUserTx(userId, async ({ pool }) => {
                const { balance } = await this.lockAndSyncUserState(pool, userId, now);
                const targetDate = usageDateIst || balance.daily_date_ist;
                if (balance.daily_date_ist === targetDate && balance.daily_coach_chats_used > 0) {
                    balance.daily_coach_chats_used -= 1;
                    if (pool) {
                        await pool.query(`UPDATE public.user_usage_balances
               SET daily_coach_chats_used = GREATEST(0, daily_coach_chats_used - 1), updated_at = NOW()
               WHERE user_id = $1;`, [userId]);
                    }
                }
                await this.recordDailyAndPlatformUsage(pool, userId, targetDate, targetDate.slice(0, 7), {
                    coachChats: -1,
                });
            });
        }
        catch (err) {
            if (!this.isMissingTableError(err)) {
                console.warn('[SubscriptionService.refundCoachChat] warning:', err.message);
            }
        }
    }
    static async authorizeCall(userId, options = {}) {
        const now = options.now || new Date();
        const isOnboarding = Boolean(options.isOnboarding);
        try {
            return await this.runWithUserTx(userId, async ({ pool }) => {
                const { balance, sub } = await this.lockAndSyncUserState(pool, userId, now);
                const snapshot = this.buildSnapshot({ userId, balance, sub, now });
                if (isOnboarding) {
                    const remainingOnb = snapshot.calls.onboardingRemainingSeconds;
                    if (remainingOnb <= 0) {
                        return {
                            allowed: false,
                            isOnboarding: true,
                            limitType: 'onboarding_minutes',
                            canFinishInChat: true,
                            resetsAt: null,
                            maxCallSeconds: 0,
                            remainingSeconds: 0,
                            message: 'Your 5 minutes of free onboarding call time are complete. You can finish any remaining questions in Coach Chat!',
                            snapshot,
                            usageDateIst: balance.daily_date_ist,
                        };
                    }
                    const maxCallSeconds = Math.min(remainingOnb, exports.MAX_SINGLE_CALL_SECONDS);
                    return {
                        allowed: true,
                        isOnboarding: true,
                        maxCallSeconds,
                        remainingSeconds: remainingOnb,
                        snapshot,
                        usageDateIst: balance.daily_date_ist,
                    };
                }
                const remainingSec = snapshot.calls.remainingSeconds;
                if (remainingSec <= 0) {
                    const msg = snapshot.planTier === 'free'
                        ? 'Free plan only includes onboarding call minutes. Upgrade to Starter, Plus, or Pro to call Coach Mack.'
                        : snapshot.planTier === 'starter'
                            ? 'Daily 5-minute call limit reached on Starter. Resets at midnight IST or upgrade to Plus/Pro.'
                            : 'You have used all call minutes for this billing cycle. Top up +30 minutes or upgrade to Pro.';
                    return {
                        allowed: false,
                        isOnboarding: false,
                        limitType: 'call_minutes',
                        resetsAt: snapshot.calls.resetsAt,
                        maxCallSeconds: 0,
                        remainingSeconds: 0,
                        message: msg,
                        snapshot,
                        usageDateIst: balance.daily_date_ist,
                    };
                }
                // If Starter expires before 480s elapses, keep call cap bounded nicely (still enforce max 480s)
                const maxCallSeconds = Math.min(remainingSec, exports.MAX_SINGLE_CALL_SECONDS);
                return {
                    allowed: true,
                    isOnboarding: false,
                    maxCallSeconds,
                    remainingSeconds: remainingSec,
                    snapshot,
                    usageDateIst: balance.daily_date_ist,
                };
            });
        }
        catch (err) {
            if (this.isMissingTableError(err)) {
                const snapshot = await this.getUsageSnapshot(userId, now);
                return {
                    allowed: true,
                    isOnboarding,
                    maxCallSeconds: isOnboarding ? exports.ONBOARDING_TOTAL_SECONDS : exports.MAX_SINGLE_CALL_SECONDS,
                    remainingSeconds: isOnboarding ? exports.ONBOARDING_TOTAL_SECONDS : exports.MAX_SINGLE_CALL_SECONDS,
                    snapshot,
                    usageDateIst: getIstDateString(now),
                };
            }
            throw err;
        }
    }
    static async finalizeCallCharge(params) {
        const now = params.now || new Date();
        const { callId, userId, isOnboarding } = params;
        let rawDuration = 0;
        if (typeof params.durationSecondsOverride === 'number' && !isNaN(params.durationSecondsOverride)) {
            rawDuration = Math.max(0, Math.round(params.durationSecondsOverride));
        }
        else if (params.startedAt) {
            const startMs = new Date(params.startedAt).getTime();
            const endMs = params.endedAt ? new Date(params.endedAt).getTime() : now.getTime();
            if (!isNaN(startMs) && !isNaN(endMs) && endMs >= startMs) {
                rawDuration = Math.round((endMs - startMs) / 1000);
            }
        }
        const durationSeconds = Math.max(0, rawDuration);
        try {
            return await this.runWithUserTx(userId, async ({ pool }) => {
                const { balance, sub } = await this.lockAndSyncUserState(pool, userId, now);
                // Idempotent guard: a single callId is NEVER billed twice (across disconnect/endCall/reconcile)
                if (!pool) {
                    const prev = memCallCharges.get(callId);
                    if (prev) {
                        return {
                            ...prev,
                            alreadyCharged: true,
                            snapshot: this.buildSnapshot({ userId, balance, sub, now }),
                        };
                    }
                }
                else {
                    const existingCharge = await pool.query(`SELECT * FROM public.call_usage_charges WHERE call_id = $1 LIMIT 1;`, [callId]);
                    if (existingCharge.rows.length > 0) {
                        const c = existingCharge.rows[0];
                        return {
                            alreadyCharged: true,
                            durationSeconds: Number(c.duration_seconds || 0),
                            onboardingSecondsDeducted: Number(c.onboarding_seconds_deducted || 0),
                            dailySecondsDeducted: Number(c.daily_seconds_deducted || 0),
                            monthlySecondsDeducted: Number(c.monthly_seconds_deducted || 0),
                            topupSecondsDeducted: Number(c.topup_seconds_deducted || 0),
                            alertTriggeredThisCall: false,
                            monthlyPlatformMinutes: 0,
                            snapshot: this.buildSnapshot({ userId, balance, sub, now }),
                        };
                    }
                }
                let onboardingDeducted = 0;
                let dailyDeducted = 0;
                let monthlyDeducted = 0;
                let topupDeducted = 0;
                if (durationSeconds > 0) {
                    if (isOnboarding) {
                        const availOnb = Math.max(0, exports.ONBOARDING_TOTAL_SECONDS - balance.onboarding_call_seconds_used);
                        onboardingDeducted = Math.min(durationSeconds, availOnb);
                        balance.onboarding_call_seconds_used += onboardingDeducted;
                    }
                    else if (balance.effective_tier === 'starter') {
                        const availDaily = Math.max(0, (exports.PLAN_SPECS.starter.callSecondsPerDay || 0) - balance.daily_call_seconds_used);
                        dailyDeducted = Math.min(durationSeconds, availDaily);
                        balance.daily_call_seconds_used += dailyDeducted;
                    }
                    else if (balance.effective_tier === 'plus' || balance.effective_tier === 'pro') {
                        // Rule: Use monthly minutes FIRST, then carried-over Top-up minutes
                        monthlyDeducted = Math.min(durationSeconds, Math.max(0, balance.monthly_call_seconds_remaining));
                        balance.monthly_call_seconds_remaining = Math.max(0, balance.monthly_call_seconds_remaining - monthlyDeducted);
                        const leftover = durationSeconds - monthlyDeducted;
                        if (leftover > 0) {
                            topupDeducted = Math.min(leftover, Math.max(0, balance.topup_call_seconds_remaining));
                            balance.topup_call_seconds_remaining = Math.max(0, balance.topup_call_seconds_remaining - topupDeducted);
                        }
                    }
                }
                const usageDateIst = balance.daily_date_ist;
                const monthKeyIst = getIstMonthKey(now);
                if (pool) {
                    await pool.query(`UPDATE public.user_usage_balances
             SET onboarding_call_seconds_used = $1,
                 daily_call_seconds_used = $2,
                 monthly_call_seconds_remaining = $3,
                 topup_call_seconds_remaining = $4,
                 updated_at = NOW()
             WHERE user_id = $5;`, [
                        balance.onboarding_call_seconds_used,
                        balance.daily_call_seconds_used,
                        balance.monthly_call_seconds_remaining,
                        balance.topup_call_seconds_remaining,
                        userId,
                    ]);
                    await pool.query(`INSERT INTO public.call_usage_charges (
               call_id, user_id, is_onboarding, plan_tier_at_start, duration_seconds,
               onboarding_seconds_deducted, daily_seconds_deducted, monthly_seconds_deducted,
               topup_seconds_deducted, usage_date_ist, month_key_ist, end_reason
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             ON CONFLICT (call_id) DO NOTHING;`, [
                        callId,
                        userId,
                        isOnboarding,
                        balance.effective_tier,
                        durationSeconds,
                        onboardingDeducted,
                        dailyDeducted,
                        monthlyDeducted,
                        topupDeducted,
                        usageDateIst,
                        monthKeyIst,
                        params.endReason || 'completed',
                    ]);
                }
                const telemetry = await this.recordDailyAndPlatformUsage(pool, userId, usageDateIst, monthKeyIst, {
                    callSeconds: durationSeconds,
                });
                const snapshot = this.buildSnapshot({ userId, balance, sub, now });
                const result = {
                    alreadyCharged: false,
                    durationSeconds,
                    onboardingSecondsDeducted: onboardingDeducted,
                    dailySecondsDeducted: dailyDeducted,
                    monthlySecondsDeducted: monthlyDeducted,
                    topupSecondsDeducted: topupDeducted,
                    alertTriggeredThisCall: telemetry.alertTriggered,
                    monthlyPlatformMinutes: telemetry.monthlyTotalMinutes,
                    snapshot,
                };
                if (!pool) {
                    memCallCharges.set(callId, { ...result, callId, userId });
                }
                return result;
            });
        }
        catch (err) {
            if (this.isMissingTableError(err)) {
                const snapshot = await this.getUsageSnapshot(userId, now);
                return {
                    alreadyCharged: false,
                    durationSeconds,
                    onboardingSecondsDeducted: 0,
                    dailySecondsDeducted: 0,
                    monthlySecondsDeducted: 0,
                    topupSecondsDeducted: 0,
                    alertTriggeredThisCall: false,
                    monthlyPlatformMinutes: 0,
                    snapshot,
                };
            }
            throw err;
        }
    }
    static async verifyAndApplyPlaySubscription(params) {
        const now = params.now || new Date();
        const { userId, purchaseToken } = params;
        const playData = params.playStateOverride || (await googlePlayService_js_1.GooglePlayService.verifySubscriptionV2(purchaseToken));
        const lineItem = playData.lineItems?.[0];
        const productId = lineItem?.productId || params.productIdHint || index_js_1.config.billing.products.plusSubscriptionId;
        const basePlanId = lineItem?.offerDetails?.basePlanId || params.basePlanIdHint || null;
        const offerId = lineItem?.offerDetails?.offerId || params.offerIdHint || null;
        const startMs = playData.startTime ? new Date(playData.startTime).getTime() : now.getTime();
        const expiryMs = lineItem?.expiryTime ? new Date(lineItem.expiryTime).getTime() : now.getTime() + 30 * DAY_MS;
        const { planTier, billingCycle, isStarterIntro } = resolveTierFromPlayLineItem({
            productId,
            basePlanId,
            offerId,
            startTimeMs: startMs,
            expiryTimeMs: expiryMs,
            notificationType: params.notificationType,
            nowMs: now.getTime(),
        });
        const mappedStatus = mapPlayStateToStatus(playData.subscriptionState, playData.canceledStateContext);
        const grantsAccess = statusGrantsAccess(mappedStatus) && expiryMs > now.getTime();
        const autoRenewing = Boolean(lineItem?.autoRenewingPlan?.autoRenewEnabled ?? (mappedStatus === 'active'));
        const applyResult = await this.runWithUserTx(userId, async ({ pool }) => {
            const { balance, sub: currentSub } = await this.lockAndSyncUserState(pool, userId, now);
            // Lookup existing subscription row for this token or linkedPurchaseToken
            let existingSub = null;
            if (!pool) {
                const subId = memSubIdByToken.get(purchaseToken);
                if (subId)
                    existingSub = memSubscriptionsById.get(subId) || null;
            }
            else {
                const r = await pool.query(`SELECT * FROM public.user_subscriptions WHERE purchase_token = $1 LIMIT 1;`, [purchaseToken]);
                if (r.rows[0])
                    existingSub = r.rows[0];
            }
            // Starter rules: New subscribers only, ONCE per user (both Play eligibility & server check)
            const isSameStarterToken = existingSub && existingSub.purchase_token === purchaseToken && existingSub.is_starter_intro;
            if (isStarterIntro && !isSameStarterToken && (balance.has_used_starter || balance.has_ever_subscribed)) {
                const snapshot = this.buildSnapshot({ userId, balance, sub: currentSub, now });
                return {
                    success: false,
                    needAck: false,
                    errorCode: 'STARTER_ALREADY_USED',
                    errorMessage: 'The ₹39 Starter 3-day offer is strictly for new subscribers once per account.',
                    snapshot,
                };
            }
            // Supersede linked purchase token (plan upgrade/downgrade)
            if (playData.linkedPurchaseToken) {
                if (!pool) {
                    const oldId = memSubIdByToken.get(playData.linkedPurchaseToken);
                    if (oldId && memSubscriptionsById.has(oldId)) {
                        memSubscriptionsById.get(oldId).status = 'superseded';
                    }
                }
                else {
                    await pool.query(`UPDATE public.user_subscriptions
             SET status = 'superseded', auto_renewing = FALSE, updated_at = NOW()
             WHERE purchase_token = $1 AND user_id = $2;`, [playData.linkedPurchaseToken, userId]);
                }
            }
            const subId = existingSub?.id || `sub_${crypto_1.default.createHash('sha256').update(purchaseToken).digest('hex').slice(0, 20)}`;
            const isNewPeriodOrTierUpgrade = !existingSub ||
                existingSub.plan_tier !== planTier ||
                new Date(existingSub.current_period_end).getTime() < expiryMs ||
                params.notificationType === 2 ||
                params.notificationType === 1 ||
                params.notificationType === 7;
            const anchorIso = existingSub?.billing_anchor_at
                ? new Date(existingSub.billing_anchor_at).toISOString()
                : new Date(startMs).toISOString();
            const firstResetDate = addCalendarMonthsPreservingDay(anchorIso, 1);
            const newSubRow = {
                id: subId,
                user_id: userId,
                product_id: productId,
                base_plan_id: basePlanId,
                offer_id: offerId,
                plan_tier: planTier,
                billing_cycle: billingCycle,
                status: mappedStatus,
                is_starter_intro: isStarterIntro,
                auto_renewing: autoRenewing,
                purchase_token: purchaseToken,
                linked_purchase_token: playData.linkedPurchaseToken || null,
                latest_order_id: playData.latestOrderId || existingSub?.latest_order_id || null,
                acknowledgement_state: playData.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED'
                    ? 'acknowledged'
                    : existingSub?.acknowledgement_state || 'pending',
                start_time: new Date(startMs).toISOString(),
                current_period_start: existingSub?.current_period_start || new Date(startMs).toISOString(),
                current_period_end: new Date(expiryMs).toISOString(),
                billing_anchor_at: anchorIso,
                monthly_reset_at: planTier === 'starter' ? null : firstResetDate.toISOString(),
                canceled_at: mappedStatus === 'canceled' ? existingSub?.canceled_at || now.toISOString() : existingSub?.canceled_at || null,
                revoked_at: mappedStatus === 'revoked' ? now.toISOString() : existingSub?.revoked_at || null,
                raw_play_state: playData,
                updated_at: now.toISOString(),
            };
            if (grantsAccess) {
                balance.effective_tier = planTier;
                balance.billing_cycle = billingCycle;
                balance.active_subscription_id = subId;
                balance.has_ever_subscribed = true;
                if (isStarterIntro)
                    balance.has_used_starter = true;
                if (planTier === 'plus' || planTier === 'pro') {
                    if (isNewPeriodOrTierUpgrade) {
                        balance.monthly_call_seconds_remaining = exports.PLAN_SPECS[planTier].callSecondsPerMonth || 0;
                        balance.monthly_reset_at = newSubRow.monthly_reset_at;
                    }
                }
                else {
                    balance.monthly_call_seconds_remaining = 0;
                    balance.monthly_reset_at = null;
                }
            }
            else {
                // Suspended (on_hold / paused), expired, or revoked/refunded -> downgrade immediately
                balance.effective_tier = 'free';
                balance.billing_cycle = 'none';
                if (mappedStatus === 'revoked' || mappedStatus === 'expired') {
                    balance.monthly_call_seconds_remaining = 0;
                    balance.monthly_reset_at = null;
                }
                if (isStarterIntro)
                    balance.has_used_starter = true;
                balance.has_ever_subscribed = true;
            }
            if (!pool) {
                memSubscriptionsById.set(subId, newSubRow);
                memSubIdByToken.set(purchaseToken, subId);
                memBalances.set(userId, balance);
            }
            else {
                await pool.query(`INSERT INTO public.user_subscriptions (
             id, user_id, provider, product_id, base_plan_id, offer_id, plan_tier, billing_cycle,
             status, is_starter_intro, auto_renewing, purchase_token, linked_purchase_token,
             latest_order_id, acknowledgement_state, start_time, current_period_start,
             current_period_end, billing_anchor_at, monthly_reset_at, canceled_at, revoked_at,
             raw_play_state, updated_at
           ) VALUES (
             $1, $2, 'google_play', $3, $4, $5, $6, $7,
             $8, $9, $10, $11, $12,
             $13, $14, $15::timestamptz, $16::timestamptz,
             $17::timestamptz, $18::timestamptz, $19::timestamptz, $20::timestamptz, $21::timestamptz,
             $22::jsonb, NOW()
           )
           ON CONFLICT (purchase_token) DO UPDATE SET
             product_id = EXCLUDED.product_id,
             base_plan_id = EXCLUDED.base_plan_id,
             offer_id = EXCLUDED.offer_id,
             plan_tier = EXCLUDED.plan_tier,
             billing_cycle = EXCLUDED.billing_cycle,
             status = EXCLUDED.status,
             is_starter_intro = EXCLUDED.is_starter_intro,
             auto_renewing = EXCLUDED.auto_renewing,
             linked_purchase_token = COALESCE(EXCLUDED.linked_purchase_token, public.user_subscriptions.linked_purchase_token),
             latest_order_id = COALESCE(EXCLUDED.latest_order_id, public.user_subscriptions.latest_order_id),
             acknowledgement_state = CASE
               WHEN public.user_subscriptions.acknowledgement_state = 'acknowledged' THEN 'acknowledged'
               ELSE EXCLUDED.acknowledgement_state
             END,
             current_period_end = EXCLUDED.current_period_end,
             monthly_reset_at = EXCLUDED.monthly_reset_at,
             canceled_at = COALESCE(EXCLUDED.canceled_at, public.user_subscriptions.canceled_at),
             revoked_at = COALESCE(EXCLUDED.revoked_at, public.user_subscriptions.revoked_at),
             raw_play_state = EXCLUDED.raw_play_state,
             updated_at = NOW();`, [
                    subId,
                    userId,
                    productId,
                    basePlanId,
                    offerId,
                    planTier,
                    billingCycle,
                    mappedStatus,
                    isStarterIntro,
                    autoRenewing,
                    purchaseToken,
                    playData.linkedPurchaseToken || null,
                    playData.latestOrderId || null,
                    newSubRow.acknowledgement_state,
                    newSubRow.start_time,
                    newSubRow.current_period_start,
                    newSubRow.current_period_end,
                    newSubRow.billing_anchor_at,
                    newSubRow.monthly_reset_at,
                    newSubRow.canceled_at,
                    newSubRow.revoked_at,
                    JSON.stringify(playData),
                ]);
                await pool.query(`UPDATE public.user_usage_balances
           SET effective_tier = $1,
               billing_cycle = $2,
               active_subscription_id = $3,
               has_used_starter = $4,
               has_ever_subscribed = $5,
               monthly_call_seconds_remaining = $6,
               monthly_reset_at = $7,
               updated_at = NOW()
           WHERE user_id = $8;`, [
                    balance.effective_tier,
                    balance.billing_cycle,
                    balance.active_subscription_id,
                    balance.has_used_starter,
                    balance.has_ever_subscribed,
                    balance.monthly_call_seconds_remaining,
                    balance.monthly_reset_at,
                    userId,
                ]);
                if (params.eventKey) {
                    await pool.query(`INSERT INTO public.play_billing_events (
               event_key, user_id, event_type, notification_type, product_id, purchase_token, order_id, payload
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
             ON CONFLICT (event_key) DO NOTHING;`, [
                        params.eventKey,
                        userId,
                        params.eventType || 'verify_sub',
                        params.notificationType ?? null,
                        productId,
                        purchaseToken,
                        playData.latestOrderId || null,
                        JSON.stringify(playData),
                    ]);
                }
            }
            const needAck = grantsAccess && newSubRow.acknowledgement_state !== 'acknowledged';
            const snapshot = this.buildSnapshot({ userId, balance, sub: newSubRow, now });
            return {
                success: true,
                needAck,
                subId,
                snapshot,
            };
        });
        if (applyResult.success && applyResult.needAck) {
            await googlePlayService_js_1.GooglePlayService.acknowledgeSubscription(productId, purchaseToken);
            await this.markSubscriptionAcknowledged(purchaseToken);
        }
        return {
            success: applyResult.success,
            errorCode: applyResult.errorCode,
            errorMessage: applyResult.errorMessage,
            snapshot: applyResult.snapshot,
        };
    }
    static async markSubscriptionAcknowledged(purchaseToken) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            const subId = memSubIdByToken.get(purchaseToken);
            if (subId && memSubscriptionsById.has(subId)) {
                memSubscriptionsById.get(subId).acknowledgement_state = 'acknowledged';
            }
            return;
        }
        await pool.query(`UPDATE public.user_subscriptions
       SET acknowledgement_state = 'acknowledged', updated_at = NOW()
       WHERE purchase_token = $1;`, [purchaseToken]);
    }
    static async verifyAndApplyPlayTopup(params) {
        const now = params.now || new Date();
        const { userId, productId, purchaseToken } = params;
        const eventKey = `topup:${purchaseToken}`;
        if (productId !== index_js_1.config.billing.products.topupProductId) {
            const snapshot = await this.getUsageSnapshot(userId, now);
            return {
                success: false,
                errorCode: 'INVALID_TOPUP_PRODUCT',
                errorMessage: 'Unrecognized top-up product ID.',
                snapshot,
            };
        }
        // Check pre-flight eligibility + idempotency before consuming with Play
        const preCheck = await this.runWithUserTx(userId, async ({ pool }) => {
            const { balance, sub } = await this.lockAndSyncUserState(pool, userId, now);
            const snapshot = this.buildSnapshot({ userId, balance, sub, now });
            if (!pool) {
                if (memBillingEvents.has(eventKey)) {
                    return { status: 'already_granted', snapshot };
                }
            }
            else {
                const dup = await pool.query(`SELECT event_key FROM public.play_billing_events WHERE event_key = $1 LIMIT 1;`, [eventKey]);
                if (dup.rows.length > 0) {
                    return { status: 'already_granted', snapshot };
                }
            }
            if (balance.effective_tier !== 'plus' && balance.effective_tier !== 'pro') {
                return { status: 'not_eligible', snapshot };
            }
            return { status: 'eligible', snapshot };
        });
        if (preCheck.status === 'already_granted') {
            return { success: true, snapshot: preCheck.snapshot };
        }
        if (preCheck.status === 'not_eligible') {
            return {
                success: false,
                errorCode: 'TOPUP_REQUIRES_PLUS_OR_PRO',
                errorMessage: 'Call minute top-ups are only available for active Plus or Pro subscribers.',
                snapshot: preCheck.snapshot,
            };
        }
        const productPurchase = await googlePlayService_js_1.GooglePlayService.verifyOneTimeProduct(productId, purchaseToken);
        if (productPurchase.purchaseState !== 0) {
            const snapshot = await this.getUsageSnapshot(userId, now);
            return {
                success: false,
                errorCode: 'PURCHASE_NOT_COMPLETED',
                errorMessage: 'Google Play reports this purchase is pending or canceled.',
                snapshot,
            };
        }
        await googlePlayService_js_1.GooglePlayService.consumeOneTimeProduct(productId, purchaseToken);
        return this.runWithUserTx(userId, async ({ pool }) => {
            const { balance, sub } = await this.lockAndSyncUserState(pool, userId, now);
            if (pool) {
                const dup = await pool.query(`INSERT INTO public.play_billing_events (
             event_key, user_id, event_type, product_id, purchase_token, order_id, topup_seconds_granted, payload
           ) VALUES ($1, $2, 'verify_topup', $3, $4, $5, $6, $7::jsonb)
           ON CONFLICT (event_key) DO NOTHING
           RETURNING event_key;`, [
                    eventKey,
                    userId,
                    productId,
                    purchaseToken,
                    productPurchase.orderId || null,
                    exports.TOPUP_GRANT_SECONDS,
                    JSON.stringify(productPurchase),
                ]);
                if (dup.rows.length > 0) {
                    balance.topup_call_seconds_remaining += exports.TOPUP_GRANT_SECONDS;
                    await pool.query(`UPDATE public.user_usage_balances
             SET topup_call_seconds_remaining = topup_call_seconds_remaining + $1, updated_at = NOW()
             WHERE user_id = $2;`, [exports.TOPUP_GRANT_SECONDS, userId]);
                }
            }
            else if (!memBillingEvents.has(eventKey)) {
                memBillingEvents.set(eventKey, {
                    eventKey,
                    userId,
                    productId,
                    purchaseToken,
                    orderId: productPurchase.orderId || null,
                    topupSecondsGranted: exports.TOPUP_GRANT_SECONDS,
                });
                balance.topup_call_seconds_remaining += exports.TOPUP_GRANT_SECONDS;
                memBalances.set(userId, balance);
            }
            const snapshot = this.buildSnapshot({ userId, balance, sub, now });
            return { success: true, snapshot };
        });
    }
    static async handleRtdnNotification(params) {
        const now = params.now || new Date();
        const rawJson = Buffer.from(params.dataBase64, 'base64').toString('utf8');
        const payload = JSON.parse(rawJson);
        if (payload.testNotification) {
            return { processed: true, type: 'testNotification' };
        }
        const rtdnKey = params.messageId ? `rtdn:${params.messageId}` : null;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (rtdnKey) {
            if (!pool) {
                if (memBillingEvents.has(rtdnKey)) {
                    return { processed: true, type: 'duplicate', duplicate: true };
                }
                memBillingEvents.set(rtdnKey, payload);
            }
            else {
                const ins = await pool.query(`INSERT INTO public.play_billing_events (event_key, event_type, payload)
           VALUES ($1, 'rtdn', $2::jsonb)
           ON CONFLICT (event_key) DO NOTHING
           RETURNING event_key;`, [rtdnKey, JSON.stringify(payload)]);
                if (ins.rows.length === 0) {
                    return { processed: true, type: 'duplicate', duplicate: true };
                }
            }
        }
        if (payload.voidedPurchaseNotification) {
            const token = payload.voidedPurchaseNotification.purchaseToken;
            const orderId = payload.voidedPurchaseNotification.orderId;
            await this.revokeByVoidedPurchase({ purchaseToken: token, orderId, now });
            return { processed: true, type: 'voidedPurchaseNotification' };
        }
        if (payload.subscriptionNotification) {
            const { notificationType, purchaseToken, subscriptionId } = payload.subscriptionNotification;
            const userId = await this.findUserIdByPurchaseToken(purchaseToken);
            if (!userId) {
                return { processed: false, type: `subscriptionNotification:${notificationType}` };
            }
            // Notification type 12 = SUBSCRIPTION_REVOKED (immediate removal)
            if (notificationType === 12) {
                await this.revokeByVoidedPurchase({ purchaseToken, now });
                return { processed: true, type: 'SUBSCRIPTION_REVOKED' };
            }
            await this.verifyAndApplyPlaySubscription({
                userId,
                purchaseToken,
                productIdHint: subscriptionId,
                notificationType,
                eventType: 'rtdn',
                now,
            });
            return { processed: true, type: `subscriptionNotification:${notificationType}` };
        }
        if (payload.oneTimeProductNotification) {
            const { notificationType, purchaseToken, sku } = payload.oneTimeProductNotification;
            // Notification type 2 = ONE_TIME_PRODUCT_CANCELED
            if (notificationType === 2) {
                await this.revokeByVoidedPurchase({ purchaseToken, now });
                return { processed: true, type: 'ONE_TIME_PRODUCT_CANCELED' };
            }
            const userId = await this.findUserIdByPurchaseToken(purchaseToken);
            if (userId && notificationType === 1 && sku === index_js_1.config.billing.products.topupProductId) {
                await this.verifyAndApplyPlayTopup({ userId, productId: sku, purchaseToken, now });
            }
            return { processed: true, type: `oneTimeProductNotification:${notificationType}` };
        }
        return { processed: false, type: 'unknown' };
    }
    static async findUserIdByPurchaseToken(purchaseToken) {
        if (!purchaseToken)
            return null;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            const subId = memSubIdByToken.get(purchaseToken);
            if (subId && memSubscriptionsById.has(subId)) {
                return memSubscriptionsById.get(subId).user_id;
            }
            for (const ev of memBillingEvents.values()) {
                if (ev?.purchaseToken === purchaseToken && ev?.userId)
                    return ev.userId;
            }
            return null;
        }
        const r = await pool.query(`SELECT user_id FROM public.user_subscriptions WHERE purchase_token = $1 LIMIT 1;`, [purchaseToken]);
        if (r.rows[0]?.user_id)
            return r.rows[0].user_id;
        const e = await pool.query(`SELECT user_id FROM public.play_billing_events WHERE purchase_token = $1 AND user_id IS NOT NULL LIMIT 1;`, [purchaseToken]);
        return e.rows[0]?.user_id || null;
    }
    static async revokeByVoidedPurchase(params) {
        const now = params.now || new Date();
        const { purchaseToken, orderId } = params;
        if (!purchaseToken && !orderId)
            return { revoked: false };
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        let userId = null;
        let isTopupRefund = false;
        let topupGrantSec = 0;
        if (!pool) {
            if (purchaseToken && memSubIdByToken.has(purchaseToken)) {
                userId = memSubscriptionsById.get(memSubIdByToken.get(purchaseToken)).user_id;
            }
            else {
                for (const sub of memSubscriptionsById.values()) {
                    if (orderId && sub.latest_order_id === orderId) {
                        userId = sub.user_id;
                        break;
                    }
                }
            }
            if (!userId) {
                for (const ev of memBillingEvents.values()) {
                    if ((purchaseToken && ev?.purchaseToken === purchaseToken) ||
                        (orderId && ev?.orderId === orderId)) {
                        userId = ev.userId;
                        isTopupRefund = true;
                        topupGrantSec = ev.topupSecondsGranted || exports.TOPUP_GRANT_SECONDS;
                        break;
                    }
                }
            }
        }
        else {
            const subRes = await pool.query(`SELECT id, user_id FROM public.user_subscriptions
         WHERE ($1::text IS NOT NULL AND purchase_token = $1)
            OR ($2::text IS NOT NULL AND latest_order_id = $2)
         LIMIT 1;`, [purchaseToken || null, orderId || null]);
            if (subRes.rows[0]) {
                userId = subRes.rows[0].user_id;
            }
            else {
                const evRes = await pool.query(`SELECT user_id, topup_seconds_granted FROM public.play_billing_events
           WHERE (($1::text IS NOT NULL AND purchase_token = $1)
              OR ($2::text IS NOT NULL AND order_id = $2))
             AND event_type = 'verify_topup'
           LIMIT 1;`, [purchaseToken || null, orderId || null]);
                if (evRes.rows[0]) {
                    userId = evRes.rows[0].user_id;
                    isTopupRefund = true;
                    topupGrantSec = Number(evRes.rows[0].topup_seconds_granted || exports.TOPUP_GRANT_SECONDS);
                }
            }
        }
        if (!userId)
            return { revoked: false };
        await this.runWithUserTx(userId, async ({ pool: txPool }) => {
            const { balance } = await this.lockAndSyncUserState(txPool, userId, now);
            if (isTopupRefund) {
                balance.topup_call_seconds_remaining = Math.max(0, balance.topup_call_seconds_remaining - topupGrantSec);
                if (txPool) {
                    await txPool.query(`UPDATE public.user_usage_balances
             SET topup_call_seconds_remaining = GREATEST(0, topup_call_seconds_remaining - $1), updated_at = NOW()
             WHERE user_id = $2;`, [topupGrantSec, userId]);
                }
                return;
            }
            if (!txPool) {
                for (const sub of memSubscriptionsById.values()) {
                    if (sub.user_id === userId &&
                        ((purchaseToken && sub.purchase_token === purchaseToken) ||
                            (orderId && sub.latest_order_id === orderId) ||
                            sub.id === balance.active_subscription_id)) {
                        sub.status = 'revoked';
                        sub.auto_renewing = false;
                        sub.revoked_at = now.toISOString();
                    }
                }
            }
            else {
                await txPool.query(`UPDATE public.user_subscriptions
           SET status = 'revoked', auto_renewing = FALSE, revoked_at = NOW(), updated_at = NOW()
           WHERE user_id = $1
             AND (
               ($2::text IS NOT NULL AND purchase_token = $2)
               OR ($3::text IS NOT NULL AND latest_order_id = $3)
               OR id = $4
             );`, [userId, purchaseToken || null, orderId || null, balance.active_subscription_id]);
            }
            balance.effective_tier = 'free';
            balance.billing_cycle = 'none';
            balance.monthly_call_seconds_remaining = 0;
            balance.monthly_reset_at = null;
            if (txPool) {
                await txPool.query(`UPDATE public.user_usage_balances
           SET effective_tier = 'free',
               billing_cycle = 'none',
               monthly_call_seconds_remaining = 0,
               monthly_reset_at = NULL,
               updated_at = NOW()
           WHERE user_id = $1;`, [userId]);
            }
        });
        return { revoked: true, userId };
    }
    static async getDailyMetricsForUser(userId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            return Array.from(memDailyMetrics.values()).filter((r) => r.user_id === userId);
        }
        const r = await pool.query(`SELECT user_id, usage_date_ist::text AS usage_date_ist, call_seconds, call_minutes::float AS call_minutes, food_scans, coach_chats
       FROM public.daily_usage_metrics
       WHERE user_id = $1
       ORDER BY usage_date_ist DESC;`, [userId]);
        return r.rows;
    }
    static async getPlatformMonthlyUsage(now = new Date()) {
        const monthKey = getIstMonthKey(now);
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool) {
            const pm = memPlatformMonths.get(monthKey);
            const sec = pm?.total_call_seconds || 0;
            return {
                monthKeyIst: monthKey,
                totalCallSeconds: sec,
                totalCallMinutes: Math.round((sec / 60) * 100) / 100,
                alertTriggered: Boolean(pm?.alert_2000m_sent_at),
                alertSentAt: pm?.alert_2000m_sent_at || null,
                alerts: memAlerts.filter((a) => a.month_key_ist === monthKey),
            };
        }
        const [pmRes, alertRes] = await Promise.all([
            pool.query(`SELECT * FROM public.monthly_platform_usage WHERE month_key_ist = $1 LIMIT 1;`, [monthKey]),
            pool.query(`SELECT * FROM public.system_alerts WHERE month_key_ist = $1 ORDER BY created_at DESC;`, [monthKey]),
        ]);
        const sec = Number(pmRes.rows[0]?.total_call_seconds || 0);
        return {
            monthKeyIst: monthKey,
            totalCallSeconds: sec,
            totalCallMinutes: Math.round((sec / 60) * 100) / 100,
            alertTriggered: Boolean(pmRes.rows[0]?.alert_2000m_sent_at),
            alertSentAt: pmRes.rows[0]?.alert_2000m_sent_at || null,
            alerts: alertRes.rows,
        };
    }
}
exports.SubscriptionService = SubscriptionService;

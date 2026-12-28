import { Platform } from 'react-native';
import {
  initConnection,
  endConnection,
  fetchProducts,
  requestPurchase,
  finishTransaction,
  restorePurchases,
  getAvailablePurchases,
  purchaseUpdatedListener,
  purchaseErrorListener,
  deepLinkToSubscriptions,
  type Product,
  type ProductSubscription,
  type ProductSubscriptionAndroid,
  type Purchase,
  type PurchaseAndroid,
  type SubscriptionOffer,
} from 'expo-iap';
import { getBackendBaseUrl } from './aiChatService';
import { fetchWithAuth } from './apiClient';

export type PlanTier = 'free' | 'starter' | 'plus' | 'pro';
export type BillingCycle = 'none' | 'starter_3d' | 'monthly' | 'yearly';
export type LimitType =
  | 'call_minutes'
  | 'onboarding_minutes'
  | 'food_scans'
  | 'coach_chats';

export interface UsageSnapshot {
  userId: string;
  planTier: PlanTier;
  billingCycle: BillingCycle;
  subscriptionStatus: string;
  autoRenewing: boolean;
  hasUsedStarter: boolean;
  eligibleForStarter: boolean;
  canPurchaseTopup: boolean;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  monthlyResetAt: string | null;
  calls: {
    remainingSeconds: number;
    remainingMinutes: number;
    maxSingleCallSeconds: number;
    dailyLimitSeconds: number | null;
    dailyUsedSeconds: number;
    monthlyLimitSeconds: number | null;
    monthlyRemainingSeconds: number;
    topupRemainingSeconds: number;
    onboardingTotalSeconds: number;
    onboardingUsedSeconds: number;
    onboardingRemainingSeconds: number;
    resetsAt: string | null;
  };
  scans: {
    usedToday: number;
    limitPerDay: number;
    remainingToday: number;
    resetsAt: string;
  };
  chats: {
    usedToday: number;
    limitPerDay: number;
    remainingToday: number;
    resetsAt: string;
  };
  billingIssue: boolean;
}

export interface BillingCatalogPlan {
  id: string;
  name: string;
  tier: PlanTier;
  billingCycle?: BillingCycle;
  productId: string | null;
  basePlanId: string | null;
  offerId: string | null;
  type: 'free' | 'subs';
  fallbackDisplayPrice?: string;
  disclosureText?: string;
  callMinutesLabel: string;
  scansLabel: string;
  chatsLabel: string;
}

export interface BillingCatalog {
  packageName: string;
  currency: string;
  starterDisclosure: string;
  plans: BillingCatalogPlan[];
  topup: {
    id: string;
    name: string;
    productId: string;
    type: 'in-app';
    minutes: number;
    seconds: number;
    fallbackDisplayPrice?: string;
    eligibleTiers: PlanTier[];
  };
  skuListSubs: string[];
  skuListInApp: string[];
}

export interface ResolvedStorePrice {
  displayPrice: string | null;
  introDisplayPrice?: string | null;
  offerToken?: string | null;
  productAvailable: boolean;
}

export interface LimitReachedPayload {
  code: 'LIMIT_REACHED';
  limitType: LimitType;
  resetsAt: string | null;
  canFinishInChat?: boolean;
  message: string;
  snapshot?: UsageSnapshot;
}

export class LimitReachedError extends Error {
  public readonly code = 'LIMIT_REACHED' as const;
  public readonly limitType: LimitType;
  public readonly resetsAt: string | null;
  public readonly canFinishInChat: boolean;
  public readonly snapshot?: UsageSnapshot;

  constructor(payload: {
    limitType: LimitType;
    resetsAt?: string | null;
    canFinishInChat?: boolean;
    message?: string;
    snapshot?: UsageSnapshot;
  }) {
    super(payload.message || 'Plan usage limit reached.');
    this.name = 'LimitReachedError';
    this.limitType = payload.limitType;
    this.resetsAt = payload.resetsAt ?? null;
    this.canFinishInChat = Boolean(payload.canFinishInChat);
    this.snapshot = payload.snapshot;
  }
}

export function isLimitReachedError(err: unknown): err is LimitReachedError {
  return err instanceof LimitReachedError || (err as any)?.code === 'LIMIT_REACHED';
}

export function formatLimitResetTime(resetsAt: string | null | undefined): string {
  if (!resetsAt) return 'upon upgrading your plan';
  const d = new Date(resetsAt);
  if (isNaN(d.getTime())) return 'at midnight IST';
  try {
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }) + ' IST';
  } catch {
    return 'midnight IST';
  }
}

export const FALLBACK_BILLING_CATALOG: BillingCatalog = {
  packageName: 'com.healthfreak.app',
  currency: 'INR',
  starterDisclosure: '39 INR for 3 days, then 249 INR/month. Cancel anytime in Google Play.',
  plans: [
    {
      id: 'starter',
      name: 'Starter (3-Day Intro)',
      tier: 'starter',
      productId: 'hf_plus',
      basePlanId: 'plus-monthly',
      offerId: 'starter-intro-3d',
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
      productId: 'hf_plus',
      basePlanId: 'plus-monthly',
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
      productId: 'hf_plus',
      basePlanId: 'plus-yearly',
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
      productId: 'hf_pro',
      basePlanId: 'pro-monthly',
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
      productId: 'hf_pro',
      basePlanId: 'pro-yearly',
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
    productId: 'hf_topup_30m',
    type: 'in-app',
    minutes: 30,
    seconds: 1800,
    fallbackDisplayPrice: '₹179',
    eligibleTiers: ['plus', 'pro'],
  },
  skuListSubs: ['hf_plus', 'hf_pro'],
  skuListInApp: ['hf_topup_30m'],
};

class BillingServiceClass {
  private connected = false;
  private initPromise: Promise<boolean> | null = null;
  private updateSub: { remove: () => void } | null = null;
  private errorSub: { remove: () => void } | null = null;
  private pendingOfferHints = new Map<string, { basePlanId?: string | null; offerId?: string | null }>();
  private snapshotListeners = new Set<(snap: UsageSnapshot) => void>();
  private errorListeners = new Set<(msg: string) => void>();
  private processingTokens = new Set<string>();

  public onSnapshotUpdated(listener: (snap: UsageSnapshot) => void): () => void {
    this.snapshotListeners.add(listener);
    return () => this.snapshotListeners.delete(listener);
  }

  public onPurchaseError(listener: (msg: string) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  private emitSnapshot(snap: UsageSnapshot): void {
    for (const cb of this.snapshotListeners) {
      try {
        cb(snap);
      } catch {}
    }
  }

  private emitError(msg: string): void {
    for (const cb of this.errorListeners) {
      try {
        cb(msg);
      } catch {}
    }
  }

  public async fetchCatalog(): Promise<BillingCatalog> {
    try {
      const baseUrl = getBackendBaseUrl();
      const res = await fetch(`${baseUrl}/api/billing/catalog`);
      if (res.ok) {
        const json = await res.json();
        if (json?.catalog?.plans) {
          return json.catalog as BillingCatalog;
        }
      }
    } catch {}
    return FALLBACK_BILLING_CATALOG;
  }

  public async fetchUsageStatus(): Promise<{
    snapshot: UsageSnapshot;
    onboarding: { completed: boolean; mode: string; canFinishInChat: boolean };
  } | null> {
    try {
      const baseUrl = getBackendBaseUrl();
      const res = await fetchWithAuth(`${baseUrl}/api/billing/status`);
      if (!res.ok) return null;
      const json = await res.json();
      if (json.snapshot) {
        this.emitSnapshot(json.snapshot);
        return {
          snapshot: json.snapshot,
          onboarding: json.onboarding || { completed: true, mode: 'normal', canFinishInChat: false },
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  public async ensureStoreConnected(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return false;
    }
    if (this.connected) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const ok = await initConnection();
        this.connected = Boolean(ok);
        if (this.connected) {
          this.attachListeners();
        }
        return this.connected;
      } catch (err: any) {
        console.warn('[BillingService] Play connection unavailable:', err?.message || err);
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  public async disconnect(): Promise<void> {
    try {
      this.updateSub?.remove();
      this.errorSub?.remove();
      this.updateSub = null;
      this.errorSub = null;
      if (this.connected) {
        await endConnection();
        this.connected = false;
      }
    } catch {}
  }

  private attachListeners(): void {
    if (this.updateSub) return;

    this.updateSub = purchaseUpdatedListener(async (purchase: Purchase) => {
      await this.verifyAndFinalizePlayPurchase(purchase);
    });

    this.errorSub = purchaseErrorListener((err) => {
      if (err?.code === 'user-cancelled') return;
      this.emitError(err?.message || 'Google Play purchase failed.');
    });
  }

  private async verifyAndFinalizePlayPurchase(purchase: Purchase): Promise<UsageSnapshot | null> {
    const token = purchase.purchaseToken;
    if (!token || this.processingTokens.has(token)) {
      return null;
    }

    this.processingTokens.add(token);
    try {
      const pAndroid = purchase as PurchaseAndroid;
      const hint = this.pendingOfferHints.get(purchase.productId);
      const isTopup = purchase.productId === 'hf_topup_30m' || purchase.productId.includes('topup');

      const baseUrl = getBackendBaseUrl();
      const res = await fetchWithAuth(`${baseUrl}/api/billing/google-play/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: purchase.productId,
          purchaseToken: token,
          type: isTopup ? 'in-app' : 'subs',
          basePlanId: pAndroid.currentPlanId || hint?.basePlanId || undefined,
          offerId: hint?.offerId || undefined,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        this.emitError(json.error || 'Could not verify purchase with server.');
        return null;
      }

      // Server verified & persisted entitlement -> now acknowledge/consume on Play
      await finishTransaction({
        purchase,
        isConsumable: isTopup,
      }).catch((e) => {
        console.warn('[BillingService] finishTransaction notice:', e?.message || e);
      });

      if (json.snapshot) {
        this.emitSnapshot(json.snapshot);
        return json.snapshot as UsageSnapshot;
      }
      return null;
    } catch (err: any) {
      this.emitError(err?.message || 'Verification failed. Please use Restore purchases.');
      return null;
    } finally {
      this.processingTokens.delete(token);
    }
  }

  public async loadPlayStorePrices(catalog: BillingCatalog): Promise<Record<string, ResolvedStorePrice>> {
    const priceMap: Record<string, ResolvedStorePrice> = {};
    if (Platform.OS !== 'android') {
      return priceMap;
    }

    const ok = await this.ensureStoreConnected();
    if (!ok) return priceMap;

    try {
      const [subsRaw, inAppRaw] = await Promise.all([
        fetchProducts({ skus: catalog.skuListSubs, type: 'subs' }).catch(() => []),
        fetchProducts({ skus: catalog.skuListInApp, type: 'in-app' }).catch(() => []),
      ]);

      const subs = (Array.isArray(subsRaw) ? subsRaw : []) as ProductSubscription[];
      const inApp = (Array.isArray(inAppRaw) ? inAppRaw : []) as Product[];

      for (const plan of catalog.plans) {
        if (!plan.productId || plan.type === 'free') continue;
        const matchedSub = subs.find((s) => s.id === plan.productId) as
          | ProductSubscriptionAndroid
          | undefined;
        if (!matchedSub) continue;

        const offers = matchedSub.subscriptionOffers || [];
        const matchedOffer = this.pickOfferForPlan(offers, plan);
        if (!matchedOffer) continue;

        const phases = matchedOffer.pricingPhasesAndroid?.pricingPhaseList || [];
        const recurringPhase = phases.length > 0 ? phases[phases.length - 1] : null;
        const introPhase = phases.length > 1 ? phases[0] : null;

        priceMap[plan.id] = {
          displayPrice:
            plan.offerId && introPhase?.formattedPrice
              ? introPhase.formattedPrice
              : recurringPhase?.formattedPrice || matchedOffer.displayPrice || matchedSub.displayPrice || null,
          introDisplayPrice: introPhase?.formattedPrice || null,
          offerToken: matchedOffer.offerTokenAndroid || null,
          productAvailable: true,
        };
      }

      const topupProduct = inApp.find((p) => p.id === catalog.topup.productId);
      if (topupProduct) {
        priceMap[catalog.topup.id] = {
          displayPrice: topupProduct.displayPrice || null,
          offerToken: null,
          productAvailable: true,
        };
      }
    } catch (err: any) {
      console.warn('[BillingService] Failed loading Play prices:', err?.message || err);
    }

    return priceMap;
  }

  private pickOfferForPlan(
    offers: SubscriptionOffer[],
    plan: BillingCatalogPlan
  ): SubscriptionOffer | undefined {
    if (plan.offerId) {
      const exactOffer = offers.find(
        (o) =>
          o.id === plan.offerId &&
          (!plan.basePlanId || o.basePlanIdAndroid === plan.basePlanId)
      );
      if (exactOffer) return exactOffer;
    }

    if (plan.basePlanId) {
      const baseOffer = offers.find(
        (o) => o.basePlanIdAndroid === plan.basePlanId && !o.id
      );
      if (baseOffer) return baseOffer;

      const anyForBase = offers.find((o) => o.basePlanIdAndroid === plan.basePlanId);
      if (anyForBase) return anyForBase;
    }

    return offers[0];
  }

  public async purchasePlan(params: {
    plan: BillingCatalogPlan;
    offerToken?: string | null;
    userId?: string;
    activePurchaseToken?: string;
  }): Promise<void> {
    if (Platform.OS !== 'android') {
      throw new Error('Google Play subscriptions are available on the Android app.');
    }
    const ok = await this.ensureStoreConnected();
    if (!ok) {
      throw new Error('Google Play Billing is not available on this device right now.');
    }
    if (!params.plan.productId) {
      throw new Error('Invalid subscription SKU.');
    }

    this.pendingOfferHints.set(params.plan.productId, {
      basePlanId: params.plan.basePlanId,
      offerId: params.plan.offerId,
    });

    const subscriptionOffers = params.offerToken
      ? [{ sku: params.plan.productId, offerToken: params.offerToken }]
      : [];

    await requestPurchase({
      type: 'subs',
      request: {
        google: {
          skus: [params.plan.productId],
          subscriptionOffers,
          obfuscatedAccountId: params.userId || undefined,
          purchaseToken: params.activePurchaseToken || undefined,
        },
      },
    });
  }

  public async purchaseTopup(params: {
    productId: string;
    userId?: string;
  }): Promise<void> {
    if (Platform.OS !== 'android') {
      throw new Error('Google Play top-ups are available on the Android app.');
    }
    const ok = await this.ensureStoreConnected();
    if (!ok) {
      throw new Error('Google Play Billing is not available on this device right now.');
    }

    await requestPurchase({
      type: 'in-app',
      request: {
        google: {
          skus: [params.productId],
          obfuscatedAccountId: params.userId || undefined,
        },
      },
    });
  }

  public async restoreUserPurchases(): Promise<{
    restoredCount: number;
    snapshot: UsageSnapshot | null;
    message: string;
  }> {
    if (Platform.OS !== 'android') {
      const status = await this.fetchUsageStatus();
      return {
        restoredCount: 0,
        snapshot: status?.snapshot || null,
        message: 'Refreshed subscription status from your account.',
      };
    }

    const ok = await this.ensureStoreConnected();
    if (!ok) {
      throw new Error('Could not connect to Google Play to restore purchases.');
    }

    await restorePurchases().catch(() => {});
    const available = await getAvailablePurchases();

    const payload = available
      .filter((p) => Boolean(p.purchaseToken))
      .map((p) => ({
        productId: p.productId,
        purchaseToken: p.purchaseToken,
        basePlanId: (p as PurchaseAndroid).currentPlanId || undefined,
        type: p.productId.includes('topup') ? 'in-app' : 'subs',
      }));

    const baseUrl = getBackendBaseUrl();
    const res = await fetchWithAuth(`${baseUrl}/api/billing/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purchases: payload }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || 'Failed to restore purchases.');
    }

    // Finish any unacknowledged restored purchases
    for (const p of available) {
      const isConsumable = p.productId.includes('topup');
      await finishTransaction({ purchase: p, isConsumable }).catch(() => {});
    }

    if (json.snapshot) {
      this.emitSnapshot(json.snapshot);
    }

    return {
      restoredCount: Number(json.restoredCount || 0),
      snapshot: json.snapshot || null,
      message:
        Number(json.restoredCount || 0) > 0
          ? 'Your Google Play purchases were restored.'
          : 'No active Play purchases needed restoring; account synced.',
    };
  }

  public async openManageSubscription(packageName = 'com.healthfreak.app', skuAndroid?: string): Promise<void> {
    if (Platform.OS === 'android') {
      await deepLinkToSubscriptions({
        skuAndroid: skuAndroid || 'hf_plus',
        packageNameAndroid: packageName,
      });
    } else {
      await deepLinkToSubscriptions({});
    }
  }
}

export const billingService = new BillingServiceClass();

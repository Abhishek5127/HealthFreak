import fs from 'fs';
import crypto from 'crypto';
import { GoogleAuth, OAuth2Client } from 'google-auth-library';
import { config } from '../config/index.js';

export type PlaySubscriptionState =
  | 'SUBSCRIPTION_STATE_UNSPECIFIED'
  | 'SUBSCRIPTION_STATE_PENDING'
  | 'SUBSCRIPTION_STATE_ACTIVE'
  | 'SUBSCRIPTION_STATE_PAUSED'
  | 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'
  | 'SUBSCRIPTION_STATE_ON_HOLD'
  | 'SUBSCRIPTION_STATE_CANCELED'
  | 'SUBSCRIPTION_STATE_EXPIRED'
  | 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED';

export interface PlaySubscriptionV2LineItem {
  productId: string;
  expiryTime: string;
  autoRenewingPlan?: {
    autoRenewEnabled?: boolean;
  };
  offerDetails?: {
    offerTags?: string[];
    basePlanId?: string;
    offerId?: string;
  };
}

export interface PlaySubscriptionV2Response {
  kind?: string;
  startTime?: string;
  subscriptionState: PlaySubscriptionState;
  latestOrderId?: string;
  linkedPurchaseToken?: string;
  acknowledgementState?: 'ACKNOWLEDGEMENT_STATE_UNSPECIFIED' | 'ACKNOWLEDGEMENT_STATE_PENDING' | 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED';
  externalAccountIdentifiers?: {
    obfuscatedExternalAccountId?: string;
    obfuscatedExternalProfileId?: string;
  };
  canceledStateContext?: {
    userInitiatedCancellation?: Record<string, any>;
    systemInitiatedCancellation?: Record<string, any>;
    developerInitiatedCancellation?: Record<string, any>;
    replacementCancellation?: Record<string, any>;
  };
  pausedStateContext?: {
    autoResumeTime?: string;
  };
  lineItems: PlaySubscriptionV2LineItem[];
  testPurchase?: Record<string, any>;
}

export interface PlayProductPurchaseResponse {
  kind?: string;
  purchaseTimeMillis?: string;
  purchaseState?: number; // 0 = purchased, 1 = canceled, 2 = pending
  consumptionState?: number; // 0 = yet to be consumed, 1 = consumed
  acknowledgementState?: number; // 0 = yet to be acknowledged, 1 = acknowledged
  orderId?: string;
  obfuscatedExternalAccountId?: string;
  obfuscatedExternalProfileId?: string;
  purchaseType?: number;
}

export interface PlayClientAdapter {
  verifySubscriptionV2(packageName: string, purchaseToken: string): Promise<PlaySubscriptionV2Response>;
  acknowledgeSubscription(
    packageName: string,
    subscriptionId: string,
    purchaseToken: string,
    developerPayload?: string
  ): Promise<void>;
  verifyOneTimeProduct(
    packageName: string,
    productId: string,
    purchaseToken: string
  ): Promise<PlayProductPurchaseResponse>;
  consumeOneTimeProduct(packageName: string, productId: string, purchaseToken: string): Promise<void>;
  verifyRtdnPush?(opts: { authorizationHeader?: string; queryToken?: string }): Promise<boolean>;
}

const ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const ANDROID_PUBLISHER_BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

function parseServiceAccountCredentials(raw: string): Record<string, any> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith('{')) {
      return JSON.parse(trimmed);
    }
    if (fs.existsSync(trimmed)) {
      return JSON.parse(fs.readFileSync(trimmed, 'utf8'));
    }
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
    if (decoded.trim().startsWith('{')) {
      return JSON.parse(decoded);
    }
  } catch {
    // Do not expose raw credentials in error logs
  }
  return null;
}

class LiveGooglePlayClient implements PlayClientAdapter {
  private authClient: GoogleAuth | null = null;
  private oidcClient = new OAuth2Client();

  private getGoogleAuth(): GoogleAuth {
    if (this.authClient) return this.authClient;

    const creds = parseServiceAccountCredentials(config.billing.serviceAccountJson);
    if (!creds) {
      throw new Error(
        'Google Play Developer API credentials are not configured on the server (GOOGLE_PLAY_SERVICE_ACCOUNT_JSON).'
      );
    }

    this.authClient = new GoogleAuth({
      credentials: creds,
      scopes: [ANDROID_PUBLISHER_SCOPE],
    });
    return this.authClient;
  }

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const auth = this.getGoogleAuth();
    const client = await auth.getClient();
    const tokenRes = await client.getAccessToken();
    const accessToken = typeof tokenRes === 'string' ? tokenRes : tokenRes?.token;
    if (!accessToken) {
      throw new Error('Failed to acquire Google Play Developer API OAuth access token.');
    }

    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const status = res.status;
      throw new Error(
        `Google Play API error (${status}): ${errBody.slice(0, 300) || res.statusText}`
      );
    }

    if (res.status === 204) {
      return undefined as T;
    }

    const text = await res.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  async verifySubscriptionV2(packageName: string, purchaseToken: string): Promise<PlaySubscriptionV2Response> {
    const pkg = encodeURIComponent(packageName);
    const token = encodeURIComponent(purchaseToken);
    const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/subscriptionsv2/tokens/${token}`;
    return this.requestJson<PlaySubscriptionV2Response>(url, { method: 'GET' });
  }

  async acknowledgeSubscription(
    packageName: string,
    subscriptionId: string,
    purchaseToken: string,
    developerPayload?: string
  ): Promise<void> {
    const pkg = encodeURIComponent(packageName);
    const subId = encodeURIComponent(subscriptionId);
    const token = encodeURIComponent(purchaseToken);
    const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/subscriptions/${subId}/tokens/${token}:acknowledge`;
    await this.requestJson<void>(url, {
      method: 'POST',
      body: JSON.stringify(developerPayload ? { developerPayload } : {}),
    });
  }

  async verifyOneTimeProduct(
    packageName: string,
    productId: string,
    purchaseToken: string
  ): Promise<PlayProductPurchaseResponse> {
    const pkg = encodeURIComponent(packageName);
    const prod = encodeURIComponent(productId);
    const token = encodeURIComponent(purchaseToken);
    const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/products/${prod}/tokens/${token}`;
    return this.requestJson<PlayProductPurchaseResponse>(url, { method: 'GET' });
  }

  async consumeOneTimeProduct(packageName: string, productId: string, purchaseToken: string): Promise<void> {
    const pkg = encodeURIComponent(packageName);
    const prod = encodeURIComponent(productId);
    const token = encodeURIComponent(purchaseToken);
    const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/products/${prod}/tokens/${token}:consume`;
    await this.requestJson<void>(url, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async verifyRtdnPush(opts: { authorizationHeader?: string; queryToken?: string }): Promise<boolean> {
    const expectedToken = config.billing.rtdnVerificationToken.trim();
    const expectedAudience = config.billing.rtdnAudience.trim();

    // Option A: Shared Pub/Sub push verification query token
    if (expectedToken && opts.queryToken) {
      const a = Buffer.from(expectedToken, 'utf8');
      const b = Buffer.from(opts.queryToken.trim(), 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    }

    // Option B: Google Cloud Pub/Sub signed OIDC JWT Bearer token
    if (expectedAudience && opts.authorizationHeader?.startsWith('Bearer ')) {
      try {
        const jwtToken = opts.authorizationHeader.slice(7).trim();
        const ticket = await this.oidcClient.verifyIdToken({
          idToken: jwtToken,
          audience: expectedAudience,
        });
        const payload = ticket.getPayload();
        if (payload?.email_verified && payload.iss && /accounts\.google\.com$/.test(payload.iss)) {
          return true;
        }
      } catch {
        return false;
      }
    }

    // In local dev without RTDN auth configured, disallow unverified requests in production
    if (process.env.NODE_ENV === 'production') {
      return false;
    }

    return !expectedToken && !expectedAudience;
  }
}

export class GooglePlayService {
  private static customAdapter: PlayClientAdapter | null = null;
  private static readonly defaultAdapter = new LiveGooglePlayClient();

  public static setAdapterForTesting(adapter: PlayClientAdapter | null): void {
    this.customAdapter = adapter;
  }

  private static getAdapter(): PlayClientAdapter {
    return this.customAdapter || this.defaultAdapter;
  }

  public static getPackageName(): string {
    return config.billing.packageName || 'com.healthfreak.app';
  }

  public static async verifySubscriptionV2(purchaseToken: string): Promise<PlaySubscriptionV2Response> {
    return this.getAdapter().verifySubscriptionV2(this.getPackageName(), purchaseToken);
  }

  public static async acknowledgeSubscription(
    subscriptionId: string,
    purchaseToken: string,
    developerPayload?: string
  ): Promise<void> {
    return this.getAdapter().acknowledgeSubscription(
      this.getPackageName(),
      subscriptionId,
      purchaseToken,
      developerPayload
    );
  }

  public static async verifyOneTimeProduct(
    productId: string,
    purchaseToken: string
  ): Promise<PlayProductPurchaseResponse> {
    return this.getAdapter().verifyOneTimeProduct(this.getPackageName(), productId, purchaseToken);
  }

  public static async consumeOneTimeProduct(productId: string, purchaseToken: string): Promise<void> {
    return this.getAdapter().consumeOneTimeProduct(this.getPackageName(), productId, purchaseToken);
  }

  public static async verifyRtdnRequest(opts: {
    authorizationHeader?: string;
    queryToken?: string;
  }): Promise<boolean> {
    const adapter = this.getAdapter();
    if (adapter.verifyRtdnPush) {
      return adapter.verifyRtdnPush(opts);
    }
    return this.defaultAdapter.verifyRtdnPush(opts);
  }
}

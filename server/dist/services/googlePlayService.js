"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GooglePlayService = void 0;
const fs_1 = __importDefault(require("fs"));
const crypto_1 = __importDefault(require("crypto"));
const google_auth_library_1 = require("google-auth-library");
const index_js_1 = require("../config/index.js");
const ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const ANDROID_PUBLISHER_BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
function parseServiceAccountCredentials(raw) {
    const trimmed = raw.trim();
    if (!trimmed)
        return null;
    try {
        if (trimmed.startsWith('{')) {
            return JSON.parse(trimmed);
        }
        if (fs_1.default.existsSync(trimmed)) {
            return JSON.parse(fs_1.default.readFileSync(trimmed, 'utf8'));
        }
        const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
        if (decoded.trim().startsWith('{')) {
            return JSON.parse(decoded);
        }
    }
    catch {
        // Do not expose raw credentials in error logs
    }
    return null;
}
class LiveGooglePlayClient {
    authClient = null;
    oidcClient = new google_auth_library_1.OAuth2Client();
    getGoogleAuth() {
        if (this.authClient)
            return this.authClient;
        const creds = parseServiceAccountCredentials(index_js_1.config.billing.serviceAccountJson);
        if (!creds) {
            throw new Error('Google Play Developer API credentials are not configured on the server (GOOGLE_PLAY_SERVICE_ACCOUNT_JSON).');
        }
        this.authClient = new google_auth_library_1.GoogleAuth({
            credentials: creds,
            scopes: [ANDROID_PUBLISHER_SCOPE],
        });
        return this.authClient;
    }
    async requestJson(url, init) {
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
            throw new Error(`Google Play API error (${status}): ${errBody.slice(0, 300) || res.statusText}`);
        }
        if (res.status === 204) {
            return undefined;
        }
        const text = await res.text();
        if (!text)
            return undefined;
        return JSON.parse(text);
    }
    async verifySubscriptionV2(packageName, purchaseToken) {
        const pkg = encodeURIComponent(packageName);
        const token = encodeURIComponent(purchaseToken);
        const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/subscriptionsv2/tokens/${token}`;
        return this.requestJson(url, { method: 'GET' });
    }
    async acknowledgeSubscription(packageName, subscriptionId, purchaseToken, developerPayload) {
        const pkg = encodeURIComponent(packageName);
        const subId = encodeURIComponent(subscriptionId);
        const token = encodeURIComponent(purchaseToken);
        const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/subscriptions/${subId}/tokens/${token}:acknowledge`;
        await this.requestJson(url, {
            method: 'POST',
            body: JSON.stringify(developerPayload ? { developerPayload } : {}),
        });
    }
    async verifyOneTimeProduct(packageName, productId, purchaseToken) {
        const pkg = encodeURIComponent(packageName);
        const prod = encodeURIComponent(productId);
        const token = encodeURIComponent(purchaseToken);
        const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/products/${prod}/tokens/${token}`;
        return this.requestJson(url, { method: 'GET' });
    }
    async consumeOneTimeProduct(packageName, productId, purchaseToken) {
        const pkg = encodeURIComponent(packageName);
        const prod = encodeURIComponent(productId);
        const token = encodeURIComponent(purchaseToken);
        const url = `${ANDROID_PUBLISHER_BASE}/${pkg}/purchases/products/${prod}/tokens/${token}:consume`;
        await this.requestJson(url, {
            method: 'POST',
            body: JSON.stringify({}),
        });
    }
    async verifyRtdnPush(opts) {
        const expectedToken = index_js_1.config.billing.rtdnVerificationToken.trim();
        const expectedAudience = index_js_1.config.billing.rtdnAudience.trim();
        // Option A: Shared Pub/Sub push verification query token
        if (expectedToken && opts.queryToken) {
            const a = Buffer.from(expectedToken, 'utf8');
            const b = Buffer.from(opts.queryToken.trim(), 'utf8');
            if (a.length === b.length && crypto_1.default.timingSafeEqual(a, b)) {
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
            }
            catch {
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
class GooglePlayService {
    static customAdapter = null;
    static defaultAdapter = new LiveGooglePlayClient();
    static setAdapterForTesting(adapter) {
        this.customAdapter = adapter;
    }
    static getAdapter() {
        return this.customAdapter || this.defaultAdapter;
    }
    static getPackageName() {
        return index_js_1.config.billing.packageName || 'com.healthfreak.app';
    }
    static async verifySubscriptionV2(purchaseToken) {
        return this.getAdapter().verifySubscriptionV2(this.getPackageName(), purchaseToken);
    }
    static async acknowledgeSubscription(subscriptionId, purchaseToken, developerPayload) {
        return this.getAdapter().acknowledgeSubscription(this.getPackageName(), subscriptionId, purchaseToken, developerPayload);
    }
    static async verifyOneTimeProduct(productId, purchaseToken) {
        return this.getAdapter().verifyOneTimeProduct(this.getPackageName(), productId, purchaseToken);
    }
    static async consumeOneTimeProduct(productId, purchaseToken) {
        return this.getAdapter().consumeOneTimeProduct(this.getPackageName(), productId, purchaseToken);
    }
    static async verifyRtdnRequest(opts) {
        const adapter = this.getAdapter();
        if (adapter.verifyRtdnPush) {
            return adapter.verifyRtdnPush(opts);
        }
        return this.defaultAdapter.verifyRtdnPush(opts);
    }
}
exports.GooglePlayService = GooglePlayService;

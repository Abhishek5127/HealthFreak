"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.billingRouter = void 0;
const express_1 = require("express");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const subscriptionService_js_1 = require("../services/subscriptionService.js");
const googlePlayService_js_1 = require("../services/googlePlayService.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const index_js_1 = require("../config/index.js");
exports.billingRouter = (0, express_1.Router)();
/**
 * GET /api/billing/catalog
 * Returns Play product IDs, base plan IDs, offer IDs, quotas, and required disclosures.
 * Display prices are always fetched dynamically from Google Play on the client.
 */
exports.billingRouter.get('/catalog', (_req, res) => {
    res.json({
        success: true,
        catalog: subscriptionService_js_1.SubscriptionService.getCatalog(),
    });
});
/**
 * GET /api/billing/status
 * Authoritative server-side subscription + remaining quota state for authenticated user.
 */
exports.billingRouter.get('/status', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const [snapshot, modeResolution] = await Promise.all([
            subscriptionService_js_1.SubscriptionService.getUsageSnapshot(userId),
            sessionService_js_1.OnboardingSessionService.resolveCallMode(userId).catch(() => null),
        ]);
        const onboardingCompleted = modeResolution?.mode === 'normal';
        res.json({
            success: true,
            snapshot,
            onboarding: {
                completed: onboardingCompleted,
                mode: modeResolution?.mode || 'normal',
                canFinishInChat: !onboardingCompleted && snapshot.calls.onboardingRemainingSeconds <= 0,
            },
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to read billing status' });
    }
});
/**
 * POST /api/billing/google-play/verify
 * Verifies a Google Play subscription OR top-up purchase token via Google Play Developer API,
 * enforces Starter one-time & Plus/Pro top-up rules, acknowledges/consumes, and updates entitlements.
 */
exports.billingRouter.post('/google-play/verify', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { productId, purchaseToken, type, basePlanId, offerId } = req.body || {};
        if (!purchaseToken || typeof purchaseToken !== 'string') {
            res.status(400).json({ success: false, error: 'purchaseToken is required' });
            return;
        }
        const isTopup = type === 'in-app' || productId === index_js_1.config.billing.products.topupProductId;
        if (isTopup) {
            const result = await subscriptionService_js_1.SubscriptionService.verifyAndApplyPlayTopup({
                userId,
                productId: String(productId || index_js_1.config.billing.products.topupProductId),
                purchaseToken: purchaseToken.trim(),
            });
            if (!result.success) {
                const status = result.errorCode === 'TOPUP_REQUIRES_PLUS_OR_PRO' ? 403 : 400;
                res.status(status).json({
                    success: false,
                    error: result.errorMessage,
                    code: result.errorCode,
                    snapshot: result.snapshot,
                });
                return;
            }
            res.json({ success: true, consumed: true, snapshot: result.snapshot });
            return;
        }
        const result = await subscriptionService_js_1.SubscriptionService.verifyAndApplyPlaySubscription({
            userId,
            purchaseToken: purchaseToken.trim(),
            productIdHint: typeof productId === 'string' ? productId : undefined,
            basePlanIdHint: typeof basePlanId === 'string' ? basePlanId : undefined,
            offerIdHint: typeof offerId === 'string' ? offerId : undefined,
            eventType: 'verify_sub',
        });
        if (!result.success) {
            const status = result.errorCode === 'STARTER_ALREADY_USED' ? 403 : 400;
            res.status(status).json({
                success: false,
                error: result.errorMessage,
                code: result.errorCode,
                snapshot: result.snapshot,
            });
            return;
        }
        res.json({ success: true, acknowledged: true, snapshot: result.snapshot });
    }
    catch (err) {
        console.error('[BillingRoutes/verify] error:', err?.message || err);
        res.status(500).json({ success: false, error: err?.message || 'Google Play verification failed' });
    }
});
/**
 * POST /api/billing/restore
 * Re-verifies all purchase tokens currently active/available from Google Play for this user.
 */
exports.billingRouter.post('/restore', authMiddleware_js_1.authenticateSupabaseToken, async (req, res) => {
    try {
        const userId = req.userId;
        const purchases = Array.isArray(req.body?.purchases) ? req.body.purchases : [];
        let restoredCount = 0;
        const errors = [];
        for (const p of purchases) {
            if (!p?.purchaseToken || typeof p.purchaseToken !== 'string')
                continue;
            const isTopup = p.type === 'in-app' || p.productId === index_js_1.config.billing.products.topupProductId;
            try {
                if (isTopup) {
                    const r = await subscriptionService_js_1.SubscriptionService.verifyAndApplyPlayTopup({
                        userId,
                        productId: String(p.productId || index_js_1.config.billing.products.topupProductId),
                        purchaseToken: p.purchaseToken.trim(),
                    });
                    if (r.success)
                        restoredCount++;
                    else if (r.errorMessage)
                        errors.push({ productId: p.productId, message: r.errorMessage });
                }
                else {
                    const r = await subscriptionService_js_1.SubscriptionService.verifyAndApplyPlaySubscription({
                        userId,
                        purchaseToken: p.purchaseToken.trim(),
                        productIdHint: typeof p.productId === 'string' ? p.productId : undefined,
                        basePlanIdHint: typeof p.basePlanId === 'string' ? p.basePlanId : undefined,
                        offerIdHint: typeof p.offerId === 'string' ? p.offerId : undefined,
                        eventType: 'restore',
                    });
                    if (r.success)
                        restoredCount++;
                    else if (r.errorMessage)
                        errors.push({ productId: p.productId, message: r.errorMessage });
                }
            }
            catch (itemErr) {
                errors.push({ productId: p.productId, message: itemErr?.message || 'Restore failed' });
            }
        }
        const snapshot = await subscriptionService_js_1.SubscriptionService.getUsageSnapshot(userId);
        res.json({ success: true, restoredCount, errors, snapshot });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to restore purchases' });
    }
});
/**
 * POST /api/billing/rtdn
 * Google Cloud Pub/Sub push webhook for Google Play Real-time Developer Notifications.
 * Handles renewal, cancel, grace period, hold, expiry, refund/voided purchase, revoke, plan change.
 */
exports.billingRouter.post('/rtdn', async (req, res) => {
    try {
        const authorized = await googlePlayService_js_1.GooglePlayService.verifyRtdnRequest({
            authorizationHeader: req.headers.authorization,
            queryToken: typeof req.query.token === 'string' ? req.query.token : undefined,
        });
        if (!authorized) {
            res.status(401).json({ success: false, error: 'Unauthorized RTDN webhook caller' });
            return;
        }
        const message = req.body?.message;
        if (!message?.data || typeof message.data !== 'string') {
            res.status(400).json({ success: false, error: 'Invalid Pub/Sub push payload (missing message.data)' });
            return;
        }
        const result = await subscriptionService_js_1.SubscriptionService.handleRtdnNotification({
            messageId: typeof message.messageId === 'string' ? message.messageId : undefined,
            dataBase64: message.data,
        });
        res.status(200).json({ success: true, ...result });
    }
    catch (err) {
        console.error('[BillingRoutes/rtdn] error:', err?.message || err);
        res.status(500).json({ success: false, error: err?.message || 'RTDN processing error' });
    }
});
/**
 * GET /api/billing/platform-usage
 * Monitoring endpoint for total monthly LiveKit call minutes and 2,000-min threshold alerts.
 */
exports.billingRouter.get('/platform-usage', async (req, res) => {
    const configuredKey = index_js_1.config.billing.adminAlertKey.trim();
    const providedKey = String(req.headers['x-admin-key'] || req.query.adminKey || '').trim();
    if (process.env.NODE_ENV === 'production' && (!configuredKey || providedKey !== configuredKey)) {
        res.status(403).json({ success: false, error: 'Forbidden' });
        return;
    }
    if (configuredKey && providedKey && providedKey !== configuredKey) {
        res.status(403).json({ success: false, error: 'Forbidden' });
        return;
    }
    try {
        const usage = await subscriptionService_js_1.SubscriptionService.getPlatformMonthlyUsage();
        res.json({ success: true, ...usage });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Failed to read platform usage' });
    }
});

import { Router, Request, Response } from 'express';
import { authenticateSupabaseToken, AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { SubscriptionService } from '../services/subscriptionService.js';
import { GooglePlayService } from '../services/googlePlayService.js';
import { OnboardingSessionService } from '../onboarding/sessionService.js';
import { config } from '../config/index.js';

export const billingRouter = Router();

/**
 * GET /api/billing/catalog
 * Returns Play product IDs, base plan IDs, offer IDs, quotas, and required disclosures.
 * Display prices are always fetched dynamically from Google Play on the client.
 */
billingRouter.get('/catalog', (_req: Request, res: Response): void => {
  res.json({
    success: true,
    catalog: SubscriptionService.getCatalog(),
  });
});

/**
 * GET /api/billing/status
 * Authoritative server-side subscription + remaining quota state for authenticated user.
 */
billingRouter.get('/status', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const [snapshot, modeResolution] = await Promise.all([
      SubscriptionService.getUsageSnapshot(userId),
      OnboardingSessionService.resolveCallMode(userId).catch(() => null),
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
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to read billing status' });
  }
});

/**
 * POST /api/billing/google-play/verify
 * Verifies a Google Play subscription OR top-up purchase token via Google Play Developer API,
 * enforces Starter one-time & Plus/Pro top-up rules, acknowledges/consumes, and updates entitlements.
 */
billingRouter.post(
  '/google-play/verify',
  authenticateSupabaseToken as any,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = (req as AuthenticatedRequest).userId!;
      const { productId, purchaseToken, type, basePlanId, offerId } = req.body || {};

      if (!purchaseToken || typeof purchaseToken !== 'string') {
        res.status(400).json({ success: false, error: 'purchaseToken is required' });
        return;
      }

      const isTopup =
        type === 'in-app' || productId === config.billing.products.topupProductId;

      if (isTopup) {
        const result = await SubscriptionService.verifyAndApplyPlayTopup({
          userId,
          productId: String(productId || config.billing.products.topupProductId),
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

      const result = await SubscriptionService.verifyAndApplyPlaySubscription({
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
    } catch (err: any) {
      console.error('[BillingRoutes/verify] error:', err?.message || err);
      res.status(500).json({ success: false, error: err?.message || 'Google Play verification failed' });
    }
  }
);

/**
 * POST /api/billing/restore
 * Re-verifies all purchase tokens currently active/available from Google Play for this user.
 */
billingRouter.post('/restore', authenticateSupabaseToken as any, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as AuthenticatedRequest).userId!;
    const purchases = Array.isArray(req.body?.purchases) ? req.body.purchases : [];

    let restoredCount = 0;
    const errors: Array<{ productId?: string; message: string }> = [];

    for (const p of purchases) {
      if (!p?.purchaseToken || typeof p.purchaseToken !== 'string') continue;
      const isTopup = p.type === 'in-app' || p.productId === config.billing.products.topupProductId;
      try {
        if (isTopup) {
          const r = await SubscriptionService.verifyAndApplyPlayTopup({
            userId,
            productId: String(p.productId || config.billing.products.topupProductId),
            purchaseToken: p.purchaseToken.trim(),
          });
          if (r.success) restoredCount++;
          else if (r.errorMessage) errors.push({ productId: p.productId, message: r.errorMessage });
        } else {
          const r = await SubscriptionService.verifyAndApplyPlaySubscription({
            userId,
            purchaseToken: p.purchaseToken.trim(),
            productIdHint: typeof p.productId === 'string' ? p.productId : undefined,
            basePlanIdHint: typeof p.basePlanId === 'string' ? p.basePlanId : undefined,
            offerIdHint: typeof p.offerId === 'string' ? p.offerId : undefined,
            eventType: 'restore',
          });
          if (r.success) restoredCount++;
          else if (r.errorMessage) errors.push({ productId: p.productId, message: r.errorMessage });
        }
      } catch (itemErr: any) {
        errors.push({ productId: p.productId, message: itemErr?.message || 'Restore failed' });
      }
    }

    const snapshot = await SubscriptionService.getUsageSnapshot(userId);
    res.json({ success: true, restoredCount, errors, snapshot });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to restore purchases' });
  }
});

/**
 * POST /api/billing/rtdn
 * Google Cloud Pub/Sub push webhook for Google Play Real-time Developer Notifications.
 * Handles renewal, cancel, grace period, hold, expiry, refund/voided purchase, revoke, plan change.
 */
billingRouter.post('/rtdn', async (req: Request, res: Response): Promise<void> => {
  try {
    const authorized = await GooglePlayService.verifyRtdnRequest({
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

    const result = await SubscriptionService.handleRtdnNotification({
      messageId: typeof message.messageId === 'string' ? message.messageId : undefined,
      dataBase64: message.data,
    });

    res.status(200).json({ success: true, ...result });
  } catch (err: any) {
    console.error('[BillingRoutes/rtdn] error:', err?.message || err);
    res.status(500).json({ success: false, error: err?.message || 'RTDN processing error' });
  }
});

/**
 * GET /api/billing/platform-usage
 * Monitoring endpoint for total monthly LiveKit call minutes and 2,000-min threshold alerts.
 */
billingRouter.get('/platform-usage', async (req: Request, res: Response): Promise<void> => {
  const configuredKey = config.billing.adminAlertKey.trim();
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
    const usage = await SubscriptionService.getPlatformMonthlyUsage();
    res.json({ success: true, ...usage });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to read platform usage' });
  }
});

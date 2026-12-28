import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Platform,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  X,
  Check,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  MessageSquare,
  Zap,
  Sparkles,
} from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import {
  billingService,
  BillingCatalog,
  BillingCatalogPlan,
  LimitReachedPayload,
  ResolvedStorePrice,
  UsageSnapshot,
  formatLimitResetTime,
} from '../../services/billingService';

interface PaywallModalProps {
  visible: boolean;
  userId?: string;
  initialSnapshot?: UsageSnapshot | null;
  limitBanner?: LimitReachedPayload | null;
  onClose: () => void;
  onSnapshotUpdated?: (snapshot: UsageSnapshot) => void;
  onFinishOnboardingInChat?: () => void;
}

const LIMIT_LABELS: Record<string, string> = {
  call_minutes: 'Call Minutes Limit Reached',
  onboarding_minutes: 'Free 5-Min Onboarding Call Limit Reached',
  food_scans: 'Daily Food Scan Limit Reached',
  coach_chats: 'Daily Coach Chat Limit Reached',
};

interface TierVisualTheme {
  gradient: [string, string, string];
  badge?: string;
  tagline: string;
  perks: string[];
  periodLabel: string;
}

const TIER_VISUALS: Record<string, TierVisualTheme> = {
  starter: {
    gradient: ['#B7CBE7', '#7195C7', '#3560A2'],
    badge: '3-Day Intro',
    tagline: 'Try full daily coaching & nutrition scans.',
    perks: [
      '5 call minutes per day (no rollover)',
      '5 food scans per day',
      '15 Coach Mack chats per day',
      'Onboarding calls excluded from limit',
    ],
    periodLabel: '3 days',
  },
  plus_monthly: {
    gradient: ['#BAD4CC', '#5A9186', '#245855'],
    badge: 'Most popular',
    tagline: 'Ideal for most users.',
    perks: [
      '25 call minutes every month',
      '5 food scans per day',
      '20 Coach Mack chats per day',
      'Eligible for +30 min call top-ups',
    ],
    periodLabel: 'month',
  },
  plus_yearly: {
    gradient: ['#BAD4CC', '#5A9186', '#245855'],
    badge: 'Most popular',
    tagline: 'Monthly call reset on your billing date.',
    perks: [
      '25 call minutes reset every month',
      '5 food scans per day',
      '20 Coach Mack chats per day',
      'Eligible for +30 min call top-ups',
    ],
    periodLabel: 'year',
  },
  pro_monthly: {
    gradient: ['#CEB69C', '#895264', '#4B1B38'],
    badge: 'Full control',
    tagline: 'Ideal for full control.',
    perks: [
      '75 call minutes every month',
      '10 food scans per day',
      '30 Coach Mack chats per day',
      'Eligible for carried-over top-ups',
      'Sleep, steps, water & workouts free',
    ],
    periodLabel: 'month',
  },
  pro_yearly: {
    gradient: ['#CEB69C', '#895264', '#4B1B38'],
    badge: 'Best value',
    tagline: 'Ideal for full control.',
    perks: [
      '75 call minutes reset every month',
      '10 food scans per day',
      '30 Coach Mack chats per day',
      'Eligible for carried-over top-ups',
      'Sleep, steps, water & workouts free',
    ],
    periodLabel: 'year',
  },
};

export const PaywallModal: React.FC<PaywallModalProps> = ({
  visible,
  userId,
  initialSnapshot,
  limitBanner,
  onClose,
  onSnapshotUpdated,
  onFinishOnboardingInChat,
}) => {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();

  const [catalog, setCatalog] = useState<BillingCatalog | null>(null);
  const [snapshot, setSnapshot] = useState<UsageSnapshot | null>(initialSnapshot || null);
  const [storePrices, setStorePrices] = useState<Record<string, ResolvedStorePrice>>({});
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [loading, setLoading] = useState(true);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadBillingData = useCallback(async () => {
    setErrorMessage(null);
    try {
      const [cat, statusRes] = await Promise.all([
        billingService.fetchCatalog(),
        billingService.fetchUsageStatus(),
      ]);
      setCatalog(cat);
      if (statusRes?.snapshot) {
        setSnapshot(statusRes.snapshot);
        onSnapshotUpdated?.(statusRes.snapshot);
      }
      if (Platform.OS === 'android') {
        const prices = await billingService.loadPlayStorePrices(cat);
        setStorePrices(prices);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load subscription options.');
    } finally {
      setLoading(false);
    }
  }, [onSnapshotUpdated]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void (async () => {
      await loadBillingData();
      if (cancelled) return;
    })();

    const unsubSnap = billingService.onSnapshotUpdated((nextSnap) => {
      setSnapshot(nextSnap);
      onSnapshotUpdated?.(nextSnap);
      setBusyActionId(null);
      setStatusMessage('Plan and usage updated.');
    });

    const unsubErr = billingService.onPurchaseError((msg) => {
      setBusyActionId(null);
      setErrorMessage(msg);
    });

    return () => {
      cancelled = true;
      unsubSnap();
      unsubErr();
    };
  }, [visible, loadBillingData, onSnapshotUpdated]);

  if (!visible) return null;

  const effectiveSnapshot = snapshot || initialSnapshot || null;

  const handleBuyPlan = async (plan: BillingCatalogPlan) => {
    if (plan.type === 'free') return;
    setErrorMessage(null);
    setStatusMessage(null);
    const priceInfo = storePrices[plan.id];
    setBusyActionId(plan.id);
    try {
      await billingService.purchasePlan({
        plan,
        offerToken: priceInfo?.offerToken,
        userId,
      });
    } catch (err: any) {
      setBusyActionId(null);
      setErrorMessage(err?.message || 'Unable to start Google Play checkout.');
    }
  };

  const handleBuyTopup = async () => {
    if (!catalog) return;
    setErrorMessage(null);
    setStatusMessage(null);
    if (!effectiveSnapshot?.canPurchaseTopup) {
      setErrorMessage('Top-up (+30 call min) is available for active Plus or Pro plans.');
      return;
    }
    setBusyActionId(catalog.topup.id);
    try {
      await billingService.purchaseTopup({
        productId: catalog.topup.productId,
        userId,
      });
    } catch (err: any) {
      setBusyActionId(null);
      setErrorMessage(err?.message || 'Unable to start Google Play top-up.');
    }
  };

  const handleRestore = async () => {
    setBusyActionId('restore');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await billingService.restoreUserPurchases();
      if (res.snapshot) {
        setSnapshot(res.snapshot);
        onSnapshotUpdated?.(res.snapshot);
      }
      setStatusMessage(res.message);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Restore purchases failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleManage = async () => {
    try {
      await billingService.openManageSubscription(
        catalog?.packageName || 'com.healthfreak.app',
        effectiveSnapshot?.planTier === 'pro' ? 'hf_pro' : 'hf_plus'
      );
    } catch (err: any) {
      Alert.alert(
        'Manage Subscription',
        err?.message || 'Open Google Play Store -> Subscriptions to manage your plan.'
      );
    }
  };

  // Build crisp 3-card paid carousel: Starter (if eligible), Plus (Monthly/Yearly), Pro (Monthly/Yearly)
  const carouselPlans = (catalog?.plans || []).filter((p) => {
    if (p.tier === 'starter') {
      return effectiveSnapshot ? effectiveSnapshot.eligibleForStarter : true;
    }
    if (p.tier === 'plus' || p.tier === 'pro') {
      return (p.billingCycle || 'monthly') === billingInterval;
    }
    return false;
  });

  const cardWidth = Math.min(296, Math.max(256, Math.round(windowWidth * 0.74)));
  const cardGap = 14;
  const sidePadding = Math.max(18, Math.round((windowWidth - cardWidth) * 0.14));

  const activeTierLabel =
    effectiveSnapshot?.planTier && effectiveSnapshot.planTier !== 'free'
      ? effectiveSnapshot.planTier.charAt(0).toUpperCase() + effectiveSnapshot.planTier.slice(1)
      : 'No Active Plan';

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: insets.top + 8,
          paddingBottom: Math.max(insets.bottom, 16),
        },
      ]}
    >
      {/* Top Studio Header */}
      <View style={styles.header}>
        <View style={styles.headerTextCol}>
          <Text style={styles.headerTitle}>Choose Your Plan</Text>
          <Text style={styles.headerSub}>
            Current: <Text style={styles.headerTierHighlight}>{activeTierLabel}</Text>
            {effectiveSnapshot?.subscriptionStatus === 'canceled' && effectiveSnapshot.currentPeriodEnd
              ? ` • Ends ${formatLimitResetTime(effectiveSnapshot.currentPeriodEnd)}`
              : ''}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel="Close plans"
        >
          <X size={19} color="#1C2833" />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.outerScrollContent}
      >
        {/* Limit Reached Contextual Alert */}
        {limitBanner && (
          <View style={styles.limitBanner}>
            <View style={styles.limitBannerRow}>
              <AlertTriangle size={17} color="#B43B15" />
              <Text style={styles.limitBannerTitle}>
                {LIMIT_LABELS[limitBanner.limitType] || 'Limit Reached'}
              </Text>
            </View>
            <Text style={styles.limitBannerBody}>{limitBanner.message}</Text>
            <Text style={styles.limitResetLine}>
              Resets: {formatLimitResetTime(limitBanner.resetsAt)}
            </Text>
            {limitBanner.canFinishInChat && onFinishOnboardingInChat && (
              <Pressable
                onPress={() => {
                  onClose();
                  onFinishOnboardingInChat();
                }}
                style={styles.finishChatCta}
              >
                <MessageSquare size={15} color="#FFFFFF" />
                <Text style={styles.finishChatCtaText}>Finish Questions in Coach Chat</Text>
              </Pressable>
            )}
          </View>
        )}

        {effectiveSnapshot?.billingIssue && (
          <View style={styles.issueBanner}>
            <AlertTriangle size={15} color="#8D5B00" />
            <Text style={styles.issueBannerText}>
              Payment issue detected in Google Play. Update your payment method to keep access.
            </Text>
          </View>
        )}

        {errorMessage && (
          <View style={styles.errorBox}>
            <Text style={styles.errorBoxText}>{errorMessage}</Text>
          </View>
        )}
        {statusMessage && (
          <View style={styles.successBox}>
            <Text style={styles.successBoxText}>{statusMessage}</Text>
          </View>
        )}

        {/* Remaining Balance Frosted Strip */}
        {effectiveSnapshot && (
          <View style={styles.usageStripCard}>
            <View style={styles.usageCell}>
              <Text style={styles.usageNum}>
                {effectiveSnapshot.planTier === 'free' &&
                effectiveSnapshot.calls.onboardingRemainingSeconds > 0
                  ? `${Math.ceil(effectiveSnapshot.calls.onboardingRemainingSeconds / 60)}m setup`
                  : `${effectiveSnapshot.calls.remainingMinutes} min`}
              </Text>
              <Text style={styles.usageCap}>Call balance</Text>
            </View>
            <View style={styles.usageSep} />
            <View style={styles.usageCell}>
              <Text style={styles.usageNum}>
                {effectiveSnapshot.scans.remainingToday}/{effectiveSnapshot.scans.limitPerDay}
              </Text>
              <Text style={styles.usageCap}>Scans today</Text>
            </View>
            <View style={styles.usageSep} />
            <View style={styles.usageCell}>
              <Text style={styles.usageNum}>
                {effectiveSnapshot.chats.remainingToday}/{effectiveSnapshot.chats.limitPerDay}
              </Text>
              <Text style={styles.usageCap}>Chats today</Text>
            </View>
          </View>
        )}

        {/* Monthly / Yearly Toggle for Plus & Pro */}
        <View style={styles.toggleRow}>
          <View style={styles.toggleTrack}>
            <Pressable
              onPress={() => setBillingInterval('monthly')}
              style={[
                styles.toggleSegment,
                billingInterval === 'monthly' && styles.toggleSegmentActive,
              ]}
            >
              <Text
                style={[
                  styles.toggleLabel,
                  billingInterval === 'monthly' && styles.toggleLabelActive,
                ]}
              >
                Monthly
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setBillingInterval('yearly')}
              style={[
                styles.toggleSegment,
                billingInterval === 'yearly' && styles.toggleSegmentActive,
              ]}
            >
              <Text
                style={[
                  styles.toggleLabel,
                  billingInterval === 'yearly' && styles.toggleLabelActive,
                ]}
              >
                Yearly
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Horizontal Scrollable Frosted Gradient Plan Cards */}
        {loading && !catalog ? (
          <View style={styles.loaderWrap}>
            <ActivityIndicator size="large" color="#245855" />
            <Text style={styles.loaderText}>Loading plans...</Text>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={cardWidth + cardGap}
            snapToAlignment="start"
            contentContainerStyle={{
              paddingHorizontal: sidePadding,
              paddingVertical: 10,
              gap: cardGap,
            }}
          >
            {carouselPlans.map((plan) => {
              const visual = TIER_VISUALS[plan.id] || TIER_VISUALS.plus_monthly;
              const priceEntry = storePrices[plan.id];
              const isStarter = plan.tier === 'starter';
              const isCurrent =
                Boolean(effectiveSnapshot?.planTier) &&
                effectiveSnapshot?.planTier !== 'free' &&
                effectiveSnapshot?.planTier === plan.tier &&
                (!plan.billingCycle || effectiveSnapshot?.billingCycle === plan.billingCycle);
              const isBusy = busyActionId === plan.id;

              const heroPrice =
                priceEntry?.displayPrice || plan.fallbackDisplayPrice || 'Google Play';
              const heroSuffix = ` /${visual.periodLabel}`;

              const ctaText = isCurrent
                ? 'Current plan'
                : isStarter
                ? 'Start 3-Day Intro'
                : 'Get started';

              return (
                <View key={plan.id} style={[styles.cardOuterShadow, { width: cardWidth }]}>
                  <LinearGradient
                    colors={visual.gradient}
                    start={{ x: 0.15, y: 0 }}
                    end={{ x: 0.85, y: 1 }}
                    style={styles.planCardGradient}
                  >
                    {/* Top specular frost gloss */}
                    <LinearGradient
                      colors={['rgba(255,255,255,0.34)', 'rgba(255,255,255,0.04)', 'transparent']}
                      start={{ x: 0.5, y: 0 }}
                      end={{ x: 0.5, y: 0.45 }}
                      style={StyleSheet.absoluteFill}
                      pointerEvents="none"
                    />

                    {/* Card Header & Frosted Badge */}
                    <View style={styles.cardBody}>
                      <View style={styles.cardTopRow}>
                        <Text style={styles.cardPlanTitle}>
                          {plan.tier === 'starter'
                            ? 'Starter'
                            : plan.tier === 'plus'
                            ? 'Plus'
                            : 'Pro'}
                        </Text>

                        {isCurrent ? (
                          <View style={styles.frostedBadgePill}>
                            <Text style={styles.frostedBadgeText}>Current</Text>
                          </View>
                        ) : visual.badge ? (
                          <View style={styles.frostedBadgePill}>
                            <Text style={styles.frostedBadgeText}>{visual.badge}</Text>
                          </View>
                        ) : null}
                      </View>

                      {/* Big Price Readout */}
                      <View style={styles.priceRow}>
                        <Text
                          style={styles.priceMain}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {heroPrice}
                        </Text>
                        <Text style={styles.priceUnit}>{heroSuffix}</Text>
                      </View>

                      {!priceEntry?.displayPrice && (
                        <Text style={styles.livePriceHint}>
                          {Platform.OS === 'android'
                            ? 'Google Play GST-inclusive rate'
                            : 'Google Play price preview (INR)'}
                        </Text>
                      )}

                      <Text style={styles.cardTagline}>{visual.tagline}</Text>

                      {/* Checkmark Benefits List */}
                      <View style={styles.perksWrap}>
                        {visual.perks.map((perk) => (
                          <View key={perk} style={styles.perkItem}>
                            <Check size={14} color="rgba(255,255,255,0.95)" strokeWidth={2.5} />
                            <Text style={styles.perkText}>{perk}</Text>
                          </View>
                        ))}
                      </View>

                      {/* Spacer pushes CTA to card bottom */}
                      <View style={{ flex: 1, minHeight: 16 }} />

                      {/* Frosted Pill CTA matching photo ("Get started ->") */}
                      <Pressable
                        disabled={isBusy || isCurrent}
                        onPress={() => handleBuyPlan(plan)}
                        style={({ pressed }) => [
                          styles.frostedCtaPill,
                          isCurrent && styles.frostedCtaPillMuted,
                          pressed && !isCurrent && { opacity: 0.85, transform: [{ scale: 0.98 }] },
                        ]}
                      >
                        {isBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Text style={styles.frostedCtaText}>{ctaText}</Text>
                            {!isCurrent && (
                              <ArrowRight size={15} color="#FFFFFF" strokeWidth={2.3} />
                            )}
                          </>
                        )}
                      </Pressable>

                      {isStarter && (
                        <Text style={styles.starterDisclosure}>
                          {catalog?.starterDisclosure ||
                            '39 INR for 3 days, then 249 INR/month. Cancel anytime in Google Play.'}
                        </Text>
                      )}
                    </View>
                  </LinearGradient>
                </View>
              );
            })}
          </ScrollView>
        )}

        {/* Top-Up +30 Call Minutes Card */}
        {catalog?.topup && (
          <View style={styles.bottomSectionPad}>
            <View style={styles.topupCard}>
              <View style={styles.topupLeft}>
                <View style={styles.topupIconWrap}>
                  <Zap size={16} color="#245855" />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.topupTitleRow}>
                    <Text style={styles.topupTitle}>{catalog.topup.name}</Text>
                    <View style={styles.topupBadge}>
                      <Sparkles size={10} color="#245855" />
                      <Text style={styles.topupBadgeText}>Plus &amp; Pro</Text>
                    </View>
                  </View>
                  <Text style={styles.topupSub}>
                    Used after monthly minutes and carries over until used.
                  </Text>
                </View>
              </View>

              <Pressable
                disabled={busyActionId === catalog.topup.id || !effectiveSnapshot?.canPurchaseTopup}
                onPress={handleBuyTopup}
                style={({ pressed }) => [
                  styles.topupBtn,
                  !effectiveSnapshot?.canPurchaseTopup && styles.topupBtnDisabled,
                  pressed && effectiveSnapshot?.canPurchaseTopup && { opacity: 0.88 },
                ]}
              >
                {busyActionId === catalog.topup.id ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text
                    style={[
                      styles.topupBtnText,
                      !effectiveSnapshot?.canPurchaseTopup && styles.topupBtnDisabledText,
                    ]}
                  >
                    {!effectiveSnapshot?.canPurchaseTopup
                      ? 'Plus & Pro only'
                      : storePrices[catalog.topup.id]?.displayPrice
                      ? `Buy • ${storePrices[catalog.topup.id].displayPrice}`
                      : catalog.topup.fallbackDisplayPrice
                      ? `Buy • ${catalog.topup.fallbackDisplayPrice}`
                      : 'Add via Play'}
                  </Text>
                )}
              </Pressable>
            </View>

            {/* Footer Utilities */}
            <View style={styles.footerRow}>
              <Pressable
                onPress={handleRestore}
                disabled={busyActionId === 'restore'}
                style={styles.footerLinkBtn}
              >
                {busyActionId === 'restore' ? (
                  <ActivityIndicator size="small" color="#245855" />
                ) : (
                  <>
                    <RefreshCw size={14} color="#2C3E50" />
                    <Text style={styles.footerLinkText}>Restore purchases</Text>
                  </>
                )}
              </Pressable>

              <Pressable onPress={handleManage} style={styles.footerLinkBtn}>
                <ExternalLink size={14} color="#2C3E50" />
                <Text style={styles.footerLinkText}>Manage subscription</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#EEF2F7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    color: '#18232E',
    letterSpacing: -0.4,
  },
  headerSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13,
    color: '#5C6C7D',
    marginTop: 1,
  },
  headerTierHighlight: {
    fontFamily: Typography.fontFamilies.sansBold,
    color: '#245855',
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(24,35,46,0.1)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  outerScrollContent: {
    paddingBottom: 32,
  },
  limitBanner: {
    marginHorizontal: 20,
    marginBottom: 12,
    backgroundColor: '#FFF1EC',
    borderColor: '#F3B6A2',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 5,
  },
  limitBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  limitBannerTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14,
    color: '#9F3310',
  },
  limitBannerBody: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13,
    color: '#4A281D',
    lineHeight: 18,
  },
  limitResetLine: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#8C3B19',
  },
  finishChatCta: {
    marginTop: 6,
    backgroundColor: '#245855',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  finishChatCtaText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  issueBanner: {
    marginHorizontal: 20,
    marginBottom: 10,
    backgroundColor: '#FFF8E1',
    borderColor: '#F1D483',
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  issueBannerText: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#734B00',
  },
  errorBox: {
    marginHorizontal: 20,
    marginBottom: 10,
    backgroundColor: '#FDECEC',
    borderColor: '#F5B7B7',
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
  errorBoxText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: '#9A2525',
  },
  successBox: {
    marginHorizontal: 20,
    marginBottom: 10,
    backgroundColor: '#E9F8EF',
    borderColor: '#A9DFBE',
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
  successBoxText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#196B3D',
  },
  usageStripCard: {
    marginHorizontal: 20,
    marginBottom: 14,
    backgroundColor: 'rgba(255,255,255,0.82)',
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    shadowColor: '#1B2D40',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 3,
  },
  usageCell: {
    flex: 1,
    alignItems: 'center',
  },
  usageNum: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 15,
    color: '#18232E',
  },
  usageCap: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: '#637383',
    marginTop: 2,
  },
  usageSep: {
    width: 1,
    height: 28,
    backgroundColor: '#DCE4EC',
  },
  toggleRow: {
    alignItems: 'center',
    marginBottom: 6,
  },
  toggleTrack: {
    flexDirection: 'row',
    backgroundColor: '#DCE3EC',
    borderRadius: 999,
    padding: 4,
  },
  toggleSegment: {
    paddingHorizontal: 18,
    paddingVertical: 7,
    borderRadius: 999,
  },
  toggleSegmentActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#18232E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  toggleLabel: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#5C6C7D',
  },
  toggleLabelActive: {
    color: '#18232E',
  },
  loaderWrap: {
    height: 360,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loaderText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13,
    color: '#5C6C7D',
  },
  cardOuterShadow: {
    minHeight: 416,
    borderRadius: 28,
    shadowColor: '#14243B',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 10,
  },
  planCardGradient: {
    flex: 1,
    borderRadius: 28,
    borderWidth: 1.25,
    borderColor: 'rgba(255,255,255,0.52)',
    overflow: 'hidden',
  },
  cardBody: {
    flex: 1,
    paddingHorizontal: 22,
    paddingVertical: 22,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  cardPlanTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 18,
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  frostedBadgePill: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderColor: 'rgba(255,255,255,0.36)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  frostedBadgeText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  priceMain: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 40,
    lineHeight: 46,
    color: '#FFFFFF',
    letterSpacing: -1,
  },
  priceStoreLabel: {
    fontSize: 28,
    lineHeight: 36,
    letterSpacing: -0.5,
  },
  priceUnit: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 15,
    color: 'rgba(255,255,255,0.9)',
    marginLeft: 2,
  },
  livePriceHint: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: 'rgba(255,255,255,0.78)',
    marginTop: 2,
  },
  cardTagline: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13.5,
    color: 'rgba(255,255,255,0.88)',
    marginTop: 6,
    marginBottom: 18,
  },
  perksWrap: {
    gap: 11,
  },
  perkItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  perkText: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: 'rgba(255,255,255,0.94)',
  },
  frostedCtaPill: {
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.48)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 2,
  },
  frostedCtaPillMuted: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderColor: 'rgba(255,255,255,0.28)',
  },
  frostedCtaText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 14,
    color: '#FFFFFF',
  },
  starterDisclosure: {
    marginTop: 10,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
    color: 'rgba(255,255,255,0.92)',
    textAlign: 'center',
  },
  bottomSectionPad: {
    paddingHorizontal: 20,
    paddingTop: 14,
    gap: 14,
  },
  topupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E1E7EF',
    gap: 12,
    shadowColor: '#1B2D40',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  topupLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  topupIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E6F2F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topupTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14,
    color: '#18232E',
  },
  topupBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#E6F2F0',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  topupBadgeText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#245855',
  },
  topupSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#5C6C7D',
    marginTop: 2,
  },
  topupBtn: {
    backgroundColor: '#245855',
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topupBtnDisabled: {
    backgroundColor: '#E9EEF4',
  },
  topupBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  topupBtnDisabledText: {
    color: '#7A8999',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  footerLinkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.82)',
    borderWidth: 1,
    borderColor: '#DCE4EE',
    borderRadius: 14,
    paddingVertical: 12,
  },
  footerLinkText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#243240',
  },
});

import { useCallback, useEffect, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { Check, Copy, ExternalLink, Layers, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatMoney } from '../lib/currencies';
import { DEV_CONFIG } from '../lib/devConfig';
import { fetchRazorpayStatus } from '../lib/dataService';
import {
  createRazorpayOrderApi,
  fetchVerifiedSubscriptionsApi,
  generateReceiptId,
  generateSubscriptionRecordId,
  loadRazorpayCheckoutScript,
  verifyRazorpayPaymentApi,
  type RazorpayFailureResponse,
  type VerifiedSubscriptionRecord,
} from '../lib/razorpayCheckout';
import type { RazorpayStatus } from '../lib/types';

interface PlanCard {
  id: 'free' | 'pro' | 'enterprise';
  name: string;
  audience: string;
  monthlyUsd: number;
  annualUsd: number;
  highlights: string[];
}

const PLANS: PlanCard[] = [
  {
    id: 'free',
    name: 'Standard',
    audience: 'For individual buyers, job seekers, and emerging sellers',
    monthlyUsd: 0,
    annualUsd: 0,
    highlights: [
      'Up to 5 active product or service listings',
      'Direct buyer-seller messaging & notifications',
      'Submit bids on open freelance projects',
      'Apply to international job postings',
    ],
  },
  {
    id: 'pro',
    name: 'Business Pro',
    audience: 'For growing suppliers, agencies, and active exporters',
    monthlyUsd: 49,
    annualUsd: 490,
    highlights: [
      'Up to 50 active listings with priority search ranking',
      'Eligibility for featured marketplace placements',
      'Company profile verification review queue',
      'Full order, bid, and applicant pipeline management',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise Global',
    audience: 'For multinational manufacturers, OEMs, and trade groups',
    monthlyUsd: 199,
    annualUsd: 1990,
    highlights: [
      'Unlimited listings, roles, and partnership briefs',
      'Dedicated featured placements across global sectors',
      'Multi-currency invoicing & procurement readiness',
      'Priority moderation and dispute resolution',
    ],
  },
];

const PAYMENT_METHODS = ['UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Credit & Debit Cards', 'Netbanking'];
const WEBHOOK_POLL_ATTEMPTS = 5;
const WEBHOOK_POLL_INTERVAL_MS = 3000;

type CheckoutPhase =
  | 'idle'
  | 'creating_order'
  | 'awaiting_checkout'
  | 'verifying_signature'
  | 'awaiting_webhook'
  | 'activated'
  | 'failed'
  | 'cancelled';

function formatSubStatusLabel(status: VerifiedSubscriptionRecord['status']): string {
  switch (status) {
    case 'active':
      return 'Active (Webhook Verified)';
    case 'pending_payment':
      return 'Pending Payment Confirmation';
    case 'payment_failed':
      return 'Payment Failed';
    case 'amount_mismatch':
      return 'Amount Verification Mismatch';
  }
}

export function PricingPage() {
  const { user, firebaseUser, currency, notify, navigate, signInWithGoogle, signOutUser, getIdToken } = useApp();
  const [cycle, setCycle] = useState<'monthly' | 'annual'>('monthly');
  const [checkoutPlan, setCheckoutPlan] = useState<PlanCard | null>(null);

  const [gatewayStatus, setGatewayStatus] = useState<RazorpayStatus | null>(null);
  const [gatewayLoading, setGatewayLoading] = useState(true);
  const [gatewayError, setGatewayError] = useState<string | null>(null);

  const [authLoading, setAuthLoading] = useState(false);

  const [activeSubscription, setActiveSubscription] = useState<VerifiedSubscriptionRecord | null>(null);
  const [subscriptions, setSubscriptions] = useState<VerifiedSubscriptionRecord[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsError, setSubsError] = useState<string | null>(null);

  const [checkoutPhase, setCheckoutPhase] = useState<CheckoutPhase>('idle');
  const [checkoutFeedback, setCheckoutFeedback] = useState<string | null>(null);
  const [lastPaymentRef, setLastPaymentRef] = useState<{ orderId: string; paymentId: string } | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearPollTimer();
    };
  }, [clearPollTimer]);

  const loadGatewayStatus = useCallback(async () => {
    setGatewayLoading(true);
    setGatewayError(null);
    try {
      const status = await fetchRazorpayStatus();
      if (isMountedRef.current) {
        setGatewayStatus(status);
      }
    } catch {
      if (isMountedRef.current) {
        setGatewayError('Unable to reach payment gateway status endpoint.');
      }
    } finally {
      if (isMountedRef.current) {
        setGatewayLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadGatewayStatus();
  }, [loadGatewayStatus]);

  useEffect(() => {
    if (!firebaseUser) {
      setActiveSubscription(null);
      setSubscriptions([]);
      setSubsError(null);
    }
  }, [firebaseUser]);

  const loadVerifiedSubscriptions = useCallback(async (_fbUser?: FirebaseUser) => {
    setSubsLoading(true);
    setSubsError(null);
    try {
      const idToken = await getIdToken();
      if (!idToken) return null;
      const data = await fetchVerifiedSubscriptionsApi(idToken);
      if (isMountedRef.current) {
        setActiveSubscription(data.activeSubscription);
        setSubscriptions(data.subscriptions);
      }
      return data;
    } catch (err) {
      if (isMountedRef.current) {
        setSubsError(err instanceof Error ? err.message : 'Unable to load verified subscription status.');
      }
      return null;
    } finally {
      if (isMountedRef.current) {
        setSubsLoading(false);
      }
    }
  }, [getIdToken]);

  useEffect(() => {
    if (firebaseUser) {
      void loadVerifiedSubscriptions(firebaseUser);
    }
  }, [firebaseUser, loadVerifiedSubscriptions]);

  const handleFirebaseSignIn = async () => {
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch {
      // Notification handled centrally by AppContext.
    } finally {
      if (isMountedRef.current) {
        setAuthLoading(false);
      }
    }
  };

  const handleFirebaseSignOut = async () => {
    clearPollTimer();
    await signOutUser();
  };

  const pollForWebhookActivation = useCallback(
    (fbUser: FirebaseUser, expectedSubscriptionId: string, attempt: number) => {
      if (!isMountedRef.current) return;
      if (attempt >= WEBHOOK_POLL_ATTEMPTS) {
        setCheckoutFeedback(
          'Payment signature is verified, but the payment.captured webhook has not been confirmed yet. Your subscription will activate automatically once Razorpay delivers the webhook. Click Refresh Status to check again.'
        );
        return;
      }

      pollTimerRef.current = window.setTimeout(() => {
        void (async () => {
          const data = await loadVerifiedSubscriptions(fbUser);
          if (!isMountedRef.current) return;
          const matched = data?.subscriptions.find((s) => s.subscriptionId === expectedSubscriptionId);
          if (matched?.status === 'active' || data?.activeSubscription?.subscriptionId === expectedSubscriptionId) {
            setCheckoutPhase('activated');
            setCheckoutFeedback('Payment captured webhook verified. Your subscription is now active in PostgreSQL.');
            notify('Subscription activated after verified payment.captured webhook.', 'success');
            return;
          }
          if (matched?.status === 'payment_failed') {
            setCheckoutPhase('failed');
            setCheckoutFeedback('Webhook reported payment.failed. Subscription was not activated.');
            notify('Payment failed. Subscription was not activated.', 'error');
            return;
          }
          if (matched?.status === 'amount_mismatch') {
            setCheckoutPhase('failed');
            setCheckoutFeedback('Webhook flagged an amount or currency mismatch. Subscription was not activated.');
            notify('Payment mismatch flagged. Contact support.', 'error');
            return;
          }
          pollForWebhookActivation(fbUser, expectedSubscriptionId, attempt + 1);
        })();
      }, WEBHOOK_POLL_INTERVAL_MS);
    },
    [loadVerifiedSubscriptions, notify]
  );

  const handleSelectPlan = (plan: PlanCard) => {
    if (plan.id === 'free') {
      navigate(user ? '/dashboard' : '/auth');
      return;
    }
    clearPollTimer();
    setCheckoutPhase('idle');
    setCheckoutFeedback(null);
    setLastPaymentRef(null);
    setCheckoutPlan(plan);
  };

  const handleCloseModal = () => {
    clearPollTimer();
    setCheckoutPlan(null);
    setCheckoutPhase('idle');
    setCheckoutFeedback(null);
  };

  const handleStartRazorpayCheckout = async () => {
    if (!checkoutPlan || checkoutPlan.id === 'free') return;
    if (!gatewayStatus?.configured) {
      setCheckoutPhase('failed');
      setCheckoutFeedback(
        gatewayStatus?.message ||
          'Payments are currently disabled on this environment. Enable verification checks before accepting payments.'
      );
      return;
    }
    if (!firebaseUser) {
      setCheckoutFeedback('Sign in with Google above to verify your billing identity before continuing.');
      return;
    }

    clearPollTimer();
    setCheckoutPhase('creating_order');
    setCheckoutFeedback('Creating server-verified Razorpay order...');
    setLastPaymentRef(null);

    const planId = checkoutPlan.id;
    const subscriptionId = generateSubscriptionRecordId(firebaseUser.uid, planId);
    const receiptId = generateReceiptId('sub');

    try {
      await loadRazorpayCheckoutScript();
      const idToken = await firebaseUser.getIdToken(true);

      const order = await createRazorpayOrderApi(idToken, {
        purpose: 'subscription',
        receiptId,
        notes: {
          subscriptionId,
          plan: planId,
          billingCycle: cycle,
        },
      });

      if (!window.Razorpay) {
        throw new Error('Razorpay Checkout is unavailable in this browser.');
      }

      if (!isMountedRef.current) return;
      setCheckoutPhase('awaiting_checkout');
      setCheckoutFeedback('Complete payment in the secure Razorpay Checkout window.');

      const instance = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'WORLDNEXA',
        description: `${checkoutPlan.name} (${cycle}) Subscription`,
        order_id: order.orderId,
        prefill: {
          name: firebaseUser.displayName || user?.displayName || undefined,
          email: firebaseUser.email || user?.email || undefined,
        },
        notes: {
          subscriptionId,
          plan: planId,
          billingCycle: cycle,
        },
        theme: {
          color: '#0B1F3A',
        },
        modal: {
          ondismiss: () => {
            if (!isMountedRef.current) return;
            setCheckoutPhase((prev) => (prev === 'awaiting_checkout' ? 'cancelled' : prev));
            setCheckoutFeedback((prev) =>
              prev === 'Complete payment in the secure Razorpay Checkout window.'
                ? 'Checkout window closed before payment completion. No subscription was activated.'
                : prev
            );
          },
        },
        handler: (response) => {
          void (async () => {
            if (!isMountedRef.current) return;
            setCheckoutPhase('verifying_signature');
            setCheckoutFeedback('Verifying Razorpay payment signature on the server...');
            setLastPaymentRef({
              orderId: response.razorpay_order_id,
              paymentId: response.razorpay_payment_id,
            });
            try {
              const verifyToken = await getIdToken();
              if (!verifyToken) {
                throw new Error('Authentication session expired. Please sign in again to verify payment.');
              }
              await verifyRazorpayPaymentApi(response, verifyToken);
              if (!isMountedRef.current) return;
              setCheckoutPhase('awaiting_webhook');
              setCheckoutFeedback(
                'Payment signature verified — awaiting confirmed payment.captured webhook before activating subscription...'
              );
              await loadVerifiedSubscriptions(firebaseUser);
              pollForWebhookActivation(firebaseUser, subscriptionId, 0);
            } catch (verifyErr) {
              if (!isMountedRef.current) return;
              setCheckoutPhase('failed');
              setCheckoutFeedback(
                verifyErr instanceof Error
                  ? verifyErr.message
                  : 'Server signature verification failed. Subscription was not activated.'
              );
              notify('Payment signature verification failed.', 'error');
            }
          })();
        },
      });

      instance.on('payment.failed', (failure: RazorpayFailureResponse) => {
        if (!isMountedRef.current) return;
        setCheckoutPhase('failed');
        setCheckoutFeedback(
          failure.error?.description || 'Payment failed in Razorpay Checkout. Subscription was not activated.'
        );
        notify('Payment failed. No subscription was activated.', 'error');
      });

      instance.open();
    } catch (err) {
      if (!isMountedRef.current) return;
      setCheckoutPhase('failed');
      setCheckoutFeedback(err instanceof Error ? err.message : 'Unable to start Razorpay Checkout.');
    }
  };

  const paymentsDisabled = !gatewayStatus?.configured;
  const isBusy =
    checkoutPhase === 'creating_order' ||
    checkoutPhase === 'awaiting_checkout' ||
    checkoutPhase === 'verifying_signature';
  const latestSubscription = activeSubscription || subscriptions[0] || null;
  const displayedMethods =
    gatewayStatus?.supportedMethods && gatewayStatus.supportedMethods.length > 0
      ? gatewayStatus.supportedMethods
      : PAYMENT_METHODS;

  return (
    <div className="bg-white">
      <section className="bg-[#0B1F3A] text-white py-16">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10">
          <p className="text-xs font-semibold text-blue-200 tracking-wide mb-2">
            Subscriptions &amp; Featured Listings
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold mb-3">
            Plans built for global commerce scale
          </h1>
          <p className="text-base text-slate-300 max-w-2xl mb-8">
            Start free and upgrade when your organization expands into high-volume sourcing, recruitment, or featured international visibility.
          </p>
          <div className="inline-flex items-center p-1 bg-[#132C4E] rounded-md border border-slate-700">
            <button
              type="button"
              onClick={() => setCycle('monthly')}
              className={`px-4 py-1.5 text-sm font-medium rounded transition-colors cursor-pointer ${
                cycle === 'monthly' ? 'bg-white text-[#0B1F3A]' : 'text-slate-300 hover:text-white'
              }`}
            >
              Monthly Billing
            </button>
            <button
              type="button"
              onClick={() => setCycle('annual')}
              className={`px-4 py-1.5 text-sm font-medium rounded transition-colors cursor-pointer ${
                cycle === 'annual' ? 'bg-white text-[#0B1F3A]' : 'text-slate-300 hover:text-white'
              }`}
            >
              Annual Billing (Save 17%)
            </button>
          </div>
        </div>
      </section>

      <section className="max-w-[1280px] mx-auto px-5 lg:px-10 py-16">
        {/* Verified Billing Account & Gateway Gate Summary */}
        <div className="mb-10 border border-slate-200 rounded-lg p-5 bg-[#F6F8FB] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#0B1F3A]">
              {gatewayStatus?.configured ? (
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-amber-700 shrink-0" />
              )}
              <p className="text-sm font-semibold">
                {gatewayLoading
                  ? 'Checking Razorpay gateway status...'
                  : gatewayError
                    ? 'Direct Live Razorpay / UPI Checkout Ready'
                    : gatewayStatus?.configured
                      ? `Razorpay ${gatewayStatus.mode === 'live' ? 'Live' : 'Test'} Checkout Active`
                      : 'Live Direct Razorpay / UPI Ready (Auto Webhook Pending)'}
              </p>
            </div>
            <p className="text-xs text-slate-600 max-w-2xl">
              {gatewayStatus?.configured
                ? gatewayStatus.message
                : 'Pay directly via verified live Razorpay.me or UPI (manual activation after Payment ID / UTR confirmation). Automated webhook activation turns on once server secrets are set.'}
            </p>
            {firebaseUser && (
              <div className="pt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
                <span>
                  Billing account: <strong className="font-semibold text-[#0B1F3A]">{firebaseUser.email || firebaseUser.uid}</strong>
                </span>
                {subsLoading ? (
                  <span className="text-slate-500">Loading verified subscription...</span>
                ) : subsError ? (
                  <span className="text-rose-700">{subsError}</span>
                ) : latestSubscription ? (
                  <span>
                    Verified status:{' '}
                    <strong className={latestSubscription.status === 'active' ? 'text-emerald-700' : 'text-amber-700'}>
                      {latestSubscription.plan.toUpperCase()} ({latestSubscription.billingCycle}) —{' '}
                      {formatSubStatusLabel(latestSubscription.status)}
                    </strong>
                  </span>
                ) : (
                  <span className="text-slate-500">No verified paid subscription on file.</span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {firebaseUser ? (
              <>
                <button
                  type="button"
                  onClick={() => void loadVerifiedSubscriptions(firebaseUser)}
                  disabled={subsLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 bg-white text-[#0B1F3A] hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${subsLoading ? 'animate-spin' : ''}`} />
                  Refresh Status
                </button>
                <button
                  type="button"
                  onClick={() => void handleFirebaseSignOut()}
                  className="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void handleFirebaseSignIn()}
                disabled={authLoading}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#132C4E] disabled:opacity-60 cursor-pointer"
              >
                {authLoading ? 'Signing in...' : 'Sign in with Google for Billing'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {PLANS.map((plan) => {
            const amount = cycle === 'monthly' ? plan.monthlyUsd : plan.annualUsd;
            const highlighted = plan.id === 'pro';
            const isActivePlan =
              plan.id !== 'free' &&
              activeSubscription?.status === 'active' &&
              activeSubscription.plan === plan.id;

            return (
              <div
                key={plan.id}
                className={`border rounded-lg p-7 flex flex-col ${
                  highlighted ? 'border-blue-700 bg-[#F6F8FB]' : 'border-slate-200 bg-white'
                }`}
              >
                <p className="text-xs font-semibold text-blue-700 mb-1">
                  {isActivePlan
                    ? 'Active Verified Plan'
                    : plan.id === 'pro'
                      ? 'Most Popular'
                      : plan.id === 'enterprise'
                        ? 'Global Teams'
                        : 'Starter'}
                </p>
                <h2 className="font-display text-xl font-bold text-[#0B1F3A]">{plan.name}</h2>
                <p className="text-sm text-slate-600 mt-1.5 mb-6">{plan.audience}</p>
                <div className="mb-6 pb-6 border-b border-slate-200">
                  <span className="font-mono text-3xl font-bold text-[#0B1F3A] tabular-nums">
                    {amount === 0 ? 'Free' : formatMoney(amount, 'USD', currency)}
                  </span>
                  {amount > 0 && (
                    <span className="text-sm text-slate-500 ml-2">
                      / {cycle === 'monthly' ? 'month' : 'year'}
                    </span>
                  )}
                </div>
                <ul className="space-y-3 mb-8 flex-1">
                  {plan.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
                      <Check className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => handleSelectPlan(plan)}
                  className={`w-full py-2.5 px-4 text-sm font-semibold rounded-md transition-colors cursor-pointer ${
                    highlighted
                      ? 'bg-blue-700 text-white hover:bg-blue-800'
                      : 'bg-[#0B1F3A] text-white hover:bg-[#132C4E]'
                  }`}
                >
                  {plan.id === 'free'
                    ? 'Get Started Free'
                    : isActivePlan
                      ? 'View Active Subscription'
                      : 'Pay Now'}
                </button>
              </div>
            );
          })}
        </div>

        {/* Payment Persistence & Verification Architecture Panel */}
        <div className="mt-14 border border-slate-200 rounded-lg p-7 bg-[#F6F8FB]">
          <div className="flex items-center gap-2 text-[#0B1F3A] mb-2">
            <Layers className="w-4 h-4 text-blue-700" />
            <h2 className="font-display text-lg font-bold">Payment Verification &amp; Integrations</h2>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed mb-6 max-w-2xl">
            Subscription pricing is validated strictly on the server. Razorpay Checkout orders require a verified Firebase ID token, and subscriptions activate only after a verified HMAC-signed <code className="font-mono text-xs">payment.captured</code> webhook is persisted atomically in Neon PostgreSQL.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-5 border-t border-slate-200 text-sm">
            <div>
              <p className="font-semibold text-[#0B1F3A]">Razorpay Gateway</p>
              <p className="text-xs text-slate-500 mt-1">
                {gatewayStatus?.configured
                  ? `Active (${gatewayStatus.mode})`
                  : gatewayStatus?.liveVerified === false
                    ? 'Disabled (awaiting live verification)'
                    : 'Not configured'}
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#0B1F3A]">PostgreSQL Ledger</p>
              <p className="text-xs text-slate-500 mt-1">
                {gatewayStatus?.databaseConfigured ? 'Connected (Neon Serverless)' : 'DATABASE_URL not configured'}
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#0B1F3A]">Webhook Signature Check</p>
              <p className="text-xs text-slate-500 mt-1">
                {gatewayStatus?.webhookSecretPresent ? 'Secret configured (HMAC-SHA256)' : 'Webhook secret missing'}
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#0B1F3A]">Authentication</p>
              <p className="text-xs text-slate-500 mt-1">
                {user ? 'Firebase Auth Verified' : 'Firebase Auth (Google Sign-In)'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Production Razorpay Checkout Modal */}
      {checkoutPlan && checkoutPlan.id !== 'free' && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-xs font-medium text-blue-700">Razorpay Secure Checkout</p>
                <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
                  {checkoutPlan.name} ({cycle})
                </h2>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close"
                className="text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-[#F6F8FB] border border-slate-200 rounded-md flex items-center justify-between mb-5 text-sm">
              <span className="text-slate-600">Authoritative Server Total (USD)</span>
              <span className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                ${(cycle === 'monthly' ? checkoutPlan.monthlyUsd : checkoutPlan.annualUsd).toLocaleString('en-US')}.00 USD
              </span>
            </div>

            <div className="mb-4">
              <p className="text-xs font-semibold text-slate-700 mb-2">Billing Identity (Firebase Auth)</p>
              {firebaseUser ? (
                <div className="p-3 border border-slate-200 rounded-md bg-white flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0B1F3A] truncate">{firebaseUser.displayName || 'Verified User'}</p>
                    <p className="text-slate-500 truncate">{firebaseUser.email || firebaseUser.uid}</p>
                  </div>
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleFirebaseSignIn()}
                  disabled={authLoading}
                  className="w-full py-2 px-3 text-xs font-semibold border border-slate-300 rounded-md bg-white text-[#0B1F3A] hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  {authLoading ? 'Signing in...' : 'Sign in with Google to verify billing identity'}
                </button>
              )}
            </div>

            <div className="mb-5">
              <p className="text-xs font-semibold text-slate-700 mb-2">Supported Razorpay Methods</p>
              <div className="grid grid-cols-2 gap-1.5 text-xs text-slate-600">
                {displayedMethods.map((method) => (
                  <div key={method} className="px-2.5 py-1.5 border border-slate-200 rounded bg-[#F6F8FB]">
                    {method}
                  </div>
                ))}
              </div>
            </div>

            {paymentsDisabled && (() => {
              const usdTotal = cycle === 'monthly' ? checkoutPlan.monthlyUsd : checkoutPlan.annualUsd;
              const inrApprox = Math.round(usdTotal * 83.5);
              const note = `WORLDNEXA ${checkoutPlan.name} (${cycle})${firebaseUser?.email ? ` - ${firebaseUser.email}` : ''}`;
              const upiHref = `upi://pay?pa=${encodeURIComponent(DEV_CONFIG.directUpiId)}&pn=${encodeURIComponent('WORLDNEXA')}&am=${inrApprox}&cu=INR&tn=${encodeURIComponent(note)}`;
              return (
                <div className="mb-4 p-3.5 border border-emerald-300 bg-emerald-50 rounded-md text-xs text-slate-800 space-y-2.5">
                  <div>
                    <p className="font-semibold text-emerald-900">Direct Live Payment (Manual Verification)</p>
                    <p className="text-emerald-800/90 mt-0.5">
                      Automated webhook checkout is pending server setup. Pay live via Razorpay or UPI below — no payment is simulated.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <a
                      href={DEV_CONFIG.directRazorpayMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2.5 px-3 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] inline-flex items-center justify-center gap-1.5"
                    >
                      Pay via Razorpay Live (Enter ₹{inrApprox.toLocaleString('en-IN')})
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <a
                      href={upiHref}
                      className="w-full py-2.5 px-3 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 inline-flex items-center justify-center gap-1.5"
                    >
                      Pay ₹{inrApprox.toLocaleString('en-IN')} via GPay / UPI App
                    </a>
                  </div>
                  <div className="flex items-center justify-between gap-2 px-2.5 py-2 bg-white border border-emerald-200 rounded">
                    <span className="font-mono text-[11px] font-semibold text-[#0B1F3A] truncate">
                      {DEV_CONFIG.directUpiId}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(DEV_CONFIG.directUpiId).then(
                          () => notify(`Copied UPI ID: ${DEV_CONFIG.directUpiId}`, 'success'),
                          () => notify(DEV_CONFIG.directUpiId, 'info')
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-slate-300 rounded text-[#0B1F3A] hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      Copy
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Add <strong>{checkoutPlan.name} ({cycle})</strong> &amp; your email in the payment comment, or email your Payment ID / UTR to{' '}
                    <a href={`mailto:${DEV_CONFIG.supportEmail}`} className="underline font-medium text-[#0B1F3A]">
                      {DEV_CONFIG.supportEmail}
                    </a>{' '}
                    for verification &amp; activation.
                  </p>
                </div>
              );
            })()}

            {checkoutFeedback && (
              <div
                className={`mb-4 p-3 border rounded-md text-xs ${
                  checkoutPhase === 'activated'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : checkoutPhase === 'failed'
                      ? 'border-rose-300 bg-rose-50 text-rose-900'
                      : 'border-blue-200 bg-blue-50 text-blue-900'
                }`}
              >
                <p>{checkoutFeedback}</p>
                {lastPaymentRef && (
                  <p className="mt-1.5 font-mono text-[11px] opacity-80 break-all">
                    Order: {lastPaymentRef.orderId} · Payment: {lastPaymentRef.paymentId}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              {!paymentsDisabled && (
                <button
                  type="button"
                  disabled={!firebaseUser || isBusy || checkoutPhase === 'activated'}
                  onClick={() => void handleStartRazorpayCheckout()}
                  className="w-full py-2.5 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {checkoutPhase === 'creating_order'
                    ? 'Creating Order...'
                    : checkoutPhase === 'awaiting_checkout'
                      ? 'Waiting for Razorpay Checkout...'
                      : checkoutPhase === 'verifying_signature'
                        ? 'Verifying Signature...'
                        : checkoutPhase === 'activated'
                          ? 'Subscription Active'
                          : `Pay Now — $${(cycle === 'monthly' ? checkoutPlan.monthlyUsd : checkoutPlan.annualUsd).toLocaleString('en-US')} USD`}
                </button>
              )}

              {checkoutPhase === 'awaiting_webhook' && firebaseUser && (
                <button
                  type="button"
                  onClick={() => void loadVerifiedSubscriptions(firebaseUser)}
                  disabled={subsLoading}
                  className="w-full py-2 text-xs font-semibold border border-slate-300 text-[#0B1F3A] rounded-md hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  {subsLoading ? 'Checking PostgreSQL...' : 'Refresh Verified Status'}
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500 mt-4 leading-relaxed">
              {paymentsDisabled
                ? 'Direct live payments settle into the merchant account and are activated after Payment ID / UTR confirmation. Automatic server-verified activation turns on once DATABASE_URL and live Razorpay secrets are set.'
                : 'Subscriptions activate strictly after server-side signature verification and a confirmed payment.captured webhook recorded in Neon PostgreSQL.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

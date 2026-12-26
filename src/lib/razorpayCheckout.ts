const RAZORPAY_CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
const SCRIPT_TIMEOUT_MS = 15_000;

export interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayFailureResponse {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
    step?: string;
    source?: string;
  };
}

export interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  notes?: Record<string, string>;
  theme?: {
    color?: string;
  };
  modal?: {
    ondismiss?: () => void;
    escape?: boolean;
    backdropclose?: boolean;
  };
  handler: (response: RazorpaySuccessResponse) => void;
}

export interface RazorpayCheckoutInstance {
  open: () => void;
  close: () => void;
  on: (event: 'payment.failed', callback: (response: RazorpayFailureResponse) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayCheckoutInstance;
  }
}

export interface CreateRazorpayOrderPayload {
  purpose: 'subscription' | 'featured_listing' | 'order';
  receiptId: string;
  itemType?: 'product' | 'service';
  itemId?: string;
  quantity?: number;
  notes?: Record<string, string>;
}

export interface CreateRazorpayOrderResponse {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  status?: string;
  mode: 'test' | 'live';
}

export interface VerifyRazorpayPaymentResponse {
  verified: boolean;
  orderId?: string;
  paymentId?: string;
  activationStatus?: string;
  error?: string;
}

export interface VerifiedSubscriptionRecord {
  subscriptionId: string;
  userId: string;
  plan: 'pro' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  expectedAmountSubunit: number;
  currency: string;
  razorpayOrderId: string;
  verifiedPaymentId: string | null;
  status: 'pending_payment' | 'active' | 'payment_failed' | 'amount_mismatch';
  createdAt: string;
  updatedAt: string;
  activatedAt: string | null;
}

export interface VerifiedSubscriptionsResponse {
  activeSubscription: VerifiedSubscriptionRecord | null;
  subscriptions: VerifiedSubscriptionRecord[];
}

let scriptLoadPromise: Promise<void> | null = null;

/**
 * Dynamically loads the official Razorpay Checkout script once over HTTPS.
 * Clears cached promise on failure so subsequent retries can attempt loading again.
 */
export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout can only be loaded in a browser environment.'));
  }
  if (typeof window.Razorpay === 'function') {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`);
    const timer = window.setTimeout(() => {
      scriptLoadPromise = null;
      reject(new Error('Timed out while loading Razorpay Checkout.'));
    }, SCRIPT_TIMEOUT_MS);

    const cleanup = () => {
      window.clearTimeout(timer);
    };

    if (existing) {
      if (typeof window.Razorpay === 'function') {
        cleanup();
        resolve();
        return;
      }
      existing.addEventListener('load', () => {
        cleanup();
        if (typeof window.Razorpay === 'function') {
          resolve();
        } else {
          scriptLoadPromise = null;
          reject(new Error('Razorpay Checkout loaded without exposing window.Razorpay.'));
        }
      }, { once: true });
      existing.addEventListener('error', () => {
        cleanup();
        scriptLoadPromise = null;
        reject(new Error('Failed to load Razorpay Checkout script.'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      cleanup();
      if (typeof window.Razorpay === 'function') {
        resolve();
      } else {
        scriptLoadPromise = null;
        reject(new Error('Razorpay Checkout initialized incorrectly.'));
      }
    };
    script.onerror = () => {
      cleanup();
      script.remove();
      scriptLoadPromise = null;
      reject(new Error('Unable to load Razorpay Checkout. Please verify your network connection.'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

export async function createRazorpayOrderApi(
  idToken: string,
  payload: CreateRazorpayOrderPayload
): Promise<CreateRazorpayOrderResponse> {
  const res = await fetch('/api/payments/razorpay/create-order', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<CreateRazorpayOrderResponse> & { error?: string };
  if (!res.ok || !body.keyId || !body.orderId || typeof body.amount !== 'number' || !body.currency) {
    throw new Error(body.error || 'Unable to create Razorpay order.');
  }
  return {
    keyId: body.keyId,
    orderId: body.orderId,
    amount: body.amount,
    currency: body.currency,
    status: body.status,
    mode: body.mode || 'test',
  };
}

export async function verifyRazorpayPaymentApi(
  payload: RazorpaySuccessResponse,
  idToken?: string
): Promise<VerifyRazorpayPaymentResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch('/api/payments/razorpay/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as VerifyRazorpayPaymentResponse;
  if (!res.ok || !body.verified) {
    throw new Error(body.error || 'Payment signature verification failed.');
  }
  return body;
}

export async function fetchVerifiedSubscriptionsApi(idToken: string): Promise<VerifiedSubscriptionsResponse> {
  const res = await fetch('/api/subscriptions/me', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const body = (await res.json().catch(() => ({}))) as Partial<VerifiedSubscriptionsResponse> & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || 'Unable to load verified subscription status.');
  }
  return {
    activeSubscription: body.activeSubscription || null,
    subscriptions: Array.isArray(body.subscriptions) ? body.subscriptions : [],
  };
}

export function generateReceiptId(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
    : `${Date.now()}${Math.floor(Math.random() * 10000)}`;
  return `${prefix}_${rand}`.slice(0, 40);
}

export function generateSubscriptionRecordId(uid: string, plan: 'pro' | 'enterprise'): string {
  const shortUid = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'usr';
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
    : `${Date.now()}`;
  return `sub_${plan}_${shortUid}_${rand}`.slice(0, 120);
}

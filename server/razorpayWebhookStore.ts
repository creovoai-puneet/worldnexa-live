import crypto from 'node:crypto';

export interface WebhookPaymentInput {
  id: string;
  orderId?: string;
  amountSubunit: number;
  currency: string;
  method?: string;
  email?: string;
  contact?: string;
  errorCode?: string;
  errorDescription?: string;
  purpose?: string;
  subscriptionIdNote?: string;
  orderRefIdNote?: string;
}

export interface WebhookEventInput {
  eventId: string;
  event: string;
  payment?: WebhookPaymentInput;
}

export interface WebhookOutcome {
  httpStatus: number;
  body: Record<string, unknown>;
}

export interface SubscriptionSummary {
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

export type PendingRecordInput =
  | {
      kind: 'subscription';
      subscriptionId: string;
      userId: string;
      plan: 'pro' | 'enterprise';
      billingCycle: 'monthly' | 'annual';
      expectedAmountSubunit: number;
      currency: string;
      razorpayOrderId: string;
    }
  | {
      kind: 'order';
      orderRefId: string;
      buyerId: string;
      expectedAmountSubunit: number;
      currency: string;
      razorpayOrderId: string;
    };

export class DatabaseNotConfiguredError extends Error {
  constructor(message = 'DATABASE_URL is not configured on the server.') {
    super(message);
    this.name = 'DatabaseNotConfiguredError';
  }
}

export interface CatalogItemRecord {
  itemId: string;
  itemType: 'product' | 'service';
  title: string;
  sellerId: string;
  unitPriceSubunit: number;
  currency: string;
  minQuantity: number;
  maxQuantity: number;
  active: boolean;
}

export interface PaymentRepository {
  isConfigured(): boolean;
  registerPendingRecord(input: PendingRecordInput): Promise<void>;
  processWebhookEvent(input: WebhookEventInput): Promise<WebhookOutcome>;
  getUserSubscriptions(userId: string): Promise<SubscriptionSummary[]>;
  getCatalogItem(itemId: string, itemType: 'product' | 'service'): Promise<CatalogItemRecord | null>;
}

export function subunitMultiplierForCurrency(currency: string): number {
  return currency.toUpperCase() === 'JPY' ? 1 : 100;
}

export function deriveFallbackEventId(eventType: string, paymentId: string, orderId: string, rawBody: Buffer): string {
  const hash = crypto
    .createHash('sha256')
    .update(eventType)
    .update('|')
    .update(paymentId)
    .update('|')
    .update(orderId)
    .update('|')
    .update(rawBody)
    .digest('hex');
  return `derived_${hash.slice(0, 32)}`;
}

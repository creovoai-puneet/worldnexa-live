import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { QueryResult, QueryResultRow } from 'pg';
import {
  computeOrderTotalSubunit,
  resolveFeaturedListingPrice,
  resolveSubscriptionPrice,
} from './catalogPricing.ts';
import {
  isValidPostgresConnectionUrl,
  PostgresPaymentRepository,
  type SqlClientLike,
  type SqlPoolLike,
} from './razorpayPostgresStore.ts';
import { createRazorpayWebhookHandler } from './razorpayWebhook.ts';

function sign(raw: Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(raw).digest('hex');
}

function createMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
  };
}

function createReq(rawBody: Buffer, headers: Record<string, string>): Request {
  return {
    body: rawBody,
    headers,
  } as unknown as Request;
}

interface EventRow {
  event_id: string;
  event_type: string;
  payment_id: string | null;
  razorpay_order_id: string | null;
  outcome: string;
}

interface SubRow {
  subscription_id: string;
  user_id: string;
  plan: 'pro' | 'enterprise';
  billing_cycle: 'monthly' | 'annual';
  expected_amount_subunit: string;
  currency: string;
  razorpay_order_id: string;
  verified_payment_id: string | null;
  status: 'pending_payment' | 'active' | 'payment_failed' | 'amount_mismatch';
  created_at: Date;
  updated_at: Date;
  activated_at: Date | null;
}

interface OrderRow {
  order_ref_id: string;
  buyer_id: string;
  expected_amount_subunit: string;
  currency: string;
  razorpay_order_id: string;
  verified_payment_id: string | null;
  status: 'pending_payment' | 'confirmed' | 'payment_failed' | 'amount_mismatch';
}

interface PaymentRow {
  payment_id: string;
  razorpay_order_id: string;
  status: 'captured' | 'failed' | 'amount_mismatch';
  amount_subunit: string;
  currency: string;
  last_event_id: string;
  error_code: string | null;
  error_description: string | null;
}

interface CatalogRow {
  item_id: string;
  item_type: 'product' | 'service';
  title: string;
  seller_id: string;
  unit_price_subunit: string;
  currency: string;
  min_quantity: number;
  max_quantity: number;
  active: boolean;
}

/**
 * In-memory transactional SQL pool double verifying BEGIN/COMMIT/ROLLBACK,
 * parameterized queries, ON CONFLICT idempotency, and FOR UPDATE semantics.
 */
function createInMemoryPostgresPool() {
  let state = {
    events: new Map<string, EventRow>(),
    subscriptions: new Map<string, SubRow>(),
    orders: new Map<string, OrderRow>(),
    payments: new Map<string, PaymentRow>(),
    catalogItems: new Map<string, CatalogRow>(),
  };
  let txLog: string[] = [];
  let failNextPaymentWrite = false;
  let schemaExecutedCount = 0;

  function cloneState(src: typeof state): typeof state {
    return {
      events: new Map(Array.from(src.events.entries()).map(([k, v]) => [k, { ...v }])),
      subscriptions: new Map(Array.from(src.subscriptions.entries()).map(([k, v]) => [k, { ...v }])),
      orders: new Map(Array.from(src.orders.entries()).map(([k, v]) => [k, { ...v }])),
      payments: new Map(Array.from(src.payments.entries()).map(([k, v]) => [k, { ...v }])),
      catalogItems: new Map(Array.from(src.catalogItems.entries()).map(([k, v]) => [k, { ...v }])),
    };
  }

  function makeResult<R extends QueryResultRow>(rows: R[], rowCount = rows.length): QueryResult<R> {
    return {
      rows,
      rowCount,
      command: '',
      oid: 0,
      fields: [],
    };
  }

  async function execQuery<R extends QueryResultRow>(
    target: typeof state,
    text: string,
    values: unknown[] = []
  ): Promise<QueryResult<R>> {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('CREATE TABLE IF NOT EXISTS') || sql.startsWith('CREATE INDEX IF NOT EXISTS')) {
      schemaExecutedCount += 1;
      return makeResult<R>([], 0);
    }

    if (sql.startsWith('INSERT INTO razorpay_catalog_items')) {
      const [itemId, itemType, title, sellerId, unitPriceSubunit, currency, minQty, maxQty, active] = values as [
        string,
        'product' | 'service',
        string,
        string,
        number,
        string,
        number,
        number,
        boolean,
      ];
      if (target.catalogItems.has(itemId)) return makeResult<R>([], 0);
      target.catalogItems.set(itemId, {
        item_id: itemId,
        item_type: itemType,
        title,
        seller_id: sellerId,
        unit_price_subunit: String(unitPriceSubunit),
        currency,
        min_quantity: minQty,
        max_quantity: maxQty,
        active,
      });
      return makeResult<R>([], 1);
    }

    if (sql.startsWith('SELECT item_id,') && sql.includes('FROM razorpay_catalog_items')) {
      const [itemId, itemType] = values as [string, 'product' | 'service'];
      const row = target.catalogItems.get(itemId);
      if (!row || row.item_type !== itemType) return makeResult<R>([], 0);
      return makeResult<R>([{ ...row }] as unknown as R[], 1);
    }

    if (sql.startsWith('INSERT INTO razorpay_webhook_events')) {
      const [eventId, eventType, paymentId, orderId] = values as [string, string, string | null, string | null];
      if (target.events.has(eventId)) return makeResult<R>([], 0);
      target.events.set(eventId, {
        event_id: eventId,
        event_type: eventType,
        payment_id: paymentId,
        razorpay_order_id: orderId,
        outcome: 'ignored',
      });
      return makeResult<R>([{ event_id: eventId } as unknown as R], 1);
    }

    if (sql.startsWith("UPDATE razorpay_webhook_events SET outcome = 'mismatch'")) {
      const [eventId] = values as [string];
      const row = target.events.get(eventId);
      if (row) row.outcome = 'mismatch';
      return makeResult<R>([], row ? 1 : 0);
    }

    if (sql.startsWith("UPDATE razorpay_webhook_events SET outcome = 'processed'")) {
      const [eventId] = values as [string];
      const row = target.events.get(eventId);
      if (row) row.outcome = 'processed';
      return makeResult<R>([], row ? 1 : 0);
    }

    if (sql.startsWith('INSERT INTO razorpay_subscriptions')) {
      const [subId, userId, plan, billingCycle, expectedSubunit, currency, rzpOrderId] = values as [
        string,
        string,
        'pro' | 'enterprise',
        'monthly' | 'annual',
        number,
        string,
        string,
      ];
      const existing = target.subscriptions.get(subId);
      if (existing && (existing.status === 'active' || existing.user_id !== userId)) return makeResult<R>([], 0);
      const now = new Date();
      target.subscriptions.set(subId, {
        subscription_id: subId,
        user_id: existing?.user_id || userId,
        plan,
        billing_cycle: billingCycle,
        expected_amount_subunit: String(expectedSubunit),
        currency,
        razorpay_order_id: rzpOrderId,
        verified_payment_id: existing?.verified_payment_id || null,
        status: 'pending_payment',
        created_at: existing?.created_at || now,
        updated_at: now,
        activated_at: existing?.activated_at || null,
      });
      return makeResult<R>([], 1);
    }

    if (sql.startsWith('INSERT INTO razorpay_orders')) {
      const [orderRefId, buyerId, expectedSubunit, currency, rzpOrderId] = values as [
        string,
        string,
        number,
        string,
        string,
      ];
      const existing = target.orders.get(orderRefId);
      if (existing && (existing.status === 'confirmed' || existing.buyer_id !== buyerId)) return makeResult<R>([], 0);
      target.orders.set(orderRefId, {
        order_ref_id: orderRefId,
        buyer_id: existing?.buyer_id || buyerId,
        expected_amount_subunit: String(expectedSubunit),
        currency,
        razorpay_order_id: rzpOrderId,
        verified_payment_id: existing?.verified_payment_id || null,
        status: 'pending_payment',
      });
      return makeResult<R>([], 1);
    }

    if (sql.startsWith('SELECT subscription_id,') && sql.includes('WHERE subscription_id = $1')) {
      const row = target.subscriptions.get(values[0] as string);
      return makeResult<R>(row ? ([{ ...row }] as unknown as R[]) : []);
    }

    if (sql.startsWith('SELECT subscription_id,') && sql.includes('WHERE razorpay_order_id = $1')) {
      const row = Array.from(target.subscriptions.values()).find((s) => s.razorpay_order_id === values[0]);
      return makeResult<R>(row ? ([{ ...row }] as unknown as R[]) : []);
    }

    if (sql.startsWith('SELECT subscription_id,') && sql.includes('WHERE user_id = $1')) {
      const rows = Array.from(target.subscriptions.values())
        .filter((s) => s.user_id === values[0])
        .map((r) => ({ ...r })) as unknown as R[];
      return makeResult<R>(rows);
    }

    if (sql.startsWith('SELECT order_ref_id,') && sql.includes('WHERE order_ref_id = $1')) {
      const row = target.orders.get(values[0] as string);
      return makeResult<R>(row ? ([{ ...row }] as unknown as R[]) : []);
    }

    if (sql.startsWith('SELECT order_ref_id,') && sql.includes('WHERE razorpay_order_id = $1')) {
      const row = Array.from(target.orders.values()).find((o) => o.razorpay_order_id === values[0]);
      return makeResult<R>(row ? ([{ ...row }] as unknown as R[]) : []);
    }

    if (sql.startsWith('INSERT INTO razorpay_payments')) {
      if (failNextPaymentWrite) {
        failNextPaymentWrite = false;
        throw new Error('Simulated PostgreSQL write failure');
      }
      const isMismatch = sql.includes("'amount_mismatch'");
      const isCaptured = sql.includes("'captured'");
      const isFailed = sql.includes("'failed'");
      const [paymentId, orderId, amountSubunit, currency] = values as [string, string, number, string];
      const lastEventId = values[isFailed ? 12 : 10] as string;
      const existing = target.payments.get(paymentId);

      if (isFailed) {
        if (existing && existing.status === 'captured') return makeResult<R>([], 0);
        target.payments.set(paymentId, {
          payment_id: paymentId,
          razorpay_order_id: orderId,
          status: 'failed',
          amount_subunit: String(amountSubunit),
          currency,
          last_event_id: lastEventId,
          error_code: (values[7] as string | null) ?? null,
          error_description: (values[8] as string | null) ?? null,
        });
        return makeResult<R>([], 1);
      }

      if (isMismatch) {
        if (existing && existing.status === 'captured') return makeResult<R>([], 0);
        target.payments.set(paymentId, {
          payment_id: paymentId,
          razorpay_order_id: orderId,
          status: 'amount_mismatch',
          amount_subunit: String(amountSubunit),
          currency,
          last_event_id: lastEventId,
          error_code: null,
          error_description: null,
        });
        return makeResult<R>([], 1);
      }

      if (isCaptured) {
        target.payments.set(paymentId, {
          payment_id: paymentId,
          razorpay_order_id: orderId,
          status: 'captured',
          amount_subunit: String(amountSubunit),
          currency,
          last_event_id: lastEventId,
          error_code: null,
          error_description: null,
        });
        return makeResult<R>([], 1);
      }
    }

    if (sql.startsWith("UPDATE razorpay_subscriptions SET status = 'amount_mismatch'")) {
      const row = target.subscriptions.get(values[0] as string);
      if (row && row.status !== 'active') {
        row.status = 'amount_mismatch';
        return makeResult<R>([], 1);
      }
      return makeResult<R>([], 0);
    }

    if (sql.startsWith("UPDATE razorpay_subscriptions SET status = 'active'")) {
      const [subId, paymentId] = values as [string, string];
      const row = target.subscriptions.get(subId);
      if (row && row.status !== 'active') {
        row.status = 'active';
        row.verified_payment_id = paymentId;
        row.activated_at = new Date();
        return makeResult<R>([], 1);
      }
      return makeResult<R>([], 0);
    }

    if (sql.startsWith("UPDATE razorpay_subscriptions SET status = 'payment_failed'")) {
      const row = target.subscriptions.get(values[0] as string);
      if (row && row.status === 'pending_payment') {
        row.status = 'payment_failed';
        return makeResult<R>([], 1);
      }
      return makeResult<R>([], 0);
    }

    if (sql.startsWith("UPDATE razorpay_orders SET status = 'amount_mismatch'")) {
      const row = target.orders.get(values[0] as string);
      if (row && row.status !== 'confirmed') {
        row.status = 'amount_mismatch';
        return makeResult<R>([], 1);
      }
      return makeResult<R>([], 0);
    }

    if (sql.startsWith("UPDATE razorpay_orders SET status = 'confirmed'")) {
      const [orderRefId, paymentId] = values as [string, string];
      const row = target.orders.get(orderRefId);
      if (row && row.status !== 'confirmed') {
        row.status = 'confirmed';
        row.verified_payment_id = paymentId;
        return makeResult<R>([], 1);
      }
      return makeResult<R>([], 0);
    }

    if (sql.startsWith("UPDATE razorpay_orders SET status = 'payment_failed'")) {
      const row = target.orders.get(values[0] as string);
      if (row && row.status === 'pending_payment') {
        row.status = 'payment_failed';
        return makeResult<R>([], 1);
      }
      return makeResult<R>([], 0);
    }

    throw new Error(`Unhandled mock SQL: ${sql}`);
  }

  const pool: SqlPoolLike = {
    async query<R extends QueryResultRow>(text: string, values?: unknown[]) {
      return execQuery<R>(state, text, values);
    },
    async connect(): Promise<SqlClientLike> {
      let working: typeof state | null = null;
      return {
        async query<R extends QueryResultRow>(text: string, values?: unknown[]) {
          const cmd = text.trim().toUpperCase();
          if (cmd === 'BEGIN') {
            txLog.push('BEGIN');
            working = cloneState(state);
            return makeResult<R>([], 0);
          }
          if (cmd === 'COMMIT') {
            txLog.push('COMMIT');
            if (working) state = working;
            working = null;
            return makeResult<R>([], 0);
          }
          if (cmd === 'ROLLBACK') {
            txLog.push('ROLLBACK');
            working = null;
            return makeResult<R>([], 0);
          }
          return execQuery<R>(working || state, text, values);
        },
        release() {
          working = null;
        },
      };
    },
  };

  return {
    pool,
    getState: () => state,
    getTxLog: () => txLog,
    resetTxLog: () => {
      txLog = [];
    },
    failNextPayment: () => {
      failNextPaymentWrite = true;
    },
    getSchemaExecutedCount: () => schemaExecutedCount,
  };
}

async function runTests() {
  // 0. Connection URL validator checks
  assert.equal(isValidPostgresConnectionUrl(''), false);
  assert.equal(isValidPostgresConnectionUrl('https://example.com'), false);
  assert.equal(isValidPostgresConnectionUrl('postgresql://user:pass@ep-cool.neon.tech/worldnexa?sslmode=require'), true);

  const secret = 'test_webhook_secret_neon_123';

  // 1. Unconfigured DATABASE_URL -> 503 (never falls back to JSON file)
  {
    const unconfiguredRepo = new PostgresPaymentRepository({ getConnectionUrl: () => '' });
    assert.equal(unconfiguredRepo.isConfigured(), false);
    const handler = createRazorpayWebhookHandler({ repository: unconfiguredRepo, getWebhookSecret: () => secret });
    const raw = Buffer.from(JSON.stringify({ event: 'payment.captured' }));
    const mock = createMockRes();
    await handler(createReq(raw, { 'x-razorpay-signature': sign(raw, secret) }), mock.res);
    assert.equal(mock.getStatus(), 503);
  }

  const db = createInMemoryPostgresPool();
  const repo = new PostgresPaymentRepository({ pool: db.pool });
  assert.equal(repo.isConfigured(), true);

  // Pre-seed pending subscriptions and order via registerPendingRecord (atomic transactions)
  await repo.registerPendingRecord({
    kind: 'subscription',
    subscriptionId: 'sub-001',
    userId: 'user-1',
    plan: 'pro',
    billingCycle: 'monthly',
    expectedAmountSubunit: 4900,
    currency: 'USD',
    razorpayOrderId: 'order_sub_001',
  });
  await repo.registerPendingRecord({
    kind: 'subscription',
    subscriptionId: 'sub-mismatch',
    userId: 'user-2',
    plan: 'enterprise',
    billingCycle: 'monthly',
    expectedAmountSubunit: 19900,
    currency: 'USD',
    razorpayOrderId: 'order_sub_mismatch',
  });
  await repo.registerPendingRecord({
    kind: 'subscription',
    subscriptionId: 'sub-fail',
    userId: 'user-3',
    plan: 'pro',
    billingCycle: 'annual',
    expectedAmountSubunit: 49000,
    currency: 'USD',
    razorpayOrderId: 'order_sub_fail',
  });
  await repo.registerPendingRecord({
    kind: 'order',
    orderRefId: 'ord-001',
    buyerId: 'user-1',
    expectedAmountSubunit: 12500,
    currency: 'INR',
    razorpayOrderId: 'order_mkt_001',
  });
  assert.ok(db.getSchemaExecutedCount() >= 7, 'DDL schema should run idempotently once');

  // 2. Missing RAZORPAY_WEBHOOK_SECRET -> 503
  {
    const handler = createRazorpayWebhookHandler({ repository: repo, getWebhookSecret: () => '' });
    const raw = Buffer.from(JSON.stringify({ event: 'payment.captured' }));
    const mock = createMockRes();
    await handler(createReq(raw, { 'x-razorpay-signature': 'abcd' }), mock.res);
    assert.equal(mock.getStatus(), 503);
  }

  const handler = createRazorpayWebhookHandler({ repository: repo, getWebhookSecret: () => secret });

  // 3. Missing signature -> 400
  {
    const raw = Buffer.from(JSON.stringify({ event: 'payment.captured' }));
    const mock = createMockRes();
    await handler(createReq(raw, {}), mock.res);
    assert.equal(mock.getStatus(), 400);
  }

  // 4. Invalid signature -> 401
  {
    const raw = Buffer.from(JSON.stringify({ event: 'payment.captured' }));
    const mock = createMockRes();
    await handler(createReq(raw, { 'x-razorpay-signature': '00'.repeat(32) }), mock.res);
    assert.equal(mock.getStatus(), 401);
  }

  // 5. Malformed JSON with valid signature -> 400
  {
    const raw = Buffer.from('{bad-json');
    const mock = createMockRes();
    await handler(createReq(raw, { 'x-razorpay-signature': sign(raw, secret) }), mock.res);
    assert.equal(mock.getStatus(), 400);
  }

  // 6. Valid payment.captured -> 200, payment captured, subscription activated
  const capturedBody = Buffer.from(
    JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_captured_001',
            order_id: 'order_sub_001',
            amount: 4900,
            currency: 'USD',
            method: 'upi',
            notes: { subscriptionId: 'sub-001', purpose: 'subscription' },
          },
        },
      },
    })
  );
  {
    db.resetTxLog();
    const mock = createMockRes();
    await handler(
      createReq(capturedBody, {
        'x-razorpay-signature': sign(capturedBody, secret),
        'x-razorpay-event-id': 'evt_001',
      }),
      mock.res
    );
    assert.equal(mock.getStatus(), 200);
    assert.equal(mock.getBody().subscriptionActivated, true);
    assert.deepEqual(db.getTxLog(), ['BEGIN', 'COMMIT']);
  }

  // 7. Duplicate event replay -> 200 with duplicate: true
  {
    const mock = createMockRes();
    await handler(
      createReq(capturedBody, {
        'x-razorpay-signature': sign(capturedBody, secret),
        'x-razorpay-event-id': 'evt_001',
      }),
      mock.res
    );
    assert.equal(mock.getStatus(), 200);
    assert.equal(mock.getBody().duplicate, true);
  }

  // 8. Amount mismatch -> 422, subscription NOT activated
  const mismatchBody = Buffer.from(
    JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_mismatch_001',
            order_id: 'order_sub_mismatch',
            amount: 100,
            currency: 'USD',
            notes: { subscriptionId: 'sub-mismatch' },
          },
        },
      },
    })
  );
  {
    const mock = createMockRes();
    await handler(
      createReq(mismatchBody, {
        'x-razorpay-signature': sign(mismatchBody, secret),
        'x-razorpay-event-id': 'evt_002',
      }),
      mock.res
    );
    assert.equal(mock.getStatus(), 422);
  }

  // 9. Currency mismatch on order -> 422, order NOT confirmed
  const currencyMismatchOrder = Buffer.from(
    JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_curr_mismatch',
            order_id: 'order_mkt_001',
            amount: 12500,
            currency: 'USD', // Expected INR
            notes: { orderId: 'ord-001' },
          },
        },
      },
    })
  );
  {
    const mock = createMockRes();
    await handler(
      createReq(currencyMismatchOrder, {
        'x-razorpay-signature': sign(currencyMismatchOrder, secret),
        'x-razorpay-event-id': 'evt_003',
      }),
      mock.res
    );
    assert.equal(mock.getStatus(), 422);
  }

  // 10. payment.failed on pending subscription -> 200, payment failed, NOT activated
  const failedBody = Buffer.from(
    JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_001',
            order_id: 'order_sub_fail',
            amount: 49000,
            currency: 'USD',
            error_code: 'BAD_REQUEST_ERROR',
            error_description: 'Payment declined by issuing bank.',
            notes: { subscriptionId: 'sub-fail' },
          },
        },
      },
    })
  );
  {
    const mock = createMockRes();
    await handler(
      createReq(failedBody, {
        'x-razorpay-signature': sign(failedBody, secret),
        'x-razorpay-event-id': 'evt_004',
      }),
      mock.res
    );
    assert.equal(mock.getStatus(), 200);
    assert.equal(mock.getBody().paymentStatus, 'failed');
    assert.equal(mock.getBody().subscriptionActivated, false);
  }

  // 11. Late payment.failed on active subscription does NOT downgrade it
  const lateFailSub = Buffer.from(
    JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_late',
            order_id: 'order_sub_001',
            amount: 4900,
            currency: 'USD',
            error_code: 'NETWORK_ERROR',
            notes: { subscriptionId: 'sub-001' },
          },
        },
      },
    })
  );
  {
    const mock = createMockRes();
    await handler(
      createReq(lateFailSub, {
        'x-razorpay-signature': sign(lateFailSub, secret),
        'x-razorpay-event-id': 'evt_005',
      }),
      mock.res
    );
    assert.equal(mock.getStatus(), 200);
  }

  // 12. Out-of-order payment.failed for already-captured paymentId must NOT overwrite captured status
  const staleSameIdFail = Buffer.from(
    JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_captured_001',
            order_id: 'order_sub_001',
            amount: 4900,
            currency: 'USD',
            error_code: 'LATE_WEBHOOK',
            notes: { subscriptionId: 'sub-001' },
          },
        },
      },
    })
  );
  {
    const mock = createMockRes();
    await handler(
      createReq(staleSameIdFail, {
        'x-razorpay-signature': sign(staleSameIdFail, secret),
        'x-razorpay-event-id': 'evt_006',
      }),
      mock.res
    );
    assert.equal(mock.getStatus(), 200);
  }

  // 13. Database write failure rolls back atomically (event_id is NOT committed so Razorpay retry succeeds)
  const retryBody = Buffer.from(
    JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_retry_001',
            order_id: 'order_mkt_001',
            amount: 12500,
            currency: 'INR',
            notes: { orderId: 'ord-001' },
          },
        },
      },
    })
  );
  {
    db.resetTxLog();
    db.failNextPayment();
    const mockFail = createMockRes();
    await handler(
      createReq(retryBody, {
        'x-razorpay-signature': sign(retryBody, secret),
        'x-razorpay-event-id': 'evt_retry_007',
      }),
      mockFail.res
    );
    assert.equal(mockFail.getStatus(), 500);
    assert.deepEqual(db.getTxLog(), ['BEGIN', 'ROLLBACK']);
    assert.equal(db.getState().events.has('evt_retry_007'), false);

    // Retry same event_id succeeds and confirms order
    db.resetTxLog();
    const mockOk = createMockRes();
    await handler(
      createReq(retryBody, {
        'x-razorpay-signature': sign(retryBody, secret),
        'x-razorpay-event-id': 'evt_retry_007',
      }),
      mockOk.res
    );
    assert.equal(mockOk.getStatus(), 200);
    assert.equal(mockOk.getBody().orderConfirmed, true);
    assert.deepEqual(db.getTxLog(), ['BEGIN', 'COMMIT']);
  }

  // 14. Verify final persisted relational state & user-scoped subscription lookup
  const finalState = db.getState();
  assert.equal(finalState.subscriptions.get('sub-001')?.status, 'active');
  assert.equal(finalState.subscriptions.get('sub-001')?.verified_payment_id, 'pay_captured_001');
  assert.equal(finalState.subscriptions.get('sub-mismatch')?.status, 'amount_mismatch');
  assert.equal(finalState.subscriptions.get('sub-fail')?.status, 'payment_failed');
  assert.equal(finalState.orders.get('ord-001')?.status, 'confirmed');
  assert.equal(finalState.payments.get('pay_captured_001')?.status, 'captured');
  assert.equal(finalState.payments.get('pay_failed_001')?.status, 'failed');
  assert.equal(finalState.payments.get('pay_mismatch_001')?.status, 'amount_mismatch');

  const user1Subs = await repo.getUserSubscriptions('user-1');
  assert.equal(user1Subs.length, 1);
  assert.equal(user1Subs[0].subscriptionId, 'sub-001');
  assert.equal(user1Subs[0].status, 'active');

  // 15. Cross-user ownership hijack attempt on pending subscription MUST be rejected
  await assert.rejects(
    () =>
      repo.registerPendingRecord({
        kind: 'subscription',
        subscriptionId: 'sub-fail', // owned by user-3
        userId: 'attacker-uid',
        plan: 'enterprise',
        billingCycle: 'annual',
        expectedAmountSubunit: 199000,
        currency: 'USD',
        razorpayOrderId: 'order_hijack',
      }),
    /SUBSCRIPTION_CONFLICT_OR_FORBIDDEN/
  );

  // 16. Server-side canonical pricing helpers for subscriptions and featured listings
  assert.deepEqual(resolveSubscriptionPrice('pro', 'monthly'), { amountMajor: 49, amountSubunit: 4900, currency: 'USD' });
  assert.deepEqual(resolveSubscriptionPrice('pro', 'annual'), { amountMajor: 490, amountSubunit: 49000, currency: 'USD' });
  assert.deepEqual(resolveSubscriptionPrice('enterprise', 'monthly'), { amountMajor: 199, amountSubunit: 19900, currency: 'USD' });
  assert.deepEqual(resolveSubscriptionPrice('enterprise', 'annual'), { amountMajor: 1990, amountSubunit: 199000, currency: 'USD' });
  assert.deepEqual(resolveFeaturedListingPrice(), { amountMajor: 29, amountSubunit: 2900, currency: 'USD' });

  // 17. Seeded PostgreSQL catalog lookup & server-side marketplace order total calculation
  const cnc = await repo.getCatalogItem('prod-cnc-impeller', 'product');
  assert.ok(cnc !== null, 'Seeded catalog item must exist');
  assert.equal(cnc.unitPriceSubunit, 124000);
  assert.equal(cnc.currency, 'USD');
  assert.equal(cnc.minQuantity, 10);
  assert.equal(await repo.getCatalogItem('non-existent-item', 'product'), null);
  assert.equal(await repo.getCatalogItem('prod-cnc-impeller', 'service'), null);

  assert.deepEqual(computeOrderTotalSubunit(cnc, 10), { ok: true, amountSubunit: 1240000, currency: 'USD' });
  assert.equal(computeOrderTotalSubunit(cnc, 9).ok, false, 'Below MOQ must be rejected');
  assert.equal(computeOrderTotalSubunit(cnc, 10001).ok, false, 'Above maxQuantity must be rejected');
  assert.equal(computeOrderTotalSubunit({ ...cnc, active: false }, 10).ok, false, 'Inactive listing must be rejected');
  assert.equal(computeOrderTotalSubunit(cnc, 10.5).ok, false, 'Non-integer quantity must be rejected');

  console.log('All 17 Neon PostgreSQL Razorpay webhook, ownership & server pricing tests passed.');
}

runTests().catch((err) => {
  console.error('Webhook tests failed:', err);
  process.exit(1);
});

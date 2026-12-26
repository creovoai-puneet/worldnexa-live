import pg, { type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { DEFAULT_CATALOG_ITEMS } from './catalogPricing.ts';
import {
  DatabaseNotConfiguredError,
  type CatalogItemRecord,
  type PaymentRepository,
  type PendingRecordInput,
  type SubscriptionSummary,
  type WebhookEventInput,
  type WebhookOutcome,
} from './razorpayWebhookStore.ts';

const { Pool } = pg;

export interface SqlClientLike {
  query<R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<R>>;
  release(err?: Error | boolean): void;
}

export interface SqlPoolLike {
  query<R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<R>>;
  connect(): Promise<SqlClientLike>;
  end?(): Promise<void>;
}

const SCHEMA_DDL_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS razorpay_webhook_events (
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    payment_id TEXT,
    razorpay_order_id TEXT,
    outcome TEXT NOT NULL CHECK (outcome IN ('processed', 'ignored', 'mismatch')),
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS razorpay_orders (
    order_ref_id TEXT PRIMARY KEY,
    buyer_id TEXT NOT NULL,
    expected_amount_subunit BIGINT NOT NULL CHECK (expected_amount_subunit > 0),
    currency CHAR(3) NOT NULL,
    razorpay_order_id TEXT NOT NULL UNIQUE,
    verified_payment_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending_payment', 'confirmed', 'payment_failed', 'amount_mismatch')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS razorpay_subscriptions (
    subscription_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan TEXT NOT NULL CHECK (plan IN ('pro', 'enterprise')),
    billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
    expected_amount_subunit BIGINT NOT NULL CHECK (expected_amount_subunit > 0),
    currency CHAR(3) NOT NULL,
    razorpay_order_id TEXT NOT NULL UNIQUE,
    verified_payment_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending_payment', 'active', 'payment_failed', 'amount_mismatch')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    activated_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_razorpay_subscriptions_user_status
    ON razorpay_subscriptions (user_id, status)`,
  `CREATE TABLE IF NOT EXISTS razorpay_payments (
    payment_id TEXT PRIMARY KEY,
    razorpay_order_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('captured', 'failed', 'amount_mismatch')),
    amount_subunit BIGINT NOT NULL CHECK (amount_subunit >= 0),
    currency CHAR(3) NOT NULL,
    method TEXT,
    email TEXT,
    contact TEXT,
    error_code TEXT,
    error_description TEXT,
    purpose TEXT,
    subscription_id TEXT,
    order_ref_id TEXT,
    last_event_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    captured_at TIMESTAMPTZ,
    failed_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_razorpay_payments_order_id
    ON razorpay_payments (razorpay_order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_razorpay_payments_subscription_id
    ON razorpay_payments (subscription_id)`,
  `CREATE TABLE IF NOT EXISTS razorpay_catalog_items (
    item_id TEXT PRIMARY KEY,
    item_type TEXT NOT NULL CHECK (item_type IN ('product', 'service')),
    title TEXT NOT NULL,
    seller_id TEXT NOT NULL,
    unit_price_subunit BIGINT NOT NULL CHECK (unit_price_subunit > 0),
    currency CHAR(3) NOT NULL,
    min_quantity INTEGER NOT NULL DEFAULT 1 CHECK (min_quantity >= 1),
    max_quantity INTEGER NOT NULL DEFAULT 100000 CHECK (max_quantity >= min_quantity),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
];

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

interface SubscriptionRow {
  subscription_id: string;
  user_id: string;
  plan: 'pro' | 'enterprise';
  billing_cycle: 'monthly' | 'annual';
  expected_amount_subunit: string | number;
  currency: string;
  razorpay_order_id: string;
  verified_payment_id: string | null;
  status: 'pending_payment' | 'active' | 'payment_failed' | 'amount_mismatch';
  created_at: Date | string;
  updated_at: Date | string;
  activated_at: Date | string | null;
}

interface OrderRow {
  order_ref_id: string;
  buyer_id: string;
  expected_amount_subunit: string | number;
  currency: string;
  razorpay_order_id: string;
  verified_payment_id: string | null;
  status: 'pending_payment' | 'confirmed' | 'payment_failed' | 'amount_mismatch';
}

function toBigIntSubunit(value: string | number): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error('Payment subunit amount is not a safe integer.');
    }
    return BigInt(value);
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error('Stored subunit amount is invalid.');
  }
  return BigInt(trimmed);
}

function toIsoString(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function isLocalConnectionUrl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
  } catch {
    return false;
  }
}

export function isValidPostgresConnectionUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'postgresql:' || parsed.protocol === 'postgres:';
  } catch {
    return false;
  }
}

/**
 * Transactional Neon Serverless PostgreSQL repository for Razorpay webhook
 * idempotency, payment audit history, order confirmation, and subscription activation.
 * Uses lazy pooling (no eager startup probe) and strict parameterized SQL.
 */
export class PostgresPaymentRepository implements PaymentRepository {
  private readonly getConnectionUrl: () => string;
  private injectedPool: SqlPoolLike | null;
  private activeUrl = '';
  private pool: SqlPoolLike | null = null;
  private schemaReadyPromise: Promise<void> | null = null;

  constructor(options: { getConnectionUrl?: () => string; pool?: SqlPoolLike } = {}) {
    this.getConnectionUrl = options.getConnectionUrl ?? (() => (process.env.DATABASE_URL || '').trim());
    this.injectedPool = options.pool ?? null;
  }

  isConfigured(): boolean {
    if (this.injectedPool) return true;
    return isValidPostgresConnectionUrl(this.getConnectionUrl());
  }

  private getPool(): SqlPoolLike {
    if (this.injectedPool) return this.injectedPool;
    const url = this.getConnectionUrl().trim();
    if (!isValidPostgresConnectionUrl(url)) {
      throw new DatabaseNotConfiguredError('DATABASE_URL is not configured with a valid PostgreSQL URL.');
    }
    if (!this.pool || this.activeUrl !== url) {
      this.activeUrl = url;
      this.schemaReadyPromise = null;
      const isLocal = isLocalConnectionUrl(url);
      this.pool = new Pool({
        connectionString: url,
        // Neon requires TLS; verify server certificate strictly in non-local environments.
        ssl: isLocal ? false : { rejectUnauthorized: true },
        max: 5,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      });
    }
    return this.pool;
  }

  private async ensureSchema(pool: SqlPoolLike): Promise<void> {
    if (!this.schemaReadyPromise) {
      this.schemaReadyPromise = (async () => {
        for (const ddl of SCHEMA_DDL_STATEMENTS) {
          await pool.query(ddl);
        }
        // Idempotently seed authoritative starter catalog prices (never overwrites existing rows).
        for (const item of DEFAULT_CATALOG_ITEMS) {
          await pool.query(
            `INSERT INTO razorpay_catalog_items (
               item_id, item_type, title, seller_id, unit_price_subunit, currency, min_quantity, max_quantity, active
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (item_id) DO NOTHING`,
            [
              item.itemId,
              item.itemType,
              item.title,
              item.sellerId,
              item.unitPriceSubunit,
              item.currency,
              item.minQuantity,
              item.maxQuantity,
              item.active,
            ]
          );
        }
      })().catch((err) => {
        this.schemaReadyPromise = null;
        throw err;
      });
    }
    return this.schemaReadyPromise;
  }

  private async withTransaction<T>(fn: (client: SqlClientLike) => Promise<T>): Promise<T> {
    const pool = this.getPool();
    await this.ensureSchema(pool);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve original transaction error.
      }
      throw err;
    } finally {
      client.release();
    }
  }

  private async findSubscriptionForUpdate(
    client: SqlClientLike,
    razorpayOrderId: string | undefined,
    subscriptionIdNote: string | undefined
  ): Promise<SubscriptionRow | null> {
    if (subscriptionIdNote && SAFE_ID_PATTERN.test(subscriptionIdNote)) {
      const byId = await client.query<SubscriptionRow>(
        `SELECT subscription_id, user_id, plan, billing_cycle, expected_amount_subunit, currency,
                razorpay_order_id, verified_payment_id, status, created_at, updated_at, activated_at
         FROM razorpay_subscriptions
         WHERE subscription_id = $1
         FOR UPDATE`,
        [subscriptionIdNote]
      );
      if (byId.rows.length > 0) return byId.rows[0];
    }
    if (razorpayOrderId) {
      const byOrder = await client.query<SubscriptionRow>(
        `SELECT subscription_id, user_id, plan, billing_cycle, expected_amount_subunit, currency,
                razorpay_order_id, verified_payment_id, status, created_at, updated_at, activated_at
         FROM razorpay_subscriptions
         WHERE razorpay_order_id = $1
         FOR UPDATE`,
        [razorpayOrderId]
      );
      if (byOrder.rows.length > 0) return byOrder.rows[0];
    }
    return null;
  }

  private async findOrderForUpdate(
    client: SqlClientLike,
    razorpayOrderId: string | undefined,
    orderRefIdNote: string | undefined
  ): Promise<OrderRow | null> {
    if (orderRefIdNote && SAFE_ID_PATTERN.test(orderRefIdNote)) {
      const byId = await client.query<OrderRow>(
        `SELECT order_ref_id, buyer_id, expected_amount_subunit, currency,
                razorpay_order_id, verified_payment_id, status
         FROM razorpay_orders
         WHERE order_ref_id = $1
         FOR UPDATE`,
        [orderRefIdNote]
      );
      if (byId.rows.length > 0) return byId.rows[0];
    }
    if (razorpayOrderId) {
      const byOrder = await client.query<OrderRow>(
        `SELECT order_ref_id, buyer_id, expected_amount_subunit, currency,
                razorpay_order_id, verified_payment_id, status
         FROM razorpay_orders
         WHERE razorpay_order_id = $1
         FOR UPDATE`,
        [razorpayOrderId]
      );
      if (byOrder.rows.length > 0) return byOrder.rows[0];
    }
    return null;
  }

  async registerPendingRecord(input: PendingRecordInput): Promise<void> {
    const normalizedCurrency = input.currency.trim().toUpperCase().slice(0, 3);
    await this.withTransaction(async (client) => {
      if (input.kind === 'subscription') {
        const res = await client.query(
          `INSERT INTO razorpay_subscriptions (
             subscription_id, user_id, plan, billing_cycle, expected_amount_subunit,
             currency, razorpay_order_id, status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending_payment')
           ON CONFLICT (subscription_id) DO UPDATE SET
             plan = EXCLUDED.plan,
             billing_cycle = EXCLUDED.billing_cycle,
             expected_amount_subunit = EXCLUDED.expected_amount_subunit,
             currency = EXCLUDED.currency,
             razorpay_order_id = EXCLUDED.razorpay_order_id,
             status = 'pending_payment',
             updated_at = NOW()
           WHERE razorpay_subscriptions.status <> 'active'
             AND razorpay_subscriptions.user_id = EXCLUDED.user_id`,
          [
            input.subscriptionId,
            input.userId,
            input.plan,
            input.billingCycle,
            input.expectedAmountSubunit,
            normalizedCurrency,
            input.razorpayOrderId,
          ]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new Error('SUBSCRIPTION_CONFLICT_OR_FORBIDDEN');
        }
      } else {
        const res = await client.query(
          `INSERT INTO razorpay_orders (
             order_ref_id, buyer_id, expected_amount_subunit, currency, razorpay_order_id, status
           )
           VALUES ($1, $2, $3, $4, $5, 'pending_payment')
           ON CONFLICT (order_ref_id) DO UPDATE SET
             expected_amount_subunit = EXCLUDED.expected_amount_subunit,
             currency = EXCLUDED.currency,
             razorpay_order_id = EXCLUDED.razorpay_order_id,
             status = 'pending_payment',
             updated_at = NOW()
           WHERE razorpay_orders.status <> 'confirmed'
             AND razorpay_orders.buyer_id = EXCLUDED.buyer_id`,
          [input.orderRefId, input.buyerId, input.expectedAmountSubunit, normalizedCurrency, input.razorpayOrderId]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new Error('ORDER_CONFLICT_OR_FORBIDDEN');
        }
      }
    });
  }

  async processWebhookEvent({ eventId, event, payment }: WebhookEventInput): Promise<WebhookOutcome> {
    if ((event === 'payment.captured' || event === 'payment.failed') && !payment) {
      return {
        httpStatus: 400,
        body: { received: false, error: `Event ${event} is missing payload.payment.entity.` },
      };
    }

    return this.withTransaction(async (client) => {
      // Atomic database-level idempotency gate: prevents duplicate processing across concurrent instances.
      const insertedEvent = await client.query<{ event_id: string }>(
        `INSERT INTO razorpay_webhook_events (event_id, event_type, payment_id, razorpay_order_id, outcome)
         VALUES ($1, $2, $3, $4, 'ignored')
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        [eventId, event, payment?.id ?? null, payment?.orderId ?? null]
      );

      if (insertedEvent.rows.length === 0) {
        return {
          httpStatus: 200,
          body: { received: true, duplicate: true, eventId, event },
        };
      }

      if (event !== 'payment.captured' && event !== 'payment.failed') {
        return {
          httpStatus: 200,
          body: { received: true, ignored: true, eventId, event },
        };
      }

      // payment is guaranteed defined here
      const entity = payment!;
      const normalizedCurrency = entity.currency.trim().toUpperCase().slice(0, 3);
      const amountSubunitBigInt = BigInt(entity.amountSubunit);

      const subscription = await this.findSubscriptionForUpdate(client, entity.orderId, entity.subscriptionIdNote);
      const order = await this.findOrderForUpdate(client, entity.orderId, entity.orderRefIdNote);

      if (event === 'payment.captured') {
        const subscriptionMismatch = Boolean(
          subscription &&
            (amountSubunitBigInt !== toBigIntSubunit(subscription.expected_amount_subunit) ||
              normalizedCurrency !== subscription.currency.trim().toUpperCase())
        );

        const orderMismatch = Boolean(
          order &&
            (amountSubunitBigInt !== toBigIntSubunit(order.expected_amount_subunit) ||
              normalizedCurrency !== order.currency.trim().toUpperCase())
        );

        if (subscriptionMismatch || orderMismatch) {
          if (subscriptionMismatch && subscription) {
            await client.query(
              `UPDATE razorpay_subscriptions
               SET status = 'amount_mismatch', updated_at = NOW()
               WHERE subscription_id = $1 AND status <> 'active'`,
              [subscription.subscription_id]
            );
          }
          if (orderMismatch && order) {
            await client.query(
              `UPDATE razorpay_orders
               SET status = 'amount_mismatch', updated_at = NOW()
               WHERE order_ref_id = $1 AND status <> 'confirmed'`,
              [order.order_ref_id]
            );
          }

          await client.query(
            `INSERT INTO razorpay_payments (
               payment_id, razorpay_order_id, status, amount_subunit, currency, method, email, contact,
               purpose, subscription_id, order_ref_id, last_event_id
             )
             VALUES ($1, $2, 'amount_mismatch', $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (payment_id) DO UPDATE SET
               status = 'amount_mismatch',
               amount_subunit = EXCLUDED.amount_subunit,
               currency = EXCLUDED.currency,
               last_event_id = EXCLUDED.last_event_id,
               updated_at = NOW()
             WHERE razorpay_payments.status <> 'captured'`,
            [
              entity.id,
              entity.orderId ?? '',
              entity.amountSubunit,
              normalizedCurrency,
              entity.method ?? null,
              entity.email ?? null,
              entity.contact ?? null,
              entity.purpose ?? null,
              subscription?.subscription_id ?? entity.subscriptionIdNote ?? null,
              order?.order_ref_id ?? entity.orderRefIdNote ?? null,
              eventId,
            ]
          );

          await client.query(
            `UPDATE razorpay_webhook_events SET outcome = 'mismatch' WHERE event_id = $1`,
            [eventId]
          );

          return {
            httpStatus: 422,
            body: {
              received: false,
              error: 'Captured payment amount or currency does not match pending record. Subscription was not activated.',
              eventId,
              paymentId: entity.id,
            },
          };
        }

        await client.query(
          `INSERT INTO razorpay_payments (
             payment_id, razorpay_order_id, status, amount_subunit, currency, method, email, contact,
             purpose, subscription_id, order_ref_id, last_event_id, captured_at
           )
           VALUES ($1, $2, 'captured', $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
           ON CONFLICT (payment_id) DO UPDATE SET
             razorpay_order_id = EXCLUDED.razorpay_order_id,
             status = 'captured',
             amount_subunit = EXCLUDED.amount_subunit,
             currency = EXCLUDED.currency,
             method = COALESCE(EXCLUDED.method, razorpay_payments.method),
             email = COALESCE(EXCLUDED.email, razorpay_payments.email),
             contact = COALESCE(EXCLUDED.contact, razorpay_payments.contact),
             purpose = COALESCE(EXCLUDED.purpose, razorpay_payments.purpose),
             subscription_id = COALESCE(EXCLUDED.subscription_id, razorpay_payments.subscription_id),
             order_ref_id = COALESCE(EXCLUDED.order_ref_id, razorpay_payments.order_ref_id),
             last_event_id = EXCLUDED.last_event_id,
             captured_at = COALESCE(razorpay_payments.captured_at, NOW()),
             updated_at = NOW()`,
          [
            entity.id,
            entity.orderId ?? '',
            entity.amountSubunit,
            normalizedCurrency,
            entity.method ?? null,
            entity.email ?? null,
            entity.contact ?? null,
            entity.purpose ?? null,
            subscription?.subscription_id ?? entity.subscriptionIdNote ?? null,
            order?.order_ref_id ?? entity.orderRefIdNote ?? null,
            eventId,
          ]
        );

        let subscriptionActivated = false;
        if (subscription && subscription.status !== 'active') {
          const updatedSub = await client.query(
            `UPDATE razorpay_subscriptions
             SET status = 'active',
                 verified_payment_id = $2,
                 activated_at = NOW(),
                 updated_at = NOW()
             WHERE subscription_id = $1 AND status <> 'active'`,
            [subscription.subscription_id, entity.id]
          );
          subscriptionActivated = (updatedSub.rowCount ?? 0) > 0;
        }

        let orderConfirmed = false;
        if (order && order.status !== 'confirmed') {
          const updatedOrder = await client.query(
            `UPDATE razorpay_orders
             SET status = 'confirmed',
                 verified_payment_id = $2,
                 updated_at = NOW()
             WHERE order_ref_id = $1 AND status <> 'confirmed'`,
            [order.order_ref_id, entity.id]
          );
          orderConfirmed = (updatedOrder.rowCount ?? 0) > 0;
        }

        await client.query(
          `UPDATE razorpay_webhook_events SET outcome = 'processed' WHERE event_id = $1`,
          [eventId]
        );

        return {
          httpStatus: 200,
          body: {
            received: true,
            eventId,
            event,
            paymentId: entity.id,
            paymentStatus: 'captured',
            subscriptionActivated,
            orderConfirmed,
          },
        };
      }

      // event === 'payment.failed'
      // Never overwrite an already-captured payment with a stale out-of-order failure event.
      await client.query(
        `INSERT INTO razorpay_payments (
           payment_id, razorpay_order_id, status, amount_subunit, currency, method, email, contact,
           error_code, error_description, purpose, subscription_id, order_ref_id, last_event_id, failed_at
         )
         VALUES ($1, $2, 'failed', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
         ON CONFLICT (payment_id) DO UPDATE SET
           status = 'failed',
           error_code = EXCLUDED.error_code,
           error_description = EXCLUDED.error_description,
           last_event_id = EXCLUDED.last_event_id,
           failed_at = NOW(),
           updated_at = NOW()
         WHERE razorpay_payments.status <> 'captured'`,
        [
          entity.id,
          entity.orderId ?? '',
          entity.amountSubunit,
          normalizedCurrency,
          entity.method ?? null,
          entity.email ?? null,
          entity.contact ?? null,
          entity.errorCode ?? null,
          entity.errorDescription ?? null,
          entity.purpose ?? null,
          subscription?.subscription_id ?? entity.subscriptionIdNote ?? null,
          order?.order_ref_id ?? entity.orderRefIdNote ?? null,
          eventId,
        ]
      );

      // Never downgrade an already-active subscription or confirmed order on a late failed retry.
      if (subscription && subscription.status === 'pending_payment') {
        await client.query(
          `UPDATE razorpay_subscriptions
           SET status = 'payment_failed', updated_at = NOW()
           WHERE subscription_id = $1 AND status = 'pending_payment'`,
          [subscription.subscription_id]
        );
      }
      if (order && order.status === 'pending_payment') {
        await client.query(
          `UPDATE razorpay_orders
           SET status = 'payment_failed', updated_at = NOW()
           WHERE order_ref_id = $1 AND status = 'pending_payment'`,
          [order.order_ref_id]
        );
      }

      await client.query(
        `UPDATE razorpay_webhook_events SET outcome = 'processed' WHERE event_id = $1`,
        [eventId]
      );

      return {
        httpStatus: 200,
        body: {
          received: true,
          eventId,
          event,
          paymentId: entity.id,
          paymentStatus: 'failed',
          subscriptionActivated: false,
        },
      };
    });
  }

  async getUserSubscriptions(userId: string): Promise<SubscriptionSummary[]> {
    const pool = this.getPool();
    await this.ensureSchema(pool);
    const result = await pool.query<SubscriptionRow>(
      `SELECT subscription_id, user_id, plan, billing_cycle, expected_amount_subunit, currency,
              razorpay_order_id, verified_payment_id, status, created_at, updated_at, activated_at
       FROM razorpay_subscriptions
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId]
    );
    return result.rows.map((row) => ({
      subscriptionId: row.subscription_id,
      userId: row.user_id,
      plan: row.plan,
      billingCycle: row.billing_cycle,
      expectedAmountSubunit: Number(toBigIntSubunit(row.expected_amount_subunit)),
      currency: row.currency.trim().toUpperCase(),
      razorpayOrderId: row.razorpay_order_id,
      verifiedPaymentId: row.verified_payment_id,
      status: row.status,
      createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
      updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
      activatedAt: toIsoString(row.activated_at),
    }));
  }

  async getCatalogItem(itemId: string, itemType: 'product' | 'service'): Promise<CatalogItemRecord | null> {
    const pool = this.getPool();
    await this.ensureSchema(pool);
    const result = await pool.query<{
      item_id: string;
      item_type: 'product' | 'service';
      title: string;
      seller_id: string;
      unit_price_subunit: string | number;
      currency: string;
      min_quantity: number;
      max_quantity: number;
      active: boolean;
    }>(
      `SELECT item_id, item_type, title, seller_id, unit_price_subunit, currency, min_quantity, max_quantity, active
       FROM razorpay_catalog_items
       WHERE item_id = $1 AND item_type = $2
       LIMIT 1`,
      [itemId, itemType]
    );
    if (result.rows.length === 0) return null;
    const row = result.rows[0];
    return {
      itemId: row.item_id,
      itemType: row.item_type,
      title: row.title,
      sellerId: row.seller_id,
      unitPriceSubunit: Number(toBigIntSubunit(row.unit_price_subunit)),
      currency: row.currency.trim().toUpperCase(),
      minQuantity: Number(row.min_quantity),
      maxQuantity: Number(row.max_quantity),
      active: Boolean(row.active),
    };
  }
}

export type { PoolClient };

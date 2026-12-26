-- WORLDNEXA Razorpay Payment Persistence Schema (Neon Serverless PostgreSQL)
-- Run directly in Neon SQL Editor or automatically on first server DB access.

CREATE TABLE IF NOT EXISTS razorpay_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payment_id TEXT,
  razorpay_order_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('processed', 'ignored', 'mismatch')),
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS razorpay_orders (
  order_ref_id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL,
  expected_amount_subunit BIGINT NOT NULL CHECK (expected_amount_subunit > 0),
  currency CHAR(3) NOT NULL,
  razorpay_order_id TEXT NOT NULL UNIQUE,
  verified_payment_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'confirmed', 'payment_failed', 'amount_mismatch')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS razorpay_subscriptions (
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
);

CREATE INDEX IF NOT EXISTS idx_razorpay_subscriptions_user_status
  ON razorpay_subscriptions (user_id, status);

CREATE TABLE IF NOT EXISTS razorpay_payments (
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
);

CREATE INDEX IF NOT EXISTS idx_razorpay_payments_order_id
  ON razorpay_payments (razorpay_order_id);

CREATE INDEX IF NOT EXISTS idx_razorpay_payments_subscription_id
  ON razorpay_payments (subscription_id);

CREATE TABLE IF NOT EXISTS razorpay_catalog_items (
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
);

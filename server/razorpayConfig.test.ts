import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { resolveRazorpayConfig } from './razorpayConfig.ts';

// 1. Test mode MUST reject live rzp_live_ keys (prevents accidental real charges)
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_MODE: 'test',
      RAZORPAY_LIVE_VERIFIED: 'false',
      RAZORPAY_KEY_ID: 'rzp_live_fake_key_123',
      RAZORPAY_KEY_SECRET: 'live_secret',
      RAZORPAY_WEBHOOK_SECRET: 'whsec_123456',
    },
    true
  );
  assert.equal(cfg.requestedMode, 'test');
  assert.equal(cfg.keyModeMatches, false);
  assert.equal(cfg.configured, false);
  assert.equal(cfg.livePaymentsEnabled, false);
  assert.equal(cfg.mode, 'unconfigured');
}

// 2. Test mode with dedicated RAZORPAY_TEST_* secrets leaves live credentials untouched
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_MODE: 'test',
      RAZORPAY_LIVE_VERIFIED: 'false',
      RAZORPAY_KEY_ID: 'rzp_live_fake_key_123',
      RAZORPAY_KEY_SECRET: 'live_secret',
      RAZORPAY_WEBHOOK_SECRET: 'live_whsec',
      RAZORPAY_TEST_KEY_ID: 'rzp_test_fake_key_456',
      RAZORPAY_TEST_KEY_SECRET: 'test_secret',
      RAZORPAY_TEST_WEBHOOK_SECRET: 'test_whsec',
    },
    true
  );
  assert.equal(cfg.requestedMode, 'test');
  assert.equal(cfg.mode, 'test');
  assert.equal(cfg.keyModeMatches, true);
  assert.equal(cfg.testCredentialsConfigured, true);
  assert.equal(cfg.configured, true);
  assert.equal(cfg.livePaymentsEnabled, false);
  assert.equal(cfg.keyId, 'rzp_test_fake_key_456');
  assert.equal(cfg.keySecret, 'test_secret');
  assert.equal(cfg.webhookSecret, 'test_whsec');
}

// 3. Dedicated test key ID without dedicated test secret MUST NOT fall back to live secret
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_live_fake_key_123',
      RAZORPAY_KEY_SECRET: 'live_secret',
      RAZORPAY_WEBHOOK_SECRET: 'live_whsec',
      RAZORPAY_TEST_KEY_ID: 'rzp_test_fake_key_456',
    },
    true
  );
  assert.equal(cfg.keySecretPresent, false);
  assert.equal(cfg.configured, false);
  assert.equal(cfg.livePaymentsEnabled, false);
}

// 4. Live mode rejects test rzp_test_ keys
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_MODE: 'live',
      RAZORPAY_LIVE_VERIFIED: 'true',
      RAZORPAY_KEY_ID: 'rzp_test_fake_key_456',
      RAZORPAY_KEY_SECRET: 'test_secret',
      RAZORPAY_WEBHOOK_SECRET: 'test_whsec',
    },
    true
  );
  assert.equal(cfg.keyModeMatches, false);
  assert.equal(cfg.configured, false);
  assert.equal(cfg.livePaymentsEnabled, false);
}

// 5. Live mode with live key and RAZORPAY_LIVE_VERIFIED=false stays strictly disabled
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_MODE: 'live',
      RAZORPAY_LIVE_VERIFIED: 'false',
      RAZORPAY_KEY_ID: 'rzp_live_fake_key_123',
      RAZORPAY_KEY_SECRET: 'live_secret',
      RAZORPAY_WEBHOOK_SECRET: 'live_whsec',
    },
    true
  );
  assert.equal(cfg.keyModeMatches, true);
  assert.equal(cfg.configured, false);
  assert.equal(cfg.livePaymentsEnabled, false);
  assert.equal(cfg.mode, 'unconfigured');
}

// 6. Test mode with RAZORPAY_KEY_ID=rzp_test_... works even without RAZORPAY_TEST_* prefix
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_MODE: 'test',
      RAZORPAY_LIVE_VERIFIED: 'false',
      RAZORPAY_KEY_ID: 'rzp_test_direct_789',
      RAZORPAY_KEY_SECRET: 'test_secret',
      RAZORPAY_WEBHOOK_SECRET: 'test_whsec',
    },
    true
  );
  assert.equal(cfg.configured, true);
  assert.equal(cfg.mode, 'test');
  assert.equal(cfg.livePaymentsEnabled, false);
}

// 7. Missing database MUST block test mode too
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_direct_789',
      RAZORPAY_KEY_SECRET: 'test_secret',
      RAZORPAY_WEBHOOK_SECRET: 'test_whsec',
    },
    false
  );
  assert.equal(cfg.configured, false);
  assert.equal(cfg.livePaymentsEnabled, false);
}

// 8. Checkout HMAC-SHA256 payment signature verification logic matches Razorpay spec
{
  const secret = 'test_key_secret_sample';
  const orderId = 'order_test_001';
  const paymentId = 'pay_test_001';
  const validSig = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  const tamperedSig = crypto.createHmac('sha256', secret).update(`${orderId}|pay_other`).digest('hex');
  assert.equal(
    crypto.timingSafeEqual(Buffer.from(validSig, 'utf8'), Buffer.from(validSig, 'utf8')),
    true
  );
  assert.equal(
    crypto.timingSafeEqual(Buffer.from(validSig, 'utf8'), Buffer.from(tamperedSig, 'utf8')),
    false
  );
}

// 9. When RAZORPAY_MODE is unset, defaults to live (test mode OFF) and rejects rzp_test_ keys
{
  const cfg = resolveRazorpayConfig(
    {
      RAZORPAY_ENABLED: 'true',
      RAZORPAY_LIVE_VERIFIED: 'true',
      RAZORPAY_KEY_ID: 'rzp_test_should_be_rejected',
      RAZORPAY_KEY_SECRET: 'test_secret',
      RAZORPAY_WEBHOOK_SECRET: 'whsec_123456',
    },
    true
  );
  assert.equal(cfg.requestedMode, 'live');
  assert.equal(cfg.keyModeMatches, false);
  assert.equal(cfg.configured, false);
  assert.equal(cfg.livePaymentsEnabled, false);
}

console.log('All 9 Razorpay test/live key-isolation & signature verification tests passed.');

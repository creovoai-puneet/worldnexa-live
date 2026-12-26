export interface RazorpayEnvInput {
  RAZORPAY_ENABLED?: string;
  RAZORPAY_MODE?: string;
  RAZORPAY_LIVE_VERIFIED?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  RAZORPAY_TEST_KEY_ID?: string;
  RAZORPAY_TEST_KEY_SECRET?: string;
  RAZORPAY_TEST_WEBHOOK_SECRET?: string;
}

export interface ResolvedRazorpayConfig {
  enabledFlag: boolean;
  liveVerified: boolean;
  livePaymentsEnabled: boolean;
  databaseConfigured: boolean;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  keyIdPresent: boolean;
  keySecretPresent: boolean;
  webhookSecretPresent: boolean;
  keyModeMatches: boolean;
  testCredentialsConfigured: boolean;
  configured: boolean;
  requestedMode: 'test' | 'live';
  mode: 'test' | 'live' | 'unconfigured';
  statusReason: string;
}

/**
 * Resolves Razorpay configuration with strict test/live key isolation.
 * - In test mode, prefers dedicated RAZORPAY_TEST_* secrets so live secrets remain untouched,
 *   never mixes a live secret with a test key ID, and strictly requires an `rzp_test_` key prefix.
 * - In live mode, strictly requires an `rzp_live_` key prefix AND RAZORPAY_LIVE_VERIFIED=true.
 */
export function resolveRazorpayConfig(
  env: RazorpayEnvInput,
  databaseConfigured: boolean
): ResolvedRazorpayConfig {
  const enabledFlag = env.RAZORPAY_ENABLED === 'true';
  const liveVerified = env.RAZORPAY_LIVE_VERIFIED === 'true';
  const requestedMode: 'test' | 'live' = env.RAZORPAY_MODE === 'test' ? 'test' : 'live';

  const testKeyId = (env.RAZORPAY_TEST_KEY_ID || '').trim();
  const testKeySecret = (env.RAZORPAY_TEST_KEY_SECRET || '').trim();
  const testWebhookSecret = (env.RAZORPAY_TEST_WEBHOOK_SECRET || '').trim();
  const defaultKeyId = (env.RAZORPAY_KEY_ID || '').trim();
  const defaultKeySecret = (env.RAZORPAY_KEY_SECRET || '').trim();
  const defaultWebhookSecret = (env.RAZORPAY_WEBHOOK_SECRET || '').trim();

  const hasAnyDedicatedTestKey = testKeyId.length > 0 || testKeySecret.length > 0;
  const testCredentialsConfigured =
    testKeyId.startsWith('rzp_test_') &&
    testKeySecret.length > 0 &&
    (testWebhookSecret.length > 0 || defaultWebhookSecret.length > 0);

  let keyId = '';
  let keySecret = '';
  let webhookSecret = '';

  if (requestedMode === 'test') {
    if (hasAnyDedicatedTestKey) {
      // Never mix dedicated test key ID with default (potentially live) secret.
      keyId = testKeyId;
      keySecret = testKeySecret;
      webhookSecret = testWebhookSecret || defaultWebhookSecret;
    } else {
      keyId = defaultKeyId;
      keySecret = defaultKeySecret;
      webhookSecret = defaultWebhookSecret;
    }
  } else {
    keyId = defaultKeyId;
    keySecret = defaultKeySecret;
    webhookSecret = defaultWebhookSecret;
  }

  const keyIdPresent = keyId.length > 0;
  const keySecretPresent = keySecret.length > 0;
  const webhookSecretPresent = webhookSecret.length > 0;

  const expectedPrefix = requestedMode === 'live' ? 'rzp_live_' : 'rzp_test_';
  const keyModeMatches = keyIdPresent && keyId.startsWith(expectedPrefix);
  const liveGateSatisfied = requestedMode !== 'live' || liveVerified;

  const configured =
    enabledFlag &&
    keyIdPresent &&
    keySecretPresent &&
    webhookSecretPresent &&
    databaseConfigured &&
    keyModeMatches &&
    liveGateSatisfied;

  const livePaymentsEnabled = configured && requestedMode === 'live' && liveVerified;

  let statusReason: string;
  if (configured) {
    statusReason = `Razorpay ${requestedMode} integration active with PostgreSQL persistence.`;
  } else if (!databaseConfigured) {
    statusReason = 'DATABASE_URL (Neon PostgreSQL) is not configured on the server.';
  } else if (!enabledFlag) {
    statusReason = 'RAZORPAY_ENABLED is not set to true.';
  } else if (requestedMode === 'test' && keyIdPresent && !keyId.startsWith('rzp_test_')) {
    statusReason =
      'Test mode blocked: configured key ID does not start with rzp_test_. Set RAZORPAY_TEST_KEY_ID and RAZORPAY_TEST_KEY_SECRET in server environment variables.';
  } else if (requestedMode === 'live' && keyIdPresent && !keyId.startsWith('rzp_live_')) {
    statusReason = 'Live mode blocked: configured key ID does not start with rzp_live_.';
  } else if (!keyIdPresent || !keySecretPresent) {
    statusReason = `Missing Razorpay ${requestedMode} API credentials (key ID / secret).`;
  } else if (!webhookSecretPresent) {
    statusReason = 'Missing RAZORPAY_WEBHOOK_SECRET (or RAZORPAY_TEST_WEBHOOK_SECRET for test mode).';
  } else if (!liveGateSatisfied) {
    statusReason =
      'Live payments are disabled until DATABASE_URL, RAZORPAY_WEBHOOK_SECRET, and verification checks are complete (RAZORPAY_LIVE_VERIFIED=false).';
  } else {
    statusReason = 'Razorpay payments are disabled pending configuration checks.';
  }

  return {
    enabledFlag,
    liveVerified,
    livePaymentsEnabled,
    databaseConfigured,
    keyId,
    keySecret,
    webhookSecret,
    keyIdPresent,
    keySecretPresent,
    webhookSecretPresent,
    keyModeMatches,
    testCredentialsConfigured,
    configured,
    requestedMode,
    mode: configured ? requestedMode : 'unconfigured',
    statusReason,
  };
}

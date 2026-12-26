import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  createFirebaseAuthMiddleware,
  isVerifiedAdminClaims,
  type AuthenticatedRequest,
} from './server/firebaseAuthMiddleware.ts';
import {
  computeOrderTotalSubunit,
  resolveFeaturedListingPrice,
  resolveSubscriptionPrice,
} from './server/catalogPricing.ts';
import { PostgresPaymentRepository } from './server/razorpayPostgresStore.ts';
import { resolveRazorpayConfig } from './server/razorpayConfig.ts';
import { createRazorpayWebhookHandler, RAZORPAY_HANDLED_EVENTS } from './server/razorpayWebhook.ts';
import { DatabaseNotConfiguredError, subunitMultiplierForCurrency } from './server/razorpayWebhookStore.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'AED', 'SGD', 'JPY'] as const;

// Reference display conversion rates relative to 1 USD (updated periodically in production).
const CURRENCY_RATES: Record<(typeof SUPPORTED_CURRENCIES)[number], { symbol: string; name: string; rateFromUsd: number }> = {
  USD: { symbol: '$', name: 'US Dollar', rateFromUsd: 1 },
  EUR: { symbol: '€', name: 'Euro', rateFromUsd: 0.92 },
  GBP: { symbol: '£', name: 'British Pound', rateFromUsd: 0.79 },
  INR: { symbol: '₹', name: 'Indian Rupee', rateFromUsd: 83.5 },
  AED: { symbol: 'AED ', name: 'UAE Dirham', rateFromUsd: 3.67 },
  SGD: { symbol: 'S$', name: 'Singapore Dollar', rateFromUsd: 1.34 },
  JPY: { symbol: '¥', name: 'Japanese Yen', rateFromUsd: 154.0 },
};

const RAZORPAY_SUPPORTED_METHODS = [
  'UPI',
  'Google Pay',
  'PhonePe',
  'Paytm',
  'Credit & Debit Cards',
  'Netbanking',
  'Wallets',
] as const;

const paymentRepository = new PostgresPaymentRepository();
const requireFirebaseAuth = createFirebaseAuthMiddleware();

function getRazorpayConfig() {
  return resolveRazorpayConfig(process.env, paymentRepository.isConfigured());
}

function resolveBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function timingSafeHexCompare(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

// Lightweight in-memory rate limiter for validation and payment endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.path}:${req.ip || 'unknown'}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    bucket.count += 1;
    return next();
  };
}

function detectSpamSignals(text: string): string[] {
  const flags: string[] = [];
  const urlCount = (text.match(/https?:\/\//gi) || []).length;
  if (urlCount > 3) flags.push('Contains more than 3 external links.');
  if (/<script|javascript:|onerror=|onload=/i.test(text)) flags.push('Contains prohibited script or markup.');
  const letters = text.replace(/[^a-zA-Z]/g, '');
  if (letters.length > 30) {
    const upper = letters.replace(/[^A-Z]/g, '').length;
    if (upper / letters.length > 0.72) flags.push('Excessive uppercase text detected.');
  }
  if (/(guaranteed\s+100%|wire\s+transfer\s+only|crypto\s+double|act\s+now\s+limited)/i.test(text)) {
    flags.push('Matches common spam or solicitation phrases.');
  }
  return flags;
}

const ListingValidateSchema = z.object({
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().min(10).max(2400),
  price: z.number().positive().max(100000000).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  website: z.string().trim().max(240).optional(),
});

const RazorpayOrderSchema = z.object({
  amount: z.number().positive().max(10000000).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  purpose: z.enum(['subscription', 'featured_listing', 'order']),
  receiptId: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/),
  itemType: z.enum(['product', 'service']).optional(),
  itemId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  quantity: z.number().int().positive().max(100000).optional(),
  notes: z.record(z.string(), z.string().max(120)).optional(),
});

const RazorpayVerifySchema = z.object({
  razorpay_order_id: z.string().trim().min(6).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  razorpay_payment_id: z.string().trim().min(6).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  razorpay_signature: z.string().trim().min(16).max(256).regex(/^[a-fA-F0-9]+$/),
});

const FileInspectSchema = z.object({
  filename: z.string().trim().min(1).max(180),
  mimeType: z.string().trim().min(3).max(100),
  sizeBytes: z.number().int().positive(),
});

const ALLOWED_UPLOAD_MIMES: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
};
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const VERIFIED_APP_ORIGINS: readonly string[] = [
  'https://ais-dev-fhiql4lx3doisksxjbm6u2-307954920544.asia-east1.run.app',
  'https://ais-pre-fhiql4lx3doisksxjbm6u2-307954920544.asia-east1.run.app',
];

function parseAllowedOrigins(raw: string | undefined): { valid: string[]; invalidCount: number } {
  if (!raw || !raw.trim()) return { valid: [], invalidCount: 0 };
  const validSet = new Set<string>();
  let invalidCount = 0;
  for (const part of raw.split(',')) {
    const candidate = part.trim();
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        validSet.add(parsed.origin);
      } else {
        invalidCount += 1;
      }
    } catch {
      invalidCount += 1;
    }
  }
  return { valid: Array.from(validSet), invalidCount };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (avoid X-Frame-Options because preview runs inside an iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Strict ALLOWED_ORIGINS CORS enforcement for browser API routes (no wildcard '*').
  // Server-to-server Razorpay webhook routes do not rely on browser CORS.
  app.use('/api', (req, res, next) => {
    if (req.path === '/webhooks/razorpay' || req.path === '/payments/razorpay/webhook') {
      return next();
    }
    const originHeader = req.headers.origin;
    if (typeof originHeader !== 'string' || !originHeader.trim()) {
      return next();
    }
    const configured = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);
    const allowedList = configured.valid.length > 0 ? configured.valid : VERIFIED_APP_ORIGINS;
    const sameOrigin = resolveBaseUrl(req);
    const isAllowed = originHeader === sameOrigin || allowedList.includes(originHeader);
    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
      return next();
    }
    if (req.method === 'OPTIONS') {
      return res.status(403).json({ error: 'Origin not allowed.' });
    }
    return next();
  });

  // Preserve raw body for Razorpay webhook HMAC-SHA256 signature verification
  app.use(['/api/webhooks/razorpay', '/api/payments/razorpay/webhook'], express.raw({ type: 'application/json', limit: '256kb' }));
  app.use(express.json({ limit: '512kb' }));

  // ---- Health ----
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'worldnexa' });
  });

  // ---- Verified Authenticated Caller Info (zero-IAM token verification) ----
  app.get('/api/auth/me', rateLimit(60, 60_000), requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.verifiedUser!;
    return res.json({
      uid: caller.uid,
      email: caller.email,
      emailVerified: caller.emailVerified,
      isAdmin: isVerifiedAdminClaims(caller),
    });
  });

  // ---- SEO: robots.txt & sitemap.xml ----
  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolveBaseUrl(req);
    const body = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /admin',
      'Disallow: /dashboard',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ].join('\n');
    res.type('text/plain').send(body);
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolveBaseUrl(req);
    const today = new Date().toISOString().split('T')[0];
    const routes = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/products', priority: '0.9', changefreq: 'daily' },
      { path: '/services', priority: '0.9', changefreq: 'daily' },
      { path: '/jobs', priority: '0.8', changefreq: 'daily' },
      { path: '/projects', priority: '0.8', changefreq: 'daily' },
      { path: '/partnerships', priority: '0.8', changefreq: 'weekly' },
      { path: '/companies', priority: '0.8', changefreq: 'weekly' },
      { path: '/pricing', priority: '0.7', changefreq: 'monthly' },
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes
  .map(
    (route) => `  <url>
    <loc>${baseUrl}${route.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${route.changefreq}</changefreq>
    <priority>${route.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;
    res.type('application/xml').send(xml);
  });

  // ---- Multi-currency reference rates ----
  app.get('/api/currencies', (_req, res) => {
    res.json({
      base: 'USD',
      note: 'Display conversion rates are reference estimates. Final invoice settlement occurs in the listing currency or gateway currency.',
      currencies: SUPPORTED_CURRENCIES.map((code) => ({
        code,
        ...CURRENCY_RATES[code],
      })),
    });
  });

  // ---- Server-side Listing Validation & Spam Screening (Authenticated) ----
  app.post('/api/validate/listing', rateLimit(30, 60_000), requireFirebaseAuth, (req, res) => {
    const parsed = ListingValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        valid: false,
        errors: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'field'}: ${issue.message}`),
      });
    }

    const { title, description, website } = parsed.data;
    const errors: string[] = [];

    if (website && website.length > 0 && !/^https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i.test(website)) {
      errors.push('Website must be a valid https:// URL.');
    }

    const spamFlags = detectSpamSignals(`${title} ${description}`);
    if (spamFlags.length > 0) {
      return res.status(422).json({
        valid: false,
        spamDetected: true,
        errors: spamFlags,
      });
    }

    if (errors.length > 0) {
      return res.status(400).json({ valid: false, errors });
    }

    return res.json({ valid: true, spamDetected: false });
  });

  // ---- Secure File Upload Validation Gate (Authenticated) ----
  app.post('/api/uploads/inspect', rateLimit(30, 60_000), requireFirebaseAuth, (req, res) => {
    const parsed = FileInspectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ allowed: false, reason: 'Invalid file metadata payload.' });
    }
    const { filename, mimeType, sizeBytes } = parsed.data;
    const sanitizedName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = path.extname(sanitizedName).toLowerCase();

    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return res.status(400).json({ allowed: false, reason: 'Filename contains disallowed path characters.' });
    }

    const allowedExts = ALLOWED_UPLOAD_MIMES[mimeType];
    if (!allowedExts || !allowedExts.includes(ext)) {
      return res.status(415).json({
        allowed: false,
        reason: 'Unsupported file type. Allowed formats: JPEG, PNG, WebP, and PDF.',
      });
    }

    if (sizeBytes > MAX_UPLOAD_BYTES) {
      return res.status(413).json({
        allowed: false,
        reason: 'File exceeds the 5 MB security limit.',
      });
    }

    return res.json({
      allowed: true,
      sanitizedFilename: sanitizedName,
      mimeType,
      maxBytes: MAX_UPLOAD_BYTES,
    });
  });

  // ---- Runtime Configuration (Zero Required Env Vars) ----
  app.get('/api/config', (_req, res) => {
    const cfg = getRazorpayConfig();
    res.json({
      dataMode: 'firebase',
      paymentMode: cfg.configured ? cfg.mode : 'unconfigured',
      defaultLanguage: 'en',
      baseCurrency: 'USD',
      integrationsConfigurable: true,
    });
  });

  // ---- Razorpay Server-Side Payment Preparation ----
  app.get('/api/payments/razorpay/status', (_req, res) => {
    const cfg = getRazorpayConfig();
    res.json({
      configured: cfg.configured,
      enabled: cfg.enabledFlag,
      mode: cfg.configured ? cfg.mode : 'unconfigured',
      requestedMode: cfg.requestedMode,
      liveVerified: cfg.liveVerified,
      livePaymentsEnabled: cfg.livePaymentsEnabled,
      databaseConfigured: cfg.databaseConfigured,
      keyIdPresent: cfg.keyIdPresent,
      keySecretPresent: cfg.keySecretPresent,
      webhookSecretPresent: cfg.webhookSecretPresent,
      keyModeMatches: cfg.keyModeMatches,
      testCredentialsConfigured: cfg.testCredentialsConfigured,
      supportedMethods: RAZORPAY_SUPPORTED_METHODS,
      webhookEndpoint: '/api/webhooks/razorpay',
      handledEvents: RAZORPAY_HANDLED_EVENTS,
      persistence: 'postgresql',
      message: cfg.statusReason,
    });
  });

  app.post('/api/payments/razorpay/create-order', rateLimit(15, 60_000), async (req: AuthenticatedRequest, res) => {
    const cfg = getRazorpayConfig();
    const parsed = RazorpayOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid order creation request.',
        details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }

    if (!cfg.configured) {
      return res.status(503).json({
        error: 'Payments are currently disabled on this environment.',
        configured: false,
        livePaymentsEnabled: false,
        instructions:
          'Configure DATABASE_URL (Neon PostgreSQL), RAZORPAY_ENABLED=true, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, and (for live mode only after end-to-end verification) RAZORPAY_LIVE_VERIFIED=true.',
      });
    }

    // Enforce caller identity via shared zero-IAM Firebase ID token middleware.
    let authPassed = false;
    await requireFirebaseAuth(req, res, () => {
      authPassed = true;
    });
    if (!authPassed || !req.verifiedUser) {
      return;
    }
    const verifiedUid = req.verifiedUser.uid;

    const { amount: clientAmount, currency: clientCurrency, purpose, receiptId, itemType, itemId, quantity, notes } = parsed.data;
    const idPattern = /^[a-zA-Z0-9_-]{3,128}$/;

    let amountSubunit = 0;
    let currency = 'USD';
    let subscriptionPlan: 'pro' | 'enterprise' | null = null;
    let subscriptionCycle: 'monthly' | 'annual' | null = null;
    const subscriptionId = notes?.subscriptionId?.trim();
    const orderRefId = notes?.orderId?.trim();

    if (purpose === 'subscription') {
      const rawPlan = notes?.plan;
      const rawCycle = notes?.billingCycle;
      if (rawPlan !== 'pro' && rawPlan !== 'enterprise') {
        return res.status(400).json({ error: 'Invalid or missing subscription plan.' });
      }
      if (rawCycle !== 'monthly' && rawCycle !== 'annual') {
        return res.status(400).json({ error: 'Invalid or missing subscription billing cycle.' });
      }
      if (!subscriptionId || !idPattern.test(subscriptionId)) {
        return res.status(400).json({ error: 'Invalid or missing subscriptionId.' });
      }
      const canonical = resolveSubscriptionPrice(rawPlan, rawCycle);
      subscriptionPlan = rawPlan;
      subscriptionCycle = rawCycle;
      amountSubunit = canonical.amountSubunit;
      currency = canonical.currency;
    } else if (purpose === 'order') {
      if (!orderRefId || !idPattern.test(orderRefId)) {
        return res.status(400).json({ error: 'Invalid or missing orderId.' });
      }
      if (!itemType || !itemId || quantity === undefined) {
        return res.status(400).json({
          error: 'Marketplace orders require itemType, itemId, and quantity for server-side price verification.',
        });
      }
      let catalogItem;
      try {
        catalogItem = await paymentRepository.getCatalogItem(itemId, itemType);
      } catch (dbErr) {
        if (dbErr instanceof DatabaseNotConfiguredError) {
          return res.status(503).json({ error: 'DATABASE_URL is not configured on the server.' });
        }
        console.error('Failed to look up catalog item price in PostgreSQL.');
        return res.status(500).json({ error: 'Unable to validate item pricing.' });
      }
      if (!catalogItem) {
        return res.status(404).json({ error: 'Catalog item not found for server-side pricing.' });
      }
      if (verifiedUid === catalogItem.sellerId) {
        return res.status(403).json({ error: 'You cannot purchase your own marketplace listing.' });
      }
      const computed = computeOrderTotalSubunit(catalogItem, quantity);
      if (!computed.ok) {
        return res.status(400).json({ error: computed.error });
      }
      amountSubunit = computed.amountSubunit;
      currency = computed.currency;
    } else if (purpose === 'featured_listing') {
      const canonical = resolveFeaturedListingPrice();
      amountSubunit = canonical.amountSubunit;
      currency = canonical.currency;
    }

    // Reject explicit client-submitted amount/currency mismatches instead of silently charging a different sum.
    if (clientCurrency && clientCurrency !== currency) {
      return res.status(400).json({
        error: `Submitted currency (${clientCurrency}) does not match authoritative server currency (${currency}).`,
      });
    }
    if (clientAmount !== undefined) {
      const expectedMult = subunitMultiplierForCurrency(currency);
      const clientSubunit = Math.round(clientAmount * expectedMult);
      if (clientSubunit !== amountSubunit) {
        return res.status(400).json({
          error: 'Submitted amount does not match authoritative server pricing.',
        });
      }
    }

    try {
      const rzpAuthHeader = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${rzpAuthHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountSubunit,
          currency,
          receipt: receiptId,
          notes: {
            ...(notes || {}),
            platform: 'WORLDNEXA',
            purpose,
            userId: verifiedUid,
            ...(subscriptionPlan && subscriptionCycle ? { plan: subscriptionPlan, billingCycle: subscriptionCycle } : {}),
            ...(purpose === 'order' && itemType && itemId && quantity !== undefined
              ? { itemType, itemId, quantity: String(quantity) }
              : {}),
          },
        }),
      });

      const payload = (await rzpRes.json()) as { id?: string; amount?: number; currency?: string; status?: string; error?: { description?: string } };
      if (!rzpRes.ok || !payload.id) {
        return res.status(502).json({
          error: payload.error?.description || 'Failed to create Razorpay order.',
        });
      }

      if (purpose === 'subscription' && subscriptionId && subscriptionPlan && subscriptionCycle) {
        try {
          await paymentRepository.registerPendingRecord({
            kind: 'subscription',
            subscriptionId,
            userId: verifiedUid,
            plan: subscriptionPlan,
            billingCycle: subscriptionCycle,
            expectedAmountSubunit: amountSubunit,
            currency,
            razorpayOrderId: payload.id,
          });
        } catch (dbErr) {
          if (dbErr instanceof DatabaseNotConfiguredError) {
            return res.status(503).json({ error: 'DATABASE_URL is not configured on the server.' });
          }
          if (dbErr instanceof Error && dbErr.message === 'SUBSCRIPTION_CONFLICT_OR_FORBIDDEN') {
            return res.status(409).json({ error: 'Subscription ID is already active or owned by another account.' });
          }
          console.error('Failed to persist pending subscription in PostgreSQL.');
          return res.status(500).json({ error: 'Failed to persist pending subscription.' });
        }
      } else if (purpose === 'order' && orderRefId && idPattern.test(orderRefId)) {
        try {
          await paymentRepository.registerPendingRecord({
            kind: 'order',
            orderRefId,
            buyerId: verifiedUid,
            expectedAmountSubunit: amountSubunit,
            currency,
            razorpayOrderId: payload.id,
          });
        } catch (dbErr) {
          if (dbErr instanceof DatabaseNotConfiguredError) {
            return res.status(503).json({ error: 'DATABASE_URL is not configured on the server.' });
          }
          if (dbErr instanceof Error && dbErr.message === 'ORDER_CONFLICT_OR_FORBIDDEN') {
            return res.status(409).json({ error: 'Order ID is already confirmed or owned by another account.' });
          }
          console.error('Failed to persist pending order in PostgreSQL.');
          return res.status(500).json({ error: 'Failed to persist pending order.' });
        }
      }

      // Never return keySecret; only public keyId is returned for client Checkout initialization.
      return res.json({
        keyId: cfg.keyId,
        orderId: payload.id,
        amount: payload.amount,
        currency: payload.currency,
        status: payload.status,
        mode: cfg.mode,
      });
    } catch {
      return res.status(502).json({ error: 'Unable to reach Razorpay API.' });
    }
  });

  app.post('/api/payments/razorpay/verify', rateLimit(20, 60_000), async (req: AuthenticatedRequest, res) => {
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
      return res.status(503).json({
        verified: false,
        error: 'Razorpay is not configured on this server.',
      });
    }

    let authPassed = false;
    await requireFirebaseAuth(req, res, () => {
      authPassed = true;
    });
    if (!authPassed || !req.verifiedUser) {
      return;
    }

    const parsed = RazorpayVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ verified: false, error: 'Invalid payment verification payload.' });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;
    const expected = crypto
      .createHmac('sha256', cfg.keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const verified = timingSafeHexCompare(expected, razorpay_signature.toLowerCase());
    if (!verified) {
      return res.status(400).json({ verified: false, error: 'Payment signature verification failed.' });
    }

    return res.json({
      verified: true,
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      activationStatus: 'awaiting_webhook',
    });
  });

  const razorpayWebhookHandler = createRazorpayWebhookHandler({
    repository: paymentRepository,
    getWebhookSecret: () => getRazorpayConfig().webhookSecret,
  });

  app.get('/api/subscriptions/me', rateLimit(30, 60_000), requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const uid = req.verifiedUser!.uid;

    if (!paymentRepository.isConfigured()) {
      return res.status(503).json({ error: 'DATABASE_URL is not configured on the server.' });
    }

    try {
      const subscriptions = await paymentRepository.getUserSubscriptions(uid);
      const activeSubscription = subscriptions.find((s) => s.status === 'active') || null;
      return res.json({ activeSubscription, subscriptions });
    } catch (err) {
      if (err instanceof DatabaseNotConfiguredError) {
        return res.status(503).json({ error: 'DATABASE_URL is not configured on the server.' });
      }
      console.error('Failed to read user subscriptions from PostgreSQL.');
      return res.status(500).json({ error: 'Unable to load subscription status.' });
    }
  });

  app.post('/api/webhooks/razorpay', razorpayWebhookHandler);
  app.post('/api/payments/razorpay/webhook', razorpayWebhookHandler);

  // ---- Frontend Serving ----
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WORLDNEXA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start WORLDNEXA server:', err);
  process.exit(1);
});

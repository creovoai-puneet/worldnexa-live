import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  DatabaseNotConfiguredError,
  deriveFallbackEventId,
  type PaymentRepository,
} from './razorpayWebhookStore.ts';

export const RAZORPAY_HANDLED_EVENTS = ['payment.captured', 'payment.failed'] as const;

const PaymentEntitySchema = z.object({
  id: z.string().trim().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  order_id: z.string().trim().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  amount: z.number().int().nonnegative(),
  currency: z.string().trim().min(3).max(10),
  status: z.string().trim().max(40).optional(),
  method: z.string().trim().max(40).optional(),
  email: z.string().trim().max(160).optional(),
  contact: z.string().trim().max(40).optional(),
  error_code: z.string().trim().max(120).nullable().optional(),
  error_description: z.string().trim().max(400).nullable().optional(),
  notes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

const RazorpayWebhookEnvelopeSchema = z.object({
  event: z.string().trim().min(2).max(100),
  created_at: z.number().optional(),
  payload: z
    .object({
      payment: z
        .object({
          entity: PaymentEntitySchema,
        })
        .optional(),
    })
    .optional(),
});

function timingSafeHexCompare(expectedHex: string, receivedHex: string): boolean {
  if (!expectedHex || !receivedHex) return false;
  const a = expectedHex.trim().toLowerCase();
  const b = receivedHex.trim().toLowerCase();
  if (a.length !== b.length || !/^[a-f0-9]+$/.test(b)) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function verifyRazorpayWebhookSignature(rawBody: Buffer, signatureHeader: string, webhookSecret: string): boolean {
  if (!webhookSecret || !signatureHeader || rawBody.length === 0) return false;
  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  return timingSafeHexCompare(expected, signatureHeader);
}

function getStringNote(notes: Record<string, string | number | boolean> | undefined, key: string): string | undefined {
  if (!notes) return undefined;
  const value = notes[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(trimmed) ? trimmed : undefined;
}

export interface WebhookHandlerOptions {
  repository: PaymentRepository;
  getWebhookSecret: () => string;
}

export function createRazorpayWebhookHandler({ repository, getWebhookSecret }: WebhookHandlerOptions) {
  return async (req: Request, res: Response) => {
    const webhookSecret = getWebhookSecret().trim();
    if (!webhookSecret) {
      return res.status(503).json({
        received: false,
        error: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.',
      });
    }

    if (!repository.isConfigured()) {
      return res.status(503).json({
        received: false,
        error: 'DATABASE_URL is not configured on the server. Payment persistence is unavailable.',
      });
    }

    const signatureHeader = req.headers['x-razorpay-signature'];
    if (typeof signatureHeader !== 'string' || signatureHeader.trim().length === 0) {
      return res.status(400).json({
        received: false,
        error: 'Missing x-razorpay-signature header.',
      });
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (rawBody.length === 0) {
      return res.status(400).json({
        received: false,
        error: 'Missing raw JSON request body.',
      });
    }

    if (!verifyRazorpayWebhookSignature(rawBody, signatureHeader, webhookSecret)) {
      return res.status(401).json({
        received: false,
        error: 'Invalid Razorpay webhook signature.',
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({
        received: false,
        error: 'Invalid JSON webhook payload.',
      });
    }

    const parsedEnvelope = RazorpayWebhookEnvelopeSchema.safeParse(parsedJson);
    if (!parsedEnvelope.success) {
      return res.status(400).json({
        received: false,
        error: 'Webhook payload failed schema validation.',
      });
    }

    const { event, payload } = parsedEnvelope.data;
    const paymentEntity = payload?.payment?.entity;
    const eventIdHeader =
      typeof req.headers['x-razorpay-event-id'] === 'string' ? req.headers['x-razorpay-event-id'].trim() : '';

    if (eventIdHeader && !/^[a-zA-Z0-9._:-]{3,160}$/.test(eventIdHeader)) {
      return res.status(400).json({
        received: false,
        error: 'Invalid x-razorpay-event-id header format.',
      });
    }

    const eventId =
      eventIdHeader ||
      deriveFallbackEventId(event, paymentEntity?.id || '', paymentEntity?.order_id || '', rawBody);

    try {
      const outcome = await repository.processWebhookEvent({
        eventId,
        event,
        payment: paymentEntity
          ? {
              id: paymentEntity.id,
              orderId: paymentEntity.order_id,
              amountSubunit: paymentEntity.amount,
              currency: paymentEntity.currency,
              method: paymentEntity.method,
              email: paymentEntity.email,
              contact: paymentEntity.contact,
              errorCode: paymentEntity.error_code || undefined,
              errorDescription: paymentEntity.error_description || undefined,
              purpose: getStringNote(paymentEntity.notes, 'purpose'),
              subscriptionIdNote: getStringNote(paymentEntity.notes, 'subscriptionId'),
              orderRefIdNote: getStringNote(paymentEntity.notes, 'orderId'),
            }
          : undefined,
      });

      return res.status(outcome.httpStatus).json(outcome.body);
    } catch (err) {
      if (err instanceof DatabaseNotConfiguredError) {
        return res.status(503).json({
          received: false,
          error: 'DATABASE_URL is not configured on the server.',
        });
      }
      console.error('Razorpay webhook database transaction failed.');
      return res.status(500).json({
        received: false,
        error: 'Internal error while persisting webhook event.',
      });
    }
  };
}

# WORLDNEXA

Official source-code repository for **WORLDNEXA** (*"One World. One Marketplace. Endless Opportunities."*), synchronized from Google AI Studio.

## Architecture (Free-Tier First)

- **Frontend:** React 19, Vite, Tailwind CSS v4 (`src/`)
- **Backend & API:** Express server (`server.ts`, Node.js 22 native TypeScript execution via `.node-version`)
- **Authentication & Marketplace Data:** Firebase Auth & Firestore (Spark Free plan)
- **Payments Persistence:** Neon Serverless PostgreSQL (Free tier) — stores catalog pricing, orders, subscriptions, payments, and webhook event idempotency records
- **Payment Gateway:** Razorpay Checkout with server-side order pricing validation, HMAC-SHA256 signature verification, and webhook-driven activation (`POST /api/webhooks/razorpay`)
- **Hosting Config:** Render Free Web Service (`render.yaml`, `plan: free`, no payment card required)

## Repository Responsibilities

1. Maintain and synchronize the complete WORLDNEXA source code from Google AI Studio.
2. Preserve the existing frontend UI, backend architecture, and application features.
3. Maintain Firebase Authentication and Firestore integration.
4. Maintain Neon PostgreSQL database connectivity and existing database records.
5. Maintain Razorpay payment integration, webhook handling, and payment security.
6. Keep all API keys, database credentials, and payment secrets strictly in server-side environment variables.
7. Maintain deployment configuration for Render Free hosting (`render.yaml`, `.node-version`).
8. Run builds, automated tests, and security checks before every deployment.
9. Avoid unnecessary changes to working features, database structures, or existing configurations.
10. Maintain clear documentation and version history.

## Important Rules

- Do **not** activate paid cloud services or Google Cloud Billing without explicit approval.
- Do **not** add any payment card or UPI for deployment.
- Keep `RAZORPAY_LIVE_VERIFIED=false` until real signed live webhook delivery and Neon PostgreSQL persistence are verified.
- Never commit `.env` files, passwords, API secrets, database URLs, or private credentials.
- Never prefix private secrets or database URLs with `VITE_`.
- Preserve existing Firebase Spark Free and Neon Free configurations.
- Do not claim deployment or testing is complete without actual verification.

## Required Server-Side Environment Variables

Configure these strictly in your hosting platform's secret/environment panel (see `.env.example` for format only):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon Serverless PostgreSQL connection string (`sslmode=require`) |
| `RAZORPAY_ENABLED` | Enable Razorpay server integration (`true` / `false`) |
| `RAZORPAY_MODE` | `test` or `live` (enforces `rzp_test_` / `rzp_live_` prefix isolation) |
| `RAZORPAY_LIVE_VERIFIED` | Safety gate; keep `false` until live webhook verification completes |
| `RAZORPAY_KEY_ID` | Server-side Razorpay Key ID |
| `RAZORPAY_KEY_SECRET` | Server-side Razorpay Key Secret |
| `RAZORPAY_WEBHOOK_SECRET` | Server-side webhook HMAC-SHA256 secret |
| `APP_URL` | Deployed HTTPS base URL (e.g. `https://<service>.onrender.com`) |
| `ALLOWED_ORIGINS` | Comma-separated exact origins allowed for browser API CORS |

Optional side-by-side test credentials: `RAZORPAY_TEST_KEY_ID`, `RAZORPAY_TEST_KEY_SECRET`, `RAZORPAY_TEST_WEBHOOK_SECRET`.

## Local Checks Before Deployment

```bash
npm install
npm run lint        # tsc --noEmit
npm run build       # vite build
npx tsx --test server/razorpayConfig.test.ts server/razorpayWebhook.test.ts server/authAndIsolation.test.ts
```

## Render Free Deployment Summary

1. Push this repository (including `render.yaml` and `.node-version`) to GitHub.
2. In Render (no card required), create a **New → Blueprint** using `render.yaml` (`plan: free`, `region: singapore`).
3. Populate the server-side environment variables above with `RAZORPAY_LIVE_VERIFIED=false`.
4. Set `APP_URL` and `ALLOWED_ORIGINS` to the deployed `https://<service>.onrender.com` origin.
5. Add `<service>.onrender.com` to **Firebase Console → Authentication → Settings → Authorized domains**.
6. Update the Razorpay Live webhook to `https://<service>.onrender.com/api/webhooks/razorpay` (subscribed to `payment.captured` and `payment.failed`).
7. Verify `GET /api/health` (`200`), `GET /api/payments/razorpay/status` (`200`, `liveVerified: false`), and unsigned `POST /api/webhooks/razorpay` (`400`, no `302` redirect).

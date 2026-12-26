# WORLDNEXA Security Specification

## 1. Data Invariants
1. **PII Isolation**: User email addresses and phone numbers live solely in `/users/{userId}` and are readable only by the owner or a verified admin. `/publicProfiles/{userId}` omits PII.
2. **No Self-Assigned Privileges**: Users cannot write `plan: 'pro' | 'enterprise'`, `suspended: false` overrides, `verified: true`, `featured: true`, or `/admins/{uid}` markers.
3. **Immutable Ownership & Timestamps**: `ownerId`, `sellerId`, `providerId`, `employerId`, `clientId`, `buyerId`, `authorId`, `reporterId`, and `createdAt` cannot change after creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **Master Gate Messaging**: Messages inside `/threads/{threadId}/messages/{messageId}` require `get()` on the parent thread proving `request.auth.uid` is in `participantIds`.
5. **Scoped Queries**: Private collections (`users`, `orders`, `jobApplications`, `bids`, `threads`, `notifications`, `reports`, `subscriptions`) enforce `resource.data` ownership predicates on `list`.
6. **Verified Emails**: Standard writes require `request.auth.token.email_verified == true`.
7. **Admin Bootstrapping**: Admin access checks `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` or verified match on `takkar.puneet123@gmail.com`.
8. **Terminal State Protection**: Completed/cancelled orders, resolved/dismissed reports, and hired/rejected applications cannot be modified by non-admins.

## 2. Adversarial "Dirty Dozen" Payloads
1. **Self-Admin Profile**: `POST /users/u1` with `{ accountType: 'admin' }` -> DENIED (not in allowed enum).
2. **Self-Upgrade Plan**: `UPDATE /users/u1` changing `{ plan: 'enterprise' }` -> DENIED (blocked by `affectedKeys().hasOnly()`).
3. **Shadow Field Injection**: `CREATE /products/p1` with extra `{ isVerified: true }` -> DENIED (`hasOnly` check).
4. **Email Spoof Admin**: Token `{ email: 'takkar.puneet123@gmail.com', email_verified: false }` -> DENIED (`email_verified == true` required).
5. **Cross-User PII Read**: `GET /users/otherUserId` as non-owner -> DENIED.
6. **Unbounded ID Poisoning**: `CREATE /products/<1500 char id>` -> DENIED (`isValidId` max 128 chars).
7. **Self-Verified Company**: `CREATE /companies/c1` with `{ verified: true }` -> DENIED (must be `false` on create by non-admin).
8. **Orphan Bid / Spoofed Client**: `CREATE /bids/b1` with mismatched `clientId` -> DENIED (`get()` check against parent project).
9. **Unauthorized Thread Message**: `CREATE /threads/t1/messages/m1` by non-participant -> DENIED (Master Gate check).
10. **Fake Order Payment Status**: `CREATE /orders/o1` with `{ status: 'confirmed' }` -> DENIED (must be `pending_payment`).
11. **Value Poisoning Update**: `UPDATE /reviews/r1` setting `{ rating: 99 }` -> DENIED (`isValidReview` rejects > 5).
12. **Client-Side Active Subscription**: `CREATE /subscriptions/s1` with `{ status: 'active' }` -> DENIED (only `pending_config` or `pending_payment` allowed by client).

## 3. Razorpay Security Invariants
- Secret keys (`RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) exist only in server-side `process.env`.
- Payment creation returns HTTP 503 when `RAZORPAY_ENABLED !== 'true'` or keys are absent.
- Signature verification and webhook verification use HMAC-SHA256 + `crypto.timingSafeEqual`.

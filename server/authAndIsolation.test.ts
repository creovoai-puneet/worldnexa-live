import assert from 'node:assert/strict';
import type { Response } from 'express';
import { createInitialMockDatabase, DEMO_ACCOUNTS } from '../src/lib/mockCatalog.ts';
import { isVerifiedAdminIdentity, linkExistingMarketplaceProfile } from '../src/lib/profileLinking.ts';
import {
  ADMIN_EMAIL,
  createFirebaseAuthMiddleware,
  isVerifiedAdminClaims,
  type AuthenticatedRequest,
} from './firebaseAuthMiddleware.ts';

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

function createAuthReq(authorization?: string): AuthenticatedRequest {
  return {
    headers: authorization !== undefined ? { authorization } : {},
  } as unknown as AuthenticatedRequest;
}

async function runTests() {
  // 1. Non-destructive legacy profile linking across all marketplace collections
  const initialDb = createInitialMockDatabase();
  const oldCompanyUid = DEMO_ACCOUNTS.company.uid;
  const companyEmail = DEMO_ACCOUNTS.company.email;
  const newFbUid = 'fb_company_uid_999';

  const countBefore = {
    users: initialDb.users.length,
    companies: initialDb.companies.length,
    products: initialDb.products.length,
    services: initialDb.services.length,
    jobs: initialDb.jobs.length,
    applications: initialDb.jobApplications.length,
    projects: initialDb.projects.length,
    bids: initialDb.bids.length,
    partnerships: initialDb.partnerships.length,
    orders: initialDb.orders.length,
    threads: initialDb.threads.length,
    notifications: initialDb.notifications.length,
    reviews: initialDb.reviews.length,
    reports: initialDb.reports.length,
    subscriptions: initialDb.subscriptions.length,
  };

  const oldProductsCount = initialDb.products.filter((p) => p.sellerId === oldCompanyUid).length;
  assert.ok(oldProductsCount > 0, 'Starter catalog should include products owned by legacy company UID');

  const linked = linkExistingMarketplaceProfile(initialDb, {
    uid: newFbUid,
    email: companyEmail.toUpperCase(), // case-insensitive match
    displayName: 'Linked Company User',
  });

  assert.equal(linked.linked, true);
  assert.equal(linked.reason, 'linked_legacy_email');
  assert.equal(linked.migratedFromUid, oldCompanyUid);
  assert.equal(linked.profile?.uid, newFbUid);

  // Zero deletions and zero duplications across every collection
  assert.equal(linked.snapshot.users.length, countBefore.users);
  assert.equal(linked.snapshot.companies.length, countBefore.companies);
  assert.equal(linked.snapshot.products.length, countBefore.products);
  assert.equal(linked.snapshot.services.length, countBefore.services);
  assert.equal(linked.snapshot.jobs.length, countBefore.jobs);
  assert.equal(linked.snapshot.jobApplications.length, countBefore.applications);
  assert.equal(linked.snapshot.projects.length, countBefore.projects);
  assert.equal(linked.snapshot.bids.length, countBefore.bids);
  assert.equal(linked.snapshot.partnerships.length, countBefore.partnerships);
  assert.equal(linked.snapshot.orders.length, countBefore.orders);
  assert.equal(linked.snapshot.threads.length, countBefore.threads);
  assert.equal(linked.snapshot.notifications.length, countBefore.notifications);
  assert.equal(linked.snapshot.reviews.length, countBefore.reviews);
  assert.equal(linked.snapshot.reports.length, countBefore.reports);
  assert.equal(linked.snapshot.subscriptions.length, countBefore.subscriptions);

  // All owned products, companies, orders, threads, subscriptions migrated to Firebase UID
  assert.equal(linked.snapshot.products.filter((p) => p.sellerId === newFbUid).length, oldProductsCount);
  assert.equal(linked.snapshot.products.filter((p) => p.sellerId === oldCompanyUid).length, 0);
  assert.equal(linked.snapshot.subscriptions.filter((s) => s.userId === newFbUid).length, 1);
  assert.ok(linked.snapshot.threads.every((t) => !t.participantIds.includes(oldCompanyUid)));
  assert.ok(linked.snapshot.threads.some((t) => t.participantIds.includes(newFbUid) && t.participantNames?.[newFbUid]));
  assert.deepEqual(Object.keys(linked.snapshot.messagesByThread), Object.keys(initialDb.messagesByThread));
  const migratedMessages = Object.values(linked.snapshot.messagesByThread).flat();
  assert.ok(migratedMessages.every((m) => m.senderId !== oldCompanyUid));
  assert.ok(migratedMessages.some((m) => m.senderId === newFbUid));

  // 2. Re-running with same Firebase UID returns existing profile unchanged (idempotent)
  const repeat = linkExistingMarketplaceProfile(linked.snapshot, {
    uid: newFbUid,
    email: companyEmail,
    displayName: 'Linked Company User',
  });
  assert.equal(repeat.linked, true);
  assert.equal(repeat.reason, 'existing_uid');
  assert.equal(repeat.migratedFromUid, null);
  assert.equal(repeat.snapshot.users.length, countBefore.users);

  // 3. Cross-user isolation: another Firebase UID presenting the same email CANNOT hijack an already-linked real UID
  const hijackAttempt = linkExistingMarketplaceProfile(linked.snapshot, {
    uid: 'fb_attacker_uid_777',
    email: companyEmail,
    displayName: 'Attacker Account',
  });
  assert.equal(hijackAttempt.linked, false);
  assert.equal(hijackAttempt.reason, 'already_bound_other_uid');
  assert.equal(hijackAttempt.profile, null);
  assert.equal(hijackAttempt.snapshot.products.filter((p) => p.sellerId === 'fb_attacker_uid_777').length, 0);

  // 4. Unmatched email returns not_found for clean onboarding
  const unknownUser = linkExistingMarketplaceProfile(linked.snapshot, {
    uid: 'fb_new_user_123',
    email: 'brandnew@example.com',
    displayName: 'Brand New User',
  });
  assert.equal(unknownUser.linked, false);
  assert.equal(unknownUser.reason, 'not_found');
  assert.equal(unknownUser.profile, null);

  // 5. Role & admin permission checks (both server & client helpers)
  assert.equal(isVerifiedAdminClaims({ email: ADMIN_EMAIL, emailVerified: true }), true);
  assert.equal(isVerifiedAdminClaims({ email: ADMIN_EMAIL.toUpperCase(), emailVerified: true }), true);
  assert.equal(isVerifiedAdminClaims({ email: ADMIN_EMAIL, emailVerified: false }), false);
  assert.equal(isVerifiedAdminClaims({ email: 'buyer@example.com', emailVerified: true }), false);
  assert.equal(isVerifiedAdminClaims({ email: '', emailVerified: true }), false);

  assert.equal(isVerifiedAdminIdentity(ADMIN_EMAIL, true, ADMIN_EMAIL), true);
  assert.equal(isVerifiedAdminIdentity(ADMIN_EMAIL, false, ADMIN_EMAIL), false);
  assert.equal(isVerifiedAdminIdentity('seller@example.com', true, ADMIN_EMAIL), false);

  // 6. Firebase Auth middleware: missing, malformed, empty, expired, invalid, and valid tokens
  const middleware = createFirebaseAuthMiddleware(async (token) => {
    if (token === 'expired-token') {
      const err = new Error('Token expired') as Error & { code?: string };
      err.code = 'auth/id-token-expired';
      throw err;
    }
    if (token === 'valid-admin-token') {
      return { uid: 'fb_admin_01', email: ADMIN_EMAIL, email_verified: true };
    }
    throw new Error('Invalid token');
  });

  {
    const mock = createMockRes();
    let calledNext = false;
    await middleware(createAuthReq(undefined), mock.res, () => { calledNext = true; });
    assert.equal(calledNext, false);
    assert.equal(mock.getStatus(), 401);
    assert.equal(mock.getBody().code, 'AUTH_REQUIRED');
  }
  {
    const mock = createMockRes();
    let calledNext = false;
    await middleware(createAuthReq('Basic abc123'), mock.res, () => { calledNext = true; });
    assert.equal(calledNext, false);
    assert.equal(mock.getStatus(), 401);
    assert.equal(mock.getBody().code, 'AUTH_REQUIRED');
  }
  {
    const mock = createMockRes();
    let calledNext = false;
    await middleware(createAuthReq('Bearer   '), mock.res, () => { calledNext = true; });
    assert.equal(calledNext, false);
    assert.equal(mock.getStatus(), 401);
    assert.equal(mock.getBody().code, 'AUTH_REQUIRED');
  }
  {
    const mock = createMockRes();
    let calledNext = false;
    await middleware(createAuthReq('Bearer expired-token'), mock.res, () => { calledNext = true; });
    assert.equal(calledNext, false);
    assert.equal(mock.getStatus(), 401);
    assert.equal(mock.getBody().code, 'TOKEN_EXPIRED');
  }
  {
    const mock = createMockRes();
    let calledNext = false;
    await middleware(createAuthReq('Bearer bad-token'), mock.res, () => { calledNext = true; });
    assert.equal(calledNext, false);
    assert.equal(mock.getStatus(), 401);
    assert.equal(mock.getBody().code, 'INVALID_TOKEN');
  }
  {
    const req = createAuthReq('Bearer valid-admin-token');
    const mock = createMockRes();
    let calledNext = false;
    await middleware(req, mock.res, () => { calledNext = true; });
    assert.equal(calledNext, true);
    assert.equal(req.verifiedUser?.uid, 'fb_admin_01');
    assert.equal(req.verifiedUser?.email, ADMIN_EMAIL);
    assert.equal(req.verifiedUser?.emailVerified, true);
    assert.equal(isVerifiedAdminClaims(req.verifiedUser!), true);
  }

  console.log('All Firebase Auth, profile linking, role permission & isolation tests passed.');
}

runTests().catch((err) => {
  console.error('Auth & isolation tests failed:', err);
  process.exit(1);
});

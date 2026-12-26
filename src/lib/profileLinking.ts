import type { LocalDatabaseSnapshot } from './mockCatalog';
import type { UserPrivate } from './types';

export interface FirebaseIdentityInput {
  uid: string;
  email: string;
  displayName: string;
}

export interface ProfileLinkResult {
  linked: boolean;
  migratedFromUid: string | null;
  profile: UserPrivate | null;
  snapshot: LocalDatabaseSnapshot;
  reason: 'existing_uid' | 'linked_legacy_email' | 'already_bound_other_uid' | 'not_found';
}

/**
 * Legacy demo/local UIDs start with "dev-". Only those may be automatically
 * linked to a verified Firebase UID sharing the same email address so one real
 * Firebase account can never hijack another real Firebase account's profile.
 */
export function isLegacyLocalUid(uid: string): boolean {
  return uid.startsWith('dev-');
}

export function isVerifiedAdminIdentity(
  email: string | null | undefined,
  emailVerified: boolean,
  adminEmail: string
): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === adminEmail.trim().toLowerCase();
}

function swapUid(value: string, oldUid: string, newUid: string): string {
  return value === oldUid ? newUid : value;
}

/**
 * Non-destructively links an existing legacy marketplace profile (matched by
 * verified email) and all of its associated records to a real Firebase UID
 * without deleting or duplicating any records.
 */
export function linkExistingMarketplaceProfile(
  inputSnapshot: LocalDatabaseSnapshot,
  identity: FirebaseIdentityInput
): ProfileLinkResult {
  const normalizedEmail = identity.email.trim().toLowerCase();

  // 1. Exact Firebase UID already exists — never duplicate.
  const exactMatch = inputSnapshot.users.find((u) => u.uid === identity.uid);
  if (exactMatch) {
    return {
      linked: true,
      migratedFromUid: null,
      profile: exactMatch,
      snapshot: inputSnapshot,
      reason: 'existing_uid',
    };
  }

  if (!normalizedEmail) {
    return {
      linked: false,
      migratedFromUid: null,
      profile: null,
      snapshot: inputSnapshot,
      reason: 'not_found',
    };
  }

  // 2. Find an existing profile with the same email (case-insensitive).
  const emailMatches = inputSnapshot.users.filter((u) => u.email.trim().toLowerCase() === normalizedEmail);
  if (emailMatches.length === 0) {
    return {
      linked: false,
      migratedFromUid: null,
      profile: null,
      snapshot: inputSnapshot,
      reason: 'not_found',
    };
  }

  const legacyCandidate = emailMatches.find((u) => isLegacyLocalUid(u.uid));
  if (!legacyCandidate) {
    // Email matches a profile already bound to a different real Firebase UID — isolate!
    return {
      linked: false,
      migratedFromUid: null,
      profile: null,
      snapshot: inputSnapshot,
      reason: 'already_bound_other_uid',
    };
  }

  const oldUid = legacyCandidate.uid;
  const newUid = identity.uid;
  const updatedAt = new Date().toISOString();

  const updatedProfile: UserPrivate = {
    ...legacyCandidate,
    uid: newUid,
    displayName: legacyCandidate.displayName || identity.displayName.trim().slice(0, 80),
    email: identity.email.trim().slice(0, 160),
    updatedAt,
  };

  const nextSnapshot: LocalDatabaseSnapshot = {
    users: inputSnapshot.users.map((u) => (u.uid === oldUid ? updatedProfile : u)),
    companies: inputSnapshot.companies.map((c) => ({
      ...c,
      ownerId: swapUid(c.ownerId, oldUid, newUid),
    })),
    products: inputSnapshot.products.map((p) => ({
      ...p,
      sellerId: swapUid(p.sellerId, oldUid, newUid),
    })),
    services: inputSnapshot.services.map((s) => ({
      ...s,
      providerId: swapUid(s.providerId, oldUid, newUid),
    })),
    jobs: inputSnapshot.jobs.map((j) => ({
      ...j,
      employerId: swapUid(j.employerId, oldUid, newUid),
    })),
    jobApplications: inputSnapshot.jobApplications.map((a) => ({
      ...a,
      employerId: swapUid(a.employerId, oldUid, newUid),
      applicantId: swapUid(a.applicantId, oldUid, newUid),
    })),
    projects: inputSnapshot.projects.map((p) => ({
      ...p,
      clientId: swapUid(p.clientId, oldUid, newUid),
      awardedFreelancerId: p.awardedFreelancerId
        ? swapUid(p.awardedFreelancerId, oldUid, newUid)
        : p.awardedFreelancerId,
    })),
    bids: inputSnapshot.bids.map((b) => ({
      ...b,
      clientId: swapUid(b.clientId, oldUid, newUid),
      freelancerId: swapUid(b.freelancerId, oldUid, newUid),
    })),
    partnerships: inputSnapshot.partnerships.map((p) => ({
      ...p,
      ownerId: swapUid(p.ownerId, oldUid, newUid),
    })),
    orders: inputSnapshot.orders.map((o) => ({
      ...o,
      buyerId: swapUid(o.buyerId, oldUid, newUid),
      sellerId: swapUid(o.sellerId, oldUid, newUid),
    })),
    threads: inputSnapshot.threads.map((t) => {
      const hasOld = t.participantIds.includes(oldUid);
      if (!hasOld) return t;
      const nextNames = t.participantNames ? { ...t.participantNames } : undefined;
      if (nextNames && oldUid in nextNames) {
        nextNames[newUid] = nextNames[oldUid];
        delete nextNames[oldUid];
      }
      return {
        ...t,
        participantIds: t.participantIds.map((id) => swapUid(id, oldUid, newUid)).sort(),
        participantNames: nextNames,
        lastSenderId: swapUid(t.lastSenderId, oldUid, newUid),
      };
    }),
    messagesByThread: Object.fromEntries(
      Object.entries(inputSnapshot.messagesByThread).map(([threadId, list]) => [
        threadId,
        list.map((m) => ({
          ...m,
          senderId: swapUid(m.senderId, oldUid, newUid),
        })),
      ])
    ),
    notifications: inputSnapshot.notifications.map((n) => ({
      ...n,
      userId: swapUid(n.userId, oldUid, newUid),
      senderId: swapUid(n.senderId, oldUid, newUid),
    })),
    reviews: inputSnapshot.reviews.map((r) => ({
      ...r,
      authorId: swapUid(r.authorId, oldUid, newUid),
    })),
    reports: inputSnapshot.reports.map((r) => ({
      ...r,
      reporterId: swapUid(r.reporterId, oldUid, newUid),
    })),
    subscriptions: inputSnapshot.subscriptions.map((s) => ({
      ...s,
      userId: swapUid(s.userId, oldUid, newUid),
    })),
  };

  return {
    linked: true,
    migratedFromUid: oldUid,
    profile: updatedProfile,
    snapshot: nextSnapshot,
    reason: 'linked_legacy_email',
  };
}

import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { readLocalDb, resetLocalDb, writeLocalDb } from './localStore';
import { linkExistingMarketplaceProfile } from './profileLinking';
import type {
  Bid,
  Company,
  CurrencyCode,
  FreelanceProject,
  Job,
  JobApplication,
  MessageItem,
  MessageThread,
  NotificationItem,
  Order,
  Partnership,
  Product,
  PublicProfile,
  RazorpayStatus,
  ReportItem,
  Review,
  Service,
  SubscriptionRecord,
  UserPrivate,
} from './types';

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

const nowIso = () => new Date().toISOString();

async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const currentUser = auth.currentUser;
  const headers = new Headers(init.headers || {});

  if (currentUser) {
    try {
      const token = await currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    } catch {
      // Proceed without token so server returns a clean 401.
    }
  }

  let res = await fetch(input, { ...init, headers });

  // Retry once with a forced token refresh if the server reports an expired ID token.
  if (res.status === 401 && currentUser) {
    try {
      const body = (await res.clone().json().catch(() => ({}))) as { code?: string };
      if (body.code === 'TOKEN_EXPIRED') {
        const refreshed = await currentUser.getIdToken(true);
        headers.set('Authorization', `Bearer ${refreshed}`);
        res = await fetch(input, { ...init, headers });
      }
    } catch {
      // Return original 401 response if refresh fails.
    }
  }

  return res;
}

export async function validateListingOnServer(payload: {
  title: string;
  description: string;
  price?: number;
  currency?: CurrencyCode;
  website?: string;
}): Promise<{ valid: boolean; errors?: string[] }> {
  try {
    const res = await authFetch('/api/validate/listing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { valid?: boolean; errors?: string[] };
    if (res.status === 401) {
      return { valid: false, errors: [data.errors?.[0] || 'Please sign in to validate and submit listings.'] };
    }
    return { valid: Boolean(res.ok && data.valid), errors: data.errors };
  } catch {
    return { valid: true };
  }
}

export async function inspectUploadOnServer(
  file: File
): Promise<{ allowed: boolean; reason?: string; sanitizedFilename?: string; mimeType?: string }> {
  try {
    const res = await authFetch('/api/uploads/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      }),
    });
    return (await res.json()) as { allowed: boolean; reason?: string; sanitizedFilename?: string; mimeType?: string };
  } catch {
    const okMime = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type);
    if (!okMime) {
      return { allowed: false, reason: 'Allowed formats: JPEG, PNG, WebP, and PDF.' };
    }
    if (file.size > 5 * 1024 * 1024) {
      return { allowed: false, reason: 'File exceeds the 5 MB limit.' };
    }
    return { allowed: true, sanitizedFilename: file.name.replace(/[^a-zA-Z0-9._-]/g, '_'), mimeType: file.type };
  }
}

export async function fetchRazorpayStatus(): Promise<RazorpayStatus> {
  const res = await fetch('/api/payments/razorpay/status');
  if (!res.ok) {
    throw new Error('Failed to check payment gateway status.');
  }
  return (await res.json()) as RazorpayStatus;
}

export async function loadUserProfile(uid: string): Promise<UserPrivate | null> {
  const localDb = readLocalDb();
  const localMatch = localDb.users.find((u) => u.uid === uid) || null;

  // Attempt read from Firestore when signed in as the same Firebase UID.
  if (auth.currentUser?.uid === uid) {
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        const remote = snap.data() as UserPrivate;
        if (remote && remote.uid === uid) {
          const idx = localDb.users.findIndex((u) => u.uid === uid);
          if (idx >= 0) {
            localDb.users[idx] = { ...localDb.users[idx], ...remote, uid };
          } else {
            localDb.users.unshift(remote);
          }
          writeLocalDb(localDb);
          return remote;
        }
      }
    } catch {
      // Keep local snapshot profile when Firestore is unreachable or doc not yet created.
    }
  }

  return localMatch;
}

export async function linkOrLoadFirebaseProfile(identity: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ profile: UserPrivate | null; migratedFromUid: string | null }> {
  const currentDb = readLocalDb();
  const result = linkExistingMarketplaceProfile(currentDb, identity);

  if (result.reason === 'linked_legacy_email' && result.profile) {
    writeLocalDb(result.snapshot);
    return { profile: result.profile, migratedFromUid: result.migratedFromUid };
  }

  const profile = await loadUserProfile(identity.uid);
  return { profile, migratedFromUid: null };
}

function stripUndefinedFields<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export async function upsertUserOnboarding(
  uid: string,
  data: Pick<UserPrivate, 'displayName' | 'email' | 'phone' | 'accountType' | 'country' | 'currency' | 'bio' | 'skills'> & {
    headline?: string;
    companyName?: string;
  },
  isNew: boolean
): Promise<UserPrivate> {
  const localDb = readLocalDb();
  const skills = (data.skills || []).slice(0, 12).map((s) => s.trim()).filter(Boolean);
  const existingIdx = localDb.users.findIndex((u) => u.uid === uid);

  const record: UserPrivate = {
    uid,
    displayName: data.displayName.trim().slice(0, 80),
    email: data.email.trim().slice(0, 160),
    phone: (data.phone || '').trim().slice(0, 32),
    accountType: data.accountType,
    country: data.country.trim().slice(0, 80),
    currency: data.currency,
    bio: (data.bio || '').trim().slice(0, 1000),
    skills,
    companyId: existingIdx >= 0 ? localDb.users[existingIdx].companyId : undefined,
    plan: existingIdx >= 0 ? localDb.users[existingIdx].plan : 'free',
    suspended: existingIdx >= 0 ? localDb.users[existingIdx].suspended : false,
    createdAt: !isNew && existingIdx >= 0 ? localDb.users[existingIdx].createdAt : nowIso(),
    updatedAt: nowIso(),
  };

  if (existingIdx >= 0) {
    localDb.users[existingIdx] = record;
  } else {
    localDb.users.unshift(record);
  }
  writeLocalDb(localDb);

  // Sync owner profile to Firestore strictly adhering to firestore.rules schemas.
  const fbUser = auth.currentUser;
  if (fbUser && fbUser.uid === uid && fbUser.emailVerified) {
    try {
      const userRef = doc(db, 'users', uid);
      const existingSnap = await getDoc(userRef);
      if (existingSnap.exists()) {
        await setDoc(
          userRef,
          stripUndefinedFields({
            displayName: record.displayName,
            phone: record.phone || undefined,
            accountType: record.accountType,
            country: record.country,
            currency: record.currency,
            bio: record.bio || undefined,
            skills: record.skills && record.skills.length > 0 ? record.skills : undefined,
            companyId: record.companyId || undefined,
            updatedAt: serverTimestamp(),
          }),
          { merge: true }
        );
      } else {
        await setDoc(
          userRef,
          stripUndefinedFields({
            uid: record.uid,
            displayName: record.displayName,
            email: fbUser.email || record.email,
            phone: record.phone || undefined,
            accountType: record.accountType,
            country: record.country,
            currency: record.currency,
            bio: record.bio || undefined,
            skills: record.skills && record.skills.length > 0 ? record.skills : undefined,
            companyId: record.companyId || undefined,
            plan: 'free',
            suspended: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }

      const publicRef = doc(db, 'publicProfiles', uid);
      const existingPub = await getDoc(publicRef);
      if (existingPub.exists()) {
        await setDoc(
          publicRef,
          stripUndefinedFields({
            displayName: record.displayName,
            accountType: record.accountType,
            country: record.country,
            headline: data.headline?.trim().slice(0, 160) || undefined,
            companyName: data.companyName?.trim().slice(0, 120) || undefined,
            skills: record.skills && record.skills.length > 0 ? record.skills : undefined,
            updatedAt: serverTimestamp(),
          }),
          { merge: true }
        );
      } else {
        await setDoc(
          publicRef,
          stripUndefinedFields({
            uid: record.uid,
            displayName: record.displayName,
            accountType: record.accountType,
            country: record.country,
            headline: data.headline?.trim().slice(0, 160) || undefined,
            companyName: data.companyName?.trim().slice(0, 120) || undefined,
            skills: record.skills && record.skills.length > 0 ? record.skills : undefined,
            plan: 'free',
            ratingAvg: 0,
            reviewCount: 0,
            updatedAt: serverTimestamp(),
          })
        );
      }
    } catch {
      // Preserve local profile if Firestore write is unavailable or denied.
    }
  }

  return record;
}

// ---- Public Catalog Queries ----
export async function fetchProducts(maxCount = 50): Promise<Product[]> {
  return readLocalDb()
    .products.filter((p) => p.status === 'active')
    .slice(0, maxCount);
}

export async function fetchServices(maxCount = 50): Promise<Service[]> {
  return readLocalDb()
    .services.filter((s) => s.status === 'active')
    .slice(0, maxCount);
}

export async function fetchJobs(maxCount = 50): Promise<Job[]> {
  return readLocalDb()
    .jobs.filter((j) => j.status === 'open')
    .slice(0, maxCount);
}

export async function fetchProjects(maxCount = 50): Promise<FreelanceProject[]> {
  return readLocalDb()
    .projects.filter((p) => ['open', 'awarded', 'completed'].includes(p.status))
    .slice(0, maxCount);
}

export async function fetchPartnerships(maxCount = 50): Promise<Partnership[]> {
  return readLocalDb()
    .partnerships.filter((p) => ['open', 'in-review'].includes(p.status))
    .slice(0, maxCount);
}

export async function fetchCompanies(maxCount = 50): Promise<Company[]> {
  return readLocalDb()
    .companies.filter((c) => c.status === 'active')
    .slice(0, maxCount);
}

export async function fetchReviewsForTarget(targetType: Review['targetType'], targetId: string): Promise<Review[]> {
  return readLocalDb().reviews.filter((r) => r.targetType === targetType && r.targetId === targetId);
}

export async function fetchPublicProfiles(maxCount = 30): Promise<PublicProfile[]> {
  return readLocalDb()
    .users.slice(0, maxCount)
    .map((u) => ({
      uid: u.uid,
      displayName: u.displayName,
      accountType: u.accountType,
      country: u.country,
      skills: u.skills,
      plan: u.plan,
      ratingAvg: 4.8,
      reviewCount: 0,
      updatedAt: u.updatedAt,
    }));
}

// ---- Create Operations ----
export async function createCompany(
  ownerId: string,
  payload: Omit<Company, 'companyId' | 'ownerId' | 'verified' | 'featured' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const db = readLocalDb();
  const companyId = makeId('co');
  db.companies.unshift({
    companyId,
    ownerId,
    name: payload.name.trim().slice(0, 120),
    industry: payload.industry.trim().slice(0, 80),
    country: payload.country.trim().slice(0, 80),
    city: (payload.city || '').trim().slice(0, 80),
    website: (payload.website || '').trim().slice(0, 240),
    description: payload.description.trim().slice(0, 2000),
    businessType: payload.businessType,
    yearFounded: payload.yearFounded || 2020,
    employeeRange: (payload.employeeRange || '10-50').slice(0, 40),
    certifications: (payload.certifications || []).slice(0, 10),
    verified: false,
    featured: false,
    status: 'active',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return companyId;
}

export async function createProduct(
  sellerId: string,
  payload: Omit<Product, 'productId' | 'sellerId' | 'featured' | 'status' | 'ratingAvg' | 'reviewCount' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const db = readLocalDb();
  const productId = makeId('prod');
  db.products.unshift({
    productId,
    sellerId,
    companyId: payload.companyId || '',
    sellerName: payload.sellerName.trim().slice(0, 120),
    title: payload.title.trim().slice(0, 140),
    category: payload.category.trim().slice(0, 60),
    description: payload.description.trim().slice(0, 2400),
    price: Number(payload.price),
    currency: payload.currency,
    moq: Number(payload.moq),
    unit: payload.unit.trim().slice(0, 30),
    stock: Number(payload.stock),
    originCountry: payload.originCountry.trim().slice(0, 80),
    imageKey: payload.imageKey || 'cnc',
    featured: false,
    status: 'active',
    ratingAvg: 0,
    reviewCount: 0,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return productId;
}

export async function createService(
  providerId: string,
  payload: Omit<Service, 'serviceId' | 'providerId' | 'featured' | 'status' | 'ratingAvg' | 'reviewCount' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const db = readLocalDb();
  const serviceId = makeId('srv');
  db.services.unshift({
    serviceId,
    providerId,
    companyId: payload.companyId || '',
    providerName: payload.providerName.trim().slice(0, 120),
    title: payload.title.trim().slice(0, 140),
    category: payload.category.trim().slice(0, 60),
    description: payload.description.trim().slice(0, 2400),
    price: Number(payload.price),
    currency: payload.currency,
    billingModel: payload.billingModel,
    deliveryDays: Number(payload.deliveryDays),
    location: payload.location.trim().slice(0, 80),
    imageKey: payload.imageKey || 'advisory',
    featured: false,
    status: 'active',
    ratingAvg: 0,
    reviewCount: 0,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return serviceId;
}

export async function createJob(
  employerId: string,
  payload: Omit<Job, 'jobId' | 'employerId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const db = readLocalDb();
  const jobId = makeId('job');
  db.jobs.unshift({
    jobId,
    employerId,
    companyId: payload.companyId || '',
    companyName: payload.companyName.trim().slice(0, 120),
    title: payload.title.trim().slice(0, 140),
    department: payload.department.trim().slice(0, 80),
    location: payload.location.trim().slice(0, 100),
    remoteType: payload.remoteType,
    employmentType: payload.employmentType,
    salaryMin: Number(payload.salaryMin),
    salaryMax: Number(payload.salaryMax),
    currency: payload.currency,
    description: payload.description.trim().slice(0, 2400),
    requirements: (payload.requirements || '').trim().slice(0, 1600),
    status: 'open',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return jobId;
}

export async function applyToJob(
  applicantId: string,
  applicantName: string,
  job: Job,
  coverNote: string,
  portfolioUrl?: string
): Promise<string> {
  const db = readLocalDb();
  const applicationId = makeId('app');
  db.jobApplications.unshift({
    applicationId,
    jobId: job.jobId,
    jobTitle: job.title.slice(0, 140),
    employerId: job.employerId,
    applicantId,
    applicantName: applicantName.slice(0, 100),
    coverNote: coverNote.trim().slice(0, 2000),
    portfolioUrl: (portfolioUrl || '').trim().slice(0, 240),
    status: 'submitted',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  db.notifications.unshift({
    notificationId: makeId('ntf'),
    userId: job.employerId,
    senderId: applicantId,
    title: `New application: ${job.title.slice(0, 60)}`,
    body: `${applicantName} applied for your opening.`,
    type: 'application',
    read: false,
    linkPath: '/dashboard',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return applicationId;
}

export async function createProject(
  clientId: string,
  payload: Omit<FreelanceProject, 'projectId' | 'clientId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const db = readLocalDb();
  const projectId = makeId('prj');
  db.projects.unshift({
    projectId,
    clientId,
    clientName: payload.clientName.trim().slice(0, 120),
    title: payload.title.trim().slice(0, 140),
    category: payload.category.trim().slice(0, 60),
    description: payload.description.trim().slice(0, 2400),
    budgetMin: Number(payload.budgetMin),
    budgetMax: Number(payload.budgetMax),
    currency: payload.currency,
    deadline: (payload.deadline || '').slice(0, 40),
    skills: (payload.skills || []).slice(0, 10),
    status: 'open',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return projectId;
}

export async function submitBid(
  freelancerId: string,
  freelancerName: string,
  project: FreelanceProject,
  amount: number,
  deliveryDays: number,
  proposal: string
): Promise<string> {
  const db = readLocalDb();
  const bidId = makeId('bid');
  db.bids.unshift({
    bidId,
    projectId: project.projectId,
    projectTitle: project.title.slice(0, 140),
    clientId: project.clientId,
    freelancerId,
    freelancerName: freelancerName.slice(0, 100),
    amount: Number(amount),
    currency: project.currency,
    deliveryDays: Number(deliveryDays),
    proposal: proposal.trim().slice(0, 2000),
    status: 'pending',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  db.notifications.unshift({
    notificationId: makeId('ntf'),
    userId: project.clientId,
    senderId: freelancerId,
    title: `New bid on ${project.title.slice(0, 60)}`,
    body: `${freelancerName} submitted a proposal (${project.currency} ${amount}).`,
    type: 'bid',
    read: false,
    linkPath: '/dashboard',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return bidId;
}

export async function createPartnership(
  ownerId: string,
  payload: Omit<Partnership, 'partnershipId' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const db = readLocalDb();
  const partnershipId = makeId('prt');
  db.partnerships.unshift({
    partnershipId,
    ownerId,
    companyId: payload.companyId || '',
    companyName: payload.companyName.trim().slice(0, 120),
    title: payload.title.trim().slice(0, 140),
    partnershipType: payload.partnershipType,
    region: payload.region.trim().slice(0, 100),
    investmentRange: payload.investmentRange.trim().slice(0, 80),
    currency: payload.currency,
    description: payload.description.trim().slice(0, 2400),
    imageKey: payload.imageKey || 'cargo',
    status: 'open',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return partnershipId;
}

export async function createOrder(
  buyerId: string,
  buyerName: string,
  payload: {
    sellerId: string;
    itemType: 'product' | 'service';
    itemId: string;
    itemTitle: string;
    quantity: number;
    unitPrice: number;
    currency: CurrencyCode;
    shippingNote?: string;
    paymentProvider: 'razorpay_pending' | 'invoice_request';
  }
): Promise<string> {
  const db = readLocalDb();
  const orderId = makeId('ord');
  const totalAmount = Number((payload.unitPrice * payload.quantity).toFixed(2));
  db.orders.unshift({
    orderId,
    buyerId,
    buyerName: buyerName.slice(0, 100),
    sellerId: payload.sellerId,
    itemType: payload.itemType,
    itemId: payload.itemId,
    itemTitle: payload.itemTitle.slice(0, 140),
    quantity: payload.quantity,
    unitPrice: payload.unitPrice,
    totalAmount,
    currency: payload.currency,
    shippingNote: (payload.shippingNote || '').trim().slice(0, 400),
    paymentProvider: payload.paymentProvider,
    paymentOrderId: `DEV-${orderId.slice(-6).toUpperCase()}`,
    status: 'pending_payment',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  db.notifications.unshift({
    notificationId: makeId('ntf'),
    userId: payload.sellerId,
    senderId: buyerId,
    title: `New order request: ${payload.itemTitle.slice(0, 50)}`,
    body: `${buyerName} requested qty ${payload.quantity} (${payload.currency} ${totalAmount}).`,
    type: 'order',
    read: false,
    linkPath: '/dashboard',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return orderId;
}

export async function createReview(
  authorId: string,
  authorName: string,
  payload: { targetType: Review['targetType']; targetId: string; rating: number; comment: string }
): Promise<string> {
  const db = readLocalDb();
  const reviewId = makeId('rev');
  db.reviews.unshift({
    reviewId,
    targetType: payload.targetType,
    targetId: payload.targetId,
    authorId,
    authorName: authorName.slice(0, 100),
    rating: Math.max(1, Math.min(5, Math.round(payload.rating))),
    comment: payload.comment.trim().slice(0, 1200),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return reviewId;
}

export async function submitReport(
  reporterId: string,
  payload: {
    targetType: ReportItem['targetType'];
    targetId: string;
    targetTitle?: string;
    reason: ReportItem['reason'];
    details: string;
  }
): Promise<string> {
  const db = readLocalDb();
  const reportId = makeId('rpt');
  db.reports.unshift({
    reportId,
    reporterId,
    targetType: payload.targetType,
    targetId: payload.targetId,
    targetTitle: (payload.targetTitle || '').slice(0, 140),
    reason: payload.reason,
    details: payload.details.trim().slice(0, 1200),
    status: 'open',
    adminNote: '',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return reportId;
}

export async function createNotification(payload: {
  userId: string;
  senderId: string;
  title: string;
  body: string;
  type: NotificationItem['type'];
  linkPath?: string;
}): Promise<void> {
  const db = readLocalDb();
  db.notifications.unshift({
    notificationId: makeId('ntf'),
    userId: payload.userId,
    senderId: payload.senderId,
    title: payload.title.slice(0, 120),
    body: payload.body.slice(0, 400),
    type: payload.type,
    read: false,
    linkPath: (payload.linkPath || '/dashboard').slice(0, 160),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
}

export async function createOrSendMessage(
  senderId: string,
  senderName: string,
  recipientId: string,
  recipientName: string,
  subject: string,
  relatedType: MessageThread['relatedType'],
  relatedId: string,
  bodyText: string
): Promise<string> {
  const db = readLocalDb();
  const pair = [senderId, recipientId].sort();
  const threadId = makeId('thr');
  const messageId = makeId('msg');
  const trimmed = bodyText.trim().slice(0, 2000);

  db.threads.unshift({
    threadId,
    participantIds: pair,
    participantNames: { [senderId]: senderName.slice(0, 80), [recipientId]: recipientName.slice(0, 80) },
    subject: subject.trim().slice(0, 140),
    relatedType,
    relatedId: relatedId.slice(0, 128),
    lastMessage: trimmed.slice(0, 240),
    lastSenderId: senderId,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  db.messagesByThread[threadId] = [
    {
      messageId,
      senderId,
      senderName: senderName.slice(0, 100),
      body: trimmed,
      createdAt: nowIso(),
    },
  ];
  db.notifications.unshift({
    notificationId: makeId('ntf'),
    userId: recipientId,
    senderId,
    title: `Message from ${senderName}`,
    body: trimmed.slice(0, 120),
    type: 'message',
    read: false,
    linkPath: '/dashboard',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  writeLocalDb(db);
  return threadId;
}

export async function replyToThread(threadId: string, senderId: string, senderName: string, bodyText: string): Promise<void> {
  const db = readLocalDb();
  const messageId = makeId('msg');
  const trimmed = bodyText.trim().slice(0, 2000);
  if (!db.messagesByThread[threadId]) {
    db.messagesByThread[threadId] = [];
  }
  db.messagesByThread[threadId].push({
    messageId,
    senderId,
    senderName: senderName.slice(0, 100),
    body: trimmed,
    createdAt: nowIso(),
  });
  const thread = db.threads.find((t) => t.threadId === threadId);
  if (thread) {
    thread.lastMessage = trimmed.slice(0, 240);
    thread.lastSenderId = senderId;
    thread.updatedAt = nowIso();
  }
  writeLocalDb(db);
}

export async function createSubscriptionIntent(
  userId: string,
  plan: 'pro' | 'enterprise',
  billingCycle: 'monthly' | 'annual',
  amount: number,
  currency: CurrencyCode,
  simulateApproved: boolean,
  paymentMethodLabel?: string
): Promise<string> {
  const db = readLocalDb();
  const subscriptionId = makeId('sub');
  db.subscriptions.unshift({
    subscriptionId,
    userId,
    plan,
    billingCycle,
    amount,
    currency,
    paymentProvider: 'razorpay',
    razorpayOrderId: simulateApproved ? `DEV-SIM-${subscriptionId.slice(-6).toUpperCase()}` : '',
    status: simulateApproved ? 'active' : 'pending_config',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  if (simulateApproved) {
    const user = db.users.find((u) => u.uid === userId);
    if (user) {
      user.plan = plan;
      user.updatedAt = nowIso();
    }
    db.notifications.unshift({
      notificationId: makeId('ntf'),
      userId,
      senderId: 'worldnexa-dev',
      title: `Plan updated to ${plan.toUpperCase()} (Simulated Dev)`,
      body: `Local test checkout via ${paymentMethodLabel || 'UPI'} completed. No real funds were charged.`,
      type: 'system',
      read: false,
      linkPath: '/dashboard',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  }
  writeLocalDb(db);
  return subscriptionId;
}

// ---- Scoped User Dashboard Queries ----
export async function fetchMyOrders(uid: string): Promise<{ buying: Order[]; selling: Order[] }> {
  const db = readLocalDb();
  return {
    buying: db.orders.filter((o) => o.buyerId === uid),
    selling: db.orders.filter((o) => o.sellerId === uid),
  };
}

export async function fetchMyBids(uid: string): Promise<{ sent: Bid[]; received: Bid[] }> {
  const db = readLocalDb();
  return {
    sent: db.bids.filter((b) => b.freelancerId === uid),
    received: db.bids.filter((b) => b.clientId === uid),
  };
}

export async function fetchMyApplications(uid: string): Promise<{ applied: JobApplication[]; received: JobApplication[] }> {
  const db = readLocalDb();
  return {
    applied: db.jobApplications.filter((a) => a.applicantId === uid),
    received: db.jobApplications.filter((a) => a.employerId === uid),
  };
}

export async function fetchMyThreads(uid: string): Promise<MessageThread[]> {
  return readLocalDb().threads.filter((t) => t.participantIds.includes(uid));
}

export async function fetchThreadMessages(threadId: string): Promise<MessageItem[]> {
  return readLocalDb().messagesByThread[threadId] || [];
}

export async function fetchMyNotifications(uid: string): Promise<NotificationItem[]> {
  return readLocalDb().notifications.filter((n) => n.userId === uid);
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const db = readLocalDb();
  const ntf = db.notifications.find((n) => n.notificationId === notificationId);
  if (ntf) {
    ntf.read = true;
    ntf.updatedAt = nowIso();
    writeLocalDb(db);
  }
}

export async function fetchMySubscriptions(uid: string): Promise<SubscriptionRecord[]> {
  return readLocalDb().subscriptions.filter((s) => s.userId === uid);
}

export async function fetchMyListings(uid: string) {
  const db = readLocalDb();
  return {
    companies: db.companies.filter((c) => c.ownerId === uid),
    products: db.products.filter((p) => p.sellerId === uid),
    services: db.services.filter((s) => s.providerId === uid),
    jobs: db.jobs.filter((j) => j.employerId === uid),
    projects: db.projects.filter((p) => p.clientId === uid),
    partnerships: db.partnerships.filter((p) => p.ownerId === uid),
  };
}

export async function updateOrderStatus(orderId: string, status: Order['status']): Promise<void> {
  const db = readLocalDb();
  const ord = db.orders.find((o) => o.orderId === orderId);
  if (ord) {
    ord.status = status;
    ord.updatedAt = nowIso();
    writeLocalDb(db);
  }
}

export async function updateBidStatus(bidId: string, status: Bid['status'], projectId?: string, freelancerId?: string): Promise<void> {
  const db = readLocalDb();
  const bid = db.bids.find((b) => b.bidId === bidId);
  if (bid) {
    bid.status = status;
    bid.updatedAt = nowIso();
  }
  if (status === 'accepted' && projectId && freelancerId) {
    const project = db.projects.find((p) => p.projectId === projectId);
    if (project) {
      project.status = 'awarded';
      project.awardedFreelancerId = freelancerId;
      project.updatedAt = nowIso();
    }
  }
  writeLocalDb(db);
}

export async function updateApplicationStatus(applicationId: string, status: JobApplication['status']): Promise<void> {
  const db = readLocalDb();
  const app = db.jobApplications.find((a) => a.applicationId === applicationId);
  if (app) {
    app.status = status;
    app.updatedAt = nowIso();
    writeLocalDb(db);
  }
}

// ---- Admin Operations ----
export async function fetchAdminSnapshot() {
  const db = readLocalDb();
  return {
    users: db.users,
    companies: db.companies,
    products: db.products,
    services: db.services,
    reports: db.reports,
    subscriptions: db.subscriptions,
    orders: db.orders,
  };
}

export async function adminToggleUserSuspended(uid: string, suspended: boolean): Promise<void> {
  const db = readLocalDb();
  const user = db.users.find((u) => u.uid === uid);
  if (user) {
    user.suspended = suspended;
    user.updatedAt = nowIso();
    writeLocalDb(db);
  }
}

export async function adminUpdateCompanyStatus(
  companyId: string,
  patch: Partial<Pick<Company, 'verified' | 'featured' | 'status'>>
): Promise<void> {
  const db = readLocalDb();
  const co = db.companies.find((c) => c.companyId === companyId);
  if (co) {
    Object.assign(co, patch, { updatedAt: nowIso() });
    writeLocalDb(db);
  }
}

export async function adminUpdateProduct(productId: string, patch: Partial<Pick<Product, 'featured' | 'status'>>): Promise<void> {
  const db = readLocalDb();
  const prod = db.products.find((p) => p.productId === productId);
  if (prod) {
    Object.assign(prod, patch, { updatedAt: nowIso() });
    writeLocalDb(db);
  }
}

export async function adminUpdateService(serviceId: string, patch: Partial<Pick<Service, 'featured' | 'status'>>): Promise<void> {
  const db = readLocalDb();
  const srv = db.services.find((s) => s.serviceId === serviceId);
  if (srv) {
    Object.assign(srv, patch, { updatedAt: nowIso() });
    writeLocalDb(db);
  }
}

export async function adminResolveReport(reportId: string, status: ReportItem['status'], adminNote: string): Promise<void> {
  const db = readLocalDb();
  const rep = db.reports.find((r) => r.reportId === reportId);
  if (rep) {
    rep.status = status;
    rep.adminNote = adminNote.trim().slice(0, 600);
    rep.updatedAt = nowIso();
    writeLocalDb(db);
  }
}

export async function adminDeleteListing(
  collectionName: 'products' | 'services' | 'jobs' | 'projects' | 'partnerships' | 'companies',
  id: string
): Promise<void> {
  const db = readLocalDb();
  if (collectionName === 'products') db.products = db.products.filter((x) => x.productId !== id);
  if (collectionName === 'services') db.services = db.services.filter((x) => x.serviceId !== id);
  if (collectionName === 'jobs') db.jobs = db.jobs.filter((x) => x.jobId !== id);
  if (collectionName === 'projects') db.projects = db.projects.filter((x) => x.projectId !== id);
  if (collectionName === 'partnerships') db.partnerships = db.partnerships.filter((x) => x.partnershipId !== id);
  if (collectionName === 'companies') db.companies = db.companies.filter((x) => x.companyId !== id);
  writeLocalDb(db);
}

export async function initializeStarterCatalog(_adminUid: string): Promise<void> {
  resetLocalDb();
}

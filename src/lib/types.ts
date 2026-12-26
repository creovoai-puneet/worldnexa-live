export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'INR' | 'AED' | 'SGD' | 'JPY';

export type AccountType =
  | 'buyer'
  | 'seller'
  | 'client'
  | 'freelancer'
  | 'manufacturer'
  | 'supplier'
  | 'company';

export type PlanTier = 'free' | 'pro' | 'enterprise';

export type BusinessType = 'manufacturer' | 'supplier' | 'exporter' | 'agency' | 'enterprise';

export type PartnershipType =
  | 'joint-venture'
  | 'distribution'
  | 'oem-odm'
  | 'investment'
  | 'strategic-alliance';

export type ListingStatus = 'active' | 'paused' | 'flagged' | 'removed';

export interface UserPrivate {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  accountType: AccountType;
  country: string;
  currency: CurrencyCode;
  bio?: string;
  skills?: string[];
  companyId?: string;
  plan: PlanTier;
  suspended: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  accountType: AccountType;
  country: string;
  headline?: string;
  companyName?: string;
  skills?: string[];
  plan: PlanTier;
  ratingAvg: number;
  reviewCount: number;
  updatedAt?: unknown;
}

export interface Company {
  companyId: string;
  ownerId: string;
  name: string;
  industry: string;
  country: string;
  city?: string;
  website?: string;
  description: string;
  businessType: BusinessType;
  yearFounded?: number;
  employeeRange?: string;
  certifications?: string[];
  verified: boolean;
  featured: boolean;
  status: 'active' | 'flagged' | 'suspended';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  productId: string;
  sellerId: string;
  companyId?: string;
  sellerName: string;
  title: string;
  category: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  moq: number;
  unit: string;
  stock: number;
  originCountry: string;
  imageKey?: string;
  featured: boolean;
  status: ListingStatus;
  ratingAvg: number;
  reviewCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Service {
  serviceId: string;
  providerId: string;
  companyId?: string;
  providerName: string;
  title: string;
  category: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  billingModel: 'fixed' | 'hourly' | 'monthly';
  deliveryDays: number;
  location: string;
  imageKey?: string;
  featured: boolean;
  status: ListingStatus;
  ratingAvg: number;
  reviewCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Job {
  jobId: string;
  employerId: string;
  companyId?: string;
  companyName: string;
  title: string;
  department: string;
  location: string;
  remoteType: 'remote' | 'hybrid' | 'onsite';
  employmentType: 'full-time' | 'contract' | 'part-time';
  salaryMin: number;
  salaryMax: number;
  currency: CurrencyCode;
  description: string;
  requirements?: string;
  status: 'open' | 'closed' | 'flagged';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JobApplication {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  employerId: string;
  applicantId: string;
  applicantName: string;
  coverNote: string;
  portfolioUrl?: string;
  status: 'submitted' | 'shortlisted' | 'interviewing' | 'rejected' | 'hired';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FreelanceProject {
  projectId: string;
  clientId: string;
  clientName: string;
  title: string;
  category: string;
  description: string;
  budgetMin: number;
  budgetMax: number;
  currency: CurrencyCode;
  deadline?: string;
  skills?: string[];
  status: 'open' | 'awarded' | 'completed' | 'cancelled' | 'flagged';
  awardedFreelancerId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Bid {
  bidId: string;
  projectId: string;
  projectTitle: string;
  clientId: string;
  freelancerId: string;
  freelancerName: string;
  amount: number;
  currency: CurrencyCode;
  deliveryDays: number;
  proposal: string;
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Partnership {
  partnershipId: string;
  ownerId: string;
  companyId?: string;
  companyName: string;
  title: string;
  partnershipType: PartnershipType;
  region: string;
  investmentRange: string;
  currency: CurrencyCode;
  description: string;
  imageKey?: string;
  status: 'open' | 'in-review' | 'closed' | 'flagged';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Order {
  orderId: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  itemType: 'product' | 'service';
  itemId: string;
  itemTitle: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  currency: CurrencyCode;
  shippingNote?: string;
  paymentProvider: 'razorpay_pending' | 'invoice_request';
  paymentOrderId?: string;
  status: 'pending_payment' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageThread {
  threadId: string;
  participantIds: string[];
  participantNames?: Record<string, string>;
  subject: string;
  relatedType: 'product' | 'service' | 'job' | 'project' | 'partnership' | 'company' | 'general';
  relatedId?: string;
  lastMessage: string;
  lastSenderId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageItem {
  messageId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt?: unknown;
}

export interface NotificationItem {
  notificationId: string;
  userId: string;
  senderId: string;
  title: string;
  body: string;
  type: 'order' | 'bid' | 'application' | 'message' | 'review' | 'moderation' | 'system';
  read: boolean;
  linkPath?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Review {
  reviewId: string;
  targetType: 'product' | 'service' | 'company' | 'user';
  targetId: string;
  authorId: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReportItem {
  reportId: string;
  reporterId: string;
  targetType: 'product' | 'service' | 'job' | 'project' | 'partnership' | 'company' | 'user' | 'review';
  targetId: string;
  targetTitle?: string;
  reason: 'spam' | 'fraud' | 'counterfeit' | 'harassment' | 'inappropriate' | 'other';
  details: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionRecord {
  subscriptionId: string;
  userId: string;
  plan: 'pro' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  amount: number;
  currency: CurrencyCode;
  paymentProvider: 'razorpay';
  razorpayOrderId?: string;
  status: 'pending_config' | 'pending_payment' | 'active' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RazorpayStatus {
  configured: boolean;
  enabled: boolean;
  mode: 'local_mock' | 'unconfigured' | 'test' | 'live';
  requestedMode?: 'test' | 'live';
  liveVerified?: boolean;
  livePaymentsEnabled?: boolean;
  databaseConfigured?: boolean;
  keyIdPresent: boolean;
  keySecretPresent: boolean;
  webhookSecretPresent: boolean;
  supportedMethods: string[];
  webhookEndpoint?: string;
  handledEvents?: string[];
  persistence?: string;
  message: string;
}

export type AppRoute =
  | '/'
  | '/products'
  | '/services'
  | '/jobs'
  | '/projects'
  | '/partnerships'
  | '/companies'
  | '/pricing'
  | '/auth'
  | '/dashboard'
  | '/admin';

export const ADMIN_EMAIL = 'takkar.puneet123@gmail.com';

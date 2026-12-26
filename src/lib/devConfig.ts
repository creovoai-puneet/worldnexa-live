/**
 * Centralized WORLDNEXA runtime configuration for initial local development.
 * No environment variables, API keys, or production secrets are required.
 * Change these flags when connecting live Firebase or Razorpay backends later.
 */
export const DEV_CONFIG = {
  dataMode: 'firebase' as 'local' | 'firebase',
  paymentMode: 'razorpay' as 'mock' | 'razorpay',
  defaultLanguage: 'en',
  defaultCurrency: 'USD' as const,
  localStoragePrefix: 'worldnexa_dev_v1_',
  adminEmail: 'takkar.puneet123@gmail.com',
  supportEmail: 'Ghaintyaar5@gmail.com',
  directRazorpayMeUrl: 'https://razorpay.me/@puneet6573',
  directUpiId: 'takkar.puneet123-2@okicici',
  integrations: {
    firebase: { label: 'Firebase Auth & Firestore', status: 'Live global sync (companies, products, services, jobs, projects, partnerships)' },
    razorpay: { label: 'Razorpay (UPI, GPay, PhonePe, Paytm, Cards)', status: 'Live mode (razorpay.me + server webhook ready)' },
    storage: { label: 'Cloud File Storage', status: 'Local metadata validation' },
    email: { label: 'Transactional Notifications', status: 'In-app local inbox' },
  },
} as const;

import type { AppRoute } from './types';

interface RouteSeoMeta {
  title: string;
  description: string;
  schemaType?: 'WebSite' | 'CollectionPage' | 'JobPosting' | 'OfferCatalog';
}

const ROUTE_META: Record<AppRoute, RouteSeoMeta> = {
  '/': {
    title: 'WORLDNEXA — One World. One Marketplace. Endless Opportunities.',
    description:
      'Connect worldwide buyers, sellers, manufacturers, suppliers, companies, clients, and freelancers on WORLDNEXA.',
    schemaType: 'WebSite',
  },
  '/products': {
    title: 'Product Marketplace | WORLDNEXA',
    description:
      'Source industrial hardware, renewable energy equipment, medical instruments, and B2B wholesale products globally.',
    schemaType: 'OfferCatalog',
  },
  '/services': {
    title: 'Business Services Marketplace | WORLDNEXA',
    description:
      'Hire vetted engineering, compliance, logistics, cloud architecture, and corporate advisory service providers.',
    schemaType: 'OfferCatalog',
  },
  '/jobs': {
    title: 'International Jobs & Recruitment | WORLDNEXA',
    description:
      'Discover global full-time, contract, and remote roles across manufacturing, technology, trade, and operations.',
    schemaType: 'CollectionPage',
  },
  '/projects': {
    title: 'Freelance Projects & Bidding | WORLDNEXA',
    description:
      'Post scoped business projects or submit competitive proposals as an independent global specialist.',
    schemaType: 'CollectionPage',
  },
  '/partnerships': {
    title: 'Global Business Partnerships | WORLDNEXA',
    description:
      'Explore joint ventures, regional distribution, OEM/ODM manufacturing, and strategic cross-border alliances.',
    schemaType: 'CollectionPage',
  },
  '/companies': {
    title: 'Company & Supplier Directory | WORLDNEXA',
    description:
      'Browse registered international companies, exporters, manufacturers, suppliers, and specialist agencies.',
    schemaType: 'CollectionPage',
  },
  '/pricing': {
    title: 'Plans, Featured Listings & Payment Setup | WORLDNEXA',
    description:
      'Compare WORLDNEXA membership tiers, featured placement options, and server-side Razorpay payment readiness.',
    schemaType: 'OfferCatalog',
  },
  '/auth': {
    title: 'Sign In & Account Registration | WORLDNEXA',
    description:
      'Sign in securely to WORLDNEXA to manage company profiles, marketplace listings, bids, orders, and messages.',
    schemaType: 'WebSite',
  },
  '/dashboard': {
    title: 'Member Workspace | WORLDNEXA',
    description: 'Manage your listings, orders, bids, applications, messages, reviews, and billing status.',
    schemaType: 'WebSite',
  },
  '/admin': {
    title: 'Platform Administration | WORLDNEXA',
    description: 'Administrative console for user oversight, moderation reports, listings, and payment readiness.',
    schemaType: 'WebSite',
  },
};

export function updateRouteSeo(route: AppRoute): void {
  const meta = ROUTE_META[route] || ROUTE_META['/'];
  document.title = meta.title;

  const setMeta = (selector: string, attribute: string, value: string) => {
    let el = document.querySelector(selector);
    if (!el) {
      el = document.createElement('meta');
      if (selector.includes('property=')) {
        const prop = selector.match(/property="([^"]+)"/)?.[1];
        if (prop) el.setAttribute('property', prop);
      } else {
        const name = selector.match(/name="([^"]+)"/)?.[1];
        if (name) el.setAttribute('name', name);
      }
      document.head.appendChild(el);
    }
    el.setAttribute(attribute, value);
  };

  setMeta('meta[name="description"]', 'content', meta.description);
  setMeta('meta[property="og:title"]', 'content', meta.title);
  setMeta('meta[property="og:description"]', 'content', meta.description);
  setMeta('meta[name="twitter:title"]', 'content', meta.title);
  setMeta('meta[name="twitter:description"]', 'content', meta.description);

  const canonicalUrl = `${window.location.origin}${route === '/' ? '/' : route}`;
  setMeta('meta[property="og:url"]', 'content', canonicalUrl);

  let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', canonicalUrl);
}

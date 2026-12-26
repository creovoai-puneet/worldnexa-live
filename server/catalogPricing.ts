import type { CatalogItemRecord } from './razorpayWebhookStore.ts';

export const SUBSCRIPTION_PRICING_USD: Record<'pro' | 'enterprise', Record<'monthly' | 'annual', number>> = {
  pro: { monthly: 49, annual: 490 },
  enterprise: { monthly: 199, annual: 1990 },
};

export const FEATURED_LISTING_PRICE_USD = 29;

export interface ResolvedPriceResult {
  amountMajor: number;
  amountSubunit: number;
  currency: string;
}

export function resolveSubscriptionPrice(plan: 'pro' | 'enterprise', billingCycle: 'monthly' | 'annual'): ResolvedPriceResult {
  const amountMajor = SUBSCRIPTION_PRICING_USD[plan][billingCycle];
  return {
    amountMajor,
    amountSubunit: Math.round(amountMajor * 100),
    currency: 'USD',
  };
}

export function resolveFeaturedListingPrice(): ResolvedPriceResult {
  return {
    amountMajor: FEATURED_LISTING_PRICE_USD,
    amountSubunit: FEATURED_LISTING_PRICE_USD * 100,
    currency: 'USD',
  };
}

export function computeOrderTotalSubunit(
  item: CatalogItemRecord,
  quantity: number
): { ok: true; amountSubunit: number; currency: string } | { ok: false; error: string } {
  if (!item.active) {
    return { ok: false, error: 'Selected item is no longer active for purchase.' };
  }
  if (!Number.isInteger(quantity) || quantity < item.minQuantity) {
    return {
      ok: false,
      error: `Quantity must be at least ${item.minQuantity} for this item.`,
    };
  }
  if (quantity > item.maxQuantity) {
    return {
      ok: false,
      error: `Quantity cannot exceed ${item.maxQuantity} per order.`,
    };
  }
  const totalBig = BigInt(item.unitPriceSubunit) * BigInt(quantity);
  if (totalBig <= 0n || totalBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, error: 'Computed order total exceeds safe payment limits.' };
  }
  return {
    ok: true,
    amountSubunit: Number(totalBig),
    currency: item.currency.trim().toUpperCase(),
  };
}

/**
 * Authoritative starter catalog prices seeded idempotently into PostgreSQL
 * (ON CONFLICT DO NOTHING) so existing server-edited prices are never overwritten.
 */
export const DEFAULT_CATALOG_ITEMS: readonly CatalogItemRecord[] = [
  {
    itemId: 'prod-cnc-impeller',
    itemType: 'product',
    title: '5-Axis CNC Aluminum Turbine Impeller',
    sellerId: 'dev-company-01',
    unitPriceSubunit: 124000,
    currency: 'USD',
    minQuantity: 10,
    maxQuantity: 10000,
    active: true,
  },
  {
    itemId: 'prod-solar-550w',
    itemType: 'product',
    title: '550W Monocrystalline Bifacial Solar Panel',
    sellerId: 'dev-admin-01',
    unitPriceSubunit: 14800,
    currency: 'USD',
    minQuantity: 100,
    maxQuantity: 100000,
    active: true,
  },
  {
    itemId: 'prod-optical-analyzer',
    itemType: 'product',
    title: 'Compact Optical Diagnostic Lab Analyzer',
    sellerId: 'dev-company-01',
    unitPriceSubunit: 485000,
    currency: 'EUR',
    minQuantity: 1,
    maxQuantity: 500,
    active: true,
  },
  {
    itemId: 'prod-container-lock',
    itemType: 'product',
    title: 'Smart Maritime Container Telemetry & Seal Kit',
    sellerId: 'dev-admin-01',
    unitPriceSubunit: 8900,
    currency: 'USD',
    minQuantity: 50,
    maxQuantity: 50000,
    active: true,
  },
  {
    itemId: 'prod-titanium-manifold',
    itemType: 'product',
    title: 'High-Pressure Titanium Hydraulic Manifold',
    sellerId: 'dev-company-01',
    unitPriceSubunit: 215000,
    currency: 'USD',
    minQuantity: 5,
    maxQuantity: 5000,
    active: true,
  },
  {
    itemId: 'prod-hybrid-inverter',
    itemType: 'product',
    title: '100kW Commercial Hybrid Solar Inverter',
    sellerId: 'dev-admin-01',
    unitPriceSubunit: 368000,
    currency: 'USD',
    minQuantity: 2,
    maxQuantity: 1000,
    active: true,
  },
  {
    itemId: 'srv-market-entry',
    itemType: 'service',
    title: 'Cross-Border Regulatory & Market Entry Advisory',
    sellerId: 'dev-company-01',
    unitPriceSubunit: 650000,
    currency: 'USD',
    minQuantity: 1,
    maxQuantity: 50,
    active: true,
  },
  {
    itemId: 'srv-erp-integration',
    itemType: 'service',
    title: 'Supply Chain ERP & Multi-Currency Billing Setup',
    sellerId: 'dev-freelancer-01',
    unitPriceSubunit: 9500,
    currency: 'USD',
    minQuantity: 1,
    maxQuantity: 500,
    active: true,
  },
  {
    itemId: 'srv-freight-audit',
    itemType: 'service',
    title: 'Ocean & Air Freight Rate Audit & Optimization',
    sellerId: 'dev-admin-01',
    unitPriceSubunit: 280000,
    currency: 'EUR',
    minQuantity: 1,
    maxQuantity: 24,
    active: true,
  },
  {
    itemId: 'srv-iso-readiness',
    itemType: 'service',
    title: 'ISO 9001 & AS9100 Supplier Readiness Audit',
    sellerId: 'dev-company-01',
    unitPriceSubunit: 420000,
    currency: 'USD',
    minQuantity: 1,
    maxQuantity: 50,
    active: true,
  },
];

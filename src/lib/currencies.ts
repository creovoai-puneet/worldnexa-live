import type { CurrencyCode } from './types';

export interface CurrencyInfo {
  code: CurrencyCode;
  symbol: string;
  name: string;
  rateFromUsd: number;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', rateFromUsd: 1 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', rateFromUsd: 0.92 },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', rateFromUsd: 0.79 },
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', rateFromUsd: 83.5 },
  AED: { code: 'AED', symbol: 'AED ', name: 'UAE Dirham', rateFromUsd: 3.67 },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', rateFromUsd: 1.34 },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', rateFromUsd: 154.0 },
};

export const CURRENCY_LIST: CurrencyInfo[] = Object.values(CURRENCIES);

export function convertAmount(amount: number, from: CurrencyCode, to: CurrencyCode): number {
  if (from === to) return amount;
  const usdAmount = amount / CURRENCIES[from].rateFromUsd;
  return usdAmount * CURRENCIES[to].rateFromUsd;
}

export function formatMoney(amount: number, currency: CurrencyCode, displayCurrency?: CurrencyCode): string {
  const target = displayCurrency || currency;
  const converted = convertAmount(amount, currency, target);
  const info = CURRENCIES[target];
  const decimals = target === 'JPY' ? 0 : converted >= 1000 ? 0 : 2;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(converted);
  return `${info.symbol}${formatted}`;
}

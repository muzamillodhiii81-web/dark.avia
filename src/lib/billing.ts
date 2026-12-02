export type BillingCycle = 'monthly' | 'annual';
export type SubscriptionTierId = 'starter' | 'pro' | 'elite';
export type TokenPackId = 'pack_50' | 'pack_150' | 'pack_500' | 'pack_1500';

export interface SubscriptionPlan {
  id: SubscriptionTierId;
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  includedTokens: number;
  unlimitedSignals: boolean;
  recommended?: boolean;
  features: string[];
}

export interface TokenPack {
  id: TokenPackId;
  name: string;
  tokens: number;
  priceUsd: number;
  popular?: boolean;
  tagline: string;
}

export const ANNUAL_DISCOUNT_RATE = 0.2;
export const ANNUAL_DISCOUNT_PERCENT = 20;
export const WELCOME_TOKENS = 5;
export const SIGNAL_UNLOCK_COST = 1;
export const OWNER_ADMIN_EMAIL = 'muzamillodhiii81@gmail.com';

export const DEFAULT_JAZZCASH_TILL_ID = '984141823';
export const DEFAULT_BITGET_NETWORK_LABEL = 'BNB Smart Chain (BEP-20 · USDT)';

export type GlobalPaymentMethodId = 'jazzcash_till' | 'bitget_bnb';

export const PAYMENT_METHOD_LABELS: Record<GlobalPaymentMethodId, string> = {
  jazzcash_till: 'JazzCash Till ID (PKR)',
  bitget_bnb: 'Bitget · BNB Chain (BEP-20)',
};

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'starter',
    name: 'Starter Pass',
    audience: 'For regular studio pilots',
    monthlyPriceUsd: 30,
    includedTokens: 150,
    unlimitedSignals: false,
    features: [
      '150 signal tokens included every billing cycle',
      'All 4 flight engines (Aviator, LuckyJet, Crash, 1Win Crash)',
      'Synced cloud wallet & round history across devices',
      'Pay via JazzCash Till ID (PKR) or Bitget BNB Chain + Screenshot',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Pilot',
    audience: 'For daily multi-engine sessions',
    monthlyPriceUsd: 60,
    includedTokens: 500,
    unlimitedSignals: false,
    recommended: true,
    features: [
      '500 signal tokens included every billing cycle',
      'Priority one-click signal unlock across all 4 engines',
      'Full 36-round multiplier history & analytics feed',
      'Fast screenshot verification & priority receipt ledger',
    ],
  },
  {
    id: 'elite',
    name: 'Elite Desk',
    audience: 'For unlimited studio access',
    monthlyPriceUsd: 120,
    includedTokens: 1500,
    unlimitedSignals: true,
    features: [
      'Unlimited automatic signal unlocks (0 tokens per round)',
      '1,500 bonus reserve tokens included every cycle',
      'All 4 engines always unlocked on takeoff',
      'Priority VIP desk support & dedicated billing receipts',
    ],
  },
];

export interface ComputedPlanPrice {
  planId: SubscriptionTierId;
  billingCycle: BillingCycle;
  monthlyPriceUsd: number;
  effectiveMonthlyUsd: number;
  totalBilledUsd: number;
  annualSavingsUsd: number;
  discountPercent: number;
  includedTokens: number;
}

export function calculateSubscriptionPrice(
  planId: SubscriptionTierId,
  cycle: BillingCycle,
): ComputedPlanPrice {
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
  if (!plan) {
    throw new Error(`Unknown subscription plan: ${planId}`);
  }
  const fullYearUsd = plan.monthlyPriceUsd * 12;
  if (cycle === 'annual') {
    const totalBilledUsd = Math.round(fullYearUsd * (1 - ANNUAL_DISCOUNT_RATE) * 100) / 100;
    const effectiveMonthlyUsd = Math.round((totalBilledUsd / 12) * 100) / 100;
    const annualSavingsUsd = Math.round((fullYearUsd - totalBilledUsd) * 100) / 100;
    return {
      planId,
      billingCycle: 'annual',
      monthlyPriceUsd: plan.monthlyPriceUsd,
      effectiveMonthlyUsd,
      totalBilledUsd,
      annualSavingsUsd,
      discountPercent: ANNUAL_DISCOUNT_PERCENT,
      includedTokens: plan.includedTokens,
    };
  }
  return {
    planId,
    billingCycle: 'monthly',
    monthlyPriceUsd: plan.monthlyPriceUsd,
    effectiveMonthlyUsd: plan.monthlyPriceUsd,
    totalBilledUsd: plan.monthlyPriceUsd,
    annualSavingsUsd: 0,
    discountPercent: 0,
    includedTokens: plan.includedTokens,
  };
}

export function getSubscriptionPlanById(planId: string): SubscriptionPlan | undefined {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId);
}

export function isValidBnbChainAddress(rawAddress: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(rawAddress.trim());
}

export function isSafeScreenshotDataUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length < 32 || trimmed.length > 220000) return false;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
}

export function isSafeHttpsPaymentUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateTransactionRef(rawRef: string): boolean {
  const cleaned = rawRef.trim();
  return cleaned.length >= 4 && cleaned.length <= 140;
}

export type SupportedCurrencyCode =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'AED'
  | 'CAD'
  | 'AUD'
  | 'PKR'
  | 'INR'
  | 'SAR';

export interface GlobalCurrencyConfig {
  code: SupportedCurrencyCode;
  symbol: string;
  label: string;
  rateFromUsd: number;
  zeroDecimal?: boolean;
}

export const GLOBAL_CURRENCIES: GlobalCurrencyConfig[] = [
  { code: 'USD', symbol: '$', label: 'USD ($) · United States / Global', rateFromUsd: 1 },
  { code: 'EUR', symbol: '€', label: 'EUR (€) · Europe', rateFromUsd: 0.92 },
  { code: 'GBP', symbol: '£', label: 'GBP (£) · United Kingdom', rateFromUsd: 0.79 },
  { code: 'AED', symbol: 'AED ', label: 'AED · UAE', rateFromUsd: 3.67 },
  { code: 'SAR', symbol: 'SAR ', label: 'SAR · Saudi Arabia', rateFromUsd: 3.75 },
  { code: 'CAD', symbol: 'CA$', label: 'CAD (CA$) · Canada', rateFromUsd: 1.38 },
  { code: 'AUD', symbol: 'A$', label: 'AUD (A$) · Australia', rateFromUsd: 1.53 },
  { code: 'PKR', symbol: 'Rs ', label: 'PKR (Rs) · Pakistan', rateFromUsd: 278 },
  { code: 'INR', symbol: '₹', label: 'INR (₹) · India', rateFromUsd: 84 },
];

export const SUPPORTED_CURRENCY_CODES: SupportedCurrencyCode[] = GLOBAL_CURRENCIES.map(
  (c) => c.code,
);

export function getCurrencyConfig(code: string): GlobalCurrencyConfig {
  const normalized = code.trim().toUpperCase();
  return GLOBAL_CURRENCIES.find((c) => c.code === normalized) || GLOBAL_CURRENCIES[0];
}

export function isSupportedCurrency(code: string): code is SupportedCurrencyCode {
  return SUPPORTED_CURRENCY_CODES.includes(code.trim().toUpperCase() as SupportedCurrencyCode);
}

export function convertUsdToCurrency(
  amountUsd: number,
  currencyCode: SupportedCurrencyCode,
): { amount: number; unitAmountMinor: number; currency: GlobalCurrencyConfig } {
  const config = getCurrencyConfig(currencyCode);
  if (config.code === 'USD') {
    const rounded = Math.round(amountUsd * 100) / 100;
    return { amount: rounded, unitAmountMinor: Math.round(rounded * 100), currency: config };
  }
  const raw = amountUsd * config.rateFromUsd;
  // Round large-unit currencies (PKR, INR) cleanly to nearest whole unit for readable global pricing
  const amount =
    config.rateFromUsd >= 50 ? Math.round(raw) : Math.round(raw * 100) / 100;
  const unitAmountMinor = config.zeroDecimal ? Math.round(amount) : Math.round(amount * 100);
  return { amount, unitAmountMinor, currency: config };
}

export function formatCurrencyAmount(
  amountUsd: number,
  currencyCode: SupportedCurrencyCode = 'USD',
): string {
  const { amount, currency } = convertUsdToCurrency(amountUsd, currencyCode);
  const formatted =
    Number.isInteger(amount) || currency.rateFromUsd >= 50
      ? Math.round(amount).toLocaleString('en-US')
      : amount.toFixed(2);
  return `${currency.symbol}${formatted}`;
}

export function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? `$${amount.toLocaleString('en-US')}` : `$${amount.toFixed(2)}`;
}

export function formatCardNumberInput(rawValue: string): string {
  const digits = rawValue.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function formatExpiryInput(rawValue: string): string {
  const digits = rawValue.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export function extractStripeAccountId(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/acct_[a-zA-Z0-9]+/);
  return match ? match[0] : trimmed;
}

export function luhnCheck(rawCardNumber: string): boolean {
  const digits = rawCardNumber.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function detectCardBrand(rawCardNumber: string): string {
  const digits = rawCardNumber.replace(/\D/g, '');
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^62/.test(digits)) return 'UnionPay';
  if (/^35(?:2[89]|[3-8])/.test(digits)) return 'JCB';
  if (/^6(?:011|5)/.test(digits)) return 'Discover';
  return 'Card';
}

export function validateCardExpiry(expiry: string): boolean {
  const match = expiry.trim().match(/^(\d{2})\s*\/\s*(\d{2})$/);
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (year < currentYear) return false;
  if (year === currentYear && month < currentMonth) return false;
  return true;
}

export function maskIbanOrAccount(rawValue: string): { masked: string; last4: string } {
  const cleaned = rawValue.replace(/\s+/g, '').toUpperCase();
  const digitsOnly = cleaned.replace(/[^0-9]/g, '');
  const last4 = (digitsOnly.slice(-4) || cleaned.slice(-4) || '0000').padStart(4, '0');
  if (cleaned.length <= 6) {
    return { masked: `•••• ${last4}`, last4 };
  }
  const prefix = cleaned.slice(0, 4);
  return { masked: `${prefix} •••• •••• ${last4}`, last4 };
}

export function canAccessSignal(params: {
  isAuthenticated: boolean;
  subscriptionTier: 'free' | SubscriptionTierId;
  subscriptionStatus: 'inactive' | 'active' | 'canceled';
  unlockedRounds: string[];
  roundKey: string;
}): boolean {
  if (!params.isAuthenticated) return false;
  if (params.subscriptionStatus === 'active' && params.subscriptionTier === 'elite') {
    return true;
  }
  return params.unlockedRounds.includes(params.roundKey);
}

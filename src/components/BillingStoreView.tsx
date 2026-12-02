import { useState } from 'react';
import { Check, Coins, Globe, ShieldCheck, Smartphone } from 'lucide-react';
import {
  ANNUAL_DISCOUNT_PERCENT,
  DEFAULT_JAZZCASH_TILL_ID,
  GLOBAL_CURRENCIES,
  SUBSCRIPTION_PLANS,
  calculateSubscriptionPrice,
  formatCurrencyAmount,
  type BillingCycle,
  type SubscriptionTierId,
  type SupportedCurrencyCode,
} from '../lib/billing';
import type { UserProfile } from '../lib/firestoreStore';

export interface SelectedPurchase {
  type: 'subscription';
  itemId: SubscriptionTierId;
  planName: string;
  billingCycle: BillingCycle;
  currency: SupportedCurrencyCode;
  title: string;
  amountUsd: number;
  tokensToGrant: number;
  subtitle: string;
}

interface BillingStoreViewProps {
  profile: UserProfile | null;
  isAuthenticated: boolean;
  onOpenAuth: () => void;
  onStartCheckout: (item: SelectedPurchase) => void;
}

export function BillingStoreView({
  profile,
  isAuthenticated,
  onOpenAuth,
  onStartCheckout,
}: BillingStoreViewProps) {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [currency, setCurrency] = useState<SupportedCurrencyCode>('PKR');

  function handleSelectSubscription(planId: SubscriptionTierId) {
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId)!;
    const pricing = calculateSubscriptionPrice(planId, billingCycle);
    onStartCheckout({
      type: 'subscription',
      itemId: planId,
      planName: plan.name,
      billingCycle,
      currency,
      title: `${plan.name} (${billingCycle === 'annual' ? `Annual · ${ANNUAL_DISCOUNT_PERCENT}% Off` : 'Monthly'})`,
      amountUsd: pricing.totalBilledUsd,
      tokensToGrant: plan.includedTokens,
      subtitle: plan.unlimitedSignals
        ? 'Unlimited signal unlocks + 1,500 bonus reserve tokens'
        : `${plan.includedTokens} signal tokens included every cycle`,
    });
  }

  return (
    <div className="space-y-8">
      {/* Subscriptions Header + Currency + Billing Cycle Toggle */}
      <section className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Subscription Plans
            </h1>
            <p className="text-sm text-[#aca9c5] mt-1.5 max-w-2xl">
              Subscriptions only — signal tokens are included inside every plan starting at $30/month with {ANNUAL_DISCOUNT_PERCENT}% off annual billing. Pay via JazzCash Till ID (PKR) or Bitget BNB Chain and upload your payment screenshot.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start lg:self-auto">
            {/* Currency Selector */}
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#161428] border border-white/12">
              <Globe className="w-4 h-4 text-[#2be9b5] shrink-0" aria-hidden="true" />
              <label htmlFor="storeCurrency" className="sr-only">
                Checkout currency
              </label>
              <select
                id="storeCurrency"
                aria-label="Checkout currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as SupportedCurrencyCode)}
                className="bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer pr-1"
              >
                {GLOBAL_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code} className="bg-[#151226] text-white">
                    {c.code} ({c.symbol.trim()})
                  </option>
                ))}
              </select>
            </div>

            {/* Interactive Billing Cycle Segmented Control */}
            <div
              className="inline-flex items-center p-1 rounded-xl bg-[#161428] border border-white/12"
              role="group"
              aria-label="Subscription billing cadence"
            >
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-[#2b2245] text-white'
                    : 'text-[#aca9c5] hover:text-white'
                }`}
              >
                Monthly Billing
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  billingCycle === 'annual'
                    ? 'bg-gradient-to-r from-[#e94477] to-[#b32556] text-white'
                    : 'text-[#aca9c5] hover:text-white'
                }`}
              >
                Annual · Save {ANNUAL_DISCOUNT_PERCENT}%
              </button>
            </div>
          </div>
        </div>

        {/* 3 Subscription Tiers */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const price = calculateSubscriptionPrice(plan.id, billingCycle);
            const isCurrent =
              profile?.subscriptionStatus === 'active' &&
              profile?.subscriptionTier === plan.id &&
              profile?.billingCycle === billingCycle;

            return (
              <article
                key={plan.id}
                data-testid={`plan-card-${plan.id}`}
                className={`rounded-2xl border p-6 flex flex-col justify-between transition ${
                  plan.recommended
                    ? 'border-[#ff4b75]/65 bg-gradient-to-b from-[#251326]/95 to-[#131225]/95'
                    : 'border-white/12 bg-[#141326]/90'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-xl font-bold text-white">{plan.name}</h2>
                    {plan.recommended && (
                      <span className="text-xs font-bold text-[#ff8eb0] whitespace-nowrap">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#aca9c5] mt-1">{plan.audience}</p>

                  <div className="mt-5 pb-5 border-b border-white/10">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span
                        data-testid={`plan-price-${plan.id}`}
                        className="font-display text-4xl font-extrabold tabular-nums text-white"
                      >
                        {formatCurrencyAmount(price.effectiveMonthlyUsd, currency)}
                      </span>
                      <span className="text-xs text-[#aca9c5]">/ month</span>
                      {billingCycle === 'annual' && (
                        <span className="text-xs text-[#8a86a6] line-through tabular-nums ml-1">
                          {formatCurrencyAmount(price.monthlyPriceUsd, currency)}
                        </span>
                      )}
                    </div>
                    <p
                      data-testid={`plan-billing-note-${plan.id}`}
                      className="text-xs text-[#6ff2c7] mt-1.5 font-medium tabular-nums"
                    >
                      {billingCycle === 'annual'
                        ? `Billed ${formatCurrencyAmount(price.totalBilledUsd, currency)}/year · Save ${formatCurrencyAmount(price.annualSavingsUsd, currency)} (20% off)`
                        : `Billed ${formatCurrencyAmount(price.totalBilledUsd, currency)} monthly · Switch to annual to save 20%`}
                    </p>
                  </div>

                  <ul className="mt-5 space-y-3">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-sm text-[#e1dcf0]">
                        <Check className="w-4 h-4 text-[#2be9b5] shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6 pt-4">
                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => handleSelectSubscription(plan.id)}
                    className={`w-full py-3 px-4 rounded-xl text-sm font-bold transition whitespace-nowrap cursor-pointer ${
                      isCurrent
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 cursor-default'
                        : plan.recommended
                          ? 'text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110'
                          : 'text-white bg-[#23203d] border border-white/15 hover:bg-[#2d294d]'
                    }`}
                  >
                    {isCurrent
                      ? 'Active Plan'
                      : isAuthenticated
                        ? `Subscribe · ${formatCurrencyAmount(price.totalBilledUsd, currency)}${billingCycle === 'annual' ? '/yr' : '/mo'}`
                        : `Sign In to Subscribe (${formatCurrencyAmount(price.effectiveMonthlyUsd, currency)}/mo)`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Two Clean Payment Channels: JazzCash Till ID (PKR) & Bitget BNB Chain */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              Simple Payment & Screenshot Activation
            </h2>
            <p className="text-xs sm:text-sm text-[#aca9c5] mt-0.5">
              Pay directly via JazzCash Till ID (PKR) or Bitget BNB Smart Chain (BEP-20), then upload your receipt screenshot at checkout.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#2be9b5]">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Direct Owner Verification</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            data-testid="payment-channel-jazzcash"
            className="rounded-2xl border border-[#ff4b75]/35 bg-[#141326]/95 p-5 flex items-start gap-4"
          >
            <Smartphone className="w-6 h-6 text-[#ff8eb0] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="font-display text-base font-bold text-white">
                JazzCash Till ID (PKR)
              </h3>
              <p className="text-xs font-mono text-[#2be9b5]">
                Till ID: {DEFAULT_JAZZCASH_TILL_ID}
              </p>
              <p className="text-xs text-[#aca9c5] leading-relaxed">
                Pay the exact PKR amount on JazzCash Till ID ({DEFAULT_JAZZCASH_TILL_ID}) via JazzCash App or *786*10#, then attach your payment screenshot at checkout.
              </p>
            </div>
          </div>

          <div
            data-testid="payment-channel-bitget"
            className="rounded-2xl border border-[#2be9b5]/35 bg-[#141326]/95 p-5 flex items-start gap-4"
          >
            <Coins className="w-6 h-6 text-[#2be9b5] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="font-display text-base font-bold text-white">
                Bitget — BNB Smart Chain (BEP-20)
              </h3>
              <p className="text-xs font-mono text-[#ffc88b]">
                Worldwide USDT · Low Fee Instant Transfer
              </p>
              <p className="text-xs text-[#aca9c5] leading-relaxed">
                Send USDT on BNB Smart Chain (BEP-20) from any country worldwide via Bitget, Binance, Trust Wallet, or OKX, then upload your payment screenshot.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

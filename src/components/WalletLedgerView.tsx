import { Clock, ReceiptText, ShieldCheck, Smartphone } from 'lucide-react';
import {
  DEFAULT_JAZZCASH_TILL_ID,
  PAYMENT_METHOD_LABELS,
  formatCurrencyAmount,
  formatUsd,
  isSafeScreenshotDataUrl,
} from '../lib/billing';
import type {
  SubscriptionPaymentRequest,
  TokenTransaction,
  UserProfile,
} from '../lib/firestoreStore';

interface WalletLedgerViewProps {
  isAuthenticated: boolean;
  profile: UserProfile | null;
  transactions: TokenTransaction[];
  paymentRequests: SubscriptionPaymentRequest[];
  onOpenAuth: () => void;
  onOpenStore: () => void;
}

export function WalletLedgerView({
  isAuthenticated,
  profile,
  transactions,
  paymentRequests,
  onOpenAuth,
  onOpenStore,
}: WalletLedgerViewProps) {
  return (
    <div className="space-y-6">
      {/* Personal Account Metrics */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-white/12 bg-[#141326]/90 p-5">
          <p className="text-xs font-semibold text-[#aca9c5]">Included Plan Tokens</p>
          <p className="font-display text-3xl font-extrabold tabular-nums text-white mt-1.5">
            {isAuthenticated && profile ? profile.tokensBalance.toLocaleString('en-US') : '—'}
          </p>
          <p className="text-xs text-[#9c97b8] mt-1">
            {isAuthenticated && profile
              ? `${profile.totalTokensPurchased.toLocaleString('en-US')} total subscription tokens received`
              : 'Sign in to view your synced subscription wallet'}
          </p>
        </div>

        <div className="rounded-2xl border border-white/12 bg-[#141326]/90 p-5">
          <p className="text-xs font-semibold text-[#aca9c5]">Active Subscription</p>
          <p className="font-display text-2xl font-extrabold text-white mt-1.5 capitalize">
            {isAuthenticated && profile
              ? profile.subscriptionStatus === 'active'
                ? `${profile.subscriptionTier} (${profile.billingCycle})`
                : 'Free Tier'
              : 'Not Signed In'}
          </p>
          <p className="text-xs text-[#9c97b8] mt-1">
            {isAuthenticated && profile?.subscriptionRenewsAt
              ? `Renews ${new Date(profile.subscriptionRenewsAt).toLocaleDateString()}`
              : 'Subscriptions start at $30/mo · Save 20% annually'}
          </p>
        </div>

        <div className="rounded-2xl border border-white/12 bg-[#141326]/90 p-5">
          <p className="text-xs font-semibold text-[#aca9c5]">Payment Methods</p>
          <p className="font-display text-xl font-extrabold text-[#2be9b5] mt-1.5 flex items-center gap-2">
            <Smartphone className="w-5 h-5" aria-hidden="true" />
            JazzCash & Bitget
          </p>
          <p className="text-xs text-[#9c97b8] mt-1">
            JazzCash Till ID {DEFAULT_JAZZCASH_TILL_ID} (PKR) · Bitget BNB Chain (BEP-20)
          </p>
        </div>
      </section>

      {/* Submitted Subscription Payment Verification Requests */}
      {isAuthenticated && paymentRequests.length > 0 && (
        <section className="rounded-2xl border border-white/12 bg-[#141326]/90 p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#ffc88b]" aria-hidden="true" />
              My Submitted Payment Screenshots
            </h2>
            <p className="text-xs text-[#aca9c5] mt-0.5">
              Live status of your JazzCash / Bitget payment screenshots awaiting owner activation
            </p>
          </div>

          <div className="divide-y divide-white/8">
            {paymentRequests.map((req) => (
              <div
                key={req.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-start gap-3">
                  {req.screenshotDataUrl && isSafeScreenshotDataUrl(req.screenshotDataUrl) && (
                    <img
                      src={req.screenshotDataUrl}
                      alt={`Payment receipt ${req.transactionRef}`}
                      className="w-12 h-12 rounded-lg object-cover border border-white/15 shrink-0"
                    />
                  )}
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-white">
                      {req.planName} ({req.billingCycle === 'annual' ? 'Annual · 20% Off' : 'Monthly'}) ·{' '}
                      <span className="font-mono text-[#2be9b5]">
                        {req.currency === 'PKR'
                          ? formatCurrencyAmount(req.amountUsd, 'PKR')
                          : formatUsd(req.amountUsd)}
                      </span>
                    </p>
                    <p className="text-[#aca9c5]">
                      {PAYMENT_METHOD_LABELS[req.paymentMethod] || req.paymentMethod} · Ref:{' '}
                      <span className="font-mono text-white">{req.transactionRef}</span>
                    </p>
                    {req.reviewNote && (
                      <p className="text-[#c5c1dc]">Owner note: {req.reviewNote}</p>
                    )}
                  </div>
                </div>
                <span
                  className={`font-mono font-bold uppercase tracking-wider shrink-0 ${
                    req.status === 'approved'
                      ? 'text-emerald-300'
                      : req.status === 'rejected'
                        ? 'text-rose-300'
                        : 'text-amber-300'
                  }`}
                >
                  {req.status === 'pending' ? 'Pending Verification' : req.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Personal Transaction & Receipt Ledger */}
      <section className="rounded-2xl border border-white/12 bg-[#141326]/90 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-white flex items-center gap-2">
              <ReceiptText className="w-5 h-5 text-[#b388ff]" aria-hidden="true" />
              My Subscription & Signal Ledger
            </h1>
            <p className="text-xs text-[#aca9c5] mt-0.5">
              Personal record of active subscriptions, included plan tokens, and round signal unlocks
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenStore}
            className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#23203d] border border-white/15 hover:border-[#ff5a89] transition whitespace-nowrap self-start sm:self-auto cursor-pointer"
          >
            View Subscription Plans
          </button>
        </div>

        {!isAuthenticated ? (
          <div className="rounded-xl border border-white/10 bg-[#0f1020] p-8 text-center space-y-3">
            <ShieldCheck className="w-8 h-8 text-[#2be9b5] mx-auto" aria-hidden="true" />
            <p className="text-sm text-[#c6c1db]">
              Sign in with Google to view your subscription status, included tokens, and payment screenshot history.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition cursor-pointer"
            >
              Sign In with Google
            </button>
          </div>
        ) : transactions.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#0f1020] p-8 text-center space-y-3">
            <p className="text-sm text-[#c6c1db]">No subscription or signal activity recorded on your account yet.</p>
            <button
              type="button"
              onClick={onOpenStore}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#23203d] border border-white/15 hover:border-[#ff5a89] transition cursor-pointer"
            >
              Explore Subscription Plans
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-xs text-[#9c97b8]">
                  <th className="py-2.5 pr-4 font-semibold">Activity</th>
                  <th className="py-2.5 px-3 font-semibold">Method</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Tokens</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Amount</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8 text-sm">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-white">{tx.title}</p>
                      <p className="text-xs text-[#9c97b8] font-mono">
                        {tx.createdAt?.toDate ? tx.createdAt.toDate().toLocaleString() : 'Just now'}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-xs text-[#c8c3dc] whitespace-nowrap">
                      {tx.paymentMethod}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        tx.tokensDelta >= 0 ? 'text-emerald-300' : 'text-[#ffc88b]'
                      }`}
                    >
                      {tx.tokensDelta >= 0 ? `+${tx.tokensDelta}` : tx.tokensDelta}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-white whitespace-nowrap">
                      {tx.amountUsd > 0 ? formatUsd(tx.amountUsd) : '—'}
                    </td>
                    <td className="py-3 pl-3 text-right text-xs font-semibold capitalize whitespace-nowrap text-emerald-300">
                      {tx.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

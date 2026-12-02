import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { CheckCircle2, Coins, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { auth, signOutAccount } from './lib/firebase';
import {
  getSubscriptionPlanById,
  type GlobalPaymentMethodId,
  type SubscriptionTierId,
  type SupportedCurrencyCode,
} from './lib/billing';
import { type EngineId } from './lib/flightEngines';
import {
  ensureUserProfile,
  isOwnerAdminEmail,
  recordSubscriptionActivation,
  submitSubscriptionPaymentRequest,
  subscribePublicPaymentConfig,
  subscribeUserPaymentRequests,
  subscribeUserProfile,
  subscribeUserTransactions,
  unlockSignalRound,
  updateUserGamingId,
  type PublicPaymentConfig,
  type SubscriptionPaymentRequest,
  type TokenTransaction,
  type UserProfile,
} from './lib/firestoreStore';
import { FlightStudioView } from './components/FlightStudioView';
import { BillingStoreView, type SelectedPurchase } from './components/BillingStoreView';
import { WalletLedgerView } from './components/WalletLedgerView';
import { AdminPanelPage } from './components/AdminPanelPage';
import { AuthModal } from './components/AuthModal';
import { CheckoutModal } from './components/CheckoutModal';

type AppView = 'studio' | 'plans' | 'wallet';

export default function App() {
  const [routePath, setRoutePath] = useState<string>(() => window.location.pathname);
  const [activeView, setActiveView] = useState<AppView>('studio');
  const [selectedEngine, setSelectedEngine] = useState<EngineId>('aviator');
  const [crashOffset, setCrashOffset] = useState(0);
  const [oneWinOffset, setOneWinOffset] = useState(0);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [transactions, setTransactions] = useState<TokenTransaction[]>([]);
  const [paymentConfig, setPaymentConfig] = useState<PublicPaymentConfig | null>(null);
  const [paymentRequests, setPaymentRequests] = useState<SubscriptionPaymentRequest[]>([]);

  const [stripeMode, setStripeMode] = useState<'live' | 'test' | 'sandbox_preview'>('sandbox_preview');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [checkoutItem, setCheckoutItem] = useState<SelectedPurchase | null>(null);
  const [bannerMessage, setBannerMessage] = useState('');

  const isAdmin = Boolean(user?.emailVerified && isOwnerAdminEmail(user.email));
  const isAdminRoute = routePath === '/admin' || routePath.startsWith('/admin/');

  const navigatePath = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoutePath(nextPath);
  }, []);

  useEffect(() => {
    const onPopState = () => setRoutePath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Sync data-game attribute for dynamic accent CSS variables
  useEffect(() => {
    document.body.dataset.game = selectedEngine;
  }, [selectedEngine]);

  // Optional UTC clock calibration matching the attached studio HTML
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const start = Date.now();
        const resp = await fetch(`/?clock=${start}`, { method: 'HEAD', cache: 'no-store' });
        const end = Date.now();
        const serverDate = Date.parse(resp.headers.get('Date') || '');
        if (active && resp.ok && Number.isFinite(serverDate) && end - start < 4500) {
          const delta = serverDate - (start + end) / 2;
          if (Math.abs(delta) < 86400000) {
            setCrashOffset(delta + 500);
            setOneWinOffset(delta);
          }
        }
      } catch {
        // Fallback to local device UTC
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load Stripe gateway status from Express server
  useEffect(() => {
    let active = true;
    fetch('/api/payments/gateway-status')
      .then((r) => {
        const ct = r.headers.get('content-type') || '';
        return r.ok && ct.includes('application/json') ? r.json() : null;
      })
      .then((data: { mode?: 'live' | 'test' | 'sandbox_preview' } | null) => {
        if (active && data?.mode) {
          setStripeMode(data.mode);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Firebase Authentication listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await ensureUserProfile(nextUser);
        } catch (err) {
          console.error('Failed ensuring user profile:', err);
        }
      } else {
        setProfile(null);
        setTransactions([]);
        setPaymentConfig(null);
        setPaymentRequests([]);
      }
    });
    return () => unsub();
  }, []);

  // Firestore real-time listeners for signed-in user's personal profile, ledger, and global payment instructions
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubProfile = subscribeUserProfile(user.uid, setProfile);
    const unsubTx = subscribeUserTransactions(user.uid, setTransactions);
    const unsubPayConfig = subscribePublicPaymentConfig(setPaymentConfig);
    const unsubPayReqs = subscribeUserPaymentRequests(user.uid, setPaymentRequests);
    return () => {
      unsubProfile();
      unsubTx();
      unsubPayConfig();
      unsubPayReqs();
    };
  }, [authReady, user]);

  // Verify returning Stripe Checkout sessions (`?payment=success&session_id=...`)
  useEffect(() => {
    if (!authReady || !user || !profile) return;
    const params = new URLSearchParams(window.location.search);
    const paymentStatus = params.get('payment');
    const sessionId = params.get('session_id');
    if (paymentStatus === 'canceled') {
      setBannerMessage('Stripe checkout was canceled. No charge was made.');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }
    if (paymentStatus !== 'success' || !sessionId) return;

    let active = true;
    (async () => {
      try {
        const token = await user.getIdToken();
        const resp = await fetch(`/api/payments/verify-session?session_id=${encodeURIComponent(sessionId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await resp.json()) as {
          verified?: boolean;
          type?: 'tokens' | 'subscription';
          itemId?: string;
          billingCycle?: 'monthly' | 'annual';
          tokensToGrant?: number;
          amountUsd?: number;
          stripeSessionId?: string;
          stripeCustomerId?: string;
          error?: string;
        };
        if (!active) return;
        window.history.replaceState({}, '', window.location.pathname);
        if (!resp.ok || !data.verified) {
          setBannerMessage(data.error || 'Could not verify Stripe payment session.');
          return;
        }

        const plan = getSubscriptionPlanById(data.itemId || 'starter');
        await recordSubscriptionActivation({
          profile,
          tier: (plan?.id || 'starter') as SubscriptionTierId,
          planName: plan?.name || 'Starter Pass',
          billingCycle: data.billingCycle === 'annual' ? 'annual' : 'monthly',
          includedTokens: data.tokensToGrant || plan?.includedTokens || 150,
          amountUsd: data.amountUsd || 30,
          paymentMethod: 'Stripe Card Checkout',
          stripeSessionId: data.stripeSessionId,
          stripeCustomerId: data.stripeCustomerId,
        });
        setBannerMessage(`Subscription activated! ${data.tokensToGrant || 0} plan tokens added to your wallet.`);
      } catch (err) {
        if (active) {
          setBannerMessage(err instanceof Error ? err.message : 'Unable to finalize Stripe checkout.');
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [authReady, profile, user]);

  const getIdToken = useCallback(async () => {
    if (!user) return null;
    return user.getIdToken();
  }, [user]);

  // Completely separate Owner Admin Panel route (/admin)
  if (isAdminRoute) {
    return (
      <AdminPanelPage
        authReady={authReady}
        isAuthenticated={Boolean(user)}
        isAdmin={isAdmin}
        userEmail={user?.email || ''}
        stripeMode={stripeMode}
        getIdToken={getIdToken}
        onExitAdmin={() => navigatePath('/')}
      />
    );
  }

  async function handleUnlockRound(roundKey: string, engineLabel: string, roundLabel: string) {
    if (!profile) return;
    await unlockSignalRound(profile, roundKey, engineLabel, roundLabel);
  }

  async function handleSaveGamingId(gamingId: string) {
    if (!user) return;
    await updateUserGamingId(user.uid, gamingId);
  }

  async function handleSubmitManualPayment({
    item,
    currency,
    paymentMethod,
    transactionRef,
    senderAccount,
    screenshotDataUrl,
  }: {
    item: SelectedPurchase;
    currency: SupportedCurrencyCode;
    paymentMethod: GlobalPaymentMethodId;
    transactionRef: string;
    senderAccount: string;
    screenshotDataUrl: string;
  }) {
    if (!profile) return;
    await submitSubscriptionPaymentRequest({
      profile,
      planId: item.itemId,
      planName: item.planName,
      billingCycle: item.billingCycle,
      includedTokens: item.tokensToGrant,
      amountUsd: item.amountUsd,
      currency,
      paymentMethod,
      transactionRef,
      senderAccount,
      screenshotDataUrl,
    });
    setBannerMessage(
      `Payment screenshot submitted for ${item.planName}! Your subscription will activate once the owner verifies reference ${transactionRef}.`,
    );
    setActiveView('wallet');
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <div className="studio-backdrop" aria-hidden="true" />
      <div className="studio-horizon" aria-hidden="true" />

      <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-4 flex-1 flex flex-col">
        <div className="flex-1 flex flex-col rounded-3xl border border-[#9d739e]/45 bg-gradient-to-br from-[#100d1b]/96 via-[#090b19]/98 to-[#130d23]/96 shadow-[0_30px_90px_rgba(0,0,0,0.65)] overflow-hidden">
          {/* Customer Top Bar: Brand | Customer Views | Account Action */}
          <header className="flex items-center justify-between gap-4 sm:gap-8 px-5 sm:px-8 py-4 border-b border-white/10 bg-gradient-to-r from-[#3b0a2d]/45 via-[#0c1323]/75 to-[#250c26]/45">
            <button
              type="button"
              onClick={() => setActiveView('studio')}
              className="brand-wordmark text-xl sm:text-2xl lg:text-3xl text-white whitespace-nowrap shrink-0 cursor-pointer text-left"
            >
              DARK AVIA <span className="brand-rich">RICH</span>
            </button>

            <nav
              className="hidden md:flex items-center gap-7 text-sm font-semibold"
              aria-label="Primary studio navigation"
            >
              <button
                type="button"
                onClick={() => setActiveView('studio')}
                className={`py-1.5 border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'studio'
                    ? 'text-white border-[var(--accent)]'
                    : 'text-[#b5b0cc] border-transparent hover:text-white'
                }`}
              >
                Flight Studio
              </button>
              <button
                type="button"
                onClick={() => setActiveView('plans')}
                className={`py-1.5 border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'plans'
                    ? 'text-white border-[var(--accent)]'
                    : 'text-[#b5b0cc] border-transparent hover:text-white'
                }`}
              >
                Plans
              </button>
              <button
                type="button"
                onClick={() => setActiveView('wallet')}
                className={`py-1.5 border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'wallet'
                    ? 'text-white border-[var(--accent)]'
                    : 'text-[#b5b0cc] border-transparent hover:text-white'
                }`}
              >
                My Wallet
              </button>
              {/* Visible strictly to the verified studio owner when signed in */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => navigatePath('/admin')}
                  className="py-1.5 border-b-2 border-transparent text-[#2be9b5] hover:text-white transition whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  Admin Panel
                </button>
              )}
            </nav>

            <div className="flex items-center gap-3 shrink-0">
              {user && profile ? (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveView('plans')}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#ffc88b] hover:text-white transition tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
                    aria-label="Open subscription plans"
                  >
                    <Coins className="w-4 h-4" aria-hidden="true" />
                    <span>{profile.tokensBalance.toLocaleString('en-US')} Tokens</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOutAccount()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-[#e5e1f1] bg-[#1c1a31] border border-white/15 hover:border-white/35 transition whitespace-nowrap shrink-0 cursor-pointer"
                    aria-label={`Sign out ${profile.displayName}`}
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  Sign In
                </button>
              )}
            </div>
          </header>

          {/* Mobile Navigation Bar */}
          <nav
            className="flex md:hidden items-center justify-around border-b border-white/10 bg-[#121024]/90 px-3 py-2 text-xs font-bold"
            aria-label="Mobile studio navigation"
          >
            <button
              type="button"
              onClick={() => setActiveView('studio')}
              className={`px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer ${
                activeView === 'studio' ? 'text-white bg-white/10' : 'text-[#aca9c5]'
              }`}
            >
              Flight Studio
            </button>
            <button
              type="button"
              onClick={() => setActiveView('plans')}
              className={`px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer ${
                activeView === 'plans' ? 'text-white bg-white/10' : 'text-[#aca9c5]'
              }`}
            >
              Plans
            </button>
            <button
              type="button"
              onClick={() => setActiveView('wallet')}
              className={`px-3 py-1.5 rounded-lg whitespace-nowrap cursor-pointer ${
                activeView === 'wallet' ? 'text-white bg-white/10' : 'text-[#aca9c5]'
              }`}
            >
              My Wallet
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => navigatePath('/admin')}
                className="px-2.5 py-1.5 rounded-lg whitespace-nowrap cursor-pointer text-[#2be9b5]"
              >
                Admin
              </button>
            )}
          </nav>

          {/* Confirmation / Return Banner */}
          {bannerMessage && (
            <div className="mx-5 sm:mx-8 mt-4 rounded-xl border border-emerald-400/30 bg-emerald-950/35 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{bannerMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setBannerMessage('')}
                className="text-xs font-bold text-emerald-200 hover:text-white whitespace-nowrap cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Main Workspace */}
          <main className="flex-1 p-4 sm:p-6">
            {activeView === 'studio' && (
              <FlightStudioView
                selectedEngine={selectedEngine}
                onSelectEngine={setSelectedEngine}
                crashOffset={crashOffset}
                oneWinOffset={oneWinOffset}
                isAuthenticated={Boolean(user)}
                profile={profile}
                onOpenAuth={() => setAuthModalOpen(true)}
                onOpenBilling={() => setActiveView('plans')}
                onUnlockRound={handleUnlockRound}
                onSaveGamingId={handleSaveGamingId}
              />
            )}

            {activeView === 'plans' && (
              <BillingStoreView
                profile={profile}
                isAuthenticated={Boolean(user)}
                onOpenAuth={() => setAuthModalOpen(true)}
                onStartCheckout={(item) => setCheckoutItem(item)}
              />
            )}

            {activeView === 'wallet' && (
              <WalletLedgerView
                isAuthenticated={Boolean(user)}
                profile={profile}
                transactions={transactions}
                paymentRequests={paymentRequests}
                onOpenAuth={() => setAuthModalOpen(true)}
                onOpenStore={() => setActiveView('plans')}
              />
            )}
          </main>

          {/* Clean Footer */}
          <footer className="px-5 sm:px-8 py-3.5 border-t border-white/8 text-[11px] text-[#9b97b4] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              <strong className="text-[#e1dcf0]">DARK AVIA RICH</strong> · Private local-flight simulation studio
            </span>
            <span>
              Local deterministic game models only · Scotland is a visual node, not a VPN · JazzCash Till ID & Bitget BNB Chain
            </span>
          </footer>
        </div>
      </div>

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      <CheckoutModal
        item={checkoutItem}
        paymentConfig={paymentConfig}
        onClose={() => setCheckoutItem(null)}
        onSubmitManualPayment={handleSubmitManualPayment}
      />
    </div>
  );
}

import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  CreditCard,
  Eye,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_BITGET_NETWORK_LABEL,
  DEFAULT_JAZZCASH_TILL_ID,
  PAYMENT_METHOD_LABELS,
  extractStripeAccountId,
  formatCurrencyAmount,
  formatUsd,
  isSafeScreenshotDataUrl,
  isValidBnbChainAddress,
  maskIbanOrAccount,
  type SubscriptionTierId,
} from '../lib/billing';
import { signInWithGoogle, signOutAccount } from '../lib/firebase';
import {
  adminAdjustUserAccount,
  adminApproveSubscriptionPayment,
  adminRejectSubscriptionPayment,
  saveAdminPayoutConfig,
  savePublicPaymentConfig,
  subscribeAdminPayoutConfig,
  subscribeAllPaymentRequestsForAdmin,
  subscribeAllUsersForAdmin,
  subscribePublicPaymentConfig,
  verifyOwnerAdminViaFirestore,
  type AdminPayoutConfig,
  type PublicPaymentConfig,
  type SubscriptionPaymentRequest,
  type UserProfile,
} from '../lib/firestoreStore';

type AdminSection = 'overview' | 'approvals' | 'methods' | 'bank' | 'users' | 'gateway';

interface StripePayoutSummary {
  stripeConfigured: boolean;
  mode: string;
  availableUsd: number;
  pendingUsd: number;
  payouts: Array<{
    id: string;
    amountUsd: number;
    currency: string;
    status: string;
    arrivalDate: string;
    method: string;
  }>;
  bankSettlementNote: string;
}

interface AdminPanelPageProps {
  authReady: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  userEmail: string;
  stripeMode: 'live' | 'test' | 'sandbox_preview';
  getIdToken: () => Promise<string | null>;
  onExitAdmin: () => void;
}

export function AdminPanelPage({
  authReady,
  isAuthenticated,
  isAdmin,
  userEmail,
  stripeMode,
  getIdToken,
  onExitAdmin,
}: AdminPanelPageProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [serverVerified, setServerVerified] = useState<'pending' | 'verified' | 'denied'>('pending');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [payoutConfig, setPayoutConfig] = useState<AdminPayoutConfig | null>(null);
  const [publicPaymentConfig, setPublicPaymentConfig] = useState<PublicPaymentConfig | null>(null);
  const [paymentRequests, setPaymentRequests] = useState<SubscriptionPaymentRequest[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [stripeSummary, setStripeSummary] = useState<StripePayoutSummary | null>(null);

  // Bank form state
  const [accountHolderName, setAccountHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [country, setCountry] = useState('Pakistan');
  const [currency, setCurrency] = useState('USD');
  const [rawIbanOrAccount, setRawIbanOrAccount] = useState('');
  const [swiftBic, setSwiftBic] = useState('');
  const [payoutSchedule, setPayoutSchedule] = useState<'daily' | 'weekly' | 'monthly' | 'manual'>('daily');
  const [stripeAccountId, setStripeAccountId] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [saveError, setSaveError] = useState('');

  // Customer-facing payment methods form state (JazzCash Till ID + Bitget BNB Chain)
  const [jazzCashTillId, setJazzCashTillId] = useState(DEFAULT_JAZZCASH_TILL_ID);
  const [jazzCashTitle, setJazzCashTitle] = useState('');
  const [bitgetBnbAddress, setBitgetBnbAddress] = useState('');
  const [bitgetNetworkLabel, setBitgetNetworkLabel] = useState(DEFAULT_BITGET_NETWORK_LABEL);
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [methodsBusy, setMethodsBusy] = useState(false);
  const [methodsSuccess, setMethodsSuccess] = useState('');
  const [methodsError, setMethodsError] = useState('');

  // Approval actions & screenshot lightbox state
  const [reviewingPaymentId, setReviewingPaymentId] = useState<string | null>(null);
  const [approvalNotice, setApprovalNotice] = useState('');
  const [previewScreenshot, setPreviewScreenshot] = useState<{
    url: string;
    title: string;
    subtitle: string;
  } | null>(null);

  // User search & adjustment state
  const [userSearch, setUserSearch] = useState('');
  const [adjustingUid, setAdjustingUid] = useState<string | null>(null);
  const [userActionNotice, setUserActionNotice] = useState('');

  // Server-side owner verification before loading admin console data
  useEffect(() => {
    if (!authReady) return;
    if (!isAuthenticated || !isAdmin) {
      setServerVerified('denied');
      return;
    }
    let active = true;
    setServerVerified('pending');
    (async () => {
      try {
        const token = await getIdToken();
        if (!token) {
          if (active) setServerVerified('denied');
          return;
        }
        const resp = await fetch('/api/admin/verify', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!active) return;
        const ct = resp.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const data = (await resp.json().catch(() => null)) as { isAdmin?: boolean } | null;
          setServerVerified(resp.ok && data?.isAdmin === true ? 'verified' : 'denied');
          return;
        }
        // Static hosting (e.g., Cloudflare Pages): enforce server-side verification via Firestore Security Rules
        const firestoreVerified = await verifyOwnerAdminViaFirestore();
        if (active) setServerVerified(firestoreVerified ? 'verified' : 'denied');
      } catch {
        const firestoreVerified = await verifyOwnerAdminViaFirestore();
        if (active) setServerVerified(firestoreVerified ? 'verified' : 'denied');
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, getIdToken, isAdmin, isAuthenticated]);

  // Attach Firestore admin listeners & fetch Stripe payout summary ONLY when verified owner
  useEffect(() => {
    if (serverVerified !== 'verified') return;

    const unsubPayout = subscribeAdminPayoutConfig(setPayoutConfig);
    const unsubPublicPay = subscribePublicPaymentConfig(setPublicPaymentConfig);
    const unsubPayReqs = subscribeAllPaymentRequestsForAdmin(setPaymentRequests);
    const unsubUsers = subscribeAllUsersForAdmin(setAllUsers);

    let active = true;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const resp = await fetch('/api/payouts/summary', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || !ct.includes('application/json')) return;
        const data = (await resp.json()) as StripePayoutSummary;
        if (active) setStripeSummary(data);
      } catch {
        // Ignore when running on static hosting without Express server
      }
    })();

    return () => {
      active = false;
      unsubPayout();
      unsubPublicPay();
      unsubPayReqs();
      unsubUsers();
    };
  }, [getIdToken, serverVerified]);

  useEffect(() => {
    if (!payoutConfig) return;
    setAccountHolderName(payoutConfig.accountHolderName);
    setBankName(payoutConfig.bankName);
    setCountry(payoutConfig.country);
    setCurrency(payoutConfig.currency);
    setSwiftBic(payoutConfig.swiftBic);
    setPayoutSchedule(payoutConfig.payoutSchedule);
    setStripeAccountId(payoutConfig.stripeAccountId);
  }, [payoutConfig]);

  useEffect(() => {
    if (!publicPaymentConfig) return;
    setJazzCashTillId(publicPaymentConfig.jazzCashTillId || DEFAULT_JAZZCASH_TILL_ID);
    setJazzCashTitle(publicPaymentConfig.jazzCashTitle || '');
    setBitgetBnbAddress(publicPaymentConfig.bitgetBnbAddress || '');
    setBitgetNetworkLabel(publicPaymentConfig.bitgetNetworkLabel || DEFAULT_BITGET_NETWORK_LABEL);
    setSupportWhatsapp(publicPaymentConfig.supportWhatsapp || '');
  }, [publicPaymentConfig]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return allUsers;
    return allUsers.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.gamingId.toLowerCase().includes(q),
    );
  }, [allUsers, userSearch]);

  const pendingRequestsCount = useMemo(
    () => paymentRequests.filter((r) => r.status === 'pending').length,
    [paymentRequests],
  );

  const metrics = useMemo(() => {
    const activeSubs = allUsers.filter((u) => u.subscriptionStatus === 'active').length;
    const totalPurchasedTokens = allUsers.reduce((acc, u) => acc + (u.totalTokensPurchased || 0), 0);
    const totalActiveTokens = allUsers.reduce((acc, u) => acc + (u.tokensBalance || 0), 0);
    return {
      totalUsers: allUsers.length,
      activeSubs,
      totalPurchasedTokens,
      totalActiveTokens,
    };
  }, [allUsers]);

  async function handleOwnerSignIn() {
    setLoginError('');
    setLoginBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to complete sign-in.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleSaveBankAccount(e: FormEvent) {
    e.preventDefault();
    setSaveError('');
    setSaveSuccess('');

    if (!accountHolderName.trim() || !bankName.trim()) {
      setSaveError('Enter both account holder name and bank name.');
      return;
    }

    const maskSource = rawIbanOrAccount.trim() || payoutConfig?.ibanMasked || '';
    if (!maskSource) {
      setSaveError('Enter your IBAN or Bank Account number so we can store a masked payout reference.');
      return;
    }

    const { masked, last4 } = rawIbanOrAccount.trim()
      ? maskIbanOrAccount(rawIbanOrAccount)
      : {
          masked: payoutConfig?.ibanMasked || '•••• 0000',
          last4: payoutConfig?.accountLast4 || '0000',
        };

    setSaveBusy(true);
    try {
      const cleanStripeAcct = extractStripeAccountId(stripeAccountId);
      await saveAdminPayoutConfig({
        accountHolderName: accountHolderName.trim(),
        bankName: bankName.trim(),
        country: country.trim() || 'Pakistan',
        currency: currency.trim().toUpperCase() || 'USD',
        accountLast4: last4,
        ibanMasked: masked,
        swiftBic: swiftBic.trim().toUpperCase(),
        payoutSchedule,
        stripeAccountId: cleanStripeAcct,
        updatedBy: userEmail,
      });
      setStripeAccountId(cleanStripeAcct);
      setRawIbanOrAccount('');
      setSaveSuccess(`Bank payout destination saved (${masked}).`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save bank payout details.');
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleSaveGlobalPaymentMethods(e: FormEvent) {
    e.preventDefault();
    setMethodsError('');
    setMethodsSuccess('');

    const cleanTill = jazzCashTillId.trim() || DEFAULT_JAZZCASH_TILL_ID;
    const cleanBnb = bitgetBnbAddress.trim();
    if (cleanBnb && !isValidBnbChainAddress(cleanBnb)) {
      setMethodsError(
        'Bitget BNB Smart Chain (BEP-20) address must start with 0x followed by 40 hex characters (do not paste API keys starting with sk-).',
      );
      return;
    }

    setMethodsBusy(true);
    try {
      await savePublicPaymentConfig({
        jazzCashTillId: cleanTill,
        jazzCashTitle: jazzCashTitle.trim(),
        bitgetBnbAddress: cleanBnb,
        bitgetNetworkLabel: bitgetNetworkLabel.trim() || DEFAULT_BITGET_NETWORK_LABEL,
        supportWhatsapp: supportWhatsapp.trim(),
        updatedBy: userEmail,
      });
      setMethodsSuccess('Payment receive accounts saved! Customers now see these details at checkout.');
    } catch (err) {
      setMethodsError(err instanceof Error ? err.message : 'Unable to save payment methods.');
    } finally {
      setMethodsBusy(false);
    }
  }

  async function handleApprovePayment(req: SubscriptionPaymentRequest) {
    setApprovalNotice('');
    setReviewingPaymentId(req.id);
    try {
      await adminApproveSubscriptionPayment({
        request: req,
        reviewNote: `Verified via ${PAYMENT_METHOD_LABELS[req.paymentMethod]}`,
      });
      setApprovalNotice(
        `Approved ${req.planName} (${req.billingCycle}) for ${req.userEmail} and credited ${req.includedTokens.toLocaleString('en-US')} tokens.`,
      );
    } catch (err) {
      setApprovalNotice(err instanceof Error ? err.message : 'Unable to approve payment request.');
    } finally {
      setReviewingPaymentId(null);
    }
  }

  async function handleRejectPayment(req: SubscriptionPaymentRequest) {
    setApprovalNotice('');
    setReviewingPaymentId(req.id);
    try {
      await adminRejectSubscriptionPayment({
        request: req,
        reviewNote: 'Transaction reference not matched. Please re-submit with valid TID/TxHash.',
      });
      setApprovalNotice(`Marked request ${req.transactionRef} from ${req.userEmail} as rejected.`);
    } catch (err) {
      setApprovalNotice(err instanceof Error ? err.message : 'Unable to reject payment request.');
    } finally {
      setReviewingPaymentId(null);
    }
  }

  async function handleQuickCredit(targetUser: UserProfile, delta: number) {
    setUserActionNotice('');
    setAdjustingUid(targetUser.uid);
    try {
      await adminAdjustUserAccount({
        targetUser,
        tokensDelta: delta,
      });
      setUserActionNotice(
        `Credited ${delta > 0 ? `+${delta}` : delta} tokens to ${targetUser.email}.`,
      );
    } catch (err) {
      setUserActionNotice(err instanceof Error ? err.message : 'Unable to update user tokens.');
    } finally {
      setAdjustingUid(null);
    }
  }

  async function handleTierChange(targetUser: UserProfile, nextTier: 'free' | SubscriptionTierId) {
    setUserActionNotice('');
    setAdjustingUid(targetUser.uid);
    try {
      await adminAdjustUserAccount({
        targetUser,
        tokensDelta: 0,
        nextTier,
      });
      setUserActionNotice(`Updated ${targetUser.email} to ${nextTier.toUpperCase()} plan.`);
    } catch (err) {
      setUserActionNotice(err instanceof Error ? err.message : 'Unable to update subscription tier.');
    } finally {
      setAdjustingUid(null);
    }
  }

  // --- GATE 1: Loading auth state ---
  if (!authReady || (isAuthenticated && isAdmin && serverVerified === 'pending')) {
    return (
      <div className="min-h-dvh bg-[#070912] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#101322] p-8 text-center space-y-3">
          <Lock className="w-7 h-7 text-[#2be9b5] mx-auto" aria-hidden="true" />
          <h1 className="font-display text-xl font-bold">Verifying Owner Access</h1>
          <p className="text-xs text-[#9c99b8]">Checking encrypted session credentials...</p>
        </div>
      </div>
    );
  }

  // --- GATE 2: Not signed in ---
  if (!isAuthenticated) {
    return (
      <div className="min-h-dvh bg-[#070912] text-white flex items-center justify-center p-6">
        <div
          data-testid="admin-login-gate"
          className="max-w-md w-full rounded-2xl border border-white/12 bg-[#101322] p-8 space-y-6 shadow-2xl"
        >
          <div className="space-y-2">
            <p className="text-xs font-mono uppercase tracking-[0.2em] text-[#2be9b5]">
              Private Route · /admin
            </p>
            <h1 className="font-display text-2xl font-extrabold text-white">
              Owner Admin Console
            </h1>
            <p className="text-sm text-[#a6a3c2] leading-relaxed">
              This standalone dashboard is strictly restricted to the verified Dark Avia Rich owner for bank payouts, Stripe revenue tracking, and user token management.
            </p>
          </div>

          {loginError && (
            <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
              {loginError}
            </p>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={loginBusy}
              onClick={handleOwnerSignIn}
              className="w-full h-11 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {loginBusy ? 'Opening Google Sign-In...' : 'Sign In as Owner'}
            </button>
            <button
              type="button"
              onClick={onExitAdmin}
              className="w-full h-10 rounded-xl text-xs font-semibold text-[#c5c1dc] bg-[#171b2e] border border-white/10 hover:text-white transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Return to Flight Studio
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- GATE 3: Signed in as non-owner user (Strict Access Denied) ---
  if (!isAdmin || serverVerified !== 'verified') {
    return (
      <div className="min-h-dvh bg-[#070912] text-white flex items-center justify-center p-6">
        <div
          data-testid="admin-access-denied"
          className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-[#141020] p-8 space-y-5 shadow-2xl"
        >
          <div className="flex items-center gap-3 text-rose-400">
            <ShieldAlert className="w-7 h-7 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-xs font-mono uppercase tracking-wider">403 · Restricted</p>
              <h1 className="font-display text-xl font-extrabold text-white">Owner Access Only</h1>
            </div>
          </div>
          <p className="text-sm text-[#bfb8d4] leading-relaxed">
            Your signed-in account (<span className="font-mono text-white">{userEmail}</span>) does not have owner permissions for this private admin console.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={onExitAdmin}
              className="flex-1 h-10 rounded-xl text-xs font-bold text-white bg-[#23203d] border border-white/15 hover:border-white/35 transition cursor-pointer"
            >
              Return to Flight Studio
            </button>
            <button
              type="button"
              onClick={() => void signOutAccount()}
              className="h-10 px-4 rounded-xl text-xs font-semibold text-rose-200 bg-rose-950/50 border border-rose-500/30 hover:bg-rose-900/50 transition cursor-pointer"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- VERIFIED OWNER ADMIN CONSOLE ---
  return (
    <div className="min-h-dvh bg-[#070912] text-[#f5f3ff] flex flex-col lg:flex-row">
      {/* Dedicated Left Admin Sidebar */}
      <aside className="lg:w-64 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#0d101d] p-5 flex flex-col justify-between gap-6 shrink-0">
        <div className="space-y-6">
          <div>
            <p className="font-display text-lg font-black italic tracking-tight text-white">
              DARK AVIA <span className="brand-rich">ADMIN</span>
            </p>
            <p className="text-[11px] font-mono text-[#2be9b5] mt-1 truncate">{userEmail}</p>
          </div>

          <nav className="grid grid-cols-2 lg:grid-cols-1 gap-1.5" aria-label="Owner console sections">
            {[
              { id: 'overview' as const, label: 'Overview & Revenue', icon: LayoutDashboard },
              {
                id: 'approvals' as const,
                label: 'Subscription Approvals',
                icon: ClipboardCheck,
                badge: pendingRequestsCount,
              },
              { id: 'methods' as const, label: 'Payment Methods', icon: Globe },
              { id: 'bank' as const, label: 'Bank Account Payouts', icon: Building2 },
              { id: 'users' as const, label: 'Users & Plans', icon: Users },
              { id: 'gateway' as const, label: 'Stripe Gateway', icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition text-left whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#211834] text-white border border-[#ff4b75]/45'
                      : 'text-[#a5a1bf] hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-md bg-[#ff4b75] text-white text-[10px] font-mono font-bold tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-white/10">
          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#d3cee6] bg-[#161a2c] border border-white/10 hover:text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Flight Studio
          </button>
          <button
            type="button"
            onClick={() => void signOutAccount()}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#aca9c5] hover:text-rose-300 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Owner Console Viewport */}
      <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs text-[#9c99b8]">
              Admin Console /{' '}
              <span className="text-white font-semibold">
                {section === 'overview'
                  ? 'Overview & Revenue'
                  : section === 'approvals'
                    ? 'Subscription Approvals'
                    : section === 'methods'
                      ? 'Worldwide Payment Methods'
                      : section === 'bank'
                        ? 'Bank Account Payouts'
                        : section === 'users'
                          ? 'Users & Plans'
                          : 'Stripe Gateway'}
              </span>
            </p>
            <h1 className="font-display text-2xl font-extrabold text-white mt-1">
              {section === 'overview'
                ? 'Studio Revenue & Operations'
                : section === 'approvals'
                  ? '1-Click Subscription Verification Queue'
                  : section === 'methods'
                    ? 'Global Payment Receive Accounts'
                    : section === 'bank'
                      ? 'Direct Bank Account Payout Settings'
                      : section === 'users'
                        ? 'Registered Pilots & Plan Control'
                        : 'Stripe Global Payment Gateway'}
            </h1>
          </div>
          <span className="text-xs font-mono text-[#2be9b5] whitespace-nowrap shrink-0">
            Verified Owner Session
          </span>
        </header>

        {/* SECTION 1: OVERVIEW */}
        {section === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-white/10 bg-[#101322] p-5">
                <p className="text-xs text-[#9c99b8]">Registered Users</p>
                <p className="font-display text-3xl font-extrabold tabular-nums text-white mt-1.5">
                  {metrics.totalUsers}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#101322] p-5">
                <p className="text-xs text-[#9c99b8]">Active Subscriptions</p>
                <p className="font-display text-3xl font-extrabold tabular-nums text-[#ff8eb0] mt-1.5">
                  {metrics.activeSubs}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#101322] p-5">
                <p className="text-xs text-[#9c99b8]">Stripe Available for Bank</p>
                <p className="font-display text-3xl font-extrabold tabular-nums text-[#2be9b5] mt-1.5">
                  {formatUsd(stripeSummary?.availableUsd ?? 0)}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#101322] p-5">
                <p className="text-xs text-[#9c99b8]">Total Purchased Tokens</p>
                <p className="font-display text-3xl font-extrabold tabular-nums text-[#ffc88b] mt-1.5">
                  {metrics.totalPurchasedTokens.toLocaleString('en-US')}
                </p>
              </div>
            </div>

            {pendingRequestsCount > 0 && (
              <div className="rounded-2xl border border-[#ff4b75]/45 bg-[#241226] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-display text-sm font-bold text-white">
                    {pendingRequestsCount} Pending Subscription Payment{pendingRequestsCount > 1 ? 's' : ''} Waiting for Review
                  </p>
                  <p className="text-xs text-[#d6c2dc] mt-0.5">
                    Verify customer TxHash / TID and activate their subscription plan in one click.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('approvals')}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition whitespace-nowrap cursor-pointer self-start sm:self-auto"
                >
                  Open Approvals Queue
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="rounded-2xl border border-white/10 bg-[#101322] p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-white">Linked Bank Account</h2>
                  <button
                    type="button"
                    onClick={() => setSection('bank')}
                    className="text-xs font-bold text-[#ff8eb0] hover:text-white cursor-pointer"
                  >
                    Edit Bank Details
                  </button>
                </div>
                {payoutConfig ? (
                  <dl className="grid grid-cols-2 gap-3 text-xs pt-1">
                    <div>
                      <dt className="text-[#9c99b8]">Holder</dt>
                      <dd className="text-white font-semibold mt-0.5">{payoutConfig.accountHolderName}</dd>
                    </div>
                    <div>
                      <dt className="text-[#9c99b8]">Bank</dt>
                      <dd className="text-white font-semibold mt-0.5">
                        {payoutConfig.bankName} ({payoutConfig.country})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#9c99b8]">IBAN / Account</dt>
                      <dd className="text-[#2be9b5] font-mono mt-0.5">{payoutConfig.ibanMasked}</dd>
                    </div>
                    <div>
                      <dt className="text-[#9c99b8]">Schedule</dt>
                      <dd className="text-white font-semibold capitalize mt-0.5">
                        {payoutConfig.payoutSchedule} · {payoutConfig.currency}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-[#a8a4c2] leading-relaxed">
                    No bank destination saved yet. Open Bank Account Payouts to record your bank details and payout schedule.
                  </p>
                )}
              </section>

              <section className="rounded-2xl border border-white/10 bg-[#101322] p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-white">Active Payment Channels</h2>
                  <button
                    type="button"
                    onClick={() => setSection('methods')}
                    className="text-xs font-bold text-[#2be9b5] hover:text-white cursor-pointer"
                  >
                    Configure Methods
                  </button>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-xs pt-1">
                  <div>
                    <dt className="text-[#9c99b8]">JazzCash Till ID (PKR)</dt>
                    <dd className="text-[#2be9b5] font-mono font-bold truncate mt-0.5">
                      {publicPaymentConfig?.jazzCashTillId || DEFAULT_JAZZCASH_TILL_ID}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9c99b8]">Bitget BNB Chain (BEP-20)</dt>
                    <dd className="text-white font-mono truncate mt-0.5">
                      {publicPaymentConfig?.bitgetBnbAddress || 'Not set — add 0x... address'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9c99b8]">Crypto Network</dt>
                    <dd className="text-white font-semibold truncate mt-0.5">
                      {publicPaymentConfig?.bitgetNetworkLabel || DEFAULT_BITGET_NETWORK_LABEL}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9c99b8]">Support WhatsApp</dt>
                    <dd className="text-white font-mono truncate mt-0.5">
                      {publicPaymentConfig?.supportWhatsapp || 'Optional'}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        )}

        {/* SECTION: SUBSCRIPTION APPROVALS */}
        {section === 'approvals' && (
          <section className="rounded-2xl border border-white/10 bg-[#101322] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-sm text-[#aca9c5]">
                Inspect customer JazzCash or Bitget payment receipt screenshots and TID / TxHash, then activate subscriptions in one click.
              </p>
              <span className="text-xs font-mono text-[#ffc88b] shrink-0">
                {pendingRequestsCount} pending
              </span>
            </div>

            {approvalNotice && (
              <p className="text-xs text-emerald-300 bg-emerald-950/35 border border-emerald-500/25 rounded-lg px-3 py-2">
                {approvalNotice}
              </p>
            )}

            {paymentRequests.length === 0 ? (
              <div className="rounded-xl border border-white/8 bg-[#0b0e1a] p-8 text-center text-sm text-[#9c99b8]">
                No customer subscription payment receipts submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {paymentRequests.map((req) => {
                  const busy = reviewingPaymentId === req.id;
                  const hasValidScreenshot = Boolean(
                    req.screenshotDataUrl && isSafeScreenshotDataUrl(req.screenshotDataUrl),
                  );
                  const displayPrice =
                    req.currency === 'PKR'
                      ? `${formatCurrencyAmount(req.amountUsd, 'PKR')} (${formatUsd(req.amountUsd)})`
                      : `${formatUsd(req.amountUsd)} (${req.currency})`;

                  return (
                    <article
                      key={req.id}
                      className="rounded-xl border border-white/10 bg-[#14182b] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        {hasValidScreenshot && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewScreenshot({
                                url: req.screenshotDataUrl,
                                title: `${req.planName} · ${displayPrice}`,
                                subtitle: `${req.userDisplayName} (${req.userEmail}) · Ref: ${req.transactionRef}`,
                              })
                            }
                            aria-label={`View payment screenshot for ${req.userEmail}`}
                            className="group relative w-16 h-20 rounded-lg overflow-hidden border border-white/15 bg-[#0a0d17] shrink-0 cursor-pointer focus:outline-none focus:border-[#2be9b5]"
                          >
                            <img
                              src={req.screenshotDataUrl}
                              alt={`Payment receipt from ${req.userDisplayName}`}
                              className="w-full h-full object-cover group-hover:scale-105 transition"
                            />
                            <span className="absolute inset-x-0 bottom-0 bg-black/75 text-[10px] font-bold text-[#2be9b5] py-0.5 flex items-center justify-center gap-1">
                              <Eye className="w-3 h-3" aria-hidden="true" />
                              View
                            </span>
                          </button>
                        )}

                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-base font-bold text-white">
                              {req.planName} ({req.billingCycle === 'annual' ? 'Annual · 20% Off' : 'Monthly'})
                            </span>
                            <span className="font-mono text-sm font-bold text-[#2be9b5]">
                              {displayPrice}
                            </span>
                            <span className="text-xs text-[#ffc88b] font-mono">
                              +{req.includedTokens.toLocaleString('en-US')} tokens
                            </span>
                          </div>
                          <p className="text-xs text-[#d6d2ea]">
                            {req.userDisplayName} · <span className="font-mono">{req.userEmail}</span>
                          </p>
                          <p className="text-xs text-[#a5a1bf]">
                            Method: <strong className="text-white">{PAYMENT_METHOD_LABELS[req.paymentMethod]}</strong> · Ref:{' '}
                            <span className="font-mono text-[#2be9b5] break-all">{req.transactionRef}</span>
                            {req.senderAccount ? ` · Sender: ${req.senderAccount}` : ''}
                          </p>
                          <p className="text-[11px] font-mono text-[#8b87a8]">
                            Submitted: {req.createdAt?.toDate ? req.createdAt.toDate().toLocaleString() : 'Just now'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {req.status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleApprovePayment(req)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white border border-emerald-400/50 bg-emerald-600/80 hover:bg-emerald-500 transition cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              {busy ? 'Activating...' : 'Approve & Activate'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRejectPayment(req)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-200 bg-rose-950/50 border border-rose-500/35 hover:bg-rose-900/60 transition cursor-pointer disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              Reject
                            </button>
                          </>
                        ) : (
                          <span
                            className={`text-xs font-mono font-bold uppercase tracking-wider ${
                              req.status === 'approved' ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {req.status}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* SECTION: PAYMENT METHODS CONFIG (JAZZCASH TILL ID + BITGET BNB CHAIN) */}
        {section === 'methods' && (
          <section className="rounded-2xl border border-white/10 bg-[#101322] p-6 space-y-5">
            <p className="text-sm text-[#aca9c5] leading-relaxed">
              Manage your two customer subscription receive channels below. Customers pay via JazzCash Till ID (PKR) or Bitget BNB Smart Chain (BEP-20 · USDT), upload their receipt screenshot, and submit for your 1-click approval.
            </p>

            <form onSubmit={handleSaveGlobalPaymentMethods} className="space-y-5 max-w-3xl">
              {/* 1. JazzCash Till ID */}
              <div className="rounded-xl border border-white/10 bg-[#14182b] p-4 space-y-3">
                <h2 className="font-display text-sm font-bold text-[#ff8eb0]">
                  1. JazzCash Till ID (PKR Payments)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cfgJcTill" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                      JazzCash Till ID
                    </label>
                    <input
                      id="cfgJcTill"
                      type="text"
                      required
                      maxLength={32}
                      value={jazzCashTillId}
                      onChange={(e) => setJazzCashTillId(e.target.value)}
                      placeholder="984141823"
                      className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3 text-sm font-mono text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfgJcTitle" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                      Merchant / Account Name (Optional)
                    </label>
                    <input
                      id="cfgJcTitle"
                      type="text"
                      maxLength={100}
                      value={jazzCashTitle}
                      onChange={(e) => setJazzCashTitle(e.target.value)}
                      placeholder="e.g. Muzamil Lodhi / Dark Avia Rich"
                      className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3 text-sm text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Bitget BNB Smart Chain (BEP-20) */}
              <div className="rounded-xl border border-white/10 bg-[#14182b] p-4 space-y-3">
                <h2 className="font-display text-sm font-bold text-[#2be9b5]">
                  2. Bitget — BNB Smart Chain (BEP-20 · USDT)
                </h2>
                <p className="text-xs text-[#a5a1bf] leading-relaxed">
                  Open Bitget App → <strong className="text-white">Deposit</strong> → <strong className="text-white">USDT</strong> → select <strong className="text-white">BEP20 (BNB Smart Chain)</strong> and copy your public <span className="font-mono text-[#2be9b5]">0x...</span> wallet address (42 characters). Never paste API secret keys starting with <span className="font-mono text-rose-300">sk-</span>.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="cfgBitgetBnb" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                      Bitget BNB Smart Chain (BEP-20) Deposit Address
                    </label>
                    <input
                      id="cfgBitgetBnb"
                      type="text"
                      maxLength={64}
                      value={bitgetBnbAddress}
                      onChange={(e) => setBitgetBnbAddress(e.target.value)}
                      placeholder="0x... (42-character BEP-20 wallet address from Bitget)"
                      className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3 text-sm font-mono text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfgBitgetNet" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                      Network Label
                    </label>
                    <input
                      id="cfgBitgetNet"
                      type="text"
                      maxLength={64}
                      value={bitgetNetworkLabel}
                      onChange={(e) => setBitgetNetworkLabel(e.target.value)}
                      placeholder="BNB Smart Chain (BEP-20 · USDT)"
                      className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3 text-sm text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfgSupport" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                      Support WhatsApp / Telegram (Optional)
                    </label>
                    <input
                      id="cfgSupport"
                      type="text"
                      maxLength={40}
                      value={supportWhatsapp}
                      onChange={(e) => setSupportWhatsapp(e.target.value)}
                      placeholder="e.g. +92 300 1234567"
                      className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3 text-sm font-mono text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                    />
                  </div>
                </div>
              </div>

              {methodsError && <p className="text-xs text-rose-300">{methodsError}</p>}
              {methodsSuccess && (
                <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  {methodsSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={methodsBusy}
                className="px-5 py-2.5 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition cursor-pointer disabled:opacity-60"
              >
                {methodsBusy ? 'Saving...' : 'Save Payment Methods'}
              </button>
            </form>
          </section>
        )}

        {/* SECTION 2: BANK ACCOUNT PAYOUTS */}
        {section === 'bank' && (
          <section className="rounded-2xl border border-white/10 bg-[#101322] p-6 space-y-5">
            <p className="text-sm text-[#aca9c5] leading-relaxed">
              Save your bank destination profile below. Only your verified owner account can read or update these details. For live money transfers from customer cards to your bank, also link this bank account inside your Stripe Dashboard payout settings.
            </p>

            <form onSubmit={handleSaveBankAccount} className="space-y-4 max-w-2xl">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="adminHolderName" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    Account Holder Name
                  </label>
                  <input
                    id="adminHolderName"
                    type="text"
                    required
                    maxLength={100}
                    value={accountHolderName}
                    onChange={(e) => setAccountHolderName(e.target.value)}
                    placeholder="Full legal name on bank account"
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                  />
                </div>
                <div>
                  <label htmlFor="adminBankName" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    Bank Name
                  </label>
                  <input
                    id="adminBankName"
                    type="text"
                    required
                    maxLength={100}
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. Meezan Bank / Wise / Payoneer / Chase"
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                  />
                </div>
                <div>
                  <label htmlFor="adminBankCountry" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    Bank Country
                  </label>
                  <input
                    id="adminBankCountry"
                    type="text"
                    maxLength={64}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-[#2be9b5]"
                  />
                </div>
                <div>
                  <label htmlFor="adminBankCurrency" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    Settlement Currency
                  </label>
                  <select
                    id="adminBankCurrency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-[#2be9b5]"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="PKR">PKR (Rs)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="AED">AED</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="adminBankIban" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    IBAN / Bank Account Number (Masked automatically on save)
                  </label>
                  <input
                    id="adminBankIban"
                    type="text"
                    maxLength={40}
                    value={rawIbanOrAccount}
                    onChange={(e) => setRawIbanOrAccount(e.target.value)}
                    placeholder={
                      payoutConfig
                        ? `Saved: ${payoutConfig.ibanMasked} (enter new value to replace)`
                        : 'e.g. PK36 SCBL 0000 0011 2345 6702'
                    }
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm font-mono text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                  />
                </div>
                <div>
                  <label htmlFor="adminSwiftBic" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    SWIFT / BIC Code
                  </label>
                  <input
                    id="adminSwiftBic"
                    type="text"
                    maxLength={16}
                    value={swiftBic}
                    onChange={(e) => setSwiftBic(e.target.value)}
                    placeholder="e.g. MEZNPKKA"
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm font-mono text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                  />
                </div>
                <div>
                  <label htmlFor="adminSchedule" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    Payout Schedule
                  </label>
                  <select
                    id="adminSchedule"
                    value={payoutSchedule}
                    onChange={(e) =>
                      setPayoutSchedule(e.target.value as 'daily' | 'weekly' | 'monthly' | 'manual')
                    }
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-[#2be9b5]"
                  >
                    <option value="daily">Daily Automatic Transfer</option>
                    <option value="weekly">Weekly Automatic Transfer</option>
                    <option value="monthly">Monthly Transfer</option>
                    <option value="manual">Manual Payout Trigger</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="adminStripeAcct" className="block text-xs font-semibold text-[#dcd6ee] mb-1">
                    Stripe Account / Connect ID (optional)
                  </label>
                  <input
                    id="adminStripeAcct"
                    type="text"
                    maxLength={128}
                    value={stripeAccountId}
                    onChange={(e) => setStripeAccountId(e.target.value)}
                    placeholder="acct_1..."
                    className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/15 px-3.5 text-sm font-mono text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#2be9b5]"
                  />
                </div>
              </div>

              {saveError && <p className="text-xs text-rose-300">{saveError}</p>}
              {saveSuccess && (
                <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  {saveSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={saveBusy}
                className="px-5 py-2.5 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition cursor-pointer disabled:opacity-60"
              >
                {saveBusy ? 'Saving...' : 'Save Bank Payout Profile'}
              </button>
            </form>
          </section>
        )}

        {/* SECTION 3: USERS & TOKENS */}
        {section === 'users' && (
          <section className="rounded-2xl border border-white/10 bg-[#101322] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search
                  className="w-4 h-4 text-[#8c88a8] absolute left-3.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by email, name, or Gaming ID..."
                  aria-label="Search registered users"
                  className="w-full h-10 rounded-xl bg-[#181b2e] border border-white/12 pl-10 pr-3.5 text-sm text-white placeholder:text-[#86819f] focus:outline-none focus:border-[#ff4b75]"
                />
              </div>
              <p className="text-xs text-[#9c99b8] tabular-nums">
                Showing {filteredUsers.length} of {allUsers.length} users
              </p>
            </div>

            {userActionNotice && (
              <p className="text-xs text-emerald-300 bg-emerald-950/35 border border-emerald-500/25 rounded-lg px-3 py-2">
                {userActionNotice}
              </p>
            )}

            {filteredUsers.length === 0 ? (
              <div className="rounded-xl border border-white/8 bg-[#0b0e1a] p-8 text-center text-sm text-[#9c99b8]">
                No matching user accounts found yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 text-xs text-[#9c99b8]">
                      <th className="py-2.5 pr-4 font-semibold">User</th>
                      <th className="py-2.5 px-3 font-semibold">Gaming ID</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Tokens</th>
                      <th className="py-2.5 px-3 font-semibold">Plan Tier</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Quick Token Grant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8 text-sm">
                    {filteredUsers.map((u) => {
                      const busy = adjustingUid === u.uid;
                      return (
                        <tr key={u.uid} className="hover:bg-white/[0.02]">
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-white">{u.displayName}</p>
                            <p className="text-xs font-mono text-[#9c99b8]">{u.email}</p>
                          </td>
                          <td className="py-3 px-3 text-xs font-mono text-[#c5c0db]">
                            {u.gamingId || '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-[#ffc88b]">
                            {u.tokensBalance.toLocaleString('en-US')}
                          </td>
                          <td className="py-3 px-3">
                            <select
                              aria-label={`Subscription tier for ${u.email}`}
                              disabled={busy}
                              value={u.subscriptionTier}
                              onChange={(e) =>
                                void handleTierChange(
                                  u,
                                  e.target.value as 'free' | SubscriptionTierId,
                                )
                              }
                              className="h-8 rounded-lg bg-[#1a1e33] border border-white/15 px-2.5 text-xs text-white focus:outline-none focus:border-[#2be9b5]"
                            >
                              <option value="free">Free</option>
                              <option value="starter">Starter ($30)</option>
                              <option value="pro">Pro ($60)</option>
                              <option value="elite">Elite ($120)</option>
                            </select>
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleQuickCredit(u, 50)}
                                className="px-2.5 py-1 rounded-lg text-xs font-bold text-emerald-200 bg-emerald-950/50 border border-emerald-500/30 hover:bg-emerald-900/50 transition cursor-pointer disabled:opacity-50"
                              >
                                <Coins className="w-3 h-3 inline mr-1" aria-hidden="true" />
                                +50
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleQuickCredit(u, 150)}
                                className="px-2.5 py-1 rounded-lg text-xs font-bold text-white bg-[#241c3c] border border-white/15 hover:border-[#ff4b75] transition cursor-pointer disabled:opacity-50"
                              >
                                +150
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* SECTION 4: STRIPE GATEWAY */}
        {section === 'gateway' && (
          <section className="rounded-2xl border border-white/10 bg-[#101322] p-6 space-y-5">
            <div className="flex items-center gap-3">
              <CreditCard className="w-6 h-6 text-[#2be9b5]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Global Credit Card Gateway ({stripeMode.replace('_', ' ')})
                </h2>
                <p className="text-xs text-[#9c99b8]">
                  Visa · Mastercard · American Express · Apple Pay · Google Pay
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl bg-[#161a2d] border border-white/8 p-4 space-y-1.5">
                <p className="font-bold text-white">1. Server Environment Secrets</p>
                <p className="text-[#b5b0cd] leading-relaxed">
                  Add <span className="font-mono text-white">STRIPE_SECRET_KEY</span> and{' '}
                  <span className="font-mono text-white">STRIPE_WEBHOOK_SECRET</span> in AI Studio Settings → Secrets to activate real global card charges.
                </p>
              </div>
              <div className="rounded-xl bg-[#161a2d] border border-white/8 p-4 space-y-1.5">
                <p className="font-bold text-white">2. Automatic Bank Settlement</p>
                <p className="text-[#b5b0cd] leading-relaxed">
                  In Stripe Dashboard → Settings → Bank accounts and scheduling, connect your receiving bank account so all settled customer funds transfer directly to your bank.
                </p>
              </div>
              <div className="rounded-xl bg-[#161a2d] border border-white/8 p-4 space-y-1.5 md:col-span-2">
                <p className="font-bold text-white">3. Webhook Endpoint URL</p>
                <p className="font-mono text-[#2be9b5] break-all">
                  {window.location.origin}/api/webhooks/stripe
                </p>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Payment Receipt Screenshot Lightbox */}
      {previewScreenshot && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Payment receipt screenshot preview"
          onClick={() => setPreviewScreenshot(null)}
        >
          <div
            className="max-w-2xl w-full rounded-2xl border border-white/15 bg-[#101322] p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-base font-bold text-white truncate">
                  {previewScreenshot.title}
                </p>
                <p className="text-xs font-mono text-[#a5a1bf] truncate mt-0.5">
                  {previewScreenshot.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewScreenshot(null)}
                aria-label="Close receipt preview"
                className="w-9 h-9 rounded-lg border border-white/10 bg-[#181c30] text-[#c5c1dc] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-[#070912] border border-white/10 max-h-[75vh] flex items-center justify-center">
              <img
                src={previewScreenshot.url}
                alt="Customer payment receipt screenshot"
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

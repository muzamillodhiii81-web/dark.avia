import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db } from './firebase';
import {
  DEFAULT_BITGET_NETWORK_LABEL,
  DEFAULT_JAZZCASH_TILL_ID,
  OWNER_ADMIN_EMAIL,
  PAYMENT_METHOD_LABELS,
  SIGNAL_UNLOCK_COST,
  WELCOME_TOKENS,
  isSafeScreenshotDataUrl,
  isValidBnbChainAddress,
  type BillingCycle,
  type GlobalPaymentMethodId,
  type SubscriptionTierId,
} from './billing';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  gamingId: string;
  tokensBalance: number;
  totalTokensPurchased: number;
  subscriptionTier: 'free' | SubscriptionTierId;
  billingCycle: 'none' | BillingCycle;
  subscriptionStatus: 'inactive' | 'active' | 'canceled';
  subscriptionRenewsAt: string;
  stripeCustomerId: string;
  unlockedRounds: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TokenTransaction {
  id: string;
  userId: string;
  type: 'token_purchase' | 'subscription' | 'signal_unlock' | 'welcome_bonus' | 'admin_adjustment';
  title: string;
  tokensDelta: number;
  amountUsd: number;
  currency: string;
  paymentMethod: string;
  stripeSessionId: string;
  status: 'completed' | 'pending' | 'failed';
  createdAt?: Timestamp | null;
}

export interface AdminPayoutConfig {
  accountHolderName: string;
  bankName: string;
  country: string;
  currency: string;
  accountLast4: string;
  ibanMasked: string;
  swiftBic: string;
  payoutSchedule: 'daily' | 'weekly' | 'monthly' | 'manual';
  stripeAccountId: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface PublicPaymentConfig {
  jazzCashTillId: string;
  jazzCashTitle: string;
  bitgetBnbAddress: string;
  bitgetNetworkLabel: string;
  supportWhatsapp: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface SubscriptionPaymentRequest {
  id: string;
  userId: string;
  userEmail: string;
  userDisplayName: string;
  planId: SubscriptionTierId;
  planName: string;
  billingCycle: BillingCycle;
  includedTokens: number;
  amountUsd: number;
  currency: string;
  paymentMethod: GlobalPaymentMethodId;
  transactionRef: string;
  senderAccount: string;
  screenshotDataUrl: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewNote: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

function clampString(val: string | null | undefined, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

function makeTransactionId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function isOwnerAdminEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase());
}

export async function ensureUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return;
    }
    const txId = makeTransactionId('welcome');
    const txRef = doc(db, 'users', user.uid, 'transactions', txId);
    const batch = writeBatch(db);
    batch.set(userRef, {
      uid: user.uid,
      email: clampString(user.email, 254),
      displayName: clampString(user.displayName || user.email?.split('@')[0] || 'Pilot', 80),
      photoURL: clampString(user.photoURL, 500),
      gamingId: '',
      tokensBalance: WELCOME_TOKENS,
      totalTokensPurchased: 0,
      subscriptionTier: 'free',
      billingCycle: 'none',
      subscriptionStatus: 'inactive',
      subscriptionRenewsAt: '',
      stripeCustomerId: '',
      unlockedRounds: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(txRef, {
      id: txId,
      userId: user.uid,
      type: 'welcome_bonus',
      title: 'Welcome Studio Starter Tokens',
      tokensDelta: WELCOME_TOKENS,
      amountUsd: 0,
      currency: 'USD',
      paymentMethod: 'Account Bonus',
      stripeSessionId: '',
      status: 'completed',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },
  );
}

export function subscribeUserTransactions(
  uid: string,
  onData: (items: TokenTransaction[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `users/${uid}/transactions`;
  const q = query(collection(db, 'users', uid, 'transactions'), where('userId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: TokenTransaction[] = snap.docs
        .map((d) => d.data() as TokenTransaction)
        .sort((a, b) => {
          const msA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
          const msB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
          return msB - msA;
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },
  );
}

export async function updateUserGamingId(uid: string, gamingId: string): Promise<void> {
  const path = `users/${uid}`;
  const cleanId = clampString(gamingId, 32);
  if (!cleanId) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      gamingId: cleanId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function unlockSignalRound(
  profile: UserProfile,
  roundKey: string,
  engineLabel: string,
  roundLabel: string,
): Promise<void> {
  const cleanRoundKey = clampString(roundKey, 64);
  if (profile.unlockedRounds.includes(cleanRoundKey)) return;

  const isElite = profile.subscriptionStatus === 'active' && profile.subscriptionTier === 'elite';
  const cost = isElite ? 0 : SIGNAL_UNLOCK_COST;
  if (!isElite && profile.tokensBalance < cost) {
    throw new Error('No signal tokens remaining. Activate a subscription plan starting at $30/mo to continue.');
  }

  const nextUnlocked = [cleanRoundKey, ...profile.unlockedRounds.filter((k) => k !== cleanRoundKey)].slice(0, 10);
  const txId = makeTransactionId('unlock');
  const userPath = `users/${profile.uid}`;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      tokensBalance: profile.tokensBalance - cost,
      unlockedRounds: nextUnlocked,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', profile.uid, 'transactions', txId), {
      id: txId,
      userId: profile.uid,
      type: 'signal_unlock',
      title: clampString(`${engineLabel} Signal Unlock (${roundLabel})`, 120),
      tokensDelta: -cost,
      amountUsd: 0,
      currency: 'USD',
      paymentMethod: isElite ? 'Elite Unlimited Pass' : 'Token Wallet',
      stripeSessionId: '',
      status: 'completed',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function recordTokenPurchase(params: {
  profile: UserProfile;
  packName: string;
  tokensAdded: number;
  amountUsd: number;
  paymentMethod: string;
  stripeSessionId?: string;
  stripeCustomerId?: string;
}): Promise<void> {
  const { profile, packName, tokensAdded, amountUsd, paymentMethod, stripeSessionId, stripeCustomerId } = params;
  const txId = makeTransactionId('tok');
  const userPath = `users/${profile.uid}`;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      tokensBalance: profile.tokensBalance + tokensAdded,
      totalTokensPurchased: profile.totalTokensPurchased + tokensAdded,
      stripeCustomerId: clampString(stripeCustomerId || profile.stripeCustomerId, 128),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', profile.uid, 'transactions', txId), {
      id: txId,
      userId: profile.uid,
      type: 'token_purchase',
      title: clampString(`Purchased ${packName}`, 120),
      tokensDelta: tokensAdded,
      amountUsd: Math.max(0, Number(amountUsd.toFixed(2))),
      currency: 'USD',
      paymentMethod: clampString(paymentMethod, 64),
      stripeSessionId: clampString(stripeSessionId, 128),
      status: 'completed',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function recordSubscriptionActivation(params: {
  profile: UserProfile;
  tier: SubscriptionTierId;
  planName: string;
  billingCycle: BillingCycle;
  includedTokens: number;
  amountUsd: number;
  paymentMethod: string;
  stripeSessionId?: string;
  stripeCustomerId?: string;
}): Promise<void> {
  const {
    profile,
    tier,
    planName,
    billingCycle,
    includedTokens,
    amountUsd,
    paymentMethod,
    stripeSessionId,
    stripeCustomerId,
  } = params;
  const txId = makeTransactionId('sub');
  const userPath = `users/${profile.uid}`;
  const renewsDate = new Date();
  if (billingCycle === 'annual') {
    renewsDate.setFullYear(renewsDate.getFullYear() + 1);
  } else {
    renewsDate.setMonth(renewsDate.getMonth() + 1);
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      tokensBalance: profile.tokensBalance + includedTokens,
      totalTokensPurchased: profile.totalTokensPurchased + includedTokens,
      subscriptionTier: tier,
      billingCycle,
      subscriptionStatus: 'active',
      subscriptionRenewsAt: renewsDate.toISOString(),
      stripeCustomerId: clampString(stripeCustomerId || profile.stripeCustomerId, 128),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', profile.uid, 'transactions', txId), {
      id: txId,
      userId: profile.uid,
      type: 'subscription',
      title: clampString(
        `${planName} (${billingCycle === 'annual' ? 'Annual · 20% Off' : 'Monthly'})`,
        120,
      ),
      tokensDelta: includedTokens,
      amountUsd: Math.max(0, Number(amountUsd.toFixed(2))),
      currency: 'USD',
      paymentMethod: clampString(paymentMethod, 64),
      stripeSessionId: clampString(stripeSessionId, 128),
      status: 'completed',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function verifyOwnerAdminViaFirestore(): Promise<boolean> {
  try {
    await getDoc(doc(db, 'adminSettings', 'payout_config'));
    return true;
  } catch {
    return false;
  }
}

export function subscribeAdminPayoutConfig(
  onData: (config: AdminPayoutConfig | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'adminSettings/payout_config';
  return onSnapshot(
    doc(db, 'adminSettings', 'payout_config'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as AdminPayoutConfig) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },
  );
}

export async function saveAdminPayoutConfig(
  config: Omit<AdminPayoutConfig, 'updatedAt'>,
): Promise<void> {
  const path = 'adminSettings/payout_config';
  try {
    await setDoc(doc(db, 'adminSettings', 'payout_config'), {
      accountHolderName: clampString(config.accountHolderName, 100),
      bankName: clampString(config.bankName, 100),
      country: clampString(config.country, 64),
      currency: clampString(config.currency, 8),
      accountLast4: clampString(config.accountLast4, 4).replace(/[^0-9]/g, '').padStart(4, '0'),
      ibanMasked: clampString(config.ibanMasked, 40),
      swiftBic: clampString(config.swiftBic, 16).toUpperCase(),
      payoutSchedule: config.payoutSchedule,
      stripeAccountId: clampString(config.stripeAccountId, 128),
      updatedBy: clampString(config.updatedBy, 254),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeAllUsersForAdmin(
  onData: (users: UserProfile[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'users';
  const q = query(collection(db, 'users'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const users = snap.docs
        .map((d) => d.data() as UserProfile)
        .sort((a, b) => {
          const msA = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : 0;
          const msB = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : 0;
          return msB - msA;
        });
      onData(users);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },
  );
}

export async function adminAdjustUserAccount(params: {
  targetUser: UserProfile;
  tokensDelta: number;
  nextTier?: 'free' | SubscriptionTierId;
  nextCycle?: 'none' | BillingCycle;
  note?: string;
}): Promise<void> {
  const { targetUser, tokensDelta, nextTier, nextCycle, note } = params;
  const userPath = `users/${targetUser.uid}`;
  const safeDelta = Math.max(-1000, Math.min(100000, Math.trunc(tokensDelta)));
  const nextBalance = Math.max(0, Math.min(1000000, targetUser.tokensBalance + safeDelta));
  const resolvedTier = nextTier ?? targetUser.subscriptionTier;
  const resolvedStatus = resolvedTier === 'free' ? 'inactive' : 'active';
  const resolvedCycle =
    resolvedTier === 'free'
      ? 'none'
      : nextCycle && nextCycle !== 'none'
        ? nextCycle
        : targetUser.billingCycle === 'none'
          ? 'monthly'
          : targetUser.billingCycle;

  const renewsDate = new Date();
  if (resolvedCycle === 'annual') {
    renewsDate.setFullYear(renewsDate.getFullYear() + 1);
  } else if (resolvedCycle === 'monthly') {
    renewsDate.setMonth(renewsDate.getMonth() + 1);
  }

  const txId = makeTransactionId('adm');

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      tokensBalance: nextBalance,
      subscriptionTier: resolvedTier,
      billingCycle: resolvedCycle,
      subscriptionStatus: resolvedStatus,
      subscriptionRenewsAt: resolvedStatus === 'active' ? renewsDate.toISOString() : '',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', targetUser.uid, 'transactions', txId), {
      id: txId,
      userId: targetUser.uid,
      type: 'admin_adjustment',
      title: clampString(
        note ||
          (safeDelta !== 0
            ? `Owner Token Credit (${safeDelta > 0 ? `+${safeDelta}` : safeDelta})`
            : `Owner Plan Update (${resolvedTier.toUpperCase()})`),
        120,
      ),
      tokensDelta: safeDelta,
      amountUsd: 0,
      currency: 'USD',
      paymentMethod: 'Owner Admin Console',
      stripeSessionId: '',
      status: 'completed',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribePublicPaymentConfig(
  onData: (config: PublicPaymentConfig | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'publicPaymentConfig/global_methods';
  return onSnapshot(
    doc(db, 'publicPaymentConfig', 'global_methods'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as PublicPaymentConfig) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },
  );
}

export async function savePublicPaymentConfig(
  config: Omit<PublicPaymentConfig, 'updatedAt'>,
): Promise<void> {
  const path = 'publicPaymentConfig/global_methods';
  const cleanBnb = clampString(config.bitgetBnbAddress, 64);
  if (cleanBnb && !isValidBnbChainAddress(cleanBnb)) {
    throw new Error('Bitget BNB Chain (BEP-20) address must start with 0x followed by 40 hex characters.');
  }
  try {
    await setDoc(doc(db, 'publicPaymentConfig', 'global_methods'), {
      jazzCashTillId: clampString(config.jazzCashTillId || DEFAULT_JAZZCASH_TILL_ID, 32),
      jazzCashTitle: clampString(config.jazzCashTitle, 100),
      bitgetBnbAddress: cleanBnb,
      bitgetNetworkLabel: clampString(config.bitgetNetworkLabel || DEFAULT_BITGET_NETWORK_LABEL, 64),
      supportWhatsapp: clampString(config.supportWhatsapp, 40),
      updatedBy: clampString(config.updatedBy, 254),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function submitSubscriptionPaymentRequest(params: {
  profile: UserProfile;
  planId: SubscriptionTierId;
  planName: string;
  billingCycle: BillingCycle;
  includedTokens: number;
  amountUsd: number;
  currency: string;
  paymentMethod: GlobalPaymentMethodId;
  transactionRef: string;
  senderAccount: string;
  screenshotDataUrl: string;
}): Promise<string> {
  const paymentId = makeTransactionId('pay');
  const path = `subscriptionPayments/${paymentId}`;
  const cleanRef = clampString(params.transactionRef, 140);
  if (cleanRef.length < 4) {
    throw new Error('Enter a valid Transaction ID / TxHash (at least 4 characters).');
  }
  if (!isSafeScreenshotDataUrl(params.screenshotDataUrl)) {
    throw new Error('Please upload a valid payment receipt screenshot (JPG, PNG, or WEBP).');
  }
  try {
    await setDoc(doc(db, 'subscriptionPayments', paymentId), {
      id: paymentId,
      userId: params.profile.uid,
      userEmail: clampString(params.profile.email, 254),
      userDisplayName: clampString(params.profile.displayName || 'Pilot', 80),
      planId: params.planId,
      planName: clampString(params.planName, 64),
      billingCycle: params.billingCycle,
      includedTokens: Math.max(1, Math.trunc(params.includedTokens)),
      amountUsd: Math.max(1, Number(params.amountUsd.toFixed(2))),
      currency: clampString(params.currency || 'PKR', 8).toUpperCase(),
      paymentMethod: params.paymentMethod,
      transactionRef: cleanRef,
      senderAccount: clampString(params.senderAccount, 100),
      screenshotDataUrl: params.screenshotDataUrl.trim(),
      status: 'pending',
      reviewNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return paymentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserPaymentRequests(
  uid: string,
  onData: (items: SubscriptionPaymentRequest[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'subscriptionPayments';
  const q = query(collection(db, 'subscriptionPayments'), where('userId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as SubscriptionPaymentRequest)
        .sort((a, b) => {
          const msA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
          const msB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
          return msB - msA;
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },
  );
}

export function subscribeAllPaymentRequestsForAdmin(
  onData: (items: SubscriptionPaymentRequest[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'subscriptionPayments';
  const q = query(collection(db, 'subscriptionPayments'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as SubscriptionPaymentRequest)
        .sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          const msA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
          const msB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
          return msB - msA;
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError?.(e instanceof Error ? e : new Error(String(e)));
      }
    },
  );
}

export async function adminApproveSubscriptionPayment(params: {
  request: SubscriptionPaymentRequest;
  reviewNote?: string;
}): Promise<void> {
  const { request, reviewNote } = params;
  const paymentRef = doc(db, 'subscriptionPayments', request.id);
  const userRef = doc(db, 'users', request.userId);
  const txId = makeTransactionId('sub');
  const txRef = doc(db, 'users', request.userId, 'transactions', txId);

  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      throw new Error('Customer profile no longer exists.');
    }
    const targetUser = userSnap.data() as UserProfile;

    const renewsDate = new Date();
    if (request.billingCycle === 'annual') {
      renewsDate.setFullYear(renewsDate.getFullYear() + 1);
    } else {
      renewsDate.setMonth(renewsDate.getMonth() + 1);
    }

    const batch = writeBatch(db);
    batch.update(paymentRef, {
      status: 'approved',
      reviewNote: clampString(reviewNote || 'Verified & activated by owner', 200),
      updatedAt: serverTimestamp(),
    });
    batch.update(userRef, {
      tokensBalance: targetUser.tokensBalance + request.includedTokens,
      totalTokensPurchased: targetUser.totalTokensPurchased + request.includedTokens,
      subscriptionTier: request.planId,
      billingCycle: request.billingCycle,
      subscriptionStatus: 'active',
      subscriptionRenewsAt: renewsDate.toISOString(),
      updatedAt: serverTimestamp(),
    });
    batch.set(txRef, {
      id: txId,
      userId: request.userId,
      type: 'subscription',
      title: clampString(
        `${request.planName} (${request.billingCycle === 'annual' ? 'Annual · 20% Off' : 'Monthly'})`,
        120,
      ),
      tokensDelta: request.includedTokens,
      amountUsd: request.amountUsd,
      currency: request.currency,
      paymentMethod: clampString(
        `${PAYMENT_METHOD_LABELS[request.paymentMethod]} (${request.transactionRef.slice(0, 18)})`,
        64,
      ),
      stripeSessionId: '',
      status: 'completed',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptionPayments/${request.id}`);
  }
}

export async function adminRejectSubscriptionPayment(params: {
  request: SubscriptionPaymentRequest;
  reviewNote: string;
}): Promise<void> {
  const { request, reviewNote } = params;
  const path = `subscriptionPayments/${request.id}`;
  try {
    await updateDoc(doc(db, 'subscriptionPayments', request.id), {
      status: 'rejected',
      reviewNote: clampString(reviewNote || 'Payment reference could not be verified.', 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

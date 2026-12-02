import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import Stripe from 'stripe';
import {
  ANNUAL_DISCOUNT_PERCENT,
  OWNER_ADMIN_EMAIL,
  SUPPORTED_CURRENCY_CODES,
  calculateSubscriptionPrice,
  convertUsdToCurrency,
  getSubscriptionPlanById,
  isSupportedCurrency,
  type BillingCycle,
  type SubscriptionTierId,
  type SupportedCurrencyCode,
} from './src/lib/billing';

interface FirebaseAppletConfig {
  projectId: string;
}

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = fs.existsSync(firebaseConfigPath)
  ? JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'))
  : { projectId: '' };

const stripeSecretKey = (process.env.STRIPE_SECRET_KEY || '').trim();
const stripeWebhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
const stripeClient =
  stripeSecretKey && stripeSecretKey.startsWith('sk_')
    ? new Stripe(stripeSecretKey)
    : null;

const stripeMode: 'live' | 'test' | 'sandbox_preview' = !stripeClient
  ? 'sandbox_preview'
  : stripeSecretKey.startsWith('sk_live_')
    ? 'live'
    : 'test';

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface AuthedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
}

// Cache Google's public X.509 certificates for verifying Firebase Auth ID tokens
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
  );
  if (!resp.ok) {
    throw new Error('Failed to load Firebase verification certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown token signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigNorm = sigB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigBuf = Buffer.from(sigNorm + '='.repeat((4 - (sigNorm.length % 4)) % 4), 'base64');
  if (!verifier.verify(cert, sigBuf)) {
    throw new Error('Invalid token signature');
  }

  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.sub || !payload.exp || payload.exp <= nowSec) {
    throw new Error('Authentication token expired');
  }
  if (firebaseConfig.projectId) {
    if (
      payload.aud !== firebaseConfig.projectId ||
      payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`
    ) {
      throw new Error('Authentication token project mismatch');
    }
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
  };
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in first.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Missing bearer token.' });
      return;
    }
    req.firebaseUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid or expired authentication session.',
    });
  }
}

function getSafeBaseUrl(req: Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol || 'http';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  // Stripe Webhook must receive raw body for cryptographic signature verification
  app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), (req: Request, res: Response) => {
    if (!stripeClient || !stripeWebhookSecret) {
      res.status(400).json({ error: 'Stripe webhook secret is not configured.' });
      return;
    }
    const sig = req.headers['stripe-signature'];
    if (typeof sig !== 'string') {
      res.status(400).json({ error: 'Missing Stripe signature header.' });
      return;
    }
    try {
      const event = stripeClient.webhooks.constructEvent(req.body as Buffer, sig, stripeWebhookSecret);
      if (event.type === 'checkout.session.completed' || event.type === 'payout.paid') {
        res.status(200).json({ received: true, eventType: event.type });
        return;
      }
      res.status(200).json({ received: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? `Webhook verification failed: ${err.message}` : 'Invalid webhook signature',
      });
    }
  });

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/payments/gateway-status', (_req: Request, res: Response) => {
    res.json({
      stripeConfigured: Boolean(stripeClient),
      mode: stripeMode,
      subscriptionsOnly: true,
      supportedGlobalMethods: [
        'JazzCash Till ID (PKR · Screenshot Proof)',
        'Bitget — BNB Smart Chain (BEP-20 · Screenshot Proof)',
      ],
      supportedCards: [
        'Visa',
        'Mastercard',
        'American Express',
        'Discover',
        'UnionPay',
        'JCB',
        'Apple Pay',
        'Google Pay',
      ],
      globalCurrencies: SUPPORTED_CURRENCY_CODES,
      annualDiscountPercent: ANNUAL_DISCOUNT_PERCENT,
      starterMonthlyUsd: 30,
    });
  });

  app.post('/api/payments/create-checkout-session', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { type, itemId, billingCycle, currency } = req.body as {
        type?: string;
        itemId?: string;
        billingCycle?: BillingCycle;
        currency?: string;
      };
      const user = req.firebaseUser!;

      if (type !== 'subscription') {
        res.status(400).json({
          error: 'Only subscription plans are available. Standalone token purchases are disabled.',
        });
        return;
      }
      if (typeof itemId !== 'string' || !itemId) {
        res.status(400).json({ error: 'Missing subscription plan id.' });
        return;
      }

      const plan = getSubscriptionPlanById(itemId);
      if (!plan) {
        res.status(400).json({ error: 'Unknown subscription plan.' });
        return;
      }
      const resolvedCycle: BillingCycle = billingCycle === 'annual' ? 'annual' : 'monthly';
      const computed = calculateSubscriptionPrice(plan.id as SubscriptionTierId, resolvedCycle);
      const itemName = `Dark Avia Rich — ${plan.name} (${resolvedCycle === 'annual' ? 'Annual · 20% Off' : 'Monthly'})`;
      const itemDescription = plan.unlimitedSignals
        ? 'Unlimited flight signal unlocks + 1,500 reserve tokens'
        : `${plan.includedTokens} signal tokens included per cycle`;
      const amountUsd = computed.totalBilledUsd;
      const tokensToGrant = plan.includedTokens;

      const resolvedCurrency: SupportedCurrencyCode =
        typeof currency === 'string' && isSupportedCurrency(currency)
          ? (currency.trim().toUpperCase() as SupportedCurrencyCode)
          : 'USD';
      const converted = convertUsdToCurrency(amountUsd, resolvedCurrency);

      if (!stripeClient) {
        res.json({
          mode: 'sandbox_preview',
          type: 'subscription',
          itemId: plan.id,
          billingCycle: resolvedCycle,
          itemName,
          amountUsd,
          chargedAmount: converted.amount,
          tokensToGrant,
          currency: resolvedCurrency,
          message:
            'Stripe secret key is not set yet. Pay globally via USDT, Binance Pay, Bank/Wise, JazzCash, or owner Card Payment Link.',
        });
        return;
      }

      const baseUrl = getSafeBaseUrl(req);
      const session = await stripeClient.checkout.sessions.create({
        mode: 'subscription',
        locale: 'auto',
        billing_address_collection: 'auto',
        allow_promotion_codes: true,
        customer_email: user.email || undefined,
        client_reference_id: user.uid,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: resolvedCurrency.toLowerCase(),
              unit_amount: converted.unitAmountMinor,
              product_data: {
                name: itemName,
                description: itemDescription,
              },
              recurring: {
                interval: resolvedCycle === 'annual' ? 'year' : 'month',
              },
            },
          },
        ],
        metadata: {
          uid: user.uid,
          type: 'subscription',
          itemId: plan.id,
          billingCycle: resolvedCycle,
          tokensToGrant: String(tokensToGrant),
          amountUsd: String(amountUsd),
          chargedCurrency: resolvedCurrency,
        },
        success_url: `${baseUrl}/?payment=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/?payment=canceled`,
      });

      res.json({
        mode: 'stripe',
        sessionId: session.id,
        url: session.url,
        amountUsd,
        chargedAmount: converted.amount,
        currency: resolvedCurrency,
        tokensToGrant,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to initialize Stripe checkout session.',
      });
    }
  });

  app.get('/api/payments/verify-session', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id.trim() : '';
      if (!sessionId || !/^cs_(test|live)_[a-zA-Z0-9]+$/.test(sessionId)) {
        res.status(400).json({ error: 'Invalid Stripe session identifier.' });
        return;
      }
      if (!stripeClient) {
        res.status(503).json({ error: 'Stripe gateway is not configured on this server.' });
        return;
      }

      const session = await stripeClient.checkout.sessions.retrieve(sessionId);
      const user = req.firebaseUser!;
      if (session.client_reference_id !== user.uid) {
        res.status(403).json({ error: 'This payment session belongs to a different account.' });
        return;
      }
      if (session.payment_status !== 'paid') {
        res.status(402).json({ error: `Payment status is ${session.payment_status}.` });
        return;
      }

      const meta = session.metadata || {};
      const authoritativeAmountUsd = Number(meta.amountUsd) || Math.round(((session.amount_total || 0) / 100) * 100) / 100;
      res.json({
        verified: true,
        stripeSessionId: session.id,
        stripeCustomerId: typeof session.customer === 'string' ? session.customer : '',
        type: meta.type === 'subscription' ? 'subscription' : 'tokens',
        itemId: meta.itemId || '',
        billingCycle: meta.billingCycle === 'annual' ? 'annual' : 'monthly',
        tokensToGrant: Number(meta.tokensToGrant || 0),
        amountUsd: authoritativeAmountUsd,
        currency: (session.currency || 'usd').toUpperCase(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to verify Stripe payment session.',
      });
    }
  });

  app.get('/api/admin/verify', requireFirebaseAuth, (req: AuthedRequest, res: Response) => {
    const user = req.firebaseUser!;
    const verifiedOwner =
      user.email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase() && user.emailVerified;
    if (!verifiedOwner) {
      res.status(403).json({ isAdmin: false, error: 'Restricted to the verified studio owner.' });
      return;
    }
    res.json({
      isAdmin: true,
      ownerEmail: user.email,
      stripeConfigured: Boolean(stripeClient),
      stripeMode,
    });
  });

  app.get('/api/payouts/summary', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.firebaseUser!;
    if (user.email.toLowerCase() !== OWNER_ADMIN_EMAIL.toLowerCase() || !user.emailVerified) {
      res.status(403).json({ error: 'Merchant bank payout summary is restricted to the studio owner.' });
      return;
    }

    if (!stripeClient) {
      res.json({
        stripeConfigured: false,
        mode: 'sandbox_preview',
        availableUsd: 0,
        pendingUsd: 0,
        payouts: [],
        bankSettlementNote:
          'Add STRIPE_SECRET_KEY in AI Studio Secrets and link your bank account in Stripe Dashboard -> Settings -> Bank accounts and scheduling for automatic global card payouts directly to your bank account.',
      });
      return;
    }

    try {
      const [balance, payoutsList] = await Promise.all([
        stripeClient.balance.retrieve(),
        stripeClient.payouts.list({ limit: 8 }),
      ]);
      const availableUsd =
        balance.available.reduce((acc, b) => acc + (b.currency === 'usd' ? b.amount : 0), 0) / 100;
      const pendingUsd =
        balance.pending.reduce((acc, b) => acc + (b.currency === 'usd' ? b.amount : 0), 0) / 100;

      res.json({
        stripeConfigured: true,
        mode: stripeMode,
        availableUsd,
        pendingUsd,
        payouts: payoutsList.data.map((p) => ({
          id: p.id,
          amountUsd: p.amount / 100,
          currency: p.currency.toUpperCase(),
          status: p.status,
          arrivalDate: new Date(p.arrival_date * 1000).toISOString(),
          method: p.method,
        })),
        bankSettlementNote:
          'Stripe automatically transfers settled global card payments to your linked external bank account on your configured payout schedule.',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to retrieve Stripe payout balance.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Dark Avia Rich server listening on http://0.0.0.0:${port} (Stripe mode: ${stripeMode})`);
  });
}

startServer().catch((err) => {
  console.error('Server boot failed:', err);
  process.exit(1);
});

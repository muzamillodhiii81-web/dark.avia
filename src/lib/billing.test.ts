import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNUAL_DISCOUNT_PERCENT,
  DEFAULT_JAZZCASH_TILL_ID,
  PAYMENT_METHOD_LABELS,
  SUBSCRIPTION_PLANS,
  calculateSubscriptionPrice,
  canAccessSignal,
  convertUsdToCurrency,
  detectCardBrand,
  extractStripeAccountId,
  formatCardNumberInput,
  formatCurrencyAmount,
  formatExpiryInput,
  isSafeHttpsPaymentUrl,
  isSafeScreenshotDataUrl,
  isValidBnbChainAddress,
  luhnCheck,
  maskIbanOrAccount,
  validateCardExpiry,
  validateTransactionRef,
} from './billing';

test('Starter subscription begins at $30/month', () => {
  const starter = calculateSubscriptionPrice('starter', 'monthly');
  assert.equal(starter.monthlyPriceUsd, 30);
  assert.equal(starter.totalBilledUsd, 30);
  assert.equal(starter.discountPercent, 0);
});

test('Annual subscriptions apply exact 20% discount across all tiers', () => {
  assert.equal(ANNUAL_DISCOUNT_PERCENT, 20);

  const starterAnnual = calculateSubscriptionPrice('starter', 'annual');
  assert.equal(starterAnnual.totalBilledUsd, 288);
  assert.equal(starterAnnual.effectiveMonthlyUsd, 24);
  assert.equal(starterAnnual.annualSavingsUsd, 72);
  assert.equal(starterAnnual.discountPercent, 20);

  const proAnnual = calculateSubscriptionPrice('pro', 'annual');
  assert.equal(proAnnual.totalBilledUsd, 576);
  assert.equal(proAnnual.effectiveMonthlyUsd, 48);
  assert.equal(proAnnual.annualSavingsUsd, 144);

  const eliteAnnual = calculateSubscriptionPrice('elite', 'annual');
  assert.equal(eliteAnnual.totalBilledUsd, 1152);
  assert.equal(eliteAnnual.effectiveMonthlyUsd, 96);
  assert.equal(eliteAnnual.annualSavingsUsd, 288);
});

test('JazzCash Till ID, Bitget BNB Chain (0x) address, and screenshot data URL validation work strictly', () => {
  assert.equal(DEFAULT_JAZZCASH_TILL_ID, '984141823');
  assert.equal(Object.keys(PAYMENT_METHOD_LABELS).length, 2);

  assert.equal(isValidBnbChainAddress('0x71C7656EC7ab88b098defB751B7401B5f6d8976F'), true);
  assert.equal(isValidBnbChainAddress('sk-not-a-valid-bnb-wallet-address'), false);
  assert.equal(isValidBnbChainAddress('0x12345'), false);

  assert.equal(
    isSafeScreenshotDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA=='),
    true,
  );
  assert.equal(isSafeScreenshotDataUrl('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='), false);
  assert.equal(isSafeScreenshotDataUrl('javascript:alert(1)'), false);

  assert.equal(isSafeHttpsPaymentUrl('https://buy.stripe.com/test_123'), true);
  assert.equal(isSafeHttpsPaymentUrl('javascript:alert(1)'), false);

  assert.equal(validateTransactionRef('TX99887766'), true);
  assert.equal(validateTransactionRef('abc'), false);
  assert.equal(validateTransactionRef('   '), false);
});

test('Luhn card check, worldwide brand detection, formatting, and expiry validation work accurately', () => {
  assert.equal(luhnCheck('4242 4242 4242 4242'), true);
  assert.equal(luhnCheck('4242 4242 4242 4243'), false);
  assert.equal(detectCardBrand('4242 4242 4242 4242'), 'Visa');
  assert.equal(detectCardBrand('5555 5555 5555 4444'), 'Mastercard');
  assert.equal(detectCardBrand('3782 8224 6310 005'), 'Amex');
  assert.equal(detectCardBrand('6221 2600 0000 0000'), 'UnionPay');
  assert.equal(detectCardBrand('3528 0000 0000 0007'), 'JCB');
  assert.equal(formatCardNumberInput('4242424242424242'), '4242 4242 4242 4242');
  assert.equal(formatExpiryInput('1229'), '12/29');
  assert.equal(validateCardExpiry('12/29'), true);
  assert.equal(validateCardExpiry('13/29'), false);
  assert.equal(validateCardExpiry('01/20'), false);
});

test('Global multi-currency conversion and Stripe Account ID extraction work reliably', () => {
  const eur = convertUsdToCurrency(30, 'EUR');
  assert.equal(eur.currency.code, 'EUR');
  assert.equal(eur.amount, 27.6);
  assert.equal(eur.unitAmountMinor, 2760);
  assert.equal(formatCurrencyAmount(30, 'USD'), '$30');
  assert.equal(formatCurrencyAmount(30, 'PKR'), 'Rs 8,340');
  assert.equal(
    extractStripeAccountId('https://dashboard.stripe.com/acct_1Uhz9S3Cr0q4bITs'),
    'acct_1Uhz9S3Cr0q4bITs',
  );
  assert.equal(extractStripeAccountId('acct_1Uhz9S3Cr0q4bITs'), 'acct_1Uhz9S3Cr0q4bITs');
});

test('IBAN and bank account masking hides sensitive middle digits', () => {
  const masked = maskIbanOrAccount('PK36 SCBL 0000 0011 2345 6702');
  assert.equal(masked.last4, '6702');
  assert.equal(masked.masked, 'PK36 •••• •••• 6702');
});

test('Signal access gate enforces login, elite pass, or per-round unlock', () => {
  assert.equal(
    canAccessSignal({
      isAuthenticated: false,
      subscriptionTier: 'elite',
      subscriptionStatus: 'active',
      unlockedRounds: ['aviator:1'],
      roundKey: 'aviator:1',
    }),
    false,
  );
  assert.equal(
    canAccessSignal({
      isAuthenticated: true,
      subscriptionTier: 'elite',
      subscriptionStatus: 'active',
      unlockedRounds: [],
      roundKey: 'aviator:99',
    }),
    true,
  );
  assert.equal(
    canAccessSignal({
      isAuthenticated: true,
      subscriptionTier: 'starter',
      subscriptionStatus: 'active',
      unlockedRounds: ['aviator:12'],
      roundKey: 'aviator:12',
    }),
    true,
  );
  assert.equal(
    canAccessSignal({
      isAuthenticated: true,
      subscriptionTier: 'free',
      subscriptionStatus: 'inactive',
      unlockedRounds: [],
      roundKey: 'aviator:12',
    }),
    false,
  );
  assert.equal(SUBSCRIPTION_PLANS[0].monthlyPriceUsd, 30);
});

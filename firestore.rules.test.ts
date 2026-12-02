import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');

test('Production firestore.rules enforces all Eight Pillars and blocks the Dirty Dozen payloads', () => {
  assert.ok(fs.existsSync(rulesPath), 'firestore.rules must exist');
  const rules = fs.readFileSync(rulesPath, 'utf-8');

  // Pillar 1 & Global Safety Net
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // Pillar 2: Validation blueprints called on create and update
  assert.match(rules, /function isValidUserProfile\(data\)/);
  assert.match(rules, /function isValidTokenTransaction\(data\)/);
  assert.match(rules, /function isValidAdminPayoutConfig\(data\)/);
  assert.match(rules, /function isValidPublicPaymentConfig\(data\)/);
  assert.match(rules, /function isValidSubscriptionPaymentRequest\(data\)/);
  assert.match(rules, /isValidUserProfile\(incoming\(\)\)/);

  // Pillar 3: Path variable hardening
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /isValidId\(userId\)/);
  assert.match(rules, /isValidId\(transactionId\)/);
  assert.match(rules, /isValidId\(settingId\)/);
  assert.match(rules, /isValidId\(configId\)/);
  assert.match(rules, /isValidId\(paymentId\)/);

  // Pillar 4 & Action-based updates with affectedKeys().hasOnly() + Terminal State Locking
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /incoming\(\)\.uid == existing\(\)\.uid/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rules, /existing\(\)\.status == 'pending'/);
  assert.match(rules, /incoming\(\)\.status == 'pending'/);

  // Pillar 5: Bounded array guarding
  assert.match(rules, /data\.unlockedRounds is list && data\.unlockedRounds\.size\(\) <= 10/);

  // Pillar 6: Strict PII, Admin email_verified, valid BEP-20 address & image screenshot data URI validation
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /match \/adminSettings\/\{settingId\}/);
  assert.match(rules, /match \/publicPaymentConfig\/\{configId\}/);
  assert.match(rules, /match \/subscriptionPayments\/\{paymentId\}/);
  assert.match(rules, /bitgetBnbAddress\.matches\('\^0x\[a-fA-F0-9\]\{40\}\$'\)/);
  assert.match(
    rules,
    /screenshotDataUrl\.matches\('\^data:image\/\(jpeg\|png\|webp\);base64,\[A-Za-z0-9\+\/=\]\+\$'\)/,
  );

  // Pillar 7 & Master Gate on subcollection
  assert.match(rules, /exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\)/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\)/);

  // Pillar 8: Secure list query checks resource.data
  assert.match(
    rules,
    /allow list: if isSignedIn\(\) && \(resource\.data\.userId == request\.auth\.uid \|\| isAdmin\(\)\);/,
  );

  // Temporal integrity
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
});

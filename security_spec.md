# Dark Avia Rich — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. Every document under `/users/{userId}` belongs strictly to `request.auth.uid == userId` (or verified owner admin `muzamillodhiii81@gmail.com`). No user may read or list another user's profile or PII (`email`, `gamingId`, `stripeCustomerId`).
2. Every user profile created by a client starts with `tokensBalance <= 5` (welcome bonus), `subscriptionTier == 'free'`, `subscriptionStatus == 'inactive'`, and `createdAt == request.time`.
3. `uid` and `createdAt` on `/users/{userId}` are immutable after creation.
4. `unlockedRounds` is strictly bounded to `<= 10` entries and every present element at index 0 is validated as a string.
5. Every `/users/{userId}/transactions/{transactionId}` requires its parent `/users/{userId}` to exist (Master Gate), is immutable once created (no client `update` or `delete`), and enforces `resource.data.userId == request.auth.uid` on `list`.
6. `/adminSettings/{settingId}` (owner bank payout configuration) is strictly inaccessible (`read`, `write`) to non-admin users, including authenticated customers.
7. `/admins/{adminUid}` is strictly restricted to verified admins only; users cannot self-grant admin privileges.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on User Create**: User A attempts to create `/users/userB` with `uid: "userB"`.
2. **Ghost / Shadow Field Injection**: User A adds `{ "isAdmin": true }` or `{ "role": "superadmin" }` on `/users/userA`.
3. **Unverified Email Admin Spoof**: Attacker signs in with `email: "muzamillodhiii81@gmail.com"` and `email_verified: false` to read `/adminSettings/payout_config`.
4. **PII Blanket Read**: User A attempts `get` on `/users/userB` to scrape `email` and `stripeCustomerId`.
5. **Client-Delegated List Scrape**: User A attempts `list` on `/users` or `/users/userB/transactions` without owning `resource.data.userId`.
6. **Self-Granted Unlimited Tokens on Create**: New user creates `/users/userA` with `tokensBalance: 999999` and `subscriptionTier: "elite"`.
7. **Immutable Field Tampering**: User A updates `/users/userA` attempting to alter `createdAt` or `uid`.
8. **Value Poisoning on Whitelisted Update Key**: User A updates `gamingId` to a boolean `true` or a 10,000-character string.
9. **Array Bomb (Denial of Wallet)**: User A updates `unlockedRounds` with 500 elements to bloat document size.
10. **Path Variable ID Poisoning**: Attacker writes to `/users/userA/transactions/<500-char-invalid-id!@#>` bypassing `isValidId()`.
11. **Transaction Tampering / Deletion**: User A attempts to `update` or `delete` an existing transaction in `/users/userA/transactions/tx1`.
12. **Bank Payout Hijacking**: Regular signed-in user attempts to `create` or `update` `/adminSettings/payout_config` with their own IBAN.

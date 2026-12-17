# Phase 1B review record

Date: 2026-12-17 (Asia/Kuala_Lumpur).
Status: Phase 1B COMPLETE — GO for review only. Phase 1C and Phase 2 remain unapproved.

## Identity and isolation

Phase 1B baseline: `892c15a7c6cd95932cdbc3d0c89eb7ff18cd242f`.
Continuation checkpoint: `b2c012796256ed12e9fda6160147a1f050d05060`.
Final implementation HEAD: `47381f026f1eadd2c39a70a4069bdde7ca28789d`.
The commit containing this QA record is the final review HEAD (documentation only).
Branch: `feat/pos-delivery-phase1a` in the existing isolated worktree.
Both accepted Phase 1A commits and b2c0127 are preserved ancestors.

Production source worktree remains at b72798dbb5d37d732aa3632b3127cd353efc131a;
protected controller remains ce74688a4103f7efebe06faf3b23c33e80a62663.
No deployments or cloud mutations were performed. Shared Beta, Invoice V4,
Production History acceptance, canonical historical data and live providers were not touched.
The only business module changed is the already approved delivery-total projection interface.
No changes to .github, scripts, Rules, indexes, storage Rules, accounting or functions/index.js.

## Implementation

Trip charges, accepted V2 snapshot, canonical fulfilments, order totals, payment amount,
manual draft, request reservation and revision are saved in the existing Firestore transaction.
Operator authority and expected order revision are rechecked inside the transaction.
Duplicate requests reuse one order; conflicting requests cannot leave partial financial records.
Metadata-only edits retain the accepted charge and update its revision alongside the order.
Paid edits and pending edits with active payment links retain existing restrictions.

Customer charges use integer minor units, distinguish unset from explicit zero and are resolved
once per canonical trip. Pickup has no charge. Customer-arranged trips may carry manual charges.
Apply to All copies only amount into manual records; addresses, dates, requested times, sessions,
arrangements, quote identity, provider cost and booking state are never copied.
Date, address, session, time or arrangement changes invalidate mismatched draft bindings.
Server identities, configured store timezone and stored quote validation remain authoritative.
Stored quotes retain expiry, ownership, full-cart binding, Buffer, Maximum Extra Cost and trusted
coordinates. No provider booking workflow is implemented or enabled in this milestone.

Paste Order retains extracted order-level and per-trip fees, explicit zero, dates and addresses.
Ambiguous delivery instructions require a reviewed arrangement. Imported fees remain evidence
for explicit allocation/correction and cannot silently multiply across meals/days. Checkout requires
resolved trip charges and imported-fee review. Legacy Paste Order behavior stays on its old path.

Payment links validate accepted snapshot revision and amount before claiming an attempt.
Captured payments additionally match the saved attempt, order revision, amount and provider identity.
Retries remain idempotent. Financial outputs use the same saved snapshot through the existing
breakdown/reporting interfaces: WhatsApp, receipt, customer invoice, tickets and sales records.
No expense/Invoice V4 implementation changes were made.

## Write enablement

Deployed V2 persistence remains disabled. TRIP_CHARGE_WRITES_ENABLED is false.
The callable's local opt-in requires FUNCTIONS_EMULATOR=true, POS_TRIP_CHARGES_DEV=true,
FIRESTORE_EMULATOR_HOST and a demo-* database project. Synthetic tests may inject the internal
isolatedTripCharges argument, which still requires Firestore emulator + demo-* project.
Neither client input nor production/Beta project IDs can enable it.
Browser controls additionally require Vite DEV, VITE_USE_FIREBASE_EMULATORS=true and
VITE_POS_TRIP_CHARGES_DEV=true. Opening legacy orders never enables trip conversion.
No deployed configuration was changed. The production-mode bundle contains none of the new
trip-charge UI labels, confirming the development controls are compiled out.

## Financial reconciliation

| Synthetic fixture | Merchandise after discounts | Delivery | Accepted total |
| --- | ---: | ---: | ---: |
| Two meals sharing one customer-arranged trip | RM20.00 | RM5.00 once | RM25.00 |
| Past/current/future mixed cart with pickup and explicit zero | RM30.00 | RM0 + RM3 | RM33.00 |
| Two same-day addresses/times plus pickup | RM30.00 | RM5 + RM3 | RM38.00 |
| Five-Day Plan with saved add-ons; RM3.50 automatic + RM2 manual discount | RM78.00 | RM0 + RM1 + RM2 + RM3 + RM3 | RM87.00 |
| Future stored quotation with RM5 provider cost + RM2 Buffer | RM10.00 | RM7.00 | RM17.00 |
| Legacy order-level manual fee | RM20.00 | RM5.00 once | RM25.00 |

The RM38 fixture reconciles 800 delivery minor and 3800 total minor across saved breakdown,
WhatsApp, receipts, customer invoice, ticket addresses and sales. Five-day reporting reconciles
7800 merchandise + 900 delivery = 8700 minor without redistributing accepted trip fees.
Pending customer documents retain the same accepted total. Corrupt V2 totals fail closed.
Legacy metadata edits retain their saved fee/snapshot; attempted implicit V2 conversion rejects.

## Rollback compatibility

Actual isolated rollback commit: `a0d32e34c54ac91d02060897293b98a3b406d91f`, branch
`review/pos-delivery-phase1b-rollback`. Its only changes from a5eff88 disable all new-format writes
(including internal test opt-in) and update the corresponding application preservation fingerprint.
It retains saved V2 readers and payment guards. The rollback worktree is clean.

The corrected fake gateway implements createPayment and retrievePayment. Tests dynamically import
the actual rollback worktree, create versioned records using the implementation candidate, then
verify rollback reads/receipt/invoice/WhatsApp/report totals, payment-link revision rejection,
stale amount and stale saved-attempt revision rejection, concurrent idempotent settlement,
legacy saves, and rejection of both new V2 orders and V2 financial edits without mutation.
Dedicated emulator run: 6/6 tests passed, zero skips (five implementation integration tests +
one rollback certification scenario).

This certifies synthetic Phase 1B data/payment/document/report compatibility only. It is not a
Production release approval or an authorization to deploy this sibling rollback SHA. A future release
must establish an approved rollback/revert candidate satisfying then-current protected ancestry,
approved-SHA authority and environment review. Provider-path certification remains Phase 1C work.
No deployed V2 writes may be enabled on this evidence alone.

## Verification

Final immutable trusted regression run on implementation HEAD: PASSED with no skips.

| Suite | Passed | Failed |
| --- | ---: | ---: |
| All frontend/model tests (170 files) | 987 | 0 |
| All Functions tests (84 files) | 839 | 0 |
| Recipe Rules | 29 | 0 |
| Resume Import Rules | 2 | 0 |
| Chef Profile Rules | 21 | 0 |
| Personal Expenses Rules | 14 | 0 |
| Store Payment / Order Rules and integration | 82 | 0 |
| Dedicated transactional trip-charge + rollback scenarios | 6 | 0 |

The all-frontend run includes 574 POS model tests. The immutable capability contract passed
30 capabilities, 35/74 protected/discovered Functions, 31 routes, 14 Storage paths,
4 indexes and 3 Hosting rewrites. Additional Rules suites passed with zero failures/skips: Store Sets 5/5, Homepage Promotions
3/3, Business Entitlements 4/4. Total Rules/integration checks across the eight suites: 160/160.
TypeScript: passed after completing the typed five-day synthetic fixture.
Production-mode npm run build: passed with shape-valid synthetic Firebase/Stripe public settings;
normal environment validation and social-template preparation executed. No credentials or endpoints
were used. This is compilation evidence, not authenticated cloud/deployment preflight. Build-produced
tracked social shell was restored to its pre-build bytes; no generated artifact is in the change.
Existing large-chunk build warning remains non-blocking.
Git diff --check and protected-file unchanged checks passed.

Reproduction (all local, synthetic):

- Trusted external runBetaProtectedTests.mjs with trusted-root MiseChef-trusted-beta-gate-9c and this candidate-root.
- npm --prefix functions test; npm run test:store-payments:model; npm run lint.
- npm run test:store-sets:rules; npm run test:homepage-promotions:rules; npm run test:business-entitlements:rules.
- POS_TRIP_ROLLBACK_ROOT=<rollback-worktree> firebase emulators:exec --config firebase.rules-test.json --only firestore,storage --project demo-misechef-store-payment-rules 'node --import tsx --test tests/posTripChargesIntegration.test.mjs tests/posTripChargesRollback.test.mjs'.
- npm run build with synthetic, shape-valid public Firebase/Stripe values and deployment target production; no deploy command.

## Limits and recommendation

Browser/manual device acceptance was not performed: no browser-control tool is available.
This milestone certifies automated synthetic behavior, not a live provider/payment or cloud rollout.
Existing payment-link integration uses the existing Weekly POS boundary; the fixture marks its
synthetic order weeklyDayPos to exercise that interface. No new payment-link product flow was added.
Bookings, booking confirmation/idempotency integration and operational provider-cost changes remain
Phase 1C. Compact layout work remains Phase 2. Neither phase is started.
No migration/backfill was run and deployed legacy orders remain in their original format.
After verification: GO for Phase 1B review only; no deployment, Phase 1C or Phase 2 authorization.

## Commits

- b2c012796256ed12e9fda6160147a1f050d05060 Integrate isolated transactional trip pricing and payment consistency guards
- a5eff889e74831184a24e1d18f5ee377cd00a74d Complete isolated trip-charge drafts, quote validation and saved financial projections
- ecb9edcd716d5a6e24dc4a759d113a493f18a2e8 Verify Paste Order review, synthetic callable gating and rollback payment compatibility
- 47381f026f1eadd2c39a70a4069bdde7ca28789d Complete typed weekly financial reconciliation fixture

## Changed files against Phase 1A

- `functions/manualPosDraft.js`
- `functions/manualPosOrders.js`
- `functions/posDeliveryQuotes.js`
- `functions/posPasteDraft.js`
- `functions/posPasteDraft.test.js`
- `functions/posPasteOrder.js`
- `functions/posPasteOrder.test.js`
- `functions/posTripChargeDraft.js`
- `functions/posTripChargeDraft.test.js`
- `functions/posTripCharges.js`
- `functions/savedDeliveryPricing.js`
- `functions/storePayments.js`
- `functions/weeklyPosPaymentLink.js`
- `src/modules/business/dailySalesProjection.ts`
- `src/modules/store/ManualPosOrders.tsx`
- `src/modules/store/PasteOrderButton.tsx`
- `src/modules/store/manualWorkspaceLayout.test.tsx`
- `src/modules/store/pendingPaymentPresentation.test.tsx`
- `src/modules/store/posHeaderBrowserLayout.test.tsx`
- `src/modules/store/posOrderEntryModel.ts`
- `src/modules/store/posUiPreservation.test.ts`
- `src/modules/store/storeOrderBreakdown.ts`
- `src/modules/store/tripChargeFinancialOutputs.test.ts`
- `src/modules/store/types.ts`
- `tests/posTripChargesIntegration.test.mjs`
- `tests/posTripChargesRollback.test.mjs`
- `docs/qa/pos-delivery-phase1b/review.md` (this record).

## Final handoff

Implementation tests passed on 47381f026f1eadd2c39a70a4069bdde7ca28789d; only this review record
is added afterward. Both implementation and rollback worktrees were clean at handoff, and the
final review HEAD is reported in the completion message. No pushes or deployments were performed.
All work stops after Phase 1B pending explicit review/approval.

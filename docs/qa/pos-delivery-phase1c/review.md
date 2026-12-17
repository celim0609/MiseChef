# Phase 1C QA review record

Date: 2026-12-17 (Asia/Kuala_Lumpur).
Status: Phase 1C COMPLETE — GO for review only. No deployment or Phase 2 approval.
Recommendation after verification: GO for Phase 1C review only; no deployment or Phase 2 authorization.

## Baseline, scope and commits

Accepted baseline: `7337d53947bd2b7f15bdff853f07dcebae74b4f4`.
Final implementation HEAD: `aa223c594878f269fe366c0347a4a41950b22baf`.
The subsequent commit containing this record is the final review HEAD (documentation only).
Branch: `feat/pos-delivery-phase1a`, original isolated worktree.
The implementation scope and initial clean baseline were recorded before coding in implementation-scope.md.
A subsequent one-line enclosing Order-details guard removal was necessary to reach the existing controls.
No layout/CSS redesign, new page, order type, automatic booking or replacement confirmation flow.

- 62372717b0f43ec515d7305b4f93fc6d3c2d98b2 Enforce per-trip provider eligibility and revalidate confirmed submissions transactionally
- be783bdf361cc9da47b7b7c96f9e2a0c030e0f6f Expose existing booking review for eligible Manual POS delivery trips
- b43671d83e942a60c2fcb19588f4b657817e1636 Certify per-trip mixed-order isolation and operational rollback recovery with fake providers
- f955a6f24771bb9a4b5d777020f9840f6a57579c Retain legacy saved pickup and first-quotation service context
- 5ac686e2d33fec16f55e13781484251731e31964 Revalidate operational quote expiry before persisting its preview
- aa223c594878f269fe366c0347a4a41950b22baf Remove enclosing Manual Order booking exclusion without changing Order details layout

## Existing failure and resulting behavior

Existing merchant preview readiness, the booking component, its action and an enclosing Order-details
section all excluded manualOrder. Manual POS saves also lacked the pickup/service snapshot consumed
by normal operational dispatch. Removing only one exclusion would leave either the interface hidden
or the backend unable to resolve safe pickup details.

The existing preview/explicit-confirm/transactional-claim path is reused. Booking eligibility never
uses Manual Order status as a grant or exclusion. Explicit Store-arranged trips without a saved
operational pickup/service context use the authenticated Store configuration, resolved on the server.
Existing legacy saved pickup and first-quotation service context are retained, not replaced with
current settings. A minimal bookingContext is saved under that trip operation for environment-safe
recovery. It contains operational pickup/service/environment/timezone, not financial pricing.

New quotes use current eligible context. Existing bookings are refreshed, reconciled or cancelled
using saved context even if Store settings subsequently change; elapsed time does not prevent recovery.
No existing booking is cancelled, reassigned or resubmitted merely because details/settings change.
Per-trip context and dispatch metadata never overwrite accepted customer delivery charges.

## Server eligibility matrix

| Trip / state | Operational quotation | New booking |
| --- | --- | --- |
| Future Store-arranged, paid, Ready, valid details, Owner/Manager | Allow | Only after valid reviewed quotation + explicit confirmation |
| Same eligibility with explicit RM0 customer charge | Allow | Allow independently of customer charge |
| Pickup | Reject | Reject |
| Customer-arranged delivery | Reject | Reject |
| Past date or elapsed current-day time | Reject | Reject |
| Current-day time still in future | Allow with all other conditions | Allow with all other conditions |
| Missing/unresolved V2 arrangement, missing pin/contact/service | Reject | Reject |
| Unauthorized/revoked role | Reject | Reject |
| Unpaid, not Ready, completed/cancelled/deleted/audit/external/group/test-payment | Reject | Reject |
| Invalid/expired/mismatched quote or changed revision/details | Refresh/review required | Reject |
| Creating, created, uncertain, cancel-requested or terminal booking | No replacement quote | Repeat confirmation returns existing state; never resubmits |
| Existing booking after its slot elapsed or Store configuration changed | No automatic replacement | Recovery/cancellation of existing ID remains available |

Legacy non-Manual orders retain their existing trusted saved delivery context when arrangement is
not explicitly recorded. New V2 trips require an explicit Store arrangement and a matching accepted
trip binding. Draft POS fee estimation remains a pre-payment pricing operation: only its eligible
future Store trips are quoted, and an all-ineligible request now rejects without quote writes/calls.
Operational booking preview of a saved order requires paid/Ready as shown above.

## Revalidation and concurrency

Owner/Manager authority is checked on the server and inside transactions. Context, paid/Ready state,
completion/cancellation/review flags, environment, trip identity, delivery details, configured timezone,
accepted pricing integrity/revision and quotation confirmation are checked at preview, claim and
immediately before submission. The provider quote is retrieved and checked for identity, exact fee,
service, expiry and unchanged stop IDs/coordinates/addresses. A quote expiring while preview
persistence waits rejects without a usable preview or booking.

Fingerprinting binds the trip, resolved route/contacts, timezone, environment, revision, payment and
accepted pricing. Changing dates, address, session, requested time, recipient, accepted revision or
context invalidates incompatible previews. The dispatch attempt must still own the creating claim
when submission intent is persisted. Valid paid-edit paths already block active/uncertain bookings.

Submission intent precedes the provider call. A post-submission timeout remains outcome_unknown;
repeated confirmation cannot resubmit, and reconciliation requires existing proof/booking identity.
Existing wallet-rejection unlock, cancellation, provider-terminal and recovery safeguards are retained.
Independent trip paths are updated using field paths; one failure does not overwrite another trip.

Store schedule conversion uses the configured timezone (Asia/Kuala_Lumpur for GG Grab&Go).
Provider UTC scheduleAt uses that same conversion. Server calendar and exact-time validation reject
invalid dates/times. Pure tests also distinguish the same wall time in Malaysia and New York.

## Pricing and financial reconciliation

The existing bookingPricing Buffer/Maximum Extra Cost formula is byte-for-byte pinned against
Phase 1B; it was not redefined. Saved per-trip baselines and collected Buffer remain authoritative,
so subsequent Store policy edits cannot change the accepted protection policy.

| Fixture | Accepted customer amount | Provider operation | Result |
| --- | ---: | --- | --- |
| Two meals, one future trip | RM0 delivery; RM20 order | Quote RM5, explicit confirmation, five concurrent confirmations + retry | One booking; RM20/2000 minor unchanged |
| Mixed past, elapsed and three future trips; multiple addresses and same-address sessions | RM0 delivery; RM100 order | A succeeds, B times out, C succeeds | A/C created, B locked uncertain; charges/revisions unchanged |
| Saved quote baseline RM5, collected Buffer RM2, Maximum Extra Cost RM5 | RM7 delivery; RM27 order | Operational quote RM12 | Exact boundary allowed; customer still RM7/2700 total minor |
| Same saved policy | RM7 delivery; RM27 order | Operational quote RM12.01 | Blocked; zero bookings, no financial changes |
| Manual RM0 charge with operational re-quote RM5 -> RM8 | RM0 delivery; RM20 order | Old preview rejects, reviewed new preview books | Customer amount/payment unchanged |
| Legacy saved pickup + firstQuote service | Existing accepted total | Operational resolution | Saved pickup retained; no implicit context reassignment |

For manual customer charges without an accepted provider-cost baseline, the existing formula has no
baseline comparison; the exact operational quote, displayed store subsidy/surplus and explicit Owner/
Manager review remain required. No new baseline or price-protection formula is invented. A provider
price change requires fresh explicit review and never changes the customer amount automatically.

Financial fields checked before/after quoting, booking, failed booking, re-quotation, recovery and
cancellation: total, totals, payment, deliveryPricingSnapshot, manualOrder, items and fulfilments.
Actual provider costs remain in per-trip providerOrder/dispatch data. Provider lifecycle may update
completion state, not customer financial acceptance. Full frontend regression includes Phase 1B
WhatsApp/receipt/customer invoice/ticket/sales reconciliation fixtures (RM38 and weekly RM87).
No unrelated Invoice V4 or financial projection implementation was changed in Phase 1C.

## Rollback certification

Preserved exactly: `a0d32e34c54ac91d02060897293b98a3b406d91f`.
Its worktree and commits were not modified. Verification demonstrates it retains canonical/operational
data without mutation but cannot recover a new production-labelled Manual POS booking with only
per-trip context. It must not be represented as an operationally certified rollback for Phase 1C.

Separate compatibility candidate: `f05d6c810702b028719bae901027f173f4af4fd0`,
branch `review/pos-delivery-phase1c-rollback`, separate isolated worktree. It retains the operational
context reader and existing recovery/cancellation plus Phase 1B financial/payment readers. It rejects
all new V2 pricing writes (even isolated test opt-in) and new V2 booking previews/claims. Existing V2
confirmation retries return the saved result. Legacy compatible operations remain available.

Tests dynamically import that committed build. In a demo emulator using a production-labelled FAKE
provider (no credentials or network provider calls), both known and uncertain bookings survive:
- saved state unchanged on duplicate confirmation;
- reconciliation attaches only a matching existing booking;
- refresh/cancellation work after Store enablement/environment edits using saved context;
- no replacement submission or customer financial change;
- V2 new-write and new-booking rejection;
- payment-link revision/amount validation and idempotent settlement from the Phase 1B rollback suite;
- receipts/customer invoice/WhatsApp/report totals and legacy saves remain compatible.

This is synthetic compatibility certification, not approval to deploy a sibling rollback SHA.
Any future rollback/revert release must separately satisfy protected ancestry, exact approved-SHA
authority and environment review. The original a0d32e3 remains preserved as requested.

## Automated verification

Final immutable trusted regression on implementation HEAD: PASSED, zero failures/skips.

| Suite | Passed |
| --- | ---: |
| All frontend/model tests (171 files; includes 575 POS tests) | 988 |
| All Functions tests (85 files) | 845 |
| Recipe Rules | 29 |
| Resume Import Rules | 2 |
| Chef Profile Rules | 21 |
| Personal Expenses Rules | 14 |
| Store Payment / Order Rules and integration | 82 |
| Additional Store Sets / Homepage Promotions / Business Entitlements Rules | 5 / 3 / 4 |
| Focused financial/provider/rollback integration | 18 |

Rules/integration suites total 160 checks, plus 18 dedicated scenario tests. The immutable
capability contract passed without modification: 30 capabilities, 35/74 protected/discovered
Functions, 31 routes, 14 Storage paths, 4 indexes and 3 Hosting rewrites.
Focused final Functions run: 845/845 passed, zero skips.
Focused POS frontend/model run: 575/575 passed, zero skips.
Combined emulator integration/rollback run: 18/18 passed, zero skips:
5 Phase 1B transaction/payment tests + 1 financial rollback scenario + 10 Phase 1C operational
scenarios + 2 operational rollback certification scenarios. All use fake providers/synthetic data.
Additional Rules: Store Sets 5/5, Homepage Promotions 3/3, Business Entitlements 4/4 passed.
TypeScript: passed. Git diff/whitespace and protected unchanged-file checks: passed.
Production-mode npm run build: passed with shape-valid synthetic public Firebase/Stripe settings,
normal validation and social-template preparation. Build-time compilation is not authenticated
cloud configuration verification. No cloud/provider endpoints were invoked. The generated tracked
social shell was restored to its pre-build bytes. Existing large-chunk warning is non-blocking.

Reproduce locally:

- External immutable runBetaProtectedTests.mjs from MiseChef-trusted-beta-gate-9c with trusted-root/candidate-root.
- npm --prefix functions test; npm run test:store-payments:model; npm run lint.
- npm run test:store-sets:rules; npm run test:homepage-promotions:rules; npm run test:business-entitlements:rules.
- Set POS_TRIP_OPERATIONAL_ROLLBACK_ROOT and POS_TRIP_ROLLBACK_ROOT to the Phase 1C compatibility
  worktree and POS_TRIP_PREVIOUS_ROLLBACK_ROOT to the preserved Phase 1B rollback. Run firebase
  emulators:exec --config firebase.rules-test.json --only firestore,storage --project
  demo-misechef-store-payment-rules with node --import tsx --test for
  tests/posTripChargesIntegration.test.mjs, tests/posTripChargesRollback.test.mjs,
  tests/providerTripSafetyIntegration.test.mjs, tests/providerTripRollback.test.mjs.
- npm run build with synthetic, shape-valid public Firebase/Stripe settings, production mode and
  both browser development flags false. Never run deployment as part of these checks.

## Restrictions and remaining release gates

No Beta/Production deployment, push, live provider booking, live payment, migration/backfill or
Production History work. No Rules, indexes, release scripts/workflows, Functions entrypoint or
Invoice V4 changes. Existing protected production/Beta worktrees remain untouched.
Phase 1B persistence gates are unchanged: deployed new-format pricing writes remain disabled;
only explicit local emulator + demo-project development/test opt-in can write V2 pricing.
No data migration is performed by reads. No Phase 2 work has begun.

Browser/mobile acceptance and authenticated real-environment configuration verification are still
mandatory outstanding release gates. This work does not certify real Lalamove credentials, wallet,
webhooks or cloud deployment configuration, and never uses a live operation to prove behavior.
A new operationally compatible rollback candidate must be explicitly approved for any future release.

## Changed files against the accepted Phase 1B baseline

- `docs/qa/pos-delivery-phase1c/implementation-scope.md`
- `functions/posDeliveryQuotes.js`
- `functions/posDeliveryQuotes.test.js`
- `functions/providerTripEligibility.js`
- `functions/providerTripEligibility.test.js`
- `functions/storeDelivery.js`
- `functions/storeDelivery.test.js`
- `functions/storeManualDelivery.js`
- `src/modules/store/DeliveryDispatchAction.tsx`
- `src/modules/store/ManualDeliveryBooking.tsx`
- `src/modules/store/StoreOrdersPanel.tsx`
- `src/modules/store/posUiPreservation.test.ts`
- `src/modules/store/providerTripBooking.test.tsx`
- `src/modules/store/services/deliveryService.ts`
- `src/modules/store/types.ts`
- `tests/fixtures/providerTripFixture.mjs`
- `tests/providerTripRollback.test.mjs`
- `tests/providerTripSafetyIntegration.test.mjs`
- `docs/qa/pos-delivery-phase1c/review.md` (this record).

## Final handoff

Application source is committed at aa223c594878f269fe366c0347a4a41950b22baf. Only this QA
record is added after the final checks. Main, preserved Phase 1B rollback and Phase 1C compatibility
rollback worktrees are clean at handoff. The completion message identifies the final QA commit SHA.
No push or deployment occurred. Stop after Phase 1C and await explicit review before Phase 2.

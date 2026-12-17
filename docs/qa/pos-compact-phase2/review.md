# Phase 2 Compact POS QA review

Date: 2026-12-17 (Asia/Kuala_Lumpur).
Status: COMPLETE — GO for Beta acceptance review; no deployment authorized/performed.

Accepted Phase 1C baseline: `028355c0c83c3c6dfd7071e6a1e9db767f7e5563`.
Implementation/screenshot commit: `b226c9dd2be3ed01945ed45319da39eb6240c974`.
The following QA-only commit is the final milestone HEAD reported in the completion message.
Branch/worktree: existing isolated feat/pos-delivery-phase1a checkout. Initial tree was clean.

## Delivered UI

- One main page scroll: remove cart and cart-item max-height/overflow containers. Native form
  controls and the pre-existing Paste Order/payment interfaces retain their normal behavior.
- Wider desktop cart: measured 966.79 px versus 382.21 px customer/product panel at 1440×1000.
- Compact customer fields and addresses; optional compact address textarea fits its content on
  value, width and disclosure changes. Existing Places search, abort/generation checks, address
  edits, selected pin and provider validation are unchanged; non-Manual callers retain defaults.
- Compact cart item quantity/price/settings, then visible daily meal rows. Weekly meal options,
  standard product options and set choices expand within the relevant day. Native fragment links
  open the existing fulfilment editor without another page or confirmation.
- Trip addresses/times and customer fee inputs sit directly under each service day. Multiple
  same-day trips remain separate. Unset is labelled Unset/unresolved; explicit RM0 remains valid.
  Apply fee to all days uses the unchanged amount-only manual-charge handler.
- Promotions and manual discounts are collapsed by default, preserve applied values, and show
  the discount in their summary. Existing pricing errors and authorization stay enforced.
- Sticky checkout summary keeps grand total and the original pending-save action visible on
  desktop/mobile, including safe-area padding. Saving still creates Pending Payment.
- Imported fees appear as readable order/trip evidence instead of raw JSON. Existing extraction,
  ambiguous-method correction and fee-allocation review remain unchanged; no extra approval step.

Weekly rows with incomplete required options keep every service day visible/editable. The new
manualDisplayDays helper adds only missing display entries with null amounts; it never computes
new pricing, changes selected dates, modifies previews or invents zero-priced meals. Save and
pricing still use the original preview/authoritative server path.

## Preserved Phase 1 safeguards

No changes to functions/, services/, financial/business projections, payment links, provider
eligibility, quotation/booking code, Rules, indexes, release scripts/workflows, entrypoints,
Invoice V4 or Production History. Deployed V2 persistence and its browser development gates are
unchanged. No migration/backfill or historical record rewriting.

All original Manual POS input/action handler fingerprints remain unchanged. The only structural
normalization in the handler pin excludes the additional native busy-disabled daily fieldset.
A separate render test verifies that new busy lock and retained regular option IDs. Browser
verification observed all 12 moved daily controls disabled while a synthetic save was pending.
The pending-payment/confirmation source guards remain pinned. Only the explicitly changed Manual
UI/CSS presentation fingerprints were updated; external protected release safeguards were untouched.

## Desktop/mobile evidence

Screenshots are the actual ManualPosOrders component and source styles with local synthetic fake
services, not a redesign mock-up and not an authenticated Beta/Production session. The fixture
server binds only 127.0.0.1 and CSP blocks external connections. No live credentials/providers or
payment operations are available. Unrelated saved-order actions are stubbed, while the Manual
editor, Paste Order, address picker, option selection and discount components run their source.

- Desktop: [desktop-cart.jpg](desktop-cart.jpg), CSS viewport 1440×1000.
- Mobile: [mobile-delivery.jpg](mobile-delivery.jpg), CSS viewport 390×844, positioned on the day
  with two addresses/trips and independent RM5/RM8 fees.
- Additional responsive checks: 320×760 and 768×1024.
- At every tested width, document scrollWidth equalled clientWidth and no nested editor scroller
  was detected. Checkout remained visible while navigating/scrolling through the daily editor.
- Metrics, fee labels/values and interaction results: [browser-evidence.json](browser-evidence.json).

The screenshot runtime outputs JPEGs scaled to its content surface. The reported viewport sizes
are the browser CSS viewport settings; image raster dimensions may differ proportionally.

## Interaction and financial checks

| Local UI scenario | Observed result |
| --- | --- |
| Unresolved delivery charges | Save disabled; delivery completion requested |
| Apply RM5 to all six trips | RM77 merchandise + RM30 delivery = RM107 |
| Explicit Monday RM0, Thursday second trip RM8 | Fees [0,5,5,5,8,5], RM28 delivery; total RM105 |
| Standard modifier RM1 × two soups | Adds RM2 to merchandise, not to trip charges; clearing restores total |
| Wednesday weekly add-on RM2 | Merchandise becomes RM79; trip fees remain RM28 |
| 10% manual discount | RM7.90 off merchandise only; final RM99.10 |
| Collapse promotions | Discount remains applied and visible in summary |
| Native jump-to-edit | Existing item fulfilment disclosure opens; no new action/confirmation |
| Busy save | 12 daily controls locked; one synthetic pending save, no payment confirmation |
| Saved summary | Merchandise RM79, discount RM7.90, delivery RM28, final payable RM99.10; Pending Payment |
| Paste Order | Ambiguous delivery requires explicit choice; RM5 order fee and RM0 trip extraction retained |
| Imported fee allocation | Resolve one RM5 customer fee and review allocation; RM12 + RM5 = RM17, counted once |

These UI saves use fake services. Actual server-authoritative transaction, financial-output,
payment-link, concurrency and provider safety behavior is verified separately by the unchanged
Phase 1 integration/rollback suites. Daily meal amounts retain the existing planning allocation;
this layout milestone does not change weekly price or discount allocation rules.

## Automated results

| Check | Passed | Failed / skipped in final run |
| --- | ---: | ---: |
| Full frontend/model suite (includes 578 POS tests) | 991 | 0 / 0 |
| Functions | 845 | 0 / 0 |
| Recipe Rules | 29 | 0 / 0 |
| Resume Import Rules | 2 | 0 / 0 |
| Chef Profile Rules | 21 | 0 / 0 |
| Personal Expenses Rules | 14 | 0 / 0 |
| Store Payment / Order Rules + integration | 82 | 0 / 0 |
| Store Sets / Homepage / Business Entitlement Rules | 5 / 3 / 4 | 0 / 0 |
| Supplemental authoritative trip/payment/provider/rollback scenarios | 18 | 0 / 0 |

Rules suites total 160 checks, plus 18 supplemental scenarios. Full protected checks ran via the
unchanged external MiseChef-trusted-beta-gate-9c runner. TypeScript, production-mode npm run build
and git diff --check passed. Build used shape-valid synthetic Firebase/Stripe public configuration;
it did not verify real environment credentials. The existing large-chunk warning is non-blocking.
The build-generated tracked social shell was restored to its original bytes and is not in the diff.

One initial supplemental run with test files executing concurrently failed with Firestore emulator
`INVALID_ARGUMENT: Transaction is invalid or closed` in the unchanged rollback payment query.
The isolated rerun used --test-concurrency=1 for file-level isolation and passed all 18 cases.
All concurrent requests/assertions inside each test remained enabled, including duplicate booking
confirmation, stale/conflicting saves and idempotent payment settlement. No tests were skipped,
assertions removed, release safeguards changed or backend code patched. This is recorded as an
emulator-run limitation; the passing isolated replay is not a claim of a backend defect fix.

## Rollbacks, isolation and Beta handoff

Preserved unchanged and clean:
- Phase 1B compatibility candidate: a0d32e34c54ac91d02060897293b98a3b406d91f.
- Booking-compatible candidate: f05d6c810702b028719bae901027f173f4af4fd0.

The newer booking-compatible candidate still requires separate release approval. Phase 1C's
operational compatibility limitations of the older candidate remain as documented; Phase 2
introduces no new pricing schema or booking state. Both were retained without reset/overwrite.

No Beta/Production deployment, cloud data mutation, live provider/payment operation, shared Beta
change or unrelated Invoice V4 work. The new-format deployed write gates remain disabled.
Screenshots/fixtures certify local usability; authenticated Beta acceptance and real-environment
configuration/release authority checks remain outstanding. An approved isolated Beta route and any
necessary gated enablement must be reviewed before deployment; do not overwrite shared Beta or
bypass its ancestry safeguards. This milestone stops at a reviewable Beta-acceptance candidate.

Reproduction:
- node tests/fixtures/compactPosReview.mjs (local synthetic UI only), then use the supported browser
  at http://127.0.0.1:4317/ with desktop/mobile viewports. All outbound services are fake/blocked.
- External trusted runBetaProtectedTests.mjs with this candidate-root and immutable trusted-root.
- npm run test:store-payments:model; npm --prefix functions test; npm run lint.
- For supplemental emulator tests set POS_TRIP_OPERATIONAL_ROLLBACK_ROOT and POS_TRIP_ROLLBACK_ROOT
  to the f05d6c8 worktree and POS_TRIP_PREVIOUS_ROLLBACK_ROOT to the a0d32e3 worktree. Run the four
  existing trip-charge/payment/provider/rollback integration files using node --import tsx --test
  --test-concurrency=1 inside firebase emulators:exec --config firebase.rules-test.json --only
  firestore,storage --project demo-misechef-store-payment-rules.
- npm run test:store-sets:rules; npm run test:homepage-promotions:rules; npm run test:business-entitlements:rules.
- npm run build with synthetic public configuration; never deploy as part of this verification.

## Changed files against Phase 1C

- `docs/qa/pos-compact-phase2/browser-evidence.json`
- `docs/qa/pos-compact-phase2/desktop-cart.jpg`
- `docs/qa/pos-compact-phase2/mobile-delivery.jpg`
- `docs/qa/pos-compact-phase2/scope.md`
- `src/modules/store/ManualPosOrders.tsx`
- `src/modules/store/PosAddressPicker.tsx`
- `src/modules/store/compactManualPos.test.tsx`
- `src/modules/store/manualPosLayoutModel.test.ts`
- `src/modules/store/manualPosLayoutModel.ts`
- `src/modules/store/manualWorkspaceLayout.test.tsx`
- `src/modules/store/posHeaderBrowserLayout.test.tsx`
- `src/modules/store/posRefinement.css`
- `tests/fixtures/compactPosReview.mjs`
- `docs/qa/pos-compact-phase2/review.md` (this record).

# Lunch Group Delivery — local acceptance candidate

> Historical candidate report. The [final consolidated refinement report](../lunch-group-refinement/README.md) supersedes its UX and environment-verification status.

This candidate extends the existing `deliveryGroups` and `groupDeliveryReservations` collections, the existing Store and Weekly Plans UI, the existing cart, and POS Group Delivery. It is isolated from deployed environments. It is **not yet approved for Production activation**.

## Baseline and candidate

- Branch: `feat/lunch-group-delivery-final`.
- Worktree: `/Users/celim/Documents/New project/MiseChef-lunch-group-delivery`.
- Verified live Production source commit: `bd4ec7b13fb1a06c864f61909aa9f631e1fbc469`.
- Verified source tree: `8d410f37a7deb45b18b186406391f768f1487fca` (matches the local Git tree).
- Production manifest was checked again after implementation and remained unchanged. See [production-baseline.json](production-baseline.json).
- Candidate SHA: run `git rev-parse HEAD` in this worktree; the delivery message also records the exact commit.
- [Complete changed-file list](changed-files.txt).
- No push, release, deployment, real payment, live provider booking, Production data write, or Shared Beta change was performed.

## Open the interactive preview

[Customer acceptance preview](http://127.0.0.1:4310/) · [Merchant POS](http://127.0.0.1:4310/merchant)

The preview is running against Firestore Emulator on `127.0.0.1:8187`, project `demo-misechef-lunch-acceptance`. It binds only to loopback and uses a synthetic quotation provider, synthetic Places results, synthetic identities, and a clearly nonpayable sample QR.

Choose Alice, Bob or Carol for a customer; choose Owner for the merchant. These are fixture identities, not an alternative login mechanism for the real application. The customer link opens the existing `PublicStorePage`, its existing lunch and weekly components, and its existing cart. The preview shell only supplies fixture navigation and identity selection.

Three initial examples are supplied: Same Address single day, Nearby Addresses single day, and a five-day Weekly Lunch Group. The Same Address example has already been taken through paid confirmation and final reconciliation during browser QA. The weekly and nearby examples contain the synthetic reservations made during QA. Create more groups in Merchant POS or use the remaining fixture identities to explore.

To restart, install the root and Functions dependencies with the existing lockfiles, start an isolated Firestore Emulator, then run:

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8187 npm run preview:lunch
```

An example emulator command, using the already installed official Firebase emulator JAR:

```sh
java -jar /Users/celim/.cache/firebase/emulators/cloud-firestore-emulator-v1.21.0.jar \
  --host 127.0.0.1 --port 8187 \
  --project_id demo-misechef-lunch-acceptance --rules firestore.rules
```

The preview refuses to start without a loopback emulator. Its receipt bytes are held in server memory and reset on server restart; Firestore fixture state lasts for the emulator session. Use synthetic images only.

## Implemented behavior

- Merchant configuration supports Same Address and Nearby Addresses, single day and Monday–Friday groups, shared destination or radius center, windows and deadlines, daily capacity, an explicit main-lunch allowlist, meal/address thresholds, optional same-address fixed charges, and a total merchant subsidy cap across all service dates.
- Customer ordering uses the existing catalogue, Weekly Plan selections, option/exchange validators, weekly price calculation and cart. Group context scopes the existing cart draft and filters its visible catalogue to eligible main lunches. Ordinary Store ordering remains available without group context. Main portions come only from the merchant's explicit allowlist; attached options do not add portions.
- A five-day package preserves its existing discounted price, creates one reservation, and contributes portions to each date separately. Its combined subtotal is attributed deterministically across service dates. Purchased weekly meal and option snapshots reuse the existing Weekly Plan snapshot helpers.
- Joining persists Pending reservation data only. It creates no order, payment record, kitchen ticket or delivery booking.
- Nearby addresses are resolved on the server and checked against the configured radius. A destination is the exact resolved pin plus normalized unit/collection point. Distinct units remain separate destinations. Same Address uses the configured destination for every participant.
- Quotes are genuine multi-stop-shaped requests containing kitchen pickup and distinct destinations. Routes are split at the existing helper's 15-customer-stop boundary; each trip receives its own quotation. No independent per-destination cost estimates are added together to simulate a route.
- Provider response coordinates, stops, service, currency, amount and expiry are checked. Quotes are bound to the relevant destination set and Store delivery configuration. Browser debounce, the existing per-user rate limit, a shared group lease, and cache reuse bound calls. Each weekly service date keeps separate quotes and reconciliation.
- All financial allocation uses integer minor units. Same Address divides the route customer charge among separate participants; Nearby divides among destinations, then participants at each destination. Remainders follow sorted stable keys.
- Owner/Manager closure and scheduled cutoff processing validate prices and routes, apply date-specific thresholds, enforce the aggregate subsidy cap and persist financial snapshots. Only then is payment enabled. Subsequent cancellations, expiry, replacement or provider cost changes never increase previously finalized payable amounts.
- Payment uses the merchant's configured bank/Touch ’n Go/DuitNow QR. Upload changes a reservation to Payment Review only. Confirmation requires Owner/Manager authority, explicit verification of actual funds and a unique transfer reference. It atomically creates one paid Store order, reuses the shared manual approval transition and collision-safe Store order references, claims evidence/transfer identifiers and writes the existing payment timeline. Concurrent/repeated confirmation returns the same order.
- Paid orders retain the existing Group Delivery preparation hold until final reconciliation. Only paid, unrefunded, uncancelled, correctly bound Store orders are released. The existing POS operational-eligibility check continues to enforce `groupDelivery.releasedAt`.
- Expiry applies only to Awaiting Payment, preserving submitted receipts under review. No-show audit entries use the verified customer identity and phone. Normal pre-cutoff cancellation produces no no-show. Group restrictions are audited and do not affect ordinary Store purchases.
- After closure, ordinary joins are stopped. Only capacity actually released from the finalized reservation set becomes available for replacements. Replacement charges require refreshed routes and subsidy validation; existing snapshots remain unchanged.
- Merchant exceptions cover receipt disputes, cancellation of unpaid reservations, explicit payment-window extension, and explicit subsidy-cap increases with reasons. Deadline extensions are separate audited metadata; accepted financial amounts are retained. Audit/no-show history is available in More.
- Customer status projections contain only aggregates and the authorized customer's own reservation. Private group documents, audit, restrictions and evidence are inaccessible through direct client Firestore reads/writes. Receipt viewing is manager-authorized and uses a short-lived private URL.
- Sharing supports the original group link, WhatsApp and downloadable group QR. The QR payment screen also supports Save QR and receipt upload.
- Finalization requires all pending/payment-review/exception cases to be resolved, at least one paid order, valid paid-route quotations, and acceptable subsidy. It records **externally arranged delivery**; it never calls a delivery-booking API.

## Verification

All commands below passed with no skipped tests.

| Check | Result | Evidence |
| --- | --- | --- |
| Functions suite, including 8 dedicated lunch-domain tests | 1,003 passed | [functions-tests.txt](functions-tests.txt) |
| Store/payment/client model regressions | 607 passed | [store-tests.txt](store-tests.txt) |
| New Firestore Emulator integration and Rules tests | 18 passed | [integration-tests.txt](integration-tests.txt) |
| Dedicated lunch-domain invocation (already included in Functions count) | 8 passed | [unit-tests.txt](unit-tests.txt) |
| TypeScript | Passed | [typecheck.txt](typecheck.txt) |
| Local Vite build in development mode | Passed | [build.txt](build.txt) |
| Whitespace and patch checks | `git diff --check` passed | Git |

Total distinct suite executions counted above: **1,628 passing tests**, excluding the repeated dedicated eight-test invocation.

Integration coverage includes concurrent capacity races; idempotent reservation and payment confirmation; private projections; verified-phone restrictions; stale/changed quotations; distinct-stop grouping; multiple bounded trips; exact allocation; immutable payable amounts; genuine replacement capacity; expiry versus protected review; disputed/late evidence; scheduled closure; weekly combined payment and five-date fulfilment; subsidy shortfalls; zero-paid delivery rejection; and direct Firestore access denials. Production/Shared Beta requests and client attempts to spoof manager, customer identity or scheduler authority are rejected.

The unchanged protected `functions/index.js` and other pinned financial/delivery/permission files pass the existing preservation test. New candidate exports live in their own endpoint module and register no callable or scheduler on Production or Shared Beta.

Browser QA observed:

1. Same Address: original group link → existing Store menu → existing cart → Pending reservation with no payment.
2. Owner closure: final meal subtotal, delivery and total appeared only after closure.
3. Customer Save QR downloaded a PNG. A synthetic image upload changed the state to Payment Review, with no automatic Paid transition.
4. Merchant explicit funds confirmation changed the participant to Paid; separate explicit reconciliation changed the group to Delivery finalized.
5. Weekly: existing five-day menu showed MYR 64.50 original, MYR 9.50 discount and MYR 55.00 package price. One cart submission produced one reservation and one portion on each of five dates.
6. Nearby: server-backed synthetic address search and selection in the existing cart produced Pending reservation and exactly one distinct destination.
7. Customer and merchant screens were inspected at a 390 × 844 viewport. No horizontal overflow was observed; the temporary viewport override was reset. The cart summary is compact, and ordinary pickup/payment controls are hidden during group reservation.

## Remaining limitations and release work

- **Activation remains emulator-only.** This is a working local acceptance candidate, not a claim of Production readiness. The real application keeps its existing Production/Beta entry safeguards. A separately reviewed activation change and protected release validation are required before a final Production release.
- **Live Lalamove quotation and booking are untested.** The candidate exercises the real route-building/validation contract with a fake provider. The existing Group Delivery route helper remains Sandbox-only. Retain external delivery arrangement until real provider environment, permissions, quotations, Buffer/Maximum Extra Cost and booking safeguards pass their existing protected release checks. No booking shortcut is implemented.
- **Real login/phone linking and durable receipt Storage are not live-tested.** Joining requires the authoritative Firebase verified-phone claim. The local preview uses fixture claims and in-memory receipt bytes. The callable adapter preserves authenticated identities and private bucket interfaces; real account and Storage acceptance remains a release prerequisite.
- Main-lunch classification is an explicit merchant allowlist, consistent with the existing pilot; it does not infer eligibility from product names. Merchants must select main lunches only. Group reservations use existing base/option and Weekly Plan pricing; member promotion-code entry is not added to this reservation lifecycle. Normal Store promotions and checkout are unchanged.
- Operational bounds are 80 participants per service date, five dates per weekly group, 15 destinations per quoted trip, 50 groups in the compact list, and 100 active groups per scheduler batch. Larger merchant installations need paginated scheduling/listing before activation at that scale.
- The local build reports the existing large-bundle warning. It is not a build failure.

Do not deploy this candidate without explicit final Production approval and completion of the release work above.

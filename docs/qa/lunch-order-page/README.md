# Group Delivery — customer order clarity acceptance

This report supersedes the customer order-page portion of [the prior UX/payment report](../lunch-group-refinement/README.md). That report remains the record for the completed Create Group refinement and the separate Auth/Storage export/import restart verification. All completed changes are retained.

## Candidate and interactive preview

- Parent: `9b159aae3336cd691b8bb80ace6de0e114fcd5e6`, descended from the requested `606fa5e2d534d4c270667007b8c1d2d9c4129f41`.
- Branch: `feat/lunch-group-delivery-final`. The final delivery message records the candidate SHA; `git rev-parse HEAD` returns it.
- [Customer acceptance preview](http://127.0.0.1:4310/) · [Merchant POS](http://127.0.0.1:4310/merchant).
- [Changed files](changed-files.txt).

The preview binds only to loopback. Its project is `demo-misechef-lunch-refinement`, with Firestore `127.0.0.1:8187`, Auth `127.0.0.1:9097` and private Storage `127.0.0.1:9297`. Only synthetic identities, addresses, QR codes, receipts and provider responses are used.

## Delivered behavior

The existing group URL now shows one prominent customer-friendly status and next action, followed by four visible sections, without disclosure controls:

1. **Delivery Details:** own service dates, window in Malaysia time, delivery type and the customer's saved destination. A nearby group's center is never substituted for a customer's address.
2. **Your Order:** saved thumbnails, meal names, quantities, options, add-ons, exchanges and notes. Weekly meals are grouped by service date.
3. **Group Summary:** group name, open progress and free-delivery target, estimated delivery while open, and reserved/paid results with accepted charges after closure. Technical quotation IDs, expiry warnings and provider costs are absent from the customer page.
4. **Payment Summary:** saved meal subtotal, saved Weekly Lunch discount when applicable, delivery charge for each own date, and a clearly estimated, finalized or paid total. Awaiting Payment reuses the Store's configured merchant QR and existing Save QR/receipt upload flow. Review prevents repeat-payment prompts. Paid includes the confirmed order reference.

The main states are Reservation Confirmed, Awaiting Payment, Payment Under Review, Order Confirmed — Fully Paid, and Reservation Expired. Expired payment deadlines hide payment controls, including before the scheduled expiry worker updates the reservation. Submitted receipts retain their review protection.

Sharing/join actions appear only when the existing reservation or replacement rules allow participation and capacity exists. Permanently closed groups have no invitation actions. No new payment method, link, automatic charge/refund, automatic confirmation or delivery booking was added.

The server change is a read-only projection of the authorized customer's existing reservation snapshots plus invitation availability. It does not consult the current catalogue or modify pricing, accepted financial snapshots, payment confirmation, expiry, replacement capacity, customer restrictions, provider calls or delivery reconciliation. Other customers' addresses, phones and receipt evidence are not included in the new projection.

## Consolidated results

All tests passed, with no skipped tests. Evidence logs have trailing whitespace normalized; expected Rules-denial messages are retained.

| Check | Result | Evidence |
| --- | --- | --- |
| Functions/domain, including 3 new projection/participation tests | 1,011 passed | [functions-tests.txt](functions-tests.txt) |
| Store/payment/client regressions | 607 passed | [store-tests.txt](store-tests.txt) |
| Firestore reservation/payment/concurrency/Rules integration, including 3 new projection/privacy/immutable-snapshot cases | 21 passed | [integration-tests.txt](integration-tests.txt) |
| Customer presentation and retained form/payment UI contracts | 12 passed | [ui-tests.txt](ui-tests.txt) |
| Actual Auth/Storage Emulators and existing provider adapter contract | 7 passed | [isolated-checks.txt](isolated-checks.txt) |
| TypeScript | Passed | [typecheck.txt](typecheck.txt) |
| Local development-mode Vite build | Passed | [build.txt](build.txt) |
| Patch whitespace | Passed | `git diff --cached --check` |

**Total: 1,658 passing tests**, plus typecheck/build. The existing nonblocking large-bundle warning remains.

Integration checks cover privacy for anonymous/other identities; own addresses/options/notes; immutable weekly meals after catalogue changes; the saved RM 9.50 discount; and accepted delivery charges remaining unchanged after quotation expiry. Existing financial, duplicate-evidence/reference, idempotent transaction, receipt protection, expiry, replacement, restriction, subsidy and paid-only fulfilment checks also passed.

The rerun isolated checks use actual Auth Emulator OTP-issued tokens, reject non-phone/disabled identities and identity overrides, reuse the existing merchant QR, persist receipt bytes in actual private Storage Emulator across application process reload, deny customer/anonymous direct receipt access, and verify manager-only preview and transactional actual-funds confirmation. The actual Lalamove adapter is exercised with intercepted synthetic transport and a multi-stop quotation payload; no live request or booking occurs. The previous [export/import emulator restart proof](../lunch-group-refinement/durability-restart.json) remains applicable; the storage implementation was unchanged in this refinement.

## Browser acceptance

Verified using the interactive local application at desktop **1280 × 900** and mobile **390 × 844**, then reset the viewport.

| Scenario | Observed result |
| --- | --- |
| Single-day pending, desktop | Four visible sections, loaded thumbnail, 2 lunches, add-ons, notes, own address; estimate RM 41.81 |
| Single-day closure/payment, desktop | Final RM 41.81; configured QR displayed; Save QR downloaded PNG; synthetic receipt uploaded |
| Single-day review/confirmation, mobile | Payment Under Review; protected receipt preview loaded; Confirm Payment disabled until reference and explicit actual-funds assertion; merchant confirmation produced paid order |
| Single-day paid, mobile | Fully Paid, total RM 41.81 and order reference `MC-0101-PV64`; no payment or invitation controls |
| Weekly pending, desktop and mobile | Five dated meals and loaded thumbnails, Tuesday egg add-on, Wednesday rice exchange, notes, five own destinations, RM 67.50 subtotal less RM 9.50 discount, 5 × RM 10.01 delivery, RM 108.05 estimate |
| Weekly closure/payment | Final RM 108.05; all per-date charges retained; receipt uploaded on mobile; protected review state |
| Weekly merchant confirmation/finalization, mobile | Private receipt image loaded; explicit funds assertion required; manual confirmation then explicit external-delivery reconciliation succeeded |
| Weekly paid/final results, desktop and mobile | Fully Paid, RM 108.05, reference `MC-0101-DWGS`, paid results per date and no invitation actions |
| Nearby single-day customer | Bob sees Synthetic Home A, unit A-03, his meal and notes; no center substituted as his destination |
| Responsive fit | Both single-day and weekly views fit mobile without horizontal overflow; four sections remain visible through normal scrolling |
| Expired presentation | Automated rendered-page check verifies Reservation Expired with no late-payment controls; financial and scheduled expiry safeguards exercised in integration |

Only synthetic records were confirmed; no actual funds were transferred and no provider booking occurred.

## Fresh fixtures and how to accept

After completing the payment examples, the server was restarted to provide new complete, unexpired reservations through the landing page. Service dates are 4–8 January 2027, with delivery 11:30–13:00 MYT. Reservation cutoffs are approximately twelve hours after fixture creation, followed by the existing +2 hour payment and +2 hour replacement deadlines. Each remains before its service date. Restarting the preview creates fresh fixtures when collecting examples are closed or near expiry, while preserving completed records.

- Alice, Same Address: `ffbc07f2-fc4f-4135-b440-94ef42c2ec92`, 2 herb chicken lunches with rice/egg and notes.
- Bob, Nearby: `6d9a2c94-0c1b-45f8-9ac1-0f25a935e74f`, garden bowl with own address and arrival note.
- Carol, Weekly: `03a890b5-2676-4c2c-9cc9-ec9dc1fdccab`, five dated meals, add-on, exchange, saved discount and notes.

Choose the matching synthetic identity and landing-page group. Select Owner in Merchant POS to close that same group, then return as the customer to save QR and upload a sample image under 2 MB. The merchant reviews it, enters a unique synthetic reference, explicitly checks the funds assertion and confirms. These controls simulate the workflow only; the QR cannot receive money. Completed examples remain in the merchant list and at their original URLs:

- [Completed Alice single-day](http://127.0.0.1:4310/store/lunch-preview/group-delivery?group=de9cfb93-dc79-426f-be08-43fd49656725).
- [Completed Carol weekly](http://127.0.0.1:4310/store/lunch-preview/group-delivery?group=5ef92f73-94a6-47e2-a678-c55b8d0344bf).

Fresh provider quotations retain normal short validity. If a merchant operation reports an expired quote, use the existing Refresh delivery quote control. Customer accepted charges never change with later quotes.

Use the [prior report's emulator startup instructions](../lunch-group-refinement/README.md#reproduce-locally). Start the preview with:

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8187 npm run preview:lunch
```

Reproduce tests with `npm --prefix functions test`, `npm run test:store-payments:model`, and `node --test tests/lunchOrderPage.ui.test.mjs tests/lunchGroupRefinement.ui.test.mjs`. With Firestore on 8187 run `FIRESTORE_EMULATOR_HOST=127.0.0.1:8187 npm run test:lunch:integration`. For `npm run test:lunch:isolated`, also set `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9097` and `FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9297`. Typecheck: `npm run lint`. Local build: `npx vite build --mode development`.

## Scope and blockers

Existing Create Group refinements and payment safeguards are preserved. Store menus/cart, Weekly Plan selection/pricing, POS outside the lunch integration, Invoice V4, Set Sharing, rules, financial calculations and provider/delivery write logic were unchanged relative to the parent candidate. The new UI reads saved order facts rather than recalculating reservations. Production/Shared Beta gates remain intact.

Remaining access blockers are unchanged:

1. Live Lalamove Sandbox quotation/account permissions require an approved isolated test account and credentials. Adapter/transport contract testing passed; live Sandbox verification is not certified.
2. Real SMS delivery and cloud bucket IAM/service-account URL signing require an approved isolated Firebase project and access. Actual local Auth/Storage Emulator checks passed; cloud behavior is not certified.
3. Deployment/activation remains subject to the user's final approval and protected release checks. No Production deployment, Shared Beta change, real customer payment or provider booking was performed.

No safeguards were bypassed to resolve these blockers.

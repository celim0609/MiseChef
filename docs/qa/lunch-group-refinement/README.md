# Group Delivery — final UX and payment acceptance

This report supersedes the earlier local acceptance report for candidate `606fa5e2d534d4c270667007b8c1d2d9c4129f41`. All completed reservation, pricing, payment, replacement, privacy and fulfilment safeguards are retained.

## Candidate and preview

- Parent candidate: `606fa5e2d534d4c270667007b8c1d2d9c4129f41`.
- Branch: `feat/lunch-group-delivery-final`.
- Worktree: `/Users/celim/Documents/New project/MiseChef-lunch-group-delivery`.
- Final SHA is recorded in the delivery message; `git rev-parse HEAD` returns it from this worktree.
- [Interactive customer preview](http://127.0.0.1:4310/) · [Merchant POS](http://127.0.0.1:4310/merchant).
- [Changed files for this refinement](changed-files.txt).

The running preview uses project `demo-misechef-lunch-refinement`, separate from the previous acceptance fixtures. Firestore is at `127.0.0.1:8187`, Auth Emulator at `127.0.0.1:9097`, Storage Emulator at `127.0.0.1:9297`, and the preview binds only to `127.0.0.1:4310`. Prior acceptance data was not deleted or migrated.

Alice, Bob and Carol are synthetic customers; Owner is the synthetic merchant. The fixture selector now resolves each request through an actual Auth Emulator OTP-issued ID token and verifies that token, including disabled/revoked-user checks. It is a local acceptance selector, not a new production sign-in mechanism.

The empty Same Address and Weekly examples remain available for exploration. The Nearby example demonstrates completed mobile payment and delivery reconciliation. The merchant list also includes `Desktop acceptance lunch`, created through the simplified form and taken through the complete desktop lifecycle. Create additional groups from Merchant POS as needed.

## Final UX and workflow

Create Group keeps name, delivery mode, address/center/radius, duration, dates/window, delivery pricing, free-delivery threshold and reservation cutoff as the primary inputs. Capacity, subsidy limit, product eligibility overrides, payment-deadline adjustment and replacement-cutoff adjustment live inside collapsed Advanced Settings.

The server defaults payment deadline to cutoff + 2 hours and replacement cutoff to payment deadline + 2 hours. Date/time inputs are interpreted explicitly in Malaysia time, irrespective of the browser timezone. Deadlines must be ordered and must precede the first service date's delivery window. Invalid calendar dates are rejected. The default eligibility uses the existing reviewed lunch allowlist and existing Weekly Plans, without promoting other available Store items into lunch eligibility.

Delivery pricing explicitly selects Lalamove Auto Quote or Fixed Fee. Fixed Fee remains limited to Same Address, preserving the approved scope. It is a whole-group charge **per service day**, shared among participants. Weekly groups display the corresponding weekly delivery total; for example, RM 4/day × 5 days is RM 20 before any approved free delivery. An empty fixed fee is rejected and never becomes zero. Every date still needs provider-cost validation and subsidy reconciliation; a fixed customer fee does not bypass these protections.

The original group URL contains four state-dependent customer views:

| State | Visible workflow |
| --- | --- |
| Pending | Reservation status, meal subtotal, provisional delivery and estimated total; no payment collection |
| Awaiting Payment | Exact finalized meal/delivery/total, Malaysia payment deadline, the Store's existing configured QR, Save QR and Upload Payment Receipt |
| Payment Review | Submitted amount, receipt filename/time, protected reservation and awaiting-merchant-confirmation status; no repeat-payment/upload prompt |
| Recorded / Paid | Paid amount, confirmed order number and recorded time; no outstanding payable or expired-payment prompt |

The merchant participant list shows status and amount, with a compact Review Payment action. Expanding a participant loads a manager-authorized inline receipt preview. Confirm Payment remains disabled until the merchant enters the transfer reference and explicitly verifies actual funds received. Upload alone never creates a paid order. Existing transactional confirmation, immutable amounts, evidence/reference deduplication, review protection, expiry, replacement capacity, verified-phone restrictions and final paid-order reconciliation are preserved.

Receipts now use Storage Emulator through the existing private bucket interface, rather than application memory. The local receipt URL is issued only after manager authorization, expires within 60 seconds and uses `private,no-store`. Direct customer/unauthenticated Storage access is denied. The real application's configured merchant QR is reused per Store; no group-level QR upload or payment link was added.

## Consolidated automated results

All checks passed without skipped tests.

| Suite/check | Result | Evidence |
| --- | --- | --- |
| Functions, including existing lunch domain and new configuration tests | 1,008 passed | [functions-tests.txt](functions-tests.txt) |
| Existing Store/payment/client regressions | 607 passed | [store-tests.txt](store-tests.txt) |
| Reservation/payment/concurrency/Rules integration on Firestore Emulator | 18 passed | [integration-tests.txt](integration-tests.txt) |
| Refined state views and collapsed form controls | 5 passed | [ui-tests.txt](ui-tests.txt) |
| Actual Auth/Storage Emulators and unchanged provider-adapter contract | 7 passed | [isolated-checks.txt](isolated-checks.txt) |
| TypeScript | Passed | [typecheck.txt](typecheck.txt) |
| Local development-mode Vite build | Passed | [build.txt](build.txt) |
| Application + Auth/Storage Emulator restart with exported/imported data | Passed; identical receipt bytes | [durability-restart.json](durability-restart.json) |
| Patch whitespace | Passed | `git diff --cached --check` |

**Total: 1,645 passing tests**, plus typecheck, build and the separate restart verification. The build retains the existing nonblocking large-bundle warning.

Existing integration coverage continues to exercise concurrent joins/capacity, deterministic minor-unit allocation, weekly date-specific contributions and combined payment, stale/changing quotations, bounded multi-stop trips, immutable accepted charges, subsidy caps, duplicate confirmations/evidence, protected submitted receipts, expiry, genuine replacement capacity, customer restrictions, audited exceptions and paid-only fulfilment.

The additional environment checks verify:

- Real Auth Emulator `sendVerificationCode` → OTP exchange → ID-token verification, with a phone sign-in-provider claim and the expected customer identity.
- Wrong token audience, missing phone and disabled-user rejection, and rejection of client-supplied identity/phone overrides.
- Existing Store QR reuse and server-defaulted deadlines/capacity without requiring additional merchant setup in the primary form.
- The **unchanged actual Lalamove provider adapter** generates one multi-stop quotation request for kitchen pickup and two distinct destinations. Only its network transport is intercepted; dummy credentials and synthetic responses are used. No provider booking method is invoked.
- Actual private Storage Emulator upload/download and persisted receipt bytes read by a separate application process; upload remains Payment Review.
- Unauthenticated/customer direct Storage download denial, manager-only receipt preview, and unknown preview-token rejection.
- Idempotent manual confirmation after actual-funds assertion, with the authorized customer's confirmed order number and exact paid amount.

The supplemental durability check then stopped the preview application, exported and stopped Auth/Storage Emulators, restored both emulators from export and restarted the application. A newly authorized preview URL returned the original receipt with the same SHA-256 digest and byte length. This verifies persistence across both application and emulator restarts when export/import is used.

## Desktop and mobile browser acceptance

The full customer and merchant lifecycle was verified at **1280 × 900** and **390 × 844**. Temporary viewport overrides were reset afterward.

| Check | Desktop | Mobile |
| --- | --- | --- |
| Existing menu/cart → Pending | Passed | Passed, including Nearby address selection |
| Merchant closure → exact Awaiting Payment amount | Passed | Passed |
| Existing merchant QR and receipt controls | Passed; Save QR downloaded PNG | Passed; existing QR displayed |
| Upload → protected Payment Review | Passed | Passed |
| Compact POS list and inline private receipt image | Passed; image loaded | Passed; image loaded |
| Actual-funds assertion required before Confirm Payment | Passed | Passed |
| Recorded/Paid with order number and paid amount | Passed | Passed |
| Explicit final reconciliation with external delivery arrangement | Passed | Passed |
| Mobile fit | — | No horizontal overflow observed |

The simplified form created `Desktop acceptance lunch` without opening Advanced Settings or selecting products manually. Fixed-fee weekly copy was checked with RM 4/day showing RM 20 for five days, then a single-day group was created. Its final customer amount was RM 14.90 (RM 10.90 lunch + RM 4 delivery). The mobile Nearby example finalized at RM 20.91 and retained that amount through payment and fulfilment reconciliation.

The checks recorded only synthetic payments. No payment processor, bank, wallet transfer or provider booking was used.

## Scope preservation

Outside Group Delivery's approved integration, the existing Store menu/cart implementation, Weekly Plan pricing and selection code, POS, Manual Orders, Invoice V4, Set Sharing, financial engine and Firestore/Storage Rules were left unchanged relative to `606fa5e`. The existing protected financial/delivery/permission byte-preservation tests passed. No Production/Beta entry gate was relaxed, and the new candidate remains emulator-only.

## Reproduce locally

With the repository's existing dependencies installed, start the already-installed official Firestore emulator:

```sh
java -jar /Users/celim/.cache/firebase/emulators/cloud-firestore-emulator-v1.21.0.jar \
  --host 127.0.0.1 --port 8187 \
  --project_id demo-misechef-lunch-refinement --rules firestore.rules
```

Start isolated Auth and Storage. Omit `--import` on the first run when the export directory does not exist:

```sh
firebase emulators:start --only auth,storage \
  --config firebase.lunch-acceptance.json \
  --project demo-misechef-lunch-refinement \
  --import .lunch-preview-data/refinement-emulators \
  --export-on-exit .lunch-preview-data/refinement-emulators
```

Then start the preview:

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8187 npm run preview:lunch
```

The preview defaults the Auth/Storage hosts to the loopback ports above and refuses a non-loopback emulator configuration. Auth/Storage export data and verification tokens are not committed.

Run the isolated environment checks:

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8187 \
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9097 \
FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9297 \
npm run test:lunch:isolated
```

Run the configuration and customer-view checks with `npm --prefix functions test` and `npm run test:lunch:refinement`. The full regression commands are `npm run test:store-payments:model`, `npm run lint`, and the isolated Firestore integration command recorded in its evidence file.

## Remaining blockers and release boundary

1. **Live Lalamove Sandbox verification needs separately approved test-account access/credentials.** No dedicated live Sandbox authorization was supplied for this task. The actual adapter/route contract was verified with mocked transport; a real provider quotation, account-specific permissions and stop entitlements have not been certified. Provider booking remains outside this acceptance run. External delivery arrangement is retained.
2. **Real SMS and cloud Storage/IAM verification need an explicitly approved isolated Firebase project and access.** OTP-issued identities, missing-phone/disabled-user rejection, actual Storage Emulator rules and restart persistence passed. These establish isolated functional correctness; they do not certify real SMS delivery, cloud bucket IAM or service-account URL signing.
3. **Production activation and deployment remain gated.** No Production deployment, Shared Beta modification, real customer payment, automatic charge/refund/confirmation or delivery booking occurred. The current candidate is for local acceptance. Protected release checks and the user's final approval are still required before deployment or activation.

These blockers were reported rather than bypassed. No additional interface redesign or feature expansion is included.

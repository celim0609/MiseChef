# WhatsApp OTP — isolated implementation and verification

Status: **implemented and locally verified; Meta account/template checks completed; actual delivery blocked; not approved for deployment.** Accepted application baseline: `d2bcb2134c9ee77c8c75ea1e14b71ee36b4d5de7`. This work is a separate candidate/worktree, based on the prior proposal `5b5de991e5832ed60c09fe5bca5fe111c0b4f3b7`. No accepted Group Delivery screen was redesigned.

## Delivered behavior

Firebase remains the identity/session system. A successful WhatsApp challenge resolves the existing Firebase phone owner, preserves its UID and existing order ownership, and creates a server-owned phone attestation before issuing a custom Firebase token. No client-supplied UID, phone claim, manager flag or delivery callback can establish verification. Conflicting signed-in accounts are rejected rather than silently merged. Merchant/staff/owner/custom-claim accounts must use their existing sign-in; this path is restricted to customers.

Firebase browser persistence and refresh tokens retain a valid session. There is **no mandatory 30-day OTP** for normal authenticated customers. Tests cover 120-day-old attestations, Firebase refresh preserving the binding, disabling new sends without breaking verified sessions, disabled users, session revocation and phone changes. Logout removes the local test sign-in; it does not delete Firebase identities, receipts, reservations or orders. Native Firebase phone-authentication behavior is retained when no WhatsApp binding claim is present.

Only the trusted reservation boundary gained a phone-attestation resolver. Group menus, Weekly Plans, financial calculations, manual QR payment, receipt submission/review, merchant confirmation, duplicate prevention, customer restrictions and delivery rules are unchanged. An integration test runs a WhatsApp-authenticated existing customer through reservation → finalized charges → receipt → authorized merchant confirmation → duplicate confirmation, verifying the same paid order and unchanged financial snapshot. Unauthorized customer confirmation is rejected.

The standalone [acceptance preview](http://127.0.0.1:4312/) clearly labels **simulated delivery** and sends no external message. The accepted Group Delivery preview remains at [port 4310](http://127.0.0.1:4310/). Desktop and 390×844 mobile checks completed synthetic OTP sign-in and reload without another OTP; the desktop check retained `existing-customer`. No session tokens were inspected or copied into evidence. Mobile viewport override was reset afterward.

## Implemented security and spending controls

| Control | Isolated implementation |
| --- | --- |
| Code | Secure random six digits; five-minute server expiry; keyed digest bound to challenge, phone and browser |
| Replay | One active challenge per phone; resend invalidates prior code; transactional single-use consumption |
| Resend | 60-second minimum; 3 sends/phone/30 minutes; 10/phone/UTC day |
| Guessing | 5 guesses/code; 10 failures/phone/30 minutes across resends; 15-minute phone lock |
| Device/IP | Device 5 starts/30 minutes and 30/day; IP 50 starts/30 minutes and 200/day; verification IP 60/30 minutes and 500/day |
| Global test ceiling | At most 3 attempted submissions/UTC day across all numbers/devices; reserved paid amount always zero |
| Unknown delivery | Counts against limits; no automatic retry, budget refund or fallback provider |
| Idempotency | Transactional request record survives application reconstruction; repeated clicks send once |
| Transport | Fixed Graph host/version and pinned test sender/template; redirect refusal; timeout; sanitized errors; no billing/registration/number-migration endpoint |
| Test-send gate | Recent verified test-number and zero-charge evidence, exact recipient allowlist, and live APPROVED AUTHENTICATION Copy Code template check required before sending |
| HTTP boundary | Loopback binding, exact host/origin checks, HttpOnly SameSite cookies, socket-derived IP, no forwarded-IP trust, 8 KB request limit, no-store responses |
| Identity boundary | Server verifies Firebase ID tokens including revocation; phone attestation checked against current Auth profile; client Rules deny all OTP collections |
| Storage | No plaintext OTP in database/logs; simulated inbox is memory-only and expires; local HMAC key in ignored 0700 directory/0600 file |

The broker refuses Production/Shared Beta identifiers and non-loopback Firestore. No Functions registration, deploy configuration, client Rules, cloud signer grant, public webhook or tunnel was added. Test counters survive application restart with the same emulator data/key; emulator data is disposable. A cloud-durable spending ledger, deployed abuse ingress/App Check, TLS/secure-cookie hosting, production token-signing IAM and operational monitoring remain release security work, not claimed as verified by a local harness. No paid-send mode exists.

Security review conclusion for this isolated scope: reuse valid unrevoked Firebase sessions rather than impose calendar-based OTP charges. Revocation, disabled accounts and phone changes invalidate WhatsApp phone proof; normal existing order/payment authorization remains unchanged. This is implementation review and adversarial testing, not an independent security certification. Release review must assess account recovery, recycled-number risk, privileged-account coverage, least-privilege signing and public abuse controls before any activation.

## Consolidated validation

| Check | Result | Evidence |
| --- | ---: | --- |
| All Functions tests, including 6 new policy/provider tests | 1,017 passed | [Functions log](functions-tests.txt) |
| Store/payment model and UI tests | 607 passed | [Store log](store-tests.txt) |
| Lunch integration, isolated safeguards, creation and four-section order-page regression | 40 passed | [Lunch log](lunch-regression-tests.txt) |
| WhatsApp identity, session, concurrency, privacy and manual-payment integration | 13 passed | [OTP log](otp-integration-tests.txt) |
| HTTP origin/context/token/size boundaries | 4 passed | [HTTP log](http-tests.txt) |
| Total automated tests | **1,681 passed; zero failures/skips** | Logs above |
| TypeScript | Passed | [Type-check log](typecheck.txt) |
| Local application bundle | Passed; existing large-chunk advisory | [Build log](build.txt) |
| Desktop/mobile interactive OTP and reload | Passed, simulated delivery only | [Browser observations](browser-acceptance.json) |
| Accepted UI/protected integration preservation | No differences in protected paths | [Scope evidence](scope-freeze.json) |

Expected PERMISSION_DENIED messages in the OTP integration log are successful private-record Rules rejection tests. The initial Auth-emulator audience mismatch was resolved by using the dedicated demo Auth project; the final run includes actual emulator token exchange and refresh. No production audience validation was weakened.

The local build command was `VITE_LUNCH_GROUP_LOCAL=true npx vite build --outDir dist/whatsapp-isolated`. This proves bundling only, not protected release/deployment preflight. This new isolated OTP candidate has **not** been pushed, deployed or run through protected remote CI. Earlier release/recovery CI successes cover their earlier SHAs and must not be presented as coverage for this candidate.

## Actual Meta verification and costs

No real WhatsApp or SMS attempt occurred. **Meta messaging spend for this implementation stage: US$0 (zero message submissions).** No billing was activated and no Firebase/Google Cloud resources were created by this stage. One isolated Meta authentication template was submitted for review; this was not a message send. The earlier Firebase external-verification project's final billing remains unsettled/unverified; zero Meta messaging spend must not be represented as a certified total infrastructure bill.

Previously inspected official Malaysian base rates: standard authentication **RM0.0564 / US$0.0140** per delivered message; authentication-international **RM0.1685 / US$0.0418** where eligible. At 1,000 delivered messages this is RM56.40/US$14 standard, or RM168.50/US$41.80 international, before tax/infrastructure/partner fees. Currency columns are separate rate cards, not FX conversions. Each delivered resend may add a charge. [Official calculator](https://whatsappbusiness.com/products/platform-pricing/), [pricing rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), [international eligibility](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/authentication-international-rates), [prior captured rate evidence](../lunch-whatsapp-otp/published-rate-evidence.json).

**Account-specific actual pricing, billing currency and send eligibility remain unverified.** Meta Manager became accessible at the final check. The isolated Test Messaging Account is `1729510025188977`, business ID `1317705891415791`; test sender `+1 555-661-1494`, phone-number ID `1571409862719585`. Overview showed zero messages sent and 0 of 5 test recipients added. Phone-number settings showed status Pending; no activation was attempted. Five existing templates were Marketing/Utility, with no authentication template. Under the approved isolated implementation scope, `misechef_test_phone_otp` was submitted as Authentication / Copy Code / English, security recommendation enabled, five-minute code expiry and five-minute message validity. Meta confirmed submission and the template now shows **In review**, zero messages sent. The precise API language code and APPROVED status must still be checked before configuring the sender. Credential permissions/expiry, exact recipient eligibility and confirmed zero-charge test entitlement remain unverified. The implementation refuses sends until all gates pass; `hello_world` is not substituted. [Current account evidence](meta-account-check.json).

The planned access-token reference is `projects/misechef-lunch-qa-270101-7ab4/secrets/misechef-whatsapp-test-access-token/versions/latest`. It is a **proposed reference, not an existing/provisioned credential**. The isolated project's Secret Manager API was previously disabled. Nothing was enabled or copied for this implementation. Local token reads would use `gcloud` into server memory only after approved secure placement and least-privilege access. Never paste the token into chat or a browser-side configuration.

## Remaining blockers and next authorized verification

1. Await approval of `misechef_test_phone_otp`; then verify its exact API language, Copy Code schema and APPROVED status. Confirm the pending test sender can send this template, account restrictions, currency and zero-charge test entitlement without changing billing or onboarding. Meta Manager access and test sender/account identifiers have now been confirmed; the developer app/token binding still needs secure verification.
2. Identify the exact approved handset recipient and confirm test-recipient eligibility before a real test send. The Meta test sender is the only allowed sender; no live business number may be registered, linked or migrated.
3. Establish the narrowly scoped Secret Manager reference securely. Only then fill the ignored non-secret proof from actual evidence. If the required template/free entitlement is unavailable, stop and report; do not activate billing or use a utility template as an OTP workaround.
4. After gates pass, perform at most three zero-charge test submissions under the transactional global cap. Observe actual handset delivery and code verification, persistent session without repeat sends, expiry/replay rejection and actual cost evidence. No public webhook is needed for knowledge-of-code verification; API submission alone is not delivery proof.
5. Complete protected CI and a separate release security review for any later activation candidate. Existing Lalamove quotation-freshness and unsettled cloud-billing blockers from the [prior external report](</Users/celim/Documents/New project/MiseChef-lunch-external-verification/docs/qa/lunch-external-verification/README.md>) remain separate and unresolved by WhatsApp work.

Meta coexistence for the existing business number is still account-specific and unverified. The prior proposal records documented compatibility impacts. No linking QR, deregistration, migration, app/device change or live-number operation was attempted. The only external mutation in this stage was the isolated authentication template submission.

## Compatible recovery and release boundary

For this isolated candidate, `WA_PREVIEW_MODE=disabled` stops new OTP sends while retaining the same Firebase identities, refresh sessions, attestations and reservation resolver. Disabling the sender is integration-tested and browser-verified after a server restart: the existing customer stayed signed in while a new unauthenticated start returned HTTP 412. The preview was then restored to simulated delivery. Existing pending codes remain subject to their original five-minute expiry; verification/session storage is not deleted. Never recover by switching actual sending to simulated codes.

The accepted release candidate `d2bcb2134c9ee77c8c75ea1e14b71ee36b4d5de7` and its pre-WhatsApp recovery `caafcebd5bb455e7ffefd11570a5e6f81e2e0b40` remain unchanged. That older recovery is **not** a reviewed rollback for a future WhatsApp deployment because it lacks the attestation resolver. Prepare a separately reviewed recovery retaining identity compatibility before future activation. There has been no Production deployment, Shared Beta modification, paid messaging, provider booking, billing activation or live-number connection. Final deployment approval is still required.

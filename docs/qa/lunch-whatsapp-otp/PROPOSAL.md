# Lunch Group Delivery — WhatsApp OTP proposal

**Implementation update:** the user subsequently approved isolated implementation and rejected mandatory 30-day re-verification for normal valid sessions. The freshness proposal below is historical and superseded. See the [isolated implementation and security report](../lunch-whatsapp-implementation/README.md) for implemented limits, verified results and remaining access gates. Meta Manager access was subsequently available and an isolated Authentication/Copy Code template was submitted; it is In review. Paid messaging, live-number connection and deployment remain unapproved.

**Decision requested:** approve the isolated implementation described below after account eligibility is checked. No runtime authentication code, template submission, credential generation, message sending, billing activation or deployment was performed during this proposal stage. The accepted application remains `d2bcb2134c9ee77c8c75ea1e14b71ee36b4d5de7`.

## Recommendation and verified status

Use WhatsApp as an alternative OTP delivery channel while retaining Firebase Auth for customer identity and sessions. Do not replace the order/payment system, create a new customer account for every reservation, or send another OTP when an already verified customer opens a group, returns to a weekly plan or uploads a payment receipt.

The app name and test sender were reported by the user. The existing WhatsApp Manager tab requires Meta login; the developer dashboard URL did not expose the app in this session. Consequently authentication-template availability, business/account restrictions, messaging eligibility, token permissions, billing currency and live-number coexistence eligibility remain **unverified**. [Account check status](account-check-status.json) distinguishes these from the published rates checked below. No access token was read or exposed.

The current Secret Manager metadata scan found no matching Meta credential references in Shared Beta. The dedicated Firebase test project's Secret Manager API is disabled; it was not enabled during evaluation. Existing repository WhatsApp actions are order-sharing/confirmation links, not an OTP verification backend.

### Authentication template and account gate

Use an approved **AUTHENTICATION** template with **Copy Code** for web/desktop/mobile browsers. Meta defines a preset OTP format and optional expiry/security text. One-tap/zero-tap mobile-app integrations are outside this proposal. `hello_world` or an order/utility template does not prove authentication-template availability and must not be substituted to evade eligibility. [Meta authentication template documentation](https://developers.facebook.com/docs/whatsapp/business-management-api/authentication-templates).

Before implementation can send anything, inspect the app's exact test sender and Messaging account, account restrictions/scaling eligibility, and the template list/category/status/language. Confirm the approved authentication template's send capability on this test resource, its delivery TTL and the permitted test recipients. App creation or a successful generic test message is not sufficient evidence. Record only non-secret IDs/statuses and masked recipient details. If authentication templates are unavailable on this test account, report that blocker; do not connect the live number, add a payment method, send bulk messages to qualify, or misclassify an OTP.

## Published costs and practical savings

The official live calculator displayed the following base rates for Malaysian recipients when the relevant currency/category was selected. These are published list rates, **not an account-specific quote**. Authentication-international applies only under Meta's business-location, eligibility and effective-time rules. Match the actual account currency and category before authorizing a paid send. [Official calculator](https://whatsappbusiness.com/products/platform-pricing/), [international criteria](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/authentication-international-rates).

| Delivered OTP messages | Standard, MYR account | Standard, USD account | International, MYR account | International, USD account |
| ---: | ---: | ---: | ---: | ---: |
| 1 | RM0.0564 | US$0.0140 | RM0.1685 | US$0.0418 |
| 3 | RM0.1692 | US$0.0420 | RM0.5055 | US$0.1254 |
| 100 | RM5.64 | US$1.40 | RM16.85 | US$4.18 |
| 1,000 | RM56.40 | US$14.00 | RM168.50 | US$41.80 |
| 10,000 | RM564.00 | US$140.00 | RM1,685.00 | US$418.00 |

Budget for each delivered retry; do not assume an ordinary chat window makes an authentication message free. Prices exclude tax, infrastructure and any partner fees. Account pricing is the authority; the two currency columns are their respective rate cards, not live FX conversions. [Pricing rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), [rate evidence and Decimal calculations](published-rate-evidence.json).

Illustration: 1,000 customers each receiving one initial OTP would be RM56.40 at the standard MYR list rate. If 20% need one extra delivered OTP, that becomes 1,200 messages or RM67.68. Four page visits must not become four OTP sends. Use the existing valid session across those visits.

Firebase lists Malaysia SMS at US$0.24 per sent SMS, with the first ten daily SMS not billed. WhatsApp's paid standard rate is lower, but SMS may still be cheaper at tiny volumes within Google's allowance. Firebase Auth/Firestore/Functions/Secret Manager usage remains relevant because this proposal changes delivery channel, not all infrastructure. No paid BSP subscription is proposed; a coexistence partner could have separate fees that require a quote. [Google pricing](https://cloud.google.com/identity-platform/pricing).

**Evaluation spend: no WhatsApp messages sent and no Meta billing activated.** Future test-message budget remains zero until the test resource is confirmed free and the exact recipient, template and bounded test count are approved. If a nominally test action would require a charge, stop rather than assume the earlier Firebase test allowance authorizes it.

## Proposed customer identity and session design

1. Keep an existing valid customer session. Otherwise show the phone-verification entry point with an explicit WhatsApp channel choice and consent; no redesign of the four-section Group Order page.
2. `startLunchWhatsAppOtp` validates the number, browser challenge, rate limits and zero/approved spend guard, then atomically creates one challenge and send intent before contacting Meta. Its response exposes a random challenge identifier and resend timing, not the OTP, Meta token or account credentials.
3. `verifyLunchWhatsAppOtp` validates the browser-bound challenge and code transactionally. Only successful verification may establish a verified customer identity. A delivery/read webhook is not proof the user knows the code.
4. A server-only identity broker resolves the canonical **customer** Firebase UID and records a private WhatsApp-number attestation. It mints a Firebase custom token for that UID using the Admin SDK; the browser exchanges it through `signInWithCustomToken`. Meta credentials never reach the browser. [Firebase custom authentication](https://firebase.google.com/docs/auth/admin/create-custom-tokens).
5. Preserve existing nonprivileged customer UIDs and ownership. Do not silently merge accounts, move orders, or overwrite another account's phone binding. Conflicts require the original sign-in/linking flow. WhatsApp-only login must not mint sessions for merchant/admin/staff UIDs; those retain their existing stronger sign-in.
6. Adapt only the Lunch auth boundary to resolve a server-authoritative verified phone for this new method. Existing native phone sessions retain their current behavior. For custom sessions, require a valid/revocation-checked Firebase identity plus the private matching phone attestation; never trust client `phone`, UID, role or verification flags. Do not forge reserved `phone_number` claims or claim the user signed in through Firebase SMS. WhatsApp proves access to the WhatsApp account at that number, not independent SIM control.
7. Pass the resolved UID and verified phone into the unchanged Lunch domain. Preserve phone-keyed customer restrictions, duplicate prevention, reservations, receipt authorization, manual merchant funds confirmation, accepted charges and expiry/replacement/delivery rules. OTP success never confirms payment.

Firebase custom-token signing is a high-trust server capability: possession of a same-project signing capability can impersonate UIDs. Keep it isolated and never expose a generic “mint token for supplied UID” endpoint or grant roles based on client claims. Do not use WhatsApp custom login to bypass staff MFA. [Firebase signing security guidance](https://firebase.google.com/docs/auth/admin/create-custom-tokens).

### Sessions and proposed freshness policy

Reuse the existing Firebase browser persistence and normal refresh flow. Token refresh does not send another WhatsApp OTP. OTPs and Meta tokens are not stored in browser storage. [Firebase persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence).

Proposed customer phone-attestation freshness: **30 days from successful OTP**, without extending `verifiedAt` on each page visit. Require re-verification for a new device/sign-in without a valid session, phone change, revocation/disabled user or a high-risk event. This is a proposed policy requiring approval, not a claim about the current application. Do not introduce repeated OTP gates for already-authorized existing order views, QR payment or receipt upload. Logout/revocation still terminates access, and no persistent cookie overrides customer restrictions.

## Proposed expiry, resend and abuse controls

| Control | Initial proposed setting |
| --- | --- |
| Code | Cryptographically random 6 digits; fixed login/phone-verification purpose |
| Validity | 5 minutes, checked against server time on every verification; database TTL only cleans up later |
| Storage | Keyed digest bound to challenge, phone, purpose and browser nonce; no plaintext code logs/database values |
| Active codes | One per number/purpose; resend invalidates the older code; atomic single use prevents concurrent replay |
| Resend | Minimum 60 seconds; 3 total sends per number per 30 minutes, 10/day per number |
| Wrong guesses | 5/challenge; 10 failures per phone/30 minutes across resends; temporary 15-minute lockout at that threshold |
| IP/device limits | Separate bounded buckets (initially 5 starts/15 minutes and 30/day per device; 50 starts/15 minutes and 200/day per IP); tune carefully for shared-office networks |
| Country and recipient scope | MY initially; approved test sender and explicit test-recipient allowlist only during isolated testing |
| Requests | Transactional limits and durable idempotency; duplicate clicks return the existing challenge instead of another send |
| Ambiguous send | Record submission intent; count timeout/unknown outcome against the limit; no blind automatic retry or paid fallback |
| Cost control | Reserve worst-case message cost before send; global daily message/spend ceiling and kill switch; zero paid sends until separately approved |
| Bots/enumeration | Generic outward responses, browser/session binding, same-origin/CSRF protection and existing App Check where configured; no new paid bot service without approval |
| Status callbacks | Verify Meta signatures, reject stale/replayed events, and deduplicate; delivery status affects accounting only, never authentication success |

The conservative send ledger counts every attempted submission even if Meta eventually does not bill a failed delivery. Actual delivery/pricing analytics settle it later. Fail closed when account classification, template status, sender identity or budget is unknown. The expiry warning in a template and Meta delivery TTL are not substitutes for server expiry enforcement. Proposed delivery TTL is 300 seconds only if the approved authentication template supports that configuration.

All challenge, attestation, limiter, send-intent and cost-ledger records are server-owned and client-denied. Logs retain masked/digested identifiers, failure categories, counts and provider request/message references, not codes, message bodies, full numbers or tokens. No payment state is stored in the OTP challenge.

## Secure credentials — proposed storage, not created

Use the existing isolated Firebase testing project `misechef-lunch-qa-270101-7ab4`. After implementation approval, enable its Secret Manager API if needed and store the test access token, app secret, webhook verification secret and OTP digest key in separate secrets. Read them through a dedicated server identity with access limited to those references. No `VITE_` secret, `.env` token in Git, URL query-string token, screenshot of a token, copied clipboard token in chat, or service-account JSON export is needed.

Record the token's scopes, asset binding and expiry as metadata. Use management permission for read-only template/account discovery, and messaging permission only for the subsequently approved send test. Do not request broad business-management access unless an actually required asset lookup demands it. Do not generate permanent system-user credentials, rotate existing credentials or widen access during this proposal stage. Token placement and any new access grant require a concrete approved setup step; never paste the token into this conversation.

## Existing business number coexistence

Meta supports eligible **WhatsApp Business app** accounts remaining on the app alongside Cloud API through its coexistence onboarding. Its documented flow requires provider eligibility and normal Embedded Signup; app/account/version eligibility must be checked for this business. [Meta coexistence documentation](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users).

It is not a guarantee of zero operational impact: Meta documents companion-device unlinking, broadcast-list limitations and changes to disappearing/view-once/live-location messages. API sends follow API pricing. The actual number's eligibility and operational compatibility have not been verified. Keep the live number unconnected; do not deregister, migrate, delete, scan a linking QR code, accept onboarding or change device connections. Continue using the separate test sender. A business-owner-approved compatibility checklist and maintenance/recovery plan must precede any eventual connection.

## Approval stages and acceptance evidence

**Now:** review this proposal; Meta sign-in is needed only to finish read-only app/account checks. No messages or billing.

**After isolated-implementation approval:** build the broker, limits and tests in a separate candidate, without deploying or changing the accepted Group Order/payment screens. Use emulator tests for races, code replay/expiry, stale sessions, resend storms, unknown sends, revocation, account conflicts, customer restrictions and credential redaction. Prove app UID/order ownership and merchant permissions remain unchanged.

**After account checks and explicit free-test-send approval:** pin the test sender, approved AUTHENTICATION template, exact allowlisted recipient and small send count. Verify actual code delivery, successful single-use authentication, persistence without another send, replay/expiry rejection and no charges. A generic `hello_world` delivery alone does not pass this test. Use local simulated status callbacks until a real external webhook endpoint is separately approved; no unapproved public tunnel or deployment.

The OTP recovery switch must stop new WhatsApp sends while retaining existing verified Firebase sessions and private attestations. It must not delete customer accounts, reservations, receipts or orders.

**Separate later approvals:** paid messages and budget, Meta billing activation, live-number coexistence, cloud activation, updated compatible recovery, protected CI and deployment. None is authorized by approval of this document's read-only evaluation alone.

The previous Lunch release blockers (Sandbox quotation freshness, outstanding real-phone verification and unsettled cloud billing) remain recorded. This proposal does not silently resolve or bypass them. [Previous external verification report](</Users/celim/Documents/New project/MiseChef-lunch-external-verification/docs/qa/lunch-external-verification/README.md>) is retained locally in the separate `MiseChef-lunch-external-verification` worktree at commit `78a78b4df8662b69c7a3acb89adf606cdf87a3cd`; it has not been represented as Production readiness.

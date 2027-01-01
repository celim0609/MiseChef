# Lunch Group — frozen candidate and Production readiness

**Readiness: HOLD.** Personal UI acceptance is complete; external verification and release activation are not complete. No deployment is authorized by this report.

## Exact candidates

| Purpose | Candidate | Branch |
| --- | --- | --- |
| Frozen accepted release source | `d2bcb2134c9ee77c8c75ea1e14b71ee36b4d5de7` | `release/lunch-group-final-d2bcb21` |
| Compatible forward recovery | `caafcebd5bb455e7ffefd11570a5e6f81e2e0b40` | `recovery/lunch-group-final-d2bcb21` |

Both candidate refs are published for review and validation only. Neither was merged into main or deployed. This readiness document is maintained on a separate documentation branch; its commit is not a replacement for either exact candidate above.

The release source is exactly the personally approved commit. Recovery descends from it and changes only the callable boundary to pause new `create`/`reserve` commitments, plus recovery tests/report. Existing reads, receipts, merchant payment confirmation, immutable financial amounts, expiry, restrictions, exceptions and final paid-order reconciliation remain intact. All `src/` files, financial/domain logic, provider adapter, endpoint registration and Rules/indexes are unchanged between these two candidates. [Freeze evidence](candidate-freeze.json) records ancestry, changed paths and Git blob identities of the accepted presentation files.

The previous [1,658-test customer acceptance report](../lunch-order-page/README.md) remains the UI/workflow record. Recovery additionally passed 2 boundary unit tests and 23 Firestore integration tests (21 original + single-day and weekly recovery lifecycles). Its [report and logs](https://github.com/celim0609/MiseChef/blob/caafcebd5bb455e7ffefd11570a5e6f81e2e0b40/docs/qa/lunch-release-recovery/README.md) reside on the recovery branch. Independent existing controller safety tests at trusted main `ce74688a4103f7efebe06faf3b23c33e80a62663` passed **78/78** locally: [controller-safety-tests.txt](controller-safety-tests.txt).

## Protected CI

The existing `Validate Beta Candidate` workflow is validation-only: read-only GitHub permissions, exact candidate checkout, trusted main gate, protected baseline/capability contract, TypeScript, all discovered frontend/Functions tests and mandatory emulator Rules suites. It has no Firebase authentication or deployment step. No Beta Release, Production Release, preview-deployment or recovery-deployment workflow was dispatched.

- Release validation: [run 53134849204](https://github.com/celim0609/MiseChef/actions/runs/53134849204), exact candidate `d2bcb2134c9ee77c8c75ea1e14b71ee36b4d5de7`.
- Recovery validation: [run 53135540174](https://github.com/celim0609/MiseChef/actions/runs/53135540174), exact candidate `caafcebd5bb455e7ffefd11570a5e6f81e2e0b40`; dispatched after release validation completed to respect existing concurrency.
- Release result: **SUCCESS**, **2,232 passing tests with no skips**, including gate integrity, scope classification, protected baseline/capability validation and the full permanent regression job. The controller-only job was correctly skipped for this application candidate (job selection is separate from the no-skipped-tests result). [Run metadata](release-ci.json), [suite summary](release-ci-summary.txt).

Recovery result: **SUCCESS**, **2,234 passing tests with no skips**, including the two new recovery boundary tests. Its full protected validation and aggregation passed. [Run metadata](recovery-ci.json), [suite summary](recovery-ci-summary.txt). The separate local recovery lifecycle integration tests are additional evidence, not part of that CI test count.

The GitHub connector supports reading runs but not dispatching this workflow; the existing authenticated GitHub CLI was used for validation dispatch only. No release authority, environment reviewer, branch policy or gate was edited.

## Read-only environment discovery

See the [release/recovery manifest](release-manifest.json) and [sanitized discovery evidence](environment-discovery.json). Secret payloads, tokens, phone test values and codes were not emitted or copied into reports.

- Firebase and Google Cloud project inventories expose two MiseChef projects: `misechef-beta-fa4bf` and `misechef-fa4bf`. Neither is a dedicated isolated acceptance project. Other visible projects are unrelated and were not repurposed. This establishes the current account's visible inventory, not the absence of projects under other accounts.
- The existing isolated **local** environment is `demo-misechef-lunch-refinement`, backed by loopback Firestore/Auth/Storage Emulators. A `demo-` identifier is not evidence of a provisioned cloud project. Actual emulator OTP-issued identities, durable private receipt storage and access denials already passed.
- Lalamove's existing source maps `misechef-beta-fa4bf` to `sandbox` and fixes the host to `https://rest.sandbox.lalamove.com`. Secret Manager metadata confirms enabled version 1 at `projects/16155495480/secrets/LALAMOVE_API_KEY/versions/1` and `projects/16155495480/secrets/LALAMOVE_API_SECRET/versions/1`. Only names/version states were read. Their values and account identity have not been verified in this run.
- `.firebaserc` points the existing Beta Storage target at `misechef-beta-fa4bf.firebasestorage.app`; this is Shared Beta storage, not an isolated receipt-testing bucket. No bucket objects were accessed.
- Existing GitHub `beta` Environment references `FIREBASE_SERVICE_ACCOUNT_MISECHEF_BETA`; its name was verified without accessing its payload. Existing workflows bind that credential to protected Beta operations. It is not a blanket authorization to borrow it for new infrastructure or alter Shared Beta.
- The prior delivery report records a successful historical Beta Sandbox quotation without booking. That evidence identifies an existing configuration; it does not certify the new lunch workflow's live route/date behavior.
- Cloud Beta Auth configuration lookup returned HTTP 403. Consequently its enabled providers, fictional test numbers and SMS policy are not certified. No credential fallback or permission escalation was attempted. The lunch preview's approved current phone fixture setup is strictly Auth Emulator OTP exchange.
- No isolated-project service-account credential, isolated project identifier or local Lalamove credential environment variables are configured for this task. Production authority still approves the old deployed source, not the lunch candidate; no authority was changed.

**Finding:** existing Sandbox references are available, but no suitable dedicated Firebase cloud acceptance environment has been identified. An approved isolated project and a scoped credential binding remain necessary. Per the user's latest instruction, all provider/cloud verification and real SMS are on hold pending specific approval. No provider request, SMS, cloud receipt upload, Shared Beta change or booking has occurred.

## Simplest proposed isolated setup — approval required

Use one dedicated Firebase/Google Cloud project, proposed name `misechef-lunch-acceptance-<unique-suffix>` (not created; availability unverified). Keep the accepted application and local Firestore workflow unchanged. Enable only the cloud Auth and private Storage resources needed for the checks; do not deploy application Functions or Hosting. The owner may provision this project and the security configuration, or separately authorize that narrow setup. The current instruction prohibits deployment, so provisioning/applying cloud security configuration is not assumed authorized.

1. **Project and billing:** a dedicated project with a linked billing account/Blaze plan, private default bucket and test-only service account. Use no customer data or production copies. Choose the intended verification region explicitly; the bucket's region affects cost and latency. Add a small budget alert; an alert is not a hard spending cap.
2. **Sandbox access:** reuse the existing Sandbox account only with approval of that account and exact two Secret Manager bindings. The owner can supply the secure binding without sending values in chat. Before any request, verify the credential environment in memory and retain only a Sandbox-match boolean, not the credential or its prefix/value. Do not copy payloads into another project, files, GitHub, logs or the browser. If account isolation requires a separate Sandbox key pair, the owner can create it in Partner Portal and identify its approved secret references. No new key is needed merely because the references were initially missing locally.
3. **Phone auth:** enable Phone sign-in and the specific local test origin/reCAPTCHA configuration in the dedicated project. Confirm the real test number and recipient consent before sending anything. Initially propose one SMS, with at most two additional retries only if approved (three total). Exercise the normal browser app-verification flow; no disabled verification, fictional-number shortcut or custom-token substitution may stand in for real SMS evidence. The recipient enters the one-time code privately. Verify ID-token project audience, provider/phone claims and rejection of unverified or disabled identities.
4. **Storage and IAM:** the owner applies deny-by-default Storage Rules matching the existing private receipt behavior, uniform bucket-level access and public-access prevention to the dedicated bucket. Grant the test runner only scoped receipt object read/write/delete permissions on that bucket and service-account signing permission for the test identity. The application identity must not receive public bucket access or project-wide Owner/Editor privileges. The provisioning owner handles Auth/provider configuration, Rules/IAM changes, billing and API enablement separately from runtime test access. No long-lived service-account key is required; use an approved short-lived/impersonated credential binding.
5. **Local-only verification runner:** use the existing domain/provider/storage implementations with loopback workflow data and explicitly selected cloud Auth/Storage clients for the dedicated project. Verify the real phone token before passing that identity into the existing local boundary. Real-service checks certify those external components; they do not turn the emulator-only candidate into a deployable cloud app. No activation gate is relaxed.

Minimum required approvals/access: project identifier and owner; billing budget; approved Sandbox account and secure two-secret references; permission to create isolated Auth/Storage configuration (or owner-provisioned resources); scoped object/signing access; local authorized origin; exact SMS recipient number and attempt limit. No access to Production is needed. No Shared Beta resource modification is needed. Reading existing Sandbox secrets for verification also waits for explicit approval; a metadata reference is not approval to use the payload.

### Proposed verification evidence

| Check | Procedure after approval | Passing evidence |
| --- | --- | --- |
| Sandbox quotes only | Allowlist Sandbox host and city/quotation endpoints; use the existing adapter. Quote pickup + one shared destination, then two distinct nearby destinations; exercise weekly date schedules and supported stop splitting using synthetic/public test addresses. Retrieve quote and test normal expiry. Deny all `/orders` and booking/cancellation transports. | Sanitized request IDs, response status, MYR integer totals, exact stop/date/service binding and expiry; no contacts, keys or Authorization headers logged. Sandbox prices are mock values and cannot certify Production prices. |
| Real phone authentication | Dedicated project's normal Phone Auth/reCAPTCHA flow, approved number and limited attempts. Verify returned token and reject wrong-audience/unverified/disabled identity cases using dedicated test accounts only. | Masked recipient, delivery timestamp, successful project/provider claim checks and negative-case results; no OTP/token saved. No existing customer identity is disabled or modified. |
| Cloud private receipts | Through existing receipt upload/private-preview implementations, store synthetic receipt, restart the local runner and compare digest/size. Check anonymous and ordinary/other-customer direct access denial; authorized merchant short-lived signed URL; expiry; private/no-store headers. Test unauthorized merchant and repeat payment handling against local synthetic records. | Object generation, SHA-256/size persistence, IAM/Rules denial outcomes, manager authorization and URL expiry results, unchanged payable snapshot and idempotent confirmation. Delete only explicitly disposable fixtures after evidence capture. |

### Additional costs

Firebase Phone SMS and Cloud Storage require a billed/Blaze project. Google lists Malaysia SMS at **US$0.24 per message** and the first ten daily SMS as not billed. Conservatively budget **US$0.72 for three Malaysian attempts before allowances/taxes**; real charges depend on destination and account pricing. [Identity Platform pricing](https://cloud.google.com/identity-platform/pricing), [Firebase SMS requirements](https://firebase.google.com/docs/auth/faq-and-troubleshooting).

Storage is usage-billed for objects, operations and transfer, with region-dependent allowances. A handful of synthetic images and short runs should be small usage, but no zero-cost guarantee is made. Propose an overall **US$2 test-spend allowance**, a **US$5 billing alert**, limited object count/size and at most three approved SMS attempts. No paid Functions/Hosting deployment is proposed. [Storage billing requirements](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024), [Firebase pricing](https://firebase.google.com/pricing).

Lalamove Sandbox returns mock prices; the proposed quotation-only procedure creates no delivery order or delivery fare. Account/API terms still need owner confirmation; no wallet top-up is proposed. [Lalamove API reference](https://developers.lalamove.com/), [Malaysia API setup](https://www.lalamove.com/en-my/business/api-solutions).

## Production release boundary

The accepted candidate deliberately registers no new lunch callable/scheduler on Production or Shared Beta, and `requireLunchCandidateEnvironment` rejects non-emulator projects. Its cloud activation/provider/auth/storage configuration has not been approved or implemented. The candidate is therefore **not yet a functional Production lunch release**, even if protected regression CI passes. This report does not label an inert deployment as launch readiness.

After approved isolated checks, prepare a separately reviewed operational activation change without changing the accepted UI or feature scope. Bind only approved project/provider/storage identities, retain all payment/authorization/expiry safeguards, update the compatible paused recovery onto that exact source, and rerun protected CI for both exact SHAs. Production full-resource release, new callable/scheduler registration, release authority changes, any required preview and final cloud control-plane proof remain separate gated steps requiring explicit final approval. The existing protected Production workflow expects a Beta-tested candidate; the current no-Shared-Beta instruction must be respected rather than bypassed or described as fulfilled by emulator tests. No deployment workflow was started to obtain validation results.

Do not revert to a pre-feature source tree after reservations or receipts exist. Use only the compatible forward recovery that retains saved records and payment handling. It still requires approval and protected release checks; no recovery deployment is pre-authorized.

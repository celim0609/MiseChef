# Payment recovery and cancellation Phase 1

Production diagnosis was read-only. MC-1201-6KHT has no saved phone and no bound provider link. Its creation calls received Curlec HTTP 400 followed by empty recovery lookups. A synthetic request against the existing Beta Test merchant reproduced `customer contact is required, please fill it in to continue`; adding a synthetic Malaysian phone created a Test link that was immediately cancelled. No customer order or Production provider object was changed.

Pending Payments did not render the existing order-management component, so Cancel and Delete were missing. Cancellation/deletion previously required a separate payment-link cancellation; an unbound cancel could enter the creation path. This change reuses existing actions, authorizations, reconciliation, and timeline audit; Delete is Owner-only. New Curlec attempts validate contact before claiming, serialize POSTs, and release a definitely rejected initial creation. Ambiguous earlier POSTs remain protected. All retries retain the original unique provider reference.

## Reusable live Beta fixtures

`node scripts/qa/paymentRecoveryBeta.mjs <verified-live-sha>` verifies the deployed Beta fingerprint, authenticates dedicated synthetic QA accounts from a local 0600 JSON file (`MISECHEF_BETA_QA_AUTH_FILE`, default `/tmp/misechef-beta-stability-qa-auth.json`), and creates labelled synthetic orders through deployed callable APIs. The file contains `owner` and `manager` entries with dedicated `qa-stability-p1-<role>-...` UID, email, and password. Never use customer credentials. Temporary QA memberships are removed in `finally`; fixture order/audit records remain soft-deleted for inspection. No store or provider configuration is changed.

The Curlec response-loss fixture is exclusively synthetic and deliberately clears its own saved provider ID, then retrieves the same provider link. No charge is made. If existing Beta test checkout is disabled, creation/retrieval/cancellation E2E is explicitly reported blocked; the script does not enable it. Endpoint QA does not substitute for signed-in browser layout QA.

## Safety limits

A historical attempt with no provider ID and no persisted definite-rejection proof is not cleared by an empty provider lookup. It needs authoritative provider reconciliation; this is a remaining blocker for MC-1201-6KHT if its link cannot be found. No force-clear, dummy secret, configuration change, financial rewrite, or Production deployment is included.

Existing paid soft-deletion semantics retain payment, pricing, provider references, and audit records. Captures observed during link cancellation reconcile first and stop the requested order cancellation/deletion. Smart Delivery Phase 2, order editing, pricing, webhook verification, and project-specific secret declarations remain intact.

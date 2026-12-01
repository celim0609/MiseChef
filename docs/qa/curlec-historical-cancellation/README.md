# Historical Curlec cancellation incident

Production baseline: `297d99c7a81a7595f20f20c1a22c6b31d1197384`. Affected order: MC-1201-6KHT, attempt `5001a27727de95ca1de0d57f895e06b1cc732771ad43ca410f20809c2da6f60c`, provider reference `mcp_5001a27727de95ca1de0d57f895e06b1`.

Read-only live reconciliation on 2026-12-01 at 17:00 UTC used the saved merchant fingerprint and Production secret version 1. Exact-reference GET and complete merchant collection reads from 14:31:35 through 17:00:39 UTC returned HTTP 200 with zero links and zero payments. The saved attempt expired at 16:36:35 UTC, has no provider ID, capture ID or creation lease, and is still pending. Original Cloud Run diagnostics record six HTTP 400 BAD_REQUEST_ERROR creation failures and empty recovery lookups. The original upstream response body was not persisted and cannot be reconstructed; an earlier Beta Test reproduction established that missing contact is rejected. No new Production link was created during investigation.

## Runtime correction

Cancellation failures previously passed through creation recovery and became misleading “retry to recover the same link” messages. Cancellation now returns an Owner/provider reconciliation reference and explicitly says not to create a link or add a phone merely to cancel. An empty lookup still does not automatically unlock an ambiguous historical attempt.

Positive initial HTTP rejection proof is persisted before recovery GETs, so a lookup outage cannot lose this evidence. A later cancellation can consume the same server-held proof after a successful empty lookup without another POST or contact. Duplicate/reference messages and malformed/empty error bodies cannot become non-creation proof. Older ambiguous POSTs remain protected.

## Incident-specific audited recovery

`scripts/qa/recoverHistoricalCurlecAttempt.mjs` is GET-only/dry-run by default. Production scope is pinned to the affected order; Beta accepts only labelled synthetic orders. It derives the actor from the authenticated gcloud account, resolves that account to Firebase Auth, and reuses server-side Owner authorization. It requires original time-correlated rejection logs, matched merchant credentials, an expired attempt plus a 15-minute quiet period, no creation lease/history, no provider/payment/refund references, no grouped/completed/delivery operations, and entirely empty link/payment collections in the incident window. Any activity or uncertain response aborts. It never creates or cancels provider objects.

`--apply --confirm='CANCEL MC-1201-6KHT' --reason='<Owner review reason>'` repeats all live checks. One Firestore transaction rechecks Owner access, complete order/attempt snapshot hashes and evidence freshness, writes an existing `storePaymentAttemptVerifications` audit record, closes the attempt, and cancels the order. Payment amounts, pricing, products, fulfilment snapshots, original attempt and financial history remain retained. This is an explicit Owner incident review using cumulative evidence, not a claim that a single empty lookup proves non-creation. Original response-body unavailability is recorded in the audit. No general customer-facing unlock or permission exception is introduced.

Example assessment (does not apply):

```
node scripts/qa/recoverHistoricalCurlecAttempt.mjs \
  --project=misechef-fa4bf --order-id=OAILsyZ24anmsiHI8yrM \
  --rejection-evidence=/path/to/original-cloud-run-diagnostics.json
```

Synthetic Beta validation uses a disposable QA workspace owned by the authenticated operator. A Manager in another workspace is denied; no grants are added to bypass that check. Synthetic expired failure cancellation is tested against actual Beta Test provider GETs, with paid and ambiguous error fixtures blocked. Test checkout and payment configuration remain unchanged. No Production code deployment is included in this Beta candidate.

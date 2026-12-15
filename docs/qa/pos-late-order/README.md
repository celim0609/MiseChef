# Simple POS Manual Order — 15 December 2026

Production baseline: `9160ae3b262675ae7a8cd8286b94b6a3a3a747f3`.
POS-only source port: approved Beta-tested `8f40f92230583cb4446b0a7f146a7cca3422eee2`.

Prepared in a separate worktree. Invoice V4 source, Invoice V4 development refs/worktrees, Production Rules, Functions entrypoints and release safeguards remain outside this diff. Renewed Production approval is required after protected checks and Beta acceptance of this clean candidate. The integrated shared Beta must not be overwritten: its existing ancestry check and unrelated Invoice V4 work remain protected. A supported isolated Beta route is required before deployment of this Production-only line.

## Final workflow

Add Order and the Manual Order editor use normal operational entry for every date. Remove the Historical Audit selector, receipt, historical fee/reason/checkout messaging, submission branch, and the complete historical lookup section. No replacement mode, page or confirmation is added. Payment-link deadlines ignore elapsed service instants while preserving minimum provider windows for future meals. Preserve Paste Order, customer information, per-line dates and addresses, Weekly Menu/5-Day Plan pricing, add-ons, promotions, discounts, payment and sales paths.

Owner/Manager may enter a manual delivery fee without a reason. Existing saved reasons and operator/time attribution remain in server snapshots. Optional supplied reasons remain validated. Explicit legacy historical audit requests retain their server-side reason, role, dated-price and audit-only safeguards. Historical collections, logs, readers and Firestore Rules are not removed or migrated.

Delivery estimates include only future instants. Past dates and elapsed same-day times remain ordinary order data and do not call Lalamove. Scheduled booking preview and both legacy/daily dispatch paths reject elapsed slots rather than converting them to instant pickup, including a final check before submission. Explicit instant delivery continues through its existing path. Existing booking reconciliation/idempotency protections remain.

## Validation

Cover absence of all audit and lookup UI in both complete forms; normal late paid/pending payloads; reason-free fees, exact cents and role restrictions; retained weekly pricing/add-ons/promotions; past/elapsed quote exclusion; future booking success; no submission if a time elapses during requotation; unchanged historical records/audit safeguards.

Run TypeScript, frontend/model, Functions and protected Firestore/Storage integration suites. Use an approved isolated Beta route without changing existing release safeguards or the shared Invoice V4 integration; verify its exact source manifest and asset hashes and inspect the entire live Add Order form and Manual Order editor before requesting Production approval. Local test success alone is not live Beta acceptance.

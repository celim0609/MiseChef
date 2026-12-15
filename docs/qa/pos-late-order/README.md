# Simple POS Manual Order — 15 December 2026

Base: verified live Beta `c99ef8ca60c468d7c5a1447cfa16d3b81cd379a4`. This supersedes the optional audit control introduced in that release. Production requires successful Beta interface verification and user approval.

## Final workflow

Add Order and the Manual Order editor use normal operational entry for every date. Remove the Historical Audit selector, receipt, historical fee/reason/checkout messaging, submission branch, and the complete historical lookup section. No replacement mode, page or confirmation is added. Payment-link deadlines ignore elapsed service instants while preserving minimum provider windows for future meals. Preserve Paste Order, customer information, per-line dates and addresses, Weekly Menu/5-Day Plan pricing, add-ons, promotions, discounts, payment and sales paths.

Owner/Manager may enter a manual delivery fee without a reason. Existing saved reasons and operator/time attribution remain in server snapshots. Optional supplied reasons remain validated. Explicit legacy historical audit requests retain their server-side reason, role, dated-price and audit-only safeguards. Historical collections, logs, readers and Firestore Rules are not removed or migrated.

Delivery estimates include only future instants. Past dates and elapsed same-day times remain ordinary order data and do not call Lalamove. Scheduled booking preview and both legacy/daily dispatch paths reject elapsed slots rather than converting them to instant pickup, including a final check before submission. Explicit instant delivery continues through its existing path. Existing booking reconciliation/idempotency protections remain.

## Validation

Cover absence of all audit and lookup UI in both complete forms; normal late paid/pending payloads; reason-free fees, exact cents and role restrictions; retained weekly pricing/add-ons/promotions; past/elapsed quote exclusion; future booking success; no submission if a time elapses during requotation; unchanged historical records/audit safeguards.

Run TypeScript, frontend/model, Functions and protected Firestore/Storage integration suites. Deploy the exact descendant candidate with the protected Beta Release workflow, verify the live manifest and asset hashes, and inspect the entire live Add Order form and Manual Order editor before requesting Production approval. Local test success alone is not live Beta acceptance.

# Invoice V4 Production candidate

Base: `7687068601e57a8f50a783de97e6a33bdefcbc77` (verified against the public Production release manifest).

This change transfers the locally accepted Invoice history/detail UI, direct accounting recording, verification policy and audit display onto the current Production tree. The earlier Invoice V4 server/rule prerequisites are included because Production still has the Invoice V2 endpoints. No preview fixtures are part of the application release.

Scope is Invoice-only. POS, Set Sharing, accounting projections, payment/delivery implementation, indexes and Storage rules remain identical to the base. Shared `functions/index.js` declarations and Firestore rules outside Invoice sections are compared against the exact Production base by `invoiceReleaseScope.test.ts`; exact shared-file Invoice exceptions are pinned in the existing POS preservation test.

The existing confirmed expense-only API is preserved for cached Production clients. V4 requests use the protected V4 accounting transaction, and legacy requests retain their existing implementation. New UI recording uses saveInvoiceFinancials. Recorded amendments retain explicit reasons and verification, and all paths retain duplicate/permission/closed-period/revision checks. Verification metadata and financial snapshots are server-controlled.

Historical accounting and attachments are preserved. Confirmed historical batch execution remains restricted to the existing Beta project check; Production batch execution is disabled. This release does not run recovery, migrate data, post historical expenses or alter Shared Beta.

Validation uses immutable trusted candidate workflows and local demo-project emulators only. No Production release workflow may be dispatched until the user approves the exact final release SHA. Final candidate/recovery SHAs and evidence are recorded in the external readiness report after validation.

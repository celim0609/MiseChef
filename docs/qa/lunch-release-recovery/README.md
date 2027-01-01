# Compatible Lunch Group recovery candidate

Parent: approved candidate `d2bcb2134c9ee77c8c75ea1e14b71ee36b4d5de7`. This is a forward recovery descendant, not a rollback to the pre-feature schema.

The only runtime change is at the existing callable boundary: authenticated `create` and `reserve` operations fail closed with a temporary-pause message before database/provider access. This stops new commitments, including replacements. Existing get/list/review, merchant-authorized quoting/closure, receipt upload/private preview, actual-funds confirmation, duplicate prevention, expiry, audited exceptions and paid-only final reconciliation retain their original implementations. No data is deleted, migrated or repriced. Existing customer and merchant UI bytes are unchanged.

The candidate's emulator-only activation gate is deliberately preserved. This recovery candidate is staged for the current frozen candidate; it is not approved for cloud deployment. If a subsequent environment-activation change is reviewed, the equivalent pause must be rebased onto that exact final source and revalidated, retaining the activated read/payment/expiry paths. Deploying an old pre-feature tree after customer records exist is not a compatible substitute.

## Verification

- 2 unit tests prove new commitments fail before database/provider access, while Production/Shared Beta and unauthenticated execution remain rejected: [recovery-unit.txt](recovery-unit.txt).
- 23 loopback Firestore tests pass: all 21 original integration cases plus single-day and weekly pre-existing reservations taken through the actual recovery callable to finalized payment and delivery: [recovery-integration.txt](recovery-integration.txt).
- Both recovery lifecycle cases preserve accepted financial snapshots and service-date counts, reject customer receipt viewing, require explicit actual-funds confirmation, deduplicate repeat confirmation, and retain final paid state.
- The unchanged original integration cases retain concurrent capacity, private Rules, submitted-receipt protection, expiry, restrictions, replacement eligibility and immutable charge checks.
- `src/`, Firestore/Storage Rules and indexes, financial/domain logic, provider adapter and endpoint registration have no changes relative to the approved SHA.

Protected CI results and final candidate SHA are recorded in the separate Production readiness report. No deployment, provider booking, real payment or Shared Beta change is part of this candidate.

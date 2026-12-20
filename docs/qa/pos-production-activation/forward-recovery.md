# Forward recovery artifact

Parent activation release: `8b64cbd20ac4e2c20512848b193d854bfd0e99ac`.
Approved operational recovery source: `f05d6c810702b028719bae901027f173f4af4fd0`.

This candidate is a forward descendant of the exact activation release. It preserves the accepted POS UI, financial readers and existing schemas, carries the approved recovery implementation byte-for-byte in manual order saving, delivery lifecycle, merchant booking and booking UI, and disables the scoped application activation flag.

New V2 writes and new V2 bookings are rejected. Existing accepted financial snapshots, payment-link validation/idempotent settlement, known and uncertain booking records, repeat confirmations, reconciliation, refresh and cancellation retain the approved compatibility behavior. No canonical records are migrated, deleted or rewritten.

Recovery tests assert the intentionally disabled release path, rather than skipping activation/negative-context tests. Complete operational/financial certification uses the exact committed candidate with fake providers and synthetic fixtures. Original approved rollback worktrees remain unchanged.

This is an artifact for final review, not authority to deploy. Any actual recovery must pass the protected controller, then-current ancestry, exact approved-SHA authority and environment review. Shared Beta and Invoice V4 are unchanged. No deployment is performed by preparing/publishing this artifact.

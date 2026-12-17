# Phase 1A review record

Baseline: b72798dbb5d37d732aa3632b3127cd353efc131a.
Isolated branch: feat/pos-delivery-phase1a. Original checkout and Invoice V4 are untouched.

Scope: functions/posTripCharges.js, functions/posTripCharges.test.js,
functions/manualPosDraft.js, functions/manualDeliveryCompatibility.test.js, this record.
No UI, provider operations, payment operations, deployed write path, Rules, release workflow,
history acceptance or Invoice V4 implementation changes.

The server-only V2 contract distinguishes unresolved charges from explicit zero, binds charges
against canonical trip identity plus requested time and arrangement, sums integer minor units once
per canonical trip, checks operator authority and order revision, and accepts quoted charges only
from an explicitly server-verified quotation map. That map must never be populated from client data.
Store timezone schedule classification reuses posScheduleTime. Apply-to-all creates manual charge
records containing only identity/binding/amount; it never copies quotation or provider state.

Snapshots carry customerDeliveryFee and finalDeliveryTotal compatibility scalars plus trip rows.
Saved order totals have precedence over either format. Legacy order-level fees are not split or added
again. No read mutates historical data.

Rollback foundation commit: 8e0709736d3a6d71cdcc23e3d309ad9f83ca32f9. Its reader is tested with
legacy and V2 fixture totals. This is not yet a certified deployment rollback candidate: complete
payment-link, invoice, receipt, reporting and provider-path integration certification remains a gate
before any deployed V2 writes. TRIP_CHARGE_WRITES_ENABLED=false and there is no save-path wiring.

Revision checks here validate the contract only. Persistence-time transactional rechecks remain
required when Phase 1B wires this module into existing order transactions. Verified quotation loading
must preserve existing binding, Buffer, Maximum Extra Cost, expiry, environment and price protections.
Booking state is intentionally absent from customer charge snapshots; Phase 1C owns operational
eligibility and explicit confirmation. Provider cost changes cannot reprice accepted charge snapshots.

Financial fixture results: explicit customer zero -> 0; customer-arranged manual 500 minor -> 500;
two trips at 250 each -> 500; twenty meals sharing one trip at 500 -> 500; legacy and V2 total of
500 coexist -> 500, never 1000. Negative, duplicate, orphan and unresolved charges fail closed.

No deployment, historical migration, backfill, provider call or live payment is authorized by this record.
Phase 1B and Phase 2 have not started. Review Phase 1A before continuing.

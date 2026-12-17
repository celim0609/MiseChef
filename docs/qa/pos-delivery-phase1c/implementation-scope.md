# Phase 1C scope recorded before implementation

Baseline: 7337d53947bd2b7f15bdff853f07dcebae74b4f4.
Branch/worktree: existing feat/pos-delivery-phase1a, initially clean.
Rollback a0d32e34c54ac91d02060897293b98a3b406d91f remains untouched.

Existing explicit merchant preview/confirmation is reused. It currently excludes manualOrder;
Manual POS records have no saved pickup/service context. Add server-derived operational context
for explicitly Store-arranged trips without that context, sourced from the authorized store,
and persist it only under the trip operation. Existing saved delivery context remains unchanged.
Recovery/cancellation use the trip's saved operational context, not today's changed Store settings.
Revalidate authority, schedule in configured timezone, details, revision/accepted pricing and explicit
quotation confirmation transactionally at preview, claim and immediately before provider submission.
Keep existing pricing protection formula byte-for-byte; no customer financial writes during booking.
No automatic booking, no migration, no new deployment entrypoint or release guard changes.

Expected affected implementation files:
- functions/providerTripEligibility.js (new operational eligibility/context helper)
- functions/storeDelivery.js (per-trip context, transactional permissions/pre-submit check, timezone)
- functions/storeManualDelivery.js (reuse eligibility, explicit confirmation/context binding)
- functions/posDeliveryQuotes.js (eligible target selection and configured timezone)
- src/modules/store/DeliveryDispatchAction.tsx
- src/modules/store/ManualDeliveryBooking.tsx
- src/modules/store/services/deliveryService.ts and types.ts (additive trip/context types)
Focused synthetic unit/emulator and UI-render tests plus affected application preservation pins;
Phase 1C QA documentation. No CSS/layout redesign, Rules, release workflows, Invoice V4 code,
Production History or deployed persistence configuration changes.

Follow-up source inspection identified an additional enclosing Manual Order guard in
StoreOrdersPanel.tsx. Remove that guard so the existing per-trip review component is actually
reachable in Order details as well as POS; no layout, actions or pricing controls are added.

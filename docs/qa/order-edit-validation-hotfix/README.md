# Confirmed fulfilment editing and Owner operational overrides

Production fingerprint inspected: `45014795b716ca761543f62bb383fdd3bd81bb01`. Beta base: `080555846fbd1d3603cbe2597f4ff1f602f97a1e`. Smart Delivery Phase 2 source is unchanged. Production remains approval-only. The earlier `82db4a0` release was cancelled before authentication/deployment when the Owner override request superseded it.

## Root cause and permission audit

The Edit Order Details server called `validatePreOrderSchedule` on a time change. `getValidPickupDates` adds one day after cutoff to the earliest booking offset. At 2026-11-29 23:34 MYT, earliestDays=1 plus a passed cutoff excludes November 30. This reproduces the reported message without changing real orders. Exact order-specific Store settings were not supplied. Metadata edits already bypassed booking availability.

Before this change, Manual POS treated active Owner and Manager roles identically: both could bypass booking dates, hours and availability without explicit operational confirmation. Edit Order Details allowed only same-date time/address changes and incorrectly applied customer booking availability to a changed time. Existing actor/role authorization, private `editAudit`, private notes and order timeline infrastructure are reused.

## Permission matrix

| Action | Owner | Active Manager, no Store grant | Active Manager, Owner Store grant | Other POS operators |
| --- | --- | --- | --- | --- |
| Manual POS creation within normal policy | Yes | Yes | Yes | Existing role/catalog limits |
| Manual POS cutoff, closed/unavailable dates, lead time/horizon or hours exception | Confirm + reason | No | Confirm + reason | No |
| Confirmed-order customer details/remarks | Yes | Yes | Yes | No |
| Future time on unchanged confirmed date, within hours | Yes | Yes | Yes | No |
| Future date rescheduling | Yes; exceptions need confirmation + reason | No | Yes; exceptions need confirmation + reason | No |
| Outside-hours future time edit | Confirm + reason | No | Confirm + reason | No |
| Future delivery address edit | Financial-review acknowledgment | Financial-review acknowledgment | Financial-review acknowledgment | No |
| Grant/revoke Manager operational overrides | Confirm + reason | No | No | No |

Authorization applies to all active Managers for that Store; default is denied. It is stored in a callable-only `stores/{storeId}/orderManagement/permissions` document, not the Manager-editable public Store settings. Owners can manage it in Manual Order or Edit Order Details. Store-level permission changes are audited privately; permission changes through an order also appear in that order's audit. Transactions re-read role, delegation and relevant Store policy. Direct client policy/audit writes are denied, including Owner direct writes. Existing financial role permissions for discounts, manual delivery fees and payment receipt verification are unchanged; this new delegation governs booking-policy exceptions and date rescheduling.

## Behavior and protections

Unchanged dates are grandfathered for time-only edits. Changed dates use normal availability to generate warnings; only authorized operators may confirm exceptions. Warnings precede any save, require explicit confirmation and a nonblank reason of at most 500 characters, and are audited with actor, server timestamp and before/after values. The browser retries only the explicit operational-warning response; cancellation and unrelated errors do not retry.

Malformed dates/times and rescheduling into the past remain hard failures. Past scheduled slots, completed fulfilments, active/unknown delivery bookings and fully Completed/Cancelled/deleted orders remain protected. Booking locks conservatively apply to the whole order. Pending manual drafts use their existing editor; paid manual orders cannot be repriced through it. Group/instant flows remain outside the restricted order editor. Historical Manual POS entries can still be recorded with authorization and a reason; they never create a provider booking. Historical financial audit collections are unchanged.

Canonical Weekly Set fulfilments can be rescheduled independently while preserving the selected meals, allocations and paid pricing snapshots. Legacy Weekly Sets without canonical fulfilments remain metadata-only. Fulfilment IDs remain stable for operational history; stored trip identities and requested-time metadata follow changed schedules. Conflicting schedules or duplicate delivery trips are rejected rather than silently merged.

Address edits require explicit financial-review acknowledgment server-side, mark `deliveryFeeReviewRequired`, clear stale map coordinates, and preserve the original fee. Additional charges and bookings require separate financial/provider workflows. Rescheduling does not reprice paid items, rewrite payment amounts, alter financial records or create provider bookings. Existing provider quotation, coverage, future-time and booking restrictions are unchanged. Customer checkout policy and validators are unchanged.

## Validation

Local checks: 773 Functions tests; 550 Store model/UI tests; TypeScript; Beta-mode Vite build. The emulator suite contains 79 Firestore/Storage integration tests including the explicit Store permission flow, grant/revoke, forged Manager and direct-write denial, confirmation/reason, paid Weekly Set rescheduling, unchanged dates, MYT boundaries, address financial review, legacy Weekly Sets, booking/completion locks and paid snapshot preservation. Record the final emulator and protected CI release outcome with the release report.

Two legacy preservation tests have narrow, exact exceptions for the explicitly requested Manual POS permission/audit and explanatory UI changes. All other protected code pins remain intact. No customer booking or Smart Delivery implementation changes are included. Live Beta release fingerprint verification and signed-in UI QA remain required after the protected Beta release. No Production deployment is authorized.

# Manual Order late entry — 15 December 2026

Started from the live Beta source `503d1d0ffc54b1a8b2fdbf532c833d93e22a5e47`, confirmed against the hosted release manifest. This change is for Beta verification before Production.

## Investigation and change

`StorePosPage` classified the entire cart as historical whenever any fulfilment date was past. That disabled operational pricing, promotions, discounts and payment and routed the order into the audit collection. Both paid external checkout and pending Manual Order also rejected past dates server-side, and manual payment confirmation rejected orders whose meal date had elapsed. The Add Order menu resolver treated a past service date as a historical-price request. Payment link expiry was capped by the earliest fulfilment, including past dates.

Normal Manual Order now defaults to operational entry for past, current and future dates. Owner/Manager can explicitly select Historical Audit in the existing form; opening a new order resets the selection. The existing audit reason, collection, dated-price checks and absence of financial side effects remain. Staff restrictions and Store ownership checks remain.

Late operational entries use the same retained menu, canonical price, promotion, discount, payment, reservation and sales data paths as other orders. Payment links ignore past calendar dates when choosing their deadline, retaining current/future minimum payment windows and the two-hour maximum.

Delivery quotation excludes past calendar dates and validates every remaining schedule before requesting a provider quote. A past-only cart receives a zero-provider-cost estimate without provider calls; an agreed customer fee can still use the existing authorized manual fee. Explicit audit requests cannot quote. This does not introduce any booking calls: Manual Orders and externally arranged deliveries retain the existing operational delivery workflow. No new order type, page, confirmation, schema migration, reporting calculation or Production resource is introduced.

## Validation

Regression coverage includes mixed past/today/future lines, retained weekly prices, late payment confirmation with duplicate protection, late payment links, explicit audit isolation, role restrictions, past-only zero-provider estimates, mixed-date quotes, and elapsed current delivery-time rejection before provider calls.

Local TypeScript and diff checks pass. Frontend/model and Functions suites pass. Firestore/Storage integration checks and protected Beta release verification must pass before this is considered deployed; local tests alone are not live Beta acceptance.

## Beta acceptance

Verify an Owner/Manager order containing past, current and future meal dates stays in normal payment mode, retains weekly pricing and eligible promotions/discounts, appears in normal sales after payment, and makes no past-date booking. Check current/future delivery schedules with valid and elapsed times. Separately select Historical Audit and verify that only that selection uses the audit-only path. Production promotion follows successful Beta verification.

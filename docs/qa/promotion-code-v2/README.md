# Promotion Code V2 — isolated Beta development

Status: implemented for consolidated Beta integration; authenticated Beta acceptance and protected release pending.

Local validation: 797 Functions regressions, 560 store frontend/model regressions, 19 pricing regressions and 3 management/reservation lifecycle tests passed. Exact source fingerprints were advanced only for reviewed Promotion V2 additions; existing role/payment/delivery behavior remains covered.

Operational restriction: an unpaid order with a reserved code retains its saved price for customer/remark edits. Changing its cart/code requires cancelling the unpaid reservation and creating a new draft; it is never silently repriced. Manager cannot delete or restore codes; restored codes stay inactive.
Base: 0887a1d18e56f6cb384d4aab1f8841722d468fb6, verified on Beta and Production after protected Production release 47086237807. Retained pre-ticket rollback: bbf0ae4a691f5248973fda8f9eeea85280d368d3.
Branch: feat/promotion-code-v2. Do not mix changes back into the exact Customer Ticket V2 release. Promotion Code V2 is Beta-only until separately approved for Production.

## Recovered business requirements

Enhance the existing code system and server-side integer-cent calculations. Preserve legacy codes, member restrictions, daily/total limits, reservation reconciliation, expiry and Asia/Kuala_Lumpur boundaries.

- Percentage or fixed RM discount; minimum eligible product subtotal and quantity.
- Product/category restrictions sourced from the server catalogue; optional required fulfilment dates.
- One discount per order or repeated complete eligible bundles; configurable stacking restrictions.
- GG3DAY: one eligible healthy meal on each of 7, 8 and 9 December 2026; base bundle RM41.70; fixed RM5.70 discount; RM36.00 after discount.
- Two complete bundles receive RM11.40 discount. Three meals on the same date do not qualify.
- Delivery fees and add-ons do not contribute to this bundle's qualifying spend or discount. Guests and members qualify. Do not stack with Weekly Discounts.
- Keep checkout, POS, pending edits, payment snapshots, invoices and reporting consistent. Never silently reprice existing paid orders or rewrite financial history.

## Management requirements

Create, Edit, Duplicate, Activate/Deactivate, Owner-only soft Delete and Restore. Use Active, Scheduled, Expired, Disabled and Deleted filters, validity periods and redemption/reservation counts. Confirm deletion. Enforce authorization server-side using current Owner/Manager membership infrastructure; no new permission settings.

Preserve redemption history and usage counters on edit/deactivation/deletion/restoration. Duplicate requires a new code identity and independent counters, without changing the original. Disabled/deleted codes cannot accept new redemptions; existing reserved attempts must still reconcile safely. Keep existing index uniqueness/history references. Reuse each code's existing changes audit collection. Restore must not accidentally activate an expired or previously disabled code. Keep Owner-only lifecycle actions unavailable to Manager.

## Confirmed starting gaps and integration points

- functions/promotionCodePricing.js validates percentageBps and applies one capped percentage across all merchandise. It has no fixed discount, product/category restrictions, minimums or date/bundle matching. Existing no-stacking behavior must stay the default for legacy codes.
- functions/storePromotionCodes.js supports list/history/save/disable only. Its server membership check already permits active Owner/Manager with Business entitlement; lifecycle deletion needs an explicit Owner check. Existing changes/redemptions/counter/index collections are reusable and server-only.
- src/modules/store/StorePromotionCodesPanel.tsx and promotionCodeTypes.ts only expose percentage terms and Edit/Disable. PromotionCodeSummary.tsx assumes percentage display.
- functions/storePaymentsCore.js and storePromotionCodeCheckout.js share the pricing helper. Checkout reservations, gateway recovery and captured-payment transitions already have financial safeguards; do not relax them.
- functions/manualPosOrders.js and ManualPosOrders.tsx do not currently offer the same promotion-code flow. POS parity is an explicit implementation task, not something to claim from online pricing tests.
- Eligible dates must come from canonical server-validated fulfilments/healthy meal snapshots and allocations, not an untrusted browser date claim. Category eligibility likewise needs trusted product data.
- Existing exact-cent lineAdjustments feed daily pricing/reporting. New discounts must allocate only across eligible merchandise, preserving unrelated meals, add-ons, delivery fees and paid snapshots.

## Required validation before a Beta release

Use scenarios.json as the business acceptance contract, then implement unit/model, callable/transaction/permission and authenticated synthetic browser coverage. Include all five management lifecycle actions, simultaneous redemption limits, soft-delete/restore counters, paid-order immutability, pending re-open/edit, existing Curlec recovery, delivery pricing/trip reporting and Customer/Kitchen tickets. Use synthetic Beta data only; no real provider charge, refund, payment-link generation or customer mutation. Run all mandatory protected CI gates and the protected Beta Release workflow. No new Production deployment is authorized for this feature.

# Delivery trip pricing hotfix

Production source: e82f1cf9cb4d3ee9da63c11eb716b0ea1c6d6d00. Smart Delivery c8e7d0ed3e733c595d668edd431b57e06cc463ec remains a separate Beta feature and is not part of this Production patch.

Root cause: Manual Order and external POS builders keyed fulfilments by exact date/time. POS quotation then priced every fulfilment independently, including its buffer. Weekly Set lines had independent schedule inheritance; changes to the common time did not synchronize them with additional products. There is no automatic one-minute increment in quotation generation. The precise actions that produced the reported unsaved 12:20/12:21 draft cannot be proven from saved orders; different item time values and the grouping defect are reproduced by the recorded incident fixture.

Versioned server trip identity now uses the normalized full destination address (including unit), Malaysia local fulfilment date and an explicit session discriminator. Quantities, products, Places aliases and incidental one-minute differences cannot create additional charges. Retain requested item times as metadata, use the earliest incidental time for the trip and require review for conflicting explicit times or larger unclassified differences. Explicit sessions never merge with the default session, even if named `default`. Conflicting Places choices for one normalized trip require review before quotation.

New Weekly Set lines inherit common time, mode and destination independently of their week date. Item time/address overrides, explicit sessions and existing legacy draft times remain unchanged by common updates. Customer checkout already rejects duplicate dates rather than charging for them; it now carries the same trip identity into saved fulfilments and day pricing. Dispatch rejects duplicate or mismatched versioned identities and selects the accepted fee by trip rather than by date alone. No booking is performed by quotation, checkout, payment or kitchen changes.

## Recorded incident and validation

`functions/fixtures/deliveryTripIncident.json` records the reported allocation pattern and unchanged quotation assumption: 8 meal allocations on 5 dates, merchandise RM101.70, provider RM8.60/trip, buffer RM2/trip. Regression asserts exactly 5 trips, RM43 provider, RM10 total buffer, RM53 delivery and RM154.70 payable. This is a fixture reproduction, not a claim that a fresh provider quote will have the same price.

Tests cover normalization, quantities, Weekly Set/additional meals, separate addresses and lunch/dinner sessions, explicit one-minute time protection, quote binding and expiry, receipt/invoice amounts and five tickets, customer checkout duplicate rejection, and dispatch identity/accepted-fee consistency. Tests use local fixtures and emulators, never real paid records or provider bookings.

## Source-byte pin review

Original Production baseline hashes remain recorded in `isolatedPosScope.test.js` and `posUiPreservation.test.ts`. Narrow `approvedTripHotfixUpdates` maps pin exact reviewed replacement bytes for delivery identity, quote binding and charge matching. Payment gateways, promotions, Rules, indexes, configuration, history and unrelated code remain on their existing pins. No assertion or protected file was removed. Manual UI state/handler hashes were updated only for explicit session controls, common inheritance and override provenance; behavioral tests verify those changes separately. Existing pending-payment markup, payment confirmation and permission checks remain covered.

## Production impact audit already completed

The bounded GET-only audit on 2026-11-28 scanned all 142 saved Production orders: 0 candidate orders and 0 paid candidates with duplicate store-delivery date/address groups. Unsaved browser drafts are not visible to this audit. No historical orders, paid amounts, financial records or refunds were changed. Audit evidence is outside the source worktree in `delivery-trip-hotfix-evidence/production-impact-audit.json`; do not repeat unless new evidence requires it.

Production deployment requires explicit approval after protected Beta deployment and verification. Do not include Smart Delivery changes in the Production release.

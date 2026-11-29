# Isolated confirmed-fulfilment edit hotfix

Base: live Beta `080555846fbd1d3603cbe2597f4ff1f602f97a1e`, including Smart Delivery Phase 2. Protected Beta authority remains `06a37c0d30c47e037994454119a0461955df4ee3`. Production baseline remains `45014795b716ca761543f62bb383fdd3bd81bb01`; this candidate does not deploy or modify Production.

The expanded candidate `d7c60deb0756e9e239464bfad9b38b870e8cb459` is superseded. Its Beta Release run `46281261224` was cancelled while awaiting environment review; it never deployed. This is a fresh branch directly from live Beta, not a revert layered on the expanded candidate.

## Root cause

The existing edit endpoint passed changed delivery times to the new-order `validatePreOrderSchedule` function. That calls `getValidPickupDates`, which adds a day after booking cutoff. With a one-day lead time at 29 November 2026 23:34 MYT, 30 November is excluded for new bookings. Reusing that rule rejected a confirmed fulfilment date during a normal time edit. The error is reproduced deterministically; no real customer order or Store setting was changed.

## Scope

Only `functions/storeOrderEdits.js` and two explanatory strings in `EditOrderDialog.tsx` change at runtime. A same-date time edit validates clock format, future time in MYT (+08:00), and existing delivery operating hours or pickup time slots. It does not revalidate the confirmed date against new-booking cutoff, lead time, weekdays, unavailable dates or booking horizon. No override confirmation or reason is introduced.

Customer details and remarks continue to bypass fulfilment validation. Explicit unchanged slot values are no-ops; changed values on past, completed or booking-locked slots remain blocked. Existing Owner/Manager server authorization, audit records, stale-revision checks, order-wide delivery booking locks, address validation and original delivery-fee review behavior remain intact. Fully Completed/Cancelled/deleted, group and pending-manual workflows retain their existing restrictions.

Fast-track extension from `46867d4d6574e94067010113345595916518d76a`: the existing date/time inputs and server allowlist now permit Owner/Manager edits to unlocked future dates and times without new-booking cutoff/calendar checks or override prompts. Existing future-time, normal-hours, role, revision, completion and booking restrictions remain. Canonical Weekly Set future slots support individual date/time edits; legacy Weekly Sets without canonical fulfilments retain metadata-only editing. Mixed past/future orders can update metadata and unlocked future slots without changing historical slots.

No Manual POS behavior, Manager grant, authorization screen, operational override setting, permission document, reason prompt, pricing snapshot, payment amount, financial record, customer checkout validator, provider booking path, or Smart Delivery Phase 2 implementation is changed. Saved fulfilment/trip IDs and paid fee snapshots remain stable; dates/times and existing requested-time metadata change without adding fulfilments or fees. Collisions that would merge paid delivery trips or duplicate pickup slots are rejected. Financial mutations are still rejected by the existing field allowlist. No provider booking is created by editing. Existing normal operating-hour limits remain enforced.

## Regression validation

New focused tests reproduce the cutoff failure, validate tomorrow's time, retain normal hours, cover pickup parity, reject invalid dates/times and test MYT midnight/equality boundaries. New integration coverage checks metadata after cutoff, unchanged slots, paid mixed past/future Weekly Sets, protected historical slots, completion, invalid-date/financial-field rejection, snapshot preservation and legacy Weekly Set metadata. Existing role, booking-lock, audit privacy and paid-order assertions are unchanged. The weekly-delivery fixture now computes its next future Monday from the Malaysia business date instead of UTC; the original fixture starts failing at Sunday 16:00 UTC when its date becomes today in MYT. This fixture correction retains every customer-validation and payment/dispatch assertion. No preservation hash, financial test, permission fixture or existing assertion was weakened or repinned.

Validation uses the immutable trusted gate at `9c2173b9f9ae42b1fc09826c57cef46697759452` with `runBetaProtectedTests.mjs`, including TypeScript, all frontend/model and Functions tests, and eight mandatory Firestore/Storage suites. The Beta-mode Vite build is checked separately. The user explicitly authorized the fast-track extension and Beta deployment. Run the protected Beta Release workflow for the exact candidate, retaining its mandatory CI gate before any deployment. Production requires separate explicit approval.

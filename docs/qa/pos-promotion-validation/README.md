# POS promotion validation investigation — 6 December 2026

## Production evidence (read only)

The `manageStorePromotionCodes` execution at 2026-12-06T11:46:22.634945Z failed with an unhandled ordinary Error from `assertPromotionCodeEligible` via `readCheckoutCode`, called by `previewManualPromotionCode`. Message: "Promotion code: Sign in with a registered member account to use this code. Guest and anonymous checkout are not eligible." The HTTP response was 500 / INTERNAL.

Production Hosting source: `83be88d1186633386bf6877ee74220526c3ccf77`. Beta Hosting source at investigation: `6ccdfb02d5f19feaa26bfcbfe075ebb5af16e421`.

Firestore code `WELCOMECHAN2026`: active, membersOnly=true, percentageBps=2500, capMinor=350, dailyLimit=1, totalLimit=30, redeemedCount=16, reservedCount=0, revision=9. Valid from 2026-11-30T02:52:00Z until 2026-12-31T02:56:00Z. Beta has no code document with this code. Production config was not changed.

## Eligibility and expected reproduction

Manual POS orders have customer name/phone but no verified customer account identity. Preview and save deliberately pass an empty memberUid; the signed-in operator is not the customer. Registered operators and typed registered-customer names/phone numbers do not authorize members-only codes. Guests and anonymous public checkouts are ineligible for this code. Verified registered public-checkout customers may use it subject to all existing restrictions, daily/pending reservations, total limits, store, currency and pricing validation.

For one Vietnam prawn noodle salad on 7 December 2026 at RM13.90, Manual Payment must reject this members-only code with failed-precondition and the membership explanation. Removing the code must clear the error and applied preview, permit ordinary checkout (subject to other required fields), and leave the undiscounted merchandise subtotal at RM13.90. An otherwise eligible verified-member public checkout receives RM3.48 off, leaving merchandise RM10.42, before any delivery charges. Do not disable membersOnly to make the manual case pass.

## Changes and reservation safety

Map the pure eligibility validator's expected promotion errors at the shared callable boundary, just as pricing errors already are. Unexpected errors still propagate. No eligibility, pricing or redemption logic changes.

POS clears errors and snapshots when the pricing binding changes or the code is removed, and ignores late replies from superseded requests or unmounted controls. Remove remains available during a pending preview. Explain manual guest eligibility in the control.

Preview reads configuration/limits and does not reserve. No reservation should be released when removing an unsaved preview. Existing saved promotion orders remain locked in the editor; their real reservations continue through existing transactional cancellation/commit/expiry handling, preserving duplicate protection.

## Validation

- 821 Functions tests passed, including exact reproduction pricing, callable errors, legacy/V2 restrictions, transaction reservation/cancellation idempotency and manual orders.
- 36 selected frontend promotion/POS tests passed.
- TypeScript noEmit and git diff --check passed.
- Live Beta validation remains pending protected release and a disposable matching fixture. Do not describe unit tests as live Beta acceptance.

## Isolation

Separate branch/worktree `fix/pos-promotion-validation`, starting at the current live Beta source. No invoice code, frozen Invoice V4 candidate refs, release contracts or release authority are changed. The most recent separate Invoice V4 clean-lineage release run 47609464883 failed `Frozen live state changed`; do not modify that contract to deploy this fix.

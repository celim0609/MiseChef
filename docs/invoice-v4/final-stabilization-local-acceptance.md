# Invoice V4 final stabilization — local acceptance

Local-only candidate based on Production `dea74e12ca2fbcbd2c7300e0898884d90a01d73f`. No deploy, Production record write, Shared Beta write or data migration was performed.

Interactive preview: http://127.0.0.1:4322 — the actual Invoice Detail component and actual accounting transaction run against disposable `demo-misechef-invoice-final` Firestore emulator records. All original images and saved actual AI results are available in the Receipt selector. Re-extract in this preview is explicitly a replay of saved actual AI responses, not a new inference. Optional ingredient import execution is disabled in the preview; its extraction was separately exercised with actual AI calls.

## Real image results

All eight original JPEGs were submitted directly to `gemini-3.5-flash-lite` through the current pipeline. Every successful response returned exactly `gemini-3.5-flash-lite`; no alternate provider/model was substituted. The financial/evidence stages allow two attempts each within a 90-second total budget. Intermediate 503 and unlabelled-evidence failures remain saved; no attempt was hidden.

| Image | Receipt number | Date from image → normalized | Currency | Subtotal provenance | Pre-rounding | Printed / payable adjustment | Final amount | Payment | Final field validation |
|---|---|---|---|---|---|---|---|---|---|
| receipt-1 | PPN2-205746 | 25/11/2026 → 2026-11-25 | MYR | 8.61 (calculated) | 8.61 | -0.01 / -0.01 | 8.60 | Credit Card | Pass |
| receipt-2 | PPN3-184438 | 2026-08-14 → 2026-08-14 | MYR | 17.32 (calculated) | 17.32 | -0.02 / -0.02 | 17.30 | Cash | Pass |
| receipt-3 | SIPB01202611060038 | 2026-11-06 → 2026-11-06 | unresolved | 19.90 (printed) | 19.90 | +0.00 / +0.00 | 19.90 | VISA | Hold: Review the invoice currency before recording the expense. |
| receipt-4 | 241126/10065/01/00177 | 2026-11-24 → 2026-11-24 | MYR | 15.38 (printed) | 15.38 | +0.02 / +0.02 | 15.40 | VISA | Pass |
| receipt-5 | POS01-271377 | 24/08/2026 → 2026-08-24 | MYR | missing (null) | 73.60 | not printed | 73.60 | Debit Card | Pass |
| receipt-6 | 261110122510068090023 | 2026-11-10 → 2026-11-10 | unresolved | 13.10 (printed) | 13.10 | not printed | 13.10 | Visa | Hold: Review the invoice currency before recording the expense. |
| receipt-7 | JGIP263281260416 | 2026-11-24 → 2026-11-24 | unresolved | 41.05 (printed) | 41.05 | +0.00 / +0.00 | 41.05 | VISA | Hold: Review the invoice currency before recording the expense. |
| lotus | not visible | not visible → unresolved | MYR | 114.94 (calculated) | 114.94 | -0.01 / +0.01 | 114.95 | VISA | Hold: Review the invoice number before recording the expense.; Review a valid invoice date before recording the expense. |

The original images were visually checked against these fields. Receipts 3 (BWY), 6 (AEON) and 7 (Jaya Grocer) contain no reliable visible currency code/symbol; Malaysian address, supplier and VISA do not establish currency. They intentionally remain unresolved for user confirmation. Receipt 5 visibly says 24/08/2026; an earlier model run misread 2024, so the final pipeline independently cross-checks printed date evidence and holds contradictions without supplying a replacement date.

Lotus’s entire attached photograph does not show a transaction date or receipt number. Company registration, product barcodes and card authorization were not substituted. The item sum is 114.94; the independently printed gross total is 114.94; card/final paid is 114.95; printed rounding is −0.01. This is payment-balance rounding: 114.95 + (−0.01) = 114.94. The normalized payable adjustment is therefore +0.01, kept separately from the original printed −0.01. Its financial reconciliation passes, but missing date/number and the separate historical recovery restriction remain. The approved no-number option cannot resolve a missing date.

Financial validation here is field/reconciliation validation, not approval to recover a historical record. A source-level execution of the actual historical callable with saved actual AI responses verifies that unaccepted history uses the current pipeline, approved historical imports remain read-only without AI calls, and accepted records are preserved without re-extraction.

Raw responses, independent reads, normalized fields, original image hashes, per-stage attempt logs and final validation are retained in `RAW-NORMALIZED-VALIDATION.private.json` and `real-images/<case>/`. These local private files contain receipt data and are not committed or published.

## Root causes and corrections

- Missing subtotal numeric placeholders were being treated as zero across normalization and client response mapping. Missing optional values now remain null; a reconciled final amount does not require an invented subtotal. Printed and calculated subtotal provenance remain distinct.
- Currency normalization previously depended on the primary pass already recognizing the symbol. An independent literal RM read may now resolve an omitted primary field; inferred or conflicting currency remains unresolved. RM adjacent to an amount is recognized.
- Payment-balance rounding and payable rounding were conflated. Printed signed evidence is now retained independently; label mapping is corrected only when independent gross/payment/rounding/final evidence corroborates it. Bare unlabelled settlement numbers trigger bounded retries, not invented labels. Genuine mismatches and circular reconciliation remain blocked.
- Stored missing-field warnings and current validators repeated the same issue. Warnings now consolidate by field (including duplicate holds) and draft-resolved missing warnings disappear immediately. Reconciliation uses the current draft.
- The default detail screen repeated extraction/debug content. It now shows the original image and five financial fields; More → Processing details holds calculations/evidence/raw AI/JSON, with disclosures collapsed. Ingredient Import remains optional in More.

## Approved no-number safeguards

The user approved this design before implementation. A permitted user must explicitly select No printed receipt number and verify a real valid transaction date against the original. The original invoiceNumber and expense snapshot identifier stay empty. The server creates an independent INV-<invoiceId> internal reference, plus actor/time/date/attachment/revision evidence in immutable audit history. Client-written status, attestation and internal-reference fields are denied by Rules.

Duplicate prevention uses workspace/supplier/verified date/minor amount/currency when no original number exists and checks collisions against numbered, blank and legacy receipts in both directions. Identity aliases survive amendments; ambiguous identical purchases are held with no override. Concurrent submissions were tested against the actual Firestore emulator: one recorded, one duplicate-held. Accepted-record identity/status amendments require Owner/Manager, a typed reason and verification, even if the monetary snapshot is unchanged. Historical reconciliation, approved recovery, closed periods, archive permissions, revisions and original snapshots remain enforced. No legacy backfill is performed.

## Regression and interactive checks

| Check | Result |
|---|---|
| Complete backend suite | 994 passed, 0 failed |
| Complete frontend suite | 1,048 passed, 0 failed |
| Invoice Firestore Rules | 8 passed, 0 failed |
| Set Sharing Firestore/Storage Rules | 5 passed, 0 failed |
| TypeScript / build / diff whitespace | Passed; existing bundle-size warning only |
| Actual optional item extraction | 10 rows, 3 successful pages, 4 attempts (one 503 retry), complete; no financial fields returned |
| Actual emulator concurrent no-number recording | 1 record, 1 duplicate hold |
| Historical current-pipeline execution / accepted immutability | Passed |
| Desktop actual workflow | Passed |
| Mobile viewport override 390×844 | Passed; document width 375 CSS px, no page overflow; processing dialog width 341 px |

Interactive browser checks exercised the actual component and actual accounting service boundary: direct new recording with missing optional subtotal; checkbox-only historical verification with no reason and no expense; no-number initial recording with empty original number/separate internal reference/automatic audit; duplicate rejection with exactly one warning; accepted amendment disabled until a reason is entered; role-disabled editing; missing date still blocked after both no-number and verification checks; More disclosures closed by default; raw response inspection; optional Ingredient Import placement; modal Close/Escape; image zoom; divider keyboard adjustment and real pointer drag; mobile stacked layout with hidden divider. Original image download was byte-for-byte SHA-256 equal to the source JPEG.

The full non-Invoice source preservation tests pass. POS/Set Sharing financial logic, accounting projections, indexes and Storage rules retain their Production behavior. The preservation check normalizes only the exact added Invoice metadata-write denials before comparing the prior Rules hash; all other Rules bytes remain pinned.

## Acceptance limits

No unresolved code-test failures remain. Three receipts still require currency confirmation, and Lotus’s still requires a verified date plus original-number/no-number review and historical recovery authorization. Provider 503s remain an external operational limitation; retries are bounded and failures stay visible. Current actual financial extraction calls succeeded for all eight images. This is a local acceptance candidate, not a protected-CI release approval or a deployment.

To review: select receipt-1 for the original TY result, receipt-5 for optional missing subtotal, receipt-3/6/7 for currency holds, lotus for the corrected payment balance and missing identity/date, historical for checkbox-only review, accepted for correction-reason gates, and no-number/no-number-duplicate for separate-reference and collision safeguards. All recording actions in this preview affect disposable emulator records only.

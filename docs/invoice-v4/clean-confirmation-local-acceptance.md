# Invoice V4 clean confirmation — local acceptance

Continued directly from approved implementation candidate `938562b5eb8628561d2ae25a4f4645dc261b4688`, on `fix/invoice-v4-final-stabilization`. This report supersedes that candidate’s checkbox/primary-action UI description; its original-image AI evidence remains retained unchanged.

## Clean interactive preview

[Open Invoice V4](http://127.0.0.1:4322/).

This is the actual application Invoice Detail page and financial editor, using the actual accounting transaction against disposable loopback Firestore emulator records. No Production client or database is connected. The default screen has the original receipt, five financial fields, status and one appropriate primary action. Testing controls are absent from the default DOM. Technical evidence is under More → Processing details, closed by default; each evidence/AI/JSON disclosure is also collapsed. Ingredient Import remains optional in More.

The initial TY receipt has already been recorded by the existing validated extraction/accounting workflow: `PPN2-205746`, `2026-11-25`, `MYR`, `8.60`, Credit Card, calculated subtotal/pre-rounding `8.61`, printed/payable rounding `−0.01`.

## Final behavior

- Complete new extraction results continue to record atomically on the server. A guarded client fallback resumes a reliable V4 result left unrecorded by an older client through the existing financial callable. It requires complete valid fields, verified currency evidence, no warnings, no reconciliation issues and no historical/accepted accounting evidence. It attempts once per mounted financial revision, with an explicit retry on transport failure. It never generates missing fields or bypasses server validation, role, period or duplicate checks.
- Only missing/conflicting information or accounting exceptions require review. One **Confirm and record** action attests to the current draft and records it through the existing validated transaction. No separate verification checkbox remains. The existing backend `verified` contract is retained for compatibility and supplied only by the explicit confirmation action; automatic fallback uses `verified: false`.
- **No receipt number** is a choice inside the invoice-number field. Its display label is not stored as a receipt identifier. The original invoiceNumber and expense snapshot identifier remain empty; the separate server internal reference, verified transaction date, duplicate identity checks, actor, timestamp, attachment, revision and immutable audit evidence remain as approved.
- Historical verification uses one **Confirm historical details** action, with no typed reason. It saves automatic evidence without creating an expense. An unchanged confirmed historical invoice shows **Awaiting accounting review**; approved historical imports remain read-only under **Accounting review required**. Reconciliation and approved recovery remain mandatory.
- Accepted records show **Edit details**. Amendments use **Confirm correction**, require a typed reason, and retain Owner/Manager authorization and verification on the backend. Genuine accounting evidence exceptions also require a reason. Cancel remains a secondary action.
- Missing field warnings disappear as the corresponding draft is resolved. Duplicate and reconciliation holds are shown once. A rejected duplicate correction disables confirmation until a financial field changes. Repeated success banners and generic instructions beneath already-highlighted field warnings are removed.

No transaction date, original receipt identifier or amount is generated from the current date, upload metadata, internal reference or supplier. An unknown date stays empty. Choosing No receipt number does not waive the verified-date requirement.

## Regression results

| Check | Result |
|---|---|
| Complete backend suite | 994 passed, 0 failed |
| Complete frontend suite | 1,050 passed, 0 failed |
| Invoice Firestore Rules | 8 passed, 0 failed |
| Set Sharing Firestore/Storage Rules | 5 passed, 0 failed |
| TypeScript | Passed |
| Local build | Passed; existing bundle-size warning only |
| Diff whitespace | Passed |
| Actual new-invoice automatic fallback | One callable, no click, one expense, validated-fields audit method |
| Actual explicit no-number confirmation | Empty original/snapshot number, separate internal reference, automatic attestation audit |
| Actual historical confirmation | Automatic actor/time/attachment/revision evidence; no expense |
| Actual accepted amendment duplicate rejection | Original snapshot preserved; one alert; confirmation disabled |
| Permission / genuine exception / approved historical recovery UI | Passed |
| Desktop and mobile | Passed; 390×844 override, no page overflow, divider hidden on mobile |

Interactive browser testing used the actual components and actual emulator accounting service, rather than static acceptance snapshots. It covered automatic recording, no-number confirmation, immediate currency warning removal, one-click reviewed recording, historical verification without posting, required correction/exception reasons, duplicate rejection, restricted roles, approved historical imports, native dialog Close/Escape, collapsed evidence panels, original receipt zoom, download control, divider keyboard adjustment and pointer drag, persistent divider position, five-field mobile layout and absence of default QA controls. Audit/state assertions are saved locally in the accompanying evidence folder.

The functions, Firestore Rules, POS and Set Sharing runtime sources are byte-for-byte unchanged from `938562b`. The complete source preservation and Set Sharing Rules tests passed. No new deployment, protected CI release, Production record write, Shared Beta write, migration or data backfill was performed.

## Retained real-image extraction evidence

The AI/normalization/accounting pipeline has not changed in this final UI revision. The eight actual original-image AI runs from `938562b` were retained, and their normalized results were revalidated through the current accounting backend without Production access. This revision does **not** claim fresh AI calls.

| Original image | Number | Date | Currency | Total | Current accounting validation |
|---|---|---|---|---|---|
| TY 1 | PPN2-205746 | 2026-11-25 | MYR | 8.60 | Automatically recorded in isolated validation |
| TY 2 | PPN3-184438 | 2026-08-14 | MYR | 17.30 | Automatically recorded in isolated validation |
| BWY | SIPB01202611060038 | 2026-11-06 | Unresolved | 19.90 | Currency confirmation required |
| Econsave | 241126/10065/01/00177 | 2026-11-24 | MYR | 15.40 | Automatically recorded in isolated validation |
| Wah Seng | POS01-271377 | 2026-08-24 | MYR | 73.60 | Automatically recorded; optional subtotal remains null |
| AEON | 261110122510068090023 | 2026-11-10 | Unresolved | 13.10 | Currency confirmation required |
| Jaya Grocer | JGIP263281260416 | 2026-11-24 | Unresolved | 41.05 | Currency confirmation required |
| Lotus’s | Not visible | Not visible | MYR | 114.95 | Date/number review and historical restrictions retained |

Lotus’s still reconciles its independently printed `114.94` gross amount, `114.95` card/final amount, printed `−0.01` payment-balance entry and normalized `+0.01` payable adjustment. Its source photograph does not supply a transaction date or receipt number. The three unresolved currency cases remain unresolved; Malaysian supplier/address or VISA are not currency evidence. The previously completed real optional extraction of 10 items across three pages remains retained and optional.

## Other local acceptance cases

These links open the same actual application interface with disposable records; they do not expose testing controls or technical panels by default:

- [Automatic new invoice](http://127.0.0.1:4322/?invoice=new)
- [No receipt number](http://127.0.0.1:4322/?invoice=no-number)
- [Historical confirmation](http://127.0.0.1:4322/?invoice=historical)
- [Missing currency, synthetic printed MYR source](http://127.0.0.1:4322/?invoice=uncertain)
- [Duplicate hold](http://127.0.0.1:4322/?invoice=duplicate)
- [Accepted amendment safeguards](http://127.0.0.1:4322/?invoice=accepted)
- [Lotus’s source and missing-date hold](http://127.0.0.1:4322/?invoice=lotus)

All recording in this preview affects disposable emulator records. Real-image scenarios use local copies and retained actual extraction responses. Re-extract explicitly replays saved AI responses in this local harness. Optional ingredient import execution is disabled in the harness; financial recording and safeguards are actual backend operations.

Acceptance status: local checks pass; unresolved source-information holds are intentional and remain visible. Deployment and Production modifications still require final approval.

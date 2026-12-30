# Invoice V4 — explicit manual recording acceptance

Continued from `978a71e46e699175e2e0356c420df3492585c4a9`. The simplified interface is retained; this revision changes recording behavior and status labels only.

[Open the updated local preview](http://127.0.0.1:4322/).

## Accepted workflow

1. AI extraction fills every available financial field and performs the existing financial, date, currency-evidence, rounding and duplicate checks. A valid new invoice is saved as **Ready to Record**. Ordinary extraction creates no expense, accepted financial snapshot, accounting index or ExpenseRecorded audit.
2. Opening or reloading the detail page does not call the recording service. The previous automatic client fallback has been removed.
3. The user clicks **Record to Accounting**. This single explicit action provides the existing confirmation attestation. First-time recording requires no extra checkbox or typed reason.
4. Successful recording creates the canonical expense, original accepted snapshot, index and automatic actor/time/attachment/revision audit evidence, then displays **Recorded** and **Edit Details**.
5. Accepted-record amendments and genuine accounting evidence exceptions still require a correction reason. Historical verification does not authorize posting; reconciliation and approved recovery restrictions remain in force.

The existing in-field **No receipt number** option is unchanged. Its visible label is not stored as the original number. The server still requires an actual valid transaction date, explicit confirmation, separate internal reference, audit evidence and duplicate checks. Missing dates or amounts are never generated.

The server now also rejects a first-time financial save without explicit confirmation, so an older automatic client using `verified: false` cannot post. Ordinary OCR cannot bypass the manual gate by including client confirmation/recovery flags. The already-authorized recovery batch path retains its existing explicit batch approval, project, Owner/Manager, reconciliation and duplicate restrictions.

The invoice history status/filter includes **Ready to Record**, and ready drafts remain excluded from accepted purchase totals. No layout redesign, image-tool change, ingredient-import requirement, permission relaxation or accounting backfill is included.

## Local verification

| Check | Result |
|---|---|
| Complete backend regression suite | 995 passed, 0 failed |
| Complete frontend regression suite | 1,051 passed, 0 failed |
| Invoice Firestore Rules | 8 passed, 0 failed |
| Set Sharing Firestore/Storage Rules | 5 passed, 0 failed |
| TypeScript / build / whitespace | Passed; existing bundle-size warning only |
| Actual emulator concurrency | Two explicit submissions: one record, one duplicate hold |
| Repeated-click frontend guard | One confirmed request while save is in flight |
| Ordinary extraction with forged confirmation flags | Ready draft only; no expense/index/accepted snapshot |
| Missing confirmation, stale revision, closed period, permissions, duplicates | Remain blocked |
| Existing approved recovery batch / immutable accepted record tests | Passed |

Interactive browser testing exercised the actual Invoice Detail component and actual accounting transaction in disposable `demo-misechef-invoice-final` Firestore emulator records:

- Original TY receipt populated as `PPN2-205746`, `2026-11-25`, `MYR`, `8.60`, with **Ready to Record**. Reload did not post. There were no checkboxes or reason fields. One click produced **Recorded / Edit Details** and exactly one manual ExpenseRecorded audit with no typed reason.
- Editing that accepted receipt then required a correction reason. The draft edit was cancelled; the original accepted date remained `2026-11-25`.
- The in-field no-number choice became ready with its verified date; one Record to Accounting click persisted an empty original/snapshot number and the separate `INV-no-number` internal reference with automatic evidence.
- Historical confirmation saved an audit without creating an expense and retained the reconciliation/recovery hold.
- A duplicate retained one warning and a disabled Record to Accounting action.
- Completing a missing currency removed the warning and showed readiness, but typing alone did not save or record it.
- A mobile 390×844 viewport showed no horizontal page overflow, no test controls and no verification checkboxes. Its Record to Accounting action transitioned to Recorded / Edit Details.

The original receipt image, zoom, download, draggable divider, responsive layout, collapsed technical evidence and optional Ingredient Import are retained unchanged. Default preview testing controls remain absent.

## Real-image evidence retained

The AI request/schema, extraction, currency, date and rounding normalization are unchanged in this revision. The eight retained actual original-image AI responses were fed through the updated accounting saver. This is a new accounting workflow validation, not a claim of new AI calls.

| Original | Extraction outcome | Before explicit confirmation | After explicit confirmation in isolated validation |
|---|---|---|---|
| TY PPN2-205746 | MYR 8.60, 2026-11-25 | Ready; no expense/index/snapshot | Recorded 860 minor units |
| TY PPN3-184438 | MYR 17.30, 2026-08-14 | Ready; no expense/index/snapshot | Recorded 1,730 minor units |
| Econsave 241126/10065/01/00177 | MYR 15.40, 2026-11-24 | Ready; no expense/index/snapshot | Recorded 1,540 minor units |
| Wah Seng POS01-271377 | MYR 73.60, 2026-08-24; subtotal null | Ready; no expense/index/snapshot | Recorded 7,360 minor units |
| BWY / AEON / Jaya Grocer | Currency evidence unresolved | Needs Review; no posting | Not recorded; confirmation of currency still required |
| Lotus’s | MYR 114.95; no visible date/number | Needs Review; historical hold retained | Not recorded |

Lotus’s financial evidence remains `114.94` gross/item total, `114.95` final card payment, printed `−0.01` payment-balance entry and separate normalized `+0.01` payable adjustment. Its missing date is not invented, and No receipt number does not waive it.

## Scope and acceptance

No Production records were read or modified, no deployment or push was performed, and Shared Beta remains untouched. Firestore/Storage Rules, POS, Set Sharing and business accounting projection source are unchanged from the prior candidate. All new writes occurred only in disposable local fixtures/emulator data.

The local preview uses the actual application components and actual accounting backend with isolated auth/data transport. Real-image scenarios use local originals and saved actual AI results; Re-extract replays those responses in this harness. Optional ingredient import execution is disabled in the harness. The default preview will be reset to a fresh Ready to Record receipt for acceptance.

Local checks pass. No deployment is authorized until final approval.

# Invoice V4 extraction stabilization

The final local candidate passes the expected outcomes on all seven original-image acceptance cases: four validated financial extractions and three intentional currency-confirmation holds. The target produces all expected financial fields, with its subtotal explicitly marked calculated. No deployment or Production record writes occurred.

Actual-image evidence is private and remains outside the Git worktree:

- [Side-by-side acceptance preview](</Users/celim/Documents/New project/invoice-v4-private-audit/real-image-stabilization/acceptance-preview.html>)
- [Detailed report](</Users/celim/Documents/New project/invoice-v4-private-audit/real-image-stabilization/ACCEPTANCE-REPORT.md>)
- [Raw comparisons and isolated accounting outcomes](</Users/celim/Documents/New project/invoice-v4-private-audit/real-image-stabilization/validated-final.private.json>)

## Root cause and changes

The incident record already contained the correct document number, date and amount, but currency `RM` failed ISO-code validation and the invoice remained historically ineligible for automatic posting. Later reprocessing returned a generic failure. The original failed AI payload was not retained; actual-image tests separately reproduced runaway line-item output that truncated the entire JSON response. Generic alias mapping gaps were also confirmed in code.

Financial extraction now excludes line items. Currency resolution requires a literal symbol/code and agreement with a separate evidence-only image pass; unsupported guesses remain blank for the existing verified review/audit flow. Subtotal provenance distinguishes printed, calculated and missing values. Component sums, signed printed rounding, independent pre-rounding reconciliation and final total are checked in minor units, both at extraction and server validation. Circular derivation from the final total is rejected; genuine uncertainty warnings are retained.

Optional items use a separate request, bounded retries, short decimal schemas and six-row pagination. Retry pages shrink to three rows. The operation has a time/page cap and a continuation cursor, rejects overlapping/no-progress rows, and preserves previous rows on resume. Item failure never changes financial processing status or accounting records. Item/receipt amount mismatches become item-review issues. The UI exposes optional extraction separately and labels calculated subtotals/unresolved currency.

Google documents automatic routing of `gemini-2.5-flash` to `gemini-3.5-flash-lite` from December 1, 2026. Direct HTTPS probes reproduce the mapping. Invoice V4 now requests the explicit served model and stores requested/returned versions. [Official model documentation](https://firebase.google.com/docs/ai-logic/models).

## Validation and limits

- 886 backend tests, 28 invoice/client tests and six local Firestore security-rule tests pass.
- TypeScript, backend syntax/whitespace checks and local Beta-mode Vite build pass.
- Final image retest: 25 actual inference calls including bounded retries, seven financial results, 35 optional item rows. Pagination and transient 503 recovery were observed on real images.
- All seven original byte hashes match. Production source records were re-read after testing; canonical before/after hashes match.
- Actual normalized AI values were exercised through isolated transaction doubles for historical holds, immutable financial snapshots, currency confirmation, optional-item isolation, duplicate prevention and closed periods. These are not claims of deployed-function or live Firestore integration testing.

Historical eligibility and Production batch-recovery restrictions remain intact. The three missing currencies still require user confirmation. Partly obscured ingredient names require normal user review; financial correctness does not authorize automatic ingredient creation. The seven-image sample does not establish accuracy on every document. No supplier-specific runtime rules were added.

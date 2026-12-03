# Invoice V2 — Record Expense Only

Isolated feature based on Customer Ticket V2 0887a1d18e56f6cb384d4aab1f8841722d468fb6. No Production release authorized.

A reviewed Processed invoice can be recorded without ingredient matching/import. Existing Invoice roles (Owner, Manager, Head Chef, Purchasing) are checked server-side in the write transaction with active Business entitlement. Confirmation binds supplier, invoice number/date, currency and exact-cent total to the saved invoice. Invalid, processing, failed and already imported invoices cannot be posted through this action.

The invoice itself remains the single reporting source. An immutable expenseRecord captures actor/time and financial metadata, with the existing invoiceAuditLogs recording the action atomically. Repeated requests do not post again. Duplicate supplier/number/currency is checked against already recorded/imported invoices and a server-only identity index. No ingredients, price history, recipes, inventory or payment records are written.

Later ingredient import updates costing normally but does not post another purchase. Import rollback and archive retain the recorded financial snapshot. Recorded expenses cannot be hard deleted or have their accounting metadata changed by client writes; archive remains available. Financial reversal/correction is outside this feature rather than silently rewriting history. Reprocessing recorded expenses is disabled. Existing imported invoices without expenseRecord retain existing behavior.

Local tests: 5 backend tests, 25 accounting/purchase model tests, 2 Firestore emulator access-control tests passed; TypeScript passed. Consolidated protected CI and authenticated Beta acceptance pending.

## Final rollback query correction

The authenticated rollback failure was caused by the existing history queries filtering only invoiceId or ingredientId. Firestore Rules require invoice access in the document's workspace; an unbounded query could include other workspaces and was correctly denied. Both history queries now constrain workspaceId. Impact/rollback also verify the invoice belongs to the active workspace, rollback checks the saved invoice is still Imported, and ingredient writes reject cross-workspace identity mismatches. Firestore Rules and role grants are unchanged.

The existing ingredient rollback updates import/price-history rollback metadata only. An expense-only invoice's immutable expenseRecord and purchase amount/date/currency remain unchanged. Expense correction or reversal is unsupported in this UI and is explicitly identified for Owner financial review; rollback is not a financial reversal.

Focused coverage: actual service impact/rollback queries, restored ingredient cost, preserved expense snapshot/original history values, foreign-workspace isolation and stale invoice rejection passed. Firestore emulator verifies Owner/Manager scoped history queries succeed, while unscoped, cross-workspace and unauthorized queries remain denied. The previously accepted ticket PDFs and Promotion/Invoice primary acceptance evidence remain valid and are not repeated.

Live follow-up also exposed a direct-read denial when price history references an already deleted ingredient. No write occurred. Ingredient lookup now uses the existing canonical Ingredient `id` and active workspace as query constraints, allowing an empty authorized result without broadening missing-document access. Emulator coverage proves Owner/Manager can perform this bounded lookup while direct missing-document reads and foreign-workspace queries remain denied. Original history values and the immutable expense snapshot remain preserved when rollback marks the orphaned history row rolled back.

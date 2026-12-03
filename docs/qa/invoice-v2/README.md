# Invoice V2 — Record Expense Only

Isolated feature based on Customer Ticket V2 0887a1d18e56f6cb384d4aab1f8841722d468fb6. No Production release authorized.

A reviewed Processed invoice can be recorded without ingredient matching/import. Existing Invoice roles (Owner, Manager, Head Chef, Purchasing) are checked server-side in the write transaction with active Business entitlement. Confirmation binds supplier, invoice number/date, currency and exact-cent total to the saved invoice. Invalid, processing, failed and already imported invoices cannot be posted through this action.

The invoice itself remains the single reporting source. An immutable expenseRecord captures actor/time and financial metadata, with the existing invoiceAuditLogs recording the action atomically. Repeated requests do not post again. Duplicate supplier/number/currency is checked against already recorded/imported invoices and a server-only identity index. No ingredients, price history, recipes, inventory or payment records are written.

Later ingredient import updates costing normally but does not post another purchase. Import rollback and archive retain the recorded financial snapshot. Recorded expenses cannot be hard deleted or have their accounting metadata changed by client writes; archive remains available. Financial reversal/correction is outside this feature rather than silently rewriting history. Reprocessing recorded expenses is disabled. Existing imported invoices without expenseRecord retain existing behavior.

Local tests: 5 backend tests, 25 accounting/purchase model tests, 2 Firestore emulator access-control tests passed; TypeScript passed. Consolidated protected CI and authenticated Beta acceptance pending.

# Invoice V4 implementation

One consolidated milestone based on verified Invoice V3 application commit 83be88d1186633386bf6877ee74220526c3ccf77. No Production writes or historical recovery.

## Accounting lifecycle

The OCR backend now invokes transactional validation and accounting persistence. Eligible new V4 uploads post one persisted invoice expense snapshot, duplicate identity index and audit. Zero ingredient rows do not gate recording. OCR financial warnings and missing financial fields produce Needs Review. An explicit verified correction/save invokes the same persistence path. The legacy manual expense callable is disabled with migration guidance.

Financial corrections use optimistic revisions, stable invoice accounting identity, Owner/Manager permissions for recorded corrections, configured workspace closed-through restrictions, original snapshot retention and previous/new/actor/time/reason audits. Retries and concurrent processing use Firestore transaction contention and the identity index. Reprocessing does not overwrite an existing expense snapshot. OCR success/accounting failure retains extraction for review and safe retry. Import/rollback retain expense snapshots; unrecorded ingredient import cannot bypass accounting validation.

## Presentation

History exposes Pending, Processing, Recorded, Needs Review and Failed. Financial display and filters prioritize persisted accounting snapshot and actual normalized invoice date. No missing invoice date is replaced by upload/processing timestamps. Missing dates therefore leave date-based totals until explicitly verified/corrected; historical records themselves remain untouched. Desktop has five compact columns; mobile rows become wrapping cards. Detail includes a verified financial correction form and collapsed processing metadata. Ingredient review remains optional.

## Historical reconciliation and recovery

See historical-reconciliation.json, which supersedes the preliminary audit. All 93 invoices were read alongside invoiceExpenseIndex, invoiceAuditLogs and ingredientPriceHistory. Existing Accounting uses a purchase projection over persisted invoice documents; ingredient price history is not an expense ledger. Classification examines the actual projection predicate, date/amount validation, index consistency and workspace-scoped duplicate identities. No historical amounts were newly verified against attachments.

Final mutually exclusive classifications: 6 already recorded, 44 inconsistent or missing accounting references/financial data, 37 missing or unreliable financial information, 4 potential duplicates, 2 unrecorded requiring financial verification. There are no eligible verified historical recoveries. The authenticated Owner/Manager recovery preview is read-only, includes references/missing fields/duplicate risks/proposed actions, and has no execution endpoint. Any future recovery requires explicit approval and financial verification.

## Focused validation

TypeScript passes. Full frontend suite: 976 passed. Functions suite before final preview regression: 816 passed. Firestore emulator: 7 passed, including actual concurrent transactions, injected commit failure/retry, and client write/audit forgery protections. Focused date/filter/expense/ingredient lifecycle tests pass. Production build via Vite Beta mode succeeds. Protected Beta workflow independently runs mandatory full-resource release checks before deploying the exact candidate.

Live Beta acceptance is scripted in scripts/qa/invoiceV4Beta.mjs against disposable synthetic identities, workspace, PDFs and invoices. It checks Process posting, concurrent reprocess, missing financial information, correction/save, audited amount/date correction, duplicate protection and historical preview-only behavior; cleans up synthetic fixtures afterward. Exact release SHA and live results are recorded separately after protected deployment.

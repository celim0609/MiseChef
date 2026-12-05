# Invoice V4 investigation

Live Production and Beta release metadata both identify application sourceCommit `83be88d1186633386bf6877ee74220526c3ccf77`, sourceTree `1786f426039d5c5802c016be61041ecb480441df`.

Production protected release run: https://github.com/celim0609/MiseChef/actions/runs/47343000224 — final log: Production release verified for exact SHA 83be88d1186633386bf6877ee74220526c3ccf77.
Beta protected release run: https://github.com/celim0609/MiseChef/actions/runs/47339070146 — candidate build and canonical predeploy verification identify the same application SHA. Workflow controller HEAD is not the candidate SHA.

The existing isolated branch was aligned to this verified application commit. No Production writes occurred.

## Confirmed processing cause

InvoiceDetail.processInvoice and Invoices.handleProcessInvoice persist OCR results as Processed through client updateInvoice calls. Neither invokes recordInvoiceExpense. InvoiceDetail.handleRecordExpense separately invokes the transactional callable after a manual confirmation. Correcting this needs a server-authoritative lifecycle, rather than adding a UI-only call.

recordInvoiceExpense already provides transactional expenseRecord persistence, a supplier/invoice/currency identity index, role/entitlement checks, and an initial audit entry. Existing records return early, so financial corrections are not implemented by this endpoint. updateInvoice remains a direct Firestore client update. These paths need coordinated validation and access-rule protection.

## Historical audit

Read-only Firestore REST collection listing returned all 93 Production invoices with no next page. The initial report records field presence and existing markers only. 54 have import markers, 32 lack required financial fields, and 7 have required fields present but need verification. Do not interpret imported status as reconciled accounting persistence or field presence as reliable OCR. Duplicate reconciliation, financial snapshot validation, reference reconciliation and recovery eligibility remain incomplete. No historical recovery has run.

## Remaining work

Implement transactional processing/save/correction and recovery services; enforce financial immutability in rules; normalize statuses and dates in reporting/UI; complete historical classification; run focused acceptance tests; deploy only through protected Beta Release and verify live candidate. No Invoice V4 release candidate exists yet.

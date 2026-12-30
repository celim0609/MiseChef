import type {CostingInvoice} from '../types';
import {requiresInvoiceVerification,invoiceCorrectionReasonRequirement} from '../../../../functions/invoiceVerification.js';
import {financialDraftErrors,initialFinancialDraft} from './invoiceFinancialDraft';
import {invoiceFinancialReviewMessages} from './invoiceFinancialReview';
// Extraction normally records atomically on the server. Resume a clean V4 result
// through the same callable when an older client left it unrecorded; never infer fields.
export function canAutomaticallyRecordInvoice(invoice:CostingInvoice) {
 const draft=initialFinancialDraft(invoice);
 return invoice.accountingLifecycleVersion===4 && invoice.processingStatus==='Processed'
  && !invoice.expenseRecord && !invoice.approvedAt && !invoice.errorMessage
  && !invoiceCorrectionReasonRequirement(invoice)
  && invoice.extractedData?.extractionVersion===2 && invoice.extractedData.currencyEvidence?.status==='verified'
  && !requiresInvoiceVerification(invoice,draft)
  && Object.keys(financialDraftErrors(invoice,draft)).length===0
  && invoiceFinancialReviewMessages(invoice,draft).length===0;
}

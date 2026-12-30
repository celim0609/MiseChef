import type {CostingInvoice} from '../types';
import {consolidateInvoiceWarnings,invoiceWarningField,isMissingFieldWarning,isRecomputedReconciliationWarning} from '../../../../functions/invoiceReviewIssues.js';
import {reconciliationProblems} from '../../../../functions/invoiceFinancialEvidence.js';
import {financialDraftErrors,type FinancialDraft} from './invoiceFinancialDraft';
export function invoiceFinancialReviewMessages(invoice:CostingInvoice,values:FinancialDraft,{inlineFieldErrors=true,receiptNumberAbsent=false}={}) {
 const errors=financialDraftErrors(invoice,values,{receiptNumberAbsent});
 const current={...invoice.extractedData,...values,total:Number(values.total)};
 const messages=[...reconciliationProblems(current),...[...(invoice.reviewReasons||[]),...(invoice.extractedData?.financialWarnings||[])].filter(message=>!isRecomputedReconciliationWarning(message))];
 return consolidateInvoiceWarnings(messages.filter(message=>{
  const field=invoiceWarningField(message);
  if(field&&field in values){
   // Invalid fields already have one inline validator message. A valid explicit
   // draft resolves a missing-field warning, while attestation remains required.
   if(errors[field as keyof FinancialDraft])return !inlineFieldErrors;
   if(isMissingFieldWarning(message))return false;
  }
  return true;
 }));
}

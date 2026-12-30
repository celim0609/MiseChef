import {invoiceWarningField} from '../../../../functions/invoiceReviewIssues.js';
import {invoiceFinancialReviewMessages} from './invoiceFinancialReview';
import {requiresInvoiceVerification,invoiceCorrectionReasonRequirement} from '../../../../functions/invoiceVerification.js';
import {useRef, useState} from 'react';
import type {CostingInvoice} from '../types';
import {invoiceService} from '../services/invoiceService';
import {financialFields, financialDraftErrors, initialFinancialDraft, type FinancialDraft} from './invoiceFinancialDraft';
const labels = {supplier:'Supplier', invoiceNumber:'Invoice number', invoiceDate:'Invoice date', currency:'Currency', total:'Total amount'};
export default function InvoiceFinancialEditor({invoice,onSaved,disabled,disabledReason,onBusyChange}:{key?:string;invoice:CostingInvoice;onSaved:(invoice:CostingInvoice)=>void;disabled:boolean;disabledReason?:string;onBusyChange?:(busy:boolean)=>void}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[reason,setReason]=useState(''),[verified,setVerified]=useState(false);
 const [values,setValues]=useState<FinancialDraft>(()=>initialFinancialDraft(invoice));
 const [correcting,setCorrecting]=useState(false);
 const [receiptNumberAbsent,setReceiptNumberAbsent]=useState(invoice.receiptNumberStatus==='not-printed');
 const submitting=useRef(false);
 const recorded=Boolean(invoice.expenseRecord);
 const errors=financialDraftErrors(invoice,values,{receiptNumberAbsent});
 const historical=!recorded && (invoice.accountingLifecycleVersion!==4 || Boolean(invoice.approvedAt));
 const changed=receiptNumberAbsent!==(invoice.receiptNumberStatus==='not-printed')||JSON.stringify(values)!==JSON.stringify(initialFinancialDraft(invoice));
 const needsVerification=receiptNumberAbsent||requiresInvoiceVerification(invoice,values);
 const reasonRequirement=invoiceCorrectionReasonRequirement(invoice);
 const needsReason=Boolean(reasonRequirement);
 const readiness=busy ? 'Saving financial details…' : disabled ? disabledReason || 'Your workspace role cannot record or correct invoices.' : recorded&&!correcting ? 'Already recorded. A second accounting record cannot be created.' : recorded&&!changed ? 'Change a financial field to save a correction.' : Object.keys(errors).length ? 'Complete or correct the highlighted financial fields.' : needsReason&&!reason.trim() ? reasonRequirement==='accepted-financial-record'?'Enter a correction reason.':'Enter an audit exception reason.' : needsVerification&&!verified ? 'Verify the financial details against the original invoice.' : '';
 const historicalHold='Historical accounting must be reconciled through the existing recovery workflow before recording.';
 const blocked=disabled?readiness:historical?historicalHold:readiness;
 const historicalReview=historical&&!invoice.approvedAt;
 const readOnly=disabled||busy||(historical&&!historicalReview)||(recorded&&!correcting);
 const issues=invoiceFinancialReviewMessages(invoice,values,{inlineFieldErrors:!readOnly,receiptNumberAbsent}).filter(message=>!(historical&&!disabled&&invoiceWarningField(message)==='historical'));
 return <form aria-label="Invoice financial details" className="space-y-3" noValidate onSubmit={async event=>{
  event.preventDefault();const reviewOnly=historicalReview&&(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='historical-review';if((reviewOnly?readiness:blocked)||submitting.current)return;
  submitting.current=true;setBusy(true);onBusyChange?.(true);setError('');
  try{
   const updated=await invoiceService.saveFinancials(invoice,{...Object.fromEntries(financialFields.map(field=>[field,values[field].trim()])),total:Number(values.total)},reason.trim(),verified,receiptNumberAbsent);
   onSaved(updated);
   if(reviewOnly&&!updated.expenseRecord)setError('');
   else if(!updated.expenseRecord)setError('Not recorded. Resolve the highlighted issues.');
   else {setCorrecting(false);setVerified(false);setReason('');setValues(initialFinancialDraft(updated));}
  }catch(error){setError(error instanceof Error?error.message:'Unable to record this purchase. Reload the invoice before retrying if its details changed.');}
  finally{submitting.current=false;setBusy(false);onBusyChange?.(false);}
 }}>
  <div className="grid grid-cols-2 gap-3">
   {financialFields.map(field=><label key={field} className={`block text-xs ${field==='supplier'?'col-span-2':''}`}>
    {labels[field]}{(field!=='invoiceNumber'||!receiptNumberAbsent&&invoice.expenseRecord?.invoiceNumber!=='')&&' *'}
    <input aria-label={labels[field]} aria-invalid={!readOnly&&Boolean(errors[field])} aria-describedby={!readOnly&&errors[field]?`financial-${field}-error`:undefined} type={field==='total'?'number':'text'} inputMode={field==='total'?'decimal':undefined} step={field==='total'?'0.01':undefined} placeholder={field==='invoiceDate'?'YYYY-MM-DD':field==='currency'?'MYR':undefined} readOnly={readOnly||field==='invoiceNumber'&&receiptNumberAbsent} value={values[field]} onChange={event=>{setValues(current=>({...current,[field]:field==='currency'?event.target.value.toUpperCase():event.target.value}));setVerified(false);setError('');}} className={`mt-1 w-full min-w-0 rounded border bg-surface px-3 py-2 text-sm ${!readOnly&&errors[field]?'border-error':'border-surface-container-high'}`} />
    {!readOnly&&errors[field]&&<span id={`financial-${field}-error`} className="mt-1 block text-error">{field==='currency'?'Currency needs confirmation. Enter the printed currency code.':errors[field]}</span>}
   </label>)}
  </div>
  {(!values.invoiceNumber.trim()||receiptNumberAbsent)&&(!readOnly||receiptNumberAbsent)&&<label className="flex items-start gap-2 text-xs"><input aria-label="No printed receipt number" type="checkbox" disabled={readOnly} checked={receiptNumberAbsent} onChange={event=>{setReceiptNumberAbsent(event.target.checked);if(event.target.checked)setValues(current=>({...current,invoiceNumber:''}));setVerified(false);setError('');}}/>No printed receipt number. I checked the original receipt and will verify its transaction date.</label>}
  {recorded&&<div className="flex items-center justify-between gap-3 border-t border-surface-container-high pt-3"><div><span role="status" className="inline-block rounded bg-green-100 px-2 py-1 text-xs font-semibold text-green-800">Recorded</span></div>{!correcting&&<button type="button" disabled={disabled||busy} onClick={()=>setCorrecting(true)} className="rounded border px-3 py-2 text-xs disabled:opacity-50">Edit Details</button>}</div>}
  {(!recorded||correcting)&&<>
   {issues.length>0&&<div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950"><ul aria-label="Invoice issues" className="list-disc pl-4">{issues.map(issue=><li key={issue}>{issue}</li>)}</ul></div>}
   {needsReason&&<label className="block text-xs">{reasonRequirement==='accepted-financial-record'?'Reason for correction':'Reason for audit exception'} *<input aria-label="Audit reason" readOnly={readOnly} value={reason} onChange={event=>{setReason(event.target.value);setVerified(false);}} placeholder="e.g. Verified supplier, date and total against original" className="mt-1 w-full rounded border border-surface-container-high bg-surface px-3 py-2 text-sm" /></label>}
   {needsVerification&&<label className="flex items-start gap-2 text-xs"><input type="checkbox" disabled={readOnly} checked={verified} onChange={event=>{setVerified(event.target.checked);}} className="mt-0.5"/>Verified against the original invoice; discrepancies resolved.</label>}
   <button type="submit" disabled={Boolean(blocked)} aria-describedby="invoice-record-explanation" className="w-full rounded bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary disabled:cursor-not-allowed disabled:opacity-50">{busy?'Saving…':recorded?'Save financial correction':'Record to Accounting'}</button>
   {recorded&&<button type="button" disabled={busy} onClick={()=>{setCorrecting(false);setReceiptNumberAbsent(invoice.receiptNumberStatus==='not-printed');setValues(initialFinancialDraft(invoice));setVerified(false);setReason('');setError('');}} className="rounded border px-3 py-2 text-xs">Cancel correction</button>}
  </>}
  {historicalReview&&<button type="submit" value="historical-review" disabled={Boolean(readiness)} className="rounded border px-3 py-2 text-xs disabled:opacity-50">Save verified historical details</button>}
  {blocked&&(!recorded||correcting)&&<p id="invoice-record-explanation" className="text-xs text-on-surface-variant">{historical&&!disabled&&readiness?`${readiness} ${blocked}`:blocked}</p>}
  {error&&<p role="alert" className="text-sm text-error">{error}</p>}
 </form>;
}

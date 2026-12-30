import {invoiceWarningField} from '../../../../functions/invoiceReviewIssues.js';
import {invoiceFinancialReviewMessages} from './invoiceFinancialReview';
import {invoiceCorrectionReasonRequirement} from '../../../../functions/invoiceVerification.js';
import {useEffect,useRef,useState} from 'react';
import type {CostingInvoice} from '../types';
import {invoiceService} from '../services/invoiceService';
import {canAutomaticallyRecordInvoice} from './invoiceAutomaticRecording';
import {financialFields,financialDraftErrors,initialFinancialDraft,type FinancialDraft} from './invoiceFinancialDraft';
const labels={supplier:'Supplier',invoiceNumber:'Invoice number',invoiceDate:'Invoice date',currency:'Currency',total:'Total amount'};
export default function InvoiceFinancialEditor({invoice,onSaved,disabled,disabledReason,onBusyChange}:{key?:string;invoice:CostingInvoice;onSaved:(invoice:CostingInvoice)=>void;disabled:boolean;disabledReason?:string;onBusyChange?:(busy:boolean)=>void}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[reason,setReason]=useState('');
 const [values,setValues]=useState<FinancialDraft>(()=>initialFinancialDraft(invoice));
 const [correcting,setCorrecting]=useState(false);
 const [receiptNumberAbsent,setReceiptNumberAbsent]=useState(invoice.receiptNumberStatus==='not-printed');
 const submitting=useRef(false),automaticAttempt=useRef('');
 const recorded=Boolean(invoice.expenseRecord),historical=!recorded&&(invoice.accountingLifecycleVersion!==4||Boolean(invoice.approvedAt));
 const historicalReview=historical&&!invoice.approvedAt;
 const changed=receiptNumberAbsent!==(invoice.receiptNumberStatus==='not-printed')||JSON.stringify(values)!==JSON.stringify(initialFinancialDraft(invoice));
 const errors=financialDraftErrors(invoice,values,{receiptNumberAbsent});
 const reasonRequirement=invoiceCorrectionReasonRequirement(invoice),needsReason=Boolean(reasonRequirement);
 const readOnly=disabled||busy||(historical&&!historicalReview)||(recorded&&!correcting);
 const issues=invoiceFinancialReviewMessages(invoice,values,{inlineFieldErrors:!readOnly,receiptNumberAbsent}).filter(message=>!(historical&&invoiceWarningField(message)==='historical'));
 const reconciliationHold=issues.some(message=>['reconciliation','subtotal'].includes(invoiceWarningField(message)||''));
 const duplicateError=/potential duplicate|supplier invoice.*accounting reference/i.test(error);
 const duplicateHold=issues.some(message=>invoiceWarningField(message)==='duplicate')&&!changed;
 const alreadyVerified=historicalReview&&invoice.verificationMethod==='manual'&&!changed;
 const automatic=!changed&&!disabled&&canAutomaticallyRecordInvoice(invoice);
 const blocked=busy?'Saving…':disabled?disabledReason||'Your workspace role cannot record or correct invoices.':historical&&!historicalReview?'Historical accounting requires reconciliation through the approved recovery workflow.':alreadyVerified?'Verified. Historical reconciliation and approved recovery are still required.':recorded&&!changed?'Change a field before confirming a correction.':Object.keys(errors).length?'Complete the highlighted fields.':needsReason&&!reason.trim()?reasonRequirement==='accepted-financial-record'?'Enter a correction reason.':'Enter an audit exception reason.':!historical&&reconciliationHold?'Resolve the reconciliation issue before recording.':duplicateError?'Resolve the duplicate before confirming.':!historical&&duplicateHold?'Resolve the potential duplicate before recording.':'';
 const explanation=blocked&&(!Object.keys(errors).length||disabled)&&!(!historical&&(reconciliationHold||duplicateHold))&&!duplicateError?blocked:'';
 const revisionKey=`${invoice.id}:${invoice.financialRevision||0}`;
 async function save(confirmed:boolean){
  if(submitting.current)return;
  submitting.current=true;setBusy(true);onBusyChange?.(true);setError('');
  try{
   const updated=await invoiceService.saveFinancials(invoice,{...Object.fromEntries(financialFields.map(field=>[field,values[field].trim()])),total:Number(values.total)},reason.trim(),confirmed,receiptNumberAbsent);
   onSaved(updated);setCorrecting(false);setReason('');setValues(initialFinancialDraft(updated));setReceiptNumberAbsent(updated.receiptNumberStatus==='not-printed');
  }catch(error){setError(error instanceof Error?error.message:'Unable to save. Reload and try again.');}
  finally{submitting.current=false;setBusy(false);onBusyChange?.(false);}
 }
 useEffect(()=>{
  if(!automatic||automaticAttempt.current===revisionKey||submitting.current)return;
  automaticAttempt.current=revisionKey;void save(false);
 });
 const primaryLabel=busy?'Saving…':recorded?'Confirm correction':historical&&!historicalReview?'Accounting review required':alreadyVerified?'Awaiting accounting review':historicalReview?'Confirm historical details':automatic&&!error?'Recording…':automatic?'Retry recording':'Confirm and record';
 return <form aria-label="Invoice financial details" className="space-y-3" noValidate onSubmit={async event=>{
  event.preventDefault();if(blocked||recorded&&!correcting||automatic&&!error||submitting.current)return;await save(!automatic);
 }}>
  <div className="grid grid-cols-2 gap-3">
   {financialFields.map(field=><div key={field} className={`block text-xs ${field==='supplier'||field==='invoiceNumber'&&(!values.invoiceNumber.trim()||receiptNumberAbsent)?'col-span-2':''}`}>
    <label htmlFor={`financial-${field}`}>{labels[field]}</label>
    <div className="relative mt-1">
     <input id={`financial-${field}`} aria-label={labels[field]} aria-invalid={!readOnly&&Boolean(errors[field])} aria-describedby={!readOnly&&errors[field]?`financial-${field}-error`:undefined} type={field==='total'?'number':'text'} inputMode={field==='total'?'decimal':undefined} step={field==='total'?'0.01':undefined} placeholder={field==='invoiceDate'?'YYYY-MM-DD':undefined} readOnly={readOnly||field==='invoiceNumber'&&receiptNumberAbsent} value={field==='invoiceNumber'&&receiptNumberAbsent?'No receipt number':values[field]} onChange={event=>{setValues(current=>({...current,[field]:field==='currency'?event.target.value.toUpperCase():event.target.value}));setError('');}} className={`w-full min-w-0 rounded border bg-surface px-3 py-2 text-sm ${field==='invoiceNumber'&&(!values.invoiceNumber.trim()||receiptNumberAbsent)&&!readOnly?'pr-36':''} ${!readOnly&&errors[field]?'border-error':'border-surface-container-high'}`} />
     {field==='invoiceNumber'&&(!values.invoiceNumber.trim()||receiptNumberAbsent)&&!readOnly&&<button type="button" aria-label={receiptNumberAbsent?'Enter receipt number':'No receipt number'} onClick={()=>{setReceiptNumberAbsent(!receiptNumberAbsent);setValues(current=>({...current,invoiceNumber:''}));setError('');}} className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-primary underline">{receiptNumberAbsent?'Enter number':'No receipt number'}</button>}
    </div>
    {!readOnly&&errors[field]&&<span id={`financial-${field}-error`} className="mt-1 block text-error">{field==='currency'?'Confirm the currency.':errors[field]}</span>}
   </div>)}
  </div>
  {issues.length>0&&(!recorded||correcting)&&<ul id="invoice-current-issues" aria-label="Invoice issues" className="list-disc pl-4 text-xs text-amber-950">{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>}
  {recorded&&!correcting?<div className="flex items-center justify-between gap-3"><span role="status" className="text-sm font-semibold text-green-800">Recorded</span><button type="button" disabled={disabled||busy} onClick={()=>setCorrecting(true)} className="rounded bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50">Edit details</button></div>:<>
   {needsReason&&<label className="block text-xs">{reasonRequirement==='accepted-financial-record'?'Reason for correction':'Reason for audit exception'}<input aria-label="Audit reason" readOnly={readOnly} value={reason} onChange={event=>setReason(event.target.value)} className="mt-1 w-full rounded border border-surface-container-high bg-surface px-3 py-2 text-sm" /></label>}
   <button type="submit" disabled={Boolean(blocked)||automatic&&!error} aria-describedby={explanation?'invoice-record-explanation':duplicateError?'invoice-save-error':issues.length?'invoice-current-issues':Object.keys(errors).map(field=>`financial-${field}-error`).join(' ')||undefined} title={receiptNumberAbsent?'Confirm the transaction date and that the original receipt has no printed number.':'Confirm the financial details against the original receipt.'} className="w-full rounded bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary disabled:cursor-not-allowed disabled:opacity-50">{primaryLabel}</button>
   {recorded&&<button type="button" disabled={busy} onClick={()=>{setCorrecting(false);setReceiptNumberAbsent(invoice.receiptNumberStatus==='not-printed');setValues(initialFinancialDraft(invoice));setReason('');setError('');}} className="text-xs underline">Cancel</button>}
   {explanation&&!busy&&<p id="invoice-record-explanation" className="text-xs text-on-surface-variant">{explanation}</p>}
  </>}
  {error&&<p id="invoice-save-error" role="alert" className="text-sm text-error">{error}</p>}
 </form>;
}

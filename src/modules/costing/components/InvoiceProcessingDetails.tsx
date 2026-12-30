import {useEffect,useRef} from 'react';
import type {CostingInvoice} from '../types';
const money=(value:unknown,currency?:string)=>typeof value==='number'&&Number.isFinite(value)?`${currency?currency+' ':''}${value.toFixed(2)}`:'Not available';
export function optionalSubtotal(invoice:CostingInvoice):number|null {
 const data=invoice.extractedData;
 if(data?.subtotalSource==='missing')return null;
 const value=invoice.subtotal??data?.subtotal;
 // Legacy zero placeholders have no evidence of a genuinely printed zero.
 if(value===0&&!['printed','calculated'].includes(data?.subtotalSource||''))return null;
 return typeof value==='number'&&Number.isFinite(value)?value:null;
}
export default function InvoiceProcessingDetails({invoice,onClose}:{invoice:CostingInvoice;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;dialog.current?.showModal();return()=>{dialog.current?.close();previous?.focus();};},[]);
 const data=invoice.extractedData,currency=invoice.currency||data?.currency||'';
 const {processingEvidence,...normalized}=data||{};
 return <dialog ref={dialog} aria-label="Processing details" onCancel={event=>{event.preventDefault();onClose();}} className="invoice-processing-dialog">
  <header><h2>Processing details</h2><button type="button" onClick={onClose} autoFocus>Close</button></header>
  <dl className="invoice-processing-values">
   <dt>Subtotal</dt><dd>{optionalSubtotal(invoice)===null?'Not provided (optional)':money(optionalSubtotal(invoice),currency)}{data?.subtotalSource&&data.subtotalSource!=='missing'?` · ${data.subtotalSource}`:''}</dd>
   <dt>Pre-rounding amount</dt><dd>{data?.preRoundingSource==='missing'?'Not provided':money(data?.preRoundingTotal,currency)}</dd>
   <dt>Printed rounding</dt><dd>{data?.roundingPresent?money(data.printedRoundingAdjustment??data.roundingAdjustment,currency):'Not provided'}</dd>
   <dt>Payable adjustment</dt><dd>{data?.roundingPresent?money(data.roundingAdjustment,currency):'Not provided'}</dd>
   <dt>Final paid amount</dt><dd>{money(invoice.expenseRecord?invoice.expenseRecord.totalMinor/100:invoice.total??data?.total,currency)}</dd>
   <dt>Payment method</dt><dd>{data?.paymentMethod||'Not available'}</dd>
   <dt>Verification</dt><dd>{invoice.verificationActor?`${invoice.verificationActor} · ${invoice.verificationTimestamp||''} · ${invoice.verificationMethod||''}`:'Not yet verified'}</dd>
   <dt>Internal reference</dt><dd>{invoice.internalReference||'Not assigned'}</dd><dt>Receipt number status</dt><dd>{invoice.receiptNumberStatus||'Printed number required'}</dd>
   <dt>Original filename</dt><dd>{invoice.fileName}</dd><dt>Uploaded</dt><dd>{invoice.uploadDate||'Not available'}</dd><dt>Processed</dt><dd>{invoice.processingCompletedAt||'Not available'}</dd>
  </dl>
  {data?.financialNotes?.length?<ul>{data.financialNotes.map(note=><li key={note}>{note}</li>)}</ul>:null}
  <details><summary>Extraction evidence</summary><pre>{JSON.stringify({receiptNumberVerification:invoice.receiptNumberVerification,invoiceDateEvidence:data?.invoiceDateEvidence,currency:data?.currencyEvidence,subtotal:{source:data?.subtotalSource,terms:data?.subtotalTerms,evidence:data?.subtotalEvidence},preRounding:{source:data?.preRoundingSource,evidence:data?.preRoundingEvidence,terms:data?.preRoundingTerms},rounding:{convention:data?.roundingConvention,printed:data?.printedRoundingAdjustment,evidence:data?.roundingEvidence,context:data?.roundingContextEvidence},finalTotalEvidence:data?.finalTotalEvidence,model:data?.modelDiagnostics,processingError:invoice.errorMessage},null,2)}</pre></details>
  <details><summary>Raw AI responses</summary>{processingEvidence?<pre>{JSON.stringify(processingEvidence,null,2)}</pre>:<p>Raw AI responses were not saved for this extraction.</p>}</details>
  <details><summary>Normalized extraction JSON</summary><pre>{data?JSON.stringify(normalized,null,2):'No extraction available.'}</pre></details>
 </dialog>;
}

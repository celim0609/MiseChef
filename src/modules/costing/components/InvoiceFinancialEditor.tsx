import {useState} from 'react';
import type {CostingInvoice} from '../types';
import {invoiceService} from '../services/invoiceService';
export default function InvoiceFinancialEditor({invoice,onSaved,disabled}:{key?:string;invoice:CostingInvoice;onSaved:(invoice:CostingInvoice)=>void;disabled:boolean}) {
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reason,setReason]=useState(''),[verified,setVerified]=useState(false);
 const [values,setValues]=useState<Record<string,string>>({});
 const begin=()=>{setValues(Object.fromEntries(['supplier','invoiceNumber','invoiceDate','currency','total'].map(k=>[k,String(k==='total'&&invoice.expenseRecord?invoice.expenseRecord.totalMinor/100:(invoice.expenseRecord as any)?.[k]??(invoice as any)[k]??(invoice.extractedData as any)?.[k]??'')])));setOpen(true);setVerified(false);setError('');};
 return <div className="space-y-3">
  <button type="button" disabled={disabled||busy} onClick={begin} className="rounded-full border px-4 py-2 text-sm">{invoice.expenseRecord?'Correct financial details':'Review financial details'}</button>
  {open&&<form className="space-y-3" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{const updated=await invoiceService.saveFinancials(invoice,{...values,total:values.total===''?null:Number(values.total)},reason);onSaved(updated);setOpen(false);}catch(e){setError(e instanceof Error?e.message:'Unable to save financial information.');}finally{setBusy(false);}}}>
   {['supplier','invoiceNumber','invoiceDate','currency','total'].map(k=><label key={k} className="block text-xs">{{supplier:'Supplier',invoiceNumber:'Invoice number',invoiceDate:'Invoice date (YYYY-MM-DD)',currency:'Currency code',total:'Invoice total'}[k]}<input required={k!=='invoiceNumber'||invoice.expenseRecord?.invoiceNumber!==''} value={values[k]||''} onChange={e=>setValues(v=>({...v,[k]:e.target.value}))} className="mt-1 w-full min-w-0 rounded border bg-surface px-3 py-2 text-sm" /></label>)}
   <label className="block text-xs">Reason for correction<input required value={reason} onChange={e=>setReason(e.target.value)} className="mt-1 w-full rounded border bg-surface px-3 py-2" /></label>
   <label className="flex gap-2 text-xs"><input type="checkbox" required checked={verified} onChange={e=>setVerified(e.target.checked)} />I verified these financial details against the original invoice.</label>
   {invoice.accountingLifecycleVersion!==4&&<p className="text-xs">Historical invoice: use Batch Reprocess & Record to verify original attachments. Saving here does not recover the purchase.</p>}
   {error&&<p role="alert" className="text-sm text-error">{error}</p>}
   <button disabled={busy||!verified} className="rounded-full bg-primary px-4 py-2 text-sm text-on-primary">{busy?'Saving…':'Save verified details'}</button>
  </form>}
 </div>;
}

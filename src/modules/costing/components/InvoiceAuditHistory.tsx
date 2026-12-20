import {useEffect,useState} from 'react';
import {collection,getDocs,query,where} from 'firebase/firestore';
import {db} from '../../../firebase';
import type {CostingInvoice} from '../types';
export async function loadInvoiceAudit(invoice:CostingInvoice){
 if(!db||!invoice.workspaceId)throw new Error('Invoice audit history is unavailable.');
 const result=await getDocs(query(collection(db,'invoiceAuditLogs'),where('workspaceId','==',invoice.workspaceId),where('invoiceId','==',invoice.id)));
 return result.docs.map(row=>({id:row.id,...row.data()})) as Array<Record<string,any>>;
}
export default function InvoiceAuditHistory({invoice,onClose}:{invoice:CostingInvoice;onClose:()=>void}){
 const [rows,setRows]=useState<Array<Record<string,any>>|null>(null),[error,setError]=useState('');
 useEffect(()=>{let cancelled=false;loadInvoiceAudit(invoice).then(value=>{if(!cancelled)setRows(value.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))));}).catch(()=>{if(!cancelled)setError('Unable to load audit history with your current access.');});return()=>{cancelled=true;};},[invoice.id,invoice.financialRevision]);
 return <section aria-label="Invoice audit history" className="border-t border-surface-container-high py-3"><div className="flex justify-between"><h3>Audit History</h3><button onClick={onClose}>Close</button></div>{error?<p role="alert">{error}</p>:rows===null?<p>Loading audit history…</p>:rows.length?rows.map(row=><article key={row.id} className="border-b py-3 text-xs"><p className="font-semibold">{row.action} · {row.createdAt}</p><p>{row.reason} · {row.createdBy}</p><details><summary>Previous / updated financial details</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify({previous:row.previousValues,updated:row.correctedValues},null,2)}</pre></details></article>):<p className="text-xs">No audit entries are available for this invoice.</p>}</section>;
}

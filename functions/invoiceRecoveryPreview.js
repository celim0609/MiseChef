import {createHash} from 'node:crypto';
import {invoiceExpenseSnapshot} from './invoiceExpenseSnapshot.js';
import {financialProblems} from './invoiceV4.js';
export function invoiceRecoveryPreview(invoices, indexes=[]) {
 return invoices.map(invoice=>{
  let snapshot=null;const missing=financialProblems(invoice,{requireInvoiceNumber:false});
  try{snapshot=invoiceExpenseSnapshot(invoice,{requireInvoiceNumber:false});}catch{}
  const duplicateRisk=[];
  if(snapshot)for(const other of invoices){if(other.id===invoice.id||other.workspaceId!==invoice.workspaceId)continue;try{const s=invoiceExpenseSnapshot(other.expenseRecord?{...other,...other.expenseRecord,total:other.expenseRecord.totalMinor/100}:other,{requireInvoiceNumber:false});if(s.supplier.toLowerCase()===snapshot.supplier.toLowerCase()&&s.invoiceNumber.toLowerCase()===snapshot.invoiceNumber.toLowerCase()&&s.currency===snapshot.currency)duplicateRisk.push(other.id);}catch{}}
  const references=indexes.filter(index=>index.invoiceId===invoice.id);
  const hasSnapshot=Boolean(invoice.expenseRecord);
  const status=invoice.processingStatus==='Imported'&&Boolean(invoice.approvedAt)&&!invoice.errorMessage;
  const actualAccounting={source:'invoice purchase projection',recognized:hasSnapshot||status,date:invoice.expenseRecord?.invoiceDate||snapshot?.invoiceDate||null,totalMinor:invoice.expenseRecord?.totalMinor??snapshot?.totalMinor??null};
  const currentIndex=hasSnapshot?createHash('sha256').update(JSON.stringify([invoice.workspaceId,String(invoice.expenseRecord.supplier||'').trim().toLowerCase(),invoice.expenseRecord.invoiceNumber?String(invoice.expenseRecord.invoiceNumber).trim().toLowerCase():[invoice.expenseRecord.invoiceDate,invoice.expenseRecord.totalMinor],invoice.expenseRecord.currency||''])).digest('hex'):null;
  const inconsistent=references.length>0&&!hasSnapshot||hasSnapshot&&!references.some(r=>r.id===currentIndex)||status&&(!snapshot||missing.length>0);
  const classification=duplicateRisk.length?'Potential duplicates':inconsistent?'Inconsistent or missing accounting references':actualAccounting.recognized?'Already recorded':missing.length?'Missing or unreliable financial information':'Unrecorded requiring financial verification';
  return {invoiceId:invoice.id,supplier:snapshot?.supplier||invoice.supplier||invoice.extractedData?.supplier||null,invoiceDate:actualAccounting.date,totalMinor:actualAccounting.totalMinor,currency:snapshot?.currency||null,existingAccountingReferences:{expenseRecord:hasSnapshot,importedPurchaseProjection:status,indexes:references.map(r=>r.id)},actualAccounting,missingInformation:missing,duplicateRisk,classification,verified:false,proposedAction:actualAccounting.recognized?'Preserve accounting; reconcile flagged references':missing.length||duplicateRisk.length?'Manual review against original attachment':'Reprocess the original attachment in one confirmed batch; record only validated financials after accounting reconciliation',recoveryAllowed:false};
 });
}

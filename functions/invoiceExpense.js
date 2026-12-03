import {createHash} from 'node:crypto';
import {invoiceExpenseSnapshot} from './invoiceExpenseSnapshot.js';
import {HttpsError} from 'firebase-functions/v2/https';
import {hasActiveBusinessEntitlement} from './subscriptionFoundation.js';
const fail=message=>{throw new HttpsError('failed-precondition',message);};
export async function recordInvoiceExpense({db,uid,input,now=new Date()}){
 const workspaceId=String(input?.workspaceId || ''),invoiceId=String(input?.invoiceId || '');
 if(!uid||!workspaceId||!invoiceId||invoiceId.includes('/'))throw new HttpsError('permission-denied','Invoice workspace access is required.');
 return db.runTransaction(async tx=>{
  const ref=db.collection('invoices').doc(invoiceId);
  const [ws,member,doc]=await Promise.all([tx.get(db.collection('workspaces').doc(workspaceId)),tx.get(db.collection('workspaceMembers').doc(`${workspaceId}_${uid}`)),tx.get(ref)]);
  const workspace=ws.data(),membership=member.data(),invoice=doc.data();
  if(!ws.exists||!hasActiveBusinessEntitlement(workspace,now)||!(workspace.ownerId===uid || membership?.status==='Active'&&['Owner','Manager','Head Chef','Purchasing'].includes(membership.role)))throw new HttpsError('permission-denied','Your workspace role cannot record invoice expenses.');
  if(!doc.exists||invoice.workspaceId!==workspaceId)throw new HttpsError('permission-denied','Invoice is outside this workspace.');
  if(invoice.expenseRecord)return {expenseRecord:invoice.expenseRecord,alreadyRecorded:true};
  if(invoice.processingStatus!=='Processed'||invoice.approvedAt||invoice.errorMessage)fail('Only a reviewed, processed invoice without an existing import can be recorded as expense only.');
  let snapshot;try {snapshot=invoiceExpenseSnapshot(invoice);}catch(error){fail(error.message);}
  if(JSON.stringify(snapshot)!==JSON.stringify(input.expected))fail('Invoice details changed. Review the saved invoice and confirm again.');
  const identity=createHash('sha256').update(JSON.stringify([workspaceId,snapshot.supplier.toLowerCase(),snapshot.invoiceNumber.toLowerCase(),snapshot.currency])).digest('hex');
  const indexRef=db.collection('invoiceExpenseIndex').doc(identity);
  const [index,others]=await Promise.all([tx.get(indexRef),tx.get(db.collection('invoices').where('workspaceId','==',workspaceId))]);
  if(index.exists && index.data().invoiceId!==invoiceId)fail('This supplier invoice has already been recorded. Open the original invoice instead.');
  for(const other of others.docs){if(other.id===invoiceId)continue;const value=other.data();if(!value.expenseRecord && !value.approvedAt)continue;
    const previous=value.expenseRecord || {supplier:value.supplier || value.extractedData?.supplier,invoiceNumber:value.invoiceNumber || value.extractedData?.invoiceNumber,currency:value.currency || value.extractedData?.currency};
    if(String(previous.supplier || '').trim().toLowerCase()===snapshot.supplier.toLowerCase() && String(previous.invoiceNumber || '').trim().toLowerCase()===snapshot.invoiceNumber.toLowerCase() && String(previous.currency || '').toUpperCase()===snapshot.currency)fail('This supplier invoice has already been recorded or imported. Open the original invoice instead.');
  }
  const expenseRecord={...snapshot,recordedAt:now.toISOString(),recordedBy:uid};
  const auditRef=db.collection('invoiceAuditLogs').doc();
  tx.update(ref,{expenseRecord});
  tx.set(indexRef,{workspaceId,invoiceId,createdAt:now.toISOString()});
  tx.create(auditRef,{id:auditRef.id,invoiceId,workspaceId,action:'ExpenseRecorded',createdBy:uid,createdAt:now.toISOString(),previousStatus:invoice.processingStatus,previousExpenseRecord:null,expenseRecord});
  return {expenseRecord,auditId:auditRef.id,alreadyRecorded:false};
 });
}

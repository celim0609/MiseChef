import {HttpsError} from 'firebase-functions/v2/https';
import {hasActiveBusinessEntitlement} from './subscriptionFoundation.js';
import {financialProblems} from './invoiceV4.js';
const beta='misechef-beta-fa4bf';
const read=async(db,ref)=>db.runTransaction(async tx=>(await tx.get(ref)).data());
export async function runInvoiceRecoveryBatch({db,uid,input,projectId,extractAndRecord}){
 if(projectId!==beta)throw new HttpsError('failed-precondition','Production historical batch execution is disabled. Explicit approval and a separately reviewed release are required.');
 const {workspaceId,batchId,invoiceIds,confirmation}=input||{};
 if(!uid||typeof workspaceId!=='string'||!workspaceId||workspaceId.includes('/')||typeof batchId!=='string'||!/^[a-zA-Z0-9-]{8,100}$/.test(batchId)||!Array.isArray(invoiceIds)||!invoiceIds.length||invoiceIds.length>100||invoiceIds.some(id=>typeof id!=='string'||!id||id.includes('/'))||confirmation!=='REPROCESS AND RECORD')throw new HttpsError('invalid-argument','Confirm one batch of 1–100 invoices.');
 const ids=[...new Set(invoiceIds)].sort(),jobRef=db.collection('invoiceRecoveryBatches').doc(batchId);
 await db.runTransaction(async tx=>{
  const [ws,member,job]=await Promise.all([tx.get(db.collection('workspaces').doc(workspaceId)),tx.get(db.collection('workspaceMembers').doc(`${workspaceId}_${uid}`)),tx.get(jobRef)]);
  const w=ws.data(),m=member.data();
  if(!w||!hasActiveBusinessEntitlement(w)||!(w.ownerId===uid||m?.status==='Active'&&['Owner','Manager'].includes(m.role)))throw new HttpsError('permission-denied','Only an Owner or Manager can confirm a recovery batch.');
  if(job.exists){const v=job.data();if(v.workspaceId!==workspaceId||v.approvedBy!==uid||JSON.stringify(v.invoiceIds)!==JSON.stringify(ids))throw new HttpsError('failed-precondition','Batch identity changed. Use a new batch confirmation.');}
  else tx.create(jobRef,{workspaceId,invoiceIds:ids,approvedBy:uid,approvedAt:new Date().toISOString(),state:'Running',results:{}});
 });
 for(const invoiceId of ids){
  const job=await read(db,jobRef);if(Object.hasOwn(job.results||{},invoiceId))continue;
  const ref=db.collection('invoices').doc(invoiceId);let result;
  try{
   const invoice=await read(db,ref);
   if(!invoice||invoice.workspaceId!==workspaceId)throw new HttpsError('permission-denied','Invoice is outside this workspace.');
   if(invoice.expenseRecord)result={status:'Skipped',reason:'Already recorded'};
   else if(invoice.processingStatus==='Archived')result={status:'Needs Review',reason:'Restore this archived invoice before batch recovery.'};
   else if(invoice.approvedAt){
    const recognized=invoice.processingStatus==='Imported'&&!invoice.errorMessage;
    result=recognized&&!financialProblems(invoice,{requireInvoiceNumber:false}).length?{status:'Skipped',reason:'Existing Accounting purchase reconciled'}:{status:'Needs Review',reason:'Existing import/accounting reference requires reconciliation; no purchase was posted.'};
   } else {
    const indexes=await db.runTransaction(async tx=>tx.get(db.collection('invoiceExpenseIndex').where('workspaceId','==',workspaceId)));
    if(indexes.docs.some(d=>d.data().invoiceId===invoiceId))result={status:'Needs Review',reason:'Existing accounting index has no linked expense. Reconcile before posting.'};
    else {const value=await extractAndRecord(invoiceId,{batchId,projectId});const saved=value.persistedInvoice;result=saved?.expenseRecord?{status:'Recorded'}:{status:'Needs Review',reason:saved?.reviewReasons?.join(' ')||'Attachment financial information requires review.'};}
   }
  }catch(error){result={status:'Needs Review',reason:error.code==='permission-denied'?'Invoice unavailable in this workspace.':'Unable to verify the original attachment or persist accounting. Retry this invoice in a new batch; no unverified purchase was posted.'};}
  if(result.status==='Needs Review')await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.workspaceId===workspaceId&&!current.expenseRecord)tx.update(ref,{accountingState:'Needs Review',reviewReasons:[result.reason]});});
  await db.runTransaction(async tx=>{const current=(await tx.get(jobRef)).data();tx.update(jobRef,{results:{...current.results,[invoiceId]:result}});});
 }
 await db.runTransaction(async tx=>{await tx.get(jobRef);tx.update(jobRef,{state:'Complete',completedAt:new Date().toISOString()});});
 return read(db,jobRef);
}

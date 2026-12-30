import {consolidateInvoiceWarnings} from './invoiceReviewIssues.js';
import {requiresInvoiceVerification,invoiceCorrectionReasonRequirement} from './invoiceVerification.js';
import {reconciliationProblems} from './invoiceFinancialEvidence.js';
import {createHash} from 'node:crypto';
import {HttpsError} from 'firebase-functions/v2/https';
import {hasActiveBusinessEntitlement} from './subscriptionFoundation.js';
import {invoiceExpenseSnapshot} from './invoiceExpenseSnapshot.js';
const fields=['supplier','invoiceNumber','invoiceDate','currency','total','subtotal','gst'];
const identity=(workspaceId,s)=>createHash('sha256').update(JSON.stringify([workspaceId,s.supplier.toLowerCase(),s.invoiceNumber ? s.invoiceNumber.toLowerCase() : [s.invoiceDate,s.totalMinor],s.currency])).digest('hex');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const failure=message=>{throw new HttpsError('failed-precondition',message);};
export function financialProblems(invoice,{requireInvoiceNumber=true}={}){
 const messages=[];
 const valid={supplier:'Validation',invoiceNumber:'Validation',invoiceDate:'2026-01-01',currency:'MYR',total:1};
 for(const key of Object.keys(valid).filter(k=>requireInvoiceNumber||k!=='invoiceNumber')) {
  try { invoiceExpenseSnapshot({...valid,[key]:invoice[key] ?? invoice.extractedData?.[key]},{requireInvoiceNumber}); } catch(e) {if(!messages.includes(e.message))messages.push(e.message);}
 }
 messages.push(...reconciliationProblems({...invoice.extractedData,...Object.fromEntries(fields.filter(k=>invoice[k]!==undefined).map(k=>[k,invoice[k]]))}));
 if(invoice.extractedData?.financialWarnings?.length)messages.push(...invoice.extractedData.financialWarnings);
 return consolidateInvoiceWarnings(messages);
}
// Only the OCR backend may supply extraction. Public callers can save explicit financial corrections.
export async function saveInvoiceAccounting({db,uid,input,extraction,recoveryContext=null,now=new Date()}) {
 const {workspaceId,invoiceId}=input || {};
 if(!uid||typeof workspaceId!=='string'||!workspaceId||typeof invoiceId!=='string'||!invoiceId||workspaceId.includes('/')||invoiceId.includes('/'))throw new HttpsError('permission-denied','Invoice workspace access is required.');
 return db.runTransaction(async tx=>{
  const ref=db.collection('invoices').doc(invoiceId);
  const [ws,member,document]=await Promise.all([tx.get(db.collection('workspaces').doc(workspaceId)),tx.get(db.collection('workspaceMembers').doc(`${workspaceId}_${uid}`)),tx.get(ref)]);
  const workspace=ws.data(),membership=member.data(),invoice=document.data();
  if(!ws.exists||!hasActiveBusinessEntitlement(workspace,now)||!(workspace.ownerId===uid||membership?.status==='Active'&&['Owner','Manager','Head Chef','Purchasing'].includes(membership.role)))throw new HttpsError('permission-denied','Your workspace role cannot record invoice expenses.');
  if(!document.exists||invoice.workspaceId!==workspaceId)throw new HttpsError('permission-denied','Invoice is outside this workspace.');
  if(recoveryContext){
   if(recoveryContext.projectId!=='misechef-beta-fa4bf'||!extraction||!recoveryContext.attachmentHash)failure('Historical batch execution is not authorized.');
   const batch=(await tx.get(db.collection('invoiceRecoveryBatches').doc(recoveryContext.batchId))).data();
   if(!batch||batch.workspaceId!==workspaceId||batch.approvedBy!==uid||!batch.invoiceIds.includes(invoiceId))failure('Batch confirmation does not cover this invoice.');
   if(!(workspace.ownerId===uid||membership?.status==='Active'&&['Owner','Manager'].includes(membership.role)))throw new HttpsError('permission-denied','Only an Owner or Manager can recover invoices.');
  }
  if(invoice.processingStatus==='Archived')failure('Restore this invoice before processing or correcting it.');
  if(extraction && invoice.approvedAt && !invoice.expenseRecord)return {invoice,requiresHistoricalReview:true};
  if(!extraction && invoice.approvedAt && !invoice.expenseRecord)failure('Historical accounting must be reconciled and verified before financial correction. Recovery is preview only.');
  const revision=invoice.financialRevision || 0;
  if(extraction && input.expectedRevision!==undefined && input.expectedRevision!==revision) {if(invoice.expenseRecord)return {invoice,alreadyRecorded:true};failure('Invoice changed during processing. Reload and retry.');}
  if(!extraction && input.expectedRevision!==revision)failure('Invoice changed. Reload before saving financial corrections.');
  const needsReason=Boolean(invoiceCorrectionReasonRequirement(invoice));
  if(!extraction && needsReason && (typeof input.reason!=='string'||!input.reason.trim()))failure('Provide a correction reason for accepted financial records or an audit exception.');
  if(!extraction && (!invoice.expenseRecord || input.receiptNumberAbsent===true || requiresInvoiceVerification(invoice,input.financial||{})) && input.verified!==true)failure('Verify the financial details against the original invoice.');
  if(!extraction && (!input.financial||typeof input.financial!=='object'||Array.isArray(input.financial)))failure('Financial details are required.');
  if(!extraction)for(const key of fields){if(Object.hasOwn(input.financial,key)&&!((['total','subtotal','gst'].includes(key)&&typeof input.financial[key]==='number'&&Number.isFinite(input.financial[key]))||(!['total','subtotal','gst'].includes(key)&&typeof input.financial[key]==='string')))failure(`Review a valid ${key}.`);}
  if(!extraction && input.receiptNumberAbsent!==undefined && typeof input.receiptNumberAbsent!=='boolean')failure('Review the no receipt number confirmation.');
  const noNumber=!extraction && input.receiptNumberAbsent===true;
  if(noNumber && String(input.financial.invoiceNumber??'').trim())failure('Keep the original receipt number blank when confirming no printed receipt number.');
  if(noNumber) {try {invoiceExpenseSnapshot({supplier:'Validation',invoiceNumber:'Validation',currency:'MYR',total:1,invoiceDate:input.financial.invoiceDate});}catch{failure('Verify a valid transaction date against the original receipt before confirming no receipt number.');}}
  const updates=extraction ? {extractedData:extraction,processingStatus:'Processed',status:'Processed',processingCompletedAt:now.toISOString(),errorMessage:null} : {};
  // Reprocessing recorded invoices preserves every verified field and its original snapshot.
  if(extraction && invoice.expenseRecord)return {invoice,alreadyRecorded:true};
  for(const key of fields) {
   const source=extraction || input.financial;
   if(source && Object.hasOwn(source,key))updates[key]=source[key];
  }
  let merged={...invoice,...updates};
  if(!extraction)merged.extractedData={...(invoice.extractedData || {}),...Object.fromEntries(fields.filter(k=>Object.hasOwn(updates,k)).map(k=>[k,updates[k]])),financialWarnings:[]};
  if(!extraction&&input.verified===true&&Object.hasOwn(input.financial,'currency'))merged.extractedData.currencyEvidence={...(merged.extractedData.currencyEvidence||{}),status:'user-confirmed',confirmedBy:uid,confirmedAt:now.toISOString()};
  if(!extraction){updates.extractedData=merged.extractedData;updates.originalExtractionSnapshot=invoice.originalExtractionSnapshot??invoice.extractedData??null;}
  // Existing recovery-era blank identifiers remain compatible; new waivers require explicit attestation.
  const legacyBlank=invoice.expenseRecord?.invoiceNumber==='' && !invoice.receiptNumberStatus;
  const requireInvoiceNumber=!recoveryContext&&!noNumber&&!legacyBlank;
  if(noNumber){
   updates.receiptNumberStatus='not-printed';
   updates.internalReference=invoice.internalReference||`INV-${invoiceId}`;
   updates.receiptNumberVerification={actor:uid,timestamp:now.toISOString(),transactionDate:invoiceExpenseSnapshot({supplier:'Validation',invoiceNumber:'Validation',currency:'MYR',total:1,invoiceDate:input.financial.invoiceDate}).invoiceDate,reviewedFinancialRevision:revision,attachment:{fileName:invoice.fileName||null,storageFileName:invoice.storageFileName||null},attestation:'No printed receipt number; transaction date verified against the original receipt.'};
  }else if(invoice.receiptNumberStatus){updates.receiptNumberStatus=String(merged.invoiceNumber||'').trim()?'printed':'needs-verification';updates.receiptNumberVerification=null;}
  let snapshot,problems=financialProblems(merged,{requireInvoiceNumber});
  try {snapshot=invoiceExpenseSnapshot(merged,{requireInvoiceNumber});}catch(e){problems=[e.message,...problems.filter(p=>p!==e.message)];}
  if(invoice.accountingLifecycleVersion!==4&&!invoice.expenseRecord&&!recoveryContext)problems.push('Historical invoice: financial verification and approved recovery are required. Recovery preview only; no expense has been created.');
  if(invoice.approvedAt&&!invoice.expenseRecord)problems.push('Existing ingredient import requires accounting reconciliation before recovery.');
  const previous=invoice.expenseRecord;
  if(previous && problems.length)failure(problems.join(' '));
  let indexRef,index;
  if(!problems.length){
   indexRef=db.collection('invoiceExpenseIndex').doc(identity(workspaceId,snapshot));
   const results=await Promise.all([tx.get(indexRef),tx.get(db.collection('invoices').where('workspaceId','==',workspaceId))]);
   index=results[0];
   if(index.exists&&index.data().invoiceId!==invoiceId)problems.push('Potential duplicate: supplier invoice already has an accounting reference.');
   for(const other of results[1].docs){
    if(other.id===invoiceId)continue;
    const v=other.data();
    try {const otherSnapshot=invoiceExpenseSnapshot(v.expenseRecord?{...v,...v.expenseRecord,total:v.expenseRecord.totalMinor/100}:v,{requireInvoiceNumber:false});if(identity(workspaceId,otherSnapshot)===identity(workspaceId,snapshot)||(!snapshot.invoiceNumber||!otherSnapshot.invoiceNumber)&&otherSnapshot.supplier.toLowerCase()===snapshot.supplier.toLowerCase()&&otherSnapshot.invoiceDate===snapshot.invoiceDate&&otherSnapshot.totalMinor===snapshot.totalMinor&&otherSnapshot.currency===snapshot.currency)problems.push(`Potential duplicate invoice: ${other.id}. Review before recording.`);}catch{}
   }
  }
  if(previous&&problems.length)failure(problems.join(' '));
  // A configured closure must protect both the original and corrected accounting date.
  const closed=workspace.accountingClosedThrough || workspace.accountingLockedThrough;
  if(!problems.length&&closed&&[previous?.invoiceDate,snapshot.invoiceDate].filter(Boolean).some(d=>d<=closed))failure('The accounting period is closed. Ask the Workspace Owner to review the period restriction.');
  const receiptStatusChanged=!extraction&&updates.receiptNumberStatus!==undefined&&updates.receiptNumberStatus!==invoice.receiptNumberStatus;
  if(previous && (receiptStatusChanged||!same(Object.fromEntries(Object.keys(snapshot).map(k=>[k,previous[k]])),snapshot)) && !(workspace.ownerId===uid||membership?.status==='Active'&&['Owner','Manager'].includes(membership.role)))throw new HttpsError('permission-denied','Only an Owner or Manager can correct recorded financial information.');
  const timestamp=now.toISOString();
  const defaultAuditReason=invoice.accountingLifecycleVersion!==4&&!invoice.expenseRecord?'Historical invoice verification':problems.length?'Invoice financial verification':'Initial purchase recording';
  const auditReason=extraction?'Validated invoice processing':typeof input.reason==='string'&&input.reason.trim()?input.reason.trim():defaultAuditReason;
  const verification={verificationActor:uid,verificationTimestamp:timestamp,verificationMethod:extraction?'extraction':input.verified===true?'manual':'validated-fields'};
  const receiptIdentityEvidence=noNumber||invoice.receiptNumberStatus?{previous:{invoiceNumber:invoice.invoiceNumber||'',status:invoice.receiptNumberStatus||null,internalReference:invoice.internalReference||null},corrected:{invoiceNumber:merged.invoiceNumber||'',status:updates.receiptNumberStatus||null,internalReference:updates.internalReference||invoice.internalReference||null},attestation:updates.receiptNumberVerification||null}:null;
  const verificationEvidence=!extraction&&input.verified===true?{...(receiptIdentityEvidence?{receiptNumber:receiptIdentityEvidence}:{}),attestation:'Verified against the original invoice; discrepancies resolved.',reviewedFinancialRevision:revision,attachment:{fileName:typeof invoice.fileName==='string'?invoice.fileName:null,storageFileName:typeof invoice.storageFileName==='string'?invoice.storageFileName:null}}:null;
  if(!extraction || !invoice.expenseRecord)Object.assign(updates,verification);
  if(recoveryContext){updates.originalExtractionSnapshot=invoice.originalExtractionSnapshot??invoice.extractedData??null;updates.recoveryBatchId=recoveryContext.batchId;}
  if(extraction)updates.financialRevision=revision+1;
  updates.reviewReasons=consolidateInvoiceWarnings(problems);
  // Ordinary extraction only prepares a draft. Posting requires the explicit
  // manual confirmation above, or an already-authorized recovery batch.
  const post=!extraction||Boolean(recoveryContext);
  updates.accountingState=problems.length?'Needs Review':post?'Recorded':'Ready to Record';
  if(!problems.length&&post){
   const changed=!previous||receiptStatusChanged||!same(Object.fromEntries(Object.keys(snapshot).map(k=>[k,previous[k]])),snapshot);
   if(changed){
    updates.expenseRecord={...snapshot,recordedAt:previous?.recordedAt||timestamp,recordedBy:previous?.recordedBy||uid,accountingId:previous?.accountingId||invoiceId,revision:revision+1,correctedAt:previous?timestamp:null};
    updates.originalFinancialSnapshot=invoice.originalFinancialSnapshot||previous||updates.expenseRecord;
    updates.financialRevision=revision+1;
    const audit=db.collection('invoiceAuditLogs').doc();
    tx.create(audit,{id:audit.id,workspaceId,invoiceId,action:previous?'FinancialCorrection':'ExpenseRecorded',previousValues:previous||null,correctedValues:updates.expenseRecord,createdBy:uid,createdAt:timestamp,...verification,verificationEvidence,sourceProof:recoveryContext?{batchId:recoveryContext.batchId,attachmentSha256:recoveryContext.attachmentHash}:null,reason:recoveryContext?'Confirmed batch re-extraction from original attachment':auditReason});
   }
   tx.set(indexRef,{workspaceId,invoiceId,createdAt:index.exists?index.data().createdAt:timestamp});
  }
  // Corrections without a posting are also retained in the audit history.
  if(!extraction&&problems.length){const audit=db.collection('invoiceAuditLogs').doc();tx.create(audit,{id:audit.id,workspaceId,invoiceId,action:'FinancialReviewSaved',previousValues:Object.fromEntries(fields.map(k=>[k,invoice[k]??invoice.extractedData?.[k]??null])),correctedValues:Object.fromEntries(fields.map(k=>[k,merged[k]??null])),createdBy:uid,createdAt:timestamp,...verification,verificationEvidence,reason:auditReason});updates.financialRevision=revision+1;}
  tx.update(ref,updates);
  return {invoice:{...invoice,...updates}};
 });
}

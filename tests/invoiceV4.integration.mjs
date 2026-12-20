import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from '../functions/node_modules/firebase-admin/lib/esm/app/index.js';
import {getFirestore} from '../functions/node_modules/firebase-admin/lib/esm/firestore/index.js';
import {saveInvoiceAccounting} from '../functions/invoiceV4.js';
const app=initializeApp({projectId:'demo-misechef-invoice-v4'}),db=getFirestore(app);
after(()=>deleteApp(app));
const extracted={supplier:'Disposable V4 concurrency QA',invoiceNumber:'QA-CONCURRENT',invoiceDate:'2026-12-06',currency:'MYR',total:12.34,financialWarnings:[],items:[]};
const input={workspaceId:'v4qa',invoiceId:'v4qa-invoice',expectedRevision:0};
test('real Firestore concurrent processing and retries persist one identity and audit; correction moves date/total once',async()=>{
 await db.doc('workspaces/v4qa').set({ownerId:'qa-owner',subscriptionPlan:'business',subscriptionStatus:'active'});
 await db.doc('invoices/v4qa-invoice').set({id:input.invoiceId,workspaceId:input.workspaceId,accountingLifecycleVersion:4,processingStatus:'Processing',fileUrl:'unchanged-attachment',extractedData:null});
 const results=await Promise.all(Array.from({length:6},()=>saveInvoiceAccounting({db,uid:'qa-owner',input,extraction:extracted})));
 assert.ok(results.every(r=>r.invoice.expenseRecord.totalMinor===1234));
 assert.equal((await db.collection('invoiceExpenseIndex').where('workspaceId','==',input.workspaceId).get()).size,1);
 assert.equal((await db.collection('invoiceAuditLogs').where('invoiceId','==',input.invoiceId).get()).size,1);
 const saved=(await db.doc('invoices/'+input.invoiceId).get()).data();
 await saveInvoiceAccounting({db,uid:'qa-owner',input:{...input,expectedRevision:saved.financialRevision,financial:{...extracted,total:20,invoiceDate:'2026-12-05'},verified:true,reason:'QA verified correction'}});
 const corrected=(await db.doc('invoices/'+input.invoiceId).get()).data();assert.equal(corrected.expenseRecord.accountingId,input.invoiceId);assert.equal(corrected.expenseRecord.totalMinor,2000);assert.equal(corrected.expenseRecord.invoiceDate,'2026-12-05');assert.equal(corrected.originalFinancialSnapshot.totalMinor,1234);assert.equal(corrected.fileUrl,'unchanged-attachment');
 assert.equal((await db.collection('invoiceAuditLogs').where('invoiceId','==',input.invoiceId).get()).size,2);
});
test('commit failure preserves no partial accounting; retry posts once',async()=>{
 const id='v4qa-failure';await db.doc('invoices/'+id).set({workspaceId:input.workspaceId,accountingLifecycleVersion:4,processingStatus:'Processed'});
 const failing={collection:name=>db.collection(name),runTransaction:fn=>db.runTransaction(async tx=>{await fn(tx);throw new Error('Injected accounting failure');})};
 await assert.rejects(saveInvoiceAccounting({db:failing,uid:'qa-owner',input:{...input,invoiceId:id},extraction:{...extracted,invoiceNumber:'QA-FAILURE'}}),/Injected/);
 assert.ok(!(await db.doc('invoices/'+id).get()).data().expenseRecord);
 await saveInvoiceAccounting({db,uid:'qa-owner',input:{...input,invoiceId:id},extraction:{...extracted,invoiceNumber:'QA-FAILURE'}});
 assert.equal((await db.collection('invoiceAuditLogs').where('invoiceId','==',id).get()).size,1);
});
test('confirmed historical batch is idempotent in concurrent Firestore transactions and keeps attachment history',async()=>{
 const {runInvoiceRecoveryBatch}=await import('../functions/invoiceRecoveryBatch.js');const id='v4qa-batch-history';
 await db.doc('invoices/'+id).set({workspaceId:'v4qa',processingStatus:'Processed',createdBy:'qa-owner',fileUrl:'immutable-original',extractedData:{supplier:'Old OCR',items:[]}});
 const request={workspaceId:'v4qa',invoiceIds:[id],batchId:'real-firestore-batch-qa',confirmation:'REPROCESS AND RECORD'};
 const execute=()=>runInvoiceRecoveryBatch({db,uid:'qa-owner',input:request,projectId:'misechef-beta-fa4bf',extractAndRecord:async(invoiceId,context)=>{const saved=await saveInvoiceAccounting({db,uid:'qa-owner',input:{workspaceId:'v4qa',invoiceId},extraction:{...extracted,invoiceNumber:'',total:33.45},recoveryContext:{...context,attachmentHash:'synthetic-attachment-hash'}});return {persistedInvoice:saved.invoice};}});
 await Promise.all([execute(),execute()]);const saved=(await db.doc('invoices/'+id).get()).data();assert.equal(saved.expenseRecord.totalMinor,3345);assert.equal(saved.fileUrl,'immutable-original');assert.equal(saved.originalExtractionSnapshot.supplier,'Old OCR');assert.equal((await db.collection('invoiceAuditLogs').where('invoiceId','==',id).get()).size,1);
});
test('cached Production expense-only API records V4 once and preserves legacy compatibility',async()=>{
 const {recordCompatibleInvoiceExpense}=await import('../functions/invoiceExpenseCompatibility.js');const {invoiceExpenseSnapshot}=await import('../functions/invoiceExpenseSnapshot.js');
 for(const lifecycle of [4,null]){
  const id='v4qa-compatible-'+String(lifecycle);const financial={...extracted,invoiceNumber:'QA-COMPAT-'+String(lifecycle)};
  await db.doc('invoices/'+id).set({id,workspaceId:'v4qa',processingStatus:'Processed',...financial,...(lifecycle?{accountingLifecycleVersion:lifecycle}:{})});
  const request={workspaceId:'v4qa',invoiceId:id,expected:invoiceExpenseSnapshot(financial)};
  const result=await recordCompatibleInvoiceExpense({db,uid:'qa-owner',input:request});assert.equal(result.expenseRecord.totalMinor,1234);
  const retry=await recordCompatibleInvoiceExpense({db,uid:'qa-owner',input:request});assert.equal(retry.alreadyRecorded,true);
  assert.equal((await db.collection('invoiceAuditLogs').where('invoiceId','==',id).get()).size,1);
 }
});

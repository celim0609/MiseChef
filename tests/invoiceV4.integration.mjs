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

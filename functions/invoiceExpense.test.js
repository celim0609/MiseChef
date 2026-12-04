import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceExpenseSnapshot} from './invoiceExpenseSnapshot.js';
import {recordInvoiceExpense} from './invoiceExpense.js';
const invoice={workspaceId:'s',processingStatus:'Processed',supplier:'SYNTHETIC QA Supplier',invoiceNumber:'QA-ONLY',invoiceDate:'3/12/2026',currency:'MYR',total:13.58,extractedData:{items:[]},errorMessage:null};
function fixture(){const docs={'workspaces/s':{ownerId:'owner',subscriptionPlan:'business',subscriptionStatus:'active'},'workspaceMembers/s_manager':{role:'Manager',status:'Active'},'workspaceMembers/s_chef':{role:'Chef',status:'Active'},'invoices/i':structuredClone(invoice),'ingredients/p':{currentPrice:99}};let i=0;const ref=path=>({id:path.split('/').at(-1),path});const db={collection:name=>({doc:(id=`audit${++i}`)=>ref(`${name}/${id}`),where:()=>({query:name})}),runTransaction:async fn=>{const writes=[];let writing=false;const result=await fn({get:async r=>{assert.equal(writing,false);if(r.query)return {docs:Object.entries(docs).filter(([p])=>p.startsWith(r.query+'/')).map(([p,v])=>({id:p.split('/').at(-1),data:()=>structuredClone(v)}))};return {exists:!!docs[r.path],data:()=>structuredClone(docs[r.path])};},set:(r,v)=>{writing=true;writes.push(()=>{docs[r.path]=structuredClone(v);});},update:(r,v)=>{writing=true;writes.push(()=>Object.assign(docs[r.path],structuredClone(v)));},create:(r,v)=>{writing=true;writes.push(()=>{assert.ok(!docs[r.path]);docs[r.path]=structuredClone(v);});}});writes.forEach(fn=>fn());return result;}};return {db,docs};}
const input={workspaceId:'s',invoiceId:'i',expected:invoiceExpenseSnapshot(invoice)};
test('record expense only is audited/idempotent and never writes ingredients or price history',async()=>{const {db,docs}=fixture();const ingredients=structuredClone(docs['ingredients/p']);const result=await recordInvoiceExpense({db,uid:'owner',input});assert.equal(result.expenseRecord.totalMinor,1358);assert.equal(result.expenseRecord.invoiceDate,'2026-12-03');assert.equal(docs['invoices/i'].processingStatus,'Processed');assert.equal(docs['invoices/i'].approvedAt,undefined);assert.deepEqual(docs['ingredients/p'],ingredients);assert.equal(Object.keys(docs).filter(k=>k.startsWith('invoiceAuditLogs/')).length,1);const again=await recordInvoiceExpense({db,uid:'owner',input});assert.equal(again.alreadyRecorded,true);assert.equal(Object.keys(docs).filter(k=>k.startsWith('invoiceAuditLogs/')).length,1);});
test('existing invoice roles enforced server side; outsiders and cross-workspace access rejected',async()=>{for(const uid of ['chef','outsider']){const {db}=fixture();await assert.rejects(recordInvoiceExpense({db,uid,input}),/role/);}const {db}=fixture();await assert.rejects(recordInvoiceExpense({db,uid:'owner',input:{...input,workspaceId:'other'}}),/role/);await recordInvoiceExpense({db,uid:'manager',input});});
test('stale review, failed OCR, imported and inactive workspaces cannot post expenses',async()=>{for(const changes of [{processingStatus:'Imported',approvedAt:'yes'},{processingStatus:'Processing'},{errorMessage:'failed'}]){const {db,docs}=fixture();Object.assign(docs['invoices/i'],changes);await assert.rejects(recordInvoiceExpense({db,uid:'owner',input}),/processed invoice/);}const {db,docs}=fixture();await assert.rejects(recordInvoiceExpense({db,uid:'owner',input:{...input,expected:{...input.expected,totalMinor:1}}}),/changed/);assert.ok(!docs['invoices/i'].expenseRecord);docs['workspaces/s'].subscriptionStatus='suspended';await assert.rejects(recordInvoiceExpense({db,uid:'owner',input}),/role/);});
test('exact cents and valid accounting metadata are required',()=>{for(const changes of [{total:0},{total:13.581},{total:NaN},{invoiceDate:'31/02/2026'},{supplier:''},{invoiceNumber:''},{currency:''}])assert.throws(()=>invoiceExpenseSnapshot({...invoice,...changes}));assert.equal(invoiceExpenseSnapshot(invoice).totalMinor,1358);});

test('duplicate supplier invoice cannot be posted under another document',async()=>{const {db,docs}=fixture();docs['invoices/other']={...structuredClone(invoice),approvedAt:'2026-12-03',processingStatus:'Imported'};await assert.rejects(recordInvoiceExpense({db,uid:'owner',input}),/already been recorded or imported/);assert.ok(!docs['invoices/i'].expenseRecord);});

test('invoice-level OCR fields record full amount without any ingredient or inventory data',async()=>{
 const {db,docs}=fixture();
 const extracted={supplier:invoice.supplier,invoiceNumber:'QA-ZERO-ROWS',invoiceDate:'2026-12-04',currency:'MYR',total:123.45,items:[]};
 docs['invoices/i']={workspaceId:'s',processingStatus:'Processed',extractedData:extracted,fileUrl:'https://example.test/original.pdf',storagePath:'original.pdf',errorMessage:null};
 const before=structuredClone(docs['invoices/i']);
 const expected=invoiceExpenseSnapshot(before);
 const result=await recordInvoiceExpense({db,uid:'owner',input:{...input,expected}});
 assert.equal(result.expenseRecord.totalMinor,12345);
 assert.deepEqual(docs['invoices/i'],{...before,expenseRecord:result.expenseRecord});
 assert.deepEqual(docs['ingredients/p'],{currentPrice:99});
 assert.equal(Object.keys(docs).filter(k=>k.startsWith('invoiceAuditLogs/')).length,1);
});

test('removed or invalid ingredient drafts never alter purchase amount; later import and retries retain one expense',async()=>{
 const {db,docs}=fixture();
 docs['invoices/i'].extractedData.items=[{name:'',quantity:0,unit:'',total:999}];
 docs['invoices/i'].importReview={items:[{decision:'Remove',ingredientName:'',quantity:0,unit:'',category:''}]};
 const before=structuredClone(docs['invoices/i']);
 const result=await recordInvoiceExpense({db,uid:'owner',input});
 assert.equal(result.expenseRecord.totalMinor,1358);
 assert.deepEqual(docs['invoices/i'],{...before,expenseRecord:result.expenseRecord});
 Object.assign(docs['invoices/i'],{processingStatus:'Imported',approvedAt:'2026-12-04',approvedBy:'owner'});
 const retry=await recordInvoiceExpense({db,uid:'owner',input});
 assert.equal(retry.alreadyRecorded,true);
 assert.deepEqual(retry.expenseRecord,result.expenseRecord);
 assert.equal(Object.keys(docs).filter(k=>k.startsWith('invoiceAuditLogs/')).length,1);
 assert.equal(Object.keys(docs).filter(k=>k.startsWith('invoiceExpenseIndex/')).length,1);
});

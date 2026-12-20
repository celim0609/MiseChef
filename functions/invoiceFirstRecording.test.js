import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './invoiceV4.test.js';
import {saveInvoiceAccounting} from './invoiceV4.js';
const inputFor=(docs,financial={})=>({workspaceId:'s',invoiceId:'i',expectedRevision:docs['invoices/i'].financialRevision||0,financial:{supplier:'QA Supplier',invoiceNumber:'QA-V4',invoiceDate:'2026-12-06',currency:'MYR',total:12.34,...financial}});
test('first valid record needs neither typed reason nor checkbox and retains server actor/time audit',async()=>{
 const {db,docs}=fixture();const now=new Date('2026-12-20T10:00:00Z');
 await saveInvoiceAccounting({db,uid:'owner',input:inputFor(docs),now});
 assert.equal(docs['invoices/i'].expenseRecord.totalMinor,1234);
 assert.equal(docs['invoices/i'].verificationActor,'owner');assert.equal(docs['invoices/i'].verificationTimestamp,now.toISOString());
 const audit=Object.values(docs).find(row=>row.action==='ExpenseRecorded');assert.equal(audit.reason,'Initial purchase recording');assert.equal(audit.verificationActor,'owner');assert.equal(audit.verificationTimestamp,now.toISOString());
});
test('ordinary edits before first recording require only checkbox and never a typed reason',async()=>{
 const {db,docs}=fixture();const request=inputFor(docs,{total:15});
 await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:request}),/Verify/);
 await saveInvoiceAccounting({db,uid:'owner',input:{...request,verified:true}});
 assert.equal(docs['invoices/i'].expenseRecord.totalMinor,1500);assert.equal(docs['invoices/i'].verificationMethod,'manual');
});
test('financial discrepancy requires checkbox, then records without a reason',async()=>{
 const {db,docs}=fixture();docs['invoices/i'].extractedData.financialWarnings=['Confirm total'];
 await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:inputFor(docs)}),/Verify/);
 await saveInvoiceAccounting({db,uid:'owner',input:{...inputFor(docs),verified:true}});assert.ok(docs['invoices/i'].expenseRecord);
});
test('recorded amendments retain reason, verification, stale revision and closed period safeguards',async()=>{
 const {db,docs}=fixture();await saveInvoiceAccounting({db,uid:'owner',input:inputFor(docs)});
 const original=structuredClone(docs['invoices/i'].expenseRecord);
 const request={...inputFor(docs,{total:20}),verified:true};
 await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:request}),/correction reason/);
 await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...request,reason:'Reviewed',verified:false}}),/Verify/);
 docs['workspaces/s'].accountingClosedThrough='2026-12-06';await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...request,reason:'Reviewed'}}),/closed/);
 delete docs['workspaces/s'].accountingClosedThrough;
 await saveInvoiceAccounting({db,uid:'owner',input:{...request,reason:'Corrected total from original'}});
 assert.deepEqual(docs['invoices/i'].originalFinancialSnapshot,original);await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...request,reason:'Retry'}}),/changed/);
});
test('no-reason first recording preserves permissions, invalid field and duplicate protection',async()=>{
 const {db,docs}=fixture();await assert.rejects(saveInvoiceAccounting({db,uid:'outsider',input:inputFor(docs)}),/role/);
 await saveInvoiceAccounting({db,uid:'owner',input:{...inputFor(docs,{total:0}),verified:true}});assert.ok(!docs['invoices/i'].expenseRecord);
 docs['invoices/other']={...docs['invoices/i'],total:12.34};
 await saveInvoiceAccounting({db,uid:'owner',input:{...inputFor(docs),verified:true}});assert.ok(!docs['invoices/i'].expenseRecord);assert.match(docs['invoices/i'].reviewReasons.join(' '),/duplicate/i);
});
test('initial field edits retain original extraction evidence and server verification identity',async()=>{
 const {db,docs}=fixture();const extraction={supplier:'Original supplier',total:12.34,items:[{name:'Evidence row'}]};docs['invoices/i'].extractedData=extraction;
 await saveInvoiceAccounting({db,uid:'owner',input:{...inputFor(docs,{total:15}),verified:true,verificationActor:'spoofed actor',verificationTimestamp:'spoofed time'}});
 assert.deepEqual(docs['invoices/i'].originalExtractionSnapshot,extraction);assert.equal(docs['invoices/i'].verificationActor,'owner');assert.notEqual(docs['invoices/i'].verificationTimestamp,'spoofed time');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './invoiceV4.test.js';
import {saveInvoiceAccounting} from './invoiceV4.js';
const financial={supplier:'QA Supplier',invoiceNumber:'',invoiceDate:'06/12/2026',currency:'MYR',total:12.34};
const request={workspaceId:'s',invoiceId:'i',financial,verified:true,receiptNumberAbsent:true,expectedRevision:0};
const save=(db,extra={},uid='owner')=>saveInvoiceAccounting({db,uid,input:{...request,...extra},now:new Date('2026-12-30T12:00:00Z')});
const setup=()=>{const result=fixture();result.docs['invoices/i'].invoiceNumber='';return result;};
test('explicit absent-number confirmation records with verified calendar date and separate server internal reference',async()=>{
 const {db,docs}=setup();await save(db,{internalReference:'FORGED',receiptNumberVerification:{actor:'forged'}});
 const value=docs['invoices/i'];assert.equal(value.invoiceNumber,'');assert.equal(value.expenseRecord.invoiceNumber,'');assert.equal(value.expenseRecord.invoiceDate,'2026-12-06');assert.equal(value.internalReference,'INV-i');assert.equal(value.receiptNumberStatus,'not-printed');assert.equal(value.receiptNumberVerification.actor,'owner');assert.equal(value.receiptNumberVerification.transactionDate,'2026-12-06');assert.equal(value.receiptNumberVerification.timestamp,'2026-12-30T12:00:00.000Z');
 const audit=Object.values(docs).find(v=>v.action==='ExpenseRecorded');assert.equal(audit.verificationEvidence.receiptNumber.corrected.invoiceNumber,'');assert.equal(audit.verificationEvidence.receiptNumber.attestation.actor,'owner');assert.ok(!('internalReference' in value.expenseRecord));assert.ok(!('internalReference' in value.originalFinancialSnapshot));
});
test('no-number requires explicit boolean, verified checkbox, blank original number and valid transaction date',async()=>{
 for(const extra of [{verified:false},{receiptNumberAbsent:'true'},{financial:{...financial,invoiceNumber:'printed'}},{financial:{...financial,invoiceDate:''}},{financial:{...financial,invoiceDate:'31/02/2026'}}]){const {db,docs}=setup();await assert.rejects(save(db,extra));assert.ok(!docs['invoices/i'].expenseRecord);}
 for(const extra of [{receiptNumberAbsent:false},{receiptNumberAbsent:undefined,receiptNumberStatus:'not-printed'}]){const {db,docs}=setup();await save(db,extra);assert.ok(!docs['invoices/i'].expenseRecord);assert.match(docs['invoices/i'].reviewReasons.join(' '),/number/i);}
});
test('same-day no-number duplicates include numbered, blank, legacy and index aliases',async()=>{
 for(const other of [{invoiceNumber:'different-printed-number'},{invoiceNumber:''},{invoiceNumber:'',accountingLifecycleVersion:undefined}]){const {db,docs}=setup();docs['invoices/other']={...docs['invoices/i'],...other};await save(db);assert.ok(!docs['invoices/i'].expenseRecord);assert.match(docs['invoices/i'].reviewReasons.join(' '),/duplicate/i);}
 const {db,docs}=setup();await save(db);await save(db,{expectedRevision:1,financial:{...financial,invoiceDate:'2026-12-07'},reason:'Verified corrected date'});docs['invoices/other']={workspaceId:'s',accountingLifecycleVersion:4,...financial};await saveInvoiceAccounting({db,uid:'owner',input:{...request,invoiceId:'other'}});assert.ok(!docs['invoices/other'].expenseRecord);assert.match(docs['invoices/other'].reviewReasons.join(' '),/duplicate/i);
});
test('numbered receipt cannot bypass a previous no-number same-day identity',async()=>{
 const {db,docs}=setup();await save(db);docs['invoices/other']={workspaceId:'s',accountingLifecycleVersion:4,...financial,invoiceNumber:'NEW-PRINTED',invoiceDate:'2026-12-06'};await saveInvoiceAccounting({db,uid:'owner',input:{...request,invoiceId:'other',receiptNumberAbsent:false,financial:{...financial,invoiceNumber:'NEW-PRINTED'}}});assert.ok(!docs['invoices/other'].expenseRecord);assert.match(docs['invoices/other'].reviewReasons.join(' '),/duplicate/i);
});
test('accepted absent-number amendments retain reason, permissions, stale revision and original evidence safeguards',async()=>{
 const {db,docs}=setup();await save(db);const original=structuredClone(docs['invoices/i'].originalFinancialSnapshot);
 await assert.rejects(save(db,{expectedRevision:1,financial:{...financial,total:20}}),/reason/);
 docs['workspaceMembers/s_purchasing']={status:'Active',role:'Purchasing'};
 await assert.rejects(save(db,{expectedRevision:1,financial:{...financial,total:20},reason:'Correct amount'},'purchasing'),/Owner or Manager/);
 await assert.rejects(save(db,{reason:'Correct amount'}),/changed/);
 await assert.rejects(save(db,{expectedRevision:1,receiptNumberAbsent:false,reason:'Remove attestation'}),/number/i);
 await save(db,{expectedRevision:1,financial:{...financial,total:20},reason:'Correct amount'});assert.deepEqual(docs['invoices/i'].originalFinancialSnapshot,original);assert.equal(docs['invoices/i'].expenseRecord.totalMinor,2000);
});
test('absent-number mode preserves history, recovery, closed-period and workspace restrictions',async()=>{
 for(const kind of ['historical','approved','closed','role']){const {db,docs}=setup();if(kind==='historical'||kind==='approved')delete docs['invoices/i'].accountingLifecycleVersion;if(kind==='approved')docs['invoices/i'].approvedAt='2026-12-01';if(kind==='closed')docs['workspaces/s'].accountingClosedThrough='2026-12-06';if(kind==='historical'){await save(db);assert.ok(!docs['invoices/i'].expenseRecord);assert.match(docs['invoices/i'].reviewReasons.join(' '),/Historical/);}else await assert.rejects(save(db,{},kind==='role'?'chef':'owner'));assert.ok(!docs['invoices/i'].expenseRecord);}
});
test('re-extraction invalidates unaccepted absent-number consent and cannot invent or inherit it',async()=>{
 const {db,docs}=setup();delete docs['invoices/i'].accountingLifecycleVersion;await save(db);assert.equal(docs['invoices/i'].receiptNumberStatus,'not-printed');await saveInvoiceAccounting({db,uid:'owner',input:{workspaceId:'s',invoiceId:'i',expectedRevision:1},extraction:{...financial,invoiceDate:'2026-12-06',financialWarnings:[]}});assert.equal(docs['invoices/i'].receiptNumberStatus,'needs-verification');assert.equal(docs['invoices/i'].receiptNumberVerification,null);assert.ok(!docs['invoices/i'].expenseRecord);
});
test('missing optional subtotal records reconciled financials without changing missing to zero',async()=>{
 const {db,docs}=fixture();const invoice=docs['invoices/i'];invoice.extractedData={...financial,invoiceNumber:invoice.invoiceNumber,subtotal:null,subtotalSource:'missing',preRoundingTotal:12.34,roundingPresent:false,financialWarnings:[]};await saveInvoiceAccounting({db,uid:'owner',input:{...request,receiptNumberAbsent:false,financial:{...financial,invoiceNumber:invoice.invoiceNumber}}});assert.equal(docs['invoices/i'].expenseRecord.totalMinor,1234);assert.equal(docs['invoices/i'].extractedData.subtotal,null);
});

test('adding a no-number attestation to an accepted legacy blank identity is an audited Owner/Manager amendment',async()=>{
 const {db,docs}=setup();docs['invoices/i'].expenseRecord={version:1,supplier:financial.supplier,invoiceNumber:'',invoiceDate:'2026-12-06',currency:'MYR',totalMinor:1234,recordedBy:'owner',recordedAt:'earlier'};docs['invoices/i'].originalFinancialSnapshot=structuredClone(docs['invoices/i'].expenseRecord);docs['workspaceMembers/s_purchasing']={status:'Active',role:'Purchasing'};
 await assert.rejects(save(db,{reason:'Confirmed original has no printed number'},'purchasing'),/Owner or Manager/);await save(db,{reason:'Confirmed original has no printed number'});const audit=Object.values(docs).find(v=>v.action==='FinancialCorrection');assert.ok(audit);assert.equal(audit.verificationEvidence.receiptNumber.previous.status,null);assert.equal(audit.verificationEvidence.receiptNumber.corrected.status,'not-printed');assert.equal(docs['invoices/i'].financialRevision,1);assert.equal(docs['invoices/i'].originalFinancialSnapshot.recordedAt,'earlier');
});
test('a duplicate index and matching invoice produce one consolidated duplicate warning',async()=>{
 const {db,docs}=setup();await save(db);docs['invoices/other']={workspaceId:'s',accountingLifecycleVersion:4,...financial};const result=await saveInvoiceAccounting({db,uid:'owner',input:{...request,invoiceId:'other'}});assert.equal(result.invoice.reviewReasons.filter(s=>/duplicate/i.test(s)).length,1);
});

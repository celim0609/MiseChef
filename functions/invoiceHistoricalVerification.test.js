import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './invoiceV4.test.js';
import {saveInvoiceAccounting} from './invoiceV4.js';
import {invoiceCorrectionReasonRequirement} from './invoiceVerification.js';
const financial={supplier:'QA Supplier',invoiceNumber:'QA-V4',invoiceDate:'2026-12-06',currency:'MYR',total:12.34};
const request=(docs,extra={})=>({workspaceId:'s',invoiceId:'i',expectedRevision:docs['invoices/i'].financialRevision||0,financial:{...financial},...extra});
const audits=docs=>Object.entries(docs).filter(([path])=>path.startsWith('invoiceAuditLogs/')).map(([,value])=>value);
test('historical verification needs explicit confirmation, not a reason, and retains automatic server audit evidence without posting',async()=>{
 const {db,docs}=fixture();delete docs['invoices/i'].accountingLifecycleVersion;Object.assign(docs['invoices/i'],{fileName:'QA original.pdf',storageFileName:'qa-original.pdf'});
 const original=structuredClone(docs['invoices/i'].extractedData),now=new Date('2026-12-26T14:00:00Z'),input=request(docs);
 for(const verified of [undefined,false,'true'])await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...input,verified},now}),/Verify/);
 assert.equal(audits(docs).length,0);
 const saved=await saveInvoiceAccounting({db,uid:'owner',input:{...input,verified:true,verificationActor:'forged',verificationTimestamp:'forged',verificationEvidence:{reviewedFinancialRevision:999}},now});
 assert.equal(saved.invoice.accountingState,'Needs Review');assert.ok(!saved.invoice.expenseRecord);assert.match(saved.invoice.reviewReasons.join(' '),/Historical/);
 assert.equal(saved.invoice.verificationActor,'owner');assert.equal(saved.invoice.verificationTimestamp,now.toISOString());assert.equal(saved.invoice.verificationMethod,'manual');assert.deepEqual(saved.invoice.originalExtractionSnapshot,original);
 const [audit]=audits(docs);assert.equal(audit.action,'FinancialReviewSaved');assert.equal(audit.reason,'Historical invoice verification');assert.equal(audit.createdBy,'owner');assert.equal(audit.verificationActor,'owner');assert.equal(audit.createdAt,now.toISOString());assert.equal(audit.verificationTimestamp,now.toISOString());assert.equal(audit.verificationMethod,'manual');
 assert.deepEqual(audit.verificationEvidence,{attestation:'Verified against the original invoice; discrepancies resolved.',reviewedFinancialRevision:0,attachment:{fileName:'QA original.pdf',storageFileName:'qa-original.pdf'}});assert.equal(audit.previousValues.total,12.34);assert.equal(audit.correctedValues.total,12.34);assert.equal(docs['ingredients/p'].currentPrice,99);
});
test('editing unaccepted historical extraction still requires only verification; repeated saves preserve the original evidence and append audit',async()=>{
 const {db,docs}=fixture();delete docs['invoices/i'].accountingLifecycleVersion;const original=structuredClone(docs['invoices/i'].extractedData);
 await saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:true,financial:{...financial,total:15}})});
 await saveInvoiceAccounting({db,uid:'manager',input:request(docs,{verified:true,financial:{...financial,total:16}})});
 assert.equal(docs['invoices/i'].total,16);assert.ok(!docs['invoices/i'].expenseRecord);assert.deepEqual(docs['invoices/i'].originalExtractionSnapshot,original);assert.equal(audits(docs).length,2);assert.equal(audits(docs)[0].verificationActor,'owner');assert.equal(audits(docs)[1].verificationActor,'manager');assert.equal(audits(docs)[1].verificationEvidence.reviewedFinancialRevision,1);assert.equal(audits(docs)[1].previousValues.total,15);assert.equal(audits(docs)[1].correctedValues.total,16);
 await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...request(docs,{verified:true}),expectedRevision:0}}),/changed/);
});
test('age and ordinary review/duplicate warnings do not create a reason requirement; accepted accounting evidence does',()=>{
 for(const invoice of [{},{accountingLifecycleVersion:3},{reviewReasons:['Historical recovery required','Potential duplicate']},{verificationActor:'owner',verificationTimestamp:'earlier',financialRevision:4}])assert.equal(invoiceCorrectionReasonRequirement(invoice),null);
 assert.equal(invoiceCorrectionReasonRequirement({expenseRecord:{totalMinor:1234}}),'accepted-financial-record');
 assert.equal(invoiceCorrectionReasonRequirement({originalFinancialSnapshot:{totalMinor:1234}}),'accounting-evidence-exception');assert.equal(invoiceCorrectionReasonRequirement({accountingState:'Recorded'}),'accounting-evidence-exception');
});
test('accepted-record amendments require a typed reason and verification, even with forged client reason-policy flags',async()=>{
 const {db,docs}=fixture();await saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:true})});const original=structuredClone(docs['invoices/i'].originalFinancialSnapshot);
 const input=request(docs,{verified:true,financial:{...financial,total:20},needsReason:false,originalFinancialSnapshot:null,expenseRecord:null});
 for(const reason of [undefined,'','   '])await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...input,reason}}),/correction reason/);
 await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...input,reason:'Corrected from original',verified:false}}),/Verify/);
 docs['workspaceMembers/s_purchasing']={role:'Purchasing',status:'Active'};await assert.rejects(saveInvoiceAccounting({db,uid:'purchasing',input:{...input,reason:'Correction'}}),/Only an Owner or Manager/);
 docs['workspaces/s'].accountingClosedThrough='2026-12-06';await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...input,reason:'Correction'}}),/closed/);delete docs['workspaces/s'].accountingClosedThrough;
 await saveInvoiceAccounting({db,uid:'owner',input:{...input,reason:'Corrected total from original'}});assert.deepEqual(docs['invoices/i'].originalFinancialSnapshot,original);const correction=audits(docs).find(a=>a.action==='FinancialCorrection');assert.equal(correction.reason,'Corrected total from original');assert.equal(correction.previousValues.totalMinor,1234);assert.equal(correction.correctedValues.totalMinor,2000);assert.equal(correction.verificationActor,'owner');
});
test('genuine accepted-accounting evidence exceptions retain typed reasons and do not authorize historical posting',async()=>{
 for(const evidence of [{originalFinancialSnapshot:{version:1,totalMinor:1234,currency:'MYR'}},{accountingState:'Recorded'}]){
  const {db,docs}=fixture();delete docs['invoices/i'].accountingLifecycleVersion;Object.assign(docs['invoices/i'],evidence);const original=structuredClone(docs['invoices/i'].originalFinancialSnapshot);
  await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:true})}),/audit exception/);
  await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:false,reason:'Review missing accepted-accounting reference'})}),/Verify/);
  await saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:true,reason:'Review missing accepted-accounting reference'})});assert.ok(!docs['invoices/i'].expenseRecord);assert.deepEqual(docs['invoices/i'].originalFinancialSnapshot,original);assert.equal(audits(docs)[0].reason,'Review missing accepted-accounting reference');assert.match(docs['invoices/i'].reviewReasons.join(' '),/Historical/);
 }
});
test('confirmation-only saves cannot bypass imported-history reconciliation, workspace permissions or Production recovery approval',async()=>{
 const {db,docs}=fixture();delete docs['invoices/i'].accountingLifecycleVersion;
 await assert.rejects(saveInvoiceAccounting({db,uid:'outsider',input:request(docs,{verified:true})}),/role/);await assert.rejects(saveInvoiceAccounting({db,uid:'chef',input:request(docs,{verified:true})}),/role/);
 await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:{...request(docs,{verified:true}),workspaceId:'another'}}),/workspace|role/);
 Object.assign(docs['invoices/i'],{approvedAt:'2026-12-01',processingStatus:'Imported'});const original=structuredClone(docs['invoices/i']);
 for(const reason of [undefined,'Checked original'])await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:true,reason})}),/Historical accounting/);assert.deepEqual(docs['invoices/i'],original);assert.equal(audits(docs).length,0);
 delete docs['invoices/i'].approvedAt;await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:true}),extraction:{...financial,financialWarnings:[]},recoveryContext:{projectId:'misechef-fa4bf',attachmentHash:'hash',batchId:'not-authorized'}}),/not authorized/);
});
test('new invoices retain simple initial recording, confirmation-only uncertainty review and duplicate protection',async()=>{
 const {db,docs}=fixture();docs['invoices/i'].extractedData.financialWarnings=['Verify the final total'];await assert.rejects(saveInvoiceAccounting({db,uid:'owner',input:request(docs)}),/Verify/);
 await saveInvoiceAccounting({db,uid:'owner',input:request(docs,{verified:true})});assert.equal(docs['invoices/i'].expenseRecord.totalMinor,1234);assert.equal(audits(docs)[0].reason,'Initial purchase recording');assert.ok(audits(docs)[0].verificationEvidence);
 docs['invoices/new']={workspaceId:'s',accountingLifecycleVersion:4};await saveInvoiceAccounting({db,uid:'owner',input:{workspaceId:'s',invoiceId:'new',expectedRevision:0,financial,verified:true}});assert.ok(!docs['invoices/new'].expenseRecord);assert.match(docs['invoices/new'].reviewReasons.join(' '),/duplicate/i);
});

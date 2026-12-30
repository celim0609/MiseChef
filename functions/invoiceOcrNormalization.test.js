import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInvoiceOcr, normalizeInvoiceDate, invoiceFormatRules} from './invoiceOcrNormalization.js';
import {invoiceExpenseSnapshot} from './invoiceExpenseSnapshot.js';
import {saveInvoiceAccounting} from './invoiceV4.js';
import {fixture} from './invoiceV4.test.js';
export const cases = [
  {supplier:'TY PASAR RAYA JIMAT SDN BHD','Document No.':'PPN2-205746',date:'25/11/2026',currency:'RM',subtotal:8.61,'Rounding Adjustment':-0.01,'Rounded Total':8.60,paymentMethod:'Credit Card',financialWarnings:[]},
  {supplier:'QA Kedai Maju','Receipt No.':'R-0042',invoiceDate:'03/04/2026',currency:'MYR',subtotal:21.02,total:21.02,rounding:-0.02,'Rounded Total':21,paymentMethod:'Cash',financialWarnings:[]},
  {supplier:'QA Pembekal Selatan','No. Dokumen':'INV-009','Document Date':'29-02-2024',currency:'RM',subtotal:110,total:110,paymentMethod:'Bank Transfer',financialWarnings:[]}
];
test('Malaysian labels normalize through server validation without supplier-specific rules',()=>{
  for(const [i,raw] of cases.entries()) {
    const normalized=normalizeInvoiceOcr(raw), snapshot=invoiceExpenseSnapshot(normalized);
    assert.deepEqual(normalized.financialWarnings,[]);
    assert.equal(snapshot.invoiceDate,['2026-11-25','2026-04-03','2024-02-29'][i]);
    assert.equal(snapshot.totalMinor,[860,2100,11000][i]);
    assert.equal(snapshot.currency,'MYR');
  }
  const n=normalizeInvoiceOcr(cases[0]);assert.equal(n.invoiceNumber,'PPN2-205746');assert.equal(n.subtotal,8.61);assert.equal(n.roundingAdjustment,-0.01);assert.equal(n.paymentMethod,'Credit Card');
});
test('invalid dates and missing currency are never inferred',()=>{
  for(const date of ['29/02/2026','31/04/2026','2026-13-01','11/25/2026',''])assert.equal(normalizeInvoiceDate(date),'');
  const n=normalizeInvoiceOcr({...cases[0],currency:''});assert.throws(()=>invoiceExpenseSnapshot(n),/currency/);assert.ok(n.financialWarnings.length);
});
test('conflicting identities/totals and AI uncertainty require review',async()=>{
  for(const raw of [{...cases[0],invoiceNumber:'OTHER'},{...cases[0],total:50},{...cases[0],financialWarnings:['Unreadable date']}]){
    const {db,docs}=fixture();await saveInvoiceAccounting({db,uid:'owner',input:{workspaceId:'s',invoiceId:'i'},extraction:normalizeInvoiceOcr(raw)});
    assert.equal(docs['invoices/i'].accountingState,'Needs Review');assert.equal(docs['invoices/i'].expenseRecord,undefined);
  }
});
test('normalization feeds posting, duplicate detection, verified preservation and historical review',async()=>{
  const {db,docs}=fixture(), extraction=normalizeInvoiceOcr(cases[0]);
  const run=id=>saveInvoiceAccounting({db,uid:'owner',input:{workspaceId:'s',invoiceId:id},extraction});
  await run('i');assert.equal(docs['invoices/i'].accountingState,'Ready to Record');assert.ok(!docs['invoices/i'].expenseRecord);await saveInvoiceAccounting({db,uid:'owner',input:{workspaceId:'s',invoiceId:'i',financial:extraction,verified:true,expectedRevision:1}});assert.equal(docs['invoices/i'].expenseRecord.totalMinor,860);
  const saved=structuredClone(docs['invoices/i']);await run('i');assert.deepEqual(docs['invoices/i'],saved);
  docs['invoices/duplicate']={workspaceId:'s',accountingLifecycleVersion:4};await run('duplicate');assert.match(docs['invoices/duplicate'].reviewReasons.join(' '),/duplicate/i);assert.ok(!docs['invoices/duplicate'].expenseRecord);
  docs['invoices/legacy']={workspaceId:'s',approvedAt:'2026-11-26'};assert.equal((await run('legacy')).requiresHistoricalReview,true);assert.deepEqual(docs['invoices/legacy'],{workspaceId:'s',approvedAt:'2026-11-26'});
});
test('prompt includes Malaysian date, document and final payable conventions',()=>{for(const label of ['DD/MM/YYYY','Document No.','Rounded Total','RM denotes MYR'])assert.ok(invoiceFormatRules.includes(label));});
test('literal item decimal strings retain Malaysian weighed quantities without price division',()=>{
 const n=normalizeInvoiceOcr({...cases[0],items:[{name:'QA weighed produce',quantity:'0.280',unit:'KG',unitPrice:'9.00',total:'2.52'}]});
 assert.deepEqual(n.items,[{name:'QA weighed produce',quantity:0.28,unit:'KG',unitPrice:9,total:2.52}]);
});

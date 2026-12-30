import test from 'node:test';
import assert from 'node:assert/strict';
import {runInvoiceExtraction,MAX_ITEM_PAGES} from './invoiceExtractionPipeline.js';
import {applyFinancialEvidence,reconciliationProblems} from './invoiceFinancialEvidence.js';
import {normalizeInvoiceOcr} from './invoiceOcrNormalization.js';
import {financialProblems,saveInvoiceAccounting} from './invoiceV4.js';
import {saveOptionalInvoiceItems} from './invoiceItemExtraction.js';
import {fixture} from './invoiceV4.test.js';
const raw={supplier:'QA Malaysian Grocer',invoiceNumber:'DOC-123',invoiceDate:'25/11/2026',currency:'MYR',currencyEvidence:{source:'printed',text:'Total (RM)'},subtotal:8.61,subtotalSource:'calculated',subtotalTerms:[0.39,2.52,2.8,2.9],subtotalEvidence:'sum of printed amounts',preRoundingTotal:8.61,preRoundingSource:'calculated',preRoundingTerms:[0.39,2.52,2.8,2.9],preRoundingEvidence:'sum of printed amounts',gst:0,roundingAdjustment:-0.01,roundingPresent:true,roundingEvidence:'Rounding -0.01',total:8.6,paymentMethod:'Credit Card',financialWarnings:[]};
const verification={currency:'MYR',printed:true,evidence:'Total (RM)'};
const response=(v,finishReason='STOP')=>({text:JSON.stringify(v),modelVersion:'gemini-3.5-flash-lite',candidates:[{finishReason}]});
const args={fileBuffer:Buffer.from('original'),mimeType:'image/jpeg'};
const stage=r=>r.config.responseSchema.properties.currencyEvidence?'financial':r.config.responseSchema.properties.printed?'currency':'items';
const good=r=>response(stage(r)==='financial'?raw:verification);
const row=n=>({rowNumber:n,name:'Repeated produce',quantity:'0.280',unit:'KG',unitPrice:'9.00',total:'2.52'});
test('financial extraction completes without requesting ingredients, with reconciled derived subtotal notes',async()=>{
 const calls=[];const r=await runInvoiceExtraction({...args,generate:async q=>{calls.push(stage(q));return good(q);}});
 assert.deepEqual(calls,['financial','currency']);assert.deepEqual(r.invoice.items,[]);assert.deepEqual(financialProblems({extractedData:r.invoice}),[]);assert.equal(r.invoice.subtotal,8.61);assert.equal(r.invoice.subtotalSource,'calculated');assert.ok(r.invoice.financialNotes.length);assert.equal(r.invoice.itemExtraction.status,'not-requested');
});
test('currency requires literal agreement from financial and verification passes; inferred values stay blank',async()=>{
 for(const [source,verify] of [[{...raw,currencyEvidence:{source:'inferred',text:''}},verification],[raw,{currency:'MYR',printed:false,evidence:''}],[{...raw,currencyEvidence:{source:'printed',text:'Malaysia'}},verification],[raw,{currency:'USD',printed:true,evidence:'US$'}]]){
  const r=await runInvoiceExtraction({...args,generate:async q=>response(stage(q)==='financial'?source:verify)});assert.equal(r.invoice.currency,'');assert.equal(r.invoice.currencyEvidence.status,'needs-confirmation');assert.ok(financialProblems({extractedData:r.invoice}).length);
 }
});
test('bounded financial and evidence retries reject incomplete JSON; currency failure keeps financial fields',async()=>{
 let count=0;await assert.rejects(runInvoiceExtraction({...args,generate:async()=>{count++;return response({},'MAX_TOKENS');}}),/incomplete/);assert.equal(count,2);
 count=0;const r=await runInvoiceExtraction({...args,generate:async q=>{count++;if(stage(q)==='financial')return response(raw);throw new Error('unavailable');}});assert.equal(count,3);assert.equal(r.invoice.invoiceNumber,raw.invoiceNumber);assert.equal(r.invoice.total,8.6);assert.equal(r.invoice.currency,'');
});
test('optional pagination retries smaller pages without duplicate or missing rows',async()=>{
 let n=0;const r=await runInvoiceExtraction({...args,mode:'items',generate:async q=>{n++;if(n===1)return response({},'MAX_TOKENS');if(n===2){assert.ok(q.contents[1].text.includes('rows 1 through 3'));return response({items:[row(1),row(2),row(3)],hasMore:true});}assert.ok(q.contents[1].text.includes('rows 4 through 9'));return response({items:[row(4)],hasMore:false});}});
 assert.equal(n,3);assert.equal(r.items.length,4);assert.equal(r.itemExtraction.status,'complete');assert.ok(r.items.every(i=>i.name==='Repeated produce'));
});
test('item failures, no-progress, overlapping pages and time/page caps remain optional and bounded',async()=>{
 let n=0;const r=await runInvoiceExtraction({...args,mode:'items',generate:async()=>{n++;if(n===1)return response({items:[row(1)],hasMore:true});return response({},'MAX_TOKENS');}});assert.equal(n,3);assert.equal(r.itemExtraction.status,'partial');assert.equal(r.items.length,1);
 for(const value of [{items:[],hasMore:true},{items:[row(7)],hasMore:false}]){let calls=0;const result=await runInvoiceExtraction({...args,mode:'items',generate:async()=>{calls++;return response(value);}});assert.equal(calls,2);assert.equal(result.itemExtraction.status,'failed');}
 let i=0;const capped=await runInvoiceExtraction({...args,mode:'items',generate:async()=>response({items:[row(++i)],hasMore:true})});assert.equal(i,MAX_ITEM_PAGES);assert.equal(capped.itemExtraction.status,'partial');
 let clock=0,calls=0;const timed=await runInvoiceExtraction({...args,mode:'items',now:()=>clock,budgetMs:1000,generate:async()=>{calls++;clock=2000;return response({items:[row(1)],hasMore:true});}});assert.equal(calls,1);assert.equal(timed.itemExtraction.status,'partial');
});
test('signed rounding, component sums and circular reconciliation cannot be bypassed by a plausible final total',()=>{
 for(const change of [{subtotal:9},{preRoundingTotal:9},{roundingAdjustment:0.01},{preRoundingTerms:[8.6,0.01]},{roundingAdjustment:-0.03}]){const source={...raw,...change};const n=applyFinancialEvidence(normalizeInvoiceOcr(source),source,verification);assert.ok(n.financialWarnings.length);}
 assert.ok(reconciliationProblems({...raw,extractionVersion:2,total:9}).length);
});
test('actual financial shape feeds duplicate protection, immutable snapshots and historical holds',async()=>{
 const extraction=(await runInvoiceExtraction({...args,generate:async q=>good(q)})).invoice;
 const {db,docs}=fixture(),input={workspaceId:'s',invoiceId:'i'};await saveInvoiceAccounting({db,uid:'owner',input,extraction});assert.equal(docs['invoices/i'].accountingState,'Ready to Record');assert.ok(!docs['invoices/i'].expenseRecord);await saveInvoiceAccounting({db,uid:'owner',input:{...input,financial:extraction,verified:true,expectedRevision:1}});assert.equal(docs['invoices/i'].expenseRecord.totalMinor,860);
 const before=structuredClone(docs['invoices/i']);await saveInvoiceAccounting({db,uid:'owner',input,extraction:{...extraction,total:999}});assert.deepEqual(docs['invoices/i'],before);
 docs['invoices/duplicate']={workspaceId:'s',accountingLifecycleVersion:4};await saveInvoiceAccounting({db,uid:'owner',input:{workspaceId:'s',invoiceId:'duplicate'},extraction});assert.ok(!docs['invoices/duplicate'].expenseRecord);
 docs['invoices/old']={workspaceId:'s',approvedAt:'yes'};const historical=structuredClone(docs['invoices/old']);await saveInvoiceAccounting({db,uid:'owner',input:{workspaceId:'s',invoiceId:'old'},extraction});assert.deepEqual(docs['invoices/old'],historical);
});
test('currency confirmation uses existing verified correction and audit; historical eligibility is unchanged',async()=>{
 const extraction=(await runInvoiceExtraction({...args,generate:async q=>response(stage(q)==='financial'?{...raw,currencyEvidence:{source:'inferred',text:''}}:{printed:false,currency:'',evidence:''})})).invoice;
 const {db,docs}=fixture(),input={workspaceId:'s',invoiceId:'i'};await saveInvoiceAccounting({db,uid:'owner',input,extraction});assert.ok(!docs['invoices/i'].expenseRecord);
 await saveInvoiceAccounting({db,uid:'owner',input:{...input,financial:{supplier:raw.supplier,invoiceNumber:raw.invoiceNumber,invoiceDate:'2026-11-25',currency:'MYR',total:8.6},expectedRevision:1,verified:true,reason:'Currency confirmed against original purchase documentation'}});assert.equal(docs['invoices/i'].expenseRecord.totalMinor,860);assert.equal(docs['invoices/i'].extractedData.currencyEvidence.status,'user-confirmed');assert.ok(Object.keys(docs).some(k=>k.startsWith('invoiceAuditLogs/')));
});
test('optional item persistence leaves verified finances, audit/index, manual review and concurrency guards intact',async()=>{
 const {db,docs}=fixture();docs['invoices/i'].fileUrl='original';docs['invoices/i'].extractedData={items:[],supplier:'Original',total:12.34};docs['invoices/i'].expenseRecord={totalMinor:1234,currency:'MYR'};const before=structuredClone(docs['invoices/i']);
 const params={db,invoiceId:'i',workspaceId:'s',expectedRevision:0,attachmentUrl:'original',result:{items:[{name:'QA'}],itemExtraction:{status:'complete'}}};await saveOptionalInvoiceItems(params);assert.deepEqual(docs['invoices/i'].expenseRecord,before.expenseRecord);assert.equal(docs['invoices/i'].extractedData.total,12.34);assert.equal(docs['invoices/i'].financialRevision,undefined);assert.equal(Object.keys(docs).filter(k=>/invoiceAuditLogs|invoiceExpenseIndex/.test(k)).length,0);
 docs['invoices/i'].importReview={items:[]};await assert.rejects(saveOptionalInvoiceItems(params),/review/);delete docs['invoices/i'].importReview;docs['invoices/i'].financialRevision=2;await assert.rejects(saveOptionalInvoiceItems(params),/changed/);
});
test('printed amount and rounding evidence must agree in sign and value',()=>{
 const n=applyFinancialEvidence(normalizeInvoiceOcr({...raw,roundingEvidence:'Rounding +0.01'}),{...raw,roundingEvidence:'Rounding +0.01'},verification);assert.ok(n.financialWarnings.some(v=>v.includes('printed evidence')));
 const p={...raw,subtotalSource:'printed',subtotalEvidence:'Sub Total 9.00'};assert.ok(applyFinancialEvidence(normalizeInvoiceOcr(p),p,verification).financialWarnings.some(v=>v.includes('does not match its evidence')));
});
test('optional items resume after a bounded partial result without replacing earlier rows',async()=>{
 const prior=[{name:'Prior product',quantity:1,unit:'',unitPrice:3,total:3}];
 const result=await runInvoiceExtraction({...args,mode:'items',existingItems:prior,generate:async q=>{assert.ok(q.contents[1].text.includes('rows 2 through 7'));return response({items:[row(2)],hasMore:false});}});
 assert.deepEqual(result.items[0],prior[0]);assert.equal(result.items.length,2);assert.equal(result.itemExtraction.nextRow,null);
});
test('failed optional extraction persists its retry status without marking financial processing failed',async()=>{
 const {db,docs}=fixture();docs['invoices/i'].fileUrl='original';docs['invoices/i'].extractedData={supplier:'Saved',currency:'MYR',total:12.34,items:[]};docs['invoices/i'].expenseRecord={totalMinor:1234,currency:'MYR'};const before=structuredClone(docs['invoices/i']);
 await saveOptionalInvoiceItems({db,invoiceId:'i',workspaceId:'s',expectedRevision:0,attachmentUrl:'original',result:{items:[],itemExtraction:{status:'failed',nextRow:1,message:'Retry optional rows'}}});
 assert.equal(docs['invoices/i'].processingStatus,before.processingStatus);assert.equal(docs['invoices/i'].errorMessage,before.errorMessage);assert.deepEqual(docs['invoices/i'].expenseRecord,before.expenseRecord);assert.equal(docs['invoices/i'].extractedData.total,12.34);assert.equal(docs['invoices/i'].extractedData.itemExtraction.status,'failed');
});
test('actual provider JSON is retained separately from normalization without request secrets or image data',async()=>{const r=await runInvoiceExtraction({...args,generate:async q=>good(q)});assert.equal(r.invoice.processingEvidence.financial.text,JSON.stringify(raw));assert.equal(r.invoice.processingEvidence.currency.text,JSON.stringify(verification));assert.ok(!JSON.stringify(r.invoice.processingEvidence).includes('inlineData'));assert.equal(r.invoice.processingEvidence.attempts.length,2);});
test('unlabelled settlement evidence retries within bounds and never discards extracted invoice finances',async()=>{
 let attempts=0;const result=await runInvoiceExtraction({...args,generate:async q=>{if(stage(q)==='financial')return response(raw);attempts++;return response(attempts===1?{...verification,grossTotalEvidence:'8.61'}:{...verification,grossTotalEvidence:'TOTAL 8.61'});}});assert.equal(attempts,2);assert.equal(result.invoice.invoiceNumber,'DOC-123');assert.equal(result.invoice.currency,'MYR');assert.equal(result.events.filter(e=>e.status==='failed').length,1);
 let failures=0;const held=await runInvoiceExtraction({...args,generate:async q=>{if(stage(q)==='financial')return response(raw);failures++;return response({...verification,grossTotalEvidence:'8.61'});}});assert.equal(failures,2);assert.equal(held.invoice.total,8.6);assert.equal(held.invoice.currency,'');assert.equal(held.invoice.invoiceNumber,'DOC-123');
});

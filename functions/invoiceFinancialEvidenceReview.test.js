import test from 'node:test';import assert from 'node:assert/strict';
import{applyFinancialEvidence,reconciliationProblems,currencyFromEvidence}from'./invoiceFinancialEvidence.js';import{normalizeInvoiceOcr}from'./invoiceOcrNormalization.js';import{financialProblems}from'./invoiceV4.js';import{consolidateInvoiceWarnings}from'./invoiceReviewIssues.js';
const amounts=[66.95,5.75,5.49,2.53,3.24,5.90,0.80,9.29,14.99];
const raw={supplier:'Generic Malaysian Grocer',invoiceNumber:'QA-42',invoiceDate:'05/12/2026',currency:'MYR',currencyEvidence:{source:'printed',text:'TOTAL: RM 114.95'},subtotal:114.94,subtotalSource:'calculated',subtotalTerms:amounts,subtotalEvidence:'',preRoundingTotal:114.94,preRoundingSource:'printed',preRoundingEvidence:'TOTAL 114.94',preRoundingTerms:[],gst:0,total:114.95,finalTotalEvidence:'TOTAL: RM 114.95',roundingAdjustment:-0.01,roundingPresent:true,roundingEvidence:'Rounding -0.01',roundingConvention:'payment-balance',roundingContextEvidence:'On-line card 114.95; Rounding -0.01',paymentMethod:'VISA',financialWarnings:[]};
const verify={printed:true,currency:'MYR',evidence:'TOTAL: RM 114.95'},apply=(r=raw,v=verify)=>applyFinancialEvidence(normalizeInvoiceOcr(r),r,v);
test('literal independent currency evidence resolves an omitted financial field without guessing a country',()=>{
 const r=apply({...raw,currency:'',currencyEvidence:{source:'missing',text:''},financialWarnings:['Missing or invalid currency. Verify against the attachment.']});assert.equal(r.currency,'MYR');assert.equal(r.currencyEvidence.verifiedBy,'independent-printed-evidence');assert.equal(r.currencyEvidence.verificationText,verify.evidence);assert.ok(!r.financialWarnings.some(v=>/currency/i.test(v)));assert.deepEqual(financialProblems({extractedData:r}),[]);
 for(const evidence of ['RM114.95','RM 114.95','MYR 114.95'])assert.equal(currencyFromEvidence(evidence),'MYR');for(const evidence of ['Malaysian store','RMALAYSIA','ARM 10.00','MYR and USD','$114.95'])assert.equal(currencyFromEvidence(evidence),'');
});
test('inferred, ambiguous, conflicting or unverifiable currency remains unresolved',()=>{
 for(const [r,v] of [[{...raw,currency:'',currencyEvidence:{source:'missing',text:''}},{currency:'MYR',printed:false,evidence:'RM'}],[{...raw,currency:'USD'},verify],[{...raw,currency:'',currencyEvidence:{source:'inferred',text:'Malaysia'}},verify],[raw,{currency:'USD',printed:true,evidence:'MYR'}],[raw,{currency:'MYR',printed:true,evidence:'RM and USD'}]])assert.equal(apply(r,v).currency,'');
});
test('payment-balance rounding retains the printed sign and derives only the evidenced payable adjustment',()=>{
 const r=apply();assert.equal(r.subtotal,114.94);assert.equal(r.subtotalSource,'calculated');assert.equal(r.preRoundingTotal,114.94);assert.equal(r.printedRoundingAdjustment,-0.01);assert.equal(r.roundingAdjustment,0.01);assert.equal(r.roundingEvidence,'Rounding -0.01');assert.equal(r.total,114.95);assert.deepEqual(reconciliationProblems(r),[]);assert.deepEqual(financialProblems({extractedData:r}),[]);assert.ok(r.financialNotes.some(v=>v.includes('sign')));
 const other=apply({...raw,subtotal:8.61,subtotalTerms:[3,5.61],preRoundingTotal:8.61,preRoundingEvidence:'TOTAL 8.61',total:8.60,finalTotalEvidence:'TOTAL RM 8.60',roundingAdjustment:0.01,roundingEvidence:'Rounding +0.01',roundingContextEvidence:'Payment 8.60; Rounding +0.01'});assert.equal(other.roundingAdjustment,-0.01);assert.deepEqual(reconciliationProblems(other),[]);
});
test('settlement convention cannot hide mismatches, circular evidence, missing context or missing independent totals',()=>{
 for(const change of [{finalTotalEvidence:''},{finalTotalEvidence:'Cash tendered 114.95'},{roundingContextEvidence:'Unspecified 114.95 -0.01'},{roundingContextEvidence:'Card 114.95 Rounding +0.01'},{preRoundingTotal:114.95},{preRoundingSource:'missing'},{roundingAdjustment:0.01},{subtotal:114.95},{roundingConvention:'unknown'},{preRoundingSource:'calculated',preRoundingTotal:114.94,preRoundingTerms:[114.95,-0.01]}])assert.ok(reconciliationProblems(apply({...raw,...change})).length,JSON.stringify(change));
 const tampered=apply();tampered.roundingAdjustment=-0.01;assert.ok(reconciliationProblems(tampered).length);
});
test('ordinary payable rounding still uses its original printed sign and guards',()=>{
 const r=apply({...raw,subtotal:8.61,subtotalTerms:[3,5.61],preRoundingTotal:8.61,preRoundingEvidence:'Total 8.61',total:8.60,roundingConvention:'payable-adjustment',roundingAdjustment:-0.01,roundingEvidence:'Rounding −RM0.01'});assert.equal(r.roundingAdjustment,-0.01);assert.deepEqual(reconciliationProblems(r),[]);
});
test('warning consolidation preserves one actionable message for each unresolved field and separate accounting holds',()=>{
 const messages=['Review the invoice number before recording the expense.','Invoice number is missing','Review a valid invoice date before recording the expense.','Missing or invalid invoiceDate. Verify against the attachment.','Review the invoice currency before recording the expense.','Currency is unresolved: confirm the currency against the receipt before recording.','Calculated subtotal does not match its component amounts. Review reconciliation.','Amount before rounding is unresolved; verify reconciliation.','Historical invoice: financial verification and approved recovery are required.'];
 assert.equal(consolidateInvoiceWarnings(messages).length,6);assert.equal(consolidateInvoiceWarnings(messages,{resolvedFields:['currency']}).length,5);assert.deepEqual(consolidateInvoiceWarnings(['Provider model uncertainty','Provider model uncertainty']),['Provider model uncertainty']);
});
test('independent printed anchors repair misplaced payment totals without inventing an amount or a printed subtotal',()=>{
 const mapped=apply({...raw,subtotal:0,subtotalEvidence:'TOTAL 114.94',preRoundingTotal:114.95,preRoundingEvidence:'On-line card 114.95',preRoundingTerms:[114.95,-0.01]});assert.equal(mapped.subtotal,114.94);assert.equal(mapped.subtotalSource,'calculated');assert.equal(mapped.preRoundingTotal,114.94);assert.equal(mapped.preRoundingSource,'printed');assert.deepEqual(mapped.preRoundingTerms,[]);assert.deepEqual(reconciliationProblems(mapped),[]);
 const printed=apply({...raw,subtotalSource:'printed',subtotalEvidence:'TOTAL 114.94'});assert.equal(printed.subtotalSource,'calculated');
 for(const evidence of ['Total Sold Items: 10','Card 114.94','Company 114.94','TOTAL 114.94; TOTAL 114.95','TOTAL 114.93']){
  const result=apply({...raw,subtotal:0,subtotalEvidence:evidence,preRoundingTotal:114.95,preRoundingEvidence:'Card 114.95'});assert.ok(reconciliationProblems(result).length,evidence);
 }
 const noComponents=apply({...raw,subtotalSource:'printed',subtotalEvidence:'TOTAL 114.94',subtotalTerms:[]});assert.equal(noComponents.subtotalSource,'missing');assert.equal(noComponents.subtotal,null);assert.equal(noComponents.preRoundingTotal,114.94);
});
test('a second literal settlement read corrects a misplaced payment amount and wrong convention only when independent anchors agree',()=>{
 const anchors={...verify,grossTotalEvidence:'TOTAL 114.94',paymentEvidence:'On-line card 114.95',roundingEvidence:'Rounding -0.01',finalTotalEvidence:'TOTAL: RM 114.95'};
 const misplaced={...raw,subtotal:0,subtotalEvidence:'Calculated from item amounts',roundingConvention:'payable-adjustment',preRoundingTotal:114.95,preRoundingEvidence:'On-line card 114.95'};
 const result=apply(misplaced,anchors);assert.equal(result.subtotal,114.94);assert.equal(result.preRoundingTotal,114.94);assert.equal(result.roundingConvention,'payment-balance');assert.equal(result.roundingAdjustment,0.01);assert.equal(result.printedRoundingAdjustment,-0.01);assert.deepEqual(reconciliationProblems(result),[]);
 for(const change of [{grossTotalEvidence:'TOTAL 114.93'},{paymentEvidence:'Card 114.90'},{roundingEvidence:'Rounding +0.01'},{finalTotalEvidence:''},{grossTotalEvidence:'Card 114.94'},{grossTotalEvidence:'Total Sold Items 114.94'}])assert.ok(reconciliationProblems(apply(misplaced,{...anchors,...change})).length,JSON.stringify(change));
 const genuineConflict=apply({...misplaced,preRoundingTotal:100,preRoundingEvidence:'TOTAL 100.00'},anchors);assert.ok(reconciliationProblems(genuineConflict).length);assert.equal(genuineConflict.preRoundingTotal,100);
});
test('zero printed rounding needs no direction convention, but still must reconcile and must not infer currency',()=>{
 const result=apply({...raw,subtotal:19.9,subtotalTerms:[19.9],preRoundingTotal:19.9,preRoundingEvidence:'Total 19.90',total:19.9,roundingAdjustment:0,roundingEvidence:'Rounding 0.00',roundingConvention:'unknown',currency:'',currencyEvidence:{source:'missing',text:''}},{printed:false,currency:'',evidence:''});assert.deepEqual(reconciliationProblems(result),[]);assert.equal(result.currency,'');assert.ok(result.financialWarnings.some(m=>/currency/i.test(m)));
 assert.ok(reconciliationProblems(apply({...raw,roundingAdjustment:0,roundingEvidence:'Rounding 0.00',roundingConvention:'unknown'})).length);
});
test('a wrong numeric pre-rounding field can use two agreeing literal TOTAL snippets, but not a contradictory printed total',()=>{
 const anchors={...verify,grossTotalEvidence:'TOTAL 114.94',paymentEvidence:'On-line card 114.95',roundingEvidence:'Rounding -0.01',finalTotalEvidence:'TOTAL: RM 114.95'};
 const r=apply({...raw,preRoundingTotal:114.95,preRoundingEvidence:'TOTAL 114.94',roundingConvention:'unknown'},anchors);assert.equal(r.preRoundingTotal,114.94);assert.equal(r.roundingAdjustment,0.01);assert.deepEqual(reconciliationProblems(r),[]);
 const conflict=apply({...raw,subtotalSource:'printed',subtotal:100,subtotalEvidence:'TOTAL 114.94'});assert.ok(reconciliationProblems(conflict).length);assert.equal(conflict.subtotal,100);
});
test('a date that conflicts with an independent printed year stays unresolved, without inventing an alternative',()=>{
 const wrong=apply({...raw,invoiceDate:'2024-08-24'},{...verify,invoiceDateEvidence:'Date: 24/08/2026 02:04:33 PM'});assert.equal(wrong.invoiceDate,'');assert.ok(wrong.financialWarnings.some(v=>/date/i.test(v)));
 const right=apply({...raw,invoiceDate:'2026-08-24'},{...verify,invoiceDateEvidence:'Date: 24/08/2026 02:04:33 PM'});assert.equal(right.invoiceDate,'2026-08-24');const absent=apply({...raw,invoiceDate:''},{...verify,invoiceDateEvidence:''});assert.equal(absent.invoiceDate,'');
});
test('explicit final-total currency evidence resolves a false missing-header warning while genuine currency conflicts stay flagged',()=>{
 const missing=apply({...raw,financialWarnings:['Currency symbol RM is seen in the final total, but no explicit currency symbol is printed as the header.']});assert.ok(!missing.financialWarnings.some(v=>/currency/i.test(v)));
 const conflict=apply({...raw,financialWarnings:['Conflicting currency codes are visible.']});assert.ok(conflict.financialWarnings.some(v=>/currency/i.test(v)));
});
test('a missing optional subtotal is null and does not add a financial block when independently printed amounts reconcile',()=>{const r=apply({...raw,subtotal:0,subtotalSource:'missing',subtotalTerms:[]});assert.equal(r.subtotal,null);assert.deepEqual(financialProblems({extractedData:r}),[]);assert.deepEqual(reconciliationProblems(r),[]);});

import assert from 'node:assert/strict';
import test from 'node:test';
import type {CostingInvoice} from '../types';
import {financialDraftErrors,initialFinancialDraft} from './invoiceFinancialDraft';
const invoice={supplier:'Supplier',invoiceNumber:'A1',invoiceDate:'2026-12-18',currency:'MYR',total:12.34,extractedData:null} as CostingInvoice;
test('direct accounting draft uses the immutable recorded snapshot over mutable extraction',()=>{
 const recorded={...invoice,expenseRecord:{version:1,totalMinor:9950,supplier:'Recorded supplier',invoiceNumber:'R1',invoiceDate:'2026-12-17',currency:'SGD',recordedAt:'',recordedBy:''}} as CostingInvoice;
 assert.deepEqual(initialFinancialDraft(recorded),{supplier:'Recorded supplier',invoiceNumber:'R1',invoiceDate:'2026-12-17',currency:'SGD',total:'99.5'});
});
test('all missing required fields are highlighted together without ingredient requirements',()=>{
 const draft=initialFinancialDraft({extractedData:null} as CostingInvoice);
 assert.deepEqual(Object.keys(financialDraftErrors(invoice,draft)),['supplier','invoiceNumber','invoiceDate','currency','total']);
 assert.deepEqual(financialDraftErrors(invoice,initialFinancialDraft(invoice)),{});
});
test('recording draft uses existing validation for impossible dates, unsupported currency and fractional cents',()=>{
 const errors=financialDraftErrors(invoice,{...initialFinancialDraft(invoice),invoiceDate:'2026-02-30',currency:'XYZ',total:'1.001'});
 assert.deepEqual(Object.keys(errors),['invoiceDate','currency','total']);
 for(const total of ['', '0', '-1', 'Infinity'])assert.ok(financialDraftErrors(invoice,{...initialFinancialDraft(invoice),total}).total);
});
test('recorded historical blank invoice number exception remains supported',()=>{
 const historical={...invoice,expenseRecord:{invoiceNumber:''}} as CostingInvoice;
 assert.ok(!financialDraftErrors(historical,{...initialFinancialDraft(invoice),invoiceNumber:''}).invoiceNumber);
 assert.ok(financialDraftErrors(invoice,{...initialFinancialDraft(invoice),invoiceNumber:''}).invoiceNumber);
});

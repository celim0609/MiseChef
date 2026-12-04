import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { InvoiceConfirmation, InvoiceNotice } from './InvoiceFeedback';
import type { CostingInvoice } from '../types';
const invoice={supplier:'Current',invoiceDate:'2027-01-01',total:999,currency:'USD',expenseRecord:{supplier:'Saved supplier',invoiceDate:'2026-12-04',invoiceNumber:'QA1',currency:'MYR',totalMinor:1358}} as CostingInvoice;
test('financial confirmation displays immutable supplier date currency amount and impact with accessible dialog semantics',()=>{
 const html=renderToStaticMarkup(<InvoiceConfirmation confirmation={{title:'Record Expense Only',message:'No ingredients change.',invoice}} busy={false} onCancel={()=>{}} onConfirm={()=>{}} />);
 for(const text of ['Saved supplier','2026-12-04','MYR 13.58','No ingredients change.','role="dialog"','aria-modal="true"'])assert.ok(html.includes(text),text);
 assert.ok(!html.includes('999.00'));
});
test('submission busy state disables all confirmation controls and communicates progress',()=>{
 const html=renderToStaticMarkup(<InvoiceConfirmation confirmation={{title:'Archive',message:'Financial snapshot preserved.'}} busy onCancel={()=>{}} onConfirm={()=>{}} />);
 assert.ok(html.includes('aria-busy="true"'));assert.ok(html.includes('Working…'));assert.equal((html.match(/disabled=""/g)||[]).length,3);
});
test('missing historical fields are not presented as zero currency expenses; feedback uses status/alert',()=>{
 const html=renderToStaticMarkup(<InvoiceConfirmation confirmation={{title:'Review',message:'Review first',invoice:{} as CostingInvoice}} busy={false} onCancel={()=>{}} onConfirm={()=>{}} />);
 assert.ok(html.includes('Missing — review invoice'));assert.ok(!html.includes('0.00'));
 assert.ok(renderToStaticMarkup(<InvoiceNotice message="Saved once" />).includes('role="status"'));
 assert.ok(renderToStaticMarkup(<InvoiceNotice message="Retry OCR" error />).includes('role="alert"'));
});

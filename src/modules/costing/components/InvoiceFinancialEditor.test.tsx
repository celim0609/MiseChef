import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {renderToStaticMarkup} from 'react-dom/server';
import type {CostingInvoice} from '../types';
const require=createRequire(import.meta.url);
const code=ts.transpileModule(readFileSync(new URL('./InvoiceFinancialEditor.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
const exports:Record<string,any>={};
new Function('require','exports',code)((name:string)=>name==='../services/invoiceService'?{invoiceService:{saveFinancials:()=>{throw new Error('Rendering must not save');}}}:require(name),exports);
const Editor=exports.default;
const invoice={id:'i',workspaceId:'s',accountingLifecycleVersion:4,supplier:'Supplier',invoiceNumber:'INV1',invoiceDate:'2026-12-20',currency:'MYR',total:13.58,extractedData:{items:[]}} as CostingInvoice;
const render=(data=invoice,disabled=false)=>renderToStaticMarkup(<Editor invoice={data} disabled={disabled} onSaved={()=>{}}/>);
test('valid first invoice renders enabled direct recording without reason or mandatory checkbox',()=>{
 const html=render();assert.ok(!html.includes('Audit reason'));assert.ok(!html.includes('type="checkbox"'));assert.ok(!/<button[^>]*\sdisabled=""/.test(html));assert.ok(html.includes('Record to Accounting'));assert.ok(html.includes('Ready to Record'));
});
test('review invoice has a single confirmation action and no verification checkbox',()=>{
 const html=render({...invoice,reviewReasons:['Confirm invoice total']});assert.ok(!html.includes('Audit reason'));assert.ok(!html.includes('type="checkbox"'));assert.ok(html.includes('Record to Accounting'));assert.equal((html.match(/type="submit"/g)||[]).length,1);
});
test('recorded invoice presents Edit Details and cannot create another record',()=>{
 const html=render({...invoice,expenseRecord:{version:1,totalMinor:1358,currency:'MYR',supplier:'Supplier',invoiceNumber:'INV1',invoiceDate:'2026-12-20',recordedAt:'',recordedBy:'owner'}});assert.ok(html.includes('Edit Details'));assert.ok(html.includes('Recorded'));assert.ok(!html.includes('Ready to Record'));
});
test('permission-disabled valid invoice cannot submit and explains the restriction',()=>{
 const html=render(invoice,true);assert.ok(/<button[^>]*\sdisabled=""/.test(html));assert.ok(html.includes('Your workspace role cannot record or correct invoices.'));assert.ok(html.includes('readOnly=""'));
});

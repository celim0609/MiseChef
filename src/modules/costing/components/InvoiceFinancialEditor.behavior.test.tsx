import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import type {CostingInvoice} from '../types';
const require=createRequire(import.meta.url);
const compiled=ts.transpileModule(readFileSync(new URL('./InvoiceFinancialEditor.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
const base={id:'qa-invoice',workspaceId:'qa',accountingLifecycleVersion:4,supplier:'QA Supplier',invoiceNumber:'QA-1',invoiceDate:'2026-12-20',currency:'MYR',total:13.58,extractedData:{items:[],financialWarnings:[]}} as CostingInvoice;
// Exercise the actual component's event handlers; only hook scheduling and service I/O are isolated.
function editor(invoice:CostingInvoice,saveResult?:CostingInvoice,disabled=false){
 const slots:any[]=[],calls:any[][]=[],saved:CostingInvoice[]=[];let cursor=0,view:any;
 const runtime={...require('react'),useState:(initial:any)=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],(next:any)=>{slots[index]=typeof next==='function'?next(slots[index]):next;}];},useRef:(initial:any)=>{const index=cursor++;if(!(index in slots))slots[index]={current:initial};return slots[index];}};
 const exports:Record<string,any>={};new Function('require','exports',compiled)((name:string)=>name==='react'?runtime:name==='../services/invoiceService'?{invoiceService:{saveFinancials:async(...args:any[])=>{calls.push(args);return saveResult||invoice;}}}:require(name),exports);
 const render=()=>{cursor=0;view=exports.default({invoice,disabled,onSaved:(updated:CostingInvoice)=>saved.push(updated)});return view;};
 const nodes=(node:any):any[]=>Array.isArray(node)?node.flatMap(nodes):node&&typeof node==='object'&&node.props?[node,...nodes(node.props.children)]:[];
 const find=(predicate:(node:any)=>boolean)=>nodes(view).find(predicate);
 const checkbox=()=>find(n=>n.type==='input'&&n.props.type==='checkbox'&&!n.props['aria-label']);
 const button=(value:string)=>find(n=>n.type==='button'&&n.props.value===value);
 const change=(label:string,value:string)=>{const input=find(n=>n.type==='input'&&n.props['aria-label']===label);assert.ok(input,label);assert.equal(Boolean(input.props.readOnly),false);input.props.onChange({target:{value}});render();};
 const check=(value=true)=>{const input=checkbox();assert.ok(input);assert.equal(Boolean(input.props.disabled),false);input.props.onChange({target:{checked:value}});render();};
 const submit=async(value:string|null=null)=>{await view.props.onSubmit({preventDefault(){},nativeEvent:{submitter:{getAttribute:(name:string)=>name==='value'?value:null}}});render();};
 render();return {calls,saved,find,checkbox,button,change,check,submit,render,nodes};
}
test('historical verification checkbox enables saving without a reason; the actual handler submits verified true and no reason',async()=>{
 const historical={...base,accountingLifecycleVersion:undefined};const updated={...historical,financialRevision:1,verificationActor:'qa-owner',verificationTimestamp:'2026-12-26T14:00:00Z',verificationMethod:'manual',accountingState:'Needs Review',reviewReasons:['Historical recovery approval required']} as CostingInvoice;
 const ui=editor(historical,updated);assert.ok(!ui.find(n=>n.props['aria-label']==='Audit reason'));assert.ok(ui.checkbox());assert.equal(ui.button('historical-review').props.disabled,true);
 await ui.submit('historical-review');assert.equal(ui.calls.length,0);ui.check();assert.equal(ui.button('historical-review').props.disabled,false);
 assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit'&&!n.props.value).props.disabled,true,'verification must not enable accounting recovery');
 await ui.submit('historical-review');assert.equal(ui.calls.length,1);assert.equal(ui.calls[0][2],'');assert.equal(ui.calls[0][3],true);assert.deepEqual(ui.saved,[updated]);assert.ok(!ui.find(n=>n.props.role==='alert'),'a saved historical review is not an accounting-save failure');
});
test('changing historical fields resets the verification checkbox and cannot submit until checked again',async()=>{
 const ui=editor({...base,accountingLifecycleVersion:3});ui.check();ui.change('Total amount','15.00');assert.equal(ui.checkbox().props.checked,false);assert.equal(ui.button('historical-review').props.disabled,true);await ui.submit('historical-review');assert.equal(ui.calls.length,0);ui.check();await ui.submit('historical-review');assert.equal(ui.calls[0][1].total,15);assert.equal(ui.calls[0][2],'');
});
test('new clean invoices retain direct recording; new uncertain invoices require a checkbox without a reason',async()=>{
 const accepted={...base,expenseRecord:{version:1,totalMinor:1358,currency:'MYR',supplier:'QA Supplier',invoiceNumber:'QA-1',invoiceDate:'2026-12-20',recordedBy:'qa-owner',recordedAt:'now'}} as CostingInvoice;
 const clean=editor(base,accepted);assert.ok(!clean.checkbox());assert.ok(!clean.find(n=>n.props['aria-label']==='Audit reason'));await clean.submit();assert.equal(clean.calls.length,1);assert.equal(clean.calls[0][2],'');assert.equal(clean.calls[0][3],false);
 const uncertain=editor({...base,reviewReasons:['Confirm currency']},accepted);await uncertain.submit();assert.equal(uncertain.calls.length,0);assert.ok(!uncertain.find(n=>n.props['aria-label']==='Audit reason'));uncertain.check();await uncertain.submit();assert.equal(uncertain.calls.length,1);assert.equal(uncertain.calls[0][2],'');assert.equal(uncertain.calls[0][3],true);
});
test('accepted-record edits still require a typed reason and verification before the actual save handler runs',async()=>{
 const accepted={...base,expenseRecord:{version:1,totalMinor:1358,currency:'MYR',supplier:'QA Supplier',invoiceNumber:'QA-1',invoiceDate:'2026-12-20',recordedBy:'qa-owner',recordedAt:'now'}} as CostingInvoice;
 const ui=editor(accepted);ui.find(n=>n.type==='button'&&n.props.children==='Edit Details').props.onClick();ui.render();ui.change('Total amount','15.00');assert.ok(ui.find(n=>n.props['aria-label']==='Audit reason'));ui.check();await ui.submit();assert.equal(ui.calls.length,0);
 ui.change('Audit reason','Corrected amount from original invoice');assert.equal(ui.checkbox().props.checked,false);await ui.submit();assert.equal(ui.calls.length,0);ui.check();await ui.submit();assert.equal(ui.calls.length,1);assert.equal(ui.calls[0][2],'Corrected amount from original invoice');assert.equal(ui.calls[0][3],true);
});
test('accepted-accounting evidence exceptions retain a reason field; imported history and permissions stay blocked',async()=>{
 const exception={...base,accountingLifecycleVersion:3,originalFinancialSnapshot:{version:1,totalMinor:1358,currency:'MYR',supplier:'QA Supplier',invoiceNumber:'QA-1',invoiceDate:'2026-12-20',recordedBy:'qa-owner',recordedAt:'earlier'}} as CostingInvoice;
 const ui=editor(exception);assert.ok(ui.find(n=>n.props['aria-label']==='Audit reason'));ui.check();await ui.submit('historical-review');assert.equal(ui.calls.length,0);ui.change('Audit reason','Resolve missing accepted-accounting reference');ui.check();await ui.submit('historical-review');assert.equal(ui.calls.length,1);
 const inconsistentNew=editor({...base,accountingState:'Recorded'});assert.ok(inconsistentNew.checkbox());assert.ok(inconsistentNew.find(n=>n.props['aria-label']==='Audit reason'));
 const imported=editor({...base,accountingLifecycleVersion:3,approvedAt:'2026-12-01',processingStatus:'Imported'});assert.ok(!imported.button('historical-review'));assert.equal(imported.checkbox().props.disabled,true);await imported.submit();assert.equal(imported.calls.length,0);
 const denied=editor({...base,accountingLifecycleVersion:3},undefined,true);assert.equal(denied.checkbox().props.disabled,true);await denied.submit('historical-review');assert.equal(denied.calls.length,0);
});
test('missing-field warnings appear once and disappear from the actual editor as each local draft field is resolved',async()=>{
 const invoice={...base,accountingLifecycleVersion:3,invoiceNumber:'',invoiceDate:'',currency:'',reviewReasons:['Review the invoice currency before recording the expense.','Invoice date is missing','Invoice number is missing','Historical invoice: financial verification and approved recovery are required.'],extractedData:{...base.extractedData,currency:'',invoiceDate:'',invoiceNumber:'',financialWarnings:['Missing or invalid currency. Verify against the attachment.','Currency is unresolved: confirm the currency against the receipt before recording.','Missing or invalid invoiceDate. Verify against the attachment.']}} as CostingInvoice;
 const ui=editor(invoice);const fieldErrors=()=>ui.nodes(ui.render()).filter(n=>n.type==='span'&&String(n.props.id||'').startsWith('financial-'));
 assert.equal(fieldErrors().length,3);assert.equal(ui.nodes(ui.render()).filter(n=>n.type==='li').length,0,'historical hold is shown once by the disabled action explanation');assert.ok(ui.find(n=>n.props.id==='invoice-record-explanation'));
 ui.change('Currency','MYR');assert.equal(fieldErrors().length,2);assert.ok(!ui.find(n=>n.props.id==='financial-currency-error'));
 ui.change('Invoice date',base.invoiceDate!);assert.equal(fieldErrors().length,1);ui.change('Invoice number','QA-1');assert.equal(fieldErrors().length,0);assert.equal(ui.button('historical-review').props.disabled,true);ui.check();assert.equal(ui.button('historical-review').props.disabled,false);assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit'&&!n.props.value).props.disabled,true);
});

test('explicit no printed number clears only the original number and requires verification and a valid date',async()=>{
 const ui=editor({...base,invoiceNumber:''});const toggle=()=>ui.find(n=>n.props['aria-label']==='No printed receipt number');
 toggle().props.onChange({target:{checked:true}});ui.render();assert.equal(ui.find(n=>n.props['aria-label']==='Invoice number').props.readOnly,true);assert.ok(!ui.find(n=>n.props.id==='financial-invoiceNumber-error'));await ui.submit();assert.equal(ui.calls.length,0);ui.check();await ui.submit();assert.equal(ui.calls[0][1].invoiceNumber,'');assert.equal(ui.calls[0][4],true);
 const missing=editor({...base,invoiceNumber:'',invoiceDate:''});missing.find(n=>n.props['aria-label']==='No printed receipt number').props.onChange({target:{checked:true}});missing.render();missing.check();await missing.submit();assert.equal(missing.calls.length,0);assert.ok(missing.find(n=>n.props.id==='financial-invoiceDate-error'));
});

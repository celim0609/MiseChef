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
function editor(invoice:CostingInvoice,saveResult?:CostingInvoice,disabled=false,saveFailure?:Error){
 const slots:any[]=[],calls:any[][]=[],saved:CostingInvoice[]=[];let cursor=0,view:any;const effects:Array<()=>void>=[];
 const runtime={...require('react'),useEffect:(effect:()=>void)=>effects.push(effect),useState:(initial:any)=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],(next:any)=>{slots[index]=typeof next==='function'?next(slots[index]):next;}];},useRef:(initial:any)=>{const index=cursor++;if(!(index in slots))slots[index]={current:initial};return slots[index];}};
 const exports:Record<string,any>={};new Function('require','exports',compiled)((name:string)=>name==='react'?runtime:name==='../services/invoiceService'?{invoiceService:{saveFinancials:async(...args:any[])=>{calls.push(args);if(saveFailure)throw saveFailure;return saveResult||invoice;}}}:require(name),exports);
 const render=()=>{cursor=0;view=exports.default({invoice,disabled,onSaved:(updated:CostingInvoice)=>saved.push(updated)});return view;};
 const nodes=(node:any):any[]=>Array.isArray(node)?node.flatMap(nodes):node&&typeof node==='object'&&node.props?[node,...nodes(node.props.children)]:[];
 const find=(predicate:(node:any)=>boolean)=>nodes(view).find(predicate);
 const checkbox=()=>find(n=>n.type==='input'&&n.props.type==='checkbox'&&!n.props['aria-label']);
 const button=(value:string)=>find(n=>n.type==='button'&&n.props.value===value);
 const change=(label:string,value:string)=>{const input=find(n=>n.type==='input'&&n.props['aria-label']===label);assert.ok(input,label);assert.equal(Boolean(input.props.readOnly),false);input.props.onChange({target:{value}});render();};
 const check=(value=true)=>{const input=checkbox();assert.ok(input);assert.equal(Boolean(input.props.disabled),false);input.props.onChange({target:{checked:value}});render();};
 const submit=async(value:string|null=null)=>{await view.props.onSubmit({preventDefault(){},nativeEvent:{submitter:{getAttribute:(name:string)=>name==='value'?value:null}}});render();};
 const flushEffects=async()=>{effects.splice(0).forEach(fn=>fn());await new Promise(resolve=>setImmediate(resolve));render();};
 render();return {calls,saved,find,checkbox,button,change,check,submit,render,nodes,flushEffects};
}
test('one historical confirmation action retains automatic audit attestation without a checkbox or reason',async()=>{
 const historical={...base,accountingLifecycleVersion:undefined};const updated={...historical,financialRevision:1,verificationActor:'qa-owner',verificationTimestamp:'2026-12-30T14:00:00Z',verificationMethod:'manual',accountingState:'Needs Review'} as CostingInvoice;
 const ui=editor(historical,updated);assert.ok(!ui.checkbox());assert.ok(!ui.find(n=>n.props['aria-label']==='Audit reason'));assert.equal(ui.nodes(ui.render()).filter(n=>n.type==='button'&&n.props.type==='submit').length,1);assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit').props.children,'Confirm historical details');await ui.submit();assert.equal(ui.calls.length,1);assert.equal(ui.calls[0][2],'');assert.equal(ui.calls[0][3],true);assert.deepEqual(ui.saved,[updated]);
});
test('historical verification remains distinct from recording, approved recovery and permissions',async()=>{
 const confirmed=editor({...base,accountingLifecycleVersion:3,verificationMethod:'manual'});assert.equal(confirmed.find(n=>n.type==='button'&&n.props.type==='submit').props.disabled,true);assert.equal(confirmed.find(n=>n.type==='button'&&n.props.type==='submit').props.children,'Awaiting accounting review');confirmed.change('Invoice date','2026-12-19');await confirmed.submit();assert.equal(confirmed.calls.length,1);assert.equal(confirmed.calls[0][3],true);
 for(const [data,denied] of [[{...base,accountingLifecycleVersion:3,approvedAt:'2026-12-01'},false],[{...base,accountingLifecycleVersion:3},true]] as const){const ui=editor(data as CostingInvoice,undefined,denied);assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit').props.disabled,true);await ui.submit();assert.equal(ui.calls.length,0);assert.ok(!ui.checkbox());}
});
test('new missing-field review is one explicit confirmation and never submits invented identifiers or dates',async()=>{
 const ui=editor({...base,invoiceNumber:'',invoiceDate:''});await ui.submit();assert.equal(ui.calls.length,0);ui.find(n=>n.props['aria-label']==='No receipt number').props.onClick();ui.render();assert.equal(ui.find(n=>n.props['aria-label']==='Invoice number').props.value,'No receipt number');assert.ok(!ui.find(n=>n.props.id==='financial-invoiceNumber-error'));assert.ok(ui.find(n=>n.props.id==='financial-invoiceDate-error'));await ui.submit();assert.equal(ui.calls.length,0);ui.change('Invoice date','20/12/2026');await ui.submit();assert.equal(ui.calls.length,1);assert.equal(ui.calls[0][1].invoiceNumber,'');assert.equal(ui.calls[0][1].invoiceDate,'20/12/2026');assert.equal(ui.calls[0][3],true);assert.equal(ui.calls[0][4],true);assert.equal(ui.calls[0][2],'');assert.ok(!ui.checkbox());
});
test('accepted amendments require a reason and explicit confirmation with no second verification checkbox',async()=>{
 const accepted={...base,expenseRecord:{version:1,totalMinor:1358,currency:'MYR',supplier:'QA Supplier',invoiceNumber:'QA-1',invoiceDate:'2026-12-20',recordedBy:'owner',recordedAt:'now'}} as CostingInvoice;
 const ui=editor(accepted);ui.find(n=>n.type==='button'&&n.props.children==='Edit details').props.onClick();ui.render();ui.change('Invoice date','2026-12-19');await ui.submit();assert.equal(ui.calls.length,0);assert.ok(!ui.checkbox());ui.change('Audit reason','Corrected transaction date against original');await ui.submit();assert.equal(ui.calls.length,1);assert.equal(ui.calls[0][3],true);assert.equal(ui.calls[0][2],'Corrected transaction date against original');
 const exception=editor({...base,accountingLifecycleVersion:3,originalFinancialSnapshot:accepted.expenseRecord});await exception.submit();assert.equal(exception.calls.length,0);exception.change('Audit reason','Reconcile existing accounting evidence');await exception.submit();assert.equal(exception.calls.length,1);
});
test('automatic recording resumes a reliable clean V4 extraction once, using the existing service without manual attestation',async()=>{
 const clean={...base,processingStatus:'Processed',extractedData:{...base.extractedData,extractionVersion:2,currencyEvidence:{status:'verified'},subtotal:null,subtotalSource:'missing',preRoundingSource:'printed',preRoundingTotal:13.58,preRoundingEvidence:'TOTAL 13.58',roundingAdjustment:0,roundingPresent:false}} as CostingInvoice;
 const ui=editor(clean);assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit').props.children,'Recording…');await ui.submit();assert.equal(ui.calls.length,0);await ui.flushEffects();assert.equal(ui.calls.length,1);assert.equal(ui.calls[0][3],false);assert.equal(ui.calls[0][4],false);await ui.flushEffects();assert.equal(ui.calls.length,1);
 for(const data of [{...clean,accountingLifecycleVersion:3},{...clean,reviewReasons:['Potential duplicate invoice']},{...clean,extractedData:{...clean.extractedData,currencyEvidence:{status:'needs-confirmation'}}}]){const held=editor(data as CostingInvoice);await held.flushEffects();assert.equal(held.calls.length,0);}
 const denied=editor(clean,undefined,true);await denied.flushEffects();assert.equal(denied.calls.length,0);
});
test('field warnings disappear immediately and genuine reconciliation and duplicate holds prevent redundant recording',async()=>{
 const ui=editor({...base,invoiceNumber:'',currency:'',invoiceDate:'',reviewReasons:['Missing invoice number','Invoice date is missing','Currency is unresolved']});const errors=()=>ui.nodes(ui.render()).filter(n=>String(n.props.id||'').endsWith('-error'));assert.equal(errors().length,3);ui.change('Currency','MYR');assert.equal(errors().length,2);ui.change('Invoice date','2026-12-20');assert.equal(errors().length,1);ui.change('Invoice number','QA-2');assert.equal(errors().length,0);await ui.submit();assert.equal(ui.calls.length,1);
 const duplicate=editor({...base,reviewReasons:['Potential duplicate invoice: other']});await duplicate.submit();assert.equal(duplicate.calls.length,0);duplicate.change('Invoice number','QA-DIFFERENT');await duplicate.submit();assert.equal(duplicate.calls.length,1);
 const mismatch=editor({...base,extractedData:{...base.extractedData,extractionVersion:2,preRoundingSource:'printed',preRoundingTotal:13.60,preRoundingEvidence:'TOTAL 13.60',roundingAdjustment:0,roundingPresent:false}} as CostingInvoice);await mismatch.submit();assert.equal(mismatch.calls.length,0);
});

test('a server duplicate rejection is shown once and disables confirmation until a financial field changes',async()=>{
 const ui=editor(base,undefined,false,new Error('Potential duplicate invoice: existing. Review before recording.'));ui.change('Invoice date','2026-12-19');await ui.submit();assert.equal(ui.calls.length,1);assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit').props.disabled,true);assert.ok(ui.find(n=>n.props.role==='alert'));assert.ok(!ui.find(n=>n.props.id==='invoice-record-explanation'));await ui.submit();assert.equal(ui.calls.length,1);ui.change('Invoice number','QA-UPDATED');assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit').props.disabled,false);
});
test('automatic recording failure does not loop and an explicit retry retains validated-fields semantics',async()=>{
 const clean={...base,processingStatus:'Processed',extractedData:{...base.extractedData,extractionVersion:2,currencyEvidence:{status:'verified'},subtotal:null,subtotalSource:'missing',preRoundingSource:'printed',preRoundingTotal:13.58,preRoundingEvidence:'TOTAL 13.58',roundingAdjustment:0,roundingPresent:false}} as CostingInvoice;
 const ui=editor(clean,undefined,false,new Error('Temporarily unavailable'));await ui.flushEffects();assert.equal(ui.calls.length,1);await ui.flushEffects();assert.equal(ui.calls.length,1);assert.equal(ui.find(n=>n.type==='button'&&n.props.type==='submit').props.children,'Retry recording');await ui.submit();assert.equal(ui.calls.length,2);assert.equal(ui.calls[1][3],false);
});

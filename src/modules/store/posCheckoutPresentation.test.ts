import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {posCheckoutBlockers,posCheckoutMerchandiseMinor,posCartScheduleNotice} from './posCheckoutPresentation';
import type {PromotionCodeSnapshot} from './promotionCodeTypes';
const ready={creating:false,loading:false,hasItems:true,promotionReady:true,code:'',codeApplied:false,codeBusy:false,fullWeekPaymentConflict:false,feeReady:true,hasRequiredOptions:true,lineErrors:[] as string[]};
const source=readFileSync(new URL('./StorePosPage.tsx',import.meta.url),'utf8');
const tree=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let expression='';
function visit(n:ts.Node){if(ts.isJsxSelfClosingElement(n)&&n.tagName.getText(tree)==='button'&&n.getText(tree).includes('createExternalOrder()')){const attr=n.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(tree)==='disabled') as ts.JsxAttribute;expression=(attr.initializer as ts.JsxExpression).expression!.getText(tree);}if(ts.isJsxOpeningElement(n)&&n.tagName.getText(tree)==='button'&&n.getText(tree).includes('createExternalOrder()')){const attr=n.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(tree)==='disabled') as ts.JsxAttribute;expression=(attr.initializer as ts.JsxExpression).expression!.getText(tree);}ts.forEachChild(n,visit);}visit(tree);assert.ok(expression);
function disabled(state:typeof ready){const ctx={creatingExternal:state.creating,externalLoading:state.loading,externalCart:state.hasItems?[{}]:[],promotionState:{ready:state.promotionReady},externalDiscountPreview:{error:(state as any).priceError||''},externalCode:state.code,externalAppliedCode:state.codeApplied?{}:null,fullWeekCart:state.fullWeekPaymentConflict,ordinaryPending:state.fullWeekPaymentConflict,weeklyCart:false,externalFeeReady:state.feeReady,hasRequiredExternalOptions:state.hasRequiredOptions,externalCartLines:state.lineErrors.map(previewError=>({previewError}))};return new Function(...Object.keys(ctx),`return (${expression});`)(...Object.values(ctx));}
test('every existing disabled guard has a nearby actionable explanation; valid checkout stays enabled',()=>{
 const changes=[{creating:true},{loading:true},{hasItems:false},{promotionReady:false},{priceError:'Discount exceeds merchandise total.'},{code:'WELCOMECHAN2026'},{fullWeekPaymentConflict:true},{feeReady:false},{hasRequiredOptions:false},{lineErrors:['Choose a valid time.']}];
 assert.equal(disabled(ready),false);assert.deepEqual(posCheckoutBlockers(ready),[]);
 for(const patch of changes){const state={...ready,...patch};assert.equal(Boolean(disabled(state)),true);assert.ok(posCheckoutBlockers(state).length,JSON.stringify(patch));}
 assert.match(source,/aria-describedby=\{\[externalError\?'pos-order-entry-error'/);assert.match(source,/id="pos-checkout-blockers"/);
});
test('reported manual discount is valid but typed/unapplied code blocks payment-link checkout',()=>{
 const state={...ready,code:'WELCOMECHAN2026'};assert.equal(Boolean(disabled(state)),true);assert.match(posCheckoutBlockers(state)[0],/Apply or remove/);
 assert.equal(posCheckoutMerchandiseMinor(13.9,348,null),1042);
 assert.match(posCheckoutBlockers({...state,codeError:'Promotion code: Sign in with a registered member account.'})[0],/registered member/);
 assert.deepEqual(posCheckoutBlockers({...state,code:''}),[]);
});
test('authoritative code snapshot reduces footer total separately from automatic promotions',()=>{
 assert.equal(posCheckoutMerchandiseMinor(13.9,0,{finalMerchandiseMinor:1042} as PromotionCodeSnapshot),1042);
 assert.equal(posCheckoutMerchandiseMinor(13.9,0,null),1390);
 assert.match(source,/<dt>Promotion code \{externalAppliedCode.code\}/);
});
test('own cart schedules are explained without replacing menu source or fulfilment dates',()=>{
 assert.match(posCartScheduleNotice('2027-01-28','2026-12-24'),/Own fulfilment date: 2026-12-24/);
 assert.equal(posCartScheduleNotice('2027-01-28','2027-01-28'),'');assert.equal(posCartScheduleNotice('2027-01-28'),'');
});
test('switching to platform-paid source clears an otherwise hidden ineligible code',()=>{
 const attr=source.match(/onChange=\{(event => \{setExternalSource[\s\S]*?\})\} className/);assert.ok(attr);
 let code='WELCOMECHAN2026',cleared=false,chosen='';new Function('setExternalSource','externalCodeState','setExternalCode',`return (${attr![1]});`)((s:string)=>{chosen=s;},{clear:()=>{cleared=true;}},(s:string)=>{code=s;})({target:{value:'shopeefood'}});
 assert.equal(chosen,'shopeefood');assert.equal(code,'');assert.equal(cleared,true);
});

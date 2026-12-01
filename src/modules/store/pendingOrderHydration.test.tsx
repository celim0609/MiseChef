import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {restoreManualOrderDraft,manualOrderEditFlags} from '../../../functions/manualPosDraft.js';
const source=readFileSync(new URL('./ManualPosOrders.tsx',import.meta.url),'utf8');
function render(jsx:string,context:Record<string,unknown>,declarations=''){
 const exports:any={};
 const code=ts.transpileModule(`export default function View(){${declarations}return ${jsx};}`,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
 new Function('exports','React',...Object.keys(context),code)(exports,React,...Object.values(context));
 return renderToStaticMarkup(React.createElement(exports.default));
}
test('actual source dropdown selects the restored ShopeeFood value for a saved Add Order',()=>{
 const draft=restoreManualOrderDraft({manualOrder:{draft:{source:' ShopeeFood ',lines:[]}}});
 const index=source.indexOf('value={manualSources.includes');
 const jsx=source.slice(source.lastIndexOf('<select',index),source.indexOf('</select>',index)+9);
 const markup=render(jsx,{draft,editingFlags:manualOrderEditFlags({manualOrder:{posAddOrder:true},weeklyDayPos:true}),input:'',setDraft:()=>{}},source.match(/  const manualSources =.*;/)![0]);
 assert.match(markup,/<option value="shopeefood" selected="">shopeefood<\/option>/);
 assert.doesNotMatch(markup,/<option value="whatsapp" selected/);
});
test('actual pending summary uses the saved total without requiring a fresh delivery estimate',()=>{
 const start=source.indexOf('<div className="manual-total">');
 const jsx=source.slice(start,source.indexOf('</div>',start)+6);
 const context={retainSavedPricing:true,editing:{total:85},preview:{totalMinor:null},deliveryFee:29.4,discountPreview:{amountMinor:0},displayMoney:(minor:number)=>`MYR ${(minor/100).toFixed(2)}`};
 const markup=render(jsx,context);
 assert.match(markup,/MYR 85.00/);assert.doesNotMatch(markup,/Complete delivery fee|Complete item options/);
 assert.match(render(jsx,{...context,retainSavedPricing:false,preview:{totalMinor:5560},deliveryFee:undefined}),/Complete delivery fee/);
});

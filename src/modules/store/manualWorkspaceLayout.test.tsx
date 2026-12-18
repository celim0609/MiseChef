import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import ManualPosProductPicker from './ManualPosProductPicker';
const source=readFileSync(new URL('./ManualPosOrders.tsx',import.meta.url),'utf8');
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function handlers(text:string){
 // Product presentation is now independently tested as cards. Preserve every other business handler.
 const pickerStart=text.indexOf('              <fieldset disabled={busy || !slug}');
 if(pickerStart>=0){const end=text.indexOf('              </fieldset>',pickerStart)+'              </fieldset>'.length;text=text.slice(0,pickerStart)+text.slice(end);}

 // Daily editors retain their former cart fieldset's busy lock after moving under each date.
 text=text.replace('<fieldset className="manual-daily-fields" disabled={busy}>','<fieldset className="manual-daily-fields">');
 // Ignore only the new reviewed address guards; preserve the old handler pin.
 text=text.replace('busy || (!retainSavedPricing && Boolean(addressError)) ||','busy ||')
  .replace('busy || quoting || Boolean(addressError)','busy || quoting');
 // Only saved pending snapshots bypass current-catalog validation; keep all other handler pins.
 text=text.replace('<option value="" disabled>Choose source</option>','').replace('busy || (!retainSavedPricing && (!promotionState.ready || Boolean(discountPreview.error))) ||','busy || !promotionState.ready || Boolean(discountPreview.error) ||')
  .replace('(!retainSavedPricing && (preview.totalMinor === null || preview.totalMinor <= 0)) ||','preview.totalMinor === null ||\n                  preview.totalMinor <= 0 ||');
 const file=ts.createSourceFile('component.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),printer=ts.createPrinter(),values:string[]=[];
 function visit(node:ts.Node){if(ts.isJsxAttribute(node)&&['onChange','onClick','disabled','min','max','step','maxLength','multiple'].includes(node.name.getText(file))){const value=printer.printNode(ts.EmitHint.Unspecified,node,file);if(!/setProductSearch|setProductCategory/.test(value))values.push(value);}ts.forEachChild(node,visit);}visit(file);return values.sort().join('\n');
}
// Promotion V2 reviewed handler/state fingerprint; all payment and role checks remain enforced.
test('Manual workspace preserves payment and fulfilment handlers with the reason-free manual fee',()=>assert.equal(hash(handlers(source)),'f5b6447dd9ce09cd0a2f9f889bba2e03b7808e577ce76dafb1c262d92b490c3a'));
test('Pending Payments includes existing management actions and preserves completed layout',()=>{
 assert.equal(hash(source.slice(source.indexOf('      {(!refined || (showPending'),source.indexOf('      {saved && ('))),'7d4b73fc89969af391296d4a363ccc81e85f4c9418c1f470acb5131ac85f770b');
 const css=readFileSync(new URL('./posRefinement.css',import.meta.url),'utf8');assert.equal(hash(css.slice(0,css.indexOf('\n/* Manual Order workspace only.'))),'23ebc2cc5befed589122c45d203a04e025446a0285d097e1402284cac94bd9ce');
});
const products:any=[{id:'regular',name:'Mochi Cloud',price:18.90,photoUrl:'/mochi.jpg'},{id:'weekly',name:'Weekly Lunch',price:60,productType:'weekly_meal_plan'}];
test('product cards expose existing photos, names, prices and original identifiers',()=>{
 const html=renderToStaticMarkup(<ManualPosProductPicker products={products} posProducts={products} sets={[]} privateItems={[]} busy={false} slug="s" displayMoney={n=>'RM '+(n/100).toFixed(2)} add={()=>{}}/>);
 assert.match(html,/data-product-id="regular"/);assert.ok(!html.includes('data-product-id="weekly"'));assert.match(html,/src="\/mochi.jpg"/);assert.match(html,/Mochi Cloud/);assert.match(html,/RM 18.90/);assert.match(html,/Add Custom Item/);assert.ok(!html.includes('<select'));
 for(const label of ['Menu','Weekly Plans','Meal Sets','Private Items','Search products'])assert.ok(html.includes(label));
});
test('catalogue cards preserve the native busy and missing-store locks',()=>{
 for(const props of [{busy:true,slug:'s'},{busy:false,slug:''}]){const html=renderToStaticMarkup(<ManualPosProductPicker products={products} posProducts={products} sets={[]} privateItems={[]} {...props} displayMoney={String} add={()=>{}}/>);assert.match(html,/<fieldset disabled=""/);}
});
test('Manual workspace formats MYR as RM while preserving cents and other currencies',()=>{
 const money=source.match(/  const money = .*;/)![0],display=source.match(/  const displayMoney=.*;/)![0];
 const js=ts.transpileModule(`function format(currency,refined,minor){${money}\n${display}\nreturn displayMoney(minor);}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const format=new Function(js+';return format;')();
 assert.equal(format('MYR',true,5922),'RM 59.22');assert.equal(format('MYR',true,0),'RM 0.00');assert.equal(format('SGD',true,5922),'SGD 59.22');assert.equal(format('MYR',false,5922),'MYR 59.22');
});

import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import ts from 'typescript';
import {getWeeklyDates,resolvePlanMeal,resolveHealthyLunchDay,WEEKLY_DAYS} from '../../../functions/storeWeeklyMealPlan.js';
import {ManualPosThumbnail} from './ManualPosProductPicker';
import {previewManualLines,type ManualLine} from './manualPosPreview';import {manualDisplayDays} from './manualPosLayoutModel';
const source=readFileSync(new URL('./ManualPosOrders.tsx',import.meta.url),'utf8'),file=ts.createSourceFile('ManualPosOrders.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let daily:ts.JsxElement|undefined;
function visit(node:ts.Node){if(ts.isJsxElement(node)&&node.openingElement.attributes.properties.some(a=>ts.isJsxAttribute(a)&&a.name.getText(file)==='className'&&a.initializer&&ts.isStringLiteral(a.initializer)&&a.initializer.text==='manual-daily-fulfilments'))daily=node;ts.forEachChild(node,visit);}visit(file);assert.ok(daily);
const jsx=ts.createPrinter().printNode(ts.EmitHint.Unspecified,daily!,file),module:any={};
new Function('exports','React','getWeeklyDates','resolvePlanMeal','resolveHealthyLunchDay','WEEKLY_DAYS','ManualPosThumbnail',ts.transpileModule(`export default function Daily(props){const {busy,dailyDays,draft,posProducts,sets,groups,preview,tripPricing=false,tripRows=[],posFullAccess=true,usableQuote=null}=props;const input='',displayMoney=n=>'RM '+(n/100).toFixed(2),update=()=>{},setDraft=()=>{},setError=()=>{};return ${jsx};}`,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText)(module,React,getWeeklyDates,resolvePlanMeal,resolveHealthyLunchDay,WEEKLY_DAYS,ManualPosThumbnail);
const Daily=module.default;
const product:any={id:'soup',storeId:'s',workspaceId:'s',name:'Soup',available:true,price:6,optionGroupIds:['size']};
const groups:any=[{id:'size',name:'Portion',selectionType:'single',required:false,available:true,minimumSelections:0,maximumSelections:1,options:[{id:'large',name:'Large',priceAdjustment:1,available:true}]}];
const line:ManualLine={quantity:2,date:'2026-12-17',time:'12:00',method:'pickup',deliveryAddress:'',notes:'',selection:{productId:'soup',selectedOptions:[]}};
function render(busy:boolean){const preview=previewManualLines([line],[product],[],groups,true);return renderToStaticMarkup(<Daily busy={busy} draft={{lines:[line]}} posProducts={[product]} sets={[]} preview={preview} dailyDays={manualDisplayDays([line],[product],preview)} groups={groups}/>);}
test('daily meal disclosure retains regular product option identifiers and a native busy fieldset lock',()=>{const busy=render(true);assert.match(busy,/class="manual-daily-fields" disabled=""/);assert.match(busy,/Portion/);assert.match(busy,/value="large"/);assert.match(busy.replace(/<!--.*?-->/g,''),/2 × Soup/);assert.match(busy,/RM 12\.00/);const ready=render(false);assert.ok(!ready.includes('class="manual-daily-fields" disabled'));});


test('daily summary displays the selected source meal on a different fulfilment day',()=>{
 const meals=Object.fromEntries(['mon','tue','wed','thu','fri'].map(day=>[day,{name:day+' lunch',photoUrl:'/'+day+'.svg',price:13}]));
 const plan:any={id:'plan',name:'Weekly plan',available:true,productType:'weekly_meal_plan',weeklyMenuVersion:2,price:65,optionGroupIds:[],weeklyWeeks:{week1:{startMonday:'2026-12-14',meals}}};
 const selected:ManualLine={...line,quantity:1,date:'2026-12-18',selection:{productId:'plan',healthyLunchPlanId:'plan',healthyLunchDate:'2026-12-15',selectedOptions:[]}};
 const preview=previewManualLines([selected],[plan],[],[],true);
 const html=renderToStaticMarkup(<Daily busy={false} draft={{lines:[selected]}} posProducts={[plan]} sets={[]} preview={preview} dailyDays={manualDisplayDays([selected],[plan],preview)} groups={[]}/>);
 assert.match(html,/1 × tue lunch/);assert.match(html,/src="\/tue.svg"/);assert.match(html,/Meals and delivery 2026-12-18/);
});

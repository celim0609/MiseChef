import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ManualPosCartIdentity,{manualCartIdentity} from './ManualPosCartIdentity';
import {previewManualLines,type ManualLine} from './manualPosPreview';
import type {StoreProduct} from './types';
const days=['mon','tue','wed','thu','fri'];
const meals=Object.fromEntries(days.map((day,i)=>[day,{name:`${day} meal`,photoUrl:`/${day}.svg`,price:10+i}]));
const plan={id:'plan',name:'Weekly parent',available:true,productType:'weekly_meal_plan',weeklyMenuVersion:2,price:60,optionGroupIds:[],weeklyWeeks:{week1:{startMonday:'2026-12-14',meals}}} as unknown as StoreProduct;
const line:ManualLine={quantity:1,date:'2026-12-18',time:'12:00',method:'pickup',deliveryAddress:'',notes:'',selection:{productId:'plan',healthyLunchPlanId:'plan',healthyLunchDate:'2026-12-15',selectedOptions:[]}};
test('selected meal identity follows menu source even when service is a different day',()=>{
 const original=structuredClone(line),before=previewManualLines([line],[plan],[],[],true);
 const identity=manualCartIdentity(line,[plan],[]);
 assert.equal(identity.name,'tue meal');assert.equal(identity.photoUrl,'/tue.svg');assert.match(identity.selectedDay,/Tue/);
 const html=renderToStaticMarkup(<ManualPosCartIdentity line={line} products={[plan]} sets={[]}/>);
 assert.match(html,/Menu: Tue, 15 Dec/);assert.match(html,/2026-12-15/);assert.match(html,/Service: 2026-12-18/);
 assert.deepEqual(line,original);assert.deepEqual(previewManualLines([line],[plan],[],[],true),before);assert.equal(before.totalMinor,1100);
});
test('rotating and legacy referenced meals retain their own name and photo',()=>{
 const rotating={...plan,weeklyMenuVersion:3,rotationStartMonday:'2026-12-14',rotationWeeks:{week1:{meals}},weeklyWeeks:undefined} as StoreProduct;
 assert.equal(manualCartIdentity(line,[rotating],[]).name,'tue meal');
 const product={id:'tue',name:'Referenced Tuesday',photoUrl:'/legacy.svg',price:11} as StoreProduct;
 const legacy={...plan,weeklyMenuVersion:undefined,weeklyWeeks:{week1:{startMonday:'2026-12-14',meals:{tue:'tue'}}}} as unknown as StoreProduct;
 assert.equal(manualCartIdentity({...line,selection:{...line.selection,productId:'tue'}},[legacy,product],[]).photoUrl,'/legacy.svg');
});
test('full week shows a compact date range and retains all five resolved meals',()=>{
 const week={...line,date:'2026-12-14',selection:{productId:'plan',selectedOptions:[]}};
 const identity=manualCartIdentity(week,[plan],[]);assert.equal(identity.days.length,5);assert.equal(identity.days[4].meal?.name,'fri meal');
 const html=renderToStaticMarkup(<ManualPosCartIdentity line={week} products={[plan]} sets={[]}/>);assert.match(html,/5-day package/);assert.match(html,/Mon, 14 Dec – Fri, 18 Dec/);
});
test('missing meals and malformed dates do not borrow a parent photo or crash',()=>{
 const invalid={...line,selection:{...line.selection,healthyLunchDate:'invalid'}};
 assert.equal(manualCartIdentity(invalid,[plan],[]).name,'Meal unavailable');assert.equal(manualCartIdentity(invalid,[plan],[]).photoUrl,undefined);
 assert.doesNotThrow(()=>renderToStaticMarkup(<ManualPosCartIdentity line={invalid} products={[plan]} sets={[]}/>));
});
test('all existing POS handlers, financial, delivery and permission code are byte-identical to approved Production',()=>{
 const current=readFileSync(new URL('./ManualPosOrders.tsx',import.meta.url),'utf8');
 const baseline=execFileSync('git',['show','b3d23a548ac57e22e1055552128efe2b6125da53:src/modules/store/ManualPosOrders.tsx'],{encoding:'utf8'});
 const strip=(source:string)=>source.replace("import ManualPosCartIdentity from './ManualPosCartIdentity';\n",'')
  .replace(/                  <legend className="font-bold">[\s\S]*?                  <\/legend>/,'')
  .replace(/^                    const displayMeal=.*\n/m,'')
  .replace('src={displayMeal?.photoUrl||product?.photoUrl||set?.photoUrl}/><span><b>{entry.quantity} × {displayMeal?.name||entry.name}', 'src={meal?.photoUrl||product?.photoUrl||set?.photoUrl}/><span><b>{entry.quantity} × {meal?.name||entry.name}');
 assert.equal(strip(current),strip(baseline));
});

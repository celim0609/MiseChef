import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ManualDiscountControl,{previewPosDiscount,manualDiscountDraft} from './ManualDiscountControl';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFunctions,httpsCallableFromURL} from 'firebase/functions';
import {applyManualDiscount,calculatePromotionPricing,calculatePosPricing,posPricingExpectation} from '../../../functions/storePromotionPricing.js';
import {customerActionMessage} from './customerCommunicationModel';
import {printCustomerReceipt,printCustomerInvoice} from './posWalkIn';
import {projectOrderSalesRecords} from '../business/dailySalesProjection';
import {calculateBusinessAccounting} from '../business/accounting';
import type {StoreOrder} from './types';
const items=[{productId:'food',productName:'Lunch',quantity:1,basePrice:20.01,lineTotal:20.01,selectedOptions:[]}];
const discount={type:'percentage' as const,value:12.5,reason:'Goodwill'};
test('exact RM13.58 fixed discount survives apply/edit/reapply through Firebase callable encoding',async()=>{
 const exactItems=[{productId:'lemon',productName:'Lemon baked chicken with garlic rice',basePrice:13.9,lineTotal:13.9,quantity:1}];
 const originalFetch=globalThis.fetch,app=initializeApp({projectId:'demo-discount-regression'},'discount-regression');
 const received:any[]=[];
 globalThis.fetch=async (_url,init)=>{
   const body=JSON.parse(String(init?.body));received.push(body.data);
   try {const pricing=calculatePosPricing({items:exactItems,discount:body.data.manualDiscount,authorized:true,uid:'owner'});
     return new Response(JSON.stringify({data:{totalMinor:Math.round(pricing.discountedMerchandiseTotal*100)+1010}}),{status:200});
   } catch(error) {return new Response(JSON.stringify({error:{status:'INVALID_ARGUMENT',message:(error as Error).message}}),{status:400});}
 };
 try {
   const call=httpsCallableFromURL<{manualDiscount:unknown},{totalMinor:number}>(getFunctions(app),'https://example.invalid/discount');
   // Reproduce the old re-edit shape: preview accepts it, callable sends null and backend rejects it.
   const old={type:'fixed_amount',value:13.58,reason:'',application:undefined};
   await assert.rejects(call({manualDiscount:old}),/positive discount/);
   assert.equal(received[0].manualDiscount.application,null);
   for(const reason of [undefined,'','x'.repeat(240)]){
     const saved={type:'fixed_amount' as const,value:13.58,...(reason===undefined?{}:{reason})};
     const reapplied=manualDiscountDraft(manualDiscountDraft(saved,0),0);
     assert.equal(Object.hasOwn(reapplied,'application'),false);
     assert.equal(previewPosDiscount(exactItems,reapplied,true).error,'');
     assert.equal((await call({manualDiscount:reapplied})).data.totalMinor,1042);
   }
   await assert.rejects(call({manualDiscount:manualDiscountDraft({type:'fixed_amount',value:13.58,reason:'x'.repeat(241)},0)}),/positive discount/);
   for(const application of ['keep','replace','stack'] as const)assert.equal(manualDiscountDraft({...discount,application},100).application,application);
   assert.equal(manualDiscountDraft(discount,100).application,'keep');
 }finally{globalThis.fetch=originalFetch;await deleteApp(app);}
});
const pricing=applyManualDiscount({items,pricing:calculatePromotionPricing({items}),discount,authorized:true,uid:'owner'});
const order={id:'discount',orderNumber:'MC-DISCOUNT',storeName:'Store',customerName:'QA',phone:'0164209116',currency:'MYR',orderSource:'pos',externalOrder:{source:'walk_in'},createdAt:'2026-11-25T01:00:00Z',total:24.51,totals:{...pricing,deliveryFee:7,grandTotal:24.51,currency:'MYR'},manualDiscountSnapshot:{...pricing.manualDiscountSnapshot,finalTotal:24.51},promotionSnapshot:pricing.promotionSnapshot,items,payment:{status:'paid',refundStatus:'none',refundedAmountMinor:0,amountMinor:2451},fulfilmentStatus:'Completed',completedAt:'2026-11-26T04:00:00Z',fulfilments:[{id:'daily',date:'2026-11-26',time:'12:00',method:'delivery',destination:{formattedAddress:'School gate'},allocations:[{itemIndex:0,quantity:1}]}],fulfilmentCompletion:{daily:{completedAt:'2026-11-26T04:00:00Z'}}} as unknown as StoreOrder;
test('discount preview uses backend cents math and validates quantity changes',()=>{
 const preview=previewPosDiscount(items,discount,true);assert.equal(preview.amountMinor,250);assert.equal(preview.manualAmountMinor,250);assert.equal(preview.error,'');
 assert.match(previewPosDiscount(items,discount,false).error,/Owner or Manager/);
 assert.match(previewPosDiscount(items,{type:'fixed_amount',value:21},true).error,/subtotal/);
});
test('inline discount controls are restricted and expose apply, edit, remove without popups',()=>{
 const props={items,authorized:true,onChange:()=>{}};
 assert.equal(renderToStaticMarkup(<ManualDiscountControl {...props} authorized={false}/>),'');
 assert.match(renderToStaticMarkup(<ManualDiscountControl {...props}/>),/Apply Discount/);
 const applied=renderToStaticMarkup(<ManualDiscountControl {...props} value={discount}/>);
 for(const label of ['Edit discount','Remove discount','12.5%','Goodwill'])assert.ok(applied.includes(label),label);
});
test('receipts and customer invoices show original subtotal, discount, delivery and payable without mutating order',()=>{
 const original=JSON.stringify(order),documents:string[]=[];
 const previous=globalThis.window;
 globalThis.window={open:()=>({document:{readyState:'complete',open(){},write(html:string){documents.push(html);},close(){}},focus(){},print(){}}),setTimeout(fn:()=>void){fn();}} as unknown as Window & typeof globalThis;
 try{
  printCustomerReceipt(order);printCustomerInvoice(order);
  assert.equal(documents.length,2);
  for(const html of documents)for(const label of ['Subtotal','MYR 20.01','Manual discount','MYR 2.50','Delivery fee','MYR 7.00','MYR 24.51'])assert.ok(html.includes(label),label);
  assert.ok(documents[1].includes('Customer invoice'));
  printCustomerInvoice({...order,payment:{...order.payment,status:'pending'}});assert.equal(documents.length,2);
  assert.equal(JSON.stringify(order),original);
 }finally{globalThis.window=previous;}
});
test('WhatsApp summary, Sales Records and financial report reconcile to saved discounted amount',()=>{
 const message=customerActionMessage(order,'confirm','','','Store');
 for(const value of ['20.01','2.50','7.00','24.51'])assert.ok(message.includes(value),value);
 const rows=projectOrderSalesRecords(order);assert.equal(rows.length,1);
 assert.equal(rows[0].grossMinor,2701);assert.equal(rows[0].discountMinor,250);assert.equal(rows[0].merchandiseMinor,1751);assert.equal(rows[0].deliveryMinor,700);assert.equal(rows[0].totalMinor,2451);
 const report=calculateBusinessAccounting({from:'2026-11-26',to:'2026-11-26',invoices:[],manualSales:[],storeOrders:[order],timeZone:'Asia/Kuala_Lumpur'});
 assert.equal(report.totalSales,24.51);
 assert.equal(report.salesRecords[0].discountMinor,250);
});
test('daily discount allocations and recognized sales reconcile across multiple fulfilment dates',()=>{
 const multi={...order,items:[{...items[0],productId:'weekly',productName:'Weekly Menu',quantity:1,lineTotal:30.01}],total:29.01,totals:{merchandiseSubtotal:30.01,discountTotal:1,discountedMerchandiseTotal:29.01,deliveryFee:0,grandTotal:29.01,currency:'MYR'},promotionSnapshot:{version:1,appliedPromotions:[],lineAdjustments:[{productId:'weekly',productName:'Weekly Menu',quantity:1,originalLineTotal:30.01,discountAmount:1,finalLineTotal:29.01}]},fulfilments:['2026-11-26','2026-11-27'].map((date,index)=>({id:`day${index}`,date,time:'12:00',method:'pickup',allocations:[{itemIndex:0,quantity:1}]})),fulfilmentCompletion:{day0:{completedAt:'2026-11-26T04:00:00Z'},day1:{completedAt:'2026-11-27T04:00:00Z'}}} as unknown as StoreOrder;
 const entries=projectOrderSalesRecords(multi);
 assert.equal(entries.reduce((sum,row)=>sum+row.discountMinor,0),100);
 assert.equal(entries.reduce((sum,row)=>sum+row.totalMinor,0),2901);
 assert.equal(entries.reduce((sum,row)=>sum+row.grossMinor,0),3001);
});
test('legacy receipts do not invent a zero delivery fee when the saved amount is unavailable',()=>{
 const documents:string[]=[],previous=globalThis.window;
 globalThis.window={open:()=>({document:{readyState:'complete',open(){},write(html:string){documents.push(html);},close(){}},focus(){},print(){}}),setTimeout(fn:()=>void){fn();}} as unknown as Window & typeof globalThis;
 try{printCustomerReceipt({...order,totals:undefined});assert.match(documents[0],/<span>Delivery fee<\/span><span>Not available<\/span>/);}finally{globalThis.window=previous;}
});

test('automatic and explicit manual choices reconcile frontend, documents, Sales Records and accounting',()=>{
 const now=new Date('2026-11-26T04:00:00Z');
 const promotion={id:'offer',storeId:'s',workspaceId:'s',name:'Lunch offer',active:true,type:'fixed_amount',fixedAmountOff:4,eligibleProductIds:['food'],minimumQuantity:0,minimumOrderAmount:0,startsAt:'2026-01-01',endsAt:null};
 for(const application of ['keep','replace','stack'] as const){
  const manual=application==='keep'?undefined:{type:'percentage' as const,value:10,application};
  const pricing=calculatePosPricing({items,promotions:[promotion],discount:manual,authorized:true,uid:'owner',now});
  const preview=previewPosDiscount(items,manual,true,[promotion as any],now);
  assert.deepEqual(preview.expectation,posPricingExpectation(pricing));assert.equal(preview.error,'');
  const total=Number((pricing.discountedMerchandiseTotal+7).toFixed(2));
  const saved={...order,total,totals:{...pricing,deliveryFee:7,grandTotal:total,currency:'MYR'},manualDiscountSnapshot:pricing.manualDiscountSnapshot,promotionSnapshot:pricing.promotionSnapshot,payment:{...order.payment,amountMinor:Math.round(total*100)}} as StoreOrder;
  const rows=projectOrderSalesRecords(saved);assert.equal(rows.reduce((n,r)=>n+r.totalMinor,0),Math.round(total*100));assert.equal(rows.reduce((n,r)=>n+r.discountMinor,0),Math.round(pricing.discountTotal*100));
  const report=calculateBusinessAccounting({from:'2026-11-26',to:'2026-11-26',invoices:[],manualSales:[],storeOrders:[saved],timeZone:'Asia/Kuala_Lumpur'});assert.equal(report.totalSales,total);
  const message=customerActionMessage(saved,'confirm','','','Store');for(const label of ['Automatic promotions','Manual discount',total.toFixed(2)])assert.ok(message.includes(label),label);
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {HttpsError} from 'firebase-functions/v2/https';
import {pricePromotionCodeForCallable} from './storePromotionCodes.js';
import {pricePromotionCode} from './promotionCodePricing.js';
import {calculatePromotionPricing} from './storePromotionPricing.js';
const items=Array.from({length:3},(_,i)=>({itemType:'product',productId:'meal',productName:'Meal',quantity:1,basePrice:13.9,unitPrice:13.9,lineTotal:13.9,serviceDate:`2026-12-0${i+7}`}));
const config={version:2,id:'code',code:'GG3DAY',active:true,membersOnly:false,percentageBps:2000,discountType:'fixed',fixedMinor:570,capMinor:100000,dailyLimit:1,totalLimit:null,startsAt:'2026-01-01T00:00:00Z',endsAt:null,minimumSubtotalMinor:4170,minimumQuantity:3,productIds:[],categories:[],requiredDates:['2026-12-07','2026-12-08','2026-12-09'],repeatPerBundle:true,allowAutomaticStacking:false,excludeAddOns:true};
const input={items,config,now:new Date('2026-12-04T04:00:00Z'),currency:'MYR',pricing:calculatePromotionPricing({items})};
test('incomplete GG3DAY returns actionable failed-precondition instead of INTERNAL',()=>{
 const incomplete={...input,items:items.map(i=>({...i,serviceDate:'2026-12-07'}))};
 assert.throws(()=>pricePromotionCodeForCallable(incomplete),error=>error instanceof HttpsError && error.code==='failed-precondition' && /complete eligible bundle.*every required date/.test(error.message));
});
test('callable mapping preserves the exact accepted price/snapshot and immutable inputs',()=>{
 const before=JSON.stringify(input);assert.deepEqual(pricePromotionCodeForCallable(input),pricePromotionCode(input));assert.equal(pricePromotionCodeForCallable(input).discountedMerchandiseTotal,36);assert.equal(JSON.stringify(input),before);
});
test('unexpected programming errors remain unexpected rather than masquerading as validation',()=>{
 assert.throws(()=>pricePromotionCodeForCallable({...input,items:null}),error=>!(error instanceof HttpsError));
});

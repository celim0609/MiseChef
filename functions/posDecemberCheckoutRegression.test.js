import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManualOrder} from './manualPosOrders.js';
import {calculatePosPricing} from './storePromotionPricing.js';
import {pricePromotionCode} from './promotionCodePricing.js';
const now=new Date('2026-12-23T13:32:00Z');
const name='Hong Kong-Style Glazed Chicken Rice Bowl';
const meals=Object.fromEntries(['mon','tue','wed','thu','fri'].map(day=>[day,{name,price:13.9,photoUrl:'/synthetic.svg'}]));
const plan={id:'plan',storeId:'s',workspaceId:'s',name:'Synthetic weekly plan',available:true,price:69.5,productType:'weekly_meal_plan',weeklyMenuVersion:2,optionGroupIds:[],weeklyWeeks:{week1:{startMonday:'2026-12-21',meals}}};
const checkout={store:{id:'s',workspaceId:'s',currency:'MYR',country:'MY'},products:[plan],sets:[],optionGroups:[]};
const input={workspaceId:'s',storeId:'s',source:'whatsapp',customerName:'Synthetic customer',posAddOrder:true,weeklyDayPos:true,lines:[{quantity:1,date:'2026-12-24',time:'13:30',method:'pickup',deliveryAddress:'',selection:{productId:'plan',healthyLunchPlanId:'plan',healthyLunchDate:'2026-12-24',selectedOptions:[]}}]};
const config={id:'synthetic-code',storeId:'s',code:'WELCOMECHAN2026',active:true,membersOnly:true,percentageBps:2500,capMinor:350,dailyLimit:1,totalLimit:30,startsAt:'2026-11-30T00:00:00Z',endsAt:'2026-12-31T23:59:59Z',revision:1};
const built=buildManualOrder(input,checkout,now,{owner:true});
test('reported cart date is the server fulfilment date until explicitly changed',()=>{
 assert.equal(built.fulfilments[0].date,'2026-12-24');assert.equal(built.fulfilments[0].time,'13:30');assert.equal(built.items[0].productName,name);assert.equal(built.total,13.9);
 const next=structuredClone(input);next.lines[0].date='2027-01-28';const updated=buildManualOrder(next,checkout,now,{owner:true});assert.equal(updated.fulfilments[0].date,'2027-01-28');assert.equal(updated.items[0].productName,name);assert.equal(updated.total,13.9);assert.equal(next.lines[0].selection.healthyLunchDate,'2026-12-24');
});
test('25 percent manual discount rounds to RM3.48 and leaves RM10.42',()=>{
 const priced=calculatePosPricing({items:built.items,promotions:[],discount:{type:'percentage',value:25},authorized:true,uid:'synthetic-owner',currency:'MYR',now});assert.equal(priced.manualDiscountTotal,3.48);assert.equal(priced.discountedMerchandiseTotal,10.42);
});
test('operator identity is not a verified customer; synthetic members-only code remains ineligible',()=>{
 const pricing=calculatePosPricing({items:built.items,promotions:[],authorized:true,uid:'synthetic-owner',currency:'MYR',now});assert.throws(()=>pricePromotionCode({items:built.items,pricing,config,memberUid:'',now,currency:'MYR'}),/registered member/);
});
test('eligible guest code cannot bypass the manual-discount stacking guard',()=>{
 const pricing=calculatePosPricing({items:built.items,promotions:[],discount:{type:'percentage',value:25},authorized:true,uid:'synthetic-owner',currency:'MYR',now});assert.throws(()=>pricePromotionCode({items:built.items,pricing,config:{...config,membersOnly:false},memberUid:'',now,currency:'MYR'}),/cannot stack/);
});
test('eligible code alone retains server cents and never reduces a delivery fee',()=>{
 const pricing=calculatePosPricing({items:built.items,promotions:[],authorized:true,uid:'synthetic-owner',currency:'MYR',now});const result=pricePromotionCode({items:built.items,pricing,config:{...config,membersOnly:false},memberUid:'',now,currency:'MYR'});assert.equal(result.promotionCodeSnapshot.discountMinor,348);assert.equal(result.promotionCodeSnapshot.finalMerchandiseMinor,1042);assert.equal(result.discountedMerchandiseTotal+5,15.42);
});

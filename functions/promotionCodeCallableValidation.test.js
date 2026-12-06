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

const welcome={id:'welcome',storeId:'s',code:'WELCOMECHAN2026',active:true,membersOnly:true,percentageBps:2500,capMinor:350,dailyLimit:1,totalLimit:30,redeemedCount:16,reservedCount:0,startsAt:'2026-11-30T02:52:00.000Z',endsAt:'2026-12-31T02:56:00.000Z',revision:9};
const exactItems=[{itemType:'product',productId:'prawn',productName:'Vietnam prawn noodle salad',quantity:1,basePrice:13.9,unitPrice:13.9,lineTotal:13.9,serviceDate:'2026-12-07'}];
const exact={items:exactItems,config:welcome,now:new Date('2026-12-06T11:46:18Z'),currency:'MYR',pricing:calculatePromotionPricing({items:exactItems})};
test('exact WELCOMECHAN2026 reproduction: guest/manual rejected, verified member receives RM3.48 with shared pricing',()=>{
 for(const memberUid of ['',undefined])assert.throws(()=>pricePromotionCodeForCallable({...exact,memberUid}),e=>e.code==='failed-precondition' && /registered member/.test(e.message));
 const member=pricePromotionCodeForCallable({...exact,memberUid:'verified-customer'});
 assert.deepEqual(member,pricePromotionCode({...exact,memberUid:'verified-customer'}));
 assert.equal(member.promotionCodeSnapshot.discountMinor,348);
 assert.equal(member.discountedMerchandiseTotal,10.42);
});
test('eligibility read maps guest, expired, disabled, wrong currency to validation without creating reservations',async()=>{
 const {readCheckoutCode,codeIndexId,verifiedPromotionMember}=await import('./storePromotionCodes.js');
 assert.equal(verifiedPromotionMember({uid:'anonymous',token:{firebase:{sign_in_provider:'anonymous'}}}),'');
 assert.equal(verifiedPromotionMember({uid:'customer',token:{firebase:{sign_in_provider:'password'}}}),'customer');
 for(const [config,memberUid,currency] of [[welcome,'','MYR'],[{...welcome,active:false},'customer','MYR'],[{...welcome,endsAt:'2026-12-01T00:00:00Z'},'customer','MYR'],[welcome,'customer','USD']]){
  const documents={[`storePromotionCodeIndex/${codeIndexId('s',welcome.code)}`]:{codeId:'welcome'},'storePromotionCodes/welcome':config};
  const before=JSON.stringify(documents);
  const db={collection:name=>({doc:id=>({get:async()=>({exists:!!documents[`${name}/${id}`],data:()=>documents[`${name}/${id}`]})})})};
  await assert.rejects(readCheckoutCode({db,storeId:'s',code:welcome.code,memberUid,currency,now:exact.now}),e=>e instanceof HttpsError && e.code==='failed-precondition' && e.message.startsWith('Promotion code:'));
  assert.equal(JSON.stringify(documents),before);
 }
});

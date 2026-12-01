import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeManualOrderSource, restoreManualOrderDraft, manualOrderPricingKey, savedManualDeliveryFee,manualOrderEditFlags} from './manualPosDraft.js';
test('saved ShopeeFood source and full draft restore without reselecting or losing add-ons/schedules',()=>{
 const draft={source:' ShopeeFood ',customerName:'Synthetic',phone:'',notes:'Keep',lines:[{date:'2026-12-02',time:'11:30',quantity:2,selection:{productId:'p',selectedOptions:[{optionId:'extra'}]},destination:{placeId:'synthetic'},deliveryArrangement:'store'}],manualDiscount:{type:'fixed_amount',value:5}};
 const order={manualOrder:{draft},totals:{deliveryFee:29.4}};
 const restored=restoreManualOrderDraft(order);
 assert.deepEqual(manualOrderEditFlags({manualOrder:{posAddOrder:true},weeklyDayPos:true}),{posAddOrder:true,weeklyDayPos:true});
 assert.equal(restored.source,'shopeefood');assert.deepEqual(restored.lines,draft.lines);assert.deepEqual(restored.manualDiscount,draft.manualDiscount);
 restored.lines[0].quantity=99;assert.equal(draft.lines[0].quantity,2);
 for(const [raw,canonical] of [['WhatsApp','whatsapp'],[' Walk-in ','walk_in'],['phone','phone'],['unknown','unknown']])assert.equal(normalizeManualOrderSource(raw),canonical);
 assert.equal(savedManualDeliveryFee(order),29.4);assert.equal(savedManualDeliveryFee({totals:{deliveryFee:0}}),0);
});
test('only metadata edits can keep the saved financial snapshot',()=>{
 const draft={source:'shopeefood',lines:[{quantity:2,date:'2026-12-02',time:'11:30',deliveryAddress:'Synthetic',selection:{productId:'p',selectedOptions:[{id:'extra'}]}}],manualDiscount:{type:'percentage',value:10}};
 const key=manualOrderPricingKey(draft);
 assert.equal(manualOrderPricingKey({...draft,source:'whatsapp',notes:'Updated',customerName:'Other'}),key);
 for(const patch of [{quantity:3},{date:'2026-12-03'},{time:'12:00'},{deliveryAddress:'Other'},{selection:{productId:'p',selectedOptions:[]}}]) assert.notEqual(manualOrderPricingKey({...draft,lines:[{...draft.lines[0],...patch}]}),key);
 assert.notEqual(manualOrderPricingKey({...draft,manualDiscount:{type:'percentage',value:20}}),key);
 assert.notEqual(manualOrderPricingKey({...draft,deliveryFeeOverride:{amount:1,reason:'Changed'}}),key);
});

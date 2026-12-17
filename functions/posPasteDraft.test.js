import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPastedDeliveryLine,pastedDeliveryFees} from './posPasteDraft.js';
test('Paste Order requires explicit resolution of ambiguous delivery while preserving dates, addresses and zero fees',()=>{
 const extracted={method:'delivery',date:'2026-12-14',time:'12:00',address:'Synthetic school',deliveryFee:0};
 const reviewed=reviewPastedDeliveryLine(extracted);assert.equal(reviewed.method,'');assert.equal(reviewed.extractedMethod,'delivery');assert.equal(reviewed.date,extracted.date);assert.equal(reviewed.time,extracted.time);assert.equal(reviewed.address,extracted.address);assert.equal(reviewed.deliveryFee,0);assert.equal(extracted.method,'delivery');
 assert.equal(reviewPastedDeliveryLine({...extracted,method:'customer_delivery'}).method,'delivery');assert.equal(reviewPastedDeliveryLine({...extracted,method:'store_delivery'}).method,'store_delivery');
});
test('Paste Order retains order-level fees once for review without distributing them across multiple meals or dates',()=>{
 const preview={deliveryFee:5,lines:[{deliveryFee:0,date:'2026-12-14',time:'12:00',address:'A'},{deliveryFee:null,date:'2026-12-17',time:'12:00',address:'A'},{deliveryFee:3,date:'2026-12-18',time:'18:00',address:'B'}]};
 assert.deepEqual(pastedDeliveryFees(preview),[{amount:5,scope:'order'},{amount:0,date:'2026-12-14',time:'12:00',address:'A',scope:'trip'},{amount:3,date:'2026-12-18',time:'18:00',address:'B',scope:'trip'}]);assert.deepEqual(pastedDeliveryFees({deliveryFee:null,lines:[{}]}),[]);
});

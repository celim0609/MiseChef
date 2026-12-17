import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {assertProviderTripEligibility,tripOperationalOrder} from './providerTripEligibility.js';
const entry={id:'a',date:'2026-12-17',time:'12:00',method:'delivery',deliveryArrangement:'store'};
const order={payment:{status:'paid'},fulfilmentStatus:'New',fulfilmentOperations:{a:{kitchenStatus:'Ready'}},delivery:{environment:'sandbox'},bookingTimeZone:'Asia/Kuala_Lumpur'};
const provider={environment:'sandbox'},now=Date.parse('2026-12-17T05:00:00Z');
test('Manual Order status is neither a grant nor denial; trip state and configured timezone govern eligibility',()=>{
 for(const manualOrder of [undefined,{revision:1}]){
  assert.throws(()=>assertProviderTripEligibility({...order,manualOrder},entry,provider,now),/future/);
  assert.equal(assertProviderTripEligibility({...order,manualOrder,bookingTimeZone:'America/New_York'},entry,provider,now).timeZone,'America/New_York');
 }
 for(const patch of [{method:'pickup'},{deliveryArrangement:'customer'},{deliveryArrangement:'unresolved'}])assert.throws(()=>assertProviderTripEligibility(order,{...entry,...patch},provider,now));
});
test('per-trip state, audit exclusion, environment and review flags fail closed',()=>{
 for(const patch of [{payment:{status:'pending'}},{payment:{status:'paid',curlecEnvironment:'test'}},{deletedAt:'synthetic'},{recordType:'pos_historical_audit'},{groupDelivery:{}},{fulfilmentStatus:'Cancelled'},{fulfilmentCompletion:{a:{}}},{fulfilmentOperations:{a:{kitchenStatus:'Preparing'}}},{deliveryFeeReviewRequired:true},{delivery:{environment:'production'}}])assert.throws(()=>assertProviderTripEligibility({...order,bookingTimeZone:'America/New_York',...patch},entry,provider,now));
});
test('saved booking context supports recovery without consulting changed current pickup settings',()=>{
 const context={environment:'sandbox',pickup:{address:'Original'},quote:{serviceType:'MOTORCYCLE'},timeZone:'Asia/Kuala_Lumpur'};
 const raw={workspaceId:'s',fulfilmentOperations:{a:{bookingContext:context}}},store={workspaceId:'other',currency:'MYR',delivery:{enabled:false}};
 assert.equal(tripOperationalOrder(raw,entry,store,true).delivery.pickup.address,'Original');
 assert.throws(()=>tripOperationalOrder(raw,entry,store,false),/not configured/);
 assert.equal(raw.delivery,undefined);
});

test('existing accepted Buffer and Maximum Extra Cost formula remains byte-for-byte unchanged',()=>{const source=readFileSync(new URL('./storeManualDelivery.js',import.meta.url),'utf8'),formula=source.slice(source.indexOf('const bookingPricing'),source.indexOf('const fingerprint'));assert.equal(createHash('sha256').update(formula).digest('hex'),'54b5a9eb8109fe6e4b85958950f6a7771d73d57ec497a137dd61cd102ff23238');});

test('legacy paid pickup and firstQuote service context are never replaced by current Store settings',()=>{const raw={workspaceId:'s',delivery:{environment:'sandbox',pickup:{address:'Saved kitchen'}},deliveryPricingSnapshot:{firstQuote:{serviceType:'MOTORCYCLE'}}};const result=tripOperationalOrder(raw,entry,{workspaceId:'other',delivery:{enabled:false}});assert.equal(result.delivery,raw.delivery);assert.equal(result.delivery.pickup.address,'Saved kitchen');});

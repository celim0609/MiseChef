import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,financial,line,date} from './fixtures/providerTripFixture.mjs';
import {previewMerchantDelivery,confirmMerchantDelivery,reconcileMerchantDelivery} from '../functions/storeManualDelivery.js';
import {dispatchFulfilmentDelivery,refreshFulfilmentDelivery,cancelFulfilmentDelivery} from '../functions/storeDelivery.js';
const confirm=(f,p,args={})=>confirmMerchantDelivery({...f.args,...args,previewId:p.id,confirmed:true});

test('future Manual POS Store trip with explicit zero customer charge quotes and confirms once under concurrency',async()=>{
 const f=await fixture();try{const before=financial(await f.read());const p=await previewMerchantDelivery(f.args);assert.equal(p.customerDeliveryFee,0);assert.equal(p.estimatedCost,5);assert.equal(p.estimatedStoreBalance,-5);assert.equal(p.timeZone,'Asia/Kuala_Lumpur');assert.equal(f.submissions.length,0);await assert.rejects(confirmMerchantDelivery({...f.args,previewId:p.id}),/explicitly confirm/);await assert.rejects(dispatchFulfilmentDelivery(f.args),/explicitly confirm/);
 await Promise.all(Array.from({length:5},()=>confirm(f,p)));await confirm(f,p);assert.equal(f.submissions.length,1);assert.equal(financial(await f.read()),before);assert.equal((await f.read()).fulfilmentOperations[f.args.fulfilmentId].dispatch.status,'created');
 }finally{await f.close();}
});

test('pickup, customer-arranged, past and elapsed slots reject before any operational provider call',async()=>{
 for(const patch of [{method:'pickup'},{deliveryArrangement:'customer'},{date:date(-2)},{date:date(0),time:'00:00'}]){const f=await fixture([line(patch)]);try{const before=financial(await f.read());await assert.rejects(previewMerchantDelivery(f.args));await assert.rejects(confirmMerchantDelivery({...f.args,previewId:'forged',confirmed:true}));assert.equal(f.requests.length,0);assert.equal(f.submissions.length,0);assert.equal(financial(await f.read()),before);}finally{await f.close();}}
});

test('mixed weekly trips retain independent routes, sessions and partial-success state without changing financial acceptance',async()=>{
 const f=await fixture([line({date:date(-2)}),line({date:date(0),time:'00:00'}),line({deliverySession:'morning'}),line({time:'18:00',deliverySession:'evening',deliveryAddress:'Other synthetic school',destination:{formattedAddress:'Other synthetic school',latitude:'3.3',longitude:'101.3'}}),line({time:'18:00',deliverySession:'late-same-address'})]);
 try{const original=financial(await f.read());for(const index of [0,1])await assert.rejects(previewMerchantDelivery({...f.args,fulfilmentId:f.order.fulfilments[index].id}));
 const a={fulfilmentId:f.order.fulfilments[2].id},b={fulfilmentId:f.order.fulfilments[3].id};const pa=await previewMerchantDelivery({...f.args,...a});await confirm(f,pa,a);const pb=await previewMerchantDelivery({...f.args,...b});f.setTimeout(true);await assert.rejects(confirm(f,pb,b),/timeout/);let order=await f.read();assert.equal(order.fulfilmentOperations[a.fulfilmentId].dispatch.status,'created');assert.equal(order.fulfilmentOperations[b.fulfilmentId].dispatch.status,'outcome_unknown');await confirm(f,pb,b);await assert.rejects(previewMerchantDelivery({...f.args,...b}),/locked/);assert.equal(f.submissions.length,2);const c={fulfilmentId:f.order.fulfilments[4].id};f.setTimeout(false);const pc=await previewMerchantDelivery({...f.args,...c});await confirm(f,pc,c);order=await f.read();assert.equal(order.fulfilmentOperations[c.fulfilmentId].dispatch.status,'created');assert.equal(order.fulfilmentOperations[b.fulfilmentId].dispatch.status,'outcome_unknown');assert.equal(f.submissions.length,3);assert.equal(financial(order),original);assert.notEqual(order.fulfilments[2].tripId,order.fulfilments[4].tripId);assert.equal(pa.dropoffAddress,'Synthetic school');assert.equal(pb.dropoffAddress,'Other synthetic school');assert.notEqual(order.fulfilments[2].tripId,order.fulfilments[3].tripId);
 }finally{await f.close();}
});

test('Owner/Manager authority is checked for quotes, confirmation and again immediately before submission',async()=>{
 const f=await fixture();try{await assert.rejects(previewMerchantDelivery({...f.args,uid:'stranger'}),e=>e.code==='permission-denied');assert.equal(f.requests.length,0);const manager=f.id+'-manager',member=f.db.doc('workspaceMembers/'+f.id+'_'+manager);await member.set({workspaceId:f.id,userId:manager,status:'Active',role:'Manager'});const args={...f.args,uid:manager},p=await previewMerchantDelivery(args);
 const proxy=new Proxy(f.db,{get(target,key){if(key==='runTransaction')return async handler=>{const result=await target.runTransaction(handler);if(result?.attempt)await member.update({status:'Inactive'});return result;};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
 await assert.rejects(confirmMerchantDelivery({...args,db:proxy,previewId:p.id,confirmed:true}),e=>e.code==='permission-denied');assert.equal(f.submissions.length,0);assert.equal((await f.read()).fulfilmentOperations[f.args.fulfilmentId].dispatch.status,'failed');
 }finally{await f.close();}
});

test('expiry, changed provider route, changed trip details and accepted revision invalidate operational quotes',async()=>{
 for(const change of ['expiry','route','trip','revision']){const f=await fixture();try{const p=await previewMerchantDelivery(f.args);if(change==='expiry')await f.ref.update({['fulfilmentOperations.'+f.args.fulfilmentId+'.bookingPreview.expiresAt']:'2000-01-01'});if(change==='route')f.quotes.get(p.quotationId).stops[1].coordinates.lat='4.5';if(change==='trip'){const days=structuredClone(f.order.fulfilments);days[0].time='13:00';await f.ref.update({fulfilments:days});}if(change==='revision')await f.ref.update({'manualOrder.revision':2,'deliveryPricingSnapshot.revision':2});await assert.rejects(confirm(f,p));assert.equal(f.submissions.length,0);}finally{await f.close();}}
});

test('saved Buffer and Maximum Extra Cost formula accepts the boundary and blocks one cent over without repricing',async()=>{
 for(const [fee,blocked]of [[12,false],[12.01,true]]){const f=await fixture([line()],true);try{const before=financial(await f.read());f.setFee(fee);const p=await previewMerchantDelivery(f.args);assert.equal(p.customerDeliveryFee,7);assert.equal(p.maximumExtraCost,5);assert.equal(p.limitExceeded,blocked);if(blocked)await assert.rejects(confirm(f,p),/Maximum Extra Cost/);else await confirm(f,p);assert.equal(f.submissions.length,blocked?0:1);assert.equal(financial(await f.read()),before);}finally{await f.close();}}
});

test('requotes remain operational and cancellation/recovery use saved context even after Store settings change',async()=>{
 const f=await fixture();try{const before=financial(await f.read()),old=await previewMerchantDelivery(f.args);f.setFee(8);const fresh=await previewMerchantDelivery(f.args);await assert.rejects(confirm(f,old),/changed/);await confirm(f,fresh);assert.equal(financial(await f.read()),before);await f.db.doc('stores/'+f.id).update({'delivery.enabled':false,'delivery.environment':'production'});await refreshFulfilmentDelivery(f.args);await cancelFulfilmentDelivery(f.args);const order=await f.read();assert.equal(order.fulfilmentOperations[f.args.fulfilmentId].dispatch.status,'provider_terminal');assert.equal(financial(order),before);assert.equal(f.submissions.length,1);
 }finally{await f.close();}
});

test('uncertain submission remains locked and reconciliation never creates a replacement booking',async()=>{
 const f=await fixture();try{const before=financial(await f.read()),p=await previewMerchantDelivery(f.args);f.setTimeout(true);await assert.rejects(confirm(f,p),/timeout/);await assert.rejects(reconcileMerchantDelivery(f.args),/No booking ID/);await confirm(f,p);await assert.rejects(previewMerchantDelivery(f.args),/locked/);assert.equal(f.submissions.length,1);assert.equal(financial(await f.read()),before);}finally{await f.close();}
});


test('current-day future slots use the configured Store timezone and disabled or wrong environments cannot quote',async()=>{
 const soon=new Date(Date.now()+120000),local=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur'}).format(soon),time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(soon);
 const f=await fixture([line({date:local,time})]);try{const p=await previewMerchantDelivery(f.args);assert.equal(p.scheduledPickupAt,new Date(`${local}T${time}:00+08:00`).toISOString());await confirm(f,p);assert.equal(f.submissions.length,1);}finally{await f.close();}
 for(const patch of [{'delivery.enabled':false},{'delivery.environment':'production'}]){const f=await fixture();try{await f.db.doc('stores/'+f.id).update(patch);await assert.rejects(previewMerchantDelivery(f.args));assert.equal(f.requests.length,0);assert.equal(f.submissions.length,0);}finally{await f.close();}}
});

test('provider submission rechecks payment, details and schedule after the transactional claim',async()=>{
 for(const change of ['payment','details','time']){const f=await fixture();try{const p=await previewMerchantDelivery(f.args);
 const proxy=new Proxy(f.db,{get(target,key){if(key==='runTransaction')return async handler=>{const result=await target.runTransaction(handler);if(result?.attempt){if(change==='payment')await f.ref.update({'payment.status':'pending'});else{const days=structuredClone(f.order.fulfilments);if(change==='details')days[0].destination.latitude='3.4';else {days[0].date=date(0);days[0].time='00:00';}await f.ref.update({fulfilments:days});}}return result;};const value=target[key];return typeof value==='function'?value.bind(target):value;}});
 await assert.rejects(confirmMerchantDelivery({...f.args,db:proxy,previewId:p.id,confirmed:true}));assert.equal(f.submissions.length,0);assert.equal((await f.read()).fulfilmentOperations[f.args.fulfilmentId].dispatch.status,'failed');
 }finally{await f.close();}}
});

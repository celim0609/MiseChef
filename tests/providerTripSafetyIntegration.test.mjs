import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {initializeApp,deleteApp} from '../functions/node_modules/firebase-admin/lib/esm/app/index.js';
import {getFirestore} from '../functions/node_modules/firebase-admin/lib/esm/firestore/index.js';
import {saveManualPosOrder,confirmManualPosPayment,buildManualOrder,manualDeliveryInput} from '../functions/manualPosOrders.js';
import {copyCustomerCharge} from '../functions/posTripCharges.js';
import {createPosDeliveryQuote} from '../functions/posDeliveryQuotes.js';
import {assertOperator} from '../functions/externalPosOrders.js';
import {loadStoreCheckoutData} from '../functions/storePayments.js';
import {previewMerchantDelivery,confirmMerchantDelivery,reconcileMerchantDelivery} from '../functions/storeManualDelivery.js';
import {dispatchFulfilmentDelivery,refreshFulfilmentDelivery,cancelFulfilmentDelivery} from '../functions/storeDelivery.js';
const date=offset=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur'}).format(new Date(Date.now()+offset*86400000));
const line=(patch={})=>({custom:{name:'Synthetic meal',unitPrice:10},quantity:2,date:date(3),time:'12:00',method:'delivery',deliveryArrangement:'store',deliveryAddress:'Synthetic school',destination:{formattedAddress:'Synthetic school',latitude:'3.2',longitude:'101.2',placeId:'synthetic-school'},...patch});
const financial=order=>JSON.stringify(Object.fromEntries(['total','totals','payment','deliveryPricingSnapshot','manualOrder','items','fulfilments'].map(k=>[k,order[k]])));
async function fixture(lines=[line()],quoted=false){
 assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
 const id='trip-c-'+randomUUID(),app=initializeApp({projectId:'demo-misechef-store-payment-rules'},id),db=getFirestore(app),uid=id+'-owner';
 const quotes=new Map(),requests=[],submissions=[],cancelled=new Set();let fee=5,timeout=false;
 const provider={environment:'sandbox',async createQuote(request){requests.push(request);const q={quotationId:'synthetic-q-'+randomUUID(),expiresAt:new Date(Date.now()+300000).toISOString(),serviceType:request.data.serviceType,priceBreakdown:{total:fee,currency:'MYR'},stops:request.data.stops.map((stop,i)=>({...stop,stopId:'synthetic-stop-'+i}))};quotes.set(q.quotationId,q);return structuredClone(q);},async retrieveQuote({quotationId}){return structuredClone(quotes.get(quotationId));},async createOrder(request){submissions.push(request);if(timeout)throw Error('synthetic provider timeout');return {orderId:'synthetic-provider-'+request.data.metadata.misechefFulfilmentId,status:'ASSIGNING_DRIVER',quotationId:request.data.quotationId,priceBreakdown:{total:fee,currency:'MYR'}};},async retrieveOrder({orderId}){return {orderId,status:cancelled.has(orderId)?'CANCELED':'ON_GOING',priceBreakdown:{total:fee,currency:'MYR'}};},async cancelOrder({orderId}){cancelled.add(orderId);}};
 await db.doc('workspaces/'+id).set({ownerId:uid,subscriptionPlan:'professional',subscriptionStatus:'active'});
 await db.doc('stores/'+id).set({workspaceId:id,slug:id,name:'Synthetic',currency:'MYR',country:'MY',timeZone:'Asia/Kuala_Lumpur',delivery:{enabled:true,provider:'lalamove',market:'MY',environment:'sandbox',serviceType:'MOTORCYCLE',pickup:{address:'Synthetic kitchen',latitude:'3.1',longitude:'101.1',contactName:'Synthetic sender',contactPhoneE164:'+60123456789'},fixedDeliveryBuffer:{enabled:true,amountMinor:200,maximumExtraCostMinor:500}}});
 const base={workspaceId:id,storeId:id,slug:id,source:'whatsapp',customerName:'Synthetic customer',phone:'+60123456789',lines};
 let charges=copyCustomerCharge(0,lines);
 if(quoted){const q=await createPosDeliveryQuote({db,uid,input:{...base,manualPos:true},provider,authorize:assertOperator,loadCheckout:loadStoreCheckoutData,buildItems:buildManualOrder,normalizeInput:manualDeliveryInput,resolvePlace:async()=>({latitude:3.2,longitude:101.2})});charges=copyCustomerCharge(700,lines).map(c=>({...c,source:'quoted',quoteSnapshotId:q.id}));}
 const saved=await saveManualPosOrder({db,uid,input:{...base,tripCharges:charges,requestId:randomUUID()},isolatedTripCharges:true}),ref=db.doc('storeOrders/'+saved.orderId);let order=(await ref.get()).data();
 await confirmManualPosPayment({db,uid,input:{orderId:ref.id,expectedRevision:1,amountMinor:order.payment.amountMinor,received:true,method:'cash',reference:'synthetic'}});
 const ready=Object.fromEntries(order.fulfilments.map(day=>['fulfilmentOperations.'+day.id,{kitchenStatus:'Ready'}]));await ref.update(ready);order=(await ref.get()).data();
 const args={db,provider,uid,orderId:ref.id,fulfilmentId:order.fulfilments[0].id};
 return {app,db,id,uid,ref,provider,args,order,quotes,requests,submissions,setFee:value=>{fee=value;},setTimeout:value=>{timeout=value;},read:async()=>(await ref.get()).data(),close:()=>deleteApp(app)};
}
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
 const f=await fixture([line({date:date(-2)}),line({date:date(0),time:'00:00'}),line({deliverySession:'morning'}),line({time:'18:00',deliverySession:'evening',deliveryAddress:'Other synthetic school',destination:{formattedAddress:'Other synthetic school',latitude:'3.3',longitude:'101.3'}})]);
 try{const original=financial(await f.read());for(const index of [0,1])await assert.rejects(previewMerchantDelivery({...f.args,fulfilmentId:f.order.fulfilments[index].id}));
 const a={fulfilmentId:f.order.fulfilments[2].id},b={fulfilmentId:f.order.fulfilments[3].id};const pa=await previewMerchantDelivery({...f.args,...a});await confirm(f,pa,a);const pb=await previewMerchantDelivery({...f.args,...b});f.setTimeout(true);await assert.rejects(confirm(f,pb,b),/timeout/);let order=await f.read();assert.equal(order.fulfilmentOperations[a.fulfilmentId].dispatch.status,'created');assert.equal(order.fulfilmentOperations[b.fulfilmentId].dispatch.status,'outcome_unknown');await confirm(f,pb,b);await assert.rejects(previewMerchantDelivery({...f.args,...b}),/locked/);assert.equal(f.submissions.length,2);assert.equal(financial(order),original);assert.equal(pa.dropoffAddress,'Synthetic school');assert.equal(pb.dropoffAddress,'Other synthetic school');assert.notEqual(order.fulfilments[2].tripId,order.fulfilments[3].tripId);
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

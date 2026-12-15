import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import { createPosDeliveryQuote, resolvePosDeliveryCharge } from './posDeliveryQuotes.js';
const now=new Date('2026-11-04T04:00:00Z');
const checkout={store:{id:'s',workspaceId:'s',currency:'MYR',pickupLocations:[{id:'loc',name:'Counter',address:'Store'}],delivery:{enabled:true,provider:'lalamove',market:'MY',environment:'sandbox',serviceType:'MOTORCYCLE',pickup:{address:'Store',latitude:'4.6',longitude:'101.1'},freeDelivery:{enabled:false}}},products:[{id:'p',storeId:'s',workspaceId:'s',name:'Meal',available:true,price:12,optionGroupIds:[]}],sets:[],optionGroups:[]};
const input={slug:'store',storeId:'s',workspaceId:'s',fulfilmentMethod:'delivery',fulfilmentDate:'2026-11-05',fulfilmentTime:'12:00',deliveryAddress:'Corrected unit 1',destination:{formattedAddress:'Corrected unit 1',placeId:'my-place',latitude:'99',longitude:'0'},selections:[{productId:'p',quantity:2,selectedOptions:[]}]};
function fixture(){
 const docs=new Map(), requests=[];
 const db={collection:()=>({doc:id=>({create:async value=>docs.set(id,value),id})})};
 const transaction={get:async ref=>({data:()=>docs.get(ref.id)})};
 const provider={environment:'sandbox',createQuote:async request=>{requests.push(request);return {quotationId:`quote-${requests.length}`,expiresAt:'2026-11-04T04:10:00Z',priceBreakdown:{total:'9.50',currency:'MYR'},serviceType:'MOTORCYCLE',stops:[]};},createOrder:()=>{throw new Error('Booking must never be invoked');}};
 const args={db,uid:'manager',input,provider,authorize:async()=>true,loadCheckout:async()=>checkout,resolvePlace:async()=>({latitude:4.61,longitude:101.11}),now};
 return {args,docs,requests,transaction};
}
test('authenticated quote-only POS resolves server pins, preserves corrected address and uses the chosen MYT schedule',async()=>{
 const f=fixture(),q=await createPosDeliveryQuote(f.args);
 assert.equal(q.customerDeliveryFee,9.5);assert.equal(q.providerDeliveryFee,9.5);
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].data.scheduleAt,'2026-11-05T04:00:00.000Z');
 assert.deepEqual(f.requests[0].data.stops[1],{address:'Corrected unit 1',coordinates:{lat:'4.61',lng:'101.11'}});
 const saved=f.docs.get(q.id);assert.equal(saved.uid,'manager');assert.equal(saved.purpose,'pos_estimate_only');
 const built={items:[{productId:'p'}]};
 await assert.rejects(resolvePosDeliveryCharge({db:f.args.db,transaction:f.transaction,input:{...input,posDeliveryQuoteId:q.id},checkout,built,uid:'manager',fullAccess:true,now}),/changed/);
});
test('past schedules never block POS recording but cannot request a provider quotation',async()=>{
 const f=fixture();
 const quote = await createPosDeliveryQuote({...f.args,input:{...input,fulfilmentDate:'2020-01-01'}});
 assert.equal(quote.customerDeliveryFee,0); assert.deepEqual(quote.days,[]);
 assert.equal(f.requests.length,0);
 const charge=await resolvePosDeliveryCharge({db:f.args.db,transaction:f.transaction,input:{...input,deliveryFeeOverride:{amount:5,reason:'Historical delivery; quotation unavailable'}},checkout,uid:'manager',fullAccess:true,now});
 assert.equal(charge.fee,5);assert.equal(charge.snapshot.providerDeliveryFee,null);
});
test('manual fee is role-scoped, exact cents, bounded and audited',async()=>{
 const f=fixture();
 const args={db:f.args.db,transaction:f.transaction,input:{...input,deliveryFeeOverride:{amount:5,reason:'Provider unavailable'}},checkout,uid:'chef',fullAccess:false,now};
 await assert.rejects(resolvePosDeliveryCharge(args),e=>e.code==='permission-denied');
 for(const amount of [-1,1.234,Infinity,'5',100001]) await assert.rejects(resolvePosDeliveryCharge({...args,fullAccess:true,input:{...args.input,deliveryFeeOverride:{amount,reason:'Unavailable'}}}));
 for(const override of [{amount:5},{amount:5,reason:''}]) { const result=await resolvePosDeliveryCharge({...args,fullAccess:true,input:{...args.input,deliveryFeeOverride:override}});assert.equal(result.fee,5);assert.equal(result.snapshot.authorizedBy,'chef');assert.equal(result.snapshot.reason,undefined); }
});
test('quote access rejects unauthenticated, cross-workspace and revoked roles before any provider call',async()=>{
 for(const override of [{uid:''},{input:{...input,workspaceId:'other'}},{authorize:async()=>{throw new Error('role revoked');}}]){
  const f=fixture();await assert.rejects(createPosDeliveryQuote({...f.args,...override}));assert.equal(f.requests.length,0);
 }
});
test('multi-date addresses get distinct provider quotations and existing free delivery policy applies to each allocation',async()=>{
 const f=fixture();
 const request={...input,selections:[...input.selections,{...input.selections[0],quantity:1}],lineSchedules:[{date:'2026-11-05',time:'12:00'},{date:'2026-11-06',time:'13:00'}],deliveryDestinations:{'2026-11-06':{placeId:'second',formattedAddress:'Different destination'}}};
 const config={...checkout,store:{...checkout.store,delivery:{...checkout.store.delivery,freeDelivery:{enabled:true,distanceThresholdKm:20,minimumSubtotalWithin:20,minimumSubtotalBeyond:100}}}};
 const q=await createPosDeliveryQuote({...f.args,input:request,loadCheckout:async()=>config});
 assert.equal(f.requests.length,2);assert.equal(f.requests[1].data.stops[1].address,'Different destination');
 assert.equal(q.providerDeliveryFee,19);assert.equal(q.customerDeliveryFee,9.5);assert.equal(q.days[0].freeDeliveryApplied,true);assert.equal(q.days[1].freeDeliveryApplied,false);
 const {buildExternalOrderItems}=await import('./externalPosOrderModel.js');
 const built=buildExternalOrderItems(request,config,now,{owner:true});
 const charge=await resolvePosDeliveryCharge({db:f.args.db,transaction:f.transaction,
   input:{...request,posDeliveryQuoteId:q.id},checkout:config,built,uid:'manager',fullAccess:true,now});
 assert.equal(charge.fee,9.5);
 assert.deepEqual(charge.snapshot.days.map(({date,customerDeliveryFee})=>({date,customerDeliveryFee})),[
   {date:'2026-11-05',customerDeliveryFee:0},{date:'2026-11-06',customerDeliveryFee:9.5}
 ]);
});

test('saved quotes validate exact canonical items, schedule, destination, policy, operator and expiry at checkout',async()=>{
 const {buildExternalOrderItems}=await import('./externalPosOrderModel.js');
 const f=fixture(),q=await createPosDeliveryQuote(f.args);
 const built=buildExternalOrderItems(input,checkout,now,{owner:true});
 const args={db:f.args.db,transaction:f.transaction,input:{...input,posDeliveryQuoteId:q.id},checkout,built,uid:'manager',fullAccess:true,now};
 const charge=await resolvePosDeliveryCharge(args);assert.equal(charge.fee,9.5);assert.equal(charge.snapshot.providerDeliveryFee,9.5);
 for(const override of [
  {uid:'other'}, {now:new Date('2026-11-04T04:09:56Z')},
  {input:{...args.input,destination:{...input.destination,formattedAddress:'Changed address'}}},
  {built:{...built,items:built.items.map(i=>({...i,quantity:3}))}},
  {checkout:{...checkout,store:{...checkout.store,delivery:{...checkout.store.delivery,serviceType:'CAR'}}}},
 ])await assert.rejects(resolvePosDeliveryCharge({...args,...override}),/expired|changed/);
});

test('explicit same-date sessions get separate quotes and fees; provider failures never create a booking or snapshot',async()=>{
 const f=fixture();
 const request={...input,selections:[input.selections[0],input.selections[0]],lineSchedules:[{date:'2026-11-05',time:'12:00',deliverySession:'lunch'},{date:'2026-11-05',time:'13:00',deliverySession:'dinner'}]};
 const q=await createPosDeliveryQuote({...f.args,input:request});assert.equal(f.requests.length,2);assert.equal(q.customerDeliveryFee,19);
 const failed=fixture();await assert.rejects(createPosDeliveryQuote({...failed.args,provider:{...failed.args.provider,createQuote:async()=>{throw new Error('Provider unavailable');}}}),/unavailable/);assert.equal(failed.docs.size,0);
});

test('Manual Order reuses quote-only pricing for store delivery and excludes pickup/customer-arranged items', async () => {
 const {buildManualOrder, manualDeliveryInput} = await import('./manualPosOrders.js');
 const f=fixture();
 const lines = [
  {selection:{productId:'p',selectedOptions:[]},quantity:1,date:'2026-11-05',time:'12:00',method:'delivery',deliveryArrangement:'store',deliveryAddress:'Unit 1',destination:{placeId:'my-place',latitude:'99',longitude:'0'},notes:''},
  {custom:{name:'Pickup catering',unitPrice:500},quantity:1,date:'2026-11-06',time:'12:00',method:'pickup',deliveryAddress:'',notes:''},
  {custom:{name:'Own driver',unitPrice:500},quantity:1,date:'2026-11-07',time:'12:00',method:'delivery',deliveryAddress:'Own address',notes:''}
 ];
 const request={...input,selections:undefined,manualPos:true,source:'whatsapp',customerName:'QA',lines};
 const config={...checkout,store:{...checkout.store,delivery:{...checkout.store.delivery,freeDelivery:{enabled:true,distanceThresholdKm:20,minimumSubtotalWithin:20,minimumSubtotalBeyond:100}}}};
 const q=await createPosDeliveryQuote({...f.args,input:request,loadCheckout:async()=>config,buildItems:buildManualOrder,normalizeInput:manualDeliveryInput});
 assert.equal(f.requests.length,1); assert.equal(q.customerDeliveryFee,9.5);
 const normalized=manualDeliveryInput({...request,posDeliveryQuoteId:q.id},config.products);
 const built=buildManualOrder(request,config,now,{owner:true});
 const args={db:f.args.db,transaction:f.transaction,input:normalized,checkout:config,built,uid:'manager',fullAccess:true,now};
 assert.equal((await resolvePosDeliveryCharge(args)).fee,9.5);
 await assert.rejects(resolvePosDeliveryCharge({...args,now:new Date('2026-11-04T04:10:00Z')}),/expired/);
 await assert.rejects(resolvePosDeliveryCharge({...args,built:{...built,total:1,items:built.items.map(i=>({...i,quantity:10}))}}),/changed/);
 assert.equal(f.requests[0].data.stops[1].coordinates.lat,'4.61');
});

test('quoted POS and manual overrides preserve distinct raw and final amounts with the fixed buffer', async () => {
 const { buildExternalOrderItems } = await import('./externalPosOrderModel.js');
 const f = fixture();
 const store = { ...checkout.store, delivery: { ...checkout.store.delivery, fixedDeliveryBuffer: { enabled: true, amountMinor: 300, maximumExtraCostMinor: 500 } } };
 const config = { ...checkout, store };
 const q = await createPosDeliveryQuote({ ...f.args, loadCheckout: async () => config });
 assert.equal(q.customerDeliveryFee, 12.5);
 assert.equal(q.providerDeliveryFee, 9.5);
 const built = buildExternalOrderItems(input, config, now, { owner: true });
 const args = { db: f.args.db, transaction: f.transaction, checkout: config, built, uid: 'manager', fullAccess: true, now };
 const charge = await resolvePosDeliveryCharge({ ...args, input: { ...input, posDeliveryQuoteId: q.id } });
 assert.equal(charge.fee, 12.5);
 assert.equal(charge.snapshot.days[0].collectedBufferMinor, 300);
 const override = await resolvePosDeliveryCharge({ ...args, input: { ...input, deliveryFeeOverride: { amount: 4, reason: 'Agreed fee' } } });
 assert.equal(override.fee, 4);
 assert.equal(override.snapshot.providerDeliveryFee, null);
});

test('incident regression: Weekly Set plus three meals on five dates quotes five trips, RM43 provider and RM53 collected',async()=>{
 const {buildManualOrder,manualDeliveryInput}=await import('./manualPosOrders.js');
 const f=fixture();const incident=JSON.parse(readFileSync(new URL('./fixtures/deliveryTripIncident.json',import.meta.url),'utf8'));
 const config={...checkout,products:incident.products,store:{...checkout.store,delivery:{...checkout.store.delivery,fixedDeliveryBuffer:{enabled:true,amountMinor:incident.bufferMinor,maximumExtraCostMinor:500}}}};
 const request={slug:'store',storeId:'s',workspaceId:'s',source:'whatsapp',customerName:'Regression',lines:incident.lines};
 const built=buildManualOrder(request,config,now,{owner:true});assert.equal(built.total,101.7);assert.equal(built.fulfilments.length,5);
 assert.equal(built.fulfilments.flatMap(d=>d.allocations).length,8);assert.deepEqual(built.fulfilments[0].requestedTimes,['12:20','12:21']);
 const provider={...f.args.provider,createQuote:async request=>{f.requests.push(request);return {quotationId:`q-${f.requests.length}`,expiresAt:'2026-11-04T04:10:00Z',priceBreakdown:{total:String(incident.providerFee),currency:'MYR'},serviceType:'MOTORCYCLE',stops:[]};}};
 const q=await createPosDeliveryQuote({...f.args,input:request,provider,loadCheckout:async()=>config,buildItems:buildManualOrder,normalizeInput:manualDeliveryInput});
 assert.equal(f.requests.length,5);assert.equal(q.providerDeliveryFee,43);assert.equal(q.customerDeliveryFee,53);assert.equal(built.total+q.customerDeliveryFee,154.7);
 const charge=await resolvePosDeliveryCharge({db:f.args.db,transaction:f.transaction,input:manualDeliveryInput({...request,posDeliveryQuoteId:q.id},config.products),checkout:config,built,uid:'manager',fullAccess:true,now});
 assert.equal(charge.fee,53);assert.equal(charge.snapshot.days.reduce((n,d)=>n+d.collectedBufferMinor,0),1000);
 assert.deepEqual(charge.snapshot.days.map(d=>d.tripId).sort(),built.fulfilments.map(d=>d.tripId).sort());
});

test('multiple Manual Order products/quantities share one normalized trip; addresses and explicit sessions stay separate',async()=>{
 const {buildManualOrder,manualDeliveryInput}=await import('./manualPosOrders.js');
 const f=fixture();const base={custom:{name:'Meal',unitPrice:12},quantity:3,date:'2026-11-05',time:'12:20',method:'delivery',deliveryArrangement:'store',deliveryAddress:'Unit 1',destination:{placeId:'my-place'},notes:''};
 const request={slug:'store',storeId:'s',workspaceId:'s',source:'whatsapp',customerName:'Regression',lines:[base,{...base,quantity:5,time:'12:21',deliveryAddress:'  UNIT   1  '}]};
 const build=r=>buildManualOrder(r,checkout,now,{owner:true});
 assert.equal(build(request).fulfilments.length,1);assert.equal(build(request).items.length,2);
 const q=await createPosDeliveryQuote({...f.args,input:request,buildItems:buildManualOrder,normalizeInput:manualDeliveryInput});assert.equal(q.days.length,1);assert.equal(f.requests.length,1);
 assert.equal(build({...request,lines:[base,{...base,deliveryAddress:'Unit 2'}]}).fulfilments.length,2);
 const separate={...request,lines:[{...base,deliverySession:'lunch'},{...base,time:'19:00',deliverySession:'dinner'}]};
 const separateQuote=await createPosDeliveryQuote({...fixture().args,input:separate,buildItems:buildManualOrder,normalizeInput:manualDeliveryInput});assert.equal(separateQuote.days.length,2);
 assert.throws(()=>build({...request,lines:[base,{...base,time:'19:00'}]}),/review|explicitly/);
 assert.throws(()=>build({...request,lines:[{...base,deliverySession:'lunch'},{...base,time:'12:21',deliverySession:'lunch'}]}),/review/);
 const distinct=fixture();await createPosDeliveryQuote({...distinct.args,input:{...request,lines:[base,{...base,deliveryAddress:'Unit 2',destination:{placeId:'second'}}]},buildItems:buildManualOrder,normalizeInput:manualDeliveryInput});assert.equal(distinct.requests.length,2);assert.equal(distinct.requests[1].data.stops[1].address,'Unit 2');
});

test('explicit customer requested one-minute time differences require review instead of silent merging',async()=>{
 const {buildManualOrder}=await import('./manualPosOrders.js');
 const base={custom:{name:'Meal',unitPrice:12},quantity:1,date:'2026-11-05',time:'12:20',method:'delivery',deliveryArrangement:'store',deliveryAddress:'Unit 1',notes:''};
 assert.throws(()=>buildManualOrder({source:'whatsapp',customerName:'Review',lines:[base,{...base,time:'12:21',timeOverride:true}]},checkout,now,{owner:true}),/review/);
});

test('Places aliases cannot create duplicate trips and an explicit session named default remains separate',async()=>{
 const {deliveryTripIdentity}=await import('./deliveryTripIdentity.js');
 const base={date:'2026-11-30',destination:{formattedAddress:' Unit 1 ',placeId:'alias-one'}};
 assert.equal(deliveryTripIdentity(base),deliveryTripIdentity({...base,destination:{formattedAddress:'UNIT 1',placeId:'alias-two'}}));
 assert.notEqual(deliveryTripIdentity(base),deliveryTripIdentity({...base,deliverySession:'default'}));
});

test('restored Add Order quote keeps its source context instead of rejecting the saved ShopeeFood source',async()=>{
 const {buildManualOrder,manualDeliveryInput}=await import('./manualPosOrders.js');
 const {manualOrderEditFlags}=await import('./manualPosDraft.js');
 const f=fixture();
 const draft={source:'shopeefood',customerName:'Synthetic',lines:[{custom:{name:'Synthetic meal',unitPrice:12},quantity:2,date:'2026-11-05',time:'12:00',method:'delivery',deliveryArrangement:'store',deliveryAddress:'Synthetic address',destination:{formattedAddress:'Synthetic address',placeId:'my-place'},notes:''}]};
 const args={...f.args,input:{...input,...draft},buildItems:buildManualOrder,normalizeInput:manualDeliveryInput};
 await assert.rejects(createPosDeliveryQuote(args),/Choose a manual order source/);
 assert.equal(f.requests.length,0);
 const quote=await createPosDeliveryQuote({...args,input:{...args.input,...manualOrderEditFlags({manualOrder:{posAddOrder:true}})}});
 assert.equal(quote.customerDeliveryFee,9.5);assert.equal(f.requests.length,1);
});

test('manual fee validates only chargeable delivery trips in a mixed pickup/delivery cart',async()=>{
 const f=fixture();
 const built={fulfilments:[{date:'2026-11-05',time:'12:00',method:'pickup'},{date:'2026-11-05',time:'13:00',method:'delivery',deliveryArrangement:'store',destination:{formattedAddress:'QA correct delivery address'}}]};
 const request={...input,deliveryAddress:undefined,destination:undefined,deliveryFeeOverride:{amount:7.5,reason:'Agreed trip fee'}};
 const before=JSON.stringify(built);
 const result=await resolvePosDeliveryCharge({db:f.args.db,transaction:f.transaction,input:request,checkout,built,uid:'manager',fullAccess:true,now});
 assert.equal(result.fee,7.5);assert.equal(result.snapshot.providerDeliveryFee,null);assert.equal(JSON.stringify(built),before);assert.equal(f.requests.length,0);
 await assert.rejects(resolvePosDeliveryCharge({db:f.args.db,transaction:f.transaction,input:request,checkout,built:{fulfilments:[{...built.fulfilments[1],destination:{formattedAddress:''}}]},uid:'manager',fullAccess:true,now}),e=>e.code==='failed-precondition' && /address/.test(e.message));
});
test('missing quotation schedule/address return actionable validation before provider calls or quote writes',async()=>{
 for(const changed of [{fulfilmentDate:undefined},{deliveryAddress:''}]){
  const f=fixture();await assert.rejects(createPosDeliveryQuote({...f.args,input:{...input,...changed}}),e=>e.code==='failed-precondition');assert.equal(f.requests.length,0);assert.equal(f.docs.size,0);
 }
});

 test('mixed late entry only quotes future times and skips past or elapsed deliveries',async()=>{
 const f=fixture();
 const mixed={...input,selections:[input.selections[0],input.selections[0],input.selections[0]],lineSchedules:[{date:'2026-11-03',time:'12:00'},{date:'2026-11-04',time:'13:00'},{date:'2026-11-05',time:'12:00'}]};
 const q=await createPosDeliveryQuote({...f.args,input:mixed});
 assert.deepEqual(q.days.map(day=>day.date),['2026-11-04','2026-11-05']); assert.equal(f.requests.length,2);
 const invalid=fixture();
 const elapsed=await createPosDeliveryQuote({...invalid.args,input:{...mixed,lineSchedules:mixed.lineSchedules.map((day,i)=>i===1?{...day,time:'11:00'}:day)}});
 assert.deepEqual(elapsed.days.map(day=>day.date),['2026-11-05']);assert.equal(invalid.requests.length,1);
 });

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {initializeApp,deleteApp} from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js';
import {getFirestore} from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js';
import {saveManualPosOrder,confirmManualPosPayment,buildManualOrder,manualDeliveryInput} from '../../functions/manualPosOrders.js';
import {copyCustomerCharge} from '../../functions/posTripCharges.js';
import {createPosDeliveryQuote} from '../../functions/posDeliveryQuotes.js';
import {assertOperator} from '../../functions/externalPosOrders.js';
import {loadStoreCheckoutData} from '../../functions/storePayments.js';
import {previewMerchantDelivery,confirmMerchantDelivery,reconcileMerchantDelivery} from '../../functions/storeManualDelivery.js';
import {dispatchFulfilmentDelivery,refreshFulfilmentDelivery,cancelFulfilmentDelivery} from '../../functions/storeDelivery.js';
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

export {fixture,financial,line,date};

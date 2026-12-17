import test from 'node:test';import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from '../functions/node_modules/firebase-admin/lib/esm/app/index.js';import {getFirestore} from '../functions/node_modules/firebase-admin/lib/esm/firestore/index.js';
import {saveManualPosOrder,confirmManualPosPayment} from '../functions/manualPosOrders.js';import {copyCustomerCharge} from '../functions/posTripCharges.js';
test('synthetic trip saves remain atomic, revision-bound and payment-idempotent',async()=>{
 assert.ok(process.env.FIRESTORE_EMULATOR_HOST);const app=initializeApp({projectId:'demo-misechef-store-payment-rules'},'trip-b-'+process.pid),db=getFirestore(app),w='trip-b-'+process.pid,uid=w+'-owner';
 try{await db.doc('workspaces/'+w).set({ownerId:uid,subscriptionPlan:'professional',subscriptionStatus:'active'});await db.doc('stores/'+w).set({workspaceId:w,slug:w,name:'Synthetic',currency:'MYR',country:'MY'});
 const line={custom:{name:'Synthetic meal',unitPrice:10},quantity:2,date:'2026-12-14',time:'12:00',method:'delivery',deliveryArrangement:'customer',deliveryAddress:'Synthetic address',destination:{formattedAddress:'Synthetic address'}};
 const base={workspaceId:w,storeId:w,slug:w,source:'whatsapp',customerName:'Synthetic customer',phone:'',lines:[line],tripCharges:copyCustomerCharge(500,[line])};
 const save=order=>saveManualPosOrder({db,uid,input:order,isolatedTripCharges:true});
 const bad={...base,requestId:'synthetic-invalid-123456',tripCharges:[]};await assert.rejects(save(bad),/Resolve every/);assert.equal((await db.collection('storeOrders').where('workspaceId','==',w).get()).size,0);
 const order={...base,requestId:'synthetic-valid-12345678'};const results=await Promise.all([save(order),save(order)]);assert.equal(results[0].orderId,results[1].orderId);const ref=db.doc('storeOrders/'+results[0].orderId);let saved=(await ref.get()).data();assert.equal(saved.total,25);assert.equal(saved.payment.amountMinor,2500);assert.equal(saved.deliveryPricingSnapshot.revision,saved.manualOrder.revision);assert.equal(saved.deliveryPricingSnapshot.totalMinor,500);
 await assert.rejects(save({...base,orderId:ref.id,expectedRevision:0,requestId:'synthetic-stale-123456'}),/changed/);assert.equal((await ref.get()).data().total,25);
 await save({...base,orderId:ref.id,expectedRevision:1,requestId:'synthetic-edit-12345678',notes:'Synthetic note'});saved=(await ref.get()).data();assert.equal(saved.manualOrder.revision,2);assert.equal(saved.deliveryPricingSnapshot.revision,2);
 const pay={orderId:ref.id,expectedRevision:2,amountMinor:2500,received:true,method:'cash',reference:'synthetic'};await confirmManualPosPayment({db,uid,input:pay});assert.equal((await confirmManualPosPayment({db,uid,input:pay})).duplicate,true);await assert.rejects(save({...base,orderId:ref.id,expectedRevision:2,requestId:'synthetic-paid-edit-1234'}),/pending/);
 }finally{await deleteApp(app);}
});

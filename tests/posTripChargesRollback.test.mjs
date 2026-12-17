import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {initializeApp,deleteApp} from '../functions/node_modules/firebase-admin/lib/esm/app/index.js';
import {getFirestore} from '../functions/node_modules/firebase-admin/lib/esm/firestore/index.js';
import {saveManualPosOrder} from '../functions/manualPosOrders.js';
import {copyCustomerCharge} from '../functions/posTripCharges.js';

// Run explicitly with --import tsx and an independently committed rollback worktree.
const root=process.env.POS_TRIP_ROLLBACK_ROOT;
assert.ok(root,'POS_TRIP_ROLLBACK_ROOT must identify the isolated rollback candidate.');
const rollback=file=>import(pathToFileURL(path.join(root,file)).href);
test('actual rollback build reads saved V2 documents, rejects new-format writes and settles revision-bound fake payments',async()=>{
 assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
 const rollbackSave=(await rollback('functions/manualPosOrders.js')).saveManualPosOrder;
 const {manageWeeklyPosPaymentLink}=await rollback('functions/weeklyPosPaymentLink.js');
 const {reconcileStorePayment}=await rollback('functions/storePayments.js');
 const {getStoreOrderBreakdown}=await rollback('src/modules/store/storeOrderBreakdown.ts');
 const {projectOrderSalesRecords}=await rollback('src/modules/business/dailySalesProjection.ts');
 const {customerActionMessage}=await rollback('src/modules/store/customerCommunicationModel.ts');
 const {printCustomerReceipt,printCustomerInvoice}=await rollback('src/modules/store/posWalkIn.ts');
 const app=initializeApp({projectId:'demo-misechef-store-payment-rules'},'trip-rollback-'+process.pid),db=getFirestore(app),w='trip-rollback-'+process.pid,uid=w+'-owner';let creates=0,fakeSession;
 try{
  await db.doc('workspaces/'+w).set({ownerId:uid,subscriptionPlan:'professional',subscriptionStatus:'active'});
  await db.doc('stores/'+w).set({workspaceId:w,slug:w,name:'Synthetic rollback',currency:'MYR',country:'MY',paymentMethods:[{id:'stripe',enabled:true}]});
  const line={custom:{name:'Synthetic',unitPrice:10},quantity:2,date:'2026-12-14',time:'12:00',method:'delivery',deliveryArrangement:'customer',deliveryAddress:'Synthetic',destination:{formattedAddress:'Synthetic'}};
  const base={workspaceId:w,storeId:w,slug:w,source:'whatsapp',customerName:'Synthetic',lines:[line],tripCharges:copyCustomerCharge(500,[line])};
  const saved=await saveManualPosOrder({db,uid,isolatedTripCharges:true,input:{...base,requestId:'rollback-forward-123456'}}),ref=db.doc('storeOrders/'+saved.orderId);
  const before=(await ref.get()).data();
  await assert.rejects(rollbackSave({db,uid,isolatedTripCharges:true,input:{...base,requestId:'rollback-denied-123456'}}),/restricted/);
  await assert.rejects(rollbackSave({db,uid,isolatedTripCharges:true,input:{...base,orderId:ref.id,expectedRevision:1,requestId:'rollback-edit-denied-123'}}),/restricted/);
  assert.deepEqual((await ref.get()).data(),before);
  await ref.update({weeklyDayPos:true}); // Exercise the existing Weekly POS payment-link interface.
  const adapter={provider:'stripe',mode:'single_merchant',async createPayment({order,checkoutAccessToken}){creates++;return fakeSession={orderId:order.id,providerPaymentId:'cs_test_rollback',status:'pending',amountMinor:2500,currency:'MYR',checkoutAccessToken,checkout:{type:'provider_redirect',redirectUrl:'https://checkout.stripe.com/synthetic'}};},async retrievePayment(){return fakeSession;}};
  const manage=expectedRevision=>manageWeeklyPosPaymentLink({db,uid,input:{action:'generate',orderId:ref.id,expectedRevision,provider:'stripe',returnUrl:`https://misechef.ai/store/${w}`},adapter,sellingWorkspaceId:w});
  await assert.rejects(manage(0),/revision/);assert.equal(creates,0);await manage(1);assert.equal(creates,1);
  const payment={orderId:ref.id,providerPaymentId:'cs_test_rollback',status:'paid',amountMinor:2500,currency:'MYR',providerTransactionId:'pi_synthetic_rollback'};
  await assert.rejects(reconcileStorePayment({db,payment:{...payment,amountMinor:2400}}),/amount/);
  const linked=(await ref.get()).data(),attemptRef=db.doc('storeCheckoutAttempts/'+linked.weeklyPosLink.attemptId);await attemptRef.update({revision:0});await assert.rejects(reconcileStorePayment({db,payment}),/revision/);assert.equal((await ref.get()).data().payment.status,'pending');await attemptRef.update({revision:1});
  await Promise.all([reconcileStorePayment({db,payment}),reconcileStorePayment({db,payment})]);
  const order={...(await ref.get()).data(),id:ref.id};assert.equal(order.payment.status,'paid');assert.deepEqual(order.deliveryPricingSnapshot,before.deliveryPricingSnapshot);
  assert.equal((await db.collection('storeOrderTimeline').where('orderId','==',ref.id).where('type','==','payment_received').get()).size,1);
  assert.equal(getStoreOrderBreakdown(order).deliveryFee,5);assert.match(customerActionMessage(order,'confirm','2026-12-14','2026-12-17','Synthetic'),/25\.00/);
  order.fulfilmentStatus='Completed';order.fulfilmentCompletion=Object.fromEntries(order.fulfilments.map(f=>[f.id,{completedAt:'2026-12-17T04:00:00Z'}]));
  const records=projectOrderSalesRecords(order);assert.equal(records.reduce((s,r)=>s+r.deliveryMinor,0),500);assert.equal(records.reduce((s,r)=>s+r.totalMinor,0),2500);
  const html=[],original=globalThis.window;globalThis.window={open:()=>({document:{open(){},write(s){html.push(s);},close(){}},focus(){},print(){},close(){},addEventListener(){}})};
  try{printCustomerReceipt(order);printCustomerInvoice(order);assert.equal(html.length,2);for(const value of html){assert.match(value,/5\.00/);assert.match(value,/25\.00/);}}finally{globalThis.window=original;}
  const {tripCharges,...legacy}=base;legacy.lines=[{...line,deliveryArrangement:'store'}];legacy.deliveryFeeOverride={amount:5};
  const old=await rollbackSave({db,uid,input:{...legacy,requestId:'rollback-legacy-123456'}}),oldOrder=(await db.doc('storeOrders/'+old.orderId).get()).data();assert.equal(oldOrder.total,25);assert.equal(oldOrder.deliveryPricingSnapshot?.version,undefined);assert.equal(getStoreOrderBreakdown(oldOrder).deliveryFee,5);
 }finally{await deleteApp(app);}
});

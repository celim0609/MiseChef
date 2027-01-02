import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { createLunchWhatsAppOtp } from '../functions/lunchWhatsAppOtp.js';
import { resolveLunchWhatsAppPhone } from '../functions/lunchWhatsAppIdentity.js';
import { lunchGroupOperation } from '../functions/lunchGroupCall.js';
import * as lunch from '../functions/lunchGroupDelivery.js';
import { seedFixture, fixtureStoreId, fixtureConfig, fixturePlaces, fakeProvider, fixtureQr } from '../scripts/lunch-group-preview/fixture.mjs';
const require=createRequire(new URL('../functions/package.json',import.meta.url));
const {initializeApp,getApps,deleteApp}=require('firebase-admin/app'),{getAuth}=require('firebase-admin/auth'),{getFirestore}=require('firebase-admin/firestore');
for(const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'])assert.match(process.env[key]||'',/^127\.0\.0\.1:\d+$/,'Loopback emulators required');
const phone='+601100000002';
async function setup(){
 const id=`demo-misechef-wa-${randomUUID().slice(0,8)}`;
 const app=initializeApp({projectId:id},id),db=getFirestore(app);
 const authApp=initializeApp({projectId:'demo-misechef-lunch-whatsapp-otp'},`auth-${id}`),auth=getAuth(authApp);
 await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/demo-misechef-lunch-whatsapp-otp/accounts`,{method:'DELETE'});
 let now=Date.now();const inbox=new Map(),sends=[];let unknown=false,disabled=false;
 const provider={mode:'simulated',authorize:async()=>{if(disabled)throw Error('sender disabled');},send:async r=>{inbox.set(r.phone,r);sends.push(r);if(unknown)throw Error('unknown outcome');}};
 const args={db,auth,authProjectId:'demo-misechef-lunch-whatsapp-otp',secret:'TEST-ONLY-KEY-'.repeat(6),provider,clock:()=>now};
 const broker=createLunchWhatsAppOtp(args);
 const context={browserNonce:randomUUID(),deviceId:randomUUID(),ip:'127.0.0.1'};
 const start=(p=phone,extra={},ctx=context)=>broker.start({phone:p,requestId:randomUUID(),consent:true,...extra},ctx);
 const verify=(c,code=inbox.get(phone).code,ctx=context)=>broker.verify({challengeId:c.challengeId,code},ctx);
 const exchange=async customToken=>{
  const result=await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=synthetic`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:customToken,returnSecureToken:true})});
  assert.equal(result.status,200);const session=await result.json();return {session,decoded:await auth.verifyIdToken(session.idToken,true)};
 };
 return {id,app,db,auth,broker,context,inbox,sends,start,verify,exchange,args,advance:ms=>{now+=ms},unknown:()=>{unknown=true},disable:()=>{disabled=true}};
}
test.after(async()=>{await Promise.all(getApps().map(async app=>{await getFirestore(app).terminate();await deleteApp(app)}))});
test('existing Firebase customer UID is retained; only a digest is stored; custom token has no forged phone/provider claims',async()=>{
 const t=await setup();await t.auth.createUser({uid:'existing-customer',phoneNumber:phone});
 const c=await t.start();const saved=(await t.db.collection('lunchWaChallenges').doc(c.challengeId).get()).data();
 assert.equal(saved.code,undefined);assert.equal(saved.codeDigest.length,64);assert.ok(!Object.values(saved).includes(t.inbox.get(phone).code));
 const {customToken}=await t.verify(c);const {decoded,session}=await t.exchange(customToken);
 assert.equal(decoded.uid,'existing-customer');assert.equal(decoded.firebase.sign_in_provider,'custom');assert.ok(decoded.lunch_wa_session);
 assert.equal((await t.broker.session(decoded)).maskedPhone,'••••0002');
 const refreshed=await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/securetoken.googleapis.com/v1/token?key=synthetic`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grantType:'refresh_token',refreshToken:session.refreshToken})});
 assert.equal(refreshed.status,200);const renewed=await refreshed.json(),after=await t.auth.verifyIdToken(renewed.id_token,true);
 assert.equal(after.uid,decoded.uid);assert.equal(after.lunch_wa_session,decoded.lunch_wa_session);assert.equal((await t.broker.session(after)).signedIn,true);assert.equal(t.sends.length,1);
});
test('concurrent request replay sends once and remains idempotent after application reconstruction',async()=>{
 const t=await setup(),requestId=randomUUID();
 const results=await Promise.all(Array.from({length:5},()=>t.start(phone,{requestId})));
 assert.equal(new Set(results.map(x=>x.challengeId)).size,1);assert.equal(t.sends.length,1);
 const restarted=createLunchWhatsAppOtp(t.args);
 await restarted.start({phone,requestId,consent:true},t.context);assert.equal(t.sends.length,1);
 await assert.rejects(()=>t.start('+601100000003',{requestId}),/Request already used/);
});
test('OTP is browser-bound, expires server-side, and is rejected after a resend',async()=>{
 const t=await setup(),first=await t.start(),old=t.inbox.get(phone).code;
 await assert.rejects(()=>t.verify(first,old,{...t.context,browserNonce:randomUUID()}),/invalid or expired/);
 await assert.rejects(()=>t.start(),/Wait before/);t.advance(61000);
 const second=await t.start();await assert.rejects(()=>t.verify(first,old),/invalid or expired/);
 t.advance(300001);await assert.rejects(()=>t.verify(second),/invalid or expired/);
});
test('single-use verification remains atomic under concurrent correct-code submissions',async()=>{
 const t=await setup(),c=await t.start();
 const outcomes=await Promise.allSettled([t.verify(c),t.verify(c),t.verify(c)]);
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
 assert.equal((await t.db.collection('lunchWaSessions').get()).size,1);
});
test('guess limits survive resends and the phone lock cannot be bypassed by new request identifiers',async()=>{
 const t=await setup();
 for(let round=0;round<2;round++){
  const c=await t.start();const wrong=t.inbox.get(phone).code==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)await assert.rejects(()=>t.verify(c,wrong),/invalid or expired/);
  await assert.rejects(()=>t.verify(c),/invalid or expired/);t.advance(61000);
 }
 await assert.rejects(()=>t.start(),/Wait before/);
 const limits=(await t.db.collection('lunchWaLimits').get()).docs.map(x=>x.data());assert.ok(limits.some(x=>x.failures===10&&x.lockedUntil>0));
});
test('unknown send outcome never auto-retries and a delivered code can still be verified once',async()=>{
 const t=await setup();t.unknown();const requestId=randomUUID(),c=await t.start(phone,{requestId});
 assert.equal(c.sendStatus,'unknown');await t.start(phone,{requestId});assert.equal(t.sends.length,1);
 const {customToken}=await t.verify(c);assert.ok(customToken);
});
test('global zero-paid-spend batch ceiling is durable across numbers, devices and restarts',async()=>{
 const t=await setup();
 for(let i=2;i<5;i++)await t.start(`+60110000000${i}`,{}, {...t.context,deviceId:randomUUID()});
 await assert.rejects(()=>createLunchWhatsAppOtp(t.args).start({phone:'+601100000005',requestId:randomUUID(),consent:true},{...t.context,deviceId:randomUUID()}),/limit reached/);
 assert.equal(t.sends.length,3);const ledger=(await t.db.collection('lunchWaLimits').doc('isolated-global').get()).data();
 assert.equal(ledger.paidSendingEnabled,false);assert.equal(ledger.reservedPaidAmount,0);
});
test('normal persistent customers have no mandatory 30-day OTP; stopping sends preserves their sessions',async()=>{
 const t=await setup(),c=await t.start(),{customToken}=await t.verify(c),{decoded}=await t.exchange(customToken);
 await t.db.collection('lunchWaSessions').doc(decoded.lunch_wa_session).update({verifiedAt:Date.now()-120*86400_000});
 t.disable();assert.equal((await t.broker.session(decoded)).signedIn,true);assert.equal(t.sends.length,1);
 await assert.rejects(()=>t.start(),/disabled/);assert.equal(t.sends.length,1);
 assert.equal(await resolveLunchWhatsAppPhone({db:t.db,requestAuth:{uid:'old-native',token:{phone_number:phone}}}),phone);
});
test('disabled users, revocation, phone changes and forged session bindings are denied',async()=>{
 const t=await setup(),c=await t.start(),{customToken}=await t.verify(c),{decoded}=await t.exchange(customToken);
 await t.auth.updateUser(decoded.uid,{disabled:true});await assert.rejects(()=>t.broker.session(decoded));
 await t.auth.updateUser(decoded.uid,{disabled:false,phoneNumber:'+601100000009'});await assert.rejects(()=>t.broker.session(decoded));
 await t.auth.updateUser(decoded.uid,{phoneNumber:phone});await t.db.collection('lunchWaSessions').doc(decoded.lunch_wa_session).update({revokedAt:Date.now()});await assert.rejects(()=>t.broker.session(decoded));
 await assert.rejects(()=>t.broker.session({...decoded,uid:'another-user'}));
});
test('a verified phone is not silently merged into a different signed-in UID',async()=>{
 const t=await setup();await t.auth.createUser({uid:'phone-owner',phoneNumber:phone});await t.auth.createUser({uid:'other-customer'});
 const ctx={...t.context,uid:'other-customer'},c=await t.start(phone,{},ctx);
 await assert.rejects(()=>t.verify(c,t.inbox.get(phone).code,ctx),/existing sign-in to link/);
 assert.equal((await t.db.collection('lunchWaSessions').get()).size,0);
 assert.equal((await t.auth.getUserByPhoneNumber(phone)).uid,'phone-owner');
});
test('WhatsApp-only login cannot mint a merchant or staff identity',async()=>{
 const t=await setup();await t.auth.createUser({uid:'merchant',phoneNumber:phone});await t.db.collection('workspaces').doc('merchant-workspace').set({ownerId:'merchant'});
 const c=await t.start();await assert.rejects(()=>t.verify(c),/existing sign-in/);
 assert.equal((await t.db.collection('lunchWaSessions').get()).size,0);
});
test('WhatsApp-only login cannot bypass an enrolled Firebase second factor',async()=>{
 const t=await setup();await t.auth.createUser({uid:'mfa-customer',phoneNumber:phone});
 await t.auth.updateUser('mfa-customer',{multiFactor:{enrolledFactors:[{uid:'synthetic-mfa-factor',factorId:'phone',phoneNumber:'+601100000009',displayName:'Synthetic second factor'}]}});
 assert.equal((await t.auth.getUser('mfa-customer')).multiFactor.enrolledFactors.length,1);
 const c=await t.start();await assert.rejects(()=>t.verify(c),/existing sign-in/);
 assert.equal((await t.db.collection('lunchWaSessions').get()).size,0);
});
test('OTP private records remain inaccessible through direct client Firestore Rules',async()=>{
 const id=`demo-misechef-wa-rules-${randomUUID().slice(0,8)}`,[host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
 const env=await initializeTestEnvironment({projectId:id,firestore:{host,port:Number(port),rules:readFileSync('firestore.rules','utf8')}});
 try{const db=env.authenticatedContext('customer').firestore();for(const name of ['lunchWaChallenges','lunchWaLimits','lunchWaRequests','lunchWaSessions']){await assertFails(getDoc(doc(db,name,'private-record')));await assertFails(setDoc(doc(db,name,'private-record'),{uid:'customer',phone,verified:true}));}}finally{await env.cleanup()}
});
test('WhatsApp verified identity completes the unchanged reservation/manual receipt/payment lifecycle',async()=>{
 const t=await setup(),data=await seedFixture(t.db),resolvePlace=async id=>fixturePlaces[id];
 await t.auth.createUser({uid:'existing-customer',phoneNumber:phone});
 const c=await t.start(),{customToken}=await t.verify(c),{decoded}=await t.exchange(customToken);
 const {groupId}=await lunch.createLunchGroup({db:t.db,uid:'owner',storeId:fixtureStoreId,input:fixtureConfig(data),resolvePlace});
 const provider=fakeProvider(),bucket={file(){return{async save(){},async getSignedUrl(){return['https://example.test/private']}}}};
 const call=(uid,token,action,extra={})=>lunchGroupOperation({db:t.db,projectId:t.id,customerAuth:t.auth,provider,places:{resolve:resolvePlace},bucket,request:{auth:{uid,token},data:{action,groupId,...extra}}});
 await call(decoded.uid,decoded,'reserve',{phone:'+601199999999',input:{name:'Synthetic WhatsApp customer',requestId:randomUUID(),address:{placeId:'home',unit:''},selections:[{productId:'lunch-chicken',quantity:1,selectedOptions:[]}]}});
 await call('owner',{},'quote_review');await call('owner',{},'close');
 const accepted=(await call(decoded.uid,decoded,'get')).mine.financial;
 await call(decoded.uid,decoded,'receipt',{dataUrl:fixtureQr,fileName:'synthetic.png'});
 await assert.rejects(()=>call(decoded.uid,decoded,'confirm_payment',{customerId:decoded.uid,fundsReceived:true,transferReference:'spoofed'}),/Owner or Manager/);
 const args={customerId:decoded.uid,fundsReceived:true,transferReference:`SYNTHETIC-WA-${groupId}`};
 const first=await call('owner',{},'confirm_payment',args),repeat=await call('owner',{},'confirm_payment',args);assert.equal(first.orderId,repeat.orderId);
 const paid=await call(decoded.uid,decoded,'get');assert.equal(paid.mine.status,'paid');assert.deepEqual(paid.mine.financial,accepted);
 assert.equal((await t.db.collection('deliveryGroups').doc(groupId).collection('groupDeliveryReservations').doc(decoded.uid).get()).data().phone,phone);
});

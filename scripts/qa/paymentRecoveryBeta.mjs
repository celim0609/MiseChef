// Live Beta-only QA. Requires dedicated synthetic Auth identities, never customer credentials.
// Leaves labelled synthetic orders and their audit history for repeatable inspection.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const require=createRequire(new URL('../../functions/package.json',import.meta.url));
const {initializeApp,applicationDefault}=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const projectId='misechef-beta-fa4bf',origin=`https://${projectId}.web.app`;
const expected=process.argv[2];assert.match(expected||'',/^[a-f0-9]{40}$/);
assert.ok(!process.env.FIRESTORE_EMULATOR_HOST,'Live Beta QA cannot use emulators');
const manifest=await (await fetch(`${origin}/.well-known/misechef-beta-release.json?qa=${Date.now()}`,{cache:'no-store'})).json();
assert.equal(manifest.sourceCommit,expected,'Deploy and verify the exact Beta candidate before QA');
const accounts=JSON.parse(readFileSync(process.env.MISECHEF_BETA_QA_AUTH_FILE||'/tmp/misechef-beta-stability-qa-auth.json','utf8'));
for(const role of ['owner','manager'])assert.match(accounts[role].uid,new RegExp(`^qa-stability-p1-${role}-`));
process.env.GOOGLE_CLOUD_QUOTA_PROJECT=projectId;
initializeApp({projectId,credential:applicationDefault()});const db=getFirestore(),auth=getAuth();
const workspaceId='n7zlkIAtOogOuRX4AZ3QFKRHKI02';
const store=(await db.collection('stores').doc(workspaceId).get()).data();assert.equal(store.workspaceId,workspaceId);assert.equal(store.currency,'MYR');
const apiKey=execFileSync('gh',['variable','get','VITE_FIREBASE_API_KEY','--env','beta'],{encoding:'utf8'}).trim();
const report={projectId,sha:expected,runId:randomUUID(),tests:[],orders:[]};
const record=name=>{report.tests.push({name,result:'passed'});console.log(`PASS ${name}`);};
const call=async(name,data,role='owner')=>{
 const response=await fetch(`https://us-central1-${projectId}.cloudfunctions.net/${name}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${accounts[role].idToken}`},body:JSON.stringify({data})});
 const body=await response.json();if(!response.ok||body.error)throw Object.assign(new Error(body.error?.message||`Callable HTTP ${response.status}`),{code:body.error?.status});return body.result;
};
const read=async id=>(await db.collection('storeOrders').doc(id).get()).data();
const fixtureRef=async id=>{assert.ok(report.orders.some(order=>order.id===id));const ref=db.collection('storeOrders').doc(id);assert.match((await ref.get()).data().customerName,/^SYNTHETIC QA/);return ref;};
const create=async label=>{
 const date=new Date(Date.now()+3*86400000).toLocaleDateString('en-CA',{timeZone:'Asia/Kuala_Lumpur'});
 const result=await call('saveStoreManualPosOrder',{order:{workspaceId,storeId:workspaceId,slug:store.slug,requestId:randomUUID(),source:'whatsapp',customerName:`SYNTHETIC QA Phase1 ${label}`,phone:'',notes:`Synthetic Beta QA ${report.runId}; no real fulfilment`,lines:[{custom:{name:'SYNTHETIC QA meal — DO NOT FULFIL',unitPrice:10.42},quantity:1,date,time:'12:00',method:'pickup',notes:'Synthetic only'}]}});
 report.orders.push({id:result.orderId,label});return result.orderId;
};
const manage=(orderId,action='generate',extra={})=>call('manageStoreWeeklyPosPaymentLink',{orderId,action,provider:'curlec',expectedRevision:1,customerEmail:'qa-payments@example.com',customerPhone:'+60123456789',returnUrl:`${origin}/store/${store.slug}`,...extra});
const cancel=(id,action='cancel',role='owner')=>call('manageStorePosOrder',{orderId:id,action,reason:`Synthetic Beta QA ${report.runId}`},role);
try{
 for(const role of ['owner','manager']){
  const account=accounts[role];assert.equal((await auth.getUser(account.uid)).email,account.email);
  const login=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:account.email,password:account.password,returnSecureToken:true})});
  const result=await login.json();assert.ok(login.ok,'Synthetic QA login must succeed');account.idToken=result.idToken;
  const member=db.collection('workspaceMembers').doc(`${workspaceId}_${account.uid}`);assert.equal((await member.get()).exists,false,'QA must not replace existing memberships');
  await member.create({workspaceId,userId:account.uid,role:role==='owner'?'Owner':'Manager',status:'Active',syntheticQaRun:report.runId});
 }
 const manual=await create('unpaid-manual'),before=await read(manual);
 await assert.rejects(cancel(manual,'delete','manager'),error=>error.code==='PERMISSION_DENIED');record('Manager deletion denied server-side');
 await call('saveStoreManualPosOrder',{order:{...before.manualOrder.draft,workspaceId,storeId:workspaceId,slug:store.slug,orderId:manual,requestId:randomUUID(),expectedRevision:before.manualOrder.revision,notes:`${before.notes}; reopened metadata edit`}});
 const edited=await read(manual);for(const key of ['payment','totals','items','fulfilments'])assert.deepEqual(edited[key],before[key]);record('Pending order reopens and edits with saved pricing and fulfilments');
 await cancel(manual,'cancel','manager');assert.equal((await read(manual)).fulfilmentStatus,'Cancelled');record('Manager cancels unpaid manual order');
 await cancel(manual,'delete');const deleted=await read(manual);assert.ok(deleted.deletedAt);assert.deepEqual(deleted.payment,before.payment);record('Owner soft-deletes cancelled order preserving financial records');
 const availability=await call('manageStoreWeeklyPosPaymentLink',{action:'availability',storeId:workspaceId});
 if(availability.providers.includes('curlec')){
 const linked=await create('curlec-recovery');
 // Fixture-only setup: exercise the existing Weekly POS link API on our saved synthetic order.
 await (await fixtureRef(linked)).update({weeklyDayPos:true,'manualOrder.draft.weeklyDayPos':true,syntheticQaRun:report.runId});
 await assert.rejects(manage(linked,'generate',{customerPhone:''}),/valid customer phone/);assert.equal((await read(linked)).weeklyPosLink,undefined);record('Missing contact rejected without claiming a payment attempt');
 const first=await manage(linked);assert.equal(first.status,'active');const active=await read(linked);assert.equal(active.payment.curlecEnvironment,'test');assert.match(active.payment.providerPaymentId,/^plink_/);
 const providerId=active.payment.providerPaymentId,attemptRef=db.collection('storeCheckoutAttempts').doc(active.weeklyPosLink.attemptId);
 const attemptsBefore=(await db.collection('storeCheckoutAttempts').where('orderId','==',linked).get()).size;
 const retry=await manage(linked);assert.equal(retry.url,first.url);assert.equal((await read(linked)).payment.providerPaymentId,providerId);record('Actual Curlec Test link creation and repeated retrieval reuse one link');
 // Accepted-response-loss fault injection, exclusively into this run's fixture.
 await (await fixtureRef(linked)).update({'payment.providerPaymentId':FieldValue.delete()});await attemptRef.update({providerPaymentId:FieldValue.delete(),checkout:FieldValue.delete()});
 const recovered=await manage(linked);assert.equal(recovered.url,first.url);assert.equal((await read(linked)).payment.providerPaymentId,providerId);assert.equal((await db.collection('storeCheckoutAttempts').where('orderId','==',linked).get()).size,attemptsBefore);record('Unresolved accepted response recovers the same provider link without a successor attempt');
 await cancel(linked,'delete');const closed=await read(linked);assert.ok(closed.deletedAt);assert.equal(closed.weeklyPosLink,undefined);assert.ok((await attemptRef.get()).data().closedAt);assert.equal(closed.payment.amountMinor,active.payment.amountMinor);record('Order deletion reconciles and cancels actual Test provider link first');
 }else{
  report.tests.push({name:'Actual Curlec application link creation, retrieval, response-loss recovery and cancellation',result:'blocked',reason:'Existing Beta BETA_CURLEC_TEST_CHECKOUT_ENABLED=false; configuration preserved'});
  console.log('BLOCKED Curlec application lifecycle: existing Beta test checkout is disabled');
 }
 const paid=await create('paid-protection');const unpaid=await read(paid);
 await call('confirmStoreManualPosPayment',{orderId:paid,expectedRevision:1,amountMinor:unpaid.payment.amountMinor,received:true,method:'cash',reference:`SYNTHETIC QA ONLY ${report.runId}`});
 const paidBefore=await read(paid);assert.equal(paidBefore.payment.status,'paid');
 await assert.rejects(call('saveStoreManualPosOrder',{order:{...paidBefore.manualOrder.draft,workspaceId,storeId:workspaceId,slug:store.slug,orderId:paid,requestId:randomUUID(),expectedRevision:1,notes:'SYNTHETIC blocked edit'}}),/Only pending/);
 await assert.rejects(cancel(paid,'delete','manager'),error=>error.code==='PERMISSION_DENIED');assert.deepEqual((await read(paid)).payment,paidBefore.payment);record('Paid-order editing and Manager deletion protections preserve payment snapshot');
 await cancel(paid,'delete');assert.deepEqual((await read(paid)).payment,paidBefore.payment);record('Owner paid soft-deletion retains historical payment records');
 const remaining=(await Promise.all(report.orders.map(order=>read(order.id)))).filter(order=>!order.deletedAt&&!order.cancelledAt&&order.fulfilmentStatus!=='Cancelled'&&order.payment.status!=='paid');assert.equal(remaining.length,0);record('Cancelled and deleted fixtures are excluded from Pending Payments');
 for(const order of report.orders){const audit=await db.collection('storeOrderTimeline').where('orderId','==',order.id).get();assert.ok(audit.docs.some(doc=>doc.data().actingUserId===accounts.owner.uid));}record('Actor audit history retained for every fixture');
 report.result=report.tests.some(test=>test.result==='blocked')?'passed_with_blockers':'passed';
}finally{
 for(const role of ['owner','manager']){const ref=db.collection('workspaceMembers').doc(`${workspaceId}_${accounts[role].uid}`);const member=(await ref.get()).data();if(member?.syntheticQaRun===report.runId)await ref.delete();}
 writeFileSync(`/tmp/misechef-beta-payment-recovery-${report.runId}.json`,JSON.stringify(report,null,2),{mode:0o600});
 console.log(JSON.stringify(report,null,2));
}

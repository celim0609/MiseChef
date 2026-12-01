// Incident recovery: GET-only assessment by default; explicit, audited cancellation on --apply.
// Never use this for a payable/paid link, ambiguous transport failure, or an active booking.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {assertOperator} from '../../functions/externalPosOrders.js';
const require=createRequire(new URL('../../functions/package.json',import.meta.url));
const {initializeApp,applicationDefault}=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const arg=name=>process.argv.find(value=>value.startsWith(`--${name}=`))?.slice(name.length+3);
const project=arg('project'),orderId=arg('order-id'),apply=process.argv.includes('--apply');
assert.ok(['misechef-beta-fa4bf','misechef-fa4bf'].includes(project),'Choose an explicit Firebase project');
assert.match(orderId||'',/^[A-Za-z0-9]{20}$/);assert.ok(!process.env.FIRESTORE_EMULATOR_HOST);
if(project==='misechef-fa4bf')assert.equal(orderId,'OAILsyZ24anmsiHI8yrM','Production scope is this incident only');
process.env.GOOGLE_CLOUD_QUOTA_PROJECT=project;
initializeApp({projectId:project,credential:applicationDefault()});const db=getFirestore();
const ref=db.collection('storeOrders').doc(orderId),order=(await ref.get()).data();assert.ok(order);
if(project==='misechef-beta-fa4bf')assert.match(order.customerName,/^SYNTHETIC QA/);
const attemptId=order.weeklyPosLink?.attemptId;assert.match(attemptId||'',/^[a-f0-9]{64}$/);
const attemptRef=db.collection('storeCheckoutAttempts').doc(attemptId),attempt=(await attemptRef.get()).data();
const snapshotHash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const originalOrderHash=snapshotHash(order),originalAttemptHash=snapshotHash(attempt);
const now=Date.now();
const validate=()=>{
 assert.equal(order.fulfilmentStatus,'New');assert.equal(order.payment.status,'pending');assert.ok(!order.deletedAt&&!order.cancelledAt&&!order.groupOrder&&!order.groupDelivery);
 assert.equal(order.weeklyDayPos,true);assert.equal(attempt.provider,'curlec');assert.equal(attempt.mode,'payment_link');assert.equal(order.payment.provider,'curlec');
 assert.equal(attempt.orderId,orderId);assert.equal(attempt.storeId,order.storeId);assert.equal(attempt.revision,order.manualOrder.revision);assert.equal(attempt.amountMinor,order.payment.amountMinor);assert.equal(attempt.currency,order.currency);
 assert.equal(attempt.expiresAt,order.weeklyPosLink.expiresAt);assert.ok(attempt.expiresAt*1000+15*60000<now,'Wait at least 15 minutes after expiry');
 assert.ok(!attempt.providerPaymentId&&!order.payment.providerPaymentId&&!order.payment.providerTransactionId&&!attempt.closedAt);
 assert.ok(!attempt.creation,'A creation lease/history requires its normal reconciliation workflow');
 assert.ok(!order.activeFulfilmentDeliveries&&!Object.keys(order.fulfilmentCompletion||{}).length);
 assert.ok(!order.delivery&&!Object.keys(order.fulfilmentOperations||{}).length,'Any delivery/fulfilment operation needs separate review');
 assert.equal(Math.round(order.total*100),order.payment.amountMinor);assert.ok(Number.isSafeInteger(attempt.amountMinor)&&attempt.amountMinor>0);assert.equal(order.currency,'MYR');assert.ok(!order.payment.refundedAmountMinor&&[undefined,'none'].includes(order.payment.refundStatus));
};validate();
const evidenceBytes=readFileSync(arg('rejection-evidence'));const logs=JSON.parse(evidenceBytes);
const rejections=logs.filter(row=>row.jsonPayload?.operation==='create');assert.ok(rejections.length);
for(const row of rejections){assert.equal(row.resource?.labels?.project_id,project);assert.equal(row.resource?.labels?.service_name,'managestoreweeklypospaymentlink');assert.equal(row.jsonPayload.httpStatus,400);assert.equal(row.jsonPayload.providerCode,'BAD_REQUEST_ERROR');assert.equal(row.jsonPayload.outcome,'failed');assert.ok(Date.parse(row.timestamp)>=Date.parse(attempt.createdAt)&&Date.parse(row.timestamp)<attempt.expiresAt*1000);if(project==='misechef-fa4bf')assert.ok(!row.syntheticQa);}
assert.ok(Math.abs(Math.min(...rejections.map(row=>Date.parse(row.timestamp)))-Date.parse(attempt.createdAt))<30000,'Original rejection must correlate with attempt creation');
const principal=execFileSync('gcloud',['auth','list','--filter=status:ACTIVE','--format=value(account)'],{encoding:'utf8'}).trim();assert.ok(principal.includes('@')&&!principal.includes('\n'));
const actor=await getAuth().getUserByEmail(principal);assert.equal(await assertOperator({db,uid:actor.uid,workspaceId:order.workspaceId,financial:true}),true,'Only an authenticated store Owner may approve recovery');
const secret=name=>execFileSync('gcloud',['secrets','versions','access',project==='misechef-fa4bf'?'1':'latest','--secret='+name,'--project='+project,'--quiet'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const key=secret('CURLEC_KEY_ID'),keySecret=secret('CURLEC_KEY_SECRET');assert.match(key,project==='misechef-fa4bf'?/^rzp_live_/:/^rzp_test_/);assert.equal(createHash('sha256').update(key).digest('hex'),attempt.merchantFingerprint);
const reference='mcp_'+attemptId.slice(0,32),calls=[];
const get=async path=>{const response=await fetch('https://api.razorpay.com/v1/'+path,{method:'GET',headers:{authorization:'Basic '+Buffer.from(key+':'+keySecret).toString('base64')},signal:AbortSignal.timeout(15000)});assert.equal(response.status,200,'Provider read failed; stop');const result=await response.json();calls.push({resource:path.split('?')[0],status:response.status});return result;};
const exact=await get('payment_links?reference_id='+reference);assert.ok(Array.isArray(exact.payment_links));assert.equal(exact.payment_links.length,0,'A provider link exists; use normal link reconciliation');
const from=Math.floor(Date.parse(attempt.createdAt)/1000)-300,to=Math.floor(now/1000);
// Require entirely empty collections in the incident window, rather than guessing
// how an unlinked payment belongs to this order. Any activity stops the repair.
for(const [resource,field]of[['payment_links','payment_links'],['payments','items']]){const result=await get(`${resource}?from=${from}&to=${to}&count=100&skip=0`);assert.ok(Array.isArray(result[field]));assert.equal(result[field].length,0,'Provider activity exists; a human must reconcile it before recovery');}
const proof={type:'historical_non_creation_owner_review',orderId,attemptId,reference,merchantFingerprint:attempt.merchantFingerprint,actorUid:actor.uid,executedBy:principal,observedAt:new Date().toISOString(),scanFrom:new Date(from*1000).toISOString(),scanTo:new Date(to*1000).toISOString(),calls,originalRejectionCount:rejections.length,originalLogsSha256:createHash('sha256').update(evidenceBytes).digest('hex'),originalOrderHash,originalAttemptHash,reason:arg('reason')||'',originalResponseBodyAvailable:false};
writeFileSync(`/tmp/misechef-historical-recovery-${orderId}.json`,JSON.stringify({...proof,applied:false},null,2),{mode:0o600});
if(!apply){console.log(JSON.stringify({eligible:true,applied:false,orderId,attemptId,reference,providerLinks:0,providerPayments:0,actorUid:actor.uid}));process.exit(0);}
assert.equal(arg('confirm'),`CANCEL ${order.orderNumber}`);assert.ok(proof.reason.trim().length>=10&&proof.reason.length<=240,'Enter an incident review reason');
await db.runTransaction(async tx=>{
 const current=(await tx.get(ref)).data(),latest=(await tx.get(attemptRef)).data();
 assert.equal(await assertOperator({db,uid:actor.uid,workspaceId:order.workspaceId,financial:true,transaction:tx}),true);
 assert.equal(snapshotHash(current),originalOrderHash,'Order changed; repeat reconciliation');assert.equal(snapshotHash(latest),originalAttemptHash,'Attempt changed; repeat reconciliation');assert.ok(Date.now()-Date.parse(proof.observedAt)<60000,'Provider assessment is stale');
 const at=new Date().toISOString(),auditRef=db.collection('storePaymentAttemptVerifications').doc('noncreation_'+attemptId);
 tx.create(auditRef,{...proof,reviewedAt:at,outcome:'no_provider_objects_observed_after_expiry',financialEffect:'none'});
 tx.update(ref,{weeklyPosLink:FieldValue.delete(),paymentMethodId:'manual_pos',paymentMethodName:'Manual payment',status:'Pending payment','payment.provider':'manual_pos','payment.providerMode':'manual','payment.checkoutAccessTokenHash':FieldValue.delete(),'payment.updatedAt':at,fulfilmentStatus:'Cancelled',previousFulfilmentStatus:current.fulfilmentStatus,cancellationReason:proof.reason,cancelledAt:at,cancelledBy:actor.uid,fulfilmentUpdatedAt:at,fulfilmentUpdatedBy:actor.uid,updatedAt:at});
 tx.update(attemptRef,{closedAt:at,closedBy:actor.uid,creationOutcome:'historical_non_creation_owner_review',reconciliationAuditId:auditRef.id,checkout:FieldValue.delete(),checkoutAccessToken:FieldValue.delete(),customerEmail:FieldValue.delete(),customerPhone:FieldValue.delete()});
 tx.create(db.collection('storeOrderTimeline').doc(),{orderId,workspaceId:order.workspaceId,storeId:order.storeId,type:'fulfilment_status',label:'Order cancelled after Owner review of historical Curlec non-creation',actingUserId:actor.uid,reason:proof.reason,attemptId,reconciliationAuditId:auditRef.id,previousStatus:current.fulfilmentStatus,paymentStatus:current.payment.status,createdAt:FieldValue.serverTimestamp()});
});
const after=(await ref.get()).data();assert.equal(after.fulfilmentStatus,'Cancelled');for(const field of ['total','totals','items','fulfilments','deliveryPricingSnapshot','promotionSnapshot','manualDiscountSnapshot'])assert.deepEqual(after[field],order[field]);assert.equal(after.payment.amountMinor,order.payment.amountMinor);assert.equal(after.payment.status,'pending');
writeFileSync(`/tmp/misechef-historical-recovery-${orderId}.json`,JSON.stringify({...proof,applied:true},null,2),{mode:0o600});console.log(JSON.stringify({applied:true,orderId,attemptId,financialSnapshotsPreserved:true,auditId:'noncreation_'+attemptId}));

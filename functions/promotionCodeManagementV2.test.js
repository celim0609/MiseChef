import test from 'node:test';
import assert from 'node:assert/strict';
import {managePromotionCodes,readCheckoutCode,writeCodeReservation,writeCommittedPosCode,prepareCodeTransition} from './storePromotionCodes.js';
const now=new Date('2026-12-03T04:00:00Z');
function fixture(){
 const docs={'workspaces/s':{ownerId:'owner',subscriptionPlan:'business',subscriptionStatus:'active'},'workspaceMembers/s_manager':{role:'Manager',status:'Active'}};
 let serial=0; const ref=path=>({id:path.split('/').at(-1),path,get:async()=>snap(ref(path)),collection:n=>coll(`${path}/${n}`)});
 const snap=r=>({ref:r,exists:!!docs[r.path],data:()=>structuredClone(docs[r.path])});
 const coll=p=>({doc:(id=`auto${++serial}`)=>ref(`${p}/${id}`)});
 const db={collection:coll,runTransaction:async fn=>{let writing=false;const writes=[];const tx={get:async r=>{assert.equal(writing,false,'all reads precede writes');return snap(r);},set:(r,v)=>{writing=true;writes.push(()=>{docs[r.path]=structuredClone(v);});},create:(r,v)=>{writing=true;writes.push(()=>{assert.ok(!docs[r.path]);docs[r.path]=structuredClone(v);});},update:(r,v)=>{writing=true;writes.push(()=>{docs[r.path]={...docs[r.path],...structuredClone(v)};});},delete:r=>{writing=true;writes.push(()=>delete docs[r.path]);}};const result=await fn(tx);for(const write of writes)write();return result;}};
 return {docs,db};
}
const config={version:2,code:'GG3DAY',active:true,membersOnly:false,percentageBps:2000,discountType:'fixed',fixedMinor:570,capMinor:100000,dailyLimit:1,totalLimit:10,startsAt:'2026-01-01T00:00:00Z',endsAt:null,minimumSubtotalMinor:0,minimumQuantity:3,productIds:[],categories:[],requiredDates:['2026-12-07','2026-12-08','2026-12-09'],repeatPerBundle:true,allowAutomaticStacking:false,excludeAddOns:true};
test('Owner-only deletion/restore, manager edits, independent duplicate counters and full audit',async()=>{
 const {db,docs}=fixture(); const manage=(uid,input)=>managePromotionCodes({db,uid,input:{workspaceId:'s',...input},now});
 await manage('manager',{action:'save',id:'code',config});
 docs['storePromotionCodes/code'].redeemedCount=2;
 await assert.rejects(manage('manager',{action:'delete',id:'code',confirmed:true}),/Only the Owner/);
 await assert.rejects(manage('owner',{action:'delete',id:'code'}),/Confirm/);
 await assert.rejects(manage('owner',{action:'save',id:'code',config:{...config,code:'NEWCODE'}}),/identity/);
 await manage('owner',{action:'delete',id:'code',confirmed:true});
 assert.ok(docs['storePromotionCodes/code'].deletedAt);assert.equal(docs['storePromotionCodes/code'].redeemedCount,2);
 await assert.rejects(manage('manager',{action:'activate',id:'code'}),/Restore/);
 await assert.rejects(manage('manager',{action:'restore',id:'code'}),/Only the Owner/);
 const copy=await manage('manager',{action:'duplicate',id:'code',code:'GGNEW'});
 assert.equal(copy.code.redeemedCount,0);assert.equal(copy.code.reservedCount,0);assert.equal(copy.code.active,false);assert.ok(!copy.code.deletedAt);
 await manage('owner',{action:'restore',id:'code'});assert.equal(docs['storePromotionCodes/code'].active,false);assert.equal(docs['storePromotionCodes/code'].deletedAt,null);
 await manage('manager',{action:'activate',id:'code'});assert.equal(docs['storePromotionCodes/code'].active,true);
 const audit=Object.entries(docs).filter(([p])=>p.includes('/changes/')).map(([,v])=>v);assert.equal(audit.length,5);assert.ok(audit.every(v=>v.actorUid&&v.createdAt&&v.config));
 await assert.rejects(manage('outsider',{action:'save',config}),/access/);
});
test('paid POS usage is committed atomically and cannot reuse an existing redemption',async()=>{
 const {db,docs}=fixture();await managePromotionCodes({db,uid:'owner',input:{workspaceId:'s',action:'save',id:'code',config},now});
 await db.runTransaction(async transaction=>{const r=await readCheckoutCode({db,transaction,storeId:'s',code:'GG3DAY',memberUid:'',orderId:'paid-order',now});writeCommittedPosCode(transaction,r,{discountMinor:570});});
 assert.equal(docs['storePromotionCodes/code'].redeemedCount,1);assert.equal(docs['storePromotionCodes/code'].reservedCount,0);
 assert.equal(docs['storePromotionCodes/code/redemptions/paid-order'].state,'committed');
 await assert.rejects(db.runTransaction(transaction=>readCheckoutCode({db,transaction,storeId:'s',code:'GG3DAY',memberUid:'',orderId:'paid-order',now})),/already reserved/);
});
test('unpaid POS usage reserves once, cancellation releases once, captured payment commits once',async()=>{
 for(const nextState of ['released','committed']){
  const {db,docs}=fixture();await managePromotionCodes({db,uid:'owner',input:{workspaceId:'s',action:'save',id:'code',config},now});
  const order={id:'pending-order',promotionCodeSnapshot:{codeId:'code',discountMinor:570}};
  await db.runTransaction(async transaction=>{const r=await readCheckoutCode({db,transaction,storeId:'s',code:'GG3DAY',memberUid:'member',orderId:order.id,now});writeCodeReservation(transaction,r,order.promotionCodeSnapshot);});
  assert.equal(docs['storePromotionCodes/code'].reservedCount,1);
  await assert.rejects(db.runTransaction(transaction=>readCheckoutCode({db,transaction,storeId:'s',code:'GG3DAY',memberUid:'member',orderId:'another',now})),/already reserved/);
  for(let i=0;i<2;i++)await db.runTransaction(async transaction=>{const write=await prepareCodeTransition({db,transaction,order,nextState,paidAt:now.toISOString(),now,reason:'synthetic-test'});write();});
  assert.equal(docs['storePromotionCodes/code'].reservedCount,0);assert.equal(docs['storePromotionCodes/code'].redeemedCount,nextState==='committed'?1:0);assert.equal(docs['storePromotionCodes/code/redemptions/pending-order'].state,nextState);
 }
});

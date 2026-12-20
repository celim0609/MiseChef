import test from 'node:test';import assert from 'node:assert/strict';
import {POS_TRIP_PRICING_RELEASE as release,productionTripPricingUiEnabled as ui,productionTripPricingWritesEnabled as writes} from './posTripPricingRelease.js';
const input={workspaceId:release.workspaceId,storeId:release.storeId},db={projectId:release.projectId};
const env={GCLOUD_PROJECT:release.projectId,SELLING_WORKSPACE_ID:release.workspaceId,PUBLIC_SITE_ORIGIN:release.origin};
test('Production release enables only the exact reviewed Store/workspace and production browser build',()=>{
 assert.equal(ui({productionBuild:true,projectId:db.projectId,...input}),true);
 for(const patch of [{productionBuild:false},{productionBuild:undefined},{projectId:'misechef-beta-fa4bf'},{projectId:'demo-misechef-preview'},{workspaceId:'another'},{storeId:'another'}])assert.equal(ui({productionBuild:true,projectId:db.projectId,...input,...patch}),false);
 assert.equal(ui(),false);assert.ok(Object.isFrozen(release));
});
test('server release gate requires database, runtime project, merchant and public origin agreement',()=>{
 assert.equal(writes(db,input,env),true);assert.equal(writes(db,input,{...env,GCLOUD_PROJECT:undefined,GOOGLE_CLOUD_PROJECT:release.projectId}),true);
 for(const changed of [{GCLOUD_PROJECT:''},{GCLOUD_PROJECT:'misechef-beta-fa4bf'},{GOOGLE_CLOUD_PROJECT:'misechef-beta-fa4bf'},{SELLING_WORKSPACE_ID:''},{SELLING_WORKSPACE_ID:'other'},{PUBLIC_SITE_ORIGIN:'https://misechef-beta-fa4bf.web.app'}])assert.equal(writes(db,input,{...env,...changed}),false);
 for(const projectId of ['misechef-beta-fa4bf','demo-misechef-preview','other'])assert.equal(writes({projectId},input,env),false);
 for(const changed of [{workspaceId:'other'},{storeId:'other'},{storeId:undefined}])assert.equal(writes(db,{...input,...changed},env),false);
 assert.equal(writes(undefined,undefined,{}),false);
});
test('emulator spoofing and development flags can never activate the Production path',()=>{
 for(const flag of ['FUNCTIONS_EMULATOR','FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','POS_TRIP_CHARGES_DEV'])assert.equal(writes(db,input,{...env,[flag]:'true'}),false);
 assert.equal(writes(db,{...input,productionTripPricing:true,isolatedTripCharges:true},{...env,PUBLIC_SITE_ORIGIN:''}),false);
});

test('real save logic uses the scoped cloud path while retaining role, unresolved-charge and atomic financial validation (in-memory DB only)',async()=>{
 const {saveManualPosOrder}=await import('./manualPosOrders.js'),{copyCustomerCharge}=await import('./posTripCharges.js');
 const names=['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','SELLING_WORKSPACE_ID','PUBLIC_SITE_ORIGIN','FUNCTIONS_EMULATOR','FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','POS_TRIP_CHARGES_DEV'];
 const before=Object.fromEntries(names.map(k=>[k,process.env[k]]));
 try{
  for(const k of names)delete process.env[k];Object.assign(process.env,env);
  const docs=new Map([[`workspaces/${input.workspaceId}`,{ownerId:'owner',subscriptionPlan:'professional',subscriptionStatus:'active'}],...[['manager','Manager'],['chef','Chef']].map(([uid,role])=>[`workspaceMembers/${input.workspaceId}_${uid}`,{workspaceId:input.workspaceId,userId:uid,role,status:'Active'}])]);let counter=0;
  const snapshot=ref=>({exists:docs.has(ref.path),data:()=>structuredClone(docs.get(ref.path))});
  const collection=path=>({doc:(id=`synthetic${++counter}`)=>{const ref={path:path+'/'+id,id,get:async()=>snapshot(ref),collection:child=>collection(path+'/'+id+'/'+child)};return ref;},where(){return this;},limit(){return{query:true};}});
  const fakeDb={projectId:release.projectId,collection,async runTransaction(fn){const pending=[];const tx={get:async ref=>ref.query?{empty:true}:snapshot(ref),create:(ref,value)=>pending.push([ref.path,structuredClone(value)]),set:(ref,value)=>pending.push([ref.path,structuredClone(value)])};const result=await fn(tx);for(const[path,value]of pending)docs.set(path,value);return result;}};
  const line={custom:{name:'Synthetic only',unitPrice:10},quantity:2,date:'2026-12-21',time:'12:00',method:'delivery',deliveryArrangement:'customer',deliveryAddress:'Synthetic school',destination:{formattedAddress:'Synthetic school'}};
  const base={...input,slug:'synthetic',source:'whatsapp',customerName:'Synthetic',lines:[line],tripCharges:copyCustomerCharge(0,[line]),requestId:'release-owner-synthetic-0001'};
  const loadCheckout=async()=>({store:{id:input.storeId,workspaceId:input.workspaceId,slug:'synthetic',name:'Synthetic',currency:'MYR',country:'MY',timeZone:'Asia/Kuala_Lumpur',deliveryEnabled:true,orderDays:['monday','tuesday','wednesday','thursday','friday','saturday','sunday'],earliestPickupDays:0,maximumAdvanceDays:30,unavailableDates:[]},products:[],sets:[],optionGroups:[],promotions:[]});
  const save=(uid,patch={})=>saveManualPosOrder({db:fakeDb,uid,input:{...base,...patch},loadCheckout,now:new Date('2026-12-18T03:00:00Z')});
  const initial=JSON.stringify([...docs]);await assert.rejects(save(undefined),{code:'unauthenticated'});await assert.rejects(save('outsider'),{code:'permission-denied'});assert.equal(JSON.stringify([...docs]),initial);
  await assert.rejects(save('chef'),/Owner|Manager|delivery|permission/i);assert.equal(JSON.stringify([...docs]),initial);
  await assert.rejects(save('owner',{tripCharges:[]}),/Resolve every/);assert.equal(JSON.stringify([...docs]),initial);
  const owner=await save('owner'),saved=docs.get('storeOrders/'+owner.orderId);assert.equal(saved.total,20);assert.equal(saved.payment.amountMinor,2000);assert.equal(saved.deliveryPricingSnapshot.version,2);assert.equal(saved.deliveryPricingSnapshot.totalMinor,0);assert.equal(saved.manualOrder.revision,1);
  const count=docs.size,again=await save('owner');assert.equal(again.orderId,owner.orderId);assert.equal(again.duplicate,true);assert.equal(docs.size,count);
  const manager=await save('manager',{requestId:'release-manager-synthetic-001',tripCharges:copyCustomerCharge(500,[line])});const charged=docs.get('storeOrders/'+manager.orderId);assert.equal(charged.total,25);assert.equal(charged.totals.deliveryFee,5);assert.equal(charged.payment.amountMinor,2500);assert.equal(charged.deliveryPricingSnapshot.totalMinor,500);
 }finally{for(const k of names){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k];}}
});

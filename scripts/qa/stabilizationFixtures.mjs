// Reusable synthetic Beta catalogue/workspaces. Never writes Production or existing Stores.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../../functions/package.json',import.meta.url));
const {initializeApp,applicationDefault}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const projectId='misechef-beta-fa4bf',file=process.argv[2]||'/tmp/misechef-stabilization-fixtures.json';
assert.ok(!process.env.FIRESTORE_EMULATOR_HOST);process.env.GOOGLE_CLOUD_QUOTA_PROJECT=projectId;
initializeApp({projectId,credential:applicationDefault()});const db=getFirestore();
if(existsSync(file)){const existing=JSON.parse(readFileSync(file));assert.equal(existing.projectId,projectId);for(const store of existing.stores){const w=(await db.collection('workspaces').doc(store.id).get()).data();assert.equal(w.syntheticQaRun,existing.runId);}console.log(JSON.stringify(existing,null,2));process.exit(0);}
const browserUid='n7zlkIAtOogOuRX4AZ3QFKRHKI02',secondOwner='6yGWqlSgt2UePe1F4xFGf3bBTj73';
const actor=await getAuth().getUser(browserUid);await getAuth().getUser(secondOwner);
const now=new Date(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur'}).format(now),date=new Date(today+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+((8-date.getUTCDay())%7||7));const monday=date.toISOString().slice(0,10);
const runId=randomUUID(),stamp=now.toISOString(),image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#ddd"/><text x="50" y="100">QA ONLY</text></svg>');
const manifest={projectId,runId,today,monday,stores:[]};
for(const role of ['Owner','Manager']){
 const id=db.collection('workspaces').doc().id,slug='qa-stabilization-'+role.toLowerCase()+'-'+id.toLowerCase(),name='SYNTHETIC QA Stabilization '+role,ownerId=role==='Owner'?browserUid:secondOwner;
 const common={createdAt:stamp,updatedAt:stamp,syntheticQaRun:runId};const batch=db.batch();
 batch.create(db.collection('workspaces').doc(id),{...common,id,name,ownerId,country:'MY',type:'Other',subscriptionPlan:'professional',subscriptionStatus:'active',members:[{userId:browserUid,displayName:actor.displayName||'QA Operator',email:actor.email||'',role,status:'Active'}]});
 batch.create(db.collection('workspaceMembers').doc(id+'_'+browserUid),{...common,id:id+'_'+browserUid,workspaceId:id,workspaceName:name,userId:browserUid,email:actor.email||'',displayName:actor.displayName||'QA Operator',role,status:'Active'});
 batch.create(db.collection('stores').doc(id),{...common,id,workspaceId:id,slug,name,country:'MY',currency:'MYR',timeZone:'Asia/Kuala_Lumpur',createdBy:ownerId,logoUrl:'',coverImageUrl:'',description:'Isolated disposable QA Store; no customer fulfilment',contactInformation:'',businessWhatsApp:'',businessHours:'QA only',pickupEnabled:true,deliveryEnabled:true,pickupLocations:[{id:'qa-counter',name:'QA Counter — DO NOT FULFIL',address:'Suria KLCC, Kuala Lumpur'}],pickupSessions:['Lunch'],pickupOperatingHours:{start:'08:00',end:'22:00'},orderDays:['monday','tuesday','wednesday','thursday','friday','saturday','sunday'],earliestPickupDays:0,maximumAdvanceDays:30,unavailableDates:[],delivery:{enabled:true,provider:'lalamove',environment:'sandbox',market:'MY',serviceType:'MOTORCYCLE',pickup:{address:'Suria KLCC, Kuala Lumpur',latitude:'3.1579',longitude:'101.7121',contactName:'Synthetic QA',phone:'+60123456789'},freeDelivery:{enabled:false}},hostProgram:{enabled:false,rewardPercent:0,minimumQualifyingSales:0}});
 const product=(key,name,price,extra={})=>{const p={...common,id:id+'_'+key,storeId:id,workspaceId:id,name,description:'SYNTHETIC QA ONLY — DO NOT FULFIL',price,available:true,availableDay:'all',productType:'single',optionGroupIds:[],photoUrl:image,createdBy:ownerId,...extra};batch.create(db.collection('storeProducts').doc(p.id),p);return p.id;};
 const groupId=id+'_extras';batch.create(db.collection('storeOptionGroups').doc(groupId),{...common,id:groupId,storeId:id,workspaceId:id,name:'QA Add-ons',available:true,required:false,selectionType:'multiple',minimumSelections:0,maximumSelections:5,sortOrder:0,options:[{id:'egg',name:'QA Egg',priceAdjustment:2,available:true},{id:'rice',name:'QA Rice',priceAdjustment:0.75,available:true}],createdBy:ownerId});
 const lemon=product('lemon1390','Lemon baked chicken with garlic rice',13.9);
 const meal=product('meal','QA Meal RM14.30',14.3),customized=product('customized','QA Customized Meal',18.1,{optionGroupIds:[groupId]}),drink=product('drink','QA Drink',3.2),promo=product('promo','QA Promo Meal',20),fixed=product('fixed','QA Fixed RM13.58',20.01);
 const meals=Object.fromEntries(['mon','tue','wed','thu','fri'].map((day,index)=>[day,{name:'QA Weekly '+day,price:14.3+index,photoUrl:image,optionGroups:[{id:'protein',name:'QA Protein',type:'choose',required:true,selection:'single',options:[{id:'chicken',name:'Chicken',priceAdjustmentMinor:0,active:true},{id:'tofu',name:'Tofu',priceAdjustmentMinor:0,active:true}]},{id:'side',name:'QA Side',type:'add_side',required:false,selection:'multi',options:[{id:'egg',name:'Egg',priceAdjustmentMinor:200,active:true}]}]}]));
 const weekly=product('weekly','QA Weekly Plan',81.5,{available:true,productType:'weekly_meal_plan',weeklyMenuVersion:2,weeklyWeeks:{week1:{startMonday:monday,meals,discount:{type:'none',value:0}}}});
 const setId=id+'_combo';batch.create(db.collection('storeSets').doc(setId),{...common,id:setId,storeId:id,workspaceId:id,name:'QA Combo',price:16,available:true,groups:[{id:'main',name:'Main',required:true,selectionCount:1,options:[{productId:meal,priceAdjustment:0}]},{id:'drink',name:'Drink',required:true,selectionCount:1,options:[{productId:drink,priceAdjustment:0}]}],photoUrl:image,createdBy:ownerId});
 batch.create(db.collection('storePromotions').doc(id+'_auto'),{...common,id:id+'_auto',storeId:id,workspaceId:id,name:'QA Automatic 10%',active:true,type:'percentage',eligibleProductIds:[promo],percentageOff:10,minimumQuantity:0,minimumOrderAmount:0,startsAt:new Date(now.getTime()-86400000).toISOString(),endsAt:new Date(now.getTime()+30*86400000).toISOString(),priority:1});
 await batch.commit();manifest.stores.push({id,slug,name,role,browserUid,products:{lemon,meal,customized,drink,promo,fixed,weekly,set:setId},groupId});
}
writeFileSync(file,JSON.stringify(manifest,null,2),{mode:0o600});console.log(JSON.stringify(manifest,null,2));

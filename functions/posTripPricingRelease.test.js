import test from 'node:test';import assert from 'node:assert/strict';
import {POS_TRIP_PRICING_RELEASE as release,productionTripPricingUiEnabled as ui,productionTripPricingWritesEnabled as writes} from './posTripPricingRelease.js';
const input={workspaceId:release.workspaceId,storeId:release.storeId},db={projectId:release.projectId};
const env={GCLOUD_PROJECT:release.projectId,SELLING_WORKSPACE_ID:release.workspaceId,PUBLIC_SITE_ORIGIN:release.origin};
test('Forward recovery disables the reviewed scope and denies all the exact reviewed Store/workspace and production browser build',()=>{
 assert.equal(ui({productionBuild:true,projectId:db.projectId,...input}),false);
 for(const patch of [{productionBuild:false},{productionBuild:undefined},{projectId:'misechef-beta-fa4bf'},{projectId:'demo-misechef-preview'},{workspaceId:'another'},{storeId:'another'}])assert.equal(ui({productionBuild:true,projectId:db.projectId,...input,...patch}),false);
 assert.equal(ui(),false);assert.ok(Object.isFrozen(release));
});
test('server release gate requires database, runtime project, merchant and public origin agreement',()=>{
 assert.equal(writes(db,input,env),false);assert.equal(writes(db,input,{...env,GCLOUD_PROJECT:undefined,GOOGLE_CLOUD_PROJECT:release.projectId}),false);
 for(const changed of [{GCLOUD_PROJECT:''},{GCLOUD_PROJECT:'misechef-beta-fa4bf'},{GOOGLE_CLOUD_PROJECT:'misechef-beta-fa4bf'},{SELLING_WORKSPACE_ID:''},{SELLING_WORKSPACE_ID:'other'},{PUBLIC_SITE_ORIGIN:'https://misechef-beta-fa4bf.web.app'}])assert.equal(writes(db,input,{...env,...changed}),false);
 for(const projectId of ['misechef-beta-fa4bf','demo-misechef-preview','other'])assert.equal(writes({projectId},input,env),false);
 for(const changed of [{workspaceId:'other'},{storeId:'other'},{storeId:undefined}])assert.equal(writes(db,{...input,...changed},env),false);
 assert.equal(writes(undefined,undefined,{}),false);
});
test('emulator spoofing and development flags can never activate the Production path',()=>{
 for(const flag of ['FUNCTIONS_EMULATOR','FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','POS_TRIP_CHARGES_DEV'])assert.equal(writes(db,input,{...env,[flag]:'true'}),false);
 assert.equal(writes(db,{...input,productionTripPricing:true,isolatedTripCharges:true},{...env,PUBLIC_SITE_ORIGIN:''}),false);
});

test('forward recovery retains the approved hard rejection of new V2 persistence without opening a database',async()=>{
 const {saveManualPosOrder}=await import('./manualPosOrders.js');
 const fakeDb={projectId:release.projectId,collection(){throw Error('No database read permitted');}};
 await assert.rejects(saveManualPosOrder({db:fakeDb,uid:'synthetic',input:{...input,tripCharges:[],requestId:'recovery-deny-synthetic-001'},isolatedTripCharges:true}),/restricted/);
});

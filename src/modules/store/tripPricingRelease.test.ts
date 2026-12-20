import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import ts from 'typescript';
import {POS_TRIP_PRICING_RELEASE as release,productionTripPricingUiEnabled} from '../../../functions/posTripPricingRelease.js';
const source=readFileSync(new URL('./ManualPosOrders.tsx',import.meta.url),'utf8'),expression=source.match(/const tripPricing = (.*);/)![1].replaceAll('import.meta.env','env');
const gate=new Function('productionTripPricingUiEnabled',ts.transpileModule(`return ({env,posFullAccess=false,editing,workspaceId,storeId})=>${expression};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText)(productionTripPricingUiEnabled);
const context={env:{PROD:true,DEV:false,VITE_FIREBASE_PROJECT_ID:release.projectId},posFullAccess:true,workspaceId:release.workspaceId,storeId:release.storeId};
test('actual Manual POS gate activates only authorized Production scope, keeps legacy orders legacy and retains emulator opt-in',()=>{
 assert.equal(gate(context),true);assert.equal(gate({...context,posFullAccess:false}),false);
 for(const editing of [{},{deliveryPricingSnapshot:{version:1}}])assert.equal(gate({...context,editing}),false);
 assert.equal(gate({...context,editing:{deliveryPricingSnapshot:{version:2}}}),true);
 for(const patch of [{storeId:'other'},{workspaceId:'other'},{env:{...context.env,VITE_FIREBASE_PROJECT_ID:'misechef-beta-fa4bf'}},{env:{...context.env,PROD:false}}])assert.equal(gate({...context,...patch}),false);
 assert.equal(gate({...context,env:{DEV:true,PROD:false,VITE_FIREBASE_PROJECT_ID:'demo-misechef-preview',VITE_USE_FIREBASE_EMULATORS:'true',VITE_POS_TRIP_CHARGES_DEV:'true'}}),true);
});
test('all personally accepted Manual POS JSX stays byte-identical during activation',()=>{
 const jsx=source.slice(source.indexOf('  return (\n    <section'));
 assert.equal(createHash('sha256').update(jsx).digest('hex'),'4bff54347cacf029c0ad7fb28b6c4ec2769dbd8f0449dac13933a9e49218613b');
});

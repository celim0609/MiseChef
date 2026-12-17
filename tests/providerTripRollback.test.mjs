import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {fixture,financial,line} from './fixtures/providerTripFixture.mjs';
import {previewMerchantDelivery,confirmMerchantDelivery} from '../functions/storeManualDelivery.js';
const root=process.env.POS_TRIP_OPERATIONAL_ROLLBACK_ROOT;
assert.ok(root,'Identify the separately committed operational rollback worktree.');
const rollback=file=>import(pathToFileURL(path.join(root,file)).href);
test('operational rollback preserves known/uncertain V2 booking states, financial acceptance and production environment binding',async()=>{
 const {previewMerchantDelivery:preview,confirmMerchantDelivery:confirm,reconcileMerchantDelivery:reconcile}=await rollback('functions/storeManualDelivery.js');
 const {refreshFulfilmentDelivery:refresh,cancelFulfilmentDelivery:cancel}=await rollback('functions/storeDelivery.js');
 const {saveManualPosOrder}=await rollback('functions/manualPosOrders.js');
 for(const uncertain of [false,true]){const f=await fixture();try{
  // Production-labelled FAKE provider in a demo emulator; no network/provider credentials exist.
  f.provider.environment='production';await f.db.doc('stores/'+f.id).update({'delivery.environment':'production'});
  const before=financial(await f.read()),p=await previewMerchantDelivery(f.args);f.setTimeout(uncertain);
  if(uncertain)await assert.rejects(confirmMerchantDelivery({...f.args,previewId:p.id,confirmed:true}),/timeout/);else await confirmMerchantDelivery({...f.args,previewId:p.id,confirmed:true});
  const order=await f.read(),operation=structuredClone(order.fulfilmentOperations[f.args.fulfilmentId]);
  await assert.rejects(preview(f.args),/disabled|locked/);await assert.rejects(saveManualPosOrder({db:f.db,uid:f.uid,isolatedTripCharges:true,input:{tripCharges:[],requestId:'synthetic-rollback-deny'}}),/restricted/);
  const duplicate=await confirm({...f.args,previewId:p.id,confirmed:true});assert.equal(duplicate.status,uncertain?'outcome_unknown':'created');assert.deepEqual((await f.read()).fulfilmentOperations[f.args.fulfilmentId],operation);
  await f.db.doc('stores/'+f.id).update({'delivery.enabled':false,'delivery.environment':'sandbox'});
  if(uncertain){await assert.rejects(reconcile(f.args),/No booking ID/);const quoteId=operation.dispatch.operationalQuote.quotationId;
   const retrieve=f.provider.retrieveOrder;f.provider.retrieveOrder=async({orderId})=>({...await retrieve({orderId}),quotationId:quoteId});
   await reconcile({...f.args,providerOrderId:'synthetic-existing-booking'});
  }else await refresh(f.args);
  await cancel(f.args);assert.equal((await f.read()).fulfilmentOperations[f.args.fulfilmentId].dispatch.status,'provider_terminal');assert.equal(financial(await f.read()),before);assert.equal(f.submissions.length,1);
 }finally{await f.close();}}
});

test('preserved Phase 1B rollback SHA retains data but cannot operate new production-labelled trip context',async()=>{
 const root=process.env.POS_TRIP_PREVIOUS_ROLLBACK_ROOT;assert.ok(root);
 const {refreshFulfilmentDelivery:previousRefresh}=await import(pathToFileURL(path.join(root,'functions/storeDelivery.js')).href);
 const f=await fixture();try{f.provider.environment='production';await f.db.doc('stores/'+f.id).update({'delivery.environment':'production'});const p=await previewMerchantDelivery(f.args);await confirmMerchantDelivery({...f.args,previewId:p.id,confirmed:true});const before=JSON.stringify(await f.read());await assert.rejects(previousRefresh(f.args),/environment/);assert.equal(JSON.stringify(await f.read()),before);assert.equal(f.submissions.length,1);}finally{await f.close();}
});

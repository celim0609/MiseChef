import test from 'node:test';
import assert from 'node:assert/strict';
import {createGroupDeliveryPlaces} from './groupDeliveryPlaces.js';
import {plannerLocation,plannerQuotationProvider} from './smartDeliveryLocations.js';
import {createLalamoveSandboxProvider} from './lalamoveSandbox.js';
test('autocomplete bias follows configured coordinates while callers without a bias retain their request',async()=>{
 for(const bias of [undefined,{latitude:4.64,longitude:101.14},{latitude:3.1,longitude:101.7}]) {
  const places=createGroupDeliveryPlaces({accessToken:async()=> 'test',fetchImpl:async(url,options)=>{
   const body=JSON.parse(options.body);
   assert.deepEqual(body.includedRegionCodes,['my']);
   if(bias){assert.deepEqual(body.locationBias.circle.center,bias);assert.deepEqual(body.origin,bias);assert.equal(body.locationRestriction,undefined);}
   else assert.equal(body.locationBias,undefined);
   return {ok:true,json:async()=>({suggestions:[]})};
  }});
  await places.search('Public address','en','session',bias);
 }
});
test('resolved location exposes complete address and straight-line distance separately from grouping',()=>{
 const store={delivery:{pickup:{latitude:4.64,longitude:101.14}}};
 const result=plannerLocation(store,{formattedAddress:'33, Full Address, MY',latitude:4.65,longitude:101.14});
 assert.equal(result.address,'33, Full Address, MY');
 assert.ok(result.kitchenDistanceKm > 1);
 assert.match(result.coverageNotice,/confirms route coverage when quoting/);
 assert.throws(()=>plannerLocation(store,{address:'bad',latitude:NaN,longitude:0}),/Invalid kitchen or destination coordinates/);
});
test('unsupported route cache prevents repeated provider calls and diagnostics omit personal data',async()=>{
 let calls=0; const logs=[];const warn=console.warn;
 console.warn=value=>logs.push(value);
 try{
  const provider=plannerQuotationProvider({environment:'sandbox',getCityInfo:async()=>[],createQuote:async()=>{
   calls++;const e=Error('unsupported');e.details={providerCode:'ERR_OUT_OF_SERVICE_AREA',requestId:'safe-ref',fields:[]};e.status=422;throw e;
  }});
  const request={market:'MY',data:{serviceType:'MOTORCYCLE',scheduleAt:'2030-01-01T00:00:00Z',isRouteOptimized:false,stops:[{address:'private address',coordinates:{lat:'4.1234567',lng:'101.7654321'}},{address:'private recipient',coordinates:{lat:'3.1234567',lng:'101.7654321'}}]}};
  await assert.rejects(provider.createQuote(request),/unsupported/);
  await assert.rejects(provider.createQuote(request),/recently rejected/);
  assert.equal(calls,1);
  assert.doesNotMatch(logs.join(),/private|4\.1234567|3\.1234567|101\.7654321/);
  assert.equal(JSON.parse(logs[0]).stops[1].latitudeDecimals,7);
 }finally{console.warn=warn;}
});
test('quotation errors identify coordinate JSON pointers and never suggest booking contacts',async()=>{
 const previous=globalThis.fetch;
 try{
  for(const providerCode of ['ERR_INVALID_FIELD','ERR_MISSING_FIELD','ERR_INVALID_PHONE_NUMBER','ERR_OUT_OF_SERVICE_AREA','ERR_INVALID_SERVICE_TYPE']){
   globalThis.fetch=async()=>new Response(JSON.stringify({errors:[{id:providerCode,detail:'/data/stops/1/coordinates/lat'}]}),{status:422});
   await assert.rejects(createLalamoveSandboxProvider({apiKey:'test-key',apiSecret:'test-secret'}).createQuote({market:'MY',data:{}}),e=>{
    assert.equal(e.details.operation,'quotation');assert.deepEqual(e.details.fields,['stops[1].coordinates.lat']);
    assert.doesNotMatch(e.message,/phone|country code|stop ID|sender|recipient/i);return true;
   });
  }
 }finally{globalThis.fetch=previous;}
});

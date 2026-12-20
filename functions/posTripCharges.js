import {createHash} from 'node:crypto';
import {HttpsError} from 'firebase-functions/v2/https';
import {deliveryTripIdentity} from './deliveryTripIdentity.js';
import {posScheduleTime} from './posWeeklyDay.js';
const fail=message=>{throw new HttpsError('failed-precondition',message);};
const minor=value=>Number.isSafeInteger(value)&&value>=0&&value<=10000000;
export const TRIP_CHARGE_VERSION=2;
// Global writes remain disabled. The separate reviewed Production Store allowlist and local synthetic opt-in are scoped independently.
export const TRIP_CHARGE_WRITES_ENABLED=false;
// Local callable opt-in requires Functions + Firestore emulators and a synthetic project.
export const isolatedTripChargeDevelopment=(db,env=process.env)=>env.FUNCTIONS_EMULATOR==='true'&&env.POS_TRIP_CHARGES_DEV==='true'&&Boolean(env.FIRESTORE_EMULATOR_HOST)&&String(db.projectId||'').startsWith('demo-');
export function tripChargeBinding(day){
 const identity=deliveryTripIdentity(day);
 if(day.tripId && day.tripId!==identity)fail('Delivery trip identity changed. Review delivery charges.');
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.time||''))fail('Choose a valid delivery time.');
 return {tripId:identity,binding:createHash('sha256').update(JSON.stringify([identity,day.time,day.deliveryArrangement])).digest('hex')};
}
export function tripScheduleState(store,day,now=new Date()){
 const instant=posScheduleTime(store,day.date,day.time);
 if(!Number.isFinite(instant))fail('Choose a valid delivery schedule.');
 return instant>now.getTime()?'future':'elapsed';
}
export function copyCustomerCharge(amountMinor,trips){
 if(!minor(amountMinor))fail('Enter a valid customer delivery charge.');
 return trips.filter(day=>day.method==='delivery').map(day=>({...tripChargeBinding(day),source:'manual',amountMinor}));
}
export function resolveTripCharges({store,fulfilments,charges,uid,fullAccess,expectedRevision,currentRevision,verifiedQuotes=new Map(),now=new Date()}){
 if(!uid)throw new HttpsError('unauthenticated','Sign in to price delivery.');
 if(!fullAccess)throw new HttpsError('permission-denied','Only Owner or Manager can resolve delivery charges.');
 if(!Number.isSafeInteger(currentRevision)||currentRevision<0||expectedRevision!==currentRevision)fail('Order revision changed. Reload before saving.');
 if(!Array.isArray(charges)||!Array.isArray(fulfilments))fail('Review delivery trips.');
 const entries=new Map();for(const charge of charges){if(!charge||entries.has(charge.tripId))fail('Duplicate delivery charge.');entries.set(charge.tripId,charge);}
 const days=[],seen=new Set();let totalMinor=0;
 for(const day of fulfilments){
  if(day.method==='pickup')continue;
  if(day.method!=='delivery'||!['store','customer'].includes(day.deliveryArrangement))fail('Resolve the delivery arrangement.');
  const identity=tripChargeBinding(day);if(seen.has(identity.tripId))fail('Group meals into one canonical delivery trip.');seen.add(identity.tripId);
  const charge=entries.get(identity.tripId);if(!charge||charge.source==='unset'||charge.amountMinor===undefined)fail('Resolve every customer delivery charge before checkout.');
  if(charge.binding!==identity.binding)fail('Delivery details changed. Review the customer charge.');
  if(!minor(charge.amountMinor))fail('Enter a valid customer delivery charge.');
  if(Object.keys(charge).some(k=>!['tripId','binding','source','amountMinor','quoteSnapshotId'].includes(k)))fail('Unexpected customer charge fields.');
  if(charge.source==='manual'){if(charge.quoteSnapshotId!==undefined)fail('Manual charges cannot inherit a quotation.');}
  else if(charge.source==='quoted'){
   if(day.deliveryArrangement!=='store'||tripScheduleState(store,day,now)!=='future')fail('Only future Store delivery can use a quotation.');
   const quote=verifiedQuotes.get(charge.quoteSnapshotId+':'+identity.tripId)||verifiedQuotes.get(charge.quoteSnapshotId);
   if(!quote||quote.uid!==uid||quote.tripId!==identity.tripId||quote.binding!==identity.binding||quote.customerChargeMinor!==charge.amountMinor||Date.parse(quote.expiresAt)<=now.getTime()+5000||!Number.isFinite(Date.parse(quote.expiresAt)))fail('Delivery quotation changed or expired.');
  }else fail('Resolve the customer charge source.');
  totalMinor+=charge.amountMinor;if(!minor(totalMinor))fail('Delivery total exceeds the supported limit.');
  days.push({...identity,date:day.date,time:day.time,deliveryArrangement:day.deliveryArrangement,customerChargeMinor:charge.amountMinor,customerDeliveryFee:charge.amountMinor/100,source:charge.source,...(charge.source==='quoted'?{quoteSnapshotId:charge.quoteSnapshotId,...Object.fromEntries(Object.entries(verifiedQuotes.get(charge.quoteSnapshotId+':'+identity.tripId)||verifiedQuotes.get(charge.quoteSnapshotId)||{}).filter(([k,v])=>['providerDeliveryFee','collectedBufferMinor','maximumExtraCostMinor','environment','destination'].includes(k)&&v!==undefined))}:{})});
 }
 if(entries.size!==seen.size)fail('Remove charges that do not belong to a delivery trip.');
 return {version:TRIP_CHARGE_VERSION,mode:'trip_charges',currency:store.currency||'MYR',revision:currentRevision,totalMinor,customerDeliveryFee:totalMinor/100,finalDeliveryTotal:totalMinor/100,days};
}
// Existing totals remain authoritative for saved legacy and paid records. Never sum formats.
export function savedCustomerDeliveryFee(order){
 const saved=order.totals?.deliveryFee;
 if(saved!==undefined){if(!Number.isFinite(saved)||saved<0)fail('Invalid saved delivery total.');return saved;}
 const snapshot=order.deliveryPricingSnapshot||order.posDeliveryPricing;
 if(snapshot?.version===TRIP_CHARGE_VERSION){if(!minor(snapshot.totalMinor))fail('Invalid saved trip pricing.');return snapshot.totalMinor/100;}
 const legacy=snapshot?.customerDeliveryFee ?? order.posDeliveryPricing?.customerDeliveryFee;
 return Number.isFinite(legacy)&&legacy>=0?legacy:undefined;
}
export function assertAcceptedTripPricing(order){
 const snapshot=order.deliveryPricingSnapshot;if(snapshot?.version!==2)return;
 if(!minor(snapshot.totalMinor)||snapshot.revision!==order.manualOrder?.revision||snapshot.totalMinor!==Math.round((order.totals?.deliveryFee??NaN)*100)||order.payment?.amountMinor!==Math.round(order.total*100))fail('Accepted delivery pricing changed. Reload before payment.');
 if(!Array.isArray(snapshot.days)||snapshot.days.some(d=>!minor(d.customerChargeMinor))||new Set(snapshot.days.map(d=>d.tripId)).size!==snapshot.days.length||snapshot.days.reduce((n,d)=>n+d.customerChargeMinor,0)!==snapshot.totalMinor)fail('Accepted trip charges do not reconcile.');
}

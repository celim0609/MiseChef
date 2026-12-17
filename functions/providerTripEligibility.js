import {HttpsError} from 'firebase-functions/v2/https';
import {canonicalFulfilmentMethod} from './storeFulfilmentCanonical.js';
import {posScheduleTime} from './posWeeklyDay.js';
import {validCalendarDate} from './storeWeeklyMealPlan.js';
import {assertAcceptedTripPricing,tripChargeBinding} from './posTripCharges.js';
const fail=message=>{throw new HttpsError('failed-precondition',message);};

// A read-only operational view. Never merge it into the canonical financial order.
export function tripOperationalOrder(order,entry,store={},recovery=false){
 const saved=order.fulfilmentOperations?.[entry.id]?.bookingContext;
 const needsContext=!order.delivery?.pickup || !(order.delivery?.quote?.serviceType||order.deliveryPricingSnapshot?.firstQuote?.serviceType);
 const config=store.delivery;
 let context;
 if(recovery&&saved)context=saved;
 else if(needsContext&&entry.deliveryArrangement==='store'){
  if(store.workspaceId!==order.workspaceId||store.currency!=='MYR'||config?.enabled!==true||config.provider!=='lalamove'||config.market!=='MY'||!config.environment||!config.serviceType)fail('Delivery is not configured for this Store.');
  context={environment:config.environment,fulfilmentMethod:'delivery',pickup:config.pickup||{},quote:{serviceType:config.serviceType},timeZone:store.timeZone||'Asia/Kuala_Lumpur'};
 }
 const timeZone=context?.timeZone||store.timeZone||order.delivery?.schedule?.timeZone||'Asia/Kuala_Lumpur';
 return {...order,...(context?{delivery:context}:{}),bookingTimeZone:timeZone};
}
export function assertProviderTripEligibility(order,entry,provider,now=Date.now()){
 if(canonicalFulfilmentMethod(order,entry)!=='delivery'||entry.deliveryArrangement==='customer'||(entry.deliveryArrangement!==undefined&&entry.deliveryArrangement!=='store'))fail('Only Store-arranged delivery trips may request Lalamove.');
 if(order.deliveryPricingSnapshot?.version===2){
  assertAcceptedTripPricing(order);
  if(entry.deliveryArrangement!=='store')fail('Resolve the Store delivery arrangement.');
  const charge=order.deliveryPricingSnapshot.days.find(day=>day.tripId===entry.tripId);
  if(!charge||charge.binding!==tripChargeBinding(entry).binding)fail('Delivery trip details changed. Review the saved charge before booking.');
 }
 if(order.deletedAt||order.historicalOrder||order.recordType==='pos_historical_audit'||order.groupDelivery||order.delivery?.arrangedExternally===true||order.payment?.curlecEnvironment==='test'||order.payment?.status!=='paid'||['Completed','Cancelled'].includes(order.fulfilmentStatus)||order.fulfilmentCompletion?.[entry.id]||order.fulfilmentOperations?.[entry.id]?.kitchenStatus!=='Ready')fail('Only paid, Ready delivery fulfilments can request Lalamove.');
 if(order.deliveryFeeReviewRequired)fail('Delivery address changed. Review the saved delivery fee before booking.');
 if((order.delivery?.environment||(provider.environment==='sandbox'?'sandbox':''))!==provider.environment)fail('Delivery environment does not match this Firebase project.');
 if(!validCalendarDate(entry.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time||''))fail('Choose a valid future delivery time before requesting Lalamove.');
 const at=posScheduleTime({timeZone:order.bookingTimeZone},entry.date,entry.time);
 if(!Number.isFinite(at)||at<=now)fail('Choose a valid future delivery time before requesting Lalamove.');
 return {mode:'preorder',date:entry.date,time:entry.time,timeZone:order.bookingTimeZone||'Asia/Kuala_Lumpur'};
}
export function savedTripBookingContext(order){
 const delivery=order.delivery;
 return {environment:delivery.environment||'sandbox',fulfilmentMethod:'delivery',pickup:delivery.pickup,quote:{serviceType:delivery.quote?.serviceType||order.deliveryPricingSnapshot?.firstQuote?.serviceType},...(delivery.recipient?{recipient:delivery.recipient}:{}),timeZone:order.bookingTimeZone};
}

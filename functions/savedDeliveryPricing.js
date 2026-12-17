// Saved financial projection shared by customer documents and reporting. No live provider data.
export function acceptedDeliveryTotal(order){
 const snapshot=order.deliveryPricingSnapshot;
 if(snapshot?.version===2){
  if(!Number.isSafeInteger(snapshot.totalMinor)||snapshot.totalMinor<0||!Array.isArray(snapshot.days))throw Error('Invalid accepted delivery pricing.');
  const sum=snapshot.days.reduce((n,d)=>{if(!Number.isSafeInteger(d.customerChargeMinor)||d.customerChargeMinor<0||(d.customerDeliveryFee!==undefined&&Math.round(d.customerDeliveryFee*100)!==d.customerChargeMinor))throw Error('Invalid accepted trip charge.');return n+d.customerChargeMinor;},0);
  if(new Set(snapshot.days.map(d=>d.tripId)).size!==snapshot.days.length || sum!==snapshot.totalMinor || (order.totals?.deliveryFee!==undefined&&Math.round(order.totals.deliveryFee*100)!==sum))throw Error('Accepted delivery totals do not reconcile.');
  return sum/100;
 }
 const value=order.totals?.deliveryFee??order.posDeliveryPricing?.customerDeliveryFee??snapshot?.finalDeliveryTotal??order.delivery?.pricing?.customerDeliveryFee??snapshot?.customerDeliveryFee;
 return typeof value==='number'&&Number.isFinite(value)&&value>=0?value:undefined;
}

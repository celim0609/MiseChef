// Browser-safe draft projection. The server independently rebuilds and validates every trip.
import {getWeeklyDates} from './storeWeeklyMealPlan.js';
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(x=>x.toString(16).padStart(2,'0')).join('');
export async function draftDeliveryTrips(lines,products,hash=sha){
 const trips=new Map();
 for(const line of lines){if(line.method!=='delivery')continue;
  if(!['store','customer'].includes(line.deliveryArrangement))throw Error('Confirm the delivery arrangement.');
  const address=String(line.deliveryAddress||line.destination?.formattedAddress||'').trim();if(!address)throw Error('Enter every delivery address.');
  const product=products.find(p=>p.id===line.selection?.productId);const dates=product?.productType==='weekly_meal_plan'&&!line.selection?.healthyLunchDate?getWeeklyDates(line.date):[line.date];
  if(!dates.length)throw Error('Choose valid service dates.');
  for(const date of dates){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(line.time||''))throw Error('Choose every delivery date and time.');
   const normalized=address.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');const tripId='trip_v1_'+(await hash(JSON.stringify([date,normalized,line.deliverySession?['explicit',line.deliverySession]:['default']]))).slice(0,32);
   const old=trips.get(tripId);if(old&&(old.time!==line.time||old.deliveryArrangement!==line.deliveryArrangement))throw Error('Review conflicting delivery times or arrangements; use explicit separate sessions.');
   const binding=await hash(JSON.stringify([tripId,line.time,line.deliveryArrangement]));trips.set(tripId,{tripId,binding,date,time:line.time,deliveryArrangement:line.deliveryArrangement,address});
  }
 }return [...trips.values()];
}
export function retainBoundCharges(trips,charges=[]){return trips.map(trip=>{const old=charges.find(c=>c.tripId===trip.tripId&&c.binding===trip.binding);return old||{tripId:trip.tripId,binding:trip.binding,source:'unset'};});}
export function manualDraftCharge(trip,amount){if(amount==='')return {tripId:trip.tripId,binding:trip.binding,source:'unset'};const n=Number(amount),minor=Math.round(n*100);if(!Number.isFinite(n)||n<0||minor>10000000||Math.abs(n*100-minor)>0.000001)throw Error('Enter a valid customer charge.');return {tripId:trip.tripId,binding:trip.binding,source:'manual',amountMinor:minor};}
export function draftChargeTotal(charges){if(charges.some(c=>c.source==='unset'||!Number.isSafeInteger(c.amountMinor)||c.amountMinor<0))return undefined;return charges.reduce((n,c)=>n+c.amountMinor,0)/100;}

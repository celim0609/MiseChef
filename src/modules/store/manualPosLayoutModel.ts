import {getWeeklyDates} from '../../../functions/storeWeeklyMealPlan.js';
import type {ManualLine,previewManualLines} from './manualPosPreview';
import type {StoreProduct} from './types';
// Display missing daily option editors even when pricing is incomplete. Never invent a price.
export function manualDisplayDays(lines:ManualLine[],products:StoreProduct[],preview:ReturnType<typeof previewManualLines>){
 const days=new Map(preview.days.map(day=>[day.date,{...day,entries:[...day.entries]}]));
 lines.forEach((line,index)=>{
  const plan=products.find(p=>p.id===(line.selection?.healthyLunchPlanId||line.selection?.productId));
  if(plan?.productType!=='weekly_meal_plan'||line.selection?.healthyLunchDate)return;
  for(const date of getWeeklyDates(line.date)){
   const day=days.get(date)||{date,totalMinor:0,entries:[]};
   if(!day.entries.some(entry=>entry.index===index))day.entries.push({index,name:preview.rows[index].name,quantity:line.quantity,time:line.time,method:line.method,amountMinor:null,package:true});
   days.set(date,day);
  }
 });
 return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

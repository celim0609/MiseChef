import {getWeeklyDates,hasRotationMenu,resolvePlanMeal,weeklyPricing,WEEK_SLOTS,WEEKLY_DAYS,validCalendarDate} from '../../../functions/storeWeeklyMealPlan.js';
import type {StoreProduct,WeeklyDay} from './types';
export type WeeklySlot='week1'|'week2'|'week3'|'week4';
const weekMs=7*86400000;
function mondayOf(date:string){if(!validCalendarDate(date))return '';const instant=Date.parse(date+'T00:00:00Z'),day=new Date(instant).getUTCDay();return new Date(instant-((day+6)%7)*86400000).toISOString().slice(0,10);}
// Presentation projection only: all prices and resolved meals come from the existing catalogue helpers.
export function manualWeeklyMenu(plan:StoreProduct,products:StoreProduct[],slot:WeeklySlot,referenceDate:string){
 let monday='';
 if(hasRotationMenu(plan)){
  const slots=(plan.rotationCycleLength?WEEK_SLOTS.slice(0,plan.rotationCycleLength):WEEK_SLOTS.filter((key:WeeklySlot)=>plan.rotationWeeks?.[key])) as WeeklySlot[];
  const index=slots.indexOf(slot),start=plan.rotationStartMonday||'';
  if(index>=0&&plan.rotationWeeks?.[slot]&&getWeeklyDates(start).length===5){const elapsed=Math.max(0,Math.floor((Date.parse(mondayOf(referenceDate)||start)-Date.parse(start))/weekMs));const offset=Math.floor(elapsed/slots.length)*slots.length+index;monday=new Date(Date.parse(start)+offset*weekMs).toISOString().slice(0,10);}
 }else if(plan.weeklyWeeks)monday=plan.weeklyWeeks[slot]?.startMonday||'';
 else if(slot==='week1'&&plan.weeklyMeals)monday=mondayOf(referenceDate);
 const dates=getWeeklyDates(monday);
 const meals=(WEEKLY_DAYS as WeeklyDay[]).map((day,index)=>({day,date:dates[index]||'',meal:dates.length===5?resolvePlanMeal(plan,products,monday,day) as StoreProduct|undefined:undefined}));
 let packagePrice:number|null=null;
 if(dates.length===5)try{packagePrice=weeklyPricing(plan,products,monday).finalWeeklyPrice;}catch{/* Incomplete catalogue remains unorderable; never invent a package price. */}
 return{monday,meals,packagePrice};
}

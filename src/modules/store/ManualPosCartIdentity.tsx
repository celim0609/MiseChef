import {getWeeklyDates,resolveHealthyLunchDay,resolvePlanMeal,WEEKLY_DAYS,validCalendarDate} from '../../../functions/storeWeeklyMealPlan.js';
import type {ManualLine} from './manualPosPreview';
import type {StoreProduct,StoreSet} from './types';
import {ManualPosThumbnail} from './ManualPosProductPicker';

const dayLabel=(date:string)=>!validCalendarDate(date)?'—':new Date(`${date}T12:00:00Z`).toLocaleDateString('en-MY',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});

// Display only. Menu source and service date remain separate; no selection or price is changed.
export function manualCartIdentity(line:ManualLine,products:StoreProduct[],sets:StoreSet[]){
 const product=products.find(p=>p.id===line.selection?.productId);
 const set=sets.find(s=>s.id===line.selection?.setId);
 const plan=products.find(p=>p.id===(line.selection?.healthyLunchPlanId||line.selection?.productId));
 const source=line.selection?.healthyLunchDate;
 const weekly=plan?.productType==='weekly_meal_plan';
 const meal=weekly&&source?resolveHealthyLunchDay(plan,products,source):undefined;
 const days=weekly&&!source?getWeeklyDates(line.date).map((date:string,index:number)=>({date,meal:resolvePlanMeal(plan,products,line.date,WEEKLY_DAYS[index]) as StoreProduct|undefined})):[];
 return {name:line.custom?'Custom Item':source&&weekly?meal?.name||'Meal unavailable':product?.name||set?.name||'Item',
  photoUrl:source&&weekly?meal?.photoUrl:product?.photoUrl||set?.photoUrl,
  selectedDay:source?dayLabel(source):'',source,serviceDate:line.date,days};
}

export default function ManualPosCartIdentity({line,products,sets}:{line:ManualLine;products:StoreProduct[];sets:StoreSet[]}){
 const view=manualCartIdentity(line,products,sets);
 return <><span className="manual-cart-identity"><ManualPosThumbnail src={view.photoUrl}/><span>{view.name}
  {view.selectedDay&&<small>Menu: {view.selectedDay} · {view.source}{view.source!==view.serviceDate?` · Service: ${view.serviceDate||'—'}`:''}</small>}
  {view.days.length>0&&<small>5-day package · {dayLabel(view.days[0].date)} – {dayLabel(view.days[4].date)}</small>}
 </span></span></>;
}

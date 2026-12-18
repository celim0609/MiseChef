import {useState} from 'react';
import type {CartSelection,StoreProduct,StoreSet} from './types';
import {manualWeeklyMenu,type WeeklySlot} from './manualPosWeeklyMenu';
import {getDefaultStoreSetSelections} from './storeSetModel';
export function ManualPosThumbnail({src,large=false}:{src?:string;large?:boolean}){
 const [failed,setFailed]=useState('');
 return <span className={`manual-product-image${large?' is-card-image':''}`} aria-hidden="true">{src&&failed!==src?<img src={src} alt="" loading="lazy" onError={()=>setFailed(src)}/>:<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 24a14 14 0 0 0 28 0M8 24h32M15 18c-3-5 3-5 0-10m9 10c-3-5 3-5 0-10m9 10c-3-5 3-5 0-10M16 40h16"/></svg>}</span>;
}
type PrivateItem={name:string;unitPrice:number;notes:string;photoUrl?:string};
type Props={products:StoreProduct[];posProducts:StoreProduct[];sets:StoreSet[];privateItems:PrivateItem[];busy:boolean;slug:string;displayMoney:(minor:number)=>string;add:(selection?:Partial<CartSelection>,custom?:{name:string;unitPrice:number},notes?:string,serviceDate?:string)=>void;referenceDate?:string};
export default function ManualPosProductPicker({products,posProducts,sets,privateItems,busy,slug,displayMoney,add,referenceDate=''}:Props){
 const [productSearch,setProductSearch]=useState(''),[productCategory,setProductCategory]=useState<'menu'|'weekly'|'sets'|'private'>('menu');
 const [weekSlot,setWeekSlot]=useState<WeeklySlot>('week1');
 const matches=(name:string)=>name.toLocaleLowerCase().includes(productSearch.trim().toLocaleLowerCase());
 const cards=productCategory==='sets'?sets.filter(p=>matches(p.name)).map(p=>({id:p.id,name:p.name,price:p.price,photoUrl:p.photoUrl,select:()=>add({setId:p.id,selectedOptions:[],selectedSetItems:getDefaultStoreSetSelections(p,posProducts)})})):productCategory==='private'?privateItems.map((p,i)=>({...p,id:String(i),price:p.unitPrice,select:()=>add(undefined,{name:p.name,unitPrice:p.unitPrice},p.notes)})).filter(p=>matches(p.name)):products.filter(p=>(productCategory==='weekly'?p.productType==='weekly_meal_plan':p.productType!=='weekly_meal_plan')&&matches(p.name)).map(p=>({...p,select:()=>add({productId:p.id,selectedOptions:[]})}));
 return <fieldset disabled={busy||!slug} className="manual-product-picker">
  <legend className="sr-only">Choose an item to add</legend>
  <label>Search products<input type="search" value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search menu, plans, sets or private items"/></label>
  <div className="manual-product-tabs" aria-label="Product categories">{([['menu','Menu'],['weekly','Weekly Plans'],['sets','Meal Sets'],['private','Private Items']] as const).map(([category,label])=><button key={category} type="button" aria-pressed={productCategory===category} onClick={()=>setProductCategory(category)}>{label}</button>)}</div>
  {productCategory==='weekly'?<WeeklyPlanCards plans={products.filter(p=>p.productType==='weekly_meal_plan'&&matches(p.name))} products={posProducts} slot={weekSlot} onSlotChange={setWeekSlot} referenceDate={referenceDate} add={add} displayMoney={displayMoney}/>:<div className="manual-product-cards" aria-label="Products">{cards.map(card=><button key={card.id} type="button" className="manual-product-card" data-product-id={card.id} aria-label={`Add ${card.name} · ${displayMoney(Math.round(card.price*100))}`} onClick={card.select}><ManualPosThumbnail large src={card.photoUrl}/><span className="manual-product-name">{card.name}</span><strong>{displayMoney(Math.round(card.price*100))}</strong></button>)}</div>}
  {productCategory!=='weekly'&&!cards.length&&<p className="manual-muted" role="status">No matching items in this category.</p>}
  <button type="button" className="manual-secondary manual-custom-action" onClick={()=>add(undefined,{name:'',unitPrice:0})}>Add Custom Item</button>
 </fieldset>;
}

export function WeeklyPlanCards({plans,products,slot,onSlotChange,referenceDate,add,displayMoney}:{plans:StoreProduct[];products:StoreProduct[];slot:WeeklySlot;onSlotChange:(slot:WeeklySlot)=>void;referenceDate:string;add:Props['add'];displayMoney:Props['displayMoney']}){
 return <section className="manual-weekly-browser" aria-label="Weekly plan meals">
  <div className="manual-week-tabs" aria-label="Weekly menu weeks">{(['week1','week2','week3','week4'] as const).map((week,index)=><button key={week} type="button" aria-pressed={slot===week} onClick={()=>onSlotChange(week)}>Week {index+1}</button>)}</div>
  {!plans.length&&<p className="manual-muted">No matching weekly plans.</p>}
  {plans.map(plan=>{const view=manualWeeklyMenu(plan,products,slot,referenceDate);return <section className="manual-weekly-plan" key={plan.id} aria-label={plan.name}>
   <header><h4>{plan.name}</h4>{view.monday&&<span>Week of {view.monday}</span>}</header>
   {view.monday?<>
    <div className="manual-weekly-package"><div><b>5-day package</b><strong>{view.packagePrice===null?'Pricing unavailable':displayMoney(Math.round(view.packagePrice*100))}</strong><small>Full-week package pricing · options and add-ons calculated in cart</small></div><button type="button" className="manual-secondary" disabled={view.packagePrice===null} onClick={()=>add({productId:plan.id,selectedOptions:[]},undefined,'',view.monday)}>Add full week</button></div>
    <div className="manual-weekly-meals">{view.meals.map(({day,date,meal})=><article className="manual-weekly-meal" key={day}>
      <ManualPosThumbnail large src={meal?.photoUrl}/><span className="manual-weekday">{{mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday'}[day]}</span><b>{meal?.name||'Meal unavailable'}</b>{typeof meal?.calories==='number'&&<small>{meal.calories} kcal</small>}<span>{meal?displayMoney(Math.round(meal.price*100))+' / individual meal':'Unavailable'}</span>
      <button type="button" className="manual-secondary" disabled={!meal} aria-label={`Add ${day} meal from ${plan.name}`} onClick={()=>{if(meal)add({productId:meal.id,healthyLunchPlanId:plan.id,healthyLunchDate:date,selectedOptions:[],selectedMealOptions:[]},undefined,'',date);}}>Add meal</button>
    </article>)}</div>
   </>:<p className="manual-muted">No menu configured for Week {Number(slot.slice(-1))}.</p>}
  </section>;})}
 </section>;
}

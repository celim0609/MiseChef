import {useState} from 'react';
import {promotionCodeService} from './services/promotionCodeService';
import PromotionCodeSummary from './PromotionCodeSummary';
import type {PromotionCodeSnapshot} from './promotionCodeTypes';

export function usePosPromotionCode(workspaceId:string,input:Record<string,unknown>,code:string) {
  const [preview,setPreview]=useState<{binding:string;snapshot:PromotionCodeSnapshot}|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const {customerName: _name, phone: _phone, notes: _notes, ...pricingInput}=input;
  const binding=JSON.stringify([workspaceId,pricingInput,code.trim().toUpperCase()]);
  const snapshot=preview?.binding===binding?preview.snapshot:null;
  const apply=async()=>{if(busy)return;setBusy(true);setError('');setPreview(null);try{const result=await promotionCodeService.previewPos(workspaceId,input,code.trim().toUpperCase());setPreview({binding,snapshot:result.snapshot});}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  return{snapshot,apply,busy,error};
}
export default function PosPromotionCodeControl({code,onChange,state,snapshot,disabled=false}:{code:string;onChange:(code:string)=>void;state:ReturnType<typeof usePosPromotionCode>;snapshot?:PromotionCodeSnapshot|null;disabled?:boolean}) {
  const applied=snapshot || state.snapshot;
  return <section aria-label="POS promotion code" className="my-3 rounded-xl border p-3 text-sm"><label>Promotion code<input aria-label="POS promotion code" value={code} maxLength={32} disabled={disabled||state.busy} onChange={e=>onChange(e.target.value.toUpperCase())} className="ml-2 rounded border p-2"/></label> <button type="button" disabled={disabled||state.busy||!code.trim()} onClick={()=>void state.apply()} className="rounded border px-3 py-2">{state.busy?'Checking code…':'Apply code'}</button>{code&&<button type="button" disabled={disabled||state.busy} onClick={()=>onChange('')} className="ml-2 underline">Remove code</button>}{state.error&&<p role="alert">{state.error}</p>}{applied?<PromotionCodeSummary snapshot={applied}/>:code?<p role="status">Apply this code after changing eligible meals, dates or discounts.</p>:null}</section>;
}

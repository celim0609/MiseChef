import {useEffect,useRef,useState} from 'react';
import {promotionCodeService} from './services/promotionCodeService';
import PromotionCodeSummary from './PromotionCodeSummary';
import type {PromotionCodeSnapshot} from './promotionCodeTypes';

export function usePosPromotionCode(workspaceId:string,input:Record<string,unknown>,code:string) {
  const [preview,setPreview]=useState<{binding:string;snapshot:PromotionCodeSnapshot}|null>(null);
  const [busy,setBusy]=useState(false);
  const {customerName: _name, phone: _phone, notes: _notes, ...pricingInput}=input;
  const binding=JSON.stringify([workspaceId,pricingInput,code.trim().toUpperCase()]);
  const currentBinding=useRef(binding);
  currentBinding.current=binding;
  const generation=useRef(0);
  const [failure,setFailure]=useState<{binding:string;message:string}|null>(null);
  useEffect(()=>{generation.current+=1;setPreview(null);setFailure(null);setBusy(false);return()=>{generation.current+=1;};},[binding]);
  const snapshot=preview?.binding===binding?preview.snapshot:null;
  const apply=async()=>{
    if(busy || !code.trim())return;
    const request=++generation.current;
    setBusy(true);setFailure(null);setPreview(null);
    try {
      const result=await promotionCodeService.previewPos(workspaceId,input,code.trim().toUpperCase());
      if(request===generation.current && currentBinding.current===binding)setPreview({binding,snapshot:result.snapshot});
    } catch(e) {
      if(request===generation.current && currentBinding.current===binding)setFailure({binding,message:(e as Error).message});
    } finally {
      if(request===generation.current && currentBinding.current===binding)setBusy(false);
    }
  };
  const clear=()=>{generation.current+=1;setPreview(null);setFailure(null);setBusy(false);};
  return{snapshot,apply,clear,busy,error:failure?.binding===binding?failure.message:''};
}
export default function PosPromotionCodeControl({code,onChange,state,snapshot,disabled=false}:{code:string;onChange:(code:string)=>void;state:ReturnType<typeof usePosPromotionCode>;snapshot?:PromotionCodeSnapshot|null;disabled?:boolean}) {
  const applied=snapshot || state.snapshot;
  return <section aria-label="POS promotion code" className="my-3 rounded-xl border p-3 text-sm"><p className="mb-2">Manual orders use guest eligibility. Members-only codes require the customer’s registered public checkout.</p><label>Promotion code<input aria-label="POS promotion code" value={code} maxLength={32} disabled={disabled||state.busy} onChange={e=>onChange(e.target.value.toUpperCase())} className="ml-2 rounded border p-2"/></label> <button type="button" disabled={disabled||state.busy||!code.trim()} onClick={()=>void state.apply()} className="rounded border px-3 py-2">{state.busy?'Checking code…':'Apply code'}</button>{code&&<button type="button" disabled={disabled} onClick={()=>{state.clear();onChange('');}} className="ml-2 underline">Remove code</button>}{state.error&&<p role="alert">{state.error}</p>}{applied?<PromotionCodeSummary snapshot={applied}/>:code?<p role="status">Apply this code after changing eligible meals, dates or discounts.</p>:null}</section>;
}

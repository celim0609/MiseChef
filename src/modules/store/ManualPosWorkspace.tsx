import {Children,useEffect,useId,useRef,useState,type CSSProperties,type ReactNode} from 'react';
export const MANUAL_WORKSPACE_KEY='misechef:manual-pos:workspace:v1';
export function clampManualPanel(ratio:number,width:number){
  if(!Number.isFinite(ratio))ratio=.4;
  if(width<652)return Math.min(.75,Math.max(.2,ratio));
  return Math.min((width-372)/width,Math.max(280/width,ratio));
}
export function readManualPanel(value:string|null){
  try{const parsed=JSON.parse(value||'null');return {ratio:typeof parsed?.ratio==='number'&&Number.isFinite(parsed.ratio)?Math.min(1,Math.max(0,parsed.ratio)):.4,collapsed:parsed?.collapsed===true};}catch{return{ratio:.4,collapsed:false};}
}
export default function ManualPosWorkspace({children}:{children:ReactNode}){
  const [layout,setLayout]=useState(()=>{try{return readManualPanel(localStorage.getItem(MANUAL_WORKSPACE_KEY));}catch{return readManualPanel(null);}});
  const [dragging,setDragging]=useState(false),grid=useRef<HTMLDivElement>(null),pointer=useRef<number|null>(null),leftId=useId();
  const [width,setWidth]=useState(1000);
  useEffect(()=>{const node=grid.current;if(!node)return;const observer=new ResizeObserver(()=>setWidth(node.clientWidth));observer.observe(node);setWidth(node.clientWidth);return()=>observer.disconnect();},[]);
  const actualRatio=clampManualPanel(layout.ratio,width);
  const [left,cart]=Children.toArray(children);
  const remember=(next:typeof layout)=>{setLayout(next);try{localStorage.setItem(MANUAL_WORKSPACE_KEY,JSON.stringify(next));}catch{/* Layout remains usable when browser storage is unavailable. */}};
  const resize=(ratio:number)=>remember({...layout,ratio:clampManualPanel(ratio,grid.current?.clientWidth||1000)});
  return <div className="manual-workspace-shell">
    <div className="manual-panel-tools"><button type="button" className="manual-secondary manual-panel-toggle" aria-expanded={!layout.collapsed} aria-controls={leftId} onClick={()=>remember({...layout,collapsed:!layout.collapsed})}>{layout.collapsed?'Show customer & products':'Hide customer & products'}</button></div>
    <div ref={grid} className={`manual-workspace-grid${layout.collapsed?' is-collapsed':''}${dragging?' is-resizing':''}`} style={{'--manual-left-width':`${actualRatio*100}%`} as CSSProperties}>
      <div id={leftId} className="manual-workspace-left-slot">{left}</div>
      <div role="separator" aria-label="Resize customer and cart panels" aria-orientation="vertical" aria-valuemin={Math.round(clampManualPanel(0,width)*100)} aria-valuemax={Math.round(clampManualPanel(1,width)*100)} aria-valuenow={Math.round(actualRatio*100)} aria-valuetext={`${Math.round(actualRatio*100)}% customer and products`} tabIndex={layout.collapsed?-1:0} className="manual-panel-divider"
        onPointerDown={e=>{if(e.button!==0||!e.isPrimary)return;e.preventDefault();pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);setDragging(true);}}
        onPointerMove={e=>{if(pointer.current!==e.pointerId||!grid.current)return;const rect=grid.current.getBoundingClientRect();resize((e.clientX-rect.left)/rect.width);}}
        onPointerUp={e=>{if(pointer.current!==e.pointerId)return;pointer.current=null;setDragging(false);e.currentTarget.releasePointerCapture(e.pointerId);}}
        onPointerCancel={()=>{pointer.current=null;setDragging(false);}}
        onLostPointerCapture={()=>{pointer.current=null;setDragging(false);}}
        onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();resize(e.key==='Home'?0:e.key==='End'?1:actualRatio+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?40:10)/(grid.current?.clientWidth||1000));}}><span aria-hidden="true" /></div>
      {cart}
    </div>
  </div>;
}

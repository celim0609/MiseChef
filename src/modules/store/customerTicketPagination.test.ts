import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {customerTicketPaginationScript} from './customerTickets';
// Exercise the production pagination script against physical slot measurements.
// Actual Chrome PDF exports cover CSS/font metrics separately.
const scale=96/25.4;
async function paginate(layout:number,heights:number[]){
 class Element {
  className='';children:Element[]=[];parent:Element|null=null;dataset:Record<string,string>={};style:any={setProperty:()=>{}};textContent='';disabled=false;value=String(layout);height=0;
  constructor(public tag='div',height=0){this.height=height;}
  append(child:Element){this.children.push(child);child.parent=this;}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
  replaceChildren(){this.children=[];}
  cloneNode(){return new Element(this.tag,this.height);}
  get clientWidth(){return 99*scale;}
  get scrollWidth(){return this.clientWidth;}
  get clientHeight(){return this.parent?.tag==='section'?285*scale/(Number(this.parent.dataset.capacity)===1?1:Number(this.parent.dataset.capacity)/2):this.height;}
  getBoundingClientRect(){return {width:this.style.width?parseFloat(this.style.width)*scale:this.clientWidth,height:this.height};}
  querySelector(){return {getBoundingClientRect:()=>({height:this.height-3*scale})};}
  querySelectorAll(){return this.children.flatMap(c=>c.children);}
  addEventListener(){}
 }
 const ids:any=Object.fromEntries(['layout','pages','print-error','print','summary'].map(id=>[id,new Element()]));
 const originals=heights.map(h=>new Element('article',h));
 const body:any=new Element();const window:any={addEventListener(){}};
 vm.runInNewContext(customerTicketPaginationScript,{window,document:{fonts:{ready:Promise.resolve()},body,getElementById:(id:string)=>ids[id],querySelectorAll:()=>originals,createElement:(tag:string)=>new Element(tag)},getComputedStyle:()=>({paddingTop:String(1.5*scale),paddingBottom:String(1.5*scale)})});
 await window.customerTicketsReady;
 return {sheets:ids.pages.children.map((s:Element)=>({capacity:Number(s.dataset.capacity),count:s.children.length})),overflow:body.dataset.overflow,summary:ids.summary.textContent,blocked:ids.print.disabled,tickets:ids.pages.querySelectorAll('article').length};
}
test('11 ordinary tickets respect selected 2×2, 2×3 and 2×4 capacities',async()=>{
 for(const layout of [4,6,8]){
  const result=await paginate(layout,Array(11).fill(250));
  assert.deepEqual(result.sheets,layout===4?[{capacity:4,count:4},{capacity:4,count:4},{capacity:4,count:3}]:layout===6?[{capacity:6,count:6},{capacity:6,count:5}]:[{capacity:8,count:8},{capacity:8,count:3}]);
  assert.equal(result.blocked,false);assert.equal(result.overflow,'false');assert.ok(!result.summary.includes('enlarged'));assert.equal(result.tickets,11);
 }
});
test('a genuinely oversized ticket cannot enlarge subsequent ordinary tickets implicitly',async()=>{
 const result=await paginate(8,[450,250]);
 assert.deepEqual(result.sheets,[{capacity:4,count:1},{capacity:8,count:1}]);assert.match(result.summary,/1 tickets enlarged/);assert.equal(result.blocked,false);
});
test('content exceeding a full A4 page remains present and blocks printing',async()=>{
 const result=await paginate(8,[3000]);assert.equal(result.blocked,true);assert.equal(result.overflow,'true');assert.equal(result.tickets,1);assert.match(result.summary,/printing blocked/);
});

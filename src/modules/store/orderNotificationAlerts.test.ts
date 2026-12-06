import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const page=readFileSync(new URL('./StorePosPage.tsx',import.meta.url),'utf8');
const service=readFileSync(new URL('./services/storeOrderService.ts',import.meta.url),'utf8');
const compile=(source:string)=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;

test('existing subscription alerts only once per new order across cache hydration, replay, reconnect and status changes',()=>{
 let receive:any;
 const source=service.slice(service.indexOf('  subscribePosOrders('),service.indexOf('  subscribeOperationalOrders('));
 const ctx={db:{},onSnapshot:(_query:unknown,options:any,callback:unknown)=>{assert.equal(options.includeMetadataChanges,true);receive=callback;return()=>{};},query:()=>({}),collection:()=>({}),where:()=>({}),orderBy:()=>({}),ACTIVE_FULFILMENT_STATUSES:[],normalizeOrder:(doc:any)=>doc.data(),isOrderOperationallyEligible:(order:any)=>!order.pending,toActivePosStatus:()=>true};
 const subscription=new Function(...Object.keys(ctx),compile(`return ({${source}});`))(...Object.values(ctx));
 const alerts:string[][]=[];
 const start=()=>subscription.subscribePosOrders('store','workspace',(_orders:unknown,ids:string[])=>alerts.push(ids),(e:Error)=>{throw e;});
 const order=(id:string,fulfilmentStatus='New')=>({id,fulfilmentStatus});
 const snapshot=(orders:any[],fromCache=false)=>receive({docs:orders.map(order=>({data:()=>order})),metadata:{fromCache}});
 start();snapshot([],true);snapshot([order('old')],true);snapshot([order('old')]);
 assert.deepEqual(alerts,[[],[],[]]);
 snapshot([order('old'),order('a'),order('b')]);assert.deepEqual(alerts.at(-1),['a','b']);
 snapshot([order('a'),order('b')]);snapshot([]);snapshot([order('a'),order('b')]);assert.deepEqual(alerts.slice(-3),[[],[],[]]);
 snapshot([order('a','Preparing'),order('b')]);snapshot([order('a'),order('b')]);assert.deepEqual(alerts.at(-1),[]);
 // A fresh subscription (refresh/remount) silently establishes its server baseline.
 start();snapshot([order('a'),order('b')]);assert.deepEqual(alerts.at(-1),[]);
 snapshot([order('a'),order('b'),order('c')],true);assert.deepEqual(alerts.at(-1),[]);
 snapshot([order('a'),order('b'),order('c')]);assert.deepEqual(alerts.at(-1),['c']);
});

function audioHarness(reject=false){
 const audio={volume:0.2,currentTime:99,plays:0,play(){this.plays++;return reject?Promise.reject(new Error('NotAllowedError')):Promise.resolve();}};
 const ctx={audioRef:{current:audio},soundEnabledRef:{current:true},alertPlayingRef:{current:false},pendingAlertsRef:{current:0},setAudioBlocked:(blocked:boolean)=>{state.blocked=blocked;}};
 const state={blocked:false};
 const start=page.indexOf('  const playAlert = () => {');
 const end=page.indexOf('\n  useEffect(',start);
 const playAlert=new Function(...Object.keys(ctx),compile(`${page.slice(start,end)};return playAlert;`))(...Object.values(ctx));
 const endedSource=page.slice(page.indexOf('onEnded={() => {')+'onEnded={() => {'.length,page.indexOf('      }} />',page.indexOf('onEnded={() => {')));
 const ended=new Function(...Object.keys(ctx),'playAlert',endedSource).bind(null,...Object.values(ctx),playAlert);
 return{audio,ctx,state,playAlert,ended};
}
test('100% volume, one sequential playback per order, mute and ended queue handling',async()=>{
 const h=audioHarness();h.playAlert();h.playAlert();h.playAlert();
 assert.equal(h.audio.volume,1);assert.equal(h.audio.currentTime,0);assert.equal(h.audio.plays,1);
 h.ended();assert.equal(h.audio.plays,2);h.ended();assert.equal(h.audio.plays,3);h.ended();assert.equal(h.audio.plays,3);
 h.ctx.soundEnabledRef.current=false;h.playAlert();assert.equal(h.audio.plays,3);
 await Promise.resolve();assert.equal(h.state.blocked,false);
});
test('autoplay rejection exposes existing enable control and discards stale queued sounds without retrying',async()=>{
 const h=audioHarness(true);h.playAlert();h.playAlert();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.state.blocked,true);assert.equal(h.ctx.pendingAlertsRef.current,0);assert.equal(h.ctx.alertPlayingRef.current,false);assert.equal(h.audio.plays,1);
 assert.match(page,/const nextEnabled = audioBlocked \|\| !soundEnabled/);
});
test('existing tone is longer and louder without clipping the PCM samples',async()=>{
 const source=page.slice(page.indexOf('const createAlertToneUrl ='),page.indexOf('interface StorePosPageProps'));
 let blob:Blob|undefined;
 const create=new Function('URL',compile(`${source};return createAlertToneUrl;`))({createObjectURL:(value:Blob)=>{blob=value;return 'blob:qa';}});
 assert.equal(create(),'blob:qa');
 const buffer=await blob!.arrayBuffer();const view=new DataView(buffer);const samples=(buffer.byteLength-44)/2;
 assert.equal(samples/8000,0.6);
 let peak=0,sum=0;for(let i=0;i<samples;i++){const value=view.getInt16(44+i*2,true);peak=Math.max(peak,Math.abs(value));sum+=value*value;}
 assert.ok(peak>20000 && peak<32767);assert.ok(Math.sqrt(sum/samples)>9000);
});

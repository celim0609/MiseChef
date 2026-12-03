import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('./invoiceLifecycleService.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(){
 const expenseRecord={version:1,totalMinor:1358,currency:'MYR',supplier:'QA',invoiceNumber:'QA1',invoiceDate:'2026-12-04',recordedBy:'owner',recordedAt:'2026-12-04'};
 const docs:Record<string,any>={
  'invoices/i':{id:'i',workspaceId:'s',processingStatus:'Imported',status:'Imported',createdBy:'owner',approvedAt:'2026-12-04',total:13.58,expenseRecord},
  'ingredients/p':{id:'p',workspaceId:'s',name:'QA Flour',currentPrice:8,notes:'QA'},
  'ingredientPriceHistory/h':{id:'h',invoiceId:'i',workspaceId:'s',ingredientId:'p',ingredientName:'QA Flour',previousCost:4,newCost:8,createdBy:'owner'},
  'ingredientPriceHistory/foreign':{id:'foreign',invoiceId:'i',workspaceId:'other',ingredientId:'p',previousCost:null,newCost:99,createdBy:'foreign'}
 };
 const queries:any[]=[],writes:any[]=[];
 const firestore={collection:(_:unknown,name:string)=>({name}),doc:(_:unknown,name:string,id:string)=>({path:name+'/'+id}),limit:(n:number)=>['limit','==',n],where:(...args:any[])=>args,query:(collection:any,...constraints:any[])=>({collection,constraints}),
  getDoc:async(ref:any)=>({exists:()=>!!docs[ref.path],data:()=>structuredClone(docs[ref.path])}),
  getDocs:async(q:any)=>{queries.push(q);assert.ok(q.constraints.some((c:any[])=>c[0]==='workspaceId'&&c[2]==='s'),'History must be bounded to the active workspace');return {docs:Object.entries(docs).filter(([path,data])=>path.startsWith(q.collection.name+'/')&&q.constraints.every(([field,operator,value]:any[])=>field==='limit'||operator==='=='&&(field==='__name__'?path.split('/').at(-1):data[field])===value)).map(([path,data])=>({id:path.split('/').at(-1),data:()=>structuredClone(data)}))};},
  writeBatch:()=>{const staged:any[]=[];return {update:(ref:any,value:any)=>staged.push({type:'update',path:ref.path,value}),delete:(ref:any)=>staged.push({type:'delete',path:ref.path}),commit:async()=>{for(const w of staged){writes.push(w);if(w.type==='delete')delete docs[w.path];else Object.assign(docs[w.path],w.value);}}};}};
 const exports:any={};new Function('require','exports',code)((name:string)=>name==='firebase/firestore'?firestore:name==='../../../firebase'?{db:{}}:name==='./costIntelligenceService'?{costIntelligenceService:{findPendingRecipeRecalculations:async()=>[],queuePendingRecipeRecalculations:async()=>{}}}:name==='./recipeCostService'?{recipeCostService:{recalculateRecipesForCostChanges:async()=>{}}}:(()=>{throw new Error('Unexpected import '+name);})(),exports);
 return {service:exports.invoiceLifecycleService,docs,queries,writes};
}
test('impact and rollback use workspace-scoped invoice and ingredient history queries',async()=>{
 const {service,docs,queries,writes}=fixture(),invoice=structuredClone(docs['invoices/i']);const beforeExpense=structuredClone(invoice.expenseRecord),foreign=structuredClone(docs['ingredientPriceHistory/foreign']);
 assert.deepEqual(await service.getImportImpact('i','s'),{historyCount:1,newIngredientCount:0,updatedIngredientCount:1});
 const result=await service.rollbackImport({invoice,userId:'owner',workspaceId:'s'});
 assert.equal(result.restoredIngredients,1);assert.equal(docs['ingredients/p'].currentPrice,4);assert.equal(docs['ingredientPriceHistory/h'].rollbackStatus,'RolledBack');assert.equal(docs['ingredientPriceHistory/h'].newCost,8);assert.equal(docs['ingredientPriceHistory/h'].previousCost,4);
 assert.deepEqual(docs['invoices/i'].expenseRecord,beforeExpense);assert.equal(docs['invoices/i'].total,13.58);assert.equal(docs['invoices/i'].processingStatus,'Processed');assert.deepEqual(docs['ingredientPriceHistory/foreign'],foreign);assert.equal(queries.length,4);assert.ok(!writes.some(w=>w.path.endsWith('/foreign')));
});
test('wrong-workspace and stale invoice rollback fail before changing any record',async()=>{
 const {service,docs,writes}=fixture(),invoice=structuredClone(docs['invoices/i']);await assert.rejects(service.getImportImpact('i','other'),/active Workspace/);await assert.rejects(service.rollbackImport({invoice,userId:'owner',workspaceId:'other'}),/active Workspace/);docs['invoices/i'].processingStatus='Processed';await assert.rejects(service.rollbackImport({invoice,userId:'owner',workspaceId:'s'}),/changed/);assert.equal(writes.length,0);
});

test('a previously deleted ingredient does not block audited invoice rollback',async()=>{const {service,docs,writes}=fixture(),invoice=structuredClone(docs['invoices/i']);delete docs['ingredients/p'];docs['ingredientPriceHistory/h'].previousCost=null;const original=structuredClone(invoice.expenseRecord);const result=await service.rollbackImport({invoice,userId:'owner',workspaceId:'s'});assert.equal(result.deletedIngredients,0);assert.equal(result.restoredIngredients,0);assert.equal(docs['ingredientPriceHistory/h'].rollbackStatus,'RolledBack');assert.deepEqual(docs['invoices/i'].expenseRecord,original);assert.ok(!writes.some(w=>w.path==='ingredients/p'));});

import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {posBusinessSource,posEventContracts} from '../../store/posUiScopeTestSupport';
const baseline='86e31dfcb3def8df42162e60eb463029e602ffeb';
const root=new URL('../../../../',import.meta.url);
const previous=(file:string)=>execFileSync('git',['show',`${baseline}:${file}`],{cwd:root,encoding:'utf8'});
const current=(file:string)=>readFileSync(new URL(file,root),'utf8');
const invoiceNames=new Set(['invoiceOcrResponseSchema','sanitizeInvoiceOcr','recordInvoiceExpenseOnly','previewInvoiceRecovery','saveInvoiceFinancials','createInvoiceUpload','parseInvoiceToJson','processInvoiceRequest','batchReprocessAndRecordInvoices']);
function unrelatedStatements(source:string){
 const tree=ts.createSourceFile('index.js',source,ts.ScriptTarget.ES2022,true,ts.ScriptKind.JS);
 return tree.statements.filter(statement=>{
  if(ts.isImportDeclaration(statement))return !['./invoiceExtractionPipeline.js','./invoiceItemExtraction.js','./invoiceItemReconciliation.js','./invoiceOcrRequest.js','./invoiceExpense.js','./invoiceExpenseCompatibility.js','./invoiceV4.js','./invoiceRecoveryPreview.js','./invoiceRecoveryBatch.js','node:crypto'].includes((statement.moduleSpecifier as ts.StringLiteral).text);
  if(ts.isFunctionDeclaration(statement))return !invoiceNames.has(statement.name?.text||'');
  if(ts.isVariableStatement(statement))return !statement.declarationList.declarations.some(value=>invoiceNames.has(value.name.getText(tree)));
  return true;
 }).map(statement=>statement.getText(tree));
}
function withoutInvoiceRules(source:string){
 for(const path of ['invoices/{invoiceId}','invoiceAuditLogs/{auditId}','invoiceRecoveryBatches/{batchId}']){
  const marker=`match /${path} {`,start=source.indexOf(marker);if(start<0)continue;
  let cursor=start+marker.length,depth=1;
  while(depth&&cursor<source.length){if(source[cursor]==='{')depth++;if(source[cursor]==='}')depth--;cursor++;}
  assert.equal(depth,0);source=source.slice(0,start)+source.slice(cursor);
 }
 return source.replace(/\s+/g,' ').trim();
}
test('Invoice release retains every non-Invoice Functions declaration, including POS and Set Sharing',()=>{
 assert.deepEqual(unrelatedStatements(current('functions/index.js')),unrelatedStatements(previous('functions/index.js')));
});
test('Invoice rule hardening leaves all non-Invoice authorization rules unchanged',()=>{
 assert.equal(withoutInvoiceRules(current('firestore.rules')),withoutInvoiceRules(previous('firestore.rules')));
});
// Authorized POS presentation changes keep every financial/permission/delivery statement and checkout guard unchanged.
test('POS business logic, Set Sharing, accounting projections, indexes and Storage rules remain identical to live Production',()=>{
 for(const file of ['src/modules/store/StorePosPage.tsx','src/modules/store/customerEntry.ts','src/modules/store/storeSetModel.ts','src/modules/business/accounting.ts','src/modules/business/purchaseKpi.ts','src/modules/business/dailySalesProjection.ts','functions/storeSocialPreview.js','functions/storePaymentsCore.js','functions/manualPosOrders.js','functions/storePayments.js','firestore.indexes.json','storage.rules'])assert.equal(file==='src/modules/store/StorePosPage.tsx'?posBusinessSource(current(file)):current(file),file==='src/modules/store/StorePosPage.tsx'?posBusinessSource(previous(file)):previous(file),file);
 assert.deepEqual(posEventContracts(current('src/modules/store/StorePosPage.tsx')),posEventContracts(previous('src/modules/store/StorePosPage.tsx')));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import type { CostingInvoice } from '../types';
import { unifiedInvoiceStatus, filterInvoiceHistory, invoiceAccounting, invoiceDashboard, invoiceFinancials } from './invoicePresentation';
const invoice = (patch: Partial<CostingInvoice> = {}): CostingInvoice => ({ id: 'i', workspaceId: 's', createdBy: 'owner', fileName: 'qa.pdf', fileType: 'PDF', fileUrl: '', size: 1, uploadDate: '2026-12-01', status: 'Processed', processingStatus: 'Processed', supplier: 'Supplier', invoiceNumber: 'INV1', invoiceDate: '2026-12-01', currency: 'MYR', total: 13.58, ...patch } as CostingInvoice);
const expense = { version: 1 as const, totalMinor: 1358, currency: 'MYR', supplier: 'Snapshot supplier', invoiceNumber: 'SNAP1', invoiceDate: '2026-12-01', recordedAt: '2026-12-04', recordedBy: 'owner' };
test('OCR completion alone is not a purchase expense; persisted snapshots survive archive and rollback', () => {
  const list = [invoice(), invoice({id:'recorded',expenseRecord:expense}), invoice({id:'archived',processingStatus:'Archived',expenseRecord:expense}), invoice({id:'pending',processingStatus:'Pending'}), invoice({id:'failed',processingStatus:'Failed'})];
  const result = invoiceDashboard(list,new Date('2026-12-03T16:30:00Z'),'Asia/Kuala_Lumpur');
  assert.deepEqual(result,{month:'2026-12',totals:{MYR:2716},recorded:2,unrecorded:3,pending:2,incomplete:0});
  assert.equal(invoiceAccounting(list[0]).recorded,false);
  assert.equal(invoiceAccounting(invoice({expenseRecord:expense,approvedAt:null})).imported,false);
});
test('financial display uses immutable snapshot rather than mutable OCR; currencies never sum together', () => {
  const saved=invoice({expenseRecord:expense,total:999,currency:'USD',supplier:'Changed',invoiceDate:'2027-01-01'});
  assert.deepEqual(invoiceFinancials(saved,'Asia/Kuala_Lumpur'),{supplier:'Snapshot supplier',number:'SNAP1',date:'2026-12-01',currency:'MYR',amount:13.58,incomplete:false});
  const result=invoiceDashboard([saved,invoice({expenseRecord:{...expense,currency:'SGD',totalMinor:500}})],new Date('2026-12-04'),'Asia/Kuala_Lumpur');
  assert.deepEqual(result.totals,{MYR:1358,SGD:500});
});
test('legacy approved imports retain existing accounting treatment; missing financial details stay explicit', () => {
  const legacy=invoice({processingStatus:'Imported',approvedAt:'2026-12-01'});
  const incomplete=invoice({id:'missing',processingStatus:'Imported',approvedAt:'2026-12-01',total:undefined,invoiceDate:undefined,currency:undefined});
  assert.equal(invoiceAccounting(legacy).legacy,true);
  const result=invoiceDashboard([legacy,incomplete],new Date('2026-12-04'),'Asia/Kuala_Lumpur');
  assert.deepEqual(result.totals,{MYR:1358});assert.equal(result.recorded,2);assert.equal(result.incomplete,1);
  assert.equal(invoiceFinancials(incomplete,'Asia/Kuala_Lumpur').amount,null);
});
test('current month uses Malaysia date boundary and excludes prior month expenses', () => {
  const result=invoiceDashboard([invoice({expenseRecord:{...expense,invoiceDate:'2026-11-30'}}),invoice({expenseRecord:expense})],new Date('2026-11-30T16:01:00Z'),'Asia/Kuala_Lumpur');
  assert.equal(result.month,'2026-12');assert.deepEqual(result.totals,{MYR:1358});
});
test('history filters combine supplier, financial date, OCR and accounting without mutating persisted invoices', () => {
  const list=[invoice(),invoice({id:'saved',expenseRecord:expense}),invoice({id:'archive',processingStatus:'Archived',expenseRecord:expense})];const before=structuredClone(list);
  const filters={search:'snap1',supplier:'Snapshot supplier',from:'2026-12-01',to:'2026-12-31',processing:'Recorded',accounting:'Recorded',archived:false};
  assert.deepEqual(filterInvoiceHistory(list,filters,'Asia/Kuala_Lumpur').map(i=>i.id),['saved']);
  assert.deepEqual(list,before);
  assert.equal(filterInvoiceHistory(list,{...filters,search:'',supplier:'',processing:'Needs Review',accounting:'Not Recorded'},'Asia/Kuala_Lumpur').length,1);
});
test('active retry and OCR failure override an earlier review state; accounting persistence remains Recorded',()=>{const recent=invoice({processingStatus:'Processing',processingStartedAt:new Date().toISOString(),accountingState:'Needs Review',reviewReasons:['Missing total']});assert.equal(unifiedInvoiceStatus(recent),'Processing');assert.equal(unifiedInvoiceStatus({...recent,processingStatus:'Failed'}),'Failed');assert.equal(unifiedInvoiceStatus({...recent,expenseRecord:expense}),'Recorded');});
test('recording refresh excludes invoices from pending counters without changing workflow status data',()=>{
 const recorded=invoice({processingStatus:'Pending',expenseRecord:expense});
 const result=invoiceDashboard([recorded,invoice({id:'processing',processingStatus:'Processing'})],new Date('2026-12-20T00:00:00Z'),'Asia/Kuala_Lumpur');
 assert.equal(result.pending,1);assert.equal(result.recorded,1);assert.equal(result.totals.MYR,1358);assert.equal(recorded.processingStatus,'Pending');
});
test('Ready to Record is visible in history without being counted as an accepted purchase',()=>{
 const ready=invoice({accountingLifecycleVersion:4,accountingState:'Ready to Record'});assert.equal(unifiedInvoiceStatus(ready),'Ready to Record');assert.equal(invoiceAccounting(ready).recorded,false);const dashboard=invoiceDashboard([ready],new Date('2026-12-20'),'Asia/Kuala_Lumpur');assert.equal(dashboard.recorded,0);assert.equal(dashboard.unrecorded,1);assert.deepEqual(dashboard.totals,{});assert.equal(unifiedInvoiceStatus({...ready,expenseRecord:expense}),'Recorded');assert.equal(unifiedInvoiceStatus({...ready,reviewReasons:['Currency unresolved']}),'Needs Review');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileOptionalItems} from './invoiceItemReconciliation.js';
test('a phantom discount/product row becomes item review without altering financial fields',()=>{
 const result={items:[{total:19.9},{total:1.8}],itemExtraction:{status:'complete',nextRow:null}},financial={subtotalSource:'printed',subtotal:19.9,preRoundingSource:'printed',preRoundingTotal:19.9,currency:'MYR',total:19.9};
 const before=structuredClone(financial),r=reconcileOptionalItems(result,financial);assert.equal(r.itemExtraction.status,'partial');assert.equal(r.itemExtraction.nextRow,null);assert.deepEqual(financial,before);
 assert.equal(reconcileOptionalItems({items:[{total:19.9}],itemExtraction:{status:'complete'}},financial).itemExtraction.status,'complete');
});

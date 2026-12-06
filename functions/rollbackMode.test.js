import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HttpsError} from 'firebase-functions/v2/https';
const source=readFileSync(new URL('./index.js',import.meta.url),'utf8');
const line=source.split('\n').find(v=>v.startsWith('export const batchReprocessAndRecordInvoices ='));
const body=line.slice(line.indexOf('request=>{')+'request=>{'.length,line.lastIndexOf('});'));
const execute=new Function('requireAuthenticatedUser','HttpsError','request',body);
test('rollback rejects unauthenticated calls and closes historical batch execution for authenticated users',()=>{
 let checked=false;
 assert.throws(()=>execute(()=>{throw new HttpsError('unauthenticated','Sign in');},HttpsError,{}),e=>e.code==='unauthenticated');
 assert.throws(()=>execute(()=>{checked=true;return 'synthetic-owner';},HttpsError,{auth:{uid:'synthetic-owner'}}),e=>e.code==='failed-precondition'&&e.message.includes('paused'));
 assert.equal(checked,true);assert.doesNotMatch(body,/runInvoiceRecoveryBatch|\.set\(|\.update\(|\.delete\(/);
});

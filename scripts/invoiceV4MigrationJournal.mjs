import {createRequire} from 'node:module';
import path from 'node:path';
import assert from 'node:assert/strict';
import {digest} from './invoiceV4MigrationPolicy.mjs';
export function createJournal({bucket,contract,fetchImpl=fetch}) {
 const file=bucket.file(`${contract.journalPrefix}/${digest(contract)}/claim.json`);let generation;
 const encode=value=>JSON.stringify(value,null,2)+'\n';
 const privateOptions=async()=>{const [meta]=await bucket.getMetadata();return meta.iamConfiguration?.uniformBucketLevelAccess?.enabled?{}:{predefinedAcl:'private'};};
 const assertPrivate=async object=>{await object.getMetadata();const url=`https://storage.googleapis.com/${bucket.name}/${object.name.split('/').map(encodeURIComponent).join('/')}`;const r=await fetchImpl(url,{headers:{'Cache-Control':'no-cache, no-store'},redirect:'error'});assert.ok([401,403,404].includes(r.status),'Release journal is anonymously readable or its privacy cannot be verified');};
 const save=async(value,expected)=>{await file.save(encode(value),{resumable:false,...await privateOptions(),preconditionOpts:{ifGenerationMatch:expected},metadata:{contentType:'application/json',cacheControl:'private,no-store'}});generation=(await file.getMetadata())[0].generation;await assertPrivate(file);};
 return {
  async read(){try{const meta=(await file.getMetadata())[0];generation=meta.generation;await assertPrivate(file);return JSON.parse((await file.download())[0]);}catch(e){if(e.code===404)return null;throw e;}},
  async begin({operation,runId,actor,controllerSha,targetSha,previous}){
   if(operation==='migrate'){
    // Claim the exact object with non-sensitive probe content before writing private evidence.
    await save({status:'Claiming',contractDigest:digest(contract),runId},0);
   }else await assertPrivate(file);
   const attempt=bucket.file(`${contract.journalPrefix}/${digest(contract)}/attempts/${runId}.json`);
   await attempt.save(encode({operation,runId}),{resumable:false,...await privateOptions(),preconditionOpts:{ifGenerationMatch:0},metadata:{contentType:'application/json',cacheControl:'private,no-store'}});await assertPrivate(attempt);
   await save({contractDigest:digest(contract),status:'Running',operation,runId,actor,controllerSha,targetSha,startedAt:new Date().toISOString(),previous:previous||null},generation);
  },
  async finish(value){const current=await this.read();assert.equal(current.status,'Running');await save({...current,...value,finishedAt:new Date().toISOString()},generation);}
 };
}
export function openJournal(candidateRoot,contract) {
 const require=createRequire(path.join(candidateRoot,'functions/package.json'));const {initializeApp,applicationDefault}=require('firebase-admin/app');const {getStorage}=require('firebase-admin/storage');
 const app=initializeApp({credential:applicationDefault(),projectId:contract.project,storageBucket:contract.journalBucket},'v4-release-journal');
 return createJournal({bucket:getStorage(app).bucket(),contract});
}

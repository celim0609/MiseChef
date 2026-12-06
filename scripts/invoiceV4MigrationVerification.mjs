import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import path from 'node:path';
import {digest} from './invoiceV4MigrationPolicy.mjs';
const project='misechef-beta-fa4bf';
export async function verifyResources({state,contract,candidateRoot,manifest,token,fetchImpl=fetch}) {
 assert.equal(state.web.releaseCommit,manifest.sourceCommit);assert.equal(state.web.releaseSourceTree,manifest.sourceTree);
 assert.equal(state.web.rootAsset,manifest.entryAsset);assert.equal(state.web.storeAsset,manifest.storeShellAsset);
 const ids=state.functions.map(f=>f.name.split('/').at(-1)).sort();assert.deepEqual(ids,contract.expectedFunctionIds);
 assert.ok(state.functions.every(f=>(f.state||f.status)==='ACTIVE'),'All Functions must be Active');
 const expectedServices=state.functions.map(f=>f.serviceConfig.service.split('/').at(-1)).sort();
 assert.deepEqual(state.runServices.map(s=>s.metadata.name).sort(),expectedServices,'Unexpected or missing Cloud Run services');
 assert.ok(state.runServices.every(s=>s.status.latestReadyRevisionName===s.status.latestCreatedRevisionName),'All Cloud Run revisions must be Ready');
 const get=async url=>{const r=await fetchImpl(url,{headers:{Authorization:`Bearer ${token}`,'x-goog-user-project':project}});assert.equal(r.status,200);return r.json();};
 for(const rule of state.rules){const file=rule.name.endsWith('/cloud.firestore')?'firestore.rules':'storage.rules';assert.ok(contract.initialRuleNames.includes(rule.name));const ruleset=await get(`https://firebaserules.googleapis.com/v1/${rule.rulesetName}`);const contents=ruleset.source.files;assert.equal(contents.length,1);assert.equal(contents[0].content,readFileSync(path.join(candidateRoot,file),'utf8'));}
 assert.deepEqual(state.rules.map(r=>r.name).sort(),[...contract.initialRuleNames].sort());
 assert.equal(digest(state.scheduler),contract.schedulerDigest,'Scheduler declarations changed');
 const eventSpecs=state.eventarc.map(e=>({destination:e.destination,eventFilters:e.eventFilters,serviceAccount:e.serviceAccount}));
 assert.equal(digest(eventSpecs.map(digest).sort()),contract.eventarcSpecsDigest,'Eventarc semantics changed');
 const declared=JSON.parse(readFileSync(path.join(candidateRoot,'firestore.indexes.json'),'utf8'));
 for(const override of declared.fieldOverrides||[]){const name=`projects/${project}/databases/(default)/collectionGroups/${override.collectionGroup}/fields/${override.fieldPath}`;const field=state.fields.find(f=>f.name===name);assert.ok(field,'Missing field override');assert.notEqual(field.indexConfig?.usesAncestorConfig,true);const actual=(field.indexConfig.indexes||[]).map(index=>{assert.equal(index.state,'READY');const entry=index.fields.find(f=>f.fieldPath===override.fieldPath);assert.ok(entry);return {...(entry.order?{order:entry.order}:{arrayConfig:entry.arrayConfig}),queryScope:index.queryScope};});assert.deepEqual(actual.map(digest).sort(),override.indexes.map(digest).sort());}
 const normalize=(v,group)=>({collectionGroup:group||v.collectionGroup,queryScope:v.queryScope||'COLLECTION',fields:v.fields.filter(f=>f.fieldPath!=='__name__')});
 const actual=state.indexes.map(v=>{assert.equal(v.state,'READY','Composite indexes must be Ready');return normalize(v,v.name.split('/collectionGroups/')[1].split('/')[0]);});
 assert.deepEqual(actual.map(digest).sort(),declared.indexes.map(v=>digest(normalize(v))).sort(),'Actual index definitions must match the reviewed candidate');
 // The immutable candidate is authoritative for app auth/IAM declarations. No direct IAM edits are performed.
 return {functions:ids.length,rules:state.rules.length,indexes:actual.length,hostingVersion:state.hosting[0]?.version?.name||null};
}

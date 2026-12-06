import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const project='misechef-beta-fa4bf';
const command=(args)=>JSON.parse(execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
const sorted=values=>values.sort((a,b)=>String(a.name||a.id||'').localeCompare(String(b.name||b.id||'')));
export const normalizeEventFilters = values => [...(values||[])].sort((a,b)=>String(a.attribute).localeCompare(String(b.attribute)));
export function normalizeMigrationState(state) {
 return {...state,functions:state.functions.map(f=>f.eventTrigger?{...f,eventTrigger:{...f.eventTrigger,eventFilters:normalizeEventFilters(f.eventTrigger.eventFilters)}}:f),eventarc:state.eventarc.map(e=>({...e,eventFilters:normalizeEventFilters(e.eventFilters)}))};
}
export async function readMigrationState(candidateRoot) {
 const {readLiveBetaFingerprint}=await import(pathToFileURL(path.join(candidateRoot,'scripts/betaLiveRelease.mjs')));
 const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const get=async url=>{const r=await fetch(url,{headers:{Authorization:`Bearer ${token}`,'x-goog-user-project':project}});if(!r.ok)throw new Error(`Read-only release inventory failed: ${r.status}`);return r.json();};
 const [web,rules,hosting]=await Promise.all([readLiveBetaFingerprint(),get(`https://firebaserules.googleapis.com/v1/projects/${project}/releases?pageSize=100`),get(`https://firebasehosting.googleapis.com/v1beta1/sites/${project}/releases?pageSize=1`)]);
 if(rules.nextPageToken)throw new Error('Rules inventory requires pagination; refuse an incomplete state snapshot');
 const functions=command(['functions','list',`--project=${project}`,'--format=json(name,environment,state,status,updateTime,buildConfig.runtime,buildConfig.entryPoint,buildConfig.source,serviceConfig.service,serviceConfig.revision,serviceConfig.uri,eventTrigger)']);
 const runServices=command(['run','services','list',`--project=${project}`,'--region=us-central1','--platform=managed','--format=json(metadata.name,status.latestReadyRevisionName,status.latestCreatedRevisionName,status.traffic,spec.traffic)']);
 const scheduler=command(['scheduler','jobs','list',`--project=${project}`,'--location=us-central1','--format=json(name,schedule,timeZone,state,httpTarget.uri,httpTarget.oidcToken.serviceAccountEmail,pubsubTarget.topicName)']);
 const triggerRegions=[...new Set(functions.filter(f=>f.eventTrigger).map(f=>f.eventTrigger.triggerRegion))];
 const eventarc=triggerRegions.flatMap(region=>command(['eventarc','triggers','list',`--project=${project}`,`--location=${region}`,'--format=json(name,destination,eventFilters,transport,serviceAccount)']));
 const indexes=command(['firestore','indexes','composite','list',`--project=${project}`,'--format=json']);
 const fieldSpecs=JSON.parse(readFileSync(path.join(candidateRoot,'firestore.indexes.json'),'utf8')).fieldOverrides||[];
 const fields=await Promise.all(fieldSpecs.map(v=>get(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/${encodeURIComponent(v.collectionGroup)}/fields/${encodeURIComponent(v.fieldPath)}`)));
 return normalizeMigrationState({web,fields:sorted(fields),runServices:runServices.sort((a,b)=>a.metadata.name.localeCompare(b.metadata.name)),scheduler:sorted(scheduler),eventarc:sorted(eventarc),functions:sorted(functions),indexes:sorted(indexes),rules:sorted(rules.releases||[]),hosting:hosting.releases||[]});
}

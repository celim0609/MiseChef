import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const stable = value => value && typeof value==='object' ? Array.isArray(value)?value.map(stable):Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])) : value;
export const digest = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
export function assertContext({contract,env,controllerSha,reviewDigest,credentialProject}) {
 assert.equal(env.GITHUB_ACTIONS,'true');assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(env.GITHUB_REPOSITORY,contract.repository);assert.equal(env.GITHUB_REF,'refs/heads/main');
 assert.equal(env.GITHUB_SHA,controllerSha);assert.equal(env.MISECHEF_REVIEWED_CONTROLLER_SHA,controllerSha);
 assert.ok(contract.actors.includes(env.GITHUB_ACTOR));assert.match(env.GITHUB_RUN_ID||'',/^\d+$/);
 assert.equal(env.GITHUB_RUN_ATTEMPT,'1','Use a fresh, separately reviewed dispatch instead of rerunning a consumed attempt');
 assert.equal(env.FIREBASE_DEPLOY_TARGET,'beta');assert.equal(env.VITE_FIREBASE_PROJECT_ID,contract.project);
 assert.equal(env.GCLOUD_PROJECT,contract.project);assert.equal(env.GOOGLE_CLOUD_PROJECT,contract.project);
 assert.equal(env.MISECHEF_BETA_CI_LOCK_ID,'misechef-beta-deployment');
 assert.equal(env.MISECHEF_BETA_PROTECTED_BASELINE,contract.baseline);
 assert.notEqual(env.MISECHEF_BETA_ALLOW_LOCAL_DEPLOY,'1');
 assert.ok(!env.FIRESTORE_EMULATOR_HOST&&!env.FIREBASE_AUTH_EMULATOR_HOST);
 assert.equal(reviewDigest,digest(contract),'The dispatch must name the exact reviewed authorization contract');
 if(credentialProject!==undefined)assert.equal(credentialProject,contract.project,'Credentials must belong to Beta');
}
export function assertCandidate({contract,operation,sha,tree,parent,isAncestor,replaceRefs,grafts,shallow}) {
 assert.ok(['migrate','recover-target','recover-rollback'].includes(operation));
 const expected=operation==='recover-rollback'?contract.rollback:contract.candidate;
 assert.equal(sha,expected.sha);assert.equal(tree,expected.tree);assert.equal(parent,expected.parent);
 assert.ok(isAncestor(contract.baseline,sha));assert.ok(isAncestor(contract.cleanBase,sha));
 assert.equal(replaceRefs,'');assert.equal(grafts,false);assert.equal(shallow,false);
 if(operation==='recover-rollback')assert.ok(isAncestor(contract.candidate.sha,sha));
}
export function assertLiveAuthorization({contract,operation,state,journal,recoveryDigest}) {
 if(operation==='migrate') {assert.equal(journal,null,'This transition was already claimed');assert.equal(digest(state),contract.initialStateDigest,'Frozen live state changed');}
 else {
  assert.ok(journal&&journal.contractDigest===digest(contract));assert.equal(journal.status,'Failed');
  assert.match(recoveryDigest||'',/^[a-f0-9]{64}$/);assert.equal(recoveryDigest,journal.failureStateDigest);
  assert.equal(digest(state),journal.failureStateDigest,'Resources drifted since the reviewed failure journal');
 }
 if(operation==='migrate')assert.equal(state.web.rootAsset,state.web.storeAsset,'Mixed initial Hosting/Store state requires a separate review');
 const allowed=[contract.initialWeb.releaseCommit,contract.candidate.sha,contract.rollback.sha];
 assert.ok(allowed.includes(state.web.releaseCommit),'Unknown live application provenance');
 assert.equal(state.web.releaseProtectedBaseline,contract.baseline);
}

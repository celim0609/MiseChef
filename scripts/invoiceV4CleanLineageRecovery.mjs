// Review-only proposal. Requires a separately approved protected dispatch; never run during preparation.
import {realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {assertContext,assertCandidate,assertLiveAuthorization,digest} from './invoiceV4MigrationPolicy.mjs';
import {readMigrationState} from './invoiceV4MigrationState.mjs';
import {openJournal} from './invoiceV4MigrationJournal.mjs';
import {verifyResources} from './invoiceV4MigrationVerification.mjs';
const controllerRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const contract=JSON.parse(readFileSync(path.join(controllerRoot,'config/invoice-v4-clean-lineage-review.json'),'utf8'));
if(!process.env.MISECHEF_V4_CANDIDATE_ROOT)throw new Error('Protected candidate checkout is required; local execution is forbidden');
const repositoryRoot=realpathSync(process.env.MISECHEF_V4_CANDIDATE_ROOT);
const proofGit=(root,args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1'}}).trim();
const operation=process.env.MISECHEF_V4_OPERATION;
const controllerSha=proofGit(controllerRoot,['rev-parse','HEAD']);
const selectedSha=proofGit(repositoryRoot,['rev-parse','HEAD']);
assert.equal(proofGit(controllerRoot,['status','--porcelain=v1','--untracked-files=all']),'','Controller source is not clean');
const expectedRoot=path.resolve(process.env.GITHUB_WORKSPACE||'','candidate');
assert.equal(repositoryRoot,expectedRoot);
assertContext({contract,env:process.env,controllerSha,reviewDigest:process.env.MISECHEF_V4_REVIEW_DIGEST});
assertCandidate({contract,operation,sha:selectedSha,tree:proofGit(repositoryRoot,['rev-parse','HEAD^{tree}']),parent:proofGit(repositoryRoot,['rev-parse','HEAD^']),isAncestor:(a,b)=>spawnSync('git',['merge-base','--is-ancestor',a,b],{cwd:repositoryRoot,stdio:'ignore',env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1'}}).status===0,replaceRefs:proofGit(repositoryRoot,['for-each-ref','--format=%(refname)','refs/replace']),grafts:existsSync(path.resolve(repositoryRoot,proofGit(repositoryRoot,['rev-parse','--git-common-dir']),'info/grafts')),shallow:proofGit(repositoryRoot,['rev-parse','--is-shallow-repository'])!=='false'});
assert.equal(proofGit(process.env.MISECHEF_BETA_TRUSTED_GATE_ROOT,['rev-parse','HEAD']),contract.trustedGate);
const credential=JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8'));
assert.equal(credential.type,'service_account');
assertContext({contract,env:process.env,controllerSha,reviewDigest:process.env.MISECHEF_V4_REVIEW_DIGEST,credentialProject:credential.project_id});
const journal=openJournal(repositoryRoot,contract);let journalStarted=false;
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const {
  ALLOWED_POST_BUILD_DIRTY_PATHS,
  BETA_PROJECT_ID,
  FULL_BETA_RESOURCE_PLAN,
  MANDATORY_BETA_BASELINE,
  assertArtifactCompatibility,
  assertAuthority,
  assertCanonicalContext,
  assertCleanSource,
  assertExplicitBetaStorageTarget,
  assertExactResourcePlan,
  assertLiveBaseline,
  assertLiveReleaseUnchanged,
  assertPinnedFirebaseCliStorageBehavior
} = await import(pathToFileURL(path.join(repositoryRoot,'scripts/betaDeploymentSafety.mjs')));
const { readLiveBetaFingerprint } = await import(pathToFileURL(path.join(repositoryRoot,'scripts/betaLiveRelease.mjs')));
const { stylesheetPaths, verifyBetaWebRelease } = await import(pathToFileURL(path.join(repositoryRoot,'scripts/betaWebReleaseVerification.mjs')));
import { createHash } from 'node:crypto';
const { assertBetaBuildOptimizationDisabled, assertBetaFirebaseDeployCompleted } = await import(pathToFileURL(path.join(repositoryRoot,'scripts/betaFirebaseCompletionSafety.mjs')));


const verifyOnly = false;
if(process.argv.length>2)throw new Error('No unreviewed command-line modes are permitted');
const trustedGateRoot = process.env.MISECHEF_BETA_TRUSTED_GATE_ROOT
  ? path.resolve(process.env.MISECHEF_BETA_TRUSTED_GATE_ROOT)
  : '';
const git = args => execFileSync('git', args, { cwd: repositoryRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
const run = (command, args, extraEnv = {}) => execFileSync(command, args, {
  cwd: repositoryRoot,
  env: { ...process.env, ...extraEnv },
  stdio: 'inherit'
});
const dirtyPaths = () => git(['status', '--porcelain=v1', '--untracked-files=all'])
  .split('\n')
  .filter(Boolean)
  .map(line => line.slice(3));

const authorityBaseline = process.env.MISECHEF_BETA_PROTECTED_BASELINE;
const documentedBaseline = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'config', 'beta-release-baseline.json'), 'utf8')
).minimumCommit;
const head = git(['rev-parse', 'HEAD']);
const firebaseConfig = JSON.parse(readFileSync(path.join(repositoryRoot, 'firebase.json'), 'utf8'));
const firebaseRc = JSON.parse(readFileSync(path.join(repositoryRoot, '.firebaserc'), 'utf8'));

assertExplicitBetaStorageTarget({ firebaseConfig, firebaseRc });
const globalNpmRoot = execFileSync('npm', ['root', '--global'], { encoding: 'utf8' }).trim();
const firebaseCliVersion = execFileSync('firebase', ['--version'], { encoding: 'utf8' }).trim();
const firebaseStoragePrepareSource = readFileSync(
  path.join(globalNpmRoot, 'firebase-tools', 'lib', 'deploy', 'storage', 'prepare.js'),
  'utf8'
);
assertPinnedFirebaseCliStorageBehavior({
  version: firebaseCliVersion,
  prepareSource: firebaseStoragePrepareSource
});

assertAuthority({
  authorityBaseline,
  documentedBaseline,
  head,
  isAncestor: (ancestor, descendant) => {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], { cwd: repositoryRoot, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }
});
assertCleanSource(dirtyPaths());
assertExactResourcePlan(FULL_BETA_RESOURCE_PLAN);
assert.deepEqual([...FULL_BETA_RESOURCE_PLAN].sort(),[...contract.resourcePlan].sort());

const githubActions = process.env.GITHUB_ACTIONS === 'true';
if (!verifyOnly) {
  assertCanonicalContext({
    firebaseTarget: 'beta',
    firebaseProject: BETA_PROJECT_ID,
    sessionFile: 'pending',
    sessionNonce: 'pending',
    githubActions,
    ciLockId: process.env.MISECHEF_BETA_CI_LOCK_ID,
    allowLocalDeploy: process.env.MISECHEF_BETA_ALLOW_LOCAL_DEPLOY === '1'
  });
}

const commonGitDirectory = git(['rev-parse', '--git-common-dir']);
const lockPath = path.resolve(repositoryRoot, commonGitDirectory, 'misechef-beta-deployment.lock');
let lockDescriptor;
try {
  lockDescriptor = openSync(lockPath, 'wx', 0o600);
  writeFileSync(lockDescriptor, JSON.stringify({ pid: process.pid, head, startedAt: new Date().toISOString() }));
  closeSync(lockDescriptor);
} catch (error) {
  throw new Error(`Another local Beta deployment process holds ${lockPath}.`, { cause: error });
}

const generatedPaths = [
  'functions/generated/publicStoreAppShell.html',
  '.firebase/hosting.ZGlzdA.cache'
];
const originalGeneratedFiles = new Map(generatedPaths.map(filePath => {
  const absolute = path.join(repositoryRoot, filePath);
  return [absolute, existsSync(absolute) ? readFileSync(absolute) : null];
}));
let sessionPath = '';

const restoreGeneratedFiles = () => {
  for (const [filePath, original] of originalGeneratedFiles) {
    if (original === null) {
      if (existsSync(filePath)) rmSync(filePath, { force: true });
    } else {
      writeFileSync(filePath, original);
    }
  }
};

try {
  if (!trustedGateRoot || trustedGateRoot === repositoryRoot) {
    throw new Error('MISECHEF_BETA_TRUSTED_GATE_ROOT must identify the separate trusted gate checkout.');
  }
  let liveBefore = await readLiveBetaFingerprint();
  console.log('Live Beta release fingerprint before validation:', JSON.stringify({
    rootAsset: liveBefore.rootAsset,
    storeAsset: liveBefore.storeAsset,
    releaseCommit: liveBefore.releaseCommit,
    releaseSourceTree: liveBefore.releaseSourceTree,
    releaseProtectedBaseline: liveBefore.releaseProtectedBaseline,
    releaseBuildId: liveBefore.releaseBuildId,
    rootEtag: liveBefore.rootEtag,
    storeEtag: liveBefore.storeEtag
  }, null, 2));
  const approvedState=await readMigrationState(repositoryRoot);
  const priorJournal=await journal.read();
  assertLiveAuthorization({contract,operation,state:approvedState,journal:priorJournal,recoveryDigest:process.env.MISECHEF_V4_RECOVERY_DIGEST});
  assert.equal(approvedState.web.fingerprint,liveBefore.fingerprint);

  run('node', [
    path.join(trustedGateRoot, 'scripts', 'validateBetaReleaseBaseline.mjs'),
    '--trusted-root', trustedGateRoot,
    '--candidate-root', repositoryRoot
  ], {
    FIREBASE_DEPLOY_TARGET: 'beta',
    MISECHEF_BETA_PROTECTED_BASELINE: authorityBaseline,
    MISECHEF_BETA_ENFORCE_CLEAN: '1'
  });
  run('node', [
    path.join(trustedGateRoot, 'scripts', 'runBetaProtectedTests.mjs'),
    '--trusted-root', trustedGateRoot,
    '--candidate-root', repositoryRoot
  ], {
    FIREBASE_DEPLOY_TARGET: 'beta',
    MISECHEF_BETA_PROTECTED_BASELINE: authorityBaseline,
    MISECHEF_BETA_VERIFY_ONLY: verifyOnly ? '1' : '0'
  });

  // The sole reviewed exception is live Git ancestry/source-object resolution.
  // Exact controller/candidate pins and the reviewed full live-state digest replace those two assertions.
  // Normal deployBeta.mjs and every candidate predeploy hook remain byte-for-byte unchanged.

  rmSync(path.join(repositoryRoot, 'dist'), { recursive: true, force: true });
  run('npm', ['run', 'validate:firebase-env:beta']);
  run('npx', ['vite', 'build', '--mode', 'beta']);
  run('node', ['scripts/prepareStoreSocialTemplate.mjs']);
  run('node', ['scripts/generateBetaBuildManifest.mjs'], {
    MISECHEF_BETA_PROTECTED_BASELINE: authorityBaseline
  });

  const manifestPath = path.join(repositoryRoot, 'dist', '.well-known', 'misechef-beta-release.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assertArtifactCompatibility({
    repositoryRoot,
    manifest: { ...manifest, currentSourceTree: git(['rev-parse', 'HEAD^{tree}']) },
    head,
    baseline: authorityBaseline
  });
  assertCleanSource(dirtyPaths(), ALLOWED_POST_BUILD_DIRTY_PATHS);

  const liveBeforeDeploy = await readLiveBetaFingerprint();
  assertLiveReleaseUnchanged(liveBefore, liveBeforeDeploy);
  const beforeWrite=await readMigrationState(repositoryRoot);
  assert.equal(digest(beforeWrite),digest(approvedState),'Cloud resources changed during validation/build');

  const nonce = randomBytes(32).toString('hex');
  sessionPath = path.join(os.tmpdir(), `misechef-beta-deploy-${process.pid}-${nonce}.json`);
  writeFileSync(sessionPath, `${JSON.stringify({
    version: 1,
    nonce,
    sourceCommit: head,
    protectedBaseline: authorityBaseline,
    sourceTree: git(['rev-parse', 'HEAD^{tree}']),
    resources: FULL_BETA_RESOURCE_PLAN,
    liveFingerprint: liveBeforeDeploy,
    buildId: manifest.buildId,
    createdAt: Date.now(),
    expiresAt: Date.now() + 30 * 60 * 1000
  }, null, 2)}\n`, { mode: 0o600 });

  if (verifyOnly) {
    console.log(`Beta release verification passed for ${head}; no deployment performed.`);
  } else {
    await journal.begin({operation,runId:process.env.GITHUB_RUN_ID,actor:process.env.GITHUB_ACTOR,controllerSha,targetSha:head,previous:priorJournal});
    journalStarted=true;
    assertBetaBuildOptimizationDisabled(false);
    run('firebase', ['experiments:disable', 'functionsv2deployoptimizations']);
    const optimizationEnabled = execFileSync(process.execPath, ['-e', `process.stdout.write(String(require(${JSON.stringify(path.join(globalNpmRoot, 'firebase-tools/lib/experiments.js'))}).isEnabled('functionsv2deployoptimizations')))`], { encoding: 'utf8' }).trim();
    assertBetaBuildOptimizationDisabled(optimizationEnabled !== 'false');
    const result = spawnSync('firebase', [
      'deploy',
      '--project',
      'beta',
      '--only',
      FULL_BETA_RESOURCE_PLAN.join(',')
    ], {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        FIREBASE_DEPLOY_TARGET: 'beta',
        MISECHEF_BETA_PROTECTED_BASELINE: authorityBaseline,
        MISECHEF_BETA_DEPLOY_SESSION_FILE: sessionPath,
        MISECHEF_BETA_DEPLOY_SESSION_NONCE: nonce,
        MISECHEF_BETA_CI_LOCK_ID: process.env.MISECHEF_BETA_CI_LOCK_ID || '',
        MISECHEF_BETA_ALLOW_LOCAL_DEPLOY: process.env.MISECHEF_BETA_ALLOW_LOCAL_DEPLOY || ''
      },
      stdio: 'pipe',
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    assertBetaFirebaseDeployCompleted(result);
    const css = stylesheetPaths(readFileSync(path.join(repositoryRoot,'dist','index.html'),'utf8')).map(asset => ({
      path: asset, sha256: createHash('sha256').update(readFileSync(path.join(repositoryRoot,'dist',asset.replace(/^\//,'')))).digest('hex')
    }));
    await verifyBetaWebRelease({manifest, expectedCss:css});
    const after=await readMigrationState(repositoryRoot);
    const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
    const verifiedResources=await verifyResources({state:after,contract,candidateRoot:repositoryRoot,manifest,token});
    await journal.finish({status:'Succeeded',verifiedResources,completedStateDigest:digest(after),applicationSha:head});
    journalStarted=false;
    console.log('Beta resources and public navigation/assets verified. Do not advance the baseline until live QA and explicit release completion.');
  }
} catch(error) {
  if(journalStarted){
    let failureState=null;try{failureState=await readMigrationState(repositoryRoot);}catch{}
    await journal.finish({status:'Failed',failureStateDigest:failureState?digest(failureState):null,failureState,inventoryUnavailable:!failureState,reason:'Protected release failed; separate reviewed recovery dispatch required'});
  }
  throw error;
} finally {
  restoreGeneratedFiles();
  if (sessionPath && existsSync(sessionPath)) unlinkSync(sessionPath);
  if (existsSync(lockPath)) unlinkSync(lockPath);
}

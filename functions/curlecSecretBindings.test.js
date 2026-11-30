import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const current = ['CURLEC_KEY_ID', 'CURLEC_KEY_SECRET'];
const legacy = ['BETA_CURLEC_LIVE_KEY_ID', 'BETA_CURLEC_LIVE_KEY_SECRET'];
function inspect(project) {
  // Fresh SDK discovery for each project; inspecting bindings alone misses the
  // unbound declared parameters which caused the Production preflight failure.
  const source = `
    import { loadStack } from './node_modules/firebase-functions/lib/runtime/loader.js';
    const manifest = await loadStack(process.cwd());
    console.log(JSON.stringify({
      parameters: manifest.params.filter(p => p.type === 'secret').map(p => p.name).filter(name => name.includes('CURLEC')),
      betaParameters: manifest.params.filter(p => p.name.startsWith('BETA_')),
      endpoints: Object.fromEntries(Object.entries(manifest.endpoints)
        .map(([name, endpoint]) => [name, (endpoint.secretEnvironmentVariables || []).map(s => s.key)]))
    }));`;
  const env = { ...process.env, GCLOUD_PROJECT: project, GOOGLE_CLOUD_PROJECT: project, FIREBASE_CONFIG: JSON.stringify({projectId:project}) };
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', source], {cwd:new URL('.',import.meta.url),env,encoding:'utf8'});
  return JSON.parse(output.trim().split('\n').at(-1));
}
const curlecSecrets = names => names.filter(name => name.includes('CURLEC')).sort();
test('Production discovery registers and binds only intended Production Curlec secrets', () => {
  const result = inspect('misechef-fa4bf');
  assert.deepEqual(result.betaParameters,[]);
  assert.deepEqual(result.parameters.sort(),[...current,'CURLEC_WEBHOOK_SECRET'].sort());
  assert.deepEqual(curlecSecrets(result.endpoints.curlecStorePaymentWebhook), [...current,'CURLEC_WEBHOOK_SECRET'].sort());
  assert.equal(result.endpoints.curlecStoreTestPaymentWebhook,undefined);
  for (const [name,secrets] of Object.entries(result.endpoints))
    assert.equal(secrets.some(secret=>secret.startsWith('BETA_')),false,name);
});
test('Beta discovery retains isolated historical Live credentials and separate Test webhook', () => {
  const result = inspect('misechef-beta-fa4bf');
  assert.deepEqual(result.parameters.sort(),[...current,'CURLEC_WEBHOOK_SECRET',...legacy,'BETA_CURLEC_LIVE_WEBHOOK_SECRET'].sort());
  assert.deepEqual(result.betaParameters.find(p=>p.name==='BETA_CURLEC_TEST_CHECKOUT_ENABLED'),
    {name:'BETA_CURLEC_TEST_CHECKOUT_ENABLED',type:'string',default:'false'});
  assert.deepEqual(curlecSecrets(result.endpoints.curlecStorePaymentWebhook),[...legacy,'BETA_CURLEC_LIVE_WEBHOOK_SECRET'].sort());
  assert.deepEqual(curlecSecrets(result.endpoints.curlecStoreTestPaymentWebhook),[...current,'CURLEC_WEBHOOK_SECRET'].sort());
  for (const name of ['createPublicStorePayment','manageStoreWeeklyPosPaymentLink','expireStorePromotionCodeReservations']) {
    assert.ok(result.endpoints[name],name);
    assert.ok(legacy.every(secret=>result.endpoints[name].includes(secret)),name);
  }
});

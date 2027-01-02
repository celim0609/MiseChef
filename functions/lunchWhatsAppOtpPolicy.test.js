import test from 'node:test';
import assert from 'node:assert/strict';
import { WA_POLICY, waPhone, waKey, waMatches, waLimit, requireWaIsolation } from './lunchWhatsAppOtpPolicy.js';
import { createMetaTestOtpProvider, META_OTP_TEST_ASSET } from './lunchWhatsAppProvider.js';
const secret = 'synthetic-test-secret-'.repeat(4);
test('OTP policy binds phone, browser and purpose, and uses a server key', () => {
  assert.equal(waPhone('+601100000002'), '+601100000002');
  for (const phone of ['601100000002', '+12025550100', '+60', '+60012345678']) assert.throws(() => waPhone(phone));
  assert.notEqual(waKey(secret, 'a', 'browser-a'), waKey(secret, 'a', 'browser-b'));
  assert.ok(waMatches(waKey(secret, 'x'), waKey(secret, 'x')));
  assert.ok(!waMatches('x', 'xx'));
  assert.throws(() => waKey('short', 'x'));
  assert.equal(WA_POLICY.codeMs, 300000);
});
test('transaction counter reset never exceeds configured send limits', () => {
  let counter;
  for (let i = 0; i < 3; i++) counter = waLimit(counter, 100000000, { perWindow: 3, perDay: 10 });
  assert.throws(() => waLimit(counter, 100000000, { perWindow: 3, perDay: 10 }), /limit reached/);
  assert.equal(waLimit(counter, 100000000 + WA_POLICY.windowMs, { perWindow: 3, perDay: 10 }).dayCount, 4);
});
test('OTP isolation rejects Production and Shared Beta before any provider use', () => {
  for (const project of ['misechef-fa4bf', 'misechef-beta-fa4bf']) assert.throws(() => requireWaIsolation({ projectId: project }, project), /isolated/);
});
const proof = () => ({ mode: 'meta-test-only', verifiedTestNumber: true, verifiedAt: new Date().toISOString(),
  ...META_OTP_TEST_ASSET, pricing: { verifiedFreeTest: true, maximumPaidAmount: 0 },
  template: { name: META_OTP_TEST_ASSET.templateName, language: 'en', category: 'AUTHENTICATION', status: 'APPROVED' }, recipients: ['+601100000002'] });
test('Meta provider fails closed on missing proof, paid pricing, wrong recipient, stale metadata or utility template', async () => {
  for (const alter of [() => null, p => ({ ...p, verifiedTestNumber: false }), p => ({ ...p, verifiedAt: '2020-01-01T00:00:00Z' }),
    p => ({ ...p, pricing: { verifiedFreeTest: true, maximumPaidAmount: 1 } }), p => ({ ...p, recipients: [] }),
    p => ({ ...p, phoneNumberId: '111' }), p => ({ ...p, messagingAccountId: '222' }),
    p => ({ ...p, template: { ...p.template, name: 'another_auth' } }),
    p => ({ ...p, template: { ...p.template, category: 'UTILITY' } })]) {
    let touched = false;
    const p = createMetaTestOtpProvider({ proof: alter(proof()), readAccessToken: () => { touched = true; }, fetcher: () => { touched = true; } });
    await assert.rejects(() => p.authorize('+601100000002'), /require verification/);
    assert.equal(touched, false);
  }
});
test('Meta transport pins the test sender/template and only emits authentication requests without billing or registration calls', async () => {
  const calls = [];
  const p = createMetaTestOtpProvider({ proof: proof(), readAccessToken: async () => 'SYNTHETIC-TEST-TOKEN-NOT-REAL-'.repeat(3), fetcher: async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => options.method === 'GET'
      ? { data: [{ ...proof().template, components: [{ type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE' }] }] }] }
      : { messages: [{ id: 'synthetic-id' }] } };
  } });
  await p.send({ phone: '+601100000002', code: '123456' });
  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.startsWith(`https://graph.facebook.com/v27.0/${META_OTP_TEST_ASSET.messagingAccountId}/message_templates?`));
  assert.equal(calls[1].url, `https://graph.facebook.com/v27.0/${META_OTP_TEST_ASSET.phoneNumberId}/messages`);
  assert.equal(calls[1].options.redirect, 'error');
  assert.equal(JSON.parse(calls[1].options.body).template.name, META_OTP_TEST_ASSET.templateName);
  await assert.rejects(() => p.send({ phone: '+601100000003', code: '123456' }));
  assert.equal(calls.length, 2);
});
test('Meta errors do not expose token, provider body or phone to the caller', async () => {
  const token = 'NEVER-EXPOSE-SYNTHETIC-TOKEN-'.repeat(3);
  const p = createMetaTestOtpProvider({ proof: proof(), readAccessToken: async () => token,
    fetcher: async () => { throw Error(token); } });
  await assert.rejects(() => p.authorize('+601100000002'), e => !JSON.stringify(e).includes(token) && !e.message.includes(token));
  const credentialError = createMetaTestOtpProvider({ proof: proof(), readAccessToken: async () => { throw Error(token); } });
  await assert.rejects(() => credentialError.authorize('+601100000002'), e => !e.message.includes(token));
});
test('changing caller-owned proof after construction cannot replace approved test assets or add a recipient', async () => {
  const config=proof();let touched=false;
  const provider=createMetaTestOtpProvider({proof:config,readAccessToken:async()=>{touched=true;}});
  config.recipients.push('+601100000003');config.phoneNumberId='111';
  await assert.rejects(()=>provider.authorize('+601100000003'),/require verification/);assert.equal(touched,false);
});

import { waFail, waPhone } from './lunchWhatsAppOtpPolicy.js';

// IDs were verified in the approved Meta test environment. Configuration cannot select a live sender.
export const META_OTP_TEST_ASSET = Object.freeze({ phoneNumberId: '1571409862719585', messagingAccountId: '1729510025188977', templateName: 'misechef_test_phone_otp' });
export function createMetaTestOtpProvider({ proof: inputProof, readAccessToken, fetcher = fetch, clock = () => Date.now() }) {
  const proof = inputProof && structuredClone(inputProof);
  let checkedAt = null;
  const check = phone => {
    waPhone(phone);
    if (!proof || proof.mode !== 'meta-test-only' || proof.verifiedTestNumber !== true
      || proof.pricing?.verifiedFreeTest !== true || proof.pricing.maximumPaidAmount !== 0
      || !Number.isFinite(Date.parse(proof.verifiedAt)) || clock() - Date.parse(proof.verifiedAt) > 86400_000
      || Date.parse(proof.verifiedAt) > clock() + 60_000
      || proof.phoneNumberId !== META_OTP_TEST_ASSET.phoneNumberId || proof.messagingAccountId !== META_OTP_TEST_ASSET.messagingAccountId
      || proof.template?.category !== 'AUTHENTICATION' || proof.template?.status !== 'APPROVED'
      || proof.template.name !== META_OTP_TEST_ASSET.templateName || !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(proof.template.language || '')
      || !Array.isArray(proof.recipients) || !proof.recipients.includes(phone))
      waFail('failed-precondition', 'Meta test sender, authentication template and free-test pricing require verification.');
  };
  async function request(path, method, body) {
    // Fixed Graph origin, fixed supported version, no billing/registration/number migration API.
    const allowed = method === 'GET' && path.startsWith(`${proof.messagingAccountId}/message_templates?`)
      || method === 'POST' && path === `${proof.phoneNumberId}/messages`;
    if (!allowed) waFail('permission-denied', 'Meta operation is outside the isolated test scope.');
    let token;
    try { token = await readAccessToken(); }
    catch { waFail('failed-precondition', 'Meta test credential is unavailable.'); }
    if (typeof token !== 'string' || token.length < 40)
      waFail('failed-precondition', 'Meta test credential is unavailable.');
    let response;
    try {
      response = await fetcher(`https://graph.facebook.com/v27.0/${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { waFail('unavailable', 'Meta test service did not respond.'); }
    if (!response.ok) waFail('unavailable', 'Meta test service rejected the request.');
    try { return await response.json(); } catch { waFail('unavailable', 'Meta test service returned an invalid response.'); }
  }
  return Object.freeze({
    mode: 'meta-test',
    async authorize(phone) {
      check(phone);
      if (checkedAt !== null && clock() - checkedAt < 60_000) return;
      const data = await request(`${proof.messagingAccountId}/message_templates?fields=name,status,category,language,components&limit=100`, 'GET');
      const template = data.data?.find(t => t.name === proof.template.name && t.language === proof.template.language);
      if (template?.category !== 'AUTHENTICATION' || template.status !== 'APPROVED'
        || !template.components?.some(c => c.type === 'BUTTONS' && c.buttons?.some(b => b.type === 'OTP' && b.otp_type === 'COPY_CODE')))
        waFail('failed-precondition', 'An approved Copy Code authentication template is required.');
      checkedAt = clock();
    },
    async send({ phone, code }) {
      check(phone);
      await this.authorize(phone);
      if (!/^\d{6}$/.test(code)) waFail('invalid-argument', 'Invalid OTP payload.');
      const result = await request(`${proof.phoneNumberId}/messages`, 'POST', {
        messaging_product: 'whatsapp', recipient_type: 'individual', to: phone.slice(1), type: 'template',
        template: { name: proof.template.name, language: { code: proof.template.language }, components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ] },
      });
      if (!result.messages?.[0]?.id) waFail('unavailable', 'Meta test submission outcome is unknown.');
      return { submitted: true };
    },
  });
}

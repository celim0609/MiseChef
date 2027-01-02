import { randomUUID } from 'node:crypto';
import { WA_POLICY as P, waPhone, waKey, waCode, waMatches, waLimit, waFail, requireWaIsolation } from './lunchWhatsAppOtpPolicy.js';
import { requireWaCustomer, resolveLunchWhatsAppPhone } from './lunchWhatsAppIdentity.js';

export function createLunchWhatsAppOtp({ db, auth, authProjectId, secret, provider, clock = () => Date.now() }) {
  requireWaIsolation(db, authProjectId);
  waKey(secret, 'configuration-check');
  const collection = name => db.collection(`lunchWa${name}`);
  const digest = (...v) => waKey(secret, ...v);
  const validContext = context => {
    for (const key of ['browserNonce', 'deviceId', 'ip'])
      if (typeof context?.[key] !== 'string' || context[key].length < 3 || context[key].length > 256)
        waFail('invalid-argument', 'Verification browser context is unavailable.');
  };
  async function start({ phone: inputPhone, requestId, consent }, context) {
    validContext(context);
    if (!consent || typeof requestId !== 'string' || !/^[\w-]{12,100}$/.test(requestId))
      waFail('invalid-argument', 'Confirm WhatsApp verification to continue.');
    const phone = waPhone(inputPhone), now = clock();
    // This always checks sender/template/zero-charge status BEFORE limits or sends.
    await provider.authorize(phone);
    const phoneId = digest('phone', phone), binding = digest('browser', context.browserNonce);
    const refs = {
      phone: collection('Limits').doc(phoneId),
      device: collection('Limits').doc(digest('device', context.deviceId)),
      ip: collection('Limits').doc(digest('ip', context.ip)),
      global: collection('Limits').doc('isolated-global'),
      request: collection('Requests').doc(digest('request', binding, requestId)),
    };
    const id = randomUUID(), code = waCode(), challengeRef = collection('Challenges').doc(id);
    const result = await db.runTransaction(async tx => {
      const [phoneDoc, device, ip, global, prior] = await Promise.all(Object.values(refs).map(r => tx.get(r)));
      if (prior.exists) {
        const r = prior.data();
        if (r.phoneId !== phoneId) waFail('invalid-argument', 'Request already used.');
        return { challengeId: r.challengeId, expiresAt: r.expiresAt, resendAt: r.resendAt, duplicate: true };
      }
      const old = phoneDoc.data() || {};
      if (old.lockedUntil > now || old.resendAt > now)
        waFail('resource-exhausted', 'Wait before requesting another code.');
      const counter = waLimit(old, now, { perWindow: P.sendsPerWindow, perDay: P.sendsPerDay });
      const deviceCounter = waLimit(device.data(), now, { perWindow: P.devicePerWindow, perDay: P.devicePerDay });
      const ipCounter = waLimit(ip.data(), now, { perWindow: P.ipPerWindow, perDay: P.ipPerDay });
      const globalCounter = waLimit(global.data(), now, { perWindow: P.testSendsPerDay, perDay: P.testSendsPerDay });
      const publicResult = { challengeId: id, expiresAt: new Date(now + P.codeMs).toISOString(), resendAt: new Date(now + P.resendMs).toISOString() };
      tx.set(refs.phone, { ...old, ...counter, resendAt: now + P.resendMs, activeChallenge: id,
        failures: !Number.isFinite(old.failureWindowAt) || now - old.failureWindowAt >= P.windowMs ? 0 : old.failures || 0,
        failureWindowAt: !Number.isFinite(old.failureWindowAt) || now - old.failureWindowAt >= P.windowMs ? now : old.failureWindowAt }, { merge: true });
      tx.set(refs.device, deviceCounter); tx.set(refs.ip, ipCounter);
      // Paid reservation is always zero; test batch count is a hard global ceiling.
      tx.set(refs.global, { ...globalCounter, reservedPaidAmount: 0, paidSendingEnabled: false });
      tx.create(challengeRef, { phone, phoneId, browser: binding, codeDigest: digest('code', id, phone, binding, code),
        state: 'submitting', attempts: 0, createdAt: now, expiresAt: now + P.codeMs,
        deleteAfter: new Date(now + 86400_000), request: refs.request.id,
        expectedUid: context.uid || null });
      tx.create(refs.request, { ...publicResult, phoneId, deleteAfter: new Date(now + 86400_000) });
      return publicResult;
    });
    if (result.duplicate) return result;
    try {
      await provider.send({ phone, code, challengeId: id });
      await challengeRef.update({ state: 'active' });
      return { ...result, sendStatus: 'submitted' };
    } catch {
      // Unknown provider outcomes consume a send. Never resend automatically or refund budget.
      await challengeRef.update({ state: 'unknown' });
      return { ...result, sendStatus: 'unknown' };
    }
  }
  async function verify({ challengeId, code }, context) {
    validContext(context);
    await db.runTransaction(async tx => {
      const ref = collection('Limits').doc(digest('verify-ip', context.ip)), prior = await tx.get(ref);
      tx.set(ref, waLimit(prior.data(), clock(), { perWindow: P.verifyPerWindow, perDay: P.verifyPerDay }));
    });
    if (typeof challengeId !== 'string' || !/^[a-f0-9-]{36}$/.test(challengeId)
      || typeof code !== 'string' || !/^\d{6}$/.test(code))
      waFail('invalid-argument', 'Enter the six-digit verification code.');
    const ref = collection('Challenges').doc(challengeId), binding = digest('browser', context.browserNonce);
    const now = clock();
    const outcome = await db.runTransaction(async tx => {
      const snap = await tx.get(ref), c = snap.data();
      if (!c || !waMatches(c.browser, binding)) return { error: 'invalid' };
      const limitRef = collection('Limits').doc(c.phoneId), limitDoc = await tx.get(limitRef), limit = limitDoc.data();
      if (!limit || limit.activeChallenge !== challengeId || limit.lockedUntil > now
        || !['active', 'unknown'].includes(c.state) || c.expiresAt <= now || c.attempts >= P.guessesPerCode)
        return { error: 'expired' };
      if (!waMatches(c.codeDigest, digest('code', challengeId, c.phone, binding, code))) {
        const failures = now - (limit.failureWindowAt || 0) >= P.windowMs ? 1 : (limit.failures || 0) + 1;
        tx.update(ref, { attempts: c.attempts + 1 });
        tx.update(limitRef, { failures, failureWindowAt: failures === 1 ? now : limit.failureWindowAt,
          lockedUntil: failures >= P.guessesPerWindow ? now + P.lockMs : 0 });
        return { error: 'invalid' };
      }
      if (c.expectedUid !== (context.uid || null)) return { error: 'invalid' };
      tx.update(ref, { state: 'consumed', consumedAt: now });
      return { phone: c.phone, expectedUid: c.expectedUid };
    });
    if (outcome.error) waFail('permission-denied', 'Code is invalid or expired.');
    let user;
    try { user = await auth.getUserByPhoneNumber(outcome.phone); }
    catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
      if (outcome.expectedUid) {
        user = await auth.getUser(outcome.expectedUid);
        if (user.phoneNumber && user.phoneNumber !== outcome.phone) waFail('permission-denied', 'Use your existing sign-in to change your number.');
        await requireWaCustomer(db, user);
        user = await auth.updateUser(user.uid, { phoneNumber: outcome.phone });
      } else {
        try { user = await auth.createUser({ uid: `lunch-wa-${randomUUID()}`, phoneNumber: outcome.phone }); }
        catch (error) {
          if (error.code !== 'auth/phone-number-already-exists') throw error;
          user = await auth.getUserByPhoneNumber(outcome.phone);
        }
      }
    }
    if (outcome.expectedUid && user.uid !== outcome.expectedUid)
      waFail('permission-denied', 'Use your existing sign-in to link this number.');
    await requireWaCustomer(db, user);
    const sessionId = randomUUID();
    await collection('Sessions').doc(sessionId).create({ uid: user.uid, phone: outcome.phone,
      method: 'whatsapp', verifiedAt: now, revokedAt: null });
    const customToken = await auth.createCustomToken(user.uid, { lunch_wa_session: sessionId });
    return { customToken };
  }
  async function session(decoded) {
    if (!decoded?.uid) waFail('unauthenticated', 'Sign in to continue.');
    const phone = await resolveLunchWhatsAppPhone({ db, auth, requestAuth: { uid: decoded.uid, token: decoded } });
    if (!phone) waFail('permission-denied', 'Verify your number to continue.');
    return { signedIn: true, maskedPhone: `••••${phone.slice(-4)}`, method: decoded.lunch_wa_session ? 'whatsapp' : 'existing' };
  }
  return Object.freeze({ start, verify, session });
}

import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';

export const WA_POLICY = Object.freeze({
  codeMs: 5 * 60_000, resendMs: 60_000, windowMs: 30 * 60_000,
  sendsPerWindow: 3, sendsPerDay: 10, guessesPerCode: 5,
  guessesPerWindow: 10, lockMs: 15 * 60_000,
  devicePerWindow: 5, devicePerDay: 30, ipPerWindow: 50, ipPerDay: 200,
  verifyPerWindow: 60, verifyPerDay: 500,
  testSendsPerDay: 3,
});
export const waFail = (code, message) => { throw new HttpsError(code, message); };
export function waPhone(value) {
  if (typeof value !== 'string' || !/^\+60[1-9]\d{7,10}$/.test(value))
    waFail('invalid-argument', 'Enter a Malaysian WhatsApp number in international format.');
  return value;
}
export function waKey(secret, ...values) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32)
    waFail('failed-precondition', 'OTP server secret is unavailable.');
  return createHmac('sha256', secret).update(JSON.stringify(values)).digest('hex');
}
export const waCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const waMatches = (a, b) => typeof a === 'string' && typeof b === 'string'
  && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function requireWaIsolation(db, authProjectId) {
  if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')
    || !db.projectId?.startsWith('demo-misechef-')
    || !(authProjectId === 'misechef-lunch-qa-270101-7ab4'
      || authProjectId?.startsWith('demo-misechef-') && /^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST || '')))
    waFail('permission-denied', 'WhatsApp OTP is restricted to the approved isolated test environment.');
}
export function waLimit(old = {}, now, { perWindow, perDay }) {
  const day = new Date(now).toISOString().slice(0, 10);
  const fresh = !Number.isFinite(old.windowAt) || now - old.windowAt >= WA_POLICY.windowMs;
  const value = { windowAt: fresh ? now : old.windowAt, windowCount: fresh ? 0 : old.windowCount,
    day, dayCount: old.day === day ? old.dayCount : 0 };
  if (![value.windowCount, value.dayCount].every(n => Number.isSafeInteger(n) && n >= 0))
    waFail('failed-precondition', 'Verification limit state is unavailable.');
  if (value.windowCount >= perWindow || value.dayCount >= perDay)
    waFail('resource-exhausted', 'Verification request limit reached. Try again later.');
  return { ...value, windowCount: value.windowCount + 1, dayCount: value.dayCount + 1 };
}

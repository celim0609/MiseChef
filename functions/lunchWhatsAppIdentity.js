import { waFail } from './lunchWhatsAppOtpPolicy.js';

// A WhatsApp-only login may never become a staff/owner sign-in or merge accounts.
export async function requireWaCustomer(db, user) {
  const [profile, members, workspaces, companies, stores] = await Promise.all([
    db.collection('users').doc(user.uid).get(),
    db.collection('workspaceMembers').where('userId', '==', user.uid).limit(1).get(),
    db.collection('workspaces').where('ownerId', '==', user.uid).limit(1).get(),
    db.collection('companies').where('ownerId', '==', user.uid).limit(1).get(),
    db.collection('stores').where('createdBy', '==', user.uid).limit(1).get(),
  ]);
  const p = profile.data() || {};
  if (user.disabled || user.multiFactor?.enrolledFactors?.length || Object.keys(user.customClaims || {}).length
    || user.email?.toLowerCase() === 'celim0609@gmail.com'
    || !members.empty || !workspaces.empty || !companies.empty || !stores.empty
    || p.companyId || p.companyRole || p.isSuperAdmin || p.isAdmin
    || p.role && !['customer', 'Customer'].includes(p.role))
    waFail('permission-denied', 'Use your existing sign-in for this account.');
}

export async function resolveLunchWhatsAppPhone({ db, auth, requestAuth }) {
  const binding = requestAuth?.token?.lunch_wa_session;
  if (binding === undefined) return requestAuth?.token?.phone_number;
  if (!auth || typeof binding !== 'string' || !/^[a-f0-9-]{36}$/.test(binding))
    waFail('permission-denied', 'Customer verification is unavailable.');
  const [record, user] = await Promise.all([
    db.collection('lunchWaSessions').doc(binding).get(), auth.getUser(requestAuth.uid),
  ]);
  const session = record.data();
  const authAt = Number(requestAuth.token.auth_time) * 1000;
  if (!session || session.uid !== requestAuth.uid || session.revokedAt
    || user.disabled || !Number.isFinite(authAt)
    || authAt < Date.parse(user.tokensValidAfterTime || '1970-01-01T00:00:00Z')
    || user.phoneNumber !== session.phone)
    waFail('permission-denied', 'Sign in again to verify your number.');
  await requireWaCustomer(db, user);
  // No calendar-age limit: valid, unrevoked normal sessions do not incur repeat OTPs.
  return session.phone;
}

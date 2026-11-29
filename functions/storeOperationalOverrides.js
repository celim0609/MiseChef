import { HttpsError } from 'firebase-functions/v2/https';
import { assertOperator } from './externalPosOrders.js';
import { getValidPickupDates, getPickupTimeSlots } from './storePaymentsCore.js';
import { isDeliveryTimeWithinHours } from './deliveryTimePolicy.js';
import { validCalendarDate } from './storeWeeklyMealPlan.js';
import { posScheduleTime } from './posWeeklyDay.js';

// Private, callable-only policy. Store settings are Manager-editable, so the
// delegation must not live on the public Store document.
export async function operationalAccess({ db, uid, workspaceId, storeId, transaction }) {
  const args = { db, uid, workspaceId, transaction };
  const owner = await assertOperator(args);
  const full = await assertOperator({ ...args, posFullAccess: true });
  const ref = db.collection('stores').doc(storeId).collection('orderManagement').doc('permissions');
  const snapshot = await (transaction ? transaction.get(ref) : ref.get());
  const managerOverrides = snapshot.data()?.managerOverrides === true;
  return { owner, canOverride: owner || (full && managerOverrides), managerOverrides, ref,
    revision: snapshot.updateTime?.valueOf() || '' };
}

export function assertFutureOperationalSlot(store, slot, now) {
  if (!validCalendarDate(slot.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time)
    || !(posScheduleTime(store, slot.date, slot.time) > now.getTime())) {
    throw new HttpsError('invalid-argument', 'Choose a valid future fulfilment date and time.');
  }
}

export function operationalWarnings(store, slot, now, { changedDate = true } = {}) {
  const warnings = [];
  const pre = store.delivery?.fulfilment?.preOrder;
  const policy = slot.method === 'delivery' && pre ? { ...store, orderDays: pre.orderDays,
    earliestPickupDays: pre.earliestDays, maximumAdvanceDays: pre.maximumAdvanceDays, unavailableDates: pre.unavailableDates } : store;
  if (changedDate && !getValidPickupDates(policy, now).includes(slot.date)) {
    warnings.push(`${slot.date}: outside normal booking dates (cutoff, lead time, closed/unavailable day or advance limit).`);
  }
  const inHours = slot.method === 'delivery'
    ? isDeliveryTimeWithinHours(slot.time, pre?.deliveryHours || { from: '00:00', to: '23:59' })
    : getPickupTimeSlots(store, slot.date, now).includes(slot.time);
  if (!inHours) warnings.push(`${slot.date} ${slot.time}: outside normal ${slot.method} hours.`);
  return warnings;
}

export function confirmOperationalOverride(access, warnings, confirmation) {
  if (!warnings.length) return null;
  if (!access.canOverride) throw new HttpsError('permission-denied', 'An Owner must authorize this operational override for this Store.', { warnings });
  if (confirmation?.confirmed !== true || typeof confirmation.reason !== 'string'
    || !confirmation.reason.trim() || confirmation.reason.trim().length > 500) {
    throw new HttpsError('failed-precondition', 'Review and confirm the operational override with a reason.',
      { kind: 'operational-override', warnings });
  }
  return { reason: confirmation.reason.trim(), warnings: [...new Set(warnings)] };
}

export const bookingBlocksOperationalEdit = operation => Boolean(operation?.providerOrder?.orderId || operation?.providerOrder?.driverId || operation?.providerOrder?.shareLink)
  || ![undefined, '', 'not_requested'].includes(operation?.dispatch?.status)
  || ![undefined, '', 'not_started'].includes(operation?.lifecycle?.state);
export const hasOperationalBooking = order => order.activeFulfilmentDeliveries === true
  || bookingBlocksOperationalEdit(order.delivery) || Object.values(order.fulfilmentOperations || {}).some(bookingBlocksOperationalEdit);

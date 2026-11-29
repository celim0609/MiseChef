import { operationalAccess, operationalWarnings, confirmOperationalOverride, assertFutureOperationalSlot, hasOperationalBooking } from './storeOperationalOverrides.js';
import { deliveryTripIdentity } from './deliveryTripIdentity.js';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { assertOperator } from './externalPosOrders.js';
import { canonicalFulfilmentDestination, canonicalFulfilmentView, normalizeDeliveryPhone } from './storeFulfilmentCanonical.js';

const fail = (message, code = 'invalid-argument') => { throw new HttpsError(code, message); };
const id = value => typeof value === 'string' && /^[\w-]{1,150}$/.test(value);
const clean = (value, maximum, label, minimum = 0) => {
  if (typeof value !== 'string' || value.trim().length < minimum || value.trim().length > maximum) {
    fail(`Enter a valid ${label}.`);
  }
  return value.trim();
};
const assertKeys = (value, allowed) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !allowed.includes(key))) fail('Unsupported order edit field.');
};

function assertEditable(order) {
  if (order.weeklyDayPos && order.payment?.status !== 'paid') fail('Cancel the pending Weekly POS order before changing it.', 'failed-precondition');
  if (order.deletedAt || order.cancelledAt || ['Completed', 'Cancelled'].includes(order.fulfilmentStatus)
    || order.groupOrder || order.groupDelivery || (order.manualOrder && order.payment?.status === 'pending')) {
    fail('This order cannot be edited here.', 'failed-precondition');
  }
}

function editableSlots(order, now) {
  if (!order.fulfilments?.length && (order.weeklyFulfilments?.length
    || order.items?.some(item => item.weeklyPlanSnapshot || item.healthyLunchSnapshot?.date))) return [];
  const bookingLocked = hasOperationalBooking(order);
  return (order.fulfilments?.length ? order.fulfilments : [null]).flatMap(day => {
    const view = canonicalFulfilmentView(order, day);
    if (!view.date || (view.method === 'delivery' && order.delivery?.fulfilmentMode === 'instant')) return [];
    const slotId = day?.id || 'single';
    const blocked = Boolean(order.fulfilmentCompletion?.[slotId]) || bookingLocked || !isFutureSlot(view, view.time, now);
    return [{ ...view, id: slotId, blocked }];
  });
}

// Editing a confirmed date is not a new booking. Keep the saved date and
// apply only wall-clock hours and future-time restrictions to a time change.
function isFutureSlot(slot, time, now) {
  const instant = new Date(`${slot.date}T${time}:00+08:00`);
  const date = new Date(`${slot.date}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(slot.date) && Number.isFinite(date.getTime())
    && date.toISOString().slice(0, 10) === slot.date
    && Number.isFinite(instant.getTime()) && instant.getTime() > now.getTime();
}

async function manageStoreOverridePermission({ db, uid, input }) {
  assertKeys(input, ['action', 'storeId', 'workspaceId', 'managerOverrides', 'permissionRevision', 'override']);
  if (!id(input.storeId) || !id(input.workspaceId)) fail('Choose a valid Store.');
  return db.runTransaction(async tx => {
    const store = (await tx.get(db.collection('stores').doc(input.storeId))).data();
    if (!store || store.workspaceId !== input.workspaceId) fail('Store ownership mismatch.', 'permission-denied');
    const access = await operationalAccess({ db, uid, workspaceId: input.workspaceId, storeId: input.storeId, transaction: tx });
    if (input.managerOverrides !== undefined) {
      if (!access.owner) fail('Only an Owner can authorize Manager overrides.', 'permission-denied');
      if (typeof input.managerOverrides !== 'boolean' || input.permissionRevision !== access.revision) fail('Authorization changed. Reload the Store.', 'failed-precondition');
      const reason = clean(input.override?.reason, 500, 'authorization reason', 1);
      if (input.override?.confirmed !== true) fail('Confirm the authorization change.');
      tx.set(access.ref, { managerOverrides: input.managerOverrides, actor: uid, at: FieldValue.serverTimestamp() });
      tx.create(access.ref.collection('editAudit').doc(), { actor: uid, at: FieldValue.serverTimestamp(), reason,
        changes: [{ field: 'Store Manager operational overrides', before: String(access.managerOverrides), after: String(input.managerOverrides) }] });
      return { changed: true };
    }
    return { canOverride: access.canOverride, canManageOverrides: access.owner,
      managerOverrides: access.managerOverrides, permissionRevision: access.revision };
  });
}

export async function editStoreOrder({ db, uid, input, now = new Date() }) {
  if (!uid) fail('Sign in to edit orders.', 'unauthenticated');
  if (input?.action === 'permissions') return manageStoreOverridePermission({ db, uid, input });
  assertKeys(input, ['orderId', 'revision', 'changes', 'override', 'financialReviewConfirmed', 'managerOverrides', 'permissionRevision']);
  if (!id(input.orderId)) fail('Choose a valid order.');
  const ref = db.collection('storeOrders').doc(input.orderId);
  const privateRef = ref.collection('editPrivate').doc('notes');
  const audit = ref.collection('editAudit');
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const order = snap.data();
    if (!order) fail('Order not found.', 'not-found');
    await assertOperator({ db, uid, workspaceId: order.workspaceId, financial: true, transaction: tx });
    assertEditable(order);
    const access = await operationalAccess({ db, uid, workspaceId: order.workspaceId, storeId: order.storeId, transaction: tx });
    const privateNotes = (await tx.get(privateRef)).data()?.notes || '';
    const revision = snap.updateTime.valueOf();
    const slots = editableSlots(order, now);
    const customerRemarks = order.customerRemarks ?? (order.orderSource === 'online' && !order.manualOrder && !order.externalOrder ? order.notes || '' : '');
    if (input.managerOverrides !== undefined) {
      if (!access.owner) fail('Only an Owner can authorize Manager overrides.', 'permission-denied');
      if (typeof input.managerOverrides !== 'boolean' || input.changes !== undefined || input.revision !== revision
        || input.permissionRevision !== access.revision) fail('Authorization changed. Reopen the editor.', 'failed-precondition');
      const reason = clean(input.override?.reason, 500, 'authorization reason', 1);
      if (input.override?.confirmed !== true) fail('Confirm the authorization change.');
      tx.set(access.ref, { managerOverrides: input.managerOverrides, actor: uid, at: FieldValue.serverTimestamp() });
      tx.create(audit.doc(), { actor: uid, at: FieldValue.serverTimestamp(), reason,
        changes: [{ field: 'Store Manager operational overrides', before: String(access.managerOverrides), after: String(input.managerOverrides) }] });
      return { changed: true };
    }
    if (input.changes === undefined) {
      const history = await tx.get(audit.orderBy('at', 'desc').limit(10));
      return { revision, canOverride: access.canOverride, canManageOverrides: access.owner, managerOverrides: access.managerOverrides, permissionRevision: access.revision, customerName: order.customerName || '', phone: order.phone || '', customerRemarks, internalNotes: privateNotes, slots,
        audit: history.docs.map(doc => {
          const { at, ...entry } = doc.data();
          return { id: doc.id, ...entry, at: at.toDate().toISOString() };
        }) };
    }
    if (input.revision !== revision) fail('This order changed. Close and reopen the editor.', 'failed-precondition');
    const changes = input.changes;
    assertKeys(changes, ['customerName', 'phone', 'customerRemarks', 'internalNotes', 'slots']);
    const patch = {};
    const diff = [];
    const warnings = [];
    function record(field, before, after) {
      if (before === after) return false;
      diff.push({ field, before, after });
      return true;
    }
    for (const [field, before, maximum] of [
      ['customerName', order.customerName || '', 120], ['phone', order.phone || '', 40],
      ['customerRemarks', customerRemarks, 500], ['internalNotes', privateNotes, 500]
    ]) {
      if (!(field in changes)) continue;
      const after = clean(changes[field], maximum, field, field === 'customerName' ? 1 : 0);
      if (!record(field, before, after)) continue;
      if (field === 'phone' && after && !normalizeDeliveryPhone(after, order.currency === 'SGD' ? 'SG' : 'MY')) fail('Enter a valid phone number.');
      patch[field] = after;
    }
    if (changes.slots !== undefined) {
      if (!Array.isArray(changes.slots) || changes.slots.length > slots.length
        || new Set(changes.slots.map(slot => slot?.id)).size !== changes.slots.length) fail('Choose valid order slots.');
      const store = (await tx.get(db.collection('stores').doc(order.storeId))).data();
      if (!store || store.workspaceId !== order.workspaceId) fail('Store settings are unavailable.', 'failed-precondition');
      for (const edit of changes.slots) {
        assertKeys(edit, ['id', 'date', 'time', 'address']);
        const slot = slots.find(slot => slot.id === edit.id);
        if (!slot) fail('Choose a valid order slot.');
        const date = 'date' in edit ? clean(edit.date, 10, 'date', 10) : slot.date;
        const time = 'time' in edit ? clean(edit.time, 5, 'time', 5) : slot.time;
        const address = 'address' in edit ? clean(edit.address, 500, 'delivery address', 5) : slot.address;
        if ('address' in edit && slot.method !== 'delivery') fail('Only delivery orders have a delivery address.');
        const dateChanged = record(`${slot.date} ${slot.id} date`, slot.date, date);
        const timeChanged = record(`${slot.date} ${slot.id} time`, slot.time, time);
        const addressChanged = record(`${slot.date} ${slot.id} address`, slot.address, address);
        if ((dateChanged || timeChanged || addressChanged) && slot.blocked) fail('This fulfilment is locked. Coordinate any delivery changes manually.', 'failed-precondition');
        if (dateChanged || timeChanged) {
          assertFutureOperationalSlot(store, { ...slot, date, time }, now);
          warnings.push(...operationalWarnings(store, { ...slot, date, time }, now, { changedDate: dateChanged }));
          if (dateChanged && !access.canOverride) fail('An Owner must authorize Manager rescheduling for this Store.', 'permission-denied');
          if ((patch.fulfilments || order.fulfilments || []).some(day => day.id !== slot.id
            && day.date === date && day.time === time && day.method === slot.method)) fail('Another fulfilment already uses this date and time.');
        }
        if (addressChanged) {
          if (!/[\p{L}\p{N}]/u.test(address) || /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(address)) {
            fail('Enter a valid delivery address.');
          }
          if (input.financialReviewConfirmed !== true) fail('Confirm financial review of the original delivery fee before changing the address.', 'failed-precondition');
          patch.deliveryFeeReviewRequired = true;
          diff.push({ field: `${slot.id} delivery fee review`, before: '', after: 'Financial review confirmed; original paid fee preserved, follow-up review required' });
        }
        if (!dateChanged && !timeChanged && !addressChanged) continue;
        if (order.fulfilments?.length) {
          patch.fulfilments = (patch.fulfilments || order.fulfilments).map(day => day.id === slot.id ? {
            ...day, ...(dateChanged ? { date } : {}), ...(timeChanged ? { time,
              ...(day.requestedTimes ? { requestedTimes: [time] } : {}),
              ...(day.allocations ? { allocations: day.allocations.map(allocation => ({ ...allocation, ...('requestedTime' in allocation ? { requestedTime: time } : {}) })) } : {})
            } : {}),
            ...(day.tripId && (dateChanged || addressChanged) ? { tripId: deliveryTripIdentity({ date, destination: { formattedAddress: address }, deliverySession: day.deliverySession }) } : {}),
            ...(addressChanged ? {
              ...(order.manualOrder ? { notes: address } : {}),
              destination: {
                formattedAddress: address,
                deliveryInstructions: canonicalFulfilmentDestination(order, day).instructions || ''
              }
            } : {})
          } : day);
        } else if (slot.method === 'pickup') {
          if (dateChanged) patch.pickupDate = date;
          if (timeChanged) patch.pickupTime = time;
        } else {
          if (dateChanged || timeChanged) patch['delivery.schedule'] = { ...order.delivery?.schedule, date, time, timeZone: 'Asia/Kuala_Lumpur' };
          if (addressChanged) {
            const { latitude, longitude, ...recipient } = order.delivery?.recipient || {};
            patch['delivery.recipient'] = { ...recipient, address };
          }
        }
      }
    }
    if (patch.fulfilments) {
      const trips = patch.fulfilments.map(day => day.tripId).filter(Boolean);
      if (new Set(trips).size !== trips.length) fail('This reschedule would merge delivery trips. Use separate explicit sessions.');
    }
    const override = confirmOperationalOverride(access, warnings, input.override);
    if (!diff.length) return { changed: false };
    const { internalNotes, ...publicPatch } = patch;
    if (internalNotes !== undefined) tx.set(privateRef, { notes: internalNotes });
    tx.update(ref, { ...publicPatch, updatedAt: now.toISOString() });
    tx.create(audit.doc(), { actor: uid, at: FieldValue.serverTimestamp(), changes: diff, ...(override || {}) });
    tx.create(db.collection('storeOrderTimeline').doc(), {
      orderId: ref.id, workspaceId: order.workspaceId, storeId: order.storeId,
      type: 'fulfilment_status', label: 'Order details edited', actingUserId: uid, createdAt: FieldValue.serverTimestamp()
    });
    return { changed: true };
  });
}

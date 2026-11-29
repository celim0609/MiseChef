import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfirmedSlotTime } from './storeOrderEdits.js';
import { validatePreOrderSchedule } from './storeDelivery.js';
const now = new Date('2026-11-29T15:34:00Z'); // 23:34 MYT
const store = { country: 'MY', earliestPickupDays: 1, orderCutoffTime: '17:00', delivery: {
  fulfilment: { preOrder: { enabled: true, earliestDays: 1, deliveryHours: { from: '09:00', to: '21:00' } } }
} };
const slot = { date: '2026-11-30', method: 'delivery' };
test('confirmed tomorrow time remains editable after new-booking cutoff', () => {
  assert.throws(() => validatePreOrderSchedule(store, store.delivery, { deliveryDate: slot.date, deliveryTime: '17:30' }, now), /available delivery date/);
  assert.doesNotThrow(() => validateConfirmedSlotTime(store, slot, '18:00', now));
});
test('confirmed dates ignore new-booking weekdays, blocks and advance horizon, retain hours', () => {
  const changedStore = { ...store, orderDays: [], unavailableDates: [slot.date] };
  assert.doesNotThrow(() => validateConfirmedSlotTime(changedStore, slot, '18:00', now));
  for (const time of ['08:59', '21:01', '99:00', '']) assert.throws(() => validateConfirmedSlotTime(store, slot, time, now));
});
test('MYT midnight and future-time boundaries are independent of host timezone', () => {
  const unrestricted = {};
  const today = { ...slot, date: '2026-11-30' };
  assert.doesNotThrow(() => validateConfirmedSlotTime(unrestricted, today, '00:01', new Date('2026-11-29T15:59:00Z')));
  assert.throws(() => validateConfirmedSlotTime(unrestricted, today, '00:01', new Date('2026-11-29T16:01:00Z')));
  assert.throws(() => validateConfirmedSlotTime(unrestricted, { ...slot, date: '2026-11-28' }, '18:00', now));
  assert.throws(() => validateConfirmedSlotTime(unrestricted, { ...slot, date: '2026-02-30' }, '18:00', now));
});
test('pickup confirmed dates bypass booking cutoff but retain slot hours', () => {
  assert.doesNotThrow(() => validateConfirmedSlotTime(store, { ...slot, method: 'pickup' }, '17:30', now));
  assert.throws(() => validateConfirmedSlotTime(store, { ...slot, method: 'pickup' }, '17:31', now));
});

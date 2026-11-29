import { validatePreOrderSchedule } from './storeDelivery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { operationalWarnings, confirmOperationalOverride, assertFutureOperationalSlot } from './storeOperationalOverrides.js';
const now = new Date('2026-11-29T15:34:00Z');
const store = { country: 'MY', earliestPickupDays: 1, orderCutoffTime: '17:00', orderDays: [], unavailableDates: ['2026-11-30'],
  delivery: { fulfilment: { preOrder: { earliestDays: 1, orderDays: [], unavailableDates: ['2026-11-30'], deliveryHours: { from: '09:00', to: '18:00' } } } } };
const slot = { date: '2026-11-30', time: '22:00', method: 'delivery' };
test('operational warnings expose closed dates and hours, unchanged confirmed dates bypass booking rules', () => {
  assert.equal(operationalWarnings(store, slot, now).length, 2);
  assert.equal(operationalWarnings(store, slot, now, { changedDate: false }).length, 1);
  assert.deepEqual(operationalWarnings(store, { ...slot, time: '17:30' }, now, { changedDate: false }), []);
});
test('authorized operational overrides require explicit confirmation and a bounded reason', () => {
  const warnings = operationalWarnings(store, slot, now);
  assert.throws(() => confirmOperationalOverride({canOverride:false}, warnings, {confirmed:true,reason:'forged'}), {code:'permission-denied'});
  for (const confirmation of [undefined, {confirmed:true,reason:''}, {confirmed:false,reason:'Agreed'}, {confirmed:true,reason:'x'.repeat(501)}])
    assert.throws(() => confirmOperationalOverride({canOverride:true}, warnings, confirmation), e => e.details.kind === 'operational-override');
  assert.deepEqual(confirmOperationalOverride({canOverride:true}, warnings, {confirmed:true,reason:' School event '}), {reason:'School event', warnings});
  assert.equal(confirmOperationalOverride({canOverride:false}, [], undefined), null);
});
test('overrides cannot bypass malformed or past fulfilment schedules across MYT midnight', () => {
  assert.doesNotThrow(() => assertFutureOperationalSlot(store, slot, now));
  for (const changed of [{date:'2026-02-30'}, {time:'25:00'}, {date:'2026-11-28'}])
    assert.throws(() => assertFutureOperationalSlot(store, {...slot,...changed}, now));
  const midnight = { ...slot, time:'00:01' };
  assert.doesNotThrow(() => assertFutureOperationalSlot(store, midnight, new Date('2026-11-29T15:59:00Z')));
  assert.throws(() => assertFutureOperationalSlot(store, midnight, new Date('2026-11-29T16:01:00Z')));
});

test('reported cutoff failure belongs to new bookings, not unchanged confirmed dates', () => {
  const delivery = { fulfilment: { preOrder: { enabled:true, earliestDays:1, deliveryHours:{from:'09:00',to:'21:00'} } } };
  const saved = {date:'2026-11-30',time:'17:30',method:'delivery'};
  assert.throws(() => validatePreOrderSchedule({country:'MY',orderCutoffTime:'17:00'},delivery,{deliveryDate:saved.date,deliveryTime:saved.time},now), /available delivery date/);
  assert.deepEqual(operationalWarnings({...store,delivery},saved,now,{changedDate:false}), []);
  assert.equal(operationalWarnings(store,{...saved,method:'pickup',time:'17:31'},now,{changedDate:false}).length,1);
});

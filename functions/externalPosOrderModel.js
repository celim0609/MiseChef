import { HttpsError } from 'firebase-functions/v2/https';
import { deliveryTripIdentity, mergeDeliveryTripTime, DELIVERY_TRIP_VERSION } from './deliveryTripIdentity.js';
import { productAllowsFulfilmentDate } from './storeProductAvailability.js';
import { buildOrderItems, getValidPickupDates, getPickupTimeSlots } from './storePaymentsCore.js';
import { buildOrderFulfilments } from './storeOrderFulfilments.js';
import { isFullWeekSelection, isWeeklyMealPlan, getWeeklyDates, validCalendarDate } from './storeWeeklyMealPlan.js';
import { mergeMealOptionSnapshots, resolveSelectionMealOptions } from './healthyLunchOptions.js';

// Prices and daily meal snapshots always come from the Store catalog, not POS inputs.
export function buildExternalOrderItems(input, checkout, now = new Date(), { owner = false, historicalWeekly = false } = {}) {
  if (owner) checkout = { ...checkout, products: checkout.products.map(p => ({ ...p, healthyLunchBlockedDates: [] })) };
  const method = input.fulfilmentMethod || 'pickup';
  if (input.selections?.some(selection => !Number.isInteger(selection.quantity) || selection.quantity < 1 || selection.quantity > (owner ? 10000 : 20))) throw new HttpsError('failed-precondition', 'Choose a valid quantity.');
  if (owner) {
    const selectedIds = new Set(input.selections.flatMap(selection => [selection.productId, ...(selection.selectedSetItems || []).map(item => item.productId)].filter(Boolean)));
    if (checkout.products.some(product => selectedIds.has(product.id) && (product.storeId !== checkout.store.id || product.workspaceId !== checkout.store.workspaceId))) throw new HttpsError('failed-precondition', 'A selected product belongs to another Store.');
    if (checkout.products.some(product => selectedIds.has(product.id) && (!String(product.name || '').trim() || !Number.isFinite(product.price) || product.price < 0 || Math.round(product.price * 100) / 100 !== product.price))) throw new HttpsError('failed-precondition', 'This product configuration is invalid.');
  }
  if (!['pickup', 'delivery'].includes(method)) throw new HttpsError('failed-precondition', 'Choose Delivery or Pickup.');
  const address = typeof input.deliveryAddress === 'string' ? input.deliveryAddress.trim() : '';
  if (method === 'delivery' && (!address || address.length > 1000)) throw new HttpsError('failed-precondition', 'Enter a delivery address (up to 1000 characters).');
  const exactTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const schedules = input.lineSchedules;
  if (schedules !== undefined && (!Array.isArray(schedules) || schedules.length !== input.selections.length || schedules.some(line=>!line || typeof line.date!=='string' || typeof line.time!=='string'))) throw new HttpsError('failed-precondition', 'Schedule every cart line.');
  const items = [], days = new Map();
  const immediateDate = new Date(now.getTime() + 28800000).toISOString().slice(0,10);
  const immediateTime = new Date(now.getTime() + 28800000).toISOString().slice(11,16);
  let scheduled = Boolean(input.fulfilmentMethod);
  for (const [index, selection] of input.selections.entries()) {
    const product = checkout.products.find(product => product.id === selection.productId);
    const weekly = isFullWeekSelection(selection, checkout.products);
    const line = schedules?.[index];
    // A meal's selected day always wins over the order-level default.
    if (!historicalWeekly && selection.healthyLunchDate && line?.date && selection.healthyLunchDate !== line.date) throw new HttpsError('failed-precondition', 'Keep the selected weekly meal fulfilment date.');
    const menuDate = selection.healthyLunchDate;
    const date = historicalWeekly
      ? line?.date || input.fulfilmentDate || menuDate
      : menuDate || line?.date || input.fulfilmentDate;
    if (historicalWeekly && !validCalendarDate(date)) throw new HttpsError('failed-precondition', 'Choose a valid historical fulfilment date.');
    const time = line?.time || input.fulfilmentTime;
    if (method === 'delivery' && (!date || !time)) throw new HttpsError('failed-precondition', 'Choose a delivery date and exact time.');
    if (time && !exactTime(time)) throw new HttpsError('failed-precondition', 'Choose a valid exact fulfilment time.');
    if (isWeeklyMealPlan(product) && !date) throw new HttpsError('failed-precondition', 'Choose a fulfilment date for this weekly menu.');
    if ((date && !time) || (!date && time)) throw new HttpsError('failed-precondition', 'Choose both a fulfilment date and time.');
    if (!date) {
      const selectedProducts = selection.setId ? (selection.selectedSetItems || []).map(choice=>checkout.products.find(product=>product.id===choice.productId)) : [product];
      if (!owner && selectedProducts.some(product=>product && !productAllowsFulfilmentDate(product,immediateDate))) throw new HttpsError('failed-precondition', 'Choose a fulfilment date matching the selected dish’s Available day.');
    }
    let daily;
    if (date) {
      scheduled = true;
      const dates = weekly ? getWeeklyDates(date) : [menuDate || date];
      if (!dates.length) throw new HttpsError('failed-precondition', 'Weekly plans must start on Monday.');
      // Reuse catalog/day validation without requiring online delivery quotes or slots.
      daily = buildOrderFulfilments({ store: method === 'delivery' ? {...checkout.store,pickupLocations:[{id:'external',name:'',address:''}]} : checkout.store, products: checkout.products,
        draft: { selections: [selection], fulfilmentMethod:'pickup', pickupLocationId: method === 'delivery' ? 'external' : input.pickupLocationId || checkout.store.pickupLocations?.[0]?.id,
          fulfilments: dates.map(date => ({date,time,itemIndexes:[0]})) },
        getDates:getValidPickupDates, getTimes: input.fulfilmentMethod ? () => [time] : getPickupTimeSlots, now, owner });
    }
    const [item] = buildOrderItems([selection], checkout.products, checkout.optionGroups, checkout.sets, menuDate || date, { owner, storeId: checkout.store.id, workspaceId: checkout.store.workspaceId });
    if (!Number.isSafeInteger(Math.round(item.lineTotal * 100)) || item.lineTotal < 0) throw new HttpsError('failed-precondition', 'Order amount is unsafe.');
    if (daily?.weeklyPlanSnapshot) item.weeklyPlanSnapshot = mergeMealOptionSnapshots(daily.weeklyPlanSnapshot, resolveSelectionMealOptions(selection, checkout.products, date));
    items.push(item);
    const entries = daily?.fulfilments || [{date:immediateDate,time:immediateTime,method:'pickup',pickupLocationId:checkout.store.pickupLocations?.[0]?.id || '',pickupLocationName:checkout.store.pickupLocations?.[0]?.name || '',pickupLocationAddress:checkout.store.pickupLocations?.[0]?.address || '',allocations:[{itemIndex:0,quantity:selection.quantity}]}];
    for (const scheduledEntry of entries) {
      const original = historicalWeekly ? { ...scheduledEntry, date } : scheduledEntry;
      const dayAddress = input.deliveryDestinations?.[original.date]?.formattedAddress || address;
      const entry = method === 'delivery' ? {...original, method, pickupLocationId:'', pickupLocationName:'', pickupLocationAddress:'', destination:{...(input.deliveryDestinations?.[original.date] || input.destination),formattedAddress:dayAddress}, ...(line?.deliverySession ? {deliverySession:line.deliverySession} : {})} : original;
      const tripId = method === 'delivery' ? deliveryTripIdentity(entry) : undefined;
      const key = tripId || `${entry.date.replaceAll('-','')}_${entry.time.replace(':','')}`;
      const day = days.get(key) || {...entry,id:`external_${key}`, ...(tripId ? {tripId,tripIdentityVersion:DELIVERY_TRIP_VERSION} : {}),allocations:[]};
      if (tripId) mergeDeliveryTripTime(day, entry.time, entry.deliverySession);
      day.allocations.push(...entry.allocations.map(allocation => ({...allocation,itemIndex:index,...(tripId ? {requestedTime:entry.time} : {})})));
      days.set(key,day);
    }
  }
  const fulfilments = [...days.values()].sort((a,b)=>`${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  return { items,
    ...(input.fulfilmentMethod ? {fulfilmentMethod:method, pickupDate:fulfilments[0].date, pickupTime:fulfilments[0].time,
      ...(method === 'delivery' ? {delivery:{arrangedExternally:true,fulfilmentMethod:'delivery',fulfilmentMode:'preorder',schedule:{date:fulfilments[0].date,time:fulfilments[0].time},recipient:{address}}} : {})} : {}), ...(scheduled ? {fulfilments,fulfilmentOperations:{},fulfilmentCompletion:{}} : {}) };
}

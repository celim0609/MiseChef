import { HttpsError } from 'firebase-functions/v2/https';
import {deliveryTripIdentity, DELIVERY_TRIP_VERSION} from './deliveryTripIdentity.js';
import { isDeliveryTimeWithinHours } from './deliveryTimePolicy.js';
import { publicMealOptionSnapshot } from './healthyLunchOptions.js';
import { productAllowsFulfilmentDate } from './storeProductAvailability.js';
import { isWeeklyMealPlan, WEEKLY_DAYS, getWeeklyDates, weeklyCartError, validateWeeklyMealPlan, resolveWeeklyMeals, isDatedWeekOpen, isHealthyLunchWeekBlocked, hasDatedMenu, fullWeekDateStore, fullWeekServiceDatesAvailable, validateHealthyLunchDay, isFullWeekSelection, resolvePlanMeal, hasEmbeddedMenu, weeklyMealSnapshot } from './storeWeeklyMealPlan.js';

// A schedule is server-canonical: exactly one fulfilment per calendar day.
// Quantities and financial lines are never duplicated into another order.
export const canonicalSchedule = draft => {
  if (draft.fulfilments === undefined) return null;
  if (!Array.isArray(draft.fulfilments) || !draft.fulfilments.length || draft.fulfilments.length > 50) throw new HttpsError('failed-precondition', 'Choose a valid fulfilment schedule.');
  const dates = new Set();
  return draft.fulfilments.map(entry => {
    if (!entry || typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)
      || !Number.isFinite(Date.parse(`${entry.date}T00:00:00Z`))
      || new Date(`${entry.date}T00:00:00Z`).toISOString().slice(0, 10) !== entry.date
      || typeof entry.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time)
      || dates.has(entry.date) || !Array.isArray(entry.itemIndexes) || !entry.itemIndexes.length
      || entry.itemIndexes.some(index => !Number.isInteger(index) || index < 0)) throw new HttpsError('failed-precondition', 'Choose one valid date/time per fulfilment day.');
    dates.add(entry.date);
    return { ...(entry.destination ? { destination: entry.destination } : {}), date: entry.date, time: entry.time, itemIndexes: [...entry.itemIndexes].sort((a, b) => a - b) };
  }).sort((a, b) => a.date.localeCompare(b.date));
};

export const buildOrderFulfilments = ({ store, draft, products, groupOrder, getDates, getTimes, now = new Date(), owner = false }) => {
  const schedule = canonicalSchedule(draft);
  if (!schedule) return null;
  if (groupOrder || draft.groupShareCode) throw new HttpsError('failed-precondition', 'Group Orders use their existing single-date schedule.');
  const selections = draft.selections || [];
  const error = weeklyCartError(selections, products);
  if (error) throw new HttpsError('failed-precondition', error);
  const plan = products.find(product => product.id === selections[0]?.productId);
  const weekly = isFullWeekSelection(selections[0], products);
  const selectedMeals = weekly ? resolveWeeklyMeals(plan, schedule[0].date) : null;
  if (weekly) {
    if (!selectedMeals || (!owner && hasDatedMenu(plan) && (!isDatedWeekOpen(store, schedule[0].date, now) || isHealthyLunchWeekBlocked(plan, schedule[0].date)))) throw new HttpsError('failed-precondition', 'This 5-Day Plan is closed or unavailable.');
    const invalid = validateWeeklyMealPlan(plan, products, store.workspaceId || store.id, schedule[0].date);
    if (invalid) throw new HttpsError('failed-precondition', invalid);
    const dates = getWeeklyDates(schedule[0].date);
    if (schedule.length !== 5 || schedule.some((entry, index) => entry.date !== dates[index]
      || entry.itemIndexes.length !== 1 || entry.itemIndexes[0] !== 0)) throw new HttpsError('failed-precondition', 'Weekly Meal Plans require all five days starting Monday.');
  }
  const delivery = draft.fulfilmentMethod === 'delivery';
  if (!delivery && weekly && schedule.some(entry => entry.time !== schedule[0].time)) throw new HttpsError('failed-precondition', `Choose one ${delivery ? 'delivery' : 'pickup'} time for the whole weekly plan.`);
  if (!delivery && draft.deliverySnapshot) throw new HttpsError('failed-precondition', 'Pickup fulfilments cannot include a delivery snapshot.');
  if (delivery && draft.fulfilmentMode === 'instant') throw new HttpsError('failed-precondition', 'Multiple fulfilments require pre-order delivery.');
  const preOrder = store.delivery?.fulfilment?.preOrder;
  const dateStore = delivery ? { ...store, orderDays: preOrder?.orderDays ?? store.orderDays,
    earliestPickupDays: preOrder?.earliestDays ?? store.earliestPickupDays,
    maximumAdvanceDays: preOrder?.maximumAdvanceDays ?? store.maximumAdvanceDays,
    unavailableDates: preOrder?.unavailableDates ?? store.unavailableDates } : store;
  const effectiveDateStore = weekly ? fullWeekDateStore(dateStore, plan) : dateStore;
  const dates = getDates(effectiveDateStore, now);
  const datedFullWeekAvailable = weekly && hasDatedMenu(plan) && fullWeekServiceDatesAvailable(effectiveDateStore, schedule[0].date, getDates, now);
  const location = store.pickupLocations?.find(location => location.id === draft.pickupLocationId);
  if (!delivery && !location) throw new HttpsError('failed-precondition', 'Choose a valid pickup location.');
  const seen = new Set();
  const fulfilments = schedule.map((entry, dayIndex) => {
    if (!owner && (weekly && hasDatedMenu(plan) ? !datedFullWeekAvailable : !dates.includes(entry.date))) throw new HttpsError('failed-precondition', 'Choose an available fulfilment date.');
    if (!owner && delivery) {
      const hours = preOrder?.deliveryHours || { from: '00:00', to: '23:59' };
      if (preOrder?.enabled === false || !isDeliveryTimeWithinHours(entry.time, hours)
        || entry.date <= new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(now)) throw new HttpsError('failed-precondition', 'Order delivery at least one day ahead. Choose a future delivery time within Store hours.');
    } else if (!owner && !getTimes(store, entry.date, now).includes(entry.time)) throw new HttpsError('failed-precondition', 'Choose an available pickup time for every day.');
    const allocations = entry.itemIndexes.map(itemIndex => {
      const selection = selections[itemIndex];
      if (!selection || (!weekly && seen.has(itemIndex))) throw new HttpsError('failed-precondition', 'Each cart line must belong to exactly one fulfilment.');
      seen.add(itemIndex);
      const dayMeal = validateHealthyLunchDay(selection, products, entry.date, store.workspaceId || store.id);
      const product = weekly ? resolvePlanMeal(plan, products, schedule[0].date, WEEKLY_DAYS[dayIndex]) : dayMeal || products.find(product => product.id === selection.productId);
      if (selection.setId) {
        if (!owner && (selection.selectedSetItems || []).some(item => !productAllowsFulfilmentDate(products.find(product => product.id === item.productId) || {}, entry.date))) throw new HttpsError('failed-precondition', 'A Set meal does not match its Available day.');
      } else if (!product || (!owner && !weekly && !productAllowsFulfilmentDate(product, entry.date))) throw new HttpsError('failed-precondition', 'A meal does not match its Available day.');
      if (!Number.isInteger(selection.quantity) || selection.quantity < 1 || selection.quantity > (owner ? 10000 : 20)) throw new HttpsError('failed-precondition', 'Choose a valid quantity.');
      return { itemIndex, quantity: selection.quantity, ...(weekly ? { componentDay: WEEKLY_DAYS[dayIndex] } : {}) };
    });
    return { ...(delivery && (entry.destination || draft.destination) ? {tripId:deliveryTripIdentity({date:entry.date,destination:entry.destination || draft.destination}),tripIdentityVersion:DELIVERY_TRIP_VERSION} : {}), ...(delivery && entry.destination ? { destination: entry.destination } : {}), id: `day_${entry.date.replaceAll('-', '')}`, method: delivery ? 'delivery' : 'pickup', date: entry.date, time: entry.time,
      pickupLocationId: delivery ? '' : location.id, pickupLocationName: delivery ? (store.delivery?.pickup?.name || '') : location.name,
      pickupLocationAddress: delivery ? (store.delivery?.pickup?.address || '') : (location.address || ''), allocations };
  });
  if (seen.size !== selections.length) throw new HttpsError('failed-precondition', 'Schedule every cart line exactly once.');
  const meals = weekly ? WEEKLY_DAYS.map(day => {
    const meal = resolvePlanMeal(plan, products, schedule[0].date, day);
    return weeklyMealSnapshot(meal, day, hasEmbeddedMenu(plan));
  }) : null;
  return { fulfilments, ...(meals ? { weeklyPlanSnapshot: { meals, ...(hasDatedMenu(plan) ? { startMonday: schedule[0].date } : {}) } } : {}) };
};

// Safe customer projection: no product IDs, operator IDs, provider costs or tokens.
export const publicOrderFulfilments = order => Array.isArray(order.fulfilments) ? order.fulfilments.map(entry => ({
  id: entry.id, method: entry.method, date: entry.date, time: entry.time,
  pickupLocationName: entry.pickupLocationName,
  completed: Boolean(order.fulfilmentCompletion?.[entry.id]),
  meals: entry.allocations.map(allocation => {
    const item = order.items?.[allocation.itemIndex];
    const meal = allocation.componentDay ? item?.weeklyPlanSnapshot?.meals?.find(meal => meal.day === allocation.componentDay) : item;
    return { ...publicMealOptionSnapshot(allocation.componentDay ? meal : item?.healthyLunchSnapshot), productName: meal?.productName || '', quantity: allocation.quantity, ...(meal?.photoUrl ? { photoUrl: meal.photoUrl } : {}), ...(meal?.calories !== undefined ? { calories: meal.calories } : {}), ...(meal?.description !== undefined ? { description: meal.description } : {}) };
  })
})) : undefined;

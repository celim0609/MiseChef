import { promotionCodeError } from './promotionCodePricing.js';
import { pricePromotionCodeForCallable as pricePromotionCode } from './storePromotionCodes.js';
import { normalizeDeliveryPhone } from './storeFulfilmentCanonical.js';
import { resolveSelectionMealOptions, mealOptionSurcharge, mergeMealOptionSnapshots, publicMealOptionSnapshot } from './healthyLunchOptions.js';
import { calculateDeliveryDayPricing, fixedDeliveryBuffer } from './storeDeliveryPricing.js';
import { buildOrderFulfilments, publicOrderFulfilments } from './storeOrderFulfilments.js';
import { weeklyPricing, buildWeeklyOrderDetails, isWeeklyMealPlan, publicWeeklyFulfilments, validateHealthyLunchDay, hasEmbeddedMenu } from './storeWeeklyMealPlan.js';
import { cartAllowsFulfilmentDate, currentFulfilmentDate } from './storeProductAvailability.js';
import { randomBytes } from 'node:crypto';
import { calculatePromotionPricing } from './storePromotionPricing.js';

export const PAYMENT_STATUS = Object.freeze({
  pending: 'pending',
  processing: 'processing',
  paid: 'paid',
  pendingVerification: 'pending_verification',
  failed: 'failed',
  cancelled: 'cancelled',
  rejected: 'rejected'
});
export const PAYMENT_REFUND_STATUS = Object.freeze({
  none: 'none',
  pending: 'pending',
  partial: 'partial',
  refunded: 'refunded',
  failed: 'failed'
});

const REGIONS = Object.freeze({
  MY: { currency: 'MYR', timeZone: 'Asia/Kuala_Lumpur' },
  SG: { currency: 'SGD', timeZone: 'Asia/Singapore' }
});
const ORDER_DAY_BY_INDEX = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];
const ORDER_NUMBER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MALAYSIA_TIME_ZONE = 'Asia/Kuala_Lumpur';
const ORDER_NUMBER_ATTEMPTS = 32;

export const readString = value => typeof value === 'string' ? value.trim() : '';

export const STORE_PAYMENT_METHODS = Object.freeze({
  cash_on_pickup: { name: 'Cash on Pickup', provider: 'manual', mode: 'manual', receiptAllowed: false },
  touch_n_go_qr: { name: 'Touch ’n Go eWallet', provider: 'manual', mode: 'manual', receiptAllowed: true },
  duitnow_qr: { name: 'DuitNow QR', provider: 'manual', mode: 'manual', receiptAllowed: true },
  bank_transfer: { name: 'Bank Transfer', provider: 'manual', mode: 'manual', receiptAllowed: true },
  stripe: { name: 'Stripe', provider: 'stripe', mode: 'single_merchant', receiptAllowed: false },
  curlec: { name: 'Curlec', provider: 'curlec', mode: 'standard_checkout', receiptAllowed: false }
});

export const getEnabledStorePaymentMethod = (store, methodId) => {
  const id = readString(methodId) || 'stripe';
  const definition = STORE_PAYMENT_METHODS[id];
  if (!definition) throw new Error('Choose a valid payment method.');
  if (id === 'cash_on_pickup') {
    throw new Error('Cash on Pickup is temporarily unavailable.');
  }
  if (id === 'touch_n_go_qr' && readString(store.country) !== 'MY') {
    throw new Error('Touch ’n Go eWallet is available only for Malaysia Stores.');
  }
  const rawMethods = Array.isArray(store.paymentMethods) ? store.paymentMethods : [];
  const configured = rawMethods.find(method => readString(method?.id) === id);
  // Legacy Stores keep their existing Stripe default. New gateway methods are
  // opt-in and must be explicitly enabled by the Store owner.
  const enabled = configured ? configured.enabled === true : id === 'stripe';
  if (!enabled) throw new Error('This payment method is no longer available.');
  const qrCodeUrl = readString(configured?.qrCodeUrl);
  const instructions = readString(configured?.instructions);
  if (['touch_n_go_qr', 'duitnow_qr'].includes(id) && !qrCodeUrl) {
    throw new Error('This QR payment method is not configured correctly.');
  }
  if (id === 'bank_transfer' && !instructions) {
    throw new Error('Bank Transfer is not configured correctly.');
  }
  return { id, ...definition, qrCodeUrl, instructions };
};

const readNumber = value => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const roundMoney = value => Math.round((value + Number.EPSILON) * 100) / 100;

const toRegionDateCursor = (date, timeZone) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date).map(part => [part.type, part.value])
  );
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), 12));
};

const toDateKey = date => {
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
};

const addDays = (date, days) => {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};

const readTime = (value, fallback) => /^([01]\d|2[0-3]):[0-5]\d$/.test(readString(value)) ? readString(value) : fallback;
const timeMinutes = value => {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
};
const regionalClock = (date, timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.hour}:${parts.minute}`;
};

export const getPickupTimeSlots = (store, pickupDate, currentDate = new Date()) => {
  const region = REGIONS[readString(store.country)] || REGIONS.MY;
  const hours = store.pickupOperatingHours || {};
  const start = timeMinutes(readTime(hours.start, '09:00'));
  const end = timeMinutes(readTime(hours.end, '21:00'));
  if (start > end) return [];
  const today = toDateKey(toRegionDateCursor(currentDate, region.timeZone));
  const currentMinutes = timeMinutes(regionalClock(currentDate, region.timeZone));
  const slots = [];
  for (let value = start; value <= end; value += 30) {
    if (pickupDate !== today || value > currentMinutes) {
      slots.push(`${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`);
    }
  }
  return slots;
};

export const getMalaysiaBusinessDateKey = (date = new Date()) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: MALAYSIA_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date).map(part => [part.type, part.value])
  );
  return `${parts.year}${parts.month}${parts.day}`;
};

export const createOrderNumber = (date = new Date(), random = randomBytes(4)) => {
  const businessDate = getMalaysiaBusinessDateKey(date);
  const datePart = businessDate.slice(4);
  const randomPart = Array.from(random)
    .slice(0, 4)
    .map(byte => ORDER_NUMBER_ALPHABET[byte % ORDER_NUMBER_ALPHABET.length])
    .join('');
  return `MC-${datePart}-${randomPart}`;
};

export const getPickupCodeFromOrderNumber = orderNumber => {
  const match = /^MC-\d{4}-([A-HJ-NP-Z2-9]{4})$/.exec(readString(orderNumber));
  return match?.[1] || '';
};

export const createAvailableOrderReference = async ({
  date = new Date(),
  randomBytesFactory = () => randomBytes(4),
  exists,
  maxAttempts = ORDER_NUMBER_ATTEMPTS
}) => {
  if (typeof exists !== 'function') throw new Error('Order reference availability check is required.');
  const businessDateKey = getMalaysiaBusinessDateKey(date);
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const orderNumber = createOrderNumber(date, randomBytesFactory());
    const pickupCode = getPickupCodeFromOrderNumber(orderNumber);
    if (!await exists({ orderNumber, pickupCode, businessDateKey })) {
      return {
        orderNumber,
        pickupCode,
        businessDateKey
      };
    }
  }
  throw new Error('A customer order reference could not be allocated. Please try again.');
};

export const isAfterOrderCutoff = (store, currentDate = new Date()) => {
  const cutoff = Object.prototype.hasOwnProperty.call(store, 'orderCutoffTime') ? store.orderCutoffTime : store.pickupOrderCutoffTime;
  if (typeof cutoff !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoff)) return false;
  const region = REGIONS[readString(store.country)] || REGIONS.MY;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: region.timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(currentDate).map(part => [part.type, part.value]));
  const seconds = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second) + currentDate.getUTCMilliseconds() / 1000;
  return seconds > timeMinutes(cutoff) * 60;
};

export const getValidPickupDates = (store, currentDate = new Date()) => {
  const region = REGIONS[readString(store.country)] || REGIONS.MY;
  const today = toRegionDateCursor(currentDate, region.timeZone);
  const enabledDays = new Set(Array.isArray(store.orderDays) ? store.orderDays : ORDER_DAY_BY_INDEX);
  const blockedDates = new Set(Array.isArray(store.unavailableDates) ? store.unavailableDates : []);
  const afterCutoff = isAfterOrderCutoff(store, currentDate);
  const earliest = (store.earliestPickupDays === 1 ? 1 : 0) + (afterCutoff ? 1 : 0);
  const maximum = [7, 14, 30].includes(store.maximumAdvanceDays) ? store.maximumAdvanceDays : 14;
  const dates = [];

  for (let offset = earliest; offset <= maximum; offset += 1) {
    const candidate = addDays(today, offset);
    const dateKey = toDateKey(candidate);
    if (enabledDays.has(ORDER_DAY_BY_INDEX[candidate.getUTCDay()]) && !blockedDates.has(dateKey)) {
      dates.push(dateKey);
    }
  }
  return dates;
};

const validateDraft = (store, draft, currentDate, isLegacyGroupOrder = false, validatedSchedule = false, groupMeal = false) => {
  const isDelivery = readString(draft.fulfilmentMethod) === 'delivery';
  if (isDelivery && draft.fulfilmentMode === 'instant' && isAfterOrderCutoff(store, currentDate)) throw new Error('Orders placed after the cut-off require a future delivery date.');
  if (!groupMeal && !isDelivery && store.pickupEnabled !== true) throw new Error('Pickup ordering is not available.');
  if (!readString(draft.customerName)) throw new Error('Name is required.');
  if (readString(draft.customerName).length > 120) throw new Error('Name must be 120 characters or fewer.');
  const phone = readString(draft.phone);
  if (phone.replace(/\D/g, '').length < 6 || phone.length > 40) throw new Error('Enter a valid phone number.');
  const customerEmail = readString(draft.customerEmail).toLowerCase();
  if (customerEmail && (customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail))) {
    throw new Error('Enter a valid email address.');
  }
  if (!groupMeal && !isDelivery && !validatedSchedule && !getValidPickupDates(store, currentDate).includes(readString(draft.pickupDate))) {
    throw new Error('Choose an available pickup date.');
  }
  if (!groupMeal && !isDelivery && !validatedSchedule && !isLegacyGroupOrder && !getPickupTimeSlots(store, readString(draft.pickupDate), currentDate).includes(readString(draft.pickupTime))) {
    throw new Error('Choose a valid pickup time.');
  }
  if (!isDelivery && isLegacyGroupOrder && (!Array.isArray(store.pickupSessions) || !store.pickupSessions.includes(readString(draft.pickupSession)))) {
    throw new Error('Choose a valid pickup session.');
  }
  if (!groupMeal && !isDelivery && (!Array.isArray(store.pickupLocations)
    || !store.pickupLocations.some(location => readString(location.id) === readString(draft.pickupLocationId)))) {
    throw new Error('Choose a valid pickup location.');
  }
  if (isDelivery && !draft.deliverySnapshot) throw new Error('Refresh your delivery quote before checkout.');
  if (readString(draft.notes).length > 500) throw new Error('Notes must be 500 characters or fewer.');
  if (!Array.isArray(draft.selections) || draft.selections.length === 0) throw new Error('Your cart is empty.');
  if (draft.selections.length > 50) throw new Error('Your cart contains too many items.');
  if (draft.selections.some(selection => (
    !Number.isInteger(selection?.quantity) || selection.quantity < 1 || selection.quantity > 20
  ))) {
    throw new Error('Each product quantity must be between 1 and 20.');
  }
};

const buildSetOrderItem = (selection, sets, products, owner = false) => {
  const set = sets.find(candidate => candidate.id === readString(selection.setId) && candidate.available === true);
  if (!set) throw new Error('A set in your cart is no longer available.');
  const groups = Array.isArray(set.groups) ? [...set.groups].sort((a, b) => readNumber(a.sortOrder) - readNumber(b.sortOrder)) : [];
  const choices = Array.isArray(selection.selectedSetItems) ? selection.selectedSetItems : [];
  const selectedGroups = [];
  for (const group of groups) {
    const groupId = readString(group.id);
    const groupName = readString(group.name) || 'Selection';
    const selectionCount = Number.isInteger(group.selectionCount) && group.selectionCount > 0 ? group.selectionCount : 1;
    const required = typeof group.required === 'boolean' ? group.required : true;
    const groupChoices = choices.filter(choice => readString(choice.groupId) === groupId);
    if ((required && groupChoices.length !== selectionCount) || (!required && groupChoices.length > selectionCount)) {
      throw new Error(required
        ? `Choose ${selectionCount} ${groupName} option${selectionCount === 1 ? '' : 's'} for ${readString(set.name) || 'this set'}.`
        : `Choose up to ${selectionCount} ${groupName} option${selectionCount === 1 ? '' : 's'} for ${readString(set.name) || 'this set'}.`);
    }
    if (new Set(groupChoices.map(choice => readString(choice.productId))).size !== groupChoices.length) {
      throw new Error(`Choose each ${groupName} product only once.`);
    }
    const options = Array.isArray(group.options) ? group.options : [];
    for (const choice of groupChoices) {
      const productId = readString(choice.productId);
      const option = options.find(candidate => readString(candidate.productId) === productId);
      const product = products.find(candidate => candidate.id === productId && (owner || candidate.available === true));
      if (isWeeklyMealPlan(product)) throw new Error('Weekly Meal Plans cannot be included in Sets.');
      if (!option || !product) throw new Error(`Choose an available ${groupName} option for ${readString(set.name) || 'this set'}.`);
      selectedGroups.push({
        groupId,
        groupName,
        productId: product.id,
        productName: readString(product.name),
        standalonePrice: roundMoney(Math.max(0, readNumber(product.price))),
        ...(Number.isFinite(product.estimatedCost) && product.estimatedCost >= 0
          ? { estimatedCost: roundMoney(product.estimatedCost) }
          : {}),
        priceAdjustment: roundMoney(Math.max(0, readNumber(option.priceAdjustment)))
      });
    }
  }
  if (choices.some(choice => !groups.some(group => readString(group.id) === readString(choice.groupId)))) {
    throw new Error(`A selection for ${readString(set.name) || 'this set'} is no longer available.`);
  }
  const basePrice = roundMoney(Math.max(0, readNumber(set.price)));
  const upgradeTotal = roundMoney(selectedGroups.reduce((sum, item) => sum + item.priceAdjustment, 0));
  const unitPrice = roundMoney(basePrice + upgradeTotal);
  const regularValue = roundMoney(selectedGroups.reduce((sum, item) => sum + item.standalonePrice, 0));
  return {
    itemType: 'set',
    productId: set.id,
    productName: readString(set.name),
    photoUrl: readString(set.photoUrl),
    quantity: selection.quantity,
    basePrice,
    unitPrice,
    lineTotal: roundMoney(unitPrice * selection.quantity),
    selectedOptions: [],
    setSnapshot: {
      setId: set.id,
      setName: readString(set.name),
      category: readString(set.category),
      baseSetPrice: basePrice,
      regularValue,
      customerSaving: roundMoney(Math.max(0, regularValue - unitPrice)),
      selectedGroups
    }
  };
};

export const buildOrderItems = (selections, products, optionGroups, sets = [], serviceMonday, { owner = false, storeId, workspaceId } = {}) => selections.map(selection => {
  if (readString(selection.setId)) {
    if (selection.selectedMealOptions?.length) throw new Error('Sets cannot contain meal options.');
    return buildSetOrderItem(selection, sets, products, owner);
  }
  const mealOptionDays = resolveSelectionMealOptions(selection, products, serviceMonday);
  const surchargeMinor = mealOptionSurcharge(mealOptionDays);
  let product = products.find(candidate => (
    candidate.id === readString(selection.productId) && (owner || candidate.available === true) && (!owner || !storeId || (candidate.storeId === storeId && candidate.workspaceId === workspaceId))
  ));
  if (!product) throw new Error('A product in your cart is no longer available.');
  if (hasEmbeddedMenu(product) && selection.healthyLunchDate !== undefined) {
    product = validateHealthyLunchDay(selection, products, selection.healthyLunchDate, product.storeId);
    if (!product) throw new Error('Choose a valid Healthy Lunch meal.');
  }

  const productGroupIds = Array.isArray(product.optionGroupIds) ? product.optionGroupIds : [];
  const choices = Array.isArray(selection.selectedOptions) ? selection.selectedOptions : [];
  const selectedOptions = productGroupIds.flatMap(groupId => {
    const group = optionGroups.find(candidate => candidate.id === groupId);
    if (!group) throw new Error(`Options for ${readString(product.name) || 'this product'} are no longer available.`);
    const groupChoices = choices.filter(choice => readString(choice.groupId) === groupId);
    if (group.available === false) {
      if (groupChoices.length > 0) {
        throw new Error(`${readString(group.name) || 'This option group'} is no longer available.`);
      }
      return [];
    }
    const selectionType = group.selectionType === 'multiple' ? 'multiple' : 'single';
    const required = typeof group.required === 'boolean' ? group.required : true;
    const configuredMinimum = Number.isInteger(group.minimumSelections)
      ? group.minimumSelections
      : required ? 1 : 0;
    const minimumSelections = required ? Math.max(1, configuredMinimum) : 0;
    const configuredMaximum = Number.isInteger(group.maximumSelections)
      ? group.maximumSelections
      : Math.max(1, Array.isArray(group.options) ? group.options.length : 1);
    const maximumSelections = selectionType === 'single' ? 1 : configuredMaximum;
    const quantities = groupChoices.map(choice => Number.isInteger(choice.quantity) ? choice.quantity : 1);
    if (quantities.some(quantity => quantity < 1)) {
      throw new Error(`Choose a valid quantity for each ${readString(group.name) || 'option'} option.`);
    }
    const totalQuantity = quantities.reduce((sum, quantity) => sum + quantity, 0);
    if (totalQuantity < minimumSelections) {
      throw new Error(`Choose at least ${minimumSelections} ${readString(group.name) || 'option'} option${minimumSelections === 1 ? '' : 's'} for ${readString(product.name) || 'this product'}.`);
    }
    if (totalQuantity > maximumSelections) {
      throw new Error(`Choose no more than ${maximumSelections} ${readString(group.name) || 'option'} option${maximumSelections === 1 ? '' : 's'} for ${readString(product.name) || 'this product'}.`);
    }
    return groupChoices.map(choice => {
      const option = (Array.isArray(group.options) ? group.options : [])
        .find(candidate => candidate.id === readString(choice.optionId));
      if (!option || option.available === false) {
        throw new Error(`Choose an available ${readString(group.name) || 'product'} option.`);
      }
      return {
        groupId: group.id,
        groupName: readString(group.name),
        optionId: option.id,
        optionName: readString(option.name),
        priceAdjustment: readNumber(option.priceAdjustment),
        ...(Number.isInteger(choice.quantity) && choice.quantity > 1 ? { quantity: choice.quantity } : {})
      };
    });
  });

  if (choices.some(choice => !productGroupIds.includes(readString(choice.groupId)))) {
    throw new Error(`An option for ${readString(product.name) || 'this product'} is no longer available.`);
  }

  const weeklyPriceSnapshot = isWeeklyMealPlan(product) && !selection.healthyLunchDate ? weeklyPricing(product, products, serviceMonday) : null;
  const basePrice = weeklyPriceSnapshot?.finalWeeklyPrice ?? roundMoney(Math.max(0, readNumber(product.price)));
  const legacyUnitPrice = roundMoney(Math.max(
    0,
    basePrice + selectedOptions.reduce((sum, option) => sum + option.priceAdjustment * (option.quantity || 1), 0)
  ));
  const unitMinor = Math.round(legacyUnitPrice * 100) + surchargeMinor;
  const unitPrice = mealOptionDays.length ? unitMinor / 100 : legacyUnitPrice;
  if (mealOptionDays.length && !Number.isSafeInteger(unitMinor * selection.quantity)) throw new Error('Invalid meal total.');
  return {
    itemType: 'product',
    ...(weeklyPriceSnapshot ? { weeklyPriceSnapshot } : {}),
    ...(selection.healthyLunchPlanId ? { healthyLunchSnapshot: { planId: selection.healthyLunchPlanId, date: selection.healthyLunchDate, ...mealOptionDays[0] } } : {}),
    productId: product.id,
    productName: readString(product.name),
    photoUrl: readString(product.photoUrl),
    ...(selection.healthyLunchPlanId && hasEmbeddedMenu(products.find(plan => plan.id === selection.healthyLunchPlanId)) ? { ...(product.calories !== undefined ? { calories: product.calories } : {}), ...(product.description !== undefined ? { description: product.description } : {}) } : {}),
    quantity: selection.quantity,
    basePrice,
    unitPrice,
    lineTotal: mealOptionDays.length ? unitMinor * selection.quantity / 100 : roundMoney(unitPrice * selection.quantity),
    selectedOptions,
    // Transient pricing input; removed before persisting the purchased order.
    ...(mealOptionDays.some(day => day.selectedMealOptions?.length) && !selection.healthyLunchDate ? { mealOptionDays } : {})
  };
});

export const buildPendingOrder = ({
  id,
  orderNumber,
  pickupCode = getPickupCodeFromOrderNumber(orderNumber),
  store,
  products,
  optionGroups,
  sets = [],
  promotions = [],
  paymentProvider,
  paymentProviderMode,
  paymentMethod,
  groupOrder = null,
  groupMeal,
  customerUid = '',
  promotionCodeConfig = null,
  draft,
  now = new Date()
}) => {
  const scheduled = buildOrderFulfilments({ store, draft, products, groupOrder, getDates: getValidPickupDates, getTimes: getPickupTimeSlots, now });
  if (scheduled) draft = { ...draft, pickupDate: scheduled.fulfilments[0].date, pickupTime: scheduled.fulfilments[0].time };
  validateDraft(store, draft, now, Boolean(groupOrder), Boolean(scheduled), Boolean(groupMeal));
  if (draft.deliverySnapshot) {
    const phoneE164 = normalizeDeliveryPhone(draft.phone, store.country);
    if (!phoneE164) throw new Error('Delivery requires a valid recipient phone with country code.');
    draft = { ...draft, deliverySnapshot: { ...draft.deliverySnapshot, recipient: { ...draft.deliverySnapshot.recipient, phoneE164 } } };
  }
  if (draft.selections?.some(selection => selection.healthyLunchPlanId) && (groupOrder || draft.groupShareCode || draft.fulfilmentMode === 'instant')) throw new Error('Healthy Lunch dates require scheduled ordering.');
  if (!scheduled) for (const selection of draft.selections || []) validateHealthyLunchDay(selection, products, draft.fulfilmentMethod === 'delivery' ? (draft.deliveryDate || draft.deliverySnapshot?.schedule?.date) : draft.pickupDate, store.workspaceId || store.id);
  const region = REGIONS[readString(store.country)];
  if (!region || readString(store.currency) !== region.currency) {
    throw new Error('This Store currency is not supported.');
  }
  if (!readString(paymentProvider) || !readString(paymentProviderMode)) {
    throw new Error('This Store payment provider is not configured.');
  }
  const resolvedPaymentMethod = paymentMethod || {
    id: 'stripe',
    name: 'Secure online payment'
  };
  const weekly = scheduled || groupMeal ? null : buildWeeklyOrderDetails({ store, draft, products, groupOrder, now, getDates: getValidPickupDates, getTimes: getPickupTimeSlots });
  const items = buildOrderItems(draft.selections, products, optionGroups, sets, scheduled?.fulfilments[0]?.date || draft.pickupDate);
  if (weekly || scheduled?.weeklyPlanSnapshot) items[0].weeklyPlanSnapshot = mergeMealOptionSnapshots(weekly?.weeklyPlanSnapshot || scheduled.weeklyPlanSnapshot, resolveSelectionMealOptions(draft.selections[0], products, scheduled?.fulfilments[0]?.date || draft.pickupDate));
  const fulfilmentDate = draft.deliverySnapshot
    ? (draft.deliverySnapshot?.fulfilmentMode === 'instant'
      ? currentFulfilmentDate(region.timeZone, now)
      : readString(draft.deliverySnapshot?.schedule?.date))
    : readString(draft.pickupDate);
  if (!scheduled && (!cartAllowsFulfilmentDate(draft.selections, products, fulfilmentDate)
    || (draft.deliverySnapshot?.schedule && !cartAllowsFulfilmentDate(draft.selections, products, readString(draft.deliverySnapshot.schedule.date))))) {
    throw new Error('Choose a fulfilment date matching the Available day of every meal in your cart.');
  }
  const pickupLocation = store.pickupLocations.find(
    location => readString(location.id) === readString(draft.pickupLocationId)
  );
  // Group Orders and Sets are deliberately outside Promotion V1.  Pricing is
  // recomputed exclusively from current server catalogue data.
  if (draft.promotionCode && !promotionCodeConfig) promotionCodeError('This code must be validated by the server.');
  const automaticPricing = calculatePromotionPricing({ items, promotions, now, excluded: Boolean(groupOrder) });
  const promotionPricing = draft.promotionCode ? pricePromotionCode({items, pricing:automaticPricing, config:promotionCodeConfig, memberUid:customerUid, now, currency:region.currency, groupOrder:Boolean(groupOrder),products,sets,fulfilments:scheduled?.fulfilments}) : automaticPricing;
  const { merchandiseSubtotal, discountTotal, discountedMerchandiseTotal, promotionSnapshot } = promotionPricing;
  const providerDeliveryFee = draft.deliverySnapshot ? roundMoney(Math.max(0, readNumber(draft.deliverySnapshot.quote?.fee))) : 0;
  const subsidy = store.delivery?.subsidy || {};
  const subsidyApplied = Boolean(draft.deliverySnapshot && !(scheduled && scheduled.fulfilments.length > 1) && subsidy.enabled === true && discountedMerchandiseTotal >= Math.max(0, readNumber(subsidy.minimumMerchandiseSpend)));
  const deliveryFeeCap = roundMoney(Math.max(0, readNumber(subsidy.maximumCustomerDeliveryCharge)));
  const fulfilmentCount = scheduled?.fulfilments.length || 1;
  let firstDayFee = draft.deliverySnapshot ? (scheduled && fulfilmentCount > 1 ? providerDeliveryFee : (subsidyApplied ? roundMoney(Math.min(providerDeliveryFee, deliveryFeeCap)) : providerDeliveryFee)) : 0;
  let deliveryFee = scheduled ? roundMoney(firstDayFee * fulfilmentCount) : draft.deliverySnapshot ? (subsidyApplied ? roundMoney(Math.min(providerDeliveryFee, deliveryFeeCap)) : providerDeliveryFee) : 0;
  const dayPricing = draft.deliverySnapshot && (store.delivery?.freeDelivery?.enabled === true || draft.deliverySnapshot.dayQuotes?.length || fixedDeliveryBuffer(store.delivery, draft.deliverySnapshot.quote?.serviceType))
    ? calculateDeliveryDayPricing({ dayQuotes: draft.deliverySnapshot.dayQuotes, config: store.delivery, providerFee: providerDeliveryFee, serviceType: draft.deliverySnapshot.quote?.serviceType, items, fulfilments: scheduled?.fulfilments, pickup: draft.deliverySnapshot.pickup, destination: draft.deliverySnapshot.recipient, promotionPricing, date: fulfilmentDate }) : null;
  if (dayPricing) { deliveryFee = dayPricing.customerDeliveryFee; firstDayFee = dayPricing.days[0].customerDeliveryFee; }
  const storeAbsorbedDeliveryFee = roundMoney(Math.max((dayPricing ? dayPricing.days.reduce((sum, day) => sum + day.providerDeliveryFee, 0) : providerDeliveryFee) - deliveryFee, 0));
  const total = roundMoney(discountedMerchandiseTotal + deliveryFee);
  items.forEach(item => { delete item.mealOptionDays; });
  const amountMinor = Math.round(total * 100);
  if (amountMinor < 1) throw new Error('Order total must be greater than zero.');
  const createdAt = now.toISOString();

  return {
    id,
    orderNumber,
    pickupCode: readString(pickupCode),
    storeId: readString(store.id) || readString(store.workspaceId),
    workspaceId: readString(store.workspaceId) || readString(store.id),
    orderSource: 'online',
    ...(groupMeal ? { groupDelivery: groupMeal } : {}),
    ...(readString(customerUid) ? { customerUid: readString(customerUid) } : {}),
    ...(groupOrder ? {
      groupOrder: {
        id: readString(groupOrder.id),
        shareCode: readString(groupOrder.shareCode),
        name: readString(groupOrder.name),
        hostId: readString(groupOrder.hostId),
        hostName: readString(groupOrder.hostName),
        rewardPercent: readNumber(groupOrder.rewardPercent)
      }
    } : {}),
    storeName: readString(store.name),
    currency: region.currency,
    paymentMethodId: readString(resolvedPaymentMethod.id),
    paymentMethodName: readString(resolvedPaymentMethod.name) || 'Secure online payment',
    customerName: readString(draft.customerName),
    phone: readString(draft.phone),
    fulfilmentMethod: draft.deliverySnapshot || groupMeal ? 'delivery' : 'pickup',
    ...(readString(draft.customerEmail) ? { customerEmail: readString(draft.customerEmail).toLowerCase() } : {}),
    pickupDate: readString(draft.pickupDate),
    pickupTime: readString(draft.pickupTime),
    pickupSession: readString(draft.pickupSession),
    pickupLocationId: readString(pickupLocation?.id),
    pickupLocationName: readString(pickupLocation?.name),
    pickupLocationAddress: readString(pickupLocation?.address),
    pickupLocationNotes: readString(pickupLocation?.notes),
    notes: readString(draft.notes),
    items,
    ...(scheduled ? { fulfilments: scheduled.fulfilments, fulfilmentCompletion: {}, fulfilmentOperations: {}, ...(draft.deliverySnapshot ? { deliveryPricingSnapshot: { firstQuote: draft.deliverySnapshot.quote, fulfilmentCount, firstDayFee, finalDeliveryTotal: deliveryFee, ...(dayPricing ? { days: dayPricing.days, distanceKm: dayPricing.distanceKm } : {}) } } : {}) } : {}),
    ...(weekly ? { weeklyFulfilments: weekly.weeklyFulfilments, weeklyCompletion: weekly.weeklyCompletion } : {}),
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    totals: { merchandiseSubtotal, discountTotal, discountedMerchandiseTotal, deliveryFee, grandTotal: total, currency: region.currency },
    ...(promotionSnapshot.appliedPromotions.length ? { promotionSnapshot } : {}),
    ...(promotionPricing.promotionCodeSnapshot ? { promotionCodeSnapshot: promotionPricing.promotionCodeSnapshot } : {}),
    ...(draft.deliverySnapshot ? { delivery: { ...draft.deliverySnapshot, pricing: { providerDeliveryFee, customerDeliveryFee: deliveryFee, storeAbsorbedDeliveryFee, subsidyEnabled: subsidy.enabled === true, subsidyApplied, ...(dayPricing ? { freeDeliveryEnabled: store.delivery?.freeDelivery?.enabled === true, days: dayPricing.days, distanceKm: dayPricing.distanceKm } : {}), minimumMerchandiseSpend: roundMoney(Math.max(0, readNumber(subsidy.minimumMerchandiseSpend))), deliveryFeeCap, currency: region.currency } } } : {}),
    total,
    status: 'Awaiting Payment',
    fulfilmentStatus: 'New',
    fulfilmentUpdatedAt: null,
    fulfilmentUpdatedBy: '',
    payment: {
      provider: readString(paymentProvider),
      providerMode: readString(paymentProviderMode),
      status: PAYMENT_STATUS.pending,
      amountMinor,
      currency: region.currency,
      providerPaymentId: '',
      providerTransactionId: '',
      providerPaymentMethod: '',
      failureCode: '',
      refundStatus: PAYMENT_REFUND_STATUS.none,
      refundedAmountMinor: 0,
      refundFailureCode: '',
      receiptPath: '',
      receiptFileName: '',
      receiptUploadedAt: null,
      reviewedAt: null,
      reviewedBy: '',
      createdAt,
      updatedAt: createdAt
    },
    createdAt,
    updatedAt: createdAt
  };
};

export const toPublicGroupOrderContext = order => {
  const id = readString(order?.groupOrder?.id);
  if (!id) return {};
  return {
    groupOrder: {
      id,
      name: readString(order.groupOrder?.name),
      hostName: readString(order.groupOrder?.hostName),
      pickupDate: readString(order.pickupDate),
      pickupSession: readString(order.pickupSession),
      pickupLocationName: readString(order.pickupLocationName)
    }
  };
};

// This is deliberately a projection of the already-persisted order snapshot.
// It is used only by the intermediate customer payment screen; it never
// recalculates prices or exposes internal product, set, or option identifiers.
export const toPublicPaymentOrderSummary = order => {
  const totals = order?.totals;
  const fulfilmentMethod = readString(order?.fulfilmentMethod);
  const requiredTotals = ['merchandiseSubtotal', 'discountTotal', 'discountedMerchandiseTotal', 'deliveryFee', 'grandTotal'];
  if (!['pickup', 'delivery'].includes(fulfilmentMethod)
    || !Array.isArray(order?.items) || order.items.length === 0
    || !requiredTotals.every(key => Number.isFinite(totals?.[key]) && totals[key] >= 0)
    || !readString(totals?.currency)) return null;
  const items = order.items.map(item => {
    const quantity = Number(item?.quantity);
    const lineTotal = Number(item?.lineTotal);
    if (!readString(item?.productName) || !Number.isInteger(quantity) || quantity < 1 || !Number.isFinite(lineTotal) || lineTotal < 0) return null;
    const selectedOptions = Array.isArray(item.selectedOptions) ? item.selectedOptions.flatMap(option => (
      readString(option?.groupName) && readString(option?.optionName) && Number.isFinite(option?.priceAdjustment)
        ? [{ groupName: readString(option.groupName), optionName: readString(option.optionName), priceAdjustment: option.priceAdjustment, ...(Number.isInteger(option.quantity) && option.quantity > 1 ? { quantity: option.quantity } : {}) }]
        : []
    )) : [];
    const selectedGroups = Array.isArray(item?.setSnapshot?.selectedGroups) ? item.setSnapshot.selectedGroups.flatMap(selection => (
      readString(selection?.groupName) && readString(selection?.productName) && Number.isFinite(selection?.priceAdjustment)
        ? [{ groupName: readString(selection.groupName), productName: readString(selection.productName), priceAdjustment: selection.priceAdjustment }]
        : []
    )) : [];
    return {
      productName: readString(item.productName), quantity, lineTotal, selectedOptions,
      ...(item.weeklyPriceSnapshot ? { weeklyPriceSnapshot: structuredClone(item.weeklyPriceSnapshot) } : {}),
      ...publicMealOptionSnapshot(item.healthyLunchSnapshot),
      ...(readString(item?.setSnapshot?.setName) && selectedGroups.length
        ? { setSnapshot: { setName: readString(item.setSnapshot.setName), selectedGroups } }
        : {})
    };
  });
  if (items.some(item => item === null)) return null;
  return {
    ...(order.fulfilments ? { fulfilments: publicOrderFulfilments(order) } : {}),
    fulfilmentMethod,
    ...(order.groupDelivery ? { groupMeal: true } : {}),
    ...(fulfilmentMethod === 'pickup' ? {
      pickupDetails: {
        locationName: readString(order.pickupLocationName),
        date: readString(order.pickupDate),
        time: readString(order.pickupTime)
      }
    } : {}),
    items,
    ...(order.promotionCodeSnapshot ? { promotionCodeSnapshot: structuredClone(order.promotionCodeSnapshot) } : {}),
    totals: {
      merchandiseSubtotal: totals.merchandiseSubtotal,
      discountTotal: totals.discountTotal,
      discountedMerchandiseTotal: totals.discountedMerchandiseTotal,
      deliveryFee: totals.deliveryFee,
      grandTotal: totals.grandTotal,
      currency: readString(totals.currency)
    }
  };
};

export const toPublicOrderResult = order => ({
  ...(order.payment?.curlecEnvironment === 'test' ? { testPayment: true } : {}),
  ...(order.promotionCodeSnapshot ? { promotionCodeSnapshot: structuredClone(order.promotionCodeSnapshot) } : {}),
  ...(order.fulfilments ? { fulfilments: publicOrderFulfilments(order) } : {}),
  ...(order.weeklyFulfilments ? { weeklyFulfilments: publicWeeklyFulfilments(order) } : {}),
  orderNumber: readString(order.orderNumber),
  pickupCode: readString(order.pickupCode),
  storeName: readString(order.storeName),
  currency: readString(order.currency),
  paymentMethodName: readString(order.paymentMethodName) || 'Secure online payment',
  pickupDate: readString(order.pickupDate),
  pickupTime: readString(order.pickupTime),
  pickupSession: readString(order.pickupSession),
  pickupLocationName: readString(order.pickupLocationName),
  total: readNumber(order.total),
  status: readString(order.status),
  paymentStatus: readString(order.payment?.status),
  ...toPublicGroupOrderContext(order)
});

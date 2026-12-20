import {productionTripPricingWritesEnabled} from './posTripPricingRelease.js';
import {resolveTripCharges,assertAcceptedTripPricing,tripChargeBinding,isolatedTripChargeDevelopment} from './posTripCharges.js';
import { normalizePromotionCode } from './promotionCodePricing.js';
import { pricePromotionCodeForCallable as pricePromotionCode } from './storePromotionCodes.js';
import {readCheckoutCode,writeCodeReservation,prepareCodeTransition,assertPromotionCodeExpected} from './storePromotionCodes.js';
import { normalizeManualOrderSource, manualOrderPricingKey } from './manualPosDraft.js';
import { deliveryTripIdentity, mergeDeliveryTripTime, DELIVERY_TRIP_VERSION } from './deliveryTripIdentity.js';
import { calculatePosPricing, assertPosPricingExpected } from './storePromotionPricing.js';
import { isDeliveryTimeWithinHours } from './deliveryTimePolicy.js';
import { posStoreDate, posStoreTime, resolvePosWeeklyDay, resolvePosAddOrderMeal } from './posWeeklyDay.js';
import { HttpsError } from "firebase-functions/v2/https";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import {
  buildOrderItems,
  createAvailableOrderReference,
  readString,
  getValidPickupDates,
  getPickupTimeSlots,
} from "./storePaymentsCore.js";
import { loadStoreCheckoutData } from "./storePayments.js";
import { resolvePosDeliveryCharge } from './posDeliveryQuotes.js';
import { assertOperator } from "./externalPosOrders.js";
import { productAllowsFulfilmentDate } from "./storeProductAvailability.js";
import {
  validCalendarDate,
  isFullWeekSelection,
  getWeeklyDates,
  WEEKLY_DAYS,
  resolvePlanMeal,
  weeklyMealSnapshot,
  hasEmbeddedMenu,
  validateWeeklyMealPlan,
  validateHealthyLunchDay,
  hasDatedMenu,
  isDatedWeekOpen,
  isHealthyLunchWeekBlocked,
} from "./storeWeeklyMealPlan.js";
import {
  mergeMealOptionSnapshots,
  resolveSelectionMealOptions,
} from "./healthyLunchOptions.js";
const fail = (message) => {
  throw new HttpsError("failed-precondition", message);
};
const text = (value, max, required = false) => {
  const result = readString(value);
  if ((required && !result) || result.length > max)
    fail("Enter valid customer and item details.");
  return result;
};
const money = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const malaysiaDate = (now = new Date()) =>
  new Date(now.getTime() + 28800000).toISOString().slice(0, 10);
export function buildManualOrder(input, checkout, now = new Date(), { owner = false } = {}) {
  input = { ...input, source: normalizeManualOrderSource(input.source) };
  if (owner) checkout = { ...checkout, products: checkout.products.map(p => ({ ...p, available: true, healthyLunchBlockedDates: [] })) };
  if (!["whatsapp", "phone", "walk_in", "other"].includes(input.source) && !((input.weeklyDayPos === true || input.posAddOrder === true) && input.source === "shopeefood"))
    fail("Choose a manual order source.");
  if (
    !Array.isArray(input.lines) ||
    !input.lines.length ||
    input.lines.length > 50
  )
    fail("Choose 1–50 items.");
  const weeklyDayPos = input.weeklyDayPos === true;
  const posAddOrder = input.posAddOrder === true;
  if (posAddOrder && !owner) throw new HttpsError('permission-denied', 'Only Owner or Manager can save an Add Order pending payment.');
  if (weeklyDayPos && !owner) throw new HttpsError('permission-denied', 'Only Owner or Manager can create a Weekly POS day order.');
  const today = weeklyDayPos || posAddOrder ? posStoreDate(checkout.store, now) : '';
  if (weeklyDayPos && !input.lines.some(line => line.selection?.healthyLunchDate)) fail('Choose a configured Weekly Menu meal.');
  const items = [];
  const days = new Map();
  const privateItems = [];
  const add = (line, date, allocation) => {
    if (!validCalendarDate(date)) fail("Choose a valid fulfilment date.");
    if (!owner && date <= malaysiaDate(now))
      fail("Preorders require at least one Malaysia calendar day in advance.");
    if (
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(line.time) ||
      !["pickup", "delivery"].includes(line.method)
    )
      fail("Choose a valid fulfilment time and method.");
    // Only authenticated Owner/Manager authority may bypass Store delivery hours.
    const deliveryHours = checkout.store.delivery?.fulfilment?.preOrder?.deliveryHours;
    if (!owner && line.method === 'delivery' && line.deliveryArrangement === 'store' && deliveryHours
      && !isDeliveryTimeWithinHours(line.time, deliveryHours)) fail('Choose a time within Delivery Hours, or ask an Owner/Manager to record the special arrangement.');
    // Building items never calls a provider. Store delivery fees are resolved at save.
    if (
      !owner && line.method === "pickup" &&
      !getPickupTimeSlots(checkout.store, date, now).includes(line.time)
    )
      fail("Choose an available pickup time.");
    if (!owner && !getValidPickupDates(checkout.store, now).includes(date))
      fail("Choose an available Store date.");
    const arrangement = line.method === "delivery" && line.deliveryArrangement === "store" ? "store" : "customer";
    const destination = { ...line.destination, formattedAddress: text(typeof line.deliveryAddress === 'string' ? line.deliveryAddress : line.destination?.formattedAddress, 500) };
    const tripId = line.method === 'delivery' ? deliveryTripIdentity({date, destination, deliverySession:line.deliverySession}) : undefined;
    const key = tripId ? `${tripId}_${arrangement}` : `${date}_${line.time.replace(":", "")}_${line.method}`;
    const entry = days.get(key) || {
      id: `manual_${key}`,
      ...(tripId ? {tripId, tripIdentityVersion:DELIVERY_TRIP_VERSION, destination, ...(line.deliverySession ? {deliverySession:line.deliverySession} : {})} : {}),
      date,
      time: line.time,
      method: line.method,
      deliveryArrangement: arrangement,
      pickupLocationId:
        line.method === "pickup"
          ? checkout.store.pickupLocations?.[0]?.id || ""
          : "",
      pickupLocationName:
        line.method === "delivery"
          ? (arrangement === "store" ? "Store delivery" : "Customer-arranged delivery")
          : checkout.store.pickupLocations?.[0]?.name || "",
      pickupLocationAddress:
        line.method === "pickup"
          ? checkout.store.pickupLocations?.[0]?.address || ""
          : "",
      notes: destination.formattedAddress,
      allocations: [],
    };
    if (!tripId && entry.notes !== destination.formattedAddress)
      fail("Use one delivery address per schedule.");
    if (line.method === "delivery" && !entry.notes)
      fail("Enter the delivery address.");
    if (tripId) mergeDeliveryTripTime(entry, line.time, line.deliverySession, line.timeOverride === true);
    entry.allocations.push({...allocation, ...(tripId ? {requestedTime:line.time} : {})});
    days.set(key, entry);
  };
  for (const draftLine of input.lines) {
    const daySelection = (weeklyDayPos || posAddOrder) && Boolean(draftLine.selection?.healthyLunchDate);
    const immediatePickup = (weeklyDayPos || posAddOrder) && !daySelection && draftLine.method === 'pickup' && !draftLine.date && !draftLine.time
      && !isFullWeekSelection(draftLine.selection, checkout.products);
    const line = immediatePickup ? { ...draftLine, date: today, time: posStoreTime(checkout.store, now) } : draftLine;
    if (
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > (owner ? 10000 : 20)
    )
      fail(owner ? "Quantity must be 1–10,000." : "Quantity must be 1–20.");
    if ((weeklyDayPos || posAddOrder) && !validCalendarDate(line.date)) fail('Choose a valid fulfilment date.');
    if (daySelection) {
      const selection = line.selection;
      const plan = checkout.products.find(product => product.id === selection?.healthyLunchPlanId);
      if (line.custom || !plan || plan.id !== selection.productId || plan.productType !== 'weekly_meal_plan'
        || plan.storeId !== checkout.store.id || plan.workspaceId !== checkout.store.workspaceId) fail('Choose a configured Weekly Menu meal.');
      const { error } = posAddOrder
        ? resolvePosAddOrderMeal(plan, checkout.products, selection.healthyLunchDate, line.date, today)
        : resolvePosWeeklyDay(plan, checkout.products, selection.healthyLunchDate, today);
      if (error) fail(error);
    }
    const index = items.length;
    let item;
    if (line.custom) {
      const name = text(line.custom.name, 120, true);
      const price = line.custom.unitPrice;
      if (
        typeof price !== "number" ||
        !Number.isFinite(price) ||
        price < 0 ||
        price > 100000 ||
        money(price) !== price
      )
        fail("Enter a valid custom unit price with at most two decimals.");
      item = {
        itemType: "custom",
        productId: "",
        productName: name,
        photoUrl: "",
        quantity: line.quantity,
        basePrice: price,
        unitPrice: price,
        lineTotal: money(price * line.quantity),
        selectedOptions: [],
      };
      if (line.custom.savePrivate === true)
        privateItems.push({
          name,
          unitPrice: price,
          notes: text(line.notes, 500),
        });
    } else {
      const selection = { ...line.selection, quantity: line.quantity };
      if (owner) {
        const selectedIds = [selection.productId, ...(selection.selectedSetItems || []).map(item => item.productId)].filter(Boolean);
        for (const id of selectedIds) {
          const product = checkout.products.find(candidate => candidate.id === id);
          if (product && (product.storeId !== checkout.store.id || product.workspaceId !== checkout.store.workspaceId || !readString(product.name) || !Number.isFinite(product.price) || product.price < 0 || money(product.price) !== product.price))
            fail("This product configuration is invalid for this Store.");
        }
      }
      const menuDate = daySelection ? selection.healthyLunchDate : line.date;
      // Prices and item snapshots come exclusively from the current server catalog.
      validateHealthyLunchDay(
        selection,
        checkout.products,
        menuDate,
        checkout.store.workspaceId || checkout.store.id,
      );
      [item] = buildOrderItems(
        [selection],
        checkout.products,
        checkout.optionGroups,
        checkout.sets,
        menuDate,
        { owner, storeId: checkout.store.id, workspaceId: checkout.store.workspaceId },
      );
      if (isFullWeekSelection(selection, checkout.products)) {
        const plan = checkout.products.find(
          (p) => p.id === selection.productId,
        );
        if (
          !owner && hasDatedMenu(plan) &&
          (!isDatedWeekOpen(checkout.store, line.date, now) ||
            isHealthyLunchWeekBlocked(plan, line.date))
        )
          fail("This weekly plan is closed or unavailable.");
        const invalid = validateWeeklyMealPlan(
          plan,
          checkout.products,
          checkout.store.workspaceId || checkout.store.id,
          line.date,
        );
        if (invalid) fail(invalid);
        if (getWeeklyDates(line.date).length !== 5)
          fail("Weekly plans must start on a valid Monday.");
        const meals = WEEKLY_DAYS.map((day) =>
          weeklyMealSnapshot(
            resolvePlanMeal(plan, checkout.products, line.date, day),
            day,
            hasEmbeddedMenu(plan),
          ),
        );
        item.weeklyPlanSnapshot = mergeMealOptionSnapshots(
          { meals, startMonday: line.date },
          resolveSelectionMealOptions(selection, checkout.products, line.date),
        );
        getWeeklyDates(line.date).forEach((date, i) =>
          add(line, date, {
            itemIndex: index,
            quantity: line.quantity,
            componentDay: WEEKLY_DAYS[i],
          }),
        );
      } else {
        const productIds = item.setSnapshot
          ? item.setSnapshot.selectedGroups.map((g) => g.productId)
          : [item.productId];
        if (
          !owner && !selection.healthyLunchDate &&
          productIds.some(
            (id) =>
              !productAllowsFulfilmentDate(
                checkout.products.find((p) => p.id === id) || {},
                line.date,
              ),
          )
        )
          fail("This item is unavailable on that day.");
        add(line, line.date, { itemIndex: index, quantity: line.quantity });
      }
    }
    if (line.custom)
      add(line, line.date, { itemIndex: index, quantity: line.quantity });
    item.notes = text(line.notes, 500);
    items.push(item);
  }
  const total = money(items.reduce((n, item) => n + item.lineTotal, 0));
  if (!Number.isSafeInteger(Math.round(total * 100)) || total <= 0 || total > 1000000)
    fail("Enter a valid positive order total.");
  return {
    items,
    fulfilments: [...days.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
    ),
    total,
    customerName: text(input.customerName, 120, true),
    phone: text(input.phone, 40),
    notes: text(input.notes, 500),
    privateItems,
  };
}

// Normalize from line schedules; callers cannot label customer-arranged delivery as chargeable.
export function manualDeliveryInput(input, products = []) {
  if (!Array.isArray(input?.lines) || !input.lines.length || input.lines.length > 50) fail('Choose 1–50 items.');
  const destinations = {};
  let storeDelivery = false;
  for (const line of input.lines || []) {
    if (line.method !== 'delivery' || line.deliveryArrangement !== 'store') continue;
    storeDelivery = true;
    const weekly = products.find(product => product.id === line.selection?.productId)?.productType === 'weekly_meal_plan' && !line.selection?.healthyLunchDate;
    const dates = weekly ? getWeeklyDates(line.date) : [line.date];
    for (const date of dates) {
      const destination = { ...line.destination, formattedAddress: text(typeof line.deliveryAddress === 'string' ? line.deliveryAddress : line.destination?.formattedAddress, 500) };
      const tripId = deliveryTripIdentity({date, destination, deliverySession:line.deliverySession});
      if (destinations[tripId]?.placeId && destination.placeId && destinations[tripId].placeId !== destination.placeId) fail('Review delivery locations for this trip and choose one common saved location.');
      destinations[tripId] = destination;
    }
  }
  return { ...input, fulfilmentMethod: storeDelivery ? 'delivery' : 'pickup', deliveryDestinations: destinations };
}

export async function saveManualPosOrder({
  db,
  uid,
  input,
  now = new Date(),
  loadCheckout = loadStoreCheckoutData,
  isolatedTripCharges = isolatedTripChargeDevelopment(db),
}) {
  if (!uid)
    throw new HttpsError(
      "unauthenticated",
      "Sign in to create a manual order.",
    );
  if (input?.tripCharges !== undefined && !((isolatedTripCharges && process.env.FIRESTORE_EMULATOR_HOST && String(db.projectId || '').startsWith('demo-')) || productionTripPricingWritesEnabled(db,input)))
    fail('Trip pricing persistence is restricted to the approved Production Store or isolated synthetic development.');
  input = { ...input, source: normalizeManualOrderSource(input?.source) };
  const checkoutStore = await loadCheckout(db, input?.slug);
  const workspaceId = readString(checkoutStore.store.workspaceId);
  const storeId = readString(checkoutStore.store.id) || workspaceId;
  if (input.workspaceId !== workspaceId || input.storeId !== storeId)
    throw new HttpsError("permission-denied", "Store ownership mismatch.");
  const posFullAccess = await assertOperator({ db, uid, workspaceId, posFullAccess: true });
  const checkout = posFullAccess ? await loadCheckout(db, input?.slug, { includeUnavailable: true }) : checkoutStore;
  if (readString(checkout.store.workspaceId) !== workspaceId || (readString(checkout.store.id) || workspaceId) !== storeId)
    throw new HttpsError("permission-denied", "Store ownership mismatch.");
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(input.requestId || ""))
    fail("A stable request ID is required.");
  const posCheckout = posFullAccess ? { ...checkout, products: checkout.products.map(product => ({ ...product, available: true })) } : checkout;
  const referenceId = createHash("sha256")
    .update(`${workspaceId}:${uid}:${input.requestId}`)
    .digest("hex");
  const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const requestRef = db.collection("storeManualOrderRequests").doc(referenceId);
  const externalOrderNumber = input.weeklyDayPos === true || input.posAddOrder === true ? text(input.externalOrderNumber, 120) : '';
  const externalRef = externalOrderNumber ? db.collection('storeExternalOrderReferences').doc(
    createHash('sha256').update(`${storeId}:${input.source}:${externalOrderNumber}`).digest('hex')
  ) : null;
  const orderRef = input.orderId
    ? db.collection("storeOrders").doc(text(input.orderId, 150, true))
    : db.collection("storeOrders").doc();
  const save = () => db.runTransaction(async (tx) => {
    const transactionPosFullAccess = await assertOperator({ db, uid, workspaceId, posFullAccess: true, transaction: tx });
    if (posFullAccess && !transactionPosFullAccess)
      throw new HttpsError("permission-denied", "POS ordering access changed. Reload and try again.");
    const request = await tx.get(requestRef);
    if (request.exists) {
      if (request.data().fingerprint && request.data().fingerprint !== fingerprint) fail("This request already saved different order details. Review the saved order before retrying.");
      return { orderId: request.data().orderId, duplicate: true };
    }
    let externalReferenceExists = false;
    if (externalRef) {
      const external = await tx.get(externalRef);
      externalReferenceExists = external.exists;
      if (external.exists && external.data().orderId !== input.orderId)
        fail('An order with this external reference already exists. Check View Orders.');
    }
    const existing = input.orderId ? await tx.get(orderRef) : null;
    const previous = existing?.data();
    if (
      input.orderId &&
      (!previous ||
        previous.deletedAt ||
        previous.workspaceId !== workspaceId ||
        previous.storeId !== storeId ||
        !previous.manualOrder ||
        previous.payment.status !== "pending" ||
        previous.fulfilmentStatus !== "New")
    )
      fail("Only pending manual orders can be edited.");
    if (previous?.manualOrder?.posAddOrder && input.posAddOrder !== true) fail('Reload this Add Order draft before editing.');
    if (previous && Boolean(previous.weeklyDayPos) !== (input.weeklyDayPos === true)) fail('Reload this Weekly POS draft before editing.');
    if (previous?.weeklyPosLink || (previous && previous.payment.provider !== 'manual_pos')) fail('Cancel any payment link before editing this pending order.');
    if (previous?.manualDiscountSnapshot && !transactionPosFullAccess) throw new HttpsError('permission-denied','Only Owner or Manager can edit a discounted order.');
    if (previous && input.expectedRevision !== previous.manualOrder.revision)
      fail("This order changed. Reload before editing.");
    if (previous) assertAcceptedTripPricing(previous);
    // A metadata-only pending edit retains the server's saved cart, price,
    // promotions and delivery snapshot. Quote expiry/catalog drift cannot reprice it.
    if (previous && !input.posDeliveryQuoteId
      && Boolean(previous.manualOrder.posAddOrder) === (input.posAddOrder === true)
      && manualOrderPricingKey(input) === manualOrderPricingKey(previous.manualOrder.draft)) {
      if ((input.posAddOrder || input.weeklyDayPos) && !transactionPosFullAccess)
        throw new HttpsError('permission-denied', 'Only Owner or Manager can edit this POS order.');
      if (!['whatsapp', 'phone', 'walk_in', 'other'].includes(input.source)
        && !((input.posAddOrder || input.weeklyDayPos) && input.source === 'shopeefood')) fail('Choose a manual order source.');
      if (!Number.isFinite(previous.total) || previous.payment.amountMinor !== Math.round(previous.total * 100)) fail('The saved payment total requires review.');
      const customerName = text(input.customerName, 120, true), phone = text(input.phone, 40), notes = text(input.notes, 500);
      const revision = previous.manualOrder.revision + 1;
      tx.update(orderRef, { customerName, phone, notes, externalOrder: { ...previous.externalOrder, source: input.source },
        ...(previous.deliveryPricingSnapshot?.version === 2 ? {deliveryPricingSnapshot:{...previous.deliveryPricingSnapshot,revision}} : {}),
        manualOrder: { ...previous.manualOrder, revision, draft: { ...previous.manualOrder.draft, source: input.source, customerName, phone, notes } },
        updatedAt: now.toISOString() });
      tx.create(requestRef, { orderId: orderRef.id, workspaceId, fingerprint, createdAt: now.toISOString() });
      tx.create(db.collection('storeOrderTimeline').doc(), { orderId: orderRef.id, workspaceId, storeId,
        type: 'fulfilment_status', label: 'Manual order edited before payment', actingUserId: uid, revision,
        previousRevision: previous.manualOrder.revision, previousTotal: previous.total, total: previous.total,
        createdAt: FieldValue.serverTimestamp() });
      return { orderId: orderRef.id, orderNumber: previous.orderNumber, duplicate: false };
    }
    const built = buildManualOrder(input, posCheckout, now, { owner: transactionPosFullAccess });
    if ((input.weeklyDayPos === true || input.posAddOrder === true) && input.expectedSubtotalMinor !== Math.round(built.total * 100))
      fail('Menu pricing changed. Reload the catalog and review the cart.');
    let discountPricing;
    try {
      // Recompute applicable offers and the explicitly authorized manual choice before saving.
      discountPricing = calculatePosPricing({items:built.items,promotions:(checkout.promotions || []).filter(p=>p.storeId===storeId && p.workspaceId===workspaceId),discount:input.manualDiscount,authorized:transactionPosFullAccess,uid,currency:checkout.store.currency || 'MYR',now,excluded:false});
      assertPosPricingExpected(input,discountPricing);
    } catch(error) { fail(error.message); }
    let codeReservation=null;
    if(input.promotionCode){
      if(!transactionPosFullAccess)throw new HttpsError('permission-denied','Only Owner or Manager can apply POS promotion codes.');
      codeReservation=await readCheckoutCode({db,transaction:tx,storeId,code:input.promotionCode,memberUid:'',now,currency:checkout.store.currency,orderId:orderRef.id});
      discountPricing=pricePromotionCode({items:built.items,pricing:discountPricing,config:codeReservation.config,memberUid:'',now,currency:checkout.store.currency,products:checkout.products,sets:checkout.sets,fulfilments:built.fulfilments});
      assertPromotionCodeExpected(input.promotionCodeExpected,discountPricing.promotionCodeSnapshot);
    }
    const deliveryInput = manualDeliveryInput(input, checkout.products);
    let delivery;
    if(input.tripCharges !== undefined){
      if(input.importedDeliveryFees!==undefined && (!Array.isArray(input.importedDeliveryFees)||input.importedDeliveryFees.length>51||input.importedDeliveryFees.length&&input.importedFeesReviewed!==true))fail('Review imported delivery fees before checkout.');
      if(input.deliveryFeeOverride || input.posDeliveryQuoteId)fail('Choose one delivery pricing format.');
      if(previous && previous.deliveryPricingSnapshot?.version!==2)fail('Legacy delivery pricing cannot be silently converted.');
      const verifiedQuotes=new Map();
      for(const charge of input.tripCharges||[]){if(charge.source!=='quoted')continue;
        const resolved=await resolvePosDeliveryCharge({db,transaction:tx,input:{...deliveryInput,posDeliveryQuoteId:charge.quoteSnapshotId},checkout,built,uid,fullAccess:transactionPosFullAccess,now:new Date(Math.max(now.getTime(),Date.now()))});
        const day=resolved.snapshot.days?.find(d=>d.tripId===charge.tripId),canonical=built.fulfilments.find(d=>d.tripId===charge.tripId);
        if(!day||!canonical)fail('Quotation does not cover this delivery trip.');
        verifiedQuotes.set(charge.quoteSnapshotId+':'+charge.tripId,{uid,tripId:charge.tripId,binding:tripChargeBinding(canonical).binding,customerChargeMinor:Math.round(day.customerDeliveryFee*100),expiresAt:resolved.snapshot.expiresAt,providerDeliveryFee:day.providerDeliveryFee,collectedBufferMinor:day.collectedBufferMinor,maximumExtraCostMinor:day.maximumExtraCostMinor,environment:resolved.snapshot.environment,destination:day.destination});
      }
      const snapshot=resolveTripCharges({store:checkout.store,fulfilments:built.fulfilments,charges:input.tripCharges,uid,fullAccess:transactionPosFullAccess,expectedRevision:input.expectedRevision ?? 0,currentRevision:previous?.manualOrder.revision || 0,now,verifiedQuotes});
      snapshot.revision=(previous?.manualOrder.revision || 0)+1;
      delivery={fee:snapshot.totalMinor/100,snapshot};
    }else{
      if(previous?.deliveryPricingSnapshot?.version===2)fail('Retain the saved trip pricing format.');
      delivery=await resolvePosDeliveryCharge({ db, transaction: tx, input: deliveryInput, checkout, built, uid, fullAccess: transactionPosFullAccess, now: new Date(Math.max(now.getTime(), Date.now())) });
    }
    const grandTotal = money(discountPricing.discountedMerchandiseTotal + delivery.fee);
    if (!Number.isSafeInteger(Math.round(grandTotal * 100)) || grandTotal > 1000000) fail('Order amount is unsafe.');
    if(delivery.snapshot?.version===2)built.fulfilments=built.fulfilments.map(day=>{const accepted=delivery.snapshot.days.find(d=>d.tripId===day.tripId);return accepted?.source==='quoted'&&accepted.destination?{...day,destination:{formattedAddress:accepted.destination.address,latitude:accepted.destination.latitude,longitude:accepted.destination.longitude}}:day;});
    if (delivery.snapshot && delivery.snapshot.version !== 2) built.fulfilments = built.fulfilments.map(day => {
      if (day.method !== 'delivery' || day.deliveryArrangement !== 'store') return day;
      const quoted = delivery.snapshot.days?.find(entry => entry.tripId === day.tripId);
      return { ...day, destination: quoted ? { formattedAddress: quoted.destination.address, latitude: quoted.destination.latitude, longitude: quoted.destination.longitude } : { formattedAddress: (day.destination?.formattedAddress || deliveryInput.deliveryDestinations[day.tripId]?.formattedAddress) } };
    });
    const reference =
      previous ||
      (await createAvailableOrderReference({
        date: now,
        exists: async ({ orderNumber, pickupCode, businessDateKey }) => {
          const reserved = await tx.get(
            db
              .collection("stores")
              .doc(storeId)
              .collection("orderNumberReservations")
              .doc(`${businessDateKey}_${pickupCode}`),
          );
          if (reserved.exists) return true;
          const matches = await tx.get(
            db
              .collection("storeOrders")
              .where("storeId", "==", storeId)
              .where("orderNumber", "==", orderNumber)
              .limit(1),
          );
          return !matches.empty;
        },
      }));
    const { privateItems, ...snapshot } = built;
    const at = now.toISOString();
    const currency = checkout.store.currency || "MYR";
    const order = {
      ...snapshot,
      total: grandTotal,
      ...(discountPricing.manualDiscountSnapshot ? {manualDiscountSnapshot:{...discountPricing.manualDiscountSnapshot,finalTotal:grandTotal},} : previous?.manualDiscountSnapshot ? {manualDiscountSnapshot:FieldValue.delete()} : {}),
      promotionSnapshot:discountPricing.promotionSnapshot,
      ...(discountPricing.promotionCodeSnapshot ? {promotionCodeSnapshot:discountPricing.promotionCodeSnapshot} : {}),
      ...(delivery.snapshot ? { deliveryPricingSnapshot: delivery.snapshot } : previous?.deliveryPricingSnapshot ? { deliveryPricingSnapshot: FieldValue.delete() } : {}),
      id: orderRef.id,
      storeId,
      workspaceId,
      storeName: checkout.store.name,
      currency,
      orderNumber: reference.orderNumber,
      pickupCode: reference.pickupCode,
      orderSource: "pos",
      ...(input.weeklyDayPos === true ? { weeklyDayPos: true } : {}),
      externalOrder: { source: input.source, ...(externalOrderNumber ? { externalOrderNumber } : {}) },
      manualOrder: {
        ...(input.posAddOrder === true || previous?.manualOrder?.posAddOrder ? { posAddOrder: true } : {}),
        revision: (previous?.manualOrder.revision || 0) + 1,
        draft: {
          source: input.source,
          ...(input.posAddOrder === true && externalOrderNumber ? { externalOrderNumber } : {}),
          customerName: built.customerName,
          phone: built.phone,
          notes: built.notes,
          lines: input.lines,
          ...(input.tripCharges !== undefined ? {tripCharges:input.tripCharges,...(input.importedDeliveryFees ? {importedDeliveryFees:input.importedDeliveryFees,importedFeesReviewed:input.importedFeesReviewed===true} : {})} : {}),
          ...(input.promotionCode ? {promotionCode:normalizePromotionCode(input.promotionCode)} : {}),
          ...(input.manualDiscount ? {manualDiscount:input.manualDiscount} : {}),
          ...(input.deliveryFeeOverride ? { deliveryFeeOverride: input.deliveryFeeOverride } : {}),
        },
        createdBy: previous?.manualOrder.createdBy || uid,
      },
      fulfilmentMethod: built.fulfilments.every(
        (day) => day.method === "delivery",
      )
        ? "delivery"
        : "pickup",
      ...(input.weeklyDayPos === true ? {
        pickupDate: built.fulfilments[0].date, pickupTime: built.fulfilments[0].time,
        pickupLocationName: built.fulfilments[0].pickupLocationName,
      } : {}),
      fulfilmentStatus: "New",
      fulfilmentCompletion: {},
      fulfilmentOperations: {},
      itemCount: built.items.reduce((n, item) => n + item.quantity, 0),
      totals: {
        merchandiseSubtotal: built.total,
        discountTotal: discountPricing.discountTotal, automaticDiscountTotal:discountPricing.automaticDiscountTotal, manualDiscountTotal:discountPricing.manualDiscountTotal,
        discountedMerchandiseTotal: discountPricing.discountedMerchandiseTotal,
        deliveryFee: delivery.fee,
        grandTotal,
        currency,
      },
      paymentMethodId: "manual_pos",
      paymentMethodName: "Manual payment",
      status: "Pending payment",
      payment: {
        provider: "manual_pos",
        providerMode: "manual",
        status: "pending",
        amountMinor: Math.round(grandTotal * 100),
        currency,
        refundStatus: "none",
        refundedAmountMinor: 0,
        createdAt: previous?.payment.createdAt || at,
        updatedAt: at,
      },
      createdAt: previous?.createdAt || at,
      updatedAt: at,
    };
    if(codeReservation)writeCodeReservation(tx,codeReservation,discountPricing.promotionCodeSnapshot);
    if (previous) tx.update(orderRef, order);
    else {
      tx.create(orderRef, order);
      tx.create(
        db
          .collection("stores")
          .doc(storeId)
          .collection("orderNumberReservations")
          .doc(`${reference.businessDateKey}_${reference.pickupCode}`),
        {
          orderId: orderRef.id,
          orderNumber: reference.orderNumber,
          pickupCode: reference.pickupCode,
          createdAt: FieldValue.serverTimestamp(),
        },
      );
    }
    if (externalRef && !externalReferenceExists) tx.create(externalRef, { orderId: orderRef.id, storeId, workspaceId, source: input.source, externalOrderNumber, createdAt: at });
    tx.create(requestRef, { orderId: orderRef.id, workspaceId, fingerprint, createdAt: at });
    tx.create(db.collection("storeOrderTimeline").doc(), {
      orderId: orderRef.id,
      workspaceId,
      storeId,
      type: "fulfilment_status",
      label: previous
        ? "Manual order edited before payment"
        : "Manual order pending payment",
      actingUserId: uid,
      revision: order.manualOrder.revision,
      ...(discountPricing.manualDiscountSnapshot ? {manualDiscount: {...discountPricing.manualDiscountSnapshot,finalTotal:grandTotal}} : {}),
      ...(previous?.manualDiscountSnapshot ? {previousManualDiscount:previous.manualDiscountSnapshot} : {}),
      total: grandTotal,
      ...(delivery.snapshot ? { deliveryFeeAudit: delivery.snapshot } : {}),
      ...(previous ? { previousRevision: previous.manualOrder.revision, previousTotal: previous.total, previousItems: previous.items, previousFulfilments: previous.fulfilments } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
    privateItems.forEach((item) =>
      tx.set(
        db
          .collection("storePrivatePosItems")
          .doc(
            createHash("sha256")
              .update(`${workspaceId}:${item.name}`)
              .digest("hex"),
          ),
        { ...item, workspaceId, storeId, updatedBy: uid, updatedAt: at },
      ),
    );
    return {
      orderId: orderRef.id,
      orderNumber: reference.orderNumber,
      duplicate: false,
    };
  });

  // A contended Firestore query can close the transaction with code 3.
  // The SDK retries ABORTED and expired transactions, but not this response.
  // Restart the whole transaction so the request ledger and authorization are read again.
  for (let attempt = 1; ; attempt++) {
    try {
      return await save();
    } catch (error) {
      if (
        attempt === 3 ||
        error.code !== 3 ||
        !error.message?.includes("Transaction is invalid or closed.")
      )
        throw error;
    }
  }
}

export async function confirmManualPosPayment({
  db,
  uid,
  input,
  now = new Date(),
}) {
  if (!uid)
    throw new HttpsError("unauthenticated", "Sign in to confirm payment.");
  const ref = db.collection("storeOrders").doc(text(input?.orderId, 150, true));
  const initial = await ref.get();
  if (!initial.exists) throw new HttpsError("not-found", "Order not found.");
  const workspaceId = initial.data().workspaceId;
  await assertOperator({ db, uid, workspaceId, financial: true });
  return db.runTransaction(async (tx) => {
    await assertOperator({ db, uid, workspaceId, financial: true, transaction: tx });
    const snap = await tx.get(ref);
    const order = snap.data();
    if (order?.deletedAt) fail("This order has been deleted.");
    if (
      order.workspaceId !== workspaceId ||
      !order.manualOrder ||
      order.fulfilmentStatus === "Cancelled"
    )
      fail("Choose an active manual preorder.");
    assertAcceptedTripPricing(order);
    if (order.payment.curlecEnvironment === 'test')
      fail('A sandbox order cannot record a manual payment.');
    if (order.payment.status === "paid")
      return { orderId: ref.id, duplicate: true };
    if (
      order.payment.status !== "pending" ||
      ((order.weeklyDayPos || order.manualOrder.posAddOrder) && (order.weeklyPosLink || order.payment.provider !== "manual_pos")) ||
      input.amountMinor !== order.payment.amountMinor ||
      input.expectedRevision !== order.manualOrder.revision ||
      input.received !== true ||
      !["cash", "bank_transfer", "tng", "fpx", "other"].includes(input.method)
    )
      fail("Verify the received payment, exact amount and current revision.");
    if (order.weeklyDayPos || order.manualOrder.posAddOrder) {
      const store = (await tx.get(db.collection('stores').doc(order.storeId))).data();
      if (!store || store.workspaceId !== workspaceId) fail('Store ownership mismatch.');
    }
    const reference = text(input.reference, 120, true);
    const writeCode=await prepareCodeTransition({db,transaction:tx,order:{...order,id:ref.id},nextState:'committed',reason:'pos_manual_payment_received',now,paidAt:now.toISOString()});
    writeCode();
    tx.update(ref, {
      "payment.status": "paid",
      "payment.updatedAt": now.toISOString(),
      "payment.confirmedBy": uid,
      "payment.providerPaymentMethod": input.method,
      "payment.providerTransactionId": reference,
      status: "Confirmed",
      updatedAt: now.toISOString(),
    });
    tx.create(
      db
        .collection("storeOrderTimeline")
        .doc(`${ref.id}_manual_payment_confirmed`),
      {
        orderId: ref.id,
        workspaceId,
        storeId: order.storeId,
        type: "payment_received",
        label: "Manual payment received and confirmed",
        amountMinor: order.payment.amountMinor,
        method: input.method,
        reference,
        actingUserId: uid,
        createdAt: FieldValue.serverTimestamp(),
      },
    );
    return { orderId: ref.id, duplicate: false };
  });
}

export async function previewManualPromotionCode({db,uid,input,now=new Date()}) {
  const draft=input?.order || {};
  const allowed=await assertOperator({db,uid,workspaceId:input?.workspaceId,posFullAccess:true});
  if(!allowed)throw new HttpsError('permission-denied','Only Owner or Manager can apply POS promotion codes.');
  const checkout=await loadStoreCheckoutData(db,draft.slug,{includeUnavailable:true});
  if(checkout.store.workspaceId!==input.workspaceId || (checkout.store.id||checkout.store.workspaceId)!==draft.storeId)throw new HttpsError('permission-denied','Store ownership mismatch.');
  const built=buildManualOrder({...draft,customerName:'Promotion preview'},checkout,now,{owner:true});
  return db.runTransaction(async tx=>{
    const permitted=await assertOperator({db,uid,workspaceId:input.workspaceId,posFullAccess:true,transaction:tx});
    if(!permitted)throw new HttpsError('permission-denied','Store management access changed.');
    const code=await readCheckoutCode({db,transaction:tx,storeId:checkout.store.id,code:input.code,memberUid:'',now,currency:checkout.store.currency});
    if(!code)fail('Enter a promotion code.');
    const pricing=calculatePosPricing({items:built.items,promotions:checkout.promotions||[],discount:draft.manualDiscount,authorized:true,uid,currency:checkout.store.currency,now});
    return {snapshot:pricePromotionCode({items:built.items,pricing,config:code.config,memberUid:'',now,currency:checkout.store.currency,products:checkout.products,sets:checkout.sets,fulfilments:built.fulfilments}).promotionCodeSnapshot};
  });
}

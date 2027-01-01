import {
  ownLunchOrderDetails,
  lunchParticipation,
} from "./lunchGroupCustomerView.js";
import {
  lunchDeadlines,
  fixedFeeMinor,
  defaultLunchEligibility,
} from "./lunchGroupConfiguration.js";
// Finalized lunch reservations extend deliveryGroups; legacy pilot records stay readable.
import { createHash, randomUUID } from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import {
  requireCustomer,
  requireGroupDeliveryManager,
} from "./groupDelivery.js";
import { buildGroupDeliveryRoute } from "./groupDeliveryReview.js";
import { deliveryDistanceKm } from "./storeDeliveryPricing.js";
import { manualPaymentApprovalFields } from "./storeManualPayments.js";
import {
  buildOrderItems,
  createAvailableOrderReference,
  getEnabledStorePaymentMethod,
  getValidPickupDates,
} from "./storePaymentsCore.js";
import {
  getWeeklyDates,
  isFullWeekSelection,
  validCalendarDate,
  resolveHealthyLunchDay,
  resolvePlanMeal,
  weeklyMealSnapshot,
  WEEKLY_DAYS,
  hasEmbeddedMenu,
  validateWeeklyMealPlan,
} from "./storeWeeklyMealPlan.js";
import {
  mergeMealOptionSnapshots,
  resolveSelectionMealOptions,
} from "./healthyLunchOptions.js";
import { normalizeDeliveryPhone } from "./storeFulfilmentCanonical.js";
import { productAllowsFulfilmentDate } from "./storeProductAvailability.js";

export const LUNCH_VERSION = "lunch-v1";
const fail = (message, code = "failed-precondition") => {
  throw new HttpsError(code, message);
};
const ident = (value) =>
  typeof value === "string" && /^[\w-]{1,160}$/.test(value);
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        )
      : v;
export const lunchDigest = (v) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(v)))
    .digest("hex");
const minor = (v) => Number.isSafeInteger(v) && v >= 0;
const instant = (v) => typeof v === "string" && Number.isFinite(Date.parse(v));
const read = (tx, ref) => (tx ? tx.get(ref) : ref.get());
const live = (r) =>
  [
    "pending",
    "awaiting_payment",
    "payment_review",
    "payment_exception",
    "paid",
  ].includes(r.status);
const membersRef = (ref) => ref.collection("groupDeliveryReservations");
export const allocateMinor = (amount, keys) => {
  if (!minor(amount) || !keys.length || new Set(keys).size !== keys.length)
    fail("Invalid fee allocation.");
  const ordered = [...keys].sort();
  return Object.fromEntries(
    ordered.map((key, i) => [
      key,
      Math.floor(amount / keys.length) + (i < amount % keys.length ? 1 : 0),
    ]),
  );
};
// Exact server-resolved building pin + unit. Labels and client coordinates never identify a stop.
export const destinationKey = (address) => {
  if (
    !address ||
    !Number.isFinite(address.latitude) ||
    !Number.isFinite(address.longitude) ||
    Math.abs(address.latitude) > 90 ||
    Math.abs(address.longitude) > 180 ||
    !address.formattedAddress
  )
    fail("Select a verified delivery location.");
  return lunchDigest([
    address.latitude,
    address.longitude,
    (address.unit || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase(),
  ]);
};
export const validateLunchConfig = (input, now = new Date()) => {
  const c = {
    capacity: 20,
    maxSubsidyMinor: 3000,
    ...structuredClone(input || {}),
  };
  try {
    Object.assign(c, lunchDeadlines(c));
  } catch (error) {
    fail(error.message, "invalid-argument");
  }
  c.feeMode ||= c.fixedChargeMinor == null ? "auto_quote" : "fixed";
  if (!["auto_quote", "fixed"].includes(c.feeMode))
    fail("Choose Lalamove Auto Quote or Fixed Fee.", "invalid-argument");
  if (c.feeMode === "fixed" && Object.hasOwn(c, "fixedFeeInput")) {
    try {
      c.fixedChargeMinor = fixedFeeMinor(c.fixedFeeInput);
    } catch (error) {
      fail(error.message, "invalid-argument");
    }
  }
  if (c.feeMode === "fixed" && c.fixedChargeMinor == null)
    fail("Enter the fixed delivery fee per day.", "invalid-argument");
  if (c.feeMode === "auto_quote" && c.fixedChargeMinor != null)
    fail("Auto Quote cannot contain a fixed fee.", "invalid-argument");
  if (
    !c.name?.trim() ||
    c.name.length > 100 ||
    !["same_address", "nearby"].includes(c.mode) ||
    !["day", "week"].includes(c.duration) ||
    !Array.isArray(c.dates) ||
    !c.dates.length ||
    c.dates.length > 5 ||
    new Set(c.dates).size !== c.dates.length ||
    c.dates.some((d) => !validCalendarDate(d))
  )
    fail("Choose a name, mode and delivery dates.", "invalid-argument");
  c.dates.sort();
  if (
    (c.duration === "day" && c.dates.length !== 1) ||
    (c.duration === "week" &&
      JSON.stringify(getWeeklyDates(c.dates[0])) !== JSON.stringify(c.dates))
  )
    fail(
      "A weekly group uses the existing Monday–Friday service week.",
      "invalid-argument",
    );
  if (
    ![c.cutoff, c.paymentDeadline, c.replacementCutoff].every(instant) ||
    Date.parse(c.cutoff) <= now.getTime() ||
    Date.parse(c.paymentDeadline) <= Date.parse(c.cutoff) ||
    Date.parse(c.replacementCutoff) <= Date.parse(c.paymentDeadline) ||
    Date.parse(c.replacementCutoff) >=
      Date.parse(`${c.dates[0]}T${c.window?.start}:00+08:00`)
  )
    fail(
      "Cutoff, payment and replacement deadlines must precede delivery.",
      "invalid-argument",
    );
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(c.window?.start || "") ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(c.window?.end || "") ||
    c.window.start >= c.window.end
  )
    fail("Choose a delivery window.", "invalid-argument");
  if (
    !Number.isInteger(c.capacity) ||
    c.capacity < 1 ||
    c.capacity > 80 ||
    !minor(c.maxSubsidyMinor) ||
    !c.freeDelivery ||
    typeof c.freeDelivery.enabled !== "boolean" ||
    !["meals", "addresses"].includes(c.freeDelivery.countBy) ||
    !Number.isInteger(c.freeDelivery.threshold) ||
    c.freeDelivery.threshold < 1 ||
    c.freeDelivery.threshold > 1000 ||
    (c.mode === "same_address" && c.freeDelivery.countBy !== "meals")
  )
    fail("Check capacity, threshold and subsidy limit.", "invalid-argument");
  destinationKey(c.location);
  if (
    c.mode === "nearby" &&
    (!Number.isFinite(c.radiusKm) || c.radiusKm <= 0 || c.radiusKm > 50)
  )
    fail("Choose a radius between 0 and 50 km.", "invalid-argument");
  if (
    c.fixedChargeMinor != null &&
    (!minor(c.fixedChargeMinor) || c.mode !== "same_address")
  )
    fail("Fixed fees apply only to Same Address groups.", "invalid-argument");
  if (
    !c.eligibleProducts ||
    !Object.keys(c.eligibleProducts).length ||
    Object.entries(c.eligibleProducts).some(
      ([key, count]) =>
        !ident(key) || !Number.isInteger(count) || count < 1 || count > 10,
    )
  )
    fail("Select existing main lunch products.", "invalid-argument");
  return {
    name: c.name.trim(),
    mode: c.mode,
    duration: c.duration,
    dates: c.dates,
    window: c.window,
    cutoff: new Date(c.cutoff).toISOString(),
    paymentDeadline: new Date(c.paymentDeadline).toISOString(),
    replacementCutoff: new Date(c.replacementCutoff).toISOString(),
    capacity: c.capacity,
    maxSubsidyMinor: c.maxSubsidyMinor,
    freeDelivery: c.freeDelivery,
    location: c.location,
    radiusKm: c.mode === "nearby" ? c.radiusKm : 0,
    feeMode: c.feeMode,
    fixedChargeMinor: c.fixedChargeMinor ?? null,
    eligibleProducts: c.eligibleProducts,
  };
};
export const priceLunchCart = ({
  selections,
  products,
  optionGroups,
  config,
  store,
  now = new Date(),
}) => {
  if (
    !Array.isArray(selections) ||
    !selections.length ||
    selections.length > 30
  )
    fail("Choose lunch in the Store cart.", "invalid-argument");
  const days = {},
    items = [];
  for (const selection of selections) {
    const product =
      products.find((p) => p.id === selection.productId) ||
      products.find((p) => p.id === selection.healthyLunchPlanId);
    const plan = products.find((p) => p.id === selection.healthyLunchPlanId);
    const eligibleId = plan?.id || product?.id;
    const portions = config.eligibleProducts[eligibleId];
    if (
      !product ||
      !portions ||
      selection.setId ||
      !Number.isInteger(selection.quantity) ||
      selection.quantity < 1 ||
      selection.quantity > 20
    )
      fail(
        "Only configured main lunches and their existing options can join.",
        "invalid-argument",
      );
    const fullWeek = isFullWeekSelection(selection, products);
    const dates = fullWeek
      ? getWeeklyDates(selection.healthyLunchWeekMonday || config.dates[0])
      : [
          selection.healthyLunchDate ||
            selection.serviceDate ||
            config.dates[0],
        ];
    if (
      !dates.length ||
      dates.some(
        (d) =>
          !config.dates.includes(d) ||
          !getValidPickupDates(store, now).includes(d),
      )
    )
      fail("Choose an available service date in this group.");
    if (
      fullWeek &&
      (config.duration !== "week" ||
        validateWeeklyMealPlan(product, products, store.id))
    )
      fail("Choose a valid existing weekly lunch package.");
    for (const date of dates) {
      if (plan || hasEmbeddedMenu(product)) {
        if (!resolveHealthyLunchDay(plan || product, products, date))
          fail("This lunch date is unavailable.");
      } else if (!productAllowsFulfilmentDate(product, date))
        fail("This lunch is unavailable on that date.");
    }
    const priced = buildOrderItems(
      [selection],
      products,
      optionGroups,
      [],
      dates[0],
    )[0];
    if (fullWeek)
      priced.weeklyPlanSnapshot = mergeMealOptionSnapshots(
        {
          meals: WEEKLY_DAYS.map((day) =>
            weeklyMealSnapshot(
              resolvePlanMeal(product, products, dates[0], day),
              day,
              hasEmbeddedMenu(product),
            ),
          ),
        },
        resolveSelectionMealOptions(selection, products, dates[0]),
      );
    const mealMinor = Math.round(priced.lineTotal * 100);
    if (!minor(mealMinor)) fail("Invalid Store price.");
    // Keep the existing weekly package discount exactly; split only its accounting attribution.
    const split = allocateMinor(mealMinor, dates);
    const itemIndex = items.length;
    items.push(priced);
    for (const date of dates) {
      days[date] ||= { mealMinor: 0, portions: 0, allocations: [] };
      days[date].mealMinor += split[date];
      days[date].portions += portions * selection.quantity;
      days[date].allocations.push({ itemIndex, quantity: selection.quantity });
    }
  }
  return {
    items,
    days,
    mealMinor: Object.values(days).reduce((n, d) => n + d.mealMinor, 0),
  };
};
export const lunchDailyState = (group, reservations, date) => {
  const members = reservations.filter((r) => live(r) && r.days[date]);
  const destinations = new Map();
  for (const r of members) {
    const key = destinationKey(r.addresses[date]);
    if (!destinations.has(key))
      destinations.set(key, { key, address: r.addresses[date], members: [] });
    destinations.get(key).members.push(r.uid);
  }
  const portions = members.reduce((n, r) => n + r.days[date].portions, 0);
  const paid = members.filter((r) => r.status === "paid");
  return {
    date,
    members,
    destinations: [...destinations.values()].sort((a, b) =>
      a.key.localeCompare(b.key),
    ),
    portions,
    addresses: destinations.size,
    reserved: members.length,
    paid: paid.length,
    paidPortions: paid.reduce((n, r) => n + r.days[date].portions, 0),
    progress:
      group.freeDelivery.countBy === "meals" ? portions : destinations.size,
  };
};
export const allocateLunchDay = (group, state, quote) => {
  const free =
    group.freeDelivery.enabled &&
    state.progress >= group.freeDelivery.threshold;
  const charge = free ? 0 : (group.fixedChargeMinor ?? quote.feeMinor);
  const fees = {};
  if (!state.members.length)
    return {
      date: state.date,
      fees,
      feeMinor: 0,
      customerMinor: 0,
      subsidyMinor: 0,
      free: false,
    };
  if (group.mode === "same_address")
    Object.assign(
      fees,
      allocateMinor(
        charge,
        state.members.map((r) => r.uid),
      ),
    );
  else {
    const destinationFees = allocateMinor(
      charge,
      state.destinations.map((d) => d.key),
    );
    for (const d of state.destinations)
      Object.assign(fees, allocateMinor(destinationFees[d.key], d.members));
  }
  return {
    date: state.date,
    fees,
    feeMinor: quote.feeMinor,
    customerMinor: charge,
    subsidyMinor: Math.max(0, quote.feeMinor - charge),
    free,
  };
};
const load = async ({ db, groupId, tx }) => {
  if (!ident(groupId)) fail("Invalid group.", "invalid-argument");
  const ref = db.collection("deliveryGroups").doc(groupId);
  const group = (await read(tx, ref)).data();
  if (!group || group.version !== LUNCH_VERSION)
    fail("Lunch group unavailable.", "not-found");
  const store = (
    await read(tx, db.collection("stores").doc(group.storeId))
  ).data();
  if (
    !store ||
    (store.workspaceId || group.storeId) !== group.workspaceId ||
    store.country !== "MY"
  )
    fail("Store unavailable.");
  const docs = await read(tx, membersRef(ref));
  return {
    ref,
    group,
    store: { ...store, id: group.storeId },
    members: docs.docs.map((d) => ({ ...d.data(), uid: d.id })),
  };
};
const authorize = async (args, state, tx) =>
  requireGroupDeliveryManager({
    db: args.db,
    uid: args.uid,
    store: state.store,
    transaction: tx,
  });
const loadCatalog = async (db, storeId, tx) => {
  const [p, o] = await Promise.all([
    read(tx, db.collection("storeProducts").where("storeId", "==", storeId)),
    read(
      tx,
      db.collection("storeOptionGroups").where("storeId", "==", storeId),
    ),
  ]);
  return {
    products: p.docs.map((d) => ({ ...d.data(), id: d.id })),
    optionGroups: o.docs.map((d) => ({ ...d.data(), id: d.id })),
  };
};
export const createLunchGroup = async ({
  db,
  uid,
  storeId,
  input,
  resolvePlace,
  now = new Date(),
}) => {
  requireCustomer(uid);
  if (!ident(storeId) || !ident(input?.locationPlaceId))
    fail("Choose a Store and location.", "invalid-argument");
  const store = {
    ...(await db.collection("stores").doc(storeId).get()).data(),
    id: storeId,
  };
  await requireGroupDeliveryManager({ db, uid, store });
  if (store.country !== "MY")
    fail("Lunch Group Delivery requires a Malaysian Store.");
  const location = await resolvePlace(input.locationPlaceId);
  const { products } = await loadCatalog(db, storeId);
  const priorConfig = (
    await db.collection("groupDeliveryConfigs").doc(storeId).get()
  ).data();
  const eligibleProducts =
    input.eligibleProducts ??
    defaultLunchEligibility(products, priorConfig?.eligibleProducts);
  const config = validateLunchConfig(
    {
      ...input,
      eligibleProducts,
      location: { ...location, unit: input.locationUnit || "" },
    },
    now,
  );
  for (const key of Object.keys(config.eligibleProducts))
    if (!products.some((p) => p.id === key && p.available === true))
      fail("Choose available lunch products from this Store.");
  if (config.dates.some((d) => !getValidPickupDates(store, now).includes(d)))
    fail("A selected date is unavailable in this Store.");
  const method = store.paymentMethods?.find(
    (m) =>
      m.enabled &&
      ["touch_n_go_qr", "duitnow_qr", "bank_transfer"].includes(m.id) &&
      m.qrCodeUrl,
  );
  if (!method) fail("Configure a merchant payment QR first.");
  getEnabledStorePaymentMethod(store, method.id);
  const groupId = randomUUID();
  await db
    .collection("deliveryGroups")
    .doc(groupId)
    .create({
      ...config,
      version: LUNCH_VERSION,
      storeId,
      workspaceId: store.workspaceId || storeId,
      date: config.dates[0],
      status: "collecting",
      revision: 0,
      paymentMethodId: method.id,
      createdBy: uid,
      createdAt: now.toISOString(),
    });
  return {
    groupId,
    sharePath: `/store/${store.slug}/group-delivery?group=${groupId}`,
  };
};
export const reserveLunchGroup = async ({
  db,
  uid,
  verifiedPhone,
  groupId,
  input,
  resolvePlace,
  now: suppliedNow,
}) => {
  const now = suppliedNow || new Date();
  requireCustomer(uid);
  if (!verifiedPhone || !/^\+\d{8,15}$/.test(verifiedPhone))
    fail("Verify your phone before joining.", "permission-denied");
  if (
    input?.phone &&
    normalizeDeliveryPhone(input.phone, "MY") !== verifiedPhone
  )
    fail(
      "Use your verified phone number or verify the new number first.",
      "permission-denied",
    );
  if (
    input?.notes &&
    (typeof input.notes !== "string" || input.notes.length > 1000)
  )
    fail("Keep notes under 1,000 characters.", "invalid-argument");
  if (
    !ident(input?.requestId) ||
    !input.name?.trim() ||
    input.name.length > 100
  )
    fail("Enter your name.", "invalid-argument");
  const initial = await load({ db, groupId });
  const addresses = {};
  for (const date of initial.group.dates) {
    if (initial.group.mode === "same_address")
      addresses[date] = initial.group.location;
    else {
      const choice = input.addresses?.[date] || input.address;
      if (
        !ident(choice?.placeId) ||
        typeof (choice.unit || "") !== "string" ||
        (choice.unit || "").length > 150
      )
        fail("Select a delivery address for each day.", "invalid-argument");
      addresses[date] = {
        ...(await resolvePlace(choice.placeId)),
        unit: (choice.unit || "").trim(),
      };
      destinationKey(addresses[date]);
      if (
        deliveryDistanceKm(initial.group.location, addresses[date]) >
        initial.group.radiusKm + 1e-9
      )
        fail(
          "The address is outside this group’s delivery radius.",
          "out-of-range",
        );
    }
  }
  return db.runTransaction(async (tx) => {
    const state = await load({ db, groupId, tx });
    const { group, ref, store, members } = state;
    const restriction = await tx.get(
      db
        .collection("groupDeliveryRestrictions")
        .doc(lunchDigest([group.storeId, verifiedPhone])),
    );
    const catalog = await loadCatalog(db, store.id, tx);
    const fingerprint = lunchDigest({
      selections: input.selections,
      addresses,
      name: input.name.trim(),
      notes: input.notes || "",
      verifiedPhone,
    });
    const previous = members.find((r) => r.uid === uid);
    if (previous?.requestId === input.requestId) {
      if (previous.fingerprint !== fingerprint)
        fail("This submission changed.", "already-exists");
      return { status: previous.status, duplicate: true };
    }
    if (previous && live(previous))
      fail("You already have an active reservation.", "already-exists");
    if (restriction.data()?.restricted)
      fail(
        "Contact the merchant about your Group Delivery access.",
        "permission-denied",
      );
    const replacement = group.status === "closed";
    if (
      !(
        group.status === "collecting" &&
        now.getTime() < Date.parse(group.cutoff)
      ) &&
      !(replacement && now.getTime() < Date.parse(group.replacementCutoff))
    )
      fail("Reservations have closed.");
    if (members.length >= 160 && !previous)
      fail("Reservation history is full.", "resource-exhausted");
    const priced = priceLunchCart({
      ...catalog,
      selections: input.selections,
      config: group,
      store,
      now,
    });
    for (const date of Object.keys(priced.days))
      if (
        lunchDailyState(group, members, date).reserved >=
        (replacement ? group.closedCapacity?.[date] || 0 : group.capacity)
      )
        fail("This date has reached capacity.", "resource-exhausted");
    const record = {
      uid,
      name: input.name.trim(),
      phone: verifiedPhone,
      requestId: input.requestId,
      fingerprint,
      selections: input.selections,
      notes: input.notes || "",
      ...priced,
      addresses,
      status: "pending",
      replacement,
      createdAt: now.toISOString(),
    };
    // Replacements require new route validation and subsidy review. Existing snapshots never change.
    const commitAt = suppliedNow || new Date();
    if (
      commitAt.getTime() >=
      Date.parse(replacement ? group.replacementCutoff : group.cutoff)
    )
      fail("The reservation cutoff passed during submission.");
    tx.set(membersRef(ref).doc(uid), record);
    tx.update(ref, {
      revision: group.revision + 1,
      ...(replacement ? { reconciliationRequired: true } : {}),
    });
    return { status: "pending", duplicate: false };
  });
};
const routeFingerprint = (state, date, members) =>
  lunchDigest({
    date,
    delivery: state.store.delivery,
    destinations: lunchDailyState(state.group, members, date).destinations.map(
      (d) => ({ key: d.key, address: d.address }),
    ),
  });
export const quoteLunchGroup = async (args) => {
  const { db, groupId, provider, now = new Date() } = args;
  let state = await load({ db, groupId });
  if (args.manager) await authorize(args, state);
  else if (!args.scheduled) {
    requireCustomer(args.uid);
    if (!state.members.some((r) => r.uid === args.uid && live(r)))
      fail("Join before refreshing the estimate.", "permission-denied");
  }
  if (!["collecting", "closed"].includes(state.group.status))
    fail("Delivery already finalized.");
  // A group lease bounds calls across all customers, not just one browser debounce.
  const lease = randomUUID();
  await db.runTransaction(async (tx) => {
    const current = await load({ db, groupId, tx });
    if (
      current.group.quoteAfter &&
      Date.parse(current.group.quoteAfter) > now.getTime()
    )
      fail(
        "Estimate refresh is already running; retry shortly.",
        "resource-exhausted",
      );
    tx.update(current.ref, {
      quoteLease: lease,
      quoteAfter: new Date(now.getTime() + 30000).toISOString(),
    });
    state = current;
  });
  const quotes = {};
  for (const date of state.group.dates) {
    const daily = lunchDailyState(state.group, state.members, date);
    if (!daily.members.length) continue;
    const fingerprint = routeFingerprint(state, date, state.members);
    const cached = state.group.quotes?.[date];
    if (
      cached?.fingerprint === fingerprint &&
      Date.parse(cached.expiresAt) > now.getTime() + 60000
    ) {
      quotes[date] = cached;
      continue;
    }
    // Genuine multi-stop quotation: one request with the kitchen and unique destinations.
    const trips = [];
    for (let offset = 0; offset < daily.destinations.length; offset += 15) {
      const request = buildGroupDeliveryRoute({
        store: state.store,
        date,
        pickupTime: state.group.window.start,
        environment: provider.environment,
        members: daily.destinations
          .slice(offset, offset + 15)
          .map((d) => ({ address: d.address, unit: d.address.unit })),
        now,
      });
      const result = await provider.createQuote(request);
      const total = String(result?.priceBreakdown?.total || "");
      if (
        !result?.quotationId ||
        !/^\d+(\.\d{1,2})?$/.test(total) ||
        result.priceBreakdown.currency !== "MYR" ||
        !instant(result.expiresAt) ||
        Date.parse(result.expiresAt) <= now.getTime() + 60000 ||
        result.serviceType !== request.data.serviceType ||
        result.stops?.length !== request.data.stops.length ||
        result.stops.some(
          (s, i) =>
            !s.coordinates ||
            ["lat", "lng"].some(
              (k) =>
                !Number.isFinite(Number(s.coordinates[k])) ||
                Math.abs(
                  Number(s.coordinates[k]) -
                    Number(request.data.stops[i].coordinates[k]),
                ) > 1e-9,
            ),
        )
      )
        fail("The multi-stop quotation is invalid or stale.");
      const feeMinor = Math.round(Number(total) * 100);
      if (!minor(feeMinor)) fail("Invalid provider cost.");
      trips.push({
        quotationId: result.quotationId,
        feeMinor,
        expiresAt: result.expiresAt,
        route: request.data.stops,
        scheduleAt: request.data.scheduleAt,
      });
    }
    quotes[date] = {
      quotationId:
        trips.length === 1
          ? trips[0].quotationId
          : lunchDigest(trips.map((t) => t.quotationId)),
      trips,
      feeMinor: trips.reduce((n, t) => n + t.feeMinor, 0),
      currency: "MYR",
      expiresAt: new Date(
        Math.min(...trips.map((t) => Date.parse(t.expiresAt))),
      ).toISOString(),
      fingerprint,
      environment: provider.environment,
    };
  }
  await db.runTransaction(async (tx) => {
    const current = await load({ db, groupId, tx });
    if (
      Object.values(quotes).some(
        (q) =>
          Date.parse(q.expiresAt) <= (args.now || new Date()).getTime() + 60000,
      )
    )
      fail("Quotation expired during refresh.");
    if (
      current.group.revision !== state.group.revision ||
      current.group.quoteLease !== lease ||
      lunchDigest(current.store.delivery) !== lunchDigest(state.store.delivery)
    )
      fail("The route changed. Refresh the estimate.");
    tx.update(current.ref, { quotes, estimatedAt: now.toISOString() });
  });
  return { quotes };
};
export const finalizeLunchCharges = async (args) => {
  const { db, groupId, now = new Date(), scheduled = false } = args;
  return db.runTransaction(async (tx) => {
    const state = await load({ db, groupId, tx });
    const { ref, group, members } = state;
    if (!scheduled) await authorize(args, state, tx);
    else if (now.getTime() < Date.parse(group.cutoff))
      fail("Cutoff has not passed.");
    if (!["collecting", "closed"].includes(group.status))
      fail("Group cannot be closed.");
    const pending = members.filter((r) => r.status === "pending");
    if (!pending.length && group.status === "closed")
      return { duplicate: true };
    if (!members.some(live)) fail("There are no active reservations.");
    const catalog = await loadCatalog(db, group.storeId, tx);
    const snapshots = Object.fromEntries(
      pending.map((r) => [
        r.uid,
        {
          version: 1,
          mealMinor: r.mealMinor,
          deliveryMinor: 0,
          days: {},
          finalizedAt: now.toISOString(),
        },
      ]),
    );
    const reconciliations = {};
    let totalSubsidy = 0;
    for (const date of group.dates) {
      const daily = lunchDailyState(group, members, date);
      if (!daily.members.length) continue;
      const quote = group.quotes?.[date];
      if (
        !quote ||
        quote.fingerprint !== routeFingerprint(state, date, members) ||
        Date.parse(quote.expiresAt) <= now.getTime() + 60000
      )
        fail("Refresh a valid quotation for every active delivery date.");
      const allocation = allocateLunchDay(group, daily, quote);
      // Existing finalized amounts remain immutable, including cancellations and replacements.
      for (const r of daily.members) {
        if (snapshots[r.uid]) {
          const fee = allocation.fees[r.uid];
          snapshots[r.uid].deliveryMinor += fee;
          snapshots[r.uid].days[date] = {
            mealMinor: r.days[date].mealMinor,
            deliveryMinor: fee,
            quotationId: quote.quotationId,
            freeDeliveryApproved: allocation.free,
          };
        }
      }
      const customerMinor = daily.members.reduce(
        (sum, r) =>
          sum +
          (r.financial?.days[date]?.deliveryMinor ??
            snapshots[r.uid]?.days[date]?.deliveryMinor ??
            0),
        0,
      );
      const subsidyMinor = Math.max(0, quote.feeMinor - customerMinor);
      totalSubsidy += subsidyMinor;
      reconciliations[date] = {
        quotationId: quote.quotationId,
        providerMinor: quote.feeMinor,
        customerMinor,
        subsidyMinor,
        portions: daily.portions,
        addresses: daily.addresses,
      };
    }
    if (totalSubsidy > group.maxSubsidyMinor)
      fail(
        "Delivery shortfall exceeds the approved merchant subsidy. Owner/Manager review required.",
      );
    for (const r of pending) {
      if (
        !args.now &&
        Object.values(group.quotes || {}).some(
          (q) => Date.parse(q.expiresAt) <= Date.now() + 60000,
        )
      )
        fail("Quotation expired during closure. Refresh before finalizing.");
      const fresh = priceLunchCart({
        ...catalog,
        selections: r.selections,
        config: group,
        store: state.store,
        now,
      });
      if (
        lunchDigest(fresh) !==
        lunchDigest({ items: r.items, days: r.days, mealMinor: r.mealMinor })
      )
        fail(
          "A Store price or lunch selection changed. Review reservations before closure.",
        );
      const financial = snapshots[r.uid];
      financial.totalMinor = financial.mealMinor + financial.deliveryMinor;
      financial.paymentDeadline = r.replacement
        ? group.replacementCutoff
        : group.paymentDeadline;
      if (
        Date.parse(financial.paymentDeadline) <=
        (args.now || new Date()).getTime()
      )
        fail("The payment window has ended.");
      tx.update(membersRef(ref).doc(r.uid), {
        financial,
        status: "awaiting_payment",
      });
    }
    tx.update(ref, {
      status: "closed",
      closedCapacity:
        group.closedCapacity ||
        Object.fromEntries(
          group.dates.map((date) => [
            date,
            lunchDailyState(group, members, date).reserved,
          ]),
        ),
      reconciliations,
      totalSubsidyMinor: totalSubsidy,
      reconciliationRequired: false,
      closedAt: group.closedAt || now.toISOString(),
    });
    return { finalized: pending.length, totalSubsidyMinor: totalSubsidy };
  });
};
export const cancelLunchReservation = async ({
  db,
  uid,
  groupId,
  now = new Date(),
}) => {
  requireCustomer(uid);
  return db.runTransaction(async (tx) => {
    const { ref, group, members } = await load({ db, groupId, tx });
    const mine = members.find((r) => r.uid === uid);
    if (!mine || mine.status === "cancelled") return { cancelled: true };
    if (
      mine.status !== "pending" ||
      group.status !== "collecting" ||
      now.getTime() >= Date.parse(group.cutoff)
    )
      fail("Contact the merchant to review this cancellation.");
    tx.update(membersRef(ref).doc(uid), {
      status: "cancelled",
      cancelledAt: now.toISOString(),
    });
    tx.update(ref, { revision: group.revision + 1 });
    return { cancelled: true };
  });
};
export const expireLunchReservations = async ({
  db,
  groupId,
  now = new Date(),
}) =>
  db.runTransaction(async (tx) => {
    const { ref, group, members } = await load({ db, groupId, tx });
    const expired = members.filter(
      (r) =>
        r.status === "awaiting_payment" &&
        Date.parse(r.paymentDeadlineOverride || r.financial.paymentDeadline) <=
          now.getTime(),
    );
    for (const r of expired) {
      tx.update(membersRef(ref).doc(r.uid), {
        status: "expired",
        expiredAt: now.toISOString(),
      });
      tx.set(ref.collection("audit").doc(`no-show_${r.uid}_${r.requestId}`), {
        type: "unpaid_expiry",
        uid: r.uid,
        verifiedPhone: r.phone,
        createdAt: now.toISOString(),
      });
    }
    if (expired.length)
      tx.update(ref, {
        revision: group.revision + 1,
        reconciliationRequired: true,
      });
    return { expired: expired.length };
  });
// Receipt storage stays private. Uploading evidence never creates an order or financial record.
export const uploadLunchReceipt = async ({
  db,
  uid,
  groupId,
  dataUrl,
  fileName,
  bucket,
  now = new Date(),
}) => {
  requireCustomer(uid);
  const match =
    typeof dataUrl === "string" &&
    dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match || !fileName || fileName.length > 160)
    fail("Choose a JPG, PNG or WebP receipt.", "invalid-argument");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 2 * 1024 * 1024)
    fail("Receipt must be smaller than 2 MB.", "invalid-argument");
  const state = await load({ db, groupId });
  const mine = state.members.find((r) => r.uid === uid);
  if (
    mine?.status !== "awaiting_payment" ||
    now.getTime() >=
      Date.parse(mine.paymentDeadlineOverride || mine.financial.paymentDeadline)
  )
    fail("Payment window ended. Contact the merchant about late transfers.");
  const evidenceHash = createHash("sha256").update(bytes).digest("hex");
  const path = `group-delivery-receipts/${state.group.workspaceId}/${groupId}/${uid}/${evidenceHash}`;
  await bucket.file(path).save(bytes, {
    resumable: false,
    metadata: { contentType: match[1], cacheControl: "private,no-store" },
  });
  return db.runTransaction(async (tx) => {
    const { ref, members } = await load({ db, groupId, tx });
    const r = members.find((r) => r.uid === uid);
    if (r?.status === "payment_review" && r.receipt?.hash === evidenceHash)
      return { duplicate: true };
    if (
      r?.status !== "awaiting_payment" ||
      now.getTime() >=
        Date.parse(r.paymentDeadlineOverride || r.financial.paymentDeadline)
    )
      fail(
        "The payment opportunity ended during upload. Request merchant review.",
      );
    tx.update(membersRef(ref).doc(uid), {
      status: "payment_review",
      receipt: {
        path,
        hash: evidenceHash,
        fileName,
        uploadedAt: now.toISOString(),
      },
    });
    return { uploaded: true };
  });
};
export const confirmLunchPayment = async (args) => {
  const {
    db,
    uid,
    groupId,
    customerId,
    transferReference,
    now = new Date(),
  } = args;
  if (
    !ident(customerId) ||
    typeof transferReference !== "string" ||
    !transferReference.trim() ||
    transferReference.length > 120 ||
    args.fundsReceived !== true
  )
    fail(
      "Verify actual funds and enter the unique bank transfer reference.",
      "invalid-argument",
    );
  return db.runTransaction(async (tx) => {
    const { ref, group, store, members } = await load({ db, groupId, tx });
    await authorize(args, { store }, tx);
    const r = members.find((r) => r.uid === customerId);
    if (r?.status === "paid") return { orderId: r.orderId, duplicate: true };
    if (r?.status !== "payment_review" || !r.receipt || !r.financial)
      fail("Review the submitted receipt before confirming payment.");
    const proofRef = db
      .collection("groupDeliveryPaymentEvidence")
      .doc(lunchDigest([group.storeId, r.receipt.hash]));
    const transferRef = db
      .collection("groupDeliveryPaymentEvidence")
      .doc(
        lunchDigest([group.storeId, transferReference.trim().toLowerCase()]),
      );
    const orderId = `lg_${lunchDigest([groupId, customerId, r.requestId]).slice(0, 48)}`;
    const orderRef = db.collection("storeOrders").doc(orderId);
    const [proof, transfer, previousOrder] = await Promise.all([
      tx.get(proofRef),
      tx.get(transferRef),
      tx.get(orderRef),
    ]);
    if (proof.exists || transfer.exists || previousOrder.exists)
      fail("Payment evidence or order already recorded.", "already-exists");
    const reference = await createAvailableOrderReference({
      date: now,
      exists: async ({ orderNumber, pickupCode, businessDateKey }) => {
        const [reserved, existing] = await Promise.all([
          tx.get(
            db
              .collection("stores")
              .doc(group.storeId)
              .collection("orderNumberReservations")
              .doc(`${businessDateKey}_${pickupCode}`),
          ),
          tx.get(
            db
              .collection("storeOrders")
              .where("storeId", "==", group.storeId)
              .where("orderNumber", "==", orderNumber)
              .limit(1),
          ),
        ]);
        return reserved.exists || !existing.empty;
      },
    });
    const at = now.toISOString(),
      amountMinor = r.financial.totalMinor;
    const approvalFields = manualPaymentApprovalFields(uid, at);
    const order = {
      id: orderId,
      orderNumber: reference.orderNumber,
      pickupCode: reference.pickupCode,
      storeId: group.storeId,
      workspaceId: group.workspaceId,
      customerUid: customerId,
      customerName: r.name,
      phone: r.phone,
      customerEmail: "",
      notes: r.notes || "",
      orderSource: "online",
      items: r.items.map(({ mealOptionDays, ...item }) => item),
      itemCount: r.items.reduce((n, i) => n + i.quantity, 0),
      paymentMethodId: group.paymentMethodId,
      paymentMethodName: getEnabledStorePaymentMethod(
        store,
        group.paymentMethodId,
      ).name,
      fulfilmentMethod: "delivery",
      fulfilmentStatus: "Awaiting Group Reconciliation",
      status: "Paid",
      pickupDate: Object.keys(r.days).sort()[0],
      pickupTime: group.window.start,
      groupDelivery: {
        version: LUNCH_VERSION,
        groupId,
        financial: r.financial,
        heldForReconciliation: true,
      },
      totals: {
        merchandiseSubtotal: r.mealMinor / 100,
        discountTotal: 0,
        discountedMerchandiseTotal: r.mealMinor / 100,
        deliveryFee: r.financial.deliveryMinor / 100,
        grandTotal: amountMinor / 100,
        currency: "MYR",
      },
      total: amountMinor / 100,
      payment: {
        provider: "manual",
        providerMode: "manual",
        status: approvalFields["payment.status"],
        currency: "MYR",
        amountMinor,
        providerPaymentId: "",
        providerTransactionId: transferReference.trim(),
        refundStatus: "none",
        refundedAmountMinor: 0,
        receiptPath: r.receipt.path,
        receiptFileName: r.receipt.fileName,
        receiptUploadedAt: r.receipt.uploadedAt,
        reviewedBy: approvalFields["payment.reviewedBy"],
        reviewedAt: approvalFields["payment.reviewedAt"],
        createdAt: at,
        updatedAt: at,
      },
      createdAt: at,
      updatedAt: at,
    };
    tx.create(orderRef, order);
    tx.create(
      db
        .collection("stores")
        .doc(group.storeId)
        .collection("orderNumberReservations")
        .doc(`${reference.businessDateKey}_${reference.pickupCode}`),
      { orderId, orderNumber: reference.orderNumber, createdAt: at },
    );
    for (const evidence of [proofRef, transferRef])
      tx.create(evidence, {
        orderId,
        groupId,
        customerId,
        verifiedBy: uid,
        createdAt: at,
      });
    tx.create(
      db.collection("storeOrderTimeline").doc(`${orderId}_payment-received`),
      {
        orderId,
        storeId: group.storeId,
        workspaceId: group.workspaceId,
        type: "payment_received",
        label: "Payment received",
        actingUserId: uid,
        amountMinor,
        createdAt: FieldValue.serverTimestamp(),
      },
    );
    tx.update(membersRef(ref).doc(customerId), {
      status: "paid",
      orderId,
      orderNumber: reference.orderNumber,
      paidAt: at,
      paidBy: uid,
    });
    tx.update(ref, { reconciliationRequired: true });
    return { orderId, duplicate: false };
  });
};
export const restrictLunchCustomer = async (args) => {
  const { db, customerId, restricted, reason, now = new Date() } = args;
  if (typeof restricted !== "boolean" || !reason?.trim() || reason.length > 300)
    fail("Enter an audit reason.", "invalid-argument");
  return db.runTransaction(async (tx) => {
    const state = await load({ ...args, tx });
    await authorize(args, state, tx);
    const r = state.members.find((r) => r.uid === customerId);
    if (!r) fail("Customer unavailable.");
    const record = {
      restricted,
      reason: reason.trim(),
      customerId,
      verifiedPhone: r.phone,
      updatedBy: args.uid,
      updatedAt: now.toISOString(),
    };
    tx.set(
      db
        .collection("groupDeliveryRestrictions")
        .doc(lunchDigest([state.group.storeId, r.phone])),
      record,
    );
    tx.create(state.ref.collection("audit").doc(), {
      ...record,
      type: "participation_restriction",
    });
    return { restricted };
  });
};
export const finalizeLunchDelivery = async (args) => {
  const { db, groupId, now = new Date() } = args;
  if (args.confirmExternalArrangement !== true)
    fail("Explicitly confirm external delivery arrangement.");
  return db.runTransaction(async (tx) => {
    const state = await load({ db, groupId, tx });
    await authorize(args, state, tx);
    const { group, ref, members } = state;
    if (group.status === "finalized")
      return { duplicate: true, arrangedExternally: true };
    if (
      group.status !== "closed" ||
      members.some((r) =>
        [
          "pending",
          "awaiting_payment",
          "payment_review",
          "payment_exception",
        ].includes(r.status),
      )
    )
      fail(
        "Resolve unpaid reservations and receipts before delivery reconciliation.",
      );
    const paid = members.filter((r) => r.status === "paid");
    if (!paid.length)
      fail("No paid participants; delivery must not be arranged.");
    const reconciliation = {};
    let subsidy = 0;
    for (const date of group.dates) {
      const daily = lunchDailyState(group, paid, date);
      if (!daily.members.length) continue;
      const quote = group.quotes?.[date];
      if (
        !quote ||
        quote.fingerprint !== routeFingerprint(state, date, paid) ||
        Date.parse(quote.expiresAt) <= now.getTime() + 60000
      )
        fail(
          "Refresh a valid paid-only route quotation before final reconciliation.",
        );
      const acceptedMinor = paid.reduce(
        (n, r) => n + (r.financial.days[date]?.deliveryMinor || 0),
        0,
      );
      const subsidyMinor = Math.max(0, quote.feeMinor - acceptedMinor);
      subsidy += subsidyMinor;
      reconciliation[date] = {
        quotationId: quote.quotationId,
        providerMinor: quote.feeMinor,
        acceptedMinor,
        subsidyMinor,
        paid: daily.paid,
        portions: daily.paidPortions,
        addresses: daily.addresses,
      };
    }
    if (subsidy > group.maxSubsidyMinor)
      fail(
        "Paid-only route exceeds the merchant subsidy limit. Review before arranging delivery.",
      );
    const orders = await Promise.all(
      paid.map((r) => tx.get(db.collection("storeOrders").doc(r.orderId))),
    );
    if (
      orders.some(
        (d, index) =>
          !d.exists ||
          d.data().payment?.status !== "paid" ||
          d.data().payment.refundStatus !== "none" ||
          d.data().payment.refundedAmountMinor !== 0 ||
          d.data().payment.amountMinor !== paid[index].financial.totalMinor ||
          d.data().storeId !== group.storeId ||
          d.data().workspaceId !== group.workspaceId ||
          d.data().customerUid !== paid[index].uid ||
          d.data().groupDelivery?.groupId !== groupId ||
          d.data().deletedAt ||
          d.data().status === "Cancelled" ||
          d.data().fulfilmentStatus === "Cancelled",
      )
    )
      fail("A paid order changed. Review payment exceptions.");
    if (
      !args.now &&
      Object.values(group.quotes || {}).some(
        (q) => Date.parse(q.expiresAt) <= Date.now() + 60000,
      )
    )
      fail("Quotation expired during reconciliation.");
    for (const r of paid)
      tx.update(db.collection("storeOrders").doc(r.orderId), {
        "groupDelivery.heldForReconciliation": false,
        "groupDelivery.releasedAt": now.toISOString(),
        fulfilmentStatus: "New",
        fulfilments: Object.entries(r.days).map(([date, day]) => ({
          id: `day_${date.replaceAll("-", "")}`,
          method: "delivery",
          date,
          time: group.window.start,
          allocations: day.allocations,
          destination: {
            ...r.addresses[date],
            deliveryInstructions: r.addresses[date].unit || "",
          },
        })),
        delivery: {
          fulfilmentMethod: "delivery",
          arrangedExternally: true,
          schedule: {
            date: Object.keys(r.days).sort()[0],
            time: group.window.start,
          },
          recipient: {
            name: r.name,
            phoneE164: r.phone,
            address:
              r.addresses[Object.keys(r.days).sort()[0]].formattedAddress,
          },
        },
        updatedAt: now.toISOString(),
      });
    tx.update(ref, {
      status: "finalized",
      reconciliation,
      totalSubsidyMinor: subsidy,
      reconciliationRequired: false,
      finalizedBy: args.uid,
      finalizedAt: now.toISOString(),
      arrangedExternally: true,
    });
    return { arrangedExternally: true, paidOrders: paid.length };
  });
};
export const getLunchGroup = async (args) => {
  const { group, store, members } = await load(args);
  if (args.manager) await authorize(args, { store });
  const mine = members.find((r) => r.uid === args.uid);
  const days = group.dates.map((date) => {
    const d = lunchDailyState(group, members, date),
      q = group.quotes?.[date];
    const valid =
      q &&
      q.fingerprint === routeFingerprint({ group, store }, date, members) &&
      Date.parse(q.expiresAt) > Date.now() + 60000;
    return {
      date,
      reserved: d.reserved,
      paid: d.paid,
      portions: d.portions,
      paidPortions: d.paidPortions,
      addresses: d.addresses,
      progress: d.progress,
      quoteMinor: q?.feeMinor ?? null,
      estimateValid: Boolean(valid),
      estimatedFeeMinor:
        mine?.financial?.days[date]?.deliveryMinor ??
        (valid && mine && d.members.some((r) => r.uid === mine.uid)
          ? allocateLunchDay(group, d, q).fees[mine.uid]
          : null),
      slots:
        group.status === "collecting"
          ? group.capacity - d.reserved
          : group.status === "closed"
            ? Math.max(0, (group.closedCapacity?.[date] || 0) - d.reserved)
            : 0,
    };
  });
  const method = getEnabledStorePaymentMethod(store, group.paymentMethodId);
  return {
    revision: group.revision,
    groupId: args.groupId,
    name: group.name,
    mode: group.mode,
    duration: group.duration,
    dates: group.dates,
    window: group.window,
    cutoff: group.cutoff,
    paymentDeadline: group.paymentDeadline,
    replacementCutoff: group.replacementCutoff,
    capacity: group.capacity,
    freeDelivery: group.freeDelivery,
    location: group.location,
    radiusKm: group.radiusKm,
    status: group.status,
    feeMode:
      group.feeMode ||
      (group.fixedChargeMinor == null ? "auto_quote" : "fixed"),
    fixedChargeMinor: group.fixedChargeMinor ?? null,
    eligibleProducts: group.eligibleProducts,
    days,
    participation: lunchParticipation(group, days),
    sharePath: `/store/${store.slug}/group-delivery?group=${args.groupId}`,
    storeSlug: store.slug,
    mine: mine
      ? {
          status: mine.status,
          ...ownLunchOrderDetails(mine),
          portions: Object.fromEntries(
            Object.entries(mine.days).map(([d, v]) => [d, v.portions]),
          ),
          mealMinor: mine.mealMinor,
          financial: mine.financial || null,
          paymentDeadline:
            mine.paymentDeadlineOverride ||
            mine.financial?.paymentDeadline ||
            "",
          receiptSubmitted: Boolean(mine.receipt),
          orderId: mine.orderId || "",
          orderNumber: mine.orderNumber || "",
          paidAt: mine.paidAt || "",
          receipt: mine.receipt
            ? {
                fileName: mine.receipt.fileName,
                uploadedAt: mine.receipt.uploadedAt,
              }
            : null,
        }
      : null,
    ...(mine?.financial
      ? {
          paymentMethod: {
            id: method.id,
            name: method.name,
            qrCodeUrl: method.qrCodeUrl,
            instructions: method.instructions,
          },
        }
      : {}),
    ...(args.manager
      ? {
          members,
          totalSubsidyMinor:
            group.status === "collecting"
              ? group.dates.reduce((sum, date) => {
                  const daily = lunchDailyState(group, members, date),
                    quote = group.quotes?.[date];
                  return (
                    sum +
                    (quote &&
                    quote.fingerprint ===
                      routeFingerprint({ group, store }, date, members) &&
                    Date.parse(quote.expiresAt) > Date.now() + 60000
                      ? allocateLunchDay(group, daily, quote).subsidyMinor
                      : 0)
                  );
                }, 0)
              : group.totalSubsidyMinor || 0,
          maxSubsidyMinor: group.maxSubsidyMinor,
          reconciliationRequired: group.reconciliationRequired || false,
          reviewCount: members.filter((r) => r.status === "payment_review")
            .length,
          expiredCount: members.filter((r) => r.status === "expired").length,
          quotes: group.quotes || {},
          reconciliations: group.reconciliations || {},
        }
      : {}),
  };
};
export const listLunchGroups = async ({ db, uid, storeId }) => {
  if (!ident(storeId)) fail("Invalid Store.", "invalid-argument");
  const store = {
    ...(await db.collection("stores").doc(storeId).get()).data(),
    id: storeId,
  };
  await requireGroupDeliveryManager({ db, uid, store });
  const result = await db
    .collection("deliveryGroups")
    .where("storeId", "==", storeId)
    .where("version", "==", LUNCH_VERSION)
    .limit(50)
    .get();
  return {
    groups: result.docs
      .map((d) => ({
        groupId: d.id,
        name: d.data().name,
        date: d.data().date,
        mode: d.data().mode,
        status: d.data().status,
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
};
export const reviewLunchException = async (args) => {
  const {
    db,
    customerId,
    exceptionAction: action,
    reason,
    now = new Date(),
  } = args;
  if (
    !["cancel", "reject_receipt", "extend_payment", "approve_subsidy"].includes(
      action,
    ) ||
    !reason?.trim() ||
    reason.length > 300
  )
    fail("Choose an exception action and audit reason.", "invalid-argument");
  return db.runTransaction(async (tx) => {
    const state = await load({ ...args, tx });
    await authorize(args, state, tx);
    const { group, ref, members } = state;
    if (group.status === "finalized") fail("Delivery is already finalized.");
    if (action === "approve_subsidy") {
      if (
        !minor(args.maxSubsidyMinor) ||
        args.maxSubsidyMinor <= group.maxSubsidyMinor
      )
        fail("Enter an explicitly approved higher subsidy cap.");
      tx.update(ref, {
        maxSubsidyMinor: args.maxSubsidyMinor,
        reconciliationRequired: true,
      });
    } else {
      const r = members.find((m) => m.uid === customerId);
      if (!r || r.status === "paid")
        fail(
          "Paid orders require the existing authorized order/payment exception workflow.",
        );
      const memberRef = membersRef(ref).doc(customerId);
      if (action === "extend_payment") {
        if (
          !r.financial ||
          !instant(args.deadline) ||
          Date.parse(args.deadline) <= now.getTime() ||
          Date.parse(args.deadline) > Date.parse(group.replacementCutoff)
        )
          fail("Choose a deadline within the replacement window.");
        if (!live(r))
          for (const date of Object.keys(r.days))
            if (
              lunchDailyState(group, members, date).reserved >=
              (group.status === "closed"
                ? group.closedCapacity?.[date] || 0
                : group.capacity)
            )
              fail("Released capacity has already been filled.");
        tx.update(memberRef, {
          status: "awaiting_payment",
          paymentDeadlineOverride: new Date(args.deadline).toISOString(),
        });
      } else if (action === "reject_receipt") {
        if (r.status !== "payment_review")
          fail("There is no receipt awaiting review.");
        tx.update(memberRef, {
          status: "payment_exception",
          exceptionReason: reason.trim(),
        });
      } else
        tx.update(memberRef, {
          status: "cancelled",
          cancelledAt: now.toISOString(),
        });
      tx.update(ref, {
        revision: group.revision + 1,
        reconciliationRequired: true,
      });
    }
    tx.create(ref.collection("audit").doc(), {
      type: "merchant_exception",
      action,
      customerId: customerId || "",
      reason: reason.trim(),
      actedBy: args.uid,
      createdAt: now.toISOString(),
    });
    return { reviewed: true };
  });
};
export const lunchManagerCatalog = async (args) => {
  const { db, uid, storeId } = args;
  if (!ident(storeId)) fail("Invalid Store.", "invalid-argument");
  const store = {
    ...(await db.collection("stores").doc(storeId).get()).data(),
    id: storeId,
  };
  await requireGroupDeliveryManager({ db, uid, store });
  const catalog = await loadCatalog(db, storeId);
  const priorConfig = (
    await db.collection("groupDeliveryConfigs").doc(storeId).get()
  ).data();
  return {
    defaultEligibleProducts: defaultLunchEligibility(
      catalog.products,
      priorConfig?.eligibleProducts,
    ),
    products: catalog.products
      .filter((p) => p.available === true)
      .map((p) => ({ id: p.id, name: p.name })),
  };
};
export const lunchReceiptView = async (args) => {
  const state = await load(args);
  await authorize(args, state);
  const r = state.members.find((r) => r.uid === args.customerId);
  if (!r?.receipt?.path) fail("Receipt unavailable.");
  const [url] = await args.bucket
    .file(r.receipt.path)
    .getSignedUrl({ action: "read", expires: Date.now() + 60000 });
  return { url };
};
export const processLunchGroupCutoffs = async ({
  db,
  provider,
  now = new Date(),
}) => {
  const groups = await db
    .collection("deliveryGroups")
    .where("version", "==", LUNCH_VERSION)
    .where("status", "in", ["collecting", "closed"])
    .limit(100)
    .get();
  const results = [];
  for (const doc of groups.docs) {
    try {
      await expireLunchReservations({ db, groupId: doc.id, now });
      if (
        doc.data().status === "collecting" &&
        Date.parse(doc.data().cutoff) <= now.getTime()
      ) {
        await quoteLunchGroup({
          db,
          groupId: doc.id,
          scheduled: true,
          provider,
          now,
        });
        await finalizeLunchCharges({
          db,
          groupId: doc.id,
          scheduled: true,
          now,
        });
      }
      results.push({ groupId: doc.id, processed: true });
    } catch (error) {
      results.push({
        groupId: doc.id,
        processed: false,
        reviewRequired: error.message,
      });
    }
  }
  return { results };
};
export const lunchAuditHistory = async (args) => {
  const state = await load(args);
  await authorize(args, state);
  const snapshot = await state.ref
    .collection("audit")
    .orderBy("createdAt", "desc")
    .limit(50)
    .get();
  return {
    events: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
  };
};

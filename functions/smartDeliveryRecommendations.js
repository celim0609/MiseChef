import { createHash } from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";
import { requireGroupDeliveryBeta } from "./groupDelivery.js";
import { loadReviewStore } from "./groupDeliveryReview.js";
import {
  plannerLimits,
  plannerOrderDestination,
  planSequence,
  compareSmartDelivery,
} from "./smartDeliveryPlanner.js";
import { plannerLocation } from "./smartDeliveryLocations.js";
import { deliveryDistanceKm } from "./storeDeliveryPricing.js";
import { deliveryTripIdentity } from "./deliveryTripIdentity.js";
import { canonicalFulfilmentView } from "./storeFulfilmentCanonical.js";
import { validCalendarDate } from "./storeWeeklyMealPlan.js";
export const RECOMMENDATION_BOUNDS = Object.freeze({
  orders: 100,
  fulfilments: 1000,
  destinations: 24,
  combinations: 200,
  shortlisted: 2,
  quotations: 26,
  rejections: 40,
});
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const minute = (value) =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(value || "")
    ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
    : NaN;
const fail = (message) => {
  throw new HttpsError("failed-precondition", message);
};
const criteria = (input) => {
  if (
    !input ||
    !validCalendarDate(input.date) ||
    !Number.isFinite(minute(input.pickupTime)) ||
    !Number.isFinite(minute(input.windowStart)) ||
    !Number.isFinite(minute(input.windowEnd)) ||
    minute(input.windowEnd) < minute(input.windowStart)
  )
    throw new HttpsError(
      "invalid-argument",
      "Choose a date, pickup time and valid same-day search window.",
    );
  const limits = plannerLimits(input.limits);
  if (limits.maxDestinations < 2)
    throw new HttpsError(
      "invalid-argument",
      "Recommendations require at least two destinations in planning limits.",
    );
  return {
    date: input.date,
    pickupTime: input.pickupTime,
    windowStart: input.windowStart,
    windowEnd: input.windowEnd,
    limits: { ...limits, maxDestinations: Math.min(5, limits.maxDestinations) },
  };
};
const rejection = (destinations, reason) => ({
  destinations: destinations.map((d) => ({ id: d.id, label: d.label })),
  reason,
});
const session = (d) => d.deliverySession || "";
const destinationKey = (d, date) =>
  deliveryTripIdentity({
    date,
    destination: { address: d.address },
    ...(d.deliverySession ? { deliverySession: d.deliverySession } : {}),
  });
const permutations = (values) =>
  values.length < 2
    ? [values]
    : values.flatMap((v, i) =>
        permutations(values.filter((_, n) => n !== i)).map((rest) => [
          v,
          ...rest,
        ]),
      );
export const generateRecommendationCandidates = (destinations, input) => {
  const selected = criteria(input),
    rejected = [],
    candidates = [];
  let examined = 0;
  const max = Math.min(5, selected.limits.maxDestinations);
  const pool = destinations
    .slice(0, RECOMMENDATION_BOUNDS.destinations)
    .filter((d) => {
      try {
        deliveryDistanceKm(d, d);
        if (
          !Number.isFinite(minute(d.windowStart)) ||
          !Number.isFinite(minute(d.windowEnd)) ||
          minute(d.windowEnd) < minute(d.windowStart)
        )
          throw Error("Invalid delivery window.");
        return true;
      } catch {
        if (rejected.length < RECOMMENDATION_BOUNDS.rejections)
          rejected.push(
            rejection([d], "Invalid coordinates or customer delivery window."),
          );
        return false;
      }
    });
  const examine = (group) => {
    examined++;
    let reason = "";
    if (
      new Set(group.map((d) => d.id)).size !== group.length ||
      new Set(group.map((d) => destinationKey(d, selected.date))).size !==
        group.length
    )
      reason = "Duplicate destination or saved trip.";
    else if (new Set(group.map(session)).size > 1)
      reason = "Customer-requested delivery sessions differ.";
    else if (
      group.some((d, i) =>
        group
          .slice(i + 1)
          .some(
            (other) =>
              deliveryDistanceKm(d, other) > selected.limits.distanceKm + 1e-9,
          ),
      )
    )
      reason = "Maximum pairwise customer distance exceeded.";
    else {
      const feasible = permutations(group)
        .map((sequence) => ({
          sequence,
          timing: planSequence(sequence, selected.pickupTime, selected.limits),
        }))
        .filter((r) => r.timing.feasible)
        .sort(
          (a, b) =>
            a.timing.durationMinutes - b.timing.durationMinutes ||
            a.sequence
              .map((d) => d.id)
              .join()
              .localeCompare(b.sequence.map((d) => d.id).join()),
        );
      if (feasible.length) {
        candidates.push({
          ...feasible[0],
          key: group
            .map((d) => d.id)
            .sort()
            .join("|"),
        });
        return;
      }
      reason =
        "No assumption-based route meets all unchanged customer windows and duration limits.";
    }
    if (rejected.length < RECOMMENDATION_BOUNDS.rejections)
      rejected.push(rejection(group, reason));
  };
  // Round-robin group sizes prevents a dense five-stop cluster consuming the
  // entire bounded search before two-, three- and four-stop options are examined.
  const iterators = [];
  function* combinations(start, size, prefix = []) {
    if (!size) {
      yield prefix;
      return;
    }
    for (let i = start; i <= pool.length - size; i++)
      yield* combinations(i + 1, size - 1, [...prefix, pool[i]]);
  }
  for (let size = 2; size <= max; size++) iterators.push(combinations(0, size));
  let active = true;
  while (active && examined < RECOMMENDATION_BOUNDS.combinations) {
    active = false;
    for (const iterator of iterators) {
      const next = iterator.next();
      if (!next.done) {
        active = true;
        examine(next.value);
        if (examined >= RECOMMENDATION_BOUNDS.combinations) break;
      }
    }
  }
  candidates.sort(
    (a, b) =>
      b.sequence.length - a.sequence.length ||
      a.timing.durationMinutes - b.timing.durationMinutes ||
      a.key.localeCompare(b.key),
  );
  return {
    candidates,
    rejected,
    examined,
    truncated: active && examined >= RECOMMENDATION_BOUNDS.combinations,
  };
};
const loadSnapshot = async (args) => {
  requireGroupDeliveryBeta(args.projectId);
  const store = await loadReviewStore(args),
    selected = criteria(args.input);
  const result = await args.db
    .collection("storeOrders")
    .where("storeId", "==", store.id)
    .limit(RECOMMENDATION_BOUNDS.orders + 1)
    .get();
  const docs = result.docs.slice(0, RECOMMENDATION_BOUNDS.orders);
  const rejected = [],
    destinations = [];
  let scanned = 0,
    cut = false;
  for (const doc of docs) {
    const order = { ...doc.data(), id: doc.id };
    if (order.workspaceId !== (store.workspaceId || store.id)) continue;
    for (const day of order.fulfilments || []) {
      if (scanned++ >= RECOMMENDATION_BOUNDS.fulfilments) {
        cut = true;
        break;
      }
      if (canonicalFulfilmentView(order, day).date !== selected.date) continue;
      try {
        if (
          day.deliveryArrangement === "customer" ||
          order.deliveryArrangement === "customer" ||
          ["failed", "cancelled", "refunded"].includes(order.payment?.status)
        )
          fail("Customer-arranged or inactive deliveries are not eligible.");
        const d = plannerOrderDestination(
          order,
          day,
          selected.date,
          selected.limits.slotMinutes,
        );
        if (
          minute(d.windowEnd) < minute(selected.windowStart) ||
          minute(d.windowStart) > minute(selected.windowEnd)
        )
          continue;
        destinations.push({
          ...d,
          ...plannerLocation(store, d),
          ...(day.tripId ? { tripId: day.tripId } : {}),
          ...(day.deliverySession
            ? { deliverySession: day.deliverySession }
            : {}),
        });
      } catch (error) {
        if (rejected.length < RECOMMENDATION_BOUNDS.rejections)
          rejected.push(
            rejection(
              [
                {
                  id: `${order.id}_${day.id}`,
                  label: order.orderNumber || order.id,
                },
              ],
              error.message,
            ),
          );
      }
    }
    if (cut) break;
  }
  const counts = new Map();
  for (const d of destinations) counts.set(d.id, (counts.get(d.id) || 0) + 1);
  const unique = destinations.filter((d) => {
    if (counts.get(d.id) === 1) return true;
    if (rejected.length < RECOMMENDATION_BOUNDS.rejections)
      rejected.push(
        rejection(
          [d],
          "Ambiguous duplicate saved trip; review the original order.",
        ),
      );
    return false;
  });
  unique.sort(
    (a, b) =>
      minute(a.windowStart) - minute(b.windowStart) || a.id.localeCompare(b.id),
  );
  return {
    store,
    selected,
    destinations: unique.slice(0, RECOMMENDATION_BOUNDS.destinations),
    rejected,
    truncated:
      result.size > RECOMMENDATION_BOUNDS.orders ||
      unique.length > RECOMMENDATION_BOUNDS.destinations ||
      cut,
    fingerprint: digest({
      selected,
      delivery: store.delivery,
      orders: docs.map((d) => ({ id: d.id, data: d.data() })),
    }),
  };
};
export const checkSmartDeliveryRecommendations = async (args) => {
  const snapshot = await loadSnapshot(args);
  return {
    current:
      typeof args.fingerprint === "string" &&
      snapshot.fingerprint === args.fingerprint,
  };
};
export const recommendSmartDelivery = async (args) => {
  const initial = await loadSnapshot(args),
    now = args.clock?.() || new Date();
  if (
    Date.parse(
      `${initial.selected.date}T${initial.selected.pickupTime}:00+08:00`,
    ) <= now.getTime()
  )
    fail("Choose a future pickup time.");
  if (
    args.provider?.environment !== "sandbox" ||
    initial.store.delivery?.environment !== "sandbox"
  )
    fail("Sandbox quotations are required.");
  const generated = generateRecommendationCandidates(
      initial.destinations,
      initial.selected,
    ),
    rejected = [...initial.rejected, ...generated.rejected].slice(0, RECOMMENDATION_BOUNDS.rejections),
    groups = [];
  let budget = 0,
    attempted = 0,
    limited = false;
  // Prefer distinct customer sets, then allow one overlapping alternative. These
  // are alternatives, never a simultaneous dispatch or total savings promise.
  const shortlist = [];
  const used = new Set();
  for (const candidate of generated.candidates) {
    if (shortlist.length >= RECOMMENDATION_BOUNDS.shortlisted) break;
    if (candidate.sequence.some((d) => used.has(d.id))) continue;
    shortlist.push(candidate);
    candidate.sequence.forEach((d) => used.add(d.id));
  }
  for (const candidate of generated.candidates) {
    if (shortlist.length >= RECOMMENDATION_BOUNDS.shortlisted) break;
    if (!shortlist.includes(candidate)) shortlist.push(candidate);
  }
  for (const candidate of shortlist) {
    const required = 3 * candidate.sequence.length - 2;
    if (budget + required > RECOMMENDATION_BOUNDS.quotations) break;
    budget += required;
    attempted++;
    try {
      const comparison = await compareSmartDelivery({
        ...args,
        input: {
          date: initial.selected.date,
          pickupTime: initial.selected.pickupTime,
          limits: initial.selected.limits,
          destinations: candidate.sequence,
        },
      });
      for (const route of comparison.routes.filter((r) => r.count >= 2)) {
        const alternatives = [
          ["manual", route.manual],
          ["optimized", route.optimized],
        ].filter(([, q]) => q);
        for (const [kind, q] of alternatives) {
          if (
            !q.recommended ||
            q.savingsMinor <= 0 ||
            q.merchantExposureMinor > 0
          ) {
            if (rejected.length < RECOMMENDATION_BOUNDS.rejections)
              rejected.push(
                rejection(
                  comparison.draft.destinations.slice(0, route.count),
                  `${kind}: ${!q.timing.feasible ? "Customer window or route duration violated." : q.merchantExposureMinor > 0 ? "Merchant exposure is not approved." : "No positive net customer saving after buffer."}`,
                ),
              );
            continue;
          }
          const ids = comparison.draft.destinations
              .slice(0, route.count)
              .map((d) => d.id)
              .sort(),
            key = ids.join("|");
          const existing = groups.findIndex((g) => g.id === digest(key));
          const group = {
            id: digest(key),
            kind,
            count: route.count,
            savingsMinor: q.savingsMinor,
            durationMinutes: q.timing.durationMinutes,
            windowCompatible: true,
            expiresAt: comparison.expiresAt,
            comparison,
            selectedCount: route.count,
          };
          if (existing < 0) groups.push(group);
          else if (
            group.savingsMinor > groups[existing].savingsMinor ||
            (group.savingsMinor === groups[existing].savingsMinor &&
              group.durationMinutes < groups[existing].durationMinutes)
          )
            groups[existing] = group;
        }
      }
    } catch (error) {
      if (["permission-denied", "unauthenticated"].includes(error.code))
        throw error;
      if (error.code === "resource-exhausted") {
        limited = true;
        if (rejected.length < RECOMMENDATION_BOUNDS.rejections)
          rejected.push(
            rejection(
              candidate.sequence,
              "Quotation budget reached. Partial results only; retry after one minute.",
            ),
          );
        break;
      }
      if (rejected.length < RECOMMENDATION_BOUNDS.rejections)
        rejected.push(rejection(candidate.sequence, error.message));
    }
  }
  const refreshed = await loadSnapshot(args);
  if (refreshed.fingerprint !== initial.fingerprint)
    fail(
      "Store or saved orders changed while recommending. Refresh recommendations.",
    );
  const end = (args.clock?.() || new Date()).getTime();
  const valid = groups
    .filter((g) => Date.parse(g.expiresAt) > end + 5000)
    .sort(
      (a, b) =>
        b.savingsMinor - a.savingsMinor ||
        a.durationMinutes - b.durationMinutes ||
        a.id.localeCompare(b.id),
    );
  if (valid.length !== groups.length && rejected.length < RECOMMENDATION_BOUNDS.rejections)
    rejected.push(
      rejection(
        [],
        "Quotation expired during recommendation generation. Refresh recommendations.",
      ),
    );
  return {
    createdAt: new Date(end).toISOString(),
    fingerprint: initial.fingerprint,
    criteria: initial.selected,
    groups: valid,
    rejected,
    eligibleDestinations: initial.destinations.length,
    examined: generated.examined,
    shortlisted: attempted,
    quotationBudget: budget,
    bounds: RECOMMENDATION_BOUNDS,
    truncated:
      limited ||
      initial.truncated ||
      generated.truncated ||
      generated.candidates.length > shortlist.length,
    notice:
      "Alternative groups may overlap. Savings must not be added together. Timing uses fixed-duration assumptions, not actual travel or guaranteed arrivals. No approval, charge or booking is created.",
  };
};

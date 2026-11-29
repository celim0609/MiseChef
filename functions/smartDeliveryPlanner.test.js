import test from "node:test";
import assert from "node:assert/strict";
import {
  SMART_DEFAULTS,
  plannerLimits,
  validatePlannerDraft,
  planSequence,
  allocatePlannerFees,
  plannerOrderDestination,
  loadPlannerOrders,
  compareSmartDelivery,
} from "./smartDeliveryPlanner.js";
const now = new Date("2026-11-28T00:00:00Z");
const a = {
  id: "a",
  label: "A",
  placeId: "place-a",
  address: "A",
  latitude: 4.64,
  longitude: 101.14,
  windowStart: "11:00",
  windowEnd: "11:30",
};
const b = {
  ...a,
  id: "b",
  label: "B",
  placeId: "place-b",
  address: "B",
  latitude: 4.645,
};
const input = {
  date: "2026-11-30",
  pickupTime: "11:00",
  limits: SMART_DEFAULTS,
  destinations: [a, b],
};
test("defaults are configurable and pairwise eligibility rejects distant chains, bad dates and limits", () => {
  assert.equal(plannerLimits().maxDestinations, 5);
  assert.equal(plannerLimits({ distanceKm: 3 }).distanceKm, 3);
  assert.equal(validatePlannerDraft(input, now).destinations.length, 2);
  const chain = [
    a,
    { ...b, latitude: 4.655 },
    { ...b, id: "c", latitude: 4.67 },
  ];
  assert.throws(
    () => validatePlannerDraft({ ...input, destinations: chain }, now),
    /pairwise/,
  );
  for (const changes of [
    { date: "2026-02-30" },
    { pickupTime: "25:00" },
    { destinations: [] },
    { limits: { maxDestinations: 16 } },
    { limits: { distanceKm: 0 } },
    { destinations: [a, a] },
  ])
    assert.throws(() => validatePlannerDraft({ ...input, ...changes }, now));
});
test("multiple destinations share a slot; waiting, duration and customer exact times constrain routes", () => {
  assert.equal(planSequence([a, b], "11:00", SMART_DEFAULTS).feasible, true);
  assert.equal(
    planSequence([a, b, { ...b, id: "c" }], "11:00", SMART_DEFAULTS).feasible,
    false,
  );
  const late = { ...b, windowStart: "12:00", windowEnd: "12:30" };
  assert.equal(
    planSequence([late, a], "11:00", SMART_DEFAULTS).feasible,
    false,
  );
  assert.equal(
    planSequence(
      [{ ...a, windowStart: "11:10", windowEnd: "11:10" }],
      "11:00",
      SMART_DEFAULTS,
    ).feasible,
    true,
  );
  assert.equal(
    planSequence(
      [{ ...a, windowStart: "11:09", windowEnd: "11:09" }],
      "11:00",
      SMART_DEFAULTS,
    ).feasible,
    false,
  );
});
test("proportional sen allocation conserves totals, applies one buffer and rejects uneconomical groups", () => {
  const r = allocatePlannerFees([1000, 1000, 1000], 1000, 100);
  assert.deepEqual(r.allocations, [367, 367, 366]);
  assert.equal(r.savingsMinor, 1900);
  assert.equal(r.merchantExposureMinor, 0);
  assert.equal(allocatePlannerFees([500, 500], 1000, 200).economical, false);
  assert.equal(allocatePlannerFees([500], 500, 0).economical, false);
});
test("saved delivery projection preserves exact time and excludes completed or booked deliveries", () => {
  const day = {
    id: "day",
    method: "delivery",
    date: input.date,
    time: "11:20",
  };
  const order = {
    id: "order",
    workspaceId: "workspace",
    delivery: {
      recipient: { address: "A", latitude: 4.64, longitude: 101.14 },
    },
    fulfilments: [day],
  };
  const d = plannerOrderDestination(order, day, input.date, 30);
  assert.equal(d.windowStart, "11:20");
  assert.equal(d.windowEnd, "11:20");
  for (const changes of [
    { groupDelivery: {} },
    { fulfilmentStatus: "Cancelled" },
    { fulfilmentCompletion: { day: true } },
    { delivery: { ...order.delivery, providerOrder: { orderId: "booked" } } },
  ])
    assert.throws(() =>
      plannerOrderDestination({ ...order, ...changes }, day, input.date, 30),
    );
});
const harness = () => {
  const data = new Map([
    [
      "stores/store",
      {
        country: "MY",
        workspaceId: "workspace",
        delivery: {
          provider: "lalamove",
          market: "MY",
          environment: "sandbox",
          serviceType: "MOTORCYCLE",
          pickup: { address: "Kitchen", latitude: 4.63, longitude: 101.14 },
          fixedDeliveryBuffer: {
            enabled: true,
            amountMinor: 200,
            maximumExtraCostMinor: 500,
          },
        },
      },
    ],
    [
      "workspaces/workspace",
      {
        ownerId: "owner",
        subscriptionPlan: "business",
        subscriptionStatus: "active",
      },
    ],
  ]);
  const ref = (path) => ({
    id: path.split("/").at(-1),
    path,
    async get() {
      return {
        id: this.id,
        ref: this,
        exists: data.has(path),
        data: () => data.get(path),
      };
    },
  });
  const db = {
    collection: (path) => ({ doc: (key) => ref(`${path}/${key}`) }),
    runTransaction: (fn) =>
      fn({ get: (r) => r.get(), set: (r, v) => data.set(r.path, v) }),
  };
  const requests = [];
  const provider = {
    environment: "sandbox",
    async getCityInfo() { return [{name:"Test city",services:[{key:"MOTORCYCLE"},{key:"CAR"}]}]; },
    async createQuote(request) {
      requests.push(request);
      const stops = request.data.isRouteOptimized
        ? [request.data.stops[0], ...request.data.stops.slice(1).reverse()]
        : request.data.stops;
      return {
        quotationId: `q-${requests.length}`,
        scheduleAt: request.data.scheduleAt,
        serviceType: "MOTORCYCLE",
        priceBreakdown: {
          total: stops.length === 2 ? "10.00" : "12.00",
          currency: "MYR",
        },
        stops,
        expiresAt: "2026-11-28T00:05:00Z",
        isRouteOptimized: request.data.isRouteOptimized,
      };
    },
  };
  return {
    data,
    requests,
    args: {
      db,
      uid: "owner",
      storeId: "store",
      workspaceId: "workspace",
      projectId: "misechef-beta-fa4bf",
      input,
      provider,
      clock: () => now,
      resolvePlace: async (id) => (id === "place-a" ? a : b),
    },
  };
};
test("comparison obtains individual and incremental manual/optimized quotes, no order or payment writes", async () => {
  const h = harness(),
    r = await compareSmartDelivery(h.args);
  assert.equal(h.requests.length, 4);
  assert.equal(r.routes.length, 2);
  assert.equal(r.routes[1].manual.bufferMinor, 200);
  assert.deepEqual(r.routes[1].optimized.sequence, ["b", "a"]);
  assert.equal(r.routes[1].manual.recommended, true);
  assert.equal(
    r.routes[1].manual.allocations.reduce((a, b) => a + b, 0),
    1400,
  );
  assert.deepEqual(
    [...h.data.keys()].filter((k) => !k.startsWith("groupDeliveryRateLimits")),
    ["stores/store", "workspaces/workspace"],
  );
});
test("policy explanation distinguishes missing, disabled, vehicle-specific and configured values without changing fees", async () => {
  for (const [status, policy, vehicle] of [
    ["missing", undefined, "MOTORCYCLE"],
    [
      "disabled",
      { enabled: false, amountMinor: 321, maximumExtraCostMinor: 987 },
      "MOTORCYCLE",
    ],
    [
      "vehicle_not_applicable",
      { enabled: true, amountMinor: 321, maximumExtraCostMinor: 987 },
      "CAR",
    ],
    [
      "invalid",
      { enabled: true, amountMinor: -1, maximumExtraCostMinor: 987 },
      "MOTORCYCLE",
    ],
    [
      "applied",
      { enabled: true, amountMinor: 321, maximumExtraCostMinor: 987 },
      "MOTORCYCLE",
    ],
  ]) {
    const h = harness(),
      delivery = h.data.get("stores/store").delivery;
    delivery.fixedDeliveryBuffer = policy;
    delivery.serviceType = vehicle;
    const original = h.args.provider.createQuote;
    h.args.provider.createQuote = async (request) => ({
      ...(await original(request)),
      serviceType: request.data.serviceType,
    });
    const r = await compareSmartDelivery(h.args);
    assert.equal(r.pricingPolicy.status, status);
    assert.equal(
      r.routes[1].manual.bufferMinor,
      status === "applied" ? 321 : 0,
    );
    assert.equal(
      r.routes[1].manual.maximumExtraCostMinor,
      status === "applied" ? 987 : 0,
    );
    assert.equal(r.routes[1].manual.feeMinor, 1200);
    assert.equal(
      r.routes[1].manual.totalMinor,
      status === "applied" ? 1521 : 1200,
    );
  }
});
test("authorization, Production, provider errors and rate budget fail closed before recommendations", async () => {
  for (const change of [
    { uid: "other" },
    { projectId: "misechef-fa4bf" },
    { provider: { environment: "production" } },
  ]) {
    const h = harness();
    await assert.rejects(compareSmartDelivery({ ...h.args, ...change }));
    assert.equal(h.requests.length, 0);
  }
  const h = harness();
  h.data.set("groupDeliveryRateLimits/smart-delivery-provider", {
    windowStart: now.getTime(),
    count: 28,
  });
  await assert.rejects(compareSmartDelivery(h.args), /budget/);
  assert.equal(h.requests.length, 0);
  const failed = harness();
  failed.args.provider.createQuote = async () => {
    throw new Error("Provider unavailable");
  };
  await assert.rejects(
    compareSmartDelivery(failed.args),
    /Provider unavailable/,
  );
});
test("provider expiry, pickup substitution and changed route destinations are rejected", async () => {
  for (const patch of [
    { scheduleAt: "2026-11-30T04:00:00Z" },
    { expiresAt: now.toISOString() },
    { stops: [] },
    { serviceType: "CAR" },
    { priceBreakdown: { currency: "USD", total: "10" } },
  ]) {
    const h = harness(),
      original = h.args.provider.createQuote;
    h.args.provider.createQuote = async (r) => ({
      ...(await original(r)),
      ...patch,
    });
    await assert.rejects(compareSmartDelivery(h.args));
  }
});

test("saved versioned trip identity rejects duplicate stops before requesting provider quotes", async () => {
  const h = harness();
  const day = { id: "day-a", tripId: "trip_v1_shared", method: "delivery", date: input.date, time: "11:10" };
  const order = { id: "order", storeId: "store", workspaceId: "workspace", delivery: { recipient: { address: "A", latitude: a.latitude, longitude: a.longitude } }, fulfilments: [day, { ...day, id: "day-b" }] };
  h.data.set("storeOrders/order", order);
  const destinations = order.fulfilments.map(f => plannerOrderDestination(order, f, input.date, 30));
  assert.equal(destinations[0].id, destinations[1].id);
  await assert.rejects(compareSmartDelivery({ ...h.args, input: { ...input, destinations } }), /Duplicate destinations/);
  assert.equal(h.requests.length, 0);
  const separate = plannerOrderDestination(order, { ...day, tripId: "trip_v1_explicit_session" }, input.date, 30);
  assert.notEqual(separate.id, destinations[0].id);
});

test("Manager is authorized; non-manager, inactive and mismatched memberships cannot quote", async () => {
  for (const [role, status, workspaceId, allowed] of [
    ["Manager", "Active", "workspace", true],
    ["Owner", "Active", "workspace", true],
    ["Member", "Active", "workspace", false],
    ["Manager", "Inactive", "workspace", false],
    ["Manager", "Active", "another", false],
  ]) {
    const h = harness();
    h.args.uid = "staff";
    h.data.set("workspaceMembers/workspace_staff", { userId: "staff", workspaceId, role, status });
    if (allowed) assert.equal((await compareSmartDelivery(h.args)).routes.length, 2);
    else {
      await assert.rejects(compareSmartDelivery(h.args), /Owner or Manager/);
      assert.equal(h.requests.length, 0);
    }
  }
});

test("optimized sequence respects each window and cannot recommend an infeasible reordered route", async () => {
  const h = harness();
  const result = await compareSmartDelivery({ ...h.args, input: { ...input, destinations: [{ ...a, windowEnd: "11:15" }, b] } });
  assert.equal(result.routes[1].manual.recommended, true);
  assert.equal(result.routes[1].optimized.timing.feasible, false);
  assert.equal(result.routes[1].optimized.recommended, false);
  assert.deepEqual(result.draft.destinations.map(d => [d.windowStart, d.windowEnd]), [["11:00", "11:15"], ["11:00", "11:30"]]);
});

test("saved confirmed windows and mid-quotation order or policy changes fail closed", async () => {
  const savedHarness = () => {
    const h = harness();
    const day = { id: "day", tripId: "trip_v1_saved", method: "delivery", date: input.date, time: "11:10" };
    const order = { id: "order", storeId: "store", workspaceId: "workspace", delivery: { recipient: { address: "A", latitude: a.latitude, longitude: a.longitude } }, fulfilments: [day] };
    h.data.set("storeOrders/order", order);
    h.args.input = { ...input, destinations: [plannerOrderDestination(order, day, input.date, 30)] };
    return h;
  };
  const changedWindow = savedHarness();
  changedWindow.args.input.destinations[0].windowEnd = "11:30";
  await assert.rejects(compareSmartDelivery(changedWindow.args), /times cannot be changed/);
  assert.equal(changedWindow.requests.length, 0);
  for (const source of ["order", "policy"]) {
    const h = savedHarness();
    const original = h.args.provider.createQuote;
    h.args.provider.createQuote = async request => {
      const raw = await original(request);
      // Replace rather than mutate: the initial snapshot must remain immutable.
      if (source === "order") h.data.set("storeOrders/order", { ...h.data.get("storeOrders/order"), revision: 2 });
      else h.data.set("stores/store", { ...h.data.get("stores/store"), delivery: { ...h.data.get("stores/store").delivery, serviceType: "CAR" } });
      return raw;
    };
    await assert.rejects(compareSmartDelivery(h.args), /changed.*quot|configuration changed/);
  }
});

test("comparison expiring during the provider batch is rejected and zero-subsidy rounding conserves every sen", async () => {
  const h = harness();
  let elapsed = 0;
  h.args.clock = () => new Date(now.getTime() + elapsed);
  const original = h.args.provider.createQuote;
  h.args.provider.createQuote = async request => {
    const raw = await original(request);
    elapsed = h.requests.length === 4 ? 296000 : 0;
    return raw;
  };
  await assert.rejects(compareSmartDelivery(h.args), /expired while quoting/);
  for (const fees of [[430, 500], [1, 2, 4], [999, 1001, 2003]]) {
    const route = Math.floor(fees.reduce((a, b) => a + b, 0) / 2);
    const preview = allocatePlannerFees(fees, route, 3);
    assert.equal(preview.allocations.reduce((a, b) => a + b, 0), route + 3);
    assert.equal(preview.merchantExposureMinor, 0);
    assert.ok(preview.allocations.every(n => Number.isSafeInteger(n) && n >= 0));
  }
});

 test("saved selector excludes ambiguous duplicate trip records instead of choosing a confirmed time", async () => {
  const h = harness();
  const day = { id: "day-a", tripId: "trip_v1_shared", method: "delivery", date: input.date, time: "11:10" };
  const order = { storeId: "store", workspaceId: "workspace", delivery: { recipient: { address: "A", latitude: a.latitude, longitude: a.longitude } }, fulfilments: [day, { ...day, id: "day-b", time: "11:11" }, { ...day, id: "separate", tripId: "trip_v1_explicit" }] };
  const collection = h.args.db.collection;
  h.args.db.collection = path => path !== "storeOrders" ? collection(path) : { where: () => ({ limit: () => ({ get: async () => ({ size: 1, docs: [{ id: "order", data: () => order }] }) }) }) };
  const result = await loadPlannerOrders({ ...h.args, date: input.date });
  assert.deepEqual(result.destinations.map(d => d.id), ["order_trip_v1_explicit"]);
  assert.equal(result.destinations[0].confirmedTime, "11:10");
});

test("quotation coordinates reuse checkout precision normalization without changing selected pins", async () => {
  const h = harness();
  h.args.resolvePlace = async () => ({ ...a, latitude: 3.2307571999999998 });
  h.args.input = { ...input, destinations: [a] };
  const result = await compareSmartDelivery(h.args);
  assert.equal(h.requests[0].data.stops[1].coordinates.lat, "3.230757199999999");
  assert.equal(result.draft.destinations[0].latitude, 3.2307571999999998);
  assert.ok(result.draft.destinations[0].kitchenDistanceKm > 100);
  assert.equal(h.requests[0].data.sender, undefined);
  assert.equal(h.requests[0].data.recipients, undefined);
});

test("preflight enforces Store delivery distance and provider vehicle metadata independently from grouping", async () => {
  for (const kind of ["distance", "vehicle", "coordinates", "metadata"]) {
    const h = harness();
    if (kind === "distance") h.data.get("stores/store").delivery.fulfilment = { preOrder: { maximumDistanceKm: 0.1 } };
    if (kind === "vehicle") h.args.provider.getCityInfo = async () => [{ services: [{key:"VAN"}] }];
    if (kind === "coordinates") h.args.resolvePlace = async () => ({...a, latitude: 91});
    if (kind === "metadata") h.args.provider.getCityInfo = async () => [];
    await assert.rejects(compareSmartDelivery(h.args));
    assert.equal(h.requests.length, 0);
  }
  const h = harness();
  h.args.input = { ...input, limits: {...SMART_DEFAULTS,distanceKm:0.1}, destinations:[a] };
  assert.equal((await compareSmartDelivery(h.args)).routes.length,1);
  assert.ok((await compareSmartDelivery(h.args)).draft.destinations[0].kitchenDistanceKm > 0.1);
});

test("same-day future, future-day and saved exact-time destinations retain schedule semantics", async () => {
  for (const date of ["2026-11-28", "2026-11-30"]) {
    const h = harness();
    h.args.input = { ...input, date, destinations:[a] };
    const r = await compareSmartDelivery(h.args);
    assert.equal(r.individual.length,1);
    assert.equal(h.requests[0].data.scheduleAt,`${date}T03:00:00.000Z`);
  }
  const h = harness();
  const day={id:"day",tripId:"trip_saved",method:"delivery",date:input.date,time:"11:10"};
  const order={id:"order",storeId:"store",workspaceId:"workspace",fulfilments:[day],delivery:{recipient:{address:"Public A",latitude:a.latitude,longitude:a.longitude}}};
  h.data.set("storeOrders/order",order);
  h.args.input={...input,destinations:[plannerOrderDestination(order,day,input.date,30)]};
  const r=await compareSmartDelivery(h.args);
  assert.equal(r.draft.destinations[0].windowEnd,"11:10");
  assert.equal(r.individual[0].timing.feasible,true);
  assert.ok(r.draft.destinations[0].kitchenDistanceKm > 0);
});

 test("comparison ignores client formatted-address and distance metadata after resolving the Place", async () => {
 const h=harness();h.args.input={...input,destinations:[{...a,formattedAddress:"Untrusted label",kitchenDistanceKm:0}]};
 const r=await compareSmartDelivery(h.args);
 assert.equal(r.draft.destinations[0].address,"A");
 assert.ok(r.draft.destinations[0].kitchenDistanceKm>0);
 assert.equal(h.requests[0].data.stops[1].address,"A");
});

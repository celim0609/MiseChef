import test from "node:test";
import assert from "node:assert/strict";
import {
  recommendSmartDelivery,
  checkSmartDeliveryRecommendations,
  generateRecommendationCandidates,
  RECOMMENDATION_BOUNDS,
} from "./smartDeliveryRecommendations.js";
import { SMART_DEFAULTS } from "./smartDeliveryPlanner.js";
import { deliveryDistanceKm } from "./storeDeliveryPricing.js";
const now = new Date("2026-11-29T00:00:00Z");
const input = {
  date: "2026-11-30",
  pickupTime: "11:00",
  windowStart: "11:00",
  windowEnd: "14:00",
  limits: SMART_DEFAULTS,
};
const time = (n) => `11:${String(n).padStart(2, "0")}`;
const destination = (i) => ({
  id: `d${i}`,
  label: `D${i}`,
  address: `Public address ${i}`,
  latitude: 4.64 + i * 0.001,
  longitude: 101.14,
  windowStart: "11:00",
  windowEnd: "12:30",
});
const harness = (count = 5) => {
  const data = new Map([
    [
      "stores/store",
      {
        id: "store",
        country: "MY",
        workspaceId: "workspace",
        delivery: {
          provider: "lalamove",
          environment: "sandbox",
          market: "MY",
          serviceType: "MOTORCYCLE",
          pickup: { address: "Kitchen", latitude: 4.63, longitude: 101.14 },
          fulfilment: { preOrder: { maximumDistanceKm: 20 } },
          fixedDeliveryBuffer: {
            enabled: true,
            amountMinor: 321,
            maximumExtraCostMinor: 987,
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
  for (let i = 0; i < count; i++)
    data.set(`storeOrders/o${i}`, {
      id: `o${i}`,
      orderNumber: `QA-${i}`,
      storeId: "store",
      workspaceId: "workspace",
      payment: { status: "paid", amountMinor: 5000 },
      fulfilments: [
        {
          id: "day",
          tripId: `trip-${i}`,
          date: input.date,
          time: time(10 + 12 * i),
          method: "delivery",
          deliveryArrangement: "store",
          destination: {
            formattedAddress: destination(i).address,
            latitude: destination(i).latitude,
            longitude: 101.14,
          },
        },
      ],
    });
  let reads = 0;
  const writes = [],
    requests = [];
  const ref = (path) => ({
    id: path.split("/").at(-1),
    path,
    async get() {
      reads++;
      return {
        id: this.id,
        ref: this,
        exists: data.has(path),
        data: () => data.get(path),
      };
    },
  });
  const db = {
    collection: (path) => ({
      doc: (id) => ref(`${path}/${id}`),
      where: (field, op, value) => {
        assert.equal(path, "storeOrders");
        assert.equal(field, "storeId");
        assert.equal(op, "==");
        return {
          limit: (limit) => {
            assert.equal(limit, 101);
            return {
              get: async () => {
                reads++;
                const docs = [...data.entries()]
                  .filter(
                    ([k, v]) =>
                      k.startsWith("storeOrders/") && v.storeId === value,
                  )
                  .slice(0, limit)
                  .map(([k]) => ({
                    id: k.split("/").at(-1),
                    data: () => data.get(k),
                  }));
                return { docs, size: docs.length };
              },
            };
          },
        };
      },
    }),
    runTransaction: (fn) =>
      fn({
        get: (r) => r.get(),
        set: (r, v) => {
          data.set(r.path, v);
          writes.push(r.path);
        },
      }),
  };
  const provider = {
    environment: "sandbox",
    getCityInfo: async () => [{ services: [{ key: "MOTORCYCLE" }] }],
    createQuote: async ({ data: q }) => {
      requests.push(q);
      return {
        quotationId: `q${requests.length}`,
        scheduleAt: q.scheduleAt,
        serviceType: q.serviceType,
        priceBreakdown: {
          total:
            q.stops.length === 2 ? "10" : String(12 + 2 * (q.stops.length - 3)),
          currency: "MYR",
        },
        stops: q.isRouteOptimized
          ? [q.stops[0], ...q.stops.slice(1).reverse()]
          : q.stops,
        isRouteOptimized: q.isRouteOptimized,
        expiresAt: "2026-11-29T00:05:00Z",
      };
    },
  };
  return {
    data,
    writes,
    requests,
    get reads() {
      return reads;
    },
    args: {
      db,
      uid: "owner",
      storeId: "store",
      workspaceId: "workspace",
      projectId: "misechef-beta-fa4bf",
      input,
      provider,
      clock: () => now,
    },
  };
};
test("two through five saved destinations use real comparison pricing, one configured buffer, conserved allocations and zero financial writes", async () => {
  for (let n = 2; n <= 5; n++) {
    const h = harness(n),
      before = JSON.stringify(
        [...h.data].filter(([k]) => !k.startsWith("groupDeliveryRateLimits")),
      );
    const r = await recommendSmartDelivery(h.args);
    assert.ok(r.groups.some((g) => g.count === n));
    for (const g of r.groups) {
      assert.ok(g.count >= 2 && g.count <= 5);
      const route = g.comparison.routes.find((r) => r.count === g.count),
        q = g.kind === "manual" ? route.manual : route.optimized;
      assert.equal(q.bufferMinor, 321);
      assert.equal(q.maximumExtraCostMinor, 987);
      assert.equal(
        q.allocations.reduce((a, b) => a + b, 0),
        q.feeMinor + 321,
      );
      assert.equal(q.merchantExposureMinor, 0);
      assert.ok(q.savingsMinor > 0);
      assert.equal(q.timing.feasible, true);
    }
    assert.ok(h.requests.length <= 26);
    assert.ok(r.shortlisted <= 2);
    assert.ok(h.writes.every((k) => k.startsWith("groupDeliveryRateLimits")));
    assert.equal(
      JSON.stringify(
        [...h.data].filter(([k]) => !k.startsWith("groupDeliveryRateLimits")),
      ),
      before,
    );
    assert.deepEqual(
      [...r.groups]
        .sort(
          (a, b) =>
            b.savingsMinor - a.savingsMinor ||
            a.durationMinutes - b.durationMinutes,
        )
        .map((g) => g.id),
      r.groups.map((g) => g.id),
    );
  }
});
test("overlapping and identical broad windows are compatible; incompatible exact windows and explicit sessions reject without silent changes", () => {
  const broad = [destination(0), destination(1)];
  assert.ok(generateRecommendationCandidates(broad, input).candidates.length);
  const exact = broad.map((d) => ({
    ...d,
    windowStart: "11:10",
    windowEnd: "11:10",
  }));
  const r = generateRecommendationCandidates(exact, input);
  assert.equal(r.candidates.length, 0);
  assert.match(r.rejected[0].reason, /unchanged customer windows/);
  const mixed = generateRecommendationCandidates(
    [
      { ...broad[0], deliverySession: "lunch" },
      { ...broad[1], deliverySession: "dinner" },
    ],
    input,
  );
  assert.equal(mixed.candidates.length, 0);
  assert.match(mixed.rejected[0].reason, /sessions differ/);
  assert.deepEqual(
    exact.map((d) => d.windowEnd),
    ["11:10", "11:10"],
  );
});
test("duplicate addresses, trip identities and invalid coordinates fail closed; unit identities remain distinct", async () => {
  const d = destination(0);
  for (const second of [
    { ...d, id: "other" },
    { ...destination(1), id: d.id },
  ])
    assert.match(
      generateRecommendationCandidates([d, second], input).rejected[0].reason,
      /Duplicate/,
    );
  assert.equal(
    generateRecommendationCandidates(
      [d, { ...d, id: "unit-b", address: "Public address 0, Unit B" }],
      input,
    ).candidates.length,
    1,
  );
  assert.match(
    generateRecommendationCandidates(
      [d, { ...destination(1), latitude: 91 }],
      input,
    ).rejected[0].reason,
    /Invalid coordinates/,
  );
  const h = harness(2),
    order = h.data.get("storeOrders/o0");
  h.data.set("storeOrders/o0", {
    ...order,
    fulfilments: [
      ...order.fulfilments,
      { ...order.fulfilments[0], id: "duplicate" },
    ],
  });
  const r = await recommendSmartDelivery(h.args);
  assert.equal(r.groups.length, 0);
  assert.ok(r.rejected.some((r) => r.reason.includes("Ambiguous duplicate")));
  assert.equal(h.requests.length, 0);
});
test("Store radius applies before grouping; pairwise exact boundary is independent and configurable", async () => {
  const a = destination(0),
    b = destination(1),
    km = deliveryDistanceKm(a, b);
  assert.ok(
    generateRecommendationCandidates([a, b], {
      ...input,
      limits: { ...SMART_DEFAULTS, distanceKm: km },
    }).candidates.length,
  );
  assert.equal(
    generateRecommendationCandidates([a, b], {
      ...input,
      limits: { ...SMART_DEFAULTS, distanceKm: 0.1 },
    }).candidates.length,
    0,
  );
  const h = harness(2);
  h.data.get("stores/store").delivery.fulfilment.preOrder.maximumDistanceKm =
    0.1;
  const r = await recommendSmartDelivery(h.args);
  assert.equal(r.groups.length, 0);
  assert.equal(h.requests.length, 0);
  assert.ok(
    r.rejected.every((r) => r.reason.includes("maximum delivery distance")),
  );
});
test("bounded generation and provider budget never become an exhaustive API search", async () => {
  const pool = Array.from({ length: 24 }, (_, i) => ({
    ...destination(i),
    latitude: 4.64 + i * 0.00001,
  }));
  const g = generateRecommendationCandidates(pool, input);
  assert.equal(g.examined, 200);
  assert.equal(g.truncated, true);
  assert.ok(g.rejected.length <= 40);
  const h = harness(5);
  h.data.set("groupDeliveryRateLimits/smart-delivery-provider", {
    windowStart: now.getTime(),
    count: 27,
  });
  const r = await recommendSmartDelivery(h.args);
  assert.equal(h.requests.length, 0);
  assert.equal(r.groups.length, 0);
  assert.equal(r.truncated, true);
  assert.ok(r.rejected.some((r) => r.reason.includes("budget reached")));
  assert.equal(RECOMMENDATION_BOUNDS.quotations, 26);
});
test("negative savings, provider service area failure and expired quotes produce rejection evidence", async () => {
  for (const type of ["cost", "coverage", "expiry"]) {
    const h = harness(2),
      original = h.args.provider.createQuote;
    h.args.provider.createQuote = async (req) => {
      if (type === "coverage")
        throw Object.assign(Error("Outside provider service area."), {
          code: "invalid-argument",
        });
      const q = await original(req);
      return {
        ...q,
        ...(type === "cost" && req.data.stops.length > 2
          ? { priceBreakdown: { total: "30", currency: "MYR" } }
          : {}),
        ...(type === "expiry" ? { expiresAt: now.toISOString() } : {}),
      };
    };
    const r = await recommendSmartDelivery(h.args);
    assert.equal(r.groups.length, 0);
    assert.ok(r.rejected.length);
    assert.ok(
      r.rejected.some((r) => /saving|service area|expired/.test(r.reason)),
    );
  }
});
test("stale source, Store pricing and deleted fulfilments invalidate recommendations and in-flight changes fail closed", async () => {
  const h = harness(2),
    r = await recommendSmartDelivery(h.args);
  assert.equal(
    (
      await checkSmartDeliveryRecommendations({
        ...h.args,
        fingerprint: r.fingerprint,
      })
    ).current,
    true,
  );
  for (const change of ["order", "pricing"]) {
    const copy = harness(2),
      first = await recommendSmartDelivery(copy.args);
    if (change === "order") copy.data.delete("storeOrders/o0");
    else
      copy.data.get("stores/store").delivery.fixedDeliveryBuffer.amountMinor =
        999;
    assert.equal(
      (
        await checkSmartDeliveryRecommendations({
          ...copy.args,
          fingerprint: first.fingerprint,
        })
      ).current,
      false,
    );
  }
  const changed = harness(2),
    original = changed.args.provider.createQuote;
  changed.args.provider.createQuote = async (req) => {
    const q = await original(req);
    const o = changed.data.get("storeOrders/o0");
    changed.data.set("storeOrders/o0", { ...o, note: "changed" });
    return q;
  };
  await assert.rejects(
    recommendSmartDelivery(changed.args),
    /changed while recommending/,
  );
});
test("Owner/Manager allowed; other users, foreign workspaces and Production rejected before provider calls", async () => {
  const manager = harness(2);
  manager.args.uid = "staff";
  manager.data.set("workspaceMembers/workspace_staff", {
    userId: "staff",
    workspaceId: "workspace",
    status: "Active",
    role: "Manager",
  });
  assert.ok((await recommendSmartDelivery(manager.args)).groups.length);
  for (const patch of [
    { uid: "other" },
    { projectId: "misechef-fa4bf" },
    { workspaceId: "foreign" },
      { provider: { environment: "production" } },
  ]) {
    const h = harness(2);
    await assert.rejects(recommendSmartDelivery({ ...h.args, ...patch }));
    assert.equal(h.requests.length, 0);
    if (patch.projectId) assert.equal(h.reads, 0);
  }
  const h = harness(2);
  h.data.set("storeOrders/foreign", {
    ...h.data.get("storeOrders/o0"),
    workspaceId: "foreign",
  });
  assert.equal((await recommendSmartDelivery(h.args)).eligibleDestinations, 2);
});
test("date/window selection excludes incompatible dates, time ranges, inactive, customer-arranged and booked deliveries", async () => {
  const h = harness(2),
    base = h.data.get("storeOrders/o0");
  for (const [i, patch] of [
    { fulfilments: [{ ...base.fulfilments[0], date: "2026-12-01" }] },
    { fulfilments: [{ ...base.fulfilments[0], time: "18:00" }] },
    { payment: { status: "refunded" } },
    {
      fulfilments: [
        { ...base.fulfilments[0], deliveryArrangement: "customer" },
      ],
    },
    { delivery: { providerOrder: { orderId: "booked" } } },
  ].entries())
    h.data.set(`storeOrders/skip${i}`, { ...base, ...patch });
  const r = await recommendSmartDelivery(h.args);
  assert.equal(r.eligibleDestinations, 2);
  assert.ok(r.rejected.length >= 3);
});

test('default two-kilometre pairwise boundary and configured kitchen radius include the exact boundary only',async()=>{
 const a=destination(0),b={...destination(1),latitude:a.latitude+(2/6371)*180/Math.PI};
 assert.ok(Math.abs(deliveryDistanceKm(a,b)-2)<1e-8);
 assert.equal(generateRecommendationCandidates([a,b],input).candidates.length,1);
 assert.equal(generateRecommendationCandidates([a,{...b,latitude:b.latitude+0.00001}],input).candidates.length,0);
 const h=harness(2),pickup=h.data.get('stores/store').delivery.pickup;
 const edge={latitude:destination(1).latitude,longitude:101.14};
 const radius=deliveryDistanceKm(pickup,edge);
 h.data.get('stores/store').delivery.fulfilment.preOrder.maximumDistanceKm=radius;
 assert.ok((await recommendSmartDelivery(h.args)).groups.length);
 const rejected=harness(2);rejected.data.get('stores/store').delivery.fulfilment.preOrder.maximumDistanceKm=radius-0.000001;
 assert.equal((await recommendSmartDelivery(rejected.args)).groups.length,0);assert.equal(rejected.requests.length,0);
});

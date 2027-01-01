import assert from "node:assert/strict";
import test from "node:test";
import {
  allocateMinor,
  destinationKey,
  validateLunchConfig,
  priceLunchCart,
  lunchDailyState,
  allocateLunchDay,
} from "./lunchGroupDelivery.js";
import {
  fixtureData,
  fixtureConfig,
  fixturePlaces,
} from "../scripts/lunch-group-preview/fixture.mjs";
import { getWeeklyDates } from "./storeWeeklyMealPlan.js";
const data = fixtureData(),
  config = { ...fixtureConfig(data), location: fixturePlaces.office };
test("minor allocations are exact, deterministic and reject unsafe money", () => {
  assert.deepEqual(allocateMinor(1001, ["c", "a", "b"]), {
    a: 334,
    b: 334,
    c: 333,
  });
  for (let amount = 0; amount < 300; amount++)
    assert.equal(
      Object.values(allocateMinor(amount, ["a", "b", "c"])).reduce(
        (n, v) => n + v,
        0,
      ),
      amount,
    );
  assert.throws(() => allocateMinor(1.1, ["a"]));
  assert.throws(() => allocateMinor(Number.MAX_SAFE_INTEGER + 1, ["a"]));
  assert.throws(() => allocateMinor(1, ["a", "a"]));
});
test("destination identity normalizes unit labels but never merges separate units", () => {
  assert.equal(
    destinationKey({ ...fixturePlaces.home, unit: " A  01 " }),
    destinationKey({ ...fixturePlaces.home, unit: "a 01" }),
  );
  assert.notEqual(
    destinationKey({ ...fixturePlaces.home, unit: "a" }),
    destinationKey({ ...fixturePlaces.home, unit: "b" }),
  );
  assert.throws(() =>
    destinationKey({
      latitude: "4",
      longitude: 101,
      formattedAddress: "client pin",
    }),
  );
});
test("compact configuration validates date, deadlines, radius, units and same-address thresholds", () => {
  assert.equal(validateLunchConfig(config).name, config.name);
  for (const change of [
    {
      mode: "same_address",
      freeDelivery: { enabled: true, countBy: "addresses", threshold: 10 },
    },
    { dates: ["2027-02-30"] },
    { paymentDeadline: config.cutoff },
    { radiusKm: 0, mode: "nearby" },
    { maxSubsidyMinor: -1 },
    { capacity: 0 },
    { duration: "week" },
    { window: { start: "13:00", end: "11:00" } },
  ])
    assert.throws(() => validateLunchConfig({ ...config, ...change }));
});
test("existing lunch options change subtotal and never increase main portions", () => {
  const p = priceLunchCart({
    ...data,
    config,
    selections: [
      {
        productId: "lunch-chicken",
        quantity: 2,
        selectedOptions: [
          { groupId: "lunch-extras", optionId: "rice", quantity: 2 },
          { groupId: "lunch-extras", optionId: "egg" },
        ],
      },
    ],
  });
  assert.equal(p.mealMinor, 3380);
  assert.equal(p.days[config.dates[0]].portions, 2);
  assert.throws(() =>
    priceLunchCart({
      ...data,
      config,
      selections: [{ productId: "drink", quantity: 10 }],
    }),
  );
  assert.throws(() =>
    priceLunchCart({
      ...data,
      config,
      selections: [{ productId: "lunch-chicken", quantity: 1.5 }],
    }),
  );
});
test("five-day package uses existing discounted price and contributes separately to five dates", () => {
  const dates = getWeeklyDates(config.dates[0]);
  const p = priceLunchCart({
    ...data,
    config: { ...config, duration: "week", dates },
    selections: [
      {
        productId: "weekly-lunch",
        quantity: 2,
        healthyLunchWeekMonday: dates[0],
        selectedMealOptions: [
          { serviceDate: dates[2], optionGroupId: "extras", optionId: "egg" },
        ],
      },
    ],
  });
  assert.equal(p.mealMinor, 11400);
  assert.equal(Object.keys(p.days).length, 5);
  for (const d of Object.values(p.days)) assert.equal(d.portions, 2);
  assert.equal(p.items[0].weeklyPriceSnapshot.finalWeeklyPrice, 55);
  assert.equal(p.items[0].weeklyPlanSnapshot.meals.length, 5);
});
test("nearby divides by distinct destination, then participants at that destination", () => {
  const day = config.dates[0];
  const make = (uid, address) => ({
    uid,
    status: "pending",
    days: { [day]: { portions: 1 } },
    addresses: { [day]: address },
  });
  const members = [
    make("a", fixturePlaces.home),
    make("b", fixturePlaces.home),
    make("c", fixturePlaces.school),
  ];
  const c = {
    ...config,
    mode: "nearby",
    fixedChargeMinor: null,
    freeDelivery: { enabled: false, countBy: "addresses", threshold: 3 },
  };
  const state = lunchDailyState(c, members, day);
  assert.equal(state.addresses, 2);
  assert.equal(state.progress, 2);
  const result = allocateLunchDay(c, state, { feeMinor: 1001 });
  assert.equal(result.fees.a + result.fees.b, 501);
  assert.equal(result.fees.c, 500);
  assert.equal(
    Object.values(result.fees).reduce((n, v) => n + v, 0),
    1001,
  );
});
test("same address splits by separate orders; fixed customer cost is independent of provider", () => {
  const day = config.dates[0],
    members = ["a", "b", "c"].map((uid) => ({
      uid,
      status: "pending",
      days: { [day]: { portions: 4 } },
      addresses: { [day]: fixturePlaces.office },
    }));
  const c = {
    ...config,
    freeDelivery: { enabled: false, countBy: "meals", threshold: 10 },
    fixedChargeMinor: 300,
  };
  const state = lunchDailyState(c, members, day);
  assert.equal(state.addresses, 1);
  assert.deepEqual(allocateLunchDay(c, state, { feeMinor: 1001 }).fees, {
    a: 100,
    b: 100,
    c: 100,
  });
  assert.equal(
    allocateLunchDay(c, state, { feeMinor: 1001 }).subsidyMinor,
    701,
  );
  const free = allocateLunchDay(
    { ...c, freeDelivery: { ...c.freeDelivery, enabled: true } },
    state,
    { feeMinor: 1001 },
  );
  assert.equal(free.customerMinor, 0);
  assert.equal(free.subsidyMinor, 1001);
});
test("each weekly date has independent free-delivery progress and paid totals", () => {
  const dates = getWeeklyDates(config.dates[0]);
  const members = [
    {
      uid: "a",
      status: "paid",
      days: { [dates[0]]: { portions: 10 }, [dates[1]]: { portions: 1 } },
      addresses: {
        [dates[0]]: fixturePlaces.office,
        [dates[1]]: fixturePlaces.office,
      },
    },
  ];
  assert.equal(lunchDailyState(config, members, dates[0]).progress, 10);
  assert.equal(lunchDailyState(config, members, dates[1]).progress, 1);
  assert.equal(lunchDailyState(config, members, dates[1]).paidPortions, 1);
});

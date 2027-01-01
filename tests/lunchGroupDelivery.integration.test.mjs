import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../functions/package.json", import.meta.url),
);
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
import * as lunch from "../functions/lunchGroupDelivery.js";
import { lunchGroupOperation } from "../functions/lunchGroupCall.js";
import {
  seedFixture,
  fixtureConfig,
  fixturePlaces,
  fixtureStoreId,
  fakeProvider,
  fixtureQr,
} from "../scripts/lunch-group-preview/fixture.mjs";
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ""))
  throw new Error(
    "Integration tests require a loopback Firestore emulator. Live projects are prohibited.",
  );
initializeApp({ projectId: `demo-misechef-lunch-tests-${Date.now()}` });
const db = getFirestore();
const data = await seedFixture(db);
const resolvePlace = async (id) => {
  if (!fixturePlaces[id]) throw Error("Unknown fixture place");
  return fixturePlaces[id];
};
const bucket = {
  file() {
    return {
      async save() {},
      async getSignedUrl() {
        return ["https://example.test/private"];
      },
    };
  },
};
const make = async (changes) =>
  (
    await lunch.createLunchGroup({
      db,
      uid: "owner",
      storeId: fixtureStoreId,
      input: fixtureConfig(data, changes),
      resolvePlace,
    })
  ).groupId;
const args = (groupId, extra = {}) => ({ db, groupId, ...extra });
const join = (groupId, uid = "alice", extra = {}) =>
  lunch.reserveLunchGroup(
    args(groupId, {
      uid,
      verifiedPhone:
        uid === "alice"
          ? "+601100000002"
          : uid === "bob"
            ? "+601100000003"
            : "+601100000004",
      resolvePlace,
      input: {
        requestId: `req-${uid}`,
        name: uid,
        selections: [
          { productId: "lunch-chicken", quantity: 1, selectedOptions: [] },
        ],
        address: { placeId: "home", unit: "" },
        ...extra,
      },
    }),
  );
const quote = (groupId, extra = {}) =>
  lunch.quoteLunchGroup(
    args(groupId, {
      uid: "owner",
      manager: true,
      provider: fakeProvider(),
      ...extra,
    }),
  );
const close = (groupId) =>
  lunch.finalizeLunchCharges(args(groupId, { uid: "owner" }));
const get = (groupId, uid = "alice") =>
  lunch.getLunchGroup(args(groupId, { uid }));
const receipt = (groupId, uid = "alice", image = fixtureQr) =>
  lunch.uploadLunchReceipt(
    args(groupId, { uid, dataUrl: image, fileName: "synthetic.png", bucket }),
  );
const confirm = (
  groupId,
  customerId = "alice",
  transferReference = `transfer-${groupId}-${customerId}`,
) =>
  lunch.confirmLunchPayment(
    args(groupId, {
      uid: "owner",
      customerId,
      transferReference,
      fundsReceived: true,
    }),
  );
const resetLease = (groupId) =>
  db
    .collection("deliveryGroups")
    .doc(groupId)
    .update({ quoteAfter: "2000-01-01T00:00:00Z" });
test("join is pending only, idempotent, private and creates no order or provider booking", async () => {
  const group = await make();
  const before = (await db.collection("storeOrders").get()).size;
  await join(group);
  assert.equal((await join(group)).duplicate, true);
  const projection = await get(group, "bob");
  assert.equal(projection.mine, null);
  assert.equal(projection.members, undefined);
  assert.equal(JSON.stringify(projection).includes("+601100000002"), false);
  assert.equal((await db.collection("storeOrders").get()).size, before);
  assert.equal((await get(group)).mine.status, "pending");
  await assert.rejects(
    () =>
      lunch.reserveLunchGroup(
        args(group, { uid: "bob", resolvePlace, input: {} }),
      ),
    /Verify your phone/,
  );
});
test("concurrent joins serialize capacity at the shared group document", async () => {
  const group = await make({ capacity: 1 });
  const results = await Promise.allSettled([
    join(group, "alice"),
    join(group, "bob"),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const view = await get(group);
  assert.equal(view.days[0].reserved, 1);
  assert.equal(view.days[0].slots, 0);
});
test("nearby validates server-resolved radius and quotes distinct actual stops", async () => {
  const group = await make({ mode: "nearby" });
  await assert.rejects(
    () => join(group, "alice", { address: { placeId: "far", unit: "" } }),
    /outside/,
  );
  await join(group, "alice");
  await join(group, "bob");
  await join(group, "carol", { address: { placeId: "school", unit: "" } });
  const calls = [];
  await quote(group, { provider: fakeProvider({ calls }) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].data.stops.length, 3);
  await close(group);
  const a = (await get(group, "alice")).mine.financial,
    b = (await get(group, "bob")).mine.financial,
    c = (await get(group, "carol")).mine.financial;
  assert.equal(a.deliveryMinor + b.deliveryMinor + c.deliveryMinor, 1001);
  assert.equal(a.deliveryMinor + b.deliveryMinor, 501);
  assert.equal(c.deliveryMinor, 500);
});
test("stale quotes and changed routes block closure; subsidy cap requires explicit review", async () => {
  const group = await make({
    freeDelivery: { enabled: true, countBy: "meals", threshold: 1 },
    maxSubsidyMinor: 500,
  });
  await join(group);
  await assert.rejects(
    () => quote(group, { provider: fakeProvider({ stale: true }) }),
    /stale/,
  );
  await resetLease(group);
  await quote(group);
  await assert.rejects(() => close(group), /subsidy/);
  assert.equal((await get(group)).mine.financial, null);
  await lunch.reviewLunchException(
    args(group, {
      uid: "owner",
      exceptionAction: "approve_subsidy",
      reason: "Synthetic merchant approval",
      maxSubsidyMinor: 1500,
    }),
  );
  await close(group);
  assert.equal((await get(group)).mine.financial.deliveryMinor, 0);
});
test("closure snapshots immutable totals and requires manual funds confirmation", async () => {
  const group = await make();
  await join(group);
  await join(group, "bob");
  await quote(group);
  await close(group);
  const accepted = (await get(group)).mine.financial;
  assert.equal(accepted.deliveryMinor, 501);
  await assert.rejects(() => confirm(group), /receipt/);
  await receipt(group);
  assert.equal((await get(group)).mine.status, "payment_review");
  await assert.rejects(
    () =>
      lunch.confirmLunchPayment(
        args(group, {
          uid: "alice",
          customerId: "alice",
          fundsReceived: true,
          transferReference: "x",
        }),
      ),
    /Owner or Manager/,
  );
  await assert.rejects(
    () =>
      lunch.confirmLunchPayment(
        args(group, {
          uid: "owner",
          customerId: "alice",
          fundsReceived: false,
          transferReference: "x",
        }),
      ),
    /actual funds/,
  );
  const results = await Promise.all([confirm(group), confirm(group)]);
  assert.equal(new Set(results.map((r) => r.orderId)).size, 1);
  assert.equal(results.filter((r) => r.duplicate).length, 1);
  assert.deepEqual((await get(group)).mine.financial, accepted);
  const order = (
    await db.collection("storeOrders").doc(results[0].orderId).get()
  ).data();
  assert.equal(order.payment.status, "paid");
  assert.equal(order.fulfilmentStatus, "Awaiting Group Reconciliation");
  assert.equal(order.groupDelivery.releasedAt, undefined);
});
test("reused evidence and transfer reference cannot create duplicate paid orders", async () => {
  const group = await make();
  await join(group);
  await quote(group);
  await close(group);
  await receipt(group);
  await assert.rejects(() => confirm(group), /evidence or order already/);
});
test("expiry protects submitted receipts, records no-shows and releases replacement capacity", async () => {
  const now = Date.now();
  const group = await make({
    capacity: 2,
    paymentDeadline: new Date(now + 5 * 60000).toISOString(),
    cutoff: new Date(now + 60000).toISOString(),
    replacementCutoff: new Date(now + 20 * 60000).toISOString(),
  });
  await join(group);
  await join(group, "bob");
  await quote(group);
  await close(group);
  const img =
    "data:image/png;base64," +
    Buffer.from("different synthetic evidence").toString("base64");
  await receipt(group, "alice", img);
  const financial = (await get(group)).mine.financial;
  await lunch.expireLunchReservations(
    args(group, { now: new Date(now + 6 * 60000) }),
  );
  assert.equal((await get(group, "alice")).mine.status, "payment_review");
  assert.equal((await get(group, "bob")).mine.status, "expired");
  const audit = await db
    .collection("deliveryGroups")
    .doc(group)
    .collection("audit")
    .get();
  assert.equal(audit.size, 1);
  await join(group, "carol");
  assert.equal((await get(group, "carol")).mine.status, "pending");
  await resetLease(group);
  await quote(group);
  await close(group);
  assert.deepEqual((await get(group)).mine.financial, financial);
  assert.ok((await get(group, "carol")).mine.financial);
});
test("restriction is manager-authorized, audited and keyed to verified phone across UIDs", async () => {
  const group = await make();
  await join(group);
  await assert.rejects(
    () =>
      lunch.restrictLunchCustomer(
        args(group, {
          uid: "alice",
          customerId: "alice",
          restricted: true,
          reason: "test",
        }),
      ),
    /Owner or Manager/,
  );
  await lunch.restrictLunchCustomer(
    args(group, {
      uid: "owner",
      customerId: "alice",
      restricted: true,
      reason: "Synthetic no-show review",
    }),
  );
  const next = await make();
  await assert.rejects(() => join(next), /Group Delivery access/);
  await lunch.restrictLunchCustomer(
    args(group, {
      uid: "owner",
      customerId: "alice",
      restricted: false,
      reason: "Synthetic unblock",
    }),
  );
  await join(next);
  assert.equal((await get(next)).mine.status, "pending");
});
test("only fully reconciled paid routes release to fulfilment; accepted charges stay unchanged", async () => {
  const group = await make();
  await join(group);
  await quote(group);
  await close(group);
  const image =
    "data:image/png;base64," +
    Buffer.from("unique fulfilment receipt").toString("base64");
  await receipt(group, "alice", image);
  const accepted = (await get(group)).mine.financial;
  const paid = await confirm(group);
  await assert.rejects(
    () =>
      lunch.finalizeLunchDelivery(
        args(group, { uid: "owner", confirmExternalArrangement: false }),
      ),
    /Explicitly/,
  );
  await resetLease(group);
  await quote(group, { provider: fakeProvider({ feeMinor: 2501 }) });
  await lunch.finalizeLunchDelivery(
    args(group, { uid: "owner", confirmExternalArrangement: true }),
  );
  const order = (
    await db.collection("storeOrders").doc(paid.orderId).get()
  ).data();
  assert.equal(order.fulfilmentStatus, "New");
  assert.ok(order.groupDelivery.releasedAt);
  assert.equal(order.delivery.arrangedExternally, true);
  assert.deepEqual((await get(group)).mine.financial, accepted);
  assert.equal((await get(group)).status, "finalized");
});
test("call boundary rejects Production, Shared Beta, identity and scheduler spoofing", async () => {
  const provider = fakeProvider(),
    places = { resolve: resolvePlace };
  for (const projectId of ["misechef-fa4bf", "misechef-beta-fa4bf"])
    await assert.rejects(
      () =>
        lunchGroupOperation({
          db,
          request: {
            auth: { uid: "owner", token: {} },
            data: { action: "list", storeId: fixtureStoreId },
          },
          provider,
          places,
          bucket,
          projectId,
        }),
      /isolated emulator/,
    );
  const group = await make();
  await assert.rejects(
    () =>
      lunchGroupOperation({
        db,
        request: {
          auth: { uid: "alice", token: {} },
          data: {
            action: "close",
            groupId: group,
            uid: "owner",
            scheduled: true,
            manager: true,
          },
        },
        provider,
        places,
        bucket,
        projectId: "demo-misechef-lunch-tests",
      }),
    /Owner or Manager/,
  );
});
test("weekly reservation closes once, pays once, and reconciles five independent dates", async () => {
  const dates = (
    await import("../functions/storeWeeklyMealPlan.js")
  ).getWeeklyDates(fixtureConfig(data).dates[0]);
  const group = await make({
    duration: "week",
    dates,
    freeDelivery: { enabled: true, countBy: "meals", threshold: 2 },
  });
  await join(group, "alice", {
    selections: [
      {
        productId: "weekly-lunch",
        quantity: 1,
        healthyLunchWeekMonday: dates[0],
        selectedMealOptions: [],
      },
    ],
  });
  const calls = [];
  await quote(group, { provider: fakeProvider({ calls, feeMinor: 1001 }) });
  assert.equal(calls.length, 5);
  await close(group);
  const view = await get(group);
  assert.equal(view.mine.financial.mealMinor, 5500);
  assert.equal(view.mine.financial.deliveryMinor, 5005);
  assert.equal(view.mine.financial.totalMinor, 10505);
  for (const day of view.days) {
    assert.equal(day.portions, 1);
    assert.equal(day.reserved, 1);
  }
  const image =
    "data:image/png;base64," +
    Buffer.from("unique weekly receipt").toString("base64");
  await receipt(group, "alice", image);
  const result = await confirm(group);
  const order = (
    await db.collection("storeOrders").doc(result.orderId).get()
  ).data();
  assert.equal(order.items[0].weeklyPlanSnapshot.meals.length, 5);
  await lunch.finalizeLunchDelivery(
    args(group, { uid: "owner", confirmExternalArrangement: true }),
  );
  const released = (
    await db.collection("storeOrders").doc(result.orderId).get()
  ).data();
  assert.equal(released.fulfilments.length, 5);
});
test("provider stop limits create genuine bounded multi-stop trips instead of per-address estimates", async () => {
  const group = await make({
    mode: "nearby",
    freeDelivery: { enabled: false, countBy: "addresses", threshold: 10 },
  });
  for (let i = 0; i < 16; i++)
    await lunch.reserveLunchGroup(
      args(group, {
        uid: `member-${i}`,
        verifiedPhone: `+6011000010${String(i).padStart(2, "0")}`,
        resolvePlace: async () => ({
          ...fixturePlaces.home,
          latitude: fixturePlaces.home.latitude + i * 0.0001,
        }),
        input: {
          requestId: `join-${i}`,
          name: `Synthetic ${i}`,
          selections: [{ productId: "lunch-veggie", quantity: 1 }],
          address: { placeId: "home", unit: String(i) },
        },
      }),
    );
  const calls = [];
  await quote(group, { provider: fakeProvider({ calls }) });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].data.stops.length, 16);
  assert.equal(calls[1].data.stops.length, 2);
  const view = await get(group, "member-0");
  assert.equal(view.days[0].addresses, 16);
  assert.equal(view.days[0].quoteMinor, 2002);
});
test("route changes during provider calls invalidate quotation persistence", async () => {
  const group = await make({ mode: "nearby" });
  await join(group);
  let release, started;
  const ready = new Promise((r) => (started = r));
  const provider = fakeProvider();
  const quoting = quote(group, {
    provider: {
      environment: "sandbox",
      async createQuote(request) {
        started();
        await new Promise((r) => (release = r));
        return provider.createQuote(request);
      },
    },
  });
  await ready;
  await join(group, "bob", { address: { placeId: "school", unit: "" } });
  release();
  await assert.rejects(() => quoting, /route changed/);
  await assert.rejects(() => close(group), /valid quotation/);
});
test("late evidence and pre-cutoff scheduled closure are rejected; disputed receipts need audited review", async () => {
  const group = await make();
  await join(group);
  await assert.rejects(
    () => lunch.finalizeLunchCharges(args(group, { scheduled: true })),
    /Cutoff has not passed/,
  );
  await quote(group);
  await close(group);
  const financial = (await get(group)).mine.financial;
  await assert.rejects(
    () =>
      lunch.uploadLunchReceipt(
        args(group, {
          uid: "alice",
          dataUrl: fixtureQr,
          fileName: "late.png",
          bucket,
          now: new Date(Date.parse(financial.paymentDeadline) + 1),
        }),
      ),
    /window ended/,
  );
  const image =
    "data:image/png;base64," +
    Buffer.from("unique disputed receipt").toString("base64");
  await receipt(group, "alice", image);
  await lunch.reviewLunchException(
    args(group, {
      uid: "owner",
      customerId: "alice",
      exceptionAction: "reject_receipt",
      reason: "Funds not found in synthetic ledger",
    }),
  );
  assert.equal((await get(group)).mine.status, "payment_exception");
  await assert.rejects(() => confirm(group), /receipt/);
  await lunch.reviewLunchException(
    args(group, {
      uid: "owner",
      customerId: "alice",
      exceptionAction: "extend_payment",
      reason: "Allow corrected synthetic transfer",
      deadline: new Date(
        Date.parse(financial.paymentDeadline) + 1000,
      ).toISOString(),
    }),
  );
  assert.equal((await get(group)).mine.status, "awaiting_payment");
  assert.equal(
    (await get(group)).mine.financial.totalMinor,
    financial.totalMinor,
  );
});
test("final reconciliation rejects zero paid participation and unapproved provider shortfalls", async () => {
  const group = await make({ maxSubsidyMinor: 100 });
  await join(group);
  await quote(group);
  await close(group);
  const image =
    "data:image/png;base64," +
    Buffer.from("unique shortfall receipt").toString("base64");
  await receipt(group, "alice", image);
  await confirm(group);
  await resetLease(group);
  await db.collection("deliveryGroups").doc(group).update({ quotes: {} });
  await quote(group, { provider: fakeProvider({ feeMinor: 3001 }) });
  await assert.rejects(
    () =>
      lunch.finalizeLunchDelivery(
        args(group, { uid: "owner", confirmExternalArrangement: true }),
      ),
    /subsidy limit/,
  );
  const empty = await make();
  await join(empty);
  await quote(empty);
  await close(empty);
  await lunch.reviewLunchException(
    args(empty, {
      uid: "owner",
      customerId: "alice",
      exceptionAction: "cancel",
      reason: "Synthetic unpaid cancellation",
    }),
  );
  await assert.rejects(
    () =>
      lunch.finalizeLunchDelivery(
        args(empty, { uid: "owner", confirmExternalArrangement: true }),
      ),
    /No paid/,
  );
});
test("scheduled cutoff closes once with server snapshots; customer cancellation before cutoff has no no-show", async () => {
  const now = Date.now();
  const group = await make({ cutoff: new Date(now + 1000).toISOString() });
  await join(group);
  await lunch.cancelLunchReservation(args(group, { uid: "alice" }));
  assert.equal(
    (await db.collection("deliveryGroups").doc(group).collection("audit").get())
      .size,
    0,
  );
  await join(group, "bob");
  const result = await lunch.processLunchGroupCutoffs({
    db,
    provider: fakeProvider(),
    now: new Date(now + 2000),
  });
  assert.ok(result.results.some((r) => r.groupId === group && r.processed));
  assert.equal((await get(group, "bob")).mine.status, "awaiting_payment");
});
test("Firestore Rules deny direct reads and writes of private group data and identity/payment safeguards", async () => {
  const { initializeTestEnvironment, assertFails } = await import(
    "@firebase/rules-unit-testing"
  );
  const { doc, getDoc, setDoc } = await import("firebase/firestore");
  const { readFileSync } = await import("node:fs");
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
  const projectId = `demo-misechef-lunch-rules-${Date.now()}`;
  const env = await initializeTestEnvironment({
    projectId,
    firestore: {
      host,
      port: Number(port),
      rules: readFileSync(
        new URL("../firestore.rules", import.meta.url),
        "utf8",
      ),
    },
  });
  try {
    const client = env
      .authenticatedContext("alice", { phone_number: "+601100000002" })
      .firestore();
    for (const path of [
      "deliveryGroups/private",
      "deliveryGroups/private/groupDeliveryReservations/alice",
      "deliveryGroups/private/audit/private",
      "groupDeliveryRestrictions/private",
      "groupDeliveryPaymentEvidence/private",
    ]) {
      await assertFails(getDoc(doc(client, path)));
      await assertFails(setDoc(doc(client, path), { status: "paid" }));
    }
  } finally {
    await env.cleanup();
  }
});
test("closure stops ordinary new joins; only genuinely released slots accept replacements", async () => {
  const group = await make({ capacity: 20 });
  await join(group);
  await quote(group);
  await close(group);
  await assert.rejects(() => join(group, "bob"), /capacity/);
  assert.equal((await get(group)).days[0].slots, 0);
  await lunch.reviewLunchException(
    args(group, {
      uid: "owner",
      customerId: "alice",
      exceptionAction: "cancel",
      reason: "Synthetic release after closure",
    }),
  );
  assert.equal((await get(group)).days[0].slots, 1);
  await join(group, "bob");
  assert.equal((await get(group, "bob")).mine.status, "pending");
  await assert.rejects(() => join(group, "carol"), /capacity/);
});

test("customer order projection contains only the authorized reservation address, meal/options and notes", async () => {
  const group = await make({ mode: "nearby" });
  await join(group, "alice", {
    notes: "ALICE OWN NOTES",
    address: { placeId: "home", unit: "A-03" },
    selections: [
      {
        productId: "lunch-chicken",
        quantity: 2,
        selectedOptions: [{ groupId: "lunch-extras", optionId: "rice" }],
      },
    ],
  });
  await join(group, "bob", {
    notes: "PRIVATE BOB NOTES",
    address: { placeId: "school", unit: "PRIVATE BOB UNIT" },
  });
  const view = await get(group, "alice");
  assert.equal(view.mine.notes, "ALICE OWN NOTES");
  assert.equal(
    view.mine.deliveryDays[0].address.formattedAddress,
    fixturePlaces.home.formattedAddress,
  );
  assert.equal(view.mine.deliveryDays[0].address.unit, "A-03");
  assert.equal(view.mine.deliveryDays[0].items[0].quantity, 2);
  assert.equal(
    view.mine.deliveryDays[0].items[0].options[0].name,
    "Extra rice",
  );
  assert.ok(view.mine.deliveryDays[0].items[0].photoUrl);
  assert.doesNotMatch(
    JSON.stringify(view),
    /PRIVATE BOB|Synthetic School Reception/,
  );
  const anonymous = await lunch.getLunchGroup(args(group));
  assert.equal(anonymous.mine, null);
  assert.doesNotMatch(
    JSON.stringify(anonymous),
    /ALICE OWN NOTES|PRIVATE BOB|A-03/,
  );
});
test("weekly customer details use immutable meal/option snapshots, with saved discount and date-specific addresses", async () => {
  const { getWeeklyDates } = await import(
    "../functions/storeWeeklyMealPlan.js"
  );
  const dates = getWeeklyDates(fixtureConfig(data).dates[0]);
  const group = await make({ duration: "week", dates, mode: "nearby" });
  await join(group, "alice", {
    notes: "No cutlery.",
    addresses: Object.fromEntries(
      dates.map((date, index) => [
        date,
        { placeId: index === 2 ? "school" : "home", unit: `Unit ${index + 1}` },
      ]),
    ),
    selections: [
      {
        productId: "weekly-lunch",
        quantity: 1,
        healthyLunchWeekMonday: dates[0],
        selectedMealOptions: [
          { serviceDate: dates[1], optionGroupId: "extras", optionId: "egg" },
          {
            serviceDate: dates[2],
            optionGroupId: "rice-exchange",
            optionId: "brown-rice",
          },
        ],
      },
    ],
  });
  const plan = db.collection("storeProducts").doc("weekly-lunch");
  const old = (await plan.get()).data();
  try {
    await plan.update({
      "rotationWeeks.week1.meals.mon.name": "CHANGED LIVE MENU",
      "rotationWeeks.week1.meals.mon.photoUrl":
        "https://example.test/changed.png",
    });
    const view = await get(group);
    assert.equal(view.mine.deliveryDays.length, 5);
    assert.equal(
      view.mine.deliveryDays[0].items[0].name,
      "Monday herb chicken",
    );
    assert.equal(
      view.mine.deliveryDays[1].items[0].options[0].name,
      "Extra egg",
    );
    assert.equal(
      view.mine.deliveryDays[2].items[0].options[0].label,
      "Exchange",
    );
    assert.equal(
      view.mine.deliveryDays[2].address.formattedAddress,
      fixturePlaces.school.formattedAddress,
    );
    assert.equal(view.mine.pricing.discounts[0].amountMinor, 950);
    assert.equal(view.mine.pricing.mealSubtotalMinor, 6750);
    assert.equal(view.mine.mealMinor, 5800);
    assert.doesNotMatch(
      JSON.stringify(view.mine),
      /CHANGED LIVE MENU|changed.png/,
    );
  } finally {
    await plan.set(old);
  }
});
test("closed customer results retain accepted delivery charges even with expired quotes and permanently closed participation", async () => {
  const group = await make();
  await join(group);
  await quote(group);
  await close(group);
  const before = (await get(group)).mine.financial;
  await db
    .collection("deliveryGroups")
    .doc(group)
    .update({ replacementCutoff: "2000-01-01T00:00:00Z", quotes: {} });
  const view = await get(group);
  assert.deepEqual(view.mine.financial, before);
  assert.equal(view.participation.permanentlyClosed, true);
  assert.equal(view.participation.accepting, false);
  assert.equal(view.participation.replacements, false);
  assert.equal(
    view.days[0].estimatedFeeMinor,
    before.days[view.days[0].date].deliveryMinor,
  );
});

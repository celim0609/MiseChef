import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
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
import { getWeeklyDates } from "../functions/storeWeeklyMealPlan.js";
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ""))
  throw new Error("Loopback emulator required.");
const require = createRequire(
  new URL("../functions/package.json", import.meta.url),
);
const { initializeApp } = require("firebase-admin/app"),
  { getFirestore } = require("firebase-admin/firestore");
const projectId = `demo-misechef-lunch-recovery-${Date.now()}`;
const db = getFirestore(initializeApp({ projectId }));
const data = await seedFixture(db),
  provider = fakeProvider();
const places = { resolve: async (id) => fixturePlaces[id] };
const bucket = {
  file() {
    return {
      async save() {},
      async getSignedUrl() {
        return ["https://example.test/recovery-private-receipt"];
      },
    };
  },
};
const call = (uid, action, extra = {}) =>
  lunchGroupOperation({
    db,
    provider,
    places,
    bucket,
    projectId,
    request: {
      auth: {
        uid,
        token: {
          phone_number: uid === "alice" ? "+601100000002" : "+601100000001",
        },
      },
      data: { action, ...extra },
    },
  });
for (const weekly of [false, true])
  test(`recovery services an existing ${weekly ? "weekly" : "single-day"} reservation through protected payment and fulfilment`, async () => {
    const dates = weekly
      ? getWeeklyDates(fixtureConfig(data).dates[0])
      : fixtureConfig(data).dates;
    // Seed a pre-recovery commitment using the unchanged domain API, then use the recovery callable throughout.
    const { groupId } = await lunch.createLunchGroup({
      db,
      uid: "owner",
      storeId: fixtureStoreId,
      input: fixtureConfig(data, { duration: weekly ? "week" : "day", dates }),
      resolvePlace: places.resolve,
    });
    await lunch.reserveLunchGroup({
      db,
      groupId,
      uid: "alice",
      verifiedPhone: "+601100000002",
      resolvePlace: places.resolve,
      input: {
        requestId: `recovery-${groupId}`,
        name: "Synthetic recovery customer",
        address: { placeId: "home", unit: "" },
        selections: [
          weekly
            ? {
                productId: "weekly-lunch",
                quantity: 1,
                healthyLunchWeekMonday: dates[0],
                selectedMealOptions: [],
              }
            : { productId: "lunch-chicken", quantity: 1, selectedOptions: [] },
        ],
      },
    });
    await assert.rejects(
      () => call("alice", "reserve", { groupId, input: {} }),
      /temporarily paused/,
    );
    assert.equal(
      (await call("alice", "get", { groupId })).mine.status,
      "pending",
    );
    await call("owner", "quote_review", { groupId });
    await call("owner", "close", { groupId });
    const accepted = (await call("alice", "get", { groupId })).mine.financial;
    assert.equal(Object.keys(accepted.days).length, weekly ? 5 : 1);
    await call("alice", "receipt", {
      groupId,
      dataUrl:
        "data:image/png;base64," +
        Buffer.concat([
          Buffer.from(fixtureQr.split(",")[1], "base64"),
          Buffer.from(groupId),
        ]).toString("base64"),
      fileName: "synthetic-recovery.png",
    });
    assert.equal(
      (await call("alice", "get", { groupId })).mine.status,
      "payment_review",
    );
    await assert.rejects(
      () => call("alice", "receipt_view", { groupId, customerId: "alice" }),
      /Owner or Manager/,
    );
    assert.ok(
      await call("owner", "receipt_view", { groupId, customerId: "alice" }),
    );
    const payment = {
      groupId,
      customerId: "alice",
      transferReference: `recovery-${groupId}`,
    };
    await assert.rejects(
      () => call("owner", "confirm_payment", payment),
      /funds|received|verify/i,
    );
    const first = await call("owner", "confirm_payment", {
      ...payment,
      fundsReceived: true,
    });
    const repeat = await call("owner", "confirm_payment", {
      ...payment,
      fundsReceived: true,
    });
    assert.equal(first.orderId, repeat.orderId);
    const paid = await call("alice", "get", { groupId });
    assert.equal(paid.mine.status, "paid");
    assert.deepEqual(paid.mine.financial, accepted);
    await call("owner", "finalize_delivery", {
      groupId,
      confirmExternalArrangement: true,
    });
    const final = await call("alice", "get", { groupId });
    assert.equal(final.status, "finalized");
    assert.deepEqual(final.mine.financial, accepted);
  });

import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  phoneEmulatorSession,
  requireLoopbackEmulator,
} from "../scripts/lunch-group-preview/emulatorSession.mjs";
import { emulatorReceiptBucket } from "../scripts/lunch-group-preview/receiptBucket.mjs";
import {
  fixtureData,
  fixtureConfig,
  fixturePlaces,
  fixtureQr,
} from "../scripts/lunch-group-preview/fixture.mjs";
import { lunchGroupOperation } from "../functions/lunchGroupCall.js";
import * as lunch from "../functions/lunchGroupDelivery.js";
import { createLalamoveProvider } from "../functions/lalamoveSandbox.js";
const require = createRequire(
  new URL("../functions/package.json", import.meta.url),
);
const { initializeApp } = require("firebase-admin/app"),
  { getFirestore } = require("firebase-admin/firestore"),
  { getAuth } = require("firebase-admin/auth"),
  { getStorage } = require("firebase-admin/storage");
for (const name of [
  "FIRESTORE_EMULATOR_HOST",
  "FIREBASE_AUTH_EMULATOR_HOST",
  "FIREBASE_STORAGE_EMULATOR_HOST",
])
  requireLoopbackEmulator(process.env[name]);
const projectId = "demo-misechef-lunch-refinement";
const app = initializeApp(
  { projectId, storageBucket: `${projectId}.appspot.com` },
  "isolated-refinement-checks",
);
const db = getFirestore(app),
  auth = getAuth(app),
  nativeBucket = getStorage(app).bucket(),
  bucket = emulatorReceiptBucket(nativeBucket);
const proof =
  "data:image/png;base64," +
  Buffer.concat([
    Buffer.from(fixtureQr.split(",")[1], "base64"),
    Buffer.from(crypto.randomUUID()),
  ]).toString("base64");
const storeId = "refinement-checks-store",
  owner = "checks-owner",
  customer = "checks-customer";
const data = fixtureData();
await db
  .collection("workspaces")
  .doc(storeId)
  .set({
    ownerId: owner,
    subscriptionPlan: "business",
    subscriptionStatus: "active",
  });
const store = {
  ...data.store,
  id: storeId,
  workspaceId: storeId,
  slug: "refinement-isolated-checks",
};
await db.collection("stores").doc(storeId).set(store);
await db
  .collection("storeProducts")
  .doc("checks-lunch")
  .set({
    ...data.products[0],
    id: "checks-lunch",
    storeId,
    workspaceId: storeId,
    optionGroupIds: [],
  });
for (const [uid, phone] of [
  [owner, "+601199990001"],
  [customer, "+601199990002"],
]) {
  try {
    await auth.getUser(uid);
  } catch {
    await auth.createUser({ uid, phoneNumber: phone });
  }
}
const ownerSession = await phoneEmulatorSession({
    auth,
    projectId,
    phone: "+601199990001",
  }),
  session = await phoneEmulatorSession({
    auth,
    projectId,
    phone: "+601199990002",
  });
const places = {
  resolve: async (id) => {
    assert.ok(fixturePlaces[id]);
    return fixturePlaces[id];
  },
};
const providerCalls = [];
// Exercise the unchanged real provider adapter and all response validators, with transport intercepted.
const realProvider = createLalamoveProvider({
  environment: "sandbox",
  apiKey: "synthetic-key",
  apiSecret: "synthetic-secret",
});
const originalFetch = globalThis.fetch;
const provider = {
  environment: "sandbox",
  async createQuote(request) {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "https://rest.sandbox.lalamove.com/v3/quotations");
      assert.equal(options.method, "POST");
      const { data } = JSON.parse(options.body);
      providerCalls.push(data);
      return new Response(
        JSON.stringify({
          data: {
            quotationId: `isolated-${crypto.randomUUID()}`,
            serviceType: data.serviceType,
            stops: data.stops,
            expiresAt: new Date(Date.now() + 900000).toISOString(),
            priceBreakdown: { currency: "MYR", total: "10.01" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    try {
      return await realProvider.createQuote(request);
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
};
const authOf = (decoded) => ({ uid: decoded.uid, token: decoded });
const operation = (action, input = {}, decoded = session.decoded) =>
  lunchGroupOperation({
    db,
    request: { auth: authOf(decoded), data: { action, ...input } },
    projectId,
    provider,
    places,
    bucket,
  });
let groupId;
test("real Auth Emulator OTP exchange yields a verified phone identity, rejecting a different audience", async () => {
  assert.equal(session.decoded.uid, customer);
  assert.equal(session.decoded.phone_number, "+601199990002");
  assert.equal(session.decoded.firebase.sign_in_provider, "phone");
  const other = getAuth(
    initializeApp(
      { projectId: "demo-misechef-other-audience" },
      "other-audience",
    ),
  );
  await assert.rejects(() => other.verifyIdToken(session.idToken));
});
test("minimal create defaults, merchant QR reuse and actual verified-phone join use authoritative identity", async () => {
  const config = fixtureConfig(data, {
    mode: "nearby",
    eligibleProducts: { "checks-lunch": 1 },
  });
  delete config.paymentDeadline;
  delete config.replacementCutoff;
  delete config.capacity;
  delete config.maxSubsidyMinor;
  groupId = (
    await operation("create", { storeId, input: config }, ownerSession.decoded)
  ).groupId;
  const group = (
    await db.collection("deliveryGroups").doc(groupId).get()
  ).data();
  assert.equal(
    Date.parse(group.paymentDeadline) - Date.parse(group.cutoff),
    7200000,
  );
  assert.equal(
    Date.parse(group.replacementCutoff) - Date.parse(group.paymentDeadline),
    7200000,
  );
  assert.equal(group.capacity, 20);
  assert.equal(group.paymentMethodId, "duitnow_qr");
  await operation("reserve", {
    groupId,
    uid: owner,
    verifiedPhone: "+601199990001",
    input: {
      requestId: `verified-${Date.now()}`,
      name: "Verified synthetic customer",
      address: { placeId: "home", unit: "" },
      selections: [{ productId: "checks-lunch", quantity: 1 }],
    },
  });
  const member = (
    await db
      .collection("deliveryGroups")
      .doc(groupId)
      .collection("groupDeliveryReservations")
      .doc(customer)
      .get()
  ).data();
  assert.equal(member.phone, session.decoded.phone_number);
  assert.equal(member.uid, customer);
  await operation(
    "reserve",
    {
      groupId,
      input: {
        requestId: `second-${Date.now()}`,
        name: "Second synthetic destination",
        address: { placeId: "school", unit: "" },
        selections: [{ productId: "checks-lunch", quantity: 1 }],
      },
    },
    ownerSession.decoded,
  );
});
test("non-phone and disabled Auth Emulator identities cannot bypass the verified-phone boundary", async () => {
  const uid = "checks-without-phone";
  try {
    await auth.getUser(uid);
  } catch {
    await auth.createUser({ uid });
  }
  await auth.updateUser(uid, { disabled: false });
  const customToken = await auth.createCustomToken(uid);
  const response = await originalFetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=synthetic-emulator-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );
  const result = await response.json();
  const decoded = await auth.verifyIdToken(result.idToken, true);
  assert.equal(decoded.phone_number, undefined);
  await assert.rejects(
    () =>
      operation(
        "reserve",
        {
          groupId,
          verifiedPhone: "+601199990002",
          input: {
            name: "No phone",
            requestId: "no-phone",
            selections: [{ productId: "checks-lunch", quantity: 1 }],
          },
        },
        decoded,
      ),
    /Verify your phone/,
  );
  await auth.updateUser(uid, { disabled: true });
  await assert.rejects(() => auth.verifyIdToken(result.idToken, true));
});
test("unchanged Lalamove adapter sends one actual multi-stop quotation payload; no booking transport exists in this check", async () => {
  await operation("quote_review", { groupId }, ownerSession.decoded);
  assert.equal(providerCalls.length, 1);
  assert.equal(providerCalls[0].stops.length, 3);
  assert.equal(
    providerCalls[0].stops[0].address,
    store.delivery.pickup.address,
  );
  await operation("close", { groupId }, ownerSession.decoded);
  const view = await operation("get", { groupId });
  assert.equal(view.mine.status, "awaiting_payment");
  assert.equal(view.paymentMethod.qrCodeUrl, store.paymentMethods[0].qrCodeUrl);
});
let path;
test("receipt persists in Storage Emulator and remains Payment Review after a separate application process reloads it", async () => {
  await operation("receipt", {
    groupId,
    dataUrl: proof,
    fileName: "synthetic-durable-proof.png",
  });
  const view = await operation("get", { groupId });
  assert.equal(view.mine.status, "payment_review");
  assert.equal(view.mine.receipt.fileName, "synthetic-durable-proof.png");
  path = (
    await db
      .collection("deliveryGroups")
      .doc(groupId)
      .collection("groupDeliveryReservations")
      .doc(customer)
      .get()
  ).data().receipt.path;
  const source = `const {initializeApp}=require('firebase-admin/app');const {getStorage}=require('firebase-admin/storage');initializeApp({projectId:${JSON.stringify(projectId)},storageBucket:${JSON.stringify(nativeBucket.name)}});getStorage().bucket().file(${JSON.stringify(path)}).download().then(([bytes])=>process.stdout.write(bytes.toString('base64'))).catch(()=>process.exit(1));`;
  const persisted = execFileSync(process.execPath, ["-e", source], {
    cwd: new URL("../functions", import.meta.url),
    env: process.env,
    encoding: "utf8",
  });
  assert.equal(persisted, proof.split(",")[1]);
  assert.equal(
    (await operation("get", { groupId })).mine.status,
    "payment_review",
  );
});
test("Storage Rules deny unauthenticated and customer direct access; only authorized merchant can obtain receipt preview", async () => {
  const url = `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${nativeBucket.name}/o/${encodeURIComponent(path)}?alt=media`;
  for (const headers of [
    {},
    { Authorization: `Firebase ${session.idToken}` },
  ]) {
    const response = await originalFetch(url, { headers });
    assert.equal(response.status, 403);
  }
  await assert.rejects(
    () => operation("receipt_view", { groupId, customerId: customer }),
    /Owner or Manager/,
  );
  const result = await operation(
    "receipt_view",
    { groupId, customerId: customer },
    ownerSession.decoded,
  );
  const token = result.url.split("/").at(-1);
  const preview = await bucket.readLink(token);
  assert.equal(preview.bytes.toString("base64"), proof.split(",")[1]);
  assert.equal(preview.type, "image/png");
  assert.equal(await bucket.readLink("unknown-token"), null);
});
test("merchant actual-funds confirmation is transactional and exposes a confirmed order/paid amount only to its owner", async () => {
  await assert.rejects(
    () =>
      operation(
        "confirm_payment",
        {
          groupId,
          customerId: customer,
          transferReference: `isolated-${groupId}`,
          fundsReceived: false,
        },
        ownerSession.decoded,
      ),
    /actual funds/,
  );
  const paid = await operation(
    "confirm_payment",
    {
      groupId,
      customerId: customer,
      transferReference: `isolated-${groupId}`,
      fundsReceived: true,
    },
    ownerSession.decoded,
  );
  const duplicate = await operation(
    "confirm_payment",
    {
      groupId,
      customerId: customer,
      transferReference: `isolated-${groupId}`,
      fundsReceived: true,
    },
    ownerSession.decoded,
  );
  assert.equal(paid.orderId, duplicate.orderId);
  assert.equal(duplicate.duplicate, true);
  const view = await operation("get", { groupId });
  assert.equal(view.mine.status, "paid");
  assert.ok(view.mine.orderNumber.startsWith("MC-"));
  assert.equal(view.mine.financial.totalMinor, 1791);
  const anonymous = await lunchGroupOperation({
    db,
    request: { data: { action: "get", groupId } },
    projectId,
    provider,
    places,
    bucket,
  });
  assert.equal(anonymous.mine, null);
});

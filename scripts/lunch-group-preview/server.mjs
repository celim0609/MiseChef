import express from "express";
import { createServer as createViteServer } from "vite";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../../functions/package.json", import.meta.url),
);
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { getStorage } = require("firebase-admin/storage");
import {
  phoneEmulatorSession,
  requireLoopbackEmulator,
} from "./emulatorSession.mjs";
import { emulatorReceiptBucket } from "./receiptBucket.mjs";
import {
  createLunchGroup,
  getLunchGroup,
  expireLunchReservations,
  finalizeLunchCharges,
  quoteLunchGroup,
  processLunchGroupCutoffs,
} from "../../functions/lunchGroupDelivery.js";
import { lunchGroupOperation } from "../../functions/lunchGroupCall.js";
import {
  seedFixture,
  fixtureConfig,
  fixturePlaces,
  fixtureStoreId,
  fakeProvider,
} from "./fixture.mjs";
import { getWeeklyDates } from "../../functions/storeWeeklyMealPlan.js";
import QRCode from "qrcode";
const projectId = "demo-misechef-lunch-refinement";
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ""))
  throw new Error(
    "Start a loopback-only Firestore emulator first. No live connection is permitted.",
  );
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9097";
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= "127.0.0.1:9297";
requireLoopbackEmulator(process.env.FIREBASE_AUTH_EMULATOR_HOST);
requireLoopbackEmulator(process.env.FIREBASE_STORAGE_EMULATOR_HOST);
initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` });
const auth = getAuth();
const db = getFirestore();
process.env.VITE_LUNCH_GROUP_LOCAL = "true";
const data = await seedFixture(db);
data.store.paymentMethods[0].qrCodeUrl = await QRCode.toDataURL(
  "SYNTHETIC MISECHEF PREVIEW - NOT A PAYMENT CODE",
);
await db.collection("stores").doc(fixtureStoreId).set(data.store);
const places = {
  async resolve(id) {
    if (!fixturePlaces[id])
      throw new Error("Choose a synthetic fixture address.");
    return fixturePlaces[id];
  },
  async search(query) {
    return Object.entries(fixturePlaces)
      .filter(([id, p]) =>
        `${id} ${p.formattedAddress}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
      .map(([placeId, p]) => ({ placeId, label: p.formattedAddress }));
  },
};
const provider = fakeProvider();
const bucket = emulatorReceiptBucket(getStorage().bucket());
const groups = [];
const existingGroups = await db
  .collection("deliveryGroups")
  .where("storeId", "==", fixtureStoreId)
  .get();
for (const changes of [
  {},
  {
    name: "Nearby lunch · Distinct destinations",
    mode: "nearby",
    freeDelivery: { enabled: true, countBy: "addresses", threshold: 3 },
  },
  {
    name: "Weekly office lunch · Mon–Fri",
    duration: "week",
    dates: getWeeklyDates(fixtureConfig(data).dates[0]),
  },
]) {
  const input = fixtureConfig(data, changes);
  const prior = existingGroups.docs.find((d) => d.data().name === input.name);
  groups.push(
    prior
      ? {
          groupId: prior.id,
          sharePath: `/store/lunch-preview/group-delivery?group=${prior.id}`,
        }
      : await createLunchGroup({
          db,
          uid: "owner",
          storeId: fixtureStoreId,
          input,
          resolvePlace: places.resolve,
        }),
  );
}
const app = express();
app.use(express.json({ limit: "3mb" }));
app.use("/__lunch", (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):4310$/.test(origin))
    return res.status(403).json({ error: "Local preview origin required." });
  next();
});
const identities = {
  owner: { uid: "owner", token: { phone_number: "+601100000001" } },
  alice: { uid: "alice", token: { phone_number: "+601100000002" } },
  bob: { uid: "bob", token: { phone_number: "+601100000003" } },
  carol: { uid: "carol", token: { phone_number: "+601100000004" } },
};
app.get("/__lunch/store", (_req, res) => res.json(data));
app.get("/__lunch/info", (_req, res) =>
  res.json({ storeId: fixtureStoreId, groups }),
);
app.get("/__lunch/receipt/:token", async (req, res) => {
  const file = await bucket.readLink(req.params.token);
  if (!file) return res.sendStatus(403);
  res.type(file.type).set("Cache-Control", "private,no-store").send(file.bytes);
});
const sessions = new Map();
for (const fixture of Object.values(identities)) {
  try {
    await auth.getUser(fixture.uid);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    await auth.createUser({
      uid: fixture.uid,
      phoneNumber: fixture.token.phone_number,
    });
  }
}
const fixtureIdentity = async (key) => {
  const fixture = identities[key];
  if (!fixture) throw new Error("Choose a synthetic fixture identity.");
  let session = sessions.get(key);
  if (!session || session.expiresAt < Date.now() + 60000) {
    session = await phoneEmulatorSession({
      auth,
      projectId,
      phone: fixture.token.phone_number,
    });
    sessions.set(key, session);
  }
  const decoded = await auth.verifyIdToken(session.idToken, true);
  return { uid: decoded.uid, token: decoded };
};
app.post("/__lunch/api", async (req, res) => {
  try {
    let identity;
    if (req.headers.authorization) {
      const match = req.headers.authorization.match(/^Bearer (.+)$/);
      if (!match) return res.sendStatus(401);
      const decoded = await auth.verifyIdToken(match[1], true);
      identity = { uid: decoded.uid, token: decoded };
    } else
      identity = await fixtureIdentity(req.headers["x-lunch-fixture-identity"]);
    const result = await lunchGroupOperation({
      db,
      request: { auth: identity, data: req.body },
      provider,
      places,
      bucket,
      projectId,
    });
    res.json(result);
  } catch (e) {
    res
      .status(e.code === "permission-denied" ? 403 : 400)
      .json({ error: e.message, code: e.code });
  }
});
// The scheduler uses the same authoritative services; a quote failure keeps payment disabled.
const timer = setInterval(
  () =>
    void processLunchGroupCutoffs({ db, provider }).catch((error) =>
      console.warn(error.message),
    ),
  15000,
);
app.use((req, _res, next) => {
  if (
    !req.url.startsWith("/__lunch") &&
    !req.url.includes(".") &&
    !req.url.startsWith("/@") &&
    !req.url.startsWith("/src/")
  )
    req.url = "/lunch-preview.html";
  next();
});
const vite = await createViteServer({
  server: { middlewareMode: true },
  appType: "spa",
});
app.use(vite.middlewares);
const server = app.listen(4310, "127.0.0.1", () =>
  console.log(
    "Lunch acceptance preview: http://127.0.0.1:4310/ · synthetic only",
  ),
);
const close = () => {
  clearInterval(timer);
  server.close();
  void vite.close();
};
process.on("SIGTERM", close);
process.on("SIGINT", close);

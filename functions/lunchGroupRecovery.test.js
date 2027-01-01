import test from "node:test";
import assert from "node:assert/strict";
import { lunchGroupOperation } from "./lunchGroupCall.js";
test("recovery stops new commitments before any database or provider access", async () => {
  const prior = process.env.FIRESTORE_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8187";
  try {
    for (const action of ["create", "reserve"])
      await assert.rejects(
        () =>
          lunchGroupOperation({
            projectId: "demo-misechef-lunch-recovery",
            request: {
              auth: { uid: "synthetic-customer", token: {} },
              data: { action },
            },
          }),
        (error) =>
          error.code === "failed-precondition" &&
          /temporarily paused/.test(error.message),
      );
  } finally {
    if (prior === undefined) delete process.env.FIRESTORE_EMULATOR_HOST;
    else process.env.FIRESTORE_EMULATOR_HOST = prior;
  }
});
test("recovery retains environment and authentication rejection before paused operations", async () => {
  for (const projectId of ["misechef-fa4bf", "misechef-beta-fa4bf"])
    await assert.rejects(
      () =>
        lunchGroupOperation({
          projectId,
          request: { data: { action: "reserve" } },
        }),
      /isolated emulator/,
    );
  const prior = process.env.FIRESTORE_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8187";
  try {
    await assert.rejects(
      () =>
        lunchGroupOperation({
          projectId: "demo-misechef-lunch-recovery",
          request: { data: { action: "reserve" } },
        }),
      (error) => error.code === "unauthenticated",
    );
  } finally {
    if (prior === undefined) delete process.env.FIRESTORE_EMULATOR_HOST;
    else process.env.FIRESTORE_EMULATOR_HOST = prior;
  }
});

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { lunchGroupOperation } from "./lunchGroupCall.js";
import { createGroupDeliveryPlaces } from "./groupDeliveryPlaces.js";
import { processLunchGroupCutoffs } from "./lunchGroupDelivery.js";
import { fakeLunchProvider } from "./lunchGroupFakeProvider.js";
const projectId =
  process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
const isolated =
  projectId?.startsWith("demo-misechef-") &&
  Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const unavailable = () => {
  throw new HttpsError(
    "permission-denied",
    "Lunch Group candidate requires an isolated emulator.",
  );
};
// Deliberately register no new callable or scheduler on Production or Shared Beta.
export const miseChefLunchGroup = isolated
  ? onCall(
      { region: "us-central1", maxInstances: 3, timeoutSeconds: 120 },
      (request) =>
        lunchGroupOperation({
          db: getFirestore(),
          request,
          projectId,
          provider: fakeLunchProvider(),
          places: createGroupDeliveryPlaces({ projectId }),
          bucket: getStorage().bucket(),
        }),
    )
  : unavailable;
export const processMiseChefLunchGroupCutoffs = isolated
  ? onSchedule(
      {
        region: "us-central1",
        schedule: "every 1 minutes",
        maxInstances: 1,
        timeoutSeconds: 120,
      },
      () =>
        processLunchGroupCutoffs({
          db: getFirestore(),
          provider: fakeLunchProvider(),
        }),
    )
  : unavailable;

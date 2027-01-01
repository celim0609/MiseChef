import { HttpsError } from "firebase-functions/v2/https";
import * as lunch from "./lunchGroupDelivery.js";
import { consumeGroupDeliveryRate } from "./groupDeliveryPlaces.js";
// Candidate activation remains emulator-only until the protected release review.
export const requireLunchCandidateEnvironment = (project) => {
  if (
    !project?.startsWith("demo-misechef-") ||
    !process.env.FIRESTORE_EMULATOR_HOST
  )
    throw new HttpsError(
      "permission-denied",
      "Lunch Group candidate requires an isolated emulator.",
    );
};
export const lunchGroupOperation = async ({
  db,
  request,
  provider,
  places,
  bucket,
  projectId,
}) => {
  requireLunchCandidateEnvironment(projectId);
  const uid = request.auth?.uid;
  const { action, ...input } = request.data || {};
  if (!uid && action !== "get")
    throw new HttpsError("unauthenticated", "Sign in to continue.");
  // Compatible forward recovery: stop new commitments while servicing existing reservations.
  if (["create", "reserve"].includes(action))
    throw new HttpsError(
      "failed-precondition",
      "New lunch reservations are temporarily paused. Existing reservations and payment review remain available.",
    );
  if (uid) await consumeGroupDeliveryRate({ db, uid });
  const args = {
    ...input,
    db,
    uid,
    verifiedPhone: request.auth?.token?.phone_number,
    resolvePlace: (id) => places.resolve(id),
    provider,
    bucket,
  };
  // Never trust client supplied manager flags, clocks, identities or scheduled authority.
  delete args.now;
  delete args.clock;
  delete args.scheduled;
  args.manager = false;
  switch (action) {
    case "get":
      return lunch.getLunchGroup(args);
    case "review":
      return lunch.getLunchGroup({ ...args, manager: true });
    case "history":
      return lunch.lunchAuditHistory(args);
    case "catalog":
      return lunch.lunchManagerCatalog(args);
    case "receipt_view":
      return lunch.lunchReceiptView(args);
    case "list":
      return lunch.listLunchGroups(args);
    case "create":
      return lunch.createLunchGroup(args);
    case "reserve":
      return lunch.reserveLunchGroup(args);
    case "cancel":
      return lunch.cancelLunchReservation(args);
    case "quote":
      return lunch.quoteLunchGroup(args);
    case "quote_review":
      return lunch.quoteLunchGroup({ ...args, manager: true });
    case "close":
      return lunch.finalizeLunchCharges(args);
    case "receipt":
      return lunch.uploadLunchReceipt(args);
    case "confirm_payment":
      return lunch.confirmLunchPayment(args);
    case "restrict":
      return lunch.restrictLunchCustomer(args);
    case "exception":
      return lunch.reviewLunchException(args);
    case "finalize_delivery":
      return lunch.finalizeLunchDelivery(args);
    case "search":
      return {
        suggestions: await places.search(
          String(input.query || "").slice(0, 200),
          "en",
          input.sessionToken,
        ),
      };
    default:
      throw new HttpsError("invalid-argument", "Unknown lunch operation.");
  }
};

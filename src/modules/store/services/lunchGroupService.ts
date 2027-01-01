import { httpsCallable } from "firebase/functions";
import { functions } from "../../../firebase";
export const lunchLocal =
  import.meta.env.DEV && import.meta.env.VITE_LUNCH_GROUP_LOCAL === "true";
export const lunchEnabled =
  lunchLocal || import.meta.env.VITE_LUNCH_GROUP_CANDIDATE === "true";
export type LunchDay = {
  date: string;
  reserved: number;
  paid: number;
  portions: number;
  paidPortions: number;
  addresses: number;
  progress: number;
  quoteMinor: number | null;
  estimateValid: boolean;
  estimatedFeeMinor: number | null;
  slots: number;
};
export type LunchCustomerDay = {
  date: string;
  address: { formattedAddress: string; unit: string } | null;
  items: {
    name: string;
    photoUrl: string;
    quantity: number;
    options: { label: string; name: string; quantity: number }[];
  }[];
};
export type LunchFinancial = {
  mealMinor: number;
  deliveryMinor: number;
  totalMinor: number;
  paymentDeadline: string;
  days: Record<
    string,
    { mealMinor: number; deliveryMinor: number; freeDeliveryApproved: boolean }
  >;
};
export type LunchMember = {
  uid: string;
  name: string;
  phone: string;
  status: string;
  orderId?: string;
  days: Record<string, { portions: number }>;
  financial?: LunchFinancial;
  addresses: Record<string, { formattedAddress: string; unit?: string }>;
  receipt?: { path: string; fileName: string; hash: string };
  items: { productName: string; quantity: number }[];
};
export type LunchGroup = {
  revision: number;
  groupId: string;
  name: string;
  mode: "same_address" | "nearby";
  duration: string;
  dates: string[];
  window: { start: string; end: string };
  cutoff: string;
  paymentDeadline: string;
  replacementCutoff: string;
  capacity: number;
  freeDelivery: { enabled: boolean; countBy: string; threshold: number };
  location: { formattedAddress: string };
  radiusKm: number;
  status: string;
  feeMode?: "auto_quote" | "fixed";
  fixedChargeMinor?: number | null;
  eligibleProducts: Record<string, number>;
  days: LunchDay[];
  sharePath: string;
  storeSlug: string;
  participation?: {
    accepting: boolean;
    replacements: boolean;
    permanentlyClosed: boolean;
  };
  mine: {
    deliveryDays?: LunchCustomerDay[];
    notes?: string;
    pricing?: {
      mealSubtotalMinor: number;
      discounts: { label: string; amountMinor: number }[];
    };
    status: string;
    mealMinor: number;
    financial?: LunchFinancial;
    paymentDeadline?: string;
    receiptSubmitted: boolean;
    orderId: string;
    orderNumber?: string;
    paidAt?: string;
    receipt?: { fileName: string; uploadedAt: string } | null;
  } | null;
  paymentMethod?: { name: string; qrCodeUrl: string; instructions: string };
  members?: LunchMember[];
  totalSubsidyMinor?: number;
  maxSubsidyMinor?: number;
  reviewCount?: number;
  expiredCount?: number;
  reconciliationRequired?: boolean;
};
export async function lunchCall<T = unknown>(
  action: string,
  input: Record<string, unknown> = {},
): Promise<T> {
  if (lunchLocal) {
    const response = await fetch("/__lunch/api", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Lunch-Fixture-Identity":
          localStorage.getItem("lunch-fixture-identity") || "alice",
      },
      body: JSON.stringify({ action, ...input }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Please retry.");
    return result;
  }
  if (!lunchEnabled || !functions)
    throw new Error("Lunch Group candidate is not enabled.");
  return (
    await httpsCallable<unknown, T>(
      functions,
      "miseChefLunchGroup",
    )({ action, ...input })
  ).data;
}
export const money = (n: number) => `RM ${(n / 100).toFixed(2)}`;
export const statusLabel = (s: string) =>
  ({
    pending: "Pending reservation",
    awaiting_payment: "Awaiting Payment",
    payment_review: "Payment Review",
    paid: "Paid",
    expired: "Expired",
    cancelled: "Cancelled",
    payment_exception: "Merchant review required",
    collecting: "Reservations open",
    closed: "Payment open",
    finalized: "Delivery finalized",
  })[s] || s;

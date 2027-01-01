import type { LunchGroup } from "./services/lunchGroupService";
export const customerStage = (group: LunchGroup, now = Date.now()) => {
  const mine = group.mine;
  const stage =
    mine?.status === "awaiting_payment" &&
    Date.parse(mine.paymentDeadline || mine.financial?.paymentDeadline || "") <=
      now
      ? "expired"
      : mine?.status;
  return stage || "not_joined";
};
export const customerStatus = (group: LunchGroup, now = Date.now()) => {
  const stage = customerStage(group, now);
  const states: Record<string, { title: string; next: string }> = {
    pending: {
      title: "Reservation Confirmed",
      next: "Your lunch is reserved. Wait for your final total before making payment.",
    },
    awaiting_payment: {
      title: "Awaiting Payment",
      next: "Pay using the merchant QR below, then upload your receipt.",
    },
    payment_review: {
      title: "Payment Under Review",
      next: "No action needed. The merchant is checking your payment.",
    },
    paid: {
      title: "Order Confirmed — Fully Paid",
      next:
        group.status === "finalized"
          ? "Your delivery is confirmed for the dates below."
          : "No payment action needed. Delivery arrangements are being finalized.",
    },
    expired: {
      title: "Reservation Expired",
      next: "Your place is no longer held. Contact the merchant about any payment already sent.",
    },
    cancelled: {
      title: "Reservation Cancelled",
      next: "Contact the merchant if you have already sent payment.",
    },
    payment_exception: {
      title: "Payment Needs Attention",
      next: "Contact the merchant to resolve your submitted payment.",
    },
    not_joined: {
      title: "Join This Lunch Group",
      next: "Choose your meals in the Store and reserve a place.",
    },
  };
  return states[stage] || states.not_joined;
};
export const acceptsParticipants = (group: LunchGroup, now = Date.now()) => {
  if (group.participation)
    return (
      !group.participation.permanentlyClosed &&
      (group.participation.accepting || group.participation.replacements)
    );
  return (
    group.days.some((day) => day.slots > 0) &&
    ((group.status === "collecting" && Date.parse(group.cutoff) > now) ||
      (group.status === "closed" && Date.parse(group.replacementCutoff) > now))
  );
};
export const ownServiceDates = (group: LunchGroup) =>
  group.mine?.deliveryDays?.map((day) => day.date) ||
  (group.mine?.financial
    ? Object.keys(group.mine.financial.days).sort()
    : group.dates);
export const lunchDate = (date: string) =>
  new Date(`${date}T00:00:00+08:00`).toLocaleDateString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
export const lunchDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "medium",
    timeStyle: "short",
  });

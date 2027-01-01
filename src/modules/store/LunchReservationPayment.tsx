import React, { useState } from "react";
import { type LunchGroup, money } from "./services/lunchGroupService";
import { downloadConfiguredPaymentQr } from "./paymentQrDownload";
import {
  customerStage,
  lunchDate,
  lunchDateTime,
  ownServiceDates,
} from "./lunchCustomerPresentation";
const action =
  "rounded-full border border-outline-variant bg-white px-4 py-2 font-bold text-primary disabled:opacity-50";
export default function LunchReservationPayment({
  group,
  busy,
  perform,
}: {
  group: LunchGroup;
  busy: boolean;
  perform: (action: string, extra?: Record<string, unknown>) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const mine = group.mine;
  const stage = customerStage(group),
    financial = mine?.financial,
    dates = ownServiceDates(group);
  const fees = dates.map((date) => ({
    date,
    minor:
      financial?.days[date]?.deliveryMinor ??
      group.days.find((day) => day.date === date)?.estimatedFeeMinor ??
      null,
  }));
  const feePending = fees.some((fee) => fee.minor === null),
    estimatedDelivery = fees.reduce((sum, fee) => sum + (fee.minor || 0), 0);
  const mealSubtotal =
    mine?.pricing?.mealSubtotalMinor ??
    financial?.mealMinor ??
    mine?.mealMinor ??
    0;
  const total =
    financial?.totalMinor ?? (mine?.mealMinor || 0) + estimatedDelivery;
  return (
    <section
      aria-labelledby="group-payment-summary"
      data-payment-state={stage}
      className="space-y-3 rounded-2xl border border-outline-variant/50 bg-white p-4 sm:p-5"
    >
      <h2 id="group-payment-summary" className="text-lg font-bold text-primary">
        Payment Summary
      </h2>
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
      {!mine ? (
        <p className="text-sm">
          Your meal total and delivery estimate will appear after you reserve.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-sm">
            <dt>Meal subtotal</dt>
            <dd className="text-right">{money(mealSubtotal)}</dd>
            {mine.pricing?.discounts.map((discount, index) => (
              <React.Fragment key={index}>
                <dt>{discount.label}</dt>
                <dd className="text-right">−{money(discount.amountMinor)}</dd>
              </React.Fragment>
            ))}
            {fees.map((fee) => (
              <React.Fragment key={fee.date}>
                <dt>
                  {financial ? "Delivery" : "Estimated delivery"} ·{" "}
                  {lunchDate(fee.date)}
                </dt>
                <dd className="text-right">
                  {fee.minor === null ? "To be confirmed" : money(fee.minor)}
                </dd>
              </React.Fragment>
            ))}
            <dt className="border-t pt-2 font-bold">
              {stage === "paid"
                ? "Total paid"
                : financial
                  ? "Finalized total"
                  : "Estimated total"}
            </dt>
            <dd className="border-t pt-2 text-right font-bold">
              {money(total)}
            </dd>
          </dl>
          {!financial && feePending && (
            <p className="text-xs">
              Delivery is still being confirmed and is not yet included in the
              estimated total.
            </p>
          )}
          {stage === "pending" && (
            <p className="text-xs">
              No payment is due until your final total is confirmed.
            </p>
          )}
          {stage === "awaiting_payment" && financial && (
            <>
              <p className="text-sm">
                Pay by{" "}
                {lunchDateTime(
                  mine.paymentDeadline || financial.paymentDeadline,
                )}{" "}
                MYT
              </p>
              <p className="text-sm font-bold">{group.paymentMethod?.name}</p>
              <p className="text-sm">{group.paymentMethod?.instructions}</p>
              {group.paymentMethod?.qrCodeUrl && (
                <>
                  <img
                    className="mx-auto w-56 rounded-xl border bg-white p-3"
                    src={group.paymentMethod.qrCodeUrl}
                    alt="Merchant payment QR"
                  />
                  <button
                    className={action}
                    disabled={busy}
                    onClick={() =>
                      void downloadConfiguredPaymentQr(
                        group.paymentMethod!.qrCodeUrl,
                      ).catch((e) => setError(e.message))
                    }
                  >
                    Save QR
                  </button>
                </>
              )}
              <label className="block text-sm font-bold">
                Upload Payment Receipt
                <input
                  disabled={busy}
                  className="mt-2 block w-full rounded-xl border p-2"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.size > 2 * 1024 * 1024) {
                      setError("Choose a receipt smaller than 2 MB.");
                      return;
                    }
                    setError("");
                    const reader = new FileReader();
                    reader.onerror = () =>
                      setError(
                        "Receipt could not be read. Please select it again.",
                      );
                    reader.onload = () =>
                      void perform("receipt", {
                        dataUrl: reader.result,
                        fileName: file.name,
                      });
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
              <p className="text-xs">
                The merchant confirms payment after checking that the funds have
                arrived.
              </p>
            </>
          )}
          {stage === "payment_review" && (
            <div className="border-t pt-3 text-sm">
              <p className="font-bold">Receipt submitted</p>
              {mine.receipt && (
                <p className="mt-1 break-words">
                  {mine.receipt.fileName} ·{" "}
                  {lunchDateTime(mine.receipt.uploadedAt)} MYT
                </p>
              )}
              <p className="mt-1">
                Your place stays reserved while your receipt is checked. Please
                do not pay again.
              </p>
            </div>
          )}
          {stage === "paid" && (
            <div className="border-t pt-3 text-sm">
              <p className="break-words">
                <strong>Order reference:</strong>{" "}
                {mine.orderNumber || mine.orderId}
              </p>
              {mine.paidAt && (
                <p className="mt-1">
                  Payment confirmed {lunchDateTime(mine.paidAt)} MYT
                </p>
              )}
            </div>
          )}
          {stage === "expired" && (
            <p className="text-xs">
              The amount above is your previous order total, not an invitation
              to pay. Contact the merchant about any transfer already made.
            </p>
          )}
        </>
      )}
    </section>
  );
}

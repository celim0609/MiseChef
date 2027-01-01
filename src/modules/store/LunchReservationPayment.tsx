import React, { useState } from "react";
import {
  type LunchGroup,
  money,
  statusLabel,
} from "./services/lunchGroupService";
import { downloadConfiguredPaymentQr } from "./paymentQrDownload";
const action =
  "rounded-full border border-outline-variant bg-white px-4 py-2 font-bold text-primary disabled:opacity-50";
const time = (v: string) =>
  new Date(v).toLocaleString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "medium",
    timeStyle: "short",
  });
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
  if (!mine) return null;
  const financial = mine.financial;
  const estimate = group.days.reduce(
      (sum, day) => sum + (day.estimatedFeeMinor || 0),
      0,
    ),
    pendingFee = group.days.some((day) => day.estimatedFeeMinor === null);
  const label =
    mine.status === "paid" ? "Recorded / Paid" : statusLabel(mine.status);
  return (
    <section
      aria-label="Your group payment"
      data-payment-state={mine.status}
      className="space-y-3 rounded-2xl border bg-white p-4"
    >
      <h2 className="font-bold">{label}</h2>
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
      {mine.status === "pending" && (
        <>
          <p className="text-sm">
            Your reservation is pending group closure. No payment has been
            collected.
          </p>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt>Meal subtotal</dt>
            <dd className="text-right">{money(mine.mealMinor)}</dd>
            <dt>Estimated delivery</dt>
            <dd className="text-right">
              {pendingFee ? "Awaiting quote" : money(estimate)}
            </dd>
            <dt className="font-bold">Estimated total</dt>
            <dd className="text-right font-bold">
              {money(mine.mealMinor + estimate)}
              {pendingFee ? " + delivery pending" : ""}
            </dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            <button
              className={action}
              disabled={busy}
              onClick={() => void perform("quote")}
            >
              Refresh estimate
            </button>
            {group.status === "collecting" && (
              <button
                className={action}
                disabled={busy}
                onClick={() => void perform("cancel")}
              >
                Cancel reservation
              </button>
            )}
          </div>
        </>
      )}
      {mine.status === "awaiting_payment" && financial && (
        <>
          <dl className="grid grid-cols-2 gap-2">
            <dt>Meal subtotal</dt>
            <dd className="text-right">{money(financial.mealMinor)}</dd>
            <dt>Final delivery charge</dt>
            <dd className="text-right">{money(financial.deliveryMinor)}</dd>
            <dt className="font-bold">Total payable</dt>
            <dd className="text-right font-bold">
              {money(financial.totalMinor)}
            </dd>
          </dl>
          <p className="text-sm">
            Pay by {time(mine.paymentDeadline || financial.paymentDeadline)} MYT
          </p>
          <h3 className="font-bold">
            Make Payment · {group.paymentMethod?.name}
          </h3>
          <p className="text-sm">{group.paymentMethod?.instructions}</p>
          {group.paymentMethod?.qrCodeUrl && (
            <>
              <img
                className="mx-auto w-56 rounded-xl border bg-white p-3"
                alt="Merchant payment QR"
                src={group.paymentMethod.qrCodeUrl}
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
              className="mt-2 block w-full rounded-xl border p-2"
              disabled={busy}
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
            The merchant confirms payment after verifying actual funds received.
          </p>
        </>
      )}
      {mine.status === "payment_review" && financial && (
        <>
          <p className="font-bold">
            Amount submitted · {money(financial.totalMinor)}
          </p>
          <p>Receipt submitted. Awaiting merchant confirmation.</p>
          {mine.receipt && (
            <p className="break-words text-sm">
              {mine.receipt.fileName} · {time(mine.receipt.uploadedAt)} MYT
            </p>
          )}
          <p className="text-sm">
            Your reservation is protected during review. No need to upload
            again.
          </p>
        </>
      )}
      {mine.status === "paid" && financial && (
        <>
          <p className="text-lg font-bold text-emerald-800">
            Paid amount · {money(financial.totalMinor)}
          </p>
          <p className="break-words text-sm">
            Confirmed order · {mine.orderNumber || mine.orderId}
          </p>
          {mine.paidAt && (
            <p className="text-sm">Recorded {time(mine.paidAt)} MYT</p>
          )}
          <p className="text-sm">
            {group.status === "finalized"
              ? "Delivery finalized."
              : "Payment confirmed. Awaiting final delivery reconciliation."}
          </p>
        </>
      )}
      {!["pending", "awaiting_payment", "payment_review", "paid"].includes(
        mine.status,
      ) && (
        <p className="text-sm">
          {mine.status === "expired"
            ? "The payment opportunity expired."
            : mine.status === "cancelled"
              ? "This reservation was cancelled."
              : "The merchant is reviewing a payment exception."}{" "}
          Contact the merchant about transfers already made.
        </p>
      )}
    </section>
  );
}

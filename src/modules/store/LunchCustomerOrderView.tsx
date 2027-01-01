import React from "react";
import QRCode from "qrcode";
import { type LunchGroup } from "./services/lunchGroupService";
import {
  LunchDeliveryDetails,
  LunchYourOrder,
  LunchCustomerGroupSummary,
} from "./LunchCustomerOrderDetails";
import LunchReservationPayment from "./LunchReservationPayment";
import {
  customerStatus,
  acceptsParticipants,
} from "./lunchCustomerPresentation";
const button =
  "rounded-full bg-primary px-4 py-2 font-bold text-on-primary disabled:opacity-50";
const secondary =
  "rounded-full border border-outline-variant bg-white px-4 py-2 font-bold text-primary disabled:opacity-50";
export default function LunchCustomerOrderView({
  group,
  busy,
  error = "",
  notice = "",
  perform,
  setError,
  setNotice,
}: {
  group?: LunchGroup;
  busy: boolean;
  error?: string;
  notice?: string;
  perform: (action: string, extra?: Record<string, unknown>) => Promise<void>;
  setError: (text: string) => void;
  setNotice: (text: string) => void;
}) {
  const origin =
    typeof window === "undefined" ? "http://localhost" : window.location.origin;
  const status = group ? customerStatus(group) : null;
  const inviting = group ? acceptsParticipants(group) : false;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 py-6 text-on-surface sm:py-8">
      <a
        className="text-sm font-bold text-primary"
        href={group ? `/store/${group.storeSlug}` : "#"}
      >
        ← Store
      </a>
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-widest text-secondary">
          MiseChef · Group Lunch
        </p>
        <h1 className="text-2xl font-bold text-primary sm:text-3xl">
          {status?.title || "Your Group Order"}
        </h1>
        {status && <p className="text-sm">{status.next}</p>}
      </header>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {group && (
        <>
          <LunchDeliveryDetails group={group} />
          <LunchYourOrder group={group} />
          <LunchCustomerGroupSummary group={group} />
          <LunchReservationPayment
            group={group}
            busy={busy}
            perform={perform}
          />
          {inviting && (
            <div className="flex flex-wrap gap-2">
              {(!group.mine ||
                ["expired", "cancelled"].includes(group.mine.status)) && (
                <a
                  className={button}
                  href={`/store/${group.storeSlug}?lunchGroup=${group.groupId}`}
                >
                  {group.mine
                    ? "Reserve an available place"
                    : "Join Group → Existing Menu / Weekly Plans"}
                </a>
              )}
              <button
                type="button"
                className={secondary}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(new URL(group.sharePath, origin).href)
                    .then(() => setNotice("Group link copied."))
                    .catch(() =>
                      setError(
                        "The link could not be copied. Please use your browser to share this page.",
                      ),
                    )
                }
              >
                Copy group link
              </button>
              <a
                className={secondary}
                target="_blank"
                rel="noreferrer"
                href={`https://wa.me/?text=${encodeURIComponent(`${group.name} ${new URL(group.sharePath, origin).href}`)}`}
              >
                WhatsApp
              </a>
              <button
                type="button"
                className={secondary}
                onClick={async () => {
                  try {
                    const data = await QRCode.toDataURL(
                      new URL(group.sharePath, origin).href,
                    );
                    const blob = await (await fetch(data)).blob();
                    const url = URL.createObjectURL(blob);
                    const anchor = document.createElement("a");
                    anchor.href = url;
                    anchor.download = "misechef-lunch-group.png";
                    document.body.appendChild(anchor);
                    anchor.click();
                    anchor.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 0);
                  } catch {
                    setError("The group QR could not be saved. Please retry.");
                  }
                }}
              >
                Save group QR
              </button>
            </div>
          )}
          {group.mine?.status === "pending" &&
            group.status === "collecting" &&
            Date.parse(group.cutoff) > Date.now() && (
              <button
                type="button"
                disabled={busy}
                className="text-sm underline"
                onClick={() => void perform("cancel")}
              >
                Cancel reservation
              </button>
            )}
        </>
      )}
    </main>
  );
}

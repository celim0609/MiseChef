import React, { useEffect, useState } from "react";
import { lunchCall } from "./services/lunchGroupService";
export default function LunchReceiptPreview({
  groupId,
  customerId,
  receiptHash,
}: {
  groupId: string;
  customerId: string;
  receiptHash: string;
}) {
  const [url, setUrl] = useState(""),
    [error, setError] = useState(""),
    [generation, setGeneration] = useState(0);
  useEffect(() => {
    let live = true;
    setUrl("");
    setError("");
    void lunchCall<{ url: string }>("receipt_view", { groupId, customerId })
      .then((r) => {
        if (live) setUrl(r.url);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [groupId, customerId, receiptHash, generation]);
  return (
    <div
      aria-label="Payment receipt preview"
      className="rounded-xl border bg-white p-3"
    >
      {url && !error ? (
        <img
          src={url}
          alt="Submitted payment receipt"
          className="mx-auto max-h-80 max-w-full object-contain"
          referrerPolicy="no-referrer"
          onError={() => setError("Receipt preview expired or unavailable.")}
        />
      ) : (
        <p className="text-sm">{error || "Loading receipt…"}</p>
      )}
      {error && (
        <button
          type="button"
          className="mt-2 text-sm font-bold underline"
          onClick={() => setGeneration((v) => v + 1)}
        >
          Reload receipt
        </button>
      )}
    </div>
  );
}

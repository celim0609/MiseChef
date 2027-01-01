import React, { useEffect, useState } from "react";
import { LunchAddress } from "./LunchGroupDelivery";
import { lunchCall, money } from "./services/lunchGroupService";
import {
  lunchDeadlines,
  malaysiaInput,
  fixedFeeMinor,
} from "../../../functions/lunchGroupConfiguration.js";
const field =
  "mt-1 block w-full rounded-xl border border-outline-variant bg-white px-3 py-2 text-on-surface";
const nextMonday = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
};
export default function LunchCreateGroupForm({
  storeId,
  onCreated,
}: {
  storeId: string;
  onCreated: (groupId: string) => Promise<void>;
}) {
  const [name, setName] = useState("Office lunch"),
    [mode, setMode] = useState("same_address"),
    [duration, setDuration] = useState("day"),
    [date, setDate] = useState(nextMonday());
  const [location, setLocation] = useState({ placeId: "", unit: "" }),
    [radius, setRadius] = useState(2),
    [start, setStart] = useState("11:30"),
    [end, setEnd] = useState("13:00");
  const [feeMode, setFeeMode] = useState("auto_quote"),
    [fee, setFee] = useState(""),
    [free, setFree] = useState(true),
    [threshold, setThreshold] = useState(10),
    [countBy, setCountBy] = useState("meals");
  const [cutoff, setCutoff] = useState(() =>
      malaysiaInput(Date.now() + 2 * 3600000),
    ),
    [payment, setPayment] = useState(""),
    [replacement, setReplacement] = useState("");
  const [capacity, setCapacity] = useState(20),
    [subsidy, setSubsidy] = useState("30.00"),
    [override, setOverride] = useState(false),
    [eligible, setEligible] = useState<Record<string, number>>({});
  const [catalog, setCatalog] = useState<{
      products: { id: string; name: string }[];
      defaultEligibleProducts: Record<string, number>;
    }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void lunchCall<NonNullable<typeof catalog>>("catalog", { storeId })
      .then((r) => {
        if (live) {
          setCatalog(r);
          setEligible(r.defaultEligibleProducts);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [storeId]);
  let defaults: ReturnType<typeof lunchDeadlines> | undefined;
  try {
    defaults = lunchDeadlines({
      cutoff,
      paymentDeadline: payment,
      replacementCutoff: replacement,
    });
  } catch {}
  const dates =
    duration === "week"
      ? Array.from({ length: 5 }, (_, i) =>
          new Date(Date.parse(`${date}T00:00:00Z`) + i * 86400000)
            .toISOString()
            .slice(0, 10),
        )
      : [date];
  let fixedTotal: string = "";
  try {
    if (feeMode === "fixed")
      fixedTotal = money(fixedFeeMinor(fee) * dates.length);
  } catch {}
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const deadlines = lunchDeadlines({
        cutoff,
        paymentDeadline: payment,
        replacementCutoff: replacement,
      });
      if (feeMode === "fixed") fixedFeeMinor(fee);
      const result = await lunchCall<{ groupId: string }>("create", {
        storeId,
        input: {
          name,
          mode,
          duration,
          dates,
          window: { start, end },
          ...deadlines,
          locationPlaceId: location.placeId,
          locationUnit: location.unit,
          radiusKm: radius,
          feeMode,
          ...(feeMode === "fixed" ? { fixedFeeInput: fee } : {}),
          freeDelivery: {
            enabled: free,
            threshold,
            countBy: mode === "same_address" ? "meals" : countBy,
          },
          capacity,
          maxSubsidyMinor: fixedFeeMinor(subsidy),
          ...(override ? { eligibleProducts: eligible } : {}),
        },
      });
      await onCreated(result.groupId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please retry.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      aria-label="Create lunch group"
      className="space-y-4 rounded-2xl border bg-surface-container-low p-4"
      onSubmit={submit}
    >
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="contents">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Group name
            <input
              required
              className={field}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Delivery mode
            <select
              className={field}
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                if (e.target.value === "nearby") setFeeMode("auto_quote");
              }}
            >
              <option value="same_address">Same Address</option>
              <option value="nearby">Nearby Addresses</option>
            </select>
          </label>
          <LunchAddress
            label={
              mode === "same_address" ? "Delivery address" : "Delivery center"
            }
            onChange={setLocation}
          />
          {mode === "nearby" && (
            <label>
              Radius (km)
              <input
                required
                className={field}
                type="number"
                min="0.1"
                max="50"
                step="0.1"
                value={radius}
                onChange={(e) => setRadius(Number(e.target.value))}
              />
            </label>
          )}
          <label>
            Duration
            <select
              className={field}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            >
              <option value="day">Single Day</option>
              <option value="week">Weekly</option>
            </select>
          </label>
          <label>
            {duration === "week" ? "Service Monday" : "Service date"}
            <input
              required
              type="date"
              className={field}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Delivery from (MYT)
            <input
              required
              type="time"
              className={field}
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            Delivery until (MYT)
            <input
              required
              type="time"
              className={field}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <label>
            Delivery pricing
            <select
              className={field}
              value={feeMode}
              onChange={(e) => setFeeMode(e.target.value)}
            >
              <option value="auto_quote">Lalamove Auto Quote</option>
              <option value="fixed" disabled={mode === "nearby"}>
                Fixed Fee · Same Address
              </option>
            </select>
          </label>
          {feeMode === "fixed" && (
            <label>
              Fixed delivery fee per day (RM)
              <input
                required
                className={field}
                type="number"
                min="0"
                step="0.01"
                value={fee}
                placeholder="Enter an amount"
                onChange={(e) => setFee(e.target.value)}
              />
              <span className="block text-xs">
                Whole-group charge per service day, shared among participants.
                {duration === "week" && fixedTotal
                  ? ` ${dates.length} days: ${fixedTotal} weekly delivery total before any free-delivery approval.`
                  : ""}
              </span>
            </label>
          )}
          <label>
            Reservation cutoff (MYT)
            <input
              required
              type="datetime-local"
              className={field}
              value={cutoff}
              onChange={(e) => setCutoff(e.target.value)}
            />
          </label>
        </div>
        {duration === "week" && (
          <p className="text-sm">Service dates: {dates.join(", ")}</p>
        )}
        <div>
          <label>
            <input
              type="checkbox"
              checked={free}
              onChange={(e) => setFree(e.target.checked)}
            />{" "}
            Enable free delivery
          </label>
          {free && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label>
                Free-delivery threshold
                <input
                  required
                  aria-label="Free-delivery threshold"
                  type="number"
                  min="1"
                  className={field}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                />
              </label>
              <label>
                Count by
                <select
                  className={field}
                  disabled={mode === "same_address"}
                  value={mode === "same_address" ? "meals" : countBy}
                  onChange={(e) => setCountBy(e.target.value)}
                >
                  <option value="meals">Eligible meals</option>
                  <option value="addresses">Distinct addresses</option>
                </select>
              </label>
            </div>
          )}
        </div>
        <p className="text-sm">
          Uses the existing eligible Lunch Menu and Weekly Plans. Payment is due
          two hours after cutoff; replacement closes two hours later.
        </p>
        <details>
          <summary className="cursor-pointer font-bold">
            Advanced Settings
          </summary>
          <div className="mt-3 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Payment deadline adjustment (MYT)
                <input
                  type="datetime-local"
                  className={field}
                  value={payment}
                  placeholder={
                    defaults ? malaysiaInput(defaults.paymentDeadline) : ""
                  }
                  onChange={(e) => setPayment(e.target.value)}
                />
                <span className="text-xs">
                  {!payment && defaults
                    ? `Default: ${malaysiaInput(defaults.paymentDeadline).replace("T", " ")} MYT`
                    : ""}
                </span>
              </label>
              <label>
                Replacement cutoff adjustment (MYT)
                <input
                  type="datetime-local"
                  className={field}
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                />
                <span className="text-xs">
                  {!replacement && defaults
                    ? `Default: ${malaysiaInput(defaults.replacementCutoff).replace("T", " ")} MYT`
                    : ""}
                </span>
              </label>
              <label>
                Maximum participants per date
                <input
                  required
                  type="number"
                  min="1"
                  max="80"
                  className={field}
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value))}
                />
              </label>
              <label>
                Maximum merchant subsidy, all dates (RM)
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  className={field}
                  value={subsidy}
                  onChange={(e) => setSubsidy(e.target.value)}
                />
              </label>
            </div>
            <label className="block">
              <input
                type="checkbox"
                checked={override}
                onChange={(e) => setOverride(e.target.checked)}
              />{" "}
              Override existing lunch eligibility
            </label>
            {override && (
              <fieldset>
                <legend className="text-sm font-bold">
                  Main lunches only · options never add portions
                </legend>
                <div className="mt-2 flex flex-wrap gap-3">
                  {catalog?.products.map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={Boolean(eligible[p.id])}
                        onChange={(e) =>
                          setEligible((old) => {
                            const next = { ...old };
                            if (e.target.checked) next[p.id] = 1;
                            else delete next[p.id];
                            return next;
                          })
                        }
                      />{" "}
                      {p.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
        </details>
        <button
          type="submit"
          disabled={busy || !catalog}
          className="rounded-full bg-primary px-5 py-3 font-bold text-on-primary disabled:opacity-50"
        >
          {busy ? "Creating…" : "Create Group"}
        </button>
      </fieldset>
    </form>
  );
}

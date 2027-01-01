import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  lunchCall,
  lunchLocal,
  money,
  statusLabel,
  type LunchGroup,
  type LunchMember,
} from "./services/lunchGroupService";
import { downloadConfiguredPaymentQr } from "./paymentQrDownload";
const field =
  "mt-1 block w-full rounded-xl border border-outline-variant bg-white px-3 py-2 text-on-surface";
const button =
  "rounded-full bg-primary px-4 py-2 font-bold text-on-primary disabled:opacity-50";
const secondary =
  "rounded-full border border-outline-variant bg-white px-4 py-2 font-bold text-primary disabled:opacity-50";
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Please retry.";
const localTime = (iso: string) =>
  new Date(iso).toLocaleString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    dateStyle: "medium",
    timeStyle: "short",
  });
export function LunchProgress({
  group,
  compact = false,
}: {
  group: LunchGroup;
  compact?: boolean;
}) {
  if (compact)
    return (
      <div className="space-y-1 text-xs">
        {group.days.map((day) => (
          <p key={day.date}>
            <strong>{day.date}</strong> · {day.reserved} reserved / {day.paid}{" "}
            paid
            {group.freeDelivery.enabled
              ? ` · ${day.progress}/${group.freeDelivery.threshold} ${group.freeDelivery.countBy} toward free delivery`
              : ""}
            {day.estimatedFeeMinor !== null
              ? ` · ${money(day.estimatedFeeMinor)}`
              : ""}
          </p>
        ))}
      </div>
    );
  return (
    <div className="space-y-2">
      {group.days.map((day) => (
        <div
          key={day.date}
          className="rounded-xl bg-surface-container-low p-3 text-sm"
        >
          <div className="flex flex-wrap justify-between gap-2">
            <strong>
              {day.date} · {group.window.start}–{group.window.end}
            </strong>
            <span>
              {day.reserved} reserved · {day.paid} paid · {day.slots} slots
            </span>
          </div>
          {group.freeDelivery.enabled && (
            <>
              <progress
                aria-label={`${day.date} reservation progress`}
                className="mt-2 h-2 w-full accent-emerald-700"
                max={group.freeDelivery.threshold}
                value={Math.min(day.progress, group.freeDelivery.threshold)}
              />
              <span>
                {day.progress}/{group.freeDelivery.threshold}{" "}
                {group.freeDelivery.countBy} reserved toward free delivery ·{" "}
                {day.paidPortions} paid portions
              </span>
            </>
          )}
          <p className="text-xs">
            {day.portions} lunch portions · {day.addresses} distinct
            destinations
          </p>
          <p>
            {day.quoteMinor === null
              ? "Delivery estimate pending"
              : `Latest route quote ${money(day.quoteMinor)}${day.estimateValid ? "" : " · refresh required"}`}
            {day.estimatedFeeMinor !== null
              ? ` · Your ${group.mine?.financial ? "final charge" : "provisional share"} ${money(day.estimatedFeeMinor)}`
              : ""}
          </p>
        </div>
      ))}
    </div>
  );
}
export function LunchAddress({
  onChange,
  label = "Delivery address",
}: {
  onChange: (value: { placeId: string; unit: string }) => void;
  label?: string;
}) {
  const [query, setQuery] = useState(""),
    [unit, setUnit] = useState(""),
    [selected, setSelected] = useState("");
  const [results, setResults] = useState<{ placeId: string; label: string }[]>(
      [],
    ),
    [error, setError] = useState("");
  const session = useRef(crypto.randomUUID());
  useEffect(() => {
    if (query.length < 3 || selected) return;
    let current = true;
    const timer = setTimeout(
      () =>
        void lunchCall<{ suggestions: typeof results }>("search", {
          query,
          sessionToken: session.current,
        })
          .then((r) => {
            if (current) setResults(r.suggestions);
          })
          .catch((e) => {
            if (current) setError(errorText(e));
          }),
      400,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, selected]);
  return (
    <div>
      <label className="block text-sm font-bold">
        {label}
        <input
          className={field}
          value={query}
          placeholder={
            lunchLocal
              ? "Search “office”, “school” or “home”"
              : "Search for a verified address"
          }
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected("");
            onChange({ placeId: "", unit });
          }}
        />
      </label>
      {results.length > 0 && !selected && (
        <div className="rounded-xl border bg-white">
          {results.map((r) => (
            <button
              className="block w-full border-b p-3 text-left text-sm"
              type="button"
              key={r.placeId}
              onClick={() => {
                setSelected(r.placeId);
                setQuery(r.label);
                setResults([]);
                onChange({ placeId: r.placeId, unit });
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
      <label className="mt-2 block text-sm">
        Unit / collection point
        <input
          className={field}
          value={unit}
          onChange={(e) => {
            setUnit(e.target.value);
            onChange({ placeId: selected, unit: e.target.value });
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function LunchCartSummary({
  group,
  subtotal,
  dates,
}: {
  group: LunchGroup;
  subtotal: number;
  dates?: string[];
}) {
  if (dates)
    group = {
      ...group,
      dates,
      days: group.days.filter((day) => dates.includes(day.date)),
    };
  const estimated = group.days.reduce(
    (n, d) => n + (d.estimatedFeeMinor || 0),
    0,
  );
  return (
    <section
      className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-primary"
      aria-label="Group Delivery summary"
    >
      <strong>{group.name} · Group lunch delivery</strong>
      <p className="text-sm">
        {group.mode === "same_address"
          ? "Shared destination"
          : "Nearby addresses"}{" "}
        · {group.dates.join(", ")}
      </p>
      <p className="text-sm">Reserve by {localTime(group.cutoff)} MYT</p>
      <div className="mt-3">
        <LunchProgress group={group} compact />
      </div>
      <p className="mt-2 font-bold">
        Estimated total {money(Math.round(subtotal * 100) + estimated)}{" "}
        {group.days.some((d) => d.estimatedFeeMinor === null)
          ? "+ delivery pending"
          : ""}
      </p>
      <p className="text-xs">
        Reservation only. Delivery and any free delivery qualification are
        finalized after closure. No payment is taken now.
      </p>
    </section>
  );
}
export function LunchGroupPage({ groupId }: { groupId: string }) {
  const [group, setGroup] = useState<LunchGroup>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const load = async () =>
    setGroup(await lunchCall<LunchGroup>("get", { groupId }));
  useEffect(() => {
    void load().catch((e) => setError(errorText(e)));
    const timer = setInterval(() => void load().catch(() => {}), 15000);
    return () => clearInterval(timer);
  }, [groupId]);
  useEffect(() => {
    if (
      !group?.mine ||
      !["pending", "awaiting_payment", "paid"].includes(group.mine.status) ||
      group.status === "finalized" ||
      group.days.every((d) => d.estimateValid || !d.reserved)
    )
      return;
    const timer = setTimeout(
      () =>
        void lunchCall("quote", { groupId })
          .then(load)
          .catch(() => {}),
      800,
    );
    return () => clearTimeout(timer);
  }, [group?.revision, group?.mine?.status, groupId]);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError("");
    try {
      await lunchCall(action, { groupId, ...extra });
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4 py-8 text-on-surface">
      <a
        className="font-bold text-primary"
        href={group ? `/store/${group.storeSlug}` : "#"}
      >
        ← Store
      </a>
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-secondary">
          MiseChef · Lunch together
        </p>
        <h1 className="mt-2 text-3xl font-bold text-primary">
          {group?.name || "Lunch Group Delivery"}
        </h1>
      </header>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {group && (
        <>
          <div className="flex flex-wrap justify-between gap-2">
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold">
              {statusLabel(group.status)}
            </span>
            <span className="text-sm">
              {group.mode === "same_address"
                ? "Same Address"
                : `Nearby · ${group.radiusKm} km radius`}
            </span>
          </div>
          <p>{group.location.formattedAddress}</p>
          <LunchProgress group={group} />
          <p className="text-sm">
            Reservation cutoff {localTime(group.cutoff)} MYT. Free delivery is
            subject to final merchant approval.
          </p>
          {group.mine ? (
            <section className="space-y-3 rounded-2xl border p-4">
              <h2 className="font-bold">
                Your reservation · {statusLabel(group.mine.status)}
              </h2>
              {group.mine.financial ? (
                <>
                  <dl className="grid grid-cols-2 gap-2">
                    <dt>Meal subtotal</dt>
                    <dd className="text-right">
                      {money(group.mine.financial.mealMinor)}
                    </dd>
                    <dt>Final delivery charge</dt>
                    <dd className="text-right">
                      {money(group.mine.financial.deliveryMinor)}
                    </dd>
                    <dt className="font-bold">Total payable</dt>
                    <dd className="text-right font-bold">
                      {money(group.mine.financial.totalMinor)}
                    </dd>
                  </dl>
                  <p className="text-sm">
                    Payment deadline{" "}
                    {localTime(
                      group.mine.paymentDeadline ||
                        group.mine.financial.paymentDeadline,
                    )}{" "}
                    MYT
                  </p>
                  {group.mine.status === "awaiting_payment" && (
                    <>
                      <h3 className="font-bold">
                        Make Payment · {group.paymentMethod?.name}
                      </h3>
                      <p className="text-sm">
                        {group.paymentMethod?.instructions}
                      </p>
                      {group.paymentMethod?.qrCodeUrl && (
                        <>
                          <img
                            className="mx-auto w-56 rounded-xl border bg-white p-3"
                            src={group.paymentMethod.qrCodeUrl}
                            alt="Merchant payment QR"
                          />
                          <button
                            className={secondary}
                            disabled={busy}
                            onClick={() =>
                              void downloadConfiguredPaymentQr(
                                group.paymentMethod!.qrCodeUrl,
                              ).catch((e) => setError(errorText(e)))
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
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className={field}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            if (file.size > 2 * 1024 * 1024) {
                              setError("Choose a receipt smaller than 2 MB.");
                              return;
                            }
                            const reader = new FileReader();
                            reader.onload = () =>
                              void act("receipt", {
                                dataUrl: reader.result,
                                fileName: file.name,
                              });
                            reader.readAsDataURL(file);
                          }}
                        />
                      </label>
                      <p className="text-xs">
                        Payment is confirmed only after the merchant verifies
                        actual receipt of funds.
                      </p>
                    </>
                  )}
                  {group.mine.status === "payment_review" && (
                    <p>
                      Receipt received. Your reservation remains protected while
                      the merchant reviews payment.
                    </p>
                  )}
                  {group.mine.status === "paid" && (
                    <p className="font-bold text-emerald-800">
                      Payment confirmed ·{" "}
                      {group.status === "finalized"
                        ? "Delivery finalized"
                        : "Awaiting final delivery reconciliation"}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p>
                    No payment has been collected. Your lunch is reserved
                    pending group closure.
                  </p>
                  <button
                    disabled={busy}
                    className={secondary}
                    onClick={() => void act("quote")}
                  >
                    Refresh provisional estimate
                  </button>
                  {group.status === "collecting" && (
                    <button
                      disabled={busy}
                      className={secondary}
                      onClick={() => void act("cancel")}
                    >
                      Cancel reservation
                    </button>
                  )}
                </>
              )}
            </section>
          ) : null}
          {(!group.mine ||
            ["expired", "cancelled"].includes(group.mine.status)) &&
            group.status !== "finalized" &&
            group.days.some((d) => d.slots > 0) && (
              <a
                className={`${button} inline-block`}
                href={`/store/${group.storeSlug}?lunchGroup=${groupId}`}
              >
                Join Group → Existing Menu / Weekly Plans
              </a>
            )}
          <div className="flex flex-wrap gap-2">
            <button
              className={secondary}
              onClick={() =>
                void navigator.clipboard
                  .writeText(new URL(group.sharePath, location.origin).href)
                  .then(() => setNotice("Group link copied."))
              }
            >
              Copy group link
            </button>
            <a
              className={secondary}
              target="_blank"
              rel="noreferrer"
              href={`https://wa.me/?text=${encodeURIComponent(`${group.name} ${new URL(group.sharePath, location.origin).href}`)}`}
            >
              WhatsApp
            </a>
            <button
              className={secondary}
              onClick={async () => {
                const url = await QRCode.toDataURL(
                  new URL(group.sharePath, location.origin).href,
                );
                const a = document.createElement("a");
                a.href = url;
                a.download = "misechef-lunch-group.png";
                a.click();
              }}
            >
              Save group QR
            </button>
          </div>
        </>
      )}
    </main>
  );
}
const localDeadline = (hours: number) =>
  new Date(
    Date.now() + hours * 3600000 - new Date().getTimezoneOffset() * 60000,
  )
    .toISOString()
    .slice(0, 16);
const nextMonday = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
};
export function LunchGroupPanel({ storeId }: { storeId: string }) {
  const [history, setHistory] = useState<
    Array<{
      id: string;
      type: string;
      reason?: string;
      customerId?: string;
      uid?: string;
      verifiedPhone?: string;
      createdAt?: string;
      updatedAt?: string;
    }>
  >([]);
  const [groups, setGroups] = useState<
      {
        groupId: string;
        name: string;
        date: string;
        mode: string;
        status: string;
      }[]
    >([]),
    [group, setGroup] = useState<LunchGroup>(),
    [creating, setCreating] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<LunchMember>();
  const [name, setName] = useState("Office lunch"),
    [mode, setMode] = useState("same_address"),
    [duration, setDuration] = useState("day"),
    [date, setDate] = useState(nextMonday()),
    [location, setLocation] = useState({ placeId: "", unit: "" }),
    [radius, setRadius] = useState(2),
    [capacity, setCapacity] = useState(20),
    [free, setFree] = useState(true),
    [threshold, setThreshold] = useState(10),
    [countBy, setCountBy] = useState("meals"),
    [subsidy, setSubsidy] = useState(30),
    [fixed, setFixed] = useState(""),
    [windowStart, setWindowStart] = useState("11:30"),
    [windowEnd, setWindowEnd] = useState("13:00");
  const [cutoff, setCutoff] = useState(() => localDeadline(2)),
    [deadline, setDeadline] = useState(() => localDeadline(4)),
    [replacement, setReplacement] = useState(() => localDeadline(6)),
    [products, setProducts] = useState<{ id: string; name: string }[]>([]),
    [eligible, setEligible] = useState<Record<string, number>>({}),
    [reference, setReference] = useState(""),
    [funds, setFunds] = useState(false),
    [reason, setReason] = useState(""),
    [newLimit, setNewLimit] = useState(""),
    [external, setExternal] = useState(false);
  const refresh = async () =>
    setGroups(
      (await lunchCall<{ groups: typeof groups }>("list", { storeId })).groups,
    );
  const detail = async (groupId: string) => {
    setGroup(await lunchCall<LunchGroup>("review", { groupId }));
  };
  useEffect(() => {
    void refresh().catch((e) => setError(errorText(e)));
    void lunchCall<{ products: typeof products }>("catalog", { storeId })
      .then((r) => setProducts(r.products))
      .catch(() => {});
  }, [storeId]);
  useEffect(() => {
    if (!group?.groupId) return;
    const timer = setInterval(
      () => void detail(group.groupId).catch(() => {}),
      15000,
    );
    return () => clearInterval(timer);
  }, [group?.groupId]);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError("");
    try {
      await lunchCall(action, { groupId: group?.groupId, ...extra });
      if (group) await detail(group.groupId);
      await refresh();
      setSelected(undefined);
      setReference("");
      setFunds(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const dates =
        duration === "week"
          ? Array.from({ length: 5 }, (_, i) =>
              new Date(Date.parse(`${date}T00:00:00Z`) + i * 86400000)
                .toISOString()
                .slice(0, 10),
            )
          : [date];
      const result = await lunchCall<{ groupId: string }>("create", {
        storeId,
        input: {
          name,
          mode,
          duration,
          dates,
          window: { start: windowStart, end: windowEnd },
          cutoff: new Date(cutoff).toISOString(),
          paymentDeadline: new Date(deadline).toISOString(),
          replacementCutoff: new Date(replacement).toISOString(),
          locationPlaceId: location.placeId,
          locationUnit: location.unit,
          radiusKm: radius,
          capacity,
          freeDelivery: {
            enabled: free,
            threshold,
            countBy: mode === "same_address" ? "meals" : countBy,
          },
          maxSubsidyMinor: Math.round(subsidy * 100),
          fixedChargeMinor:
            fixed === "" ? null : Math.round(Number(fixed) * 100),
          eligibleProducts: eligible,
        },
      });
      setCreating(false);
      await refresh();
      await detail(result.groupId);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-4 text-on-surface lg:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-primary">
            Lunch Group Delivery
          </h1>
          <p className="text-sm text-on-surface-variant">
            Reservations, payment review and daily delivery
          </p>
        </div>
        <button className={button} onClick={() => setCreating(!creating)}>
          Create Group
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {creating && (
        <form
          className="space-y-4 rounded-2xl border bg-surface-container-low p-4"
          onSubmit={create}
        >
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
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="same_address">Same Address</option>
                <option value="nearby">Nearby Addresses</option>
              </select>
            </label>
            <LunchAddress
              label={
                mode === "same_address"
                  ? "Shared destination"
                  : "Delivery center"
              }
              onChange={setLocation}
            />
            {mode === "nearby" && (
              <label>
                Radius (km)
                <input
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
                <option value="day">Single Day Group</option>
                <option value="week">Weekly Lunch Group</option>
              </select>
            </label>
            <label>
              {duration === "week" ? "Service Monday" : "Delivery date"}
              <input
                required
                className={field}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              Delivery from
              <input
                required
                className={field}
                type="time"
                value={windowStart}
                onChange={(e) => setWindowStart(e.target.value)}
              />
            </label>
            <label>
              Delivery until
              <input
                required
                className={field}
                type="time"
                value={windowEnd}
                onChange={(e) => setWindowEnd(e.target.value)}
              />
            </label>
            <label>
              Reservation cutoff (your local time)
              <input
                required
                className={field}
                type="datetime-local"
                value={cutoff}
                onChange={(e) => setCutoff(e.target.value)}
              />
            </label>
            <label>
              Payment deadline
              <input
                required
                className={field}
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </label>
            <label>
              Replacement cutoff
              <input
                required
                className={field}
                type="datetime-local"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
              />
            </label>
            <label>
              Maximum participants per date
              <input
                required
                className={field}
                type="number"
                min="1"
                max="80"
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
              />
            </label>
          </div>
          <fieldset>
            <legend className="font-bold">Existing main lunch products</legend>
            <p className="text-xs">
              Select main lunch portions only. Their existing options remain
              available.
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              {products.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={Boolean(eligible[p.id])}
                    onChange={(e) =>
                      setEligible((old) => {
                        const copy = { ...old };
                        if (e.target.checked) copy[p.id] = 1;
                        else delete copy[p.id];
                        return copy;
                      })
                    }
                  />{" "}
                  {p.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <input
              type="checkbox"
              checked={free}
              onChange={(e) => setFree(e.target.checked)}
            />{" "}
            Enable free delivery
          </label>
          {free && (
            <div className="flex gap-2">
              <input
                aria-label="Free delivery threshold"
                className={field}
                type="number"
                min="1"
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
              />
              <select
                aria-label="Threshold counting method"
                className={field}
                disabled={mode === "same_address"}
                value={mode === "same_address" ? "meals" : countBy}
                onChange={(e) => setCountBy(e.target.value)}
              >
                <option value="meals">Eligible meals</option>
                <option value="addresses">Distinct addresses</option>
              </select>
            </div>
          )}
          <details>
            <summary className="cursor-pointer font-bold">
              Advanced settings
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label>
                Maximum merchant subsidy for all dates (RM)
                <input
                  className={field}
                  type="number"
                  min="0"
                  step="0.01"
                  value={subsidy}
                  onChange={(e) => setSubsidy(Number(e.target.value))}
                />
              </label>
              {mode === "same_address" && (
                <label>
                  Fixed customer delivery charge, whole route (RM)
                  <input
                    className={field}
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Use provider quotation"
                    value={fixed}
                    onChange={(e) => setFixed(e.target.value)}
                  />
                </label>
              )}
            </div>
          </details>
          <button className={button} disabled={busy}>
            Create Group
          </button>
        </form>
      )}
      <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav className="space-y-2" aria-label="Lunch groups">
          {groups.map((g) => (
            <button
              key={g.groupId}
              className={`block w-full rounded-xl border p-3 text-left ${group?.groupId === g.groupId ? "border-emerald-600 bg-emerald-50" : "bg-white"}`}
              onClick={() => {
                setSelected(undefined);
                void detail(g.groupId).catch((e) => setError(errorText(e)));
              }}
            >
              <strong>{g.name}</strong>
              <span className="block text-sm">
                {g.date} ·{" "}
                {g.mode === "same_address" ? "Same Address" : "Nearby"}
              </span>
              <span className="text-xs">{statusLabel(g.status)}</span>
            </button>
          ))}
        </nav>
        {group ? (
          <section className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold">{group.name}</h2>
              <a
                className={secondary}
                href={group.sharePath}
                target="_blank"
                rel="noreferrer"
              >
                Share Group ↗
              </a>
            </div>
            <LunchProgress group={group} />
            <div className="flex flex-wrap gap-3 text-sm">
              <span>{group.reviewCount} payment reviews</span>
              <span>{group.expiredCount} expired</span>
              <span>
                Estimated subsidy {money(group.totalSubsidyMinor || 0)} /{" "}
                {money(group.maxSubsidyMinor || 0)}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy || group.status === "finalized"}
                className={secondary}
                onClick={() => void act("quote_review")}
              >
                Refresh delivery quote
              </button>
              <button
                disabled={busy || group.status === "finalized"}
                className={button}
                onClick={() => void act("close")}
              >
                {group.status === "closed"
                  ? "Finalize replacement charges"
                  : "Close Group"}
              </button>
              <button
                className={secondary}
                disabled={busy}
                onClick={() => void detail(group.groupId)}
              >
                Refresh
              </button>
            </div>
            <div className="divide-y rounded-xl border bg-white">
              {!group.members?.length && (
                <p className="p-4 text-sm">
                  No reservations yet. Share the group link to start.
                </p>
              )}
              {group.members?.map((m) => (
                <button
                  key={m.uid}
                  className="flex w-full flex-wrap items-center justify-between gap-2 p-3 text-left hover:bg-emerald-50"
                  onClick={() => {
                    setSelected(selected?.uid === m.uid ? undefined : m);
                    setFunds(false);
                    setReference("");
                  }}
                >
                  <span>
                    <strong>{m.name}</strong>
                    <span className="ml-2 text-sm">
                      {statusLabel(m.status)}
                    </span>
                  </span>
                  <span className="text-sm">
                    {Object.values<{ portions: number }>(m.days).reduce(
                      (n, d) => n + d.portions,
                      0,
                    )}{" "}
                    portions across dates
                    {m.financial ? ` · ${money(m.financial.totalMinor)}` : ""} →
                  </span>
                </button>
              ))}
            </div>
            {selected && (
              <section className="space-y-3 rounded-xl border bg-surface-container-low p-4">
                <div className="flex justify-between">
                  <h3 className="font-bold">
                    {selected.name} · {statusLabel(selected.status)}
                  </h3>
                  <button
                    onClick={() => setSelected(undefined)}
                    aria-label="Close participant details"
                  >
                    ✕
                  </button>
                </div>
                <p className="text-sm">{selected.phone}</p>
                {Object.entries(selected.addresses).map(
                  ([d, a]: [
                    string,
                    { formattedAddress: string; unit?: string },
                  ]) => (
                    <p key={d} className="text-sm">
                      {d}: {a.formattedAddress} {a.unit}
                    </p>
                  ),
                )}
                <p className="text-sm">
                  {selected.items
                    .map((i) => `${i.quantity} × ${i.productName}`)
                    .join(", ")}
                </p>
                {selected.receipt && (
                  <button
                    className={secondary}
                    onClick={async () => {
                      try {
                        const r = await lunchCall<{ url: string }>(
                          "receipt_view",
                          { groupId: group.groupId, customerId: selected.uid },
                        );
                        window.open(r.url, "_blank", "noopener");
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    Review Payment Receipt
                  </button>
                )}
                {selected.status === "payment_review" && (
                  <>
                    <label className="block text-sm">
                      Bank / wallet transfer reference
                      <input
                        className={field}
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                    </label>
                    <label className="block text-sm">
                      <input
                        type="checkbox"
                        checked={funds}
                        onChange={(e) => setFunds(e.target.checked)}
                      />{" "}
                      I verified actual funds received for{" "}
                      {money(selected.financial?.totalMinor || 0)}
                    </label>
                    <button
                      className={button}
                      disabled={busy || !funds || !reference.trim()}
                      onClick={() =>
                        void act("confirm_payment", {
                          customerId: selected.uid,
                          transferReference: reference,
                          fundsReceived: funds,
                        })
                      }
                    >
                      Confirm Payment
                    </button>
                  </>
                )}
                <details>
                  <summary className="cursor-pointer text-sm font-bold">
                    More · customer and payment exceptions
                  </summary>
                  <label className="mt-3 block text-sm">
                    Audit reason
                    <input
                      className={field}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      disabled={busy || !reason.trim()}
                      className={secondary}
                      onClick={() =>
                        void act("restrict", {
                          customerId: selected.uid,
                          restricted: true,
                          reason,
                        })
                      }
                    >
                      Restrict group participation
                    </button>
                    <button
                      disabled={busy || !reason.trim()}
                      className={secondary}
                      onClick={() =>
                        void act("restrict", {
                          customerId: selected.uid,
                          restricted: false,
                          reason,
                        })
                      }
                    >
                      Unblock
                    </button>
                    <button
                      disabled={busy || !reason.trim()}
                      className={secondary}
                      onClick={() =>
                        void act("exception", {
                          customerId: selected.uid,
                          exceptionAction: "cancel",
                          reason,
                        })
                      }
                    >
                      Cancel reservation
                    </button>
                    <button
                      disabled={busy || !reason.trim()}
                      className={secondary}
                      onClick={() =>
                        void act("exception", {
                          customerId: selected.uid,
                          exceptionAction: "reject_receipt",
                          reason,
                        })
                      }
                    >
                      Dispute receipt
                    </button>
                    <button
                      disabled={busy || !reason.trim()}
                      className={secondary}
                      onClick={() =>
                        void act("exception", {
                          customerId: selected.uid,
                          exceptionAction: "extend_payment",
                          reason,
                          deadline: group.replacementCutoff,
                        })
                      }
                    >
                      Reopen payment until replacement cutoff
                    </button>
                  </div>
                </details>
              </section>
            )}
            <details className="rounded-xl border p-3">
              <summary className="cursor-pointer font-bold">
                More · reconciliation and subsidy
              </summary>
              <button
                type="button"
                className={`${secondary} mt-3`}
                onClick={async () => {
                  try {
                    const result = await lunchCall<{ events: typeof history }>(
                      "history",
                      { groupId: group.groupId },
                    );
                    setHistory(result.events);
                  } catch (e) {
                    setError(errorText(e));
                  }
                }}
              >
                Audit and no-show history
              </button>
              {history.length > 0 && (
                <ul className="mt-3 space-y-2 text-xs">
                  {history.map((event) => (
                    <li
                      key={event.id}
                      className="rounded-lg bg-surface-container-low p-2"
                    >
                      {event.createdAt || event.updatedAt} · {event.type} ·{" "}
                      {event.customerId || event.uid} {event.verifiedPhone}{" "}
                      {event.reason}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 space-y-3">
                <p className="text-sm">
                  Only confirmed paid orders are released. Delivery remains
                  externally arranged using the reviewed route.
                </p>
                <label className="block text-sm">
                  <input
                    type="checkbox"
                    checked={external}
                    onChange={(e) => setExternal(e.target.checked)}
                  />{" "}
                  I reviewed all payments, routes and subsidy; arrange delivery
                  externally.
                </label>
                <button
                  className={button}
                  disabled={busy || !external || group.status === "finalized"}
                  onClick={() =>
                    void act("finalize_delivery", {
                      confirmExternalArrangement: external,
                    })
                  }
                >
                  Finalize Delivery
                </button>
                <label className="block text-sm">
                  Explicitly approved subsidy cap (RM)
                  <input
                    className={field}
                    type="number"
                    min="0"
                    step="0.01"
                    value={newLimit}
                    onChange={(e) => setNewLimit(e.target.value)}
                  />
                </label>
                <label className="block text-sm">
                  Approval reason
                  <input
                    className={field}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button
                  className={secondary}
                  disabled={busy || !reason || !newLimit}
                  onClick={() =>
                    void act("exception", {
                      exceptionAction: "approve_subsidy",
                      reason,
                      maxSubsidyMinor: Math.round(Number(newLimit) * 100),
                    })
                  }
                >
                  Approve subsidy limit
                </button>
              </div>
            </details>
          </section>
        ) : (
          <p className="py-6 text-sm">
            Select a group to review reservations and payments.
          </p>
        )}
      </div>
    </main>
  );
}

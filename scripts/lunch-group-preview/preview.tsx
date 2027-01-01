import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import PublicStorePage from "../../src/modules/store/PublicStorePage";
import {
  LunchGroupPage,
  LunchGroupPanel,
} from "../../src/modules/store/LunchGroupDelivery";
import "../../src/index.css";
function Preview() {
  const [identity, setIdentity] = useState(
    localStorage.getItem("lunch-fixture-identity") || "alice",
  );
  const [info, setInfo] = useState<{
    storeId: string;
    groups: { groupId: string; sharePath: string }[];
  }>();
  useEffect(() => {
    void fetch("/__lunch/info")
      .then((r) => r.json())
      .then(setInfo);
  }, []);
  const q = new URLSearchParams(location.search),
    group = q.get("group");
  const merchant = location.pathname === "/merchant";
  return (
    <>
      <div className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
          <strong>LOCAL ACCEPTANCE · SYNTHETIC ONLY</strong>
          <label>
            Identity{" "}
            <select
              className="rounded border bg-white p-1"
              value={identity}
              onChange={(e) => {
                localStorage.setItem("lunch-fixture-identity", e.target.value);
                setIdentity(e.target.value);
                location.reload();
              }}
            >
              {["alice", "bob", "carol", "owner"].map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
          </label>
          <a className="underline" href="/">
            Groups
          </a>
          <a className="underline" href="/merchant">
            Merchant POS
          </a>
          <a className="underline" href="/store/lunch-preview">
            Normal Store
          </a>
          <span className="text-xs">No real payments or provider bookings</span>
        </div>
      </div>
      {merchant ? (
        <LunchGroupPanel storeId={info?.storeId || "lunch-fixture-store"} />
      ) : group ? (
        <LunchGroupPage groupId={group} />
      ) : location.pathname.startsWith("/store/") ? (
        <div className="mx-auto max-w-7xl p-4">
          <PublicStorePage slug="lunch-preview" currentUser={null} />
        </div>
      ) : (
        <main className="mx-auto max-w-3xl space-y-5 p-6 py-12 text-primary">
          <p className="text-sm uppercase tracking-widest">
            MiseChef · Existing Store workflow
          </p>
          <h1 className="text-4xl font-bold">Lunch, together.</h1>
          <p>
            Choose a group, continue to the existing menu and cart, and reserve
            your lunch. Pay the merchant QR after closure.
          </p>
          <div className="grid gap-3">
            {info?.groups.map((g, i) => (
              <a
                className="rounded-2xl border bg-white p-5 font-bold shadow-sm hover:bg-emerald-50"
                key={g.groupId}
                href={g.sharePath}
              >
                {
                  [
                    "Same Address · Single day",
                    "Nearby Addresses · Single day",
                    "Weekly Lunch · Five days",
                  ][i]
                }{" "}
                →
              </a>
            ))}
          </div>
          <p className="text-sm">
            Alice has the same-address lunch, Bob the nearby lunch, and Carol
            the weekly lunches. Choose Owner in Merchant POS to close a group,
            review a synthetic receipt and confirm payment.
          </p>
        </main>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Preview />);

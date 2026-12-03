import { mytInputValue, mytInputToIso } from "./promotionCodeDates";
import { useEffect, useState } from "react";
import { promotionCodeService } from "./services/promotionCodeService";
import type { CodeRedemption, PromotionCodeConfig } from "./promotionCodeTypes";
import { validatePromotionCodeConfig } from "../../../functions/promotionCodePricing.js";
import type { StoreProduct } from "./types";
const empty = (storeId: string): PromotionCodeConfig => ({
  version: 2, discountType: 'percentage', fixedMinor: 570, minimumSubtotalMinor: 0, minimumQuantity: 1, productIds: [], categories: [], requiredDates: [], repeatPerBundle: false, allowAutomaticStacking: false, excludeAddOns: true,
  id: "",
  storeId,
  code: "",
  active: true,
  membersOnly: true,
  percentageBps: 2000,
  capMinor: 10000000,
  dailyLimit: 1,
  totalLimit: null,
  startsAt: new Date().toISOString(),
  endsAt: null,
});
export default function StorePromotionCodesPanel({
  workspaceId,
  canManage, canDelete = false, products = [],
}: {
  workspaceId: string;
  canManage: boolean; canDelete?: boolean; products?: StoreProduct[];
}) {
  const [codes, setCodes] = useState<PromotionCodeConfig[]>([]);
  const [draft, setDraft] = useState<PromotionCodeConfig | null>(null);
  const [history, setHistory] = useState<{
    code: string;
    rows: CodeRedemption[];
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter,setFilter]=useState('All');
  const [datesInput,setDatesInput]=useState('');
  const startDraft=(code?:PromotionCodeConfig)=>{const value=code?{...empty(workspaceId),...code,version:code.version,excludeAddOns:code.version===2?code.excludeAddOns:false}:empty(workspaceId);setDraft(value);setDatesInput(value.requiredDates?.join(', ')||'');setError('');};
  const status=(code:PromotionCodeConfig)=>code.deletedAt?'Deleted':!code.active?'Disabled':Date.parse(code.startsAt)>Date.now()?'Scheduled':code.endsAt&&Date.parse(code.endsAt)<=Date.now()?'Expired':'Active';
  const action=async(code:PromotionCodeConfig,kind:'activate'|'disable'|'delete'|'restore')=>{if(kind==='delete'&&!window.confirm(`Delete ${code.code}? Existing orders and redemption history will be retained.`))return;setBusy(true);setError('');try{await promotionCodeService.action(workspaceId,code.id,kind);await refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};

  const refresh = () =>
    promotionCodeService
      .list(workspaceId)
      .then((result) => setCodes(result.codes));
  useEffect(() => {
    void refresh().catch((error) => setError(error.message));
  }, [workspaceId]);
  const save = async () => {
    if (!draft || busy) return;
    const advanced = draft.discountType==='fixed' || Boolean(draft.minimumSubtotalMinor) || (draft.minimumQuantity || 1)>1 || Boolean(draft.productIds?.length || draft.categories?.length || datesInput.trim()) || draft.repeatPerBundle || draft.allowAutomaticStacking || draft.excludeAddOns;
    const config = { ...draft, ...(advanced?{version:2 as const}:{}), code: draft.code.trim().toUpperCase(), requiredDates: datesInput.split(',').map(d=>d.trim()).filter(Boolean) };
    const message = validatePromotionCodeConfig(config);
    if (message) return setError(message);
    setBusy(true);
    setError("");
    try {
      await promotionCodeService.save(workspaceId, config);
      setDraft(null);
      await refresh();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = "mt-1 block w-full rounded-xl border p-3";
  return (
    <section
      aria-labelledby="promotion-codes-heading"
      className="mb-8 rounded-3xl border bg-white p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="promotion-codes-heading"
            className="text-xl font-bold text-primary"
          >
            Promotion Codes
          </h2>
          <p className="mt-1 text-sm">
            Codes use Malaysia time. Weekly Discounts and manual discounts remain protected; delivery charges are excluded.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              startDraft();
              setError("");
            }}
            className="rounded-full bg-primary px-5 py-3 font-bold text-on-primary"
          >
            Create Promotion Code
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-error">
          {error}
        </p>
      )}
      {draft && (
        <form
          className="mt-5 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <label>
              Code
              <input
                aria-label="Promotion code"
                required
                maxLength={32}
                value={draft.code}
                onChange={(e) =>
                  setDraft({ ...draft, code: e.target.value.toUpperCase() })
                }
                className={field}
              />
            </label>
            <label>Discount type<select aria-label="Code discount type" value={draft.discountType || 'percentage'} onChange={e=>setDraft({...draft,discountType:e.target.value as 'fixed'|'percentage'})} className={field}><option value="percentage">Percentage</option><option value="fixed">Fixed amount (RM)</option></select></label>
            {draft.discountType === 'fixed' ? <label>Fixed discount (RM)<input aria-label="Code fixed amount" type="number" min="0.01" step="0.01" value={(draft.fixedMinor || 0)/100} onChange={e=>setDraft({...draft,fixedMinor:Math.round(Number(e.target.value)*100)})} className={field}/></label> : <label>
              Percentage discount (%)
              <input
                aria-label="Code percentage"
                required
                type="number"
                min="0.01"
                max="100"
                step="0.01"
                value={draft.percentageBps / 100}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    percentageBps: Math.round(Number(e.target.value) * 100),
                  })
                }
                className={field}
              />
            </label>}
            <label>
              Maximum discount cap (RM)
              <input
                aria-label="Maximum discount cap"
                required
                type="number"
                min="0.01"
                max="100000"
                step="0.01"
                value={draft.capMinor / 100}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    capMinor: Math.round(Number(e.target.value) * 100),
                  })
                }
                className={field}
              />
            </label>
            <label>
              Per-member daily usage limit
              <input
                aria-label="Daily member limit"
                required
                type="number"
                min="1"
                max="100"
                step="1"
                value={draft.dailyLimit}
                onChange={(e) =>
                  setDraft({ ...draft, dailyLimit: Number(e.target.value) })
                }
                className={field}
              />
            </label>
            <label>
              Starts at (Malaysia time)
              <input
                aria-label="Code starts at"
                required
                type="datetime-local"
                value={mytInputValue(draft.startsAt)}
                onChange={(e) => {
                  if (e.target.value)
                    setDraft({
                      ...draft,
                      startsAt: mytInputToIso(e.target.value)!,
                    });
                }}
                className={field}
              />
            </label>
            <label>
              Expires at (Malaysia time, optional)
              <input
                aria-label="Code expires at"
                type="datetime-local"
                value={mytInputValue(draft.endsAt)}
                onChange={(e) =>
                  setDraft({ ...draft, endsAt: mytInputToIso(e.target.value) })
                }
                className={field}
              />
            </label>
            <label>
              Total successful redemptions (optional)
              <input
                aria-label="Total redemption limit"
                type="number"
                min="1"
                step="1"
                value={draft.totalLimit ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    totalLimit: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className={field}
              />
            </label>
            <label>Minimum eligible spend (RM)<input aria-label="Code minimum spend" type="number" min="0" step="0.01" value={(draft.minimumSubtotalMinor || 0)/100} onChange={e=>setDraft({...draft,minimumSubtotalMinor:Math.round(Number(e.target.value)*100)})} className={field}/></label>
            <label>Minimum eligible quantity<input aria-label="Code minimum quantity" type="number" min="1" step="1" value={draft.minimumQuantity || 1} onChange={e=>setDraft({...draft,minimumQuantity:Number(e.target.value)})} className={field}/></label>
            <label>Eligible products (none selected = all)<select multiple aria-label="Code eligible products" value={draft.productIds || []} onChange={e=>setDraft({...draft,productIds:Array.from(e.currentTarget.selectedOptions).map((o:HTMLOptionElement)=>o.value)})} className={field}>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Eligible categories (none selected = all)<select multiple aria-label="Code eligible categories" value={draft.categories || []} onChange={e=>setDraft({...draft,categories:Array.from(e.currentTarget.selectedOptions).map((o:HTMLOptionElement)=>o.value)})} className={field}>{['Main','Drinks'].map(c=><option key={c} value={c}>{c}</option>)}</select></label>
            <label className="md:col-span-2">Required fulfilment dates (YYYY-MM-DD, comma separated)<input aria-label="Code required dates" value={datesInput} onChange={e=>setDatesInput(e.target.value)} className={field}/></label>
          </div>
          <label className="flex gap-2"><input type="checkbox" checked={draft.repeatPerBundle || false} onChange={e=>setDraft({...draft,repeatPerBundle:e.target.checked})}/>Repeat discount per complete eligible bundle</label>
          <label className="flex gap-2"><input type="checkbox" checked={draft.excludeAddOns ?? true} onChange={e=>setDraft({...draft,excludeAddOns:e.target.checked})}/>Exclude add-ons from eligible spend and discount</label>
          <label className="flex gap-2"><input type="checkbox" checked={draft.allowAutomaticStacking || false} onChange={e=>setDraft({...draft,allowAutomaticStacking:e.target.checked})}/>Allow stacking with automatic product promotions</label>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={draft.membersOnly}
              onChange={(e) =>
                setDraft({ ...draft, membersOnly: e.target.checked })
              }
            />
            Members Only
          </label>
          <p className="text-sm">
            Daily limits use Firebase member identity and reset at 12:00 AM
            Asia/Kuala_Lumpur. Turning Members Only off allows guests;
            per-member limits then apply to signed-in members, while the total
            limit applies to everyone.
          </p>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={draft.active}
              onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
            />
            Enabled
          </label>
          <p className="text-sm">
            Delivery fees are excluded. Codes require a supported online payment
            method. Unpaid reservations are released only after the gateway
            confirms cancellation or expiry.
          </p>
          <div className="flex gap-3">
            <button
              disabled={busy}
              className="rounded-full bg-primary px-5 py-3 font-bold text-on-primary"
            >
              {busy ? "Saving…" : "Save Code"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraft(null)}
              className="rounded-full border px-5 py-3"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      <button
        type="button"
        onClick={() => void refresh().catch((error) => setError(error.message))}
        className="mt-4 text-sm underline"
      >
        Refresh usage
      </button>
      <label className="ml-4 text-sm">Status <select aria-label="Promotion code status filter" value={filter} onChange={e=>setFilter(e.target.value)}>{['All','Active','Scheduled','Expired','Disabled','Deleted'].map(s=><option key={s}>{s}</option>)}</select></label>
      <div className="mt-5 space-y-3">
        {codes.filter(c=>filter==='All'? !c.deletedAt : status(c)===filter).map((code) => (
          <article
            key={code.id}
            className="rounded-xl bg-surface-container-low p-4"
          >
            <h3 className="font-bold">
              {code.code} · {status(code)}
            </h3>
            <p className="text-sm">
              {code.discountType === 'fixed' ? `RM${((code.fixedMinor || 0)/100).toFixed(2)} / bundle` : `${code.percentageBps / 100}%`} · max RM
              {(code.capMinor / 100).toFixed(2)} ·{" "}
              {code.membersOnly ? "Members only" : "Guests and members"} ·{" "}
              {code.dailyLimit}/member/MYT day
            </p>
            <p className="text-sm">Valid: {new Date(code.startsAt).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'})} – {code.endsAt?new Date(code.endsAt).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'}):'No expiry'} MYT</p>
            {code.version===2 && <p className="text-sm">Minimum RM{((code.minimumSubtotalMinor || 0)/100).toFixed(2)} · {code.minimumQuantity} eligible meals · {code.requiredDates?.join(', ') || 'Any fulfilment date'} · {code.repeatPerBundle?'Repeat per bundle':'Once per order'}</p>}
            <p className="text-sm">
              Successful: {code.redeemedCount || 0}
              {code.totalLimit !== null ? ` / ${code.totalLimit}` : ""} ·
              Reserved: {code.reservedCount || 0}
            </p>
            <div className="mt-3 flex flex-wrap gap-4">
              {canManage && !code.deletedAt && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      startDraft(code);
                      setError("");
                    }}
                  >
                    Edit
                  </button>
                  <button type="button" disabled={busy} onClick={()=>void action(code,code.active?'disable':'activate')}>{code.active?'Deactivate':'Activate'}</button>
                  <button type="button" disabled={busy} onClick={async()=>{const name=window.prompt('New promotion code (duplicate is saved disabled):');if(!name)return;setBusy(true);setError('');try{await promotionCodeService.duplicate(workspaceId,code.id,name);await refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>Duplicate</button>
                  {canDelete && <button type="button" disabled={busy} onClick={()=>void action(code,'delete')}>Delete</button>}
                </>
              )}
              {canDelete && code.deletedAt && <button type="button" disabled={busy} onClick={()=>void action(code,'restore')}>Restore (disabled)</button>}
              <button
                type="button"
                onClick={async () => {
                  try {
                    const result = await promotionCodeService.history(
                      workspaceId,
                      code.id,
                    );
                    setHistory({ code: code.code, rows: result.redemptions });
                  } catch (error) {
                    setError((error as Error).message);
                  }
                }}
              >
                Usage & redemption history
              </button>
            </div>
          </article>
        ))}
      </div>
      {history && (
        <div className="mt-5 overflow-x-auto">
          <div className="flex justify-between">
            <h3 className="font-bold">
              {history.code} · latest 100 redemptions
            </h3>
            <button type="button" onClick={() => setHistory(null)}>
              Close history
            </button>
          </div>
          <table className="mt-3 w-full text-left text-sm">
            <thead>
              <tr>
                <th>Order</th>
                <th>Member UID</th>
                <th>MYT day</th>
                <th>Status</th>
                <th>Discount</th>
              </tr>
            </thead>
            <tbody>
              {history.rows.map((row) => (
                <tr key={row.id}>
                  <td className="py-2">{row.orderId}</td>
                  <td>{row.memberUid || "Guest"}</td>
                  <td>{row.businessDate}</td>
                  <td>
                    {row.state}
                    {row.requiresReview ? " · gateway review pending" : ""}
                  </td>
                  <td>
                    RM{(row.pricingSnapshot.discountMinor / 100).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!history.rows.length && <p>No redemptions yet.</p>}
        </div>
      )}
    </section>
  );
}

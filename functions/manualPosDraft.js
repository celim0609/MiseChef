// Shared draft projection only; saved financial records remain server-authoritative.
export const normalizeManualOrderSource = source => typeof source === 'string'
  ? source.trim().toLowerCase().replace(/[ -]+/g, '_') : '';
export function restoreManualOrderDraft(order) {
  const draft = structuredClone(order.manualOrder?.draft || {});
  return { ...draft, source: normalizeManualOrderSource(draft.source || order.externalOrder?.source),
    customerName: draft.customerName ?? order.customerName ?? '', phone: draft.phone ?? order.phone ?? '',
    notes: draft.notes ?? order.notes ?? '', lines: Array.isArray(draft.lines) ? draft.lines : [] };
}
const ordered = value => Array.isArray(value) ? value.map(ordered)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, ordered(value[key])])) : value;
export const manualOrderPricingKey = draft => JSON.stringify(ordered({ lines: draft.lines,
  promotionCode: draft.promotionCode || null, manualDiscount: draft.manualDiscount ?? null, tripCharges: draft.tripCharges ?? null, deliveryFeeOverride: draft.deliveryFeeOverride ?? null }));
export const savedManualDeliveryFee = order => {
  const snapshot = order.deliveryPricingSnapshot || order.posDeliveryPricing;
  const fee = order.totals?.deliveryFee ?? (snapshot?.version === 2 && Number.isSafeInteger(snapshot.totalMinor) && snapshot.totalMinor >= 0 ? snapshot.totalMinor / 100 : snapshot?.customerDeliveryFee) ?? order.posDeliveryPricing?.customerDeliveryFee;
  return typeof fee === 'number' && Number.isFinite(fee) && fee >= 0 ? fee : undefined;
};

export const manualOrderEditFlags = order => ({ ...(order?.weeklyDayPos ? { weeklyDayPos: true } : {}), ...(order?.manualOrder?.posAddOrder ? { posAddOrder: true } : {}) });

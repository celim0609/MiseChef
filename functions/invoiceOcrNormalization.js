import {consolidateInvoiceWarnings} from './invoiceReviewIssues.js';
// Normalize only explicit AI fields; never infer missing finances from supplier or workspace.
export const invoiceFormatRules = [
  'Recognize Invoice No., Receipt No., Document No., Doc No. and No. Dokumen as invoiceNumber; preserve punctuation.',
  'For Malaysian documents, numeric dates use DD/MM/YYYY (also DD-MM-YYYY); 03/04/2026 means 2026-04-03. Validate calendar dates. Never use upload or due dates.',
  'Rounded Total / Jumlah Dibundarkan is the final payable total after Rounding Adjustment / Pelarasan Pembundaran. Keep subtotal, signed roundingAdjustment and total separate. Do not use tendered amount, change or card authorization number as total.',
  'RM denotes MYR. Do not assume MYR when no currency evidence is visible.',
  'Copy printed line quantities and unit prices directly. Do not divide, rescale or recompute unit prices. Use finite ordinary decimals with at most six decimal places, never scientific notation or repeating decimals.',
  'Extract paymentMethod when printed (for example Credit Card). Do not infer it from rounding.',
  'If final totals conflict or a required field is uncertain, leave a financialWarning; never invent or calculate missing values.'
].join(' ');
const string = v => typeof v === 'string' ? v.trim() : '';
const money = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !/^(?:(?:RM|MYR)\s*)?-?\d+(?:,\d{3})*(?:\.\d{1,2})?$/i.test(v.trim())) return null;
  return Number(v.trim().replace(/^(RM|MYR)\s*/i, '').replaceAll(',', ''));
};
const itemDecimal = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  return typeof value === 'string' && /^-?\d+(?:\.\d{1,6})?$/.test(value.trim()) ? Number(value) : 0;
};
export function normalizeInvoiceDate(value) {
  const text = string(value);
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const local = text.match(/^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/);
  const parts = iso ? iso.slice(1).map(Number) : local ? [+local[4], +local[3], +local[1]] : null;
  if (!parts) return '';
  const [y,m,d] = parts, date = new Date(Date.UTC(y,m-1,d));
  return date.getUTCFullYear()===y && date.getUTCMonth()===m-1 && date.getUTCDate()===d ? `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}` : '';
}
export function normalizeInvoiceOcr(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const warnings = Array.isArray(source.financialWarnings) ? source.financialWarnings.filter(v=>typeof v==='string').slice(0,20) : ['OCR financial reliability was not supplied. Verify against the attachment.'];
  const entries = Object.entries(source).map(([k,v])=>[k.toLowerCase().replace(/[^a-z]/g,''),v]);
  const pick = (name, aliases, convert, fallback) => {
    const values = entries.filter(([k])=>aliases.includes(k)).map(([,v])=>convert(v)).filter(v=>v!==null && v!=='');
    const unique = [...new Set(values)];
    if(unique.length>1) { warnings.push(`Conflicting ${name} fields. Verify against the attachment.`); return fallback; }
    return unique[0] ?? fallback;
  };
  const invoice = {
    supplier: pick('supplier',['supplier'],string,''),
    invoiceNumber: pick('invoice number',['invoicenumber','invoiceno','documentnumber','documentno','docno','receiptnumber','receiptno','nodokumen'],string,''),
    invoiceDate: pick('invoice date',['invoicedate','documentdate','receiptdate','date'],normalizeInvoiceDate,''),
    currency: pick('currency',['currency'],v=>{const s=string(v).toUpperCase();return s==='RM'?'MYR':s;},''),
    subtotal: source.subtotalSource==='missing'?null:pick('subtotal',['subtotal'],money,null),
    gst: pick('tax',['gst'],money,0),
    total: pick('final total',['roundedtotal','jumlahdibundarkan'],money,null),
    roundingAdjustment: pick('rounding adjustment',['roundingadjustment','rounding','pelarasanpembundaran'],money,0),
    paymentMethod: pick('payment method',['paymentmethod','paymenttype'],string,''),
    items: (Array.isArray(source.items)?source.items:[]).map(item=>({name:string(item?.name),quantity:itemDecimal(item?.quantity),unit:string(item?.unit),unitPrice:itemDecimal(item?.unitPrice),total:itemDecimal(item?.total)})).filter(i=>i.name||i.quantity||i.unit||i.unitPrice||i.total)
  };
  const total = pick('total',['total','grandtotal','finaltotal'],money,null);
  if(invoice.total===null) invoice.total=total??0;
  else if(total!==null && total!==invoice.total && Math.abs(total+invoice.roundingAdjustment-invoice.total)>1e-8) warnings.push('Conflicting total and rounded total. Verify against the attachment.');
  for(const key of ['supplier','invoiceDate','currency','total']) if(!invoice[key]) warnings.push(`Missing or invalid ${key}. Verify against the attachment.`);
  return {...invoice,financialWarnings:consolidateInvoiceWarnings(warnings)};
}

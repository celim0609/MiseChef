import {Type} from '@google/genai';
import {invoiceFormatRules} from './invoiceOcrNormalization.js';
// Google routes the retired 2.5 Flash name to this model since 2026-12-01.
// Use the explicit served model and retain both requested/returned names in diagnostics.
export const INVOICE_OCR_MODEL = 'gemini-3.5-flash-lite';
const text = (maxLength=500) => ({type:Type.STRING,maxLength:String(maxLength)});
const amount = {type:Type.NUMBER};
const source = {type:Type.STRING,enum:['printed','calculated','missing']};
const terms = {type:Type.ARRAY,maxItems:'40',items:amount};
const object = properties => ({type:Type.OBJECT,required:Object.keys(properties),properties});
export const invoiceOcrResponseSchema = object({
  supplier:text(240),invoiceNumber:text(240),invoiceDate:text(30),currency:text(8),
  currencyEvidence:object({source:{type:Type.STRING,enum:['printed','inferred','missing']},text:text(160)}),
  subtotal:amount,subtotalSource:source,subtotalEvidence:text(200),subtotalTerms:terms,
  preRoundingTotal:amount,preRoundingSource:source,preRoundingEvidence:text(200),preRoundingTerms:terms,
  gst:amount,roundingAdjustment:amount,roundingPresent:{type:Type.BOOLEAN},roundingEvidence:text(160),
  paymentMethod:text(80),total:amount,finalTotalEvidence:text(200),
  roundingConvention:{type:Type.STRING,enum:['payable-adjustment','payment-balance','unknown']},roundingContextEvidence:text(240),
  financialWarnings:{type:Type.ARRAY,maxItems:'20',items:text(300)}
});
const evidenceSchema = object({currency:text(8),printed:{type:Type.BOOLEAN},evidence:text(160),invoiceDateEvidence:text(160),grossTotalEvidence:text(160),paymentEvidence:text(160),roundingEvidence:text(160),finalTotalEvidence:text(160)});
const decimal = {type:Type.STRING,maxLength:'20',pattern:'^([0-9]+(\\.[0-9]{1,6})?)?$'};
const itemSchema = object({rowNumber:{type:Type.INTEGER},name:text(240),quantity:decimal,unit:text(30),unitPrice:decimal,total:decimal});
const itemPageSchema = object({items:{type:Type.ARRAY,maxItems:'12',items:itemSchema},hasMore:{type:Type.BOOLEAN}});
export function invoiceOcrRequest({fileBuffer,mimeType,stage='financial',startIndex=1,pageSize=12,attempt=1}) {
  let schema, prompt, budget;
  if(stage==='currency') {
    schema=evidenceSchema;budget=1024;
    prompt='Verify literal printed currency and settlement evidence in this image. Read symbols/codes next to prices or totals, such as RM, MYR, USD or S$. Do not infer currency from address, merchant, country, telephone, card brand or common practice. If no explicit code or currency symbol is printed, return {"currency":"","printed":false,"evidence":""}. If a symbol is ambiguous ($ alone), return empty currency and printed false. evidence must be a short verbatim snippet containing the actual visible code/symbol, not an explanation. Copy the actual transaction date verbatim in invoiceDateEvidence, including its printed year; leave it empty when missing. Do not use a card expiry, registration number, current date or upload date. Also copy four separate short verbatim lines when visible: grossTotalEvidence is the standalone TOTAL before the payment section (not Total Sold Items); paymentEvidence is the card/payment line; roundingEvidence is the signed rounding line; finalTotalEvidence is a separately printed final TOTAL such as a card receipt total. Use an empty string for any absent line. Each of these four evidence fields MUST retain the printed label (for example TOTAL, On-line card, Rounding), not only a number or currency symbol. If the label cannot be read, leave that field empty. Preserve each printed amount and sign exactly; never derive an amount from other amounts. Do not extract items or calculate anything.';
  } else if(stage==='items') {
    schema=itemPageSchema;budget=2048;
    prompt=`Extract only optional purchase line items in printed order, counting purchase rows from 1, across all pages. Return rows ${startIndex} through ${startIndex+pageSize-1} only (at most ${pageSize}). Each rowNumber must be consecutive starting at ${startIndex}; repeated products are separate rows. Ignore payments, discounts shown as a separate adjustment, totals, advertisements and footer text. Price-change/PCHG, savings and discount adjustment lines belong to the preceding product; they are not additional purchase rows. Copy printed quantities and prices as short plain decimal strings, never expressions or scientific notation. Do not divide, rescale or recompute unit prices. If unreadable use an empty string; never repeat text. hasMore is true only if additional purchase rows remain. If startIndex is past the end return empty items and false. Do not extract financial header fields or create ingredients.`;
  } else {
    schema=invoiceOcrResponseSchema;budget=4096;
    prompt=invoiceFormatRules+' Do not extract ingredients or line items. Extract only invoice-level financial fields. Currency evidence must quote literal printed currency symbols/codes; do not infer from Malaysian addresses, merchants, telephone, card brand or common practice. When absent or inferred, return currency empty and evidence source missing. Inspect the entire supplied image, including headers and footers. A company registration number, product barcode, card authorization or upload date is never a receipt number or transaction date. Leave these blank if outside the photographed area. For subtotal and the amount immediately before rounding, distinguish printed, calculated and missing. For printed values quote their label and amount in Evidence; for calculated values provide ALL visible component amounts in Terms, with discounts signed negative; do not mix unit prices or quantities into amounts. A calculated subtotal is allowed only if complete visible amounts reconcile; otherwise leave it missing. preRoundingTotal is the complete payable amount BEFORE rounding, including tax/discounts; do not assume a net subtotal equals that amount. For calculated preRoundingTotal supply its complete independent component amounts. NEVER derive the amount before rounding from the final total or rounding adjustment: that is circular evidence. When a calculated subtotal is the complete untaxed payable amount, use its same component amounts for preRoundingTerms. Never enumerate more than 40 component amounts; for longer receipts use printed invoice-level values or leave optional calculated values missing rather than listing all rows. The server verifies arithmetic. A printed TOTAL before the payment section is the preRoundingTotal; a card/payment amount is not the pre-rounding amount. Do not call a generic TOTAL a printed subtotal: without a subtotal label, calculate subtotal from complete item amounts or leave it missing. Quote the independently printed final payable TOTAL in finalTotalEvidence. Distinguish roundingConvention: payable-adjustment means preRoundingTotal plus the signed printed rounding equals final payable total; payment-balance means final payable payment plus the signed printed rounding equals preRoundingTotal. In payment-balance keep the printed sign unchanged in roundingAdjustment and quote both payment and rounding lines verbatim in roundingContextEvidence; the server derives the payable adjustment separately. Use payment-balance only with explicit payment/rounding context and independently visible totals, never just to force arithmetic. Otherwise use unknown and preserve the discrepancy. Set roundingPresent only if a rounding amount is printed and quote the label and signed amount in roundingEvidence. Use 0 when a numeric value is missing, empty strings for missing text. Record provenance for calculated or missing optional subtotal/GST; do not flag their absence alone as uncertainty in required supplier, invoice date, currency or final total. Preserve genuine financialWarnings for contradictions, unreadable required fields or uncertain arithmetic. Actual date is YYYY-MM-DD; never use upload date. Return JSON only.';
  }
  if(attempt>1)prompt+=' Previous response was incomplete or invalid. Return a shorter complete JSON object strictly matching the schema. Never repeat values or commentary.';
  return {model:INVOICE_OCR_MODEL,contents:[{inlineData:{mimeType,data:fileBuffer.toString('base64')}},{text:prompt}],config:{maxOutputTokens:budget,responseMimeType:'application/json',responseSchema:schema,httpOptions:{timeout:20000,retryOptions:{attempts:1}}}};
}
export function parseInvoiceOcrResponse(response) {
  const finishReason=response?.candidates?.[0]?.finishReason;
  if(finishReason!=='STOP')throw new Error(`AI invoice response was incomplete (${finishReason||'unknown finish reason'}).`);
  if(typeof response.text!=='string'||!response.text.trim())throw new Error('AI invoice response was empty.');
  let value;try{value=JSON.parse(response.text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}catch{throw new Error('AI invoice response was invalid JSON.');}
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('AI invoice response must be a JSON object.');
  return value;
}

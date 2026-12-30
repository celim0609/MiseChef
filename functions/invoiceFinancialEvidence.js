import {normalizeInvoiceDate} from './invoiceOcrNormalization.js';
import {consolidateInvoiceWarnings} from './invoiceReviewIssues.js';
const str=v=>typeof v==='string'?v.trim():'';
const minor=v=>typeof v==='number'&&Number.isFinite(v)&&Number.isSafeInteger(Math.round(v*100))&&Math.abs(v-Math.round(v*100)/100)<1e-8?Math.round(v*100):null;

const evidenceMatchesAmount=(text,value)=>{
 const normalized=str(text).replace(/−/g,'-').replace(/-\s+/g,'-').replace(/([+-])\s*(?:RM|MYR)\s*(?=\d)/gi,'$1').replaceAll(',','');
 return (normalized.match(/[+-]?\d+(?:\.\d{1,2})?(?![\d.])/g)||[]).some(v=>minor(Number(v))===minor(value));
};
export function currencyFromEvidence(value) {
 const s=str(value).toUpperCase();
 const codes=[...new Set(s.match(/\b(?:MYR|USD|SGD|EUR|GBP|AUD|CAD|JPY|CNY|THB|IDR|INR|PHP|HKD)\b/g)||[])];
 if(/\bRM(?=\b|[+−-]?\d)/.test(s))codes.push('MYR');
 for(const [symbol,code] of [['US$','USD'],['S$','SGD'],['HK$','HKD'],['A$','AUD'],['C$','CAD'],['€','EUR'],['£','GBP']])if(s.includes(symbol))codes.push(code);
 const unique=[...new Set(codes)];return unique.length===1?unique[0]:'';
}
// Only a standalone monetary TOTAL is a gross-amount anchor; never card,
// tender, registration numbers, item counts, or a value derived from payment.
const printedGrossAmount=text=>{
 const match=str(text).replaceAll(',','').match(/^(?:total|jumlah)\s*:?\s*(?:(?:RM|MYR)\s*)?(\d+\.\d{2})$/i);
 return match?Number(match[1]):null;
};
const printedPaymentAmount=text=>{
 const match=str(text).replaceAll(',','').match(/^(?:on[- ]?line\s+card|card|payment|visa|mastercard|cash)\s*:?\s*(?:(?:RM|MYR)\s*)?(\d+\.\d{2})$/i);
 return match?Number(match[1]):null;
};
const printedRoundingAmount=text=>{
 const match=str(text).replace(/−/g,'-').replace(/\b(?:RM|MYR)\s*/gi,'').match(/^(?:rounding(?: adjustment)?|pelarasan pembundaran)\s*:?\s*([+-]?\s*\d+\.\d{2})$/i);
 return match?Number(match[1].replace(/\s/g,'')):null;
};
function resolveSettlementEvidence(source,verification,notes){
 const gross=printedGrossAmount(verification?.grossTotalEvidence),final=printedGrossAmount(verification?.finalTotalEvidence),payment=printedPaymentAmount(verification?.paymentEvidence),round=printedRoundingAmount(verification?.roundingEvidence);
 if(!source.roundingPresent||[gross,final,payment,round].some(v=>v===null)||minor(final)!==minor(payment)||minor(final)!==minor(source.total)||minor(round)!==minor(source.roundingAdjustment)||!evidenceMatchesAmount(source.roundingEvidence,round))return source;
 const misplaced=source.preRoundingSource==='missing'||source.preRoundingTotal===source.total&&(/\b(?:card|visa|payment|tender)\b/i.test(str(source.preRoundingEvidence))||minor(printedGrossAmount(source.preRoundingEvidence))===minor(gross));
 if(!misplaced&&minor(source.preRoundingTotal)!==minor(gross))return source;
 const convention=minor(gross)+minor(round)===minor(final)?'payable-adjustment':minor(final)+minor(round)===minor(gross)?'payment-balance':null;
 if(!convention)return source;
 notes.push('Rounding convention verified against independently read gross, payment, rounding and final-total lines.');
 return {...source,preRoundingTotal:gross,preRoundingSource:'printed',preRoundingEvidence:str(verification.grossTotalEvidence),preRoundingTerms:[],finalTotalEvidence:str(verification.finalTotalEvidence),roundingContextEvidence:str(verification.paymentEvidence)+'; '+str(verification.roundingEvidence),roundingConvention:convention};
}
export function applyFinancialEvidence(invoice,source,verification) {
 const warnings=[...invoice.financialWarnings],notes=[];
 const originalSource=source;
 source=resolveSettlementEvidence(source,verification,notes);
 const settlementVerified=source!==originalSource;
 const grossAnchor=printedGrossAmount(source.subtotalEvidence)??(settlementVerified?printedGrossAmount(verification?.grossTotalEvidence):null);
 // A complete item sum corroborated by an independent printed TOTAL is safe
 // arithmetic even when the model leaves its calculated numeric field at zero.
 if(source.subtotalSource==='calculated'&&source.subtotal===0&&grossAnchor!==null&&Array.isArray(source.subtotalTerms)&&source.subtotalTerms.length&&source.subtotalTerms.every(v=>minor(v)!==null)&&source.subtotalTerms.reduce((sum,v)=>sum+minor(v),0)===minor(grossAnchor))source={...source,subtotal:grossAnchor};
 if(source.subtotalSource==='printed'&&grossAnchor!==null&&(source.subtotal===0||minor(source.subtotal)===minor(grossAnchor))){
  const amounts=Array.isArray(source.subtotalTerms)?source.subtotalTerms:[];
  const complete=amounts.length&&amounts.every(v=>minor(v)!==null)&&amounts.reduce((sum,v)=>sum+minor(v),0)===minor(grossAnchor);
  source={...source,subtotalSource:complete?'calculated':'missing',subtotal:complete?grossAnchor:0};
 }
 // Repair a label-mapping error only when a separately printed gross TOTAL
 // (not final-minus-rounding arithmetic) corroborates the payment balance.
 if(source.roundingConvention==='payment-balance'&&grossAnchor!==null&&minor(source.roundingAdjustment)!==null&&source.preRoundingTotal===source.total&&/\b(?:card|visa|payment|tender)\b/i.test(str(source.preRoundingEvidence))&&minor(grossAnchor)-minor(source.roundingAdjustment)===minor(source.total)){
  source={...source,preRoundingTotal:grossAnchor,preRoundingSource:'printed',preRoundingEvidence:source.subtotalEvidence,preRoundingTerms:[]};
  notes.push('Amount before rounding mapped from the independently printed TOTAL, not the payment amount.');
 }

 const evidence=source.currencyEvidence&&typeof source.currencyEvidence==='object'?source.currencyEvidence:{};
 const expected=currencyFromEvidence(str(evidence.text)),verified=currencyFromEvidence(str(verification?.evidence));
 const candidate=invoice.currency;
 const verifiedLiteral=verification?.printed===true&&verified&&str(verification.currency).toUpperCase().replace(/^RM$/,'MYR')===verified;
 // A missing first-pass field is not contrary evidence. An explicit independent
 // printed snippet may resolve it; inferred or conflicting first-pass values may not.
 const primaryAgreement=evidence.source==='printed'&&expected&&expected===candidate&&verified===expected;
 const missingPrimary=!candidate&&(!evidence.source||evidence.source==='missing')&&!str(evidence.text);
 const reliable=Boolean(verifiedLiteral&&(primaryAgreement||missingPrimary));
 invoice.suggestedCurrency=candidate;
 invoice.currency=reliable?verified:'';
 invoice.currencyEvidence={source:evidence.source==='printed'?'printed':evidence.source==='inferred'?'inferred':'missing',text:str(evidence.text),verificationText:str(verification?.evidence),status:reliable?'verified':'needs-confirmation',verifiedBy:reliable?(primaryAgreement?'agreement':'independent-printed-evidence'):null};
 if(!reliable)warnings.push('Currency is unresolved: confirm the currency against the receipt before recording.');
 invoice.invoiceDateEvidence=str(verification?.invoiceDateEvidence);
 if(invoice.invoiceDate&&invoice.invoiceDateEvidence){
  const literals=invoice.invoiceDateEvidence.match(/\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2}))(?!\d)/g)||[];
  const dates=[...new Set(literals.map(value=>{const short=value.match(/^(\d{1,2})([/-])(\d{1,2})\2(\d{2})$/);return normalizeInvoiceDate(short?`${short[1]}/${short[3]}/${invoice.invoiceDate.slice(0,2)}${short[4]}`:value);}).filter(Boolean))];
  if(dates.length!==1||dates[0]!==invoice.invoiceDate){invoice.invoiceDate='';warnings.push('Invoice date conflicts with its printed evidence. Verify the transaction date.');}
 }
 invoice.extractionVersion=2;
 for(const key of ['subtotal','preRounding']) {
  const field=key==='subtotal'?'subtotal':'preRoundingTotal',kind=source[`${key}Source`],values=source[`${key}Terms`];
  invoice[`${key}Source`]=['printed','calculated','missing'].includes(kind)?kind:'missing';
  invoice[`${key}Evidence`]=str(source[`${key}Evidence`]);
  invoice[`${key}Terms`]=Array.isArray(values)?values.slice(0,500):[];
  if(kind==='calculated') {
   const amounts=invoice[`${key}Terms`].map(minor);
   if(!amounts.length||amounts.some(v=>v===null)||minor(source[field])===null||amounts.reduce((a,b)=>a+b,0)!==minor(source[field]))warnings.push(`Calculated ${key} does not match its component amounts. Review reconciliation.`);
   else {invoice[field]=amounts.reduce((a,b)=>a+b,0)/100;notes.push(`${key==='subtotal'?'Subtotal':'Amount before rounding'} calculated from visible amounts.`);}
  } else if(kind==='printed') {
   invoice[field]=source[field];
   if(minor(source[field])===null||!invoice[`${key}Evidence`])warnings.push(`Printed ${key} evidence is missing or invalid.`);
  } else {invoice[field]=null;if(key==='subtotal')notes.push('Subtotal not printed or reliably calculable.');}
 }
 invoice.roundingPresent=source.roundingPresent===true;
 invoice.roundingEvidence=str(source.roundingEvidence);
 if(invoice.roundingPresent&&!invoice.roundingEvidence)warnings.push('Rounding adjustment has no printed evidence.');
 if(!invoice.roundingPresent&&minor(invoice.roundingAdjustment)!==0)warnings.push('Rounding adjustment is not supported by printed evidence.');
 invoice.printedRoundingAdjustment=invoice.roundingAdjustment;
 invoice.roundingConvention=source.roundingConvention==='payment-balance'?'payment-balance':source.roundingConvention==='unknown'?'unknown':'payable-adjustment';
 invoice.finalTotalEvidence=str(source.finalTotalEvidence);
 invoice.roundingContextEvidence=str(source.roundingContextEvidence);
 if(invoice.roundingPresent&&invoice.roundingConvention==='unknown'&&minor(invoice.roundingAdjustment)===0&&minor(invoice.preRoundingTotal)===minor(invoice.total)&&evidenceMatchesAmount(invoice.roundingEvidence,0))invoice.roundingConvention='payable-adjustment';
 if(invoice.roundingPresent&&invoice.roundingConvention==='payment-balance'){
  invoice.roundingAdjustment=-invoice.printedRoundingAdjustment;
  notes.push('Printed rounding balances payment against the item total; its sign is reversed for the payable adjustment.');
 }
 invoice.financialNotes=notes;
 invoice.financialWarnings=consolidateInvoiceWarnings([...reconciliationProblems(invoice),...warnings],{resolvedFields:reliable?['currency']:[]});
 return invoice;
}
export function reconciliationProblems(data) {
 if(data.extractionVersion!==2)return [];
 const problems=[],round=minor(data.roundingAdjustment),total=minor(data.total),before=minor(data.preRoundingTotal);
 for(const key of ['subtotal','preRounding']) {
  if(data[`${key}Source`]==='calculated') {
   const field=key==='subtotal'?'subtotal':'preRoundingTotal',values=data[`${key}Terms`];
   if(!Array.isArray(values)||!values.length||values.some(v=>minor(v)===null)||values.reduce((sum,v)=>sum+minor(v),0)!==minor(data[field]))problems.push(`Calculated ${key} does not match its component amounts. Review reconciliation.`);
  }
 }
 const beforeTerms=data.preRoundingTerms?.map(minor);
 if(data.preRoundingSource==='calculated'&&round&&beforeTerms?.length===2&&beforeTerms.includes(total)&&beforeTerms.includes(-round))problems.push('Amount before rounding was derived from the final total; independent reconciliation evidence is required.');

 const printed=data.printedRoundingAdjustment??data.roundingAdjustment;
 if(data.roundingPresent&&data.roundingConvention==='unknown')problems.push('Rounding adjustment convention is unresolved; verify reconciliation.');
 if(data.roundingPresent&&data.roundingConvention==='payment-balance'){
  if(!/\b(?:card|visa|mastercard|payment|tender|cash|bayaran)\b/i.test(str(data.roundingContextEvidence))||!evidenceMatchesAmount(data.roundingContextEvidence,data.total)||!evidenceMatchesAmount(data.roundingContextEvidence,printed)||!/(?:\btotal\b|amount (?:paid|due)|jumlah)/i.test(str(data.finalTotalEvidence))||!evidenceMatchesAmount(data.finalTotalEvidence,data.total))problems.push('Settlement rounding requires printed payment, rounding and final-total evidence.');
  if(minor(printed)===null||round!==-minor(printed))problems.push('Signed rounding adjustment does not match the printed payment-balance convention.');
 }else if(data.printedRoundingAdjustment!==undefined&&minor(printed)!==round)problems.push('Signed rounding adjustment does not match its printed evidence.');
 if(data.roundingPresent&&!evidenceMatchesAmount(data.roundingEvidence,printed))problems.push('Signed rounding adjustment does not match its printed evidence.');
 for(const key of ['subtotal','preRounding'])if(data[`${key}Source`]==='printed'&&!evidenceMatchesAmount(data[`${key}Evidence`],data[key==='subtotal'?'subtotal':'preRoundingTotal']))problems.push(`Printed ${key} amount does not match its evidence.`);
 if(round===null)problems.push('Rounding adjustment must have at most two decimal places.');
 if(data.roundingPresent&&data.preRoundingSource==='missing')problems.push('Amount before rounding is unresolved; verify reconciliation.');
 if(data.preRoundingSource!=='missing'&&(before===null||total===null||round===null||before+round!==total))problems.push('Amount before rounding plus signed rounding adjustment does not equal the final total.');
 if(data.currency==='MYR'&&round!==null&&Math.abs(round)>2)problems.push('MYR rounding adjustment exceeds two sen; review the printed adjustment.');
 if(data.roundingPresent&&data.currency==='MYR'&&total!==null&&total%5!==0)problems.push('MYR rounded total is not a multiple of five sen.');
 return problems;
}

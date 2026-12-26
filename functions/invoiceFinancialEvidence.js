const str=v=>typeof v==='string'?v.trim():'';
const minor=v=>typeof v==='number'&&Number.isFinite(v)&&Number.isSafeInteger(Math.round(v*100))&&Math.abs(v-Math.round(v*100)/100)<1e-8?Math.round(v*100):null;

const evidenceMatchesAmount=(text,value)=>{
 const normalized=str(text).replace(/−/g,'-').replace(/-\s+/g,'-').replaceAll(',','');
 return (normalized.match(/[+-]?\d+(?:\.\d{1,2})?(?![\d.])/g)||[]).some(v=>minor(Number(v))===minor(value));
};
export function currencyFromEvidence(value) {
 const s=str(value).toUpperCase();
 const codes=[...new Set(s.match(/\b(?:MYR|USD|SGD|EUR|GBP|AUD|CAD|JPY|CNY|THB|IDR|INR|PHP|HKD)\b/g)||[])];
 if(/\bRM\b/.test(s))codes.push('MYR');
 for(const [symbol,code] of [['US$','USD'],['S$','SGD'],['HK$','HKD'],['A$','AUD'],['C$','CAD'],['€','EUR'],['£','GBP']])if(s.includes(symbol))codes.push(code);
 const unique=[...new Set(codes)];return unique.length===1?unique[0]:'';
}
export function applyFinancialEvidence(invoice,source,verification) {
 const warnings=[...invoice.financialWarnings],notes=[];
 const evidence=source.currencyEvidence&&typeof source.currencyEvidence==='object'?source.currencyEvidence:{};
 const expected=currencyFromEvidence(str(evidence.text)),verified=currencyFromEvidence(str(verification?.evidence));
 const candidate=invoice.currency;
 const reliable=evidence.source==='printed'&&expected&&expected===candidate&&verification?.printed===true&&verified===expected&&str(verification.currency).toUpperCase().replace(/^RM$/,'MYR')===expected;
 invoice.suggestedCurrency=candidate;
 invoice.currency=reliable?expected:'';
 invoice.currencyEvidence={source:evidence.source==='printed'?'printed':evidence.source==='inferred'?'inferred':'missing',text:str(evidence.text),verificationText:str(verification?.evidence),status:reliable?'verified':'needs-confirmation'};
 if(!reliable)warnings.push('Currency is unresolved: confirm the currency against the receipt before recording.');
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
  } else {invoice[field]=0;if(key==='subtotal')notes.push('Subtotal not printed or reliably calculable.');}
 }
 invoice.roundingPresent=source.roundingPresent===true;
 invoice.roundingEvidence=str(source.roundingEvidence);
 if(invoice.roundingPresent&&!invoice.roundingEvidence)warnings.push('Rounding adjustment has no printed evidence.');
 if(!invoice.roundingPresent&&minor(invoice.roundingAdjustment)!==0)warnings.push('Rounding adjustment is not supported by printed evidence.');
 invoice.financialNotes=notes;
 invoice.financialWarnings=[...new Set([...warnings,...reconciliationProblems(invoice)])];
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

 if(data.roundingPresent&&!evidenceMatchesAmount(data.roundingEvidence,data.roundingAdjustment))problems.push('Signed rounding adjustment does not match its printed evidence.');
 for(const key of ['subtotal','preRounding'])if(data[`${key}Source`]==='printed'&&!evidenceMatchesAmount(data[`${key}Evidence`],data[key==='subtotal'?'subtotal':'preRoundingTotal']))problems.push(`Printed ${key} amount does not match its evidence.`);
 if(round===null)problems.push('Rounding adjustment must have at most two decimal places.');
 if(data.roundingPresent&&data.preRoundingSource==='missing')problems.push('Amount before rounding is unresolved; verify reconciliation.');
 if(data.preRoundingSource!=='missing'&&(before===null||total===null||round===null||before+round!==total))problems.push('Amount before rounding plus signed rounding adjustment does not equal the final total.');
 if(data.currency==='MYR'&&round!==null&&Math.abs(round)>2)problems.push('MYR rounding adjustment exceeds two sen; review the printed adjustment.');
 if(data.roundingPresent&&data.currency==='MYR'&&total!==null&&total%5!==0)problems.push('MYR rounded total is not a multiple of five sen.');
 return problems;
}

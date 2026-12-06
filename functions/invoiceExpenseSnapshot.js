const supportedCurrencies = new Set(Intl.supportedValuesOf('currency'));
const fail=message=>{throw new Error(message);};
export function invoiceExpenseSnapshot(invoice,{requireInvoiceNumber=true}={}){
 const data=invoice.extractedData || {};
 const raw=invoice.total ?? data.total;
 const total=Number(raw), minor=Math.round(total*100);
 if(raw===null || raw==='' || !Number.isSafeInteger(minor)||minor<=0||Math.abs(total-minor/100)>1e-8)fail('Review a positive invoice total with at most two decimals.');
 const supplier=String(invoice.supplier || data.supplier || '').trim();
 const invoiceNumber=String(invoice.invoiceNumber || data.invoiceNumber || '').trim();
 const invoiceDate=String(invoice.invoiceDate || data.invoiceDate || '').trim();
 const currency=String(invoice.currency || data.currency || '').toUpperCase();
 if(!supplier||supplier.length>240)fail('Review the invoice supplier before recording the expense.');
 if((requireInvoiceNumber&&!invoiceNumber)||invoiceNumber.length>240)fail('Review the invoice number before recording the expense.');
 let match=invoiceDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);let parts=match?match.slice(1).map(Number):null;
 if(!parts){match=invoiceDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(match)parts=[Number(match[3]),Number(match[2]),Number(match[1])];}
 if(!parts)fail('Review a valid invoice date before recording the expense.');
 const [y,m,d]=parts,date=new Date(Date.UTC(y,m-1,d));
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)fail('Review a valid invoice date before recording the expense.');
 if(!/^[A-Z]{3}$/.test(currency)||!supportedCurrencies.has(currency))fail('Review the invoice currency before recording the expense.');
 return {version:1,totalMinor:minor,currency,supplier,invoiceNumber,invoiceDate:`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`};
}

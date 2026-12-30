// Shared presentation policy. Validation still runs against current financial values on the server.
export function invoiceWarningField(message) {
 const text=String(message||'');
 if(/duplicate/i.test(text))return 'duplicate';
 if(/historical|recovery|reconcil.*existing accounting|ingredient import/i.test(text))return 'historical';
 if(/currency/i.test(text))return 'currency';
 if(/invoice\s*number|invoiceNumber|receipt\s*(?:number|no\.)|document\s*number/i.test(text))return 'invoiceNumber';
 if(/invoice\s*date|invoiceDate|transaction\s*date/i.test(text))return 'invoiceDate';
 if(/subtotal/i.test(text))return 'subtotal';
 if(/rounding|reconciliation|preRounding/i.test(text))return 'reconciliation';
 if(/supplier/i.test(text))return 'supplier';
 if(/(?:final |invoice |positive |rounded )total/i.test(text))return 'total';
 return null;
}
export function isMissingFieldWarning(message) {
 if(/conflict|ambig|contradict|inconsisten/i.test(String(message)))return false;
 return /no (?:explicit|printed)|missing|invalid|unresolved|before recording|not (?:printed|visible|found|present|provided|readable)|could not (?:read|find|determine)/i.test(String(message));
}
export function isRecomputedReconciliationWarning(message) {
 return /^(?:Calculated (?:subtotal|preRounding)|Printed (?:subtotal|preRounding)|Signed rounding|Rounding adjustment|Amount before rounding|MYR round|Settlement rounding)/.test(String(message));
}
export function consolidateInvoiceWarnings(messages,{resolvedFields=[]}={}) {
 const resolved=new Set(resolvedFields),seen=new Set(),result=[];
 for(const message of messages){if(typeof message!=='string'||!message.trim())continue;const text=message.trim(),field=invoiceWarningField(text);if(field&&resolved.has(field)&&isMissingFieldWarning(text))continue;const key=field||text.toLowerCase().replace(/[.\s]+$/,'');if(seen.has(key))continue;seen.add(key);result.push(text);}
 return result;
}

// Shared recording UX policy. Financial validation and duplicate checks remain server-side.
export function requiresInvoiceVerification(invoice, financial) {
 if (invoice.expenseRecord || invoice.accountingLifecycleVersion !== 4 || invoice.approvedAt) return true;
 if (!invoice.extractedData || invoice.extractedData.financialWarnings?.length || invoice.reviewReasons?.length) return true;
 return ['supplier','invoiceNumber','invoiceDate','currency','total'].some(key => {
  const previous=invoice[key] ?? invoice.extractedData?.[key] ?? '';
  return key==='total' ? Number(previous)!==Number(financial[key]) : String(previous).trim()!==String(financial[key]??'').trim();
 });
}

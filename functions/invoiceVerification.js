// Shared recording UX policy. Financial validation and duplicate checks remain server-side.
export function requiresInvoiceVerification(invoice, financial) {
 if (invoiceCorrectionReasonRequirement(invoice) || invoice.accountingLifecycleVersion !== 4 || invoice.approvedAt) return true;
 if (!invoice.extractedData || invoice.extractedData.financialWarnings?.length || invoice.reviewReasons?.length) return true;
 return ['supplier','invoiceNumber','invoiceDate','currency','total'].some(key => {
  const previous=invoice[key] ?? invoice.extractedData?.[key] ?? '';
  return key==='total' ? Number(previous)!==Number(financial[key]) : String(previous).trim()!==String(financial[key]??'').trim();
 });
}

// Historical age and ordinary extraction/review warnings are not audit exceptions.
// Only persisted accepted financial evidence can require a typed explanation.
export function invoiceCorrectionReasonRequirement(invoice) {
 if (invoice.expenseRecord) return 'accepted-financial-record';
 if (invoice.originalFinancialSnapshot || invoice.accountingState === 'Recorded') return 'accounting-evidence-exception';
 return null;
}

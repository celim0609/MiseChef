import type { CostingInvoice } from '../types';
import { getBusinessDateKey, getInvoiceKpiTotal, isPurchaseKpiEligible, normalizeInvoiceDate } from '../../business/purchaseKpi';

export const invoiceAccounting = (invoice: CostingInvoice) => ({
  recorded: isPurchaseKpiEligible(invoice),
  legacy: !invoice.expenseRecord && isPurchaseKpiEligible(invoice),
  imported: Boolean(invoice.approvedAt) || invoice.processingStatus === 'Imported',
});
export const invoiceFinancials = (invoice: CostingInvoice, timeZone: string) => {
  const snapshot = invoice.expenseRecord;
  const supplier = snapshot?.supplier || invoice.supplier || invoice.extractedData?.supplier || '';
  const number = snapshot?.invoiceNumber || invoice.invoiceNumber || invoice.extractedData?.invoiceNumber || '';
  const date = normalizeInvoiceDate(snapshot?.invoiceDate || invoice.invoiceDate || invoice.extractedData?.invoiceDate, timeZone);
  const currency = (snapshot?.currency || invoice.currency || invoice.extractedData?.currency || '').trim().toUpperCase();
  const raw = snapshot ? snapshot.totalMinor / 100 : invoice.total ?? invoice.extractedData?.total;
  const amount = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
  return { supplier, number, date, currency, amount, incomplete: !supplier || !date || !/^[A-Z]{3}$/.test(currency) || amount === null || amount <= 0 };
};
export const invoiceDashboard = (invoices: CostingInvoice[], today: Date, timeZone: string) => {
  const month = getBusinessDateKey(today, timeZone).slice(0, 7);
  const totals: Record<string, number> = {};
  let recorded = 0, unrecorded = 0, pending = 0, incomplete = 0;
  for (const invoice of invoices) {
    const accounting = invoiceAccounting(invoice), financial = invoiceFinancials(invoice, timeZone);
    if (accounting.recorded) {
      recorded++;
      if (financial.incomplete) incomplete++;
      if (financial.date.startsWith(month) && financial.amount !== null && /^[A-Z]{3}$/.test(financial.currency)) {
        totals[financial.currency] = (totals[financial.currency] || 0) + Math.round(getInvoiceKpiTotal(invoice) * 100);
      }
    } else unrecorded++;
    if (!accounting.recorded && ['Pending', 'Processing', 'Failed'].includes(invoice.processingStatus)) pending++;
  }
  return { month, totals, recorded, unrecorded, pending, incomplete };
};
export interface InvoiceFilters { search: string; supplier: string; from: string; to: string; processing: string; accounting: string; archived: boolean }
export const filterInvoiceHistory = (invoices: CostingInvoice[], filters: InvoiceFilters, timeZone: string) => invoices.filter(invoice => {
  if (!filters.archived && invoice.processingStatus === 'Archived') return false;
  if (filters.processing && unifiedInvoiceStatus(invoice) !== filters.processing) return false;
  const info = invoiceFinancials(invoice, timeZone), accounting = invoiceAccounting(invoice);
  if (filters.accounting && accounting.recorded !== (filters.accounting === 'Recorded')) return false;
  if (filters.supplier && info.supplier !== filters.supplier) return false;
  if (filters.from && (!info.date || info.date < filters.from)) return false;
  if (filters.to && (!info.date || info.date > filters.to)) return false;
  const search = filters.search.trim().toLowerCase();
  return !search || [invoice.fileName, invoice.displayName, info.supplier, info.number].some(value => value?.toLowerCase().includes(search));
});

export type UnifiedInvoiceStatus = 'Pending' | 'Processing' | 'Recorded' | 'Ready to Record' | 'Needs Review' | 'Failed';
export const unifiedInvoiceStatus = (invoice: CostingInvoice): UnifiedInvoiceStatus => {
 if (invoice.expenseRecord || isPurchaseKpiEligible(invoice) && !invoiceFinancials(invoice, 'UTC').incomplete) return 'Recorded';
 if (invoice.processingStatus === 'Processing') return invoice.processingStartedAt && Date.now()-Date.parse(invoice.processingStartedAt)<10*60*1000 ? 'Processing' : 'Needs Review';
 if (invoice.processingStatus === 'Failed') return 'Failed';
 if (invoice.accountingState === 'Needs Review' || invoice.reviewReasons?.length) return 'Needs Review';
 if (invoice.accountingState === 'Ready to Record' && invoice.accountingLifecycleVersion===4 && !invoice.approvedAt && !invoice.originalFinancialSnapshot) return 'Ready to Record';
 if (invoice.processingStatus === 'Pending') return 'Pending';
 return 'Needs Review';
};

export const unifiedInvoiceStatusClass = (invoice: CostingInvoice) => ({
 Pending: 'bg-yellow-100 text-yellow-800', Processing: 'bg-blue-100 text-blue-800',
 Recorded: 'bg-green-100 text-green-800', 'Ready to Record':'bg-green-100 text-green-800', 'Needs Review': 'bg-amber-100 text-amber-900', Failed: 'bg-red-100 text-red-800'
}[unifiedInvoiceStatus(invoice)]);

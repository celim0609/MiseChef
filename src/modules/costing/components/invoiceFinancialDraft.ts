import type { CostingInvoice } from '../types';
import { invoiceExpenseSnapshot } from '../../../../functions/invoiceExpenseSnapshot.js';
export const financialFields = ['supplier', 'invoiceNumber', 'invoiceDate', 'currency', 'total'] as const;
export type FinancialField = typeof financialFields[number];
export type FinancialDraft = Record<FinancialField, string>;
export function initialFinancialDraft(invoice: CostingInvoice): FinancialDraft {
  return Object.fromEntries(financialFields.map(field => [field, String(field === 'total' && invoice.expenseRecord
    ? invoice.expenseRecord.totalMinor / 100
    : invoice.expenseRecord?.[field] ?? invoice[field] ?? invoice.extractedData?.[field] ?? '')])) as FinancialDraft;
}
// Reuse the accounting snapshot validator for field errors; the server remains authoritative.
export function financialDraftErrors(invoice: CostingInvoice, values: FinancialDraft, {receiptNumberAbsent=false}={}): Partial<Record<FinancialField, string>> {
  const errors: Partial<Record<FinancialField, string>> = {};
  const valid = {supplier:'Validation', invoiceNumber:'Validation', invoiceDate:'2026-01-01', currency:'MYR', total:1};
  for (const field of financialFields) {
    try { invoiceExpenseSnapshot({...valid, [field]:values[field].trim()}, {requireInvoiceNumber:!receiptNumberAbsent && !(invoice.expenseRecord?.invoiceNumber === '' && !invoice.receiptNumberStatus)}); }
    catch(error) { errors[field] = error instanceof Error ? error.message : 'Review this field.'; }
  }
  return errors;
}

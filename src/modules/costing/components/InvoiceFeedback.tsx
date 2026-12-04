import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import type { CostingInvoice } from '../types';
import { invoiceFinancials } from '../services/invoicePresentation';

interface Confirmation { title: string; message: string; invoice?: CostingInvoice; confirmLabel?: string; danger?: boolean }
export const InvoiceNotice = ({ message, error = false }: { message: string; error?: boolean }) => message ? <p role={error ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${error ? 'border-error/30 bg-error/10 text-error' : 'border-primary/20 bg-primary/5 text-primary'}`}>{message}</p> : null;

// Matches the MiseChef workspace/expense modal surface and theme tokens; scoped to Invoice workflows.
export function InvoiceConfirmation({ confirmation, busy, onConfirm, onCancel }: { confirmation: Confirmation; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const info = confirmation.invoice ? invoiceFinancials(confirmation.invoice, 'Asia/Kuala_Lumpur') : null;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    root.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => previous?.focus();
  }, []);
  return <div className="fixed inset-0 z-[90] flex items-end justify-center bg-primary/45 p-0 backdrop-blur-sm sm:items-center sm:p-6" onKeyDown={event => {
    if (event.key === 'Escape' && !busy) { event.preventDefault(); onCancel(); }
    if (event.key === 'Tab') {
      const buttons = (root.current ? Array.from(root.current.querySelectorAll('button:not(:disabled)')) : []) as HTMLButtonElement[];
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }}><div ref={root} role="dialog" aria-modal="true" aria-labelledby="invoice-action-title" aria-describedby="invoice-action-impact" aria-busy={busy} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-surface-container-high bg-surface p-5 text-sm text-primary shadow-2xl sm:rounded-2xl">
    <div className="mb-3 flex items-start justify-between gap-3"><h2 id="invoice-action-title" className="text-xl font-bold">{confirmation.title}</h2><button type="button" aria-label="Close confirmation" onClick={onCancel} disabled={busy} className="rounded-full p-1 disabled:opacity-50"><X className="h-5 w-5" /></button></div>
    {info && <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl bg-surface-container-low p-3">{[['Supplier', info.supplier || 'Missing — review invoice'], ['Invoice number', info.number || 'Not available'], ['Invoice date', info.date || 'Missing — review invoice'], ['Amount', info.amount === null || !info.currency ? 'Missing — review invoice' : `${info.currency} ${info.amount.toFixed(2)}`]].map(([label, value]) => <div key={label} className="contents"><dt className="text-on-surface-variant">{label}</dt><dd className="min-w-0 break-words font-semibold">{value}</dd></div>)}</dl>}
    <p id="invoice-action-impact" className="whitespace-pre-line leading-relaxed text-on-surface-variant">{confirmation.message}</p>
    <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={onCancel} disabled={busy} className="rounded-full border border-surface-container-high px-4 py-2 disabled:opacity-50">Cancel</button><button type="button" onClick={onConfirm} disabled={busy} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 font-bold disabled:opacity-50 ${confirmation.danger ? 'bg-error text-white' : 'bg-primary text-on-primary'}`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{busy ? 'Working…' : confirmation.confirmLabel || 'Confirm'}</button></div>
  </div></div>;
}
export function useInvoiceConfirmation() {
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<((value: boolean) => void) | null>(null);
  const active = useRef(false);
  const confirm = useCallback((value: Confirmation) => {
    if (active.current) return Promise.resolve(false);
    active.current = true; setBusy(false); setConfirmation(value);
    return new Promise<boolean>(resolve => { pending.current = resolve; });
  }, []);
  const finish = useCallback(() => { pending.current?.(false); pending.current = null; active.current = false; setBusy(false); setConfirmation(null); }, []);
  useEffect(() => () => { pending.current?.(false); }, []);
  const dialog = confirmation ? createPortal(<InvoiceConfirmation confirmation={confirmation} busy={busy} onConfirm={() => { if (!pending.current) return; const resolve = pending.current; pending.current = null; setBusy(true); resolve(true); }} onCancel={finish} />, document.body) : null;
  return { confirm, finish, dialog };
}

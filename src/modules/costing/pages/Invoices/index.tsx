import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { getInvoiceDisplayName, invoiceLifecycleService, invoiceProcessor, invoiceService } from '../../services';
import { getCustomerFriendlyErrorMessage } from '../../../../utils/customerErrorMessages';
import type { CostingInvoice, CostingInvoiceFileType, CostingInvoiceStatus } from '../../types';
import { useWorkspaceRegion } from '../../../../regions';
import { filterInvoiceHistory, invoiceAccounting, invoiceDashboard, invoiceFinancials } from '../../services/invoicePresentation';
import { InvoiceNotice, useInvoiceConfirmation } from '../../components/InvoiceFeedback';

interface CostingInvoicesPageProps {
  userId?: string;
  workspaceId?: string;
  canManageInvoices?: boolean;
  onOpenInvoice: (invoiceId: string) => void;
  openUploadRequest?: number;
  onQuickAddHandled?: (requestId: number) => void;
}

const INVOICE_FILE_ACCEPT = 'application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
const SUPPORTED_INVOICE_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];
const SUPPORTED_INVOICE_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

const statusClassName: Record<CostingInvoiceStatus, string> = {
  Pending: 'bg-yellow-100 text-yellow-800',
  Processing: 'bg-blue-100 text-blue-800',
  Processed: 'bg-green-100 text-green-800',
  Imported: 'bg-primary/10 text-primary',
  Failed: 'bg-red-100 text-red-800',
  Archived: 'bg-surface-container-high text-on-surface-variant'
};

const formatUploadDate = (value: string) => value ? new Date(value).toLocaleString() : '';

const isSupportedInvoiceFile = (file: File) => {
  const lowerName = file.name.toLowerCase();
  return SUPPORTED_INVOICE_MIME_TYPES.has(file.type.toLowerCase())
    || SUPPORTED_INVOICE_EXTENSIONS.some(extension => lowerName.endsWith(extension));
};

const getFileType = (file: File): CostingInvoiceFileType => (
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'Image'
);

const isDirectDeleteStatus = (status: CostingInvoiceStatus) => ['Pending', 'Processed', 'Failed'].includes(status);
const invoiceStatuses: CostingInvoiceStatus[] = ['Pending', 'Processing', 'Processed', 'Imported', 'Failed', 'Archived'];

const getInitialStatusFilter = (): CostingInvoiceStatus | null => {
  const requestedStatus = new URLSearchParams(window.location.search).get('status');
  return invoiceStatuses.includes(requestedStatus as CostingInvoiceStatus)
    ? requestedStatus as CostingInvoiceStatus
    : null;
};

const notifyInvoiceLifecycleChanged = () => {
  window.dispatchEvent(new CustomEvent('misechef:invoice-lifecycle-changed'));
};

export default function CostingInvoicesPage({ userId, workspaceId, canManageInvoices = false, openUploadRequest, onQuickAddHandled, onOpenInvoice }: CostingInvoicesPageProps) {
  const { region } = useWorkspaceRegion();
  const { confirm, finish, dialog } = useInvoiceConfirmation();
  const [supplierFilter, setSupplierFilter] = useState('');
  const [accountingFilter, setAccountingFilter] = useState('');
  const singleUploadInputRef = useRef<HTMLInputElement | null>(null);
  const multipleUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [invoiceHistory, setInvoiceHistory] = useState<CostingInvoice[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [processingInvoiceId, setProcessingInvoiceId] = useState<string | null>(null);
  const [activeLifecycleInvoiceId, setActiveLifecycleInvoiceId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<CostingInvoiceStatus | null>(getInitialStatusFilter);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!openUploadRequest) return;
    singleUploadInputRef.current?.click();
    onQuickAddHandled?.(openUploadRequest);
  }, [onQuickAddHandled, openUploadRequest]);

  useEffect(() => {
    let isCancelled = false;

    const loadInvoices = async () => {
      setIsLoading(true);
      setErrorMessage('');
      try {
        const invoices = await invoiceService.listInvoices(userId, { includeArchived: true, workspaceId: workspaceId || userId });
        if (!isCancelled) setInvoiceHistory(invoices);
      } catch (err) {
        if (!isCancelled) setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to load invoices.'));
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };

    loadInvoices();
    return () => { isCancelled = true; };
  }, [userId, workspaceId]);

  const handleInvoiceUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) as File[] : [];
    if (files.length === 0) return;

    if (!userId || !canManageInvoices || isUploading) {
      setErrorMessage('Sign in to upload invoices.');
      event.target.value = '';
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setMessage('');
    setErrorMessage('');

    let successCount = 0;
    const failures: string[] = [];

    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        if (!isSupportedInvoiceFile(file)) {
          failures.push(`${file.name}: unsupported file type`);
          setUploadProgress(Math.round(((index + 1) / files.length) * 100));
          continue;
        }

        try {
          const invoice = await invoiceService.uploadInvoice({
            file,
            fileType: getFileType(file),
            userId,
            workspaceId: workspaceId || userId,
            onProgress: progress => {
              const fileOffset = (index / files.length) * 100;
              setUploadProgress(Math.round(fileOffset + (progress / files.length)));
            }
          });
          successCount += 1;
          setInvoiceHistory(current => [invoice, ...current]);
        } catch (err) {
          failures.push(`${file.name}: ${getCustomerFriendlyErrorMessage(err, 'upload failed')}`);
        }
      }

      if (successCount > 0) {
        setMessage(successCount === 1 ? '1 invoice uploaded.' : `${successCount} invoices uploaded.`);
      }
      if (failures.length > 0) {
        const failureSummary = failures.length === 1 ? failures[0] : `${failures.length} files failed to upload.`;
        setErrorMessage(successCount > 0
          ? `${failureSummary} The successful uploads are already in Invoice History.`
          : failureSummary);
      }
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
      event.target.value = '';
    }
  };

  const updateInvoiceInHistory = (invoiceId: string, updates: Partial<CostingInvoice>) => {
    setInvoiceHistory(current => current.map(invoice => (
      invoice.id === invoiceId ? { ...invoice, ...updates } : invoice
    )));
  };

  const removeInvoiceFromHistory = (invoiceId: string) => {
    setInvoiceHistory(current => current.filter(invoice => invoice.id !== invoiceId));
  };

  const handleArchiveInvoice = async (invoice: CostingInvoice) => {
    if (!userId || !canManageInvoices || activeLifecycleInvoiceId || processingInvoiceId) return;
    setActiveLifecycleInvoiceId(invoice.id);
    setErrorMessage('');
    setMessage('');
    try {
      if (!await confirm({ title: 'Archive invoice', invoice, message: 'Hide this invoice from the default history. The purchase expense, attachment and audit history remain unchanged.', confirmLabel: 'Archive' })) return;
      const updates = await invoiceService.archiveInvoice(invoice, userId);
      updateInvoiceInHistory(invoice.id, updates);
      notifyInvoiceLifecycleChanged();
      setMessage('Invoice archived. It is hidden from the default history view.');
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to archive invoice.'));
    } finally {
      finish();
      setActiveLifecycleInvoiceId(null);
    }
  };

  const handleRestoreInvoice = async (invoice: CostingInvoice) => {
    if (!userId || !canManageInvoices || activeLifecycleInvoiceId || processingInvoiceId) return;
    setActiveLifecycleInvoiceId(invoice.id);
    setErrorMessage('');
    setMessage('');
    try {
      if (!await confirm({ title: 'Restore invoice', invoice, message: 'Return this invoice to its previous workflow status. No expense will be created or reversed.', confirmLabel: 'Restore' })) return;
      const updates = await invoiceService.restoreInvoice(invoice, userId);
      updateInvoiceInHistory(invoice.id, updates);
      notifyInvoiceLifecycleChanged();
      setMessage('Invoice restored.');
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to restore invoice.'));
    } finally {
      finish();
      setActiveLifecycleInvoiceId(null);
    }
  };

  const handleDeleteInvoice = async (invoice: CostingInvoice) => {
    if (!userId || !canManageInvoices || activeLifecycleInvoiceId || processingInvoiceId) return;
    if (invoice.expenseRecord) { setErrorMessage('Recorded purchase expenses cannot be deleted. Archive this invoice instead.'); return; }
    const isImported = invoice.processingStatus === 'Imported' || Boolean(invoice.approvedAt);

    setActiveLifecycleInvoiceId(invoice.id);
    setErrorMessage('');
    setMessage('');
    try {
      if (!await confirm({ title: isImported ? 'Rollback and delete invoice' : 'Delete invoice', invoice, danger: true, confirmLabel: 'Delete invoice', message: isImported ? 'Imported ingredient changes will be rolled back and recipes queued for recalculation. The invoice and uploaded attachment will be permanently deleted. This cannot be undone.' : 'Permanently delete this unrecorded invoice and its uploaded attachment. This cannot be undone. No purchase expense is created.' })) return;
      if (isImported) {
        await invoiceLifecycleService.rollbackImport({ invoice, userId, workspaceId: workspaceId || userId });
      } else if (!isDirectDeleteStatus(invoice.processingStatus)) {
        throw new Error('Only Pending, Processed, Failed, or Imported invoices can be deleted.');
      }
      await invoiceService.deleteInvoice(invoice, userId);
      removeInvoiceFromHistory(invoice.id);
      notifyInvoiceLifecycleChanged();
      setMessage(isImported ? 'Imported invoice rolled back and deleted.' : 'Invoice deleted.');
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to delete invoice.'));
    } finally {
      finish();
      setActiveLifecycleInvoiceId(null);
    }
  };

  const handleProcessInvoice = async (invoice: CostingInvoice) => {
    if (!canManageInvoices || processingInvoiceId || activeLifecycleInvoiceId || invoice.expenseRecord || !['Pending', 'Failed'].includes(invoice.processingStatus)) return;
    if (invoice.processingStatus === 'Failed') {
      if (!await confirm({ title: 'Retry invoice extraction', invoice, message: 'Read the original attachment again. This does not record a purchase expense or import ingredients.', confirmLabel: 'Retry OCR' })) return;
    }
    const processingStartedAt = new Date().toISOString();
    setProcessingInvoiceId(invoice.id);
    setMessage('');
    setErrorMessage('');
    updateInvoiceInHistory(invoice.id, { processingStatus: 'Processing', status: 'Processing', processingStartedAt, errorMessage: null });

    try {
      await invoiceService.updateInvoice(invoice.id, { processingStatus: 'Processing', status: 'Processing', processingStartedAt, errorMessage: null });
      const result = await invoiceProcessor.processInvoice({ ...invoice, processingStatus: 'Processing', status: 'Processing', processingStartedAt, errorMessage: null });
      const extractedData = result.extractedData;
      const processingCompletedAt = new Date().toISOString();
      const processedUpdates: Partial<CostingInvoice> = {
        processingStatus: 'Processed', status: 'Processed', processingCompletedAt, extractedData,
        supplier: extractedData?.supplier || invoice.supplier,
        invoiceNumber: extractedData?.invoiceNumber || invoice.invoiceNumber,
        invoiceDate: extractedData?.invoiceDate || invoice.invoiceDate,
        currency: extractedData?.currency || invoice.currency,
        subtotal: extractedData?.subtotal ?? invoice.subtotal,
        gst: extractedData?.gst ?? invoice.gst,
        total: extractedData?.total ?? invoice.total,
        errorMessage: null
      };
      await invoiceService.updateInvoice(invoice.id, processedUpdates);
      updateInvoiceInHistory(invoice.id, processedUpdates);
      setMessage('Invoice OCR completed.');
    } catch (err) {
      const processingCompletedAt = new Date().toISOString();
      const errorText = getCustomerFriendlyErrorMessage(err, 'Unable to process invoice.');
      const failedUpdates: Partial<CostingInvoice> = { processingStatus: 'Failed', status: 'Failed', processingCompletedAt, errorMessage: errorText };
      await invoiceService.updateInvoice(invoice.id, failedUpdates).catch(() => undefined);
      updateInvoiceInHistory(invoice.id, failedUpdates);
      setErrorMessage(errorText);
    } finally {
      finish();
      setProcessingInvoiceId(null);
    }
  };

  const dashboard = invoiceDashboard(invoiceHistory, new Date(), region.timeZone);
  const suppliers = [...new Set(invoiceHistory.map(invoice => invoiceFinancials(invoice, region.timeZone).supplier).filter(Boolean))].sort();
  const visibleInvoices = filterInvoiceHistory(invoiceHistory, { search: searchQuery, supplier: supplierFilter, from: fromDate, to: toDate, processing: statusFilter || '', accounting: accountingFilter, archived: showArchived }, region.timeZone);

  const clearStatusFilter = () => {
    setStatusFilter(null);
    window.history.replaceState(null, '', window.location.pathname);
  };

  return (
    <div className="space-y-4 text-sm">
      {dialog}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-xl font-bold text-primary">Invoices & purchases</h2><p className="mt-1 text-on-surface-variant">Record purchase expenses from supplier invoices. Ingredient importing is optional.</p></div>
        {canManageInvoices && <div className="flex gap-2"><button type="button" onClick={() => singleUploadInputRef.current?.click()} disabled={isUploading} className="rounded-full bg-primary px-4 py-2 font-bold text-on-primary disabled:opacity-50">Upload Invoice</button><button type="button" onClick={() => multipleUploadInputRef.current?.click()} disabled={isUploading} className="rounded-full border border-surface-container-high px-4 py-2 text-primary disabled:opacity-50">Upload Multiple</button></div>}
      </header>
      <section aria-label="Invoice dashboard" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[['Recorded purchases · ' + dashboard.month, Object.entries(dashboard.totals).map(([currency, minor]) => currency + ' ' + (minor / 100).toFixed(2)).join(' · ') || 'No recorded purchases'], ['Recorded invoices', dashboard.recorded], ['Unrecorded invoices', dashboard.unrecorded], ['Pending processing', dashboard.pending]].map(([label, value]) => <div key={label} className="rounded-xl border border-surface-container-high bg-surface p-4"><p className="text-xs text-on-surface-variant">{label}</p><p className="mt-1 break-words text-lg font-bold text-primary">{isLoading ? '…' : value}</p></div>)}
      </section>
      <p className="text-xs text-on-surface-variant">Counts include archived invoices. Pending processing includes failed extractions. Historical approved imports retain their existing accounting treatment; OCR completion alone is not a recorded expense.{dashboard.incomplete > 0 && ` ${dashboard.incomplete} recorded historical invoice(s) have incomplete financial information.`}</p>
      <section aria-label="Invoice upload" className="rounded-xl border border-surface-container-high bg-surface p-4">
        <p className="text-on-surface-variant">Upload PDF, JPG, PNG or WEBP (up to 10 MB). Review extracted invoice details, then choose Record Expense Only. No ingredient fields are required.</p>
        <input aria-label="Upload invoice file" ref={singleUploadInputRef} type="file" accept={INVOICE_FILE_ACCEPT} onChange={handleInvoiceUpload} className="hidden" />
        <input aria-label="Upload multiple invoice files" ref={multipleUploadInputRef} type="file" accept={INVOICE_FILE_ACCEPT} multiple onChange={handleInvoiceUpload} className="hidden" />
        {isUploading && <div role="status" className="mt-3"><p>Uploading… {uploadProgress || 0}%</p><progress aria-label="Invoice upload progress" value={uploadProgress || 0} max={100} className="mt-1 w-full accent-primary" /></div>}
        {processingInvoiceId && <p role="status" className="mt-2 text-primary">Extracting invoice details… Keep this page open. No purchase expense is recorded during OCR.</p>}
      </section>
      <InvoiceNotice message={message} /><InvoiceNotice message={errorMessage} error />
      {errorMessage && <button type="button" onClick={() => { setErrorMessage(''); invoiceService.listInvoices(userId, { includeArchived: true, workspaceId: workspaceId || userId }).then(setInvoiceHistory).catch(error => setErrorMessage(getCustomerFriendlyErrorMessage(error, 'Unable to reload invoices.'))); }} className="rounded-full border border-surface-container-high px-4 py-2 text-primary">Reload invoices</button>}
      <section aria-labelledby="invoice-history-title" className="space-y-3 rounded-xl border border-surface-container-high bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 id="invoice-history-title" className="text-lg font-bold text-primary">Invoice History</h3><label className="flex items-center gap-2 text-on-surface-variant"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} />Include archived</label></div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <label className="text-xs text-on-surface-variant">Search<input aria-label="Search invoices" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} placeholder="Supplier, invoice number or filename" className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary" /></label>
          <label className="text-xs text-on-surface-variant">Supplier<select value={supplierFilter} onChange={event => setSupplierFilter(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary"><option value="">All suppliers</option>{suppliers.map(supplier => <option key={supplier}>{supplier}</option>)}</select></label>
          <label className="text-xs text-on-surface-variant">OCR status<select value={statusFilter || ''} onChange={event => setStatusFilter(event.target.value as CostingInvoiceStatus || null)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary"><option value="">All statuses</option>{invoiceStatuses.map(status => <option key={status}>{status}</option>)}</select></label>
          <label className="text-xs text-on-surface-variant">Accounting status<select value={accountingFilter} onChange={event => setAccountingFilter(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary"><option value="">All accounting statuses</option><option>Recorded</option><option>Not Recorded</option></select></label>
          <label className="text-xs text-on-surface-variant">Invoice date from<input type="date" value={fromDate} max={toDate || undefined} onChange={event => setFromDate(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary" /></label>
          <label className="text-xs text-on-surface-variant">Invoice date to<input type="date" value={toDate} min={fromDate || undefined} onChange={event => setToDate(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary" /></label>
        </div>
        <div className="flex items-center justify-between text-xs text-on-surface-variant"><span>{visibleInvoices.length} invoices · dates use invoice financial information</span><button type="button" onClick={() => { clearStatusFilter(); setSearchQuery(''); setSupplierFilter(''); setAccountingFilter(''); setFromDate(''); setToDate(''); }} className="rounded-full border border-surface-container-high px-3 py-1.5 text-primary">Clear filters</button></div>
        <div className="overflow-x-auto rounded-lg border border-surface-container-high">
          <table className="w-full min-w-[980px] text-left text-[13px] text-primary">
            <thead className="bg-surface-container-low"><tr>{['Supplier / invoice', 'Invoice date', 'Uploaded', 'Total', 'OCR status', 'Accounting', 'Ingredients', 'Actions'].map(label => <th key={label} className="px-3 py-2 font-semibold">{label}</th>)}</tr></thead>
            <tbody>{visibleInvoices.map(invoice => {
              const info = invoiceFinancials(invoice, region.timeZone), accounting = invoiceAccounting(invoice);
              const busy = Boolean(activeLifecycleInvoiceId || processingInvoiceId);
              return <tr key={invoice.id} className="border-t border-surface-container-high align-top hover:bg-surface-container-low/50">
                <td className="max-w-[240px] px-3 py-2"><p className="break-words font-semibold">{info.supplier || 'Supplier not available'}</p><p>{info.number || 'Invoice number missing'}</p><p className="mt-1 truncate text-xs text-on-surface-variant" title={getInvoiceDisplayName(invoice)}>{getInvoiceDisplayName(invoice)}</p>{info.incomplete && <p className="mt-1 text-xs text-error">Incomplete financial information</p>}</td>
                <td className="whitespace-nowrap px-3 py-2">{info.date || 'Not available'}</td><td className="px-3 py-2 text-xs">{formatUploadDate(invoice.uploadDate)}</td>
                <td className="whitespace-nowrap px-3 py-2 font-semibold">{info.amount === null || !info.currency ? 'Not available' : `${info.currency} ${info.amount.toFixed(2)}`}</td>
                <td className="px-3 py-2"><span className={`inline-block rounded-full px-2 py-1 text-xs ${statusClassName[invoice.processingStatus]}`}>{invoice.processingStatus}</span></td>
                <td className="px-3 py-2"><span className={`inline-block rounded-full px-2 py-1 text-xs ${accounting.recorded ? 'bg-primary/10 text-primary' : 'bg-surface-container-high text-on-surface-variant'}`}>{accounting.recorded ? 'Recorded' : 'Not Recorded'}</span>{accounting.legacy && <p className="mt-1 text-xs text-on-surface-variant">Historical approved import</p>}</td>
                <td className="px-3 py-2">{accounting.imported ? 'Imported' : 'Not Imported'}</td>
                <td className="px-3 py-2"><div className="flex flex-wrap gap-2"><button type="button" onClick={() => onOpenInvoice(invoice.id)} className="rounded-full border border-primary/30 px-3 py-1.5 font-semibold">View Invoice</button>
                {canManageInvoices && ['Pending', 'Failed'].includes(invoice.processingStatus) && !invoice.expenseRecord && <button type="button" disabled={busy} onClick={() => void handleProcessInvoice(invoice)} className="rounded-full bg-primary px-3 py-1.5 text-on-primary disabled:opacity-50">{processingInvoiceId === invoice.id ? 'Extracting…' : invoice.processingStatus === 'Failed' ? 'Retry OCR' : 'Extract details'}</button>}
                {canManageInvoices && invoice.processingStatus !== 'Processing' && <><button type="button" disabled={busy} onClick={() => void (invoice.processingStatus === 'Archived' ? handleRestoreInvoice(invoice) : handleArchiveInvoice(invoice))} className="rounded-full border border-surface-container-high px-3 py-1.5 disabled:opacity-50">{invoice.processingStatus === 'Archived' ? 'Restore' : 'Archive'}</button>{!invoice.expenseRecord && <button type="button" disabled={busy} onClick={() => void handleDeleteInvoice(invoice)} className="rounded-full border border-error/30 px-3 py-1.5 text-error disabled:opacity-50">Delete</button>}</>}
                </div></td>
              </tr>;
            })}{!visibleInvoices.length && <tr><td colSpan={8} className="px-3 py-6 text-center text-on-surface-variant">{isLoading ? 'Loading invoices…' : 'No invoices match this view. Clear filters or upload an invoice.'}</td></tr>}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

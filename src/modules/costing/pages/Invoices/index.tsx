import {requiresInvoiceVerification} from '../../../../../functions/invoiceVerification.js';
import {financialDraftErrors,initialFinancialDraft} from '../../components/invoiceFinancialDraft';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { invoiceLifecycleService, invoiceProcessor, invoiceService } from '../../services';
import { getCustomerFriendlyErrorMessage } from '../../../../utils/customerErrorMessages';
import type { CostingInvoice, CostingInvoiceFileType, CostingInvoiceStatus } from '../../types';
import { useWorkspaceRegion } from '../../../../regions';
import { unifiedInvoiceStatusClass, unifiedInvoiceStatus, type UnifiedInvoiceStatus, filterInvoiceHistory, invoiceDashboard, invoiceFinancials } from '../../services/invoicePresentation';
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

const formatUploadDate = (value: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : '';

const isSupportedInvoiceFile = (file: File) => {
  const lowerName = file.name.toLowerCase();
  return SUPPORTED_INVOICE_MIME_TYPES.has(file.type.toLowerCase())
    || SUPPORTED_INVOICE_EXTENSIONS.some(extension => lowerName.endsWith(extension));
};

const getFileType = (file: File): CostingInvoiceFileType => (
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'Image'
);

const isDirectDeleteStatus = (status: CostingInvoiceStatus) => ['Pending', 'Processed', 'Failed'].includes(status);
const invoiceStatuses: UnifiedInvoiceStatus[] = ['Pending', 'Processing', 'Ready to Record', 'Recorded', 'Needs Review', 'Failed'];

const getInitialStatusFilter = (): UnifiedInvoiceStatus | null => {
  const requestedStatus = new URLSearchParams(window.location.search).get('status');
  return invoiceStatuses.includes(requestedStatus as UnifiedInvoiceStatus)
    ? requestedStatus as UnifiedInvoiceStatus
    : null;
};

const notifyInvoiceLifecycleChanged = () => {
  window.dispatchEvent(new CustomEvent('misechef:invoice-lifecycle-changed'));
};

export default function CostingInvoicesPage({ userId, workspaceId, canManageInvoices = false, openUploadRequest, onQuickAddHandled, onOpenInvoice }: CostingInvoicesPageProps) {
  const region = useWorkspaceRegion();
  const { confirm, finish, dialog } = useInvoiceConfirmation();
  const [recoveryPreview, setRecoveryPreview] = useState<Awaited<ReturnType<typeof invoiceService.recoveryPreview>> | null>(null);
  const [isBatchRunning,setIsBatchRunning] = useState(false);
  const [batchResults,setBatchResults] = useState<Record<string,{status:string;reason?:string}> | null>(null);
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
  const [statusFilter, setStatusFilter] = useState<UnifiedInvoiceStatus | null>(getInitialStatusFilter);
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
    window.addEventListener('misechef:invoice-lifecycle-changed',loadInvoices);
    return () => { isCancelled = true;window.removeEventListener('misechef:invoice-lifecycle-changed',loadInvoices); };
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
    if (!canManageInvoices || processingInvoiceId || activeLifecycleInvoiceId || invoice.expenseRecord || !['Pending', 'Failed', 'Processed'].includes(invoice.processingStatus)) return;
    const financial=initialFinancialDraft(invoice);
    if(!Object.keys(financialDraftErrors(invoice,financial)).length){
      if(requiresInvoiceVerification(invoice,financial)){onOpenInvoice(invoice.id);return;}
      setProcessingInvoiceId(invoice.id);setErrorMessage('');
      try{const updated=await invoiceService.saveFinancials(invoice,{...financial,total:Number(financial.total)},'',false);updateInvoiceInHistory(invoice.id,updated);notifyInvoiceLifecycleChanged();setMessage(updated.expenseRecord?'Purchase recorded in Accounting.':'Review required before recording.');}
      catch(error){setErrorMessage(getCustomerFriendlyErrorMessage(error,'Unable to record invoice.'));}
      finally{setProcessingInvoiceId(null);}
      return;
    }
    if(invoice.processingStatus==='Processed'){onOpenInvoice(invoice.id);return;}
    if (invoice.processingStatus === 'Failed') {
      if (!await confirm({ title: 'Retry invoice extraction', invoice, message: 'Read the original attachment again. Review the details, then select Record to Accounting when Ready to Record. Ingredient import is optional.', confirmLabel: 'Retry OCR' })) return;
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
      let processedUpdates: Partial<CostingInvoice> = {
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
      const persisted = await invoiceService.getInvoice(invoice.id);
      if (!persisted) throw new Error('Unable to reload the processed invoice. Retry safely.');
      processedUpdates = persisted;
      updateInvoiceInHistory(invoice.id, processedUpdates);
      notifyInvoiceLifecycleChanged();
      setMessage(persisted.expenseRecord ? 'Invoice OCR completed. This purchase is already Recorded in Accounting.' : 'Invoice OCR completed. Review before selecting Record to Accounting: ' + (persisted.reviewReasons?.join(' ') || 'Open the invoice to review its recording status.'));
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
    <div className="invoice-workspace space-y-4 text-sm">
      <style>{invoiceStyles}</style>
      {dialog}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-xl font-bold text-primary">Invoices & purchases</h2><p className="mt-1 text-on-surface-variant">Record purchase expenses from supplier invoices. Ingredient importing is optional.</p></div>
        {canManageInvoices && <div className="flex gap-2"><button type="button" onClick={() => singleUploadInputRef.current?.click()} disabled={isUploading} className="rounded-full bg-primary px-4 py-2 font-bold text-on-primary disabled:opacity-50">Upload Invoice</button><button type="button" onClick={() => multipleUploadInputRef.current?.click()} disabled={isUploading} className="rounded-full border border-surface-container-high px-4 py-2 text-primary disabled:opacity-50">Upload Multiple</button></div>}
      </header>
      <section title="Summary includes archived invoices" aria-label="Invoice dashboard" className="invoice-counters grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[['Purchases · ' + dashboard.month, Object.entries(dashboard.totals).map(([currency, minor]) => currency + ' ' + (minor / 100).toFixed(2)).join(' · ') || '—'], ['Recorded invoices', dashboard.recorded], ['Unrecorded invoices', dashboard.unrecorded], ['Pending processing', dashboard.pending]].map(([label, value]) => <div key={label} className="rounded-lg border border-surface-container-high bg-surface p-3"><p className="text-xs text-on-surface-variant">{label}</p><p className="mt-1 break-words text-lg font-bold text-primary">{isLoading ? '…' : value}</p></div>)}
      </section>
      <section aria-label="Invoice upload" className="invoice-upload">
        <p className="text-xs text-on-surface-variant">Upload PDF, JPG, PNG or WEBP (up to 10 MB). AI Extraction → Ready to Record → Record to Accounting → Recorded. Ingredient import is optional.</p>
        <input aria-label="Upload invoice file" ref={singleUploadInputRef} type="file" accept={INVOICE_FILE_ACCEPT} onChange={handleInvoiceUpload} className="hidden" />
        <input aria-label="Upload multiple invoice files" ref={multipleUploadInputRef} type="file" accept={INVOICE_FILE_ACCEPT} multiple onChange={handleInvoiceUpload} className="hidden" />
        {isUploading && <div role="status" className="mt-3"><p>Uploading… {uploadProgress || 0}%</p><progress aria-label="Invoice upload progress" value={uploadProgress || 0} max={100} className="mt-1 w-full accent-primary" /></div>}
        {processingInvoiceId && <p role="status" className="mt-2 text-primary">AI extraction in progress… Review the details before selecting Record to Accounting.</p>}
      </section>
      <InvoiceNotice message={message} /><InvoiceNotice message={errorMessage} error />
      {errorMessage && <button type="button" onClick={() => { setErrorMessage(''); invoiceService.listInvoices(userId, { includeArchived: true, workspaceId: workspaceId || userId }).then(setInvoiceHistory).catch(error => setErrorMessage(getCustomerFriendlyErrorMessage(error, 'Unable to reload invoices.'))); }} className="rounded-full border border-surface-container-high px-4 py-2 text-primary">Reload invoices</button>}
      <details className="invoice-tools" hidden={!canManageInvoices}><summary>Recovery tools</summary>
      {canManageInvoices && <button type="button" disabled={!invoiceService.canBatchRecovery||isBatchRunning||!visibleInvoices.length} className="rounded-full bg-primary px-4 py-2 text-sm text-on-primary disabled:opacity-50" onClick={async()=>{
        if(!visibleInvoices.length)return;
        if(!await confirm({title:'Batch Reprocess & Record',invoice:visibleInvoices[0],message:`Reprocess ${visibleInvoices.length} invoices from their original attachments. Reconcile accounting, skip recorded purchases, record verified unrecorded purchases, and flag uncertain or duplicate invoices for review. No ingredients will be extracted or imported. Production execution is disabled.`,confirmLabel:'Confirm Batch'}))return;
        setIsBatchRunning(true);setBatchResults(null);setErrorMessage('');
        try {const result=await invoiceService.reprocessAndRecordBatch(workspaceId||userId||'',visibleInvoices.map(i=>i.id),crypto.randomUUID());setBatchResults(result.results);setInvoiceHistory(await invoiceService.listInvoices(userId,{workspaceId:workspaceId||userId,includeArchived:true}));notifyInvoiceLifecycleChanged();setMessage('Batch completed. Recorded purchases and review results are shown below.');}
        catch(e){setErrorMessage(getCustomerFriendlyErrorMessage(e,'Unable to finish the batch. Recorded purchases remain safe; retries skip existing expenses.'));}
        finally{setIsBatchRunning(false);finish();}
      }}>{isBatchRunning?'Reprocessing original attachments…':'Batch Reprocess & Record'}</button>}
      {batchResults&&<section className="rounded-xl border p-4 text-sm"><h3 className="font-bold">Batch results</h3>{(Object.entries(batchResults) as Array<[string,{status:string;reason?:string}]>).map(([id,result])=><p key={id} className="mt-2 break-words">{invoiceHistory.find(i=>i.id===id)?.supplier || invoiceHistory.find(i=>i.id===id)?.fileName || id}: {result.status}{result.reason?` — ${result.reason}`:''}</p>)}</section>}
      {canManageInvoices && <button type="button" className="rounded-full border px-4 py-2 text-sm" onClick={async()=>{try{setRecoveryPreview(await invoiceService.recoveryPreview(workspaceId||userId||''));}catch(e){setErrorMessage(getCustomerFriendlyErrorMessage(e,'Unable to preview recovery.'));}}}>Preview historical recovery</button>}
      {recoveryPreview&&<section className="space-y-3 rounded-xl border p-4"><h3 className="font-bold">Historical recovery preview</h3><p className="text-sm">This preview is read only. Batch Reprocess & Record verifies original attachments with one confirmation. Production batch execution is disabled.</p>{recoveryPreview.invoices.map(row=><article key={row.invoiceId} className="break-words rounded border p-3 text-sm"><p className="font-semibold">{row.supplier||'Supplier missing'} · {row.invoiceDate||'Invoice date missing'} · {row.currency||'Currency missing'} {row.totalMinor===null?'Amount missing':(row.totalMinor/100).toFixed(2)}</p><p>{row.invoiceId} · {row.classification}</p><p>{row.missingInformation.join(' ')}</p>{row.duplicateRisk.length>0&&<p>Duplicate risk: {row.duplicateRisk.join(', ')}</p>}<p>References: {JSON.stringify(row.existingAccountingReferences)}</p><p>{row.proposedAction}</p></article>)}</section>}
      </details>
      <section aria-labelledby="invoice-history-title" className="space-y-3 rounded-lg border border-surface-container-high bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 id="invoice-history-title" className="text-lg font-bold text-primary">Invoice History</h3><label className="flex items-center gap-2 text-on-surface-variant"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} />Include archived</label></div>
        <div className="invoice-filters grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <label className="text-xs text-on-surface-variant">Search<input aria-label="Search invoices" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} placeholder="Search invoices…" className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary" /></label>
          <label className="text-xs text-on-surface-variant">Supplier<select value={supplierFilter} onChange={event => setSupplierFilter(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary"><option value="">All suppliers</option>{suppliers.map(supplier => <option key={supplier}>{supplier}</option>)}</select></label>
          <label className="text-xs text-on-surface-variant">Status<select value={statusFilter || ''} onChange={event => setStatusFilter(event.target.value as UnifiedInvoiceStatus || null)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary"><option value="">All statuses</option>{invoiceStatuses.map(status => <option key={status}>{status}</option>)}</select></label>
          <details className="invoice-date-filters"><summary>More filters</summary><div className="grid gap-2 sm:grid-cols-2"><label className="text-xs text-on-surface-variant">Accounting<select value={accountingFilter} onChange={event => setAccountingFilter(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary"><option value="">All accounting</option><option>Recorded</option><option>Unrecorded</option></select></label>
          <label className="text-xs text-on-surface-variant">Invoice date from<input type="date" value={fromDate} max={toDate || undefined} onChange={event => setFromDate(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary" /></label>
          <label className="text-xs text-on-surface-variant">Invoice date to<input type="date" value={toDate} min={fromDate || undefined} onChange={event => setToDate(event.target.value)} className="mt-1 w-full rounded-lg border border-surface-container-high bg-surface px-3 py-2 text-sm text-primary" /></label>
          </div></details>
        </div>
        <div className="invoice-result-bar flex items-center justify-between text-xs text-on-surface-variant"><span>{visibleInvoices.length} {visibleInvoices.length === 1 ? 'invoice' : 'invoices'}</span><button type="button" onClick={() => { clearStatusFilter(); setSearchQuery(''); setSupplierFilter(''); setAccountingFilter(''); setFromDate(''); setToDate(''); }} className="rounded-full border border-surface-container-high px-3 py-1.5 text-primary">Clear filters</button></div>
        <div className="invoice-v4-history rounded-lg border border-surface-container-high">
          <table aria-label="Supplier invoices" className="w-full text-left text-[13px] text-primary">
            <thead className="bg-surface-container-low"><tr>{['Supplier', 'Invoice date', 'Amount', 'Status', 'Actions'].map(label => <th key={label} className="px-3 py-2 font-semibold" scope="col">{label}</th>)}</tr></thead>
            <tbody>{visibleInvoices.map(invoice => {
              const info = invoiceFinancials(invoice, region.timeZone);
              const busy = Boolean(activeLifecycleInvoiceId || processingInvoiceId);
              return <tr key={invoice.id} onClick={() => onOpenInvoice(invoice.id)} className="invoice-row border-t border-surface-container-high hover:bg-surface-container-low/50">
                <td className="invoice-supplier px-3 py-2"><button type="button" onClick={event => { event.stopPropagation(); onOpenInvoice(invoice.id); }} className="font-semibold text-left" aria-label={`Open invoice from ${info.supplier || 'unknown supplier'}`}>{info.supplier || '—'}</button></td>
                <td className="invoice-date whitespace-nowrap px-3 py-2" title={`Invoice date: ${info.date || '—'} · Uploaded: ${formatUploadDate(invoice.uploadDate) || '—'}`}>{info.date || '—'}</td>
                <td className="invoice-amount whitespace-nowrap px-3 py-2 font-semibold">{info.amount === null || !info.currency ? '—' : `${info.currency} ${info.amount.toFixed(2)}`}</td>
                <td className="invoice-status px-3 py-2"><span className={`inline-block rounded-full px-2 py-1 text-xs ${invoice.processingStatus === 'Archived' ? statusClassName.Archived : unifiedInvoiceStatusClass(invoice)}`}>{invoice.processingStatus === 'Archived' ? 'Archived' : unifiedInvoiceStatus(invoice)}</span></td>
                <td className="px-3 py-2" onClick={event => event.stopPropagation()}><div className="invoice-actions flex gap-2">{canManageInvoices && ['Pending', 'Failed', 'Processed'].includes(invoice.processingStatus) && !invoice.expenseRecord && !invoice.approvedAt && <button type="button" disabled={busy} onClick={() => void handleProcessInvoice(invoice)} className="invoice-process-primary rounded-full bg-primary px-3 py-1.5 text-on-primary disabled:opacity-50">{processingInvoiceId === invoice.id ? 'Working…' : 'Process'}</button>}

                {canManageInvoices && invoice.processingStatus !== 'Processing' && <details className="invoice-row-menu" name="invoice-actions" onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}><summary aria-label={`More actions for ${info.supplier || 'invoice'}`}>•••</summary><div role="group" aria-label="Invoice actions">{canManageInvoices && ['Pending', 'Failed', 'Processed'].includes(invoice.processingStatus) && !invoice.expenseRecord && !invoice.approvedAt && <button type="button" disabled={busy} onClick={() => void handleProcessInvoice(invoice)} className="invoice-process-mobile rounded-full bg-primary px-3 py-1.5 text-on-primary disabled:opacity-50">{processingInvoiceId === invoice.id ? 'Working…' : 'Process'}</button>}<button type="button" disabled={busy} onClick={() => void (invoice.processingStatus === 'Archived' ? handleRestoreInvoice(invoice) : handleArchiveInvoice(invoice))} className="rounded-full border border-surface-container-high px-3 py-1.5 disabled:opacity-50">{invoice.processingStatus === 'Archived' ? 'Restore' : 'Archive'}</button>{!invoice.expenseRecord && !invoice.approvedAt && <button type="button" disabled={busy} onClick={() => void handleDeleteInvoice(invoice)} className="rounded-full border border-error/30 px-3 py-1.5 text-error disabled:opacity-50">Delete</button>}</div></details>}
                </div></td>
              </tr>;
            })}{!visibleInvoices.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-on-surface-variant">{isLoading ? 'Loading invoices…' : 'No invoices match this view. Clear filters or upload an invoice.'}</td></tr>}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const invoiceStyles = `
.invoice-workspace{max-width:1440px;margin:auto;font-size:13px;line-height:1.45}
.invoice-workspace :is(button,input,select,summary){font-size:13px;border-radius:6px}
.invoice-workspace h2{font-size:20px}.invoice-workspace h3{font-size:16px}
.invoice-counters{gap:0;border:1px solid var(--color-surface-container-high,#dce3ec);border-radius:8px;overflow:hidden}
.invoice-counters>div{border:0;border-radius:0;padding:10px 14px}.invoice-counters>div+div{border-left:1px solid var(--color-surface-container-high,#dce3ec)}
.invoice-counters p+ p{font-size:17px}.invoice-upload{padding:0 2px}.invoice-tools{font-size:12px}.invoice-tools>summary{cursor:pointer;color:var(--color-on-surface-variant,#526176)}.invoice-tools[open]>button{margin:8px 8px 8px 0}
.invoice-date-filters{grid-column:1/-1}.invoice-date-filters summary{cursor:pointer;padding:4px 0}.invoice-date-filters[open]>div{padding-top:8px}.invoice-v4-history{overflow:visible}.invoice-v4-history table{table-layout:fixed}.invoice-v4-history th:first-child{width:30%}.invoice-v4-history th:last-child{width:160px}
.invoice-v4-history th:nth-child(3),.invoice-amount{text-align:right}.invoice-row{cursor:pointer}.invoice-row td{height:52px;vertical-align:middle}.invoice-supplier button{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.invoice-supplier button:hover{text-decoration:underline}.invoice-actions{justify-content:flex-end;align-items:center}.invoice-row-menu{position:relative}.invoice-row-menu summary{list-style:none;cursor:pointer;padding:6px 10px;letter-spacing:1px}.invoice-row-menu summary::-webkit-details-marker{display:none}.invoice-row-menu[open]{z-index:10}.invoice-row-menu>div{position:absolute;right:0;top:100%;min-width:150px;padding:4px;background:var(--color-surface,#fff);border:1px solid var(--color-surface-container-high,#dce3ec);box-shadow:0 5px 18px #18243618;border-radius:6px}.invoice-row-menu button{display:block;width:100%;text-align:left;border:0;padding:9px 12px}.invoice-row-menu button:hover{background:var(--color-surface-container-low,#f8fafc)}
@media(max-width:700px){.invoice-workspace{padding:0}.invoice-v4-history table{font-size:12px}.invoice-v4-history th,.invoice-row td{padding:8px 4px}.invoice-v4-history th:first-child{width:25%}.invoice-v4-history th:last-child{width:40px}.invoice-date{font-size:11px;white-space:normal}.invoice-status span{padding:3px 5px;font-size:10px}.invoice-filters{grid-template-columns:1fr 1fr}.invoice-filters>label:first-child{grid-column:1/-1}.invoice-result-bar{gap:8px}.invoice-result-bar>button{white-space:nowrap}.invoice-v4-history th{font-size:10px}.invoice-v4-history th:first-child{width:25%}.invoice-v4-history th:nth-child(2){width:20%}.invoice-v4-history th:nth-child(3){width:25%}.invoice-v4-history th:nth-child(4){width:20%}.invoice-v4-history th:last-child{width:10%;font-size:0}.invoice-amount{font-size:10px;letter-spacing:-.2px}.invoice-date{font-size:10px}.invoice-status span{font-size:9px;padding:3px}.invoice-row-menu summary{padding:8px 3px;letter-spacing:0}.invoice-counters>div:nth-child(3){border-left:0}.invoice-counters>div{padding:8px}.invoice-counters p+p{font-size:15px}}

:is(.invoice-workspace,.invoice-detail-workspace) :is(button,summary,select,input){color:#213428;border-color:#adb8ae}
:is(.invoice-workspace,.invoice-detail-workspace) :is(select,input){background:#fff}
:is(.invoice-workspace,.invoice-detail-workspace) select option{color:#213428;background:#fff}
:is(.invoice-workspace,.invoice-detail-workspace) button.bg-primary{background:#273f2b;color:#fff}
:is(.invoice-workspace,.invoice-detail-workspace) button:not(:disabled):hover{background:#e1e9e2;color:#1b3020}
:is(.invoice-workspace,.invoice-detail-workspace) button.bg-primary:not(:disabled):hover{background:#18321e;color:#fff}
:is(.invoice-workspace,.invoice-detail-workspace) button:disabled{opacity:1;background:#e2e7e3;color:#48564c;border-color:#9eaaa1;cursor:not-allowed}
:is(.invoice-workspace,.invoice-detail-workspace) :is(select,input):disabled{opacity:1;background:#e2e7e3;color:#48564c}
:is(.invoice-workspace,.invoice-detail-workspace) summary:hover{background:#e1e9e2;color:#1b3020}
.invoice-workspace .invoice-row-menu button{color:#213428;background:#fff}
.invoice-workspace .invoice-row-menu button:not(:disabled):hover{color:#162c1c;background:#e1e9e2}
.invoice-workspace .invoice-row-menu button:disabled{background:#e2e7e3;color:#48564c}
.invoice-detail-workspace .invoice-more-content>button:disabled{opacity:1;background:#e2e7e3;color:#48564c}

@media(min-width:701px){.invoice-process-mobile{display:none!important}}
@media(max-width:700px){.invoice-process-primary{display:none!important}}
`;

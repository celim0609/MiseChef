import InvoiceAuditHistory from '../../components/InvoiceAuditHistory';
import InvoiceFinancialEditor from '../../components/InvoiceFinancialEditor';
import { useEffect, useState, type CSSProperties, type ChangeEvent } from 'react';
import { Archive, ArrowLeft, CheckCircle2, Download, FileJson, FileSpreadsheet, Loader2, RotateCcw, RotateCw, Sparkles, Trash2, XCircle, ZoomIn, ZoomOut } from 'lucide-react';
import { createInvoiceReviewItems, getInvoiceDisplayName, getInvoiceSecondaryLabel, getInvoiceSupplierName, ingredientService, invoiceImportService, invoiceLifecycleService, invoiceOcrService, invoiceProcessor, invoiceService, matchInvoiceItemsToIngredients, validateInvoiceImportMatches } from '../../services';
import { getCustomerFriendlyErrorMessage } from '../../../../utils/customerErrorMessages';
import type { InvoiceImportMatch } from '../../services';
import type { CostingIngredient, CostingInvoice, CostingInvoiceReviewedItem, CostingInvoiceStatus } from '../../types';
import { useWorkspaceRegion } from '../../../../regions';
import IngredientNutritionSetup from '../../../nutrition/components/IngredientNutritionSetup';
import { InvoiceNotice, useInvoiceConfirmation } from '../../components/InvoiceFeedback';
import { unifiedInvoiceStatusClass, unifiedInvoiceStatus, invoiceAccounting, invoiceFinancials } from '../../services/invoicePresentation';
import type { IngredientNutritionSelection } from '../../../nutrition/services/ingredientNutritionProfileService';

interface InvoiceDetailPageProps {
  invoiceId?: string | null;
  userId?: string;
  workspaceId?: string;
  canManageInvoices?: boolean;
  onBack: () => void;
}

const statusClassName: Record<CostingInvoiceStatus, string> = {
  Pending: 'bg-yellow-100 text-yellow-800',
  Processing: 'bg-blue-100 text-blue-800',
  Processed: 'bg-green-100 text-green-800',
  Imported: 'bg-primary/10 text-primary',
  Failed: 'bg-red-100 text-red-800',
  Archived: 'bg-surface-container-high text-on-surface-variant'
};

const formatDate = (value?: string) => value ? new Date(value).toLocaleString() : 'Not set';
const formatMoney = (value?: number, currency?: string) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  return `${currency ? `${currency} ` : ''}${value.toFixed(2)}`;
};
const formatProcessingTime = (startedAt?: string, completedAt?: string) => {
  if (!startedAt || !completedAt) return 'Not available';

  const durationMs = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(durationMs) || durationMs < 0) return 'Not available';
  if (durationMs < 1000) return `${durationMs} ms`;
  return `${(durationMs / 1000).toFixed(1)} sec`;
};

const isImageInvoice = (invoice: CostingInvoice) => invoice.fileType === 'Image' || /\.(jpg|jpeg|png|webp)$/i.test(invoice.fileName);
const isPdfInvoice = (invoice: CostingInvoice) => invoice.fileType === 'PDF' || /\.pdf$/i.test(invoice.fileName);

type OcrConfidence = 'High' | 'Medium' | 'Low';

const confidenceClassName: Record<OcrConfidence, string> = {
  High: 'bg-green-100 text-green-800 border-green-200',
  Medium: 'bg-yellow-100 text-yellow-800 border-yellow-200',
  Low: 'bg-red-100 text-red-800 border-red-200'
};

const getOcrConfidence = (invoice: CostingInvoice, itemCount: number): OcrConfidence => {
  if (invoice.processingStatus === 'Failed' || invoice.errorMessage) return 'Low';
  if (invoice.processingStatus === 'Processing') return 'Medium';

  const hasCoreFields = Boolean(invoice.supplier || invoice.extractedData?.supplier)
    && Boolean(invoice.invoiceNumber || invoice.extractedData?.invoiceNumber)
    && Boolean(invoice.invoiceDate || invoice.extractedData?.invoiceDate)
    && typeof (invoice.total ?? invoice.extractedData?.total) === 'number';

  if (hasCoreFields && itemCount >= 3) return 'High';
  if (itemCount > 0 || hasCoreFields) return 'Medium';
  return 'Low';
};

const notifyInvoiceLifecycleChanged = () => {
  window.dispatchEvent(new CustomEvent('misechef:invoice-lifecycle-changed'));
};

export default function InvoiceDetailPage({ invoiceId, userId, workspaceId, canManageInvoices = false, onBack }: InvoiceDetailPageProps) {
  const region = useWorkspaceRegion();
  const [invoice, setInvoice] = useState<CostingInvoice | null>(null);
  const [ingredients, setIngredients] = useState<CostingIngredient[]>([]);
  const { confirm, finish, dialog } = useInvoiceConfirmation();
  const [auditOpen,setAuditOpen]=useState(false);
  const [panelWidth,setPanelWidth]=useState(()=>{try{const value=Number(localStorage.getItem('misechef:invoice-detail:panel-width'));return value>=35&&value<=70?value:56;}catch{return 56;}});
  const rememberWidth=(value:number)=>{const width=Math.max(35,Math.min(70,value));setPanelWidth(width);try{localStorage.setItem('misechef:invoice-detail:panel-width',String(width));}catch{}};
  const [ingredientReviewOpen, setIngredientReviewOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isExtractingItems, setIsExtractingItems] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [zoom, setZoom] = useState(1);
  const [processingAction, setProcessingAction] = useState<'process' | 'reprocess' | null>(null);
  const [reviewItems, setReviewItems] = useState<CostingInvoiceReviewedItem[]>([]);
  const [ingredientMatches, setIngredientMatches] = useState<InvoiceImportMatch[]>([]);
  const [reviewMessage, setReviewMessage] = useState('');
  const [isFinancialBusy, setIsFinancialBusy] = useState(false);
  const [lifecycleAction, setLifecycleAction] = useState<'archive' | 'restore' | 'delete' | 'rollback' | null>(null);
  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [isEditingDisplayName, setIsEditingDisplayName] = useState(false);
  const [isSavingDisplayName, setIsSavingDisplayName] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    const loadInvoice = async () => {
      setIsLoading(true);
      setErrorMessage('');
      try {
        const [loadedInvoice, loadedIngredients] = await Promise.all([
          invoiceService.getInvoice(invoiceId || undefined),
          ingredientService.listIngredients(workspaceId || userId)
        ]);
        if (!isCancelled) {
          setInvoice(loadedInvoice);
          setDisplayNameDraft(loadedInvoice ? getInvoiceDisplayName(loadedInvoice) : '');
          const items = loadedInvoice?.importReview?.items || createInvoiceReviewItems(loadedInvoice?.extractedData?.items || []);
          setIngredients(loadedIngredients);
          setReviewItems(items);
          setIngredientMatches(loadedInvoice?.importReview
            ? items.map(item => ({
              item,
              matchedIngredientId: item.decision === 'Use Existing' ? item.ingredientId : undefined,
              decision: item.decision,
              status: item.decision || 'Create New'
            }))
            : matchInvoiceItemsToIngredients(items, loadedIngredients, workspaceId || userId || ''));
        }
      } catch (err) {
        if (!isCancelled) setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to load invoice.'));
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };

    loadInvoice();

    return () => {
      isCancelled = true;
    };
  }, [invoiceId, userId, workspaceId]);

  const processInvoice = async (action: 'process' | 'reprocess') => {
    if (!invoice || !canManageInvoices || processingAction || isFinancialBusy) return;
    if (invoice.approvedAt && !invoice.expenseRecord) {setReviewMessage('Historical approved invoice: reconcile its existing accounting treatment before reprocessing. Recovery preview is read only.');return invoice;}

    if (action === 'reprocess' && !await confirm({ title: 'Reprocess invoice', invoice, message: 'Extract the invoice details again from the original attachment. Existing ingredient review choices are preserved. Verified financial information and recorded expenses are preserved.', confirmLabel: 'Reprocess' })) return;
    const processingStartedAt = new Date().toISOString();
    setProcessingAction(action);
    setErrorMessage('');
    setReviewMessage('');
    setInvoice(current => current ? {
      ...current,
      processingStatus: 'Processing',
      status: 'Processing',
      processingStartedAt,
      errorMessage: null
    } : current);

    try {
      if (!invoice.expenseRecord && !invoice.approvedAt) await invoiceService.updateInvoice(invoice.id, {
        processingStatus: 'Processing',
        status: 'Processing',
        processingStartedAt,
        errorMessage: null
      });

      const result = await invoiceProcessor.processInvoice({
        ...invoice,
        processingStatus: 'Processing',
        status: 'Processing',
        processingStartedAt,
        errorMessage: null
      });
      const extractedData = result.extractedData;
      const processingCompletedAt = new Date().toISOString();
      let processedUpdates: Partial<CostingInvoice> = {
        processingStatus: 'Processed',
        status: 'Processed',
        processingCompletedAt,
        extractedData,
        supplier: extractedData?.supplier || invoice.supplier,
        invoiceNumber: extractedData?.invoiceNumber || invoice.invoiceNumber,
        invoiceDate: extractedData?.invoiceDate || invoice.invoiceDate,
        currency: extractedData?.currency || invoice.currency,
        subtotal: extractedData?.subtotal ?? invoice.subtotal,
        gst: extractedData?.gst ?? invoice.gst,
        total: extractedData?.total ?? invoice.total,
        importReview: null,
        errorMessage: null
      };

      const persisted = await invoiceService.getInvoice(invoice.id);
      if (!persisted) throw new Error('Unable to reload the processed invoice. Retry safely.');
      processedUpdates = persisted;
      const processedInvoice = { ...invoice, ...processedUpdates };
      setInvoice(current => current ? { ...current, ...processedUpdates } : current);
      if (!invoice.displayName) setDisplayNameDraft(getInvoiceDisplayName(processedInvoice));
      const reviewDrafts = persisted.importReview?.items || createInvoiceReviewItems(persisted.extractedData?.items || []);
      setReviewItems(reviewDrafts);
      setIngredientMatches(matchInvoiceItemsToIngredients(reviewDrafts, ingredients, workspaceId || userId || ''));
      setReviewMessage(persisted.expenseRecord ? 'Purchase recorded in Accounting. Ingredient import remains optional.' : 'Needs Review: ' + (persisted.reviewReasons?.join(' ') || 'Review financial information.'));
      return processedInvoice;
    } catch (err) {
      const processingCompletedAt = new Date().toISOString();
      const errorText = getCustomerFriendlyErrorMessage(err, 'Unable to process invoice.');
      const failedUpdates: Partial<CostingInvoice> = {
        processingStatus: 'Failed',
        status: 'Failed',
        processingCompletedAt,
        errorMessage: errorText
      };

      if (!invoice.expenseRecord && !invoice.approvedAt) await invoiceService.updateInvoice(invoice.id, failedUpdates).catch(() => undefined);
      setInvoice(current => current ? { ...current, ...failedUpdates } : current);
      setErrorMessage(errorText);
    } finally {
      finish();
      setProcessingAction(null);
    }
  };

  const extractOptionalItems = async () => {
    if (!invoice || !canManageInvoices || isExtractingItems || invoice.approvedAt || invoice.importReview) return;
    setIsExtractingItems(true);
    setErrorMessage('');
    try {
      await invoiceOcrService.extractInvoice(invoice, 'items');
      const saved = await invoiceService.getInvoice(invoice.id);
      if (!saved) throw new Error('Unable to reload invoice.');
      setInvoice(saved);
      const drafts = createInvoiceReviewItems(saved.extractedData?.items || []);
      setReviewItems(drafts);
      setIngredientMatches(matchInvoiceItemsToIngredients(drafts, ingredients, workspaceId || userId || ''));
      setReviewMessage(saved.extractedData?.itemExtraction?.status === 'complete'
        ? 'Ingredient items are ready for review. Importing them is optional.'
        : 'Some ingredient items could not be read. Review the available rows or enter them manually. Financial details are preserved.');
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to extract optional items. Financial details are preserved.'));
    } finally { setIsExtractingItems(false); }
  };

  const handleReviewItemChange = (
    index: number,
    field: 'ingredientName' | 'quantity' | 'unit' | 'unitPrice' | 'total',
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const value = event.target.value;
    setReviewItems(current => current.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      const updatedItem = {
        ...item,
        [field]: field === 'ingredientName' || field === 'unit' ? value : Number(value)
      };
      if (field === 'ingredientName') {
        const refreshedMatch = matchInvoiceItemsToIngredients([updatedItem], ingredients, workspaceId || userId || '')[0];
        setIngredientMatches(matches => matches.map((match, matchIndex) => matchIndex === index ? refreshedMatch : match));
      }
      return updatedItem;
    }));
  };

  const handleSaveDisplayName = async () => {
    if (!invoice || !canManageInvoices || isSavingDisplayName) return;
    const displayName = displayNameDraft.trim();
    if (!displayName) {
      setErrorMessage('Invoice display name is required.');
      return;
    }
    if (displayName.length > 120) {
      setErrorMessage('Invoice display name must be 120 characters or fewer.');
      return;
    }

    setIsSavingDisplayName(true);
    setErrorMessage('');
    try {
      await invoiceService.updateInvoice(invoice.id, { displayName });
      setInvoice(current => current ? { ...current, displayName } : current);
      setIsEditingDisplayName(false);
      setReviewMessage('Invoice display name updated.');
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to update the invoice display name.'));
    } finally {
      setIsSavingDisplayName(false);
    }
  };

  const handleUseExisting = (index: number, ingredientId: string) => {
    setIngredientMatches(current => current.map((match, matchIndex) => {
      if (matchIndex !== index) return match;
      return {
        ...match,
        matchedIngredientId: ingredientId,
        decision: 'Use Existing',
        status: 'Use Existing',
        nutritionSelection: undefined
      };
    }));
  };

  const handleCreateNew = (index: number) => {
    setIngredientMatches(current => current.map((match, matchIndex) => matchIndex === index ? {
      ...match,
      matchedIngredientId: undefined,
      decision: 'Create New',
      status: 'Create New'
    } : match));
  };

  const handleNutritionSelection = (index: number, nutritionSelection: IngredientNutritionSelection) => {
    setIngredientMatches(current => current.map((match, matchIndex) => matchIndex === index ? {
      ...match,
      nutritionSelection
    } : match));
  };

  const handleRemoveItem = (index: number) => {
    setIngredientMatches(current => current.map((match, matchIndex) => matchIndex === index ? {
      ...match,
      matchedIngredientId: undefined,
      decision: 'Remove',
      status: 'Remove'
    } : match));
  };

  const handleApproveImport = async () => {
    if (!invoice || !userId || isImporting) return;

    setIsImporting(true);
    setErrorMessage('');
    setReviewMessage('');

    try {
      const matches = ingredientMatches.map((match, index) => ({
        ...match,
        item: reviewItems[index] || match.item
      }));
      const validationError = validateInvoiceImportMatches(matches);
      if (validationError) throw new Error(validationError);
      if (!await confirm({ title: 'Import Ingredients', invoice, message: 'Apply only the selected ingredient imports and price changes. Recipes may be recalculated. This does not create a second purchase expense; any recorded financial snapshot stays unchanged.', confirmLabel: 'Import Ingredients' })) return;
      const result = await invoiceImportService.approveImport({
        invoice,
        matches,
        ingredients,
        userId,
        workspaceId: workspaceId || userId,
        defaultCurrency: currency
      });
      const loadedIngredients = await ingredientService.listIngredients(workspaceId || userId);
      setIngredients(loadedIngredients);
      setInvoice(current => current ? { ...current, ...result.invoiceUpdates } : current);
      notifyInvoiceLifecycleChanged();
      const importMessage = result.packPricesPreserved > 0
          ? `Import approved. ${result.priceUpdatesApplied} ingredient price${result.priceUpdatesApplied === 1 ? '' : 's'} updated; ${result.packPricesPreserved} pack-priced ingredient${result.packPricesPreserved === 1 ? '' : 's'} preserved for manual pack-price confirmation.`
          : 'Import approved. Ingredients and price history were updated.';
      setReviewMessage(result.nutritionFailures.length
        ? `${importMessage} Nutrition was not configured for ${result.nutritionFailures.join(', ')}; open the Ingredient later to retry.`
        : importMessage);
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to approve import.'));
    } finally {
      finish();
      setIsImporting(false);
    }
  };

  const handleRollbackImport = async () => {
    if (!invoice || !userId || !canManageInvoices || lifecycleAction) return;

    setLifecycleAction('rollback');
    setErrorMessage('');
    setReviewMessage('');

    try {
      const impact = await invoiceLifecycleService.getImportImpact(invoice.id, workspaceId || userId);
      const confirmed = await confirm({ title: 'Rollback ingredient import', invoice, confirmLabel: 'Rollback Ingredients', message: [
        'Rollback this imported invoice?',
        '',
        `Affected price history records: ${impact.historyCount}`,
        `Ingredient prices to restore: ${impact.updatedIngredientCount}`,
        `New ingredients eligible for deletion: ${impact.newIngredientCount}`,
        '',
        invoice.expenseRecord ? 'This rolls back ingredients only. The recorded expense and financial snapshot remain unchanged.' : 'Affected recipes will be queued for recalculation and dashboard totals will refresh.'
      ].join('\n') });
      if (!confirmed) return;

      const result = await invoiceLifecycleService.rollbackImport({ invoice, userId, workspaceId: workspaceId || userId });
      const loadedIngredients = await ingredientService.listIngredients(workspaceId || userId);
      setIngredients(loadedIngredients);
      setInvoice(current => current ? { ...current, ...result.invoiceUpdates } : current);
      notifyInvoiceLifecycleChanged();
      setReviewMessage(`Import rolled back. ${result.restoredIngredients} ingredients restored, ${result.deletedIngredients} new ingredients deleted.`);
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to roll back invoice import.'));
    } finally {
      finish();
      setLifecycleAction(null);
    }
  };

  const handleArchiveInvoice = async () => {
    if (!invoice || !userId || !canManageInvoices || lifecycleAction) return;

    setLifecycleAction('archive');
    setErrorMessage('');
    setReviewMessage('');

    try {
      if (!await confirm({ title: 'Archive invoice', invoice, confirmLabel: 'Archive', message: 'Hide this invoice from the default history. Its recorded purchase expense, attachment and audit history remain unchanged.' })) return;
      const updates = await invoiceService.archiveInvoice(invoice, userId);
      setInvoice(current => current ? { ...current, ...updates } : current);
      notifyInvoiceLifecycleChanged();
      setReviewMessage('Invoice archived. It is hidden from the default invoice history.');
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to archive invoice.'));
    } finally {
      finish();
      setLifecycleAction(null);
    }
  };

  const handleRestoreInvoice = async () => {
    if (!invoice || !userId || !canManageInvoices || lifecycleAction) return;

    setLifecycleAction('restore');
    setErrorMessage('');
    setReviewMessage('');

    try {
      if (!await confirm({ title: 'Restore invoice', invoice, confirmLabel: 'Restore', message: 'Restore the previous workflow status. This does not create or reverse a purchase expense.' })) return;
      const updates = await invoiceService.restoreInvoice(invoice, userId);
      setInvoice(current => current ? { ...current, ...updates } : current);
      notifyInvoiceLifecycleChanged();
      setReviewMessage('Invoice restored.');
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to restore invoice.'));
    } finally {
      finish();
      setLifecycleAction(null);
    }
  };

  const handleDeleteInvoice = async () => {
    if (!invoice || !userId || !canManageInvoices || lifecycleAction) return;

    if (invoice.expenseRecord) { setErrorMessage('Recorded purchase expenses cannot be deleted. Archive this invoice instead.'); return; }
    const isImportedInvoice = invoice.processingStatus === 'Imported' || Boolean(invoice.approvedAt);
    setLifecycleAction('delete');
    setErrorMessage('');
    setReviewMessage('');

    try {
      let confirmed = false;
      if (isImportedInvoice) {
        const impact = await invoiceLifecycleService.getImportImpact(invoice.id, workspaceId || userId);
        confirmed = await confirm({ title: 'Rollback and delete invoice', invoice, danger: true, confirmLabel: 'Rollback & Delete', message: [
          'This invoice has already updated ingredients and price history.',
          '',
          'Deleting it will rollback all imported changes.',
          '',
          `Affected price history records: ${impact.historyCount}`,
          `Ingredient prices to restore: ${impact.updatedIngredientCount}`,
          `New ingredients eligible for deletion: ${impact.newIngredientCount}`,
          '',
          'Choose OK for Rollback & Delete, or Cancel.'
        ].join('\n') });
      } else {
        confirmed = await confirm({ title: 'Delete invoice', invoice, danger: true, confirmLabel: 'Delete invoice', message: 'Permanently remove this unrecorded invoice, uploaded attachment and extracted details. This cannot be undone. No purchase expense is created.' });
      }

      if (!confirmed) return;

      if (isImportedInvoice) {
        await invoiceLifecycleService.rollbackImport({ invoice, userId, workspaceId: workspaceId || userId });
      }
      await invoiceService.deleteInvoice(invoice, userId);
      notifyInvoiceLifecycleChanged();
      onBack();
    } catch (err) {
      setErrorMessage(getCustomerFriendlyErrorMessage(err, 'Unable to delete invoice.'));
    } finally {
      finish();
      setLifecycleAction(null);
    }
  };

  if (isLoading) {
    return <p className="font-sans text-sm font-bold text-on-surface-variant">Loading invoice...</p>;
  }

  if (!invoice) {
    return (
      <section className="rounded-2xl border border-surface-container-high bg-surface-container-low p-6 sm:p-8 shadow-sm">
        <p className="font-sans text-sm font-bold text-error">{errorMessage || 'Invoice not found.'}</p>
        <button type="button" onClick={onBack} className="mt-5 rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary">Back</button>
      </section>
    );
  }

  const extractedItems = reviewItems;
  const isProcessing = isExtractingItems || processingAction !== null || unifiedInvoiceStatus(invoice) === 'Processing';
  const currency = region.currency;
  const invoiceCurrency = invoice.expenseRecord?.currency || invoice.currency || invoice.extractedData?.currency;
  const subtotal = invoice.subtotal ?? invoice.extractedData?.subtotal;
  const gst = invoice.gst ?? invoice.extractedData?.gst;
  const totalAmount = invoice.total ?? invoice.extractedData?.total;
  const confidence = getOcrConfidence(invoice, extractedItems.length);
  const hasOcrData = Boolean(invoice.extractedData);
  const rawOcrJson = invoice.extractedData ? JSON.stringify(invoice.extractedData, null, 2) : '';
  const isImported = invoice.processingStatus === 'Imported' || Boolean(invoice.approvedAt);
  const isArchived = invoice.processingStatus === 'Archived';
  const isLifecycleBusy = lifecycleAction !== null || isFinancialBusy;
  const invoiceDisplayName = getInvoiceDisplayName(invoice);
  const invoiceSecondaryLabel = getInvoiceSecondaryLabel(invoice);
  const ocrSupplierName = getInvoiceSupplierName(invoice);
  const importValidationError = validateInvoiceImportMatches(ingredientMatches.map((match, index) => ({
    ...match,
    item: reviewItems[index] || match.item
  })));

  return (
    <div className="invoice-detail-workspace space-y-4 text-sm">
      <style>{invoiceDetailStyles}</style>
      {dialog}
      <InvoiceNotice message={errorMessage || invoice.errorMessage || ''} error />
      <InvoiceNotice message={reviewMessage} />
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-full border border-surface-container-high px-5 py-3 font-sans text-xs font-extrabold text-primary">
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <details className="invoice-more" onKeyDown={event=>{if(event.key==='Escape'){event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}}><summary aria-label="More invoice options">More ⋯</summary><div className="invoice-more-content">
        <button type="button" disabled={!canManageInvoices||isProcessing||isFinancialBusy||isImporting||isArchived||isLifecycleBusy} onClick={()=>void processInvoice(hasOcrData?'reprocess':'process')}>{isProcessing?'Extracting…':hasOcrData?'Re-extract':'Extract from original'}</button>
        <button type="button" disabled={isProcessing||isImporting||isArchived||isFinancialBusy} onClick={event=>{setIngredientReviewOpen(value=>!value);event.currentTarget.closest('details')?.removeAttribute('open');}}>Ingredient Import · optional</button>
        <button type="button" onClick={event=>{setAuditOpen(value=>!value);event.currentTarget.closest('details')?.removeAttribute('open');}}>Audit History</button>
<details><summary>Invoice name</summary>            <div className="min-w-0 flex-1">

              {isEditingDisplayName ? (
                <div className="mt-2 space-y-2">
                  <input
                    value={displayNameDraft}
                    onChange={event => setDisplayNameDraft(event.target.value)}
                    maxLength={120}
                    aria-label="Invoice display name"
                    className="w-full max-w-xl rounded-xl border border-surface-container-high bg-surface px-3 py-2 font-display text-xl font-bold text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={handleSaveDisplayName} disabled={isSavingDisplayName} className="rounded-full bg-primary px-4 py-2 font-sans text-xs font-extrabold text-on-primary disabled:opacity-50">
                      {isSavingDisplayName ? 'Saving...' : 'Save Name'}
                    </button>
                    {ocrSupplierName && <button type="button" onClick={() => setDisplayNameDraft(ocrSupplierName)} className="rounded-full border border-surface-container-high px-4 py-2 font-sans text-xs font-extrabold text-primary">Use OCR Supplier</button>}
                    <button type="button" onClick={() => { setDisplayNameDraft(invoiceDisplayName); setIsEditingDisplayName(false); }} className="rounded-full border border-surface-container-high px-4 py-2 font-sans text-xs font-extrabold text-primary">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-bold text-primary tracking-tight">{invoiceDisplayName}</h2>
                  {canManageInvoices && ocrSupplierName && (
                    <button type="button" onClick={() => { setDisplayNameDraft(invoiceDisplayName); setIsEditingDisplayName(true); }} className="rounded-full border border-surface-container-high px-3 py-1.5 font-sans text-[10px] font-extrabold text-primary">Edit Name</button>
                  )}
                </div>
              )}


            </div>
</details>
        <details><summary>Processing details</summary><dl className="space-y-2 p-2 text-xs"><dt>Uploaded</dt><dd>{formatDate(invoice.uploadDate)}</dd><dt>Processed</dt><dd>{formatDate(invoice.processingCompletedAt)}</dd><dt>Processing time</dt><dd>{formatProcessingTime(invoice.processingStartedAt,invoice.processingCompletedAt)}</dd><dt>OCR confidence</dt><dd>{confidence}</dd><dt>Extracted subtotal / GST</dt><dd>{formatMoney(subtotal,invoiceCurrency)} / {formatMoney(gst,invoiceCurrency)}</dd><dt>Original filename</dt><dd>{invoice.fileName}</dd></dl></details>
      {canManageInvoices && (
        <details className="invoice-detail-tools rounded-lg border border-surface-container-high bg-surface p-3"><summary className="cursor-pointer text-xs">Archive, restore & delete</summary>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.18em] text-secondary">Lifecycle Management</p>
              <p className="mt-1 font-sans text-xs font-bold text-on-surface-variant">Owner/Manager actions for archive, restore, rollback, and delete.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isImported && !isArchived && (
                <button type="button" onClick={handleRollbackImport} disabled={isProcessing || isLifecycleBusy} className="inline-flex items-center gap-2 rounded-full border border-secondary/30 bg-secondary/5 px-4 py-2.5 font-sans text-xs font-extrabold text-secondary disabled:opacity-50">
                  <RotateCcw className="h-4 w-4" />
                  {lifecycleAction === 'rollback' ? 'Rolling Back...' : 'Rollback Import'}
                </button>
              )}
              {!isArchived ? (
                <button type="button" onClick={handleArchiveInvoice} disabled={isProcessing || isLifecycleBusy} className="inline-flex items-center gap-2 rounded-full border border-surface-container-high px-4 py-2.5 font-sans text-xs font-extrabold text-primary disabled:opacity-50">
                  <Archive className="h-4 w-4" />
                  {lifecycleAction === 'archive' ? 'Archiving...' : 'Archive'}
                </button>
              ) : (
                <button type="button" onClick={handleRestoreInvoice} disabled={isLifecycleBusy} className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-4 py-2.5 font-sans text-xs font-extrabold text-primary disabled:opacity-50">
                  <RotateCcw className="h-4 w-4" />
                  {lifecycleAction === 'restore' ? 'Restoring...' : 'Restore'}
                </button>
              )}
              <button type="button" onClick={handleDeleteInvoice} disabled={isProcessing || isLifecycleBusy || Boolean(invoice.expenseRecord)} className="inline-flex items-center gap-2 rounded-full border border-error/30 bg-error/5 px-4 py-2.5 font-sans text-xs font-extrabold text-error disabled:opacity-50">
                <Trash2 className="h-4 w-4" />
                {lifecycleAction === 'delete' ? 'Deleting...' : 'Delete Invoice'}
              </button>
            </div>
          </div>
        </details>
      )}
        </div></details>
      </div>
      <div className="invoice-detail-columns" style={{'--invoice-left':`${panelWidth}%`} as CSSProperties}>
        <section className="rounded-2xl border border-surface-container-high bg-surface-container-low p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-on-surface-variant">Original invoice</span>
            <div className="flex gap-2">
              <button type="button" aria-label="Zoom out invoice" onClick={() => setZoom(current => Math.max(0.75, current - 0.1))} className="rounded-full border border-surface-container-high p-2 text-primary"><ZoomOut className="h-4 w-4" /></button>
              <button type="button" aria-label="Zoom in invoice" onClick={() => setZoom(current => Math.min(1.5, current + 0.1))} className="rounded-full border border-surface-container-high p-2 text-primary"><ZoomIn className="h-4 w-4" /></button>
              <a aria-label="Download original invoice" href={invoice.fileUrl} download={invoice.fileName} className="rounded-full border border-surface-container-high p-2 text-primary"><Download className="h-4 w-4" /></a>
            </div>
          </div>

          <div style={{overflowX:zoom>1?'auto':'visible'}} className="invoice-original relative overflow-visible rounded-lg border border-surface-container-high bg-surface p-4">
            {isProcessing && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl bg-surface/90 text-center backdrop-blur-sm">
                <Loader2 className="h-10 w-10 animate-spin text-primary" />
                <div>
                  <p className="font-display text-xl font-bold text-primary">AI is reading this invoice</p>
                  <p className="mt-1 font-sans text-sm font-bold text-on-surface-variant">{isExtractingItems ? 'Extracting optional ingredient items.' : 'Extracting supplier and financial totals.'}</p>
                </div>
              </div>
            )}
            <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }} className="transition-transform">
              {isImageInvoice(invoice) ? (
                <img src={invoice.fileUrl} alt={invoice.fileName} className="max-w-full rounded-xl object-contain" />
              ) : isPdfInvoice(invoice) ? (
                <iframe title={invoice.fileName} src={invoice.fileUrl} className="h-[380px] w-full rounded-xl border border-surface-container-high" />
              ) : (
                <div className="flex h-[380px] flex-col items-center justify-center gap-3 rounded-xl bg-surface-container-low text-center">
                  <FileSpreadsheet className="h-10 w-10 text-outline" />
                  <p className="font-sans text-sm font-bold text-on-surface-variant">Preview is not available for spreadsheet invoices yet.</p>
                  <a href={invoice.fileUrl} className="rounded-full bg-primary px-5 py-3 font-sans text-xs font-extrabold text-on-primary" target="_blank" rel="noreferrer">Download File</a>
                </div>
              )}
            </div>
          </div>
        </section>

        <div role="separator" aria-label="Resize invoice panels" aria-orientation="vertical" aria-valuemin={35} aria-valuemax={70} aria-valuenow={Math.round(panelWidth)} tabIndex={0} className="invoice-divider" onKeyDown={event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();rememberWidth(event.key==='Home'?35:event.key==='End'?70:panelWidth+(event.key==='ArrowLeft'?-2:2));}}} onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>{if(!event.currentTarget.hasPointerCapture(event.pointerId))return;const rect=event.currentTarget.parentElement!.getBoundingClientRect();rememberWidth((event.clientX-rect.left)/rect.width*100);}} onPointerUp={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}} />
        <aside className="rounded-2xl border border-surface-container-high bg-surface p-4 shadow-sm space-y-4">
          <InvoiceFinancialEditor key={`${invoice.id}:${invoice.financialRevision || 0}`} invoice={invoice} disabled={!canManageInvoices || isProcessing || isImporting || isArchived || lifecycleAction !== null} disabledReason={!canManageInvoices ? 'Your workspace role cannot record or correct invoices.' : isArchived ? 'Restore this invoice before recording or correcting financial details.' : isProcessing ? 'Wait for invoice extraction to finish.' : 'Wait for the current invoice action to finish.'} onBusyChange={setIsFinancialBusy} onSaved={updated=>{setInvoice(updated);notifyInvoiceLifecycleChanged();setReviewMessage(updated.expenseRecord?'Recorded to Accounting.':updated.verificationMethod==='manual'&&updated.accountingLifecycleVersion!==4?'Historical verification saved. Reconciliation and approved recovery are still required.':'Purchase not recorded. Review the financial issues below.');}} />
          {invoice.extractedData?.financialNotes?.map(note=><p key={note} className="text-xs text-on-surface-variant">{note}</p>)}
          {invoice.extractedData?.currencyEvidence?.status==='needs-confirmation'&&<p role="status" className="text-sm text-error">Currency needs confirmation. Review the financial details against the receipt.</p>}
          {invoice.extractedData&&(!(invoice.extractedData.items?.length)||(invoice.extractedData.itemExtraction?.status==='partial'&&invoice.extractedData.itemExtraction.nextRow))&&!invoice.approvedAt&&!invoice.importReview&&<button type="button" onClick={extractOptionalItems} disabled={!canManageInvoices||isProcessing||isImporting||isArchived} className="rounded-full border px-4 py-2 text-sm disabled:opacity-50">{isExtractingItems?'Extracting items…':invoice.extractedData.items?.length?'Continue item extraction (optional)':'Extract ingredient items (optional)'}</button>}
          {invoice.extractedData?.itemExtraction?.status==='partial'&&<p role="status" className="text-xs">Some ingredient items need manual review. Financial details are preserved.</p>}

        </aside>
      </div>

      {auditOpen&&<InvoiceAuditHistory invoice={invoice} onClose={()=>setAuditOpen(false)} />}
      <details hidden={!ingredientReviewOpen} open={ingredientReviewOpen} onToggle={event => setIngredientReviewOpen(event.currentTarget.open)} className="rounded-xl border border-surface-container-high bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-lg font-bold text-primary">Ingredient review · optional</summary>
        <div className="space-y-4 p-3">
      <section className="rounded-2xl border border-surface-container-high bg-surface p-4 shadow-sm space-y-5">
        <div>
          <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Ingredient Matching</p>
          <h3 className="font-display text-xl font-bold text-primary tracking-tight mt-1">Ingredient Review</h3>
          <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Optional: review and import ingredients separately. Recording to Accounting does not require an ingredient import. Removing ingredients does not change the full invoice amount.</p>
        </div>
        <button type="button" onClick={handleApproveImport} disabled={!canManageInvoices || isProcessing || isFinancialBusy || isImporting || isImported || isArchived || extractedItems.length === 0 || Boolean(importValidationError)} className="rounded-full border border-primary px-4 py-2 font-bold text-primary disabled:opacity-50">{isImporting ? 'Working…' : isImported ? 'Ingredients Imported' : 'Approve Ingredient Import'}</button>
        {!isImported && importValidationError && <p className="text-xs text-on-surface-variant">Ingredient import: {importValidationError} Expense recording does not require these fields.</p>}
        <button type="button" disabled={!canManageInvoices || isImported || isImporting || isProcessing || isArchived || ingredientMatches.every(match => match.decision === 'Remove')} onClick={async () => { setIsImporting(true); try { if (await confirm({ title: 'Remove All Ingredients', invoice, confirmLabel: 'Remove All Ingredients', message: 'Exclude every ingredient from this import draft. The original OCR rows, attachment and full invoice amount are preserved. You can still record the purchase expense without ingredients.' })) setIngredientMatches(current => current.map(match => ({ ...match, matchedIngredientId: undefined, decision: 'Remove', status: 'Remove' }))); } finally { finish(); setIsImporting(false); } }} className="rounded-full border border-error/30 px-4 py-2 text-sm font-bold text-error disabled:opacity-50">Remove All Ingredients</button>
        <div className="overflow-x-auto rounded-2xl border border-surface-container-high bg-surface shadow-sm">
          <table className="w-full min-w-[820px] text-left font-sans text-[13px]">
            <thead className="bg-surface-container-low text-primary">
              <tr>
                {['OCR Item', 'Matched Ingredient', 'Status', 'Action'].map(header => <th key={header} className="px-4 py-3 text-xs font-extrabold uppercase tracking-[0.14em]">{header}</th>)}
              </tr>
            </thead>
            <tbody>
              {ingredientMatches.length > 0 ? ingredientMatches.map((match, index) => {
                const matchedIngredient = match.matchedIngredientId ? ingredients.find(ingredient => ingredient.id === match.matchedIngredientId) : null;
                const suggestedIngredient = match.suggestedIngredientId ? ingredients.find(ingredient => ingredient.id === match.suggestedIngredientId) : null;
                const status = match.status;
                const statusClass = status === 'Use Existing'
                  ? 'bg-green-100 text-green-800'
                  : status === 'Possible Match'
                    ? 'bg-blue-100 text-blue-800'
                    : status === 'Remove'
                      ? 'bg-surface-container-high text-on-surface-variant'
                      : 'bg-yellow-100 text-yellow-800';

                return (
                  <tr key={`${match.item.sourceItemIndex}-${index}`} className="border-t border-surface-container-high align-top hover:bg-surface-container-low/50">
                    <td className="px-4 py-3 font-extrabold text-primary">{reviewItems[index]?.ingredientName || match.item.ingredientName || '-'}</td>
                    <td className="px-4 py-3 font-bold text-on-surface-variant">
                      {matchedIngredient?.name || (suggestedIngredient ? <span>Possible match: <strong className="text-primary">{suggestedIngredient.name}</strong></span> : 'No close match found')}
                    </td>
                    <td className="px-4 py-3"><span className={`rounded-full px-3 py-1 font-sans text-[10px] font-extrabold ${statusClass}`}>{status}</span></td>
                    <td className="px-4 py-3 space-y-2">
                      {suggestedIngredient && match.decision !== 'Use Existing' && (
                        <button type="button" onClick={() => handleUseExisting(index, suggestedIngredient.id)} disabled={!canManageInvoices || isImported || isImporting} className="w-full rounded-xl bg-primary px-3 py-2 font-sans text-xs font-extrabold text-on-primary disabled:opacity-50">
                          Use Existing: {suggestedIngredient.name}
                        </button>
                      )}
                      <select
                        value={match.matchedIngredientId || ''}
                        onChange={event => event.target.value && handleUseExisting(index, event.target.value)}
                        disabled={!canManageInvoices || isImported || isImporting}
                        className="w-full min-w-[220px] rounded-xl border border-surface-container-high bg-surface px-3 py-2 font-sans text-sm font-bold text-primary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10 disabled:opacity-50"
                      >
                        <option value="">Select another existing Ingredient</option>
                        {ingredients.filter(ingredient => ingredient.status === 'Active' && ingredient.workspaceId === (workspaceId || userId)).map(ingredient => (
                          <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>
                        ))}
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => handleCreateNew(index)} disabled={!canManageInvoices || isImported || isImporting} className="w-full rounded-xl border border-surface-container-high px-3 py-2 font-sans text-xs font-extrabold text-primary disabled:opacity-50">
                          Create
                        </button>
                        <button type="button" onClick={() => handleRemoveItem(index)} disabled={!canManageInvoices || isImported || isImporting} className="w-full rounded-xl border border-error/30 px-3 py-2 font-sans text-xs font-extrabold text-error disabled:opacity-50">
                          Remove
                        </button>
                      </div>
                      {match.decision === 'Create New' && (
                        <IngredientNutritionSetup
                          ingredientName={reviewItems[index]?.ingredientName || match.item.ingredientName}
                          workspaceId={workspaceId || userId}
                          value={match.nutritionSelection || { source: 'none' }}
                          disabled={!canManageInvoices || isImported || isImporting}
                          onChange={selection => handleNutritionSelection(index, selection)}
                        />
                      )}
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center">
                    <p className="font-sans text-sm font-bold text-on-surface-variant">No OCR items are available for ingredient matching.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-surface-container-high bg-surface p-4 shadow-sm space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Extracted Items</p>
            <h3 className="font-display text-xl font-bold text-primary tracking-tight mt-1">OCR Line Items</h3>
            <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Verify each extracted row before approving. This does not create ingredients yet.</p>
          </div>
          <span className={`inline-flex w-fit items-center gap-2 rounded-full border px-4 py-2 font-sans text-xs font-extrabold ${confidenceClassName[confidence]}`}>
            <Sparkles className="h-4 w-4" />
            {confidence} confidence
          </span>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-surface-container-high bg-surface shadow-sm">
          <table className="w-full min-w-[760px] text-left font-sans text-[13px]">
            <thead className="bg-surface-container-low text-primary">
              <tr>
                {['Original OCR / Supplier Description', 'Ingredient Name', 'Quantity', 'Unit', 'Unit Price', 'Line Total'].map(header => <th key={header} className="px-4 py-3 text-xs font-extrabold uppercase tracking-[0.14em]">{header}</th>)}
              </tr>
            </thead>
            <tbody>
              {extractedItems.length > 0 ? extractedItems.map((item, index) => (
                <tr key={`${item.sourceItemIndex}-${index}`} className="border-t border-surface-container-high align-top hover:bg-surface-container-low/50">
                  <td className="min-w-[260px] px-4 py-3">
                    <p className="font-sans text-sm font-bold text-on-surface-variant">{item.supplierDescription || '-'}</p>
                    <p className="mt-1 font-sans text-[10px] font-extrabold uppercase tracking-[0.12em] text-outline">Preserved invoice evidence</p>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      value={item.ingredientName}
                      onChange={event => handleReviewItemChange(index, 'ingredientName', event)}
                      disabled={isImported || !canManageInvoices}
                      className="w-full min-w-[220px] rounded-xl border border-surface-container-high bg-surface px-3 py-2 font-sans text-sm font-bold text-primary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                      aria-label={`Item ${index + 1} Ingredient Name`}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      value={item.quantity || ''}
                      onChange={event => handleReviewItemChange(index, 'quantity', event)}
                      disabled={isImported || !canManageInvoices}
                      className="w-24 rounded-xl border border-surface-container-high bg-surface px-3 py-2 font-sans text-sm font-bold text-primary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                      aria-label={`Item ${index + 1} quantity`}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      value={item.unit}
                      onChange={event => handleReviewItemChange(index, 'unit', event)}
                      disabled={isImported || !canManageInvoices}
                      className="w-28 rounded-xl border border-surface-container-high bg-surface px-3 py-2 font-sans text-sm font-bold text-primary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                      aria-label={`Item ${index + 1} unit`}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      value={item.unitPrice || ''}
                      onChange={event => handleReviewItemChange(index, 'unitPrice', event)}
                      disabled={isImported || !canManageInvoices}
                      className="w-32 rounded-xl border border-surface-container-high bg-surface px-3 py-2 font-sans text-sm font-bold text-primary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                      aria-label={`Item ${index + 1} unit price`}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      value={item.total || ''}
                      onChange={event => handleReviewItemChange(index, 'total', event)}
                      disabled={isImported || !canManageInvoices}
                      className="w-32 rounded-xl border border-surface-container-high bg-surface px-3 py-2 font-sans text-sm font-bold text-primary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                      aria-label={`Item ${index + 1} total`}
                    />
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center">
                    <Loader2 className={`mx-auto h-8 w-8 text-outline ${isProcessing ? 'animate-spin text-primary' : ''}`} />
                    <p className="mt-3 font-sans text-sm font-bold text-on-surface-variant">
                      {isProcessing
                        ? 'AI is extracting line items...'
                        : invoice.processingStatus === 'Processed' && !hasOcrData
                          ? 'This invoice has been processed, but no OCR data was found.'
                          : invoice.processingStatus === 'Processed'
                            ? 'This invoice has OCR data, but no line items were extracted.'
                            : 'No extracted items yet. Process this invoice to run AI OCR.'}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <details className="rounded-2xl border border-surface-container-high bg-surface-container-low p-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-sans text-xs font-extrabold uppercase tracking-[0.14em] text-primary">
            <span className="inline-flex items-center gap-2"><FileJson className="h-4 w-4" />Raw OCR JSON</span>
            <span className="text-[10px] text-outline">Click to expand</span>
          </summary>
          {hasOcrData ? (
            <pre className="mt-4 max-h-96 overflow-auto rounded-xl bg-surface p-4 font-mono text-xs leading-relaxed text-primary">
              {rawOcrJson}
            </pre>
          ) : (
            <p className="mt-4 rounded-xl bg-surface p-4 font-sans text-sm font-bold text-on-surface-variant">
              No raw OCR JSON is saved for this invoice.
            </p>
          )}
        </details>
      </section>
        </div>
      </details>
    </div>
  );
}

const invoiceDetailStyles = `
.invoice-detail-workspace{max-width:1440px;margin:auto;line-height:1.45}.invoice-detail-workspace :is(button,input,select,summary){border-radius:6px}.invoice-detail-workspace .rounded-2xl{border-radius:8px}.invoice-detail-workspace :is(.shadow-sm,.shadow-lg){box-shadow:none}.invoice-detail-workspace .font-extrabold{font-weight:600}.invoice-detail-columns{display:grid;grid-template-columns:minmax(0,var(--invoice-left)) 12px minmax(0,1fr);align-items:start}.invoice-detail-columns>section,.invoice-detail-columns>aside{padding:12px;border:0;background:transparent;min-width:0}.invoice-divider{align-self:stretch;cursor:col-resize;touch-action:none;position:relative}.invoice-divider:after{content:"";position:absolute;left:5px;top:0;bottom:0;width:2px;background:var(--color-surface-container-high,#dce3ec)}.invoice-divider:hover:after,.invoice-divider:focus:after{background:#273f2b}.invoice-more{position:relative}.invoice-more>summary{cursor:pointer;list-style:none;padding:8px 12px;border:1px solid var(--color-surface-container-high,#dce3ec)}.invoice-more-content{position:absolute;right:0;top:100%;z-index:30;width:280px;max-width:85vw;background:var(--color-surface,#fff);border:1px solid var(--color-surface-container-high,#dce3ec);border-radius:8px;padding:6px;box-shadow:0 6px 20px #0002}.invoice-more-content>button,.invoice-more-content>details>summary{display:block;width:100%;text-align:left;padding:10px;border:0}.invoice-more-content>button:hover{background:#eaf0ea}.invoice-more-content>button:disabled{opacity:.5}.invoice-more-content .invoice-detail-tools{padding:0;border:0}.invoice-more-content .invoice-detail-tools>div>div:first-child{display:none}.invoice-more-content .invoice-detail-tools button{font-size:12px;padding:8px}.invoice-more-content .invoice-detail-tools>div{display:block}.invoice-detail-workspace .font-display{font-family:inherit}.invoice-detail-workspace h2{font-size:18px}.invoice-detail-workspace h3{font-size:16px}.invoice-original{padding:8px}.invoice-original img{width:100%;height:auto}.invoice-detail-tools[open]>div{margin-top:12px}.invoice-detail-workspace input[aria-invalid="true"]{outline:1px solid var(--color-error,#ba1a1a)}.invoice-detail-workspace input[readonly]{opacity:.8}.invoice-detail-workspace :is(button,summary):focus-visible{outline:2px solid var(--color-primary,#273f2b);outline-offset:2px}
@media(max-width:850px){.invoice-detail-columns{display:flex;flex-direction:column}.invoice-detail-columns>section,.invoice-detail-columns>aside{width:100%}.invoice-divider{display:none}.invoice-detail-columns>section,.invoice-detail-columns>aside{padding:10px}.invoice-detail-workspace .invoice-original{max-height:none}.invoice-detail-workspace input{font-size:16px}}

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
`;

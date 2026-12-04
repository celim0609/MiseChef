import { useEffect, useState, type ChangeEvent } from 'react';
import { Archive, ArrowLeft, CheckCircle2, Download, FileJson, FileSpreadsheet, Loader2, RotateCcw, RotateCw, Sparkles, Trash2, XCircle, ZoomIn, ZoomOut } from 'lucide-react';
import { createInvoiceReviewItems, getInvoiceDisplayName, getInvoiceSecondaryLabel, getInvoiceSupplierName, ingredientService, invoiceImportService, invoiceLifecycleService, invoiceProcessor, invoiceService, matchInvoiceItemsToIngredients, validateInvoiceImportMatches } from '../../services';
import { getCustomerFriendlyErrorMessage } from '../../../../utils/customerErrorMessages';
import type { InvoiceImportMatch } from '../../services';
import type { CostingIngredient, CostingInvoice, CostingInvoiceReviewedItem, CostingInvoiceStatus } from '../../types';
import { useWorkspaceRegion } from '../../../../regions';
import IngredientNutritionSetup from '../../../nutrition/components/IngredientNutritionSetup';
import { InvoiceNotice, useInvoiceConfirmation } from '../../components/InvoiceFeedback';
import { invoiceAccounting, invoiceFinancials } from '../../services/invoicePresentation';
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
  const [ingredientReviewOpen, setIngredientReviewOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [zoom, setZoom] = useState(1);
  const [processingAction, setProcessingAction] = useState<'process' | 'reprocess' | null>(null);
  const [reviewItems, setReviewItems] = useState<CostingInvoiceReviewedItem[]>([]);
  const [ingredientMatches, setIngredientMatches] = useState<InvoiceImportMatch[]>([]);
  const [reviewMessage, setReviewMessage] = useState('');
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
    if (!invoice || !canManageInvoices || processingAction) return;

    if (action === 'reprocess' && !await confirm({ title: 'Reprocess invoice', invoice, message: 'Extract the invoice details again from the original attachment. Unsaved ingredient review choices will be reset. No purchase expense is recorded or reversed.', confirmLabel: 'Reprocess' })) return;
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
      await invoiceService.updateInvoice(invoice.id, {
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
      const processedUpdates: Partial<CostingInvoice> = {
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

      await invoiceService.updateInvoice(invoice.id, processedUpdates);
      const processedInvoice = { ...invoice, ...processedUpdates };
      setInvoice(current => current ? { ...current, ...processedUpdates } : current);
      if (!invoice.displayName) setDisplayNameDraft(getInvoiceDisplayName(processedInvoice));
      const reviewDrafts = createInvoiceReviewItems(extractedData?.items || []);
      setReviewItems(reviewDrafts);
      setIngredientMatches(matchInvoiceItemsToIngredients(reviewDrafts, ingredients, workspaceId || userId || ''));
      setReviewMessage('Invoice details extracted. Process Invoice records the purchase expense; ingredient import is optional.');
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

      await invoiceService.updateInvoice(invoice.id, failedUpdates).catch(() => undefined);
      setInvoice(current => current ? { ...current, ...failedUpdates } : current);
      setErrorMessage(errorText);
    } finally {
      finish();
      setProcessingAction(null);
    }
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

  const handleRecordExpense = async () => {
    if (!invoice || !userId || !canManageInvoices || isProcessing || isImporting || isImported || isArchived || invoice.expenseRecord) return;
    setIsImporting(true); setErrorMessage(''); setReviewMessage('');
    try {
      const reviewedInvoice = invoice.processingStatus === 'Processed'
        ? invoice
        : await processInvoice(invoice.processingStatus === 'Pending' ? 'process' : 'reprocess');
      if (!reviewedInvoice) return;
      if (!await confirm({ title: 'Record Expense Only', invoice: reviewedInvoice, message: 'Record the full purchase amount once in Accounting. No ingredients, prices or inventory will be changed. The financial snapshot cannot be deleted or reversed here.', confirmLabel: 'Record Expense Only' })) return;
      const result = await invoiceService.recordExpenseOnly(reviewedInvoice, workspaceId || userId);
      setInvoice(current => current ? { ...current, expenseRecord: result.expenseRecord } : current);
      notifyInvoiceLifecycleChanged();
      setReviewMessage('Purchase expense recorded once in Accounting. Ingredient and inventory importing remains optional.');
    } catch (error) {
      setErrorMessage(getCustomerFriendlyErrorMessage(error, 'Unable to record expense.'));
    } finally { finish(); setIsImporting(false); }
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
  const isProcessing = processingAction !== null || invoice.processingStatus === 'Processing';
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
  const isLifecycleBusy = lifecycleAction !== null;
  const invoiceDisplayName = getInvoiceDisplayName(invoice);
  const invoiceSecondaryLabel = getInvoiceSecondaryLabel(invoice);
  const ocrSupplierName = getInvoiceSupplierName(invoice);
  const importValidationError = validateInvoiceImportMatches(ingredientMatches.map((match, index) => ({
    ...match,
    item: reviewItems[index] || match.item
  })));

  return (
    <div className="space-y-4 text-sm">
      {dialog}
      <InvoiceNotice message={errorMessage || invoice.errorMessage || ''} error />
      <InvoiceNotice message={reviewMessage} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-full border border-surface-container-high px-5 py-3 font-sans text-xs font-extrabold text-primary">
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <span className={`inline-flex w-fit items-center gap-2 rounded-full border px-4 py-2 font-sans text-xs font-extrabold ${confidenceClassName[confidence]}`}>
          <Sparkles className="h-4 w-4" />
          OCR Confidence: {confidence}
        </span>
      </div>

      {canManageInvoices && (
        <section className="rounded-2xl border border-surface-container-high bg-surface p-4 shadow-sm">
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
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-2xl border border-surface-container-high bg-surface-container-low p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Invoice Preview</p>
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
              {invoiceSecondaryLabel && <p className="mt-1 font-sans text-sm font-bold text-on-surface-variant">{invoiceSecondaryLabel}</p>}
              <p className="mt-2 font-sans text-xs font-bold text-outline">Uploaded file: {invoice.fileName}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" aria-label="Zoom out invoice" onClick={() => setZoom(current => Math.max(0.75, current - 0.1))} className="rounded-full border border-surface-container-high p-2 text-primary"><ZoomOut className="h-4 w-4" /></button>
              <button type="button" aria-label="Zoom in invoice" onClick={() => setZoom(current => Math.min(1.5, current + 0.1))} className="rounded-full border border-surface-container-high p-2 text-primary"><ZoomIn className="h-4 w-4" /></button>
              <a aria-label="Download original invoice" href={invoice.fileUrl} download={invoice.fileName} className="rounded-full border border-surface-container-high p-2 text-primary"><Download className="h-4 w-4" /></a>
            </div>
          </div>

          <div className="relative h-[340px] sm:h-[420px] overflow-auto rounded-2xl border border-surface-container-high bg-surface p-4">
            {isProcessing && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl bg-surface/90 text-center backdrop-blur-sm">
                <Loader2 className="h-10 w-10 animate-spin text-primary" />
                <div>
                  <p className="font-display text-xl font-bold text-primary">AI is reading this invoice</p>
                  <p className="mt-1 font-sans text-sm font-bold text-on-surface-variant">Extracting supplier, totals, and line items for review.</p>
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

        <aside className="rounded-2xl border border-surface-container-high bg-surface p-4 shadow-sm space-y-4">
          <div>
            <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Purchase invoice</p>
            <h3 className="font-display text-xl font-bold text-primary tracking-tight mt-1">Purchase & accounting</h3>
            <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Review the invoice total before recording the purchase expense. Ingredient importing is optional.</p>
          </div>
          <div className="rounded-xl bg-surface-container-low p-3 text-primary"><p className="text-xs text-on-surface-variant">Total purchase amount</p><p className="mt-1 text-xl font-bold">{formatMoney(invoice.expenseRecord ? invoice.expenseRecord.totalMinor / 100 : totalAmount, invoice.expenseRecord?.currency || invoice.currency || invoice.extractedData?.currency)}</p><div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="rounded-full border border-surface-container-high px-2 py-1">Accounting: {invoiceAccounting(invoice).recorded ? 'Recorded' : 'Not Recorded'}</span><span className="rounded-full border border-surface-container-high px-2 py-1">Ingredients: {isImported ? 'Imported' : 'Not Imported'}</span></div>{invoiceAccounting(invoice).legacy && <p className="mt-2 text-xs text-on-surface-variant">Historical approved import · original accounting treatment preserved.</p>}{invoiceFinancials(invoice, region.timeZone).incomplete && <p className="mt-2 text-xs text-error">Incomplete financial information. Review the original invoice; no historical expense will be recorded automatically.</p>}</div>
          {invoice.expenseRecord && <p role="status" className="rounded-xl border p-3 text-sm">Expense recorded · No duplicate purchase will be posted if ingredients are imported later. Financial snapshot: {invoice.expenseRecord.currency} {(invoice.expenseRecord.totalMinor/100).toFixed(2)}. Ingredient rollback does not reverse this expense. Expense correction or reversal is not supported here; request financial review from the Workspace Owner.</p>}
          <button type="button" onClick={()=>void handleRecordExpense()} disabled={!canManageInvoices || isProcessing || isImporting || isImported || isArchived || Boolean(invoice.expenseRecord)} className="rounded-full bg-primary px-5 py-3 text-sm font-bold text-on-primary disabled:opacity-50">{invoice.expenseRecord?'Expense recorded':isImporting?'Working…':'Record Expense Only'}</button>
          <div className="flex flex-col gap-2 sm:flex-row xl:flex-col 2xl:flex-row">
            <button type="button" onClick={() => setIngredientReviewOpen(true)} disabled={isProcessing || isImporting || isArchived} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-primary/30 px-5 py-3 font-sans text-xs font-extrabold text-primary disabled:cursor-not-allowed disabled:opacity-50">
              <CheckCircle2 className="h-4 w-4" />
              {isImported ? 'View Imported Ingredients' : 'Import Ingredients'}
            </button>
            <button type="button" onClick={onBack} disabled={isProcessing} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-surface-container-high px-5 py-3 font-sans text-xs font-extrabold text-primary disabled:cursor-not-allowed disabled:opacity-50">
              <XCircle className="h-4 w-4" />
              Cancel
            </button>
          </div>
          <button type="button" onClick={() => processInvoice(invoice.processingStatus === 'Pending' ? 'process' : 'reprocess')} disabled={!canManageInvoices || isProcessing || isImporting || isArchived || isImported || Boolean(invoice.expenseRecord)} className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-5 py-3 font-sans text-xs font-extrabold text-primary disabled:cursor-not-allowed disabled:opacity-50">
            {isProcessing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
            {isProcessing ? 'Extracting Invoice...' : 'Extract Invoice Details'}
          </button>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            {[
              ['Supplier', invoice.supplier || invoice.extractedData?.supplier || 'Not extracted yet'],
              ['Invoice Number', invoice.invoiceNumber || invoice.extractedData?.invoiceNumber || 'Not extracted yet'],
              ['Invoice Date', invoice.invoiceDate || invoice.extractedData?.invoiceDate || 'Not extracted yet'],
              ['Currency', invoiceCurrency || 'Not extracted yet'],
              ['Subtotal', formatMoney(subtotal, invoiceCurrency)],
              ['GST', formatMoney(gst, invoiceCurrency)],
              ['Total Items', String(extractedItems.length)],
              ['Total Amount', formatMoney(totalAmount, invoiceCurrency)]
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-surface-container-high bg-surface-container-low p-4">
                <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.16em] text-outline">{label}</p>
                <p className="mt-1 font-sans text-sm font-extrabold text-primary">{value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-surface-container-high p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="font-sans text-xs font-extrabold uppercase tracking-[0.14em] text-primary">Processing Status</span>
              <span className={`rounded-full px-3 py-1 font-sans text-[10px] font-extrabold ${statusClassName[invoice.processingStatus]}`}>{isProcessing ? 'Processing...' : invoice.processingStatus}</span>
            </div>
            <p className="mt-3 font-sans text-xs font-bold text-on-surface-variant">Uploaded {formatDate(invoice.uploadDate)}</p>
          </div>

          <div className="rounded-xl border border-surface-container-high bg-surface-container-low p-4">
            <p className="font-sans text-xs font-extrabold uppercase tracking-[0.14em] text-primary">OCR Metadata</p>
            <dl className="mt-3 space-y-2 font-sans text-xs font-bold text-on-surface-variant">
              <div className="flex items-center justify-between gap-3"><dt>OCR Model</dt><dd className="text-primary">Gemini 2.5 Flash</dd></div>
              <div className="flex items-center justify-between gap-3"><dt>Processed At</dt><dd className="text-primary">{formatDate(invoice.processingCompletedAt)}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt>Processing Time</dt><dd className="text-primary">{formatProcessingTime(invoice.processingStartedAt, invoice.processingCompletedAt)}</dd></div>
            </dl>
          </div>


        </aside>
      </div>

      <details open={ingredientReviewOpen} onToggle={event => setIngredientReviewOpen(event.currentTarget.open)} className="rounded-xl border border-surface-container-high bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-lg font-bold text-primary">Ingredient review · optional</summary>
        <div className="space-y-4 p-3">
      <section className="rounded-2xl border border-surface-container-high bg-surface p-4 shadow-sm space-y-5">
        <div>
          <p className="font-sans text-[10px] font-extrabold uppercase tracking-[0.2em] text-secondary">Ingredient Matching</p>
          <h3 className="font-display text-xl font-bold text-primary tracking-tight mt-1">Ingredient Review</h3>
          <p className="mt-2 font-sans text-sm font-bold text-on-surface-variant">Optional: import ingredients separately after processing the purchase expense. Removing ingredients does not change the full invoice amount.</p>
        </div>
        <button type="button" onClick={handleApproveImport} disabled={!canManageInvoices || isProcessing || isImporting || isImported || isArchived || extractedItems.length === 0 || Boolean(importValidationError)} className="rounded-full border border-primary px-4 py-2 font-bold text-primary disabled:opacity-50">{isImporting ? 'Working…' : isImported ? 'Ingredients Imported' : 'Approve Ingredient Import'}</button>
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

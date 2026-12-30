export type CostingInvoiceStatus = 'Pending' | 'Processing' | 'Processed' | 'Failed' | 'Imported' | 'Archived';
export type CostingInvoiceFileType = 'PDF' | 'Image' | 'Excel';
export type CostingIngredientStatus = 'Active' | 'Archived';

export interface CostingIngredient {
  id: string;
  name: string;
  canonicalKey?: string;
  canonicalBaseKey?: string;
  canonicalSource?: 'auto_enrichment_v1';
  priceStatus?: 'missing';
  packQuantity?: number;
  packUnit?: string;
  packPrice?: number;
  category: string;
  purchaseUnit: string;
  recipeUnit: string;
  conversionFactor: number;
  currentPrice: number;
  currency: string;
  supplierId: string;
  yieldPercentage: number;
  wastePercentage: number;
  status: CostingIngredientStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  workspaceId: string;
}

export interface CostingInvoiceExtractedItem {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
}

export type CostingInvoiceImportDecision = 'Use Existing' | 'Create New' | 'Remove';

export interface CostingInvoiceReviewedItem {
  sourceItemIndex: number;
  supplierDescription: string;
  ingredientName: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
  decision?: CostingInvoiceImportDecision;
  ingredientId?: string;
}

export interface CostingInvoiceImportReview {
  items: CostingInvoiceReviewedItem[];
  approvedAt: string;
  approvedBy: string;
}

export interface CostingInvoiceExtractedData {
  extractionVersion?: number;
  invoiceDateEvidence?: string;
  processingEvidence?: {financial: {text:string;requestedModel:string;returnedModel:string;finishReason:string}|null;currency:{text:string;requestedModel:string;returnedModel:string;finishReason:string}|null;attempts:Array<Record<string,unknown>>};
  subtotalEvidence?: string; subtotalTerms?: number[]; preRoundingEvidence?: string; preRoundingTerms?: number[]; roundingPresent?: boolean; roundingEvidence?: string;
  subtotalSource?: 'printed' | 'calculated' | 'missing';
  preRoundingTotal?: number | null;
  preRoundingSource?: 'printed' | 'calculated' | 'missing';
  financialNotes?: string[];
  currencyEvidence?: {source: string; text: string; verificationText: string; status: 'verified' | 'needs-confirmation' | 'user-confirmed'; verifiedBy?: 'agreement' | 'independent-printed-evidence' | null};
  modelDiagnostics?: {requestedModel: string; returnedModel: string; attempts: number};
  itemExtraction?: {status: 'not-requested' | 'complete' | 'partial' | 'failed'; message: string; pages: number; attempts: number; nextRow?: number | null};
  roundingAdjustment?: number;
  printedRoundingAdjustment?: number;
  roundingConvention?: 'payable-adjustment' | 'payment-balance' | 'unknown';
  roundingContextEvidence?: string;
  finalTotalEvidence?: string;
  paymentMethod?: string;
  financialWarnings?: string[];
  supplier: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  subtotal: number | null;
  gst: number;
  total: number;
  items: CostingInvoiceExtractedItem[];
}

export interface InvoiceExpenseRecord {
  version: 1; totalMinor: number; currency: string; supplier: string; invoiceNumber: string; invoiceDate: string; recordedAt: string; recordedBy: string;
}

export interface CostingInvoice {
  receiptNumberStatus?: 'not-printed' | 'printed' | 'needs-verification';
  internalReference?: string;
  receiptNumberVerification?: {actor:string;timestamp:string;transactionDate:string;reviewedFinancialRevision:number;attachment:{fileName:string|null;storageFileName:string|null};attestation:string} | null;
  verificationActor?: string;
  verificationTimestamp?: string;
  verificationMethod?: string;
  accountingLifecycleVersion?: number;
  financialRevision?: number;
  accountingState?: string;
  reviewReasons?: string[];
  expenseRecord?: InvoiceExpenseRecord;
  originalFinancialSnapshot?: InvoiceExpenseRecord | null;

  id: string;
  fileName: string;
  displayName?: string | null;
  storageFileName?: string;
  fileUrl: string;
  fileType: CostingInvoiceFileType;
  uploadDate: string;
  status: CostingInvoiceStatus;
  supplier?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  currency?: string;
  subtotal?: number | null;
  gst?: number;
  total?: number;
  processingStatus: CostingInvoiceStatus;
  processingStartedAt?: string;
  processingCompletedAt?: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
  archivedAt?: string;
  archivedBy?: string;
  restoredAt?: string;
  restoredBy?: string;
  rollbackAt?: string;
  rollbackBy?: string;
  rollbackReason?: string;
  previousStatus?: CostingInvoiceStatus;
  extractedData: CostingInvoiceExtractedData | null;
  importReview?: CostingInvoiceImportReview | null;
  errorMessage: string | null;
  createdBy: string;
  workspaceId?: string;
  size: number;
}

export interface CostingIngredientPriceHistory {
  id: string;
  ingredientId: string;
  supplierId: string;
  invoiceId: string;
  previousCost: number | null;
  newCost: number;
  unitPrice: number;
  priceApplied?: boolean;
  transactionQuantity?: number;
  transactionUnit?: string;
  transactionUnitPrice?: number;
  transactionTotal?: number;
  currency: string;
  effectiveDate: string;
  createdAt: string;
  createdBy: string;
  workspaceId: string;
  rollbackStatus?: 'Active' | 'RolledBack';
  rolledBackAt?: string;
  rolledBackBy?: string;
}

export interface PendingRecipeCostRecalculation {
  id: string;
  recipeId: string;
  invoiceId: string;
  ingredientIds: string[];
  ingredientNames: string[];
  status: 'Pending';
  reason: 'IngredientCostChanged';
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  workspaceId: string;
}

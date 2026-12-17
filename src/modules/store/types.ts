export interface DraftFulfilment { destination?: import('./services/deliveryService').DeliveryDestination; date: string; time: string; itemIndexes: number[] }
export interface OrderFulfilment {
  deliveryArrangement?: 'store' | 'customer';
  tripId?: string;
  destination?: import('./services/deliveryService').DeliveryDestination;
  notes?: string;
  id: string; method: 'pickup' | 'delivery'; date: string; time: string;
  pickupLocationId: string; pickupLocationName: string; pickupLocationAddress: string;
  allocations: Array<{ itemIndex: number; quantity: number; componentDay?: WeeklyDay }>;
}
export interface PublicOrderFulfilment {
  id: string; method: 'pickup' | 'delivery'; date: string; time: string;
  pickupLocationName: string; completed: boolean;
  meals: Array<{ productName: string; quantity: number } & MealOptionSnapshot>;
}
export interface StoreDeliveryProviderOrder {
  orderId?: string;
  status?: string;
  shareLink?: string;
  priceBreakdown?: { total?: string | number };
}

export type StoreDeliveryProvider = 'lalamove' | 'grab' | 'private_driver';

export interface FulfilmentOperation {
  bookingPreview?: { quote?: import('./deliveryPricingBreakdown').PricingQuote; createdAt?: string };
  provider?: StoreDeliveryProvider;
  kitchenStatus?: string;
  dispatch?: { requoteFee?: number; operationalQuote?: import('./deliveryPricingBreakdown').PricingQuote; submissionStartedAt?: string; status?: string; errorCode?: string; identity?: string; fields?: string[]; providerCode?: string; requestId?: string };
  lifecycle?: { state?: string; providerStatus?: string };
  providerOrder?: StoreDeliveryProviderOrder & { driverId?: string; driver?: { name?: string; phone?: string; plateNumber?: string } };
}
import type { RegionCode, RegionCurrency } from '../../regions';

export type StorePaymentProviderId = string;

export type StorePaymentMethodId =
  | 'cash_on_pickup'
  | 'touch_n_go_qr'
  | 'duitnow_qr'
  | 'bank_transfer'
  | 'stripe'
  | 'curlec';

export interface StorePaymentMethodConfig {
  id: StorePaymentMethodId;
  enabled: boolean;
  qrCodeUrl: string;
  instructions: string;
}

export interface StoreContact {
  phone: string;
  email: string;
  whatsapp: string;
  facebook: string;
  instagram: string;
  tiktok: string;
  website: string;
}

export interface StoreDeliveryConfig {
  enabled: boolean;
  provider: 'lalamove';
  environment: 'sandbox' | 'production';
  market: 'MY';
  pickupLocationId: string;
  serviceType: string;
  pickup: { name: string; address: string; latitude: string; longitude: string; contactName: string; contactPhoneE164: string };
  freeDelivery?: { enabled: boolean; distanceThresholdKm: number; minimumSubtotalWithin: number; minimumSubtotalBeyond: number };
  fixedDeliveryBuffer?: { enabled: boolean; amountMinor: number; maximumExtraCostMinor: number };
  subsidy: { enabled: boolean; minimumMerchandiseSpend: number; maximumCustomerDeliveryCharge: number };
  fulfilment: {
    preOrder: { enabled: boolean; orderDays: StoreOrderDay[]; earliestDays: StoreEarliestPickupDays; maximumAdvanceDays: StoreMaximumAdvanceDays; unavailableDates: string[]; deliveryHours: { from: string; to: string }; maximumDistanceKm: number; sessions?: string[] };
    instant: { enabled: boolean; operatingHours: { start: string; end: string }; preparationMinutes: number };
  };
}

export interface CustomerContact {
  name: string;
  phone: string;
  email: string;
}

export type StoreOrderDay =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export type StoreEarliestPickupDays = 0 | 1;
export type StoreMaximumAdvanceDays = 7 | 14 | 30;

export interface WorkspaceStore {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  logoUrl: string;
  coverImageUrl: string;
  description: string;
  contactInformation: string;
  businessWhatsApp: string;
  storeContact: StoreContact;
  businessHours: string;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  delivery?: StoreDeliveryConfig;
  pickupOperatingHours?: { start: string; end: string };
  pickupSessions: string[];
  pickupLocations: StorePickupLocation[];
  orderDays: StoreOrderDay[];
  orderCutoffTime?: string | null;
  timeZone?: string;
  earliestPickupDays: StoreEarliestPickupDays;
  maximumAdvanceDays: StoreMaximumAdvanceDays;
  unavailableDates: string[];
  paymentMethods: StorePaymentMethodConfig[];
  hostProgram: StoreHostProgramConfig;
  country: RegionCode;
  currency: RegionCurrency;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettingsDraft {
  name: string;
  logoUrl: string;
  coverImageUrl: string;
  description: string;
  contactInformation: string;
  businessWhatsApp: string;
  storeContact: StoreContact;
  businessHours: string;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  delivery?: StoreDeliveryConfig;
  pickupOperatingHours?: { start: string; end: string };
  pickupSessions: string[];
  pickupLocations: StorePickupLocation[];
  orderDays: StoreOrderDay[];
  orderCutoffTime?: string | null;
  earliestPickupDays: StoreEarliestPickupDays;
  maximumAdvanceDays: StoreMaximumAdvanceDays;
  unavailableDates: string[];
  paymentMethods: StorePaymentMethodConfig[];
  hostProgram: StoreHostProgramConfig;
}

export interface StoreHostProgramConfig {
  enabled: boolean;
  rewardPercent: number;
  minimumQualifyingSales: number;
}

export interface PublicGroupOrder {
  id: string;
  shareCode: string;
  storeSlug: string;
  storeName: string;
  hostName: string;
  name: string;
  pickupDate: string;
  pickupSession: string;
  pickupLocationId: string;
  pickupLocationName: string;
  pickupLocationAddress: string;
  closesAt: string;
  status: 'open' | 'closed' | 'cancelled';
}

export interface HostGroupOrder extends PublicGroupOrder {
  rewardPercent: number;
  minimumQualifyingSales: number;
  lifetimeOrderCount: number | null;
  archived: boolean;
  archivedAt?: string;
  archivedBy?: string;
  orderCount: number;
  eligibleSales: number;
  estimatedReward: number;
}

export interface HostGroupOrderSummary {
  id: string;
  orderNumber: string;
  customerName: string;
  itemCount: number;
  items: Array<{
    productName: string;
    quantity: number;
    lineTotal?: number;
    setSelections: Array<{ groupName: string; productName: string }>;
    selectedOptions: Array<{ groupName: string; optionName: string }>;
  }>;
  remarks: string;
  total: number;
  currency: RegionCurrency;
  fulfilmentMethod: 'pickup' | 'delivery';
  totals?: NonNullable<StoreOrder['totals']>;
  paymentStatus: StoreOrder['payment']['status'];
  fulfilmentStatus: StoreFulfilmentStatus | '';
  createdAt: string;
}

export interface StorePickupLocation {
  id: string;
  name: string;
  address: string;
  notes: string;
}

export interface StoreOption {
  id: string;
  name: string;
  priceAdjustment: number;
  available: boolean;
  sortOrder: number;
}

export type StoreOptionSelectionType = 'single' | 'multiple';

export interface StoreOptionGroup {
  id: string;
  storeId: string;
  workspaceId: string;
  name: string;
  selectionType: StoreOptionSelectionType;
  required: boolean;
  minimumSelections: number;
  maximumSelections: number;
  sortOrder: number;
  available: boolean;
  options: StoreOption[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreOptionGroupDraft {
  name: string;
  selectionType: StoreOptionSelectionType;
  required: boolean;
  minimumSelections: number;
  maximumSelections: number;
  sortOrder: number;
  available: boolean;
  options: StoreOption[];
}

export type WeeklyDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri';
export type WeeklyMeals = Record<WeeklyDay, string>;
export interface MealOptionGroup {
  id: string; name: string; type: 'choose' | 'add_side' | 'exchange'; required: boolean; selection: 'single' | 'multi';
  options: Array<{ id: string; name: string; priceAdjustmentMinor: number; active?: boolean }>;
}
export interface MealOptionChoice { optionGroupId: string; optionId: string; serviceDate: string }
export interface SelectedMealOption extends MealOptionChoice { optionGroupName: string; optionGroupType: MealOptionGroup['type']; optionName: string; priceAdjustmentMinor: number }
export interface MealOptionSnapshot { serviceDate?: string; selectedMealOptions?: SelectedMealOption[]; optionSurchargeUnitMinor?: number }
export interface HealthyLunchMeal { optionGroups?: MealOptionGroup[]; recipeId?: string; photoUrl: string; name: string; price: number; calories?: number; description?: string }
export type EmbeddedWeeklyMeals = Record<WeeklyDay, HealthyLunchMeal>;
export interface WeeklyDiscount { type: 'none' | 'percentage' | 'fixed_amount' | 'fixed_weekly_price'; value: number }
export interface WeeklyPriceSnapshot { version: number; discount: WeeklyDiscount; legacyPrice: boolean; originalPrice: number; discountAmount: number; finalWeeklyPrice: number }
export type WeeklyWeeks = Partial<Record<'week1' | 'week2' | 'week3' | 'week4', { startMonday: string; meals: WeeklyMeals | EmbeddedWeeklyMeals; discount?: WeeklyDiscount; legacyWeeklyPrice?: number; coverPhotoUrl?: string }>>;
export type RotationWeeks = Partial<Record<'week1' | 'week2' | 'week3' | 'week4', { meals: EmbeddedWeeklyMeals; discount?: WeeklyDiscount; legacyWeeklyPrice?: number; coverPhotoUrl?: string }>>;
export interface WeeklyMealSnapshot extends MealOptionSnapshot { day: WeeklyDay; productId: string; productName: string; photoUrl: string; price?: number; calories?: number; description?: string }
export interface WeeklyFulfilment extends WeeklyMealSnapshot {
  date: string; pickupTime: string; pickupLocationId: string; pickupLocationName: string;
  pickupLocationAddress: string; quantity: number;
}
export interface PublicWeeklyFulfilment {
  day: WeeklyDay; date: string; productName: string; photoUrl: string;
  pickupTime: string; pickupLocationName: string; quantity: number; completed: boolean;
}

export interface StoreProduct {
  id: string;
  /** Immutable, Store-scoped public URL segment. Legacy products may not have one yet. */
  productSlug?: string;
  storeId: string;
  workspaceId: string;
  photoUrl: string;
  /** Public JPEG derivative used only by crawler-facing Product share metadata. */
  socialImageUrl?: string;
  name: string;
  description: string;
  price: number;
  /** Optional public nutrition information, expressed per serving in kcal. */
  calories?: number;
  recipeId?: string;
  /** Legacy field retained only for existing order/data compatibility. */
  estimatedCost?: number;
  available: boolean;
  availableDay?: 'all' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
  productType?: 'single' | 'weekly_meal_plan';
  weeklyMeals?: WeeklyMeals;
  weeklyWeeks?: WeeklyWeeks;
  weeklyMenuVersion?: 2 | 3;
  rotationStartMonday?: string;
  /** Fixed calendar slots; an unconfigured slot stays unavailable. */
  rotationCycleLength?: 1 | 2 | 3 | 4;
  rotationWeeks?: RotationWeeks;
  healthyLunchBlockedDates?: string[];
  optionGroupIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreProductDraft {
  photoUrl: string;
  /** Set by the Product photo upload path; never entered directly by a merchant. */
  socialImageUrl?: string;
  name: string;
  description: string;
  price: number;
  calories?: number;
  recipeId?: string;
  available: boolean;
  availableDay?: 'all' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
  productType?: 'single' | 'weekly_meal_plan';
  weeklyMeals?: WeeklyMeals;
  weeklyWeeks?: WeeklyWeeks;
  weeklyMenuVersion?: 2 | 3;
  rotationStartMonday?: string;
  /** Fixed calendar slots; an unconfigured slot stays unavailable. */
  rotationCycleLength?: 1 | 2 | 3 | 4;
  rotationWeeks?: RotationWeeks;
  healthyLunchBlockedDates?: string[];
  optionGroupIds: string[];
}

// Promotion V1 is intentionally not included in PublicStoreData yet.  The
// checkout function alone reads these records until the customer UI phase.
export type StorePromotionType = 'percentage' | 'fixed_amount' | 'buy_x_get_y';
export interface StorePromotion {
  id: string;
  storeId: string;
  workspaceId: string;
  name: string;
  active: boolean;
  type: StorePromotionType;
  eligibleProductIds: string[];
  percentageOff?: number;
  fixedAmountOff?: number;
  buyQuantity?: number;
  getQuantity?: number;
  minimumQuantity: number;
  minimumOrderAmount: number;
  startsAt: unknown;
  endsAt: unknown | null;
  priority: number;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface StoreOrderPromotionSnapshot {
  version: 1;
  appliedPromotions: Array<{
    promotionId: string;
    name: string;
    type: StorePromotionType;
    terms: Record<string, number>;
    savings: number;
  }>;
  lineAdjustments: Array<{
    productId: string;
    productName: string;
    quantity: number;
    originalLineTotal: number;
    discountAmount: number;
    finalLineTotal: number;
    promotionId?: string;
  }>;
}

export interface StoreSetOption {
  productId: string;
  priceAdjustment: number;
  sortOrder: number;
}

export interface StoreSetGroup {
  id: string;
  name: string;
  required: boolean;
  selectionCount: number;
  sortOrder: number;
  options: StoreSetOption[];
}

export interface StoreSet {
  id: string;
  storeId: string;
  workspaceId: string;
  name: string;
  description: string;
  photoUrl: string;
  category: string;
  price: number;
  available: boolean;
  sortOrder: number;
  groups: StoreSetGroup[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSetDraft {
  name: string;
  description: string;
  photoUrl: string;
  category: string;
  price: number;
  available: boolean;
  sortOrder: number;
  groups: StoreSetGroup[];
}

export interface PublicStoreData {
  store: WorkspaceStore;
  products: StoreProduct[];
  optionGroups: StoreOptionGroup[];
  sets: StoreSet[];
}

export interface CartSelection {
  selectedMealOptions?: MealOptionChoice[];
  healthyLunchWeekMonday?: string;
  healthyLunchPlanId?: string;
  healthyLunchDate?: string;
  productId: string;
  setId?: string;
  quantity: number;
  selectedOptions: Array<{
    groupId: string;
    optionId: string;
    /** Omitted for legacy single-quantity selections. */
    quantity?: number;
  }>;
  selectedSetItems?: Array<{
    groupId: string;
    productId: string;
  }>;
}

export interface StoreOrderSetSelection {
  groupId: string;
  groupName: string;
  productId: string;
  productName: string;
  standalonePrice: number;
  estimatedCost?: number;
  priceAdjustment: number;
}

export interface StoreOrderSetSnapshot {
  setId: string;
  setName: string;
  category: string;
  baseSetPrice: number;
  regularValue: number;
  customerSaving: number;
  selectedGroups: StoreOrderSetSelection[];
}

export interface StoreOrderItemOption {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  priceAdjustment: number;
  /** Omitted when one, so existing order snapshots remain unchanged. */
  quantity?: number;
}

export interface StoreOrderItem {
  complimentary?: boolean;
  calories?: number;
  description?: string;
  healthyLunchSnapshot?: { planId: string; date: string } & MealOptionSnapshot;
  weeklyPriceSnapshot?: WeeklyPriceSnapshot;
  weeklyPlanSnapshot?: { meals: WeeklyMealSnapshot[]; startMonday?: string };
  itemType?: 'product' | 'set' | 'custom';
  notes?: string;
  productId: string;
  productName: string;
  photoUrl: string;
  quantity: number;
  basePrice: number;
  unitPrice: number;
  lineTotal: number;
  selectedOptions: StoreOrderItemOption[];
  setSnapshot?: StoreOrderSetSnapshot;
}

export type StoreOrderSource = 'online' | 'pos';

export interface StoreExternalOrder {
  source: 'shopeefood' | 'walk_in' | 'other' | 'whatsapp' | 'phone';
  externalOrderNumber?: string;
}

export type StoreFulfilmentStatus =
  | 'New'
  | 'Confirmed'
  | 'Paid'
  | 'Preparing'
  | 'Ready'
  | 'Completed'
  | 'Cancelled';

export interface StoreOrderTimelineEvent {
  id: string;
  orderId: string;
  workspaceId: string;
  storeId: string;
  type: 'payment_received' | 'payment_review' | 'fulfilment_status';
  label: string;
  previousStatus: string;
  newStatus: StoreFulfilmentStatus | 'Pending Verification' | 'Payment Rejected';
  actingUserId: string;
  createdAt: string;
}

export interface StoreNotification {
  id: string;
  workspaceId: string;
  storeId: string;
  orderId: string;
  orderNumber: string;
  type:
    | 'new_order'
    | 'payment_submitted'
    | 'payment_approved'
    | 'payment_rejected'
    | 'order_ready';
  title: string;
  message: string;
  readAt: string;
  createdAt: string;
}

interface SavedDeliveryCharge {
  version?: number; totalMinor?: number; revision?: number;
  dayQuotes?: Array<{ date: string; time?: string; quote: import('./deliveryPricingBreakdown').PricingQuote }>;
  customerDeliveryFee?: number;
  providerDeliveryFee?: number | null;
  days?: Array<{ customerChargeMinor?: number; source?: string; binding?: string; deliveryArrangement?: string; tripId?: string; key?: string; date: string; time?: string; merchandiseSubtotal?: number; customerDeliveryFee?: number; providerDeliveryFee?: number; freeDeliveryApplied?: boolean; collectedBufferMinor?: number; maximumExtraCostMinor?: number }>;
}

export interface StoreOrder {
  customerRemarks?: string;
  deliveryFeeReviewRequired?: boolean;
  posDeliveryPricing?: SavedDeliveryCharge;
  deliveryPricingSnapshot?: SavedDeliveryCharge & {
    firstQuote?: import('./deliveryPricingBreakdown').PricingQuote;
    firstDayFee?: number;
    fulfilmentCount?: number;
    finalDeliveryTotal?: number;
  };
  groupDelivery?: { releasedAt?: string };
  promotionCodeSnapshot?: import('./promotionCodeTypes').PromotionCodeSnapshot;
  customerReminders?: Record<string, { status: 'draft_opened' | 'owner_confirmed_sent'; updatedAt: string; updatedBy: string }>;
  fulfilments?: OrderFulfilment[];
  fulfilmentCompletion?: Record<string, { completedAt: string; completedBy: string }>;
  fulfilmentOperations?: Record<string, FulfilmentOperation>;
  weeklyFulfilments?: WeeklyFulfilment[];
  weeklyCompletion?: Partial<Record<WeeklyDay, { completedAt: string; completedBy: string }>>;
  id: string;
  orderNumber: string;
  pickupCode?: string;
  storeId: string;
  workspaceId: string;
  orderSource: StoreOrderSource;
  hasSavedOnlineSource?: boolean;
  externalOrder?: StoreExternalOrder;
  deletedAt?: string;
  deletedBy?: string;
  deletionReason?: string;
  weeklyDayPos?: boolean;
  weeklyPosLink?: { expiresAt: number; provider: 'curlec' | 'stripe' };
  manualDiscountSnapshot?: {version:number;type:'fixed_amount'|'percentage';value:number;reason:string;originalSubtotal:number;discountAmount:number;finalMerchandiseTotal:number;finalTotal:number;authorizedBy:string;authorizedAt:string;currency:string;stackingPolicy:'exclusive'|'replace'|'stack';eligibleSubtotal?:number;automaticDiscountAmount?:number;automaticDiscountOffered?:number};
  manualOrder?: { posAddOrder?: boolean; revision: number; draft: Record<string, unknown>; createdBy: string };
  fulfilmentMethod?: 'pickup' | 'delivery';
  totals?: { merchandiseSubtotal: number; discountTotal: number; automaticDiscountTotal?:number; manualDiscountTotal?:number; discountedMerchandiseTotal: number; deliveryFee: number; grandTotal: number; currency: RegionCurrency };
  promotionSnapshot?: StoreOrderPromotionSnapshot;
  delivery?: {
    arrangedExternally?: boolean;
    fulfilmentMethod: 'delivery';
    provider?: StoreDeliveryProvider;
    pricing?: SavedDeliveryCharge;
    fulfilmentMode?: 'preorder' | 'instant';
    schedule?: { mode?: 'preorder' | 'instant'; date?: string; time?: string; session?: string };
    // The fields below are server-controlled mutable delivery operations only.
    bookingPreview?: FulfilmentOperation['bookingPreview'];
    dispatch?: FulfilmentOperation['dispatch'] & { attempt?: number };
    lifecycle?: { state?: 'not_started' | 'assigning_driver' | 'driver_assigned' | 'picked_up' | 'completed' | 'canceled' | 'expired' | 'rejected'; providerStatus?: string; changedAt?: string; history?: Array<{ state: string; providerStatus: string; source: string; occurredAt: string }> };
    providerOrder?: StoreDeliveryProviderOrder & { driverId?: string; driver?: { name?: string; phone?: string; plateNumber?: string; photo?: string; coordinates?: { lat?: string; lng?: string; updatedAt?: string } } };
    recipient?: { address?: string; instructions?: string };
    dayQuotes?: Array<{ date: string; quote: import('./deliveryPricingBreakdown').PricingQuote }>;
    quote?: import('./deliveryPricingBreakdown').PricingQuote;
  };
  customerUid?: string;
  groupOrder?: {
    id: string;
    shareCode: string;
    name: string;
    hostId: string;
    hostName: string;
    rewardPercent: number;
  };
  storeName: string;
  currency: RegionCurrency;
  paymentMethodId: string;
  paymentMethodName: string;
  customerName: string;
  phone: string;
  customerEmail?: string;
  pickupDate: string;
  pickupTime?: string;
  pickupSession: string;
  pickupLocationId: string;
  pickupLocationName: string;
  pickupLocationAddress: string;
  pickupLocationNotes: string;
  notes: string;
  items: StoreOrderItem[];
  itemCount: number;
  // Display-only provenance: normalization defaults must not invent a customer-facing total.
  hasSavedCommunicationTotal?: boolean;
  total: number;
  fulfilmentStatus: StoreFulfilmentStatus | '';
  fulfilmentUpdatedAt: string;
  fulfilmentUpdatedBy: string;
  completedAt: string;
  cancelledAt: string;
  cancelledBy: string;
  cancellationReason: string;
  status:
    | 'Awaiting Payment'
    | 'Payment Processing'
    | 'Paid'
    | 'Payment Failed'
    | 'Payment Cancelled'
    | 'Pending Verification'
    | 'Payment Rejected'
    | 'Confirmed'
    | 'Refund Processing'
    | 'Partially Refunded'
    | 'Refunded';
  payment: {
    provider: StorePaymentProviderId;
    providerMode: 'single_merchant' | 'connect' | 'merchant_gateway' | 'manual';
    curlecEnvironment?: 'live' | 'test';
    status: 'pending' | 'pending_verification' | 'processing' | 'paid' | 'failed' | 'cancelled' | 'rejected';
    amountMinor: number;
    currency: RegionCurrency;
    providerPaymentId: string;
    providerTransactionId: string;
    providerPaymentMethod: string;
    checkoutAccessTokenHash: string;
    failureCode: string;
    refundStatus: 'none' | 'pending' | 'partial' | 'refunded' | 'failed';
    refundedAmountMinor: number;
    refundFailureCode: string;
    receiptPath: string;
    receiptFileName: string;
    receiptUploadedAt: string;
    reviewedAt: string;
    reviewedBy: string;
    createdAt: string;
    updatedAt: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface CustomerStoreOrderSummary {
  promotionCodeSnapshot?: import('./promotionCodeTypes').PromotionCodeSnapshot;
  fulfilments?: PublicOrderFulfilment[];
  weeklyFulfilments?: PublicWeeklyFulfilment[];
  orderNumber: string;
  orderDate: string;
  storeName: string;
  itemCount: number;
  items: Array<{
    productName: string;
    quantity: number;
    lineTotal?: number;
    promotionAdjustment?: { discountAmount: number; finalLineTotal: number };
    setSelections: Array<{ groupName: string; productName: string }>;
    serviceDate?: string; selectedMealOptions?: SelectedMealOption[]; optionSurchargeUnitMinor?: number;
    selectedOptions: Array<{ groupName: string; optionName: string }>;
  }>;
  remarks: string;
  total: number;
  currency: RegionCurrency;
  paymentStatus: StoreOrder['payment']['status'];
  orderStatus: StoreOrder['status'];
  fulfilmentStatus: StoreFulfilmentStatus;
  groupName?: string;
  promotionSnapshot?: { appliedPromotions: Array<{ name: string; type: StorePromotionType; savings: number; terms: Record<string, unknown> }> };
}

export interface StoreOrderDraft {
  promotionCode?: string;
  promotionCodeExpected?: Pick<import('./promotionCodeTypes').PromotionCodeSnapshot, 'configRevision' | 'eligibleSubtotalMinor' | 'discountMinor'>;
  fulfilments?: DraftFulfilment[];
  /** Opaque client-generated idempotency key for one checkout submission. */
  checkoutAttemptId?: string;
  /** Meta in-app-browser hint; the server permits this POC only on Beta. */
  curlecPaymentLink?: boolean;
  fulfilmentMethod?: 'pickup' | 'delivery';
  paymentMethodId?: StorePaymentMethodId;
  customerName: string;
  phone: string;
  customerEmail?: string;
  pickupDate: string;
  pickupTime?: string;
  pickupSession: string;
  pickupLocationId: string;
  notes: string;
  selections: CartSelection[];
  groupShareCode?: string;
  deliveryQuoteId?: string;
  /** Opaque server record binding the displayed delivery/promotion price. */
  deliveryPricingSnapshotId?: string;
  fulfilmentMode?: 'preorder' | 'instant';
  deliveryDate?: string;
  deliveryTime?: string;
  destination?: {
    formattedAddress: string;
    latitude: string;
    longitude: string;
    deliveryInstructions?: string;
  };
}

export type StorePaymentCheckout =
  | {
    type: 'stripe_payment_element';
    clientSecret: string;
  }
  | {
    type: 'provider_redirect';
    redirectUrl: string;
  }
  | {
    type: 'curlec_payment_link';
    redirectUrl: string;
  }
  | {
    type: 'curlec_standard_checkout';
    keyId: string;
    orderId: string;
    amountMinor: number;
    currency: RegionCurrency;
    name: string;
    description: string;
  }
  | {
    type: 'manual_payment';
    methodId: Exclude<StorePaymentMethodId, 'stripe' | 'curlec'>;
    methodName: string;
    qrCodeUrl: string;
    instructions: string;
    receiptAllowed: boolean;
    amountMinor: number;
    currency: RegionCurrency;
  };

export interface PublicOrderGroupContext {
  id: string;
  name: string;
  hostName: string;
  pickupDate: string;
  pickupSession: string;
  pickupLocationName: string;
}

export interface StorePaymentOrderSummary {
  groupMeal?: boolean;
  promotionCodeSnapshot?: import('./promotionCodeTypes').PromotionCodeSnapshot;
  fulfilments?: PublicOrderFulfilment[];
  fulfilmentMethod: 'pickup' | 'delivery';
  /** Fulfilment values from the server-created pending-order snapshot. */
  pickupDetails?: {
    locationName: string;
    date: string;
    time: string;
  };
  items: Array<{
    productName: string;
    quantity: number;
    lineTotal: number;
    serviceDate?: string; selectedMealOptions?: SelectedMealOption[]; optionSurchargeUnitMinor?: number;
    selectedOptions: Array<{ groupName: string; optionName: string; priceAdjustment: number; quantity?: number }>;
    setSnapshot?: { setName: string; selectedGroups: Array<{ groupName: string; productName: string; priceAdjustment: number }> };
  }>;
  totals: NonNullable<StoreOrder['totals']>;
}

export interface StorePaymentSession {
  orderNumber: string;
  pickupCode: string;
  provider: StorePaymentProviderId;
  paymentSessionId: string;
  checkout: StorePaymentCheckout;
  checkoutAccessToken: string;
  orderSummary?: StorePaymentOrderSummary;
  groupOrder?: PublicOrderGroupContext;
}

export interface PublicStoreOrderResult {
  testPayment?: boolean;
  promotionCodeSnapshot?: import('./promotionCodeTypes').PromotionCodeSnapshot;
  fulfilments?: PublicOrderFulfilment[];
  weeklyFulfilments?: PublicWeeklyFulfilment[];
  orderNumber: string;
  pickupCode: string;
  storeName: string;
  currency: RegionCurrency;
  paymentMethodName: string;
  pickupDate: string;
  pickupTime?: string;
  pickupSession: string;
  pickupLocationName: string;
  total: number;
  status: StoreOrder['status'];
  paymentStatus: StoreOrder['payment']['status'];
  /** A server-built snapshot, returned only after checkout-token authorization. */
  orderSummary?: StorePaymentOrderSummary;
  groupOrder?: PublicOrderGroupContext;
}

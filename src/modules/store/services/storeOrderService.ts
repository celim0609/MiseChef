import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type DocumentData,
  type QueryDocumentSnapshot
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getBlob, ref } from 'firebase/storage';
import { db, functions, storage } from '../../../firebase';
import { getOrderPickupCode } from '../selling';
import { canonicalFulfilmentMethod } from '../../../../functions/storeFulfilmentCanonical.js';
import { normalizeStoreOrderItem, normalizeWeeklyFulfilments, normalizeOrderFulfilments } from '../storeOrderSnapshot';
import {
  getOrderCompletionTimestamp,
  isOrderOperationallyEligible,
  toActivePosStatus
} from '../posOrderModel';
import type {
  StoreFulfilmentStatus,
  StoreNotification,
  StoreOrder,
  StoreOrderTimelineEvent
} from '../types';

export const STORE_ORDER_HISTORY_PAGE_SIZE = 50;
export const STORE_ORDER_DATE_QUERY_LIMIT = 250;

const ACTIVE_FULFILMENT_STATUSES: StoreFulfilmentStatus[] = [
  'New',
  'Confirmed',
  'Paid',
  'Preparing',
  'Ready'
];

const TERMINAL_FULFILMENT_STATUSES: StoreFulfilmentStatus[] = ['Completed', 'Cancelled'];

export type StoreOrderHistoryCursor = QueryDocumentSnapshot<DocumentData>;

export interface StoreOrderHistoryPage {
  orders: StoreOrder[];
  cursor: StoreOrderHistoryCursor | null;
  hasMore: boolean;
}

const readString = (value: unknown, fallback = '') => (
  typeof value === 'string' && value.trim() ? value.trim() : fallback
);

const readExactString = (value: unknown) => typeof value === 'string' ? value : '';

const readNumber = (value: unknown) => (
  Number.isFinite(Number(value)) ? Number(value) : 0
);

const readTimestamp = (value: unknown) => {
  if (value && typeof value === 'object' && 'toDate' in value) {
    const timestamp = value as { toDate?: () => Date };
    return timestamp.toDate instanceof Function ? timestamp.toDate().toISOString() : '';
  }
  return readString(value);
};

const normalizeOrder = (snapshot: QueryDocumentSnapshot<DocumentData>): StoreOrder => {
  const data = snapshot.data() as Record<string, unknown>;
  const payment = data.payment && typeof data.payment === 'object'
    ? data.payment as Record<string, unknown>
    : {};
  const fulfilmentStatus = readString(data.fulfilmentStatus);
  const groupOrder = data.groupOrder && typeof data.groupOrder === 'object'
    ? data.groupOrder as Record<string, unknown>
    : null;
  const externalOrder = data.externalOrder && typeof data.externalOrder === 'object'
    ? data.externalOrder as Record<string, unknown>
    : null;
  return {
    id: snapshot.id,
    ...(data.weeklyDayPos === true ? { weeklyDayPos: true } : {}),
    ...(data.weeklyPosLink ? { weeklyPosLink: {
      expiresAt: Number((data.weeklyPosLink as { expiresAt?: unknown }).expiresAt),
      provider: (data.weeklyPosLink as { provider?: unknown }).provider === 'curlec' ? 'curlec' as const : 'stripe' as const,
    } } : {}),
    ...(data.manualDiscountSnapshot ? {manualDiscountSnapshot:data.manualDiscountSnapshot as StoreOrder['manualDiscountSnapshot']} : {}),
    ...(data.manualOrder ? { manualOrder: data.manualOrder as StoreOrder['manualOrder'] } : {}),
    orderNumber: readString(data.orderNumber),
    pickupCode: getOrderPickupCode(
      readString(data.orderNumber),
      readString(data.pickupCode)
    ),
    deletedAt: readString(data.deletedAt),
    ...(data.groupDelivery ? { groupDelivery: { releasedAt: readString((data.groupDelivery as { releasedAt?: unknown }).releasedAt) } } : {}),
    deletedBy: readString(data.deletedBy),
    deletionReason: readString(data.deletionReason),
    storeId: readString(data.storeId),
    workspaceId: readString(data.workspaceId),
    orderSource: data.orderSource === 'pos' ? 'pos' : 'online',
    hasSavedOnlineSource: data.orderSource === 'online',
    ...(externalOrder && ['shopeefood', 'walk_in', 'other', 'whatsapp', 'phone'].includes(readString(externalOrder.source)) ? { externalOrder: {
      source: readString(externalOrder.source) as NonNullable<StoreOrder['externalOrder']>['source'],
      ...(readString(externalOrder.externalOrderNumber) ? { externalOrderNumber: readString(externalOrder.externalOrderNumber) } : {})
    } } : {}),
    ...(groupOrder && readExactString(groupOrder.id) ? { groupOrder: {
      id: readExactString(groupOrder.id),
      shareCode: readString(groupOrder.shareCode),
      name: readString(groupOrder.name),
      hostId: readString(groupOrder.hostId),
      hostName: readString(groupOrder.hostName),
      rewardPercent: readNumber(groupOrder.rewardPercent)
    } } : {}),
    storeName: readString(data.storeName, 'Store'),
    currency: data.currency === 'MYR' ? 'MYR' : 'SGD',
    paymentMethodId: readString(data.paymentMethodId, 'online'),
    paymentMethodName: readString(data.paymentMethodName, 'Secure online payment'),
    customerName: readString(data.customerName, 'Customer'),
    phone: readString(data.phone),
    fulfilmentMethod: canonicalFulfilmentMethod(data),
    totals: data.totals && typeof data.totals === 'object' ? data.totals as StoreOrder['totals'] : undefined,
    promotionSnapshot: data.promotionSnapshot && typeof data.promotionSnapshot === 'object' ? data.promotionSnapshot as StoreOrder['promotionSnapshot'] : undefined,
    delivery: data.delivery && typeof data.delivery === 'object' ? data.delivery as StoreOrder['delivery'] : undefined,
    ...(data.deliveryPricingSnapshot && typeof data.deliveryPricingSnapshot === 'object'
      ? { deliveryPricingSnapshot: data.deliveryPricingSnapshot as StoreOrder['deliveryPricingSnapshot'] }
      : {}),
    posDeliveryPricing: data.posDeliveryPricing && typeof data.posDeliveryPricing === 'object'
      ? data.posDeliveryPricing as StoreOrder['posDeliveryPricing']
      : undefined,
    customerReminders: data.customerReminders as StoreOrder['customerReminders'],
    fulfilments: normalizeOrderFulfilments(Array.isArray(data.fulfilments) ? data.fulfilments.map(entry => ({ ...entry, method: canonicalFulfilmentMethod(data, entry) })) : undefined),
    fulfilmentCompletion: data.fulfilmentCompletion as StoreOrder['fulfilmentCompletion'],
    fulfilmentOperations: data.fulfilmentOperations as StoreOrder['fulfilmentOperations'],
    weeklyFulfilments: normalizeWeeklyFulfilments(data.weeklyFulfilments),
    weeklyCompletion: data.weeklyCompletion as StoreOrder['weeklyCompletion'],
    pickupDate: readString(data.pickupDate),
    pickupTime: readString(data.pickupTime),
    pickupSession: readString(data.pickupSession),
    pickupLocationId: readString(data.pickupLocationId),
    pickupLocationName: readString(data.pickupLocationName),
    pickupLocationAddress: readString(data.pickupLocationAddress),
    pickupLocationNotes: readString(data.pickupLocationNotes),
    notes: readString(data.notes),
    customerRemarks: typeof data.customerRemarks === 'string' ? data.customerRemarks : undefined,
    deliveryFeeReviewRequired: data.deliveryFeeReviewRequired === true,
    ...(data.promotionSnapshot ? { promotionSnapshot: data.promotionSnapshot as StoreOrder['promotionSnapshot'] } : {}),
    ...(data.promotionCodeSnapshot ? {promotionCodeSnapshot:structuredClone(data.promotionCodeSnapshot) as StoreOrder['promotionCodeSnapshot']} : {}),
    items: Array.isArray(data.items) ? data.items.map(normalizeStoreOrderItem) : [],
    itemCount: readNumber(data.itemCount),
    hasSavedCommunicationTotal: typeof data.total === 'number' && Number.isFinite(data.total) && data.total >= 0 && (data.currency === 'MYR' || data.currency === 'SGD'),
    total: readNumber(data.total),
    fulfilmentStatus: (
      ['New', 'Confirmed', 'Paid', 'Preparing', 'Ready', 'Completed', 'Cancelled'].includes(fulfilmentStatus)
        ? fulfilmentStatus
        : ''
    ) as StoreOrder['fulfilmentStatus'],
    fulfilmentUpdatedAt: readTimestamp(data.fulfilmentUpdatedAt),
    fulfilmentUpdatedBy: readString(data.fulfilmentUpdatedBy),
    completedAt: readTimestamp(data.completedAt),
    cancelledAt: readTimestamp(data.cancelledAt),
    cancelledBy: readString(data.cancelledBy),
    cancellationReason: readString(data.cancellationReason),
    status: readString(data.status, 'Awaiting Payment') as StoreOrder['status'],
    payment: {
      provider: readString(payment.provider, 'stripe'),
      ...(payment.curlecEnvironment === 'live' || payment.curlecEnvironment === 'test' ? { curlecEnvironment: payment.curlecEnvironment } : {}),
      providerMode: readString(payment.providerMode, 'single_merchant') as StoreOrder['payment']['providerMode'],
      status: readString(payment.status, 'pending') as StoreOrder['payment']['status'],
      amountMinor: readNumber(payment.amountMinor),
      currency: payment.currency === 'MYR' ? 'MYR' : 'SGD',
      providerPaymentId: readString(payment.providerPaymentId),
      providerTransactionId: readString(payment.providerTransactionId),
      providerPaymentMethod: readString(payment.providerPaymentMethod),
      checkoutAccessTokenHash: '',
      failureCode: readString(payment.failureCode),
      refundStatus: readString(payment.refundStatus, 'none') as StoreOrder['payment']['refundStatus'],
      refundedAmountMinor: readNumber(payment.refundedAmountMinor),
      refundFailureCode: readString(payment.refundFailureCode),
      receiptPath: readString(payment.receiptPath),
      receiptFileName: readString(payment.receiptFileName),
      receiptUploadedAt: readTimestamp(payment.receiptUploadedAt),
      reviewedAt: readTimestamp(payment.reviewedAt),
      reviewedBy: readString(payment.reviewedBy),
      createdAt: readTimestamp(payment.createdAt),
      updatedAt: readTimestamp(payment.updatedAt)
    },
    createdAt: readTimestamp(data.createdAt),
    updatedAt: readTimestamp(data.updatedAt)
  };
};

export const storeOrderService = {
  async listPosPromotions(workspaceId:string,storeId:string,slug:string):Promise<import('../types').StorePromotion[]> {
    if(!functions)throw new Error('POS promotion pricing is unavailable.');
    return (await httpsCallable<unknown,{promotions:import('../types').StorePromotion[]}>(functions,'getPublicStorePromotions')({pos:true,workspaceId,storeId,slug})).data.promotions;
  },
  async quotePosDelivery(order: Record<string, unknown>): Promise<import('../posOrderEntryModel').PosQuote> {
    if (!functions) throw new Error('Delivery quotation is unavailable.');
    return (await httpsCallable<{order: Record<string, unknown>}, import('../posOrderEntryModel').PosQuote>(functions, 'quoteStorePosDelivery', {timeout:120000})({order})).data;
  },
  async saveManualPosOrder(order: Record<string, unknown>) {
    if (!functions) throw new Error('Store ordering is unavailable.');
    return (await httpsCallable<{order: Record<string, unknown>}, {orderId: string}>(functions, 'saveStoreManualPosOrder')({order})).data;
  },
  async weeklyPosPaymentProviders(storeId: string) {
    if (!functions) return [];
    return (await httpsCallable<{ storeId: string; action: 'availability' }, { providers: Array<'curlec' | 'stripe'> }>(
      functions, 'manageStoreWeeklyPosPaymentLink'
    )({ storeId, action: 'availability' })).data.providers;
  },
  async manageWeeklyPosPaymentLink(input: {
    orderId: string; action: 'generate' | 'cancel'; expectedRevision?: number;
    provider?: 'curlec' | 'stripe'; returnUrl?: string; customerEmail?: string; customerPhone?: string;
  }) {
    if (!functions) throw new Error('Store payments are unavailable.');
    return (await httpsCallable<typeof input, { status: 'active' | 'cancelled' | 'paid'; message?: string; url?: string; expiresAt?: number }>(
      functions, 'manageStoreWeeklyPosPaymentLink', { timeout: 60000 }
    )(input)).data;
  },
  async confirmManualPosPayment(input: Record<string, unknown>) {
    if (!functions) throw new Error('Store payments are unavailable.');
    return (await httpsCallable(functions, 'confirmStoreManualPosPayment')(input)).data;
  },
  async listPrivatePosItems(workspaceId: string) {
    if (!db) return [];
    return (await getDocs(query(collection(db, 'storePrivatePosItems'), where('workspaceId', '==', workspaceId)))).docs.map(doc => ({id: doc.id, ...doc.data()})) as Array<{id: string; name: string; unitPrice: number; notes: string}>;
  },
  subscribePendingManualOrders(storeId: string, workspaceId: string, onData: (orders: StoreOrder[]) => void, onError: (error: Error) => void, includePaid = false) {
    if (!db || !storeId || !workspaceId) return () => undefined;
    return onSnapshot(query(collection(db, 'storeOrders'), where('storeId','==',storeId), where('workspaceId','==',workspaceId), where('fulfilmentStatus','in',ACTIVE_FULFILMENT_STATUSES), orderBy('createdAt','desc')), snapshot => onData(snapshot.docs.map(normalizeOrder).filter(order => !order.deletedAt).filter(order => order.manualOrder && (order.payment.status === 'pending' || (order.weeklyDayPos && order.weeklyPosLink && order.payment.status !== 'paid') || (includePaid && order.payment.status === 'paid')))), onError);
  },
  async createExternalPosOrder(order: Record<string, unknown>) {
    if (!functions) throw new Error('Store ordering is unavailable.');
    const create = httpsCallable<{ order: Record<string, unknown> }, { orderId: string; orderNumber?: string; duplicate: boolean; historical?: boolean }>(functions, 'createStoreExternalPosOrder');
    return (await create({ order })).data;
  },
  async getOrder(orderId: string): Promise<StoreOrder | null> {
    if (!db || !orderId) return null;
    const snapshot = await getDoc(doc(db, 'storeOrders', orderId));
    return snapshot.exists() ? normalizeOrder(snapshot as QueryDocumentSnapshot<DocumentData>) : null;
  },
  subscribePosOrders(
    storeId: string,
    workspaceId: string,
    onData: (orders: StoreOrder[], addedNewOrderIds: string[]) => void,
    onError: (error: Error) => void
  ) {
    if (!db || !storeId || !workspaceId) {
      onData([], []);
      return () => undefined;
    }
    const knownOperationalOrderIds = new Set<string>();
    let hasServerSnapshot = false;
    return onSnapshot(
      query(
        collection(db, 'storeOrders'),
        where('storeId', '==', storeId),
        where('workspaceId', '==', workspaceId),
        where('fulfilmentStatus', 'in', ACTIVE_FULFILMENT_STATUSES),
        orderBy('createdAt', 'desc')
      ),
      { includeMetadataChanges: true },
      snapshot => {
        const orders = snapshot.docs.map(normalizeOrder).filter(order => !order.deletedAt);
        const operationalOrders = orders.filter(isOrderOperationallyEligible);
        const unresolvedGroupIds = new Set(orders
          .filter(order => order.groupOrder?.id
            && order.fulfilmentStatus !== 'Completed'
            && order.fulfilmentStatus !== 'Cancelled')
          .map(order => order.groupOrder?.id || ''));
        const kitchenOrders = orders.filter(order => (
          (operationalOrders.includes(order) && Boolean(toActivePosStatus(order.fulfilmentStatus)))
          || Boolean(order.groupOrder?.id && unresolvedGroupIds.has(order.groupOrder.id))
        ));
        const addedNewOrderIds = operationalOrders
          .filter(order => hasServerSnapshot && !snapshot.metadata.fromCache
            && order.fulfilmentStatus === 'New' && !knownOperationalOrderIds.has(order.id))
          .map(order => order.id);
        // Keep IDs after they leave the active query: reconnects/status changes
        // must not replay an alert. Initial cache/server hydration stays silent.
        if (!snapshot.metadata.fromCache) {
          for (const order of operationalOrders) knownOperationalOrderIds.add(order.id);
          hasServerSnapshot = true;
        }
        onData(kitchenOrders, addedNewOrderIds);
      },
      error => onError(error)
    );
  },

  subscribeOperationalOrders(
    storeId: string,
    workspaceId: string,
    onData: (orders: StoreOrder[]) => void,
    onError: (error: Error) => void
  ) {
    if (!db || !storeId || !workspaceId) {
      onData([]);
      return () => undefined;
    }
    return onSnapshot(
      query(
        collection(db, 'storeOrders'),
        where('storeId', '==', storeId),
        where('workspaceId', '==', workspaceId),
        where('fulfilmentStatus', 'in', ACTIVE_FULFILMENT_STATUSES),
        orderBy('createdAt', 'desc')
      ),
      snapshot => onData(snapshot.docs.map(normalizeOrder).filter(order => !order.deletedAt)),
      error => onError(error)
    );
  },

  async getTerminalOrderHistoryPage(
    storeId: string,
    workspaceId: string,
    cursor: StoreOrderHistoryCursor | null = null
  ): Promise<StoreOrderHistoryPage> {
    if (!db || !storeId || !workspaceId) return { orders: [], cursor: null, hasMore: false };
    const snapshot = await getDocs(query(
      collection(db, 'storeOrders'),
      where('storeId', '==', storeId),
      where('workspaceId', '==', workspaceId),
      where('fulfilmentStatus', 'in', TERMINAL_FULFILMENT_STATUSES),
      orderBy('createdAt', 'desc'),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(STORE_ORDER_HISTORY_PAGE_SIZE + 1)
    ));
    const hasMore = snapshot.docs.length > STORE_ORDER_HISTORY_PAGE_SIZE;
    const pageDocuments = snapshot.docs.slice(0, STORE_ORDER_HISTORY_PAGE_SIZE);
    return {
      orders: pageDocuments.map(normalizeOrder).filter(order => !order.deletedAt),
      cursor: hasMore ? pageDocuments.at(-1) || null : null,
      hasMore
    };
  },

  async getOrdersForBusinessDate(
    storeId: string,
    workspaceId: string,
    start: Date,
    end: Date
  ): Promise<StoreOrder[]> {
    if (!db || !storeId || !workspaceId) return [];
    const baseConstraints = [
      where('storeId', '==', storeId),
      where('workspaceId', '==', workspaceId)
    ] as const;
    const [canonicalSnapshot, legacySnapshot] = await Promise.all([
      getDocs(query(
        collection(db, 'storeOrders'),
        ...baseConstraints,
        where('createdAt', '>=', Timestamp.fromDate(start)),
        where('createdAt', '<', Timestamp.fromDate(end)),
        orderBy('createdAt', 'desc'),
        limit(STORE_ORDER_DATE_QUERY_LIMIT)
      )),
      getDocs(query(
        collection(db, 'storeOrders'),
        ...baseConstraints,
        where('createdAt', '>=', start.toISOString()),
        where('createdAt', '<', end.toISOString()),
        orderBy('createdAt', 'desc'),
        limit(STORE_ORDER_DATE_QUERY_LIMIT)
      ))
    ]);
    const ordersById = new Map(
      [...canonicalSnapshot.docs, ...legacySnapshot.docs]
        .map(snapshot => [snapshot.id, normalizeOrder(snapshot)] as const)
    );
    return [...ordersById.values()].filter(order => !order.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getCompletedOrdersForBusinessDate(
    storeId: string,
    workspaceId: string,
    start: Date,
    end: Date
  ): Promise<StoreOrder[]> {
    if (!db || !storeId || !workspaceId) return [];
    const baseConstraints = [
      where('storeId', '==', storeId),
      where('workspaceId', '==', workspaceId),
      where('fulfilmentStatus', '==', 'Completed')
    ] as const;
    const [canonicalSnapshot, legacySnapshot] = await Promise.all([
      getDocs(query(
        collection(db, 'storeOrders'),
        ...baseConstraints,
        where('completedAt', '>=', Timestamp.fromDate(start)),
        where('completedAt', '<', Timestamp.fromDate(end)),
        orderBy('completedAt', 'desc'),
        limit(STORE_ORDER_DATE_QUERY_LIMIT)
      )),
      getDocs(query(
        collection(db, 'storeOrders'),
        ...baseConstraints,
        where('completedAt', '>=', start.toISOString()),
        where('completedAt', '<', end.toISOString()),
        orderBy('completedAt', 'desc'),
        limit(STORE_ORDER_DATE_QUERY_LIMIT)
      ))
    ]);
    const ordersById = new Map(
      [...canonicalSnapshot.docs, ...legacySnapshot.docs]
        .map(snapshot => [snapshot.id, normalizeOrder(snapshot)] as const)
    );
    return [...ordersById.values()].filter(order => !order.deletedAt).sort((a, b) => (
      getOrderCompletionTimestamp(b).localeCompare(getOrderCompletionTimestamp(a))
    ));
  },

  async listWorkspaceOrdersForBusiness(workspaceId: string): Promise<StoreOrder[]> {
    if (!db || !workspaceId) return [];
    // Child completion timestamps are stored under dynamic fulfilment IDs.
    const snapshot = await getDocs(query(
      collection(db, 'storeOrders'),
      where('workspaceId', '==', workspaceId)
    ));
    return snapshot.docs.map(normalizeOrder);
  },

  subscribeTimeline(
    workspaceId: string,
    orderId: string,
    onData: (events: StoreOrderTimelineEvent[]) => void,
    onError: (error: Error) => void
  ) {
    if (!db || !workspaceId || !orderId) {
      onData([]);
      return () => undefined;
    }
    return onSnapshot(
      query(
        collection(db, 'storeOrderTimeline'),
        where('workspaceId', '==', workspaceId),
        where('orderId', '==', orderId)
      ),
      snapshot => onData(snapshot.docs.map((documentSnapshot): StoreOrderTimelineEvent => {
        const data = documentSnapshot.data() as Record<string, unknown>;
        return {
          id: documentSnapshot.id,
          orderId: readString(data.orderId),
          workspaceId: readString(data.workspaceId),
          storeId: readString(data.storeId),
          type: data.type === 'payment_received' ? 'payment_received' : data.type === 'payment_review' ? 'payment_review' : 'fulfilment_status',
          label: readString(data.label),
          previousStatus: readString(data.previousStatus),
          newStatus: readString(data.newStatus, 'Paid') as StoreOrderTimelineEvent['newStatus'],
          actingUserId: readString(data.actingUserId),
          createdAt: readTimestamp(data.createdAt)
        };
      }).sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
      error => onError(error)
    );
  },

  subscribeNotifications(
    storeId: string,
    workspaceId: string,
    onData: (notifications: StoreNotification[]) => void,
    onError: (error: Error) => void
  ) {
    if (!db || !storeId || !workspaceId) {
      onData([]);
      return () => undefined;
    }
    return onSnapshot(
      query(
        collection(db, 'storeNotifications'),
        where('storeId', '==', storeId),
        where('workspaceId', '==', workspaceId),
        orderBy('createdAt', 'desc'),
        limit(50)
      ),
      snapshot => onData(snapshot.docs.map((documentSnapshot): StoreNotification => {
        const data = documentSnapshot.data() as Record<string, unknown>;
        const rawType = readString(data.type);
        const type: StoreNotification['type'] = rawType === 'payment_verification_required'
          ? 'payment_submitted'
          : rawType === 'new_paid_order'
            ? 'new_order'
            : ['new_order', 'payment_submitted', 'payment_approved', 'payment_rejected', 'order_ready'].includes(rawType)
              ? rawType as StoreNotification['type']
              : 'new_order';
        return {
          id: documentSnapshot.id,
          workspaceId: readString(data.workspaceId),
          storeId: readString(data.storeId),
          orderId: readString(data.orderId),
          ...(data.manualOrder ? { manualOrder: data.manualOrder as StoreOrder['manualOrder'] } : {}),
    orderNumber: readString(data.orderNumber),
          type,
          title: readString(data.title, 'New paid order'),
          message: readString(data.message),
          readAt: readTimestamp(data.readAt),
          createdAt: readTimestamp(data.createdAt)
        };
      })),
      error => onError(error)
    );
  },

  async markNotificationRead(notificationId: string) {
    if (!db || !notificationId) return;
    await updateDoc(doc(db, 'storeNotifications', notificationId), {
      readAt: serverTimestamp()
    });
  },

  async updateFulfilment(
    orderId: string,
    nextStatus: StoreFulfilmentStatus,
    cancellationReason = '',
    weeklyDay?: string,
    fulfilmentId?: string
  ) {
    if (!functions) throw new Error('Order updates are temporarily unavailable.');
    const updateStatus = httpsCallable<
      { orderId: string; nextStatus: StoreFulfilmentStatus; cancellationReason?: string; weeklyDay?: string; fulfilmentId?: string },
      { orderId: string; previousStatus: string; fulfilmentStatus: StoreFulfilmentStatus; cancellationReason: string }
    >(functions, 'updateStoreOrderStatus');
    return (await updateStatus({
      orderId,
      nextStatus,
      ...(cancellationReason ? { cancellationReason } : {}),
      ...(weeklyDay ? { weeklyDay } : {}),
      ...(fulfilmentId ? { fulfilmentId } : {})
    })).data;
  },

  async updateGroupFulfilment(
    groupId: string,
    action: 'start_preparing' | 'mark_ready' | 'complete'
  ) {
    if (!functions) throw new Error('Group updates are temporarily unavailable.');
    const updateGroupStatus = httpsCallable<
      { groupId: string; action: 'start_preparing' | 'mark_ready' | 'complete' },
      { groupId: string; action: string; fulfilmentStatus: StoreFulfilmentStatus; transitionedOrderCount: number }
    >(functions, 'updateStoreGroupOrderBatchStatus');
    return (await updateGroupStatus({ groupId, action })).data;
  },

  async reviewManualPayment(orderId: string, decision: 'approve' | 'reject') {
    if (!functions) throw new Error('Payment review is temporarily unavailable.');
    const review = httpsCallable(functions, 'reviewStoreManualPayment');
    await review({ orderId, decision });
  },

  async openReceipt(receiptPath: string) {
    if (!storage || !receiptPath) throw new Error('No receipt is available.');
    const blob = await getBlob(ref(storage, receiptPath));
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
};

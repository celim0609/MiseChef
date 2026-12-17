import React from 'react';
import type { StoreOrder } from './types';
import { resolveDeliveryDispatchData, deliveryBlockedMessage, canonicalFulfilmentMethod } from '../../../functions/storeFulfilmentCanonical.js';

export default function DeliveryDispatchAction({ order, fulfilmentId, isUpdating, onDispatch }: { order: StoreOrder; fulfilmentId: string; isUpdating: boolean; onDispatch: (orderId: string, fulfilmentId: string) => void }) {
  const day = order.fulfilments?.find(day => day.id === fulfilmentId);
  if (!day || canonicalFulfilmentMethod(order, day) !== 'delivery' || day.deliveryArrangement === 'customer' || order.delivery?.arrangedExternally === true || order.payment.status !== 'paid' || ['Completed', 'Cancelled'].includes(order.fulfilmentStatus) || order.fulfilmentCompletion?.[day.id]) return null;
  const operation = order.fulfilmentOperations?.[day.id];
  const status = operation?.dispatch?.status || 'not_requested';
  if (!['not_requested', 'failed'].includes(status)) return null;
  const configuredPickup = day.deliveryArrangement==='store' && (!order.delivery || !('pickup' in order.delivery));
  const issues = resolveDeliveryDispatchData(order, day).issues.filter(issue=>!configuredPickup || !(issue.field==='serviceType'||issue.field.startsWith('sender.')));
  const ready = operation?.kitchenStatus === 'Ready';
  const reason = issues.length ? deliveryBlockedMessage(issues) : !ready ? 'Mark this paid delivery day Ready in Orders or POS to start dispatch. Request Lalamove is available for safe manual dispatch or retry.' : 'Review a quotation for this day. Only Confirm Lalamove booking submits the booking.';
  const reasonId = `dispatch-reason-${day.id}`;
  return <div className="mt-2"><button type="button" disabled={isUpdating || !ready || issues.length > 0} aria-describedby={reasonId} onClick={() => onDispatch(order.id, day.id)} className="m-2 rounded-full bg-primary px-4 py-2 text-on-primary disabled:opacity-50">Request Lalamove</button><p id={reasonId} role={issues.length ? 'alert' : 'status'}>{reason}</p></div>;
}

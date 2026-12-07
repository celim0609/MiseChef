import { HttpsError } from 'firebase-functions/v2/https';
// Versioned server identity. Exact item times are metadata, never a trip key.
import { createHash } from 'node:crypto';
export const DELIVERY_TRIP_VERSION = 1;
export const normalizeDeliveryAddress = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
export function deliveryTripIdentity({ date, destination, deliverySession }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpsError('failed-precondition', 'Choose a valid local delivery date.');
  if (deliverySession !== undefined && (typeof deliverySession !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(deliverySession))) throw new HttpsError('failed-precondition', 'Choose a valid explicit delivery session.');
  const address = normalizeDeliveryAddress(destination?.formattedAddress || destination?.address);
  if (!address) throw new HttpsError('failed-precondition', 'Enter the delivery address.');
  // Normalize the complete address, including unit. Unverified Places aliases or
  // item timestamps must not manufacture extra trips for the same destination.
  return `trip_v1_${createHash('sha256').update(JSON.stringify([date, address, deliverySession ? ['explicit',deliverySession] : ['default']])).digest('hex').slice(0,32)}`;
}
export function mergeDeliveryTripTime(entry, time, session, explicitTime = false) {
  const times = [...new Set([...(entry.requestedTimes || [entry.time]), time])].sort();
  if (times.length > 1) {
    const minutes = t => Number(t.slice(0,2))*60+Number(t.slice(3));
    if (session || explicitTime || entry.requestedTimeExplicit || minutes(times.at(-1))-minutes(times[0]) > 1) throw new HttpsError('failed-precondition', 'Different requested times need review. Choose a common delivery time or explicitly request separate delivery sessions.');
  }
  entry.requestedTimeExplicit = Boolean(entry.requestedTimeExplicit || explicitTime);
  entry.requestedTimes = times;
  entry.time = times[0];
}

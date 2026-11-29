import { HttpsError } from 'firebase-functions/v2/https';
import { createHash } from 'node:crypto';
import { deliveryDistanceKm } from './storeDeliveryPricing.js';
import { assertDeliveryDistance } from './storeDelivery.js';
const fail = message => { throw new HttpsError('failed-precondition', message); };
export const plannerLocation = (store, destination) => {
  let kitchenDistanceKm;
  try { kitchenDistanceKm = deliveryDistanceKm(store.delivery?.pickup, destination); }
  catch { throw new HttpsError('invalid-argument', 'Invalid kitchen or destination coordinates. Select a mapped address or review the Store kitchen pin.'); }
  assertDeliveryDistance(store.delivery, store.delivery.pickup, destination);
  return { address: destination.address || destination.formattedAddress, latitude: Number(destination.latitude), longitude: Number(destination.longitude), kitchenDistanceKm,
    coverageNotice: 'Coordinates and Store distance checked. Lalamove confirms route coverage when quoting.' };
};
// City Info contains vehicle metadata, not geographical coverage boundaries.
// Never infer a service polygon from a city label or a distance heuristic.
export const validatePlannerCoverage = async (store, pickup, destinations, provider) => {
  for (const d of destinations) plannerLocation(store, d);
  const cities = await provider.getCityInfo('MY');
  if (!Array.isArray(cities) || !cities.length) fail('Lalamove coverage metadata is unavailable. Retry before requesting quotations.');
  if (!cities.some(city => city.services?.some(service => service.key === store.delivery.serviceType)))
    fail('The configured vehicle is not listed by Lalamove for Malaysia. Review the Store service type before requesting a quotation.');
};
const rejected = new Map();
const key = request => createHash('sha256').update(JSON.stringify([request.market, request.data.serviceType, request.data.stops?.map(s => s.coordinates)])).digest('hex');
export const plannerQuotationProvider = provider => ({
  environment: provider.environment,
  async getCityInfo(market) {
    try { return await provider.getCityInfo(market); }
    catch (error) { throw new HttpsError(error.code === 'failed-precondition' ? 'failed-precondition' : 'unavailable', 'Lalamove vehicle/coverage metadata could not be checked. Review Sandbox configuration or retry. No booking was requested.', { operation: 'quotation', requestId: error.details?.requestId || null }); }
  },
  async createQuote(request) {
    const fingerprint = key(request);
    const until = rejected.get(fingerprint);
    if (until && until > Date.now()) fail('Lalamove recently rejected this route as outside its service area. Select a different mapped destination; retry after five minutes if coverage has changed.');
    try { return await provider.createQuote(request); }
    catch (error) {
      if (error.details?.providerCode === 'ERR_OUT_OF_SERVICE_AREA') {
        if (rejected.size >= 200) rejected.clear();
        rejected.set(fingerprint, Date.now() + 300000);
      }
      // Shape/precision only: no coordinates, addresses, contacts, tokens or raw
      // provider text are retained in application logs.
      console.warn(JSON.stringify({ event: 'smart_delivery_quotation_rejected', operation: 'quotation', market: request.market,
        serviceType: request.data.serviceType, scheduled: Boolean(request.data.scheduleAt), optimized: request.data.isRouteOptimized === true,
        stops: request.data.stops.map((s, index) => ({ index, latitudeDecimals: String(s.coordinates.lat).split('.')[1]?.length || 0, longitudeDecimals: String(s.coordinates.lng).split('.')[1]?.length || 0 })),
        status: error.status || null, providerCode: error.details?.providerCode || null, fields: error.details?.fields || [], requestId: error.details?.requestId || null }));
      throw error;
    }
  }
});

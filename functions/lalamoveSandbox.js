import { HttpsError } from 'firebase-functions/v2/https';
import { createHmac, randomUUID } from 'node:crypto';

// Hosts are deliberately fixed here. Neither Store data nor a browser request
// can select a Lalamove host.
export const LALAMOVE_ENVIRONMENTS = Object.freeze({
  sandbox: Object.freeze({ host: 'https://rest.sandbox.lalamove.com' }),
  production: Object.freeze({ host: 'https://rest.lalamove.com' })
});
const PROJECT_ENVIRONMENTS = Object.freeze({
  'misechef-beta-fa4bf': 'sandbox',
  'misechef-fa4bf': 'production'
});
const VERSIONED_PATH = '/v3';
const text = value => typeof value === 'string' ? value.trim() : '';

export const resolveLalamoveEnvironment = projectId => {
  const environment = PROJECT_ENVIRONMENTS[text(projectId)];
  if (!environment) throw new Error('Lalamove is not configured for this Firebase project.');
  return environment;
};

const signedRequest = async ({ host, apiKey, apiSecret, method, path, market, body }) => {
  const serialized = body ? JSON.stringify(body) : '';
  const timestamp = Date.now().toString();
  const source = `${timestamp}\r\n${method}\r\n${path}\r\n\r\n${serialized}`;
  const signature = createHmac('sha256', apiSecret).update(source).digest('hex');
  let response;
  const clientRequestId = randomUUID();
  const quotation = path === `${VERSIONED_PATH}/quotations` || path.startsWith(`${VERSIONED_PATH}/quotations/`);
  try { response = await fetch(`${host}${path}`, {
    signal: AbortSignal.timeout(15_000),
    method,
    headers: {
      Authorization: `hmac ${apiKey}:${timestamp}:${signature}`,
      'Content-Type': 'application/json',
      Market: market,
      'Request-ID': clientRequestId
    },
    ...(body ? { body: serialized } : {})
  }); } catch { const error = new HttpsError('unavailable', quotation ? 'Lalamove quotation timed out. Retry the quotation; no booking was requested.' : 'Delivery provider did not respond. Refresh the quote; check existing dispatch status before requesting a replacement.', { requestId: clientRequestId }); error.requestId = clientRequestId; throw error; }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const providerCode = text(payload?.errors?.[0]?.id) || text(payload?.message);
    const messages = {
      ERR_INSUFFICIENT_CREDIT: 'Lalamove rejected the booking because the merchant wallet has insufficient credit. Top up the correct Lalamove account, then request and confirm a new quotation.',
      ERR_INVALID_QUOTATION_ID: 'Lalamove quotation expired or is no longer valid. Request and review a new quotation.',
      ERR_MISSING_FIELD: 'Lalamove rejected a missing required booking field. Check the quotation stop IDs, sender and recipient contacts. No replacement is submitted automatically.',
      ERR_INVALID_FIELD: 'Lalamove rejected a booking field format. Check map coordinates, service type, quotation stop IDs and contact phone country codes.',
      ERR_OUT_OF_SERVICE_AREA: 'Lalamove does not serve this route. Choose another delivery location.',
      ERR_INVALID_SERVICE_TYPE: 'The Store delivery vehicle is unavailable for this route. Ask the Store to review its Lalamove service type.',
      ERR_INVALID_SCHEDULE_TIME: 'The delivery time is unavailable. Choose a future delivery time.',
      ERR_INVALID_PHONE_NUMBER: 'Check the sender and recipient phone numbers, including country codes.'
    };
    if (quotation) Object.assign(messages, {
      ERR_MISSING_FIELD: 'Lalamove quotation is missing a required route field. Reselect the mapped address and review vehicle and pickup time. No booking was requested.',
      ERR_INVALID_FIELD: 'Lalamove rejected the quotation coordinates or request format. Reselect the mapped address; if it persists, report the reference below.',
      ERR_INVALID_SERVICE_TYPE: 'The configured vehicle is unavailable for this quotation route. Review the Store vehicle or select a supported destination.',
      ERR_OUT_OF_SERVICE_AREA: 'Lalamove cannot quote this kitchen-to-destination route: it is outside provider service coverage. Select a supported destination near the kitchen or review Store delivery settings.',
      ERR_INVALID_PHONE_NUMBER: 'Lalamove returned an unexpected quotation validation error. No contacts or booking were submitted. Report the reference below.',
      ERR_INSUFFICIENT_CREDIT: 'Lalamove could not provide a quotation for this account. Review its Sandbox configuration; no booking was requested.'
    });
    const code = response.status === 401 || response.status === 403 ? 'failed-precondition' : response.status === 429 || response.status >= 500 ? 'unavailable' : 'invalid-argument';
    const message = response.status === 401 || response.status === 403
      ? 'Lalamove authentication failed. The Store must check its delivery credentials for this environment.'
      : messages[providerCode] || (quotation ? (code === 'unavailable' ? 'Lalamove quotation service is temporarily unavailable. Retry later; no booking was requested.' : 'Lalamove rejected this quotation. Review the mapped route, vehicle and pickup time.') : (code === 'unavailable' ? 'Lalamove is temporarily unavailable. Please try again later.' : 'Lalamove rejected the delivery request. Review the route, service and schedule.'));
    const allowedFields = ['quotationId', 'sender.stopId', 'sender.name', 'sender.phone', 'recipients[0].stopId', 'recipients[0].name', 'recipients[0].phone', 'serviceType', 'scheduleAt', 'stops[0].coordinates.lat', 'stops[0].coordinates.lng', 'stops[1].coordinates.lat', 'stops[1].coordinates.lng'];
    const diagnostic = JSON.stringify([payload.errors || [], payload.detail || '']);
    const normalized = diagnostic.replaceAll('/', '.').replace(/\.(\d+)\./g, '[$1].');
    const quoteFields = ['serviceType', 'scheduleAt', 'language', ...Array.from({length:16}, (_,i) => [`stops[${i}].coordinates.lat`, `stops[${i}].coordinates.lng`, `stops[${i}].address`]).flat()];
    const fields = (quotation ? quoteFields : allowedFields).filter(field => diagnostic.includes(field) || normalized.includes(field));
    const requestId = text(payload?.meta?.requestId) || text(payload?.requestId) || text(response.headers.get('Request-ID')) || clientRequestId;
    const error = new HttpsError(code, `${message}${fields.length ? ` Fields: ${fields.join(', ')}.` : ''}`, { providerCode, fields, requestId, ...(quotation ? { operation: 'quotation' } : {}) });
    error.status = response.status;
    error.requestId = requestId;
    throw error;
  }
  return payload.data;
};

export const createLalamoveProvider = ({ environment, apiKey, apiSecret }) => {
  const config = LALAMOVE_ENVIRONMENTS[environment];
  if (!config) throw new Error('Lalamove environment is not configured.');
  if (!text(apiKey) || !text(apiSecret)) throw new Error(`Lalamove ${environment} is not configured.`);
  const request = ({ method, path, market, body }) => signedRequest({ host: config.host, apiKey, apiSecret, method, path, market, body });
  return {
    environment,
    getCityInfo: market => request({ method: 'GET', path: `${VERSIONED_PATH}/cities`, market }),
    createQuote: ({ market, data }) => request({ method: 'POST', path: `${VERSIONED_PATH}/quotations`, market, body: { data } }),
    retrieveQuote: ({ market, quotationId }) => request({ method: 'GET', path: `${VERSIONED_PATH}/quotations/${encodeURIComponent(quotationId)}`, market }),
    createOrder: ({ market, data }) => request({ method: 'POST', path: `${VERSIONED_PATH}/orders`, market, body: { data } }),
    retrieveOrder: ({ market, orderId }) => request({ method: 'GET', path: `${VERSIONED_PATH}/orders/${encodeURIComponent(orderId)}`, market }),
    retrieveDriver: ({ market, orderId, driverId }) => request({ method: 'GET', path: `${VERSIONED_PATH}/orders/${encodeURIComponent(orderId)}/drivers/${encodeURIComponent(driverId)}`, market }),
    cancelOrder: ({ market, orderId }) => request({ method: 'DELETE', path: `${VERSIONED_PATH}/orders/${encodeURIComponent(orderId)}`, market })
  };
};

// Retained for compatibility with the existing Sandbox-focused unit tests and
// external callers. Runtime Functions use createLalamoveProvider instead.
export const createLalamoveSandboxProvider = credentials => createLalamoveProvider({ environment: 'sandbox', ...credentials });

// Only an actual structured non-retryable provider response proves rejection.
// Timeouts, transport errors, 429s and 5xx remain uncertain after submission.
export const isConfirmedProviderRejection = error => [400, 401, 402, 403, 422].includes(error?.status)
  && ['ERR_INVALID_QUOTATION_ID', 'ERR_INSUFFICIENT_CREDIT', 'ERR_MISSING_FIELD', 'ERR_INVALID_FIELD', 'ERR_INVALID_PHONE_NUMBER', 'ERR_INVALID_SERVICE_TYPE', 'ERR_INVALID_SCHEDULE_TIME', 'ERR_OUT_OF_SERVICE_AREA'].includes(error?.details?.providerCode);

import { PAYMENT_STATUS, readString } from '../storePaymentsCore.js';
import { CurlecOrderCreationError, CurlecPaymentLookupError } from './curlecStandardCheckout.js';
import { annotateCurlecLinkError, curlecBodyCategory, curlecTransportCategory, preserveCurlecLinkFailures } from '../curlecLinkDiagnostics.js';
import { createHash } from 'node:crypto';
import { classifyCurlecAttemptObservation, curlecAttemptReference } from '../curlecAttemptSafety.js';

export const CURLEC_PAYMENT_LINK_MODE = 'payment_link';
const API_URL = 'https://api.razorpay.com/v1/payment_links';
const authorizationHeader = (keyId, keySecret) => `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
const paymentLinkReferenceId = order => `mc_${readString(order.id)}`;
export const weeklyPosCurlecReference = curlecAttemptReference;
const weeklyPosLinkMatches = (link, order, attempt) => /^plink_[A-Za-z0-9]+$/.test(readString(link?.id))
  && link.reference_id === weeklyPosCurlecReference(attempt.id)
  && link.notes?.misechefOrderId === order.id
  && link.notes?.misechefWeeklyPosAttemptId === attempt.id
  && String(link.notes?.misechefOrderRevision) === String(attempt.revision)
  && link.accept_partial === false && Number(link.expire_by) === attempt.expiresAt
  && Number(link.amount) === order.payment.amountMinor && readString(link.currency).toUpperCase() === order.currency;
const weeklyPosCheckout = link => {
  let url;
  try { url = new URL(readString(link.short_url)); } catch { throw new CurlecPaymentLookupError(); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port
    || !['rzp.io', 'rzp.in', 'razorpay.com', 'curlec.com'].some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`)))
    throw new CurlecPaymentLookupError();
  return { providerPaymentId: link.id, checkout: { type: 'curlec_payment_link', redirectUrl: url.toString() } };
};
const weeklyPosPaymentProof = link => ({
  weeklyPosAttemptId: readString(link.notes?.misechefWeeklyPosAttemptId),
  weeklyPosRevision: Number(link.notes?.misechefOrderRevision),
  weeklyPosReference: readString(link.reference_id),
  weeklyPosExpiresAt: Number(link.expire_by),
});

const normalizeCurlecContact = phone => {
  const contact = readString(phone);
  if (/^\+60\d+$/.test(contact)) return contact;
  if (/^60\d+$/.test(contact)) return `+${contact}`;
  if (/^0\d+$/.test(contact)) return `+60${contact.slice(1)}`;
  return contact;
};
const paymentLinkCallbackUrl = ({ returnUrl, checkoutAccessToken }) => {
  const url = new URL(returnUrl);
  // Curlec appends razorpay_payment_link_id and its signature. MiseChef uses
  // that Link ID only to read its order; the signed webhook remains payment truth.
  url.searchParams.set('payment_provider', 'curlec');
  url.searchParams.set('payment_access_token', checkoutAccessToken);
  return url.toString();
};

export const createCurlecPaymentLinkAdapter = (keyId, keySecret, { fetchImpl = fetch } = {}) => {
  if (!readString(keyId) || !readString(keySecret)) throw new Error('Curlec is not configured.');
  const lookupStatuses = new WeakMap();
  const readWeeklyPos = async (suffix, options = {}) => {
    let response;
    try {
      response = await fetchImpl(`${API_URL}${suffix}`, {
        ...options, signal: AbortSignal.timeout(8000), headers: { authorization: authorizationHeader(keyId, keySecret) },
      });
    } catch (error) {
      throw annotateCurlecLinkError(error, { category: curlecTransportCategory(error) });
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw annotateCurlecLinkError(new CurlecPaymentLookupError(), {
        category: 'provider_http_rejection', httpStatus: response.status, providerCode: body?.error?.code,
      });
    }
    try {
      const body = await response.json();
      if (body && typeof body === 'object') lookupStatuses.set(body, response.status);
      return body;
    }
    catch (error) { throw annotateCurlecLinkError(error, { category: curlecBodyCategory(error), httpStatus: response.status }); }
  };
  return {
    provider: 'curlec', mode: CURLEC_PAYMENT_LINK_MODE, requiresSellingWorkspace: true,
    curlecMerchantFingerprint: createHash('sha256').update(keyId).digest('hex'),
    curlecVerificationEnvironment: /^rzp_test_[A-Za-z0-9]+$/.test(keyId) ? 'test'
      : /^rzp_live_[A-Za-z0-9]+$/.test(keyId) ? 'live' : 'unknown',
    promotionCodeLifecycle: true,
    async inspectWeeklyPosAttempt({ orderId, attempt, providerPaymentId = attempt.providerPaymentId }) {
      const unknown = reason => ({ outcome: 'ambiguous', reason, successorAllowed: false });
      const environment = attempt.curlecEnvironment ?? (attempt.providerPaymentId ? 'live' : 'unknown');
      if (attempt.provider !== 'curlec' || attempt.mode !== 'payment_link' || attempt.orderId !== orderId
        || !/^[a-f0-9]{64}$/.test(attempt.id || '')
        || environment !== this.curlecVerificationEnvironment
        || attempt.merchantFingerprint !== this.curlecMerchantFingerprint)
        return unknown('saved_merchant_or_mode_mismatch');
      try {
        let link;
        if (providerPaymentId) {
          if (!/^plink_[A-Za-z0-9]+$/.test(providerPaymentId)) return unknown('invalid_provider_reference');
          link = await readWeeklyPos(`/${providerPaymentId}`);
        } else {
          const result = await readWeeklyPos(`?reference_id=${weeklyPosCurlecReference(attempt.id)}`);
          if (!Array.isArray(result?.payment_links)) return unknown('malformed_lookup');
          if (!result.payment_links.length) return classifyCurlecAttemptObservation({ link: null });
          if (result.payment_links.length !== 1) return unknown('non_unique_lookup');
          link = result.payment_links[0];
        }
        let payment;
        const preliminary = classifyCurlecAttemptObservation({ link, attempt, orderId, providerPaymentId });
        if (preliminary.reason === 'capture_not_fully_verified' && link.status === 'paid') {
          const captures = (Array.isArray(link.payments) ? link.payments : []).filter(p => p.status === 'captured');
          if (captures.length === 1 && /^pay_[A-Za-z0-9]+$/.test(captures[0].payment_id || '')) {
            const response = await fetchImpl(`https://api.razorpay.com/v1/payments/${captures[0].payment_id}`, {
              method: 'GET', signal: AbortSignal.timeout(8000), headers: { authorization: authorizationHeader(keyId, keySecret) },
            });
            if (!response.ok) return unknown('capture_lookup_unavailable');
            payment = await response.json();
          }
        }
        return classifyCurlecAttemptObservation({ link, payment, attempt, orderId, providerPaymentId });
      } catch { return unknown('provider_lookup_unavailable'); }
    },
    async expirePromotionPayment({order}) {
      let id=readString(order.payment.providerPaymentId);
      if(!id) {
        const response=await fetchImpl(`${API_URL}?reference_id=${encodeURIComponent(paymentLinkReferenceId(order))}`,{headers:{authorization:authorizationHeader(keyId,keySecret)}});
        const body=await response.json();
        if(!response.ok) throw new CurlecPaymentLookupError();
        const links=(body.payment_links || []).filter(link=>link.reference_id===paymentLinkReferenceId(order));
        if(links.length!==1) throw new Error('Ambiguous provider creation requires reconciliation.');
        id=links[0].id;
      }
      const read=async()=>{const response=await fetchImpl(`${API_URL}/${encodeURIComponent(id)}`,{headers:{authorization:authorizationHeader(keyId,keySecret)}});if(!response.ok) throw new CurlecPaymentLookupError();return response.json();};
      let link=await read();
      if(link.status==='created') {
        await fetchImpl(`${API_URL}/${encodeURIComponent(id)}/cancel`,{method:'POST',headers:{authorization:authorizationHeader(keyId,keySecret)}});
        link=await read();
      }
      if(link.id!==id || link.notes?.misechefOrderId!==order.id || Number(link.amount)!==order.payment.amountMinor || link.currency!==order.currency) throw new CurlecPaymentLookupError();
      if(link.status==='paid') return await this.retrieveVerifiedCapturedPayment({order:{...order,payment:{...order.payment,providerPaymentId:id}}});
      if(!['cancelled','expired'].includes(link.status) || Number(link.amount_paid)!==0) throw new Error('Payment is still pending.');
      return {providerPaymentId:id,orderId:order.id,amountMinor:order.payment.amountMinor,currency:order.currency,status:PAYMENT_STATUS.cancelled,promotionTerminal:true};
    },
    async findWeeklyPosPayment({ order, weeklyPosSession }) {
      const reference = weeklyPosCurlecReference(weeklyPosSession.id);
      const result = await readWeeklyPos(`?reference_id=${encodeURIComponent(reference)}`);
      if (!Array.isArray(result?.payment_links)) throw annotateCurlecLinkError(new CurlecPaymentLookupError(), {
        category: 'malformed_response', httpStatus: result && typeof result === 'object' ? lookupStatuses.get(result) : null,
      });
      const matches = result.payment_links.filter(link => link.reference_id === reference);
      if (!matches.length) {
        // A nonmatching row means the merchant API did not honor the filter.
        if (result.payment_links.length) throw annotateCurlecLinkError(new CurlecPaymentLookupError(), { category: 'validation_failure', httpStatus: lookupStatuses.get(result) });
        return null;
      }
      if (matches.length !== 1 || !weeklyPosLinkMatches(matches[0], order, weeklyPosSession))
        throw annotateCurlecLinkError(new CurlecPaymentLookupError(), { category: 'validation_failure', httpStatus: lookupStatuses.get(result) });
      try { return weeklyPosCheckout(matches[0]); }
      catch (error) { throw annotateCurlecLinkError(error, { category: 'validation_failure', httpStatus: lookupStatuses.get(result) }); }
    },
    async retrieveWeeklyPosPayment({ order, providerPaymentId, weeklyPosSession }) {
      const link = await readWeeklyPos(`/${encodeURIComponent(providerPaymentId)}`);
      if (link.id !== providerPaymentId || !weeklyPosLinkMatches(link, order, weeklyPosSession))
        throw new CurlecPaymentLookupError();
      const result = { providerPaymentId, orderId: order.id, amountMinor: order.payment.amountMinor, currency: order.currency };
      if (link.status === 'paid') {
        const captured = await this.retrieveVerifiedCapturedPayment({ order: {
          ...order, weeklyPosLink: { attemptId: weeklyPosSession.id, expiresAt: weeklyPosSession.expiresAt },
          payment: { ...order.payment, providerPaymentId },
        } });
        if (!captured) throw new CurlecPaymentLookupError();
        return captured;
      }
      if (['cancelled', 'expired'].includes(link.status) && link.amount_paid === 0 && (!Array.isArray(link.payments) || link.payments.length === 0))
        return { ...result, status: PAYMENT_STATUS.cancelled, promotionTerminal: true };
      if (link.status === 'created' && link.amount_paid === 0)
        return { ...result, status: PAYMENT_STATUS.pending, checkoutSessionStatus: 'open' };
      return { ...result, status: PAYMENT_STATUS.processing };
    },
    async cancelWeeklyPosPayment(providerPaymentId) {
      await readWeeklyPos(`/${encodeURIComponent(providerPaymentId)}/cancel`, { method: 'POST' });
    },
    async createPayment({ order, returnUrl, checkoutAccessToken, weeklyPosSession }) {
      const customerEmail = readString(order.customerEmail);
      if (weeklyPosSession && !/^\+60\d{8,11}$/.test(normalizeCurlecContact(order.phone))) throw new Error('A valid Malaysian customer contact is required for Curlec.');
      if (!customerEmail) throw new Error('A valid customer email is required for a Curlec Payment Link.');
      let response;
      try {
        response = await fetchImpl(API_URL, {
          method: 'POST',
          ...(weeklyPosSession ? { signal: AbortSignal.timeout(8000) } : {}),
          headers: { authorization: authorizationHeader(keyId, keySecret), 'content-type': 'application/json' },
          body: JSON.stringify({
            // Derived exclusively from the server-built order.
            amount: order.payment.amountMinor, currency: order.currency, accept_partial: false,
            ...(order.promotionCodeSnapshot ? {expire_by:Math.floor(Date.parse(order.promotionCodeSnapshot.reservationExpiresAt)/1000)} : {}),
            ...(weeklyPosSession ? { expire_by: weeklyPosSession.expiresAt } : {}),
            reference_id: weeklyPosSession ? weeklyPosCurlecReference(weeklyPosSession.id) : paymentLinkReferenceId(order), description: `Order ${order.orderNumber}`,
            customer: {
              name: readString(order.customerName),
              ...(!weeklyPosSession || readString(order.phone) ? { contact: normalizeCurlecContact(order.phone) } : {}),
              email: customerEmail
            },
            notify: { sms: false, email: false }, reminder_enable: false,
            callback_url: paymentLinkCallbackUrl({ returnUrl, checkoutAccessToken }), callback_method: 'get',
            notes: { misechefOrderId: order.id, misechefOrderNumber: order.orderNumber,
              ...(weeklyPosSession ? { misechefWeeklyPosAttemptId: weeklyPosSession.id, misechefOrderRevision: String(weeklyPosSession.revision) } : {}),
            },
            // Explicitly disable Card while retaining FPX and Wallets (including TNG).
            options: { checkout: { method: { fpx: true, card: false, wallet: true } } }
          })
        });
      } catch (cause) {
        throw annotateCurlecLinkError(preserveCurlecLinkFailures(new CurlecOrderCreationError(), cause), {
          category: curlecTransportCategory(cause),
        });
      }
      let bodyError;
      const paymentLink = await response.json().catch(error => { bodyError = error; return {}; });
      if (!response.ok || !readString(paymentLink?.id) || !readString(paymentLink?.short_url)) {
        const error=new CurlecOrderCreationError({ httpStatus: response.status, errorCode: paymentLink?.error?.code, errorDescription: paymentLink?.error?.description || paymentLink?.error?.message });
        const rejectionDescription = readString(paymentLink?.error?.description || paymentLink?.error?.message);
        error.promotionDefinitelyNotCreated = !bodyError && [400,401,403,422].includes(response.status)
          && Boolean(rejectionDescription) && !/reference|duplicate/i.test(rejectionDescription);
        if (bodyError) preserveCurlecLinkFailures(error, bodyError);
        throw annotateCurlecLinkError(error, {
          category: !response.ok ? 'provider_http_rejection' : bodyError ? curlecBodyCategory(bodyError) : 'malformed_response',
          httpStatus: response.status, providerCode: paymentLink?.error?.code,
        });
      }
      if (Number(paymentLink.amount) !== Number(order.payment.amountMinor) || readString(paymentLink.currency).toUpperCase() !== readString(order.currency)) throw annotateCurlecLinkError(new Error('Curlec payment link amount validation failed.'), { category: 'validation_failure', httpStatus: response.status });
      if (weeklyPosSession) {
        if (!weeklyPosLinkMatches(paymentLink, order, weeklyPosSession)) throw annotateCurlecLinkError(new CurlecPaymentLookupError(), { category: 'validation_failure', httpStatus: response.status });
        try { return weeklyPosCheckout(paymentLink); }
        catch (error) { throw annotateCurlecLinkError(error, { category: 'validation_failure', httpStatus: response.status }); }
      }
      return { providerPaymentId: paymentLink.id, checkout: { type: 'curlec_payment_link', redirectUrl: paymentLink.short_url } };
    },
    async retrievePayment(providerPaymentId, { db } = {}) {
      const snapshot = await db.collection('storeOrders').where('payment.providerPaymentId', '==', readString(providerPaymentId)).limit(1).get();
      const document = snapshot.docs[0];
      if (!document) throw new Error('The matching MiseChef order could not be found.');
      const order = document.data();
      return { providerPaymentId: readString(providerPaymentId), orderId: document.id, amountMinor: Number(order.payment?.amountMinor), currency: readString(order.currency), status: readString(order.payment?.status) || PAYMENT_STATUS.pending, providerStatus: readString(order.payment?.status), paymentMethod: readString(order.payment?.providerPaymentMethod), providerTransactionId: readString(order.payment?.providerTransactionId), failureCode: readString(order.payment?.failureCode) };
    },
    async retrieveVerifiedCapturedPayment({ order }) {
      const providerPaymentId = readString(order?.payment?.providerPaymentId);
      if (!providerPaymentId.startsWith('plink_')) throw new CurlecPaymentLookupError();
      let response;
      try {
        response = await fetchImpl(`${API_URL}/${encodeURIComponent(providerPaymentId)}`, {
          headers: { authorization: authorizationHeader(keyId, keySecret) },
          ...(order.weeklyPosLink ? { signal: AbortSignal.timeout(8000) } : {}),
        });
      } catch {
        throw new CurlecPaymentLookupError();
      }
      const paymentLink = await response.json().catch(() => ({}));
      if (!response.ok) throw new CurlecPaymentLookupError();
      const payments = Array.isArray(paymentLink?.payments) ? paymentLink.payments : [];
      const capturedPayments = payments.filter(payment => (
        readString(payment?.status) === 'captured'
        && Number(payment?.amount) === Number(order.payment?.amountMinor)
        && readString(payment?.payment_id)
      ));
      if (readString(paymentLink?.id) !== providerPaymentId
        || readString(paymentLink?.status) !== 'paid'
        || Number(paymentLink?.amount) !== Number(order.payment?.amountMinor)
        || Number(paymentLink?.amount_paid) !== Number(order.payment?.amountMinor)
        || readString(paymentLink?.currency).toUpperCase() !== readString(order.currency).toUpperCase()
        || readString(paymentLink?.notes?.misechefOrderId) !== readString(order.id)
        || capturedPayments.length !== 1) return null;
      if (order.weeklyDayPos && (!order.weeklyPosLink || !weeklyPosLinkMatches(paymentLink, order, {
        id: order.weeklyPosLink.attemptId, revision: order.manualOrder?.revision, expiresAt: order.weeklyPosLink.expiresAt,
      }))) return null;
      const capturedPayment = capturedPayments[0];
      return {
        providerPaymentId,
        providerTransactionId: readString(capturedPayment.payment_id),
        orderId: readString(order.id), amountMinor: Number(order.payment.amountMinor),
        currency: readString(order.currency).toUpperCase(), status: PAYMENT_STATUS.paid,
        ...(Number.isFinite(capturedPayment.created_at) ? {paidAt:new Date(capturedPayment.created_at*1000).toISOString()} : {}),
        ...(order.weeklyDayPos ? weeklyPosPaymentProof(paymentLink) : {}),
        providerStatus: 'captured', paymentMethod: readString(capturedPayment.method), failureCode: ''
      };
    },
    async cancelPayment(providerPaymentId,{db}={}) {
      const snapshot=await db.collection('storeOrders').where('payment.providerPaymentId','==',providerPaymentId).limit(1).get();
      const doc=snapshot.docs[0];
      if(!doc || !doc.data().promotionCodeSnapshot) throw new Error('Curlec payment link cancellation is not available from checkout.');
      return this.expirePromotionPayment({order:{id:doc.id,...doc.data()}});
    },
    readWebhookUpdate(event) {
      if (readString(event?.event) !== 'payment_link.paid') return { kind: 'ignored' };
      const paymentLink = event?.payload?.payment_link?.entity;
      const payment = event?.payload?.payment?.entity;
      if (!paymentLink || !payment || payment.status !== 'captured' || payment.captured !== true) throw new Error('Curlec paid event does not contain a captured payment.');
      const weeklyPos = Boolean(paymentLink.notes?.misechefWeeklyPosAttemptId);
      if (weeklyPos && (paymentLink.status !== 'paid' || paymentLink.accept_partial !== false
        || !/^pay_[A-Za-z0-9]+$/.test(readString(payment.id))
        || Number(paymentLink.amount) !== Number(payment.amount)
        || Number(paymentLink.amount_paid) !== Number(payment.amount)
        || readString(paymentLink.currency).toUpperCase() !== readString(payment.currency).toUpperCase()))
        throw new Error('Curlec event did not prove a full Weekly POS payment.');
      const paymentEntry=Array.isArray(paymentLink.payments) ? paymentLink.payments.find(row=>row.payment_id===payment.id && row.status==='captured' && Number(row.amount)===Number(payment.amount)) : null;
      // The signed paid entity records its payment time; root event creation
      // time is not necessarily the capture day. API recovery uses payments[].created_at.
      const paidAt=paymentEntry?.created_at ?? paymentLink.updated_at;
      return { kind: 'payment', payment: {
        // Persisted Payment Link ID is the only gateway-to-order lookup key.
        providerPaymentId: readString(paymentLink.id), providerTransactionId: readString(payment.id),
        orderId: readString(paymentLink.notes?.misechefOrderId), amountMinor: Number(payment.amount),
        currency: readString(payment.currency).toUpperCase(), status: PAYMENT_STATUS.paid,
        ...(Number.isFinite(paidAt) ? {paidAt:new Date(paidAt*1000).toISOString()} : {}),
        ...(weeklyPos ? weeklyPosPaymentProof(paymentLink) : {}),
        providerStatus: readString(payment.status), paymentMethod: readString(payment.method), failureCode: ''
      } };
    }
  };
};

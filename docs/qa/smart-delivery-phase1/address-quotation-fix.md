# Smart Delivery Phase 1: address and quotation investigation

## Evidence and cause

The historical incident at 2026-11-28 23:41 MYT has a callable HTTP 400 log and trace `b8483ae3ffc6435f19dd43d2974a95a8`. Its request body and provider response were not retained. Therefore the exact historical payload cannot be asserted. A fresh Sandbox reproduction using the configured Ipoh kitchen and the Google-resolved Voith Malaysia Sdn Bhd location establishes two failures, in sequence:

1. Raw latitude `3.2307571999999998` sent by the planner produces HTTP 422 `ERR_INVALID_FIELD`, pointer `/data/stops/1/coordinates/lat`; the provider accepts at most 15 decimals.
2. Reusing checkout's existing `lalamoveCoordinate` produces `3.230757199999999` and removes the format rejection. The identical route/vehicle/schedule then produces HTTP 422 `ERR_OUT_OF_SERVICE_AREA`.

The resolved address is 33, Jalan Dbp 2, Dolomite Business Park, 68100 Batu Caves, Selangor, Malaysia. Its straight-line kitchen distance is about 168.21km. Distance alone is not proof of service coverage. No city field belongs in the quotation payload. Malaysia Sandbox City Info lists MOTORCYCLE in Northern States (including Perak) and Kuala Lumpur; this is not evidence of cross-region route support or live driver availability.

Sanitized actual requests and responses, with no credentials or contact fields, are in the external `smart-delivery-address-fix-evidence/reproduction.json`. Application logging now retains only operation, request reference, vehicle/market, scheduled/optimized flags, stop indexes and precision counts, status, provider code and allowlisted field paths. Addresses, coordinate values and contacts are not logged.

## Scoped correction

- Reuse the checkout provider coordinate formatter; retain selected pins at original precision.
- Reuse server Places (New), adding optional kitchen-coordinate location bias and origin for this planner only. No hardcoded city and no change to other callers without bias. The 50km suggestion bias is a Google search preference, not a delivery limit.
- Resolve the selected Place server-side before adding it. Show the full resolved address and kitchen distance, explicitly straight-line rather than road distance.
- Separately retain maximum pairwise customer grouping distance. Reuse the Store's existing `delivery.fulfilment.preOrder.maximumDistanceKm` if configured; no new delivery radius or default is invented.
- Validate mapped coordinates, country via Places, Store distance policy and configured vehicle against current provider City Info before quotation POSTs. Re-resolve all client selections before comparison; saved pins use canonical existing fulfilments.
- A five-minute bounded process cache rejects previously provider-rejected coverage routes before another provider POST. The cache is advisory and instance-local; it does not change Store data or customer records.
- Map quotation format/coordinate, schedule, vehicle, coverage, authentication and provider errors independently from booking errors. Quotation fields never require phones or booking stop IDs. Preserve booking rejection semantics and all Phase 1 fee/window/expiry safeguards.

## Coverage limitation

The documented `/v3/cities` response has names, locodes and service metadata, but no boundaries, coordinate membership test or route-coverage endpoint. Full geographic coverage **cannot be established before the first quotation** with that API. No city-name heuristic, arbitrary radius, undocumented endpoint or universal Ipoh assumption is used. The UI says coverage is confirmed when quoting. An approved provider-supplied boundary dataset/API would be needed for definitive geographical preflight. A city listing also does not guarantee vehicle/driver availability.

## Validation

Targeted tests cover bias at different kitchens and unchanged unbiased callers, complete resolved address/distance, coordinate precision, coverage rejection cache and sanitized diagnostics, independent grouping/Store limits, vehicle metadata, one/multiple destinations, same-day future and future-day schedules, saved exact times, financial rounding, authorization, expiry and stale data. Real Sandbox checks cover nearby public Ipoh addresses, single and incremental multi-stop quotes, same-day/future pickup, and an in-memory saved-order fixture using a resolved public pin. No real saved customer address is sent for that fixture. Live Beta QA loads existing eligible orders without quoting private customer data.

Sources:
- https://developers.lalamove.com/ (Quotation Delivery Stop, Get City Info, Errors)
- https://developers.google.com/maps/documentation/places/web-service/place-autocomplete (locationBias and origin)

Beta only; no payments, refunds, bookings, customer charges or Production deployment. Phase 2 remains paused.

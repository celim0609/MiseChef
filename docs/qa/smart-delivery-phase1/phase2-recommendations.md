# Smart Delivery Phase 2: bounded saved-order recommendations

Accepted Phase 1 Beta: `8f1c8bcf50dd291ea202b233bff02c8759843dee`. Production baseline remains `45014795b716ca761543f62bb383fdd3bd81bb01`, already an ancestor of the Beta worktree. Continue the existing worktree; no Production deployment.

## Implementation

The existing Owner/Manager-only Beta callable gains `recommend` and `checkRecommendations` actions. They read existing Store orders and reuse Phase 1 canonical saved-destination projection, configured kitchen radius, provider preflight, coordinate formatter, Sandbox comparison, route buffer, fee allocation and quotation expiry. No new booking, payment, approval or legacy Group Delivery state transition exists. Client-supplied order destinations, pricing, subsidy and eligibility are not accepted.

Eligibility uses the selected date and search time range. Saved exact requested times remain zero-width constraints; they are never widened to the default slot. Saved trip and explicit session identities are retained. Ambiguous duplicate saved trips are excluded; combinations with the same normalized full destination (including unit) and session, or conflicting explicit sessions, are rejected. Customer-arranged, completed/cancelled, refunded/failed and already booked/unresolved deliveries are excluded. Other workspaces and Production are rejected by existing authorization/project guards.

Local generation checks pairwise distance, sessions and all unchanged individual windows before any quotation. It checks bounded permutations for a feasible sequence, then shortlists at most two alternatives. Phase 1 comparison supplies real individual and incremental manual/optimized quotations for those sequences. Only routes with positive net customer savings, feasible assumption-based schedules and zero merchant exposure are ranked. Ranking is descending customer savings then ascending assumed duration; infeasible routes are rejected rather than ranked. The applicable Store buffer is applied once per proposed route. Missing Beta configuration is not copied to or assumed for Production.

The compact recommendation table shows destinations, proposed individual fees, individual/combined provider cost, savings, buffer, exposure, window status and assumed duration. Rejection/search evidence is expandable. Owner/Manager Review validates freshness again and opens the existing single schedule/allocation and technical quotation details. Changes require fresh quotations. Manual planning remains available. Alternatives may overlap; their savings must not be added together.

## Bounds and freshness

- At most 100 Store orders / 1,000 fulfilments inspected; the eligible pool is capped at 24 destinations.
- At most 200 combinations, across group sizes 2 through the configured maximum (hard cap five); at most 120 permutations per combination.
- At most two shortlisted comparisons / 26 budgeted quotation calls. Existing transactional provider-minute reservation remains authoritative. Partial results are explicitly flagged when the budget is reached.
- Full source/Store fingerprints are checked after generation, every 15 seconds while results are visible, and before Review. A failed check disables review and clears the selected comparison. Polling stops for empty results, after all quotes expire, or after a failed/stale check. Date, window, pickup and planning edits clear recommendations. Quote expiry disables review independently.
- This is a bounded shortlist, not an exhaustive packing optimum. Groups may overlap; no simultaneous dispatch plan is created.

## Validation and limitations

Tests cover groups of two to five, equal/overlapping broad windows, incompatible exact times, duplicate destinations/trips, explicit sessions, kitchen and two-kilometre pairwise boundaries, invalid pins, real-price allocation/rounding and one non-default buffer, negative savings, provider coverage failure, quote expiry, source/policy changes, budget limits, authorization and Production isolation. Emulator integration proves saved paid records remain byte-equivalent and no financial/group records are written. Only the existing quotation rate-limit documents may change.

Current Beta Store audit found no eligible future saved fulfilments. Actual Sandbox price evidence uses in-memory saved-order fixtures at public business addresses, with no real Firestore orders created or changed. Live Beta checks cover access, manual planning, empty/rejection states and responsive light/dark layout. Any fixture screenshots are explicitly labelled and are not represented as real customer groups.

Durations remain fixed planning assumptions, not real traffic times or guaranteed arrivals. Equal customer-confirmed exact times can be infeasible for multiple stops. Definitive geographic coverage still requires a provider quotation because City Info supplies no boundary polygons; Store radius and vehicle metadata are checked first. No Google Routes integration, automatic approval, booking, payments, refunds, historical migration or checkout changes.

# Smart Delivery Phase 1: Production hotfix integration

Production baseline: `45014795b716ca761543f62bb383fdd3bd81bb01`.
Existing Beta hotfix port: `df901d6c58209e4e83b3643bb722b64d4bff5fa1`.

The existing Smart Delivery worktree and protected Beta release `6e34dd13e201a6f54a27e5d68200ee2d8a78151b` already include the hotfix. All added/removed runtime lines in the 11 runtime files match the Production patch exactly (context differs because Production has an isolated release history). The merge records Production ancestry while retaining the existing Beta tree. It deliberately preserves Beta-only features, protections and tests instead of replacing them with Production scope pins. No Production files or deployment are modified.

Versioned trip identity, quotation binding, one buffer per trip, saved fee matching and manual schedule inheritance remain unchanged. Targeted incident tests continue to assert the five-trip reproduction, totals and independent explicit sessions.

The planner now keys saved versioned destinations by order plus trip identity. Duplicate selections fail before quotations. Ambiguous duplicate saved records are excluded from the selector rather than choosing a customer-confirmed time. Legacy fulfilments retain their prior identity; no records are migrated. Different orders and explicit sessions remain separate.

Existing Phase 1 functionality is retained: flexible date, individual windows (including shared slots), manual/saved destinations, configurable limits, incremental Sandbox quotes, manual/optimized comparison, one non-binding allocation/schedule, applicable single route buffer, RM0 subsidy, expiry and stale-route safeguards, Owner/Manager authorization, and compact responsive light/dark UI. Fixed travel durations remain labelled assumptions. Google Routes remains investigation-only.

Added regressions cover duplicate versioned trips, ambiguous selector entries, Manager and rejected memberships, infeasible optimized windows, unchanged saved confirmed times, mid-quote order/policy changes, expiry during quotation and sen conservation. No payment, refund, booking, checkout or Production changes.

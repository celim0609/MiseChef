# Scoped POS Production activation

Accepted feature/UI baseline: `9fb3c302e6e86bb39bcbfb616c8a29c5907d8499`.
The release owner approved booking-compatible rollback `f05d6c810702b028719bae901027f173f4af4fd0` and minimal activation preparation. Production deployment is not approved.

## Application admission contract

The versioned `functions/posTripPricingRelease.js` artifact enables customer trip-pricing writes only for Production project `misechef-fa4bf`, Store/workspace `stShXwdbIzOh14ItTtQ4hRB5oBz1` and origin `https://misechef.ai`. Server database project, actual cloud runtime project, configured merchant workspace and public origin must all agree. Missing, conflicting or emulator/development contexts fail closed on this Production path. Shared Beta, other Stores and arbitrary projects remain denied.

The original isolated demo-emulator opt-in remains unchanged. The global write switch remains false; this is an exact Store/project allowlist, not a global live-operation flag. The Production controller already carries the required merchant/origin/project configuration; no workflow, release script, protected baseline, Rules, infrastructure or new environment variable is changed.

The browser requires a Production build, the same explicit scope and existing verified Owner/Manager access. Legacy edits retain their old pricing format. All accepted JSX is byte-identical to the personally approved baseline; only the admission expression/import changes.

After admission, the existing server Store ownership, subscription and role checks, transaction reauthorization, revision checks, accepted snapshots, financial validation and payment restrictions execute unchanged. No pricing formula, schema, saved order, historical record, provider policy or payment operation is changed. The existing provider booking authorization, scheduling, confirmation, quote expiry, price protection, duplicate/uncertain locks and recovery/cancellation remain authoritative and independent.

## Verification contract

New tests cover exact/mismatched project/Store/workspace/origin, runtime conflicts, development-flag spoofing, Production browser mode and Owner/Manager gating, legacy edit compatibility, and byte-identical accepted JSX/financial implementation. The actual save implementation is exercised with an entirely in-memory database labelled with the approved scope: unauthenticated/unauthorized access and unresolved charges produce no writes; explicit RM0, charged delivery, request replay, saved pricing, payment amount and revision remain consistent. It never constructs a Production Firestore client or contacts a provider.

The full protected candidate gate runs through the existing non-deploying Validate Beta Candidate workflow using exact candidate SHA and the trusted controller. Additional financial/provider/rollback tests use separate local emulator ports and synthetic projects/fake providers. The current canonical Production controller safety suite is run from its clean main checkout, not the historical copy carried by the Production-descendant candidate.

The approved `f05d6c8` recovery implementation is retained and published exactly. A forward-recovery artifact based on the final release SHA must carry its write/booking rejection and operational readers so the current-Production ancestry check can pass after activation. It disables the application allowlist and does not reset historical data, accepted payment amounts or known/uncertain operational state. Its exact SHA and certification are supplied with final review artifacts; any deployment requires the normal exact-SHA authority and environment approval.

## Handoff

Complete evidence, final candidate/recovery SHAs, protected CI results and configuration proofs are attached to the GitHub draft release/review artifact after validation. No Production/Beta workflow, credential, environment authority or application data is changed by preparation. Final Production approval remains required.

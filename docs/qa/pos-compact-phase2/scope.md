# Phase 2 scope
Baseline 028355c0c83c3c6dfd7071e6a1e9db767f7e5563, isolated feat/pos-delivery-phase1a worktree, initially clean.
Presentation-only milestone: ManualPosOrders.tsx and its POS workspace CSS. Compact fields,
wider cart, expanded daily fulfilment grouping, daily meal-option disclosures, trip fees beside
service dates, collapsible promotions/discounts and a sticky checkout summary. Existing handlers,
pricing calculations, draft schema, services, payment confirmation, trip bindings and server gates
remain intact. A local synthetic review harness and screenshots/tests provide desktop/mobile QA.
Both a0d32e3 and f05d6c8 rollback candidates remain untouched; neither is deployed or approved here.
No deployment, cloud writes, live providers/payments, migration, Rules, release safeguard,
Invoice V4 or Production History changes. Stop ready for Beta acceptance review.

Additional UI-only components required during implementation: manualPosLayoutModel.ts keeps all
weekly day editors available while a required option is unresolved (all missing prices remain null);
PosAddressPicker.tsx gets an opt-in compact textarea fit with resize/disclosure cleanup, preserving
its existing Places generation/abort/pin handlers. Product/set/weekly options move under daily rows
inside a native busy-disabled fieldset. Tests retain the old handler fingerprint and separately
verify the moved busy ancestor. Screenshot/review fixture files are never part of deployed routes.

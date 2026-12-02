# POS stabilization audit — work in progress

Feature development is frozen for this branch. Production/customer writes and payment configuration changes are excluded. No Production release is authorized.

## Verified baselines

Production `https://misechef.ai` and `https://misechef-fa4bf.web.app`, and Beta `https://misechef-beta-fa4bf.web.app`, all report source SHA `1bccdc4b612433dbe3d0ec9a10bb2447a0bb3865`, source tree `c68ec0d7b4bbcaf4be52cc91e193f37f8a9a15e7`. Entry asset SHA-256 checks passed independently. Protected Beta run 46699671803 and Production run 46788105223 succeeded. Existing order-date/time editing, pending source/pricing restoration, Curlec project isolation, failed-attempt rejection-proof retention, Owner-only deletion and Smart Delivery Phase 2 are already included. The incident cancellation of MC-1201-6KHT is complete and is not rerun.

Open historical feature/release PRs are not a reliable deployment inventory: this repository releases exact approved SHAs from an integrated release line while many historical PRs remain open. This branch starts from the actual deployed source, not from the divergent `main` tree. No historical feature branch will be merged during stabilization.

## Confirmed defect and consolidated correction

Financial delivery allocation matches saved quotations by date alone in Sales Records, and by date/time in Delivery Records. Two same-day trips with saved customer charges RM9/RM7 are reported RM8/RM8 in Sales Records. Equal-time trips to distinct destinations can both reuse the first saved quotation in Delivery Records. Root cause: projection lookup ignores existing stable trip identity. Regression reproduces the RM8/RM8 defect before correction. Fix matches saved trip ID first, unique legacy time/date second, avoids reusing an ambiguous row, and retains the original totals and stored documents. It also preserves quotation matching after an authorized time edit. Focused financial/accounting tests: 37 passed after correction.

## Confirmed RM13.58 fixed-discount defect

The supplied screenshot amounts are RM13.90 merchandise, RM13.58 fixed discount, no automatic promotion, RM10.10 delivery and RM10.42 payable, Manual Payment. An authenticated Add Order first application with a blank optional reason saved successfully (MC-1202-4M43). Applying, reopening Edit discount, and reapplying the same discount reproduced the exact backend validation error with all those amounts. Root cause: the edit handler adds application: undefined when no automatic promotion exists; Firebase callable encoding converts that own property to null. Local preview accepts undefined, but backend rejects null. Floating-point cents and the blank optional reason were not the cause. Fix omits the unused promotion-choice property. Backend discount validation and cents allocation remain unchanged. A regression uses the actual Firebase callable serializer with an intercepted test transport to reproduce the old null failure and verify RM10.42 for omitted/empty/240-character reasons; overlength reasons remain rejected.

Actual authenticated browser reproductions on baseline Beta:

- RM14.30 ordinary pickup, 5% manual discount: RM0.72 saving / RM13.58 payable. Saved pending, reopened, metadata-edited, manually confirmed with a clearly labelled synthetic cash reference, Prepared, Ready and Completed successfully. Customer ticket and invoice rendered; Sales Records recognized RM13.58 with RM14.30 gross/RM0.72 discount. Order MC-1202-YRKL.
- Two customized meals at RM18.10 + RM2 egg + RM0.75 rice, fixed manual discount RM13.58: RM41.70 subtotal/RM28.12 payable. Saved pending successfully via Add Order. Order MC-1202-6CR5.
- RM20 product with automatic 10% plus explicitly stacked manual 10%: RM2 automatic/RM1.80 manual/RM16.20 payable. Saved pending successfully. Order MC-1202-LLVQ.
- 352 differential preview/server pricing cases with ordinary products, repeated quantities, option quantities, decimal prices, fixed and percentage discounts: no parity failures.

The earlier percentage and larger-cart cases were diagnostic coverage only; the exact fixed-discount apply/edit/reapply reproduction above identifies the reported validation failure.

## Confirmed pickup exact-minute edit defect

A saved future pickup at 13:45 was rejected when edited to 14:15 within 08:00–22:00 operating hours. Root cause is the customer half-hour grid used by the confirmed-order editor, not the booking cutoff. POS creates exact-minute schedules. The narrow fix validates format, future instant and inclusive configured pickup hours while leaving customer booking slots, authorization, completion and active-delivery locks unchanged. Unit regressions reproduce the pre-fix error and cover exact-minute times, hour boundaries, invalid/past instants; the existing Owner/Manager integration regression additionally covers 18:17 pickup editing with paid snapshots preserved.

## Synthetic fixtures and browser scope

Run `node scripts/qa/stabilizationFixtures.mjs` to create or reuse `/tmp/misechef-stabilization-fixtures.json`. The tool is pinned to Beta, verifies previously created fixture identity, and creates only new labelled workspaces/catalogue data. Owner and Manager browser roles use separate disposable workspaces; no memberships in existing workspaces are changed. Products include ordinary/customized/fixed-discount/promotion/weekly/set cases. The two synthetic weekly products are made available for ordinary weekly-picker tests; all synthetic catalogue products are explicitly available for lifecycle testing. No provider credentials or payment settings are set by the fixture tool.

Unfinished checks must remain marked pending until actual browser evidence and server snapshots agree: future/multi-day schedules, weekly meals/options, delivery quote/fee retention, paid time edits, Owner/Manager cancellation/deletion, failure/recovery fixtures, complex customer/kitchen tickets, per-trip financial report and final candidate live regression. Curlec test checkout remains disabled in existing Beta configuration; no feature switch will be enabled to make QA pass.

Additional actual baseline browser evidence: MC-1202-7MXC saved two separately customized meal lines across Dec 4/5 (2 egg meals + 1 rice meal), RM59.05. MC-1202-J2E2 saved five weekly fulfilments Dec 7–11 with alternating required protein choices and Monday egg, RM83.50; synthetic cash receipt confirmed and Pending removal observed. Initial weekly fixture key qa was invalid and corrected to supported week1; this is test data correction, not an application fix. Owner cancellation of unpaid MC-1202-LLVQ completed and Pending count fell from 3 to 2. Final deployed-candidate browser validation and outstanding workflow matrix will be recorded after the single consolidated Beta release.

## Live QA refinement of financial corrections

Protected Beta run 46834643898 deployed initial consolidated candidate 329e5d84de940dc23878bcf7ef0ebe3c40e82653 successfully, but actual browser financial QA still displayed RM8/RM8. Root cause: normalizeOrderFulfilments stripped tripId before the tested projection received the order. The final candidate retains this existing identifier during read-only snapshot hydration, and the regression now passes saved data through the real normalizer before projecting Sales/Delivery Records.

The completed synthetic five-day plan also exposed a separate report allocation defect: saved base meal prices RM14.30/RM15.30/RM16.30/RM17.30/RM18.30 were averaged, with Monday options added, instead of using the purchased daily price weights. The read-only projection now weights the saved base amount by frozen meal prices when all are known, retaining the existing quantity fallback for incomplete legacy snapshots and keeping add-ons on their purchased day. Expected rows with Monday RM2 egg are RM16.30/RM15.30/RM16.30/RM17.30/RM18.30, sum RM83.50. No order/payment/pricing snapshot write is involved. Focused snapshot/report/accounting/protection suite: 48 passed. A final protected Beta release is required because authenticated QA caught these real gaps; the initial candidate is not a Production-ready deliverable.

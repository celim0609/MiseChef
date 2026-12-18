# Phase 2 personal acceptance UI refinement

Baseline: `38aba70f7f1edb0770a5d7477ddc0f7101b7ea2a`.
Scope: user-requested UI acceptance refinement in the existing isolated development worktree. No additional development phase or cloud deployment.

## Changes

- Responsive clickable catalogue cards use existing product/set photos, names, prices and the existing add handler. Menu, Weekly Plans, Meal Sets, Private Items, search and Add Custom Item remain available. Missing/broken images use a decorative placeholder.
- Direct pointer-captured vertical separator, horizontal resize cursor, real-time resizing and keyboard arrow/Home/End support. Approximately 40/60 initial split, minimum 280px customer panel and 360px cart. Browser-local preference stores only ratio and collapsed state. Wide screens retain their selected ratio without an artificial 80% cap.
- Sticky customer/product hide/show control. Collapse uses CSS rather than unmounting the live panel; reopening restores its selected width. Mobile always shows the stacked customer/product panel even if desktop was collapsed.
- Compact customer fields adapt to the actual panel width. Product cards use auto-fill columns. Daily meal/cart thumbnails reuse saved catalogue and embedded weekly-menu images.
- Existing meal disclosures, trip fee inputs, explicit zero, amount-only Apply to All Days, promotions/discounts and checkout guards are retained. Sticky checkout repeats existing food, delivery and discount projections; applied promotion codes display their existing snapshot discount. Grand-total and payment calculations are unchanged.
- The existing emulator acceptance launcher remains external at `/tmp/misechef-pos-auth-acceptance`. Synthetic SVG food images, extra menu fixtures, one set and one private item were added only to its demo emulator catalogue. Existing saved orders were preserved. No external image/Places/AI/provider service was accessed.

## Verification

- Full frontend/model suite: **995 passed**, zero failures/skips. Final CSS/preservation-pin refresh: **582 POS/model passed**. TypeScript passed.
- Functions regression suite: **845 passed**, zero failures/skips.
- Production-mode build with synthetic public configuration passed. Existing bundle-size warning remains. Generated Functions shell restored to its original bytes after build; no backend changes retained.
- `git diff --check` passed. Functions, Rules, database schemas, financial/reporting services, Invoice V4, release scripts/workflows and shared POS History/header source remain unchanged. Non-picker payment/fulfilment handler fingerprint was compared against the baseline and is identical. Product picker presentation is covered separately by card rendering/lock tests and browser selection checks.
- Rules suites were not restarted against the emulator occupied by personal acceptance; Rules source and backend logic are unchanged. Prior accepted Rules/integration evidence remains applicable. No new cloud/configuration acceptance is claimed.

Browser checks against real local Auth, Firestore Rules and Functions, using only synthetic data:

| Check | Result |
| --- | --- |
| Pointer divider dragged right | Left 812px, cart 545px; six product columns |
| Pointer divider dragged left | Left 377px, cart 980px; three product columns |
| Minimum widths | Left 280px / cart 360px limits; no horizontal overflow |
| Collapse | Full 1369px grid assigned to cart (1367px inner width) |
| Reopen and resize | All customer, quantity, schedule, address and charge input values unchanged |
| Width persistence | Reload and pending-order reopen restored selected 73% width / 360px cart |
| Product categories | Menu/Weekly cards add correctly; set defaults and private price/remarks retained; Custom Item retains validation |
| Search | Salmon filter selects only matching card; clearing restores catalogue |
| Images | Five synthetic catalogue photos loaded; missing-image placeholder displayed |
| Weekly/past/current dates | 14–18 December weekly plan plus two Friday soups saved normally |
| Per-trip charges | Unset blocked checkout; explicit Monday RM0 plus four RM5 fees retained |
| Shared trip | Friday plan and soup share one charge, not a charge per meal |
| Financial save/reopen | RM77 food + RM20 delivery = RM97, V2 snapshot revision1, pending; saved totals restored unchanged |
| Scrolling | No nested scrolling containers; final daily content can scroll above sticky checkout |
| Responsive | 320, 390, 768 and 1440 widths: no horizontal overflow; stacked panels below 1024px |
| Desktop collapse → mobile | Customer fields accessible; separator hidden on mobile |

Desktop and mobile screenshots are saved alongside this record. The final preview is served at `http://127.0.0.1:4317/`; instructions/sample remain at `/instructions.html`. Owner and Manager emulator accounts remain unchanged.

## Boundaries and handoff

No Beta/Production deployment, real provider booking, online payment, migration/backfill or release-safeguard change. New-format persistence remains disabled in deployed environments. External services retain the previous local fake/disabled boundaries: fixed fake quotation, synthetic Places, JSON extraction sample; online payment links/live driver submission unavailable.

Both rollback candidates remain unchanged and clean: `a0d32e34c54ac91d02060897293b98a3b406d91f` and `f05d6c810702b028719bae901027f173f4af4fd0`. The newer candidate still requires separate release approval.

Status: **ready for personal local acceptance**. Await user feedback; do not deploy or continue another phase.

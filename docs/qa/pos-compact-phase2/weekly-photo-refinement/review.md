# Weekly plan photo catalogue — local UI acceptance

Baseline: `0385c0cb48724d96780fa1b10b450cba90c943dc`.
Scope: UI-only extension of the existing Phase 2 local POS acceptance candidate.

## Implementation

Weekly Plans now lists all matching plans as expanded sections, not single cover/dropdown choices. Every configured Monday–Friday meal is displayed by default with its existing photo, day, meal name, kcal when present, and individual meal price. Each section separately shows the full-week package price and Add full week action. Week 1–4 buttons browse the existing configured slots; missing slots remain explicitly unconfigured rather than receiving invented menus or prices.

`manualPosWeeklyMenu.ts` is a presentation projection using existing `resolvePlanMeal`, `getWeeklyDates` and `weeklyPricing` helpers. Dated embedded menus, rotation menus (including sparse legacy cycles) and linked-product legacy menus retain their existing data/pricing semantics. Rotation menus select the requested slot in the main date's reference cycle. No pricing formula is duplicated or changed.

The catalogue's full-week and individual-day actions pass the displayed date to the existing draft initializer. These explicitly chosen dates do not inherit later main-date changes. Existing time/address inheritance, option editors, full-week/day switching and server validation remain intact. The existing rapid-add guard is retained; its UI key includes package/day and selected service date so distinct choices are not dropped while repeat clicks on the same choice remain suppressed. No new saved fields or order types.

Responsive weekly card grids follow the existing draggable panel width and keep all meals mounted/visible. Existing local synthetic food images are reused. Only demo emulator catalogue fixtures were extended: two weekly plans, four configured weeks and kcal. No saved order was rewritten.

## Verification

- **1,002 frontend/model tests passed**, zero failures/skips, including seven new weekly UI/projection/draft regression cases.
- **845 Functions tests passed**, zero failures/skips.
- TypeScript and production-mode build passed using synthetic public build settings. Existing bundle-size warning only. Generated Functions application shell restored to baseline bytes after build.
- `git diff --check` passed. Backend Functions, financial/reporting services, schemas, Rules, release safeguards/workflows and Invoice V4 remain unchanged. Existing non-catalogue payment/fulfilment handler fingerprint still passes.
- No Rules emulator restart: the existing authenticated personal-acceptance emulator remains running. Rules source is unchanged; prior accepted Rules/integration evidence is preserved.

Local browser checks against real demo Auth/Firestore Rules/Functions:

| Check | Result |
| --- | --- |
| All plan menus | Both fixture plans listed, five daily meal cards each, no disclosure required |
| Existing meal photos | All ten images loaded from local fixture assets |
| Day/name/kcal | Monday–Friday names and configured kcal shown; absent kcal covered by tests |
| Week 1–4 | Dates 14 Dec, 21 Dec, 28 Dec and 4 Jan selected correctly |
| Browse versus cart | Switching weeks left the existing cart text/dates/totals unchanged |
| Pricing distinction | Main plan package RM65 / meals RM13; Balanced package RM75 / meals RM16 |
| Package discount regression | Existing 10% fixture package RM58.50 versus individual RM13 preserved in automated tests |
| Ordering | Week 1 full package plus Week 2 Wednesday individual meal, dates retained |
| Authoritative save | Saved pending order `MC-1218-E24B`: RM65 + RM16 = RM81, delivery RM0, V2 accepted snapshot, revision1; six fulfilment dates |
| Rapid distinct selections | Actual POS add callback keeps package, Monday meal and Tuesday meal; suppresses duplicate package click |
| Draggable widths | At 280px left panel two tracks; at 822px six tracks; every daily meal remains present; no horizontal overflow |
| Mobile | 320px and 390px viewports: two meal columns, all ten meals present, no horizontal overflow; no nested scrolling |

Screenshots: `desktop.jpg`, `mobile.jpg` alongside this record. The mobile screenshot shows week navigation/package pricing at the top of the expanded menu; normal main-page scrolling exposes the remaining daily cards.

## Handoff

Preview: `http://127.0.0.1:4317/`. Refresh, click Add Order → Weekly Plans. Existing Owner/Manager test accounts and fake external service boundaries are unchanged.

No deployment, live provider/payment operations, historical migration/backfill, shared Beta, Production or Production History work. New-format deployed persistence remains disabled. Both rollback candidates remain retained: `a0d32e34c54ac91d02060897293b98a3b406d91f` and `f05d6c810702b028719bae901027f173f4af4fd0`; the latter still needs separate release approval.

Status: **ready for personal local acceptance**. Stop and await user review.

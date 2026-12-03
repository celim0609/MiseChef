# Customer Ticket V2 validation

Base: bbf0ae4a691f5248973fda8f9eeea85280d368d3. Scope: Customer Ticket projection, preview, pagination and existing POS print controls only. Kitchen ticket implementation is unchanged, protected by a source hash and rendered-output regression.

## Automated

- TypeScript lint: passed.
- Customer Ticket, legacy ticket and POS regressions: 62 passed, zero failed/skipped.
- Immutable protected local gate (9c2173b9f9ae42b1fc09826c57cef46697759452): all suites passed, no skips (1,893 tests reported).
- Synthetic Beta fixture script creates labelled orders only in the existing isolated QA store; checkpoints allow safe resumption. No provider requests or payment configuration writes.

## Browser observations before deployment

Local real Chrome rendering verified default six, eight-per-page pagination, complete bold 14pt phone/missing-phone fallback, long content enlargement and fail-closed extreme overflow. Final A4 paper-margin adjustment still requires rechecking. These observations are not authenticated deployed-Beta acceptance.

## Outstanding release evidence

An existing user-owned Production print dialog blocked Chrome printing. Manual browser takeover was requested; do not interact with that dialog until the user returns control. Native A4 preview, exported PDFs, rendered PDF inspection, QR decoding and authenticated deployed-Beta fixture matrix are pending. No physical printer validation is claimed. Beta release and protected remote CI must be recorded after completion; Production deployment is not authorized.

## Consolidated ticket layout correction — 4 December 2026 MYT

Included on top of consolidated Promotion Code V2 / Invoice V2 candidate 1fb63112114df3837ab94469d7433a82876db0f0; no separate Production release.

Confirmed cause: ordinary content exceeded the eight-layout 71.25mm row height because of stacked contact lines, verbose pickup/exchange/remarks labels and footer spacing. Natural-height fallback consequently downgraded ordinary tickets. A lower-capacity sheet was also reused for subsequent ordinary tickets, implicitly enlarging those tickets without counting them as oversized.

The template now compacts those sections without truncation. Phone stays bold 14pt; quantities stay 15pt; QR stays 19mm and retains the existing public destination. Full addresses, meal/options and separately identified remarks remain. Pages change when measured capacities differ, so an oversized ticket cannot lower subsequent ordinary tickets' selected capacity. Final overflow checks use the actual CSS padding; extreme full-A4 overflow still blocks printing with full content retained. Default remains six; Kitchen output is unchanged.

Actual native Chrome A4 PDF exports for eleven representative ordinary tickets (full two-line pickup address, exchange option, order remarks and quantities 1–3):

- Four (2×2): three PDF pages, 4 + 4 + 3 tickets.
- Six (2×3): two PDF pages, 6 + 5 tickets, zero enlargements.
- Eight (2×4): two PDF pages, 8 + 3 tickets, zero enlargements.
- One genuinely oversized customized delivery ticket plus ten ordinary tickets: three PDF pages; only the oversized ticket receives fallback, ordinary sheets remain eight capacity. All meals, full delivery address and remarks retained.
- Extreme overflow: 16,200 remark characters retained, printing disabled.

PDF verification extracts every expected order exactly once, checks all important ticket fields and bold 14pt phone font, and decodes all 44 QR codes from actual 300dpi PDF rasterization. Rendered pages visually checked for clipping/overlap. No physical printer or handheld camera claim.

Reproduce HTML with `npx tsx scripts/qa/customerTicketLayoutFixtures.ts`. Export through native Chrome Save as PDF, then run `scripts/qa/verifyCustomerTicketLayoutPdf.py` with a Python runtime containing PyMuPDF, numpy and OpenCV. Local focused regressions: 33 passed, zero failed/skipped; TypeScript passed. Protected updated consolidated Beta deployment and authenticated deployed-print check follow this commit; previous Promotion/Invoice acceptance evidence is reused.

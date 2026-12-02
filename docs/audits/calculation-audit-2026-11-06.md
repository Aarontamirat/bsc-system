# BSC calculation audit

Date: 6 November 2026 · Fiscal calendar: July–June

The audit identified and fixed defects in target initialization, decimal precision, saved-versus-preview consistency, period scoping, correction history and exports. It also tightened validation of invalid inputs and legacy edge cases. The completed verification covers **38,227 counted scenario/regression checks**, plus **14 browser workflow checks**, with no remaining test failures.

An independent oracle uses BigInt integer fractions to calculate expected results without calling the production calculation functions. This checks the formulas against a separately implemented reference, alongside database integration, browser workflows, TypeScript, ESLint and a production build.

## Findings and implemented fixes

### 1. Monthly initialization could lose the annual target or overflow

Before: an additive annual target of `1` produced twelve stored plans of `0.0833`, totaling `0.9996`. Very small targets could disappear. Converting `99999999999999.9999` to a JavaScript number rounded it to `100000000000000`; one such activity could make the entire initialization batch fail with numeric overflow.

Fix: initialization now uses the exact annual decimal. Rounded cumulative endpoints and their differences distribute remainders at the database's four-decimal precision. Additive periodic and increment plans conserve the annual target, snapshots finish at that target, and periodic percentages repeat it. Existing monthly plans remain intact; repeated initialization is idempotent.

Verification: independent initialization expectations across 126 unit/method/target combinations; 108 activities and 1,296 stored plans in PostgreSQL; 432 additional plans initialized through the real browser/server action. Targets include zero, `0.0001`, `0.0006`, `1`, fractional amounts and the database maximum.

### 2. Decimal calculations did not consistently use the stated precision

Before: the engine configured decimal.js for 40 significant digits, but some conversions and sums instantiated Prisma's separately configured 20-digit Decimal. Arithmetic could lose precision before later stages used it.

Fix: a private 40-digit Decimal constructor normalizes all inputs, including Prisma Decimal instances. Sums, averages, ratios and hierarchical roll-ups now use that same constructor without changing another library's global configuration.

Verification: all matrix and randomized hierarchy results agree with the independent rational oracle within a relative tolerance of `1e-28`. The initial matrix recorded 8,842 failing cases, primarily precision differences well beyond normal display precision. These were repeated test failures, not 8,842 separate product defects.

### 3. Number conversion could change preview, roll-up and threshold results

Before: activity aggregates were converted to JavaScript numbers and then fed back into the scorecard calculation. Large amounts and repeating averages could lose precision. An exact ratio just below 80% could become a numeric score of 80, causing an activity and its consolidated status to disagree.

Fix: exact aggregates feed every hierarchy level. Decimal strings carry monthly values, annual targets, baselines and totals across the server/client boundary. A reusable preview evaluator calculates the unsaved draft. Presentation conversion preserves the 80% and 100% classifications when floating-point rounding would cross a threshold.

Verification: 1,200 seeded stored/preview/oracle comparisons across all units, methods and directions; large-value threshold regressions; real preview/save/reload workflows. Rounded display labels can still show 80% for an exact result just below 80%; its status remains Red.

### 4. Storage could silently round a value after preview

Before: entering actual `79.99995` against plan `100` could preview as Red, then save as `80.0000` and become Yellow. Annual targets, baselines and weights also lacked consistent checks for their stored decimal precision.

Fix: shared validation rejects negative, non-finite, malformed, out-of-range and excess-precision values. Amounts support up to four effective decimal places and a maximum of `99999999999999.9999`. The actions, services, editor, monthly preview and Excel checks use the rule. Exact string inputs preserve large values; harmless trailing zeros are accepted.

Verification: valid/invalid boundaries, server rejections, atomic invalid batches, real browser validation and large-value persistence. Invalid draft rows show a clear message and withhold their scores; saving is blocked until corrected.

### 5. Wrong-year or incorrectly linked records could contaminate a score

Before: stored evaluation matched actuals by calendar month without checking their year, and plans without checking their fiscal year. Invalid month values could also throw during evaluation. Relations could include a row linked to another scorecard.

Fix: evaluation includes only records belonging to the current scorecard and its fiscal year, with valid month indexes/calendar months. Entered flags, displayed values and coverage counts use the same scope. Excel lookups and templates also scope stored records by fiscal year.

Verification: PostgreSQL-loaded fixtures with deliberately changed years, invalid months and foreign scorecard IDs. Wrong-period records neither earn credit nor increase entered counts; invalid months cannot crash the tested dashboard evaluation.

### 6. Null samples and invalid calculation modes were accepted incorrectly

Before: a percentage series `[80, null]` could average to 40 because null became a recorded zero. Public helpers could silently accept an unsupported direction, target mode or unit.

Fix: null/undefined samples remain missing; a stored zero remains a real sample. Public calculation entry points reject unsupported enums. Plain decimal input also rejects hexadecimal, binary, octal and malformed representations.

Verification: `[80, null]` now aggregates to 80 with one sample and one missing month; explicit invalid-input regressions. Missing required actuals still earn zero credit in either measurement direction.

### 7. Zero-weight planned branches could appear as a scored zero

Before: a legacy structure with planned activities carrying no effective weight could return score `0` even though the calculation engine reported no measurable weighted plan.

Fix: stored evaluation respects `hasPlan` and returns an unavailable score with a reason when no positive-weight planned branch can be measured.

Verification: a loaded fixture with a zero-weight planned activity and a positive-weight unplanned sibling returns an unavailable score. Normal editor rules continue to require positive weights.

### 8. Editor readiness could disagree with weight validation

Before: rounding a weight total to two decimal places could mark an incomplete structure as ready; for example, `99.9990%` displays as `100%` but falls outside the accepted tolerance. Excess-precision weights could also round during storage/import.

Fix: readiness uses the shared weight validation functions. Structure writes sum weights with Decimal arithmetic and enforce four decimal places. The existing **±0.0001 percentage-point tolerance** is preserved: `99.9999%` is accepted; `99.9990%` is incomplete and rejected by final validation.

Verification: boundary unit tests and a real browser edit followed by a rejected validation attempt.

### 9. Administrative correction history could lose exact amounts

Before: previous actuals were converted to numbers before comparison and audit logging. Distinct large amounts differing by `0.0001` could become indistinguishable.

Fix: exact decimal comparison detects corrections. Previous and new values are stored as canonical decimal strings in new audit entries. Numerically identical inputs do not create a correction.

Verification: maximum-size amounts differing in their fourth decimal place, redundant trailing zeros, browser corrections and concurrent correction-history checks. The existing workflow regression was updated to assert the new string representation.

### 10. Excel and report paths could discard stored precision

Before: text amounts were converted to numbers during import; percentage cells were rounded to six decimals before validation; large stored amounts could be rounded in templates, conflict detection and report exports.

Fix: Excel reads exact decimal text and validates storage precision before commit. Percentage scaling uses Decimal arithmetic. Conflicts compare exact values. Templates keep values exceeding Excel's 15-significant-digit numeric precision as text. Reports carry exact raw monthly and aggregate amounts into CSV and use decimal formatting for printed cells.

Verification: template/preview/commit round trips for `99999999999999.9999`, detection of a `0.0001` plan change, refusal of excess precision, raw report-cell checks, and actual CSV/PDF browser downloads.

### 11. Clearing a saved actual could produce an unsavable preview

Before: an administrator could clear a saved actual in the draft; the preview then treated it as missing while the save payload omitted the cleared value. Saving another change could restore the original value and alter the displayed result.

Fix: clearing a recorded actual requires a replacement value. Preview and saving remain unavailable until it is supplied. Clearing an unsaved actual still returns it to the ordinary missing state.

Verification: a direct preview regression and a browser correction/clear/replacement workflow.

## Coverage and evidence

| Verification | Coverage | Result |
| --- | --- | --- |
| Formula matrix | 6 units × 3 methods × 2 directions × 78 forward ranges × 12 patterns = 33,696 cases | Passed |
| Fiscal/calendar mapping | FY2000–FY2100, all 12 months = 1,212 round trips | Passed |
| Hierarchical calculations | 1,800 randomized activity/objective/perspective trees; seed 20261106 | Passed |
| Core suite total | 36,737 cases including invalid inputs and selection invariants | Passed |
| Cross-layer and boundary suite | 1,354 checks, including 1,200 randomized comparisons; seed 746625 | Passed |
| PostgreSQL integration | 136 checks; all actual migrations; exact values, isolation, initialization, imports and corrections | Passed |
| Browser workflows | 14 checks; 36 activities spanning all units, directions and target methods | Passed |
| Existing regression suites | BSC, reporting, options, Excel, permissions, workflow and access/cumulative integration | Passed |
| Project verification | TypeScript, ESLint, isolated production build using Next.js 16.3.3/webpack | Passed |
| User documentation | Rebuilt 41-page searchable PDF and 41-slide editable PowerPoint; layout/content checks | Passed |

Patterns cover complete, missing-first, missing-end, all-missing, zero actuals, no plan, sparse schedules, unplanned actuals, overachievement, unequal values, tiny values and large values. Additional checks exercise reordered/duplicate selections, scaling invariance, hierarchy reordering, threshold boundaries, invalid batches and real save/reload behavior.

Machine-readable results: `calculation-scenarios-results.json`, `calculation-parity-results.json`, `calculation-integration-results.json`, `calculation-browser-results.json` and `calculation-audit-verification.json`. Initial failure snapshots are retained in `calculation-scenarios-before.json` and `calculation-integration-before.json`. The initial integration batch overflow caused downstream missing-record failures; those are not separate defects.

The `browser/` folder contains demonstration screenshots, the downloaded CSV/PDF, and production/server logs. The browser reported no uncaught page errors. No live business records were changed; all integration/browser databases and temporary build workspaces were removed. The running development server retained its own build directory.

## Calculation rules retained

- Periodic percentages use an arithmetic average over positive planned selected months; other periodic units sum those months.
- YTD snapshots use only the selected endpoint. Earlier snapshots are never summed or reused for a missing endpoint.
- YTD increments sum July through the endpoint, including percentage increments and recorded increments in zero-plan months.
- Missing required actuals receive zero achievement in both directions. Recorded zero is distinct: it meets a positive lower-is-better target.
- A zero plan is unavailable, not a divide-by-zero score. No-plan siblings are excluded and remaining planned weights are normalized at each immediate parent.
- Reported achievement is capped at 100%. Raw finite overachievement remains available separately.
- Baseline is reference information; it is not added to plan or actual.
- Dashboard filters respect department access. Report row filters preserve the full scorecard's evaluated score.

## Reproduce the verification

Run `npm run test:calculations` for the calculation/regression suites plus TypeScript and ESLint. PostgreSQL must be configured with permission to create disposable test databases.

Run `npm run test:calculations -- --browser` to include an isolated production build and browser checks. The browser script uses the existing playwright-core installation at `.tmp-audit/manual-tools/browser/node_modules/playwright-core/index.mjs` and Microsoft Edge. Override the paths with `BSC_AUDIT_BROWSER_TOOLS` and `BSC_AUDIT_BROWSER_PATH` if needed; `BSC_AUDIT_PORT` overrides port 3188.

The separate matrix, parity, integration and browser checks are also available as `test:calculations:scenarios`, `test:calculations:parity`, `test:calculations:integration` and `test:calculations:browser`.

## Practical limits and follow-up

This is broad verification of supported calculation rules and chosen edge cases, not a mathematical proof for every possible input or environment. Browser verification used Microsoft Edge on Windows; Firefox, Safari and deployment-specific environments were not tested. Some synthetic matrix values intentionally exceed per-record storage limits to stress the arithmetic; persistence tests stay within the database limits.

Previously initialized or manually edited business plans were not rewritten. Existing schedules may intentionally differ from their annual target, so they should be reviewed before any data correction. Excel can round numeric cells before upload; values exceeding 15 significant digits should be entered as text. Existing historical audit entries were retained; new correction entries preserve exact strings.

The PostgreSQL adapter emits a non-blocking pg concurrency deprecation warning during integration runs; all assertions and cleanup complete successfully. No deployment or database schema migration is required for these calculation fixes.

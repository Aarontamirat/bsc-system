# Calculation Reference

## Fiscal calendar

The BSC fiscal year begins in July and ends in June.

| Fiscal month | Calendar month |
| --- | --- |
| M1 | July |
| M2 | August |
| M3 | September |
| M4 | October |
| M5 | November |
| M6 | December |
| M7 | January of the next calendar year |
| M8 | February of the next calendar year |
| M9 | March of the next calendar year |
| M10 | April of the next calendar year |
| M11 | May of the next calendar year |
| M12 | June of the next calendar year |

For example, `FY2027-M3` means September 2027. The system uses this identifier consistently in reports, exports, and Excel templates.

## Periodic unit aggregation

Values are aggregated only within an activity, never across different units.

| Unit | Fiscal-period method |
| --- | --- |
| `PERCENT` | Average of recorded values in the selected scoring months |
| `COUNT` | Sum |
| `NUMBER` | Sum |
| `MINUTE` | Sum |
| `HOUR` | Sum |
| `ETB` | Sum |

`ETB` is Ethiopian Birr. It is displayed to two decimal places and is never converted to another currency.

For a selected period, an activity is scored over months that have a positive plan. Months outside the activity’s planned schedule are not treated as zero performance. If the selected period has no positive planned month, the normal no-plan rule applies.

## Activity calculation

For a higher-is-better activity with a positive plan and complete actuals:

```text
Raw achievement (%) = Actual / Plan × 100
Reported achievement (%) = minimum(Raw achievement, 100)
Weighted score = Reported achievement / 100 × Activity weight
```

For lower-is-better activities, the raw achievement is `Plan / Actual × 100`; a recorded actual of zero against a positive plan earns 100% credit. For example, plan 10 and actual 12 gives 83.33%, whereas plan 10 and actual 8 gives 100% reported achievement (capped from 125%).

A missing actual is not a recorded zero. If any planned scoring month lacks an actual, achievement and weighted score are zero for both directions. Missing results must never earn full lower-is-better credit. Draft previews, reports, dashboard and exports share this policy.

The reported achievement is capped at 100%. Overachievement remains visible as raw achievement where the report includes it, but it never raises the reported achievement or weighted score above the activity’s own weight.

If the plan is zero, the activity has status `NO_PLAN`; no artificial percentage is calculated.

## Status thresholds

| Status | Rule |
| --- | --- |
| Green | Reported achievement is 100% |
| Yellow | Reported achievement is 80% to less than 100% |
| Red | Reported achievement is below 80% |
| No plan | Plan is zero/no positive plan for the scoring period |

## Roll-up calculation

Activities produce weighted scores inside an objective. Objectives roll up inside their perspective, and perspectives roll up inside the scorecard according to their weights.

If an activity/objective/perspective has no plan at all, it is excluded from that immediate aggregation rather than automatically treated as a zero. This avoids turning absent targets into a false performance result.

## Weight validation

Weights are stored to four decimal places. During drafting, a group of siblings may total less than 100% but must not exceed it. Final validation requires all applicable sibling groups to total 100%, with a small tolerance only for floating-point input noise.

## Worked example (higher-is-better)

An activity has a 25% weight in its objective. Its selected-period plan is 40 and actual is 36.

```text
Raw achievement = 36 / 40 × 100 = 90%
Reported achievement = 90%
Weighted score = 90 / 100 × 25 = 22.5
```

If actual were 48 instead:

```text
Raw achievement = 120%
Reported achievement = 100% (capped)
Weighted score = 25 (cannot exceed the 25% activity weight)
```

## Cumulative YTD metrics

Set the activity's **Target metric method** before saving monthly data. This is independent of its unit and measurement direction. Existing activities default to Periodic.

| Method | Monthly entries | Plan/actual used for scoring |
| --- | --- | --- |
| Periodic | Values for that month | Selected planned months, summed or averaged according to unit |
| Cumulative YTD · running totals | Totals since July | The period-end target and actual snapshot, without adding snapshots |
| Cumulative YTD · monthly increments | New target and actual increments for each month | Sums from July through the period end, including for percentages |

For September, running targets `[100, 200, 300]` and actuals `[80, 180, 240]` score `240 / 300 × 100 = 80%`. Monthly target increments `[100, 100, 100]` and actual increments `[80, 100, 60]` produce the same totals and score. A September-only filter or a July–September quarter uses this same YTD endpoint. A January endpoint includes July through January across the calendar-year boundary, within the same fiscal year.

A missing endpoint actual cannot reuse an earlier running total. Delta metrics require actuals for every positive planned increment through the endpoint; otherwise the activity earns no credit. Recorded increments in months with no new target still contribute to the running actual. Zero plans retain the existing no-plan rule. Baselines are reference information and are not added to YTD totals.

Initializing missing plans spreads cumulative targets across the fiscal year: increasing snapshots for running-total entry, or monthly increments that sum to the annual target. Once monthly data exists, the method cannot change, preventing reinterpretation of saved values.

## Dashboard scope and perspective chart

The dashboard displays one accessible department at a time and never computes an organization mean. All numerical panels follow the department, fiscal period and perspective filters. The year-long trend uses the same department/perspective and labels monthly periodic versus YTD cumulative scores.

The perspective pie chart can show earned weighted contributions, planned activity counts or assigned weights. A slice percentage is its share of the displayed total, not its achievement percentage; achievements are listed separately. Unavailable scores remain missing rather than zero.

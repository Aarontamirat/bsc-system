# Performance weight allocation user manual

Performance weight allocation shows how much of a scorecard’s annual weight is scheduled for the reporting period and how many points were earned against it. The report covers periodic and cumulative activities, their objectives and perspectives, and the scorecard total.

## Open the report

1. Open **Consolidated Reports** and choose the scorecard and its fiscal year.
2. Set **From month** and **To month**. For one month, select it in both fields. The fiscal year runs from July through June.
3. In the report options, choose **Every activity** for the full hierarchy, **Objectives only** for objective totals, or **Perspectives only** for perspective totals.
4. Select **Apply filters**, then **Weight allocation** to jump to the section. The scorecard total is available at each detail level.
5. Use **Overview** to compare annual, selected-range, and as-of figures. Switch to **Month by month** for the monthly distribution. Open **Notes** next to an item to see which periods need attention.
6. Use **Export data** for CSV, PDF, or browser printing. Exports and print include the overview and monthly figures. In CSV, find the **Performance weight allocation** section after the scorecard report. Use the scorecard total row for the overall figure, or select a single hierarchy level before summing rows in a spreadsheet.

The calculation uses saved scorecard weights, plans, and actuals. A scorecard with a structure or plan still in review shows **Preview** and its current review states. Perspective, objective, status, and plan-visibility filters change which detail rows appear. The status filter uses standard BSC status labels. Each displayed total still includes all contributing rows in its branch.

## Read the report

| Field | Meaning |
| --- | --- |
| Annual weight | The row’s annual share of the whole scorecard. Activity and objective rows also show the assigned weight within their parent. |
| Monthly distribution | The weight scheduled and the points earned in each selected month. |
| Selected range | The weight and score for the months between **From month** and **To month**, inclusive. |
| As of | The weight and score from July through **To month**. |
| Earned | The score divided by the allocated weight, as a percentage. |
| Score | The points earned against the period’s allocated weight. A 10% allocation earned at 80% gives 8 points. |

A dash means the complete figure is unavailable. An actual entered as zero counts as a recorded result. A saved schedule with no new target for a period can have zero allocation. The weight is calculated from planned targets even when actuals are still missing. A **known** subtotal adds the available weights or points when part of a period or group is incomplete. The earned percentage requires a complete weight and score.

The screen and PDF show percentages and points to up to four decimal places. CSV preserves the calculated values and includes the activity target and actual used for the range and as-of figures.

Allocated weights and scores are on one scorecard scale. If a perspective has 60% of the scorecard, an objective has 50% within it, and an activity has 40% within that objective, their annual shares are 60%, 30%, and 12%. Each parent adds the allocations and points from its children. For example, contributions of 6% and 4.5% allocation and 4.8 and 4.5 points combine to 10.5% and 9.3 points for the objective. This also works when the activities use different units.

## Trace a calculation

Select an annual, monthly, selected-range, or **As of** cell in the allocation table. The calculation page shows the saved values, substituted formulas, and exact results for that item and period. Use the period links to inspect another column. Select **Back to report** to return to the value you opened, with your report filters and table view restored.

For an activity, the steps show the allocation basis, which monthly values were used, and how achievement and points were calculated. The saved-input table shows the selected months first. Open **Other fiscal months** to inspect reference values. For a scorecard, perspective, or objective, the page lists the child weights and points that make up the total. Follow a child link to trace its calculation for the same period. The annual calculation shows the difference between the configured share and the weight allocated across the full fiscal year.

## How each target method works

### Periodic

For count, number, Ethiopian Birr, minutes, and hours, multiply the annual scorecard share by the month’s approved target divided by the annual target.

For a periodic percentage, the annual target represents an average level. Multiply the annual target by the number of positively planned months in the fiscal year, then use that as the denominator for each month’s target. Months without a positive plan carry no weight. When all scheduled targets equal the annual target, every scheduled month gets an equal share.

Each month with a positive plan earns points from its own plan and actual. Higher-is-better uses actual divided by target. Lower-is-better uses target divided by actual, and a recorded zero actual earns full credit against a positive target. Achievement is capped at 100% for each month. The range and as-of columns add the monthly allocations and capped points.

### Cumulative running totals

For a running amount with non-decreasing saved targets, a month or range uses the difference between its closing target and the target immediately before it begins. **As of** uses the closing target through the end month. July starts at zero. If a running actual falls during a period with a positive target increase, the allocation still uses that increase, and achievement uses the closing target and actual.

Running percentages and running plans with a decrease between saved targets use **planned levels**. The report divides the sum of the positive targets in the period by the sum of the positive targets in the saved fiscal-year schedule, then multiplies by the annual scorecard share. Achievement uses the saved target and actual at the last positively planned month in the period. This method supports a target or result that moves in either direction.

### Cumulative monthly increments

Enter the amount added in each month. The report sums those increments across the month or selected range, or from July for **As of**. Actuals are required in months with positive planned increments.

Running amounts on a non-decreasing plan and cumulative monthly increments multiply the annual scorecard share by the period’s target divided by the annual target. In all cumulative methods, the score is the resulting allocation multiplied by the period’s direction-based achievement, capped at 100%.

For target-based methods, the full-year allocation equals the annual share when the schedule meets the annual target or, for periodic percentages, the annual average. For a planned-level series, distributing across all positive saved levels allocates the full annual share.

## Worked examples

### Periodic target with overachievement and a shortfall

An activity has a 40% annual share and a count target of 100. July plans 25 and records 50. August plans 75 and records 50.

| Period | Allocated weight | Points earned |
| --- | ---: | ---: |
| July | 10% | 10 |
| August | 30% | 20 |
| July–August and As of August | 40% | 30 |

July receives full credit for its 10% share. August earns two thirds of its 30% share. The combined result earns 75% of the allocated weight.

### Periodic percentage with uneven targets

An activity has a 45% annual share and an annual percentage target of 75%. Its three approved monthly targets are 50%, 75%, and 100%. The allocation denominator is 75 × 3 = 225. The months receive 10%, 15%, and 20% respectively. Actuals of 40%, 60%, and 80% earn 8, 12, and 16 points, for 36 points on 45% as of the third month.

### Cumulative salvage sales

An activity has a 20% annual share and an annual target of ETB 5 million. September ends at an ETB 1.5 million cumulative target and ETB 1.2 million actual. October ends at ETB 2.5 million target and ETB 2 million actual.

| Period | Target used | Actual used | Allocated weight | Points earned |
| --- | ---: | ---: | ---: | ---: |
| October | ETB 1,000,000 | ETB 800,000 | 4% | 3.2 |
| As of October | ETB 2,500,000 | ETB 2,000,000 | 10% | 8 |

### Running percentage that falls

A higher-is-better activity has a 20% annual share and two positive saved targets, 90% in July and 70% in August. Its fiscal-year basis is 90 + 70 = 160. The August allocation is 20 × 70 ÷ 160 = 8.75%. An August actual of 56% earns 80% achievement and 7 points. As of August, the period allocation is 20% and the same closing result earns 16 points.

### Lower-is-better cost

A cost activity has a 30% annual share and an ETB 400 annual target. In July its target is ETB 100 and the actual is ETB 125. It receives 7.5% allocation and earns 6 points at 80% achievement. An actual of ETB 0 would earn 7.5 points. An unrecorded actual leaves the 7.5% allocation visible and the score unavailable.

## Resolve unavailable values

- For a missing target or a zero annual target under a target-based method, open the calculation and check its saved plan and annual allocation basis.
- For a missing running amount, check the saved records at the period boundaries. For a planned level, check the actual at the selected observation month shown in the steps.
- For a phased target above or below the annual target, open the annual weight calculation and compare the saved fiscal-year phasing with its annual basis.
- For an incomplete group, open its calculation and follow the child links to see which values are missing.

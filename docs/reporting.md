# Reporting Guide

## What reports show

**Consolidated Reports** presents scorecard performance over a selected fiscal-year range. It uses the same calculation logic as the dashboard and Plans & Actuals workspace, so the figures should agree when the same scorecard and period are selected.

The report can show activity-level details and may include department, perspective, objective, unit, baseline, annual target, plan, actual, achievement, raw achievement, weighted score, status, responsible units, and monthly plan/actual columns.

## Choose the scope and period

1. Open **Consolidated Reports**.
2. Select a scorecard, department, or all accessible departments as appropriate.
3. Select a fiscal year.
4. Select a start and end fiscal month.
5. Check the displayed reporting-period label before reading or exporting the data.

Months must run forward within the fiscal year. If the end month is earlier than the start month, the page reports the issue and falls back to a usable full-year display rather than silently changing your requested range.

## Refine the report

The options panel can narrow the report and choose its presentation. Depending on the available data, it supports detail levels, sections, selected columns, month-by-month detail, planned/unplanned visibility, performance status, perspectives, and objectives.

The report tells you when an option cannot be shown at the chosen level. For example, activity-specific unit values cannot be honestly combined into a higher-level total when activities use different units.

Filters change what you are looking at; they do not change the scorecard or its score. The report identifies hidden rows and active notices so readers can distinguish a filtered view from the complete structure.

## Interpret common values

| Value | Interpretation |
| --- | --- |
| Plan | Aggregated target for the selected months. |
| Actual | Aggregated result for the selected months. |
| Achievement | Reported actual-versus-plan percentage, capped at 100%. |
| Raw achievement | Uncapped actual-versus-plan percentage; useful for seeing overachievement. |
| Weighted score | Achievement after the activity weight is applied. |
| No plan | No positive planned value exists for the relevant period. |

In a multi-department view, each department remains a separate group. The report does not sum raw values across departments.

## Performance weight allocation

**Weight allocation** shows the annual share, monthly allocation and points, selected-range contribution, and fiscal year-to-date contribution. It covers periodic and cumulative activities and adds their contributions to each objective, perspective, and scorecard total. Select a value to open its saved inputs, formula, and contributing rows. See the [Performance weight allocation user manual](performance-weight-allocation.md).

## Export and print

Use **Export data** to create:

- **CSV:** a spreadsheet-friendly comma-separated file, useful for analysis.
- **PDF:** a formatted landscape report for formal sharing or printing.
- **Print view:** your browser’s print dialog.

Exports include the report scope, period, identifier, detail level, filters/options, and generation time. CSV cells are protected against spreadsheet-formula injection when exported.
The performance weight allocation section follows the selected detail level in CSV, PDF, and print.

## Good reporting practice

- Confirm the fiscal-year label and month range.
- Confirm whether you are viewing one department or several.
- Read any notices displayed above the report.
- Do not compare raw figures that use different units.
- Share filtered reports with their filters clearly visible.
- Treat an unavailable score as missing/comparison-not-possible, not as a zero score.

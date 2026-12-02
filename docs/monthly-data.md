# Monthly Plans and Actuals

## Purpose

The **Plans & Actuals** workspace is the operational record for a scorecard. It contains all fiscal months from July through June and calculates annual values, achievement, weighted score, and status from saved values and shows a live preview while editing drafts. Preview figures are not approval.

## Monthly plans

Plans are targets. Users with Edit access to the department can initialize and edit draft or returned plans.

### Initialize plans

Select **Initialize plans** once for a scorecard. The system creates any missing month/activity plan records; it does not overwrite existing plans.

Initial values are calculated from the annual target:

- `PERCENT`: the annual target is placed in every month because fiscal-year percentage values are averaged.
- `COUNT`, `NUMBER`, `MINUTE`, `HOUR`, and `ETB`: the annual target is divided evenly across the 12 months because fiscal-year values are summed.

These rules apply to Periodic metrics. For cumulative running totals, initialization creates increasing YTD targets, ending at the annual target in June. For cumulative monthly increments, it creates increments that sum to the annual target. The metric method is shown on every row and in Excel templates. See [cumulative calculation examples](./calculation-reference.md#cumulative-ytd-metrics).

These are starting values, not necessarily the approved monthly schedule. Edit them where implementation is seasonal or uneven, then select **Save draft plans**. Saving does not send anything for review.

After reviewing the preview and saving your changes, select **Send plans for review**. The structure must be approved first. Active users with Review access review the saved plans and calculations, then approve or return them with a comment. Submitted/approved plans are locked; only a global administrator with Edit access can reopen them with an audit entry. A returned plan can be revised and submitted again.

## Monthly actuals

Actuals are recorded results. Enter a non-negative value in the correct activity and month, then select **Save actuals**.

### One-time entry rule

For users and department administrators, one activity’s actual for one month can be saved once only. A saved zero also locks the field. This preserves the integrity of reported results.

Only a company-wide administrator may explicitly correct a saved actual, with the previous and new values recorded in the audit trail. Department administrators cannot overwrite recorded actuals. Excel imports always skip recorded actuals, including zero.

### Blank versus zero

| What you see | Meaning |
| --- | --- |
| Blank actual | No result has been stored yet. |
| `0` actual | A result of zero has been stored and, for users and department administrators, is locked. |
| Blank plan in a report | No plan was entered for that activity/month. This is not the same as a planned zero. |

## Who can change what

| Person | Plans | New actuals | Previously saved actuals |
| --- | --- | --- | --- |
| User or department administrator with Edit access | Can initialize/edit drafts | Can enter | Cannot change |
| Global administrator with Edit access | Can edit drafts; must reopen locked plans | Can enter | Explicit audited correction |
| User with View access only | View only | Cannot enter | Cannot change |
| User with Review access | Can approve/return submitted plans | Edit access also required | Cannot change |

## Activity status

Status follows measurement direction and the calculated data. Missing actuals in planned months earn zero credit; a recorded zero is distinct from missing data, and meets a positive lower-is-better target.

Status thresholds:

- **Green:** achievement is 100%.
- **Yellow:** achievement is at least 80% and below 100%.
- **Red:** achievement is below 80%.
- **No plan:** there is no positive plan, so achievement cannot be calculated.

Read [Calculation reference](./calculation-reference.md) for the full rules, including how percentages and other units aggregate over several months.

## Data-quality checks

- Values must be finite, non-negative numbers.
- Each value must belong to an activity in the selected scorecard.
- The system stores actuals against the correct calendar month even though the screen shows fiscal months.
- A failed batch save is not partially written; correct the reported issue and submit again.

## Recommended monthly routine

1. Confirm that the month’s plan is accurate.
2. Collect and verify source evidence for each actual.
3. Enter actuals before the reporting deadline.
4. Save and confirm the success message.
5. Review red, yellow, no-plan, and missing-value items with the responsible department.

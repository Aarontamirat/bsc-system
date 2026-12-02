# Scorecard Guide

## Before creating a scorecard

Decide the fiscal year, responsible department, performance perspectives, objectives, activities, measurements, annual targets, baselines, and accountable units. A scorecard should be agreed by the department before it is entered into the system.

## Create a scorecard

A user or administrator in the owning department opens **Scorecards**, selects **Create scorecard**, chooses a department and fiscal year, then opens the newly created scorecard. The scorecard starts as a draft.

Only one scorecard may exist for a department in one fiscal year. A user needs Create access to start a scorecard and Edit access to build or change its draft structure. These rights may be granted for any individual department under **Users → Department access**.

## Build the structure

### Perspectives

A perspective is a broad area of performance, such as service delivery or organizational capacity. Add each perspective with a name and weight.

### Objectives

Under each perspective, add one or more objectives. An objective is a specific result the perspective should achieve. Add its name and weight.

### Activities

Under each objective, add one or more measurable activities. For each one provide:

| Field | What to enter |
| --- | --- |
| Name | A clear, measurable activity or indicator name. |
| Weight | Its importance within the objective. |
| Unit of measure | `PERCENT`, `COUNT`, `NUMBER`, `MINUTE`, `HOUR`, or `ETB`. |
| Measurement direction | Choose higher-is-better or lower-is-better to match the indicator. |
| Target metric method | Periodic, cumulative running YTD totals, or cumulative monthly increments. Choose before saving monthly data. |
| Annual target | The expected result for the full fiscal year. |
| Baseline | The starting value, if applicable. |
| Remark | Optional explanatory note. |
| Responsible units | At least one linked department or free-text responsible unit. Unmatched names are preserved, not refused. |

Weights must be greater than zero and no individual weight can exceed 100%.

## Weight rules

The editor prevents a sibling group from exceeding 100% while the scorecard is a draft. Before validation, every level must total exactly 100%:

| Level | Must total |
| --- | --- |
| All perspectives in the scorecard | 100% |
| Objectives under each perspective | 100% |
| Activities under each objective | 100% |

Every perspective must contain an objective, and every objective must contain an activity. Validation explains the first incomplete or incorrectly weighted area it finds.

## Verify, submit, and approve

1. Select **Validate scorecard** after the details and weights are complete. Verification is a local check, not approval.
2. Select **Send for review** explicitly. Active users with View and Review access receive notifications.
3. A parent reviewer opens the scorecard, inspects its structure and calculations, then approves or returns it with a required comment.
4. Only an approved structure is **Ready**. A returned structure is editable; changes clear verification, so verify and submit again.

The immediate parent remains recorded as reporting context. Active users with View and Review access to the owning department receive review notifications and can decide the submission. Administrators can assign these rights to any user or department, including a parent reviewer.

Submitted and approved structures are locked for all accounts. A company-wide administrator must use the audited **Reopen** control before changing one. Reopening a structure also resets plan approval, since plans depend on that structure. Drafts remain editable after local verification.

## Deletion and historical data

Only an authorized administrator can delete a draft scorecard without monthly plans or actuals. This protects historical performance records from accidental destruction. If operational data already exists, retain the scorecard and use reports to explain any correction or replacement.

## Good design practices

- Use activities that can be measured regularly and objectively.
- Give each activity one unambiguous unit of measure.
- Avoid duplicate activity names beneath the same objective.
- Use practical monthly plans; an even split is only a starting point.
- Assign the departments that are truly accountable for each activity.
- Review weights with leadership before validation.

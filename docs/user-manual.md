# User Manual

This guide is written for people who use the BSC System in their daily work. You do not need technical knowledge to follow it.

For an illustrated guide with screenshots, worked examples and reference tables, [open the PDF manual](./manual/BSC_System_User_Manual.pdf) or [use the editable training PowerPoint](./manual/BSC_System_User_Manual_Training_2026.pptx).

## Before you begin

You need:

- a username and password from your administrator;
- a current scorecard for your department; and
- the figures or records needed to report your monthly actual results.

Use a current version of Chrome, Edge, Firefox, or Safari. Keep your password private.

## Sign in and sign out

1. Open the web address given by your organization.
2. Type your username and password.
3. Select **Sign in**.
4. To leave the system, open the user menu in the top bar and select **Sign out**.

Your session ends after eight hours. If you see the sign-in screen again, sign in normally.

## Understanding the menu

The left menu is divided into **Workspace** and, for administrators, **Administration**.

- **Dashboard** gives a quick picture of performance.
- **Scorecards** shows what your department is measuring and how it is weighted.
- **Plans & Actuals** is where monthly figures are viewed or entered.
- **Consolidated Reports** is where you create detailed reports and exports.
- **Excel Import** lets department users/admins import the same data under the same permissions.
- The top-right **notification bell** opens a private notification drawer; it is not a sidebar menu.

Some options may not be visible because your account does not have permission to use them.

## Your usual monthly task: enter actual results

Use this process once you have a verified figure for the month.

1. Select **Plans & Actuals**.
2. If necessary, choose the correct department scorecard from the list at the top.
3. Find the activity you are reporting. The perspective and objective headings help you locate it.
4. Use the lower **Actual** row for that activity, not the upper **Plan** row.
5. Enter the result under the correct month. The fiscal months run from July to June.
6. Check the unit shown beside the activity. Enter the value in that unit—for example, a percentage, count, hours, or ETB.
7. Select **Save actuals**.
8. Wait for the success message, then refresh or review the row to confirm the saved value.

### Very important: actual values lock after saving

For users and department administrators, an actual value can be saved only once. This includes a value of `0`. A blank cell means “not entered yet”; a saved zero means “zero was the result” and locks the cell.

If you discover an error after saving, do not try to work around it. Tell your department administrator, who must escalate the correction to the company-wide administrator. Only that global administrator can make an explicit audited correction.

### Before you save

- Make sure you are using the correct activity and month.
- Check the unit. Do not enter money where a percentage is expected, or hours where a count is expected.
- Use zero only when the true result is zero.
- Save only values that are final enough to report.

## Reading Plans & Actuals

Each activity row shows its unit, weight, monthly values, annual plan, annual actual, achievement, weighted score, and status.

- **Plan** is the target for a month.
- **Actual** is the result achieved in that month.
- **Annual plan** and **annual actual** summarize the fiscal year according to the activity’s unit.
- **Achievement** compares actual performance with the plan.
- **Score** applies the activity’s weight to the achievement.
- **Status** indicates whether performance is on track.

If a value is read-only, your account can view it but is not allowed to change it.

## Create scorecards and draft plans

Users with Create/Edit access can maintain a department's draft scorecard. Build its perspectives, objectives and activities, set measurement directions and target metric methods, and validate its weights. Then explicitly **Send for review**. Users with Review access approve or return it with comments. Verification alone is not approval.

Save monthly plans using **Save draft plans**. The workspace previews calculations while you edit; saving never automatically submits. Once the structure is approved and your plan edits are saved, use **Send plans for review**.

Submitted and approved structures/plans lock. Returned records can be revised and resubmitted. A company-wide administrator can reopen locked records with audit history.

## Use notifications

Open the bell beside your account badge. The badge counts unread notifications. Use **All** or **Unread**, open a notification to reach its review record, or mark one/all as read. The drawer refreshes periodically while the page is visible. Parent reviewers can inspect the scorecard and plans/calculations before approving or returning it.

## Read the dashboard

1. Select **Dashboard**.
2. Choose a department from your assigned departments and a fiscal year.
3. Choose **Month**, **Quarter**, **Year to date**, or **Whole fiscal year**, then the month or quarter.
4. Choose **All perspectives** or one perspective. Every metric follows these filters.
5. Read the department score, targets met, actual coverage, perspective charts, trend and activities needing attention.
6. Use **Enter results** or **View monthly results** to open the selected scorecard's monthly data. **Open report** carries the filters into reporting.

In **Perspectives in detail**, change **Slice size** to earned score contribution, planned activities or assigned weights. Click a legend row to highlight its slice. The share of a pie slice is different from its achievement; both are labelled. The trend shows the full fiscal year for the selected department and perspective.

The dashboard labels are simple:

- **On track:** score is 100 or above.
- **Watch:** score is from 80 up to but below 100.
- **Behind:** score is below 80.
- **No score:** the system does not have a comparable score for that period.

The dashboard reports one department at a time. Missing scores display as unavailable. If no department is assigned, ask an Administration administrator to configure **Users → Department access**. Rights do not automatically include subordinate departments.

## Enter cumulative YTD results

Check the **Target metric method** shown beside each activity. For **running totals**, enter the total achieved since July under each reporting month. For **monthly increments**, enter only the new amount achieved that month; the system adds it to earlier fiscal months. Periodic activities continue to use each month's standalone value.

For example, July, August and September running actuals of `80, 180, 240` equal monthly increments of `80, 100, 60`. With a September YTD target of `300`, both methods score `80%`. A missing September snapshot cannot reuse August's total. Missing required increments receive no credit.

Use **Preview period** in Plans & Actuals to inspect a month's performance before saving. Cumulative activities use July through that month; periodic activities use that month. Actuals still lock after saving.

## Create and export a report

1. Select **Consolidated Reports**.
2. Choose the scorecard or department you need, if the controls are available.
3. Select the fiscal year and start/end months.
4. Use the report options to choose detail level, sections, filters, and columns.
5. Review the report on screen.
6. Select **Export data** and choose **CSV** or **PDF**, or choose **Print view**.

A CSV file opens well in spreadsheet software. A PDF is better for formal sharing and printing. Always check the report period and filters in the export before using it as an official record.

## Common words in the system

| Word          | Meaning                                                                           |
| ------------- | --------------------------------------------------------------------------------- |
| Fiscal year   | The reporting year from July to June.                                             |
| Perspective   | A broad performance area.                                                         |
| Objective     | A specific outcome within a perspective.                                          |
| Activity      | A measurable item that receives monthly plans and actuals.                        |
| Weight        | The importance of an item, expressed as a percentage.                             |
| Baseline      | The starting value before improvement work.                                       |
| Annual target | The expected result for the whole fiscal year.                                    |
| Plan          | The expected value for a particular month.                                        |
| Actual        | The result actually achieved for a month.                                         |
| Validation    | The check that confirms a scorecard structure is complete and correctly weighted. |

## When something does not work

- **You cannot sign in:** check the spelling of your username and password, then contact your administrator.
- **You cannot type in a field:** it may be locked because it was already saved, its structure or plans may be awaiting review or approved, or it may belong to a read-only department.
- **Your score is missing:** check that a plan exists for the selected period. A result cannot be scored without a positive plan.
- **You entered the wrong actual:** ask for an audited company-wide administrator correction; do not create a duplicate or use another activity to compensate.

For more help, see [Troubleshooting](./troubleshooting.md).

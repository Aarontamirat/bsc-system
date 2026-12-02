# Administrator Guide

Administrators maintain the organizational setup and the data structure that users report against. Work in this order when implementing the system for a new department or fiscal year.

## 1. Set up departments

Open **Administration > Departments**.

Company-wide administrators can create departments, add descriptions, choose a parent department, activate or deactivate departments, and manage the hierarchy.

- A parent records the reporting relationship. View and Review access require explicit grants for each department.
- A department cannot be its own parent or a descendant of itself.
- Inactive departments are retained for history but do not appear in dashboards or data-entry pickers.
- A department can be deleted only when it has no users, scorecards, activity responsibilities, or sub-departments.
- The department named **Administration** is protected. It must remain active and retain its name because it identifies company-wide administrators.

Administrators outside the Administration department can manage only their own department profile. Data visibility and edits require explicit department grants.

## 2. Create accounts

Open **Administration > Users** and complete the **Create user** form.

For each person choose:

- a unique username;
- an initial password of at least 12 characters;
- `USER` or `ADMIN` role;
- the home department; and
- whether the account is active.

Give ordinary staff the `USER` role and assign the data rights they need. `ADMIN` is for account/department management. An ADMIN assigned to `Administration` can manage all accounts and configure department access, while their own data access still follows grants.

### Assign department access

An Administration administrator opens **Users**, expands a user's **Department access** section, and selects View, Create scorecards, Edit, Delete scorecards and Review for each department. **Add view: home + direct reports** adds only those individual rows; it never includes deeper departments. Use search to find unrelated departments that also need access. Select **Save department access** to apply and audit the changes.

View is required for other rights. Edit includes draft structure, monthly plans, validation and new actuals. Review grants approval or rejection independently of Edit. New accounts start with home View/Create/Edit access only. Changing their home department does not move or remove grants, so review them explicitly after reassignment.

To disable access without removing historical records, edit the account and clear **Active**. An inactive account cannot sign in.

## 3. Create the annual scorecard

Open **Scorecards**, select **Create scorecard**, and choose the department and fiscal year. A department can have only one scorecard for each fiscal year.

Build the hierarchy in this order:

1. Add perspectives.
2. Add objectives under each perspective.
3. Add activities under each objective.
4. For every activity, choose a unit, annual target, baseline, weight, remarks if useful, measurement direction, and at least one linked department or free-text responsible unit.
5. Check totals and select **Validate scorecard**.
6. Explicitly send the structure for immediate-parent review. An active parent user/admin must approve it before it is ready; returned submissions include a comment.

Read [Scorecard guide](./scorecards.md) before building one for the first time.

## 4. Prepare monthly plans

After creating the scorecard, open **Plans & Actuals** and select the scorecard.

1. Select **Initialize plans** to create all 12 monthly plan records.
2. Review the initial distribution.
   - Percentage activities receive the annual target in each month, because their annual value is an average.
   - Count, number, minute, hour, and ETB activities are initially split evenly across 12 months.
3. Adjust monthly plans to match the real implementation schedule.
4. Review the live calculation preview and select **Save draft plans**.
5. Once the structure is approved and draft changes are saved, select **Send plans for review**.
6. An assigned reviewer approves or returns the plans.

Users and administrators in the owning department can initialize/edit draft or returned plans. Submitted/approved structures and plans lock. Only a global administrator can reopen them through the audited workflow; reopening a structure resets plan approval.

## 5. Oversee actual data

Users and department administrators can enter new actuals wherever they have Edit access. Recorded actuals, including zero, are locked for both roles. Only a global administrator with Edit access may explicitly correct an existing actual, and its previous/new values are audited.

For a company-wide administrator correcting an actual:

1. Confirm the source record and the correct month.
2. Confirm that the value belongs to the selected activity and unit.
3. Enter the corrected value and save.
4. Inform the relevant staff that the reported history changed.

## 6. Use Excel when it is the right tool

Open **Administration > Excel Import** to download an approved template or upload completed information. Choose the correct department, fiscal year, scorecard, and workflow. Uploading first runs validation; nothing is stored until you explicitly confirm the import.

Use the [Excel import guide](./excel-import.md) for the full procedure. Do not copy a workbook made for one scorecard into another scorecard’s import—its hidden context prevents this intentionally.

## Routine administration checklist

At the beginning of a fiscal year:

- Confirm departments and reporting relationships.
- Confirm active accounts and minimum required access.
- Create, verify, submit and obtain immediate-parent approval for each scorecard.
- Save/preview draft plans, submit and obtain immediate-parent approval.
- Explain the one-time actual-entry rule to reporting staff.

Each month:

- Confirm that monthly actuals are entered.
- Investigate missing plans, missing actuals, and `No plan` statuses.
- Review dashboard and consolidated reports.
- Escalate actual corrections to a global administrator after confirming the source.
- Use the top-right notification bell to review pending work, returns and approvals.

At year end:

- Export/print final reports as required by your records policy.
- Keep the scorecard and data intact; do not delete historical scorecards with operational data.

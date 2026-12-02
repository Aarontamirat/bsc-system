# Troubleshooting

## Sign-in and account issues

| Problem | Likely cause | What to do |
| --- | --- | --- |
| “Invalid credentials” or sign-in fails | Incorrect username/password or inactive account | Check spelling and contact an administrator to reset/activate the account. |
| Application fails immediately after startup with `AUTH_SECRET is not configured` | Required environment variable is missing | Add a long random `AUTH_SECRET`, then restart the application. |
| Seed fails because password is too short | `SEED_ADMIN_PASSWORD` has fewer than 12 characters | Set a stronger password and run the seed again. |
| User cannot see an expected menu option | Account role does not permit it | Confirm the user’s role and home department. |

## Scorecard issues

| Problem | Likely cause | What to do |
| --- | --- | --- |
| Validation fails | Missing perspective/objective/activity or one/more weight totals are not 100% | Read the validation message, complete the missing level, and make each sibling group total 100%. |
| Cannot add or change a structure item | Wrong department, or structure is submitted/approved | Owners edit draft/returned structures; ask a global administrator to reopen locked records. |
| Cannot delete scorecard | Monthly plans or actuals already exist | Retain the historical scorecard; deletion is intentionally blocked. |
| Weight cannot be saved | It is zero, above 100%, or would make the sibling total exceed 100% | Correct the distribution before saving. |

## Plans and actuals issues

| Problem | Likely cause | What to do |
| --- | --- | --- |
| Plan field is read-only | Plans are submitted/approved, or belong to another department | Owners edit draft/returned plans; global administrators can reopen locked plans. |
| Actual field is locked | An actual, including zero, was already saved | Escalate to the company-wide administrator for an explicit audited correction; department admins cannot overwrite it. |
| Cannot save actual | Negative, invalid, or non-finite number; or wrong scorecard/activity | Use a non-negative number and confirm the selected scorecard and month. |
| No score / No plan | No positive plan exists for the selected period | Review the selected period and enter/submit a draft plan in the owning department. |
| Parent department cannot edit a child department | Descendant access is intentionally view-only | The child department’s user/admin must edit it, unless a company-wide administrator is handling it. |

## Reporting issues

| Problem | Likely cause | What to do |
| --- | --- | --- |
| Report shows unexpected period | Incorrect fiscal year or range selection | Check the period label; fiscal years run July–June. |
| Report does not show a column | Column is unavailable for the selected level or not selected | Use activity-level detail or choose the column in the options panel. |
| Department is absent from dashboard filters | View access is not assigned, or the department is inactive | Ask an Administration administrator to review Users → Department access. |
| PDF/CSV has fewer rows than expected | Filters hide rows | Review the report’s active filters and hidden-row notices. |

## Excel import issues

| Problem | Likely cause | What to do |
| --- | --- | --- |
| Workbook is rejected before preview | Not an `.xlsx`, too large, macro-enabled, or invalid file | Use the downloaded `.xlsx` template and keep it under 5 MB. |
| Context mismatch | Workbook was downloaded for a different department/year/scorecard | Download a new template for the exact target. |
| Formula cell rejected | Import intentionally does not evaluate formulas | Replace the formula with its verified numeric value. |
| One row blocks import | Imports are all-or-nothing | Use the sheet/row/column error details, correct every error, and upload again. |
| Responsible name warning | Name has no unique exact department match | It is preserved as free text and does not block import. |
| Imported actual skipped | That month already has a recorded actual | Existing values are immutable; imports do not overwrite them. |
| Structure replacement refused | Plans or actuals already exist | Do not replace the structure by import; protect historical data and use an appropriate approved process. |

## Installation and database issues

| Problem | Likely cause | What to do |
| --- | --- | --- |
| Prisma cannot connect | Incorrect `DATABASE_URL`, database stopped, or network blocked | Confirm host, port, database, credentials, and PostgreSQL availability. |
| Application build fails after dependency changes | Prisma Client is stale | Run `npm run db:generate`, then build again. |
| Database does not exist | Configured database name is missing | Restore the intended database or confirm the correct connection; do not switch to an unrelated database. |
| Migrations not applied | Deployment skipped migration command | Run `npx prisma migrate deploy --config prisma7.config.ts` against the correct database. |
| Docker app cannot reach database | Compose service/env configuration mismatch | Confirm the `DATABASE_URL` host is `postgres` inside Compose and inspect service logs. |

## When escalating an issue

Include the page name, user role, department, selected scorecard/fiscal period, exact error message, and steps that caused the issue. Never send passwords or full connection strings in a support message.

# Department Balanced Scorecard System

Production-oriented internal/LAN Balanced Scorecard application built with Next.js App Router, Auth.js credentials auth, Prisma 7, PostgreSQL, Tailwind CSS, and shadcn/Base UI components.

## Requirements

- Node.js 24+
- PostgreSQL 16+
- npm

## Local Setup

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL`, `AUTH_SECRET`, `SEED_ADMIN_USERNAME`, and `SEED_ADMIN_PASSWORD`.
3. Install dependencies:

```bash
npm ci
```

4. Generate Prisma Client and apply migrations:

```bash
npm run db:generate
npx prisma migrate deploy --config prisma7.config.ts
```

5. Seed the initial admin account:

```bash
npm run db:seed
```

6. Start the application:

```bash
npm run dev
```

Open `http://localhost:3000`.

## Docker / LAN

Update secrets and passwords in `docker-compose.yml`, then run:

```bash
docker compose up --build
```

After the web container starts, seed the admin user once:

```bash
docker compose exec web npm run db:seed
```

Open `http://localhost:3000` from the host. For LAN access, expose port `3000` on the host machine or place a reverse proxy in front of the app.

## Validation Commands

```bash
npx prisma validate --config prisma7.config.ts
npm run db:generate
npm run test:bsc
npm run test:excel
npm run test:permissions
npm run test:report
npm run test:options
npm run test:workflow
npm run test:access-cumulative
npx tsc --noEmit
npm run lint
npm run build
npm run verify:auth
```

## First End-to-End BSC Test

Use the [operational smoke test](docs/operations.md#first-operational-test) to verify A > B > C immediate-parent routing, both-role reviewers, draft previews, submission locks, one-time actuals and Excel persistence.

The automated `npm run test:workflow` creates a uniquely named isolated PostgreSQL database, applies all migrations and removes only its own database. It requires a local account with `CREATEDB` and never modifies the configured application database.

## Approval workflow

Users with the relevant department grants create/edit/verify draft scorecards. Review notifications go to active accounts with View and Review rights for the owning department. The immediate parent remains recorded as reporting context. Only approval makes a record ready; returned records can be revised and resubmitted.

Plans have a separate draft/save/preview/submit/approve flow. Saving never auto-submits. Submitted/approved structures and plans are locked, including for department admins. A global administrator must reopen them through the audited workflow; reopening the structure resets plan approval.

Recorded actuals (including zero) cannot be overwritten by users or department admins. Only a global administrator can explicitly correct them with previous/new-value audit entries. Imports always skip recorded actuals.

The top-right bell opens private notifications with unread counts and direct review links. The dashboard displays one accessible department, with fiscal-year, month/quarter/YTD/year and perspective filters. It includes a perspective pie chart, achievement bars, score trend, reporting coverage and actionable review queue. It does not compute company-wide scores.

## Department access and cumulative metrics

Administration administrators configure every user's View, Create scorecards, Edit, Delete scorecards and Review rights under **Users → Department access**. Grants apply to individual departments and never propagate through the hierarchy, even for global administrators. Rights are audited and checked on every request. The migration gives existing accounts home/direct-child grants and preserves global administrator reach as explicit grants; new accounts receive home access only.

Activities support `PERIODIC`, `CUMULATIVE_YTD` (running totals) and `CUMULATIVE_DELTA` (monthly increments), independently of unit and direction. Cumulative scores compare actual versus target from July through the selected period end. Snapshots are never added together; increments are summed with Decimal arithmetic. Choose the method before saving monthly data. Reports and Excel templates preserve the method.

The migration is `20261106120000_department_access_and_cumulative_targets`. Apply it with `npx prisma migrate deploy --config prisma7.config.ts`, then run `npm run db:generate`. See [access rules](docs/access-and-security.md) and [calculation examples](docs/calculation-reference.md).

## Excel Templates and Import

Users and administrators can prepare scorecard data offline and load it back through
`Administration > Excel Import` (`/admin/import`).

### Permission model

| Actor | Structure import | Plans / Actuals import |
| --- | --- | --- |
| Any user or administrator | Create grant for a new scorecard; Edit grant to replace a draft | Edit grant for the scorecard's department |

Import rights are checked against explicit grants on each request. A parent relationship alone permits neither viewing nor importing data.

### The three workflows

| Template | Creates / updates | Notes |
| --- | --- | --- |
| Scorecard structure | A department's scorecard for one fiscal year, or the whole structure of an existing draft | Sibling weights must never exceed 100%. Replacing a structure is refused outright when the scorecard already has monthly plans or actuals. |
| Monthly plans | Planned values per activity per fiscal month | Owner users/admins may edit draft/returned plans; imports do not auto-submit. |
| Monthly actuals | Actual values per activity per fiscal month | Imports go through the same service as manual entry and always skip recorded actuals. No import overwrites an actual. |

Each download is a real `.xlsx` workbook containing:

- an **Instructions** sheet describing the rules for that workflow;
- a hidden **Context** sheet recording the department, fiscal year and scorecard
  the template was generated for — a workbook produced for one scorecard is
  rejected when uploaded against another;
- a hidden **Lists** sheet that backs the unit-of-measure dropdown;
- the data sheets themselves, prefilled with trusted identifiers (activity IDs,
  names, perspectives, objectives, units, weights) so a row always maps back to
  one activity. Structure workbooks additionally use temporary expression keys
  (`P1`, `O2`, `A3`) that must be unique, so objectives and activities resolve
  to the right parent while you fill the file in.

Empty structure templates include editable linked examples with both measurement directions. Unmatched responsible-unit names are retained as free-text labels with warnings, not import errors. Imported plans/actuals appear in the same workspace as manual entries.

### Import behaviour

- **Nothing is written until you confirm.** Uploading a workbook runs a full
  check first and reports what would be created, changed, overwritten or
  rejected, with row-level messages naming the sheet, row, column, value and
  what to do.
- **Imports are all-or-nothing.** One rejected row blocks the whole import.
- **Overwriting requires an explicit confirmation**, and the confirmation is
  verified on the server, not in the browser.
- **Formulas, macros and external links are never executed.** A cell containing
  a formula is reported as an error instead of being evaluated; `.xlsm` files
  are refused. Uploads are limited to `.xlsx`, 5 MB, and a bounded number of
  sheets and rows.
- **Existing plans and actuals are never deleted by an import.** Only the
  documented workflows change them, and they keep their locking rules.

## Notes

The [calculation audit](docs/audits/calculation-audit-2026-11-06.md) documents confirmed defects, implemented fixes and test evidence. Run `npm run test:calculations` for the regression suites and project checks, or `npm run test:calculations -- --browser` to include an isolated production build and real browser/save/export checks. Database tests create and remove disposable PostgreSQL databases.

- Fiscal year runs July through June.
- Fiscal month indexes are July `0` through June `11`; identifiers such as
  `FY2027-M3` are shared by reports, exports and Excel templates.
- Achievement is capped at 100% in the single calculation module
  (`src/lib/bsc-calculations.ts`). Over-achievement is kept only as a raw ratio
  and never increases a reported percentage or a weighted score.
- Unit of measure `ETB` (Ethiopian Birr) is a monetary unit: periodic amounts are
  summed; cumulative metrics follow their entry method. Money is displayed with two decimals. No currency
  conversion is ever performed.
- Server actions authenticate and authorize every mutation.
- Client components receive serializable DTOs and do not import Prisma or server-only services.

SIMPLIFIED

npm ci
npm run db:generate
npx prisma migrate deploy --config prisma7.config.ts
npm run db:seed
npm run dev

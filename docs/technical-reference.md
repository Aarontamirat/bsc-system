# Technical Reference

## Architecture

The application is built with Next.js App Router, React, Auth.js credentials authentication, Prisma ORM 7, PostgreSQL, Tailwind CSS, and shadcn/Base UI components.

Server actions and server-side services perform mutations. Client components receive serializable data-transfer objects and do not import Prisma or server-only services.

## Repository map

| Path | Responsibility |
| --- | --- |
| `src/app/` | Routes, layouts, server actions, and API route handlers. |
| `src/components/` | User interface components for scorecards, reports, data entry, layout, and administration. |
| `src/lib/services/` | Server-side business services for scorecards, monthly data, reports, dashboard, administration, and Excel import. |
| `src/lib/bsc-calculations.ts` | Central fiscal-calendar, aggregation, score, status, and weight calculations. |
| `src/lib/department-scope.ts` | Loads department grants and enforces visibility and mutation rights. |
| `src/lib/department-permissions.ts` | Independent View, Create, Edit, Delete and Review grant definitions. |
| `src/lib/target-metric.ts` | Periodic and cumulative metric entry methods and labels. |
| `src/lib/excel/` | Workbook templates, parsing, types, and workbook utilities. |
| `prisma/schema.prisma` | Database schema. |
| `prisma/migrations/` | Versioned database migrations. |
| `prisma/seed.ts` | Default departments and initial administrator seed. |
| `scripts/` | Targeted verification and administration scripts. |

## Main routes

| Route | Purpose |
| --- | --- |
| `/login` | Sign-in page. |
| `/dashboard` | Accessible-department performance dashboard with period and perspective filters. |
| `/scorecards` | Scorecard list and creation. |
| `/scorecards/[scorecardId]` | Scorecard structure editor/viewer. |
| `/data-entry` | Monthly plans and actuals workspace. |
| `/reports` | Consolidated report workspace. |
| `/admin/departments` | Department administration. |
| `/admin/users` | User administration / own-account editing context. |
| `/admin/import` | Excel templates and import. |
| `/api/notifications` | Authenticated private/no-store notification list and unread count. |
| `/notifications` | Optional full-page notification view; entry point is the top-right bell. |
| `/api/auth/[...nextauth]` | Auth.js authentication handler. |

## Data model

```text
Department ──< User
     │
     └──< Scorecard (one per department + fiscal year)
              └──< Perspective ──< Objective ──< Activity
                                                  ├──< MonthlyPlan
                                                  ├──< MonthlyActual
                                                  └──< ActivityResponsibleUnit >── Department
```

`Department` has an optional parent department. `UserDepartmentAccess` grants independent permissions to a user for one department. `Activity.targetMetricMode` selects periodic values, cumulative YTD snapshots, or cumulative monthly increments. `MonthlyPlan` is unique by scorecard, activity, fiscal year, and fiscal month index. `MonthlyActual` is unique by scorecard, activity, calendar year, and calendar month.

## Service boundaries

- `scorecard.service.ts`: scorecard identity, list/read/create/update, validation, deletion.
- `scorecard-structure.service.ts`: perspectives, objectives, activities, responsibility assignments, and structural invalidation.
- `monthly-data.service.ts`: workspace assembly, plan initialization/saves, and actual locking/corrections.
- `scorecard-evaluation.ts`: loaded-scorecard evaluation shared by reporting, dashboard, and monthly workspace.
- `report.service.ts`: selected scope, period, columns/options, report view, and totals.
- `dashboard.service.ts`: selected department/period/perspective analytics, charts and review queue.
- `excel-import.service.ts`: template generation, preview/validation, and confirmed import.
- `review.service.ts`: submission to assigned reviewers, approval/return, audited reopen, notifications and actual-correction audit.
- `scorecard-write.ts`: shared transaction context and scorecard row lock; review transitions serialize with edits. Monthly writes use the same row lock and re-read through the transaction client.
- `admin.service.ts`: department and user administration.

## Business-rule sources of truth

Keep these modules authoritative; do not duplicate their rules in a UI component:

| Rule | Source |
| --- | --- |
| Fiscal calendar, unit aggregation, achievement, statuses, weights | `src/lib/bsc-calculations.ts` |
| Department visibility and writability | `src/lib/department-scope.ts` |
| Company-wide Administrator department name | `src/lib/administration.ts` |
| Scorecard structure mutation/validation | Scorecard service modules |
| Assigned-reviewer permissions and ready/lock state | `src/lib/services/review.service.ts` |
| Monthly entry and correction locks | `src/lib/services/monthly-data.service.ts` |

## Testing and verification scripts

| Command | Focus |
| --- | --- |
| `npm run test:bsc` | BSC calculation rules. |
| `npm run test:report` | Report/export behavior. |
| `npm run test:excel` | Excel templates/import behavior. |
| `npm run test:permissions` | Permission and scope behavior. |
| `npm run test:options` | Report option behavior. |
| `npm run test:workflow` | Isolated PostgreSQL migrations, hierarchy/review/locks, imports/display, notifications and dashboard integration. Requires CREATEDB; removes only its own test database. |
| `npm run test:access-cumulative` | Isolated migration grants, independent permissions and revocation, cumulative scoring, dashboard filters, reports and templates. |
| `npm run verify:auth` | Authentication verification. |
| `npm run reset:admin` | Administrator password-reset workflow. |

`Activity.responsibleUnitLabels` preserves unlinked/free-text responsibility names alongside linked `ActivityResponsibleUnit` records. A spelling mismatch is a warning, not an import failure. Both are included in evaluation and template exports.

## Change guidance

When changing a domain rule, first locate its central service/calculation module, update verification coverage, and update the corresponding document in `docs/`. Preserve server-side permission checks even when a UI already hides controls.

# BSC System Developer Reference

This reference describes the Department Balanced Scorecard System at repository revision `4847cd0`, reviewed on 7 December 2026. It covers the application, its data and calculation rules, the permissions that govern each workflow, and the tooling used to run and verify it.

## Contents

- [System architecture and request flow](#system-architecture-and-request-flow)
- [Routes and server actions](#routes-and-server-actions)
- [Database and migrations](#database-and-migrations)
- [Authentication and department access](#authentication-and-department-access)
- [Department and account administration](#department-and-account-administration)
- [Scorecard structure](#scorecard-structure)
- [Monthly plans and actuals](#monthly-plans-and-actuals)
- [Calculation engine](#calculation-engine)
- [Review, auditing, and notifications](#review-auditing-and-notifications)
- [Dashboard](#dashboard)
- [Reports and exports](#reports-and-exports)
- [Excel templates and import](#excel-templates-and-import)
- [Configuration and operations](#configuration-and-operations)
- [Verification and troubleshooting](#verification-and-troubleshooting)
- [Source and artifact index](#source-and-artifact-index)

## System architecture and request flow

BSC is an internal web application for managing department performance. A department can own one scorecard per July–June fiscal year. A perspective is a category of performance, an objective describes a goal within it, and an activity is the measured KPI with a unit, target, and result. Assigned users design and verify the structure, save monthly targets, submit the structure and plans for independent reviews, record actual performance, and inspect or export the resulting scores.

The application runs as one Next.js App Router project with a PostgreSQL database. Next.js `16.3.3` and React `19.2.8` provide server-rendered pages, interactive React components, Server Actions, and Route Handlers. Auth.js 5 credentials sessions identify users. Prisma 7.10 uses the PostgreSQL `pg` driver adapter. Decimal.js handles scoring and input precision. The package is private, ESM, version `0.1.0`, with TypeScript strict mode and the `@/` alias for `src/`. [Package manifest](../package.json) · [Lockfile](../package-lock.json) · [TypeScript configuration](../tsconfig.json) · [Next configuration](../next.config.ts)

```mermaid
flowchart LR
    UI["Browser UI"]
    Pages["App Router pages"]
    Entry["Server Actions and Route Handlers"]
    Identity["Current account and department grants"]
    Services["Business services"]
    Engine["Shared scoring engine"]
    DB[("PostgreSQL")]
    UI --> Pages
    UI --> Entry
    Pages --> Identity
    Entry --> Identity
    Identity --> DB
    Pages --> Services
    Entry --> Services
    Services --> DB
    Services --> Engine
    UI -->|Unsaved monthly preview| Engine
```

1. `proxy.ts` defines an early session check for builds that register it. The protected layout reloads the active account from PostgreSQL and renders the application shell. Feature entry points resolve an authenticated actor and query current department grants.
2. Server pages compose database-backed service results into props. Dashboard, data entry, reports, department administration, user administration, and Excel import explicitly opt into dynamic rendering. User-specific calculations and records travel to the browser as data transfer objects (DTOs), with decimal strings and presence flags where numeric display alone would lose information.
3. Forms and interactive clients call server actions for feature writes. Excel binaries use separate HTTP handlers. Services enforce authorization, record ownership, input rules, and workflow locks before writing. Actions revalidate the pages listed in each feature section.
4. `scorecard-evaluation.ts` translates stored rows into calculation inputs and shapes the outputs consumed by monthly entry, reports, and dashboard. The unsaved monthly preview uses the same pure calculation module in the browser. Reports pass the server-built view to browser print, CSV, and PDF rendering.

[Proxy](../proxy.ts) · [Protected layout](<../src/app/(protected)/layout.tsx>) · [Actor resolution](../src/lib/scorecard-actor.ts) · [Stored evaluation](../src/lib/services/scorecard-evaluation.ts) · [Calculation engine](../src/lib/bsc-calculations.ts)

### UI composition

The root layout sets English language, app title and description, a robots no-index/no-follow directive, and a top-right Sonner toaster. The protected shell uses client state for sidebar collapse, a mobile navigation sheet, a route-aware header, the notification bell, and an Account and sign-out menu. Navigation filters by role for link visibility. The menu exposes Account to both roles through `/admin/users`. Tailwind CSS 4 loads through PostCSS and `globals.css`. The shadcn `base-nova` primitives wrap Base UI with CSS tokens and variants. Lucide supplies icons. The scorecard editor uses React Hook Form with local Zod schemas. [Root layout](../src/app/layout.tsx) · [Shell](../src/components/layout/app-shell.tsx) · [Navigation registry](../src/lib/navigation.ts) · [UI primitives](../src/components/ui/) · [Styles](../src/app/globals.css) · [shadcn configuration](../components.json)

## Routes and server actions

The `(protected)` directory is an App Router route group. Its name is omitted from URLs. Dynamic params and search params are awaited where the pages consume them.

| URL | Behavior | Entry point |
| --- | --- | --- |
| `/` | Redirects to the dashboard. | [Home page](../src/app/page.tsx) |
| `/login` | Username and password form with a return path from `callbackUrl`. | [Login page](../src/app/login/page.tsx) · [Form](../src/app/login/login-form.tsx) |
| `/unauthorized` | Access-denied screen used by the proxy's role gate. | [Unauthorized page](../src/app/unauthorized/page.tsx) |
| `/dashboard` | One accessible active department at a time with fiscal period and perspective selection. | [Dashboard page](<../src/app/(protected)/dashboard/page.tsx>) |
| `/scorecards` | Scorecards in the user's View grants and creation for active departments with Create. | [Scorecards page](<../src/app/(protected)/scorecards/page.tsx>) |
| `/scorecards/[scorecardId]` | Structure editor or viewer, verification, both review tracks, and scorecard history. | [Scorecard detail](<../src/app/(protected)/scorecards/[scorecardId]/page.tsx>) |
| `/data-entry` | Plans and actuals for a visible scorecard, selectable with `scorecardId`. | [Data entry page](<../src/app/(protected)/data-entry/page.tsx>) |
| `/reports` | Period and scope selection, report options, preview table, and browser exports. | [Reports page](<../src/app/(protected)/reports/page.tsx>) |
| `/admin/departments` | Administrator department and hierarchy management. | [Departments page](<../src/app/(protected)/admin/departments/page.tsx>) |
| `/admin/users` | Account management for administrators and own-account settings for a department user. | [Users page](<../src/app/(protected)/admin/users/page.tsx>) |
| `/admin/import` | Scorecard, plan, and actual workbook download and import workspace for both roles. | [Excel page](<../src/app/(protected)/admin/import/page.tsx>) |
| `/notifications` | Full-page list of the signed-in user's visible notifications. | [Notifications page](<../src/app/(protected)/notifications/page.tsx>) |
| `/api/auth/[...nextauth]` | Auth.js GET and POST handlers for sign-in and session operations. | [Auth handler](<../src/app/api/auth/[...nextauth]/route.ts>) |
| `/api/notifications` | Private notification list and unread count via GET. | [Notifications handler](../src/app/api/notifications/route.ts) |
| `/api/admin/excel/template` | Authenticated XLSX attachment via GET. | [Template handler](../src/app/api/admin/excel/template/route.ts) |
| `/api/admin/excel/import` | Multipart workbook preview and commit via POST. | [Import handler](../src/app/api/admin/excel/import/route.ts) |

### Server-side interfaces

| Action module | Main operations |
| --- | --- |
| [auth.ts](../src/app/actions/auth.ts) | `logout` signs out and redirects to `/login`. |
| [admin.ts](../src/app/actions/admin.ts) | Department create, update, and delete. User create and update. Replace a user's department grants. |
| [scorecard.ts](../src/app/actions/scorecard.ts) | List and get, create, change department or fiscal year, verify weights, and delete. |
| [scorecard-structure.ts](../src/app/actions/scorecard-structure.ts) | Read structure and create, update, or delete its perspective, objective, and activity nodes. |
| [monthly-data.ts](../src/app/actions/monthly-data.ts) | Read workspace, initialize missing plans, and save plan or actual cell batches. |
| [review.ts](../src/app/actions/review.ts) | Submit, decide, or reopen the two review tracks. Read history or notifications. Mark a notification or the visible unread set as read. |

Scorecard, structure, monthly, and review actions generally return a `success` discriminator, with `data` and an optional `message` on success or a `message` on failure. Admin forms pass native `FormData`, use `on` for checked booleans, then redirect with a `message` or `error` query parameter. The grants editor receives an action result and refreshes the layout. The action schemas and service validators on these paths determine the accepted fields.

The shared `ScorecardServiceError` codes are `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, and `VALIDATION_ERROR`. Pages handle these in their own context, such as a hidden scorecard redirect or an unavailable department panel. Excel handlers convert them to HTTP responses. Scorecard writes use a 30-second interactive Prisma transaction via `withScorecardWrite`, with `AsyncLocalStorage` exposing its transaction client to nested service calls. `lockScorecard` updates the scorecard timestamp to take a PostgreSQL row lock. The same lock coordinates structure edits, monthly writes, review transitions, and Excel replacements. Monthly writes open their own explicit 30-second transactions and reload the scorecard inside the lock. The shared wrapper translates Prisma unique-constraint errors (`P2002`) into `CONFLICT`. [Service errors](../src/lib/services/scorecard-errors.ts) · [Scorecard write context](../src/lib/services/scorecard-write.ts) · [Monthly writes](../src/lib/services/monthly-data.service.ts)

## Database and migrations

`prisma7.config.ts` loads dotenv, points to `prisma/schema.prisma` and `prisma/migrations`, and declares the seed command. The schema uses the `prisma-client-js` generator with output in ignored `src/generated/prisma/`. The server-only `prisma.ts` requires `DATABASE_URL`, constructs `PrismaPg` and the generated `PrismaClient`, and caches the client on `globalThis` outside production to reuse it during development reloads. [Prisma configuration](../prisma7.config.ts) · [Schema](../prisma/schema.prisma) · [Runtime client](../src/lib/prisma.ts)

```mermaid
erDiagram
    Department o|--o{ Department : "parent of"
    Department ||--o{ User : "home of"
    Department ||--o{ UserDepartmentAccess : "scope of"
    User ||--o{ UserDepartmentAccess : "holds"
    Department ||--o{ Scorecard : "owns"
    Scorecard ||--o{ Perspective : "contains"
    Perspective ||--o{ Objective : "contains"
    Objective ||--o{ Activity : "contains"
    Department ||--o{ ActivityResponsibleUnit : "linked through"
    Activity ||--o{ ActivityResponsibleUnit : "assigns"
    Activity ||--o{ MonthlyPlan : "plans"
    Activity ||--o{ MonthlyActual : "records"
    Scorecard ||--o{ MonthlyPlan : "scopes"
    Scorecard ||--o{ MonthlyActual : "scopes"
    Scorecard ||--o{ ReviewEvent : "has history"
    User ||--o{ Notification : "receives"
    User o|--o{ AuditLog : "acts on"
```

### Persisted records

| Model and table | Fields and invariants |
| --- | --- |
| `Department` · `departments` | Unique name, optional description, active flag, optional self-referential `parentId`, timestamps. Parent deletion sets the relation to null at the DB level. The application checks child/reference rules before deletion. |
| `User` · `users` | Unique username, bcrypt hash, `ADMIN` or `USER` role, required home department, active flag, timestamps. Home department deletion is restricted. |
| `UserDepartmentAccess` · `user_department_access` | Composite key `(userId, departmentId)`. `canView`, `canCreate`, `canEdit`, `canDelete`, `canReview`, and `updatedAt`. Action flags require View by SQL check. Both foreign keys cascade. |
| `Scorecard` · `scorecards` | Unique `(departmentId, year)`, where `year` is the fiscal start. Validation actor/time. Two independent status fields defaulting to `DRAFT`. Each track has submitter/time, reviewer/time/comment, and the immediate-parent department ID captured at submission as scalar metadata. Department deletion is restricted. |
| `Perspective` · `perspectives` | Scorecard, sibling-unique name (up to 150 characters), weight, sort order, timestamps. Parent cascade. |
| `Objective` · `objectives` | Perspective, sibling-unique name (up to 200 characters), weight, sort order, timestamps. Parent cascade. |
| `Activity` · `activities` | Objective, sibling-unique name (up to 250 characters), weight, unit, direction, target method, baseline, annual target, optional remark, sort order, timestamps, and `responsibleUnitLabels` as an array of unmatched names. Parent cascade. |
| `ActivityResponsibleUnit` · `activity_responsible_units` | Composite key `(activityId, departmentId)` and creation time. Activity deletion cascades. Department deletion is restricted. |
| `MonthlyPlan` · `monthly_plans` | Unique `(scorecardId, activityId, year, monthIndex)`, fiscal year and zero-based fiscal month, `plannedValue`, creator/updater IDs and timestamps. |
| `MonthlyActual` · `monthly_actuals` | Unique `(scorecardId, activityId, year, month)`, calendar year and month 1–12, `actualValue`, creator/updater IDs and timestamps. |
| `ReviewEvent` · `review_events` | Scorecard, `STRUCTURE` or `PLANS` kind, from/to statuses, comment, nullable actor ID, username snapshot, time. Cascades with the scorecard. |
| `Notification` · `notifications` | Recipient, kind, title, body, optional link, optional unique dedupe key, creation/read times. Cascades with the user. Scorecard association is represented by the link. |
| `AuditLog` · `audit_logs` | Nullable actor ID, optional username snapshot, action, text entity type and ID, JSON details, time. The text entity reference lets entries survive scorecard deletion. |

Standalone entity IDs generally use Prisma-generated UUID strings. Weights are `DECIMAL(7,4)`. Plans, actuals, targets, and baselines are `DECIMAL(18,4)`. Migrations add checks for weight `0..100`, nonnegative amounts, valid month ranges, and years `2000..2100`. Actor foreign keys for review metadata, review events, audit, and monthly creator/updater fields are nullable and set null on user deletion. Both monthly foreign keys cascade from their respective scorecard and activity. The service checks that the activity belongs to the scorecard and that the record maps to the scorecard's fiscal year. Monthly lookup indexes cover card or activity plus period, and the notification indexes cover recipient plus read or creation time. [Prisma schema](../prisma/schema.prisma) · [Initial SQL checks and indexes](../prisma/migrations/20260917104124_initial/migration.sql)

### Migration history

| Migration | Effect |
| --- | --- |
| [20260917104124_initial](../prisma/migrations/20260917104124_initial/migration.sql) | Creates the base department, account, scorecard, structure, responsibility, plan, and actual schema with indexes and checks. |
| [20260917105328_init](../prisma/migrations/20260917105328_init/migration.sql) and [20260917105457_init](../prisma/migrations/20260917105457_init/migration.sql) | Recorded migration entries without schema changes. |
| [20261009101118_add_department_hierarchy_validation_and_etb](../prisma/migrations/20261009101118_add_department_hierarchy_validation_and_etb/migration.sql) | Adds parent department, scorecard verification metadata, and the ETB unit. |
| [20261021114031_measurement_direction_and_review_workflow](../prisma/migrations/20261021114031_measurement_direction_and_review_workflow/migration.sql) | Adds direction with a higher-is-better default, both review tracks, review events, notifications, and audit records. |
| [20261023120000_preserve_responsible_unit_labels](../prisma/migrations/20261023120000_preserve_responsible_unit_labels/migration.sql) | Adds the array for free-text responsible units. |
| [20261106120000_department_access_and_cumulative_targets](../prisma/migrations/20261106120000_department_access_and_cumulative_targets/migration.sql) | Adds target method with a periodic default, explicit department grants, and the permission dependency check. Existing accounts receive View/Create/Edit in their home department, with Delete for home admins. Direct children receive View/Review. Existing Administration admins receive all five flags on all then-existing departments. |

The last backfill records a one-time snapshot of grants. Adding a department, reparenting one, or moving a user afterward follows the administration rules below. The fiscal year validator accepts `2100`. Its January–June actuals map to calendar `2101` and are rejected by the existing `monthly_actuals` year check. [Access migration](../prisma/migrations/20261106120000_department_access_and_cumulative_targets/migration.sql) · [Initial year checks](../prisma/migrations/20260917104124_initial/migration.sql) · [Fiscal conversion](../src/lib/bsc-calculations.ts)

## Authentication and department access

### Identity and session lifecycle

- Auth.js Credentials trims and lowercases the username and keeps the password as entered. It looks up the unique username, checks `User.isActive`, and compares the submitted password to the stored bcrypt hash. `AUTH_SECRET` is required and `trustHost` is true. Sessions use JWTs with an eight-hour configured maximum age. The JWT and session carry user ID, username, role, and home department. [Auth configuration](../src/auth.ts) · [Session types](../src/types/next-auth.d.ts)
- The login form calls the credentials sign-in flow and navigates to the returned path, query, and hash. When registered, the proxy allows `/login`, framework assets, the favicon path, and `/api/auth/*`. It redirects an already signed-in visitor at `/login` to `/dashboard`. A missing session redirects a page request to `/login` with the original path and query as `callbackUrl`, or returns 401 JSON for a matched API request. The proxy requires an admin session role for admin page paths, with `/admin/import` and exact `/admin/users` open to both roles. The Departments page also checks the database role and the Excel APIs enforce feature access inside each handler. [Login form](../src/app/login/login-form.tsx) · [Proxy](../proxy.ts) · [Department page](<../src/app/(protected)/admin/departments/page.tsx>)
- The protected layout and `getScorecardActor` re-read the user by session ID. The current database role and home department drive service authorization. A disabled or missing user has no current actor even with a previously issued session cookie. The proxy's coarse admin gate reads the JWT role, so a role change can require a fresh sign-in for navigation. User and department active flags are separate. [Current account guard](../src/lib/auth-guards.ts) · [Actor resolver](../src/lib/scorecard-actor.ts)

### Roles and permissions

`USER` and `ADMIN` are database roles. Global administrator is a service-level condition for an `ADMIN` whose current home department name, trimmed and case-folded, is `Administration`. That condition controls organization-wide account management, grant assignment, and eligibility for privileged correction or reopen. Scorecard data access always follows each department's live grants, including for global administrators. [Administration identity](../src/lib/administration.ts) · [Access scope](../src/lib/department-scope.ts)

| Permission | Effect for the department named in the grant |
| --- | --- |
| View | List and read scorecards, monthly figures, and reports. Supplies the prerequisite for each other flag. |
| Create scorecards | Create a new scorecard for an active department, including via structure import. |
| Edit | Edit and verify structure, replace an editable structure by import, save monthly plans and actuals, and submit review items when their workflow permits. Monthly templates require Edit. |
| Delete scorecards | Delete an editable scorecard without monthly records. |
| Review | Decide submitted structure and plan reviews subject to the review workflow. |

`resolveDepartmentScope` reads the active user's current grant rows and builds separate department ID lists for each operation. The home department is used for account management and sensible defaults. Parent/child links are used for organization and review context. Responsible-unit links describe who is accountable for an activity. In all three cases, scorecard data access still requires a grant for the exact department. View revocation also removes eligible scorecard-linked notifications from list and unread queries. [Grant definitions](../src/lib/department-permissions.ts) · [Scope assertions](../src/lib/department-scope.ts) · [Notification visibility](../src/lib/services/review.service.ts)

The dashboard only offers active departments. The scorecard list, monthly workspace list, and report loader query scorecards by View grant and can still surface inactive departments. Creation and structural import check active status. Legacy report and monthly DTOs use `DESCENDANT` for a non-home visible scorecard for a non-global actor, so a subordinate label can also describe an unrelated department with an explicit grant. [Dashboard scope](../src/lib/services/dashboard.service.ts) · [Scorecard list](../src/lib/services/scorecard.service.ts) · [Monthly workspace](../src/lib/services/monthly-data.service.ts) · [Report scope](../src/lib/services/report.service.ts)

## Department and account administration

### Departments

- The department screen lists granted departments with active state, parent, and counts of users, scorecards, and responsible activities. It nests rows where the parent is also in the visible set. The UI derives its management badge and Delete button from Edit access. The management service independently allows an `ADMIN` to update or delete its own home department, with organization-wide management for a global administrator. A cross-department Edit grant is for scorecard data and leaves department record management with the corresponding administrators. A Save form can still render on a row marked read-only. [Department page](<../src/app/(protected)/admin/departments/page.tsx>) · [Management service](../src/lib/services/admin.service.ts)
- A global administrator can create an active department and receives all five grants on the new record. Names are trimmed, internal whitespace is collapsed, and duplicates are checked case-insensitively. The DB name limit is 150 characters. A blank description is stored as null. The parent selector is an organization-management control for global admins. Omitting the parent field on edit preserves the current relationship. A recursive query rejects self-parenting, missing parents, and any choice that would form a cycle. The parent lookup accepts existing inactive departments. [Department validation](../src/lib/services/admin.service.ts) · [Hierarchy query](../src/lib/department-scope.ts)
- Deactivation is refused while there are active immediate children. Deletion is refused while any child or referencing user, scorecard, or responsible activity remains. The `Administration` identity is protected from a rename that loses its special name, deactivation, deletion, or reparenting under another department. [Department state and deletion](../src/lib/services/admin.service.ts)

### Users and grants

- A regular department user can edit their own username and password from Account. The service preserves their role, department, and active state. A department admin manages accounts whose home is the admin's own department. A global admin manages accounts organization-wide. Admin create/update requires an active destination department. An active admin can be demoted, moved, or disabled only if another active admin remains in the original department. The user record lifecycle exposed in the UI uses deactivation. [Users page](<../src/app/(protected)/admin/users/page.tsx>) · [Account service](../src/lib/services/admin.service.ts)
- The service lowercases and trims usernames and requires a nonempty value. PostgreSQL enforces uniqueness and the 80-character limit. New passwords require at least 12 characters and are hashed with bcrypt cost 12. A blank edit password preserves the hash. New accounts normally receive View/Create/Edit for their home only. A department admin creating a user can pass on only the home rights the admin holds. Default grants omit Delete and Review. A change of home alone leaves the grant set as saved. [User creation and updates](../src/lib/services/admin.service.ts) · [Default grant](../src/lib/department-permissions.ts)
- A global admin opens **Users → Department access** to search and edit the five flags by department. Turning off View clears the action flags in the UI. Checking an action sets View. The bulk helper fills View for the home department and immediate children as explicit selections. Save replaces the entire grant set. The service accepts up to 1,000 distinct existing department IDs with boolean flags, keeps View-enabled rows, updates the target user's timestamp in the transaction, and adds a `DEPARTMENT_ACCESS_UPDATED` audit with before/after grants. The action revalidates the root layout. [Access editor](../src/components/admin/user-department-access.tsx) · [Grant write](../src/lib/services/admin.service.ts) · [Admin actions](../src/app/actions/admin.ts)

## Scorecard structure

### Identity, list, and detail

The scorecard list shows View-granted cards ordered by fiscal start year descending and department name ascending. Each card shows counts, total perspective weight, and review state. The create dialog offers active departments with Create rights. It defaults to the current July-based fiscal year, preselects a sole department, and opens the new detail page after saving. A newly created scorecard starts with both tracks in `DRAFT` and an empty hierarchy. The service checks the department, grant, year range, and uniqueness of the department/year pair. [List page](<../src/app/(protected)/scorecards/page.tsx>) · [Create dialog](../src/components/scorecards/scorecard-create-dialog.tsx) · [Scorecard service](../src/lib/services/scorecard.service.ts)

The detail page loads the structure editor, review panels, and chronological history. A missing ID gives a 404. A scorecard outside the actor's View scope redirects to the list. The editor separates three indicators. **Configuration Ready** is the client check of child presence and weight totals. **Weights verified** means the server saved verification metadata. **Ready** on the scorecard list means the structure has been approved. [Detail page](<../src/app/(protected)/scorecards/[scorecardId]/page.tsx>) · [Structure editor](../src/components/scorecards/scorecard-editor.tsx)

The identity update action is exported without an active UI caller. It can change department or fiscal year on a draft or returned structure, provided the actor has View and Edit for the source and destination, the destination is active, the pair is unique, and the scorecard has no monthly rows. A move preserves the hierarchy, verification, and existing review metadata. Deleting a card requires View and Delete, an editable structure state, and zero monthly rows. The detail UI also requires Edit before showing the Delete scorecard control. The service removes the tree through database cascades. [Identity and deletion](../src/lib/services/scorecard.service.ts) · [Actions](../src/app/actions/scorecard.ts)

### Building and verifying the hierarchy

1. Add perspectives to the scorecard. Add objectives to each perspective and activities to each objective. Weight at each level is the percentage of its immediate parent. For an editable draft, each sibling set can be incomplete. For verification, every perspective has at least one objective, every objective has at least one activity, and every sibling set totals 100% within `0.0001` percentage points. The scorecard itself requires at least one perspective.
2. Each activity defines its name, relative weight, unit, measurement direction, target metric method, annual target, baseline, optional remark, and responsible units. The default direction is higher is better. The default target method is periodic. A blank baseline defaults to zero. The annual target is an input to plan initialization and the baseline is contextual information.
3. Choose at least one active linked department or supply a free-text responsible-unit label. The picker offers active departments the actor can view and the service validates the linked IDs as active. Free-text labels are split on semicolons in the editor, trimmed and deduplicated, with up to 50 labels of at most 150 characters each. The editor caps the combined textbox at 2,000 characters and the remark at 500. Stored linked names and labels appear together in views, reports, and Excel templates.
4. Verify the hierarchy with the scorecard action. The server validates the entire tree and stores `validatedAt` and `validatedByUserId`. A successful verification can show a toast before the detail indicators update because this action has no path revalidation and its button does not refresh the route. Reloading the detail page loads the updated status.
5. Use the structure review panel to submit for approval. Verification and submission are separate actions. A server-side structural mutation clears verification and keeps the current review state. A returned verified structure can therefore be resubmitted as-is, or edited and verified again.

[Structure mutation service](../src/lib/services/scorecard-structure.service.ts) · [Weight verification](../src/lib/services/scorecard.service.ts) · [Editor](../src/components/scorecards/scorecard-editor.tsx) · [Structure actions](../src/app/actions/scorecard-structure.ts)

### Mutation rules and limits

- View and Edit plus `DRAFT` or `REJECTED` structure status gate a structural change. `SUBMITTED` and `APPROVED` require the audited reopen workflow before editing. Manual writes require strictly positive weights of at most 100 with four decimal places. A draft sibling total can be at most `100.0001`. A validation pass tests the absolute distance from 100.
- The structure service trims names and collapses internal whitespace. The manual forms and service allow up to 200 characters for each hierarchy name. The perspective DB column limits storage to 150. PostgreSQL sibling-name uniqueness is exact. Excel applies its own stricter case-insensitive duplicate checks. New manual perspectives and objectives use the default sort order of zero. New manual activities append after the highest current sort order in the objective. Evaluation loads children by sort order.
- An activity's target method becomes fixed as soon as it has a saved plan or actual row, including zero. Changing the method then requires a different activity. Other fields can still be edited when the structure is editable.
- Delete activities before their objective and objectives before their perspective. Manual activity deletion also requires zero monthly rows for that activity. The backend performs ownership and lock checks even when the editor already hides a control.
- Scorecard create or delete revalidates the list and dashboard. Identity update also revalidates detail. Structure actions refresh detail and perspective actions additionally revalidate the list.

[Structure service](../src/lib/services/scorecard-structure.service.ts) · [Scorecard actions](../src/app/actions/scorecard.ts) · [Structure actions](../src/app/actions/scorecard-structure.ts)

## Monthly plans and actuals

### Workspace and saved data

The data entry page resolves `scorecardId` from the URL or picks the first View-granted scorecard by descending year and ascending department name. An invalid supplied ID results in a workspace error. The server builds a DTO with both workflow states, write permissions, lock reasons, the hierarchy, and 12 months in fiscal order for each activity. The grid groups rows by perspective and objective, shows a plan row and an actual row for each activity, and displays its target, baseline, responsibility, unit, direction, method, and evaluated results. The whole-year or individual-month selector changes preview calculations while keeping the 12-month grid visible. The client updates the URL when another card is selected. A hash of the server DTO keys the workspace. When a refresh changes that DTO, the grid remounts with saved values and the default whole-year preview. [Data entry page](<../src/app/(protected)/data-entry/page.tsx>) · [Workspace types](../src/lib/monthly-data-types.ts) · [Workspace UI](../src/components/data-entry/monthly-data-workspace.tsx)

Plans are planned target values and actuals are observed results. A plan cell without a stored row starts at `0` in the grid. An absent actual is blank and maps to null in the draft buffer. A stored zero actual is a completed observation. Inputs keep decimal strings and send only changed cells in independent plan and actual batches. The actions accept `{ scorecardId, values }` with entries shaped as `{ activityId, monthIndex, value }`, where `value` is a number or string. Services validate fiscal indexes, unique activity/month pairs, activity membership, and the stored decimal range. The server derives the year from the scorecard and converts actuals to calendar dates. [Monthly actions](../src/app/actions/monthly-data.ts) · [Monthly service](../src/lib/services/monthly-data.service.ts)

### Plans

View and Edit allow saves while the plan track is `DRAFT` or `REJECTED`. Plans can be drafted while structure approval is pending. Plans are upserted by their uniqueness key with actor metadata. Saving a plan, including setting it to zero, creates or updates a row. Submission is explicit and uses the saved plans. `SUBMITTED` and `APPROVED` plans are locked for edits and initialization.

**Initialize plans** visits each activity and all 12 fiscal months, fills only missing rows with `createMany({ skipDuplicates: true })`, and reports the number created. Let `E(n) = round(annualTarget × n / 12, 4)`, where `n` is the one-based month. Running totals use `E(n)`. Additive periodic units and cumulative increments use `E(n) − E(n−1)` so the increments add up to the target after rounding. Periodic percentages repeat the annual target every month. For example, an additive annual target of `1` starts with `0.0833` in July and `0.0834` in August. [Plan service](../src/lib/services/monthly-data.service.ts) · [Initialization formula](../src/lib/monthly-plan-initialization.ts)

### Actuals and corrections

View and Edit allow recording actuals even while structure or plans await review. An actual's lock is the existence of its row, including a zero value. The service supports three policies for existing records.

| Policy | Caller and behavior |
| --- | --- |
| `REJECT` | Default for ordinary manual writes. If any requested coordinate already has an actual, the batch fails without saving other cells. |
| `SKIP` | Excel imports. Already recorded coordinates are counted as skipped and other valid coordinates can be inserted. The check runs inside the monthly transaction. |
| `CORRECT` | Manual save from a global administrator with View and Edit. A changed stored value is updated with an audit entry containing its exact previous and replacement values. An identical stored value counts as saved without another correction entry. |

The correction UI is the editable recorded cell for that authorized admin and the normal save-actuals action. `ACTUAL_CORRECTED` uses the activity and calendar period as an entity key. Its JSON details carry the scorecard, activity, period, and exact previous and new decimal strings. The supported actual writes are insert and audited correction. Successful initialize and save actions revalidate data entry, dashboard, and reports. [Actual policy and correction audit](../src/lib/services/monthly-data.service.ts) · [Monthly actions](../src/app/actions/monthly-data.ts) · [Audit helper](../src/lib/services/review.service.ts)

### Unsaved calculation preview

The workspace overlays input strings on the fetched values. It validates all 12 months even when the preview is for a single month. Clearing an unsaved actual returns it to missing. Clearing a saved actual produces a validation error. An invalid field suppresses the consolidated draft score and disables both save buttons until corrected. Unsaved plan changes also keep the submit control disabled. The pure evaluator can score a draft whose weights are complete even before server verification. The screen distinguishes the draft preview from saved data used by dashboard and reports. [Draft evaluation](../src/lib/monthly-preview.ts) · [Workspace UI](../src/components/data-entry/monthly-data-workspace.tsx)

## Calculation engine

### Fiscal calendar

The fiscal year is identified by its starting calendar year. `FY2026/2027` runs from July 2026 through June 2027. Plans, URL indexes, and DTO arrays use index `0` for July through `11` for June. Display labels and workbook columns use `M1` through `M12`, so `FY2026-M7` is January 2027 and is stored as actual calendar year `2027`, month `1`. Fiscal ranges are inclusive and within one fiscal year. Quarters are July–September, October–December, January–March, and April–June. The dashboard determines the current fiscal year/month in `Africa/Nairobi`. The general `getCurrentFiscalYear` helper used by other screens uses the runtime's local date. [Fiscal helpers](../src/lib/bsc-calculations.ts) · [Report periods](../src/lib/reporting.ts) · [Dashboard defaults](../src/lib/services/dashboard.service.ts)

### Numeric rules and aggregation

The scoring module uses a private Decimal.js constructor with 40 significant digits and half-up rounding. Stored value inputs require finite nonnegative numbers with up to four fractional digits and a maximum of `99999999999999.9999`. The data model permits fractions for counts and values over 100 for measured percentages. Units describe aggregation and display, with no cross-unit conversion. Numeric presentation values are derived after scoring. Exact strings are retained for relevant amounts, and `toScoreNumber` protects the distinction at the 80% and 100% status boundaries when converting to a JavaScript number. [Numeric input](../src/lib/bsc-input.ts) · [Decimal arithmetic](../src/lib/bsc-calculations.ts) · [Unit catalog](../src/lib/units.ts)

Target metric method is independent of unit and direction. The kernel first selects the scoring months and then computes the plan aggregate, actual aggregate, and required actual entries.

| Method | Plan and actual inputs | Required actuals |
| --- | --- | --- |
| `PERIODIC` | Uses selected months. If any selected month has a positive plan, both aggregates use just the positive-plan months. With no positive plan it uses the full selection and reports `NO_PLAN`. `PERCENT` uses an arithmetic average, while `COUNT`, `NUMBER`, `MINUTE`, `HOUR`, and `ETB` use sums. | An actual row in each selected positive-plan month. |
| `CUMULATIVE_YTD` | Uses the exact snapshot at the latest selected fiscal index for both plan and actual. If an endpoint cell is missing, earlier snapshots stay outside the comparison. | An actual for that exact endpoint when the plan there is positive. |
| `CUMULATIVE_DELTA` | Sums entries from July through the latest selected index for every unit, including `PERCENT`. A recorded actual increment in a month without a positive plan contributes to the total. | An actual in every positive-plan month from July to the endpoint. |

For a cumulative metric, the end month determines the YTD scope even when the selected report or dashboard window starts later. Month-by-month report columns still represent the original entered cells. The arithmetic average divides by the number of supplied cells. Presence flags distinguish missing cells from saved zeros. A partial numeric aggregate can be shown while the activity earns zero because a required actual is missing. [Aggregation kernel](../src/lib/bsc-calculations.ts) · [Target methods](../src/lib/target-metric.ts) · [Report cell presentation](../src/lib/report-cells.ts)

### Achievement, status, and weighted scores

| Case | Raw achievement | Reported achievement and credit |
| --- | --- | --- |
| Positive plan and complete actuals, `HIGHER_IS_BETTER` | `actual ÷ plan × 100` | `min(raw, 100)` |
| Positive plan and complete nonzero actual, `LOWER_IS_BETTER` | `plan ÷ actual × 100` | `min(raw, 100)` |
| Positive plan and complete saved zero, `LOWER_IS_BETTER` | Null | 100%, earning the activity's full weight |
| Positive plan and missing required actual | Null | 0%, earning zero and reporting `RED` |
| Plan aggregate zero | Null | Null, earning zero and reporting `NO_PLAN` |

Status is `GREEN` for achievement at least 100%, `YELLOW` from 80% up to 100% exclusive, `RED` below 80%, and `NO_PLAN` when achievement is null. A saved zero for a higher-is-better activity with positive plan yields 0%. An activity's weighted score is `reportedAchievement ÷ 100 × activityWeight`. With plan 100, actual 125, and weight 40, a higher-is-better activity reports 100% from a raw 125% and earns 40 points. A lower-is-better activity with plan 100, actual 125, and weight 40 reports 80% and earns 32 points. [Activity scoring and status](../src/lib/bsc-calculations.ts)

The engine rolls up one level at a time. Before excluding unplanned work, it verifies all sibling weights within the final tolerance. It takes the weighted contributions of siblings with a plan, then normalizes by their included weight.

```text
parent achievement = sum(included child contributions) × 100 / sum(included child weights)
parent contribution = parent achievement × parent weight / 100
```

Activities roll up to their objective, objectives to their perspective, and perspective contributions to the scorecard. With a planned activity of weight 60 that achieves 80%, and an unplanned sibling of weight 40, the activity earns 48 points and the objective's achievement is `48 × 100 / 60 = 80%`. If the objective's own weight is 25, it contributes 20 points to its perspective. A planned sibling with missing actuals stays in the denominator and earns zero. An empty included set or zero included weight yields no usable score. The final percentage is normalized over the included perspectives of that scorecard. [Hierarchy calculation](../src/lib/bsc-calculations.ts)

### Stored evaluation and display

`loadScorecardsForEvaluation` loads the ordered hierarchy, linked responsibility names, and monthly relations. `evaluateScorecard` filters monthly rows to matching card identity and fiscal year, then calculates per-activity figures. It returns monthly number arrays, exact strings, and presence flags. Legacy `annualPlan` and `annualActual` field names refer to the aggregate for the selected period. The evaluator's entered-actual count counts stored rows inside the selected indexes. Dashboard coverage separately counts required inputs for the aggregation method. [Evaluation service](../src/lib/services/scorecard-evaluation.ts)

Stored consolidated, objective, and perspective achievements are available when verification exists, the hierarchy is consistent, and the period contains scorable planned work. Unavailable scores use null and a human-readable reason. Per-activity values and achievement can still display for an unverified scorecard. Review status is displayed next to persisted results, so a verified scorecard can show draft or pending performance before both approvals. The browser draft calculation evaluates the edited values before they reach storage. [Evaluation service](../src/lib/services/scorecard-evaluation.ts) · [Draft preview](../src/lib/monthly-preview.ts)

## Review, auditing, and notifications

### Review state machine

Each scorecard carries separate structure and plan states. `DRAFT` and `REJECTED` (Returned) are editable. An explicit submission moves the selected track to `SUBMITTED` (Awaiting review), which freezes it. A decision moves that track to `APPROVED` or `REJECTED`. An approval keeps the track locked. A return makes it editable again and carries the reviewer's comment. [Review vocabulary](../src/lib/review.ts) · [Review service](../src/lib/services/review.service.ts)

| Operation | Rules |
| --- | --- |
| Submit structure | Requires View and Edit, editable structure status, persisted verification, and at least one perspective. |
| Submit plans | Requires View and Edit, editable plan status, approved structure, and at least one saved positive plan. Completeness across all activities and months is optional. |
| Approve or return | Requires View and Review on the scorecard's owning department and a submitted track. Plan decisions also require the structure to remain approved. The submitter can decide their own submission only if they are a global admin with the needed grants. A return requires a trimmed nonempty comment and an approval comment is optional. The structure decision service caps comments at 4,000 characters. |
| Reopen structure | Requires global administrator eligibility plus View and Edit, and a submitted or approved structure. Resets structure to draft, clears verification and current structure review metadata, resets the plan track to draft, clears its current review metadata, and preserves the saved monthly rows. |
| Reopen plans | Requires global administrator eligibility plus View and Edit, and submitted or approved plans. Resets plan state to draft and clears its current review metadata. |

Submission stores the submitter, timestamp, and immediate parent department ID, or null for a root. The request audience is all active users whose home department is active and who hold View and Review on the owning department. Either role can review across explicitly granted departments. A submitter with those grants can receive the request even when the self-decision rule blocks them. A department with no eligible recipients can still submit and lock data. The success message reports the lack of reviewers. [Submission and reviewer eligibility](../src/lib/services/review.service.ts)

Submission and decisions use the common scorecard lock and conditional status updates. Each explicit transition appends a `ReviewEvent` with kind, previous and next state, actor snapshot, time, and comment. It also writes a corresponding `AuditLog` entry. Review audit action names combine `STRUCTURE` or `PLANS` with `SUBMITTED`, `APPROVED`, `REJECTED`, or `REOPENED`. Structure reopen adds a plan reset event when the prior plan state differs from draft. Reopen uses a fixed history comment. The detail page reads review events oldest first and displays history to View-granted users. The audit table also records department-grant replacements and actual corrections. The review event history is the user-facing audit view for workflow decisions. [Review service](../src/lib/services/review.service.ts) · [Review panel](../src/components/scorecards/review-panel.tsx) · [Audit model](../prisma/schema.prisma)

### Delivery and read state

- Submissions create `STRUCTURE_REVIEW_REQUESTED` or `PLANS_REVIEW_REQUESTED` notifications. A decision creates the matching approved or rejected kind for active users with View who are home-department members, the original submitter, or have Edit for the department. Notification rows are created within the transition transaction with duplicate skipping and per-user transition keys. Structure links open `/scorecards/{id}` and plan links include `#plan-review`. Reopen writes history and audit without a notification fan-out.
- The bell uses `GET /api/notifications` with optional `?unread=true`. This dynamic JSON endpoint returns `{ notifications, unread }`. It returns the most recent 30 visible records and a total visible unread count, with private no-store caching. Each DTO has `id`, `kind`, `title`, `body`, `link`, `read`, and an ISO `createdAt`. The service clamps query limits to 1–100. The dedicated page shows up to 100 records.
- List, count, and mark-all queries are recipient-scoped and apply current View to scorecard-linked notifications. Links that point to a deleted or no-longer-viewable scorecard disappear from those queries. Single-item mark-read targets the recipient, notification ID, and unread state. The browser refreshes the bell on open, focus, visibility changes, local notification events, and every 30 seconds while visible. It includes an unread switch, retry, mark-one and mark-all controls, and an unread badge capped visually at `99+`. Notification and review dates in the shell use `Africa/Nairobi`.
- Review transitions revalidate scorecard, monthly data, dashboard, reporting, notification, and layout paths. Mark-read actions revalidate the notifications page. Delivery uses in-app PostgreSQL records and browser polling.

[Review and notification service](../src/lib/services/review.service.ts) · [Actions](../src/app/actions/review.ts) · [Notifications API](../src/app/api/notifications/route.ts) · [Bell](../src/components/notifications/notification-center.tsx) · [List](../src/components/notifications/notification-list.tsx)

## Dashboard

### Department and period selection

`getDepartmentDashboard` resolves the actor's View grants, then loads the active visible departments and scorecard years from scope. It selects the requested department, the accessible active home department, or the alphabetically first granted active department. An explicitly unavailable department produces a **Department unavailable** view. With zero available departments the page describes access assignment and links to Account. The service loads at most one scorecard for the selected department and fiscal year. If the department has no card for that year, the create CTA requires Create in that department. [Dashboard service](../src/lib/services/dashboard.service.ts) · [Dashboard page](<../src/app/(protected)/dashboard/page.tsx>)

| Query parameter | Behavior |
| --- | --- |
| `departmentId` | Selects an active department within View scope. |
| `fiscalYear` | Accepts a valid fiscal start from 2000 through 2100. Defaults to the current fiscal year in Nairobi. The picker includes current year, previous year, the requested year, and years with viewable scorecards. |
| `periodKind` | `MONTH` (default), `QUARTER`, `YTD`, or `YEAR`. A quarter selects the full quarter containing the endpoint. YTD starts in July and Year selects all 12 months. |
| `monthIndex` | The selected fiscal month or period endpoint. Defaults to the current fiscal month for the current year or June for another year. Year ignores this endpoint. |
| `perspectiveId` | Narrows the selected scorecard to one perspective. An unavailable ID shows a notice and all perspectives. Changing department or year clears this filter in the UI. |

Filters are represented in the URL by the client `PeriodSelector`. Reset navigates to `/dashboard`. The report shortcut passes the department, fiscal year, range, and selected perspective. The monthly entry shortcut passes the scorecard ID. [Period selector](../src/components/dashboard/period-selector.tsx) · [Dashboard page](<../src/app/(protected)/dashboard/page.tsx>)

### Metrics and charts

| Surface | How it is derived |
| --- | --- |
| Headline score | Overall selected department score. With a perspective filter it shows that perspective's normalized achievement. Workflow badges show structure and plan status and mark pre-approval figures as previews. |
| Targets met and attainment chart | Positive-plan activities are grouped by complete actuals and whether capped achievement reaches 100%. The buckets are met, below, and awaiting complete actuals. There is a separate no-plan count. |
| Actuals recorded | Recorded required actual cells divided by all required actual cells for the selected metrics. The numerator includes stored zeros. For cumulative increments the denominator can include months before the selected range. |
| Planned activities | Activities with plan aggregate greater than zero divided by the activity count, with a cumulative metrics count. |
| Perspective donut and bars | The donut can use earned contribution, planned activity count, or configured weights. Earned points use perspective weighted score divided by the included perspective weight, scaled by 100. Slice percentages are shares of the shown total, and the legend can highlight a slice. Bars show normalized achievement and planned versus total activities. |
| Score trend | Twelve points for that fiscal year and perspective selection. Each periodic point uses that month and each cumulative point uses YTD through it. A future month with no actual entered in that month is blank, as is a month with no comparable score. SVG line segments leave gaps and offer a table equivalent. |
| Reporting coverage | Counts how many activities have a positive plan for each selected endpoint and how many of those have complete required actuals under their methods. This is a count of activities per month. The headline coverage uses cells. |
| Focus list | Up to eight planned activities with the lowest reported achievement below 100%, with direction, missing required month count, and a data-entry link. |
| Review queue | Submitted structure or plans for the selected scorecard, if the actor has Review and can decide the submission. Links jump to `#structure-review` or `#plan-review`. The perspective filter applies to performance figures and the queue stays at scorecard level. |

The DTO contains activity direction counts, workflow counts, and a one-department performance matrix alongside the rendered charts. Some older chart files, including department comparison and status distribution, remain in the repository without an active dashboard import. The current chart set uses inline SVG and CSS with accessible names and tabular data where supplied. [Dashboard DTO](../src/lib/dashboard-types.ts) · [Dashboard analytics](../src/lib/services/dashboard.service.ts) · [Charts](../src/components/dashboard/) · [Coverage, focus, and review UI](../src/components/dashboard/performance-insights.tsx)

## Reports and exports

### Scope and period

`getConsolidatedReport` loads scorecards for current View grants, sorted by fiscal start descending then department name ascending, and builds a DTO for the selected period. Scope precedence is `allDepartments=1`, accessible `scorecardId`, a `departmentId` with visible scorecards, then the first visible home card or first visible card. Unknown or out-of-scope IDs fall through to a permitted selection. The report page uses the first value of repeated query keys. The fiscal year dropdown offers the current fiscal year and the years of accessible scorecards. An absent or unavailable year falls back to the first selected card's year, or the first option if no card is selected. [Scope and period resolution](../src/lib/services/report.service.ts) · [Report page](<../src/app/(protected)/reports/page.tsx>)

The fiscal month range defaults to July–June. The endpoints are inclusive indexes. A reversed range shows a warning and generates a full-year fallback. Period identifiers are one `FYyyyy-Mn` or an en-dash-separated pair for a range. The dashboard link passes its period bounds so reports use the same month selection when comparing the same scorecard. [Period parsing](../src/lib/reporting.ts) · [Report service](../src/lib/services/report.service.ts)

In this revision the fiscal-year parameter changes the period label and month metadata. It does not filter the selected card set by year. Each card is evaluated against its own stored fiscal year with the selected month indexes. A request spanning several years can therefore show multiple scorecards for a department, and choosing a mismatched year can label data from a different card year. Use the scorecard heading to identify the underlying record. The UI's blank **All departments in my scope** option alone submits an empty `scorecardId`, which falls through to the default unless `allDepartments=1` is present in the request. The service's multi-department presentation is triggered by multiple selected card groups. Each group retains its own score, and the overall score is null when there are multiple groups. [Selection and grouping](../src/lib/services/report.service.ts) · [Filter form](<../src/app/(protected)/reports/page.tsx>)

### Options, columns, and totals

| Parameter | Effect |
| --- | --- |
| `level` | `full` (default) shows activities. `objective` and `perspective` show engine-provided rollups. |
| `monthly` | Explicit true or false option. At full detail the default is on for six or fewer selected months. Summary levels always suppress monthly columns. |
| `sections` | Section headers for perspective and objective groups, on by default. |
| `hideUnplanned` | Hides rows without a positive plan for the period. At summary levels, tests whether an objective has any planned activity. |
| `status` | Comma-separated `GREEN`, `YELLOW`, `RED`, and `NO_PLAN`. An empty or wholly unrecognized selection defaults to all four. |
| `perspectives` and `objectives` | Comma-separated IDs. The service trims and deduplicates. An empty list leaves that level unrestricted. IDs are matched within the selected scorecards. |
| `columns` | Comma-separated column keys. Unknown keys are reported and required identity keys are restored by the server. |

Flags recognize `1`, `true`, and `on` as enabled. The monthly override also accepts explicit `0`, `false`, and `off`. The options panel includes a column picker and a per-card hierarchy selector. Settings apply with the same GET form as scope and period. Report reset links clear view options. The service records rejected options, notices, visible-row status counts, and hidden counts. [Option parsing](../src/lib/report-options.ts) · [View filtering](../src/lib/report-views.ts) · [Options panel](../src/components/reports/report-options-panel.tsx)

The canonical column order is `period`, `department`, `perspective`, `objective`, `activity`, `unit`, `direction`, `targetMetricMode`, `weight`, `baseline`, `plan`, `actual`, `achievement`, `weightedScore`, `status`, and `responsibleUnits`. Perspective, objective, and activity labels are required. Department is forced for multiple groups and omitted for a single group. Baseline and responsible units are opt-in. At summary levels the service removes `unit`, `direction`, `targetMetricMode`, `baseline`, `plan`, `actual`, and `responsibleUnits`. A mixed-unit rollup carries achievement, weight, contribution, and status from its original hierarchy calculations. [Column registry](../src/lib/report-columns.ts) · [Summary row construction](../src/lib/report-views.ts)

The service builds full scorecard groups from stored evaluation, then shapes the view. Filters hide rows without recalculating parent or card figures. In perspective mode the objective-level selection, unplanned rule, and objective status rule run before the perspective's own status check. A perspective with no retained objective is hidden. Section headers can be toggled separately from row detail. Whole-card counters report total activities, activities with plan greater than zero, and activities with actual aggregate greater than zero. A stored zero is still present in a monthly cell, but it does not increment the report's **Activities with an actual** counter. The status chips count rows in view, including summary rows at the selected detail level. [Report construction](../src/lib/services/report.service.ts) · [Filtering and rollups](../src/lib/report-views.ts) · [Report DTO](../src/lib/report-types.ts)

### Browser output

The page supplies the resolved DTO to `ReportExportButtons`. It contains selected groups, canonical columns, evaluated rows, enabled month pairs, status, and review metadata. The text and raw formatters handle human labels versus enum codes, exact values, and blanks. Printed values and the table can use grouping, a percent sign, or an ETB prefix with up to two decimal places in report totals. A missing monthly cell displays a dash on the screen and PDF and an empty quoted field in CSV. Recorded zero displays as zero in each format. [Cell formatters](../src/lib/report-cells.ts) · [Unit display](../src/lib/units.ts) · [Report page](<../src/app/(protected)/reports/page.tsx>)

| Output | Implementation |
| --- | --- |
| CSV | Browser Blob with UTF-8 BOM and CRLF lines, quoted fields, raw decimal strings where available, and enum codes for direction, method, and status. Starts with report metadata, review states, notices, and row counts, then the flattened report table. Escapes spreadsheet-formula prefixes on exported fields. Monthly headers use fiscal identifiers when enabled. |
| PDF | Dynamically imports jsPDF and AutoTable. Uses landscape A4 for up to 12 total columns and A3 above that, with fit-scaled column widths, repeated page headers and page-number footers, workflow state, optional group sections, and colored status cells. On PDF generation error it opens the browser print dialog. |
| Print view | Calls `window.print()` on the current report. The report uses print styles to hide filters, export controls, and screen metric cards. |

Both file names use `Scorecard_Report_<sanitized label>_<period id>_<UTC date>` with the corresponding suffix. Exports use the current report snapshot in the browser. [Export implementation](../src/components/reports/report-export-buttons.tsx)

## Excel templates and import

### Workspace and access

The Excel workspace supports **Scorecard structure**, **Monthly plans**, and **Monthly actuals**. The user selects the workflow and target, downloads a populated or example template, attaches the completed file, checks it, reviews the preview, and confirms the import. Switching the workflow or target clears the file and preview. The screen shows created, updated, unchanged, and skipped counts, conflicts, and row-level issues. It requires an applicable overwrite acknowledgment before enabling import. [Excel page](<../src/app/(protected)/admin/import/page.tsx>) · [Excel workspace](../src/components/admin/excel-import-workspace.tsx) · [Import DTOs](../src/lib/excel/types.ts)

| Workflow | Target and access |
| --- | --- |
| Structure template | Department ID and fiscal year from 2000 to 2100. Requires View and either Create or Edit. |
| Structure import | Active department and fiscal year. Requires View and Create when creating a new card, or View and Edit when replacing an existing one. Replacement requires an editable structure and no monthly rows. |
| Plan or actual template/import | Existing scorecard ID. Requires View and Edit. An unviewable or missing card receives 404 and a view-only card receives 403. Commit checks the monthly policy for the chosen kind. |

Both roles can open the workspace. It lists active departments in the union of Create and Edit scope, and cards in Edit scope ordered by descending year and department name. Badges identify verification and the presence of any monthly rows. Year choices include the current fiscal start, next year up to 2100, and years with writable cards. The direct structure template lookup checks the department's existence and grants, while the active requirement applies to the selection list and write. [Options and permissions](../src/lib/services/excel-import.service.ts)

### HTTP contract

| Endpoint | Request and success |
| --- | --- |
| `GET /api/admin/excel/template` | Query `kind=structure` with `departmentId` and `fiscalYear`, or `kind=plans` / `kind=actuals` with `scorecardId`. Returns an XLSX attachment with no-store and a name of the form `<kind>-<department slug>-fy<start>.xlsx`. Typed failures return plain text. |
| `POST /api/admin/excel/import` | Multipart fields `kind`, `file`, `departmentId`, `fiscalYear`, and `scorecardId` as applicable. `overwrite` and `validateAfterImport` are enabled by the exact string `true`. Default mode returns `{ ok: true, mode: "preview", preview }`, including any discovered row issues. |
| `POST /api/admin/excel/import?mode=commit` | Same workbook and target fields, with overwrite confirmation when required. Re-runs analysis against current grants and stored data, then returns `{ ok: true, mode: "commit", outcome }`. The commit request carries the workbook again and uses no saved preview token. |

Both route handlers are dynamic and use Node.js for ExcelJS. Typed failures map to 401 for unauthenticated, 403 for forbidden, 404 for missing, 400 for validation, and 409 for import conflicts. The import handler returns `{ ok: false, message }` for failures it processes. The proxy has its own unauthorized response shape when it handles a request first. Unhandled exceptions are logged and return a generic 500. A successful commit revalidates the import, departments, scorecard list and detail, data entry, dashboard, and reports paths. [Template handler](../src/app/api/admin/excel/template/route.ts) · [Import handler](../src/app/api/admin/excel/import/route.ts)

### Workbook layout and identity

Every generated workbook includes `Instructions`, a hidden `Context` sheet with department name, fiscal year, and scorecard ID, and a visible `Examples` sheet for guidance. Structure workbooks additionally carry a hidden `Lists` sheet for dropdown validation. On upload, the selected target and authenticated grants are authoritative. Missing `Context` is accepted with a note. Present context can reject a different department name or parseable fiscal year. The parser reads the context scorecard ID, but the service matches monthly rows by activity ID within the selected scorecard. [Workbook generation](../src/lib/excel/templates.ts) · [Context reader](../src/lib/excel/parsing.ts) · [Target checks](../src/lib/services/excel-import.service.ts)

| Sheet | Columns |
| --- | --- |
| `Perspectives` | `Key`, `Name`, `Weight %` |
| `Objectives` | `Key`, `Perspective Key`, `Name`, `Weight %` |
| `Activities` | `Key`, `Objective Key`, `Name`, `Weight %`, `Unit of Measure`, `Direction`, `Annual Target`, `Baseline`, `Responsible Units`, `Remark`, `Target Metric Method` |
| `Plans` or `Actuals` | `Activity ID`, `Activity`, `Perspective`, `Objective`, `Unit`, `Direction`, `Weight %`, 12 fiscal months, and `Target Metric Method`. Actuals also has `Already recorded`. |

- A structure template for an existing card prefills its ordered tree with workbook-local keys such as `P1`, `O1`, and `A1`. For an empty card it supplies linked editable examples with both measurement directions. Each key starts with a letter and accepts letters, digits, underscore, and hyphen to a total of 32 characters. Keys must be unique on their sheet and parent references match case-insensitively. Sibling names are whitespace-normalized and checked case-insensitively. Structure name limits are 150 for perspectives, 200 for objectives, and 250 for activities.
- Structural rows require weights, a valid unit, an annual target, and at least one responsible name for each activity. Blank baseline becomes zero, blank direction defaults to higher, blank method defaults to periodic, and blank remark becomes null. The direction parser accepts enum codes and common human aliases. Method values use the enum vocabulary. Remark and responsible names fields accept up to 2,000 characters. Responsible names are separated by semicolons. The importer first matches active department names case-insensitively, then tries normalized names with punctuation, accents, ampersands and trailing organization terms normalized. A unique match becomes a join row. Unmatched or ambiguous names become free-text labels with a nonblocking message.
- Plan and actual templates prefill saved values and activity metadata. Actuals identify the fiscal months with existing records. The month header is of the form `FY2026-M1 · July 2026`. Case-insensitive header matching allows column reordering and supports bare `M1` through `M12`. At least one valid month column is required. The first header for a repeated month wins and a labeled wrong fiscal year raises an issue. The activity ID is the row key. The parser compares a supplied activity display name to the current name and currently treats a mismatch as a blocking issue even though its message calls it a warning. Other activity descriptors support offline reading.

[Workbook contracts](../src/lib/excel/types.ts) · [Templates](../src/lib/excel/templates.ts) · [Header parsing](../src/lib/excel/parsing.ts) · [Structure and row validation](../src/lib/services/excel-import.service.ts)

### Validation, analysis, and writes

The upload limit is 5 MiB, 12 sheets, 5,000 worksheet rows per sheet, and 2,000 nonempty data rows per parsed sheet. The loader rejects `.xlsm`, checks the ZIP signature, and requires ExcelJS to load an XLSX workbook. Input formulas and spreadsheet errors in consumed cells are reported as invalid rather than evaluated. Reference and example fields outside the data being parsed can be ignored by a workflow. Numeric parsing handles percentage-formatted Excel values, text percents, an ETB prefix, and correctly grouped thousands. It rejects malformed grouping, scientific notation in text, and accounting parentheses, then applies the shared scale and range check. Templates represent values needing more than 15 significant digits as text for round-trip precision. ETB workbook number formatting shows two decimals. [Workbook utilities and limits](../src/lib/excel/workbook-utils.ts) · [Typed cell parsing](../src/lib/excel/parsing.ts)

Preview reports target mode `create`, `replace`, or `update`, row counts, changed/new/unchanged/skipped counts, and `issues`, `conflicts`, and `notes`. An issue contains sheet, row, field, value, and reason. The server returns at most 200 issues and notes omitted ones. The UI initially shows 25 problems and up to 50 overwrite conflicts. Blocking issues set `canCommit` false and prevent all writes. Monthly filled-row limit errors are converted to issues. A structure filled-row limit error can reach the route's generic 500. [Preview analysis](../src/lib/services/excel-import.service.ts) · [Preview UI](../src/components/admin/excel-import-workspace.tsx)

| Kind | Commit behavior |
| --- | --- |
| Structure | Draft siblings can total up to `100.0001`. Optional verification checks full child coverage and final totals. Create uses one nested write and the department/year uniqueness key. Replace always requires confirmation and refuses submitted or approved structure or any existing plan or actual, including zero. It takes the shared lock, rechecks state and monthly row counts, then deletes and rebuilds the child tree in one transaction. It clears verification and preserves the card ID, current draft/returned state, and review history. |
| Plans | An empty cell leaves that coordinate alone. A supplied zero is a value. Identical duplicates within the workbook collapse into one coordinate and conflicting duplicates block import. Existing equal values are unchanged. Existing different values require overwrite confirmation. The importer hands the valid values to the monthly batch upsert and the save checks that the plan track is still editable. |
| Actuals | The same activity and cell validation applies. Every existing actual is skipped, even if the incoming value matches or the actor is a global admin. The locked monthly write uses `SKIP` and accounts for actual rows recorded concurrently after analysis. The import outcome can be a successful no-op when all supplied coordinates are unchanged or skipped. |

Overwrite counts for plans reflect commit-time analysis before the monthly write transaction. The monthly service rechecks grants, membership, and plan editability when it saves. Optional post-import verification runs after the structure transaction and requires Edit. A Create-only actor can therefore create the scorecard and receive a successful import response with `validated: false`. Verification failure leaves the saved structure available for editing. Neither structure nor monthly import submits a review. [Commit implementation](../src/lib/services/excel-import.service.ts) · [Monthly transaction behavior](../src/lib/services/monthly-data.service.ts)

## Configuration and operations

### Prerequisites and environment

The repository's supported local baseline is Node.js 24+, npm, and PostgreSQL 16+. The Docker definition uses Node 24 on Debian Bookworm slim and PostgreSQL 18. Start with an existing PostgreSQL database and an account able to apply migrations in its schema. Create a local `.env` with the variables below. Git ignores `.env*`, including the example mentioned in the quickstart, so a fresh checkout should use the variable table. [Quickstart](../README.md) · [Environment exclusions](../.gitignore) · [Dockerfile](../Dockerfile) · [Compose](../docker-compose.yml)

| Variable | Use |
| --- | --- |
| `DATABASE_URL` | Required PostgreSQL connection string for the app and Prisma commands. Integration scripts use its server and role to create a disposable database. |
| `AUTH_SECRET` | Required signing/encryption secret for Auth.js. Set a long random value and share it among web instances of the same deployment. |
| `SEED_ADMIN_USERNAME` | Seed, verification, and reset username. Trimmed and lowercased, with `admin` as the default. |
| `SEED_ADMIN_PASSWORD` | Required for seed, password reset, and the credential check. Seed and reset require at least 12 characters. |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Optional Next.js build setting for consistent Server Action encryption across replicas. Next expects a base64-encoded AES key of 16, 24, or 32 bytes. |
| `NEXT_TELEMETRY_DISABLED` | Set to `1` by the Docker and browser audit run paths. |

The server auth and Prisma modules read configuration at import time. Next loads app environment files, while Prisma's config and the scripts that need them use dotenv. Production builds should run with the required environment available during server-module loading. Both the browser audit and the manual capture set their local test URL through Auth.js environment variables. [Auth setup](../src/auth.ts) · [Runtime client](../src/lib/prisma.ts) · [Prisma configuration](../prisma7.config.ts) · [Operations guide](operations.md)

### Local setup and application commands

```sh
npm ci
npm run db:generate
npx prisma migrate deploy --config prisma7.config.ts
npm run db:seed
npm run dev
```

Open `http://localhost:3000` and sign in with the seeded account. `npm run build` creates the production build and `npm run start` serves that build. Generate Prisma Client after schema changes and use the explicit repository config for Prisma CLI operations. `npm run db:migrate` runs `prisma migrate dev` for a development database. `npm run db:studio` opens Prisma Studio against the configured database. `npx prisma validate --config prisma7.config.ts` validates the Prisma configuration and schema. [Package scripts](../package.json) · [Local setup](../README.md) · [Prisma configuration](../prisma7.config.ts)

### Seed and account recovery

The seed upserts and activates **Administration**, **Finance & Accounts**, **Human Resources**, and **Information Technology** with default descriptions. It creates a missing configured admin in Administration and grants all five permissions on these four departments. For an existing username it makes the account active, sets the role to `ADMIN` and the home to Administration, and preserves the password and existing grants. Seeding prepares departments and an account. Working scorecards and monthly values are created through the feature workflows. [Seed](../prisma/seed.ts)

`npm run verify:auth` checks the configured account's existence, active state, and bcrypt match directly against PostgreSQL. It prints the result, including credential failures, independently of browser sign-in. `npm run reset:admin` hashes the configured password and updates the existing username's hash and active flag. The reset targets an existing account and preserves its role and home. [Credential check](../scripts/verify-auth.ts) · [Password reset](../scripts/reset-admin-password.ts)

### Docker and production behavior

The Compose stack defines `postgres` and `web`. The web container waits for the database health check, talks to the `postgres` service name, and is published on port 3000. PostgreSQL is published on host port 5432 and persists in the named `postgres-data` volume mounted at `/var/lib/postgresql`. The Dockerfile installs OpenSSL and CA certificates, installs npm dependencies, generates Prisma Client, and builds the app. Its startup command deploys migrations before running `npm run start`. The intended Compose sequence is to supply deployment database and Auth.js values, run `docker compose up --build`, then run `docker compose exec web npm run db:seed` for the first account. [Dockerfile](../Dockerfile) · [Compose stack](../docker-compose.yml)

The supplied build sets `NODE_ENV=production` before plain `npm ci`. Under npm's default configuration that omits dev-only dependencies, including the Tailwind PostCSS plugin needed for the build and `tsx` needed for the seed. Provisioning the image also needs build-time configuration for any required environment read while Next imports server modules. The Compose `environment` block supplies container runtime settings, and `.dockerignore` excludes `.env` from the build context. These details matter when following the Compose quickstart on a clean machine. [Package dependencies](../package.json) · [PostCSS configuration](../postcss.config.mjs) · [Dockerfile](../Dockerfile) · [Docker context exclusions](../.dockerignore)

For an internal deployment, the operations guide covers HTTPS termination, restricting database exposure, PostgreSQL backup and restoration, and shared action encryption for replicas. The Prisma DB is the persistent state store for accounts, grants, scorecards, monthly data, review, notifications, and audit events. The browser generates report exports and Excel handlers return workbook bytes in request/response. [Operations guide](operations.md) · [Export code](../src/components/reports/report-export-buttons.tsx) · [Template handler](../src/app/api/admin/excel/template/route.ts)

### Framework notes for this checkout

The Next version is pinned. The local release's App Router guides live under `node_modules/next/dist/docs/` and cover Server/Client Components, App Router layouts, mutations, Route Handlers, and the Proxy file convention. The managed `AGENTS.md` block is maintained by Next's `generate-agent-files.js` and `CLAUDE.md` references it. See those guides for framework changes before implementing new application code. [Project instructions](../AGENTS.md) · [Claude configuration](../CLAUDE.md) · [Next configuration](../next.config.ts)

Next's Proxy convention locates the file beside the App Router directory. This tree has `src/app` with `proxy.ts` at the repository root. The installed webpack discovery looks beside `src/app`, and the committed webpack browser-audit build summary has no Proxy entry. For a redirect or 401-shape investigation, check proxy registration in the deployed build. The protected layout, feature actor loaders, service grants, and API handlers enforce access at their own entry points. [Root proxy](../proxy.ts) · [Layout guard](<../src/app/(protected)/layout.tsx>) · [Audit build output](audits/browser/production-build.log)

## Verification and troubleshooting

### Verification commands and side effects

| Command | Coverage and prerequisites |
| --- | --- |
| `npm run test:bsc` | Fiscal periods, decimal arithmetic, direction, completeness, rollups, initialization, and cumulative methods with in-memory inputs. [Script](../scripts/verify-bsc-calculations.ts) |
| `npm run test:report` | Cell typing, formatting, CSV escaping, status colors, and other export rules using fixtures. [Script](../scripts/verify-report-export.ts) |
| `npm run test:options` | Query options, columns, summary levels, view filters, and preservation of engine totals. [Script](../scripts/verify-report-options.ts) |
| `npm run test:excel` | In-memory template round-trips, workbook readers, validation, and refusal paths. [Script](../scripts/verify-excel.ts) |
| `npm run test:permissions` | In-memory scope and lock assertions. Loads server modules and needs `DATABASE_URL` to initialize the adapter, with no database queries in these assertions. [Script](../scripts/verify-permissions.ts) |
| `npm run test:workflow` | Disposable `bsc_workflow_test_…` PostgreSQL database. Migrates and verifies hierarchy, review routing and locks, imports, notifications, and persisted evaluation. [Script](../scripts/verify-workflow-integration.ts) |
| `npm run test:access-cumulative` | Disposable `bsc_access_test_…` database. Verifies grant migration and revocation, independent rights, cumulative methods, dashboard filters, reports, and templates. [Script](../scripts/verify-access-cumulative-integration.ts) |
| `npm run test:calculations:scenarios` | Deterministic scoring and edge cases against the independent audit oracle. Writes scenario evidence JSON. [Scenarios](../scripts/verify-calculation-scenarios.ts) · [Oracle](../scripts/calculation-audit-oracle.ts) |
| `npm run test:calculations:parity` | Broad parity scenarios against the oracle. Writes parity evidence JSON. [Script](../scripts/verify-calculation-parity.ts) |
| `npm run test:calculations:integration` | Migrated disposable PostgreSQL database for persisted values, precision, DTOs, and workflow evaluation. Writes integration evidence JSON. [Script](../scripts/verify-calculation-integration.ts) |
| `npm run test:calculations` | Runs ten verification scripts, TypeScript, and ESLint and writes the aggregate audit result. The database suites require access to the maintenance DB and `CREATEDB`. [Audit runner](../scripts/verify-calculation-audit.mjs) |
| `npm run test:calculations:browser` | Builds and serves an isolated production checkout with a disposable PostgreSQL database. Interacts with the real browser UI and captures audits of saved values, previews, charts, CSV, and PDF. `npm run test:calculations -- --browser` includes it in the full audit run. [Browser audit](../scripts/verify-calculation-browser.mjs) |
| `npx tsc --noEmit`, `npm run lint`, `npm run build` | Types, lint, and the production build. ESLint uses the Next core-web-vitals and TypeScript presets, with generated client and build directories excluded. [TypeScript configuration](../tsconfig.json) · [Lint configuration](../eslint.config.mjs) |

The isolated database scripts use the PostgreSQL maintenance database `postgres`, redirect their process to a uniquely named test database, and drop that test database during cleanup. Node test scripts that import server-only modules run with `--conditions=react-server --import tsx`. The calculation audit scripts write evidence under `docs/audits/`. The browser case expects Playwright Core through `BSC_AUDIT_BROWSER_TOOLS` or the default local tooling path, selects its browser binary through `BSC_AUDIT_BROWSER_PATH` or Windows Edge, and uses `BSC_AUDIT_PORT` (default 3188). [Integration example](../scripts/verify-workflow-integration.ts) · [Browser script](../scripts/verify-calculation-browser.mjs)

### End-to-end trace for a new installation

1. Sign in as the seeded administrator. Create an active department and a user with View/Create/Edit there. Choose a different active reviewer account with View/Review for that same scorecard department. They can be in another department or have either role.
2. Create a scorecard for that fiscal year. Add a perspective and an objective with 100% weight each. Add two activities whose weights sum to 100, with at least one responsible unit each. Pick different directions or target methods to exercise the inputs.
3. Verify the structure, reload its detail if the verification badge is stale, then submit it. Open the request from the reviewer's bell, return it with a comment, and verify the event history. Resubmit and approve to exercise both outcomes.
4. Draft plans or initialize them. Select a single month and a whole-year preview. Save, submit plans explicitly, and approve them with the reviewer. The plans are locked until an eligible reopen.
5. Enter actuals including a zero for a lower-is-better activity. Refresh to verify persistence. Export an actual template containing that recorded cell and preview an import. The cell is counted as skipped. An eligible global admin's changed manual actual creates a correction audit.
6. Select the same scorecard and fiscal range in dashboard and reports. Check activity calculations, required-actual coverage, the perspective filter, and both export formats. Reopen structure with the global admin to check that the plan track resets and the monthly rows remain.

### Troubleshooting paths

| Symptom | What to inspect |
| --- | --- |
| A user can sign in but sees no departments | Check live View grants, the target active flag, and the distinction between home department and explicit access. |
| An administrator cannot manage a department or scorecard | Check the account-management role/home condition for department and user records. Check View plus the specific action flag for BSC data. Inspect workflow state after grants are confirmed. |
| Verification succeeded but submit remains disabled | Reload detail and check `validatedAt`, `status`, and Edit. The verify action itself only returns a result. |
| Plans can be saved but cannot be submitted | Confirm the structure is approved, at least one positive plan is stored, the plan track is editable, and the client has no unsaved plan changes. |
| Nobody received the review request | Check active users, active home departments, and View/Review on the scorecard's department. The parent field alone is report context. |
| A saved zero looks like a missing entry or the activity is red | Compare the presence flags, plan positivity, direction, and the required months for that activity's method. Report counters that test `actual > 0` omit saved zeros. |
| Consolidated score is unavailable | Check for activities, verification, a positive plan in the effective period, valid sibling totals, and scorable positive weight. Single-month cumulative results use the year-to-date endpoint. |
| Report year or department count seems inconsistent | Compare the selected card headings and their fiscal years with the period label. In multi-card scope the service groups by scorecard even across years. |
| Workbook will not commit | Read the first blocking issue and check worksheet name, header, fiscal context, activity ID/name, scale, existing data or review lock, and overwrite confirmation. Use the matching target's template to refresh identifiers. |
| Unexpected build or sign-in failure | Check Node and dependency installation, generated client, deployed migrations, runtime environment, and active account. Check the compiled proxy registration when the symptom is an early redirect. |

[Existing troubleshooting guide](troubleshooting.md) · [Operations guide](operations.md)

## Source and artifact index

### Domain modules

| Area | Primary implementation |
| --- | --- |
| Department scope and admin identity | [Department grants](../src/lib/department-permissions.ts) · [Scope and hierarchy](../src/lib/department-scope.ts) · [Administration identity](../src/lib/administration.ts) |
| Structure identity, verification, deletion | [Scorecard service](../src/lib/services/scorecard.service.ts) · [Structure service](../src/lib/services/scorecard-structure.service.ts) · [Scorecard lock](../src/lib/services/scorecard-write.ts) |
| Data validity and arithmetic | [Input values](../src/lib/bsc-input.ts) · [Core calculation and period rules](../src/lib/bsc-calculations.ts) · [Units](../src/lib/units.ts) · [Direction](../src/lib/measurement.ts) · [Target method](../src/lib/target-metric.ts) |
| Monthly plans, actuals, and preview | [Monthly service](../src/lib/services/monthly-data.service.ts) · [Types](../src/lib/monthly-data-types.ts) · [Initialization](../src/lib/monthly-plan-initialization.ts) · [Preview](../src/lib/monthly-preview.ts) · [Persisted evaluation](../src/lib/services/scorecard-evaluation.ts) |
| Review state, notifications, audit | [Vocabulary](../src/lib/review.ts) · [Service](../src/lib/services/review.service.ts) · [Review UI](../src/components/scorecards/review-panel.tsx) · [Notification components](../src/components/notifications/) |
| Dashboard | [Service](../src/lib/services/dashboard.service.ts) · [Service DTO](../src/lib/dashboard-types.ts) · [Components](../src/components/dashboard/) |
| Reporting | [Service](../src/lib/services/report.service.ts) · [DTO](../src/lib/report-types.ts) · [Period utilities](../src/lib/reporting.ts) · [Columns](../src/lib/report-columns.ts) · [Options](../src/lib/report-options.ts) · [Views](../src/lib/report-views.ts) · [Cells](../src/lib/report-cells.ts) · [Components](../src/components/reports/) |
| Excel | [Import service](../src/lib/services/excel-import.service.ts) · [Workbook modules](../src/lib/excel/) · [HTTP endpoints](../src/app/api/admin/excel/) |
| Database lifecycle | [Schema](../prisma/schema.prisma) · [Migrations](../prisma/migrations/) · [Seed](../prisma/seed.ts) · [Runtime client](../src/lib/prisma.ts) |

### Retained code and supporting material

- The exported scorecard identity update and several service-read actions have no in-app UI caller. Server pages call the read services directly. The read wrappers are `listScorecardsAction`, `getScorecardAction`, `getScorecardStructureAction`, `getMonthlyWorkspaceAction`, `getReviewHistoryAction`, and `getNotificationsAction`. The separate `reopenScorecardStructure` export only clears verification on an already editable scorecard. The review panel uses the audited `reopenReview` path. [Actions](../src/app/actions/) · [Scorecard service](../src/lib/services/scorecard.service.ts) · [Review actions](../src/app/actions/review.ts)
- `validation.ts`, `form-data.ts`, and `action-response.ts` contain generic Zod schemas and helpers with no current application imports. Several of those schemas have older constraints, such as a unit list before ETB and strict 100% equality. The currently called services and client schemas define effective validation. `public/` holds the original scaffold SVGs and the App Router serves the favicon from `src/app/`. [Legacy validation](../src/lib/validation.ts) · [Form helpers](../src/lib/form-data.ts) · [Response helpers](../src/lib/action-response.ts) · [Static assets](../public/)
- The root README is the quickstart. The documentation index points to the operational, feature, administrator, security, calculation, troubleshooting, and brief technical guides. Older guides and UI copy can use parent-only review language. The current review audience is set by View/Review grants on the scorecard department. [Quickstart](../README.md) · [Documentation index](README.md) · [Existing technical reference](technical-reference.md)
- The manual folder contains the searchable user manual PDF, editable training PowerPoint, authoring outline, screenshots, previews, and validation evidence for the 41-page and 41-slide versions. The older deck sits at the docs root. `capture-manual.mjs` uses the existing production build, Playwright Core, Windows Edge, and a disposable `bsc_manual_…` database to generate demonstration screenshots on port 3187. `BSC_MANUAL_BROWSER_TOOLS` can specify the Playwright module. The Python builder renders the PDF and slides with ReportLab, python-pptx, and supporting imaging/font tooling. [Manual index](manual/README.md) · [Build manifest](manual/build-manifest.json) · [Screenshot capture](../scripts/docs/capture-manual.mjs) · [Manual builder](../scripts/docs/build-user-manual.py)
- `docs/audits/` contains the dated calculation audit Markdown and PDF, scenario/integration before-and-after files, parity results, aggregate verification, and browser screenshots, CSV, PDF, and logs. The dated evidence reports 38,227 counted scenarios and 14 browser checks. The Python audit builder assembles the saved evidence into the PDF. `.tmp-audit/` contains auxiliary inspection scripts and images. [Calculation audit](audits/calculation-audit-2026-11-06.md) · [Audit evidence](audits/) · [Audit PDF builder](../scripts/docs/build-calculation-audit-report.py)
- `gitpush.sh` is a contributor helper that stages all changes, commits with the supplied or timestamped message, and pushes the current branch. Agent skill files and lock metadata are tooling references. Build output, local environment files, and generated Prisma client are managed by their respective tools. [Git helper](../gitpush.sh) · [Skill metadata](../skills-lock.json) · [Ignored paths](../.gitignore)

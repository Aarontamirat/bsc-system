# System Overview

## Purpose

The Department Balanced Scorecard (BSC) System is an internal web application for measuring departmental performance. It replaces ad-hoc spreadsheets with a consistent structure for plans, actual results, performance scores, and consolidated reporting.

The system supports the following workflow:

1. An administrator sets up departments and user accounts.
2. Department users or administrators create one annual draft scorecard per department.
3. The scorecard is organized into perspectives, objectives, and activities.
4. A user with Edit access verifies and explicitly submits the structure to assigned reviewers for approval.
5. Department members save and preview draft plans, then explicitly submit them for the same review.
6. Users/admins record monthly actuals once; recorded values lock.
7. Users review dashboards, notifications and reports, then export or print them when needed.

## Main areas

| Area | Purpose |
| --- | --- |
| Dashboard | Department/period/perspective filters, perspective pie and achievement bars, score trend, reporting coverage and review queue. |
| Scorecards | Creates and maintains the annual BSC structure. |
| Plans & Actuals | Stores monthly planned and actual values for every activity. |
| Consolidated Reports | Filters and presents performance data; supports CSV, PDF, and printing. |
| Departments | Creates and manages the department hierarchy. |
| Users | Creates and manages system accounts. |
| Notification bell | Private unread counts, direct review links and approval/return updates in the top-right drawer. |
| Excel Import | Downloads controlled templates and imports structure, plans, or actuals. |

## Scorecard hierarchy

Every scorecard uses the same four levels:

```text
Department scorecard
└── Perspective (for example, Customer Service)
    └── Objective (for example, Improve response time)
        └── Activity (the measurable item that receives plans and actuals)
```

Each level has weights. Perspectives must total 100% within a scorecard, objectives must total 100% within their perspective, and activities must total 100% within their objective before the scorecard can be validated.

## Roles at a glance

| Role | Primary responsibilities |
| --- | --- |
| User | Creates/edits draft scorecards and plans, records new actuals, and reviews submissions wherever the relevant department rights are granted. |
| Department administrator | Uses assigned scorecard/plan/review rights, plus home-department account/profile management; cannot overwrite actuals. |
| Company-wide administrator | An administrator assigned to the department named `Administration`. Manages accounts, departments and access grants; data operations still require the relevant grants. |

Department access is assigned per user and per department, with separate View, Create, Edit, Delete and Review rights. A parent relationship does not grant access. The dashboard presents one assigned department at a time.

## Information lifecycle

1. **Draft:** Build the structure and save/preview plans. Verification confirms weights; it does not mean ready.
2. **Submitted:** Explicitly sent to users with Review access. Submitted structures/plans lock.
3. **Approved:** A reviewer approves the submission. Only approved records are ready.
4. **Returned:** The reviewer supplies a required comment; the owner can revise and resubmit.
5. **Reopened:** Only a global administrator with Edit access can reopen locked records, with audit history. Reopening a structure resets plan approval too.

Submissions notify active users with View and Review access to the owning department. The reporting parent is retained as context; it does not grant review rights. Actual entry requires Edit access and continues independently of review. Recorded actuals require an explicit audited correction by a global administrator with Edit access.

## What is deliberately not consolidated

Departments may have different activity units—such as percentages, counts, hours, and Ethiopian Birr (ETB). The application scores each department independently. The dashboard displays the selected accessible department and perspective for the chosen period; it does not calculate company-wide scores or add departments' raw plans and actuals together.

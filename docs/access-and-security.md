# Access and Security

## Authentication

The application uses username/password authentication. Usernames are normalized to lowercase when signing in. Passwords are stored as bcrypt hashes, never as plaintext.

Sessions use signed JWTs and expire after eight hours. An inactive account cannot authenticate, even if it has a valid password.

## Authorization model

Authorization is checked on the server for every mutation. Hiding a menu item or page is not the security control; a request that lacks the required server-side permission is refused.

Each user has explicit grants for individual departments. A grant never includes children or deeper descendants. Account roles control account administration; department grants control scorecard data.

| Account type | Can view | Can write |
| --- | --- | --- |
| User | Departments with View granted | Departments with the relevant Create, Edit, Delete or Review right |
| Department administrator | Departments with View granted | Same data grants; may also manage accounts in their home department |
| ADMIN in `Administration` department | Departments with View granted | Same data grants; may manage all accounts and assign department access |

An `ADMIN` in `Administration` can configure every user's rights under **Users → Department access**, including their own. This account administration privilege does not bypass assigned data grants. Existing global administrators receive explicit grants to all current departments during migration.

View is required for other rights. Create permits new annual scorecards; Edit covers draft structure, monthly plans, new actuals and validation; Delete permits deleting empty draft/returned scorecards; Review permits approval or rejection. Workflow locks and saved-actual protections still apply. Permission changes are audited and take effect on the next request, including for already signed-in users. Changing a user's home department does not rewrite their grants.

## Department hierarchy

The hierarchy records reporting relationships. It does not grant access. The migration initially grants existing users home access plus view/review access to immediate children; deeper descendants receive no grant. Newly created users receive home access only. Administrators can add or remove any individual department grant. Creating a department grants the acting global administrator access to that department; re-parenting it adds no user rights.

Users with View and Review rights for the owning department can decide its submissions, regardless of their home department. Review notifications go to active accounts with these rights. The reporting parent remains recorded as routing context. Self-review is disallowed except for a global administrator who also holds Review access.

The hierarchy does not aggregate raw values or scorecards. See [System overview](./system-overview.md).

## Operational permissions

| Action | User | Department administrator | Company-wide administrator |
| --- | --- | --- | --- |
| View scorecards | View grant | View grant | View grant |
| Create scorecards | Create grant | Create grant | Create grant |
| Delete empty draft scorecards | Delete grant | Delete grant | Delete grant |
| Change/validate draft structure | Edit grant | Edit grant | Edit grant |
| Edit draft monthly plans | Edit grant | Edit grant | Edit grant |
| Enter a new actual | Edit grant | Edit grant | Edit grant |
| Correct saved actual | No | No | Edit grant, explicit audited correction |
| Import Excel data | Relevant Create/Edit grant, same locks | Same | Same |
| Approve/return submissions | Review grant | Review grant | Review grant |
| Reopen submitted/approved records | No | No | Edit grant, audited |
| Manage organization hierarchy | No | No | Yes |
| Manage users | No | Own department only | Any department |
| Assign department grants | No | No | Any user |

## Security practices for administrators

- Give each person an individual account. Do not share administrator credentials.
- Use passwords of at least 12 characters; use a password manager where possible.
- Disable accounts promptly when staff leave or change responsibilities.
- Use `USER` by default and grant `ADMIN` only where it is needed.
- Keep the `Administration` department active and reserve its assignment for trusted company-wide administrators.
- Use HTTPS through a reverse proxy for any LAN or internet deployment.
- Change all placeholder secrets and database passwords before deployment.
- Limit PostgreSQL network exposure to trusted hosts.
- Back up the PostgreSQL database and test restoration regularly.

## Data safeguards in the application

- Actual values are locked after users or department administrators save them; a saved zero is also locked. Excel imports never overwrite them.
- Submitted/approved structures and plans require an audited global reopen before edits.
- Notifications are private to each recipient and served without shared caching.
- Monthly plan/actual batch writes are transactional, so a rejected save does not partially update the batch.
- Draft scorecards with operational data cannot be deleted.
- Excel imports are previewed before confirmation, validated as a whole, and cannot execute formulas, macros, or external links.
- Spreadsheet exports escape formula-like values to reduce CSV formula injection risk.

## Incident response basics

If you suspect an account, password, or data record was misused:

1. Disable the affected account immediately.
2. Record what happened, including user, department, date/time, and values involved.
3. Change credentials and review administrator assignments.
4. Correct data through the company-wide administrator’s audited correction workflow rather than direct database editing.
5. If database recovery is needed, use a tested backup and involve the system owner.

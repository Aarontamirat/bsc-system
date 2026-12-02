# Operations Guide

## Requirements

- Node.js 24 or later
- PostgreSQL 16 or later for a local installation (the supplied container stack uses PostgreSQL 18)
- npm

## Local installation

1. Copy `.env.example` to `.env`.
2. Set a PostgreSQL `DATABASE_URL`.
3. Set a long random `AUTH_SECRET`.
4. Set `SEED_ADMIN_USERNAME` and a `SEED_ADMIN_PASSWORD` of at least 12 characters.
5. Install dependencies and prepare the database:

```bash
npm ci
npm run db:generate
npx prisma migrate deploy --config prisma7.config.ts
npm run db:seed
```

6. Start the application:

```bash
npm run dev
```

Open `http://localhost:3000`.

The seed creates/updates the default departments and creates the initial administrator in the `Administration` department. If the seeded username already exists, the seed preserves its existing password and makes the account active, an administrator, and assigned to `Administration`.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string. |
| `AUTH_SECRET` | Yes | Long random secret used by authentication. |
| `SEED_ADMIN_USERNAME` | For seed | Username for initial seeded administrator. |
| `SEED_ADMIN_PASSWORD` | For seed | Initial seeded administrator password; minimum 12 characters. |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Optional | Shared base64 AES key when running multiple web instances. |

Keep `.env` out of source control. Generate secrets with a suitable cryptographically secure tool, and rotate any placeholder value before deployment.

## Docker deployment

The supplied `docker-compose.yml` starts PostgreSQL and the web application.

1. Change the database password, `AUTH_SECRET`, and seeded administrator password in the deployment environment before starting containers.
2. Build and start:

```bash
docker compose up --build
```

3. Seed the first administrator once the web service is running:

```bash
docker compose exec web npm run db:seed
```

4. Open `http://localhost:3000` from the host.

The image applies Prisma migrations when the web container starts. PostgreSQL data is stored in the named `postgres-data` volume.

## LAN and production checklist

- Place the app behind a reverse proxy that terminates HTTPS.
- Restrict access to trusted organizational networks and firewall the PostgreSQL port.
- Do not use the sample passwords or secrets from `docker-compose.yml`.
- Make regular PostgreSQL backups and test a restoration procedure.
- Monitor container/application logs and available disk space.
- Use a stable host name and document the internal URL for users.
- For multiple web replicas, set the same `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` in every replica.

## Database commands

| Command | Purpose |
| --- | --- |
| `npm run db:generate` | Generate Prisma Client. |
| `npm run db:migrate` | Create/apply a development migration. Use only in an appropriate development workflow. |
| `npx prisma migrate deploy --config prisma7.config.ts` | Apply existing migrations in deployment environments. |
| `npm run db:seed` | Seed default departments and initial admin. |
| `npm run db:studio` | Open Prisma Studio for controlled database inspection. |

Avoid direct database edits in production. They can bypass the application’s validation, locking, and authorization rules.

## Verification before release

Run the relevant checks after installing dependencies and generating Prisma Client:

```bash
npx prisma validate --config prisma7.config.ts
npm run db:generate
npm run test:bsc
npm run test:report
npm run test:excel
npm run test:permissions
npm run test:options
npm run test:workflow
npm run verify:auth
npx tsc --noEmit
npm run lint
npm run build
```

The workflow integration test requires a local PostgreSQL account with `CREATEDB` and access to the maintenance database `postgres`. It creates a uniquely named `bsc_workflow_test_<uuid>` database, applies the migrations there, and removes only that database in cleanup. It never changes the database named in `DATABASE_URL` or edits `.env`.

`npm run test:access-cumulative` uses a separate `bsc_access_test_<uuid>` database to verify migration grants, independent rights, active-session revocation, cumulative snapshots/increments, dashboard filters and report/template consistency. It uses the same isolated cleanup pattern.

Before upgrading an installation, back up the intended database, generate the client, and deploy pending migrations with the explicit configuration above. The responsible-unit-label migration is additive. If the configured database is missing, restore it or confirm the correct connection before applying migrations.

## First operational test

1. As the global administrator, create active departments A > B > C and accounts for B and C.
2. As a C user, create/edit and verify a scorecard; submit it explicitly.
3. Confirm both B users and B admins receive bell notifications, and A cannot review C directly.
4. Return with a comment, revise, verify/resubmit, then approve as a B reviewer. Check structure locks.
5. Save and preview C draft plans; confirm saving does not submit. Submit explicitly, then approve in B.
6. Confirm submitted/approved plans are locked for C users and admins.
7. Record actuals manually and by Excel; refresh and confirm display, including saved zero.
8. Confirm neither C users nor C admins can overwrite actuals; reimports report skipped cells.
9. Check higher/lower directions, missing-result credit, dashboard charts, review queue and reports.
10. Confirm root submissions route to global administrators, and a global reopen is audited and resets dependent plan approval.


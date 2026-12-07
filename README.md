# FlowSuite

FlowSuite is a production-style, multi-tenant SaaS workspace core built for the four-week engineering brief. It includes authentication, organizations and role-based access control, projects, tasks, customers, subscription plans with enforced limits, Stripe test-mode billing, an audit log, a usage dashboard, automated tests, API documentation, and Docker deployment.

The application is a three-tier system: a React single-page app, a stateless Express REST API, and PostgreSQL. Redis provides shared rate-limit and API-usage counters in Docker, with an in-process fallback for local development and tests.

![FlowSuite dashboard](docs/screenshots/dashboard.jpg)

[![Share FlowSuite on LinkedIn](https://img.shields.io/badge/Share%20on-LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgithub.com%2Fsonunsuu-coder%2Fflowsuite) [![FlowSuite on LinkedIn](https://img.shields.io/badge/Announcement-View%20post-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/feed/update/urn:li:share:7535768297162846208/) [![Connect on LinkedIn](https://img.shields.io/badge/Connect-Sonu%20Kumar-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/sonu-kumar-589485451/)

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, React Query, React Router |
| Backend | Node.js 22, Express 4, TypeScript, Zod, Prisma |
| Database | PostgreSQL 16 |
| Cache / counters | Redis 7 (optional locally) |
| Billing | Stripe test mode, with a mock checkout fallback when keys are absent |
| Testing | Vitest, Supertest, a dedicated PostgreSQL test database |
| Deployment | Docker Compose, nginx reverse proxy, GitHub Actions CI (workflow template) |

## Feature checklist

- **Authentication** — register, login, logout, access JWT (15 min), rotating hashed refresh tokens in an httpOnly cookie, refresh-token reuse detection, single-use password reset tokens, and login rate limiting.
- **Tenant isolation** — every tenant-owned query is filtered by the organization resolved from the session. Cross-organization project, task, customer, member, and audit access returns `404` rather than leaking existence.
- **RBAC** — Owner, Admin, Manager, and Member permissions are enforced in Express middleware and route handlers, and reflected in the UI route guards.
- **Plans and limits** — Free (3 seats, 2 active projects, 1,000 API requests/month), Starter (10 / 20 / 10,000), Professional (50 / unlimited / 100,000 plus advanced analytics). Limits are enforced server-side; downgrades that exceed usage are blocked.
- **Billing** — Stripe Checkout with signed webhooks (`checkout.session.completed`, `customer.subscription.updated/deleted`, `invoice.paid`, `invoice.payment_failed`). Without Stripe keys, the same flow runs in mock mode and records invoices.
- **Audit log** — records organization, invite, role, member, project, task, customer, and plan changes with actor, target, metadata, and timestamp. Owners and Admins can filter and paginate the log.
- **Usage dashboard** — current plan, seats/projects/API requests used against limits, task breakdowns, recent projects, and recent activity. Advanced analytics are entitlement-gated.
- **Documentation and operations** — OpenAPI 3 specification with Swagger UI, Docker Compose stack, health checks, the GitHub Actions workflow template, and this README plus an architecture note.

## Repository layout

```text
flowsuite/
├── api/                 Express + Prisma API
│   ├── prisma/          Schema, migration, seed
│   ├── src/             Routes, middleware, services, schemas
│   ├── tests/           Vitest + Supertest integration tests
│   ├── openapi.yaml     OpenAPI 3 specification served at /api/docs
│   └── Dockerfile
├── web/                 React + Vite single-page app
│   ├── src/             Pages, components, API client, auth context
│   ├── nginx.conf       Static hosting + /api reverse proxy
│   └── Dockerfile
├── docs/architecture.md Architecture note
├── docs/walkthrough.md  Screenshot-based review script
├── docker-compose.yml   Web, API, PostgreSQL, Redis, one-shot migrate/seed
└── docs/github-actions-ci.yml  # copy to .github/workflows/ci.yml to activate CI
```

> The CI workflow is stored at `docs/github-actions-ci.yml` because the GitHub token used for the initial push lacked the `workflow` scope. Copy it to `.github/workflows/ci.yml` (or grant that scope and move it with Git) to enable the Actions pipeline.

## Quick start with Docker

Requirements: Docker Desktop or Docker Engine with Compose v2.

```bash
cp .env.example .env
# Edit .env and set a long random JWT_ACCESS_SECRET.
docker compose up --build
```

Then open:

- Web app: <http://localhost:8080>
- API health: <http://localhost:8080/api/health>
- Swagger UI: <http://localhost:8080/api/docs>
- OpenAPI file: <http://localhost:8080/api/openapi.yaml>

The stack was built and smoke-tested with Docker 29.10.1 and Compose v5.8.1: PostgreSQL and Redis reported healthy, `migrate` exited `0`, the API passed its health check, and login, the dashboard, every role-guarded page, reload, and Swagger UI were exercised through `http://localhost:8080`.

The `migrate` service applies migrations and seeds the three plan definitions before the API starts. To also create the demo workspace, run:

```bash
SEED_DEMO=true docker compose up --build
```

> PowerShell: run `$env:SEED_DEMO='true'; docker compose up --build` instead.

Demo accounts (password `Password123!`):

| Role | Email |
| --- | --- |
| Owner | `owner@flowsuite.dev` |
| Admin | `admin@flowsuite.dev` |
| Manager | `manager@flowsuite.dev` |
| Member | `member@flowsuite.dev` |

The demo organization is **Northwind Labs** on the Professional plan. Without `SEED_DEMO=true`, register a new workspace from the UI instead.

Useful Compose commands:

```bash
docker compose ps
docker compose logs -f api
docker compose exec db psql -U flowsuite -d flowsuite
docker compose down          # keep volumes
docker compose down -v       # delete database and Redis data
```

> If ports `4000` or `8080` are busy, set `API_PORT` / `WEB_PORT` in `.env`. PostgreSQL and Redis are not published to the host.

## Local development (without Docker)

Requirements: Node.js 22+, PostgreSQL 16, and optionally Redis 7. On Windows, PostgreSQL/Redis can run in WSL; set `DATABASE_URL` to the host-mapped address.

```bash
# 1. Install root, API, and web dependencies
npm install
npm run setup

# 2. Create the role and databases (example with psql; adjust if they exist)
createuser -U postgres -P flowsuite   # set the password to flowsuite
createdb -U postgres -O flowsuite flowsuite
createdb -U postgres -O flowsuite flowsuite_test

# 3. Configure the API
cp .env.example api/.env
# In api/.env set DATABASE_URL to your local PostgreSQL, APP_URL=http://localhost:5173,
# CORS_ORIGIN=http://localhost:5173, and REDIS_URL if Redis is running.

# 4. Apply the schema and seed plans/demo data
npm run db:migrate
SEED_DEMO=true npm run db:seed
# PowerShell: $env:SEED_DEMO='true'; npm run db:seed

# 5. Start the API and Vite dev server together
npm run dev
```

Local URLs: web <http://localhost:5173>, API <http://localhost:4000>, Swagger <http://localhost:4000/api/docs>. Vite proxies `/api` to port 4000. If port 5173 is already in use, Vite picks 5174; set `APP_URL` and `CORS_ORIGIN` to the actual URL (or free 5173) so invite links and browser requests keep working.

Environment variables are validated by `api/src/config/env.ts`; see `.env.example` for the full list. Key settings:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | Access-token signing secret (16+ chars) |
| `ACCESS_TOKEN_TTL` | Access-token lifetime, default `15m` |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh-token lifetime, default `7` |
| `APP_URL` | Public web URL used in invite/reset links and Stripe redirects |
| `CORS_ORIGIN` | Comma-separated allowed origins |
| `REDIS_URL` | Optional; enables shared counters |
| `EXPOSE_DEV_TOKENS` | `true` returns reset tokens in API responses for local testing |
| `STRIPE_SECRET_KEY` | Enables Stripe mode when set |
| `STRIPE_WEBHOOK_SECRET` | Verifies webhook signatures |
| `SEED_DEMO` | `true` creates the demo workspace during seeding |

## Billing modes

**Mock mode (default).** With no `STRIPE_SECRET_KEY`, `GET /api/billing` reports `mode: "mock"`. The billing page still performs a complete plan-change flow through `POST /api/billing/mock-upgrade`, which validates downgrade limits, updates the subscription immediately, writes an audit entry, and records a mock invoice. Stripe checkout endpoints return `STRIPE_NOT_CONFIGURED` rather than pretending to charge.

**Stripe test mode.** Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, then forward events locally:

```bash
stripe listen --forward-to localhost:4000/api/billing/webhook
stripe trigger checkout.session.completed
```

The customer is created with `orgId` metadata, Checkout sessions carry `orgId` and `planKey`, and webhooks update the organization's plan and limits immediately. No live keys or real payments are used.

## Tests

The suite uses a dedicated PostgreSQL database and applies migrations + seeds plans automatically.

```bash
# Create the test database once (owned by the flowsuite role)
createdb -U postgres -O flowsuite flowsuite_test

cd api
npm test               # 24 integration tests
npm run test:coverage  # V8 coverage with 70% thresholds
```

Override the test database with `TEST_DATABASE_URL`. Coverage currently reports **77% statements / 74% branches**, comfortably above the PRD's 70% backend target.

Coverage focus:

- `tests/auth.test.ts` — registration, duplicate email, login, refresh rotation and reuse detection, logout, password reset.
- `tests/tenant-isolation.test.ts` — org A cannot list, read, update, archive, or delete org B's projects/tasks/customers; foreign member/project/assignee IDs are rejected; audit rows are tenant-scoped.
- `tests/rbac.test.ts` — all four roles, member task scope, role guards, owner protection, unauthenticated access.
- `tests/plan-limits.test.ts` — Free project and seat limits, archive/revoke recovery, API-request headers and `429` enforcement.
- `tests/billing-audit.test.ts` — mock checkout, invoices, downgrade guard, entitlement gating, owner-only billing, audit actor/filter/pagination.
- `tests/invites.test.ts` — invite preview, new-account acceptance, revoked/expired tokens, existing-account login requirement.

## API documentation

- Swagger UI: `/api/docs` (served when `api/openapi.yaml` exists)
- Raw spec: `/api/openapi.yaml`
- Source: [`api/openapi.yaml`](api/openapi.yaml)

Every endpoint documents authentication, roles, request bodies, pagination, and error responses. Access tokens are sent as `Authorization: Bearer <token>`; the refresh token lives in the httpOnly `flowsuite_rt` cookie. Error responses use a consistent shape:

```json
{ "error": { "code": "PLAN_LIMIT_REACHED", "message": "...", "details": { "resource": "projects", "limit": 2, "used": 2 } } }
```

### Endpoint summary

| Area | Endpoints |
| --- | --- |
| Health | `GET /api/health` |
| Auth | `POST /api/auth/register`, `login`, `refresh`, `logout`, `forgot-password`, `reset-password`; `GET /api/auth/me` |
| Invites | `GET /api/invites/:token`, `POST /api/invites/:token/accept` |
| Organization | `GET/PATCH/DELETE /api/organization`; `GET /api/organization/members`; `POST/DELETE /api/organization/invites`; `PATCH/DELETE /api/organization/members/:userId` |
| Projects | `GET/POST /api/projects`; `GET/PATCH /api/projects/:id`; `archive`, `restore`, `members`, `tasks` sub-routes |
| Tasks | `PATCH/DELETE /api/tasks/:id` |
| Customers | `GET/POST /api/customers`; `GET/PATCH /api/customers/:id`; `archive`, `restore` |
| Dashboard | `GET /api/dashboard`, `GET /api/dashboard/analytics` |
| Billing | `GET /api/billing`; `POST /api/billing/checkout`, `mock-upgrade`; `POST /api/billing/webhook` |
| Audit | `GET /api/audit-logs` with action, actor, date, and pagination filters |

## Security and tenancy notes

- JWTs identify a user; the API then reloads the membership, organization, role, plan, and subscription from the database on every request. A removed member loses access immediately.
- Tenant-owned reads/writes include `orgId` in the `WHERE` clause. Nested IDs (assignees, project members, customer-project links) are validated against the same organization.
- Cross-tenant access returns `404` to avoid confirming that another tenant's resource exists.
- Refresh tokens are opaque, hashed at rest, rotated on every refresh, and reused tokens revoke all sessions for that user.
- Passwords use bcrypt; reset tokens and invite tokens are stored as hashes and are single-use with expiry.
- Helmet, explicit CORS origins, Zod validation, request size limits, login lockout, and plan-aware API rate limiting are enabled.
- Runtime dependency audits are clean: `npm audit --omit=dev` reports zero vulnerabilities in both `api` and `web`.
- Plan changes, role changes, member removal, invites, and other sensitive actions are written to the append-only audit table.

Known trade-offs are documented in [`docs/architecture.md`](docs/architecture.md): one organization per user, no background job queue, mock billing when Stripe keys are absent, and the in-process counter fallback is intended for single-instance development only.

## Deployment

The Compose stack is the reference deployment. For a managed host (Render, Railway, Fly.io, ECS, or a VM):

1. Provision PostgreSQL and Redis; set `DATABASE_URL` and `REDIS_URL`.
2. Build the API image from `api/Dockerfile` and run `npx prisma migrate deploy && npx tsx prisma/seed.ts` once as a release job, then start `node dist/index.js`.
3. Build the web image from `web/Dockerfile`; point its nginx `/api/` proxy at the API service, or expose the API separately and serve the SPA behind HTTPS.
4. Set `APP_URL` and `CORS_ORIGIN` to the public HTTPS origin, provide a strong `JWT_ACCESS_SECRET`, and set `NODE_ENV=production`.
5. Register the Stripe webhook at `https://<api-host>/api/billing/webhook` and set `STRIPE_WEBHOOK_SECRET`. Never commit secrets.
6. Verify `GET /api/health`, run the smoke path below, and keep database backups enabled.

The repository does not include cloud credentials, so no public HTTPS URL is included. The Compose stack itself is verified locally: all five services start, the one-shot migration/seed job exits successfully, and the web/API smoke path passes. The same images and environment contract can be deployed to a managed Docker host; the health endpoint and Compose health checks are ready for a platform probe.

## Acceptance walkthrough

A 10–15 minute review path covering Section 9 of the PRD. A screenshot-based version is in [`docs/walkthrough.md`](docs/walkthrough.md). The short version:

1. **Two tenants.** Register two workspaces in separate browser profiles (or one after the other). Create a project in each; confirm each list contains only its own project. Use the Swagger UI with tenant A's token to request tenant B's project id and observe `404`.
2. **Four roles.** In the demo workspace, sign in as Owner, Admin, Manager, and Member. Confirm the sidebar/route guards: Billing is Owner-only; Members and Audit are Owner/Admin; Members see only assigned projects and their own tasks; a Member can change only their own task status.
3. **Free limits.** Register a new workspace and create two projects; the third is blocked with a `PLAN_LIMIT_REACHED` message explaining the Free allowance. Invite two teammates, then confirm a third invite is blocked by the seat limit. Archive a project / revoke an invite to recover.
4. **Upgrade.** As Owner, open Billing, choose Starter or Professional, confirm the modal, and complete the mock (or Stripe test) checkout. Verify the new plan, higher limits, invoice, audit entry, and immediate limit relief.
5. **Audit.** As Owner, invite a teammate, change their role, remove them, and change the plan. Open Audit as Owner/Admin and verify actor, action, target, and timestamp; filter by action prefix (`member.`) and actor.
6. **Ops.** `docker compose up --build` starts web, API, PostgreSQL, and Redis; `/api/health` reports healthy; `/api/docs` renders the complete API reference; `npm run test:coverage` passes the 70% threshold.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run API and web dev servers concurrently |
| `npm run build` | Build API (`tsc`) and web (`vite build`) |
| `npm run preview` | Serve the built web app on port 4173 with `/api` proxying |
| `npm start` (in `api`) | Start the compiled API |
| `npm test` | Run API integration tests |
| `npm run test:coverage` | Run tests with V8 coverage and thresholds |
| `npm run typecheck` | Type-check the API and web apps |
| `npm run db:migrate` | Create/apply a development migration |
| `npm run db:deploy` (in `api`) | Apply migrations in CI/production |
| `npm run db:seed` | Seed plans; `SEED_DEMO=true` adds the demo workspace |

## License

MIT. See [`LICENSE`](LICENSE). This is an internship/portfolio project; the Stripe integration must remain in test mode.

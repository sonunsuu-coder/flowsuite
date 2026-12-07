# FlowSuite review walkthrough

A 10–15 minute script for reviewing the project against Section 9 of the PRD. Screenshots were captured from the seeded demo workspace at `http://localhost:5174` (local development) on 7 December 2026.

## Before you start

| Account | Password | Role |
| --- | --- | --- |
| `owner@flowsuite.dev` | `Password123!` | Owner |
| `admin@flowsuite.dev` | `Password123!` | Admin |
| `manager@flowsuite.dev` | `Password123!` | Manager |
| `member@flowsuite.dev` | `Password123!` | Member |

Start the stack with `docker compose up --build` (then open <http://localhost:8080>), or use the local development steps in the README. The demo workspace **Northwind Labs** is seeded on the Professional plan with three projects, seven tasks, three customers, two mock invoices, and audit history.

![Sign-in screen and demo accounts](screenshots/login.jpg)

## 1. Authentication and session handling

1. Sign in as `owner@flowsuite.dev`. The dashboard loads with the organization, role, and Professional plan in the top bar.
2. Open the browser developer tools, reload, and confirm `POST /api/auth/refresh` succeeds without exposing the refresh token to JavaScript (the `flowsuite_rt` cookie is `HttpOnly`).
3. Use **Sign out** in the account menu. The refresh cookie is revoked; reloading `/dashboard` redirects to `/login`.
4. Optional API checks:
   - `POST /api/auth/login` with a wrong password returns `401 INVALID_CREDENTIALS`.
   - Reusing a rotated refresh token revokes the session and returns `401 REFRESH_REUSE_DETECTED`.
   - `POST /api/auth/forgot-password` always returns `200`; in development `EXPOSE_DEV_TOKENS=true` includes a single-use reset token.

## 2. Dashboard and usage metering

![Owner dashboard with plan usage](screenshots/dashboard.jpg)

The Owner dashboard reports active projects, open tasks, customers, API requests, and plan usage. Every authenticated API call increments the organization's monthly counter; the response headers `X-Api-Requests-Used` and `X-Api-Requests-Limit` expose the same numbers. The counter is stored in Redis when `REDIS_URL` is set and mirrored to PostgreSQL with the in-process fallback.

## 3. Tenant isolation

1. Register a second workspace at `/register` in a private window (for example, **Acme Studio**). Create a project there.
2. In the first window, confirm Northwind Labs still lists only its three seeded projects and Acme Studio lists only its new project.
3. Prove the API is the boundary, not the UI. As the Acme owner, call Northwind Labs' seeded project id:

```bash
curl -i http://localhost:4000/api/projects/<northwind-project-id> \
  -H "Authorization: Bearer <acme-access-token>"
```

The response is `404 NOT_FOUND`, not `403`, so the API does not confirm that another tenant's project exists. The automated `tenant-isolation.test.ts` repeats this for projects, tasks, customers, members, assignees, project links, and audit rows.

## 4. Four roles and route guards

Sign in as each seeded account and compare the UI and API behavior:

| Check | Owner | Admin | Manager | Member |
| --- | --- | --- | --- | --- |
| `/billing` | allowed | redirected | redirected | redirected |
| `/members` | allowed | allowed | redirected | redirected |
| `/audit` | allowed | allowed | redirected | redirected |
| `/customers` | allowed | allowed | allowed | redirected |
| Project visibility | all | all | all | assigned only |
| Change own task status | yes | yes | yes | yes |

![Members page, Owner view](screenshots/members.jpg)

![Audit log, Owner/Admin view](screenshots/audit.jpg)

Direct API checks with each role's access token:

- `GET /api/billing` → `200` for Owner, `403 ROLE_FORBIDDEN` for Admin/Manager/Member.
- `GET /api/audit-logs` → `200` for Owner/Admin, `403` for Manager/Member.
- `GET /api/organization/members` → `200`; role changes and removals require Owner.
- `GET /api/projects` as the seeded Member returns the two projects they belong to, not all three.
- The Member can `PATCH /api/tasks/:id` only their own task status; creating tasks, projects, or customers returns `403`.

## 5. Plan limits and recovery

1. Register a fresh workspace (Free plan: 3 seats, 2 active projects, 1,000 API requests).
2. Create two projects. The third attempt shows an upgrade prompt backed by `409 PLAN_LIMIT_REACHED` with `details.limit = 2`.
3. Invite two teammates. The third pending invitation is blocked by the seat limit. Revoke one invite and retry — the seat is released.
4. Archive a project and confirm a new project can be created; restoring beyond the limit is rejected again.
5. Upgrade to Starter or Professional from **Billing & plan**. In mock mode the plan changes immediately and an invoice is recorded; with Stripe keys, the same action redirects to Stripe Checkout.
6. Try downgrading Professional → Starter while over the Starter limits. The API returns `409 PLAN_DOWNGRADE_BLOCKED` and the UI explains which resource must be reduced first.

## 6. Billing

![Billing page in mock mode with invoices and usage](screenshots/billing.jpg)

The demo organization is on Professional and shows two seeded mock invoices (Starter last month, Professional this month). The banner makes the active mode explicit:

- **Mock mode** — no Stripe keys; `POST /api/billing/mock-upgrade` updates the subscription, writes an invoice, and records `billing.plan_changed` in the audit log.
- **Stripe test mode** — set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`; Checkout sessions carry `orgId` and `planKey`, and signed webhooks update the subscription. Use `stripe listen --forward-to localhost:4000/api/billing/webhook` to exercise events locally.

## 7. Audit log

The Audit page (Owner/Admin) records organization updates, invitations, role changes, member removals, project/task/customer changes, and plan changes. Filter by action prefix (`member.`, `project.`, `billing.`) and by actor, then verify the newest-first pagination. Rows from another organization are never returned.

## 8. API documentation

![Swagger UI at /api/docs](screenshots/api-docs.jpg)

Open <http://localhost:4000/api/docs> for Swagger UI, or fetch <http://localhost:4000/api/openapi.yaml> for the raw OpenAPI 3.0.3 document. The specification covers authentication, roles, request schemas, pagination, and error response shapes for every endpoint.

## 9. Tests and coverage

```bash
cd api
npm test               # 6 files, 24 integration tests
npm run test:coverage  # enforces 70% thresholds
```

The suite runs against a dedicated PostgreSQL database, applies migrations in global setup, and truncates tenant data between tests. Coverage focuses on the security-critical paths: authentication and refresh rotation, invitations, tenant isolation, RBAC for all four roles, plan limits, API quotas, billing/entitlements, and audit filtering.

## 10. Deployment check

```bash
cp .env.example .env
# set a strong JWT_ACCESS_SECRET
SEED_DEMO=true docker compose up --build
```

Compose starts PostgreSQL, Redis, a one-shot migration/seed job, the API, and nginx-hosted web. The stack was built and smoke-tested with Docker 29.10.1 and Compose v5.8.1 on 7 December 2026:

```text
db       Up (healthy)
redis    Up (healthy)
migrate  Exited (0)   # migrations applied, plans and demo workspace seeded
api      Up (healthy)
web      Up           # http://localhost:8080
```

Verify:

- Web: <http://localhost:8080>
- Health: <http://localhost:8080/api/health> → `{"status":"ok"}`
- Docs: <http://localhost:8080/api/docs>
- Login with a seeded account and repeat sections 3–7.

If port `4000` is already used by a local dev API, set `API_PORT=4100` in `.env`; the web container still reaches the API internally on port `4000`. The API and web Dockerfiles build independently, nginx proxies `/api` to the API service, and the API waits for migrations to finish. The GitHub Actions workflow runs typechecks, the API test suite with coverage, and the web production build once activated.

## Acceptance criteria map

| PRD requirement | Where to verify |
| --- | --- |
| Register, login, logout, password reset | `/login`, `/register`, `/forgot-password`, `tests/auth.test.ts` |
| Tenant isolation | `/projects`, cross-tenant API calls, `tests/tenant-isolation.test.ts` |
| Four roles and permissions | role switcher/review above, `tests/rbac.test.ts` |
| Plan limits and upgrade | Free workspace checks, `tests/plan-limits.test.ts` |
| Stripe test billing and invoices | `/billing`, mock invoice rows, `tests/billing-audit.test.ts` |
| Audit log | `/audit`, `tests/billing-audit.test.ts` |
| Automated tests and coverage | `npm test`, `npm run test:coverage` |
| Deployment and API docs | `docker-compose.yml`, `/api/docs`, `docs/github-actions-ci.yml` |

## Notes and limitations

- This repository does not bundle cloud credentials, so no public URL is included. The Compose stack is the reference deployment: it was built and smoke-tested locally with all services healthy. A managed host can run the same containers with managed PostgreSQL/Redis and a public HTTPS origin.
- Stripe is intentionally limited to test mode. Without keys the app uses the mock billing path so the full plan-change flow remains demoable.
- The GitHub Actions workflow is included as `docs/github-actions-ci.yml`; the token used for the initial push lacked GitHub's `workflow` scope. Copy it to `.github/workflows/ci.yml` after granting that scope to enable the pipeline.
- The product supports one organization per user. The constraint is enforced by a unique index on `Membership.userId`.
- The in-process API counter fallback is suitable for a single local instance; set `REDIS_URL` for multi-instance deployments.

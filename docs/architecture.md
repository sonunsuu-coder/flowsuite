# FlowSuite architecture note

## 1. Shape of the system

FlowSuite is a three-tier application. A React SPA talks to a stateless Express API; the API owns all authorization decisions and reads/writes PostgreSQL through Prisma. Redis is used only for short-lived counters (login lockout and API-request metering) and falls back to an in-process map when `REDIS_URL` is absent.

```mermaid
flowchart LR
  U[Browser<br/>React SPA] -->|HTTPS /api| N[nginx]
  N -->|/api| A[Express API]
  A --> P[(PostgreSQL)]
  A --> R[(Redis)]
  A -->|test mode| S[Stripe]
  S -->|signed webhook| A
```

The web and API containers are built separately. In Docker, nginx serves the SPA with history fallback and proxies `/api` to the API service, so browser requests are same-origin and the refresh cookie needs no cross-site configuration. The Compose `migrate` one-shot runs `prisma migrate deploy` and seeds plans before the API starts.

## 2. Multi-tenancy model

Every tenant-owned table carries `orgId`: `Membership`, `Project`, `Task`, `Customer`, `Invite`, `Subscription`, `UsageCounter`, `Invoice`, and `AuditLog`. Project membership and customer-project links are join tables whose service-layer validation resolves both sides inside the current organization.

The request pipeline is the isolation boundary:

1. `authenticate` verifies the access JWT and extracts `userId`.
2. `loadAuthContext` reloads the user's membership, organization, role, current plan, and subscription from PostgreSQL. Nothing about the tenant is trusted from the token beyond the user id, so role changes and removals take effect on the next request.
3. Route handlers build Prisma filters that always include `orgId: req.auth.organization.id`. Single-record reads use `findFirst` with both the resource id and `orgId`; updates/deletes first resolve the record through that scoped filter.
4. Ids supplied inside bodies (assignees, project members, linked projects) are validated with an `orgId` filter before being written. A foreign id produces `INVALID_MEMBERS`, `INVALID_ASSIGNEE`, or `INVALID_PROJECTS`.
5. Cross-tenant lookups return `404`, not `403`, so an attacker cannot probe for the existence of another tenant's records.

`Membership` has a database-level unique constraint on `userId`. The product supports one organization per user, and the constraint makes organization resolution deterministic even if application checks are bypassed. Registration creates the owner membership; invitation acceptance checks for an existing membership and refuses to add a second one.

Members are additionally scoped inside their own tenant: project lists include only projects where they are a project member or have an assigned task, and project detail/task lists filter tasks to `assigneeId = user.id`. Owner, Admin, and Manager roles see the whole organization.

## 3. Authentication and sessions

- Passwords are hashed with bcrypt (cost 10).
- Access tokens are signed JWTs with a 15-minute default lifetime and contain only the user id.
- Refresh tokens are 32-byte opaque values. Only a SHA-256 hash is stored. They live in the httpOnly, SameSite=Lax `flowsuite_rt` cookie scoped to `/api/auth`, and are rotated on every refresh.
- Presenting a revoked refresh token is treated as reuse: every active refresh token for that user is revoked and the cookie is cleared.
- Logout revokes the presented token; password reset revokes all sessions and consumes a single-use, hashed reset token (30-minute expiry).
- Login attempts are limited per email (8 failures / 15 minutes) and auth endpoints are limited per IP (100 requests / 15 minutes). Counters use Redis in production and memory locally.

## 4. Roles and entitlements

| Capability | Owner | Admin | Manager | Member |
| --- | --- | --- | --- | --- |
| View dashboard / assigned work | all | all | all | assigned only |
| Create, update, archive projects | yes | yes | yes | no |
| Create/assign/delete tasks | yes | yes | yes | no |
| Update own task status | yes | yes | yes | yes |
| Manage customers | yes | yes | yes | no |
| Invite members, view member list | yes | yes | view only | view only |
| Change roles / remove members | yes | no | no | no |
| Rename organization | yes | yes | no | no |
| Delete organization | yes | no | no | no |
| View billing / change plan | yes | no | no | no |
| View audit log | yes | yes | no | no |
| Advanced analytics | yes* | yes* | yes* | no |

`*` Requires the Professional plan entitlement.

Guards are composable middleware: `requireOwner`, `requireAdmin`, `requireManager`, plus `requireRoles(...)`. Object-level checks are separate from role checks; for example, a Manager can update any task in their organization, while a Member can only update status on tasks assigned to them.

Feature access is entitlement-based, not plan-name-based. `Plan.entitlements` is a string array (`ADVANCED_ANALYTICS` today) and both the dashboard and analytics endpoint call `hasEntitlement` / `requireEntitlement`. A plan change therefore changes feature access without code edits.

## 5. Plan limits

Plans are database rows seeded idempotently: Free (3 seats, 2 active projects, 1,000 API requests/month), Starter (10, 20, 10,000), Professional (50, unlimited, 100,000, advanced analytics). Limits are `null` when unlimited.

- **Seats** count memberships plus pending, unexpired invites, so an invitation reserves a seat. Acceptance re-checks the limit.
- **Projects** count `ACTIVE` projects; archived projects free capacity, and restore re-checks the limit.
- **API requests** are incremented by middleware on every authenticated `/api` request. The counter is a Redis `INCR` with a TTL to the next month and is mirrored into `UsageCounter` when the memory backend is used. Responses include `X-Api-Requests-Used` and `X-Api-Requests-Limit`; crossing the limit returns `429 API_LIMIT_EXCEEDED`.
- **Downgrades** call `assertPlanFitsUsage` and return `409 PLAN_DOWNGRADE_BLOCKED` with the offending resource and counts, rather than silently leaving the organization over its new limits.

Limit violations return `409 PLAN_LIMIT_REACHED` with `details: { resource, limit, used }`, which the UI turns into an actionable upgrade prompt.

## 6. Billing lifecycle

`billingMode()` is `stripe` when `STRIPE_SECRET_KEY` is configured, otherwise `mock`.

**Stripe mode.** The Owner starts checkout (`POST /api/billing/checkout`), which creates/reuses a Stripe customer with `orgId` metadata and a subscription Checkout session carrying `orgId` and `planKey`. The API mounts the webhook route before `express.json()` and reads the raw body so signatures can be verified. Supported events:

- `checkout.session.completed` → activate the purchased plan, store Stripe customer/subscription ids and period end.
- `customer.subscription.updated` → map Stripe status, period end, and cancel-at-period-end.
- `customer.subscription.deleted` → return the organization to Free with `EXPIRED`.
- `invoice.paid` → record the invoice and mark the subscription `ACTIVE`.
- `invoice.payment_failed` → mark `PAST_DUE` and audit it.

**Mock mode.** With no keys, `POST /api/billing/mock-upgrade` performs the same `changePlan` service call, writes a `MOCK-*` invoice, and returns the new plan so the UI can refresh immediately. The Stripe-only checkout endpoint returns `STRIPE_NOT_CONFIGURED` instead of faking a redirect, so reviewers can see which mode is active.

Every plan change is transactional with an audit entry recording `from` and `to` plan keys and the acting user.

## 7. Audit and error handling

`recordAudit` writes org id, optional actor, action, target type/id, JSON metadata, and timestamp. It accepts a Prisma transaction client so state changes and their audit rows commit together (for example, project creation and `project.created`). The read endpoint is Owner/Admin only, filters by action prefix, actor, and date range, and paginates newest-first.

Errors are normalized to `{ error: { code, message, details? } }`. Validation failures return `422`, auth failures `401`, role/entitlement failures `403`, not-found/cross-tenant `404`, conflicts and plan limits `409`, and exhausted API quotas `429`. The frontend maps codes such as `PLAN_LIMIT_REACHED` and `PLAN_DOWNGRADE_BLOCKED` to upgrade guidance instead of exposing raw API messages.

## 8. Deployment and operations

`docker-compose.yml` runs PostgreSQL, Redis, a one-shot migrate/seed job, the API, and nginx-hosted web. The API and database have health checks; `web` waits for a healthy API and `api` waits for migrations to complete. Persistent named volumes hold database and Redis data.

For a managed host, run the same containers and provide managed PostgreSQL/Redis. The migration job should run once per release (`prisma migrate deploy` + plan seed), and the API should run behind HTTPS with `NODE_ENV=production`, a strong `JWT_ACCESS_SECRET`, `APP_URL`, `CORS_ORIGIN`, and Stripe webhook secrets supplied by the platform. Health probes can target `/api/health`. The image is stateless apart from PostgreSQL/Redis, so it can be scaled horizontally once Redis is present.

## 9. Deliberate trade-offs

- One organization per user is a project constraint, now enforced by a unique membership index; multi-organization switching is out of scope.
- The in-process counter fallback is for single-instance development and tests. Multi-instance deployments must set `REDIS_URL`.
- Audit rows are append-only in application code but not cryptographically tamper-evident; a production system would ship them to immutable storage.
- No background job queue is included. Webhook handling is synchronous and idempotent enough for the scoped events, but invoice email and dunning workflows are out of scope.
- The mock billing path exists only to keep the demo runnable without secrets. Production should require Stripe keys and disable mock upgrades.
- Stripe webhook idempotency is delegated to Stripe's at-least-once delivery plus upsert-style updates; no event-id ledger is stored.

## 10. Test strategy

Vitest + Supertest exercise the real Express app against a dedicated PostgreSQL database. `tests/global-setup.ts` applies migrations and seeds plans once; each test truncates tenant and user tables and resets the in-memory counter cache. The suite covers authentication, refresh reuse, password reset, invitations, tenant isolation (including direct cross-tenant API calls), all four roles, plan limits, API quotas, billing/entitlements, and audit filtering. Coverage thresholds are enforced at 70% for statements, branches, functions, and lines; the current suite is above that target.

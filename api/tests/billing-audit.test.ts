import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  addMember,
  app,
  auth,
  createProject,
  errorCode,
  prisma,
  registerUser,
  resetDatabase,
  uniqueEmail,
} from './helpers.js';

describe('billing, entitlements, and audit logging', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('runs the mock checkout flow and applies the new plan immediately', async () => {
    const owner = await registerUser({ orgName: 'Billing Workspace' });

    const before = await request(app).get('/api/billing').set(auth(owner.token));
    expect(before.status).toBe(200);
    expect(before.body.mode).toBe('mock');
    expect(before.body.plan.key).toBe('free');
    expect(before.body.plans.map((plan: { key: string }) => plan.key)).toEqual([
      'free',
      'starter',
      'professional',
    ]);
    expect(before.body.invoices).toEqual([]);

    const upgrade = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'starter' });
    expect(upgrade.status).toBe(200);
    expect(upgrade.body.mode).toBe('mock');
    expect(upgrade.body.plan.key).toBe('starter');
    expect(upgrade.body.invoiceNumber).toMatch(/^MOCK-/);

    const me = await request(app).get('/api/auth/me').set(auth(owner.token));
    expect(me.status).toBe(200);
    expect(me.body.plan.key).toBe('starter');
    expect(me.body.plan.seatLimit).toBe(10);

    const invoice = await prisma.invoice.findFirst({
      where: { orgId: owner.organization.id },
    });
    expect(invoice).toMatchObject({
      number: upgrade.body.invoiceNumber,
      amountCents: 49_900,
      currency: 'INR',
      status: 'paid',
    });

    const after = await request(app).get('/api/billing').set(auth(owner.token));
    expect(after.body.plan.key).toBe('starter');
    expect(after.body.invoices).toHaveLength(1);

    const samePlan = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'starter' });
    expect(samePlan.status).toBe(409);
    expect(errorCode(samePlan)).toBe('PLAN_ALREADY_ACTIVE');

    const unknown = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'enterprise' });
    expect(unknown.status).toBe(404);
    expect(errorCode(unknown)).toBe('PLAN_NOT_FOUND');
  });

  it('blocks a downgrade that would exceed the target plan limits', async () => {
    const owner = await registerUser({ orgName: 'Downgrade Workspace' });

    await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'starter' });
    const projects = [
      await createProject(owner.token, { name: 'Downgrade one' }),
      await createProject(owner.token, { name: 'Downgrade two' }),
      await createProject(owner.token, { name: 'Downgrade three' }),
    ];

    const blocked = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'free' });
    expect(blocked.status).toBe(409);
    expect(errorCode(blocked)).toBe('PLAN_DOWNGRADE_BLOCKED');
    expect(blocked.body.error.details).toMatchObject({ resource: 'projects', used: 3, limit: 2 });

    const archive = await request(app)
      .post(`/api/projects/${projects[0].id}/archive`)
      .set(auth(owner.token));
    expect(archive.status).toBe(200);

    const downgraded = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'free' });
    expect(downgraded.status).toBe(200);
    expect(downgraded.body.plan.key).toBe('free');
  });

  it('gates advanced analytics behind the Professional entitlement and manager role', async () => {
    const owner = await registerUser({ orgName: 'Analytics Workspace' });

    const freeDashboard = await request(app).get('/api/dashboard').set(auth(owner.token));
    expect(freeDashboard.body.advancedAnalytics).toBe(false);

    const freeAnalytics = await request(app)
      .get('/api/dashboard/analytics')
      .set(auth(owner.token));
    expect(freeAnalytics.status).toBe(403);
    expect(errorCode(freeAnalytics)).toBe('FEATURE_NOT_AVAILABLE');

    const upgrade = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'professional' });
    expect(upgrade.status).toBe(200);

    const proDashboard = await request(app).get('/api/dashboard').set(auth(owner.token));
    expect(proDashboard.body.advancedAnalytics).toBe(true);

    const proAnalytics = await request(app)
      .get('/api/dashboard/analytics')
      .set(auth(owner.token));
    expect(proAnalytics.status).toBe(200);
    expect(proAnalytics.body.tasksByStatus).toHaveLength(3);

    const member = await addMember(owner.organization.id, 'MEMBER');
    const memberDashboard = await request(app).get('/api/dashboard').set(auth(member.token));
    expect(memberDashboard.body.advancedAnalytics).toBe(false);

    const memberAnalytics = await request(app)
      .get('/api/dashboard/analytics')
      .set(auth(member.token));
    expect(memberAnalytics.status).toBe(403);
    expect(errorCode(memberAnalytics)).toBe('ROLE_FORBIDDEN');
  });

  it('only lets the Owner view and change plans', async () => {
    const owner = await registerUser({ orgName: 'Billing Roles Org' });
    const admin = await addMember(owner.organization.id, 'ADMIN');
    const manager = await addMember(owner.organization.id, 'MANAGER');

    const adminUpgrade = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(admin.token))
      .send({ planKey: 'starter' });
    expect(adminUpgrade.status).toBe(403);

    const managerBilling = await request(app).get('/api/billing').set(auth(manager.token));
    expect(managerBilling.status).toBe(403);

    const adminBilling = await request(app).get('/api/billing').set(auth(admin.token));
    expect(adminBilling.status).toBe(403);

    const ownerBilling = await request(app).get('/api/billing').set(auth(owner.token));
    expect(ownerBilling.status).toBe(200);
    expect(ownerBilling.body.mode).toBe('mock');
  });

  it('records sensitive actions with the correct actor and supports filtering', async () => {
    const owner = await registerUser({ orgName: 'Audit Workspace' });
    const member = await addMember(owner.organization.id, 'MEMBER');

    const invite = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email: uniqueEmail('audited-invite'), role: 'MEMBER' });
    expect(invite.status).toBe(201);

    const roleChange = await request(app)
      .patch(`/api/organization/members/${member.user.id}`)
      .set(auth(owner.token))
      .send({ role: 'MANAGER' });
    expect(roleChange.status).toBe(200);

    const removal = await request(app)
      .delete(`/api/organization/members/${member.user.id}`)
      .set(auth(owner.token));
    expect(removal.status).toBe(204);

    const upgrade = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(owner.token))
      .send({ planKey: 'starter' });
    expect(upgrade.status).toBe(200);

    const logs = await request(app)
      .get('/api/audit-logs?pageSize=50')
      .set(auth(owner.token));
    expect(logs.status).toBe(200);

    const byAction = new Map(
      logs.body.data.map((entry: { action: string; [key: string]: unknown }) => [
        entry.action,
        entry,
      ]),
    );
    for (const action of [
      'member.invited',
      'member.role_changed',
      'member.removed',
      'billing.plan_changed',
    ]) {
      const entry = byAction.get(action) as
        | { actor: { id: string }; createdAt: string }
        | undefined;
      expect(entry, action).toBeDefined();
      expect(entry!.actor.id).toBe(owner.user.id);
      expect(Number.isNaN(Date.parse(entry!.createdAt))).toBe(false);
    }

    const memberLogs = await request(app)
      .get('/api/audit-logs?action=member.')
      .set(auth(owner.token));
    expect(memberLogs.status).toBe(200);
    expect(memberLogs.body.data.length).toBeGreaterThanOrEqual(3);
    expect(
      memberLogs.body.data.every((entry: { action: string }) =>
        entry.action.startsWith('member.'),
      ),
    ).toBe(true);

    const actorLogs = await request(app)
      .get(`/api/audit-logs?actorId=${owner.user.id}`)
      .set(auth(owner.token));
    expect(actorLogs.status).toBe(200);
    expect(
      actorLogs.body.data.every(
        (entry: { actor: { id: string } | null }) => entry.actor?.id === owner.user.id,
      ),
    ).toBe(true);

    const paged = await request(app)
      .get('/api/audit-logs?page=1&pageSize=2')
      .set(auth(owner.token));
    expect(paged.status).toBe(200);
    expect(paged.body.data).toHaveLength(2);
    expect(paged.body.pagination).toMatchObject({ page: 1, pageSize: 2 });
    expect(paged.body.pagination.total).toBeGreaterThan(2);
  });
});

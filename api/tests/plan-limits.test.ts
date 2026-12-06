import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  app,
  auth,
  createProject,
  errorCode,
  registerUser,
  resetDatabase,
  uniqueEmail,
  prisma,
} from './helpers.js';
import { periodKey } from '../src/services/usage.service.js';

describe('subscription plan limits', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('blocks a third active project on the Free plan until one is archived', async () => {
    const owner = await registerUser({ orgName: 'Free Projects Org' });

    const first = await createProject(owner.token, { name: 'First project' });
    await createProject(owner.token, { name: 'Second project' });

    const blocked = await request(app)
      .post('/api/projects')
      .set(auth(owner.token))
      .send({ name: 'Third project' });
    expect(blocked.status).toBe(409);
    expect(errorCode(blocked)).toBe('PLAN_LIMIT_REACHED');
    expect(blocked.body.error.details).toMatchObject({ resource: 'projects', limit: 2, used: 2 });
    expect(blocked.body.error.message).toContain('Free plan allows 2 active projects');

    const usage = await request(app).get('/api/organization').set(auth(owner.token));
    expect(usage.status).toBe(200);
    expect(usage.body.usage.projects).toMatchObject({ used: 2, limit: 2, percent: 100 });

    const archive = await request(app)
      .post(`/api/projects/${first.id}/archive`)
      .set(auth(owner.token));
    expect(archive.status).toBe(200);

    const afterArchive = await request(app)
      .post('/api/projects')
      .set(auth(owner.token))
      .send({ name: 'Replacement project' });
    expect(afterArchive.status).toBe(201);

    const usageAfter = await request(app).get('/api/organization').set(auth(owner.token));
    expect(usageAfter.body.usage.projects).toMatchObject({ used: 2, limit: 2 });
  });

  it('blocks inviting more people than the Free seat limit allows', async () => {
    const owner = await registerUser({ orgName: 'Free Seats Org' });

    const first = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email: uniqueEmail('seat-one'), role: 'MEMBER' });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email: uniqueEmail('seat-two'), role: 'MANAGER' });
    expect(second.status).toBe(201);

    const blocked = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email: uniqueEmail('seat-three'), role: 'MEMBER' });
    expect(blocked.status).toBe(409);
    expect(errorCode(blocked)).toBe('PLAN_LIMIT_REACHED');
    expect(blocked.body.error.details).toMatchObject({ resource: 'seats', limit: 3, used: 3 });

    const members = await request(app)
      .get('/api/organization/members')
      .set(auth(owner.token));
    expect(members.body.pendingInvites).toHaveLength(2);

    const revoke = await request(app)
      .delete(`/api/organization/invites/${first.body.invite.id}`)
      .set(auth(owner.token));
    expect(revoke.status).toBe(204);

    const retry = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email: uniqueEmail('seat-three'), role: 'MEMBER' });
    expect(retry.status).toBe(201);
  });

  it('reports usage headers and blocks requests after the API allowance is spent', async () => {
    const owner = await registerUser({ orgName: 'API Limit Org' });

    const dashboard = await request(app)
      .get('/api/dashboard')
      .set(auth(owner.token));
    expect(dashboard.status).toBe(200);
    expect(dashboard.headers['x-api-requests-used']).toBe('1');
    expect(dashboard.headers['x-api-requests-limit']).toBe('1000');

    await prisma.usageCounter.upsert({
      where: {
        orgId_period: { orgId: owner.organization.id, period: periodKey() },
      },
      create: {
        orgId: owner.organization.id,
        period: periodKey(),
        apiRequests: 1000,
      },
      update: { apiRequests: 1000 },
    });

    const blocked = await request(app)
      .get('/api/dashboard')
      .set(auth(owner.token));
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked)).toBe('API_LIMIT_EXCEEDED');
    expect(blocked.body.error.details).toMatchObject({
      resource: 'apiRequests',
      limit: 1000,
      used: 1001,
    });
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  app,
  auth,
  createCustomer,
  createProject,
  createTask,
  errorCode,
  registerUser,
  resetDatabase,
} from './helpers.js';

describe('multi-tenant isolation', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('scopes lists, dashboards, and audit logs to the requesting organization', async () => {
    const alpha = await registerUser({ orgName: 'Alpha Industries' });
    const beta = await registerUser({ orgName: 'Beta Corporation' });

    const alphaProject = await createProject(alpha.token, { name: 'Alpha Secret Project' });
    await createTask(alpha.token, alphaProject.id, { title: 'Alpha Secret Task' });
    await createCustomer(alpha.token, { name: 'Alpha Secret Customer' });

    const betaProject = await createProject(beta.token, { name: 'Beta Visible Project' });
    await createCustomer(beta.token, { name: 'Beta Customer' });

    const alphaProjects = await request(app)
      .get('/api/projects')
      .set(auth(alpha.token));
    expect(alphaProjects.status).toBe(200);
    expect(alphaProjects.body.pagination.total).toBe(1);
    expect(alphaProjects.body.data[0].name).toBe('Alpha Secret Project');

    const betaProjects = await request(app)
      .get('/api/projects')
      .set(auth(beta.token));
    expect(betaProjects.status).toBe(200);
    expect(betaProjects.body.pagination.total).toBe(1);
    expect(betaProjects.body.data[0].name).toBe('Beta Visible Project');

    const betaCustomers = await request(app)
      .get('/api/customers')
      .set(auth(beta.token));
    expect(betaCustomers.status).toBe(200);
    expect(betaCustomers.body.pagination.total).toBe(1);
    expect(betaCustomers.body.data[0].name).toBe('Beta Customer');

    const alphaDashboard = await request(app)
      .get('/api/dashboard')
      .set(auth(alpha.token));
    expect(alphaDashboard.status).toBe(200);
    expect(alphaDashboard.body.recentProjects).toHaveLength(1);
    expect(alphaDashboard.body.recentProjects[0].name).toBe('Alpha Secret Project');

    const betaDashboard = await request(app)
      .get('/api/dashboard')
      .set(auth(beta.token));
    expect(betaDashboard.status).toBe(200);
    expect(betaDashboard.body.recentProjects).toHaveLength(1);
    expect(betaDashboard.body.recentProjects[0].name).toBe('Beta Visible Project');
    expect(betaDashboard.body.recentProjects[0].name).not.toContain('Alpha');

    const alphaAudit = await request(app)
      .get('/api/audit-logs')
      .set(auth(alpha.token));
    expect(alphaAudit.status).toBe(200);
    const alphaActions = alphaAudit.body.data.map((entry: { action: string }) => entry.action);
    expect(alphaActions).toEqual(
      expect.arrayContaining([
        'organization.created',
        'project.created',
        'task.created',
        'customer.created',
      ]),
    );
    expect(
      alphaAudit.body.data.some(
        (entry: { targetId: string | null }) => entry.targetId === betaProject.id,
      ),
    ).toBe(false);

    const betaAudit = await request(app)
      .get('/api/audit-logs')
      .set(auth(beta.token));
    expect(betaAudit.status).toBe(200);
    expect(betaAudit.body.data).toHaveLength(3);
    expect(
      betaAudit.body.data.some(
        (entry: { targetId: string | null }) => entry.targetId === alphaProject.id,
      ),
    ).toBe(false);
  });

  it('returns 404 for cross-tenant project, task, and customer access', async () => {
    const alpha = await registerUser({ orgName: 'Alpha Holdings' });
    const beta = await registerUser({ orgName: 'Beta LLC' });

    const project = await createProject(alpha.token, { name: 'Confidential Alpha' });
    const task = await createTask(alpha.token, project.id, { title: 'Confidential Task' });
    const customer = await createCustomer(alpha.token, { name: 'Confidential Customer' });

    const crossProject = await request(app)
      .get(`/api/projects/${project.id}`)
      .set(auth(beta.token));
    expect(crossProject.status).toBe(404);
    expect(errorCode(crossProject)).toBe('PROJECT_NOT_FOUND');

    const crossProjectTasks = await request(app)
      .get(`/api/projects/${project.id}/tasks`)
      .set(auth(beta.token));
    expect(crossProjectTasks.status).toBe(404);
    expect(errorCode(crossProjectTasks)).toBe('PROJECT_NOT_FOUND');

    const crossCreateTask = await request(app)
      .post(`/api/projects/${project.id}/tasks`)
      .set(auth(beta.token))
      .send({ title: 'Injected task' });
    expect(crossCreateTask.status).toBe(404);

    const crossUpdateProject = await request(app)
      .patch(`/api/projects/${project.id}`)
      .set(auth(beta.token))
      .send({ name: 'Hijacked' });
    expect(crossUpdateProject.status).toBe(404);

    const crossArchive = await request(app)
      .post(`/api/projects/${project.id}/archive`)
      .set(auth(beta.token));
    expect(crossArchive.status).toBe(404);

    const crossUpdateTask = await request(app)
      .patch(`/api/tasks/${task.id}`)
      .set(auth(beta.token))
      .send({ status: 'DONE' });
    expect(crossUpdateTask.status).toBe(404);
    expect(errorCode(crossUpdateTask)).toBe('TASK_NOT_FOUND');

    const crossDeleteTask = await request(app)
      .delete(`/api/tasks/${task.id}`)
      .set(auth(beta.token));
    expect(crossDeleteTask.status).toBe(404);

    const crossUpdateCustomer = await request(app)
      .patch(`/api/customers/${customer.id}`)
      .set(auth(beta.token))
      .send({ name: 'Hijacked customer' });
    expect(crossUpdateCustomer.status).toBe(404);
    expect(errorCode(crossUpdateCustomer)).toBe('CUSTOMER_NOT_FOUND');

    const crossArchiveCustomer = await request(app)
      .post(`/api/customers/${customer.id}/archive`)
      .set(auth(beta.token));
    expect(crossArchiveCustomer.status).toBe(404);

    const unchanged = await request(app)
      .get(`/api/projects/${project.id}`)
      .set(auth(alpha.token));
    expect(unchanged.status).toBe(200);
    expect(unchanged.body.project.name).toBe('Confidential Alpha');
    expect(unchanged.body.project.tasks).toHaveLength(1);
  });

  it('rejects foreign members, assignees, and project links', async () => {
    const alpha = await registerUser({ orgName: 'Alpha Studio' });
    const beta = await registerUser({ orgName: 'Beta Studio' });

    const alphaProject = await createProject(alpha.token, { name: 'Alpha Project' });
    const betaProject = await createProject(beta.token, { name: 'Beta Project' });
    const betaTask = await createTask(beta.token, betaProject.id);

    const addForeignMember = await request(app)
      .post(`/api/projects/${betaProject.id}/members`)
      .set(auth(beta.token))
      .send({ userIds: [alpha.user.id] });
    expect(addForeignMember.status).toBe(404);
    expect(errorCode(addForeignMember)).toBe('INVALID_MEMBERS');

    const createWithForeignMember = await request(app)
      .post('/api/projects')
      .set(auth(beta.token))
      .send({ name: 'Foreign member project', memberIds: [alpha.user.id] });
    expect(createWithForeignMember.status).toBe(404);
    expect(errorCode(createWithForeignMember)).toBe('INVALID_MEMBERS');

    const foreignAssignee = await request(app)
      .patch(`/api/tasks/${betaTask.id}`)
      .set(auth(beta.token))
      .send({ assigneeId: alpha.user.id });
    expect(foreignAssignee.status).toBe(404);
    expect(errorCode(foreignAssignee)).toBe('INVALID_ASSIGNEE');

    const foreignProjectLink = await request(app)
      .post('/api/customers')
      .set(auth(beta.token))
      .send({ name: 'Foreign project customer', projectIds: [alphaProject.id] });
    expect(foreignProjectLink.status).toBe(404);
    expect(errorCode(foreignProjectLink)).toBe('INVALID_PROJECTS');
  });
});

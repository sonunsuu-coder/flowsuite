import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  addMember,
  app,
  auth,
  createCustomer,
  createProject,
  createTask,
  errorCode,
  grantPlan,
  registerUser,
  resetDatabase,
} from './helpers.js';

describe('role-based access control', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('rejects unauthenticated access to every protected area', async () => {
    for (const path of [
      '/api/dashboard',
      '/api/projects',
      '/api/customers',
      '/api/organization/members',
      '/api/billing',
      '/api/audit-logs',
    ]) {
      const response = await request(app).get(path);
      expect(response.status, path).toBe(401);
      expect(errorCode(response)).toBe('UNAUTHORIZED');
    }
  });

  it('limits Members to assigned projects and their own task status', async () => {
    const owner = await registerUser({ orgName: 'Member Scope Org' });
    const manager = await addMember(owner.organization.id, 'MANAGER');
    const member = await addMember(owner.organization.id, 'MEMBER');

    const assigned = await createProject(owner.token, {
      name: 'Assigned Project',
      memberIds: [member.user.id],
    });
    const hidden = await createProject(owner.token, { name: 'Hidden Project' });

    const ownTask = await createTask(owner.token, assigned.id, {
      title: 'Own task',
      assigneeId: member.user.id,
    });
    const otherTask = await createTask(owner.token, assigned.id, {
      title: 'Manager task',
      assigneeId: manager.user.id,
    });

    const list = await request(app).get('/api/projects').set(auth(member.token));
    expect(list.status).toBe(200);
    expect(list.body.data.map((project: { name: string }) => project.name)).toEqual([
      'Assigned Project',
    ]);

    const hiddenDetail = await request(app)
      .get(`/api/projects/${hidden.id}`)
      .set(auth(member.token));
    expect(hiddenDetail.status).toBe(404);

    const tasks = await request(app)
      .get(`/api/projects/${assigned.id}/tasks`)
      .set(auth(member.token));
    expect(tasks.status).toBe(200);
    expect(tasks.body.data).toHaveLength(1);
    expect(tasks.body.data[0].id).toBe(ownTask.id);

    const createProjectAttempt = await request(app)
      .post('/api/projects')
      .set(auth(member.token))
      .send({ name: 'Member project' });
    expect(createProjectAttempt.status).toBe(403);
    expect(errorCode(createProjectAttempt)).toBe('ROLE_FORBIDDEN');

    const createTaskAttempt = await request(app)
      .post(`/api/projects/${assigned.id}/tasks`)
      .set(auth(member.token))
      .send({ title: 'Member task' });
    expect(createTaskAttempt.status).toBe(403);

    const editOther = await request(app)
      .patch(`/api/tasks/${otherTask.id}`)
      .set(auth(member.token))
      .send({ status: 'DONE' });
    expect(editOther.status).toBe(403);
    expect(errorCode(editOther)).toBe('TASK_NOT_ASSIGNED');

    const editOwnPriority = await request(app)
      .patch(`/api/tasks/${ownTask.id}`)
      .set(auth(member.token))
      .send({ priority: 'HIGH' });
    expect(editOwnPriority.status).toBe(403);
    expect(errorCode(editOwnPriority)).toBe('TASK_FIELD_FORBIDDEN');

    const completeOwn = await request(app)
      .patch(`/api/tasks/${ownTask.id}`)
      .set(auth(member.token))
      .send({ status: 'DONE' });
    expect(completeOwn.status).toBe(200);
    expect(completeOwn.body.task.status).toBe('DONE');

    for (const path of ['/api/customers', '/api/billing', '/api/audit-logs']) {
      const response = await request(app).get(path).set(auth(member.token));
      expect(response.status, path).toBe(403);
    }

    const auditWrite = await request(app)
      .patch(`/api/tasks/${ownTask.id}`)
      .set(auth(member.token))
      .send({ status: 'TODO' });
    expect(auditWrite.status).toBe(200);
  });

  it('lets Managers run delivery work but not administration or billing', async () => {
    const owner = await registerUser({ orgName: 'Manager Scope Org' });
    const manager = await addMember(owner.organization.id, 'MANAGER');

    const project = await createProject(manager.token, { name: 'Manager project' });
    const task = await createTask(manager.token, project.id, { title: 'Manager task' });
    const customer = await createCustomer(manager.token, { name: 'Manager customer' });

    expect(project.id).toEqual(expect.any(String));
    expect(task.id).toEqual(expect.any(String));
    expect(customer.id).toEqual(expect.any(String));

    const archive = await request(app)
      .post(`/api/projects/${project.id}/archive`)
      .set(auth(manager.token));
    expect(archive.status).toBe(200);
    expect(archive.body.project.status).toBe('ARCHIVED');

    const members = await request(app)
      .get('/api/organization/members')
      .set(auth(manager.token));
    expect(members.status).toBe(200);

    const invite = await request(app)
      .post('/api/organization/invites')
      .set(auth(manager.token))
      .send({ email: 'manager-invite@example.test', role: 'MEMBER' });
    expect(invite.status).toBe(403);

    const updateOrg = await request(app)
      .patch('/api/organization')
      .set(auth(manager.token))
      .send({ name: 'Renamed by manager' });
    expect(updateOrg.status).toBe(403);

    for (const path of ['/api/billing', '/api/audit-logs']) {
      const response = await request(app).get(path).set(auth(manager.token));
      expect(response.status, path).toBe(403);
    }
  });

  it('lets Admins administer the workspace but not billing or role changes', async () => {
    const owner = await registerUser({ orgName: 'Admin Scope Org' });
    await grantPlan(owner.organization.id, 'starter');
    const admin = await addMember(owner.organization.id, 'ADMIN');
    const member = await addMember(owner.organization.id, 'MEMBER');

    const invite = await request(app)
      .post('/api/organization/invites')
      .set(auth(admin.token))
      .send({ email: 'admin-invite@example.test', role: 'MEMBER' });
    expect(invite.status).toBe(201);
    expect(invite.body.inviteUrl).toContain('/invite/');

    const audit = await request(app)
      .get('/api/audit-logs')
      .set(auth(admin.token));
    expect(audit.status).toBe(200);
    expect(audit.body.data.some((entry: { action: string }) => entry.action === 'member.invited')).toBe(
      true,
    );

    const billing = await request(app)
      .get('/api/billing')
      .set(auth(admin.token));
    expect(billing.status).toBe(403);

    const rename = await request(app)
      .patch('/api/organization')
      .set(auth(admin.token))
      .send({ name: 'Renamed by admin' });
    expect(rename.status).toBe(200);
    expect(rename.body.organization.name).toBe('Renamed by admin');

    const changeRole = await request(app)
      .patch(`/api/organization/members/${member.user.id}`)
      .set(auth(admin.token))
      .send({ role: 'MANAGER' });
    expect(changeRole.status).toBe(403);

    const checkout = await request(app)
      .post('/api/billing/mock-upgrade')
      .set(auth(admin.token))
      .send({ planKey: 'starter' });
    expect(checkout.status).toBe(403);

    const remove = await request(app)
      .delete(`/api/organization/members/${member.user.id}`)
      .set(auth(admin.token));
    expect(remove.status).toBe(403);

    expect(owner.session.role).toBe('OWNER');
  });

  it('lets the Owner manage roles while protecting the Owner seat', async () => {
    const owner = await registerUser({ orgName: 'Owner Scope Org' });
    const member = await addMember(owner.organization.id, 'MEMBER');

    const promote = await request(app)
      .patch(`/api/organization/members/${member.user.id}`)
      .set(auth(owner.token))
      .send({ role: 'MANAGER' });
    expect(promote.status).toBe(200);
    expect(promote.body.member.role).toBe('MANAGER');

    const changeOwner = await request(app)
      .patch(`/api/organization/members/${owner.user.id}`)
      .set(auth(owner.token))
      .send({ role: 'ADMIN' });
    expect(changeOwner.status).toBe(403);
    expect(errorCode(changeOwner)).toBe('CANNOT_CHANGE_OWNER');

    const removeSelf = await request(app)
      .delete(`/api/organization/members/${owner.user.id}`)
      .set(auth(owner.token));
    expect(removeSelf.status).toBe(403);
    expect(errorCode(removeSelf)).toBe('CANNOT_REMOVE_SELF');

    const removeMember = await request(app)
      .delete(`/api/organization/members/${member.user.id}`)
      .set(auth(owner.token));
    expect(removeMember.status).toBe(204);

    const gone = await request(app)
      .get('/api/dashboard')
      .set(auth(member.token));
    expect(gone.status).toBe(403);
    expect(errorCode(gone)).toBe('NO_ORGANIZATION');
  });
});

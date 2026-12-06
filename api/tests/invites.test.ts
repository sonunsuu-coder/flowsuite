import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  app,
  auth,
  errorCode,
  password,
  prisma,
  registerUser,
  resetDatabase,
  uniqueEmail,
} from './helpers.js';
import { hashPassword } from '../src/lib/password.js';

function inviteToken(inviteUrl: string): string {
  return inviteUrl.split('/').pop() as string;
}

describe('invitation flow', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('creates an invitation that a new teammate can accept', async () => {
    const owner = await registerUser({ orgName: 'Invite Workspace' });
    const email = uniqueEmail('invitee');

    const invite = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email, role: 'MANAGER' });
    expect(invite.status).toBe(201);
    expect(invite.body.invite).toMatchObject({ email, role: 'MANAGER' });
    const token = inviteToken(invite.body.inviteUrl);

    const preview = await request(app).get(`/api/invites/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      email,
      role: 'MANAGER',
      organizationName: 'Invite Workspace',
      invitedBy: owner.user.name,
      hasAccount: false,
    });

    const accepted = await request(app)
      .post(`/api/invites/${token}/accept`)
      .send({ name: 'Invited Manager', password });
    expect(accepted.status).toBe(201);
    expect(accepted.body.user.email).toBe(email);
    expect(accepted.body.role).toBe('MANAGER');
    expect(accepted.body.organization.id).toBe(owner.organization.id);
    expect(accepted.body.accessToken).toEqual(expect.any(String));

    const me = await request(app)
      .get('/api/auth/me')
      .set(auth(accepted.body.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email, password });
    expect(login.status).toBe(200);
    expect(login.body.role).toBe('MANAGER');

    const stored = await prisma.invite.findUnique({ where: { id: invite.body.invite.id } });
    expect(stored?.acceptedAt).not.toBeNull();

    const reuse = await request(app)
      .post(`/api/invites/${token}/accept`)
      .send({ name: 'Second Attempt', password });
    expect(reuse.status).toBe(409);
    expect(errorCode(reuse)).toBe('INVITE_ALREADY_ACCEPTED');

    const audit = await prisma.auditLog.findMany({
      where: { orgId: owner.organization.id, action: 'invite.accepted' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].targetId).toBe(accepted.body.user.id);
  });

  it('rejects revoked, expired, and unknown invitations', async () => {
    const owner = await registerUser({ orgName: 'Invite Errors Org' });
    const email = uniqueEmail('revoked');

    const invite = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email, role: 'MEMBER' });
    const token = inviteToken(invite.body.inviteUrl);

    const revoke = await request(app)
      .delete(`/api/organization/invites/${invite.body.invite.id}`)
      .set(auth(owner.token));
    expect(revoke.status).toBe(204);

    const revoked = await request(app).get(`/api/invites/${token}`);
    expect(revoked.status).toBe(404);
    expect(errorCode(revoked)).toBe('INVITE_INVALID');

    const expired = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email: uniqueEmail('expired'), role: 'MEMBER' });
    await prisma.invite.update({
      where: { id: expired.body.invite.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const expiredPreview = await request(app).get(`/api/invites/${inviteToken(expired.body.inviteUrl)}`);
    expect(expiredPreview.status).toBe(400);
    expect(errorCode(expiredPreview)).toBe('INVITE_EXPIRED');

    const unknown = await request(app).get('/api/invites/not-a-real-token');
    expect(unknown.status).toBe(404);
  });

  it('requires an existing account to sign in before accepting', async () => {
    const owner = await registerUser({ orgName: 'Existing Account Org' });
    const email = uniqueEmail('account-without-org');
    await prisma.user.create({
      data: {
        name: 'Existing Account',
        email,
        passwordHash: await hashPassword(password),
      },
    });

    const invite = await request(app)
      .post('/api/organization/invites')
      .set(auth(owner.token))
      .send({ email, role: 'MEMBER' });
    expect(invite.status).toBe(201);

    const preview = await request(app).get(`/api/invites/${inviteToken(invite.body.inviteUrl)}`);
    expect(preview.status).toBe(200);
    expect(preview.body.hasAccount).toBe(true);

    // The invitee has an account but no session, so accepting without signing in is refused.
    const anonymous = await request(app)
      .post(`/api/invites/${inviteToken(invite.body.inviteUrl)}/accept`)
      .send({ name: 'Ignored', password });
    expect(anonymous.status).toBe(401);
    expect(errorCode(anonymous)).toBe('ACCOUNT_REQUIRES_LOGIN');
  });
});

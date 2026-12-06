import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Response } from 'supertest';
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

function refreshCookie(response: Response): string {
  const cookies = (response.headers['set-cookie'] ?? []) as unknown as string[];
  const cookie = cookies.find((value) => value.startsWith('flowsuite_rt='));
  if (!cookie) throw new Error('Refresh cookie was not set.');
  return cookie.split(';')[0];
}

describe('authentication and sessions', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('registers an owner, organization, and Free subscription', async () => {
    const email = uniqueEmail('register');
    const response = await request(app).post('/api/auth/register').send({
      name: 'Ada Lovelace',
      orgName: 'Analytical Engines',
      email,
      password,
    });

    expect(response.status).toBe(201);
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.user).toMatchObject({ name: 'Ada Lovelace', email });
    expect(response.body.organization).toMatchObject({ name: 'Analytical Engines' });
    expect(response.body.role).toBe('OWNER');
    expect(response.body.plan).toMatchObject({ key: 'free', seatLimit: 3, projectLimit: 2 });
    expect(response.body.subscription).toMatchObject({ status: 'ACTIVE' });

    const cookies = (response.headers['set-cookie'] ?? []) as unknown as string[];
    const cookie = cookies.find((value) => value.startsWith('flowsuite_rt='));
    expect(cookie).toContain('HttpOnly');

    const stored = await prisma.user.findUnique({ where: { email } });
    expect(stored).not.toBeNull();
    expect(await prisma.membership.count({ where: { userId: stored!.id, role: 'OWNER' } })).toBe(1);
  });

  it('rejects duplicate emails and invalid credentials', async () => {
    const account = await registerUser({ email: uniqueEmail('duplicate') });

    const duplicate = await request(app).post('/api/auth/register').send({
      name: 'Someone Else',
      orgName: 'Another Org',
      email: account.user.email,
      password,
    });
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate)).toBe('EMAIL_IN_USE');

    const invalid = await request(app)
      .post('/api/auth/login')
      .send({ email: account.user.email, password: 'WrongPassword1!' });
    expect(invalid.status).toBe(401);
    expect(errorCode(invalid)).toBe('INVALID_CREDENTIALS');

    const valid = await request(app)
      .post('/api/auth/login')
      .send({ email: account.user.email, password });
    expect(valid.status).toBe(200);
    expect(valid.body.role).toBe('OWNER');
  });

  it('rotates refresh tokens and detects token reuse', async () => {
    const agent = request.agent(app);
    const email = uniqueEmail('refresh');
    const registered = await agent.post('/api/auth/register').send({
      name: 'Refresh User',
      orgName: 'Rotation Labs',
      email,
      password,
    });
    expect(registered.status).toBe(201);
    const firstCookie = refreshCookie(registered);

    const refreshed = await agent.post('/api/auth/refresh');
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toEqual(expect.any(String));
    const secondCookie = refreshCookie(refreshed);
    expect(secondCookie).not.toBe(firstCookie);

    const reuse = await request(app).post('/api/auth/refresh').set('Cookie', firstCookie);
    expect(reuse.status).toBe(401);
    expect(errorCode(reuse)).toBe('REFRESH_TOKEN_REUSED');

    // Reuse revokes every active session for the account, including the rotated token.
    const afterReuse = await request(app).post('/api/auth/refresh').set('Cookie', secondCookie);
    expect(afterReuse.status).toBe(401);
    expect(errorCode(afterReuse)).toBe('REFRESH_TOKEN_REUSED');
  });

  it('revokes the refresh token on logout', async () => {
    const agent = request.agent(app);
    const email = uniqueEmail('logout');
    const registered = await agent.post('/api/auth/register').send({
      name: 'Logout User',
      orgName: 'Logout Labs',
      email,
      password,
    });
    expect(registered.status).toBe(201);

    const me = await agent
      .get('/api/auth/me')
      .set(auth(registered.body.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(204);

    const refresh = await agent.post('/api/auth/refresh');
    expect(refresh.status).toBe(401);
  });

  it('resets a password with a single-use dev token', async () => {
    const account = await registerUser({ email: uniqueEmail('reset') });

    const forgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: account.user.email });
    expect(forgot.status).toBe(200);
    expect(forgot.body.devToken).toEqual(expect.any(String));

    const newPassword = 'NewPassword456!';
    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: forgot.body.devToken, password: newPassword });
    expect(reset.status).toBe(200);

    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: account.user.email, password });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: account.user.email, password: newPassword });
    expect(newLogin.status).toBe(200);

    const reused = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: forgot.body.devToken, password: 'Another789!' });
    expect(reused.status).toBe(401);
    expect(errorCode(reused)).toBe('RESET_TOKEN_INVALID');
  });
});

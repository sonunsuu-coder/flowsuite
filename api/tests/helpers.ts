import request from 'supertest';
import type { Response } from 'supertest';
import { Prisma, type Role } from '@prisma/client';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { signAccessToken } from '../src/lib/jwt.js';
import { hashPassword } from '../src/lib/password.js';
import { resetMemoryCacheForTests } from '../src/lib/cache.js';

export const app = createApp();
export const password = 'Password123!';

let sequence = 0;

export function unique(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now()}-${sequence}`;
}

export function uniqueEmail(prefix = 'user'): string {
  return `${unique(prefix)}@example.test`;
}

export function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

export async function resetDatabase(): Promise<void> {
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
  resetMemoryCacheForTests();
}

export interface TestAccount {
  token: string;
  user: { id: string; name: string; email: string };
  organization: { id: string; name: string; slug: string };
  session: Record<string, unknown>;
}

export async function registerUser(options: {
  name?: string;
  orgName?: string;
  email?: string;
  password?: string;
} = {}): Promise<TestAccount> {
  const email = options.email ?? uniqueEmail('owner');
  const response = await request(app)
    .post('/api/auth/register')
    .send({
      name: options.name ?? 'Test Owner',
      orgName: options.orgName ?? `Org ${unique('workspace')}`,
      email,
      password: options.password ?? password,
    });

  if (response.status !== 201) {
    throw new Error(`Registration failed (${response.status}): ${JSON.stringify(response.body)}`);
  }

  return {
    token: response.body.accessToken as string,
    user: response.body.user,
    organization: response.body.organization,
    session: response.body,
  };
}

export async function addMember(
  orgId: string,
  role: Role,
  options: { name?: string; email?: string } = {},
): Promise<{ token: string; user: { id: string; name: string; email: string } }> {
  const email = options.email ?? uniqueEmail(role.toLowerCase());
  const user = await prisma.user.create({
    data: {
      name: options.name ?? `${role} User`,
      email,
      passwordHash: await hashPassword(password),
    },
  });
  await prisma.membership.create({ data: { userId: user.id, orgId, role } });

  return {
    token: signAccessToken(user.id),
    user: { id: user.id, name: user.name, email: user.email },
  };
}

export async function grantPlan(orgId: string, planKey: string): Promise<void> {
  const plan = await prisma.plan.findUnique({ where: { key: planKey } });
  if (!plan) throw new Error(`Plan ${planKey} has not been seeded.`);
  await prisma.subscription.update({ where: { orgId }, data: { planId: plan.id } });
}

export async function createProject(
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; name: string }> {
  const response = await request(app)
    .post('/api/projects')
    .set(auth(token))
    .send({ name: `Project ${unique('alpha')}`, ...overrides });

  if (response.status !== 201) {
    throw new Error(`Project creation failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body.project;
}

export async function createTask(
  token: string,
  projectId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; title: string; status: string }> {
  const response = await request(app)
    .post(`/api/projects/${projectId}/tasks`)
    .set(auth(token))
    .send({ title: `Task ${unique('alpha')}`, ...overrides });

  if (response.status !== 201) {
    throw new Error(`Task creation failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body.task;
}

export async function createCustomer(
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; name: string }> {
  const response = await request(app)
    .post('/api/customers')
    .set(auth(token))
    .send({ name: `Customer ${unique('alpha')}`, ...overrides });

  if (response.status !== 201) {
    throw new Error(`Customer creation failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body.customer;
}

export function errorCode(response: Response): string | undefined {
  return (response.body as { error?: { code?: string } }).error?.code;
}

export function expectStatus(response: Response, status: number): void {
  if (response.status !== status) {
    throw new Error(`Expected ${status}, received ${response.status}: ${JSON.stringify(response.body)}`);
  }
}

export async function auditActions(orgId: string): Promise<string[]> {
  const logs = await prisma.auditLog.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } });
  return logs.map((log) => log.action);
}

export { prisma, Prisma };

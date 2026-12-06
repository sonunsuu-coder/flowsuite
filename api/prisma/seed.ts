import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { PLAN_DEFINITIONS } from '../src/lib/plans.js';

const prisma = new PrismaClient();

async function seedPlans() {
  for (const plan of PLAN_DEFINITIONS) {
    await prisma.plan.upsert({
      where: { key: plan.key },
      create: {
        key: plan.key,
        name: plan.name,
        priceCents: plan.priceCents,
        currency: plan.currency,
        seatLimit: plan.seatLimit,
        projectLimit: plan.projectLimit,
        apiRequestLimit: plan.apiRequestLimit,
        entitlements: plan.entitlements,
        sortOrder: plan.sortOrder,
      },
      update: {
        name: plan.name,
        priceCents: plan.priceCents,
        currency: plan.currency,
        seatLimit: plan.seatLimit,
        projectLimit: plan.projectLimit,
        apiRequestLimit: plan.apiRequestLimit,
        entitlements: plan.entitlements,
        sortOrder: plan.sortOrder,
      },
    });
  }
  console.log(`Seeded ${PLAN_DEFINITIONS.length} plans.`);
}

async function seedDemo() {
  if (process.env.SEED_DEMO !== 'true') {
    console.log('Skipping demo data (set SEED_DEMO=true to create the demo workspace).');
    return;
  }

  const existing = await prisma.user.findUnique({ where: { email: 'owner@flowsuite.dev' } });
  if (existing) {
    console.log('Demo workspace already exists.');
    return;
  }

  const professional = await prisma.plan.findUnique({ where: { key: 'professional' } });
  const starter = await prisma.plan.findUnique({ where: { key: 'starter' } });
  if (!professional || !starter) throw new Error('Plans must be seeded first.');

  const passwordHash = await bcrypt.hash('Password123!', 10);

  const [owner, admin, manager, member] = await Promise.all([
    prisma.user.create({
      data: { name: 'Aarav Mehta', email: 'owner@flowsuite.dev', passwordHash },
    }),
    prisma.user.create({
      data: { name: 'Karan Shah', email: 'admin@flowsuite.dev', passwordHash },
    }),
    prisma.user.create({
      data: { name: 'Maya Iyer', email: 'manager@flowsuite.dev', passwordHash },
    }),
    prisma.user.create({
      data: { name: 'Dev Sharma', email: 'member@flowsuite.dev', passwordHash },
    }),
  ]);

  const org = await prisma.organization.create({
    data: { name: 'Northwind Labs', slug: 'northwind-labs-demo' },
  });

  await prisma.membership.createMany({
    data: [
      { userId: owner.id, orgId: org.id, role: 'OWNER' },
      { userId: admin.id, orgId: org.id, role: 'ADMIN' },
      { userId: manager.id, orgId: org.id, role: 'MANAGER' },
      { userId: member.id, orgId: org.id, role: 'MEMBER' },
    ],
  });

  await prisma.subscription.create({
    data: {
      orgId: org.id,
      planId: professional.id,
      status: 'ACTIVE',
      currentPeriodEnd: new Date(Date.now() + 21 * 24 * 60 * 60 * 1000),
    },
  });

  const now = Date.now();

  // A small billing history so the Billing page is populated in the demo.
  await prisma.invoice.createMany({
    data: [
      {
        orgId: org.id,
        number: 'MOCK-DEMO-1001',
        amountCents: starter.priceCents,
        currency: starter.currency,
        status: 'paid',
        createdAt: new Date(now - 30 * 24 * 60 * 60 * 1000),
      },
      {
        orgId: org.id,
        number: 'MOCK-DEMO-1002',
        amountCents: professional.priceCents,
        currency: professional.currency,
        status: 'paid',
        createdAt: new Date(now - 2 * 24 * 60 * 60 * 1000),
      },
    ],
  });

  const [website, mobile, onboarding] = await Promise.all([
    prisma.project.create({
      data: {
        orgId: org.id,
        name: 'Website Redesign',
        description: 'Rebuild the marketing site with the new brand system and CMS.',
        createdById: owner.id,
        dueDate: new Date(Date.now() + 18 * 24 * 60 * 60 * 1000),
        members: {
          create: [{ userId: owner.id }, { userId: admin.id }, { userId: manager.id }, { userId: member.id }],
        },
      },
    }),
    prisma.project.create({
      data: {
        orgId: org.id,
        name: 'Mobile App Launch',
        description: 'Ship the v1 companion app for iOS and Android.',
        createdById: manager.id,
        dueDate: new Date(Date.now() + 42 * 24 * 60 * 60 * 1000),
        members: { create: [{ userId: admin.id }, { userId: manager.id }, { userId: member.id }] },
      },
    }),
    prisma.project.create({
      data: {
        orgId: org.id,
        name: 'Customer Onboarding Revamp',
        description: 'Reduce time-to-value for new accounts with a guided setup flow.',
        createdById: owner.id,
        dueDate: new Date(Date.now() + 9 * 24 * 60 * 60 * 1000),
        members: { create: [{ userId: owner.id }, { userId: admin.id }, { userId: manager.id }] },
      },
    }),
  ]);

  await prisma.task.createMany({
    data: [
      {
        orgId: org.id,
        projectId: website.id,
        title: 'Finalize homepage wireframes',
        status: 'DONE',
        priority: 'HIGH',
        assigneeId: manager.id,
        createdById: owner.id,
        completedAt: new Date(now - 3 * 24 * 60 * 60 * 1000),
        dueDate: new Date(now - 2 * 24 * 60 * 60 * 1000),
      },
      {
        orgId: org.id,
        projectId: website.id,
        title: 'Build responsive pricing section',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        assigneeId: member.id,
        createdById: manager.id,
        dueDate: new Date(now + 2 * 24 * 60 * 60 * 1000),
      },
      {
        orgId: org.id,
        projectId: website.id,
        title: 'Migrate blog content to CMS',
        status: 'TODO',
        priority: 'MEDIUM',
        assigneeId: member.id,
        createdById: manager.id,
        dueDate: new Date(now + 6 * 24 * 60 * 60 * 1000),
      },
      {
        orgId: org.id,
        projectId: mobile.id,
        title: 'Set up push notification service',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
        assigneeId: member.id,
        createdById: manager.id,
        dueDate: new Date(now + 4 * 24 * 60 * 60 * 1000),
      },
      {
        orgId: org.id,
        projectId: mobile.id,
        title: 'App store screenshots and copy',
        status: 'TODO',
        priority: 'LOW',
        assigneeId: manager.id,
        createdById: manager.id,
        dueDate: new Date(now + 12 * 24 * 60 * 60 * 1000),
      },
      {
        orgId: org.id,
        projectId: onboarding.id,
        title: 'Map current onboarding funnel',
        status: 'DONE',
        priority: 'HIGH',
        assigneeId: manager.id,
        createdById: owner.id,
        completedAt: new Date(now - 10 * 24 * 60 * 60 * 1000),
      },
      {
        orgId: org.id,
        projectId: onboarding.id,
        title: 'Draft guided setup checklist',
        status: 'TODO',
        priority: 'HIGH',
        assigneeId: owner.id,
        createdById: owner.id,
        dueDate: new Date(now + 3 * 24 * 60 * 60 * 1000),
      },
    ],
  });

  await prisma.customer.createMany({
    data: [
      {
        orgId: org.id,
        name: 'Priya Nair',
        email: 'priya@acmelabs.io',
        company: 'Acme Labs',
        phone: '+91 98200 11001',
        notes: 'Expansion conversation scheduled for next month.',
      },
      {
        orgId: org.id,
        name: 'Rohan Kapoor',
        email: 'rohan@brightstone.co',
        company: 'Brightstone',
        phone: '+91 98200 11002',
      },
      {
        orgId: org.id,
        name: 'Sara Fernandes',
        email: 'sara@coastalworks.com',
        company: 'Coastal Works',
      },
    ],
  });

  const notificationTask = await prisma.task.findFirst({
    where: { orgId: org.id, title: 'Set up push notification service' },
    select: { id: true },
  });

  await prisma.auditLog.createMany({
    data: [
      {
        orgId: org.id,
        actorId: owner.id,
        action: 'project.created',
        targetType: 'project',
        targetId: website.id,
        metadata: { name: website.name },
      },
      {
        orgId: org.id,
        actorId: manager.id,
        action: 'task.created',
        targetType: 'task',
        targetId: notificationTask?.id ?? null,
        metadata: { title: 'Set up push notification service' },
      },
      {
        orgId: org.id,
        actorId: owner.id,
        action: 'billing.plan_changed',
        targetType: 'subscription',
        metadata: { from: 'starter', to: 'professional' },
      },
    ],
  });

  console.log('Demo workspace ready. Sign in with owner@, admin@, manager@, or member@flowsuite.dev / Password123!');
}

async function main() {
  await seedPlans();
  await seedDemo();
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateBody } from '../middleware/validate.js';
import { requireOwner } from '../middleware/auth.js';
import { conflict, notFound } from '../lib/errors.js';
import { getPlanByKey, getPublicPlans, planSummary } from '../services/plan.service.js';
import { serializeSubscription } from '../services/session.service.js';
import { getOrgUsage } from '../services/usage.service.js';
import {
  billingMode,
  createCheckoutSession,
  handleStripeWebhook,
  mockUpgrade,
} from '../services/billing.service.js';

export const billingRouter = Router();

const planKeySchema = z.object({
  planKey: z.string().trim().min(1, 'Choose a plan.'),
});

function serializeInvoice(invoice: {
  id: string;
  number: string;
  amountCents: number;
  currency: string;
  status: string;
  hostedUrl: string | null;
  createdAt: Date;
}) {
  return {
    id: invoice.id,
    number: invoice.number,
    amountCents: invoice.amountCents,
    currency: invoice.currency,
    status: invoice.status,
    hostedUrl: invoice.hostedUrl,
    createdAt: invoice.createdAt,
  };
}

billingRouter.get(
  '/',
  requireOwner,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const [plans, invoices, usage] = await Promise.all([
      getPublicPlans(),
      prisma.invoice.findMany({
        where: { orgId: auth.organization.id },
        orderBy: { createdAt: 'desc' },
        take: 24,
      }),
      getOrgUsage(auth.organization.id, auth.plan),
    ]);

    res.json({
      plan: planSummary(auth.plan),
      subscription: serializeSubscription(auth.subscription),
      plans: plans.map(planSummary),
      invoices: invoices.map(serializeInvoice),
      usage,
      mode: billingMode(),
    });
  }),
);

billingRouter.post(
  '/checkout',
  requireOwner,
  validateBody(planKeySchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const plan = await getPlanByKey(req.body.planKey);
    if (!plan.isPublic) throw notFound('Plan not found.', 'PLAN_NOT_FOUND');
    if (plan.id === auth.plan.id) {
      throw conflict('You are already on this plan.', 'PLAN_ALREADY_ACTIVE');
    }

    const url = await createCheckoutSession(auth.organization, plan, auth.user.email);
    res.json({ url });
  }),
);

billingRouter.post(
  '/mock-upgrade',
  requireOwner,
  validateBody(planKeySchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    if (req.body.planKey === auth.plan.key) {
      throw conflict('You are already on this plan.', 'PLAN_ALREADY_ACTIVE');
    }

    const result = await mockUpgrade({
      orgId: auth.organization.id,
      planKey: req.body.planKey,
      actorId: auth.user.id,
    });

    res.json({
      plan: planSummary(result.plan),
      subscription: serializeSubscription(result.subscription),
      invoiceNumber: result.invoiceNumber,
      mode: 'mock',
    });
  }),
);

export const billingWebhookHandler = asyncHandler(async (req, res) => {
  const signatureHeader = req.headers['stripe-signature'];
  const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
  await handleStripeWebhook(req.body as Buffer, signature);
  res.json({ received: true });
});

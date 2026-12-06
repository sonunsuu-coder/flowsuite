import Stripe from 'stripe';
import type { Plan, Subscription } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { assertPlanFitsUsage } from './usage.service.js';
import { AUDIT_ACTIONS, recordAudit } from './audit.service.js';
import { getPlanByKey } from './plan.service.js';

export const stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY) : null;

export function billingMode(): 'stripe' | 'mock' {
  return stripe ? 'stripe' : 'mock';
}

export async function changePlan(input: {
  orgId: string;
  planKey: string;
  actorId?: string | null;
  status?: Subscription['status'];
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
}): Promise<{ plan: Plan; subscription: Subscription }> {
  const plan = await getPlanByKey(input.planKey);
  const current = await prisma.subscription.findUnique({
    where: { orgId: input.orgId },
    include: { plan: true },
  });
  if (!current) throw notFound('Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');

  if (current.planId !== plan.id) {
    await assertPlanFitsUsage(input.orgId, plan);
  }

  const subscription = await prisma.subscription.update({
    where: { orgId: input.orgId },
    data: {
      planId: plan.id,
      status: input.status ?? 'ACTIVE',
      currentPeriodEnd:
        input.currentPeriodEnd !== undefined
          ? input.currentPeriodEnd
          : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      ...(input.stripeCustomerId !== undefined
        ? { stripeCustomerId: input.stripeCustomerId }
        : {}),
      ...(input.stripeSubscriptionId !== undefined
        ? { stripeSubscriptionId: input.stripeSubscriptionId }
        : {}),
      ...(input.cancelAtPeriodEnd !== undefined
        ? { cancelAtPeriodEnd: input.cancelAtPeriodEnd }
        : {}),
    },
  });

  await recordAudit({
    orgId: input.orgId,
    actorId: input.actorId ?? null,
    action: AUDIT_ACTIONS.PLAN_CHANGED,
    targetType: 'subscription',
    targetId: subscription.id,
    metadata: { from: current.plan.key, to: plan.key },
  });

  return { plan, subscription };
}

export async function createCheckoutSession(org: { id: string; name: string }, plan: Plan, ownerEmail: string) {
  if (!stripe) {
    throw badRequest(
      'Stripe is not configured. Billing is running in mock mode.',
      'STRIPE_NOT_CONFIGURED',
    );
  }
  if (plan.priceCents <= 0) {
    throw badRequest('The Free plan does not require checkout.', 'FREE_PLAN_NO_CHECKOUT');
  }

  const subscription = await prisma.subscription.findUnique({ where: { orgId: org.id } });
  if (!subscription) throw notFound('Subscription not found.', 'SUBSCRIPTION_NOT_FOUND');

  let customerId = subscription.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({
      name: org.name,
      email: ownerEmail,
      metadata: { orgId: org.id },
    });
    customerId = customer.id;
    await prisma.subscription.update({
      where: { orgId: org.id },
      data: { stripeCustomerId: customerId },
    });
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    client_reference_id: org.id,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: plan.currency.toLowerCase(),
          unit_amount: plan.priceCents,
          recurring: { interval: 'month' },
          product_data: { name: `FlowSuite ${plan.name}` },
        },
      },
    ],
    metadata: { orgId: org.id, planKey: plan.key },
    subscription_data: { metadata: { orgId: org.id, planKey: plan.key } },
    success_url: `${env.APP_URL}/billing?checkout=success`,
    cancel_url: `${env.APP_URL}/billing?checkout=cancelled`,
  });

  if (!session.url) {
    throw new AppError(502, 'STRIPE_ERROR', 'Stripe did not return a checkout URL.');
  }

  return session.url;
}

function mapStripeStatus(status: string): Subscription['status'] {
  switch (status) {
    case 'active':
      return 'ACTIVE';
    case 'trialing':
      return 'TRIALING';
    case 'past_due':
      return 'PAST_DUE';
    case 'canceled':
      return 'CANCELLED';
    default:
      return 'EXPIRED';
  }
}

function stripePeriodEnd(subscription: Stripe.Subscription): Date | null {
  const value = (subscription as unknown as { current_period_end?: number }).current_period_end;
  return typeof value === 'number' ? new Date(value * 1000) : null;
}

async function handlePlanEvent(
  orgId: string,
  planKey: string | undefined,
  status: Subscription['status'],
  options: {
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    currentPeriodEnd?: Date | null;
    cancelAtPeriodEnd?: boolean;
    source: string;
  },
): Promise<void> {
  const current = await prisma.subscription.findUnique({
    where: { orgId },
    include: { plan: true },
  });
  if (!current) return;

  const targetKey = planKey ?? current.plan.key;
  const targetPlan = await getPlanByKey(targetKey);

  if (current.planId !== targetPlan.id) {
    try {
      await assertPlanFitsUsage(orgId, targetPlan);
    } catch (error) {
      // A downgrade that no longer fits usage is refused; keep the current plan.
      if (error instanceof AppError) return;
      throw error;
    }
  }

  await prisma.subscription.update({
    where: { orgId },
    data: {
      planId: targetPlan.id,
      status,
      ...(options.stripeCustomerId !== undefined
        ? { stripeCustomerId: options.stripeCustomerId }
        : {}),
      ...(options.stripeSubscriptionId !== undefined
        ? { stripeSubscriptionId: options.stripeSubscriptionId }
        : {}),
      ...(options.currentPeriodEnd !== undefined
        ? { currentPeriodEnd: options.currentPeriodEnd }
        : {}),
      ...(options.cancelAtPeriodEnd !== undefined
        ? { cancelAtPeriodEnd: options.cancelAtPeriodEnd }
        : {}),
    },
  });

  await recordAudit({
    orgId,
    actorId: null,
    action: AUDIT_ACTIONS.SUBSCRIPTION_UPDATED,
    targetType: 'subscription',
    targetId: current.id,
    metadata: { from: current.plan.key, to: targetPlan.key, status, source: options.source },
  });
}

interface StripeInvoiceLike {
  id: string;
  number?: string | null;
  amount_paid?: number;
  amount_due?: number;
  currency?: string;
  status?: string | null;
  hosted_invoice_url?: string | null;
  subscription?: string | { id: string } | null;
  parent?: { subscription_details?: { subscription?: string | { id: string } } };
}

function invoiceSubscriptionId(invoice: StripeInvoiceLike): string | null {
  const direct = invoice.subscription;
  if (typeof direct === 'string') return direct;
  if (direct?.id) return direct.id;
  const nested = invoice.parent?.subscription_details?.subscription;
  if (typeof nested === 'string') return nested;
  if (nested?.id) return nested.id;
  return null;
}

async function recordStripeInvoice(orgId: string, invoice: StripeInvoiceLike): Promise<void> {
  const amount = invoice.amount_paid ?? invoice.amount_due ?? 0;
  await prisma.invoice.upsert({
    where: { stripeInvoiceId: invoice.id },
    create: {
      orgId,
      stripeInvoiceId: invoice.id,
      number: invoice.number ?? invoice.id,
      amountCents: amount,
      currency: (invoice.currency ?? 'inr').toUpperCase(),
      status: invoice.status ?? 'paid',
      hostedUrl: invoice.hosted_invoice_url ?? null,
    },
    update: {
      amountCents: amount,
      status: invoice.status ?? 'paid',
      hostedUrl: invoice.hosted_invoice_url ?? null,
    },
  });
}

export async function handleStripeWebhook(rawBody: Buffer, signature: string | undefined): Promise<void> {
  if (!stripe) {
    throw badRequest('Stripe is not configured.', 'STRIPE_NOT_CONFIGURED');
  }

  let event: Stripe.Event;
  if (env.STRIPE_WEBHOOK_SECRET) {
    if (!signature) throw badRequest('Missing Stripe signature.', 'STRIPE_SIGNATURE_MISSING');
    event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  } else if (!env.isProduction) {
    event = JSON.parse(rawBody.toString('utf8')) as Stripe.Event;
  } else {
    throw badRequest('Stripe webhook secret is not configured.', 'STRIPE_WEBHOOK_NOT_CONFIGURED');
  }

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      const orgId = session.metadata?.orgId;
      const planKey = session.metadata?.planKey;
      if (!orgId || !planKey) break;

      let currentPeriodEnd: Date | null = null;
      if (session.subscription && typeof session.subscription === 'string') {
        try {
          const sub = await stripe.subscriptions.retrieve(session.subscription);
          currentPeriodEnd = stripePeriodEnd(sub);
        } catch {
          currentPeriodEnd = null;
        }
      }

      await handlePlanEvent(orgId, planKey, 'ACTIVE', {
        stripeCustomerId: typeof session.customer === 'string' ? session.customer : null,
        stripeSubscriptionId:
          typeof session.subscription === 'string' ? session.subscription : null,
        currentPeriodEnd,
        cancelAtPeriodEnd: false,
        source: event.type,
      });
      break;
    }

    case 'customer.subscription.updated': {
      const stripeSub = event.data.object as Stripe.Subscription;
      const local = await prisma.subscription.findUnique({
        where: { stripeSubscriptionId: stripeSub.id },
      });
      if (!local) break;
      const planKey = (stripeSub.metadata?.planKey as string | undefined) ?? undefined;
      await handlePlanEvent(local.orgId, planKey, mapStripeStatus(stripeSub.status), {
        stripeCustomerId:
          typeof stripeSub.customer === 'string' ? stripeSub.customer : stripeSub.customer.id,
        stripeSubscriptionId: stripeSub.id,
        currentPeriodEnd: stripePeriodEnd(stripeSub),
        cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
        source: event.type,
      });
      break;
    }

    case 'customer.subscription.deleted': {
      const stripeSub = event.data.object as Stripe.Subscription;
      const local = await prisma.subscription.findUnique({
        where: { stripeSubscriptionId: stripeSub.id },
      });
      if (!local) break;
      await handlePlanEvent(local.orgId, 'free', 'EXPIRED', {
        currentPeriodEnd: new Date(),
        cancelAtPeriodEnd: false,
        source: event.type,
      });
      break;
    }

    case 'invoice.paid': {
      const invoice = event.data.object as unknown as StripeInvoiceLike;
      const subId = invoiceSubscriptionId(invoice);
      if (!subId) break;
      const local = await prisma.subscription.findUnique({ where: { stripeSubscriptionId: subId } });
      if (!local) break;
      await recordStripeInvoice(local.orgId, invoice);
      await prisma.subscription.update({
        where: { orgId: local.orgId },
        data: { status: 'ACTIVE' },
      });
      break;
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as unknown as StripeInvoiceLike;
      const subId = invoiceSubscriptionId(invoice);
      if (!subId) break;
      const local = await prisma.subscription.findUnique({ where: { stripeSubscriptionId: subId } });
      if (!local) break;
      await prisma.subscription.update({
        where: { orgId: local.orgId },
        data: { status: 'PAST_DUE' },
      });
      await recordAudit({
        orgId: local.orgId,
        actorId: null,
        action: AUDIT_ACTIONS.SUBSCRIPTION_UPDATED,
        targetType: 'subscription',
        targetId: local.id,
        metadata: { status: 'PAST_DUE', source: event.type },
      });
      break;
    }

    default:
      break;
  }
}

export async function mockUpgrade(input: {
  orgId: string;
  planKey: string;
  actorId: string;
}): Promise<{ plan: Plan; subscription: Subscription; invoiceNumber: string }> {
  if (stripe) {
    throw forbidden(
      'Mock billing is disabled because Stripe is configured.',
      'MOCK_BILLING_DISABLED',
    );
  }

  const plan = await getPlanByKey(input.planKey);
  if (!plan.isPublic) throw notFound('Plan not found.', 'PLAN_NOT_FOUND');

  const { plan: updatedPlan, subscription } = await changePlan({
    orgId: input.orgId,
    planKey: input.planKey,
    actorId: input.actorId,
    status: 'ACTIVE',
    currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    cancelAtPeriodEnd: false,
  });

  const invoiceNumber = `MOCK-${Date.now()}`;
  await prisma.invoice.create({
    data: {
      orgId: input.orgId,
      number: invoiceNumber,
      amountCents: plan.priceCents,
      currency: plan.currency,
      status: 'paid',
    },
  });

  return { plan: updatedPlan, subscription, invoiceNumber };
}

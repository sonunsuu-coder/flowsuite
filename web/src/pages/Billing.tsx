import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  CreditCard,
  ExternalLink,
  Info,
  Receipt,
  Sparkles,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../lib/auth';
import { api, errorMessage, refreshSession } from '../lib/api';
import type { BillingData, Plan } from '../lib/types';
import { formatCurrency, formatDate, formatDateTime } from '../lib/format';
import {
  Badge,
  Button,
  EmptyState,
  Modal,
  PageHeader,
  ProgressBar,
  Spinner,
  cn,
} from '../components/ui';
import { SubscriptionStatusBadge } from '../components/status-badges';

const planBlurbs: Record<string, string> = {
  free: 'For small teams getting started with structured work.',
  starter: 'For growing teams that need more seats and projects.',
  professional: 'For organizations that need analytics and room to scale.',
};

const planFeatures: Record<string, string[]> = {
  free: ['Up to 3 seats', 'Up to 3 active projects', '10,000 API requests / month'],
  starter: ['Up to 10 seats', 'Up to 25 active projects', '50,000 API requests / month'],
  professional: [
    'Up to 50 seats',
    'Unlimited active projects',
    '100,000 API requests / month',
    'Advanced analytics',
  ],
};

function limitLabel(limit: number | null): string {
  return limit === null ? 'Unlimited' : String(limit);
}

export function BillingPage() {
  const { session, setSession } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [pendingPlan, setPendingPlan] = useState<Plan | null>(null);
  const [confirmPlan, setConfirmPlan] = useState<Plan | null>(null);

  const billingQuery = useQuery({
    queryKey: ['billing'],
    queryFn: () => api.get<BillingData>('/billing'),
  });

  const checkoutMutation = useMutation({
    mutationFn: (planKey: string) => api.post<{ url: string }>('/billing/checkout', { planKey }),
    onSuccess: (data) => {
      if (data.url) window.location.href = data.url;
    },
    onError: (error) => {
      setPendingPlan(null);
      setConfirmPlan(null);
      toast.error(errorMessage(error));
    },
  });

  const mockMutation = useMutation({
    mutationFn: (planKey: string) =>
      api.post<{ plan: Plan; invoiceNumber: string }>('/billing/mock-upgrade', { planKey }),
    onSuccess: async (data) => {
      toast.success(`Plan updated to ${data.plan.name}. Invoice ${data.invoiceNumber} recorded.`);
      setPendingPlan(null);
      setConfirmPlan(null);
      const refreshed = await refreshSession();
      if (refreshed) setSession(refreshed);
      await queryClient.invalidateQueries();
    },
    onError: (error) => {
      setPendingPlan(null);
      setConfirmPlan(null);
      toast.error(errorMessage(error));
    },
  });

  useEffect(() => {
    const checkout = searchParams.get('checkout');
    if (!checkout) return;
    if (checkout === 'success') {
      toast.success('Checkout complete. Your plan will update once Stripe confirms the payment.');
      void refreshSession().then((refreshed) => {
        if (refreshed) setSession(refreshed);
      });
      void queryClient.invalidateQueries();
    } else if (checkout === 'cancelled') {
      toast.info('Checkout cancelled. Your plan was not changed.');
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, queryClient, setSession]);

  const data = billingQuery.data;
  const plans = useMemo(
    () => [...(data?.plans ?? [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [data],
  );

  const startChange = (plan: Plan) => {
    if (!data) return;
    if (plan.key === data.plan.key) return;
    setConfirmPlan(plan);
  };

  const confirmChange = () => {
    if (!data || !confirmPlan) return;
    setPendingPlan(confirmPlan);
    if (data.mode === 'stripe') {
      checkoutMutation.mutate(confirmPlan.key);
    } else {
      mockMutation.mutate(confirmPlan.key);
    }
  };

  if (billingQuery.isLoading || !data || !session) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const isOwner = session.role === 'OWNER';
  const currentPlan = data.plan;
  const isDowngrade = (plan: Plan) => (plan.sortOrder ?? 0) < (currentPlan.sortOrder ?? 0);

  return (
    <div>
      <PageHeader
        title="Billing & plan"
        description="Manage your subscription, plan limits, and invoices."
        actions={
          <Badge tone={data.mode === 'stripe' ? 'green' : 'amber'}>
            <CreditCard className="h-3 w-3" />
            {data.mode === 'stripe' ? 'Stripe test mode' : 'Mock billing mode'}
          </Badge>
        }
      />

      {data.mode === 'mock' ? (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-sm text-amber-800">
            Stripe keys are not configured. Upgrades use the built-in mock billing flow and generate
            a test invoice. No real payment is processed.
          </p>
        </div>
      ) : (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <p className="text-sm text-emerald-800">
            Billing runs against Stripe test mode. Use Stripe test cards — no real money moves.
          </p>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="card p-5 sm:p-6 xl:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">Current plan</h2>
                <Badge tone={data.plan.key === 'professional' ? 'violet' : 'brand'}>
                  {data.plan.name}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                {planBlurbs[data.plan.key] ?? 'Your workspace subscription.'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold tracking-tight text-slate-900">
                {data.plan.priceCents === 0
                  ? 'Free'
                  : formatCurrency(data.plan.priceCents, data.plan.currency)}
              </p>
              {data.plan.priceCents > 0 ? (
                <p className="text-[11px] text-slate-500">per month</p>
              ) : null}
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            <UsageTile
              label="Seats"
              used={data.usage.seats.used}
              limit={data.usage.seats.limit}
              percent={data.usage.seats.percent}
            />
            <UsageTile
              label="Projects"
              used={data.usage.projects.used}
              limit={data.usage.projects.limit}
              percent={data.usage.projects.percent}
            />
            <UsageTile
              label="API requests"
              used={data.usage.apiRequests.used}
              limit={data.usage.apiRequests.limit}
              percent={data.usage.apiRequests.percent}
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <SubscriptionStatusBadge status={data.subscription.status} />
              <span className="text-xs text-slate-500">
                {data.subscription.currentPeriodEnd
                  ? `Renews ${formatDate(data.subscription.currentPeriodEnd)}`
                  : 'No renewal date'}
                {data.subscription.cancelAtPeriodEnd ? ' · cancels at period end' : ''}
              </span>
            </div>
            {isOwner && currentPlan.key !== 'professional' ? (
              <a
                href="#plans"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                Compare plans
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">Usage this month</h2>
          <p className="mt-1 text-xs text-slate-500">
            Usage is metered per organization and resets on the first of each month.
          </p>
          <div className="mt-5 space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">API requests</span>
                <span className="text-slate-500">
                  {data.usage.apiRequests.used.toLocaleString()} /{' '}
                  {limitLabel(data.usage.apiRequests.limit)}
                </span>
              </div>
              <ProgressBar
                value={data.usage.apiRequests.used}
                max={data.usage.apiRequests.limit}
                className="mt-2"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">Active projects</span>
                <span className="text-slate-500">
                  {data.usage.projects.used} / {limitLabel(data.usage.projects.limit)}
                </span>
              </div>
              <ProgressBar
                value={data.usage.projects.used}
                max={data.usage.projects.limit}
                className="mt-2"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">Team seats</span>
                <span className="text-slate-500">
                  {data.usage.seats.used} / {limitLabel(data.usage.seats.limit)}
                </span>
              </div>
              <ProgressBar
                value={data.usage.seats.used}
                max={data.usage.seats.limit}
                className="mt-2"
              />
            </div>
          </div>
          <div className="mt-5 flex items-start gap-2 rounded-xl bg-brand-50/60 px-3.5 py-3">
            <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
            <p className="text-[11px] leading-relaxed text-brand-800">
              Limits are enforced on the server for seats, active projects, and monthly API
              requests.
            </p>
          </div>
        </section>
      </div>

      <section id="plans" className="mt-6 scroll-mt-24">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Plans</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Upgrade or downgrade at any time. Downgrades are blocked if current usage does not
              fit.
            </p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {plans.map((plan) => {
            const isCurrent = plan.key === currentPlan.key;
            const popular = plan.key === 'starter';
            return (
              <div
                key={plan.id}
                className={cn(
                  'card relative flex flex-col p-5',
                  isCurrent && 'ring-2 ring-brand-500',
                  popular && !isCurrent && 'border-brand-200',
                )}
              >
                {popular ? (
                  <span className="absolute -top-2.5 left-5 rounded-full bg-brand-600 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                    Most popular
                  </span>
                ) : null}
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">{plan.name}</h3>
                  {isCurrent ? <Badge tone="brand">Current</Badge> : null}
                </div>
                <p className="mt-1 text-xs text-slate-500">{planBlurbs[plan.key]}</p>

                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-bold tracking-tight text-slate-900">
                    {plan.priceCents === 0 ? 'Free' : formatCurrency(plan.priceCents, plan.currency)}
                  </span>
                  {plan.priceCents > 0 ? (
                    <span className="text-xs font-medium text-slate-500">/ month</span>
                  ) : null}
                </div>

                <ul className="mt-5 flex-1 space-y-2 text-xs text-slate-600">
                  {(planFeatures[plan.key] ?? []).map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      {feature}
                    </li>
                  ))}
                </ul>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  {isCurrent ? (
                    <Button variant="secondary" className="w-full" disabled>
                      Current plan
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      variant={popular ? 'primary' : 'secondary'}
                      disabled={!isOwner || mockMutation.isPending || checkoutMutation.isPending}
                      loading={
                        (mockMutation.isPending || checkoutMutation.isPending) &&
                        pendingPlan?.key === plan.key
                      }
                      onClick={() => startChange(plan)}
                    >
                      {isDowngrade(plan) ? 'Downgrade' : 'Upgrade'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {plan.key === 'free' && !isCurrent ? (
                    <p className="mt-2 text-center text-[10px] text-slate-400">
                      Downgrade takes effect immediately in this project.
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {!isOwner ? (
          <p className="mt-3 text-xs text-slate-500">
            Only the organization owner can change plans.
          </p>
        ) : null}
      </section>

      <section className="card mt-6 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Invoices</h2>
            <p className="text-xs text-slate-500">
              {data.mode === 'stripe'
                ? 'Paid and open invoices synced from Stripe webhooks.'
                : 'Test invoices generated by the mock billing flow.'}
            </p>
          </div>
          <Receipt className="h-5 w-5 text-slate-300" />
        </div>

        {data.invoices.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left">
              <thead className="table-head">
                <tr>
                  <th className="px-5 py-3">Invoice</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Amount</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.invoices.map((invoice) => (
                  <tr key={invoice.id} className="transition hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 text-[13px] font-semibold text-slate-800">
                      {invoice.number}
                    </td>
                    <td className="px-5 py-3.5 text-[11px] text-slate-500">
                      {formatDateTime(invoice.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-[13px] font-medium text-slate-800">
                      {formatCurrency(invoice.amountCents, invoice.currency)}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={invoice.status === 'paid' ? 'green' : 'amber'}>
                        {invoice.status.charAt(0).toUpperCase() + invoice.status.slice(1)}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end">
                        {invoice.hostedUrl ? (
                          <a
                            href={invoice.hostedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700"
                          >
                            View
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-300">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            className="m-5 border-0 bg-transparent"
            icon={<Receipt className="h-5 w-5" />}
            title="No invoices yet"
            description={
              data.mode === 'mock'
                ? 'Change plans to generate a mock invoice for testing.'
                : 'Invoices will appear after your first paid billing cycle.'
            }
          />
        )}
      </section>

      <section className="card mt-6 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Professional entitlements</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Advanced analytics, unlimited projects, and a 50-seat ceiling are unlocked on the
              Professional plan. Entitlements are checked server-side on every analytics request,
              not just hidden in the UI.
            </p>
          </div>
        </div>
      </section>

      <Modal
        open={Boolean(confirmPlan)}
        onClose={() => {
          if (mockMutation.isPending || checkoutMutation.isPending) return;
          setConfirmPlan(null);
        }}
        title={
          confirmPlan && (confirmPlan.sortOrder ?? 0) < (currentPlan.sortOrder ?? 0)
            ? `Downgrade to ${confirmPlan.name}?`
            : `Upgrade to ${confirmPlan?.name ?? 'this plan'}?`
        }
        description={
          data.mode === 'stripe'
            ? 'You will be taken to Stripe test checkout to complete the change.'
            : 'Mock billing applies the change immediately and records a test invoice.'
        }
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={mockMutation.isPending || checkoutMutation.isPending}
              onClick={() => setConfirmPlan(null)}
            >
              Cancel
            </Button>
            <Button loading={mockMutation.isPending || checkoutMutation.isPending} onClick={confirmChange}>
              {confirmPlan && (confirmPlan.sortOrder ?? 0) < (currentPlan.sortOrder ?? 0)
                ? 'Confirm downgrade'
                : 'Confirm upgrade'}
            </Button>
          </>
        }
      >
        {confirmPlan ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{confirmPlan.name}</p>
                <p className="text-[11px] text-slate-500">{planBlurbs[confirmPlan.key]}</p>
              </div>
              <p className="text-lg font-bold text-slate-900">
                {confirmPlan.priceCents === 0
                  ? 'Free'
                  : formatCurrency(confirmPlan.priceCents, confirmPlan.currency)}
              </p>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-600">
              {(planFeatures[confirmPlan.key] ?? []).map((feature) => (
                <li key={feature} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  {feature}
                </li>
              ))}
            </ul>
            {(confirmPlan.sortOrder ?? 0) < (currentPlan.sortOrder ?? 0) ? (
              <p className="rounded-xl bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-800">
                Downgrades are refused if your current seats, active projects, or usage exceed the
                new plan limits. Archive projects or remove members first.
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function UsageTile({
  label,
  used,
  limit,
  percent,
}: {
  label: string;
  used: number;
  limit: number | null;
  percent: number | null;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-3.5">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="text-xs font-bold text-slate-800">
          {used}
          <span className="font-medium text-slate-400"> / {limit === null ? '∞' : limit}</span>
        </p>
      </div>
      <ProgressBar value={used} max={limit} className="mt-2.5" />
      <p className="mt-2 text-[10px] text-slate-400">
        {percent === null ? 'Unlimited on this plan' : `${percent}% of plan limit`}
      </p>
    </div>
  );
}

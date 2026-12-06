import { useMemo } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Clock3,
  FolderKanban,
  Lock,
  PackageCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import type { AnalyticsData, DashboardData } from '../lib/types';
import {
  auditLabel,
  auditTone,
  dueLabel,
  formatDate,
  formatDateTime,
  planUsageLabel,
  relativeTime,
  taskStatusLabel,
} from '../lib/format';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  PageHeader,
  ProgressBar,
  Spinner,
  cn,
} from '../components/ui';
import { PriorityBadge, TaskStatusBadge } from '../components/status-badges';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardPage() {
  const { session } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get<DashboardData>('/dashboard'),
  });

  const analyticsQuery = useQuery({
    queryKey: ['analytics'],
    queryFn: () => api.get<AnalyticsData>('/dashboard/analytics'),
    enabled: Boolean(data?.advancedAnalytics) && session?.role !== 'MEMBER',
    retry: false,
  });

  const statusData = useMemo(
    () =>
      data?.taskBreakdown.map((item) => ({
        name: taskStatusLabel(item.status),
        value: item.count,
      })) ?? [],
    [data],
  );

  if (isLoading || !data || !session) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const firstName = session.user.name.split(' ')[0];
  const openTasks = data.counts.tasks - data.counts.tasksDone;
  const completion =
    data.counts.tasks === 0 ? 0 : Math.round((data.counts.tasksDone / data.counts.tasks) * 100);
  const canManagePlan = session.role === 'OWNER';

  return (
    <div>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={`Here's what's happening across ${session.organization.name} today.`}
        actions={
          <>
            <Link to="/projects">
              <Button variant="secondary">View projects</Button>
            </Link>
            {session.role !== 'MEMBER' ? (
              <Link to="/projects?new=1">
                <Button>
                  New project
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active projects"
          value={data.counts.activeProjects}
          detail={`${data.counts.members} team ${data.counts.members === 1 ? 'member' : 'members'}`}
          icon={<FolderKanban className="h-4.5 w-4.5" />}
          tone="brand"
          footer={
            <ProgressBar
              value={data.usage.projects.used}
              max={data.usage.projects.limit}
              tone={data.usage.projects.percent === 100 ? 'rose' : 'brand'}
            />
          }
        />
        <StatCard
          label="Open tasks"
          value={openTasks}
          detail={`${data.counts.tasksDone} completed · ${completion}% done`}
          icon={<CircleDashed className="h-4.5 w-4.5" />}
          tone="amber"
          footer={
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <Clock3 className="h-3.5 w-3.5" />
              {data.counts.tasksDueSoon} due in the next 7 days
            </div>
          }
        />
        <StatCard
          label="Customers"
          value={data.counts.customers}
          detail={session.role === 'MEMBER' ? 'Managed by admins' : 'Active accounts'}
          icon={<Users className="h-4.5 w-4.5" />}
          tone="green"
          footer={
            <Link
              to={session.role === 'MEMBER' ? '/projects' : '/customers'}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700"
            >
              {session.role === 'MEMBER' ? 'Browse projects' : 'Manage customers'}
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          }
        />
        <StatCard
          label="API requests"
          value={data.usage.apiRequests.used.toLocaleString()}
          detail={`of ${data.usage.apiRequests.limit?.toLocaleString() ?? '∞'} this month`}
          icon={<Zap className="h-4.5 w-4.5" />}
          tone="violet"
          footer={
            <ProgressBar
              value={data.usage.apiRequests.used}
              max={data.usage.apiRequests.limit}
              tone="brand"
            />
          }
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <section className="card p-5 sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Plan usage</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Limits enforced on every request by the API.
                </p>
              </div>
              <Badge tone={data.plan.key === 'professional' ? 'violet' : 'brand'}>
                {data.plan.name}
              </Badge>
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              <UsageBlock
                label="Seats"
                used={data.usage.seats.used}
                limit={data.usage.seats.limit}
                percent={data.usage.seats.percent}
                hint="Members in your organization"
              />
              <UsageBlock
                label="Projects"
                used={data.usage.projects.used}
                limit={data.usage.projects.limit}
                percent={data.usage.projects.percent}
                hint="Active projects"
              />
              <UsageBlock
                label="API requests"
                used={data.usage.apiRequests.used}
                limit={data.usage.apiRequests.limit}
                percent={data.usage.apiRequests.percent}
                hint="This calendar month"
              />
            </div>

            <div className="mt-6 flex flex-col gap-3 rounded-xl bg-slate-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-brand-600 shadow-sm">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    {data.plan.key === 'professional'
                      ? 'You are on the top plan'
                      : `Unlock more with Starter or Professional`}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {data.plan.key === 'professional'
                      ? 'Advanced analytics and unlimited projects are included.'
                      : `Current limits: ${planUsageLabel(data.usage.seats.used, data.usage.seats.limit)} seats, ${planUsageLabel(data.usage.projects.used, data.usage.projects.limit)} projects.`}
                  </p>
                </div>
              </div>
              {canManagePlan ? (
                <Link to="/billing">
                  <Button size="sm" variant="secondary">
                    Manage plan
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              ) : (
                <span className="text-[11px] font-medium text-slate-400">
                  Ask your owner to change plans
                </span>
              )}
            </div>
          </section>

          <section className="card mt-6 p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Recent projects</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {session.role === 'MEMBER'
                    ? 'Projects you are assigned to'
                    : 'Most recently updated work'}
                </p>
              </div>
              <Link
                to="/projects"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                All projects
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {data.recentProjects.length ? (
              <div className="divide-y divide-slate-100">
                {data.recentProjects.map((project) => (
                  <Link
                    key={project.id}
                    to={`/projects/${project.id}`}
                    className="group flex items-center gap-3 py-3.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 transition group-hover:bg-brand-50 group-hover:text-brand-600">
                      <FolderKanban className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-slate-800 group-hover:text-brand-700">
                          {project.name}
                        </p>
                        {project.status === 'ARCHIVED' ? <Badge tone="slate">Archived</Badge> : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {project.doneCount} of {project.taskCount} tasks complete
                        {project.dueDate ? ` · ${dueLabel(project.dueDate)}` : ''}
                      </p>
                    </div>
                    <div className="hidden w-40 sm:block">
                      <ProgressBar
                        value={project.doneCount}
                        max={Math.max(project.taskCount, 1)}
                        tone="green"
                      />
                    </div>
                    <div className="flex -space-x-1.5">
                      {project.members.slice(0, 3).map((member) => (
                        <Avatar key={member.id} name={member.name} size="xs" />
                      ))}
                      {project.members.length > 3 ? (
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[9px] font-semibold text-slate-500 ring-2 ring-white">
                          +{project.members.length - 3}
                        </span>
                      ) : null}
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<FolderKanban className="h-5 w-5" />}
                title="No projects yet"
                description={
                  session.role === 'MEMBER'
                    ? 'You have not been added to a project yet.'
                    : 'Create your first project to start tracking work.'
                }
                action={
                  session.role !== 'MEMBER' ? (
                    <Link to="/projects?new=1">
                      <Button size="sm">Create project</Button>
                    </Link>
                  ) : undefined
                }
              />
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="card p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">My tasks</h2>
                <p className="mt-0.5 text-xs text-slate-500">Assigned to you and still open</p>
              </div>
              <Badge tone="slate">{data.myTasks.length}</Badge>
            </div>

            {data.myTasks.length ? (
              <div className="space-y-2.5">
                {data.myTasks.map((task) => (
                  <Link
                    key={task.id}
                    to={`/projects/${task.projectId}`}
                    className="block rounded-xl border border-slate-200 px-3.5 py-3 transition hover:border-brand-200 hover:bg-brand-50/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-semibold leading-snug text-slate-800">
                        {task.title}
                      </p>
                      <PriorityBadge priority={task.priority} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">{dueLabel(task.dueDate)}</span>
                      <TaskStatusBadge status={task.status} />
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <PackageCheck className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-800">All clear</p>
                <p className="mt-1 text-xs text-slate-500">No open tasks assigned to you.</p>
              </div>
            )}
          </section>

          <section className="card p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Task breakdown</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {session.role === 'MEMBER' ? 'Your assigned work' : 'Across the organization'}
                </p>
              </div>
            </div>
            <div className="flex items-end gap-3">
              {statusData.map((item) => {
                const total = Math.max(1, data.counts.tasks);
                const height = Math.max(8, Math.round((item.value / total) * 110));
                const color =
                  item.name === 'Done'
                    ? 'bg-emerald-400'
                    : item.name === 'In progress'
                      ? 'bg-amber-400'
                      : 'bg-slate-300';
                return (
                  <div key={item.name} className="flex flex-1 flex-col items-center gap-2">
                    <span className="text-xs font-bold text-slate-700">{item.value}</span>
                    <div
                      className={cn('w-full rounded-t-lg transition-all', color)}
                      style={{ height }}
                    />
                    <span className="text-center text-[10px] font-medium text-slate-500">
                      {item.name}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              <span>{completion}% completion rate</span>
              <span>{data.counts.tasks} total tasks</span>
            </div>
          </section>
        </div>
      </div>

      {data.advancedAnalytics ? (
        <section className="card mt-6 p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">Advanced analytics</h2>
                <Badge tone="violet">
                  <Sparkles className="h-3 w-3" />
                  Professional
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Delivery trends and workload distribution across your organization.
              </p>
            </div>
          </div>

          {analyticsQuery.isLoading ? (
            <div className="flex h-48 items-center justify-center">
              <Spinner />
            </div>
          ) : analyticsQuery.data ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Tasks completed · last 6 weeks
                </h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analyticsQuery.data.throughput} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                      <defs>
                        <linearGradient id="throughput" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#6366f1" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                      />
                      <Area type="monotone" dataKey="completed" stroke="#4f46e5" strokeWidth={2} fill="url(#throughput)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Project progress
                </h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analyticsQuery.data.projectProgress}
                      layout="vertical"
                      margin={{ top: 4, right: 8, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={110}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                      <Bar dataKey="done" name="Done" stackId="a" fill="#34d399" radius={[0, 0, 0, 0]}>
                        {analyticsQuery.data.projectProgress.map((entry) => (
                          <Cell key={`done-${entry.name}`} />
                        ))}
                      </Bar>
                      <Bar dataKey="open" name="Open" stackId="a" fill="#e2e8f0" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-2">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Tasks by priority
                </h3>
                <div className="grid gap-3 sm:grid-cols-3">
                  {analyticsQuery.data.tasksByPriority.map((item) => (
                    <div
                      key={item.priority}
                      className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3"
                    >
                      <PriorityBadge priority={item.priority} />
                      <span className="text-lg font-bold text-slate-800">{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Analytics are temporarily unavailable.</p>
          )}
        </section>
      ) : session.role !== 'MEMBER' ? (
        <section className="card mt-6 overflow-hidden">
          <div className="flex flex-col items-start gap-5 bg-gradient-to-r from-ink-950 via-ink-900 to-brand-950 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-300">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">Advanced analytics</h2>
                <p className="mt-1 max-w-xl text-sm text-slate-400">
                  Unlock delivery trends, project progress, and priority breakdowns with the
                  Professional plan.
                </p>
              </div>
            </div>
            {canManagePlan ? (
              <Link to="/billing">
                <Button variant="secondary" size="sm" className="border-white/20 bg-white/10 text-white hover:bg-white/20">
                  Upgrade plan
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            ) : (
              <span className="text-xs font-medium text-slate-400">Owner access required</span>
            )}
          </div>
        </section>
      ) : null}

      {session.role !== 'MEMBER' && data.recentActivity.length ? (
        <section className="card mt-6 p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent activity</h2>
              <p className="mt-0.5 text-xs text-slate-500">Sensitive actions recorded in the audit log</p>
            </div>
            {session.role === 'OWNER' || session.role === 'ADMIN' ? (
              <Link
                to="/audit"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                View all
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>
          <div className="space-y-1">
            {data.recentActivity.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col gap-2 rounded-lg px-2 py-2.5 transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', auditTone(entry.action).split(' ')[0])} />
                  <div>
                    <p className="text-[13px] text-slate-700">
                      <span className="font-semibold text-slate-900">{auditLabel(entry.action)}</span>
                      {entry.actor ? (
                        <>
                          {' '}by <span className="font-medium">{entry.actor.name}</span>
                        </>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-slate-400">{formatDateTime(entry.createdAt)}</p>
                  </div>
                </div>
                <span className="text-[11px] text-slate-400">{relativeTime(entry.createdAt)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function StatCard({
  label,
  value,
  detail,
  icon,
  tone,
  footer,
}: {
  label: string;
  value: number | string;
  detail: string;
  icon: React.ReactNode;
  tone: 'brand' | 'amber' | 'green' | 'violet';
  footer?: React.ReactNode;
}) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600',
    amber: 'bg-amber-50 text-amber-600',
    green: 'bg-emerald-50 text-emerald-600',
    violet: 'bg-violet-50 text-violet-600',
  };
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
        </div>
        <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl', tones[tone])}>
          {icon}
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
      {footer ? <div className="mt-3.5">{footer}</div> : null}
    </div>
  );
}

function UsageBlock({
  label,
  used,
  limit,
  percent,
  hint,
}: {
  label: string;
  used: number;
  limit: number | null;
  percent: number | null;
  hint: string;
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
        {percent === null ? 'Unlimited on this plan' : `${percent}% used · ${hint}`}
      </p>
    </div>
  );
}

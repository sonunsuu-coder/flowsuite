import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  Filter,
  ScrollText,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AuditEntry, Member, Paginated } from '../lib/types';
import { auditLabel, auditTone, formatDateTime, relativeTime } from '../lib/format';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Spinner,
  cn,
} from '../components/ui';

const actionFilters = [
  { value: '', label: 'All actions' },
  { value: 'organization', label: 'Organization' },
  { value: 'member', label: 'Members' },
  { value: 'invite', label: 'Invitations' },
  { value: 'project', label: 'Projects' },
  { value: 'task', label: 'Tasks' },
  { value: 'customer', label: 'Customers' },
  { value: 'billing', label: 'Billing' },
  { value: 'auth', label: 'Authentication' },
];

export function AuditPage() {
  const [action, setAction] = useState('');
  const [actorId, setActorId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<{ members: Member[] }>('/organization/members'),
  });

  const params = new URLSearchParams({ page: String(page), pageSize: '25' });
  if (action) params.set('action', action);
  if (actorId) params.set('actorId', actorId);
  if (from) params.set('from', new Date(from).toISOString());
  if (to) params.set('to', new Date(`${to}T23:59:59`).toISOString());

  const auditQuery = useQuery({
    queryKey: ['audit', action, actorId, from, to, page],
    queryFn: () => api.get<Paginated<AuditEntry>>(`/audit-logs?${params.toString()}`),
  });

  const resetFilters = () => {
    setAction('');
    setActorId('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  const hasFilters = Boolean(action || actorId || from || to);
  const members = membersQuery.data?.members ?? [];

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Every sensitive action in your organization, captured with actor and metadata."
        actions={<Badge tone="brand"><ShieldCheck className="h-3 w-3" /> Admin only</Badge>}
      />

      <div className="card mb-5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="lg:w-48">
            <label className="label" htmlFor="audit-action">
              <span className="inline-flex items-center gap-1.5">
                <Filter className="h-3 w-3" />
                Action type
              </span>
            </label>
            <Select
              id="audit-action"
              value={action}
              onChange={(event) => {
                setAction(event.target.value);
                setPage(1);
              }}
            >
              {actionFilters.map((filter) => (
                <option key={filter.value} value={filter.value}>
                  {filter.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="lg:w-60">
            <label className="label" htmlFor="audit-actor">
              Actor
            </label>
            <Select
              id="audit-actor"
              value={actorId}
              onChange={(event) => {
                setActorId(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Anyone</option>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="label" htmlFor="audit-from">
              From
            </label>
            <Input
              id="audit-from"
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
          </div>

          <div>
            <label className="label" htmlFor="audit-to">
              To
            </label>
            <Input
              id="audit-to"
              type="date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </div>

          {hasFilters ? (
            <Button variant="secondary" onClick={resetFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {auditQuery.isLoading ? (
        <div className="flex h-64 items-center justify-center">
          <Spinner />
        </div>
      ) : auditQuery.data?.data.length ? (
        <>
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Activity</h2>
                <p className="text-xs text-slate-500">
                  {auditQuery.data.pagination.total} entries
                  {hasFilters ? ' matching your filters' : ' in this workspace'}
                </p>
              </div>
              <ScrollText className="h-5 w-5 text-slate-300" />
            </div>

            <div className="divide-y divide-slate-100">
              {auditQuery.data.data.map((entry) => {
                const isOpen = expanded === entry.id;
                return (
                  <div key={entry.id} className="transition hover:bg-slate-50/50">
                    <button
                      onClick={() => setExpanded(isOpen ? null : entry.id)}
                      className="flex w-full items-center gap-3 px-5 py-3.5 text-left"
                    >
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ring-1 ring-inset',
                          auditTone(entry.action),
                        )}
                      >
                        {entry.action.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="text-[13px] font-semibold text-slate-800">
                            {auditLabel(entry.action)}
                          </p>
                          <span className="font-mono text-[10px] text-slate-400">{entry.action}</span>
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          {entry.actor ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Avatar name={entry.actor.name} size="xs" className="h-4 w-4 text-[8px]" />
                              {entry.actor.name}
                            </span>
                          ) : (
                            <span>System</span>
                          )}
                          <span className="text-slate-300">·</span>
                          <span>
                            {entry.targetType}
                            {entry.targetId ? ` · ${entry.targetId.slice(-8)}` : ''}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span>{formatDateTime(entry.createdAt)}</span>
                        </p>
                      </div>
                      <span className="hidden text-[11px] text-slate-400 sm:block">
                        {relativeTime(entry.createdAt)}
                      </span>
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>
                    {isOpen ? (
                      <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Detail label="Entry ID" value={entry.id} mono />
                          <Detail label="Target ID" value={entry.targetId ?? 'None'} mono />
                          <Detail label="Target type" value={entry.targetType} />
                          <Detail
                            label="Actor email"
                            value={entry.actor?.email ?? 'System action'}
                          />
                        </div>
                        <div className="mt-3">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Metadata
                          </p>
                          <pre className="mt-1.5 overflow-x-auto rounded-xl bg-ink-950 px-4 py-3 text-[11px] leading-relaxed text-slate-300">
                            {JSON.stringify(entry.metadata ?? {}, null, 2)}
                          </pre>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {auditQuery.data.pagination.totalPages > 1 ? (
            <div className="mt-5 flex items-center justify-between text-xs text-slate-500">
              <span>
                Page {auditQuery.data.pagination.page} of {auditQuery.data.pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page === 1}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= auditQuery.data.pagination.totalPages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title={hasFilters ? 'No audit entries match' : 'No audit entries yet'}
          description={
            hasFilters
              ? 'Try a different action, actor, or date range.'
              : 'Sensitive actions like invites, role changes, and plan updates will appear here.'
          }
          action={
            hasFilters ? (
              <Button variant="secondary" onClick={resetFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={cn('mt-0.5 break-all text-xs text-slate-700', mono && 'font-mono')}>{value}</p>
    </div>
  );
}

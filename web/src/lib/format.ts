import { format, formatDistanceToNow, isPast, isToday, isTomorrow } from 'date-fns';
import type { Role, TaskPriority, TaskStatus } from './types';

export function formatCurrency(amountCents: number, currency = 'INR'): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: amountCents % 100 === 0 ? 0 : 2,
  }).format(amountCents / 100);
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  return format(date, 'd MMM yyyy');
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  return format(date, 'd MMM yyyy, h:mm a');
}

export function relativeTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  return formatDistanceToNow(date, { addSuffix: true });
}

export function dueLabel(value: string | null): string {
  if (!value) return 'No due date';
  const date = new Date(value);
  if (isToday(date)) return 'Due today';
  if (isTomorrow(date)) return 'Due tomorrow';
  if (isPast(date)) return `Overdue · ${format(date, 'd MMM')}`;
  return `Due ${format(date, 'd MMM')}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

const avatarColors = [
  'bg-indigo-100 text-indigo-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-700',
  'bg-rose-100 text-rose-700',
  'bg-sky-100 text-sky-700',
  'bg-violet-100 text-violet-700',
];

export function avatarColor(seed: string): string {
  const total = seed.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return avatarColors[total % avatarColors.length];
}

export function roleLabel(role: Role): string {
  return role.charAt(0) + role.slice(1).toLowerCase();
}

export const roleRank: Record<Role, number> = {
  OWNER: 4,
  ADMIN: 3,
  MANAGER: 2,
  MEMBER: 1,
};

export function taskStatusLabel(status: TaskStatus): string {
  return status === 'IN_PROGRESS' ? 'In progress' : status === 'TODO' ? 'To do' : 'Done';
}

export function priorityLabel(priority: TaskPriority): string {
  return priority.charAt(0) + priority.slice(1).toLowerCase();
}

export function planUsageLabel(used: number, limit: number | null): string {
  return limit === null ? `${used} / Unlimited` : `${used} / ${limit}`;
}

const auditLabels: Record<string, string> = {
  'organization.created': 'Organization created',
  'organization.updated': 'Organization updated',
  'member.invited': 'Member invited',
  'invite.accepted': 'Invitation accepted',
  'invite.revoked': 'Invitation revoked',
  'member.role_changed': 'Member role changed',
  'member.removed': 'Member removed',
  'project.created': 'Project created',
  'project.updated': 'Project updated',
  'project.archived': 'Project archived',
  'project.restored': 'Project restored',
  'project.members_updated': 'Project team updated',
  'task.created': 'Task created',
  'task.updated': 'Task updated',
  'task.deleted': 'Task deleted',
  'customer.created': 'Customer created',
  'customer.updated': 'Customer updated',
  'customer.archived': 'Customer archived',
  'customer.restored': 'Customer restored',
  'billing.plan_changed': 'Plan changed',
  'billing.subscription_updated': 'Subscription updated',
  'auth.password_reset': 'Password reset',
};

export function auditLabel(action: string): string {
  return auditLabels[action] ?? action;
}

export function auditTone(action: string): string {
  if (action.startsWith('billing')) return 'bg-violet-50 text-violet-700 ring-violet-200';
  if (action.startsWith('member') || action.startsWith('invite')) {
    return 'bg-sky-50 text-sky-700 ring-sky-200';
  }
  if (action.startsWith('project') || action.startsWith('task')) {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (action.startsWith('customer')) return 'bg-amber-50 text-amber-700 ring-amber-200';
  return 'bg-slate-100 text-slate-600 ring-slate-200';
}

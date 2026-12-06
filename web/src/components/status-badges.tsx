import { Badge } from './ui';
import type {
  CustomerStatus,
  ProjectStatus,
  Role,
  SubscriptionStatus,
  TaskPriority,
  TaskStatus,
} from '../lib/types';
import { priorityLabel, roleLabel, taskStatusLabel } from '../lib/format';

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const tone = status === 'DONE' ? 'green' : status === 'IN_PROGRESS' ? 'amber' : 'slate';
  return <Badge tone={tone}>{taskStatusLabel(status)}</Badge>;
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const tone = priority === 'HIGH' ? 'rose' : priority === 'MEDIUM' ? 'amber' : 'slate';
  return <Badge tone={tone}>{priorityLabel(priority)}</Badge>;
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return <Badge tone={status === 'ACTIVE' ? 'green' : 'slate'}>{status === 'ACTIVE' ? 'Active' : 'Archived'}</Badge>;
}

export function CustomerStatusBadge({ status }: { status: CustomerStatus }) {
  return (
    <Badge tone={status === 'ACTIVE' ? 'green' : 'slate'}>
      {status === 'ACTIVE' ? 'Active' : 'Archived'}
    </Badge>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  const tone = role === 'OWNER' ? 'violet' : role === 'ADMIN' ? 'sky' : role === 'MANAGER' ? 'brand' : 'slate';
  return <Badge tone={tone}>{roleLabel(role)}</Badge>;
}

export function SubscriptionStatusBadge({ status }: { status: SubscriptionStatus }) {
  const map: Record<SubscriptionStatus, { tone: 'green' | 'amber' | 'rose' | 'slate' | 'sky'; label: string }> = {
    ACTIVE: { tone: 'green', label: 'Active' },
    TRIALING: { tone: 'sky', label: 'Trialing' },
    PAST_DUE: { tone: 'amber', label: 'Past due' },
    CANCELLED: { tone: 'slate', label: 'Cancelled' },
    EXPIRED: { tone: 'rose', label: 'Expired' },
  };
  const item = map[status];
  return <Badge tone={item.tone}>{item.label}</Badge>;
}

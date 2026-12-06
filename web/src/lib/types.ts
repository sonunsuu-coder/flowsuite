export type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER';
export type ProjectStatus = 'ACTIVE' | 'ARCHIVED';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH';
export type CustomerStatus = 'ACTIVE' | 'ARCHIVED';
export type SubscriptionStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt?: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt?: string;
}

export interface Plan {
  id: string;
  key: string;
  name: string;
  priceCents: number;
  currency: string;
  seatLimit: number | null;
  projectLimit: number | null;
  apiRequestLimit: number;
  entitlements: string[];
  sortOrder?: number;
}

export interface Subscription {
  status: SubscriptionStatus;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  stripeCustomerId?: string | null;
}

export interface Session {
  accessToken: string;
  user: User;
  organization: Organization;
  role: Role;
  plan: Plan;
  subscription: Subscription;
}

export interface UsageMetric {
  used: number;
  limit: number | null;
  percent: number | null;
}

export interface Usage {
  seats: UsageMetric;
  projects: UsageMetric;
  apiRequests: UsageMetric;
}

export interface Member {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  joinedAt: string;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  createdAt: string;
}

export interface OrganizationOverview {
  organization: Organization;
  role: Role;
  plan: Plan;
  subscription: Subscription;
  usage: Usage;
  counts: { members: number; projects: number; customers: number };
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  taskCount: number;
  doneCount: number;
  memberCount: number;
  members: User[];
  createdBy: User;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  assignee: User | null;
  createdBy: User;
}

export interface Customer {
  id: string;
  name: string;
  email: string | null;
  company: string | null;
  phone: string | null;
  notes: string | null;
  status: CustomerStatus;
  createdAt: string;
  updatedAt: string;
  projects: Array<{ id: string; name: string; status: ProjectStatus }>;
}

export interface ProjectDetail extends ProjectSummary {
  tasks: Task[];
  customers: Customer[];
}

export interface TaskBreakdown {
  status: TaskStatus;
  count: number;
}

export interface AuditEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: User | null;
}

export interface DashboardData {
  plan: Plan;
  subscription: Subscription;
  usage: Usage;
  role: Role;
  advancedAnalytics: boolean;
  counts: {
    members: number;
    activeProjects: number;
    customers: number;
    tasks: number;
    tasksDone: number;
    tasksDueSoon: number;
  };
  taskBreakdown: TaskBreakdown[];
  recentProjects: ProjectSummary[];
  myTasks: Task[];
  recentActivity: AuditEntry[];
}

export interface AnalyticsData {
  tasksByStatus: TaskBreakdown[];
  tasksByPriority: Array<{ priority: TaskPriority; count: number }>;
  projectProgress: Array<{ name: string; done: number; open: number }>;
  throughput: Array<{ label: string; completed: number }>;
}

export interface Invoice {
  id: string;
  number: string;
  amountCents: number;
  currency: string;
  status: string;
  hostedUrl: string | null;
  createdAt: string;
}

export interface BillingData {
  plan: Plan;
  subscription: Subscription;
  plans: Plan[];
  invoices: Invoice[];
  usage: Usage;
  mode: 'stripe' | 'mock';
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  pagination: Pagination;
}

export interface InviteInfo {
  email: string;
  role: Role;
  organizationName: string;
  invitedBy: string;
  hasAccount: boolean;
  expiresAt: string;
}

export interface ApiErrorShape {
  error: { code: string; message: string; details?: unknown };
}

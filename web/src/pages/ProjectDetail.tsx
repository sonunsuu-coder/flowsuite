import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Archive,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../lib/auth';
import { api, errorMessage } from '../lib/api';
import type { Member, ProjectDetail, Task, TaskPriority, TaskStatus } from '../lib/types';
import {
  dueLabel,
  formatDate,
  formatDateTime,
  taskStatusLabel,
} from '../lib/format';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  ProgressBar,
  Select,
  Spinner,
  Textarea,
  cn,
} from '../components/ui';
import {
  PriorityBadge,
  ProjectStatusBadge,
  TaskStatusBadge,
} from '../components/status-badges';

const taskSchema = z.object({
  title: z.string().min(2, 'Task title must be at least 2 characters.'),
  description: z.string().max(4000).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  assigneeId: z.string().optional(),
  dueDate: z.string().optional(),
});

type TaskFormValues = z.infer<typeof taskSchema>;

const projectSchema = z.object({
  name: z.string().min(2, 'Project name must be at least 2 characters.'),
  description: z.string().max(2000).optional(),
  dueDate: z.string().optional(),
});

type ProjectFormValues = z.infer<typeof projectSchema>;

export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session } = useAuth();

  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [search, setSearch] = useState('');
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [confirmState, setConfirmState] = useState<
    | { type: 'archive' | 'restore'; title: string; description: string }
    | { type: 'delete-task'; task: Task }
    | { type: 'remove-member'; userId: string; name: string }
    | null
  >(null);

  const projectQuery = useQuery({
    queryKey: ['project', id],
    queryFn: () => api.get<{ project: ProjectDetail }>(`/projects/${id}`),
    enabled: Boolean(id),
  });

  const membersQuery = useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<{ members: Member[] }>('/organization/members'),
    enabled: Boolean(id),
  });

  const project = projectQuery.data?.project;
  const canManage = session?.role !== 'MEMBER';
  const isArchived = project?.status === 'ARCHIVED';

  const invalidateProject = () => {
    void queryClient.invalidateQueries({ queryKey: ['project', id] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['organization'] });
  };

  const taskMutation = useMutation({
    mutationFn: ({ taskId, data }: { taskId: string; data: Record<string, unknown> }) =>
      api.patch(`/tasks/${taskId}`, data),
    onSuccess: () => {
      toast.success('Task updated');
      invalidateProject();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (taskId: string) => api.delete(`/tasks/${taskId}`),
    onSuccess: () => {
      toast.success('Task deleted');
      setConfirmState(null);
      invalidateProject();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const archiveMutation = useMutation({
    mutationFn: (action: 'archive' | 'restore') => api.post(`/projects/${id}/${action}`),
    onSuccess: (_data, action) => {
      toast.success(action === 'archive' ? 'Project archived' : 'Project restored');
      setConfirmState(null);
      invalidateProject();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const addMembersMutation = useMutation({
    mutationFn: (userIds: string[]) => api.post(`/projects/${id}/members`, { userIds }),
    onSuccess: () => {
      toast.success('Team updated');
      setTeamModalOpen(false);
      setSelectedMembers([]);
      invalidateProject();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => api.delete(`/projects/${id}/members/${userId}`),
    onSuccess: () => {
      toast.success('Member removed from project');
      setConfirmState(null);
      invalidateProject();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const filteredTasks = useMemo(() => {
    if (!project) return [];
    const term = search.toLowerCase();
    return project.tasks.filter((task) => {
      const statusMatch = statusFilter === 'ALL' || task.status === statusFilter;
      const searchMatch =
        !term ||
        task.title.toLowerCase().includes(term) ||
        (task.assignee?.name.toLowerCase().includes(term) ?? false);
      return statusMatch && searchMatch;
    });
  }, [project, statusFilter, search]);

  if (projectQuery.isLoading) {
    return (
      <div className="flex h-72 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (!project || !session) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Project not found</h1>
        <p className="mt-1 text-sm text-slate-500">
          It may have been removed, or you do not have access to it.
        </p>
        <Link to="/projects" className="mt-5 inline-block">
          <Button variant="secondary">
            <ArrowLeft className="h-4 w-4" />
            Back to projects
          </Button>
        </Link>
      </div>
    );
  }

  const orgMembers = membersQuery.data?.members ?? [];
  const projectMemberIds = new Set(project.members.map((member) => member.id));
  const addableMembers = orgMembers.filter((member) => !projectMemberIds.has(member.userId));
  const openTasks = project.tasks.filter((task) => task.status !== 'DONE').length;
  const completedTasks = project.tasks.filter((task) => task.status === 'DONE').length;
  const overdue = project.tasks.filter(
    (task) => task.status !== 'DONE' && task.dueDate && new Date(task.dueDate) < new Date(),
  ).length;
  const progress = project.tasks.length
    ? Math.round((completedTasks / project.tasks.length) * 100)
    : 0;

  const handleStatusChange = (task: Task, status: TaskStatus) => {
    taskMutation.mutate({ taskId: task.id, data: { status } });
  };

  return (
    <div>
      <Link
        to="/projects"
        className="mb-5 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        All projects
      </Link>

      {isArchived ? (
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 text-sm text-slate-700">
            <Archive className="h-4 w-4" />
            This project is archived. Restore it to add new tasks.
          </div>
          {canManage ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setConfirmState({
                  type: 'restore',
                  title: 'Restore project?',
                  description: 'The project will become active and count toward your plan limit.',
                })
              }
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore project
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="card p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{project.name}</h1>
              <ProjectStatusBadge status={project.status} />
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-500">
              {project.description || 'No description has been added to this project.'}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" />
                {project.dueDate ? `Due ${formatDate(project.dueDate)}` : 'No due date'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" />
                {project.members.length} team members
              </span>
              <span>Created by {project.createdBy.name} on {formatDate(project.createdAt)}</span>
            </div>
          </div>

          {canManage ? (
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setProjectModalOpen(true)}>
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </Button>
              {isArchived ? (
                <Button
                  size="sm"
                  onClick={() =>
                    setConfirmState({
                      type: 'restore',
                      title: 'Restore project?',
                      description:
                        'The project will become active and count toward your plan limit.',
                    })
                  }
                >
                  Restore
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setConfirmState({
                      type: 'archive',
                      title: 'Archive this project?',
                      description:
                        'Archived projects are hidden from the active list and stop counting toward your plan limit.',
                    })
                  }
                >
                  <Archive className="h-3.5 w-3.5" />
                  Archive
                </Button>
              )}
            </div>
          ) : null}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-4">
          <ProjectStat label="Progress" value={`${progress}%`} detail={`${completedTasks}/${project.tasks.length} done`} />
          <ProjectStat label="Open tasks" value={openTasks} detail={`${overdue} overdue`} />
          <ProjectStat label="Team" value={project.members.length} detail="Assigned members" />
          <ProjectStat
            label="Last activity"
            value={formatDate(project.updatedAt)}
            detail="Project updated"
          />
        </div>
        <div className="mt-4">
          <ProgressBar value={completedTasks} max={Math.max(project.tasks.length, 1)} tone="green" />
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_320px]">
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Tasks</h2>
              <p className="text-xs text-slate-500">
                {project.tasks.length} total · {completedTasks} done
              </p>
            </div>
            {canManage && !isArchived ? (
              <Button size="sm" onClick={() => setTaskModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add task
              </Button>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search tasks…"
                className="h-9 pl-9 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(['ALL', 'TODO', 'IN_PROGRESS', 'DONE'] as const).map((value) => (
                <button
                  key={value}
                  onClick={() => setStatusFilter(value)}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[11px] font-semibold transition',
                    statusFilter === value
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800',
                  )}
                >
                  {value === 'ALL' ? 'All' : taskStatusLabel(value)}
                </button>
              ))}
            </div>
          </div>

          {filteredTasks.length ? (
            <div className="divide-y divide-slate-100">
              {filteredTasks.map((task) => {
                const canEditTask =
                  canManage || (task.assignee?.id === session.user.id && !isArchived);
                return (
                  <TaskRow
                    key={task.id}
                    task={task}
                    canManage={canManage && !isArchived}
                    canEdit={canEditTask && !isArchived}
                    onStatusChange={(status) => handleStatusChange(task, status)}
                    onEdit={() => setEditingTask(task)}
                    onDelete={() => setConfirmState({ type: 'delete-task', task })}
                    busy={taskMutation.isPending}
                  />
                );
              })}
            </div>
          ) : (
            <EmptyState
              className="m-5 border-0 bg-transparent"
              icon={<ClipboardList className="h-5 w-5" />}
              title={search || statusFilter !== 'ALL' ? 'No matching tasks' : 'No tasks yet'}
              description={
                search || statusFilter !== 'ALL'
                  ? 'Try a different filter or search term.'
                  : canManage
                    ? 'Add the first task and assign it to a teammate.'
                    : 'Tasks assigned to you will appear here.'
              }
              action={
                canManage && !isArchived && !search && statusFilter === 'ALL' ? (
                  <Button size="sm" onClick={() => setTaskModalOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    Add task
                  </Button>
                ) : undefined
              }
            />
          )}
        </section>

        <div className="space-y-6">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Project team</h2>
              {canManage && addableMembers.length ? (
                <button
                  onClick={() => setTeamModalOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add
                </button>
              ) : null}
            </div>
            <div className="space-y-2.5">
              {project.members.map((member) => (
                <div key={member.id} className="group flex items-center gap-2.5">
                  <Avatar name={member.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-800">{member.name}</p>
                    <p className="truncate text-[10px] text-slate-500">{member.email}</p>
                  </div>
                  {canManage && member.id !== session.user.id && !isArchived ? (
                    <button
                      onClick={() =>
                        setConfirmState({
                          type: 'remove-member',
                          userId: member.id,
                          name: member.name,
                        })
                      }
                      className="rounded-md p-1 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                      title="Remove from project"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          {project.customers.length ? (
            <section className="card p-5">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Linked customers</h2>
              <div className="space-y-2">
                {project.customers.map((customer) => (
                  <div
                    key={customer.id}
                    className="rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <p className="text-xs font-semibold text-slate-800">{customer.name}</p>
                    <p className="text-[10px] text-slate-500">
                      {customer.company || customer.email || 'Customer'}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="card p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Project details</h2>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Status</dt>
                <dd><ProjectStatusBadge status={project.status} /></dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Due date</dt>
                <dd className="font-medium text-slate-800">
                  {project.dueDate ? formatDate(project.dueDate) : 'None'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Created</dt>
                <dd className="font-medium text-slate-800">{formatDate(project.createdAt)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Last updated</dt>
                <dd className="font-medium text-slate-800">{formatDateTime(project.updatedAt)}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      <TaskFormModal
        open={taskModalOpen || Boolean(editingTask)}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
        }}
        projectId={project.id}
        task={editingTask}
        members={project.members}
        onSaved={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
          invalidateProject();
        }}
      />

      <ProjectFormModal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        project={project}
        onSaved={() => {
          setProjectModalOpen(false);
          invalidateProject();
        }}
      />

      <Modal
        open={teamModalOpen}
        onClose={() => {
          setTeamModalOpen(false);
          setSelectedMembers([]);
        }}
        title="Add team members"
        description="People added here can see the project and be assigned tasks."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setTeamModalOpen(false);
                setSelectedMembers([]);
              }}
            >
              Cancel
            </Button>
            <Button
              loading={addMembersMutation.isPending}
              disabled={!selectedMembers.length}
              onClick={() => addMembersMutation.mutate(selectedMembers)}
            >
              Add {selectedMembers.length ? `(${selectedMembers.length})` : ''}
            </Button>
          </>
        }
      >
        {addableMembers.length ? (
          <div className="space-y-2">
            {addableMembers.map((member) => {
              const checked = selectedMembers.includes(member.userId);
              return (
                <label
                  key={member.userId}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 transition',
                    checked ? 'border-brand-200 bg-brand-50/60' : 'border-slate-200 hover:bg-slate-50',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    checked={checked}
                    onChange={(event) =>
                      setSelectedMembers((current) =>
                        event.target.checked
                          ? [...current, member.userId]
                          : current.filter((id) => id !== member.userId),
                      )
                    }
                  />
                  <Avatar name={member.name} size="sm" />
                  <span>
                    <span className="block text-xs font-semibold text-slate-800">{member.name}</span>
                    <span className="block text-[10px] text-slate-500">{member.email}</span>
                  </span>
                </label>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-slate-500">Everyone in your organization is already on this project.</p>
        )}
      </Modal>

      <Modal
        open={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        size="sm"
        title={
          confirmState?.type === 'delete-task'
            ? 'Delete this task?'
            : confirmState?.type === 'remove-member'
              ? 'Remove this member?'
              : confirmState?.title ?? 'Confirm action'
        }
        description={
          confirmState?.type === 'delete-task'
            ? 'This permanently removes the task and its history. This cannot be undone.'
            : confirmState?.type === 'remove-member'
              ? 'They will lose access to this project through project membership. Assigned tasks remain.'
              : confirmState?.description
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmState(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={
                deleteTaskMutation.isPending ||
                removeMemberMutation.isPending ||
                archiveMutation.isPending
              }
              onClick={() => {
                if (!confirmState) return;
                if (confirmState.type === 'delete-task') {
                  deleteTaskMutation.mutate(confirmState.task.id);
                } else if (confirmState.type === 'remove-member') {
                  removeMemberMutation.mutate(confirmState.userId);
                } else {
                  archiveMutation.mutate(confirmState.type);
                }
              }}
            >
              {confirmState?.type === 'delete-task'
                ? 'Delete task'
                : confirmState?.type === 'remove-member'
                  ? 'Remove member'
                  : confirmState?.type === 'archive'
                    ? 'Archive project'
                    : 'Restore project'}
            </Button>
          </>
        }
      >
        {confirmState?.type === 'delete-task' ? (
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{confirmState.task.title}</span> will be
            permanently deleted.
          </p>
        ) : confirmState?.type === 'remove-member' ? (
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{confirmState.name}</span> will be
            removed from the project team.
          </p>
        ) : null}
      </Modal>
    </div>
  );
}

function ProjectStat({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
      <p className="text-[10px] text-slate-500">{detail}</p>
    </div>
  );
}

function TaskRow({
  task,
  canManage,
  canEdit,
  onStatusChange,
  onEdit,
  onDelete,
  busy,
}: {
  task: Task;
  canManage: boolean;
  canEdit: boolean;
  onStatusChange: (status: TaskStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const overdue = task.status !== 'DONE' && task.dueDate && new Date(task.dueDate) < new Date();
  return (
    <div className="group flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/60 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p
            className={cn(
              'text-[13px] font-semibold text-slate-800',
              task.status === 'DONE' && 'text-slate-400 line-through',
            )}
          >
            {task.title}
          </p>
          <PriorityBadge priority={task.priority} />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          <span className={cn('inline-flex items-center gap-1', overdue && 'font-semibold text-rose-600')}>
            <Clock3 className="h-3 w-3" />
            {dueLabel(task.dueDate)}
          </span>
          {task.assignee ? (
            <span className="inline-flex items-center gap-1">
              <Avatar name={task.assignee.name} size="xs" className="h-4 w-4 text-[8px]" />
              {task.assignee.name}
            </span>
          ) : (
            <span className="text-slate-400">Unassigned</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {canEdit ? (
          <select
            value={task.status}
            disabled={busy}
            onChange={(event) => onStatusChange(event.target.value as TaskStatus)}
            className={cn(
              'h-8 rounded-lg border-0 py-0 pl-2.5 pr-7 text-[11px] font-semibold ring-1 ring-inset focus:ring-2 focus:ring-brand-500',
              task.status === 'DONE'
                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                : task.status === 'IN_PROGRESS'
                  ? 'bg-amber-50 text-amber-700 ring-amber-200'
                  : 'bg-slate-100 text-slate-600 ring-slate-200',
            )}
          >
            <option value="TODO">To do</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="DONE">Done</option>
          </select>
        ) : (
          <TaskStatusBadge status={task.status} />
        )}

        {canManage ? (
          <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
            <button
              onClick={onEdit}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="Edit task"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={onDelete}
              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              title="Delete task"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TaskFormModal({
  open,
  onClose,
  projectId,
  task,
  members,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  task: Task | null;
  members: Array<{ id: string; name: string; email: string }>;
  onSaved: () => void;
}) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<TaskFormValues>({
    resolver: zodResolver(taskSchema),
    defaultValues: { priority: 'MEDIUM' },
  });

  useEffect(() => {
    if (!open) return;
    if (task) {
      reset({
        title: task.title,
        description: task.description ?? '',
        priority: task.priority,
        assigneeId: task.assignee?.id ?? '',
        dueDate: task.dueDate ? task.dueDate.slice(0, 10) : '',
      });
    } else {
      reset({ title: '', description: '', priority: 'MEDIUM', assigneeId: '', dueDate: '' });
    }
  }, [open, task, reset]);

  const mutation = useMutation({
    mutationFn: (values: TaskFormValues) => {
      const payload = {
        title: values.title,
        description: values.description || null,
        priority: values.priority,
        assigneeId: values.assigneeId || null,
        dueDate: values.dueDate ? new Date(values.dueDate).toISOString() : null,
      };
      return task
        ? api.patch(`/tasks/${task.id}`, payload)
        : api.post(`/projects/${projectId}/tasks`, payload);
    },
    onSuccess: () => {
      toast.success(task ? 'Task updated' : 'Task created');
      onSaved();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? 'Edit task' : 'Add task'}
      description={task ? 'Update the details for this task.' : 'Create a task and assign it to a teammate.'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="task-form"
            loading={isSubmitting || mutation.isPending}
          >
            {task ? 'Save changes' : 'Create task'}
          </Button>
        </>
      }
    >
      <form
        id="task-form"
        className="space-y-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <Field label="Task title" htmlFor="task-title" error={errors.title?.message} required>
          <Input id="task-title" placeholder="Finalize homepage wireframes" {...register('title')} />
        </Field>

        <Field label="Description" htmlFor="task-description" error={errors.description?.message}>
          <Textarea
            id="task-description"
            placeholder="Add any context or acceptance criteria…"
            {...register('description')}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Priority" htmlFor="task-priority" error={errors.priority?.message}>
            <Select id="task-priority" {...register('priority')}>
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
            </Select>
          </Field>
          <Field label="Due date" htmlFor="task-due">
            <Input id="task-due" type="date" {...register('dueDate')} />
          </Field>
        </div>

        <Field label="Assignee" htmlFor="task-assignee" error={errors.assigneeId?.message}>
          <Select id="task-assignee" {...register('assigneeId')}>
            <option value="">Unassigned</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name} ({member.email})
              </option>
            ))}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}

function ProjectFormModal({
  open,
  onClose,
  project,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  project: ProjectDetail;
  onSaved: () => void;
}) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProjectFormValues>({ resolver: zodResolver(projectSchema) });

  useEffect(() => {
    if (!open) return;
    reset({
      name: project.name,
      description: project.description ?? '',
      dueDate: project.dueDate ? project.dueDate.slice(0, 10) : '',
    });
  }, [open, project, reset]);

  const mutation = useMutation({
    mutationFn: (values: ProjectFormValues) =>
      api.patch(`/projects/${project.id}`, {
        name: values.name,
        description: values.description || null,
        dueDate: values.dueDate ? new Date(values.dueDate).toISOString() : null,
      }),
    onSuccess: () => {
      toast.success('Project updated');
      onSaved();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit project"
      description="Update the project name, description, or due date."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="project-form" loading={isSubmitting || mutation.isPending}>
            Save changes
          </Button>
        </>
      }
    >
      <form
        id="project-form"
        className="space-y-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <Field label="Project name" htmlFor="edit-project-name" error={errors.name?.message} required>
          <Input id="edit-project-name" {...register('name')} />
        </Field>
        <Field label="Description" htmlFor="edit-project-description">
          <Textarea id="edit-project-description" {...register('description')} />
        </Field>
        <Field label="Due date" htmlFor="edit-project-due">
          <Input id="edit-project-due" type="date" {...register('dueDate')} />
        </Field>
      </form>
    </Modal>
  );
}

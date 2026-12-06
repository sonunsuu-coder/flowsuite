import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Archive,
  ArrowRight,
  CalendarDays,
  FolderKanban,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../lib/auth';
import { api, errorMessage } from '../lib/api';
import type {
  Member,
  OrganizationOverview,
  Paginated,
  ProjectSummary,
} from '../lib/types';
import { dueLabel, formatDate } from '../lib/format';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  Select,
  Spinner,
  Textarea,
  cn,
} from '../components/ui';
import { ProjectStatusBadge } from '../components/status-badges';

const createSchema = z.object({
  name: z.string().min(2, 'Project name must be at least 2 characters.'),
  description: z.string().max(2000).optional(),
  dueDate: z.string().optional(),
});

type CreateValues = z.infer<typeof createSchema>;

export function ProjectsPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [confirmProject, setConfirmProject] = useState<{
    project: ProjectSummary;
    action: 'archive' | 'restore';
  } | null>(null);

  const canManage = session?.role !== 'MEMBER';

  const projectsQuery = useQuery({
    queryKey: ['projects', status, search, page],
    queryFn: () =>
      api.get<Paginated<ProjectSummary>>(
        `/projects?page=${page}&pageSize=12&status=${status}&search=${encodeURIComponent(search)}`,
      ),
  });

  const organizationQuery = useQuery({
    queryKey: ['organization'],
    queryFn: () => api.get<OrganizationOverview>('/organization'),
  });

  const membersQuery = useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<{ members: Member[] }>('/organization/members'),
  });

  const projectLimit = organizationQuery.data?.usage.projects.limit ?? null;
  const projectsUsed = organizationQuery.data?.usage.projects.used ?? 0;
  const atLimit = projectLimit !== null && projectsUsed >= projectLimit;

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateValues>({ resolver: zodResolver(createSchema) });

  const createMutation = useMutation({
    mutationFn: (values: CreateValues) =>
      api.post<{ project: ProjectSummary }>('/projects', {
        name: values.name,
        description: values.description || null,
        dueDate: values.dueDate ? new Date(values.dueDate).toISOString() : null,
        memberIds: selectedMembers,
      }),
    onSuccess: () => {
      toast.success('Project created');
      setCreateOpen(false);
      reset();
      setSelectedMembers([]);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['organization'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const statusMutation = useMutation({
    mutationFn: ({ project, action }: { project: ProjectSummary; action: 'archive' | 'restore' }) =>
      api.post(`/projects/${project.id}/${action}`),
    onSuccess: (_data, variables) => {
      toast.success(variables.action === 'archive' ? 'Project archived' : 'Project restored');
      setConfirmProject(null);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['organization'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const members = membersQuery.data?.members ?? [];
  const selectedMemberObjects = useMemo(
    () => members.filter((member) => selectedMembers.includes(member.userId)),
    [members, selectedMembers],
  );

  return (
    <div>
      <PageHeader
        title="Projects"
        description={
          session?.role === 'MEMBER'
            ? 'Projects you are assigned to across your organization.'
            : 'Plan, track, and ship work across your organization.'
        }
        actions={
          canManage ? (
            <Button
              onClick={() => {
                if (atLimit) {
                  toast.error('Your plan project limit has been reached. Upgrade to add more.');
                  return;
                }
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              New project
            </Button>
          ) : undefined
        }
      />

      {atLimit && canManage ? (
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 text-amber-600" />
            <p className="text-sm text-amber-800">
              You have reached your plan limit of{' '}
              <span className="font-semibold">{projectLimit} active projects</span>. Archive a
              project or upgrade to create more.
            </p>
          </div>
          {session?.role === 'OWNER' ? (
            <Link to="/billing">
              <Button size="sm" variant="secondary">
                Upgrade plan
              </Button>
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Search projects…"
            className="pl-10"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="flex rounded-xl border border-slate-200 bg-white p-1">
          {(['ACTIVE', 'ARCHIVED', 'ALL'] as const).map((value) => (
            <button
              key={value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                status === value
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800',
              )}
            >
              {value === 'ACTIVE' ? 'Active' : value === 'ARCHIVED' ? 'Archived' : 'All'}
            </button>
          ))}
        </div>
      </div>

      {projectsQuery.isLoading ? (
        <div className="flex h-64 items-center justify-center">
          <Spinner />
        </div>
      ) : projectsQuery.data?.data.length ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projectsQuery.data.data.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                canManage={canManage}
                onAction={(action) => setConfirmProject({ project, action })}
              />
            ))}
          </div>

          {projectsQuery.data.pagination.totalPages > 1 ? (
            <div className="mt-6 flex items-center justify-between text-xs text-slate-500">
              <span>
                Showing {(projectsQuery.data.pagination.page - 1) * projectsQuery.data.pagination.pageSize + 1}–
                {Math.min(
                  projectsQuery.data.pagination.page * projectsQuery.data.pagination.pageSize,
                  projectsQuery.data.pagination.total,
                )}{' '}
                of {projectsQuery.data.pagination.total}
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
                  disabled={page >= projectsQuery.data.pagination.totalPages}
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
          icon={<FolderKanban className="h-5 w-5" />}
          title={search ? 'No projects match your search' : 'No projects yet'}
          description={
            search
              ? 'Try a different search term or status filter.'
              : canManage
                ? 'Create a project to organize tasks, assign work, and track progress.'
                : 'You have not been added to any projects yet. Ask a manager to add you.'
          }
          action={
            canManage && !search ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                Create project
              </Button>
            ) : undefined
          }
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          reset();
          setSelectedMembers([]);
        }}
        title="Create project"
        description="Projects are scoped to your organization and count toward your plan limit."
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setCreateOpen(false);
                reset();
                setSelectedMembers([]);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-project-form"
              loading={isSubmitting || createMutation.isPending}
            >
              Create project
            </Button>
          </>
        }
      >
        <form
          id="create-project-form"
          onSubmit={handleSubmit((values) => createMutation.mutate(values))}
          className="space-y-4"
        >
          <Field label="Project name" htmlFor="project-name" error={errors.name?.message} required>
            <Input id="project-name" placeholder="Website redesign" {...register('name')} />
          </Field>

          <Field label="Description" htmlFor="project-description" error={errors.description?.message}>
            <Textarea
              id="project-description"
              placeholder="What is this project about?"
              {...register('description')}
            />
          </Field>

          <Field label="Due date" htmlFor="project-due" hint="Optional">
            <Input id="project-due" type="date" {...register('dueDate')} />
          </Field>

          <div>
            <p className="label">Team members</p>
            <p className="mb-3 text-xs text-slate-500">
              You are added automatically. Members only see projects they belong to.
            </p>
            {membersQuery.isLoading ? (
              <Spinner className="h-4 w-4" />
            ) : (
              <div className="grid max-h-52 gap-2 overflow-y-auto rounded-xl border border-slate-200 p-2 sm:grid-cols-2">
                {members.map((member) => {
                  const checked = selectedMembers.includes(member.userId);
                  return (
                    <label
                      key={member.userId}
                      className={cn(
                        'flex cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2 transition',
                        checked
                          ? 'border-brand-200 bg-brand-50/60'
                          : 'border-transparent hover:bg-slate-50',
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
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-slate-800">
                          {member.name}
                        </span>
                        <span className="block truncate text-[10px] text-slate-500">
                          {member.email}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {selectedMemberObjects.length ? (
              <p className="mt-2 text-xs text-slate-500">
                {selectedMemberObjects.length} selected
              </p>
            ) : null}
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(confirmProject)}
        onClose={() => setConfirmProject(null)}
        title={
          confirmProject?.action === 'archive' ? 'Archive this project?' : 'Restore this project?'
        }
        description={
          confirmProject?.action === 'archive'
            ? 'Archived projects are hidden from the active list and stop counting toward your plan limit. Tasks and history are kept.'
            : 'Restoring makes the project active again and counts toward your plan limit.'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmProject(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmProject?.action === 'archive' ? 'danger' : 'primary'}
              loading={statusMutation.isPending}
              onClick={() =>
                confirmProject &&
                statusMutation.mutate({
                  project: confirmProject.project,
                  action: confirmProject.action,
                })
              }
            >
              {confirmProject?.action === 'archive' ? 'Archive project' : 'Restore project'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-slate-900">{confirmProject?.project.name}</span>
          {confirmProject?.action === 'archive'
            ? ' will be moved to the archive.'
            : ' will return to your active projects.'}
        </p>
      </Modal>
    </div>
  );
}

function ProjectCard({
  project,
  canManage,
  onAction,
}: {
  project: ProjectSummary;
  canManage: boolean;
  onAction: (action: 'archive' | 'restore') => void;
}) {
  const progress = project.taskCount ? Math.round((project.doneCount / project.taskCount) * 100) : 0;
  return (
    <div
      className={cn(
        'card group flex flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-pop',
        project.status === 'ARCHIVED' && 'opacity-75',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <FolderKanban className="h-5 w-5" />
        </div>
        <div className="flex items-center gap-1.5">
          <ProjectStatusBadge status={project.status} />
          {canManage ? (
            <button
              onClick={() => onAction(project.status === 'ARCHIVED' ? 'restore' : 'archive')}
              className="rounded-lg p-1.5 text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100"
              title={project.status === 'ARCHIVED' ? 'Restore project' : 'Archive project'}
            >
              {project.status === 'ARCHIVED' ? (
                <RotateCcw className="h-4 w-4" />
              ) : (
                <Archive className="h-4 w-4" />
              )}
            </button>
          ) : null}
        </div>
      </div>

      <Link to={`/projects/${project.id}`} className="mt-4 block">
        <h3 className="line-clamp-1 text-[15px] font-semibold text-slate-900 transition group-hover:text-brand-700">
          {project.name}
        </h3>
        <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-slate-500">
          {project.description || 'No description yet.'}
        </p>
      </Link>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            {project.doneCount} of {project.taskCount} tasks
          </span>
          <span className="font-semibold text-slate-700">{progress}%</span>
        </div>
        <ProgressBar value={project.doneCount} max={Math.max(project.taskCount, 1)} tone="green" />
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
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
        <div className="flex items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="h-3.5 w-3.5" />
            {project.dueDate ? formatDate(project.dueDate) : 'No due date'}
          </span>
          <Link
            to={`/projects/${project.id}`}
            className="inline-flex items-center gap-0.5 font-semibold text-brand-600 hover:text-brand-700"
          >
            Open
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    </div>
  );
}

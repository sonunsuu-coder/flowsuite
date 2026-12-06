import type { Prisma } from '@prisma/client';

export const publicUserSelect = {
  id: true,
  name: true,
  email: true,
} satisfies Prisma.UserSelect;

export const taskInclude = {
  assignee: { select: publicUserSelect },
  createdBy: { select: publicUserSelect },
} satisfies Prisma.TaskInclude;

export type TaskWithRelations = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

export function serializeTask(task: TaskWithRelations) {
  return {
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    assignee: task.assignee,
    createdBy: task.createdBy,
  };
}

export const projectListInclude = {
  createdBy: { select: publicUserSelect },
  members: { include: { user: { select: publicUserSelect } } },
  tasks: { select: { status: true } },
} satisfies Prisma.ProjectInclude;

export type ProjectWithListRelations = Prisma.ProjectGetPayload<{
  include: typeof projectListInclude;
}>;

export function serializeProjectSummary(project: ProjectWithListRelations) {
  const doneCount = project.tasks.filter((task) => task.status === 'DONE').length;
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    dueDate: project.dueDate,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    archivedAt: project.archivedAt,
    taskCount: project.tasks.length,
    doneCount,
    memberCount: project.members.length,
    members: project.members.map((member) => member.user),
    createdBy: project.createdBy,
  };
}

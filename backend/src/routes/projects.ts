import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/index.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { id as makeId, nowIso } from '../lib/ids.js';
import { requireAuth, getAuth, type AuthedRequest } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { canAddDependency } from '../services/dependencies.js';

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);

export const TASK_STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const CYCLE_TYPES = ['sprint', 'milestone'] as const;
export const CYCLE_STATUSES = ['planned', 'active', 'completed'] as const;
export const RELATION_TYPES = ['blocks', 'relates_to', 'duplicates'] as const;

const createProjectSchema = z.object({
  keyPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,7}$/, 'Key prefix must be 2–8 uppercase letters/digits starting with a letter'),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
});

const patchProjectSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(['active', 'archived']).optional(),
}).refine((v) => v.name !== undefined || v.description !== undefined || v.status !== undefined, {
  message: 'At least one field must be provided',
});

const createCycleSchema = z.object({
  type: z.enum(CYCLE_TYPES),
  name: z.string().trim().min(2).max(160),
  goal: z.string().trim().max(1000).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
});

const patchCycleSchema = z.object({
  status: z.enum(CYCLE_STATUSES).optional(),
  name: z.string().trim().min(2).max(160).optional(),
  goal: z.string().trim().max(1000).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(240),
  description: z.string().trim().max(5000).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  cycleId: z.string().trim().min(1).nullable().optional(),
  parentTaskId: z.string().trim().min(1).nullable().optional(),
  sourceTicketId: z.string().trim().min(1).nullable().optional(),
  assigneeId: z.string().trim().min(1).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  estimatedMinutes: z.number().int().min(0).max(100000).optional(),
  loggedMinutes: z.number().int().min(0).max(100000).optional(),
});

const patchTaskSchema = z.object({
  title: z.string().trim().min(2).max(240).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  cycleId: z.string().trim().min(1).nullable().optional(),
  assigneeId: z.string().trim().min(1).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  estimatedMinutes: z.number().int().min(0).max(100000).optional(),
  loggedMinutes: z.number().int().min(0).max(100000).optional(),
  position: z.number().int().min(0).optional(),
});

const bulkUpdateSchema = z.object({
  taskIds: z.array(z.string().trim().min(1)).min(1).max(100),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assigneeId: z.string().trim().min(1).nullable().optional(),
  cycleId: z.string().trim().min(1).nullable().optional(),
});

const dependencySchema = z.object({
  dependsOnTaskId: z.string().trim().min(1),
  relationType: z.enum(RELATION_TYPES).optional().default('blocks'),
});

const convertTicketSchema = z.object({
  projectId: z.string().trim().min(1),
  cycleId: z.string().trim().min(1).nullable().optional(),
});

function formatTask(row: any, taskMap?: Map<string, any>) {
  const blockedBy: { taskId: string; code: string; title: string; status: string; relationType: string }[] = [];
  const blocks: { taskId: string; code: string; title: string; status: string; relationType: string }[] = [];

  for (const dep of row.dependsOn || []) {
    const target = dep.dependsOnTask || taskMap?.get(dep.dependsOnTaskId);
    if (target) {
      blockedBy.push({
        taskId: target.id,
        code: target.code,
        title: target.title,
        status: target.status,
        relationType: dep.relationType,
      });
    }
  }
  for (const dep of row.blocking || []) {
    const target = dep.task || taskMap?.get(dep.taskId);
    if (target) {
      blocks.push({
        taskId: target.id,
        code: target.code,
        title: target.title,
        status: target.status,
        relationType: dep.relationType,
      });
    }
  }

  return {
    id: row.id,
    projectId: row.projectId,
    cycleId: row.cycleId ?? null,
    parentTaskId: row.parentTaskId ?? null,
    sourceTicketId: row.sourceTicketId ?? null,
    sourceTicketNumber: row.sourceTicket?.ticketNumber ?? null,
    sourceTicketStatus: row.sourceTicket?.status ?? null,
    code: row.code,
    title: row.title,
    description: row.description ?? '',
    status: row.status,
    priority: row.priority,
    assigneeId: row.assigneeId ?? null,
    assigneeName: row.assignee?.name ?? null,
    cycleName: row.cycle?.name ?? null,
    startDate: row.startDate ?? null,
    dueDate: row.dueDate ?? null,
    estimatedMinutes: row.estimatedMinutes ?? 0,
    loggedMinutes: row.loggedMinutes ?? 0,
    position: row.position ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    blockedBy,
    blocks,
    blockedByCodes: blockedBy.filter((b) => b.relationType === 'blocks' && b.status !== 'done').map((b) => b.code),
    blocksCodes: blocks.filter((b) => b.relationType === 'blocks').map((b) => b.code),
  };
}

// List projects
projectsRouter.get('/projects', requirePermission('task:read'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const projects = await prisma.project.findMany({
    where: { tenantId },
    include: {
      tasks: { select: { status: true } },
      cycles: { where: { status: 'active' }, take: 1, select: { id: true, name: true, type: true, targetDate: true } },
    },
    orderBy: { updatedAt: 'desc' },
  });

  const items = projects.map((p: any) => {
    const totalTasks = p.tasks.length;
    const doneTasks = p.tasks.filter((t: any) => t.status === 'done').length;
    return {
      id: p.id,
      keyPrefix: p.keyPrefix,
      name: p.name,
      description: p.description ?? '',
      status: p.status,
      totalTasks,
      doneTasks,
      activeCycle: p.cycles[0] ?? null,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  });

  res.json({ items });
}));

// Create project
projectsRouter.post('/projects', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid project data', details: parsed.error.flatten() } });
  }

  const existing = await prisma.project.findFirst({
    where: { tenantId, keyPrefix: parsed.data.keyPrefix },
    select: { id: true },
  });
  if (existing) throw conflict(`Project key "${parsed.data.keyPrefix}" already exists`);

  const now = nowIso();
  const project = await prisma.project.create({
    data: {
      id: makeId('prj'),
      tenantId,
      keyPrefix: parsed.data.keyPrefix,
      name: parsed.data.name,
      description: parsed.data.description || null,
      status: 'active',
      nextSeq: 1,
      createdAt: now,
      updatedAt: now,
    },
  });

  res.status(201).json({ item: project });
}));

// Update / archive project
projectsRouter.patch('/projects/:projectId', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const project = await prisma.project.findFirst({ where: { id: req.params.projectId, tenantId } });
  if (!project) throw notFound('Project not found');

  const parsed = patchProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid project update', details: parsed.error.flatten() } });
  }

  const data: any = { updatedAt: nowIso() };
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.description !== undefined) data.description = parsed.data.description;
  if (parsed.data.status !== undefined) data.status = parsed.data.status;

  const updated = await prisma.project.update({ where: { id: project.id }, data });
  res.json({ item: updated });
}));

// Delete project
projectsRouter.delete('/projects/:projectId', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const project = await prisma.project.findFirst({ where: { id: req.params.projectId, tenantId }, select: { id: true } });
  if (!project) throw notFound('Project not found');
  await prisma.project.delete({ where: { id: project.id } });
  res.json({ ok: true });
}));

// Board / List / Graph payload
projectsRouter.get('/projects/:projectId/board', requirePermission('task:read'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const project = await prisma.project.findFirst({
    where: { id: req.params.projectId, tenantId },
    include: {
      cycles: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!project) throw notFound('Project not found');

  const cycleId = typeof req.query.cycleId === 'string' && req.query.cycleId ? req.query.cycleId : undefined;
  const where: any = { tenantId, projectId: project.id };
  if (cycleId === 'none') where.cycleId = null;
  else if (cycleId) where.cycleId = cycleId;

  const [rawTasks, agents, allDeps] = await Promise.all([
    prisma.task.findMany({
      where,
      include: {
        assignee: { select: { id: true, name: true } },
        cycle: { select: { id: true, name: true, type: true } },
        sourceTicket: { select: { id: true, ticketNumber: true, status: true } },
        dependsOn: { include: { dependsOnTask: { select: { id: true, code: true, title: true, status: true } } } },
        blocking: { include: { task: { select: { id: true, code: true, title: true, status: true } } } },
      },
      orderBy: [{ position: 'asc' }, { updatedAt: 'desc' }],
    }),
    prisma.user.findMany({
      where: { tenantId },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: 'asc' },
    }),
    prisma.taskDependency.findMany({
      where: { tenantId, projectId: project.id, relationType: 'blocks' },
      select: { taskId: true, dependsOnTaskId: true },
    }),
  ]);

  const tasks = rawTasks.map((t: any) => formatTask(t));
  const taskIds = new Set(tasks.map((t: any) => t.id));
  const graphEdges = allDeps
    .filter((d: any) => taskIds.has(d.taskId) && taskIds.has(d.dependsOnTaskId))
    .map((d: any) => ({ fromId: d.dependsOnTaskId, toId: d.taskId }));

  // Cycle completion rollups
  const allProjectTasks = cycleId
    ? await prisma.task.findMany({ where: { tenantId, projectId: project.id }, select: { cycleId: true, status: true } })
    : rawTasks;

  const cycles = (project.cycles || []).map((c: any) => {
    const cTasks = allProjectTasks.filter((t: any) => t.cycleId === c.id);
    const done = cTasks.filter((t: any) => t.status === 'done').length;
    return {
      ...c,
      totalTasks: cTasks.length,
      doneTasks: done,
      progressPct: cTasks.length > 0 ? Math.round((done / cTasks.length) * 100) : 0,
    };
  });

  res.json({
    project: {
      id: project.id,
      keyPrefix: project.keyPrefix,
      name: project.name,
      description: project.description ?? '',
      status: project.status,
    },
    cycles,
    tasks,
    graphEdges,
    agents,
  });
}));

// Create sprint / milestone
projectsRouter.post('/projects/:projectId/cycles', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const project = await prisma.project.findFirst({ where: { id: req.params.projectId, tenantId }, select: { id: true } });
  if (!project) throw notFound('Project not found');

  const parsed = createCycleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid cycle data', details: parsed.error.flatten() } });
  }

  const now = nowIso();
  const cycle = await prisma.cycle.create({
    data: {
      id: makeId('cyc'),
      tenantId,
      projectId: project.id,
      type: parsed.data.type,
      name: parsed.data.name,
      goal: parsed.data.goal || null,
      startDate: parsed.data.startDate || null,
      targetDate: parsed.data.targetDate || null,
      status: 'planned',
      createdAt: now,
      updatedAt: now,
    },
  });

  res.status(201).json({ item: cycle });
}));

// Update cycle (activate sprint / complete milestone)
projectsRouter.patch('/cycles/:cycleId', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const cycle = await prisma.cycle.findFirst({ where: { id: req.params.cycleId, tenantId } });
  if (!cycle) throw notFound('Cycle not found');

  const parsed = patchCycleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid cycle update', details: parsed.error.flatten() } });
  }

  const data: any = { updatedAt: nowIso() };
  if (parsed.data.status !== undefined) data.status = parsed.data.status;
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.goal !== undefined) data.goal = parsed.data.goal;
  if (parsed.data.startDate !== undefined) data.startDate = parsed.data.startDate;
  if (parsed.data.targetDate !== undefined) data.targetDate = parsed.data.targetDate;

  const updated = await prisma.cycle.update({ where: { id: cycle.id }, data });
  res.json({ item: updated });
}));

// Create task inside project
async function createProjectTask(tenantId: string, projectId: string, input: z.infer<typeof createTaskSchema>) {
  const project = await prisma.project.findFirst({ where: { id: projectId, tenantId } });
  if (!project) throw notFound('Project not found');

  if (input.cycleId) {
    const cycle = await prisma.cycle.findFirst({ where: { id: input.cycleId, tenantId, projectId }, select: { id: true } });
    if (!cycle) throw badRequest('Cycle not found in this project');
  }
  if (input.assigneeId) {
    const user = await prisma.user.findFirst({ where: { id: input.assigneeId, tenantId }, select: { id: true } });
    if (!user) throw badRequest('Assignee not found in this workspace');
  }
  if (input.sourceTicketId) {
    const ticket = await prisma.ticket.findFirst({ where: { id: input.sourceTicketId, tenantId }, select: { id: true } });
    if (!ticket) throw badRequest('Source ticket not found in this workspace');
  }

  const now = nowIso();
  const updatedProject = await prisma.project.update({
    where: { id: project.id },
    data: { nextSeq: { increment: 1 }, updatedAt: now },
    select: { nextSeq: true, keyPrefix: true },
  });
  const seq = updatedProject.nextSeq - 1;
  const code = `${updatedProject.keyPrefix}-${seq}`;

  const task = await prisma.task.create({
    data: {
      id: makeId('tsk'),
      tenantId,
      projectId: project.id,
      cycleId: input.cycleId ?? null,
      parentTaskId: input.parentTaskId ?? null,
      sourceTicketId: input.sourceTicketId ?? null,
      code,
      seq,
      title: input.title,
      description: input.description || null,
      status: input.status ?? 'backlog',
      priority: input.priority ?? 'medium',
      assigneeId: input.assigneeId ?? null,
      startDate: input.startDate ?? null,
      dueDate: input.dueDate ?? null,
      estimatedMinutes: input.estimatedMinutes ?? 0,
      loggedMinutes: input.loggedMinutes ?? 0,
      position: seq,
      createdAt: now,
      updatedAt: now,
    },
    include: {
      assignee: { select: { id: true, name: true } },
      cycle: { select: { id: true, name: true, type: true } },
      sourceTicket: { select: { id: true, ticketNumber: true, status: true } },
      dependsOn: { include: { dependsOnTask: { select: { id: true, code: true, title: true, status: true } } } },
      blocking: { include: { task: { select: { id: true, code: true, title: true, status: true } } } },
    },
  });

  return formatTask(task);
}

projectsRouter.post('/projects/:projectId/tasks', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid task data', details: parsed.error.flatten() } });
  }
  const item = await createProjectTask(tenantId, req.params.projectId, parsed.data);
  res.status(201).json({ item });
}));

// Update task
projectsRouter.patch('/tasks/:taskId', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const task = await prisma.task.findFirst({ where: { id: req.params.taskId, tenantId } });
  if (!task) throw notFound('Task not found');

  const parsed = patchTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid task update', details: parsed.error.flatten() } });
  }

  const data: any = { updatedAt: nowIso() };
  if (parsed.data.title !== undefined) data.title = parsed.data.title;
  if (parsed.data.description !== undefined) data.description = parsed.data.description;
  if (parsed.data.status !== undefined) data.status = parsed.data.status;
  if (parsed.data.priority !== undefined) data.priority = parsed.data.priority;
  if (parsed.data.cycleId !== undefined) data.cycleId = parsed.data.cycleId;
  if (parsed.data.assigneeId !== undefined) data.assigneeId = parsed.data.assigneeId;
  if (parsed.data.startDate !== undefined) data.startDate = parsed.data.startDate;
  if (parsed.data.dueDate !== undefined) data.dueDate = parsed.data.dueDate;
  if (parsed.data.estimatedMinutes !== undefined) data.estimatedMinutes = parsed.data.estimatedMinutes;
  if (parsed.data.loggedMinutes !== undefined) data.loggedMinutes = parsed.data.loggedMinutes;
  if (parsed.data.position !== undefined) data.position = parsed.data.position;

  await prisma.task.update({ where: { id: task.id }, data });
  const updated = await prisma.task.findFirst({
    where: { id: task.id, tenantId },
    include: {
      assignee: { select: { id: true, name: true } },
      cycle: { select: { id: true, name: true, type: true } },
      sourceTicket: { select: { id: true, ticketNumber: true, status: true } },
      dependsOn: { include: { dependsOnTask: { select: { id: true, code: true, title: true, status: true } } } },
      blocking: { include: { task: { select: { id: true, code: true, title: true, status: true } } } },
    },
  });

  const formatted = formatTask(updated);
  const warnings: string[] = [];
  if (parsed.data.status === 'done' && formatted.blockedByCodes.length > 0) {
    warnings.push(`Completed while still blocked by: ${formatted.blockedByCodes.join(', ')}`);
  }

  res.json({ item: formatted, warnings });
}));

// Delete task
projectsRouter.delete('/tasks/:taskId', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const task = await prisma.task.findFirst({ where: { id: req.params.taskId, tenantId }, select: { id: true } });
  if (!task) throw notFound('Task not found');
  await prisma.task.delete({ where: { id: task.id } });
  res.json({ ok: true });
}));

// Bulk update tasks
projectsRouter.post('/tasks/bulk-update', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const parsed = bulkUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid bulk update', details: parsed.error.flatten() } });
  }
  const data: any = { updatedAt: nowIso() };
  if (parsed.data.status !== undefined) data.status = parsed.data.status;
  if (parsed.data.priority !== undefined) data.priority = parsed.data.priority;
  if (parsed.data.assigneeId !== undefined) data.assigneeId = parsed.data.assigneeId;
  if (parsed.data.cycleId !== undefined) data.cycleId = parsed.data.cycleId;

  const result = await prisma.task.updateMany({
    where: { tenantId, id: { in: parsed.data.taskIds } },
    data,
  });
  res.json({ updatedCount: result.count });
}));

// Add task dependency (with DAG cycle check)
projectsRouter.post('/tasks/:taskId/dependencies', requirePermission('task:dependency_write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const parsed = dependencySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid dependency', details: parsed.error.flatten() } });
  }

  const task = await prisma.task.findFirst({ where: { id: req.params.taskId, tenantId } });
  if (!task) throw notFound('Task not found');

  const blocker = await prisma.task.findFirst({
    where: { id: parsed.data.dependsOnTaskId, tenantId, projectId: task.projectId },
  });
  if (!blocker) throw badRequest('Dependency task not found in this project');

  const check = await canAddDependency(
    tenantId,
    task.projectId,
    task.id,
    blocker.id,
    parsed.data.relationType
  );
  if (!check.allowed) {
    return res.status(409).json({ error: { code: 'dependency_cycle', message: check.reason || 'Invalid dependency' } });
  }

  const existing = await prisma.taskDependency.findFirst({
    where: {
      taskId: task.id,
      dependsOnTaskId: blocker.id,
      relationType: parsed.data.relationType,
    },
  });
  if (existing) throw conflict('Dependency already exists');

  const dep = await prisma.taskDependency.create({
    data: {
      id: makeId('tdep'),
      tenantId,
      projectId: task.projectId,
      taskId: task.id,
      dependsOnTaskId: blocker.id,
      relationType: parsed.data.relationType,
      createdAt: nowIso(),
    },
  });

  res.status(201).json({ item: dep });
}));

// Remove task dependency
projectsRouter.delete('/tasks/:taskId/dependencies/:dependsOnTaskId', requirePermission('task:dependency_write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const deleted = await prisma.taskDependency.deleteMany({
    where: {
      tenantId,
      taskId: req.params.taskId,
      dependsOnTaskId: req.params.dependsOnTaskId,
    },
  });
  if (deleted.count === 0) throw notFound('Dependency not found');
  res.json({ ok: true });
}));

// Ticket-to-Task bridge
projectsRouter.post(
  '/tickets/:ticketId/convert-to-task',
  requirePermission('ticket:write'),
  requirePermission('task:write'),
  asyncHandler(async (req: AuthedRequest, res: any) => {
    const { tenantId } = getAuth(req);
    const parsed = convertTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid conversion payload', details: parsed.error.flatten() } });
    }

    const ticket = await prisma.ticket.findFirst({ where: { id: req.params.ticketId, tenantId } });
    if (!ticket) throw notFound('Ticket not found');

    const priorityMap: Record<string, (typeof TASK_PRIORITIES)[number]> = {
      Low: 'low',
      Medium: 'medium',
      High: 'high',
      Urgent: 'urgent',
    };

    const item = await createProjectTask(tenantId, parsed.data.projectId, {
      title: `[${ticket.ticketNumber}] ${ticket.subject}`,
      description: ticket.description,
      status: ticket.status === 'In Progress' ? 'in_progress' : ticket.status === 'Resolved' || ticket.status === 'Closed' ? 'done' : 'todo',
      priority: priorityMap[ticket.priority] ?? 'medium',
      cycleId: parsed.data.cycleId ?? null,
      sourceTicketId: ticket.id,
      assigneeId: ticket.assignedTo ?? null,
      dueDate: ticket.dueDate ?? null,
      estimatedMinutes: ticket.estimatedMinutes ?? 0,
      loggedMinutes: ticket.completionMinutes ?? 0,
    });

    res.status(201).json({ item });
  })
);

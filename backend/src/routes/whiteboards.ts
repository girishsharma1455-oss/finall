import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import { id as makeId, nowIso } from '../lib/ids.js';
import { requireAuth, getAuth, type AuthedRequest } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { canAddDependency } from '../services/dependencies.js';

export const whiteboardsRouter = Router();
whiteboardsRouter.use(requireAuth);

const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);

const TEMPLATES = ['blank', 'retro', 'journey', 'architecture'] as const;
const NODE_TYPES = ['sticky', 'text', 'shape', 'ellipse', 'diamond', 'line', 'frame', 'connector', 'live_task_embed', 'draw', 'image', 'embed'] as const;

const createBoardSchema = z.object({
  title: z.string().trim().min(2).max(160),
  projectId: z.string().trim().min(1).nullable().optional(),
  template: z.enum(TEMPLATES).optional().default('blank'),
});

const nodeInputSchema = z.object({
  id: z.string().trim().min(1).max(80),
  type: z.enum(NODE_TYPES),
  frameId: z.string().trim().min(1).nullable().optional(),
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().min(20).max(4000),
  h: z.number().finite().min(20).max(4000),
  zIndex: z.number().int().optional().default(0),
  rotation: z.number().finite().optional().default(0),
  content: z.record(z.unknown()).optional().default({}),
  style: z.record(z.unknown()).optional().default({}),
  connector: z.record(z.unknown()).nullable().optional(),
  linkedEntityType: z.string().nullable().optional(),
  linkedEntityId: z.string().nullable().optional(),
  syncMode: z.enum(['live', 'snapshot', 'reference_only']).optional().default('live'),
});

const saveStateSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  nodes: z.array(nodeInputSchema).max(500),
});

const convertSchema = z.object({
  mode: z.enum(['single', 'batch', 'frame_parent']).default('single'),
  projectId: z.string().trim().min(1),
  cycleId: z.string().trim().min(1).nullable().optional(),
  status: z.enum(['backlog', 'todo', 'in_progress', 'review', 'done']).optional().default('todo'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional().default('medium'),
  assigneeId: z.string().trim().min(1).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  nodeIds: z.array(z.string().trim().min(1)).min(1).max(50),
  dependencyEdges: z
    .array(
      z.object({
        fromNodeId: z.string().trim().min(1),
        toNodeId: z.string().trim().min(1),
        relationType: z.enum(['blocks', 'relates_to', 'duplicates']).optional().default('blocks'),
      })
    )
    .optional()
    .default([]),
  keepLiveEmbed: z.boolean().optional().default(true),
});

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildTemplateNodes(template: (typeof TEMPLATES)[number], boardId: string, tenantId: string, now: string) {
  const mk = (
    type: (typeof NODE_TYPES)[number],
    x: number,
    y: number,
    w: number,
    h: number,
    content: Record<string, unknown>,
    style: Record<string, unknown>,
    zIndex = 1,
    frameId: string | null = null,
    connector: Record<string, unknown> | null = null,
    customId?: string
  ) => ({
    id: customId || makeId('wn'),
    boardId,
    tenantId,
    type,
    frameId,
    x,
    y,
    w,
    h,
    zIndex,
    rotation: 0,
    contentJson: JSON.stringify(content),
    styleJson: JSON.stringify(style),
    connectorJson: connector ? JSON.stringify(connector) : null,
    linkedEntityType: null,
    linkedEntityId: null,
    syncMode: 'live',
    boardVersion: 1,
    updatedAt: now,
  });

  if (template === 'retro') {
    const f1 = makeId('wn');
    const f2 = makeId('wn');
    const f3 = makeId('wn');
    return [
      mk('frame', 80, 80, 320, 420, { text: 'Went Well' }, { fill: 'rgba(34,197,94,0.06)', stroke: 'rgba(34,197,94,0.35)' }, 0, null, null, f1),
      mk('frame', 440, 80, 320, 420, { text: 'To Improve' }, { fill: 'rgba(245,158,11,0.06)', stroke: 'rgba(245,158,11,0.35)' }, 0, null, null, f2),
      mk('frame', 800, 80, 320, 420, { text: 'Action Items' }, { fill: 'rgba(139,92,246,0.07)', stroke: 'rgba(139,92,246,0.4)' }, 0, null, null, f3),
      mk('sticky', 110, 140, 260, 120, { text: 'Shipped dark UI ahead of schedule' }, { fill: '#112a22', stroke: '#22c55e' }, 2, f1),
      mk('sticky', 470, 140, 260, 120, { text: 'Need faster review turnaround' }, { fill: '#2b2211', stroke: '#f59e0b' }, 2, f2),
      mk('sticky', 830, 140, 260, 120, { text: 'Add automated E2E checks for docs' }, { fill: '#1e1b4b', stroke: '#8b5cf6' }, 2, f3),
    ];
  }

  if (template === 'journey') {
    const stages = ['Discover', 'Sign Up', 'Onboard', 'Activate', 'Retain'];
    const nodes: any[] = [];
    stages.forEach((stage, i) => {
      const x = 60 + i * 260;
      const fid = makeId('wn');
      nodes.push(mk('frame', x, 80, 230, 380, { text: stage }, { fill: 'rgba(6,182,212,0.05)', stroke: 'rgba(6,182,212,0.3)' }, 0, null, null, fid));
      nodes.push(mk('sticky', x + 20, 140, 190, 96, { text: `${stage} step` }, { fill: '#132433', stroke: '#06b6d4' }, 2, fid));
      nodes.push(mk('sticky', x + 20, 260, 190, 96, { text: 'Opportunity / fix' }, { fill: '#1e1b4b', stroke: '#8b5cf6' }, 2, fid));
    });
    return nodes;
  }

  if (template === 'architecture') {
    const nClient = makeId('wn');
    const nApi = makeId('wn');
    const nDb = makeId('wn');
    return [
      mk('frame', 60, 60, 940, 340, { text: 'System Architecture' }, { fill: 'rgba(148,163,184,0.04)', stroke: '#263244' }, 0),
      mk('shape', 110, 170, 180, 96, { text: 'Web Client\n(Next.js)' }, { fill: '#161f2e', stroke: '#06b6d4' }, 2, null, null, nClient),
      mk('shape', 410, 170, 180, 96, { text: 'API Gateway\n(Express + RBAC)' }, { fill: '#1e1b4b', stroke: '#8b5cf6' }, 2, null, null, nApi),
      mk('shape', 710, 170, 180, 96, { text: 'Database\n(Prisma)' }, { fill: '#112a22', stroke: '#22c55e' }, 2, null, null, nDb),
      mk('connector', 290, 218, 120, 20, { text: 'REST' }, { stroke: '#8b5cf6' }, 1, null, { fromNodeId: nClient, toNodeId: nApi }),
      mk('connector', 590, 218, 120, 20, { text: 'SQL' }, { stroke: '#22c55e' }, 1, null, { fromNodeId: nApi, toNodeId: nDb }),
    ];
  }

  return [];
}

function serializeNode(row: any, taskMap?: Map<string, any>) {
  const linkedTask = row.linkedEntityType === 'task' && row.linkedEntityId ? taskMap?.get(row.linkedEntityId) ?? null : null;
  return {
    id: row.id,
    boardId: row.boardId,
    type: row.type,
    frameId: row.frameId ?? null,
    x: row.x,
    y: row.y,
    w: row.w,
    h: row.h,
    zIndex: row.zIndex,
    rotation: row.rotation,
    content: safeParseJson(row.contentJson, {}),
    style: safeParseJson(row.styleJson, {}),
    connector: row.connectorJson ? safeParseJson(row.connectorJson, null) : null,
    linkedEntityType: row.linkedEntityType ?? null,
    linkedEntityId: row.linkedEntityId ?? null,
    syncMode: row.syncMode ?? 'live',
    linkedTask: linkedTask
      ? {
          id: linkedTask.id,
          code: linkedTask.code,
          title: linkedTask.title,
          status: linkedTask.status,
          priority: linkedTask.priority,
          dueDate: linkedTask.dueDate,
          assigneeName: linkedTask.assignee?.name ?? null,
          projectId: linkedTask.projectId,
        }
      : row.linkedEntityType === 'task' && row.linkedEntityId
        ? { id: row.linkedEntityId, redacted: true }
        : null,
  };
}

whiteboardsRouter.get('/whiteboards', requirePermission('task:read'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const boards = await prisma.whiteboard.findMany({
    where: { tenantId },
    include: { _count: { select: { nodes: true } } },
    orderBy: { updatedAt: 'desc' },
  });

  res.json({
    items: boards.map((b: any) => ({
      id: b.id,
      title: b.title,
      projectId: b.projectId ?? null,
      template: b.template,
      boardVersion: b.boardVersion,
      nodeCount: b._count?.nodes ?? 0,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    })),
  });
}));

whiteboardsRouter.post('/whiteboards', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const parsed = createBoardSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid whiteboard data', details: parsed.error.flatten() } });
  }

  const now = nowIso();
  const boardId = makeId('brd');
  const starterNodes = buildTemplateNodes(parsed.data.template, boardId, auth.tenantId, now);

  const created = await prisma.$transaction(async (tx: any) => {
    const board = await tx.whiteboard.create({
      data: {
        id: boardId,
        tenantId: auth.tenantId,
        projectId: parsed.data.projectId ?? null,
        title: parsed.data.title,
        template: parsed.data.template,
        boardVersion: 1,
        createdBy: auth.userId,
        createdAt: now,
        updatedAt: now,
      },
    });
    if (starterNodes.length > 0) {
      await tx.whiteboardNode.createMany({ data: starterNodes });
    }
    return board;
  });

  res.status(201).json({ item: created });
}));

whiteboardsRouter.get('/whiteboards/:id', requirePermission('task:read'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const board = await prisma.whiteboard.findFirst({
    where: { id: req.params.id, tenantId },
    include: { nodes: { orderBy: { zIndex: 'asc' } } },
  });
  if (!board) throw notFound('Whiteboard not found');

  const taskIds = Array.from(
    new Set(
      board.nodes
        .filter((n: any) => n.linkedEntityType === 'task' && n.linkedEntityId)
        .map((n: any) => n.linkedEntityId as string)
    )
  );

  const [tasks, projects, agents] = await Promise.all([
    taskIds.length > 0
      ? prisma.task.findMany({
          where: { tenantId, id: { in: taskIds } },
          include: { assignee: { select: { name: true } } },
        })
      : Promise.resolve([]),
    prisma.project.findMany({
      where: { tenantId, status: 'active' },
      select: { id: true, keyPrefix: true, name: true },
      orderBy: { name: 'asc' },
    }),
    prisma.user.findMany({
      where: { tenantId },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  const taskMap = new Map(tasks.map((t: any) => [t.id, t]));

  res.json({
    board: {
      id: board.id,
      title: board.title,
      projectId: board.projectId ?? null,
      template: board.template,
      boardVersion: board.boardVersion,
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    },
    nodes: board.nodes.map((n: any) => serializeNode(n, taskMap)),
    projects,
    agents,
  });
}));

whiteboardsRouter.put('/whiteboards/:id/state', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const parsed = saveStateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid board state', details: parsed.error.flatten() } });
  }

  const board = await prisma.whiteboard.findFirst({ where: { id: req.params.id, tenantId } });
  if (!board) throw notFound('Whiteboard not found');

  const now = nowIso();
  const nextVersion = board.boardVersion + 1;

  await prisma.$transaction(async (tx: any) => {
    await tx.whiteboard.update({
      where: { id: board.id },
      data: {
        title: parsed.data.title ?? board.title,
        boardVersion: nextVersion,
        updatedAt: now,
      },
    });
    await tx.whiteboardNode.deleteMany({ where: { boardId: board.id, tenantId } });
    if (parsed.data.nodes.length > 0) {
      await tx.whiteboardNode.createMany({
        data: parsed.data.nodes.map((n) => ({
          id: n.id,
          boardId: board.id,
          tenantId,
          type: n.type,
          frameId: n.frameId ?? null,
          x: n.x,
          y: n.y,
          w: n.w,
          h: n.h,
          zIndex: n.zIndex ?? 0,
          rotation: n.rotation ?? 0,
          contentJson: JSON.stringify(n.content ?? {}),
          styleJson: JSON.stringify(n.style ?? {}),
          connectorJson: n.connector ? JSON.stringify(n.connector) : null,
          linkedEntityType: n.linkedEntityType ?? null,
          linkedEntityId: n.linkedEntityId ?? null,
          syncMode: n.syncMode ?? 'live',
          boardVersion: nextVersion,
          updatedAt: now,
        })),
      });
    }
  });

  res.json({ ok: true, boardVersion: nextVersion, updatedAt: now });
}));

whiteboardsRouter.delete('/whiteboards/:id', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const board = await prisma.whiteboard.findFirst({ where: { id: req.params.id, tenantId }, select: { id: true } });
  if (!board) throw notFound('Whiteboard not found');
  await prisma.whiteboard.delete({ where: { id: board.id } });
  res.json({ ok: true });
}));

whiteboardsRouter.post('/whiteboards/:id/convert', requirePermission('task:write'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const parsed = convertSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid conversion payload', details: parsed.error.flatten() } });
  }

  const board = await prisma.whiteboard.findFirst({ where: { id: req.params.id, tenantId } });
  if (!board) throw notFound('Whiteboard not found');

  const project = await prisma.project.findFirst({ where: { id: parsed.data.projectId, tenantId } });
  if (!project) throw badRequest('Target project not found');

  const nodes = await prisma.whiteboardNode.findMany({
    where: { boardId: board.id, tenantId, id: { in: parsed.data.nodeIds } },
  });
  if (nodes.length === 0) throw badRequest('No matching whiteboard nodes found');

  const now = nowIso();
  const nextVersion = board.boardVersion + 1;
  const createdTasks: { nodeId: string; taskId: string; code: string; title: string }[] = [];
  const createdDependencies: { dependencyId: string; fromTaskId: string; toTaskId: string }[] = [];
  const skippedCycles: string[] = [];
  const nodeToTask = new Map<string, string>();

  await prisma.$transaction(async (tx: any) => {
    for (const node of nodes) {
      if (node.linkedEntityType === 'task' && node.linkedEntityId) continue;
      if (node.type === 'connector') continue;

      const content = safeParseJson<Record<string, any>>(node.contentJson, {});
      const title = String(content.text || 'Untitled idea').trim().slice(0, 240) || 'Untitled idea';

      const updatedProj = await tx.project.update({
        where: { id: project.id },
        data: { nextSeq: { increment: 1 }, updatedAt: now },
        select: { nextSeq: true, keyPrefix: true },
      });
      const seq = updatedProj.nextSeq - 1;
      const code = `${updatedProj.keyPrefix}-${seq}`;

      const task = await tx.task.create({
        data: {
          id: makeId('tsk'),
          tenantId,
          projectId: project.id,
          cycleId: parsed.data.cycleId ?? null,
          code,
          seq,
          title,
          status: parsed.data.status,
          priority: parsed.data.priority,
          assigneeId: parsed.data.assigneeId ?? null,
          dueDate: parsed.data.dueDate ?? null,
          estimatedMinutes: 0,
          loggedMinutes: 0,
          position: seq,
          createdAt: now,
          updatedAt: now,
        },
      });

      nodeToTask.set(node.id, task.id);
      createdTasks.push({ nodeId: node.id, taskId: task.id, code: task.code, title: task.title });

      if (parsed.data.keepLiveEmbed) {
        await tx.whiteboardNode.update({
          where: { id: node.id },
          data: {
            type: 'live_task_embed',
            linkedEntityType: 'task',
            linkedEntityId: task.id,
            syncMode: 'live',
            boardVersion: nextVersion,
            updatedAt: now,
          },
        });
      }
    }

    await tx.whiteboard.update({
      where: { id: board.id },
      data: { boardVersion: nextVersion, updatedAt: now },
    });
  });

  for (const edge of parsed.data.dependencyEdges) {
    const fromTaskId = nodeToTask.get(edge.fromNodeId);
    const toTaskId = nodeToTask.get(edge.toNodeId);
    if (!fromTaskId || !toTaskId) continue;

    const check = await canAddDependency(tenantId, project.id, toTaskId, fromTaskId, edge.relationType);
    if (!check.allowed) {
      skippedCycles.push(`${edge.fromNodeId} -> ${edge.toNodeId}`);
      continue;
    }

    const dep = await prisma.taskDependency.create({
      data: {
        id: makeId('tdep'),
        tenantId,
        projectId: project.id,
        taskId: toTaskId,
        dependsOnTaskId: fromTaskId,
        relationType: edge.relationType,
        createdAt: now,
      },
    });
    createdDependencies.push({ dependencyId: dep.id, fromTaskId, toTaskId });
  }

  res.status(201).json({
    boardVersion: nextVersion,
    results: { createdTasks, createdDependencies, skippedCycles, errors: [] },
  });
}));

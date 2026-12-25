import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/index.js';
import { notFound, badRequest } from '../lib/errors.js';
import { id as makeId, nowIso } from '../lib/ids.js';
import { requireAuth, getAuth, type AuthedRequest } from '../middleware/auth.js';

export const docsRouter = Router();
docsRouter.use(requireAuth);

const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);

const DOC_TYPES = ['RICH_TEXT', 'SPREADSHEET'] as const;
type DocType = (typeof DOC_TYPES)[number];

function defaultTitle(type: DocType): string {
  return type === 'SPREADSHEET' ? 'Untitled spreadsheet' : 'Untitled document';
}

function defaultContent(type: DocType): string {
  if (type === 'SPREADSHEET') {
    return JSON.stringify([
      {
        name: 'Sheet1',
        id: 'sheet-1',
        order: 0,
        status: 1,
        row: 50,
        column: 26,
        celldata: [],
        config: {},
      },
    ]);
  }
  return JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });
}

function toDoc(row: { id: string; tenantId: string; title: string; type: string; content: string; createdAt: string; updatedAt: string }) {
  return {
    id: row.id,
    tenantId: row.tenantId,
    title: row.title,
    type: row.type as DocType,
    content: row.content,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

docsRouter.get('/', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const items = await prisma.document.findMany({
    where: { tenantId },
    select: { id: true, title: true, type: true, createdAt: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  });
  res.json({ items });
}));

docsRouter.post('/', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const input = z.object({
    title: z.string().trim().min(1).max(200).optional(),
    type: z.enum(DOC_TYPES),
  }).parse(req.body);

  const now = nowIso();
  const row = await prisma.document.create({
    data: {
      id: makeId('doc'),
      tenantId,
      title: input.title ?? defaultTitle(input.type),
      type: input.type,
      content: defaultContent(input.type),
      createdAt: now,
      updatedAt: now,
    },
  });
  res.status(201).json({ item: toDoc(row) });
}));

docsRouter.get('/:id', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const row = await prisma.document.findFirst({ where: { id: req.params.id, tenantId } });
  if (!row) throw notFound('Document not found');
  res.json({ item: toDoc(row) });
}));

docsRouter.put('/:id', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const input = z.object({
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().optional(),
    updatedAt: z.string().min(1),
  }).parse(req.body);

  const existing = await prisma.document.findFirst({ where: { id: req.params.id, tenantId } });
  if (!existing) throw notFound('Document not found');

  if (existing.updatedAt !== input.updatedAt) {
    return res.status(409).json({
      error: {
        code: 'conflict',
        message: 'Document changed elsewhere. Reload to see the latest version, or copy your edits before retrying.',
      },
      current: toDoc(existing),
    });
  }

  const data: { title?: string; content?: string; updatedAt: string } = {
    updatedAt: new Date().toISOString(),
  };
  if (input.title !== undefined) data.title = input.title;
  if (input.content !== undefined) data.content = input.content;

  const updated = await prisma.document.updateMany({
    where: { id: req.params.id, tenantId },
    data,
  });
  if (updated.count === 0) throw notFound('Document not found');

  const row = await prisma.document.findFirst({ where: { id: req.params.id, tenantId } });
  if (!row) throw notFound('Document not found');

  res.json({ item: toDoc(row) });
}));

docsRouter.delete('/:id', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const deleted = await prisma.document.deleteMany({ where: { id: req.params.id, tenantId } });
  if (deleted.count === 0) throw notFound('Document not found');
  res.json({ ok: true });
}));

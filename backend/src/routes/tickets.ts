import { Router } from 'express';
import { z } from 'zod';
import multer, { MulterError } from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../db/index.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { id as makeId, nowIso } from '../lib/ids.js';
import { requireAuth, getAuth, type AuthedRequest } from '../middleware/auth.js';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  createTicketWithRetry,
  isAdminRole,
} from '../services/tickets.js';

export const ticketsRouter = Router();
ticketsRouter.use(requireAuth);

const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);

const UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads', 'tickets');
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 5;

const ALLOWED = new Map<string, string[]>([
  ['image/png', ['.png']],
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/gif', ['.gif']],
  ['image/webp', ['.webp']],
  ['application/pdf', ['.pdf']],
]);

function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function isAllowedFile(file: Express.Multer.File): boolean {
  const mime = String(file.mimetype || '').toLowerCase();
  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  const allowedExts = ALLOWED.get(mime);
  return !!allowedExts && allowedExts.includes(ext);
}

function hasValidMagicBytes(buf: Buffer | undefined, mime: string): boolean {
  if (!buf || buf.length < 4) return false;
  switch (mime.toLowerCase()) {
    case 'image/png':
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
      );
    case 'image/jpeg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/gif':
      return (
        buf.length >= 6 &&
        (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
          buf.subarray(0, 6).toString('ascii') === 'GIF89a')
      );
    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'application/pdf':
      return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
    default:
      return false;
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedFile(file)) {
      return cb(new Error('Only image files (PNG, JPG, GIF, WEBP) and PDFs are allowed'));
    }
    cb(null, true);
  },
});

function safeOriginalName(name: string): string {
  const base = path.basename(name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'attachment';
}

function toTicket(row: any) {
  return {
    id: row.id,
    ticketNumber: row.ticketNumber,
    userId: row.userId,
    createdByName: row.createdByName,
    createdByEmail: row.createdByEmail,
    subject: row.subject,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    pageUrl: row.pageUrl ?? null,
    assignedTo: row.assignedTo ?? null,
    assigneeName: row.assignee?.name ?? null,
    estimatedMinutes: typeof row.estimatedMinutes === 'number' ? row.estimatedMinutes : null,
    completionMinutes: typeof row.completionMinutes === 'number' ? row.completionMinutes : null,
    dueDate: row.dueDate ?? null,
    completedAt: row.completedAt ?? null,
    tags: row.tags ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    attachmentCount: row._count?.attachments ?? row.attachments?.length ?? 0,
    commentCount: row._count?.comments ?? undefined,
  };
}

function toComment(row: any) {
  return {
    id: row.id,
    ticketId: row.ticketId,
    authorId: row.authorId,
    authorName: row.authorName,
    authorRole: row.authorRole,
    message: row.message,
    isInternal: !!row.isInternal,
    createdAt: row.createdAt,
  };
}

function toAttachment(row: any) {
  return {
    id: row.id,
    ticketId: row.ticketId,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt,
  };
}

const optionalMinutes = z.preprocess((v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : v;
}, z.number().int().min(0).max(100000).nullable().optional());

const optionalDueDate = z.preprocess((v) => {
  if (v === '' || v === null || v === undefined) return null;
  return String(v).trim();
}, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD').nullable().optional());

const optionalTags = z.preprocess((v) => {
  if (v === '' || v === null || v === undefined) return null;
  const cleaned = String(v)
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 10)
    .join(', ');
  return cleaned || null;
}, z.string().max(200).nullable().optional());

const createTicketSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES),
  description: z.string().trim().min(5).max(5000),
  pageUrl: z.string().trim().url().max(500).optional().or(z.literal('')),
  estimatedMinutes: optionalMinutes,
  completionMinutes: optionalMinutes,
  dueDate: optionalDueDate,
  tags: optionalTags,
});

const commentSchema = z.object({
  message: z.string().trim().min(1).max(5000),
  isInternal: z.boolean().optional(),
});

const patchSchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  assignedTo: z.string().trim().min(1).nullable().optional(),
  estimatedMinutes: optionalMinutes,
  completionMinutes: optionalMinutes,
  dueDate: optionalDueDate,
  tags: optionalTags,
}).refine(
  (v) =>
    v.status !== undefined ||
    v.priority !== undefined ||
    v.assignedTo !== undefined ||
    v.estimatedMinutes !== undefined ||
    v.completionMinutes !== undefined ||
    v.dueDate !== undefined ||
    v.tags !== undefined,
  { message: 'At least one field must be provided' }
);

ticketsRouter.get('/meta', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const agents = await prisma.user.findMany({
    where: { tenantId },
    select: { id: true, name: true, email: true, role: true },
    orderBy: { name: 'asc' },
  });
  res.json({
    categories: TICKET_CATEGORIES,
    priorities: TICKET_PRIORITIES,
    statuses: TICKET_STATUSES,
    agents,
  });
}));

ticketsRouter.get('/', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const admin = isAdminRole(auth.role);
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const priority = typeof req.query.priority === 'string' ? req.query.priority : '';
  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const mineOnly = !admin;

  const where: any = { tenantId: auth.tenantId };
  if (mineOnly) where.userId = auth.userId;
  if (status && (TICKET_STATUSES as readonly string[]).includes(status)) where.status = status;
  if (priority && (TICKET_PRIORITIES as readonly string[]).includes(priority)) where.priority = priority;
  if (category && (TICKET_CATEGORIES as readonly string[]).includes(category)) where.category = category;
  if (q) {
    where.OR = [
      { ticketNumber: { contains: q } },
      { subject: { contains: q } },
      { description: { contains: q } },
      { createdByName: { contains: q } },
      { createdByEmail: { contains: q } },
    ];
  }

  const [items, total, open, inProgress, urgent, resolved] = await Promise.all([
    prisma.ticket.findMany({
      where,
      include: { assignee: { select: { name: true } }, _count: { select: { attachments: true, comments: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    }),
    prisma.ticket.count({ where }),
    admin ? prisma.ticket.count({ where: { tenantId: auth.tenantId, status: 'Open' } }) : Promise.resolve(0),
    admin ? prisma.ticket.count({ where: { tenantId: auth.tenantId, status: 'In Progress' } }) : Promise.resolve(0),
    admin ? prisma.ticket.count({ where: { tenantId: auth.tenantId, priority: 'Urgent', NOT: { status: { in: ['Resolved', 'Closed'] } } } }) : Promise.resolve(0),
    admin ? prisma.ticket.count({ where: { tenantId: auth.tenantId, status: { in: ['Resolved', 'Closed'] } } }) : Promise.resolve(0),
  ]);

  res.json({
    items: items.map(toTicket),
    total,
    scope: admin ? 'all' : 'mine',
    kpis: admin ? { open, inProgress, urgent, resolved } : null,
  });
}));

// Multer error wrapper
function runUpload(req: any, res: any): Promise<void> {
  return new Promise((resolve, reject) => {
    upload.array('attachments', MAX_FILES)(req, res, (err: any) => {
      if (!err) return resolve();
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return reject(badRequest('Each attachment must be 5MB or smaller'));
        if (err.code === 'LIMIT_FILE_COUNT') return reject(badRequest('You can upload up to 5 attachments'));
        return reject(badRequest(err.message));
      }
      if (err instanceof Error && err.message.includes('Only image files')) return reject(badRequest(err.message));
      return reject(err);
    });
  });
}

ticketsRouter.post('/', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  await runUpload(req, res);

  const parsed = createTicketSchema.safeParse({
    subject: req.body?.subject,
    category: req.body?.category,
    priority: req.body?.priority,
    description: req.body?.description,
    pageUrl: req.body?.pageUrl || undefined,
    estimatedMinutes: req.body?.estimatedMinutes,
    completionMinutes: req.body?.completionMinutes,
    dueDate: req.body?.dueDate,
    tags: req.body?.tags,
  });
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid ticket data', details: parsed.error.flatten() } });
  }

  const user = await prisma.user.findFirst({ where: { id: auth.userId, tenantId: auth.tenantId }, select: { name: true, email: true } });
  if (!user) throw notFound('User not found');

  const ticket = await createTicketWithRetry({
    tenantId: auth.tenantId,
    userId: auth.userId,
    createdByName: user.name,
    createdByEmail: user.email,
    subject: parsed.data.subject,
    description: parsed.data.description,
    category: parsed.data.category,
    priority: parsed.data.priority,
    pageUrl: parsed.data.pageUrl || null,
    estimatedMinutes: parsed.data.estimatedMinutes ?? null,
    completionMinutes: parsed.data.completionMinutes ?? null,
    dueDate: parsed.data.dueDate ?? null,
    tags: parsed.data.tags ?? null,
  });

  const files = (req.files as Express.Multer.File[] | undefined) || [];
  if (files.length > 0) {
    ensureUploadDir();
    const now = nowIso();
    for (const file of files) {
      if (!isAllowedFile(file) || !hasValidMagicBytes(file.buffer, file.mimetype)) {
        throw badRequest('Only valid image files (PNG, JPG, GIF, WEBP) and PDFs are allowed');
      }
      const attachmentId = makeId('tatt');
      const ext = path.extname(safeOriginalName(file.originalname)).toLowerCase();
      const storedName = `${attachmentId}${ext}`;
      const storagePath = path.join(UPLOAD_DIR, storedName);
      fs.writeFileSync(storagePath, file.buffer);
      await prisma.ticketAttachment.create({
        data: {
          id: attachmentId,
          tenantId: auth.tenantId,
          ticketId: ticket.id,
          uploadedBy: auth.userId,
          originalName: safeOriginalName(file.originalname),
          storedName,
          mimeType: file.mimetype.toLowerCase(),
          sizeBytes: file.size,
          storagePath,
          createdAt: now,
        },
      });
    }
  }

  const created = await prisma.ticket.findFirst({
    where: { id: ticket.id, tenantId: auth.tenantId },
    include: { assignee: { select: { name: true } }, attachments: true, _count: { select: { attachments: true, comments: true } } },
  });

  res.status(201).json({ item: toTicket(created), attachments: (created?.attachments || []).map(toAttachment) });
}));

ticketsRouter.get('/:id', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const admin = isAdminRole(auth.role);

  const ticket = await prisma.ticket.findFirst({
    where: { id: req.params.id, tenantId: auth.tenantId },
    include: {
      assignee: { select: { id: true, name: true, email: true } },
      attachments: { orderBy: { createdAt: 'asc' } },
      comments: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!ticket) throw notFound('Ticket not found');
  if (!admin && ticket.userId !== auth.userId) throw notFound('Ticket not found');

  const comments = (ticket.comments || [])
    .filter((c: any) => admin || !c.isInternal)
    .map(toComment);

  res.json({
    item: {
      ...toTicket(ticket),
      assignee: ticket.assignee ? { id: ticket.assignee.id, name: ticket.assignee.name, email: ticket.assignee.email } : null,
    },
    attachments: (ticket.attachments || []).map(toAttachment),
    comments,
    permissions: {
      canManage: admin,
      canComment: admin || ticket.userId === auth.userId,
    },
  });
}));

ticketsRouter.post('/:id/comments', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const admin = isAdminRole(auth.role);
  const parsed = commentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid comment', details: parsed.error.flatten() } });
  }

  const ticket = await prisma.ticket.findFirst({ where: { id: req.params.id, tenantId: auth.tenantId } });
  if (!ticket) throw notFound('Ticket not found');
  if (!admin && ticket.userId !== auth.userId) throw notFound('Ticket not found');

  const isInternal = admin ? !!parsed.data.isInternal : false;
  const user = await prisma.user.findFirst({ where: { id: auth.userId, tenantId: auth.tenantId }, select: { name: true, role: true } });
  if (!user) throw notFound('User not found');

  const now = nowIso();
  const comment = await prisma.ticketComment.create({
    data: {
      id: makeId('tcmt'),
      tenantId: auth.tenantId,
      ticketId: ticket.id,
      authorId: auth.userId,
      authorName: user.name,
      authorRole: user.role,
      message: parsed.data.message,
      isInternal,
      createdAt: now,
    },
  });
  await prisma.ticket.update({ where: { id: ticket.id }, data: { updatedAt: now } });

  res.status(201).json({ item: toComment(comment) });
}));

ticketsRouter.patch('/:id', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const admin = isAdminRole(auth.role);

  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid update', details: parsed.error.flatten() } });
  }

  const ticket = await prisma.ticket.findFirst({ where: { id: req.params.id, tenantId: auth.tenantId } });
  if (!ticket) throw notFound('Ticket not found');
  if (!admin && ticket.userId !== auth.userId) throw notFound('Ticket not found');

  const wantsAdminFields =
    parsed.data.status !== undefined ||
    parsed.data.priority !== undefined ||
    parsed.data.assignedTo !== undefined;
  if (wantsAdminFields && !admin) {
    throw forbidden('Only admins can update status, priority, or assignee');
  }

  const now = nowIso();
  const data: any = { updatedAt: now };
  if (parsed.data.status !== undefined) {
    data.status = parsed.data.status;
    if (parsed.data.status === 'Resolved' || parsed.data.status === 'Closed') {
      data.completedAt = ticket.completedAt || now;
    } else {
      data.completedAt = null;
    }
  }
  if (parsed.data.priority !== undefined) data.priority = parsed.data.priority;
  if (parsed.data.estimatedMinutes !== undefined) data.estimatedMinutes = parsed.data.estimatedMinutes;
  if (parsed.data.completionMinutes !== undefined) data.completionMinutes = parsed.data.completionMinutes;
  if (parsed.data.dueDate !== undefined) data.dueDate = parsed.data.dueDate;
  if (parsed.data.tags !== undefined) data.tags = parsed.data.tags;
  if (parsed.data.assignedTo !== undefined) {
    if (parsed.data.assignedTo === null) {
      data.assignedTo = null;
    } else {
      const assignee = await prisma.user.findFirst({ where: { id: parsed.data.assignedTo, tenantId: auth.tenantId }, select: { id: true } });
      if (!assignee) throw badRequest('Assignee not found in this workspace');
      data.assignedTo = assignee.id;
    }
  }

  await prisma.ticket.update({ where: { id: ticket.id }, data });
  const updated = await prisma.ticket.findFirst({
    where: { id: ticket.id, tenantId: auth.tenantId },
    include: { assignee: { select: { id: true, name: true, email: true } }, _count: { select: { attachments: true, comments: true } } },
  });
  res.json({ item: { ...toTicket(updated), assignee: updated?.assignee ? { id: updated.assignee.id, name: updated.assignee.name, email: updated.assignee.email } : null } });
}));

ticketsRouter.post('/:id/attachments', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const admin = isAdminRole(auth.role);

  const ticket = await prisma.ticket.findFirst({
    where: { id: req.params.id, tenantId: auth.tenantId },
    select: { id: true, userId: true },
  });
  if (!ticket) throw notFound('Ticket not found');
  if (!admin && ticket.userId !== auth.userId) throw notFound('Ticket not found');

  await runUpload(req, res);

  const files = (req.files as Express.Multer.File[] | undefined) || [];
  if (files.length === 0) throw badRequest('Please select at least one file to upload');

  const existingCount = await prisma.ticketAttachment.count({
    where: { ticketId: ticket.id, tenantId: auth.tenantId },
  });
  if (existingCount + files.length > MAX_FILES) {
    throw badRequest(`A ticket can have at most ${MAX_FILES} attachments`);
  }

  ensureUploadDir();
  const now = nowIso();
  const created = [];
  for (const file of files) {
    if (!isAllowedFile(file) || !hasValidMagicBytes(file.buffer, file.mimetype)) {
      throw badRequest('Only valid image files (PNG, JPG, GIF, WEBP) and PDFs are allowed');
    }
    const attachmentId = makeId('tatt');
    const ext = path.extname(safeOriginalName(file.originalname)).toLowerCase();
    const storedName = `${attachmentId}${ext}`;
    const storagePath = path.join(UPLOAD_DIR, storedName);
    fs.writeFileSync(storagePath, file.buffer);
    const row = await prisma.ticketAttachment.create({
      data: {
        id: attachmentId,
        tenantId: auth.tenantId,
        ticketId: ticket.id,
        uploadedBy: auth.userId,
        originalName: safeOriginalName(file.originalname),
        storedName,
        mimeType: file.mimetype.toLowerCase(),
        sizeBytes: file.size,
        storagePath,
        createdAt: now,
      },
    });
    created.push(toAttachment(row));
  }

  await prisma.ticket.update({ where: { id: ticket.id }, data: { updatedAt: now } });
  res.status(201).json({ items: created });
}));

ticketsRouter.get('/:id/attachments/:attachmentId', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const admin = isAdminRole(auth.role);

  const ticket = await prisma.ticket.findFirst({ where: { id: req.params.id, tenantId: auth.tenantId }, select: { id: true, userId: true } });
  if (!ticket) throw notFound('Ticket not found');
  if (!admin && ticket.userId !== auth.userId) throw notFound('Ticket not found');

  const attachment = await prisma.ticketAttachment.findFirst({
    where: { id: req.params.attachmentId, ticketId: ticket.id, tenantId: auth.tenantId },
  });
  if (!attachment) throw notFound('Attachment not found');

  // Defense-in-depth: ensure resolved path stays within upload dir.
  const uploadRoot = path.resolve(UPLOAD_DIR);
  const resolved = path.resolve(attachment.storagePath);
  if (!resolved.startsWith(uploadRoot + path.sep) && resolved !== uploadRoot) {
    throw notFound('Attachment not found');
  }
  if (!fs.existsSync(resolved)) throw notFound('Attachment file not found');

  res.setHeader('Content-Type', attachment.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${safeOriginalName(attachment.originalName).replace(/"/g, '')}"`);
  fs.createReadStream(resolved).pipe(res);
}));

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/index.js';
import { requireAuth, getAuth, type AuthedRequest } from '../middleware/auth.js';
import { createTicketWithRetry, TICKET_CATEGORIES, TICKET_PRIORITIES } from '../services/tickets.js';

export const contactRouter = Router();
contactRouter.use(requireAuth);

const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);

const DEFAULT_CHANNELS = [
  { key: 'support', label: 'Support', email: process.env.SUPPORT_EMAIL || 'support@finall.app', sla: 'Within 1 business day' },
  { key: 'sales', label: 'Sales & Billing', email: process.env.SALES_EMAIL || 'sales@finall.app', sla: 'Within 4 business hours' },
  { key: 'security', label: 'Security', email: process.env.SECURITY_EMAIL || 'security@finall.app', sla: 'Within 2 hours' },
];

const sendSchema = z.object({
  to: z.string().trim().email().max(160),
  cc: z.string().trim().email().max(160).optional().or(z.literal('')),
  subject: z.string().trim().min(2).max(200),
  message: z.string().trim().min(5).max(5000),
  category: z.enum(TICKET_CATEGORIES).optional().default('General'),
  priority: z.enum(TICKET_PRIORITIES).optional().default('Medium'),
  createTicket: z.boolean().optional().default(true),
});

function buildMailtoUrl(to: string, subject: string, body: string, cc?: string) {
  const params = new URLSearchParams();
  if (cc) params.set('cc', cc);
  params.set('subject', subject);
  params.set('body', body);
  return `mailto:${encodeURIComponent(to)}?${params.toString().replace(/\+/g, '%20')}`;
}

function buildGmailUrl(to: string, subject: string, body: string, cc?: string) {
  const params = new URLSearchParams();
  params.set('view', 'cm');
  params.set('fs', '1');
  params.set('to', to);
  if (cc) params.set('cc', cc);
  params.set('su', subject);
  params.set('body', body);
  return `https://mail.google.com/mail/?${params.toString()}`;
}

contactRouter.get('/info', asyncHandler(async (_req: AuthedRequest, res: any) => {
  res.json({
    smtpConfigured: Boolean(process.env.SMTP_HOST),
    channels: DEFAULT_CHANNELS,
  });
}));

contactRouter.post('/send', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  const parsed = sendSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: 'bad_request',
        message: 'Please provide a valid recipient email, subject, and message.',
        details: parsed.error.flatten(),
      },
    });
  }

  const { to, cc, subject, message, category, priority, createTicket } = parsed.data;
  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { name: true, email: true },
  });

  const senderName = user?.name || 'Workspace User';
  const senderEmail = user?.email || '';
  const composedBody = `${message}\n\n---\nFrom: ${senderName} (${senderEmail})\nTo: ${to}${cc ? `\nCC: ${cc}` : ''}`;

  let ticket: { id: string; ticketNumber: string } | null = null;
  if (createTicket) {
    const created = await createTicketWithRetry({
      tenantId: auth.tenantId,
      userId: auth.userId,
      createdByName: senderName,
      createdByEmail: senderEmail,
      subject,
      description: composedBody,
      category,
      priority,
      tags: 'email-contact',
    });
    ticket = { id: created.id, ticketNumber: created.ticketNumber };
  }

  const mailtoUrl = buildMailtoUrl(to, subject, composedBody, cc || undefined);
  const gmailUrl = buildGmailUrl(to, subject, composedBody, cc || undefined);

  res.status(201).json({
    ok: true,
    deliveryMode: process.env.SMTP_HOST ? 'smtp_not_bound' : 'client_handoff',
    ticket,
    mailtoUrl,
    gmailUrl,
  });
}));

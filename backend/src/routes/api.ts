import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../db/index.js';
import { config } from '../config.js';
import { badRequest, notFound } from '../lib/errors.js';
import { id, nowIso, sha256, signToken, verifyToken } from '../lib/ids.js';
import { requireAuth, getAuth, type AuthedRequest } from '../middleware/auth.js';
import { syncMailbox, listMailboxes, createMailbox } from '../services/mail.js';
import { runAudit, listAuditRuns, listFindings, updateFindingStatus } from '../services/audit.js';
import { allocatePayment, createPayment, getInvoiceDetail, listEvents, listInvoices, listPayments, listVendors, getVendor, setInvoiceStatus, updateVendorStatus, upsertVendor, logEvent } from '../services/store.js';
import { ingestEmail, createInvoiceFromExtraction } from '../services/ingest.js';
import { attachmentToText, extractInvoice } from '../services/extractor.js';
import { parseMoneyToCents } from '../lib/money.js';
import { lastNMonths } from '../lib/dates.js';

export const gmailCallbackRouter = Router();
export const apiRouter = Router();
apiRouter.use(requireAuth);

const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

apiRouter.get('/dashboard', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const invoices = await prisma.invoice.findMany({ where: { tenantId }, include: { allocations: true } });
  const open = invoices.filter((i) => ['pending', 'approved', 'scheduled'].includes(i.status));
  const paidInv = invoices.filter((i) => i.status === 'paid');
  const disputed = invoices.filter((i) => i.status === 'disputed');
  const totalCents = invoices.reduce((a, i) => a + i.totalCents, 0);
  const paidCents = invoices.reduce((a, i) => a + i.allocations.reduce((s, al) => s + al.amountCents, 0), 0);
  const outstandingCents = invoices.filter((i) => !['paid', 'void'].includes(i.status)).reduce((a, i) => a + i.totalCents, 0);
  const today = new Date().toISOString().slice(0, 10);
  const overdue = invoices.filter((i) => !['paid', 'void'].includes(i.status) && i.dueDate && i.dueDate < today);
  const overdueCents = overdue.reduce((a, i) => {
    const paid = i.allocations.reduce((s, al) => s + al.amountCents, 0);
    return a + Math.max(0, i.totalCents - paid);
  }, 0);
  const openFindings = await prisma.finding.findMany({ where: { tenantId, status: { in: ['open', 'acknowledged'] } } });
  const recentInvoices = await prisma.invoice.findMany({ where: { tenantId }, include: { vendor: true }, orderBy: { createdAt: 'desc' }, take: 8 });
  const recentInvoicesWithFlags = await Promise.all(recentInvoices.map(async (inv) => ({ ...inv, vendor_name: inv.vendor?.name ?? null, open_findings: await prisma.finding.count({ where: { tenantId, entityType: 'invoice', entityId: inv.id, status: { in: ['open', 'acknowledged'] } } }) })));
  const recentFindings = await prisma.finding.findMany({ where: { tenantId, status: { in: ['open', 'acknowledged'] } }, orderBy: [{ severity: 'asc' }, { lastSeenAt: 'desc' }], take: 8 });
  const lastAudit = await prisma.auditRun.findFirst({ where: { tenantId }, orderBy: { startedAt: 'desc' } });
  const months = lastNMonths(6);
  const monthly = await Promise.all(months.map(async (m) => {
    const invs = await prisma.invoice.findMany({ where: { tenantId, NOT: { status: 'void' } } });
    const monthInvs = invs.filter((i) => (i.issueDate || i.createdAt).slice(0, 7) === m);
    const pays = await prisma.payment.findMany({ where: { tenantId } });
    const monthPays = pays.filter((p) => p.paidAt.slice(0, 7) === m);
    return { month: m, invoiced_cents: monthInvs.reduce((a, i) => a + i.totalCents, 0), paid_cents: monthPays.reduce((a, p) => a + p.amountCents, 0), invoice_count: monthInvs.length };
  }));

  res.json({
    stats: {
      invoices: { total: invoices.length, open: open.length, paid: paidInv.length, disputed: disputed.length, totalCents, outstandingCents, paidCents },
      overdue: { count: overdue.length, cents: overdueCents },
      findings: { open: openFindings.length, critical: openFindings.filter((f) => f.severity === 'critical').length, high: openFindings.filter((f) => f.severity === 'high').length, atRiskCents: openFindings.filter((f) => ['critical', 'high'].includes(f.severity)).reduce((a, f) => a + f.amountImpactCents, 0) },
    },
    monthly,
    recentInvoices: recentInvoicesWithFlags,
    recentFindings,
    lastAudit,
  });
}));

apiRouter.get('/invoices', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const { status, q, vendorId } = req.query as Record<string, string | undefined>;
  res.json({ items: await listInvoices(tenantId, { status, q, vendorId }) });
}));

apiRouter.get('/invoices/:id', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const item = await getInvoiceDetail(tenantId, req.params.id);
  if (!item) throw notFound('Invoice not found');
  res.json({ item });
}));

apiRouter.patch('/invoices/:id/status', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const { status } = z.object({ status: z.enum(['pending', 'approved', 'scheduled', 'paid', 'disputed', 'void']) }).parse(req.body);
  res.json({ item: await setInvoiceStatus(tenantId, req.params.id, status) });
}));

apiRouter.post('/invoices', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const body = z.object({ vendorName: z.string().trim().min(1), vendorEmail: z.string().trim().optional().nullable(), invoiceNumber: z.string().trim().optional().nullable(), issueDate: z.string().trim().optional().nullable(), dueDate: z.string().trim().optional().nullable(), currency: z.string().trim().default('USD'), subtotal: z.union([z.number(), z.string()]).optional(), tax: z.union([z.number(), z.string()]).optional(), total: z.union([z.number(), z.string()]), poNumber: z.string().trim().optional().nullable(), bankAccount: z.string().trim().optional().nullable(), notes: z.string().trim().optional().nullable() }).parse(req.body);
  const vendor = await upsertVendor({ tenantId, name: body.vendorName, email: body.vendorEmail ?? null, bankAccount: body.bankAccount ?? null, currency: body.currency });
  const totalCents = parseMoneyToCents(body.total) ?? 0;
  const subtotalCents = parseMoneyToCents(body.subtotal ?? null) ?? totalCents;
  const taxCents = parseMoneyToCents(body.tax ?? null) ?? Math.max(0, totalCents - subtotalCents);
  const invoiceId = id('inv');
  await prisma.invoice.create({ data: { id: invoiceId, tenantId, vendorId: vendor.id, emailId: null, attachmentId: null, invoiceNumber: body.invoiceNumber || null, issueDate: body.issueDate || null, dueDate: body.dueDate || null, currency: body.currency || 'USD', subtotalCents, taxCents, totalCents, poNumber: body.poNumber || null, bankAccount: body.bankAccount || null, status: 'pending', confidence: 1, source: 'manual', extractionJson: JSON.stringify({ notes: body.notes ?? null, manual: true }), createdAt: nowIso() } });
  res.status(201).json({ item: await getInvoiceDetail(tenantId, invoiceId) });
}));

apiRouter.post('/invoices/upload', upload.single('file'), asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const file = (req as any).file as { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined;
  if (!file) throw badRequest('No file uploaded. Send multipart/form-data with field "file".');

  const emailId = id('eml');
  const now = nowIso();
  const subject = `Uploaded invoice: ${file.originalname}`;
  await prisma.email.create({ data: { id: emailId, tenantId, mailboxId: null, messageId: `<upload-${Date.now()}-${Math.random().toString(16).slice(2)}@finall.local>`, fromAddress: req.auth?.email || 'upload@local', fromName: 'Manual Upload', toAddress: null, subject, receivedAt: now, bodyText: `File uploaded: ${file.originalname}`, attachmentCount: 1, hasInvoice: 0, rawSha256: sha256(file.buffer), status: 'received', error: null, processedAt: null, createdAt: now } });

  const text = await attachmentToText(file.buffer, file.originalname, file.mimetype);
  const safeName = (file.originalname || 'upload').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'upload';
  const dir = path.join(config.storageDir, tenantId, emailId);
  fs.mkdirSync(dir, { recursive: true });
  const storagePath = path.join(dir, `${id('att')}_${safeName}`);
  fs.writeFileSync(storagePath, file.buffer);

  if (!text.trim()) {
    await prisma.email.update({ where: { id: emailId }, data: { status: 'skipped', processedAt: nowIso(), error: 'No extractable text found (image/scanned PDF may need OCR)' } });
    return res.status(201).json({ ok: false, message: 'File saved but no extractable text was found. For scanned images/PDFs, add OCR/AI provider or enter manually.', emailId });
  }

  const extracted = await extractInvoice(text);
  if (!extracted.vendorName) extracted.vendorName = req.body?.vendorName || 'Unknown Vendor';
  const invoiceId = await createInvoiceFromExtraction(tenantId, { emailId, attachmentId: null, source: 'upload', extracted });
  await prisma.email.update({ where: { id: emailId }, data: { status: 'processed', hasInvoice: 1, processedAt: nowIso(), error: null } });
  await logEvent(tenantId, 'invoice.uploaded', `Invoice uploaded: ${file.originalname}`, 'invoice', invoiceId, { filename: file.originalname });
  res.status(201).json({ ok: true, invoiceId, item: await getInvoiceDetail(tenantId, invoiceId) });
}));

apiRouter.get('/payments', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const { vendorId, q } = req.query as Record<string, string | undefined>;
  res.json({ items: await listPayments(tenantId, { vendorId, q }) });
}));

apiRouter.post('/payments', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const body = z.object({ vendorId: z.string().optional().nullable(), paidAt: z.string().min(1), amount: z.union([z.number(), z.string()]), currency: z.string().optional(), method: z.string().optional(), reference: z.string().optional().nullable(), bankReference: z.string().optional().nullable(), memo: z.string().optional().nullable(), allocations: z.array(z.object({ invoiceId: z.string(), amount: z.union([z.number(), z.string()]) })).optional() }).parse(req.body);
  const amountCents = parseMoneyToCents(body.amount);
  if (!amountCents || amountCents <= 0) throw badRequest('A positive amount is required');
  const payment = await createPayment(tenantId, { vendorId: body.vendorId ?? null, paidAt: body.paidAt, amountCents, currency: body.currency, method: body.method, reference: body.reference ?? null, bankReference: body.bankReference ?? null, memo: body.memo ?? null, source: 'manual', allocations: (body.allocations ?? []).map((a) => ({ invoiceId: a.invoiceId, amountCents: parseMoneyToCents(a.amount) ?? 0 })) });
  res.status(201).json({ item: payment });
}));

apiRouter.post('/payments/:id/allocate', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const body = z.object({ allocations: z.array(z.object({ invoiceId: z.string(), amount: z.union([z.number(), z.string()]) })) }).parse(req.body);
  res.json({ item: await allocatePayment(tenantId, req.params.id, body.allocations.map((a) => ({ invoiceId: a.invoiceId, amountCents: parseMoneyToCents(a.amount) ?? 0 }))) });
}));

apiRouter.get('/invoices/:id/match-suggestions', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const inv = await prisma.invoice.findFirst({ where: { id: req.params.id, tenantId } });
  if (!inv) throw notFound('Invoice not found');
  const payments = await prisma.payment.findMany({ where: { tenantId }, include: { vendor: true, allocations: true }, orderBy: { paidAt: 'desc' }, take: 200 });
  const suggestions = payments.map((p) => {
    const allocated = p.allocations.reduce((a, x) => a + x.amountCents, 0);
    const remaining = p.amountCents - allocated;
    let score = 0; const reasons: string[] = [];
    if (inv.vendorId && p.vendorId === inv.vendorId) { score += 50; reasons.push('same vendor'); }
    if (remaining === inv.totalCents) { score += 40; reasons.push('exact amount match'); }
    else if (Math.abs(remaining - inv.totalCents) <= 100) { score += 25; reasons.push('amount within $1.00'); }
    if (inv.invoiceNumber && p.reference && p.reference.toLowerCase().includes(inv.invoiceNumber.toLowerCase())) { score += 40; reasons.push('reference contains invoice number'); }
    if (remaining <= 0) score -= 100;
    return { ...p, vendor_name: p.vendor?.name ?? null, allocated_cents: allocated, remaining_cents: remaining, score, reasons };
  }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
  res.json({ items: suggestions });
}));

apiRouter.get('/vendors', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); res.json({ items: await listVendors(tenantId) }); }));
apiRouter.get('/vendors/:id', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); res.json(await getVendor(tenantId, req.params.id)); }));
apiRouter.post('/vendors', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const body = z.object({ name: z.string().trim().min(1), taxId: z.string().trim().optional().nullable(), email: z.string().trim().optional().nullable(), bankName: z.string().trim().optional().nullable(), bankAccount: z.string().trim().optional().nullable(), currency: z.string().trim().optional().nullable(), status: z.enum(['active', 'unverified', 'blocked']).optional() }).parse(req.body); res.status(201).json({ item: await upsertVendor({ tenantId, name: body.name, taxId: body.taxId ?? null, email: body.email ?? null, bankName: body.bankName ?? null, bankAccount: body.bankAccount ?? null, currency: body.currency ?? 'USD', status: body.status ?? 'unverified' }) }); }));
apiRouter.patch('/vendors/:id/status', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const { status } = z.object({ status: z.enum(['active', 'unverified', 'blocked']) }).parse(req.body); res.json({ item: await updateVendorStatus(tenantId, req.params.id, status) }); }));

apiRouter.get('/mailboxes', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); res.json({ items: await listMailboxes(tenantId) }); }));
apiRouter.post('/mailboxes', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const body = z.object({ address: z.string().trim().email(), provider: z.string().optional(), imapHost: z.string().optional(), imapPort: z.number().optional(), imapUser: z.string().optional(), imapPassword: z.string().optional(), folder: z.string().optional() }).parse(req.body); res.status(201).json({ item: await createMailbox(tenantId, body) }); }));
apiRouter.post('/mailboxes/sync', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const body = z.object({ mailboxId: z.string().optional().nullable(), limit: z.number().optional() }).parse(req.body ?? {}); res.json(await syncMailbox(tenantId, { mailboxId: body.mailboxId ?? null, limit: body.limit })); }));

apiRouter.post('/emails/ingest', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const body = z.object({ messageId: z.string().optional(), fromAddress: z.string().min(3), fromName: z.string().optional().nullable(), toAddress: z.string().optional().nullable(), subject: z.string().min(1), receivedAt: z.string().optional().nullable(), bodyText: z.string().optional().nullable(), attachments: z.array(z.object({ filename: z.string(), mimeType: z.string(), contentBase64: z.string() })).optional() }).parse(req.body); const result = await ingestEmail(tenantId, { messageId: body.messageId || `<manual-${Date.now()}@finall.local>`, fromAddress: body.fromAddress, fromName: body.fromName ?? null, toAddress: body.toAddress ?? null, subject: body.subject, receivedAt: body.receivedAt ?? null, bodyText: body.bodyText ?? null, attachments: (body.attachments ?? []).map((a) => ({ filename: a.filename, mimeType: a.mimeType, content: Buffer.from(a.contentBase64, 'base64') })) }); res.status(201).json(result); }));
apiRouter.get('/emails', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const emails = await prisma.email.findMany({ where: { tenantId }, orderBy: { receivedAt: 'desc' }, take: 200, include: { _count: { select: { invoices: true } } } }); res.json({ items: emails.map((e) => ({ ...e, invoice_count: e._count.invoices })) }); }));

apiRouter.post('/audit/run', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); res.json(await runAudit(tenantId, 'manual')); }));
apiRouter.get('/audit/runs', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); res.json({ items: await listAuditRuns(tenantId) }); }));
apiRouter.get('/audit/findings', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const { status, severity } = req.query as Record<string, string | undefined>; res.json({ items: await listFindings(tenantId, { status, severity }) }); }));
apiRouter.patch('/audit/findings/:id', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); const { status } = z.object({ status: z.enum(['open', 'acknowledged', 'resolved', 'false_positive']) }).parse(req.body); const item = await updateFindingStatus(tenantId, req.params.id, status); if (!item) throw notFound('Finding not found'); res.json({ item }); }));

apiRouter.get('/events', asyncHandler(async (req: AuthedRequest, res: any) => { const { tenantId } = getAuth(req); res.json({ items: await listEvents(tenantId, 100) }); }));

// --- Gmail OAuth (one-click connect) ---
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
];

apiRouter.get('/integrations/gmail/connect', asyncHandler(async (req: AuthedRequest, res: any) => {
  const auth = getAuth(req);
  if (!config.google.clientId || !config.google.clientSecret) throw badRequest('Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend .env.');
  const state = signToken({ sub: auth.userId, tid: auth.tenantId, purpose: 'gmail_oauth' }, config.jwtSecret, 600);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', config.google.clientId);
  url.searchParams.set('redirect_uri', config.google.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('scope', GOOGLE_SCOPES.join(' '));
  url.searchParams.set('state', state);
  res.json({ url: url.toString() });
}));

apiRouter.post('/integrations/gmail/disconnect', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const body = z.object({ mailboxId: z.string() }).parse(req.body);
  const mb = await prisma.mailbox.findFirst({ where: { id: body.mailboxId, tenantId } });
  if (!mb) throw notFound('Mailbox not found');
  await prisma.mailbox.update({ where: { id: mb.id }, data: { status: 'disconnected', refreshToken: null, accessToken: null, tokenExpiry: null } });
  await logEvent(tenantId, 'mailbox.disconnected', `Mailbox disconnected: ${mb.address}`, 'mailbox', mb.id);
  res.json({ ok: true });
}));

gmailCallbackRouter.get('/gmail/callback', asyncHandler(async (req: any, res: any) => {
  const { code, state, error } = req.query as Record<string, string | undefined>;
  const fail = (message: string) => {
    const redirect = new URL('/inbox', config.appUrl);
    redirect.searchParams.set('gmail', 'error');
    redirect.searchParams.set('message', message);
    return res.redirect(redirect.toString());
  };
  if (error) return fail(error === 'access_denied' ? 'Access was denied on the Google consent screen.' : `Gmail connection failed: ${error}`);
  if (!code || !state) return fail('Missing OAuth code or state. Please try connecting again.');
  const payload = verifyToken(state, config.jwtSecret);
  if (!payload || payload.purpose !== 'gmail_oauth' || typeof payload.tid !== 'string') return fail('OAuth session expired or invalid. Please try connecting again.');

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: config.google.clientId, client_secret: config.google.clientSecret, redirect_uri: config.google.redirectUri, grant_type: 'authorization_code' }),
  });
  const tokenData = await tokenRes.json() as any;
  if (!tokenRes.ok) return fail(`Token exchange failed: ${tokenData.error_description || tokenData.error || 'unknown error'}`);

  const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
  const profile = await profileRes.json() as any;
  const email = String(profile.email || '').toLowerCase();
  if (!email) return fail('Could not determine Gmail address.');

  const tenantId = String(payload.tid);
  const existing = await prisma.mailbox.findFirst({ where: { tenantId, address: email, provider: 'gmail' } });
  const data = {
    address: email,
    provider: 'gmail',
    imapHost: null,
    imapPort: null,
    imapUser: email,
    imapPassword: null,
    refreshToken: tokenData.refresh_token || existing?.refreshToken || null,
    accessToken: tokenData.access_token || null,
    tokenExpiry: tokenData.expires_in ? new Date(Date.now() + Number(tokenData.expires_in) * 1000).toISOString() : null,
    oauthScope: tokenData.scope || GOOGLE_SCOPES.join(' '),
    status: 'active',
    folder: 'INBOX',
  };
  const mailbox = existing ? await prisma.mailbox.update({ where: { id: existing.id }, data }) : await prisma.mailbox.create({ data: { id: id('mbx'), tenantId, createdAt: nowIso(), lastSyncedAt: null, ...data } as any });
  await logEvent(tenantId, 'mailbox.connected', `Gmail connected: ${email}`, 'mailbox', mailbox.id);
  const redirect = new URL('/inbox', config.appUrl);
  redirect.searchParams.set('gmail', 'connected');
  redirect.searchParams.set('email', email);
  res.redirect(redirect.toString());
}));

apiRouter.get('/reminders', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const today = new Date().toISOString().slice(0, 10);
  const invoices = await prisma.invoice.findMany({ where: { tenantId, status: { in: ['pending', 'approved', 'scheduled', 'disputed'] } }, include: { vendor: true, allocations: true } });
  const items = invoices.map((inv) => {
    const paid = inv.allocations.reduce((a, x) => a + x.amountCents, 0);
    const balance = Math.max(0, inv.totalCents - paid);
    if (balance <= 0 || !inv.dueDate) return null;
    const due = inv.dueDate.slice(0, 10);
    const days = Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
    let kind: 'upcoming' | 'due_today' | 'overdue' | null = null;
    if (days < 0) kind = 'overdue';
    else if (days === 0) kind = 'due_today';
    else if (days <= 7) kind = 'upcoming';
    if (!kind) return null;
    return { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, vendorName: inv.vendor?.name ?? 'Unknown vendor', dueDate: due, daysUntilDue: days, balanceCents: balance, currency: inv.currency, kind, message: kind === 'overdue' ? `Invoice ${inv.invoiceNumber ?? inv.id.slice(-8)} from ${inv.vendor?.name ?? 'vendor'} is ${Math.abs(days)} day(s) overdue (${(balance/100).toFixed(2)} ${inv.currency}).` : kind === 'due_today' ? `Invoice ${inv.invoiceNumber ?? inv.id.slice(-8)} from ${inv.vendor?.name ?? 'vendor'} is due today (${(balance/100).toFixed(2)} ${inv.currency}).` : `Invoice ${inv.invoiceNumber ?? inv.id.slice(-8)} from ${inv.vendor?.name ?? 'vendor'} is due in ${days} day(s) (${(balance/100).toFixed(2)} ${inv.currency}).` };
  }).filter(Boolean).sort((a: any, b: any) => a.daysUntilDue - b.daysUntilDue);
  const summary = { overdue: items.filter((i: any) => i.kind === 'overdue').length, dueToday: items.filter((i: any) => i.kind === 'due_today').length, upcoming: items.filter((i: any) => i.kind === 'upcoming').length, totalBalanceCents: items.reduce((a: number, i: any) => a + i.balanceCents, 0) };
  res.json({ summary, items });
}));

apiRouter.post('/reminders/send', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const today = new Date().toISOString().slice(0, 10);
  const invoices = await prisma.invoice.findMany({ where: { tenantId, status: { in: ['pending', 'approved', 'scheduled', 'disputed'] } }, include: { vendor: true, allocations: true } });
  let count = 0;
  for (const inv of invoices) {
    const paid = inv.allocations.reduce((a, x) => a + x.amountCents, 0);
    const balance = Math.max(0, inv.totalCents - paid);
    if (balance <= 0 || !inv.dueDate) continue;
    const days = Math.round((Date.parse(inv.dueDate.slice(0,10) + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
    if (days > 7) continue;
    await logEvent(tenantId, 'reminder.sent', `Reminder: ${inv.invoiceNumber ?? inv.id} (${inv.vendor?.name ?? 'vendor'}) ${days < 0 ? `${Math.abs(days)}d overdue` : days === 0 ? 'due today' : `due in ${days}d`} - ${(balance/100).toFixed(2)} ${inv.currency}`, 'invoice', inv.id, { daysUntilDue: days, balanceCents: balance, channel: 'in-app' });
    count++;
  }
  res.json({ ok: true, remindersLogged: count, note: 'Reminders recorded in activity log. Configure email/WhatsApp providers for external delivery.' });
}));

apiRouter.post('/chat', asyncHandler(async (req: AuthedRequest, res: any) => {
  const { tenantId } = getAuth(req);
  const { question } = z.object({ question: z.string().min(1).max(500) }).parse(req.body);
  const q = question.toLowerCase();
  const invoices = await prisma.invoice.findMany({ where: { tenantId }, include: { vendor: true, allocations: true } });
  const payments = await prisma.payment.findMany({ where: { tenantId }, include: { vendor: true, allocations: true } });
  const findings = await prisma.finding.findMany({ where: { tenantId, status: { in: ['open', 'acknowledged'] } } });

  const money = (cents: number, currency = 'USD') => `${(cents/100).toFixed(2)} ${currency}`;
  let answer = '';

  if (q.includes('overdue')) {
    const today = new Date().toISOString().slice(0, 10);
    const overdue = invoices.filter((i) => !['paid','void'].includes(i.status) && i.dueDate && i.dueDate < today);
    const total = overdue.reduce((a, i) => a + Math.max(0, i.totalCents - i.allocations.reduce((s,al)=>s+al.amountCents,0)), 0);
    answer = `There are ${overdue.length} overdue invoice(s), total outstanding ${money(total)}. ` + overdue.slice(0,5).map((i)=>`${i.invoiceNumber ?? i.id.slice(-8)} (${i.vendor?.name ?? 'Unknown'}) - ${money(Math.max(0,i.totalCents-i.allocations.reduce((s,al)=>s+al.amountCents,0)), i.currency)}, due ${i.dueDate}`).join('; ');
  } else if (q.includes('unpaid') || q.includes('outstanding') || q.includes('owe')) {
    const unpaid = invoices.filter((i) => !['paid','void'].includes(i.status));
    const total = unpaid.reduce((a, i) => a + Math.max(0, i.totalCents - i.allocations.reduce((s,al)=>s+al.amountCents,0)), 0);
    answer = `You have ${unpaid.length} unpaid/open invoice(s) with outstanding balance ${money(total)}.`;
  } else if (q.includes('paid')) {
    const paid = invoices.filter((i) => i.status === 'paid');
    const total = paid.reduce((a,i)=>a+i.totalCents,0);
    answer = `${paid.length} invoice(s) are marked paid, totaling ${money(total)}.`;
  } else if (q.includes('duplicate')) {
    const dups = findings.filter((f) => f.ruleCode.startsWith('DUP_'));
    answer = dups.length ? `Found ${dups.length} duplicate-related open finding(s): ` + dups.slice(0,5).map((f)=>f.title).join('; ') : 'No duplicate findings are currently open.';
  } else if (q.includes('finding') || q.includes('risk') || q.includes('audit')) {
    const critical = findings.filter((f)=>f.severity==='critical').length;
    const high = findings.filter((f)=>f.severity==='high').length;
    const risk = findings.filter((f)=>['critical','high'].includes(f.severity)).reduce((a,f)=>a+f.amountImpactCents,0);
    answer = `There are ${findings.length} open/acknowledged findings (${critical} critical, ${high} high), at-risk amount ${money(risk)}.`;
  } else if (q.includes('vendor')) {
    const names = Array.from(new Set(invoices.map((i)=>i.vendor?.name).filter(Boolean)));
    answer = `You have ${names.length} vendor(s) with invoices: ${names.slice(0,10).join(', ')}${names.length>10?'…':''}.`;
  } else if (q.includes('payment')) {
    const total = payments.reduce((a,p)=>a+p.amountCents,0);
    const unmatched = payments.filter((p)=>p.allocations.reduce((a,x)=>a+x.amountCents,0)===0).length;
    answer = `Recorded ${payments.length} payment(s) totaling ${money(total)}. ${unmatched} payment(s) are unmatched.`;
  } else if (q.includes('total') || q.includes('spend') || q.includes('summary')) {
    const total = invoices.reduce((a,i)=>a+i.totalCents,0);
    const outstanding = invoices.filter((i)=>!['paid','void'].includes(i.status)).reduce((a,i)=>a+Math.max(0,i.totalCents-i.allocations.reduce((s,al)=>s+al.amountCents,0)),0);
    answer = `Invoice summary: ${invoices.length} invoice(s), total billed ${money(total)}, outstanding ${money(outstanding)}, ${payments.length} payment(s) recorded, ${findings.length} open findings.`;
  } else {
    const total = invoices.reduce((a,i)=>a+i.totalCents,0);
    const outstanding = invoices.filter((i)=>!['paid','void'].includes(i.status)).reduce((a,i)=>a+Math.max(0,i.totalCents-i.allocations.reduce((s,al)=>s+al.amountCents,0)),0);
    answer = `I can answer questions about overdue invoices, unpaid/outstanding balances, payments, duplicates, audit findings, vendors, and totals. Current snapshot: ${invoices.length} invoices (${money(total)} billed, ${money(outstanding)} outstanding), ${payments.length} payments, ${findings.length} open findings.`;
  }

  res.json({ question, answer, source: 'database', generatedAt: nowIso() });
}));

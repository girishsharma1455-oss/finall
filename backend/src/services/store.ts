import { prisma } from '../db/index.js';
import { id, nowIso, slugify } from '../lib/ids.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';

export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export async function createTenantWithOwner(input: { companyName: string; name: string; email: string; passwordHash: string }) {
  const existing = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
  if (existing) throw conflict('An account with this email already exists');

  const tenantId = id('ten');
  const userId = id('usr');
  const now = nowIso();
  const base = slugify(input.companyName);
  let slug = base;
  for (let i = 2; await prisma.tenant.findUnique({ where: { slug } }); i++) slug = `${base}-${i}`;

  await prisma.$transaction(async (tx) => {
    await tx.tenant.create({ data: { id: tenantId, name: input.companyName.trim(), slug, plan: 'trial', createdAt: now } });
    await tx.user.create({ data: { id: userId, tenantId, email: input.email.toLowerCase().trim(), name: input.name.trim(), passwordHash: input.passwordHash, role: 'owner', createdAt: now } });
    await tx.event.create({ data: { id: id('evt'), tenantId, type: 'tenant.created', message: `Workspace "${input.companyName.trim()}" created`, entityType: 'tenant', entityId: tenantId, metadataJson: null, createdAt: now } });
  });

  return { tenantId, userId, slug };
}

export async function getUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
}

export async function getUserById(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: { id: true, tenantId: true, email: true, name: true, role: true, createdAt: true } });
}

export async function getTenantById(tenantId: string) {
  return prisma.tenant.findUnique({ where: { id: tenantId } });
}

export async function logEvent(tenantId: string, type: string, message: string, entityType?: string | null, entityId?: string | null, meta?: unknown) {
  await prisma.event.create({
    data: { id: id('evt'), tenantId, type, message, entityType: entityType ?? null, entityId: entityId ?? null, metadataJson: meta === undefined ? null : JSON.stringify(meta), createdAt: nowIso() },
  });
}

export async function listEvents(tenantId: string, limit = 50) {
  return prisma.event.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: limit });
}

export async function upsertVendor(input: {
  tenantId: string;
  name: string;
  taxId?: string | null;
  email?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  currency?: string | null;
  status?: string;
}) {
  const name = input.name.trim();
  if (!name) throw badRequest('Vendor name is required');
  const normalized = normalizeName(name);
  const existing = await prisma.vendor.findUnique({ where: { tenantId_normalizedName: { tenantId: input.tenantId, normalizedName: normalized } } });
  if (existing) {
    return prisma.vendor.update({
      where: { id: existing.id },
      data: {
        taxId: input.taxId ?? existing.taxId,
        email: input.email ?? existing.email,
        bankName: input.bankName ?? existing.bankName,
        bankAccount: input.bankAccount ?? existing.bankAccount,
        currency: input.currency ?? existing.currency,
      },
    });
  }
  const vendor = await prisma.vendor.create({
    data: {
      id: id('ven'),
      tenantId: input.tenantId,
      name,
      normalizedName: normalized,
      taxId: input.taxId ?? null,
      email: input.email ?? null,
      bankName: input.bankName ?? null,
      bankAccount: input.bankAccount ?? null,
      currency: input.currency ?? 'USD',
      status: input.status ?? 'unverified',
      notes: null,
      createdAt: nowIso(),
    },
  });
  await logEvent(input.tenantId, 'vendor.created', `Vendor "${name}" created`, 'vendor', vendor.id);
  return vendor;
}

export async function listVendors(tenantId: string) {
  const vendors = await prisma.vendor.findMany({ where: { tenantId }, orderBy: { name: 'asc' } });
  const results = [] as any[];
  for (const v of vendors) {
    const invoiceCount = await prisma.invoice.count({ where: { vendorId: v.id } });
    const billed = await prisma.invoice.aggregate({ where: { vendorId: v.id, NOT: { status: 'void' } }, _sum: { totalCents: true } });
    const paid = await prisma.payment.aggregate({ where: { vendorId: v.id }, _sum: { amountCents: true } });
    results.push({ ...v, invoice_count: invoiceCount, billed_cents: billed._sum.totalCents ?? 0, paid_cents: paid._sum.amountCents ?? 0 });
  }
  return results;
}

export async function getVendor(tenantId: string, vendorId: string) {
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, tenantId } });
  if (!vendor) throw notFound('Vendor not found');
  const invoices = await prisma.invoice.findMany({ where: { tenantId, vendorId }, orderBy: { issueDate: 'desc' }, take: 100 });
  const payments = await prisma.payment.findMany({ where: { tenantId, vendorId }, orderBy: { paidAt: 'desc' }, take: 100 });
  const invoiceIds = invoices.map((i) => i.id);
  const findings = await prisma.finding.findMany({
    where: { tenantId, OR: [{ entityType: 'vendor', entityId: vendorId }, ...(invoiceIds.length ? [{ entityType: 'invoice', entityId: { in: invoiceIds } }] : [])] },
    orderBy: { lastSeenAt: 'desc' },
    take: 100,
  });
  return { vendor, invoices, payments, findings };
}

export async function updateVendorStatus(tenantId: string, vendorId: string, status: string) {
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, tenantId } });
  if (!vendor) throw notFound('Vendor not found');
  const updated = await prisma.vendor.update({ where: { id: vendorId }, data: { status } });
  await logEvent(tenantId, 'vendor.status_changed', `Vendor "${vendor.name}" marked ${status}`, 'vendor', vendorId, { status });
  return updated;
}

export async function vendorKnownBankAccounts(tenantId: string, vendorId: string): Promise<string[]> {
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, tenantId }, select: { bankAccount: true } });
  const invs = await prisma.invoice.findMany({ where: { tenantId, vendorId, bankAccount: { not: null } }, select: { bankAccount: true } });
  const set = new Set<string>();
  if (vendor?.bankAccount) set.add(vendor.bankAccount);
  for (const i of invs) if (i.bankAccount) set.add(i.bankAccount);
  return Array.from(set);
}

export async function getInvoiceDetail(tenantId: string, invoiceId: string) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, tenantId },
    include: { vendor: true, email: true },
  });
  if (!invoice) return null;
  const lines = await prisma.invoiceLine.findMany({ where: { invoiceId }, orderBy: { lineNo: 'asc' } });
  const allocations = await prisma.paymentAllocation.findMany({ where: { invoiceId }, include: { payment: true }, orderBy: { createdAt: 'desc' } });
  const findings = await prisma.finding.findMany({ where: { tenantId, entityType: 'invoice', entityId: invoiceId }, orderBy: { lastSeenAt: 'desc' } });
  const paidCents = allocations.reduce((a, r) => a + r.amountCents, 0);
  return {
    ...invoice,
    vendor_name: invoice.vendor?.name ?? null,
    vendor_normalized_name: invoice.vendor?.normalizedName ?? null,
    vendor_status: invoice.vendor?.status ?? null,
    vendor_bank_account: invoice.vendor?.bankAccount ?? null,
    email_subject: invoice.email?.subject ?? null,
    email_from: invoice.email?.fromAddress ?? null,
    email_received_at: invoice.email?.receivedAt ?? null,
    lines,
    allocations: allocations.map((a) => ({ ...a, paid_at: a.payment.paidAt, method: a.payment.method, reference: a.payment.reference, bank_reference: a.payment.bankReference, memo: a.payment.memo, payment_amount_cents: a.payment.amountCents })),
    findings,
    paid_cents: paidCents,
    balance_cents: invoice.totalCents - paidCents,
  };
}

export async function listInvoices(tenantId: string, opts: { status?: string; q?: string; vendorId?: string; limit?: number } = {}) {
  const invoices = await prisma.invoice.findMany({
    where: {
      tenantId,
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.vendorId ? { vendorId: opts.vendorId } : {}),
      ...(opts.q ? { OR: [{ invoiceNumber: { contains: opts.q } }, { poNumber: { contains: opts.q } }, { vendor: { name: { contains: opts.q } } }] } : {}),
    },
    include: { vendor: true, allocations: true, _count: { select: { allocations: true } } },
    orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    take: Math.min(opts.limit ?? 200, 500),
  });
  const out: any[] = [];
  for (const inv of invoices) {
    const paid = inv.allocations.reduce((a, x) => a + x.amountCents, 0);
    const openFindings = await prisma.finding.count({ where: { tenantId, entityType: 'invoice', entityId: inv.id, status: { in: ['open', 'acknowledged'] } } });
    out.push({ ...inv, vendor_name: inv.vendor?.name ?? null, paid_cents: paid, open_findings: openFindings });
  }
  return out;
}

export async function listPayments(tenantId: string, opts: { vendorId?: string; q?: string; limit?: number } = {}) {
  const payments = await prisma.payment.findMany({
    where: {
      tenantId,
      ...(opts.vendorId ? { vendorId: opts.vendorId } : {}),
      ...(opts.q ? { OR: [{ reference: { contains: opts.q } }, { memo: { contains: opts.q } }, { vendor: { name: { contains: opts.q } } }] } : {}),
    },
    include: { vendor: true, allocations: true },
    orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
    take: Math.min(opts.limit ?? 200, 500),
  });
  return payments.map((p) => ({ ...p, vendor_name: p.vendor?.name ?? null, allocated_cents: p.allocations.reduce((a, x) => a + x.amountCents, 0) }));
}

export async function reconcileInvoiceStatuses(tenantId: string) {
  const invoices = await prisma.invoice.findMany({ where: { tenantId, status: { notIn: ['void', 'disputed'] } }, include: { allocations: true } });
  for (const inv of invoices) {
    const paid = inv.allocations.reduce((a, x) => a + x.amountCents, 0);
    let next = inv.status;
    if (paid <= 0) next = inv.status === 'approved' || inv.status === 'scheduled' ? inv.status : 'pending';
    else if (paid + 1 < inv.totalCents) next = 'scheduled';
    else next = 'paid';
    if (next !== inv.status) await prisma.invoice.update({ where: { id: inv.id }, data: { status: next } });
  }
}

export async function createPayment(tenantId: string, input: {
  vendorId?: string | null;
  paidAt: string;
  amountCents: number;
  currency?: string;
  method?: string;
  reference?: string | null;
  bankReference?: string | null;
  memo?: string | null;
  source?: string;
  allocations?: { invoiceId: string; amountCents: number }[];
}) {
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) throw badRequest('amountCents must be a positive integer');
  const paymentId = id('pay');
  const now = nowIso();
  await prisma.$transaction(async (tx) => {
    await tx.payment.create({
      data: {
        id: paymentId, tenantId, vendorId: input.vendorId ?? null, paidAt: input.paidAt, amountCents: Math.round(input.amountCents), currency: input.currency ?? 'USD', method: input.method ?? 'ach', reference: input.reference ?? null, bankReference: input.bankReference ?? null, memo: input.memo ?? null, source: input.source ?? 'manual', createdAt: now,
      },
    });
    for (const a of input.allocations ?? []) {
      const inv = await tx.invoice.findFirst({ where: { id: a.invoiceId, tenantId } });
      if (!inv) throw badRequest(`Invoice not found: ${a.invoiceId}`);
      await tx.paymentAllocation.create({ data: { id: id('pal'), tenantId, paymentId, invoiceId: a.invoiceId, amountCents: Math.round(a.amountCents), createdAt: now } });
    }
  });
  await reconcileInvoiceStatuses(tenantId);
  await logEvent(tenantId, 'payment.created', `Payment recorded (${(input.amountCents / 100).toFixed(2)} ${input.currency ?? 'USD'})`, 'payment', paymentId);
  return prisma.payment.findUnique({ where: { id: paymentId } });
}

export async function allocatePayment(tenantId: string, paymentId: string, allocations: { invoiceId: string; amountCents: number }[]) {
  const payment = await prisma.payment.findFirst({ where: { id: paymentId, tenantId } });
  if (!payment) throw badRequest('Payment not found');
  await prisma.$transaction(async (tx) => {
    await tx.paymentAllocation.deleteMany({ where: { paymentId, tenantId } });
    for (const a of allocations) {
      const inv = await tx.invoice.findFirst({ where: { id: a.invoiceId, tenantId } });
      if (!inv) throw badRequest(`Invoice not found: ${a.invoiceId}`);
      await tx.paymentAllocation.create({ data: { id: id('pal'), tenantId, paymentId, invoiceId: a.invoiceId, amountCents: Math.round(a.amountCents), createdAt: nowIso() } });
    }
  });
  await reconcileInvoiceStatuses(tenantId);
  await logEvent(tenantId, 'payment.allocated', `Payment allocations updated`, 'payment', paymentId);
  return prisma.payment.findUnique({ where: { id: paymentId } });
}

export async function setInvoiceStatus(tenantId: string, invoiceId: string, status: string) {
  const inv = await prisma.invoice.findFirst({ where: { id: invoiceId, tenantId } });
  if (!inv) throw badRequest('Invoice not found');
  await prisma.invoice.update({ where: { id: invoiceId }, data: { status } });
  await logEvent(tenantId, 'invoice.status_changed', `Invoice ${inv.invoiceNumber ?? invoiceId} marked ${status}`, 'invoice', invoiceId, { status });
  return getInvoiceDetail(tenantId, invoiceId);
}

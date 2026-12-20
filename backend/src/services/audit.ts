import { prisma } from '../db/index.js';
import { config } from '../config.js';
import { id, nowIso } from '../lib/ids.js';
import { daysBetween, todayIso } from '../lib/dates.js';
import { logEvent, reconcileInvoiceStatuses, vendorKnownBankAccounts } from './store.js';

type Severity = 'critical' | 'high' | 'medium' | 'low';
type Candidate = { ruleCode: string; severity: Severity; entityType: 'invoice' | 'payment' | 'vendor' | 'email'; entityId: string; entityLabel: string; title: string; detail: string; amountImpactCents: number; currency: string; metadata?: Record<string, unknown> };

function push(list: Candidate[], c: Candidate) { if (c.entityId) list.push(c); }

export async function runAudit(tenantId: string, trigger: 'manual' | 'scheduled' | 'ingest' = 'manual') {
  const started = Date.now();
  const runId = id('aud');
  const startedAt = nowIso();
  await prisma.auditRun.create({ data: { id: runId, tenantId, trigger, startedAt, status: 'running', invoicesScanned: 0, paymentsScanned: 0, findingsCount: 0, atRiskCents: 0 } });

  try {
    await reconcileInvoiceStatuses(tenantId);
    const invoices = await prisma.invoice.findMany({ where: { tenantId }, include: { vendor: true, lines: true, allocations: { include: { payment: true } } } });
    const payments = await prisma.payment.findMany({ where: { tenantId }, include: { vendor: true, allocations: true } });
    const pos = await prisma.purchaseOrder.findMany({ where: { tenantId } });

    const poByNumber = new Map<string, any>();
    for (const po of pos) poByNumber.set(po.poNumber.toLowerCase(), po);

    const candidates: Candidate[] = [];
    const today = todayIso();

    // Duplicate invoice number per vendor
    const byVendorNumber = new Map<string, any[]>();
    for (const inv of invoices) {
      if (inv.status === 'void' || !inv.invoiceNumber) continue;
      const key = `${inv.vendorId ?? 'none'}::${inv.invoiceNumber.trim().toLowerCase()}`;
      const arr = byVendorNumber.get(key) ?? []; arr.push(inv); byVendorNumber.set(key, arr);
    }
    for (const [, group] of byVendorNumber) {
      if (group.length < 2) continue;
      for (const inv of group) push(candidates, { ruleCode: 'DUP_INVOICE', severity: 'critical', entityType: 'invoice', entityId: inv.id, entityLabel: `${inv.vendor?.name ?? 'Unknown vendor'} / ${inv.invoiceNumber}`, title: 'Duplicate invoice number for the same vendor', detail: `Invoice number "${inv.invoiceNumber}" appears ${group.length} times for this vendor. This is a common double-billing pattern.`, amountImpactCents: inv.totalCents, currency: inv.currency, metadata: { duplicateCount: group.length } });
    }

    // Duplicate attachment hash across invoices
    const attachments = await prisma.attachment.findMany({ where: { tenantId }, include: { invoices: true } });
    const bySha = new Map<string, any[]>();
    for (const a of attachments) { if (!a.sha256) continue; const arr = bySha.get(a.sha256) ?? []; arr.push(a); bySha.set(a.sha256, arr); }
    for (const [sha, group] of bySha) {
      const invIds = Array.from(new Set(group.flatMap((a: any) => a.invoices.map((i: any) => i.id))));
      if (invIds.length < 2) continue;
      for (const invId of invIds) {
        const inv = invoices.find((i) => i.id === invId);
        if (!inv || inv.status === 'void') continue;
        push(candidates, { ruleCode: 'DUP_ATTACHMENT', severity: 'critical', entityType: 'invoice', entityId: inv.id, entityLabel: `${inv.vendor?.name ?? 'Unknown vendor'} / ${inv.invoiceNumber ?? inv.id.slice(-8)}`, title: 'Same invoice file attached to multiple records', detail: `The same attachment (sha256 ${sha.slice(0, 12)}…) was used to create ${invIds.length} invoice records.`, amountImpactCents: inv.totalCents, currency: inv.currency, metadata: { sha256: sha, invoiceIds: invIds } });
      }
    }

    for (const inv of invoices) {
      if (inv.status === 'void') continue;
      const total = inv.totalCents || 0;
      const subtotal = inv.subtotalCents || 0;
      const tax = inv.taxCents || 0;
      const lineSum = inv.lines.reduce((a, l) => a + l.amountCents, 0);
      const paid = inv.allocations.reduce((a, al) => a + al.amountCents, 0);
      const balance = total - paid;
      const label = `${inv.vendor?.name ?? 'Unknown vendor'} / ${inv.invoiceNumber ?? inv.id.slice(-8)}`;

      if (!inv.invoiceNumber || !inv.issueDate || total <= 0 || !inv.vendor?.name) {
        const missing = [!inv.vendor?.name ? 'vendor' : null, !inv.invoiceNumber ? 'invoice number' : null, !inv.issueDate ? 'invoice date' : null, total <= 0 ? 'total' : null].filter(Boolean);
        push(candidates, { ruleCode: 'INCOMPLETE_INVOICE', severity: 'high', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice is missing critical fields', detail: `Missing: ${missing.join(', ')}. Incomplete invoices should not be approved for payment.`, amountImpactCents: total, currency: inv.currency, metadata: { missing } });
      }

      if (lineSum > 0 && total > 0) {
        const diff = Math.abs(lineSum + tax - total);
        if (diff > 5) push(candidates, { ruleCode: 'AMOUNT_MISMATCH', severity: diff > 100 ? 'high' : 'medium', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Line items + tax do not equal the invoice total', detail: `Line items sum to ${(lineSum / 100).toFixed(2)}, tax is ${(tax / 100).toFixed(2)}, but total is ${(total / 100).toFixed(2)} (difference ${(diff / 100).toFixed(2)} ${inv.currency}).`, amountImpactCents: diff, currency: inv.currency, metadata: { lineSum, tax, total, diff } });
      } else if (subtotal > 0 && total > 0) {
        const diff = Math.abs(subtotal + tax - total);
        if (diff > 5) push(candidates, { ruleCode: 'AMOUNT_MISMATCH', severity: diff > 100 ? 'high' : 'medium', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Subtotal + tax does not equal the invoice total', detail: `Subtotal ${(subtotal / 100).toFixed(2)} + tax ${(tax / 100).toFixed(2)} != total ${(total / 100).toFixed(2)} (difference ${(diff / 100).toFixed(2)} ${inv.currency}).`, amountImpactCents: diff, currency: inv.currency, metadata: { subtotal, tax, total, diff } });
      }

      if (total >= config.approvalThresholdCents && !inv.poNumber) {
        push(candidates, { ruleCode: 'MISSING_PO', severity: 'high', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'High-value invoice has no purchase order', detail: `Invoice total ${(total / 100).toFixed(2)} ${inv.currency} meets/exceeds the approval threshold (${(config.approvalThresholdCents / 100).toFixed(2)}), but no PO number was found.`, amountImpactCents: total, currency: inv.currency, metadata: { threshold: config.approvalThresholdCents } });
      }

      if (inv.poNumber) {
        const po = poByNumber.get(inv.poNumber.toLowerCase());
        if (!po) {
          push(candidates, { ruleCode: 'PO_NOT_FOUND', severity: 'high', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Referenced purchase order was not found', detail: `Invoice references PO "${inv.poNumber}" but no matching PO exists in the system.`, amountImpactCents: total, currency: inv.currency, metadata: { poNumber: inv.poNumber } });
        } else {
          if (po.vendorId && inv.vendorId && po.vendorId !== inv.vendorId) push(candidates, { ruleCode: 'PO_VENDOR_MISMATCH', severity: 'critical', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice vendor does not match the purchase order vendor', detail: `Invoice references PO "${inv.poNumber}" which belongs to a different vendor.`, amountImpactCents: total, currency: inv.currency, metadata: { poNumber: inv.poNumber, poVendorId: po.vendorId, invoiceVendorId: inv.vendorId } });
          if (po.totalCents > 0 && total > po.totalCents + 100) push(candidates, { ruleCode: 'PO_AMOUNT_EXCEEDED', severity: 'high', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice amount exceeds the purchase order', detail: `Invoice total ${(total / 100).toFixed(2)} ${inv.currency} exceeds PO "${inv.poNumber}" total ${(po.totalCents / 100).toFixed(2)} ${po.currency}.`, amountImpactCents: total - po.totalCents, currency: inv.currency, metadata: { poNumber: inv.poNumber, poTotalCents: po.totalCents, invoiceTotalCents: total } });
          if (po.status === 'closed' || po.status === 'cancelled') push(candidates, { ruleCode: 'PO_NOT_OPEN', severity: 'medium', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice references a closed/cancelled purchase order', detail: `PO "${inv.poNumber}" is ${po.status}.`, amountImpactCents: total, currency: inv.currency, metadata: { poNumber: inv.poNumber, poStatus: po.status } });
        }
      }

      if (!inv.vendorId || inv.vendor?.status === 'unverified') {
        push(candidates, { ruleCode: 'UNVERIFIED_VENDOR', severity: total >= config.approvalThresholdCents ? 'high' : 'medium', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Vendor is not verified', detail: `The vendor for this invoice is ${inv.vendorId ? 'marked unverified' : 'unknown'}. Verify vendor identity and bank details before paying.`, amountImpactCents: total, currency: inv.currency });
      }

      if (inv.vendorId && inv.bankAccount) {
        const known = await vendorKnownBankAccounts(tenantId, inv.vendorId);
        const norm = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
        const knownNorm = known.map(norm).filter(Boolean);
        const invNorm = norm(inv.bankAccount);
        if (knownNorm.length > 0 && invNorm && !knownNorm.includes(invNorm)) {
          push(candidates, { ruleCode: 'BANK_ACCOUNT_CHANGED', severity: 'critical', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Bank account differs from the vendor’s known account', detail: `Invoice bank account ends with ${inv.bankAccount.slice(-4)} but the vendor's known account ends with ${(known[0] || '').slice(-4)}. This is a high-risk payment-redirection signal.`, amountImpactCents: total, currency: inv.currency, metadata: { invoiceBankAccount: inv.bankAccount, knownBankAccounts: known } });
        }
      }

      if (inv.dueDate && balance > 1 && inv.status !== 'paid' && inv.status !== 'void') {
        const overdueDays = daysBetween(inv.dueDate, today);
        if (overdueDays > 0) push(candidates, { ruleCode: 'OVERDUE_UNPAID', severity: overdueDays > 30 ? 'high' : overdueDays > 7 ? 'medium' : 'low', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice is overdue and not fully paid', detail: `Due ${inv.dueDate} (${overdueDays} day(s) overdue). Outstanding balance ${(balance / 100).toFixed(2)} ${inv.currency}.`, amountImpactCents: balance, currency: inv.currency, metadata: { dueDate: inv.dueDate, overdueDays, balanceCents: balance } });
      }

      if (paid > total + 1 && total > 0) push(candidates, { ruleCode: 'OVERPAID', severity: 'high', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice appears overpaid', detail: `Allocated payments total ${(paid / 100).toFixed(2)} ${inv.currency} but invoice total is ${(total / 100).toFixed(2)} ${inv.currency}.`, amountImpactCents: paid - total, currency: inv.currency, metadata: { paidCents: paid, totalCents: total } });

      if (paid > 0 && Math.abs(paid - total) > 1 && paid < total - 1) push(candidates, { ruleCode: 'PARTIAL_PAYMENT', severity: 'low', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice is partially paid', detail: `Paid ${(paid / 100).toFixed(2)} of ${(total / 100).toFixed(2)} ${inv.currency}; remaining ${(balance / 100).toFixed(2)}.`, amountImpactCents: balance, currency: inv.currency, metadata: { paidCents: paid, totalCents: total, balanceCents: balance } });

      if (inv.dueDate && paid > 0) {
        const lastPaidAt = inv.allocations.map((a) => a.payment.paidAt).sort().at(-1);
        if (lastPaidAt) {
          const lateDays = daysBetween(inv.dueDate, lastPaidAt.slice(0, 10));
          if (lateDays > 0) push(candidates, { ruleCode: 'LATE_PAYMENT', severity: lateDays > 14 ? 'medium' : 'low', entityType: 'invoice', entityId: inv.id, entityLabel: label, title: 'Invoice was paid after the due date', detail: `Due ${inv.dueDate}, last payment recorded ${lastPaidAt.slice(0, 10)} (${lateDays} day(s) late).`, amountImpactCents: total, currency: inv.currency, metadata: { dueDate: inv.dueDate, lastPaidAt, lateDays } });
        }
      }
    }

    // Payment rules
    const payByRef = new Map<string, any[]>();
    for (const p of payments) {
      const allocated = p.allocations.reduce((a, x) => a + x.amountCents, 0);
      const amt = p.amountCents || 0;
      const label = `${p.vendor?.name ?? 'Unknown vendor'} / ${p.reference ?? p.id.slice(-8)}`;
      if (allocated === 0) push(candidates, { ruleCode: 'UNMATCHED_PAYMENT', severity: 'medium', entityType: 'payment', entityId: p.id, entityLabel: label, title: 'Payment is not matched to any invoice', detail: `Payment of ${(amt / 100).toFixed(2)} ${p.currency} has no invoice allocation.`, amountImpactCents: amt, currency: p.currency, metadata: { amountCents: amt } });
      else if (Math.abs(allocated - amt) > 1) push(candidates, { ruleCode: 'PAYMENT_ALLOCATION_MISMATCH', severity: 'high', entityType: 'payment', entityId: p.id, entityLabel: label, title: 'Payment allocations do not match the payment amount', detail: `Payment is ${(amt / 100).toFixed(2)} ${p.currency} but allocated total is ${(allocated / 100).toFixed(2)} ${p.currency}.`, amountImpactCents: Math.abs(allocated - amt), currency: p.currency, metadata: { amountCents: amt, allocatedCents: allocated } });
      if (p.reference) {
        const key = `${p.vendorId ?? 'none'}::${p.reference.trim().toLowerCase()}::${amt}::${p.paidAt.slice(0, 10)}`;
        const arr = payByRef.get(key) ?? []; arr.push(p); payByRef.set(key, arr);
      }
    }
    for (const [, group] of payByRef) {
      if (group.length < 2) continue;
      for (const p of group) push(candidates, { ruleCode: 'DUP_PAYMENT', severity: 'critical', entityType: 'payment', entityId: p.id, entityLabel: `${p.vendor?.name ?? 'Unknown vendor'} / ${p.reference ?? p.id.slice(-8)}`, title: 'Possible duplicate payment', detail: `Same vendor/reference/amount/date appears ${group.length} times (${p.reference}).`, amountImpactCents: p.amountCents, currency: p.currency, metadata: { duplicateCount: group.length, reference: p.reference } });
    }

    // Persist findings
    const now = nowIso();
    const seen = new Set<string>();
    for (const c of candidates) {
      const key = `${c.ruleCode}::${c.entityType}::${c.entityId}`;
      seen.add(key);
      const existing = await prisma.finding.findFirst({ where: { tenantId, ruleCode: c.ruleCode, entityType: c.entityType, entityId: c.entityId, status: { in: ['open', 'acknowledged'] } } });
      if (existing) {
        await prisma.finding.update({ where: { id: existing.id }, data: { auditRunId: runId, severity: c.severity, title: c.title, detail: c.detail, amountImpactCents: c.amountImpactCents, currency: c.currency, metadataJson: c.metadata ? JSON.stringify(c.metadata) : null, lastSeenAt: now, entityLabel: c.entityLabel } });
      } else {
        await prisma.finding.create({ data: { id: id('fnd'), tenantId, auditRunId: runId, ruleCode: c.ruleCode, severity: c.severity, entityType: c.entityType, entityId: c.entityId, entityLabel: c.entityLabel, title: c.title, detail: c.detail, amountImpactCents: c.amountImpactCents, currency: c.currency, status: 'open', metadataJson: c.metadata ? JSON.stringify(c.metadata) : null, firstSeenAt: now, lastSeenAt: now, resolvedAt: null } });
      }
    }
    const open = await prisma.finding.findMany({ where: { tenantId, status: 'open' } });
    let resolved = 0;
    for (const f of open) {
      const key = `${f.ruleCode}::${f.entityType}::${f.entityId}`;
      if (!seen.has(key)) { await prisma.finding.update({ where: { id: f.id }, data: { status: 'resolved', resolvedAt: now, lastSeenAt: now } }); resolved++; }
    }

    const atRisk = candidates.filter((c) => c.severity === 'critical' || c.severity === 'high').reduce((a, c) => a + (c.amountImpactCents || 0), 0);
    const summary = { trigger, invoicesScanned: invoices.length, paymentsScanned: payments.length, findings: candidates.length, bySeverity: { critical: candidates.filter((c) => c.severity === 'critical').length, high: candidates.filter((c) => c.severity === 'high').length, medium: candidates.filter((c) => c.severity === 'medium').length, low: candidates.filter((c) => c.severity === 'low').length }, autoResolved: resolved, atRiskCents: atRisk };
    await prisma.auditRun.update({ where: { id: runId }, data: { finishedAt: nowIso(), durationMs: Date.now() - started, invoicesScanned: invoices.length, paymentsScanned: payments.length, findingsCount: candidates.length, atRiskCents: atRisk, status: 'completed', summaryJson: JSON.stringify(summary) } });
    await logEvent(tenantId, 'audit.completed', `Audit completed: ${summary.findings} finding(s), ${(summary.atRiskCents / 100).toFixed(2)} at risk`, 'audit_run', runId, summary);
    return { runId, summary };
  } catch (err) {
    await prisma.auditRun.update({ where: { id: runId }, data: { status: 'failed', finishedAt: nowIso(), durationMs: Date.now() - started, summaryJson: JSON.stringify({ error: String(err) }) } }).catch(() => {});
    throw err;
  }
}

export async function listFindings(tenantId: string, opts: { status?: string; severity?: string; limit?: number } = {}) {
  return prisma.finding.findMany({ where: { tenantId, ...(opts.status ? { status: opts.status } : {}), ...(opts.severity ? { severity: opts.severity } : {}) }, orderBy: [{ severity: 'asc' }, { lastSeenAt: 'desc' }], take: Math.min(opts.limit ?? 300, 1000) });
}

export async function updateFindingStatus(tenantId: string, findingId: string, status: string) {
  const f = await prisma.finding.findFirst({ where: { id: findingId, tenantId } });
  if (!f) return null;
  return prisma.finding.update({ where: { id: findingId }, data: { status, resolvedAt: status === 'resolved' || status === 'false_positive' ? nowIso() : null, lastSeenAt: nowIso() } });
}

export async function listAuditRuns(tenantId: string, limit = 30) {
  return prisma.auditRun.findMany({ where: { tenantId }, orderBy: { startedAt: 'desc' }, take: limit });
}

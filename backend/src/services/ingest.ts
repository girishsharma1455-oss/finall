import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../db/index.js';
import { config } from '../config.js';
import { id, nowIso, sha256 } from '../lib/ids.js';
import { badRequest } from '../lib/errors.js';
import { attachmentToText, extractInvoice, type ExtractedInvoice } from './extractor.js';
import { logEvent, upsertVendor } from './store.js';

export type IncomingAttachment = { filename: string; mimeType: string; content: Buffer };
export type IncomingEmail = {
  messageId: string; fromAddress: string; fromName?: string | null; toAddress?: string | null;
  subject: string; receivedAt?: string | null; bodyText?: string | null; bodyHtml?: string | null;
  attachments?: IncomingAttachment[]; mailboxId?: string | null;
};

const INVOICE_HINT = /\b(invoice|inv[#\-\s]|tax\s*invoice|amount\s*due|total\s*due|bill\s*to|remittance)\b/i;

function isInvoiceLike(email: IncomingEmail, attachmentName?: string, text?: string): boolean {
  if (attachmentName && /\.(pdf|html?|htm|txt|csv|eml)$/i.test(attachmentName) && /invoice|inv|bill|receipt/i.test(attachmentName)) return true;
  const hay = `${email.subject}\n${email.bodyText ?? ''}\n${text ?? ''}`.slice(0, 8000);
  return INVOICE_HINT.test(hay);
}

async function persistAttachment(tenantId: string, emailId: string, att: IncomingAttachment, kind: 'invoice' | 'receipt' | 'other', textContent: string | null) {
  const attachmentId = id('att');
  const hash = sha256(att.content);
  const safeName = (att.filename || 'attachment').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'attachment';
  const dir = path.join(config.storageDir, tenantId, emailId);
  fs.mkdirSync(dir, { recursive: true });
  const storagePath = path.join(dir, `${attachmentId}_${safeName}`);
  fs.writeFileSync(storagePath, att.content);
  return prisma.attachment.create({
    data: { id: attachmentId, tenantId, emailId, filename: att.filename || safeName, mimeType: att.mimeType || 'application/octet-stream', sizeBytes: att.content.length, storagePath, sha256: hash, kind, textContent: textContent ? textContent.slice(0, 200_000) : null, createdAt: nowIso() },
  });
}

function computeInvoiceStatus(extracted: ExtractedInvoice): 'pending' | 'disputed' {
  if (!extracted.invoiceNumber || !extracted.totalCents || !extracted.vendorName) return 'disputed';
  if (extracted.confidence < 0.45) return 'disputed';
  return 'pending';
}

function isUniqueConstraint(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('Unique constraint') || msg.includes('UNIQUE constraint');
}

async function recordDuplicateInvoiceFinding(tenantId: string, extracted: { invoiceNumber?: string | null; vendorName?: string | null; totalCents?: number; currency?: string }) {
  if (!extracted.invoiceNumber) return;
  const existing = await prisma.invoice.findFirst({ where: { tenantId, invoiceNumber: extracted.invoiceNumber }, include: { vendor: true }, orderBy: { createdAt: 'asc' } });
  if (!existing) return;
  const now = nowIso();
  const open = await prisma.finding.findFirst({ where: { tenantId, ruleCode: 'DUP_INVOICE', entityType: 'invoice', entityId: existing.id, status: { in: ['open', 'acknowledged'] } } });
  const detail = `A duplicate invoice email was received for invoice "${extracted.invoiceNumber}" (${extracted.vendorName ?? 'unknown vendor'}). The duplicate was blocked from being created as a second payable record.`;
  if (open) {
    await prisma.finding.update({ where: { id: open.id }, data: { detail, lastSeenAt: now, amountImpactCents: existing.totalCents } });
  } else {
    await prisma.finding.create({ data: { id: id('fnd'), tenantId, auditRunId: null, ruleCode: 'DUP_INVOICE', severity: 'critical', entityType: 'invoice', entityId: existing.id, entityLabel: `${existing.vendor?.name ?? 'Unknown vendor'} / ${extracted.invoiceNumber}`, title: 'Duplicate invoice number for the same vendor', detail, amountImpactCents: existing.totalCents, currency: existing.currency || 'USD', status: 'open', metadataJson: JSON.stringify({ source: 'ingest', invoiceNumber: extracted.invoiceNumber }), firstSeenAt: now, lastSeenAt: now, resolvedAt: null } });
  }
}

export async function createInvoiceFromExtraction(tenantId: string, input: { emailId: string | null; attachmentId: string | null; source: string; extracted: ExtractedInvoice; vendorId?: string | null }) {
  const ex = input.extracted;
  let vendor = null as any;
  if (input.vendorId) {
    vendor = await prisma.vendor.findFirst({ where: { id: input.vendorId, tenantId } });
  } else if (ex.vendorName) {
    vendor = await upsertVendor({ tenantId, name: ex.vendorName, taxId: ex.vendorTaxId, email: ex.vendorEmail, bankName: ex.bankName, bankAccount: ex.bankAccount, currency: ex.currency, status: 'unverified' });
  }

  const invoiceId = id('inv');
  const now = nowIso();
  const status = computeInvoiceStatus(ex);
  await prisma.$transaction(async (tx) => {
    await tx.invoice.create({
      data: {
        id: invoiceId, tenantId, vendorId: vendor?.id ?? null, emailId: input.emailId, attachmentId: input.attachmentId, invoiceNumber: ex.invoiceNumber, issueDate: ex.issueDate, dueDate: ex.dueDate, currency: ex.currency || 'USD', subtotalCents: ex.subtotalCents || 0, taxCents: ex.taxCents || 0, totalCents: ex.totalCents || 0, poNumber: ex.poNumber, bankAccount: ex.bankAccount, status, confidence: ex.confidence, source: input.source, extractionJson: JSON.stringify(ex), createdAt: now,
      },
    });
    for (let idx = 0; idx < ex.lines.length; idx++) {
      const line = ex.lines[idx];
      await tx.invoiceLine.create({ data: { id: id('ln'), invoiceId, lineNo: idx + 1, description: line.description, quantity: line.quantity, unitPriceCents: line.unitPriceCents, taxRate: line.taxRate, amountCents: line.amountCents } });
    }
    if (vendor && ex.bankAccount && !vendor.bankAccount) {
      await tx.vendor.update({ where: { id: vendor.id }, data: { bankAccount: ex.bankAccount, bankName: ex.bankName ?? vendor.bankName } });
    }
  });

  await logEvent(tenantId, 'invoice.created', `Invoice ${ex.invoiceNumber ?? invoiceId} extracted (${ex.currency} ${(ex.totalCents / 100).toFixed(2)})`, 'invoice', invoiceId, { source: input.source, confidence: ex.confidence, vendor: vendor?.name ?? null });
  return invoiceId;
}

export async function ingestEmail(tenantId: string, email: IncomingEmail): Promise<{ emailId: string; createdInvoiceIds: string[]; skipped: boolean; reason?: string }> {
  if (!email.messageId) throw badRequest('messageId is required');
  if (!email.fromAddress) throw badRequest('fromAddress is required');
  if (!email.subject) throw badRequest('subject is required');

  const existing = await prisma.email.findUnique({ where: { tenantId_messageId: { tenantId, messageId: email.messageId } } });
  if (existing) return { emailId: existing.id, createdInvoiceIds: [], skipped: true, reason: 'duplicate_message_id' };

  const emailId = id('eml');
  const now = nowIso();
  const receivedAt = email.receivedAt || now;
  const bodyText = email.bodyText?.trim() || (email.bodyHtml ? email.bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');

  await prisma.email.create({
    data: { id: emailId, tenantId, mailboxId: email.mailboxId ?? null, messageId: email.messageId, fromAddress: email.fromAddress, fromName: email.fromName ?? null, toAddress: email.toAddress ?? null, subject: email.subject, receivedAt, bodyText: bodyText.slice(0, 200_000), attachmentCount: email.attachments?.length ?? 0, hasInvoice: 0, rawSha256: sha256(`${email.messageId}\n${email.subject}\n${bodyText}`), status: 'received', error: null, processedAt: null, createdAt: now },
  });
  await logEvent(tenantId, 'email.received', `Email received: "${email.subject}"`, 'email', emailId, { from: email.fromAddress });

  const createdInvoiceIds: string[] = [];
  const attachments = email.attachments ?? [];

  for (const att of attachments) {
    const text = await attachmentToText(att.content, att.filename, att.mimeType);
    const looksLikeInvoice = isInvoiceLike(email, att.filename, text);
    const saved = await persistAttachment(tenantId, emailId, att, looksLikeInvoice ? 'invoice' : 'other', text || null);
    if (looksLikeInvoice && text.trim()) {
      const extracted = await extractInvoice(text);
      if (!extracted.vendorName) extracted.vendorName = email.fromName || email.fromAddress.split('@')[0]?.replace(/[._-]+/g, ' ') || null;
      if (!extracted.vendorEmail) extracted.vendorEmail = email.fromAddress;
      try {
        const invoiceId = await createInvoiceFromExtraction(tenantId, { emailId, attachmentId: saved.id, source: 'email_attachment', extracted });
        createdInvoiceIds.push(invoiceId);
      } catch (err) {
        if (isUniqueConstraint(err)) {
          await logEvent(tenantId, 'invoice.duplicate_detected', `Duplicate invoice skipped: ${extracted.invoiceNumber ?? 'unknown'} from ${extracted.vendorName ?? email.fromAddress}`, 'email', emailId, { invoiceNumber: extracted.invoiceNumber, vendor: extracted.vendorName });
          await recordDuplicateInvoiceFinding(tenantId, { invoiceNumber: extracted.invoiceNumber, vendorName: extracted.vendorName, totalCents: extracted.totalCents, currency: extracted.currency });
        } else {
          throw err;
        }
      }
    }
  }

  if (createdInvoiceIds.length === 0 && isInvoiceLike(email, undefined, bodyText) && bodyText.length > 40) {
    const extracted = await extractInvoice(`${email.subject}\n\n${bodyText}`);
    if (!extracted.vendorName) extracted.vendorName = email.fromName || email.fromAddress.split('@')[0] || null;
    if (!extracted.vendorEmail) extracted.vendorEmail = email.fromAddress;
    if (extracted.totalCents > 0 || extracted.invoiceNumber) {
      try {
        const invoiceId = await createInvoiceFromExtraction(tenantId, { emailId, attachmentId: null, source: 'email_body', extracted });
        createdInvoiceIds.push(invoiceId);
      } catch (err) {
        if (isUniqueConstraint(err)) {
          await logEvent(tenantId, 'invoice.duplicate_detected', `Duplicate invoice skipped: ${extracted.invoiceNumber ?? 'unknown'} from ${extracted.vendorName ?? email.fromAddress}`, 'email', emailId, { invoiceNumber: extracted.invoiceNumber, vendor: extracted.vendorName });
          await recordDuplicateInvoiceFinding(tenantId, { invoiceNumber: extracted.invoiceNumber, vendorName: extracted.vendorName, totalCents: extracted.totalCents, currency: extracted.currency });
        } else {
          throw err;
        }
      }
    }
  }

  await prisma.email.update({ where: { id: emailId }, data: { status: createdInvoiceIds.length > 0 ? 'processed' : 'skipped', hasInvoice: createdInvoiceIds.length > 0 ? 1 : 0, processedAt: nowIso(), error: null } });
  return { emailId, createdInvoiceIds, skipped: createdInvoiceIds.length === 0 };
}
